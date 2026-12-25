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
  | 'failStaysLoading' | 'noRetry' | 'retryNothing' | 'retryCloses' | 'loadingStays' | 'lastWins' | 'lateContent'
  | 'olderClears' | 'noRowTitle' | 'rowTitleStays' | 'saysNothing' | 'noStatusRole' | 'headScrolls' | 'chains'
  | 'noContent' | 'titleFirst' | 'linkFirst' | 'stateLast' | 'emptyLeftOut' | 'noPageLink' | 'pageLinkAlways'
  | 'wrongDefault' | 'prefixIgnored' | 'noPrefixWritten' | 'closeNothing' | 'listAlone' | 'recordAlone' | 'recordDropped'
  | 'sharedCloseAdds' | 'takesNewTab' | 'oldAddress' | 'noRest' | 'redrawsList' | 'hidesOnly' | 'backIgnored'
  | 'backUndone' | 'backToList' | 'forgetsSteps' | 'takesOwn' | 'goneAfterReload' | 'noBackAfterReload'
  | 'reloadLeaves' | 'forwardUnheard'| 'backAlways' | 'wrongRow' | 'noBackControl' | 'symbolOnly' | 'backAdds' | 'backReplaces'
  | 'backGoesToList' | 'contentStays' | 'backTwo' | 'secondOnLink' | 'secondOnRow' | 'linkStays' | 'rowStays'
  | 'dragOneStep' | 'closeAddsList' | 'escNothing' | 'escPanelOnly' | 'escListOnly' | 'escAnywhere' | 'escTaken'
  | 'escAsBack' | 'requestAsClose' | 'requestHides' | 'requestNothing' | 'addsAndGoesBack';

export interface Kind {
  /** Has read records before they are chosen. */
  readsAhead?: boolean;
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
}

type Step = Record<string, any> & { do: string };
type Message = 'loading' | 'failed' | 'not-there';
/** One entry of the history: the other page, the list (`id` null) or a record, and the filter in its query. */
type Entry = { id: string | null; q: string };

const FULL = ['Trail Alpha', 'Full title', 'State Beta', 'First Gamma', 'Rest Delta', 'page-link'];

/** What a driver would return for the case, or `'not-run'` where the contract says the case has not been run. */
export function runVector(vector: ConformanceVector, fault?: Fault, kind: Kind = {}): Record<string, unknown> | 'not-run' {
  const f = (name: Fault) => fault === name;
  const steps = vector.steps as Step[];
  if (kind.noDrag && steps.some((step) => step.do === 'close' && step.with === 'drag')) return 'not-run';
  if (kind.noDevice && steps.some((step) => step.do === 'dismiss')) return 'not-run';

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
  let goOn = () => {};
  let readsAfterTyping = 0;
  let base: Array<string | null> = [null, null];
  const touched = new Set<string>();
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
  let panels = 1;
  let reloaded = false;

  const entry = (id: string | null): Entry => ({ id, q: filter });
  const here = () => history[at].id;
  const recordHere = () => (here() === 'other' ? null : here());
  /** The record is the first step of the list page: a shared address. */
  const shared = () => history[1].id !== null;
  /** The page's prefix is not the one the part reads, so a row link moves the address and opens nothing. */
  const blind = () => (f('wrongDefault') && !prefixGiven) || (f('prefixIgnored') && prefixGiven);

  const tell = (message: Message) => {
    says = message;
    if (!f('noStatusRole')) messages.add(message);
  };
  const fresh = () => { base = [note, region]; touched.clear(); };
  const unsaved = () => {
    if (shown === null) return false;
    return [note, region].some((now, i) => {
      const name = i === 0 ? 'note' : 'region';
      if (name === 'region' && f('noRegion')) return false;
      if (f('touchedCounts')) return touched.has(name);
      return (f('anyDifference') || touched.has(name)) && now !== base[i];
    });
  };
  const hide = () => { shown = title = note = region = contentOf = null; says = null; fresh(); };

  const answer = (id: string, what: string) => {
    if (id !== shown) {
      if (f('lateContent') && what === 'record') contentOf = id;
      if (f('olderClears')) says = null;
      if (!f('lastWins')) return;
      shown = id;
      history[at].id = id;
      title = `Job ${id}`;
      contentOf = note = region = null;
    }
    if (what === 'record') {
      says = f('loadingStays') ? 'loading' : null;
      if (!f('rowTitleStays')) title = `Report on job ${id}`;
      contentOf = f('noContent') ? null : id;
      note = 'old note';
      region = 'old text';
      fresh();
    } else if (what === 'failure') {
      tell(f('failStaysLoading') ? 'loading' : 'failed');
    } else {
      tell('not-there');
    }
  };
  const read = (id: string) => {
    readsAfterTyping += 1;
    title = f('noRowTitle') ? 'Loading' : `Job ${id}`;
    note = region = contentOf = null;
    says = null;
    fresh();
    if (!f('saysNothing')) tell('loading');
    if (mode === 'held') held.push(id);
    else answer(id, id === 'nobody' ? 'nobody' : mode === 'failing' ? 'failure' : 'record');
  };
  const show = (id: string) => {
    shown = id;
    if (width < 960) focus = 'title';
    if (kind.readsAhead && /^\d+$/.test(id)) {
      if (mode !== 'normal') unread = true;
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
    else if (reloaded && f('takesOwn') && shared()) at -= 1;
    else if (reloaded && f('reloadLeaves')) at = 0;
    else if (f('closeAddsList') || (f('sharedCloseAdds') && shared())) {
      history.splice((at += 1), history.length, entry(null));
    } else {
      at = 1;
      history[at].id = null;
    }
    keepRest();
    if (f('staysDrawn') && discarding) return;
    hide();
    if (f('discardStep') && discarding) history.splice((at += 1), history.length, entry(null));
  };
  const push = (id: string) => history.splice((at += 1), history.length, entry(id));
  const goBack = () => {
    const before = contentOf;
    at -= 1;
    const to = recordHere();
    keepRest();
    if (to === null) hide();
    else if (to !== shown) {
      show(to);
      if (f('contentStays')) contentOf = before;
    }
  };
  const row = (chosen: string) => {
    const id = f('wrongRow') ? String(Number(chosen) + 1) : chosen;
    if (blind()) return void push(chosen);
    const open = shown !== null;
    if (open && f('secondOnRow')) panels = 2;
    if (!open || f('rowAdds')) push(id);
    else history.splice((at = shared() ? 1 : 2), history.length, entry(id));
    if (open && f('addsAndGoesBack')) { push(id); at -= 1; }
    if (open && f('rowStays')) return;
    focus = `row:${chosen}`;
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
    if (width >= 960) {
      const inPanel = focus === 'tool' || focus === 'close' || focus === 'panel-field' || focus === 'title';
      const inList = focus.startsWith('row:') || focus === 'list-tool' || focus === 'list-field';
      if (focus === 'elsewhere' && !f('escAnywhere')) return;
      if (f('escNothing')) return;
      if (f('escPanelOnly') && !inPanel) return;
      if (f('escListOnly') && !inList) return;
    }
    if (f('escAsBack')) goBack();
    else guard(leave);
  };
  const open = (id: string | null) => {
    if (id === null) return;
    if (f('listAlone') || blind()) return;
    show(id);
    if (f('recordDropped')) history[at].id = null;
  };

  for (const step of steps) {
    switch (step.do) {
      case 'render':
        width = step.width;
        prefixGiven = step.prefix !== undefined;
        prefix = step.prefix ?? 'item-';
        history.push({ id: 'other', q: '' }, entry(step.record ?? null));
        at = 1;
        if (kind.listUnderShared && step.record) {
          history[1].id = null;
          history.push(entry(step.record));
          at = 2;
        }
        open(step.record ?? null);
        break;
      case 'choose':
        if ((step.with === 'new-tab' || step.with === 'middle') && !f('takesNewTab')) {
          newTab = f('listAlone') ? null : step.row;
          break;
        }
        guard(() => row(step.row));
        break;
      case 'follow':
        if (shown !== null) guard(follow);
        break;
      case 'close':
        if (step.with === 'Escape') {
          if (f('alwaysAsks')) ask(leave);
          else escape();
        } else if (step.with === 'drag' && f('dragOneStep')) goBack();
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
        else ask(f('discardToList') ? leave : goBack);
        break;
      case 'panel-back': panelBack(); break;
      case 'forward': {
        if (at === history.length - 1) break;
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
        if (id !== null && !f('goneAfterReload')) show(id);
        break;
      }
      case 'dismiss':
        if (f('requestAsClose')) leave();
        else if (f('requestHides')) hide();
        else if (!f('requestNothing')) goBack();
        break;
      case 'focus': focus = step.to; break;
      case 'type':
        if (step.into === 'filter') {
          filter = step.text;
          history[at].q = filter;
          focus = 'list-field';
          break;
        }
        if (note === null) break;
        touched.add(step.into);
        if (step.into === 'note') note = step.text;
        else region = step.text;
        focus = 'panel-field';
        readsAfterTyping = 0;
        break;
      case 'page-sets': note = step.text; break;
      case 'call':
        if (step.call === 'saved') {
          if (f('savedNotHeard')) break;
          if (f('firstStays')) touched.clear();
          else fresh();
        } else if (!unsaved() || f('reloadReads')) read(shown as string);
        else if (f('reloadAsks')) ask(() => {});
        break;
      case 'decide': {
        if (!asking) break;
        const then = goOn;
        if (!f('questionStays')) asking = false;
        if (step.with === 'keep' && !f('keepIgnored')) {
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
      case 'answer-read':
        for (const id of held.filter((x) => x === step.row)) answer(id, step.with);
        break;
      case 'retry':
        if (says !== 'failed' || f('noRetry') || f('retryNothing')) break;
        if (f('retryCloses')) leave();
        else read(shown as string);
        break;
      case 'scroll-content': scrolled = true; break;
      default: throw new Error(`no step ${step.do}`);
    }
  }
  if (unread) return 'not-run';
  if (kind.browserBox && asking && vector.id.startsWith('detail-panel/unsaved/restore-before-confirmation/')) return 'not-run';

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
  return {
    shown,
    addressRecord: named,
    fragment: named === null ? '' : `${f('noPrefixWritten') ? '' : prefix}${named}`,
    agrees: shown === named,
    currentRow: shown,
    onPageBefore: here() === 'other',
    stepsAdded: at - 1,
    entriesAdded: history.length - 2,
    newTab,
    listDrawn: !(f('recordAlone') && steps[0]?.record !== undefined),
    filterInList: filter,
    filterInAddress: history[at].q || null,
    backControl: backControl(),
    backNamed: backControl() && !f('symbolOnly'),
    panels: shown === null ? 0 : panels,
    asked,
    asking,
    noteText: note,
    regionText: region,
    readsAfterTyping,
    title,
    contentOf,
    stillLoading: says === 'loading',
    saysFailed: says === 'failed',
    saysNotThere: says === 'not-there',
    retryOffered: says === 'failed' && !f('noRetry'),
    statusHas: wanted<Message>('statusHas').filter((message) => messages.has(message)),
    titleInSight: !(scrolled && f('headScrolls')),
    closeInSight: !(scrolled && f('headScrolls')),
    listStill: !(scrolled && f('chains')),
    drawnBefore: wanted<string>('drawnBefore').filter((pair) => {
      const [a, b] = pair.split('|').map((word) => drawn.indexOf(word));
      return a >= 0 && b >= 0 && a < b;
    }),
    saysNoValue: !f('emptyLeftOut'),
    pageLink: f('pageLinkAlways') || (drawn.length > 0 && !f('noPageLink')),
  };
}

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
};
