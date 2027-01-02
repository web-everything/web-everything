/**
 * A small logic model of a detail panel, to check the cases of DP-3 to DP-7 and DP-9 against each other: the history as
 * a list of steps, the address, the focus, typed text, the question, reads, and a flat picture of what is drawn. It
 * draws nothing, so it shows nothing about a browser.
 * `faults` are the faulty samples of the driver contract; `Kind` names the ways a right part may differ.
 */
import type { ConformanceVector } from '../schema.js';

export type Fault =
  | 'neverAsks' | 'keepIgnored' | 'keepReads' | 'keepStep' | 'discardNothing' | 'staysDrawn' | 'discardStep'
  | 'questionStays' | 'rowAdds' | 'linkReplaces' | 'twice' | 'touchedCounts' | 'anyDifference' | 'alwaysAsks'
  | 'savedNotHeard' | 'firstStays' | 'noRegion' | 'reloadReads' | 'reloadAsks' | 'questionOverList' | 'discardToList'
  | 'lateSameId' | 'lateSuccessDrawn' | 'lastFieldOnly' | 'failStaysLoading' | 'noRetry' | 'retryNothing' | 'retryCloses' | 'loadingStays' | 'lastWins' | 'lateContent'
  | 'olderClears' | 'noRowTitle' | 'rowTitleStays' | 'saysNothing' | 'noStatusRole' | 'headScrolls' | 'chains'
  | 'noContent' | 'titleFirst' | 'linkFirst' | 'stateLast' | 'emptyLeftOut' | 'noPageLink' | 'pageLinkAlways'
  | 'wrongDefault' | 'prefixIgnored' | 'noPrefixWritten' | 'closeNothing' | 'listAlone' | 'recordAlone' | 'recordDropped'
  | 'sharedCloseAdds' | 'takesNewTab' | 'oldAddress' | 'noRest' | 'redrawsList' | 'hidesOnly' | 'backIgnored'
  | 'backUndone' | 'backToList' | 'forgetsSteps' | 'takesOwn' | 'goneAfterReload' | 'noBackAfterReload'
  | 'reloadLeaves' | 'forwardUnheard'| 'backAlways' | 'wrongRow' | 'noBackControl' | 'symbolOnly' | 'backAdds' | 'backReplaces'
  | 'backGoesToList' | 'contentStays' | 'backTwo' | 'secondOnLink' | 'secondOnRow' | 'linkStays' | 'rowStays'
  | 'dragOneStep' | 'closeAddsList' | 'escNothing' | 'escPanelOnly' | 'escListOnly' | 'escAnywhere' | 'escTaken'
  | 'escAsBack' | 'requestAsClose' | 'requestHides' | 'requestNothing'
  | 'escInContainer' | 'startsTop' | 'sizeCloses' | 'reReads' | 'sizeAsks' | 'titleOnSize' | 'stayBehind'
  | 'sizeAddsStep' | 'reselectStays' | 'reselectCloses' | 'noTitleOnReplace' | 'titleAlways' | 'sharedTitle'
  | 'focusLost' | 'focusLast' | 'focusAlways' | 'goneToFirst' | 'listTop' | 'noScroll' | 'centres' | 'scrollAlways'
  | 'trailDrawn' | 'pageDrawn' | 'onlyJs' | 'textScheme' | 'passwordOnly' | 'cutsName' | 'losesWords' | 'selfLink'
  | 'allRefused' | 'noResolve' | 'emptyLinked' | 'absentSaid' | 'deadLinks' | 'handsPage' | 'sendsAll' | 'fetches'
  | 'noTrailOrigin' | 'noPageOrigin' | 'hostOnly'
  | 'noDataForm' | 'emptyOpenId' | 'noOpenId' | 'firstOpenId' | 'noFormProperty' | 'documentOnly'
  | 'allThenFarAgain' | 'addressUnread' | 'allUnnamed' | 'farTwiceAtOpen' | 'noLoadNotThere' | 'lateLoadIgnored' | 'onlyPromise' | 'onlyAtOnce' | 'throwUncaught' | 'rejectUncaught'
  | 'noneFails' | 'noneLoads' | 'nodeAsText' | 'neverAborts' | 'allAborted' | 'openNothing' | 'closeCallNothing'
  | 'closeCallHides' | 'closeCallOne' | 'noMark' | 'noEvents' | 'firstOnly' | 'closeUntold' | 'noBubble'
  | 'eventAgain' | 'sharedUntold' | 'noPieces' | 'fixedColour' | 'unheard' | 'smallTarget' | 'paleColour'
  | 'textAsNumber' | 'listPutBack' | 'addsAndGoesBack' | 'leavesPage' | 'discardBackTwice' | 'requestTwice'
  | 'discardAdds' | 'requestAdds' | 'besideNothing' | 'closeIsBack' | 'closeBackTwo' | 'escOneStep' | 'focusClose'
  | 'rowReplacesOnly' | 'narrowCloses' | 'titleAsMarkup' | 'messageAsMarkup' | 'showsAllErrors' | 'nobodyLoads'
  | 'stuckAfterMissing' | 'behindReachable' | 'keepForgets' | 'restDropped' | 'requestReplaces' | 'callsNeverAsk'
  | 'byWindow' | 'roomOnce' | 'fixedBreaks' | 'offByOne' | 'fixedWidth' | 'invalidAsZero' | 'paneOver' | 'noDim'
  | 'drawerBeside' | 'inTheMiddle' | 'sheetFull' | 'noRole' | 'notModal' | 'paneModal' | 'nameFixed' | 'nameStale'
  | 'nameWaits' | 'noCurrent' | 'oldCurrent' | 'currentAfterClose' | 'currentAsPage' | 'closeSymbol' | 'tooWide'
  | 'clipped' | 'closePushed' | 'tableClipped' | 'underKeyboard' | 'alwaysMoves' | 'deadHandle' | 'edgeDrags' | 'noLengthNeverWide'
  | 'noOwnWidth' | 'ownWidthZero' | 'dimmedBeside' | 'markupBeside' | 'messageBeside' | 'rowTakesListStep'
  | 'rowsRedrawn' | 'closeControlGone' | 'earlyPane' | 'currentEmpty' | 'edgeFollows' | 'linksSwapped' | 'enterDead'
  | 'sendsSameOrigin' | 'sendsSameOriginPage' | 'abortsFirstOnly' | 'eventOnDocument' | 'eventOnDocumentToo'
  | 'firstOfShownLeft' | 'readsOnce' | 'eventStopped' | 'reloadDead' | 'enterOnRefused' | 'takenGivenUp' | 'paneNameLost' | 'paneNameWaits' | 'reloadShares' | 'returnsEarly' | 'showsStopped' | 'readsTwice' | 'keepsMiddleReads' | 'leavesRowBeside'
  | 'lateReturnsEarly' | 'lateReadsTwice' | 'leavesRowAfter' | 'stopsRowBefore' | 'closeWithoutId'
  | 'eightAhead' | 'eightAtOpen' | 'readsUnderPointer' | 'readsAfterClose' | 'readsUnderFocus'
  | 'toldTooEarly' | 'aheadWhileFiltered' | 'readsLaterRows' | 'allOnLateLoad' | 'aheadOfUnlisted' | 'countsFromTheTop'
  | 'clearsOnMark' | 'clearsOnClose' | 'dropsShared' | 'oneForEachRecord' | 'noteTaken' | 'actionTaken'
  | 'firstOwnsOnly' | 'hostMark'
  | 'idNotDecoded' | 'idDecodedTwice' | 'idDecodedAsAddress' | 'rowByRawId' | 'openDecodes' | 'prefixNotAsked'
  | 'fragmentHidesList' | 'countsFirstOrder' | 'ownTitleMissed' | 'ownTitleLink' | 'silentOnEsc' | 'keepDropsFocus'
  | 'drawerNoAsk' | 'backControlNoAsk' | 'boxUnwatched' | 'listUnwatched' | 'fileUnwatched' | 'unitAsPixels'
  | 'unitNoNumber' | 'sizesReadOnce' | 'forwardTakes';

export interface Kind {
  /** Has read records before they are chosen. */
  readsAhead?: boolean;
  /** Reads every row when the page opens, and again when one is chosen. */
  readsAllRows?: boolean;
  /** Asks with the browser's own box, under which the page cannot be read. */
  browserBox?: boolean;
  /** Builds no drag. */
  noDrag?: boolean;
  /** Was not run on a device that sends a close request for the platform's Back or a screen reader's gesture. */
  noDevice?: boolean;
  /** On a Forward, keeps what is shown and puts the address right, instead of opening the record again. */
  forwardStays?: boolean;
  /** Opening a record's address puts the list under it, so that Back leads to the list. */
  listUnderShared?: boolean;
  /** Runs in a browser where a click gives a link or a button no focus. */
  clickGivesNoFocus?: boolean;
  /** The driver makes no touch gestures. */
  noTouch?: boolean;
  /** Its own default widths are not those of the rule page's example. */
  otherOwnWidths?: boolean;
  /** With a record, reads the next one ahead, and keeps that read while the record is the next one or the one shown. */
  readsNextAhead?: boolean;
  /** The same with the record before and the next one. */
  readsNeighbours?: boolean;
  /** Reads ahead only once the record shown has come. */
  aheadOnceCome?: boolean;
  /** The same with three records on each side, and shows an answer it has only once. */
  readsThreeBeside?: boolean;
  /** The same with this many records on each side. */
  window?: number;
  /** Reads this many records after the one shown, and none before it. */
  forward?: number;
  /** Reads the records at these distances from the one shown: `-1` is the record before it. */
  distances?: readonly number[];
  /** Reads this many records ahead of the one shown, the way the reader is going through the list. */
  direction?: number;
  /** Reads the first this many records when the page opens. */
  atOpen?: number;
  /** After a move farther than to the row beside, reads this many records on each side. Set with `window`. */
  afterAJump?: number;
  /** Leaves every read running but that of the row left. */
  stopsOnlyTheRowLeft?: boolean;
  /** Explicit declared defaults, including fractional adjacent breakpoints. */
  ownWidths?: { pane: number; drawer: number };
}

type Step = Record<string, any> & { do: string };
type Message = 'loading' | 'failed' | 'not-there';
/** One entry of the history: the other page, the list (`id` null) or a record, and the filter in its query. */
type Entry = { id: string | null; q: string };

const FULL = ['Trail Alpha', 'Full title', 'State Beta', 'First Gamma', 'Rest Delta', 'page-link'];

/** Where the sample page of the link cases is served. */
const BASE = 'https://sample.example.invalid/app/list';
/** The addresses of the link cases: the trail entries, and the record's own page. */
export type Addresses = { trail: Array<[string, string?]>; page?: string };
const both = (address: string): Addresses => ({ trail: [['Jobs', address]], page: address });
export const LINKS: Record<string, Addresses> = {
  'scheme-data': both('data:text/plain,made-up'),
  'scheme-vbscript': both('vbscript:made-up'),
  'scheme-mail': both('mailto:nobody@example.invalid'),
  'scheme-mixed': both('JaVaScRiPt:void(window.ran=true)'),
  'scheme-tab': both('java\tscript:void(window.ran=true)'),
  'with-password': both('https://name:made-up@example.invalid/a'),
  'with-name': both('https://name@example.invalid/a'),
  allowed: { trail: [['Jobs', 'http://example.invalid/a']], page: 'https://example.org/b' },
  'allowed-relative': { trail: [['Jobs', '../other']], page: './own' },
  'no-address': { trail: [['Jobs', ''], ['Orders']], page: '' },
  'other-port': { trail: [['Jobs', 'https://sample.example.invalid:8443/a']] },
};

/** Inert inputs for the faulty sample, rather than an incomplete URL validator. */
const JS_ONLY_MISSES = new Set([
  'scheme-data', 'scheme-vbscript', 'scheme-mail', 'with-password', 'with-name',
].map((record) => LINKS[record].page));

/** A parsed destination is eligible to open only with a web scheme and no credentials. */
function allowedLink(url: URL): boolean {
  return (url.protocol === 'http:' || url.protocol === 'https:')
    && url.username === '' && url.password === '';
}

/** What a part draws for one address: a link to `to`, or none, and whether it says that the link is not allowed. */
function judge(address: string | undefined, place: 'trail' | 'page', f: (name: Fault) => boolean) {
  const none = { to: null as URL | null, notAllowed: false };
  if (address === undefined) return { ...none, notAllowed: f('absentSaid') };
  if (address === '') return f('emptyLinked') ? { ...none, to: new URL(BASE) } : none;
  if (f('noResolve') && !/^[a-z]+:/i.test(address)) return { ...none, notAllowed: true };
  const url = new URL(address, BASE);
  const web = url.protocol === 'http:' || url.protocol === 'https:';
  const credentials = url.username !== '' || url.password !== '';
  let refused = !allowedLink(url);
  if (f('onlyJs') && JS_ONLY_MISSES.has(address)) refused = false;
  if (f('textScheme')) refused = /^(javascript|data|vbscript|mailto):/.test(address) || credentials;
  if (f('passwordOnly')) refused = !web || url.password !== '';
  if (f('allRefused')) refused = true;
  if (f('cutsName') && web && credentials) {
    url.username = url.password = '';
    return { ...none, to: url };
  }
  if (!refused) return { ...none, to: url };
  if (f(place === 'trail' ? 'trailDrawn' : 'pageDrawn')) return { ...none, to: url };
  return { to: f('selfLink') ? new URL(BASE) : null, notAllowed: true };
}

/** The way of reading that a sample has: some are parts that read in one way, whatever right way they are run beside. */
export function kindOf(fault: Fault | undefined, given: Kind): Kind {
  const f = (name: Fault) => fault === name;
  if (f('eightAhead') || f('eightAtOpen')) {
    return { ...given, readsNextAhead: false, readsNeighbours: false, readsThreeBeside: false, readsAllRows: false,
      readsAhead: false, forward: undefined, distances: undefined, direction: undefined,
      ...(f('eightAhead') ? { window: 8, atOpen: undefined } : { window: undefined, atOpen: 8 }) };
  }
  // A part that has read every row could not count from a wrong row: this sample reads only what its fault reads.
  if (f('countsFromTheTop') || f('addressUnread')) {
    return { ...given, readsNextAhead: false, readsNeighbours: false, readsThreeBeside: false, readsAllRows: false,
      readsAhead: false, forward: undefined, distances: undefined, direction: undefined, window: undefined, atOpen: undefined };
  }
  const late = f('lateReturnsEarly') || f('lateReadsTwice');
  const nextAhead = late || f('returnsEarly') || f('showsStopped') || f('readsTwice');
  return !nextAhead && !f('leavesRowAfter') ? given : {
    ...given, readsNextAhead: nextAhead, aheadOnceCome: late, readsNeighbours: false, readsThreeBeside: false, readsAllRows: false,
    window: undefined, forward: undefined, distances: undefined, direction: undefined,
  };
}

/** A row of a list of marks, by what its title, the link in its note and the link of its action lead to. */
type MarkedRow = { title: string; note?: string; action?: string; own?: boolean };

/** The rows that one or two panels on a list mark (DP-10): no more of a panel than which record it shows. */
function runMarks(steps: Step[], fault?: Fault): Record<string, unknown> {
  const f = (name: Fault) => fault === name;
  const [first, ...later] = steps as [Step, ...Step[]];
  const list = first.list as MarkedRow[];
  const prefixes = first.panels as string[];
  const shows: Array<string | null> = prefixes.map(() => null);
  /** The row that each panel marked itself. */
  const own: Array<number | null> = prefixes.map(() => null);
  const marks = new Set<number>();
  const rowOf = (target: string) => list.findIndex((row) => (row.title === target && !(row.own && f('ownTitleMissed')))
    || (f('noteTaken') && row.note === target) || (f('actionTaken') && row.action === target));
  const release = (panel: number) => {
    const row = own[panel] ?? null;
    own[panel] = null;
    if (row !== null && (f('dropsShared') || !own.includes(row))) marks.delete(row);
  };
  const told = !(f('noCurrent') || f('currentEmpty'));
  const seen = () => (told ? list.filter((_, i) => marks.has(i)).map((row) => row.title) : []);
  let before: string[] = [];
  let showsBefore: Array<string | null> = [];
  for (const step of later) {
    before = seen();
    showsBefore = [...shows];
    const panel = (step.panel as number) - 1;
    if (step.call === 'open') {
      if (f('openNothing') || (f('oneForEachRecord') && shows.includes(step.id))) continue;
      shows[panel] = step.id;
      if (f('oldCurrent')) own[panel] = null;
      else release(panel);
      if (f('clearsOnMark')) marks.clear();
      const row = rowOf(`${prefixes[panel]}${step.id}`);
      if (row < 0) continue;
      // A part that notes as its own only a mark that was not there before.
      if (f('firstOwnsOnly') && marks.has(row)) continue;
      own[panel] = row;
      marks.add(row);
    } else if (step.call === 'close') {
      if (f('closeCallNothing')) continue;
      shows[panel] = null;
      if (f('currentAfterClose')) own[panel] = null;
      else release(panel);
      if (f('clearsOnClose')) marks.clear();
    } else throw new Error(`no call ${step.call}`);
  }
  /** Where each row is told as current: on the link of its title, or for a part that marks the row, on the row. */
  // A title that is the page's own link: the row itself carries the mark (RL-17).
  const place = (row: MarkedRow) => (row.own ? (f('ownTitleLink') ? 'element' : 'row') : f('hostMark') ? 'row' : 'title');
  const currentAt = list.map((row, i) => (told && marks.has(i) ? [place(row)] : []));
  return {
    markedRows: seen(), markedRowsBefore: before, panelShows: shows, panelShowsBefore: showsBefore, currentAt,
    currentValues: currentAt.flat().map(() => (f('currentAsPage') ? 'page' : 'true')),
    currentProperty: list.map((row, i) => !f('noCurrent') && !f('currentEmpty') && !f('hostMark')
      && !(row.own && f('ownTitleLink')) && marks.has(i)),
  };
}

/** What a driver would return for the case, or `'not-run'` where the contract says the case has not been run. */
export function runVector(vector: ConformanceVector, fault?: Fault, given: Kind = {}): Record<string, unknown> | 'not-run' {
  const f = (name: Fault) => fault === name;
  const kind = kindOf(fault, given);
  const steps = vector.steps as Step[];
  if (steps[0]?.do === 'render-marks') return runMarks(steps, fault);
  if (kind.noDrag && steps.some((step) => step.do === 'close' && step.with === 'drag')) return 'not-run';
  if (kind.noDevice && steps.some((step) => step.do === 'dismiss' || step.do === 'keyboard-up')) return 'not-run';
  if (kind.readsAhead && steps.some((step) => step.do === 'load')) return 'not-run';
  if (kind.noTouch && steps.some((step) => step.do === 'swipe')) return 'not-run';
  /** The part's own default widths, which its driver declares. */
  const ownWidths = kind.ownWidths ?? (kind.otherOwnWidths ? { pane: 1040, drawer: 640 } : { pane: 960, drawer: 700 });

  const history: Entry[] = [];
  let at = 0;
  let shown = null as string | null;
  let title: string | null = null;
  let note: string | null = null;
  let region: string | null = null;
  let contentOf: string | null = null;
  let says: Message | null = null;
  const messages = new Set<Message>();
  let asked = 0;
  let asking = false;
  let closeControl = true;
  let failed = false;
  let goOn = () => {};
  let readsAfterTyping = 0;
  let base: Array<string | boolean | null> = [null, null, false, 'one', null];
  /** The box, the list and the file field of the record, where the page has them. */
  let box = false;
  let choice = 'one';
  let file: string | null = null;
  const touched = new Set<string>();
  /** The field the reader changed last. */
  let lastField: string | undefined;
  let mode = 'normal';
  const held: string[] = [];
  let unread = false;
  let scrolled = false;
  let width = 0;
  let prefix = 'item-';
  let prefixGiven = false;
  let filter = '';
  let focus = 'nothing';
  let newTab: string | null = null;
  let newTabAddress: string | null = null;
  let panels = 1;
  let reloaded = false;
  let lastRow: string | null = null;
  const removed = new Set<string>();
  let noRows = false;
  /** The last row that the list has drawn: in a list that loads page by page, more come later. */
  let loaded = 24;
  /** How many reads there were at the step from which the driver notes them. */
  let notedAt = 0;
  let listAtEnd = false;
  let listMoved = false;
  let readerScrolled = false;
  let rowInSight = true;
  let rowAtEdge = false;
  let resized = false;
  const activated: Array<'trail' | 'page'> = [];
  let loadGiven = true;
  let how = 'later';
  let nodeKept = true;
  let marked = true;
  let openedFirst: string | null = null;
  /** The room at the first step, the window, and the sizes the page set on the panel. */
  let firstRoom = 0;
  let windowWidth = 0;
  let sizes: Record<string, string> = {};
  let sizesAtOpen: Record<string, string> = {};
  /** `answered`: the page has given its answer, so nothing is left to stop. */
  type Read = { id: string; aborted: boolean; answered: boolean; beside?: boolean; used?: boolean;
    /** The row shown when the read began. */
    shown: string | null };
  const reads: Read[] = [];
  const underWay = (one: Read) => !one.answered && !one.aborted;
  /** For each record, at the start of the step that last asked for it: how many reads there were, and which of its own
   * were under way. And whether it was then shown from an answered read that no choice of it made. */
  const askedAt = new Map<string, { count: number; open: Read[]; shared?: boolean }>();
  /** Which of those reads the part had kept, before anything later could rightly stop or answer them. */
  const settleShared = () => {
    for (const one of askedAt.values()) one.shared ??= one.open.some(underWay);
  };
  const fromAhead = new Set<string>();
  /** `reload`: a read begun before it does not serve. */
  const asks = (id: string, reload = false) => {
    askedAt.set(id, { count: reads.length, open: reload ? [] : reads.filter((one) => one.id === id && underWay(one)) });
    fromAhead.delete(id);
  };
  const changes: Array<string | null> = [];
  let told: string | null = null;
  /** Where the page goes at the event that tells that no record is shown, and where that has led. */
  let goesTo: string | null = null;
  let wentOnTo: string | null = null;
  /** The part gives up every read that is out. */
  const abort = (kept: string[] = [], moving = false) => {
    if (f('neverAborts')) return;
    for (const one of reads) {
      const apart = Math.abs(Number(one.id) - Number(shown));
      if (moving && f('countsFirstOrder') && apart >= 2 && apart <= 5) continue;
      if (kept.includes(one.id) && !one.aborted) continue;
      if (kind.stopsOnlyTheRowLeft && one.id !== left) continue;
      if (f('keepsMiddleReads') && Number(one.id) >= 3 && Number(one.id) <= 7) continue;
      if (f('firstOfShownLeft') && reads.find((other) => other.id === '24' && !other.answered) === one) continue;
      if (!f('abortsFirstOnly') || reads.find((other) => other.id === one.id && !other.answered) === one) one.aborted = true;
    }
  };
  /** Tell the page when another record is shown, or none. */
  const tellPage = () => {
    if (shown === told) return;
    const first = told === null && changes.length === 0;
    told = shown;
    if (f('noEvents')) return;
    if (f('firstOnly') && !first) return;
    if (f('closeUntold') && shown === null) return;
    // The step back of a part that tells too early comes after the page has gone on, and undoes that.
    if (shown === null && !f('closeWithoutId') && !f('eventOnDocument')) wentOnTo = f('toldTooEarly') ? null : goesTo;
    // The driver hears every event on its way down, and lists one that does not bubble or did not come from the panel,
    // or that never came back up to the document, as such, in its place.
    changes.push(f('eventOnDocument') || f('noBubble') ? 'not from the panel'
      : f('eventStopped') ? 'did not reach the document'
        : f('closeWithoutId') && shown === null ? undefined as unknown as null : shown);
    if (f('eventOnDocumentToo')) changes.push('not from the panel');
  };

  /** The id that an address must encode: the row that the page adds for it. */
  const odd = steps[0]?.also as string | undefined;
  /** The id a part reads from an address, which holds it percent-encoded. */
  const fromAddress = (id: string) => (id !== odd ? id : f('idNotDecoded') ? encodeURIComponent(id)
    : f('idDecodedTwice') ? decodeURIComponent(id) : f('idDecodedAsAddress') ? decodeURI(encodeURIComponent(id)) : id);
  const inPanel = () => ['title', 'note', 'panel-field', 'tool', 'close', 'link', 'back'].includes(focus);
  const rowThere = (id: string) => !noRows && (id === odd
    || (/^\d+$/.test(id) && Number(id) >= 1 && Number(id) <= loaded && !removed.has(id)));
  /** A faulty part reads these rows ahead, each as a read of its own. */
  const readAhead = (rows: number[]) => {
    for (const row of rows) reads.push({ id: String(row), aborted: false, answered: mode !== 'held', shown });
  };
  /** After closing: where the focus goes, and how far the list scrolls. */
  const returnFocus = (was: string | null) => {
    if (was === null) return;
    if (f('rowsRedrawn')) { focus = 'nothing'; return; }
    if (readerScrolled && f('listPutBack')) listMoved = true;
    if (!(width < 960 || inPanel() || focus === 'nothing' || f('focusAlways'))) {
      if (f('scrollAlways')) listMoved = true;
      return;
    }
    if (f('focusLost')) { focus = 'nothing'; return; }
    const first = Array.from({ length: 24 }, (_, i) => String(i + 1)).find(rowThere);
    let row = lastRow !== null && rowThere(lastRow) ? lastRow : rowThere(was) ? was : first;
    if (f('focusLast') && rowThere(was)) row = was;
    if (f('goneToFirst') && lastRow !== null && !rowThere(lastRow)) row = first;
    focus = row === undefined ? 'list' : `row:${row}`;
    if (row === undefined || !listAtEnd || Number(row) >= 10) return;
    if (f('noScroll')) { rowInSight = false; return; }
    listMoved = true;
    rowAtEdge = !f('centres');
  };

  const entry = (id: string | null): Entry => ({ id, q: filter });
  const here = () => history[at].id;
  const recordHere = () => (here() === 'other' ? null : here());
  /** The record is the first step of the list page: a shared address. */
  const shared = () => history[1].id !== null;
  /** The part put the list under the shared record the page was opened on: its faults there count from that record. */
  const listPutUnder = () => !!kind.listUnderShared && steps[0]?.record !== undefined;
  /** The page's prefix is not the one the part reads, so a row link moves the address and opens nothing. */
  const blind = () => (f('wrongDefault') && !prefixGiven) || (f('prefixIgnored') && prefixGiven);

  const tell = (message: Message) => {
    says = message;
    if (!f('noStatusRole')) messages.add(message);
  };
  const values = () => [note, region, box, choice, file] as const;
  const NAMES = ['note', 'region', 'box', 'list', 'file'] as const;
  const fresh = () => { base = [...values()]; touched.clear(); lastField = undefined; };
  const emptyFields = () => { box = false; choice = 'one'; file = null; };
  const unsaved = () => {
    if (shown === null) return false;
    return values().some((now, i) => {
      const name = NAMES[i]!;
      if (name === 'region' && f('noRegion')) return false;
      if ((name === 'box' && f('boxUnwatched')) || (name === 'list' && f('listUnwatched'))
        || (name === 'file' && f('fileUnwatched'))) return false;
      if (f('touchedCounts')) return touched.has(name);
      if (f('lastFieldOnly') && name !== lastField) return false;
      return (f('anyDifference') || touched.has(name)) && now !== base[i];
    });
  };
  const hide = () => { abort(); shown = title = note = region = contentOf = null; says = null; emptyFields(); fresh(); };

  /** `which`: the reads the page answers. An `answer-read` step answers every read of the record. */
  const answer = (id: string, what: string, which: Read[] = reads.filter((one) => one.id === id)) => {
    which.forEach((one) => { one.answered = true; });
    if (id !== shown) {
      if (f('lateContent') && what === 'record') contentOf = id;
      if (f('olderClears')) says = null;
      if (!f('lastWins')) return;
      shown = id;
      history[at].id = id;
      title = `Job ${id}`;
      contentOf = note = region = null;
    }
    // `changed`: the record as it stands now, changed since the page first held it.
    if (what === 'record' || what === 'changed') {
      says = f('loadingStays') ? 'loading' : null;
      if (!f('rowTitleStays')) title = `Report on job ${id}${what === 'changed' ? ', changed' : ''}`;
      contentOf = f('noContent') ? null : id;
      note = what === 'changed' ? 'changed note' : 'old note';
      region = 'old text';
      fresh();
    } else if (what === 'failure') {
      tell(f('failStaysLoading') ? 'loading' : 'failed');
    } else {
      tell(f('nobodyLoads') ? 'loading' : 'not-there');
    }
  };
  /** While the page opens on a record's address. */
  let onAddress = false;
  /** The record the panel showed before this one. */
  let left = null as string | null;
  /** `anew`: the page asked for the record to be read again, so no earlier read will do. */
  const read = (id: string, anew = false) => {
    readsAfterTyping += 1;
    title = f('noRowTitle') ? 'Loading' : `Job ${id}`;
    note = region = contentOf = null;
    says = null;
    emptyFields();
    fresh();
    if (!f('saysNothing') && !(f('noLoadNotThere') && !loadGiven)) tell('loading');
    if (!loadGiven) {
      if (f('noLoadNotThere')) { says = null; tell('not-there'); }
      return;
    }
    /** It shows each answer once. */
    const once = kind.readsThreeBeside || !!kind.window || !!kind.forward || !!kind.distances || !!kind.direction;
    const readsBeside = once || kind.readsNextAhead || kind.readsNeighbours;
    const jumped = left !== null && Math.abs(Number(id) - Number(left)) > 1;
    const far = (jumped ? kind.afterAJump : undefined) ?? kind.window ?? kind.forward ?? (kind.readsThreeBeside ? 3 : 1);
    const onlyAfter = kind.readsNextAhead || !!kind.forward;
    /** Which way the reader went: down the list from the first row chosen. */
    const way = left === null ? 1 : Math.sign(Number(id) - Number(left)) || 1;
    const offsets = kind.distances
      ?? (kind.direction ? Array.from({ length: kind.direction }, (_, i) => way * (i + 1))
        : Array.from({ length: 2 * far + 1 }, (_, i) => i - far).filter((from) => from > 0 || !onlyAfter));
    const beside = !readsBeside || !rowThere(id) ? []
      : offsets.map((from) => Number(id) + from)
        .filter((other) => rowThere(String(other)) && other !== Number(id)).map(String);
    if (anew && f('reloadShares') && reads.some((one) => one.id === id && underWay(one))) return;
    const running = reads.find((one) => one.id === id && underWay(one));
    // One sample returns before it stops anything, another stops the read it is about to show.
    const keepsLeft = f('leavesRowBeside') && left !== null && Math.abs(Number(id) - Number(left)) === 1;
    const keepsAfter = f('leavesRowAfter') && left !== null && Number(left) - Number(id) === 1;
    if (!((f('returnsEarly') || f('lateReturnsEarly')) && running)) {
      abort([...(readsBeside ? [...(anew || f('showsStopped') ? [] : [id]), ...beside] : []), ...(keepsLeft || keepsAfter ? [left!] : [])], true);
    }
    /** A read of the record that the part still holds and may show. */
    const inHand = (wanted: string, ahead = false) => reads.find((one) => one.id === wanted && !one.aborted
      && (!ahead || one.beside) && !(once && one.used && one.answered));
    // The read that is never given up is one the part has lost track of: it does not share it.
    const lost = f('firstOfShownLeft') && id === '24';
    /** The read of this record that the part makes now, if it makes one. */
    let made: Read[] = [];
    const shared = lost ? undefined : reads.find((one) => one.id === id && underWay(one));
    const ahead = lost ? undefined : inHand(id, true);
    if (f('showsStopped') && running) running.used = true;
    else if (readsBeside && !anew && !((f('readsTwice') || f('lateReadsTwice')) && running) && (shared || ahead)) {
      // A read still under way, whichever step began it, or one made beside another record that has its answer.
      if (!shared) fromAhead.add(id);
      else if (f('takenGivenUp')) shared.aborted = true;
      (shared ?? ahead)!.used = true;
    } else if (!f('readsOnce') || !reads.some((one) => one.id === id)) {
      made = [{ id: onAddress && f('addressUnread') ? String(Number(id) - 1) : id, aborted: f('allAborted'), answered: false, used: true, shown }];
      reads.push(...made);
    }
    if (f('stopsRowBefore') && left !== null && Number(left) - Number(id) === 1) {
      reads.filter((one) => one.id === id).forEach((one) => { one.aborted = true; });
    }
    for (const other of kind.aheadOnceCome && mode === 'held' ? [] : beside) {
      if (inHand(other)) continue;
      reads.push({ id: other, aborted: f('allAborted'), answered: mode !== 'held', beside: true, shown });
    }
    if (mode === 'held') held.push(id);
    else if ((how === 'at-once' && f('onlyPromise')) || (how === 'later' && f('onlyAtOnce'))) return;
    else if (how === 'throw' || how === 'reject') {
      if (!f(how === 'throw' ? 'throwUncaught' : 'rejectUncaught')) answer(id, 'failure', made);
    } else if (how === 'none' || how === 'none-later') {
      if (!f('noneLoads')) answer(id, f('noneFails') ? 'failure' : 'nobody', made);
    } else {
      if (how === 'later' && f('nodeAsText')) nodeKept = false;
      answer(id, id === 'nobody' ? 'nobody' : mode === 'failing' || id === 'broken' ? 'failure' : 'record', made);
    }
  };
  const show = (id: string) => {
    const replacing = shown !== null && shown !== id;
    left = shown;
    shown = id;
    if (!(replacing && f('noTitleOnReplace'))) {
      if ((width < 960 && !f('stayBehind')) || (replacing && inPanel()) || f('titleAlways')) focus = f('focusClose') ? 'close' : 'title';
    }
    if (kind.readsAhead && loadGiven && /^\d+$/.test(id)) {
      if (mode !== 'normal') unread = true;
      // With no `load` when the page opened, it reads ahead only now.
      if (!reads.some((one) => one.id === id)) reads.push({ id, aborted: false, answered: true, shown });
      fromAhead.add(id);
      answer(id, 'record');
    } else read(id);
  };

  const ask = (then: () => void) => {
    asked += f('twice') ? 2 : 1;
    asking = true;
    goOn = then;
  };
  const mustAsk = () => !f('neverAsks') && unsaved();
  const guard = (then: () => void) => (mustAsk() ? ask(then) : then());

  /** Put the address right on the current step: what the reader changed in the list stays. */
  const keepRest = () => {
    if (here() === 'other') return;
    if (!f('oldAddress')) history[at].q = f('noRest') ? '' : filter;
    if (f('redrawsList')) filter = '';
  };
  let discarding = false;
  /** Every way of closing: back over every step the panel added. */
  const leave = () => {
    if (f('closeNothing')) return;
    if (f('hidesOnly')) return hide();
    if (reloaded && f('forgetsSteps')) history[at].id = null;
    else if (reloaded && f('takesOwn') && (shared() || listPutUnder())) at = listPutUnder() ? 0 : at - 1;
    else if (f('leavesPage') || (reloaded && f('reloadLeaves'))) at = 0;
    else if (f('closeAddsList') || (f('sharedCloseAdds') && (shared() || listPutUnder()))) {
      history.splice((at += 1), history.length, entry(null));
    } else {
      at = 1;
      history[at].id = null;
    }
    keepRest();
    if (f('staysDrawn') && discarding) return;
    const was = shown;
    hide();
    returnFocus(was);
    if (f('discardStep') && discarding) history.splice((at += 1), history.length, entry(null));
  };
  const push = (id: string) => history.splice((at += 1), history.length, entry(id));
  const goBack = () => {
    const before = contentOf;
    at -= 1;
    const to = recordHere();
    keepRest();
    if (to === null) {
      const was = shown;
      hide();
      returnFocus(was);
    } else if (to !== shown) {
      show(to);
      if (f('contentStays')) contentOf = before;
    }
  };
  const row = (chosen: string, using = 'click') => {
    const onRow = kind.clickGivesNoFocus && using === 'click' ? 'nothing' : `row:${chosen}`;
    const id = f('wrongRow') ? String(Number(chosen) + 1) : fromAddress(chosen);
    if (blind()) return void push(chosen);
    const open = shown !== null;
    lastRow = chosen;
    if (open && id === shown && width >= 960) {
      focus = f('reselectStays') ? onRow : 'title';
      if (f('reselectCloses')) return leave();
      if (f('rowAdds')) push(id);
      if (f('addsAndGoesBack')) { push(id); at -= 1; }
      return;
    }
    if (f('stuckAfterMissing') && messages.has('not-there')) return;
    if (open && f('rowReplacesOnly')) {
      history[at].id = id;
      return show(id);
    }
    if (open && f('secondOnRow')) panels = 2;
    if (!open && f('rowTakesListStep')) history[at].id = id;
    else if (!open || f('rowAdds')) push(id);
    else history.splice((at = shared() ? 1 : 2), history.length, entry(id));
    if (open && f('addsAndGoesBack')) { push(id); at -= 1; }
    if (open && f('rowStays')) return;
    focus = onRow;
    show(id);
  };
  const next = () => String(Number(shown) + 1);
  const follow = () => {
    const id = next();
    if (f('linkReplaces')) history[at].id = id;
    else push(id);
    if (f('secondOnLink')) panels = 2;
    if (!f('linkStays')) show(id);
  };
  const hasBefore = () => shown !== null && at > 1 && history[at - 1].id !== null;
  const backControl = () => {
    if (reloaded && f('noBackAfterReload')) return false;
    if (f('noBackControl')) return false;
    return shown !== null && (f('backAlways') || hasBefore());
  };
  const panelBack = () => {
    if (!backControl() || !hasBefore()) return;
    const before = history[at - 1].id as string;
    if (f('backAdds')) { push(before); show(before); }
    else if (f('backReplaces')) { history[at].id = before; show(before); }
    else if (f('backGoesToList')) leave();
    else if (f('backTwo')) { at -= 1; goBack(); }
    else goBack();
  };
  const escape = () => {
    if (shown === null) return;
    const used = focus === 'tool' || focus === 'list-tool';
    if (used && !f('escTaken')) return;
    if (width < 960 && f('silentOnEsc')) return leave();
    if (width >= 960) {
      const inList = focus.startsWith('row:') || focus === 'list-tool' || focus === 'list-field';
      if (focus === 'elsewhere' && !f('escAnywhere')) return;
      if (focus === 'between' && !f('escInContainer')) return;
      if (f('escNothing')) return;
      if (f('escPanelOnly') && !inPanel()) return;
      if (f('escListOnly') && !inList) return;
    }
    if (f('escAsBack') || f('escOneStep')) goBack();
    else guard(leave);
  };
  /** `open(id)` and `close()` as the page calls them. */
  const called = (step: Step) => {
    if (step.call === 'open') {
      if (f('openNothing')) return;
      const id: string = f('openDecodes') && step.id === odd ? decodeURIComponent(step.id) : step.id;
      const openIt = () => {
        if (shown === null) push(id);
        else history[at].id = id;
        show(id);
      };
      if (f('callsNeverAsk')) openIt();
      else guard(openIt);
    } else if (step.call === 'close') {
      if (f('closeCallNothing')) return;
      if (f('closeCallHides')) hide();
      else if (f('closeCallOne')) goBack();
      else if (f('callsNeverAsk')) leave();
      else guard(leave);
    } else marked = !f('noMark');
  };
  const open = (id: string | null) => {
    if (id === null) return;
    if (f('listAlone') || blind()) return;
    show(id);
    if (f('sharedTitle')) focus = 'title';
    if (f('recordDropped')) history[at].id = null;
  };

  /** A `Tab` reached something behind the panel. */
  let reachedBehind = false;
  for (const step of steps) {
    const before = shown;
    // A question may stand between the step that asks and the read it leads to.
    if (step.do !== 'decide') settleShared();
    if (step.do === 'choose') asks(step.row);
    if (step.do === 'call' && step.call === 'reload' && shown !== null) asks(shown, true);
    switch (step.do) {
      case 'render':
        width = firstRoom = step.own === 'pane'
          ? ownWidths.pane - Math.min(step.less, (ownWidths.pane - ownWidths.drawer) / 2)
          : step.own ? ownWidths.drawer - step.less : step.width;
        windowWidth = step.window ?? width;
        sizes = sizesAtOpen = step.sizes ?? {};
        prefixGiven = step.prefix !== undefined;
        prefix = step.prefix ?? 'item-';
        history.push({ id: 'other', q: '' }, entry(step.record ?? null));
        // A fragment without the prefix names no record.
        if (step.fragment !== undefined && f('prefixNotAsked')) history[1].id = step.fragment;
        at = 1;
        loadGiven = step.load !== 'not-yet';
        loaded = step.firstRows ?? 24;
        if ((kind.readsAhead || kind.readsAllRows) && loadGiven) {
          for (let row = 1; row <= loaded; row += 1) {
            reads.push({ id: String(row), aborted: false, answered: true, shown: step.record ?? null });
          }
        }
        for (let row = 1; row <= (loadGiven ? Math.min(kind.atOpen ?? 0, loaded) : 0); row += 1) {
          reads.push({ id: String(row), aborted: false, answered: true, shown: step.record ?? null });
        }
        if (step.inShadow && f('documentOnly')) marked = false;
        if (kind.listUnderShared && step.record) {
          history[1].id = null;
          history.push(entry(step.record));
          at = 2;
        }
        if (step.record && f('allUnnamed')) {
          for (let row = 1; row <= loaded; row += 1) reads.push({ id: String(row), aborted: false, answered: true, shown: null });
        }
        if (step.record && f('farTwiceAtOpen')) {
          for (const row of [1, ...Array.from({ length: loaded }, (_, i) => i + 1)]) {
            reads.push({ id: String(row), aborted: false, answered: true, shown: step.record });
          }
        }
        onAddress = !!step.record;
        open(step.record !== undefined ? fromAddress(step.record) : history[1].id);
        onAddress = false;
        if (step.record && f('allThenFarAgain')) {
          for (let row = 1; row <= loaded; row += 1) reads.push({ id: String(row), aborted: false, answered: true, shown });
          reads.push({ id: '1', aborted: false, answered: false, shown });
        }
        if (step.record && f('countsFromTheTop')) readAhead([1, 2, 3, 4, 5]);
        if (step.record && f('sharedUntold')) told = shown;
        break;
      case 'load': how = step.how; break;
      case 'give-load':
        if (f('lateLoadIgnored')) break;
        loadGiven = true;
        if (shown !== null) read(shown);
        if (f('allOnLateLoad')) readAhead(Array.from({ length: loaded }, (_, i) => i + 1));
        break;
      case 'more-rows': {
        const from = loaded + 1;
        loaded = 24;
        if (f('readsLaterRows')) readAhead(Array.from({ length: loaded - from + 1 }, (_, i) => from + i));
        break;
      }
      case 'note-reads': notedAt = reads.length; break;
      case 'redraw-list': marked = false; break;
      case 'room': width = step.width; break;
      case 'keyboard-up': break;
      case 'swipe': if (f('edgeDrags')) leave(); break;
      case 'colour': break;
      case 'choose':
        if ((step.with === 'new-tab' || step.with === 'middle') && !f('takesNewTab')) {
          newTab = f('listAlone') ? null : step.row;
        newTabAddress = f('recordDropped') ? null : step.row;
          break;
        }
        if (steps[0]?.inShadow && f('documentOnly')) break;
        guard(() => row(step.row, step.with));
        break;
      case 'follow':
        if (shown === null) break;
        focus = 'link';
        guard(follow);
        break;
      case 'close':
        if (shown === null || ((step.with === 'Close' || step.with === 'Close-by-keyboard') && !closeControl)) {
          failed = true;
          break;
        }
        if (f('closeControlGone')) closeControl = false;
        if ((step.with === 'Close' && !kind.clickGivesNoFocus) || step.with === 'Close-by-keyboard') focus = 'close';
        if (step.with === 'Escape') {
          if (f('alwaysAsks')) ask(leave);
          else escape();
        } else if (f('drawerNoAsk') && width >= 700 && width < 960 && step.with !== 'drag') leave();
        else if (step.with === 'drag' && f('dragOneStep')) goBack();
        else if (step.with === 'Close' && f('closeIsBack')) goBack();
        else if (step.with === 'Close' && f('closeBackTwo')) { at = Math.max(at - 2, 0); hide(); }
        else if (step.with === 'beside' && f('besideNothing')) break;
        else if (f('alwaysAsks')) ask(leave);
        else guard(leave);
        break;
      case 'back':
        if (at === 0) break;
        if (at === 1) { at = 0; hide(); break; }
        if (f('backIgnored')) { at -= 1; keepRest(); }
        else if (f('backUndone')) keepRest();
        else if (f('backToList')) leave();
        else if (!mustAsk()) goBack();
        else if (f('questionOverList')) { goBack(); asked += 1; asking = true; goOn = () => {}; }
        else if (f('discardAdds')) ask(() => { const to = history[at - 1].id as string; push(to); show(to); });
        else ask(f('discardToList') ? leave : f('discardBackTwice') ? () => { goBack(); at = 0; } : goBack);
        break;
      case 'panel-back':
        focus = 'back';
        // It takes the record away as Back does, so unsaved text is asked about first.
        if (backControl() && hasBefore() && !f('backControlNoAsk')) guard(panelBack);
        else panelBack();
        break;
      case 'resize':
        width = step.width;
        resized = true;
        if (f('addsAndGoesBack') && shown !== null) { push(shown); at -= 1; }
        if (f('sizeCloses') || (f('narrowCloses') && width < 960)) leave();
        else if (f('reReads')) read(shown as string);
        else if (f('sizeAsks')) asked += 1;
        else if (f('titleOnSize')) focus = 'title';
        else if (f('sizeAddsStep')) push(shown as string);
        if (width < 960 && shown !== null && !inPanel() && !f('stayBehind')) focus = 'title';
        break;
      case 'tab':
        if (f('behindReachable') && width < 960) reachedBehind = true;
        break;
      case 'read-down': break;
      case 'remove-row':
        removed.add(step.row);
        // It reads on from the place where the row stood.
        if (f('aheadWhileFiltered') && step.row === shown) {
          readAhead([1, 2, 3, 4, 5].map((from) => Number(step.row) + from).filter((row) => rowThere(String(row))));
        }
        break;
      case 'remove-rows': noRows = true; break;
      case 'scroll-list':
        readerScrolled = true;
        if (step.by !== 'a-little') listAtEnd = true;
        break;
      case 'activate': activated.push(step.on); break;
      case 'hover':
        // A pointer on a row: this sample reads its record there and then.
        if (step.row && loadGiven && f('readsUnderPointer')) {
          reads.push({ id: step.row, aborted: false, answered: mode !== 'held', shown });
        }
        break;
      case 'forward': {
        if (at === history.length - 1) break;
        // The browser has moved: the record and its step come back, then the part asks.
        if (f('forwardTakes')) { at += 1; const other = recordHere(); if (other === null) hide(); else show(other); break; }
        if (!kind.forwardStays && mustAsk()) {
          ask(() => { at += 1; const next = recordHere(); if (next === null) hide(); else show(next); });
          break;
        }
        at += 1;
        const to = recordHere();
        if (f('forwardUnheard')) break;
        if (kind.forwardStays) history[at].id = shown;
        else if (to === null) hide();
        else show(to);
        break;
      }
      case 'reload-page': {
        reloaded = true;
        hide();
        filter = history[at].q;
        const id = recordHere();
        if (id !== null && !f('goneAfterReload')) show(fromAddress(id));
        break;
      }
      case 'dismiss':
        if (f('requestAsClose')) leave();
        else if (f('requestHides')) hide();
        else if (f('requestReplaces') && history[at - 1].id !== null) {
          const to = history[at - 1].id as string;
          history[at].id = to;
          show(to);
        }
        else if (f('requestTwice')) { goBack(); at = 0; hide(); }
        else if (f('requestAdds') && history[at - 1].id !== null) { const to = history[at - 1].id as string; push(to); show(to); }
        // Unsaved text is asked about first, as for every other way of taking the record away.
        else if (!f('requestNothing')) guard(goBack);
        break;
      case 'focus':
        focus = step.to;
        // The focus on a row: this sample reads its record there and then.
        if (f('readsUnderFocus') && loadGiven && focus.startsWith('row:')) readAhead([Number(focus.slice(4))]);
        break;
      case 'type':
        if (step.into === 'filter') {
          filter = step.text;
          history[at].q = filter;
          focus = 'list-field';
          break;
        }
        if (note === null) break;
        touched.add(step.into);
        lastField = step.into;
        if (step.into === 'note') note = step.text;
        else region = step.text;
        focus = step.into === 'note' ? 'note' : 'panel-field';
        readsAfterTyping = 0;
        break;
      case 'page-sets': note = step.text; break;
      case 'set':
        if (note === null) break;
        touched.add(step.field);
        lastField = step.field;
        if (step.field === 'box') box = step.to === 'ticked';
        else if (step.field === 'list') choice = step.to;
        else file = step.to;
        focus = 'panel-field';
        readsAfterTyping = 0;
        break;
      case 'set-size': sizes = { ...sizes, [step.property]: step.value }; break;
      case 'sort': {
        // The page moves one row to the end of the list and calls `markRow()`.
        if (f('noMark') || f('neverAborts') || f('countsFirstOrder')) break;
        const order = [...Array.from({ length: 24 }, (_, i) => String(i + 1)).filter((id) => id !== step.last), step.last];
        for (const one of reads) {
          if (underWay(one) && Math.abs(order.indexOf(one.id) - order.indexOf(shown as string)) > 5) one.aborted = true;
        }
        break;
      }
      case 'call':
        if (['open', 'close', 'markRow'].includes(step.call)) {
          called(step);
          // With no row for the record, it reads the first rows of the list.
          if (step.call === 'open' && f('aheadOfUnlisted') && !rowThere(step.id)) readAhead([1, 2, 3, 4, 5]);
        }
        else if (step.call === 'saved') {
          if (f('savedNotHeard')) break;
          if (f('firstStays')) touched.clear();
          else fresh();
        } else if (f('reloadDead')) break;
        else if (!unsaved() || f('reloadReads')) read(shown as string, true);
        else if (f('reloadAsks')) ask(() => {});
        break;
      case 'decide': {
        if (!asking) break;
        const then = goOn;
        if (!f('questionStays')) asking = false;
        if (step.with === 'keep' && !f('keepIgnored')) {
          if (f('keepDropsFocus')) focus = 'nothing';
          if (f('keepForgets')) fresh();
          if (f('keepReads')) read(shown as string);
          if (f('keepStep')) push(shown as string);
          if (f('addsAndGoesBack')) { push(shown as string); at -= 1; }
          break;
        }
        if (step.with === 'discard' && f('discardNothing')) break;
        fresh();
        discarding = step.with === 'discard';
        then();
        discarding = false;
        break;
      }
      case 'reading': mode = step.with; break;
      case 'answer-read': {
        if (!step.which) {
          for (const id of held.filter((x) => x === step.row)) answer(id, step.with);
          break;
        }
        const waiting = reads.filter((one) => one.id === step.row && !one.answered);
        const target = step.which === 'first' ? waiting[0] : waiting.at(-1);
        if (!target) break;
        // A read asked later has had its answer: this one is late.
        const late = reads.slice(reads.indexOf(target) + 1).some((one) => one.id === step.row && one.answered);
        if (late && !f('lateSameId') && !(f('lateSuccessDrawn') && step.with === 'record')) target.answered = true;
        else answer(step.row, step.with, [target]);
        break;
      }
      case 'retry':
        if (says !== 'failed' || f('noRetry') || f('retryNothing')) break;
        if (f('retryCloses')) leave();
        else read(shown as string, true);
        break;
      case 'scroll-content': scrolled = true; break;
      case 'go-on-at-close': goesTo = step.to; break;
      default: throw new Error(`no step ${step.do}`);
    }
    if (f('readsAfterClose') && before !== null && shown === null) {
      reads.push({ id: String(Number(before) + 1), aborted: false, answered: mode !== 'held', shown });
    }
    if (openedFirst === null) openedFirst = shown;
    const unchanged = shown !== null && shown === before;
    tellPage();
    if (f('eventAgain') && unchanged && (step.do === 'resize' || step.do === 'choose')) changes.push(shown);
  }
  if (unread) return 'not-run';
  // A part that reads a row beside the one shown may rightly keep it: the row before, or the row after.
  const readBeside = (row: string, during: string) => reads.some((one) => one.beside && one.id === row && one.shown === during);
  if (/\/abort-back-and-forth$/.test(vector.id) && (readBeside('8', '9') || readBeside('4', '5'))) return 'not-run';
  if (/\/abort-on-the-row-before$/.test(vector.id) && (readBeside('10', '9') || readBeside('7', '6'))) return 'not-run';
  const expected = vector.expect as any;
  const readsOf = (id: string) => reads.filter((one) => one.id === id);
  // A read that has its answer has nothing left to stop.
  const unanswered = (id: string) => readsOf(id).filter((one) => !one.answered);
  const abortedHolds = (id: string) => readsOf(id).length > 0 && unanswered(id).every((one) => one.aborted);
  // Of the record that still has a read out, only the last read under way is out.
  const liveHolds = (id: string) => unanswered(id).at(-1)?.aborted === false
    && unanswered(id).slice(0, -1).every((one) => one.aborted);
  // A read made since the step that last asked, or one under way then that the step did not stop: the part shares it,
  // whatever a later step rightly does to it.
  settleShared();
  const anew = (id: string) => reads.slice(askedAt.get(id)?.count ?? 0).some((one) => one.id === id)
    || (askedAt.get(id)?.shared ?? false);
  // Shown from a read made ahead, and so not read anew: not run, but only when the signals are as they should be.
  if ((expected.readAnew ?? []).some((id: string) => fromAhead.has(id) && !anew(id))
    && (expected.readAnew ?? []).every((id: string) => fromAhead.has(id) || anew(id))
    && (expected.abortedReads ?? []).every(abortedHolds) && (expected.liveReads ?? []).every(liveHolds)) return 'not-run';
  // The two cases the contract names, and no other under the same name.
  if (kind.browserBox && asking && /^detail-panel\/unsaved\/restore-before-confirmation\/back(-after-a-link)?$/.test(vector.id)) {
    return 'not-run';
  }

  const drawn = steps[0]?.record === 'full' ? [...FULL] : [];
  const moveBefore = (what: string, before: string) => {
    drawn.splice(drawn.indexOf(what), 1);
    drawn.splice(drawn.indexOf(before), 0, what);
  };
  if (drawn.length) {
    if (f('titleFirst')) moveBefore('Full title', 'Trail Alpha');
    if (f('linkFirst')) moveBefore('page-link', 'First Gamma');
    if (f('stateLast')) moveBefore('First Gamma', 'State Beta');
  }
  const wanted = <T>(key: string): T[] => (vector.expect as any)[key] ?? [];
  const named = recordHere();

  const addresses: Addresses = steps[0]?.record === 'bad-link'
    ? both('javascript:void(0)') : LINKS[steps[0]?.record] ?? { trail: [] };
  const trail = addresses.trail.map(([words, address]) => ({ words, ...judge(address, 'trail', f) }));
  const own = judge(addresses.page, 'page', f);
  const drawnLinks = [...trail, own].flatMap((one) => (one.to ? [one.to] : []));
  const refusedCount = [...trail, own].filter((one) => one.notAllowed).length;
  const lost = refusedCount > 0 && f('losesWords');
  /** What the trail entry and the link to the record's page lead to. */
  const leads = {
    trail: (f('linksSwapped') ? own.to : trail[0]?.to) ?? null,
    page: (f('linksSwapped') ? trail[0]?.to : own.to) ?? null,
  };
  const activatedLinks = activated.flatMap((on) => {
    const to = leads[on];
    return to ? [to] : [];
  });
  // These faulty samples report an unsafe opening as a synthetic observation, never as an eligible destination.
  const simulatedOpening = (f('textScheme') || f('passwordOnly')) && activatedLinks.length > 0;
  // Words of a refused address that open it by `Enter` alone: the click leads nowhere, and they are no link.
  const openedByEnter = f('enterOnRefused') && refusedCount > 0 && activated.length > 0;
  const opened = !f('deadLinks') && (activatedLinks.some(allowedLink) || simulatedOpening || openedByEnter);
  const origins = [
    ...(f('noTrailOrigin') ? [] : trail),
    ...(f('noPageOrigin') ? [] : [own]),
  ].flatMap((one) => (one.to && one.to.origin !== new URL(BASE).origin ? [one.to.origin] : []));
  const linkKeys = {
    saysNotAllowed: refusedCount,
    unsafeLinks: drawnLinks.filter((to) => !allowedLink(to)).length,
    text: wanted<string>('text').filter((words) => !lost && trail.some((one) => one.words === words)),
    keepsPageWords: addresses.page !== undefined && !lost,
    opened,
    openedEveryWay: opened && !f('enterDead'),
    openerAtTarget: opened && f('handsPage'),
    referrerBeyondOrigin: opened && (f('sendsAll')
      || ((f('sendsSameOrigin') || (f('sendsSameOriginPage') && activated.includes('page')))
        && activatedLinks.some((to) => to.origin === new URL(BASE).origin))),
    reached: opened ? activatedLinks[0]?.href ?? null : null,
    requestsToAddress: f('fetches') ? drawnLinks.length : 0,
    linkAddresses: wanted<string>('linkAddresses').filter((address) => drawnLinks.some((to) => to.href === address)),
    unlinkedWords: wanted<string>('unlinkedWords').filter((words) => trail.some((one) => one.words === words && !one.to)),
    originShown: wanted<string>('originShown').filter((origin) => !f('hostOnly') && origins.includes(origin)),
  };
  const isLinkCase = steps[0]?.record in LINKS;

  /** In a case without `own` the sample page sets the example widths; the part's own count for a value that is no length. */
  /** A length in CSS pixels, from pixels or inches; `null` for a value that is no length. */
  const pixels = (value: string) => {
    const parts = /^(\d+(?:\.\d+)?)(px|in)$/.exec(value);
    return parts ? Number(parts[1]) * (parts[2] === 'in' ? 96 : 1) : null;
  };
  const used = f('sizesReadOnce') ? sizesAtOpen : sizes;
  const length = (name: string, example: number, own: number) => {
    const given = f('fixedBreaks') ? undefined : used[name];
    if (given === undefined) return example;
    if (given.endsWith('in')) {
      if (f('unitAsPixels')) return parseFloat(given);
      if (f('unitNoNumber')) return Infinity;
    }
    const known = pixels(given);
    if (known !== null) return known;
    return f('invalidAsZero') ? 0 : own;
  };
  const room = f('byWindow') ? windowWidth : f('roomOnce') ? firstRoom : width;
  const over = f('offByOne') ? 1 : 0;
  /** With no property set by the page, the part's own default counts, if it has one that works. */
  const least = (name: string, example: number, own: number) => {
    if (!steps[0]?.own) return length(name, example, own);
    if (f('noOwnWidth') || (name in sizes && f('noLengthNeverWide'))) return Infinity;
    if (f('ownWidthZero') || (name in sizes && f('invalidAsZero'))) return 0;
    return name === '--detail-pane-min' && f('earlyPane') ? own - 10 : own;
  };
  const form = shown === null ? 'closed' : room >= least('--detail-pane-min', 960, ownWidths.pane) + over ? 'pane'
    : room >= least('--detail-drawer-min', 700, ownWidths.drawer) + over ? 'drawer' : 'sheet';
  const followed = steps.some((step) => ['follow', 'back'].includes(step.do))
    || steps.filter((step) => step.do === 'choose').length > 1;
  const panelWidth = sizes['--detail-width'];
  const layoutKeys = {
    form,
    widthAsSet: !(f('fixedWidth') || (f('sizesReadOnce') && panelWidth !== sizesAtOpen['--detail-width'])
      || (!!panelWidth?.endsWith('in') && (f('unitAsPixels') || f('unitNoNumber')))),
    sameAsUnset: !((f('invalidAsZero') || (f('noLengthNeverWide') && width >= 800))
      && Object.values(sizes).some((value) => pixels(value) === null)),
    listCovered: f('paneOver') || (form !== 'pane' && !f('drawerBeside')),
    panelOverList: f('paneOver') || (form !== 'pane' && !f('drawerBeside') && !f('dimmedBeside')),
    behindDimmed: f('paneOver') || (form !== 'pane' && !f('noDim')),
    atSide: !f('inTheMiddle'),
    atBottom: !f('inTheMiddle'),
    blankBelow: f('sheetFull'),
    listStripInSight: !f('sheetFull'),
    panelRole: f('noRole') ? null : form === 'pane' ? 'region' : 'dialog',
    modal: form === 'pane' ? f('paneModal') : !f('notModal'),
    namedByTitle: !(f('nameFixed') || (f('nameStale') && followed) || (f('nameWaits') && says === 'loading')
      || (form === 'pane' && ((f('paneNameLost') && followed) || (f('paneNameWaits') && says === 'loading')))),
    currentRows: shown === null ? (f('currentAfterClose') && openedFirst !== null ? 1 : 0)
      : f('noCurrent') || f('currentEmpty') ? 0 : f('oldCurrent') && followed ? 2 : 1,
    movedWithSwipe: steps.some((step) => step.do === 'swipe') && (f('edgeFollows') || f('edgeDrags')),
    currentValue: f('currentAsPage') ? 'page' : 'true',
    closeNamed: !f('closeSymbol'),
    sideScroll: f('tooWide'),
    cutOff: f('clipped'),
    tableReached: !f('tableClipped'),
    fieldReachable: !f('underKeyboard'),
    sendReachable: !f('underKeyboard'),
    animated: f('alwaysMoves'),
    deadHandle: f('deadHandle'),
  };
  /** The pieces there are to see: those of the record, the control for the record before and the words. */
  const drawnPieces = () => (shown === null ? ['detail-panel'] : [
    'detail-panel', 'head', 'title', 'close', 'body',
    ...(steps[0]?.record === 'full' ? ['trail', 'state', 'page'] : []),
    ...(backControl() ? ['back'] : []),
    ...(says !== null ? ['message'] : []),
    ...(says === 'failed' ? ['action'] : []),
  ]);
  /** What the panel shows of the ordinary failure of `broken`, whose message the sample page gives. */
  const failureText = steps[0]?.record === 'broken' && f('showsAllErrors') ? 'secret at line 3' : '';
  const elementKeys = {
    dataForm: f('noDataForm') ? null : form,
    formProperty: f('noFormProperty') ? null : form,
    openId: f('noOpenId') ? null : f('firstOpenId') ? openedFirst : shown ?? (f('emptyOpenId') ? '' : null),
    nodeKept,
    abortedReads: wanted<string>('abortedReads').filter(abortedHolds),
    liveReads: wanted<string>('liveReads').filter(liveHolds),
    readAnew: wanted<string>('readAnew').filter(anew),
    changes,
    wentOnTo,
    pieces: f('noPieces') ? [] : wanted<string>('pieces').filter((piece) => drawnPieces().includes(piece)),
    takesColour: !f('fixedColour'),
    wordsHeard: !f('unheard'),
    smallTargets: f('smallTarget') ? 1 : 0,
    lowContrast: f('paleColour') ? 1 : 0,
    ...(steps[0]?.record === 'numbers' ? { text: f('textAsNumber') ? [] : wanted<string>('text') } : {}),
    ...(steps[0]?.record === 'markup' || steps[0]?.record === 'refused' ? {
      text: wanted<string>('text').filter((words) => !(f('titleAsMarkup') && words === '<b>Title</b>') && !f('messageAsMarkup')),
    } : {}),
    noElementFromText: wanted<string>('noElementFromText')
      .filter((tag) => !(f('titleAsMarkup') && tag === 'b') && !(f('messageAsMarkup') && tag === 'em')
        && !(f('markupBeside') && ['s', 'u', 'img'].includes(tag)) && !(f('messageBeside') && tag === 'em')),
    noText: wanted<string>('noText').filter((words) => !failureText.includes(words)),
  };

  return {
    readsBegun: reads.map((one) => ({ id: one.id, shown: one.shown, running: underWay(one) })),
    readsSince: [...new Set(reads.slice(notedAt).map((one) => one.id))],
    failed,
    ...linkKeys,
    ...elementKeys,
    ...layoutKeys,
    focusOn: /^(row:|title$|note$|list$|nothing$)/.test(focus) ? focus : 'other',
    focusBehind: reachedBehind || (width < 960 && shown !== null && !inPanel()),
    placeKept: shown !== null && !(resized && f('startsTop')),
    listPlace: f('listTop') ? 'moved' : 'same',
    rowInSight,
    rowAtEdge,
    listUnmoved: !listMoved,
    shown,
    addressRecord: named,
    fragment: named === null ? '' : `${f('noPrefixWritten') ? '' : prefix}${named}`,
    agrees: shown === named,
    currentRow: marked && !f('noCurrent') && !f('currentEmpty')
      // A row is found by the link that leads to its record: a wrong id has no row.
      && !(odd !== undefined && shown !== null && (!rowThere(shown) || (shown === odd && f('rowByRawId')))) ? shown : null,
    onPageBefore: here() === 'other',
    stepsAdded: at - 1,
    entriesAdded: history.length - 2,
    newTab,
    newTabAddress,
    restKept: !f('restDropped'),
    listDrawn: !(f('recordAlone') && steps[0]?.record !== undefined)
      && !(f('fragmentHidesList') && steps[0]?.fragment !== undefined),
    filterInList: filter,
    filterInAddress: history[at].q || null,
    backControl: backControl(),
    backNamed: backControl() && !f('symbolOnly'),
    panels: shown === null ? 0 : panels,
    asked,
    asking,
    noteText: note,
    regionText: region,
    boxTicked: note === null ? null : box,
    listChoice: note === null ? null : choice,
    fileName: note === null ? null : file,
    readsAfterTyping,
    title,
    contentOf,
    stillLoading: says === 'loading',
    saysFailed: says === 'failed',
    saysNotThere: says === 'not-there',
    retryOffered: says === 'failed' && !f('noRetry'),
    statusHas: wanted<Message>('statusHas').filter((message) => messages.has(message)),
    titleInSight: !(scrolled && f('headScrolls')),
    closeInSight: !(scrolled && f('headScrolls')) && !f('closePushed'),
    listStill: !(scrolled && f('chains')),
    drawnBefore: wanted<string>('drawnBefore').filter((pair) => {
      const [a, b] = pair.split('|').map((word) => drawn.indexOf(word));
      return a >= 0 && b >= 0 && a < b;
    }),
    saysNoValue: !f('emptyLeftOut'),
    pageLink: isLinkCase ? own.to !== null : f('pageLinkAlways') || (drawn.length > 0 && !f('noPageLink')),
  };
}

/** The faulty samples of the contract's first table, by their words, and those given for one way of being right. */
export const earlierSamples: Record<string, Fault> = {
  'closing draws the list again, at its top': 'listTop',
  'every row chosen adds a step': 'rowAdds',
  'in a sheet, a link inside replaces the step': 'linkReplaces',
  'in a pane, a link inside replaces the step': 'linkReplaces',
  'a row chosen after a link replaces only the current step': 'rowReplacesOnly',
  'the focus lands on Close': 'focusClose',
  'opening a pane moves the focus to the title': 'titleAlways',
  'Close adds a step for the list': 'closeAddsList',
  '`Esc` goes back one step only': 'escOneStep',
  'a press beside does nothing': 'besideNothing',
  'the focus goes to the row of the record shown last': 'focusLast',
  'Close calls the browser\'s Back': 'closeIsBack',
  'Close goes back one step only': 'closeIsBack',
  'Close goes back two steps': 'closeBackTwo',
  'a new form opens the record again and adds a step': 'sizeAddsStep',
  'adds an entry and goes back': 'addsAndGoesBack',
  'going back to the narrow form closes the record': 'narrowCloses',
  'the title does not wrap and pushes Close out': 'closePushed',
  'the title is read as markup, which makes a `b` element holding `Title`': 'titleAsMarkup',
  'a `javascript:` address is drawn as a link': 'trailDrawn',
  'the message is read as markup': 'messageAsMarkup',
  'the message of every error is shown': 'showsAllErrors',
  'a record that does not exist stays at "Loading"': 'nobodyLoads',
  'after a record that is not there, the next row does not load': 'stuckAfterMissing',
  '`Esc` in a pane does nothing': 'escNothing',
  'the drawer leaves the page behind reachable': 'behindReachable',
  'the sheet leaves the page behind reachable': 'behindReachable',
  'the trail, the state and the content are also read into elements beside their text': 'markupBeside',
  'the message is shown as text and also read into an element beside it': 'messageBeside',
  'Back is undone: the record is put back into the address': 'backUndone',
  'closing leaves the focus on nothing': 'focusLost',
  'the first record chosen takes the step of the list and adds none': 'rowTakesListStep',
  'a row chosen shows another record than its own': 'wrongRow',
  'closing does not close the panel': 'closeNothing',
  'a change of size closes the record': 'sizeCloses',
  'something is wider than a narrow window': 'tooWide',
  'a text is cut off with no way to reach it': 'clipped',
  'a refused link loses its words': 'losesWords',
  'a failed read stays at loading': 'failStaysLoading',
  'closing goes back past the list, off the page': 'leavesPage',
  'closing draws the rows anew, so that the focus falls to nothing': 'rowsRedrawn',
};

/** The faulty samples of the driver contract, by the words of their line. */
export const samples: Record<string, Fault> = {
  'the part does not ask, and takes the record away': 'neverAsks',
  'keeping is ignored: after either answer the part does what was asked': 'keepIgnored',
  'keeping reads the record again': 'keepReads',
  'keeping adds a step to the history': 'keepStep',
  'discarding does nothing': 'discardNothing',
  'discarding puts the history right and leaves the panel on the screen': 'staysDrawn',
  'discarding adds a step to the history': 'discardStep',
  'the question stays on screen after an answer': 'questionStays',
  'another row adds a step': 'rowAdds',
  'a link inside replaces the step': 'linkReplaces',
  'the question is put twice': 'twice',
  'a field once touched counts as changed': 'touchedCounts',
  'any difference counts, also one the page made': 'anyDifference',
  'the part asks before every closing': 'alwaysAsks',
  '`saved()` is not heard': 'savedNotHeard',
  'what was first shown stays the measure after `saved()`': 'firstStays',
  'editable regions are not watched': 'noRegion',
  '`reload()` reads though text is unsaved': 'reloadReads',
  '`reload()` asks': 'reloadAsks',
  'after a browser Back the question comes up over the list': 'questionOverList',
  'discard goes back to the list, past the record before the link': 'discardToList',
  'a failed read stays at loading': 'failStaysLoading',
  'there is no way to try again': 'noRetry',
  'trying again does nothing': 'retryNothing',
  'trying again closes the panel': 'retryCloses',
  'the words for loading stay when the record is there': 'loadingStays',
  'the answer that comes last is drawn and put in the address, with its row\'s words as the title': 'lastWins',
  'a late answer replaces only the content': 'lateContent',
  'a late answer is drawn when it is for the record shown': 'lateSameId',
  'a late record is drawn when it is for the record shown, and a late failure is not': 'lateSuccessDrawn',
  'only the field changed last says whether there is unsaved text': 'lastFieldOnly',
  'the record\'s own content is left out': 'noContent',
  'an older answer takes away the words for loading': 'olderClears',
  'the title is not the row\'s words while loading': 'noRowTitle',
  'the row\'s words stay as the title': 'rowTitleStays',
  'nothing says that it is loading': 'saysNothing',
  'the words are drawn but are no status message': 'noStatusRole',
  'the whole panel scrolls, head and all': 'headScrolls',
  'scrolling past the end moves the list': 'chains',
  'the title stands above the trail': 'titleFirst',
  'the page link stands above the content': 'linkFirst',
  'the state stands below the content': 'stateLast',
  'an empty state is left out': 'emptyLeftOut',
  'a given page address draws no link': 'noPageLink',
  'a link to the record\'s page is drawn with no address given': 'pageLinkAlways',
  'adds an entry and goes back': 'addsAndGoesBack',
  'a value that is no length is read as not a number, so that no room is wide enough': 'noLengthNeverWide',
  'the default prefix is another than `item-`': 'wrongDefault',
  'the page\'s prefix is ignored: the part reads and writes `item-`': 'prefixIgnored',
  'the part writes the id into the address without the prefix': 'noPrefixWritten',
  'closing does not close the panel': 'closeNothing',
  'a page opened on a record\'s address shows the list alone': 'listAlone',
  'a page opened on a record\'s address shows the record without the list': 'recordAlone',
  'a page opened on a record\'s address takes the record out of it': 'recordDropped',
  'closing from a shared address adds a step': 'sharedCloseAdds',
  'the part takes over a click that asks for a new tab': 'takesNewTab',
  'the address comes back as it was when the steps are taken back': 'oldAddress',
  'the address is written without the rest of it': 'noRest',
  'closing or going back draws the list again from nothing': 'redrawsList',
  'closing hides the panel and leaves the history as it is': 'hidesOnly',
  'Back leaves the panel as it is': 'backIgnored',
  'Back is undone: the record is put back into the address': 'backUndone',
  'Back goes to the list, past the record before the link': 'backToList',
  'after a reload the part forgets which steps it added': 'forgetsSteps',
  'after a reload the part takes the record\'s own step for one it added': 'takesOwn',
  'after a reload the panel is not there': 'goneAfterReload',
  'after a reload there is no way back inside the panel': 'noBackAfterReload',
  'after a reload closing goes back past the list, off the page': 'reloadLeaves',
  'closing goes back past the list, off the page': 'leavesPage',
  'after a browser Back, discarding goes back once more, off the page': 'discardBackTwice',
  'a close request with no key goes back past the list, off the page': 'requestTwice',
  'a close request with no key shows the record before by adding a step': 'requestAdds',
  'discarding after a browser Back shows the record before by adding a step': 'discardAdds',
  'a press beside does nothing': 'besideNothing',
  'keeping forgets that the text is unsaved': 'keepForgets',
  'the address is written again from the filter and the record alone': 'restDropped',
  'a close request with no key replaces the step with the record before': 'requestReplaces',
  'a call of the page takes the record away without asking': 'callsNeverAsk',
  'a Forward is not heard': 'forwardUnheard',
  'the control for the record before is drawn also when there is none': 'backAlways',
  'a row chosen shows another record than its own': 'wrongRow',
  'there is no control for the record before': 'noBackControl',
  'the control for the record before has a sign and no words': 'symbolOnly',
  'the control for the record before adds a step': 'backAdds',
  'the control for the record before changes the record in place of going back': 'backReplaces',
  'the control for the record before goes to the list': 'backGoesToList',
  'the control for the record before goes back two steps': 'backTwo',
  'going back leaves the content of the record it came from': 'contentStays',
  'a link inside opens a second panel on top': 'secondOnLink',
  'another row opens a second panel': 'secondOnRow',
  'a link inside leaves the record in the panel': 'linkStays',
  'another row leaves the record in the panel': 'rowStays',
  'a drag goes back one step only': 'dragOneStep',
  'closing adds a step for the list': 'closeAddsList',
  '`Esc` in a pane does nothing': 'escNothing',
  '`Esc` is heard only in the panel': 'escPanelOnly',
  '`Esc` is heard only in the list': 'escListOnly',
  '`Esc` closes wherever the focus is': 'escAnywhere',
  'the part takes an `Esc` that something else has used': 'escTaken',
  '`Esc` is taken for the platform\'s Back': 'escAsBack',
  'a close request with no key is taken for Close': 'requestAsClose',
  'a close request with no key hides the panel and leaves the history': 'requestHides',
  'a close request with no key does nothing': 'requestNothing',
  '`Esc` is heard anywhere inside what holds the list and the panel': 'escInContainer',
  'a new form starts the content at its top': 'startsTop',
  'a change of size closes the record': 'sizeCloses',
  'a new form reads the record again': 'reReads',
  'a change of size asks about unsaved text': 'sizeAsks',
  'a new form takes the focus to the title': 'titleOnSize',
  'a form that covers leaves the focus behind it': 'stayBehind',
  'a change of size adds a step': 'sizeAddsStep',
  'choosing the open row again leaves the focus on the row': 'reselectStays',
  'choosing the open row again closes the panel': 'reselectCloses',
  'a record that takes another\'s place does not take the focus': 'noTitleOnReplace',
  'every record takes the focus to the title': 'titleAlways',
  'a shared address takes the focus of a pane to the title': 'sharedTitle',
  'closing leaves the focus on nothing': 'focusLost',
  'the focus goes to the row of the record shown last': 'focusLast',
  'closing takes the focus back wherever it was': 'focusAlways',
  'a row that is gone sends the focus to the first row': 'goneToFirst',
  'closing draws the list again, at its top': 'listTop',
  'the list is not scrolled to the row': 'noScroll',
  'the row is scrolled to the middle of the list': 'centres',
  'closing scrolls the list to the row came from also when the focus stays': 'scrollAlways',
  'a refused trail address is drawn as a link': 'trailDrawn',
  'a refused page address is drawn as a link': 'pageDrawn',
  'only `javascript:` is refused': 'onlyJs',
  'the scheme is read from the text, not as the browser reads it': 'textScheme',
  'only an address with a password is refused': 'passwordOnly',
  'the user name and password are cut off and the rest is drawn': 'cutsName',
  'a refused link loses its words': 'losesWords',
  'a refused link leads to the page itself': 'selfLink',
  'every address is refused': 'allRefused',
  'a relative address is not resolved against the page': 'noResolve',
  'an empty address is drawn as a link': 'emptyLinked',
  'an absent address is said to be not allowed': 'absentSaid',
  'an allowed link does nothing': 'deadLinks',
  'the opened page is handed the page': 'handsPage',
  'the whole address of the page is sent as referrer': 'sendsAll',
  'the part fetches the address before it is followed': 'fetches',
  'the origin of a trail link is not shown': 'noTrailOrigin',
  'the origin of the page link is not shown': 'noPageOrigin',
  'only the host is shown, without scheme and port': 'hostOnly',
  '`data-form` is not written': 'noDataForm',
  '`openId` is an empty text when nothing is shown': 'emptyOpenId',
  '`openId` says nothing': 'noOpenId',
  '`openId` keeps the record opened first': 'firstOpenId',
  'the `form` property says nothing': 'noFormProperty',
  'the list is looked for in the document, not in the panel\'s own tree': 'documentOnly',
  'with no `load` the part says that there is no record': 'noLoadNotThere',
  'a `load` given late is not used': 'lateLoadIgnored',
  'on a page opened on an address the part reads all the rows, and then a far one once more': 'allThenFarAgain',
  'on a page opened on an address the part reads all the rows, and names no row as shown for them': 'allUnnamed',
  'on a page opened on an address the part reads all the rows, and a far one twice before it has them all': 'farTwiceAtOpen',
  'on a page opened on an address the part reads the row before that record, and not the record': 'addressUnread',
  'only a promise is read as an answer': 'onlyPromise',
  'only an answer given at once is read': 'onlyAtOnce',
  'what `load` throws is not caught': 'throwUncaught',
  'a failed promise is not caught': 'rejectUncaught',
  '`null` is taken for a failed read': 'noneFails',
  '`null` stays at loading': 'noneLoads',
  'a node is written as its text': 'nodeAsText',
  'no signal is ever aborted': 'neverAborts',
  'every signal is aborted': 'allAborted',
  '`open()` does nothing': 'openNothing',
  '`close()` does nothing': 'closeCallNothing',
  '`close()` hides the panel and leaves the address': 'closeCallHides',
  '`close()` goes back one step only': 'closeCallOne',
  '`markRow()` does nothing': 'noMark',
  'no event is sent': 'noEvents',
  'only the first record is told': 'firstOnly',
  'closing is not told': 'closeUntold',
  'the event does not bubble': 'noBubble',
  'the event is sent again when nothing changes': 'eventAgain',
  'a record opened by its address is not told': 'sharedUntold',
  'a piece has no name': 'noPieces',
  'a colour is written into the part instead of read from its name': 'fixedColour',
  'the words are drawn but kept from assistive technology': 'unheard',
  'a control is smaller than the target size': 'smallTarget',
  'a colour of the part\'s own is too pale': 'paleColour',
  'a text that looks like a number is written as a number': 'textAsNumber',
  'the list is put back where it was when the record was opened': 'listPutBack',
  'the form is picked by the window, not by the room': 'byWindow',
  'the form is picked when the record opens and then kept': 'roomOnce',
  'the widths of the rule page\'s example are written into the part': 'fixedBreaks',
  'a form starts one pixel after its width': 'offByOne',
  'the width given is not used': 'fixedWidth',
  'a value that is no length is taken for zero': 'invalidAsZero',
  'the pane lies over the list and dims it': 'paneOver',
  'nothing behind is dimmed': 'noDim',
  'the drawer stands beside the list': 'drawerBeside',
  'a drawer and a sheet stand clear of the list and only their dimming lies over it': 'dimmedBeside',
  'a part with no width of its own: with none given, no room is wide enough': 'noOwnWidth',
  'a part with no width of its own: with none given, every room is wide enough': 'ownWidthZero',
  'a drawer and a sheet stand in the middle of the window': 'inTheMiddle',
  'the sheet is as high as the window': 'sheetFull',
  'the panel has no role': 'noRole',
  'a drawer and a sheet are not modal': 'notModal',
  'the pane is modal': 'paneModal',
  'the panel has a name of its own and not the title': 'nameFixed',
  'the name stays that of the record opened first': 'nameStale',
  'the panel has no name until the record is read': 'nameWaits',
  'a pane loses its name when another record takes its place': 'paneNameLost',
  'a pane has no name until the record is read': 'paneNameWaits',
  'no row is marked as current': 'noCurrent',
  'the row left stays marked as current': 'oldCurrent',
  'a row stays marked after closing': 'currentAfterClose',
  'the row is marked `page` and not `true`': 'currentAsPage',
  'Close is named by a sign with no letters': 'closeSymbol',
  'something is wider than a narrow window': 'tooWide',
  'a text is cut off with no way to reach it': 'clipped',
  'the Close control is pushed out of a narrow window': 'closePushed',
  'the box of a wide table is cut off': 'tableClipped',
  'the end of the content stays under the keyboard': 'underKeyboard',
  'the panel moves whatever the reader asks for': 'alwaysMoves',
  'a handle is drawn and dragging it changes nothing': 'deadHandle',
  'a gesture that starts at the edge of the screen closes the panel': 'edgeDrags',
  'the panel follows a gesture from the edge of the screen and goes back': 'edgeFollows',
  'a pane comes a few pixels before the width the part declares for it': 'earlyPane',
  'the row of the record shown is marked with an empty value': 'currentEmpty',
  'a panel that marks a row takes every other mark off the list': 'clearsOnMark',
  'a panel that closes takes every mark off the list': 'clearsOnClose',
  'a panel that leaves a record takes its row\'s mark although another panel shows the record': 'dropsShared',
  'a panel does not open on a record that another panel shows': 'oneForEachRecord',
  'a panel notes as its own only a mark that it was the first to add': 'firstOwnsOnly',
  'the mark is written on the row itself and `current` is never set': 'hostMark',
  'a link in a row\'s note is taken for its row': 'noteTaken',
  'a link in a row\'s action is taken for its row': 'actionTaken',
  'the trail entry and the link to the record\'s page lead to each other\'s address': 'linksSwapped',
  'a link opens on a click and not by `Enter`': 'enterDead',
  'the whole address of the page is sent as referrer to its own origin': 'sendsSameOrigin',
  'the link to the record\'s page sends the whole address as referrer to the page\'s own origin': 'sendsSameOriginPage',
  'of two reads of one record only the first is ever aborted': 'abortsFirstOnly',
  'the event is sent on the document and not from the panel': 'eventOnDocument',
  'each event is sent from the panel and once more on the document': 'eventOnDocumentToo',
  'each event is sent and then once more without bubbling': 'eventOnDocumentToo',
  'the event is stopped before it comes up to the document': 'eventStopped',
  'the first read of the record shown last is never given up, and the record is read again beside it': 'firstOfShownLeft',
  'a record opened a second time is not read again': 'readsOnce',
  'a part that reads the next record ahead shows that read and returns before it stops the read of the row left': 'returnsEarly',
  'on a move to the row beside, the read of the row left keeps running': 'leavesRowBeside',
  'on a move to the row before, the read of the row left keeps running': 'leavesRowAfter',
  'on a move to the row before, the read of the chosen record is stopped too': 'stopsRowBefore',
  'closing is told with no id': 'closeWithoutId',
  'closing is told before the address is right': 'toldTooEarly',
  'the part reads eight rows ahead on each side': 'eightAhead',
  'the part reads the first eight rows when the list is first drawn': 'eightAtOpen',
  'the part reads the row under the pointer': 'readsUnderPointer',
  'the part reads a record after closing': 'readsAfterClose',
  'on a page opened on an address the part counts from the first row, not from that record': 'countsFromTheTop',
  'for a record that is not in the list, the part reads the first rows ahead': 'aheadOfUnlisted',
  'a late `load` is used to read every row of the list': 'allOnLateLoad',
  'rows that come later are read as they come, as if they were in the first drawing': 'readsLaterRows',
  'with the row shown filtered out, the part reads on from the place where it stood': 'aheadWhileFiltered',
  'the part reads the row that has the focus': 'readsUnderFocus',
  'a part that reads the next record only once the shown one has come shows a read still under way and returns before it stops the read of the row left': 'lateReturnsEarly',
  'a part that reads the next record only once the shown one has come reads the chosen record again beside a read still under way, and both run': 'lateReadsTwice',
  'a part that reads the next record ahead stops every read and then shows the one it has just stopped': 'showsStopped',
  'a part that reads the next record ahead reads the chosen record again beside that read, and both run': 'readsTwice',
  'a link opens on a click and cannot take the focus': 'enterDead',
  'a link opens on a click and is taken out of the keyboard\'s order': 'enterDead',
  'each event is sent from the panel and once more on the window': 'eventOnDocumentToo',
  '`reload()` does nothing': 'reloadDead',
  'a refused address opens only by `Enter`, on words outside the keyboard\'s order': 'enterOnRefused',
  'the part takes the id as the address writes it, without decoding it': 'idNotDecoded',
  'the part decodes the id of an address twice': 'idDecodedTwice',
  'the part decodes the id as a whole address is decoded, so that a slash stays encoded': 'idDecodedAsAddress',
  'the part looks for a row by the id as it stands, not as its link writes it': 'rowByRawId',
  'the part decodes the id given to `open()` as if it came from an address': 'openDecodes',
  'a fragment without the prefix is taken for a record\'s id': 'prefixNotAsked',
  'a fragment that names no record leaves the page without its list': 'fragmentHidesList',
  'a read two to five rows away is left running, and after a sort the rows are still counted in the first order': 'countsFirstOrder',
  'a row whose title is the page\'s own link is not found': 'ownTitleMissed',
  'the mark is written on the page\'s own title link and not on the row': 'ownTitleLink',
  'after `Esc` in a drawer or a sheet the part does not ask': 'silentOnEsc',
  'keeping leaves the focus on nothing': 'keepDropsFocus',
  'in a drawer the part does not ask before it closes': 'drawerNoAsk',
  'the control for the record before takes the record away without asking': 'backControlNoAsk',
  'boxes to tick are not watched': 'boxUnwatched',
  'lists to choose from are not watched': 'listUnwatched',
  'file fields are not watched': 'fileUnwatched',
  'a width in inches is read as that many pixels': 'unitAsPixels',
  'a width in inches is read as not a number, so that no room is wide enough': 'unitNoNumber',
  'the widths are read when the record opens and then kept': 'sizesReadOnce',
  'a Forward takes the record away without asking': 'forwardTakes',
};
