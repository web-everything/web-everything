/**
 * A small logic model of a detail panel, to check the cases of DP-7 and DP-9 against each other: history, typed text,
 * the question, reads, and a flat picture of what is drawn. It draws nothing, so it shows nothing about a browser.
 * `faults` are the faulty samples of the driver contract; `Kind` names the ways a right part may differ.
 */
import type { ConformanceVector } from '../schema.js';

export type Fault =
  | 'neverAsks' | 'keepIgnored' | 'keepReads' | 'keepStep' | 'discardNothing' | 'staysDrawn' | 'discardStep'
  | 'questionStays' | 'rowAdds' | 'linkReplaces' | 'twice' | 'touchedCounts' | 'anyDifference' | 'alwaysAsks'
  | 'savedNotHeard' | 'firstStays' | 'noRegion' | 'reloadReads' | 'reloadAsks' | 'questionOverList' | 'discardToList'
  | 'failStaysLoading' | 'noRetry' | 'retryNothing' | 'retryCloses' | 'loadingStays' | 'lastWins' | 'lateContent'
  | 'olderClears' | 'noRowTitle' | 'rowTitleStays' | 'saysNothing' | 'noStatusRole' | 'headScrolls' | 'chains'
  | 'noContent' | 'titleFirst' | 'linkFirst' | 'stateLast' | 'emptyLeftOut' | 'noPageLink' | 'pageLinkAlways';

export interface Kind {
  /** Lets a link move and goes back, instead of holding it. */
  movesThenRestores?: boolean;
  /** Has read records before they are chosen. */
  readsAhead?: boolean;
  /** Asks with the browser's own box, under which the page cannot be read. */
  browserBox?: boolean;
}

type Step = Record<string, any> & { do: string };
type Message = 'loading' | 'failed' | 'not-there';

const FULL = ['Trail Alpha', 'Full title', 'State Beta', 'First Gamma', 'Rest Delta', 'page-link'];

/** What a driver would return for the case, or `'not-run'` where the contract says the case has not been run. */
export function runVector(vector: ConformanceVector, fault?: Fault, kind: Kind = {}): Record<string, unknown> | 'not-run' {
  const f = (name: Fault) => fault === name;
  const history: Array<string | null> = [];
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
      history[at] = id;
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

  let discarding = false;
  const leave = () => {
    at = 1;
    if (f('staysDrawn') && discarding) return;
    hide();
    if (f('discardStep') && discarding) history.splice((at += 1), history.length, null);
  };
  const push = (id: string) => history.splice((at += 1), history.length, id);
  const goBack = () => {
    at -= 1;
    const to = history[at];
    if (to === null) hide();
    else if (to !== shown) show(to as string);
  };
  const row = (id: string) => {
    if (shown === null || f('rowAdds')) push(id);
    else history.splice((at = 2), history.length, id);
    show(id);
  };
  const next = () => String(Number(shown) + 1);
  const follow = () => {
    const id = next();
    if (f('linkReplaces')) history[at] = id;
    else push(id);
    show(id);
  };

  for (const step of vector.steps as Step[]) {
    switch (step.do) {
      case 'render':
        history.push('other', step.record ?? null);
        at = 1;
        if (step.record) show(step.record);
        break;
      case 'choose': guard(() => row(step.row)); break;
      case 'follow':
        if (kind.movesThenRestores && mustAsk()) {
          const id = next();
          push(id);
          at -= 1;
          ask(() => { at += 1; show(id); });
        } else guard(follow);
        break;
      case 'close':
        if (f('alwaysAsks')) ask(leave);
        else guard(leave);
        break;
      case 'back':
        if (at === 0) break;
        if (at === 1) { at = 0; break; }
        if (!mustAsk()) goBack();
        else if (f('questionOverList')) { goBack(); asked += 1; asking = true; goOn = () => {}; }
        else ask(f('discardToList') ? leave : goBack);
        break;
      case 'type':
        if (note === null) break;
        touched.add(step.into);
        if (step.into === 'note') note = step.text;
        else region = step.text;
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

  const drawn = vector.steps[0] && (vector.steps[0] as Step).record === 'full' ? [...FULL] : [];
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
  return {
    shown,
    addressRecord: history[at] === 'other' ? null : history[at],
    currentRow: shown,
    onPageBefore: history[at] === 'other',
    stepsAdded: at - 1,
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
};
