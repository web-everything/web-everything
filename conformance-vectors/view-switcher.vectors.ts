/**
 * Behavioral conformance vectors for the view switcher, a row of links that folds behind one button (VS-1 to VS-11).
 * Steps and keys: `view-switcher-harness-contract.md`.
 */
import type { ConformanceStep, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/view-switcher';

type Attributes = Record<string, string | boolean | null>;
type View = {
  id: string; words: string; current?: boolean; hidden?: boolean; notice?: string; as?: 'other'; wrapped?: number;
  opens?: 'new-tab'; takesFocus?: boolean; cancels?: boolean;
};
type Room = 'wide' | 'just' | 'short' | 'small';
type Page = {
  room?: Room; inside?: 'dialog'; at?: 'edge' | 'clipped'; width?: 'narrow'; text?: 'large'; script?: 'off';
  around?: 'cancels';
  outOfSight?: true;
};
type Held = 'Control' | 'Shift';

const overview: View = { id: 'overview', words: 'Overview' };
const activity: View = { id: 'activity', words: 'Activity' };
const errors: View = { id: 'errors', words: 'Errors' };
const history: View = { id: 'history', words: 'History' };
const files: View = { id: 'files', words: 'Files' };
const settings: View = { id: 'settings', words: 'Settings' };
const note: View = { id: 'note', words: 'Updated today', as: 'other' };
const current = (view: View): View => ({ ...view, current: true });
const three = [overview, current(activity), errors];
const six = [overview, activity, current(errors), history, files, settings];
/** Six views of which none is current. */
const plain = [overview, activity, errors, history, files, settings];
const long: View = { id: 'long', words: 'Messages that are still waiting for somebody to answer them this week' };
const many: View[] = [
  'Everything that happened', 'Waiting for an answer', 'Sent back to the sender', 'Given to somebody else',
  'Closed during this month', 'Closed before this month', 'Set aside for later', 'Marked for a second look',
  'Copied from another place', 'Removed from the list',
].map((words, at) => ({ id: `long-${at + 1}`, words }));

const switcher = (views: View[] = three, page: Page = {}, attributes: Attributes = { label: 'Views' }): ConformanceStep =>
  ({ do: 'render', part: 'view-switcher', attributes, views, ...page });

/** Views in a place where the button stands, whatever comes or goes. */
const folded = (views: View[] = six, page: Page = {}) => switcher(views, { room: 'small', ...page });

const tab: ConformanceStep = { do: 'tab' };
const backTab: ConformanceStep = { do: 'back-tab' };
const press = (on: string, held?: Held): ConformanceStep => ({ do: 'press', on, ...(held ? { held } : {}) });
type Key = 'Enter' | 'Escape' | 'ArrowDown' | 'ArrowRight' | 'ArrowUp' | 'ArrowLeft';
const key = (name: Key): ConformanceStep => ({ do: 'key', key: name });
const room = (to: Room): ConformanceStep => ({ do: 'room', to });
const textSize: ConformanceStep = { do: 'text', to: 'large' };
const typeface: ConformanceStep = { do: 'typeface', to: 'wide' };
const add = (view: View): ConformanceStep => ({ do: 'add', view });
const remove = (id: string): ConformanceStep => ({ do: 'remove', id });
const reword = (id: string, words: string): ConformanceStep => ({ do: 'reword', id, words });
const hide = (id: string, to: boolean): ConformanceStep => ({ do: 'hide', id, to });
const mark = (id: string | null): ConformanceStep => ({ do: 'current', id });
const notice = (id: string, words: string | null): ConformanceStep => ({ do: 'notice', id, words });
const read = (...of: string[]): ConformanceStep => ({ do: 'read', of });
const setOpen = (to: boolean): ConformanceStep => ({ do: 'set', property: 'open', to });
const callFocus: ConformanceStep = { do: 'call', method: 'focus' };
const callFocusInPlace: ConformanceStep = { do: 'call', method: 'focus', options: { preventScroll: true } };
const clear: ConformanceStep = { do: 'clear' };
const takeOut: ConformanceStep = { do: 'take-out' };
const putBack: ConformanceStep = { do: 'put-back' };

/** An `open-change`, as its `open` and `reason`. */
type Reason = 'button' | 'escape' | 'outside' | 'focus' | 'link' | 'room';
const opened = { open: true, reason: 'button' };
const closed = (reason: Reason) => ({ open: false, reason });

const ids = (views: View[]) => views.map((v) => v.id);
const onButton = (view: string, place: number, of: number) => ({ views: [view], numbers: [place, of] });

const one = (id: string, steps: ConformanceStep[], expect: Record<string, unknown>) => {
  const deep = Object.keys(expect).filter((k) => typeof expect[k] === 'object' && expect[k] !== null);
  return {
    id: `view-switcher/views/${id}`,
    contract,
    steps,
    expect: { ...expect, matchers: Object.fromEntries(deep.map((k) => [k, 'deep-equal' as const])) },
    observeVia: Object.keys(expect),
  };
};

export const viewSwitcherSuite: ConformanceVectorSuite = {
  standard: 'view-switcher',
  contract,
  vectors: [
    // VS-1 Links.
    one('a-named-row-of-the-pages-links', [switcher()], {
      form: 'row', rowFault: 'none', landmark: 'Views', links: ids(three),
      linkNames: ['Overview', 'Activity', 'Errors'], currentTold: ['activity'], menuOrTab: [], buttonTold: false,
      warned: false,
    }),
    one('tab-goes-through-the-row-and-the-arrows-do-nothing', [
      switcher(), tab, read('focused'), tab, read('focused'), key('ArrowRight'), key('ArrowDown'), read('focused'), tab,
      read('focused'), tab,
    ], {
      readings: [{ focused: 'overview' }, { focused: 'activity' }, { focused: 'activity' }, { focused: 'errors' }],
      keysLeft: [true, true], focused: 'after',
    }),
    one('no-label-warns', [switcher(three, {}, {})], { warned: true, form: 'row' }),
    one('an-element-that-is-no-link', [folded([overview, activity, note, current(errors)]), press('button')], {
      links: ['overview', 'activity', 'errors'], kept: ['note'], warned: true,
      buttonShows: onButton('errors', 3, 3),
    }),
    one('a-link-inside-wrappers', [switcher([overview, { ...current(activity), wrapped: 1 }, { ...errors, wrapped: 2 }])], {
      links: ids(three), currentTold: ['activity'], warned: false,
    }),
    one('one-view-is-a-row', [switcher([current(overview)])], {
      form: 'row', landmark: 'Views', links: ['overview'], buttonTold: false,
    }),
    one('one-view-is-a-row-even-where-it-is-tight', [switcher([current(overview)], { room: 'short' })], {
      form: 'row', buttonTold: false,
    }),
    one('no-view-is-nothing', [
      switcher([current(overview), activity]), read('form', 'landmark'), remove('overview'), remove('activity'),
    ], { readings: [{ form: 'row', landmark: 'Views' }], form: 'none', landmark: null }),
    one('without-script-a-row-that-wraps', [switcher(six, { script: 'off', room: 'short' })], {
      form: 'row', rowFault: 'wrap', links: ids(six),
    }),

    // VS-2 Following.
    one('a-link-is-followed-and-nothing-else-happens', [switcher(), press('errors'), press('overview', 'Control')], {
      clicks: ['errors', 'overview'], followed: ['errors', 'overview in a new tab'], cancelledBefore: [],
      markedByPage: ['activity'], events: [],
    }),

    // VS-3 One form or the other.
    one('a-row-that-just-fits', [switcher(six, { room: 'just' })], {
      form: 'row', rowFault: 'none', buttonTold: false, settled: true,
    }),
    one('a-row-that-just-does-not-fit', [switcher(six, { room: 'short' })], { form: 'button', rowFault: null, buttonTold: true, settled: true }),
    one('the-room-shrinks-and-grows', [
      switcher(six), read('form'), room('short'), read('form'), room('wide'),
    ], { readings: [{ form: 'row' }, { form: 'button' }], form: 'row', rowFault: 'none' }),
    one('larger-text', [switcher(six, { room: 'just' }), read('form'), textSize], {
      readings: [{ form: 'row' }], form: 'button',
    }),
    one('a-wider-typeface', [switcher(six, { room: 'just' }), read('form'), typeface], {
      readings: [{ form: 'row' }], form: 'button',
    }),
    one('a-longer-name', [switcher(six, { room: 'just' }), read('form'), reword('files', 'Files and attachments')], {
      readings: [{ form: 'row' }], form: 'button',
    }),
    one('a-view-added-to-a-row-that-fits', [switcher(three, { room: 'just' }), read('form'), add(history)], {
      readings: [{ form: 'row' }], form: 'button',
    }),
    one('a-view-removed-from-the-button-so-that-the-row-fits', [
      switcher(six, { room: 'just' }), add(long), read('form'), remove('long'),
    ], { readings: [{ form: 'button' }], form: 'row', rowFault: 'none' }),
    one('the-same-width-twice', [
      switcher(six), room('short'), read('form'), room('wide'), read('form'), room('short'), read('form'), room('wide'),
    ], { readings: [{ form: 'button' }, { form: 'row' }, { form: 'button' }], form: 'row', settled: true }),

    // VS-4 Button.
    one('the-button-says-name-place-and-number', [folded(), read('expanded'), press('button')], {
      buttonTold: true, buttonShows: onButton('errors', 3, 6), buttonSays: onButton('errors', 3, 6),
      readings: [{ expanded: false }], expanded: true,
    }),
    one('the-button-without-a-current-view', [folded(plain)], {
      buttonShows: { views: [], numbers: [6] }, buttonSays: { views: [], numbers: [6] },
      labelOnButton: { shown: true, said: true },
    }),
    one('a-hidden-view-is-not-counted', [
      folded([overview, { ...activity, hidden: true }, current(errors), history, files, settings]), press('button'),
    ], {
      buttonShows: onButton('errors', 2, 5), buttonSays: onButton('errors', 2, 5),
      links: ['overview', 'errors', 'history', 'files', 'settings'],
    }),
    one('a-name-longer-than-the-place', [folded([overview, current(long), errors])], {
      form: 'button', nameWhole: true, inPlace: true,
    }),

    one('words-with-markup-in-them-stay-words', [
      switcher(
        [current({ ...activity, words: '<u>Activity</u>' }), { ...errors, notice: '<i>2</i> new' }],
        { room: 'small' }, { label: '<b>Views</b>' },
      ),
      read('buttonShows', 'buttonSays', 'noticeShown', 'noticeSaid', 'noElement'), mark(null), press('button'),
    ], {
      readings: [{
        buttonShows: { views: ['activity', 'errors'], numbers: [1, 2] },
        buttonSays: { views: ['activity', 'errors'], numbers: [1, 2] },
        noticeShown: ['errors'], noticeSaid: ['errors'], noElement: ['u', 'i', 'b'],
      }],
      shown: true, labelOnButton: { shown: true, said: true }, linkNames: ['<u>Activity</u>', 'Errors <i>2</i> new'],
      noElement: ['u', 'i', 'b'],
    }),

    // VS-5 List.
    one('the-list-has-every-view', [folded(), tab, read('shown'), press('button')], {
      readings: [{ shown: false }], shown: true, links: ids(six), currentTold: ['errors'], currentMarked: ['errors'],
      menuOrTab: [], focused: 'button',
    }),
    one('tab-goes-into-the-list-and-the-arrows-do-nothing', [
      folded(), tab, press('button'), read('focused'), key('ArrowDown'), read('focused'), tab, read('focused'),
      key('ArrowDown'), key('ArrowRight'), read('focused'), tab,
    ], {
      readings: [{ focused: 'button' }, { focused: 'button' }, { focused: 'overview' }, { focused: 'overview' }],
      keysLeft: [true, true, true], focused: 'activity', shown: true,
    }),

    // VS-6 Close.
    one('escape-closes-the-list-only', [
      folded(six, { inside: 'dialog' }), tab, press('button'), tab, read('shown', 'outerOpen', 'focused'), key('Escape'),
    ], {
      readings: [{ shown: true, outerOpen: true, focused: 'overview' }], shown: false, expanded: false, outerOpen: true,
      focused: 'button',
    }),
    one('a-press-beside-closes', [folded(), tab, press('button'), tab, read('shown'), press('beside')], {
      readings: [{ shown: true }], shown: false, expanded: false, focused: 'beside',
    }),
    one('tab-out-at-the-end-closes', [
      folded([overview, current(activity), errors]), tab, press('button'), tab, tab, tab, read('shown', 'focused'), tab,
    ], { readings: [{ shown: true, focused: 'errors' }], shown: false, expanded: false, focused: 'after' }),
    one('back-tab-out-at-the-start-closes', [
      folded(), tab, press('button'), tab, backTab, read('shown', 'focused'), backTab,
    ], { readings: [{ shown: true, focused: 'button' }], shown: false, expanded: false, focused: 'before' }),
    one('following-a-link-closes', [folded(), tab, press('button'), read('shown'), press('history')], {
      readings: [{ shown: true }], clicks: ['history'], focusAtClick: ['button'], followed: ['history'], shown: false,
      expanded: false, focused: 'button', cancelledBefore: [], markedByPage: ['errors'],
      events: [opened, closed('link')],
    }),
    one('the-focus-that-the-page-moved-after-a-link', [
      folded([overview, current(activity), { ...errors, takesFocus: true }]), tab, press('button'), tab, tab, tab,
      read('shown', 'focused'), key('Enter'),
    ], {
      readings: [{ shown: true, focused: 'errors' }], clicks: ['errors'], focusAtClick: ['button'], shown: false,
      focused: 'field',
    }),
    one('a-modifier-leaves-the-list-open', [
      folded(), press('button'), read('shown'), press('history', 'Control'), press('files', 'Shift'),
    ], {
      readings: [{ shown: true }], followed: ['history in a new tab', 'files in a new window'],
      clicks: ['history', 'files'], shown: true, expanded: true, cancelledBefore: [],
    }),
    one('a-link-that-opens-in-a-new-tab-leaves-the-list-open', [
      folded([overview, current(activity), { ...errors, opens: 'new-tab' }]), press('button'), read('shown'),
      press('errors'),
    ], { readings: [{ shown: true }], followed: ['errors in a new tab'], clicks: ['errors'], shown: true }),
    one('a-click-that-the-page-cancels', [
      folded([overview, current(activity), { ...errors, cancels: true }]), press('button'), read('shown'),
      press('errors'),
    ], {
      readings: [{ shown: true }], clicks: ['errors'], followed: [], focusAtClick: ['button'], focused: 'button',
      shown: false, cancelledBefore: [], markedByPage: ['activity'], events: [opened, closed('link')],
    }),
    one('opening-and-closing-sends-events-in-order', [
      folded(), tab, press('button'), read('shown'), key('Escape'), press('button'), press('beside'),
    ], {
      readings: [{ shown: true }], shown: false, events: [opened, closed('escape'), opened, closed('outside')],
      markedByPage: ['errors'],
    }),

    // VS-7 Marks.
    one('a-notice-on-another-view', [
      folded([overview, current(activity), errors]), read('noticeShown', 'noticeSaid'), notice('errors', '2 new'),
    ], {
      readings: [{ noticeShown: [], noticeSaid: [] }], noticeShown: ['errors'], noticeSaid: ['errors'],
    }),
    one('a-notice-on-the-current-view', [
      folded([overview, { ...current(activity), notice: '3 late' }, errors]),
    ], { form: 'button', noticeShown: [], noticeSaid: [] }),
    one('notices-on-two-views', [
      folded([current(overview), { ...activity, notice: '3 late' }, { ...errors, notice: '2 new' }]),
    ], {
      noticeSum: { shown: { named: 1, more: 1 }, said: { named: 1, more: 1 } },
      noticeShown: ['activity'], noticeSaid: ['activity'],
    }),
    one('a-notice-on-a-view-that-the-page-hides', [
      folded([current(overview), { ...activity, notice: '3 late' }, { ...errors, notice: '2 new' }]),
      read('noticeShown', 'noticeSaid', 'noticeSum'), hide('activity', true),
    ], {
      readings: [{
        noticeShown: ['activity'], noticeSaid: ['activity'],
        noticeSum: { shown: { named: 1, more: 1 }, said: { named: 1, more: 1 } },
      }],
      noticeShown: ['errors'], noticeSaid: ['errors'],
      noticeSum: { shown: { named: 1, more: 0 }, said: { named: 1, more: 0 } },
    }),
    one('a-notice-that-goes-again', [
      folded([current(overview), activity, { ...errors, notice: '2 new' }]), read('noticeShown', 'noticeSaid'),
      notice('errors', null),
    ], {
      readings: [{ noticeShown: ['errors'], noticeSaid: ['errors'] }], noticeShown: [], noticeSaid: [],
    }),
    one('a-notice-in-the-row-adds-nothing', [switcher([current(overview), activity, { ...errors, notice: '2 new' }])], {
      form: 'row', adds: false,
    }),

    // VS-8 Changes.
    one('a-view-added-while-closed', [folded(), read('buttonShows'), add(long)], {
      readings: [{ buttonShows: onButton('errors', 3, 6) }], buttonShows: onButton('errors', 3, 7),
    }),
    one('a-view-removed-while-closed', [folded(), read('buttonShows'), remove('overview')], {
      readings: [{ buttonShows: onButton('errors', 3, 6) }], buttonShows: onButton('errors', 2, 5),
    }),
    one('a-view-hidden-and-shown-again', [
      folded(), read('buttonShows'), hide('activity', true), read('buttonShows'), hide('activity', false),
    ], {
      readings: [{ buttonShows: onButton('errors', 3, 6) }, { buttonShows: onButton('errors', 2, 5) }],
      buttonShows: onButton('errors', 3, 6),
    }),
    one('the-current-view-renamed', [
      folded(), read('nameNow'), reword('errors', 'Faults'),
    ], { readings: [{ nameNow: ['Errors'] }], nameNow: ['Faults'] }),
    one('another-view-becomes-the-current-one', [folded(), read('buttonShows'), mark('files')], {
      readings: [{ buttonShows: onButton('errors', 3, 6) }], buttonShows: onButton('files', 5, 6),
      markedByPage: ['files'],
    }),
    one('views-that-change-while-the-list-is-open', [
      folded(), press('button'), read('shown', 'links'), add(long), remove('overview'), hide('activity', true),
      reword('history', 'Past'), mark('files'),
    ], {
      readings: [{ shown: true, links: ids(six) }], shown: true,
      links: ['errors', 'history', 'files', 'settings', 'long'],
      linkNames: ['Errors', 'Past', 'Files', 'Settings', long.words], currentMarked: ['files'],
      buttonShows: onButton('files', 3, 5),
    }),
    one('the-row-folds-while-a-link-has-the-focus', [switcher(six), tab, read('focused'), room('short')], {
      readings: [{ focused: 'overview' }], form: 'button', focused: 'button',
    }),
    one('the-row-comes-back-at-the-current-view', [folded(), tab, read('focused'), room('wide')], {
      readings: [{ focused: 'button' }], form: 'row', focused: 'errors',
    }),
    one('the-row-comes-back-without-a-current-view', [folded(plain), tab, read('focused'), room('wide')], {
      readings: [{ focused: 'button' }], form: 'row', focused: 'overview',
    }),
    one('the-row-comes-back-while-a-link-in-the-list-has-the-focus', [
      folded(), tab, press('button'), tab, read('form', 'focused'), room('wide'),
    ], { readings: [{ form: 'button', focused: 'overview' }], form: 'row', focused: 'overview' }),
    one('the-focus-elsewhere-stays', [
      switcher(six), press('field'), room('short'), read('form', 'focused'), room('wide'),
    ], { readings: [{ form: 'button', focused: 'field' }], form: 'row', focused: 'field' }),
    one('the-link-with-the-focus-is-removed', [switcher(), tab, tab, read('focused'), remove('activity')], {
      readings: [{ focused: 'activity' }], links: ['overview', 'errors'], focused: 'errors',
    }),
    one('the-last-link-with-the-focus-is-removed', [switcher(), tab, tab, tab, read('focused'), remove('errors')], {
      readings: [{ focused: 'errors' }], links: ['overview', 'activity'], focused: 'activity',
    }),
    one('the-link-with-the-focus-is-hidden-in-the-list', [
      folded(), tab, press('button'), tab, tab, read('focused'), hide('activity', true),
    ], { readings: [{ focused: 'activity' }], shown: true, focused: 'errors' }),
    one('two-current-views', [folded([overview, current(activity), current(errors)]), press('button')], {
      warned: true, buttonShows: onButton('activity', 2, 3), currentMarked: ['activity'],
      markedByPage: ['activity', 'errors'],
    }),

    // VS-9 Place.
    one('near-the-edge-of-the-window', [folded(many, { at: 'edge' }), press('button')], {
      shown: true, pageMoved: false, inWindow: true, reachable: ids(many),
    }),
    one('inside-something-that-cuts-off', [folded(many, { at: 'clipped' }), press('button')], {
      shown: true, pageMoved: false, reachable: ids(many),
    }),
    one('a-narrow-window-with-many-views', [switcher(many, { width: 'narrow', text: 'large' }), press('button')], {
      form: 'button', shown: true, inWindow: true, reachable: ids(many),
    }),

    // VS-10 Shared.
    one('the-part-names-for-styling', [
      switcher(six), read('parts'), room('short'), press('button'),
    ], { readings: [{ parts: ['row'] }], shown: true, parts: ['button', 'list'] }),
    one('the-size-of-a-control', [folded(), press('button')], { shown: true, smallTargets: [] }),

    // VS-11 State and event.
    one('the-button-sends-an-event-at-each-change', [
      folded(), press('button'), read('shown', 'open', 'events'), press('button'),
    ], {
      readings: [{ shown: true, open: true, events: [opened] }], shown: false, open: false,
      events: [opened, closed('button')],
    }),
    one('escape-gives-its-reason', [folded(), press('button'), read('shown', 'open'), key('Escape')], {
      readings: [{ shown: true, open: true }], shown: false, open: false, events: [opened, closed('escape')],
    }),
    one('a-press-beside-gives-its-reason', [folded(), press('button'), read('shown', 'open'), press('beside')], {
      readings: [{ shown: true, open: true }], shown: false, open: false, events: [opened, closed('outside')],
    }),
    one('the-focus-that-leaves-gives-its-reason', [
      folded([overview, current(activity), errors]), tab, press('button'), tab, tab, tab, read('shown', 'open'), tab,
    ], {
      readings: [{ shown: true, open: true }], shown: false, open: false, events: [opened, closed('focus')],
    }),
    one('the-event-of-a-link-comes-before-the-click', [folded(), press('button'), read('shown'), press('history')], {
      readings: [{ shown: true }], clicks: ['history'], eventsAtClick: [[opened, closed('link')]], shown: false,
      events: [opened, closed('link')],
    }),
    one('the-row-that-comes-back-gives-its-reason', [
      folded(), press('button'), read('shown', 'open'), room('wide'),
    ], {
      readings: [{ shown: true, open: true }], form: 'row', shown: false, open: false,
      events: [opened, closed('room')],
    }),
    one('the-views-that-all-go-give-the-reason-room', [folded(), press('button'), read('shown', 'open'), clear], {
      readings: [{ shown: true, open: true }], form: 'none', shown: false, open: false,
      events: [opened, closed('room')],
    }),
    one('the-page-opens-and-closes-the-list', [
      folded(), setOpen(true), read('shown', 'open', 'expanded', 'focused'), setOpen(false),
    ], {
      readings: [{ shown: true, open: true, expanded: true, focused: 'before' }], shown: false, open: false,
      expanded: false, focused: 'before', events: [],
    }),
    one('the-page-closes-while-a-link-has-the-focus', [
      folded(), tab, press('button'), tab, read('shown', 'open', 'focused'), setOpen(false),
    ], {
      readings: [{ shown: true, open: true, focused: 'overview' }], shown: false, open: false, focused: 'button',
      events: [opened],
    }),
    one('the-page-sets-open-with-the-focus-elsewhere', [
      folded(), press('field'), setOpen(true), read('shown', 'open', 'focused'), setOpen(false),
    ], {
      readings: [{ shown: true, open: true, focused: 'field' }], shown: false, open: false, focused: 'field',
      events: [],
    }),
    one('open-set-in-a-row-stays-false', [switcher(six), read('form'), setOpen(true)], {
      readings: [{ form: 'row' }], form: 'row', open: false, shown: false, events: [],
    }),
    one('open-set-with-no-view-stays-false', [switcher([]), read('form'), setOpen(true)], {
      readings: [{ form: 'none' }], form: 'none', open: false, shown: false, events: [],
    }),
    one('open-says-what-the-button-did', [folded(), read('open', 'shown'), press('button')], {
      readings: [{ open: false, shown: false }], open: true, shown: true,
    }),
    one('the-event-bubbles-and-cannot-be-stopped', [
      folded(six, { around: 'cancels' }), press('button'), read('shown', 'open'), key('Escape'),
    ], {
      readings: [{ shown: true, open: true }], shown: false, open: false,
      aroundEvents: [opened, closed('escape')],
    }),
    one('focus-goes-to-the-button', [folded(), read('focused'), callFocus], {
      readings: [{ focused: 'before' }], focused: 'button', shown: false, events: [],
    }),
    one('focus-goes-to-the-current-views-link', [switcher(), read('focused'), callFocus], {
      readings: [{ focused: 'before' }], form: 'row', focused: 'activity',
    }),
    one('focus-goes-to-the-first-link-without-a-current-view', [switcher(plain), read('focused'), callFocus], {
      readings: [{ focused: 'before' }], form: 'row', focused: 'overview',
    }),
    one('focus-with-no-view-does-nothing', [switcher([]), press('field'), read('form', 'focused'), callFocus], {
      readings: [{ form: 'none', focused: 'field' }], focused: 'field', threw: [false], events: [],
    }),
    one('taken-out-of-the-page-while-open', [
      folded(), press('button'), read('shown', 'open', 'expanded'), takeOut, putBack,
    ], {
      readings: [{ shown: true, open: true, expanded: true }], form: 'button', shown: false, open: false,
      expanded: false, events: [opened],
    }),
    one('focus-brings-the-part-into-sight', [folded(six, { outOfSight: true }), callFocus], {
      focused: 'button', pageScrolled: true,
    }),
    one('focus-without-scrolling-to-the-button', [folded(six, { outOfSight: true }), callFocusInPlace], {
      focused: 'button', pageScrolled: false,
    }),
    one('focus-without-scrolling-to-a-link', [switcher(three, { outOfSight: true }), callFocusInPlace], {
      form: 'row', focused: 'activity', pageScrolled: false,
    }),

    // VS-3 and VS-8: a view that is hidden is a change of the views.
    one('a-view-hidden-so-that-the-row-fits', [
      switcher(six, { room: 'just' }), add(long), read('form'), hide('long', true),
    ], { readings: [{ form: 'button' }], form: 'row', rowFault: 'none' }),
    one('views-that-are-all-hidden-are-nothing', [
      switcher([current(overview), activity]), read('form', 'landmark'), hide('overview', true), hide('activity', true),
    ], { readings: [{ form: 'row', landmark: 'Views' }], form: 'none', landmark: null }),

    // VS-5: the arrows, in either form.
    one('the-up-and-left-arrows-do-nothing-either', [
      switcher(six), tab, tab, read('focused'), key('ArrowLeft'), key('ArrowUp'), read('focused'), room('short'),
      read('form', 'focused'), press('button'), tab, tab, key('ArrowLeft'), key('ArrowUp'),
    ], {
      readings: [{ focused: 'activity' }, { focused: 'activity' }, { form: 'button', focused: 'button' }],
      keysLeft: [true, true, true, true], focused: 'activity', shown: true,
    }),
  ],
};
