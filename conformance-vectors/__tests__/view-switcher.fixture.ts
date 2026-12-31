/**
 * A logic model of the view switcher. It draws nothing: it works out, from the steps of a case, what a right part would
 * let a driver observe, or what a part with one named fault would. Widths are counted in letters. It proves no driver.
 */
import type { ConformanceVector } from '../schema.js';

/** The faulty samples, by the words of their line in the harness contract. */
export const samples = [
  'gives the part no landmark', 'does not name the landmark', 'keeps a landmark when there is no view',
  'keeps an empty row when there is no view', 'folds a single view', 'leaves out the addresses of the links',
  'does not tell the words of a link', 'does not tell which view is current', 'tells the links as menu items',
  'takes only links that stand directly in the part', 'does not warn about a missing label', 'warns although all is well',
  'does not warn about an element that is no link', 'takes an element that is no link for a view',
  'takes out an element that is no link', 'lets the arrows move the focus', 'keeps the arrows from the browser',
  'leaves the links out of the Tab order', 'shows the button without script', 'keeps one line without script',
  'does not follow a link', 'follows every link in the same place', 'cancels the click on a link',
  'sets the current mark itself', 'takes away the mark of a second current view', 'sends an event when a link is followed',
  'sends a second event of another name when the list opens or closes', 'measures the window and not its own place',
  'folds a row that just fits', 'keeps a row that just does not fit', 'lets the row be cut off', 'lets the row scroll',
  'lets the row wrap', 'shows the button beside the row', 'keeps some views beside a More button',
  'takes turns between the two forms', 'does not measure anew when the room changes',
  'does not measure anew when the text grows', 'does not measure anew when the typeface changes',
  'does not measure anew when a name changes', 'does not measure anew when the views change',
  'does not tell the button as a button', 'does not tell that the list is open', 'keeps saying open after it has closed',
  'leaves the place off the button', 'leaves the number of views off the button', 'does not say what it shows',
  'does not show what it says', 'names the first view and not the current one', 'leaves the label off the button',
  'counts hidden views', 'cuts off a long name', 'lets a long name push the button out of its place',
  'does not open on a press', 'moves the focus into the list when it opens', 'leaves the current view out of the list',
  'marks the current view by colour only', 'marks every current view in the list', 'does not let Tab into the list',
  'closes when Tab goes into the list', 'closes when the focus goes back to the button', 'does not close on Escape',
  'does not give the focus back on Escape', 'lets Escape close what the part stands in',
  'does not close on a press beside it', 'takes the focus back on a press beside it',
  'stays open when the focus goes out forward', 'stays open when the focus goes out backwards',
  'stays open after a link is followed', 'gives the focus back after the page has heard the click',
  'takes the focus back although the page has moved it', 'closes on a press with a modifier',
  'closes when a link opens in a new tab', 'waits to see whether the page cancels the click',
  'leaves a notice off the button', 'shows a notice and does not say it', 'says a notice and does not show it',
  'names the notice of the current view', 'does not say how many more ask for attention', 'keeps a notice that is gone',
  'adds words to the row for a notice', 'does not take up an added view', 'does not take up a removed view',
  'does not take up a view that is hidden later', 'does not take up a new name', 'does not take up a new current view',
  'does not take up changes in the open list', 'does not move the focus to the button when the row folds',
  'loses the focus when the row comes back', 'goes to the first link although a view is current',
  'does not take the focus to the first link when none is current', 'takes the focus when the forms change',
  'takes the focus from a link of the list when the row comes back',
  'loses the focus when its link goes', 'goes to the first link when the focused one goes',
  'does not go to the link before when the last one goes', 'lets the second current view count',
  'does not warn about two current views', 'draws the list inside the page', 'lets the list leave the window',
  'lets the list be cut off', 'does not let a long list be scrolled', 'gives the row no part name',
  'gives the button no part name', 'gives the list no part name', 'draws what is pressed smaller than a control',
  'does not say by the property that the list is open', 'says open by the property after the list has closed',
  'takes open from the page where there is no button', 'does not open when the page sets open',
  'does not close when the page sets open', 'sends an event when the page sets open',
  'moves the focus when the page sets open', 'loses the focus when the page closes the list',
  'sends no event when the button opens the list', 'sends no event when the button closes the list',
  'sends no event for Escape', 'sends no event for a press beside', 'sends no event when the focus leaves',
  'sends no event for a followed link', 'sends no event when the row comes back',
  'sends no event when the last view goes', 'gives button as every reason', 'sends the old state in the event',
  'sends each event twice', 'sends the event of a link after the click', 'keeps the event from bubbling',
  'lets a listener stop the change', 'does not take focus() to the button',
  'takes focus() to the first link although a view is current',
  'does not take focus() to the first link when none is current',
  'leaves out the options of focus()', 'never scrolls to what focus() goes to',
  'names the last view that asks for attention', 'lets a hidden view ask for attention',
  'stays open when it is taken out of the page', 'sends an event when it is taken out of the page',
  'throws when focus() is called with no view', 'takes the focus away on focus() with no view',
  'reads the current name on the button as markup', 'reads the notice words as markup', 'reads the label as markup',
  'reads the names in the list as markup', 'moves the focus on the Up and Left arrows',
] as const;
export type Sample = (typeof samples)[number];

type View = {
  id: string; words: string; current?: boolean; hidden?: boolean; notice?: string; as?: 'other'; wrapped?: number;
  opens?: 'new-tab'; takesFocus?: boolean; cancels?: boolean;
};
type Form = 'row' | 'button' | 'both' | 'some' | 'none';
type Step = {
  do: string; attributes?: Record<string, string>; views?: View[]; view?: View; id?: string | null; words?: string | null;
  to?: string | boolean; on?: string; key?: string; held?: string; of?: string[]; room?: string; inside?: 'dialog';
  at?: 'edge' | 'clipped'; width?: 'narrow'; text?: 'large'; script?: 'off'; around?: 'cancels';
  outOfSight?: boolean; options?: { preventScroll?: boolean };
};
type Reason = 'button' | 'escape' | 'outside' | 'focus' | 'link' | 'room';
/** What the page hears from the part: an `open-change`, or another event by its name. */
type Heard = { open: boolean; reason: Reason } | string;

const WIDE = 100000;
const SMALL = 12;

export function runVector(vector: ConformanceVector, fault?: Sample): Record<string, unknown> {
  const steps = vector.steps as unknown as Step[];
  const is = (sample: Sample) => fault === sample;
  const first = steps[0];
  const label = first.attributes!.label as string | undefined;

  let entries: View[] = [...first.views!];
  let textScale = first.text === 'large' ? 2 : 1;
  let faceScale = 1;
  let open = false;
  /** What a faulty part keeps saying after it has closed. */
  let saidOpen = false;
  let focused: string | null = 'before';
  let outerOpen = true;
  const clicks: string[] = [];
  const focusAtClick: (string | null)[] = [];
  const followed: string[] = [];
  const cancelledBefore: string[] = [];
  const events: Heard[] = [];
  const eventsAtClick: Heard[][] = [];
  /** What a faulty part says where it has taken `open` from the page although no list can be. */
  let stuckOpen = false;
  const keysLeft: boolean[] = [];
  /** For each call of a method, whether it threw. */
  const threw: boolean[] = [];
  const readings: Record<string, unknown>[] = [];
  /** Notices that a faulty part still holds after the page took them away. */
  const stale = new Map<string, string>();

  /** The views: what the part counts and lists. */
  const views = () => entries.filter((e) => !(e.wrapped && is('takes only links that stand directly in the part'))
    && (e.as !== 'other' || is('takes an element that is no link for a view'))
    && (!e.hidden || is('counts hidden views')));
  const currents = () => views().filter((e) => e.current);
  const current = () => (is('lets the second current view count') ? currents().slice(-1)[0] : currents()[0]);
  const need = () => views().reduce((sum, e) => sum + e.words.length + (e.notice ? e.notice.length : 0) + 2, 0)
    * textScale * faceScale;

  const needAtStart = need();
  const sized = (name: string) => ({ wide: WIDE, just: needAtStart + 1, short: needAtStart - 1, small: SMALL })[name]!;
  let room = first.width === 'narrow' ? SMALL : sized(first.room ?? 'wide');

  const fits = () => {
    const have = is('measures the window and not its own place') ? (first.width === 'narrow' ? SMALL : WIDE) : room;
    if (is('folds a row that just fits')) return need() <= have - 2;
    if (is('keeps a row that just does not fit')) return need() <= have + 2;
    return need() <= have;
  };
  const formFor = (): Form => {
    const n = views().length;
    if (n === 0) return is('keeps an empty row when there is no view') ? 'row' : 'none';
    if (first.script === 'off') return is('shows the button without script') && !fits() ? 'button' : 'row';
    if (n === 1 && !is('folds a single view')) return 'row';
    if (fits()) return 'row';
    if (is('lets the row be cut off') || is('lets the row scroll') || is('lets the row wrap')) return 'row';
    if (is('shows the button beside the row')) return 'both';
    if (is('keeps some views beside a More button')) return 'some';
    return 'button';
  };

  let form = formFor();
  const hasButton = () => form === 'button' || form === 'both' || form === 'some';

  /** The views whose links are seen. */
  const seen = (): View[] => {
    if (form === 'row' || form === 'both') return views();
    if (form === 'some') return views().slice(0, 2);
    if (form === 'button' && open) {
      return views().filter((e) => !(e.current && is('leaves the current view out of the list')));
    }
    return [];
  };
  const ids = (list: View[]) => list.map((e) => e.id);

  /** Sends `open-change`, or what a faulty part sends in its place. */
  const emit = (to: boolean, reason: Reason) => {
    const none = {
      button: to ? is('sends no event when the button opens the list') : is('sends no event when the button closes the list'),
      escape: is('sends no event for Escape'),
      outside: is('sends no event for a press beside'),
      focus: is('sends no event when the focus leaves'),
      link: is('sends no event for a followed link'),
      room: views().length ? is('sends no event when the row comes back') : is('sends no event when the last view goes'),
    }[reason];
    if (none) return;
    const event = {
      open: is('sends the old state in the event') ? !to : to,
      reason: is('gives button as every reason') ? 'button' as const : reason,
    };
    events.push(event);
    if (is('sends each event twice')) events.push(event);
  };

  /** `reason` is `null` for a change that the page made itself. */
  const setOpen = (to: boolean, reason: Reason | null) => {
    if (open === to) return;
    if (reason && first.around === 'cancels' && is('lets a listener stop the change')) return emit(to, reason);
    open = to;
    if (to) saidOpen = true;
    if (reason) emit(to, reason);
    if (is('sends a second event of another name when the list opens or closes')) events.push(to ? 'open' : 'closed');
  };

  /** The page sets `open`. */
  const pageSets = (to: boolean) => {
    if (to && !hasButton()) {
      if (is('takes open from the page where there is no button')) stuckOpen = true;
      return;
    }
    if (is(to ? 'does not open when the page sets open' : 'does not close when the page sets open')) return;
    if (open === to) return;
    const inList = !to && form === 'button' && entries.some((e) => e.id === focused);
    setOpen(to, is('sends an event when the page sets open') ? 'button' : null);
    if (is('moves the focus when the page sets open')) focused = 'button';
    else if (inList) focused = is('loses the focus when the page closes the list') ? null : 'button';
  };

  /** The page calls `focus()` on the part, which may stand out of sight. */
  let pageScrolled = false;
  const callFocus = (options?: { preventScroll?: boolean }) => {
    if (!views().length) {
      threw.push(is('throws when focus() is called with no view'));
      if (is('takes the focus away on focus() with no view')) focused = null;
      return;
    }
    threw.push(false);
    const before = focused;
    moveFocus();
    const stays = options?.preventScroll === true && !is('leaves out the options of focus()');
    if (focused !== before && first.outOfSight && !stays && !is('never scrolls to what focus() goes to')) pageScrolled = true;
  };
  const moveFocus = () => {
    if (hasButton()) {
      if (!is('does not take focus() to the button')) focused = 'button';
    } else if (form === 'row') {
      if (is('takes focus() to the first link although a view is current')) focused = views()[0].id;
      else if (current() || !is('does not take focus() to the first link when none is current')) {
        focused = (current() ?? views()[0]).id;
      }
    }
  };

  const refit = () => {
    const before = form;
    form = formFor();
    if (form === before) return;
    const onLink = entries.some((e) => e.id === focused);
    if (before === 'row' && hasButton()) {
      if (onLink) focused = is('does not move the focus to the button when the row folds') ? null : 'button';
      else if (is('takes the focus when the forms change')) focused = 'button';
    } else if (form === 'none') {
      setOpen(false, 'room');
    } else if (form === 'row' && before !== 'none') {
      setOpen(false, 'room');
      // A faulty part may keep a row with no view in it.
      if (!views().length) return;
      const keeps = onLink && !is('takes the focus from a link of the list when the row comes back');
      if (!keeps && (focused === 'button' || onLink)) {
        if (is('loses the focus when the row comes back')) focused = null;
        else if (is('goes to the first link although a view is current')) focused = views()[0].id;
        else if (!current() && is('does not take the focus to the first link when none is current')) focused = null;
        else focused = (current() ?? views()[0]).id;
      } else if (!keeps && is('takes the focus when the forms change')) focused = (current() ?? views()[0]).id;
    }
  };

  /** A change of the page to its views, with the focus moved off a link that goes. */
  const change = (apply: () => void, measure: boolean) => {
    const before = ids(views());
    const at = before.indexOf(focused as string);
    apply();
    const left = ids(views());
    if (at >= 0 && !left.includes(focused as string)) {
      if (is('loses the focus when its link goes')) focused = null;
      else if (is('goes to the first link when the focused one goes')) focused = left[0] ?? 'button';
      else if (is('does not go to the link before when the last one goes')) focused = left[at] ?? 'button';
      else focused = left[at] ?? left[at - 1] ?? 'button';
    }
    if (measure && !is('does not measure anew when the views change')) refit();
  };

  const follow = (id: string, held?: string) => {
    const view = entries.find((e) => e.id === id)!;
    const inList = form === 'button' && open;
    const newTab = held === 'Control' || view.opens === 'new-tab';
    const away = newTab || held === 'Shift';
    const waits = view.cancels && is('waits to see whether the page cancels the click');
    const closing = inList && !away && !waits && !is('stays open after a link is followed');
    const late = is('gives the focus back after the page has heard the click');
    const eventLate = closing && is('sends the event of a link after the click');
    if (closing) {
      setOpen(false, eventLate ? null : 'link');
      if (!late) focused = 'button';
    }
    if (inList && held && is('closes on a press with a modifier')) setOpen(false, 'link');
    if (inList && view.opens && is('closes when a link opens in a new tab')) setOpen(false, 'link');
    const stopped = is('cancels the click on a link');
    if (stopped) cancelledBefore.push(id);
    clicks.push(id);
    focusAtClick.push(focused);
    eventsAtClick.push([...events]);
    if (eventLate) emit(false, 'link');
    if (view.takesFocus) focused = 'field';
    if (closing && late && !view.takesFocus) focused = 'button';
    if (view.takesFocus && is('takes the focus back although the page has moved it')) focused = 'button';
    if (!stopped && !view.cancels && !is('does not follow a link')) {
      const where = is('follows every link in the same place') ? '' : newTab ? ' in a new tab' : away ? ' in a new window' : '';
      followed.push(id + where);
    }
    if (!away && is('sets the current mark itself')) entries = entries.map((e) => ({ ...e, current: e.id === id }));
    if (is('sends an event when a link is followed')) events.push('followed');
  };

  if (is('takes away the mark of a second current view')) {
    const kept = entries.find((e) => e.current);
    entries = entries.map((e) => (e.current && e !== kept ? { ...e, current: false } : e));
  }

  const tabStops = (): string[] => {
    const links = is('leaves the links out of the Tab order') ? [] : ids(seen());
    if (form === 'row') return links;
    if (form === 'none') return [];
    if (form === 'some') return [...links, 'button'];
    return ['button', ...(open && is('does not let Tab into the list') ? [] : links)];
  };
  const move = (by: 1 | -1) => {
    const order = ['before', ...tabStops(), 'after'];
    const from = focused;
    const at = order.indexOf(from as string);
    focused = order[Math.max(0, Math.min(order.length - 1, at + by))];
    if (!open || form !== 'button') return;
    const isLink = entries.some((e) => e.id === focused);
    if (from === 'button' && isLink && is('closes when Tab goes into the list')) setOpen(false, 'focus');
    if (focused === 'button' && by === -1 && is('closes when the focus goes back to the button')) setOpen(false, 'focus');
    if (focused === 'after' && !is('stays open when the focus goes out forward')) setOpen(false, 'focus');
    if (focused === 'before' && !is('stays open when the focus goes out backwards')) setOpen(false, 'focus');
  };

  /** The views, other than the current one, that ask for attention. */
  const noticed = (): View[] => {
    if (!hasButton() || is('leaves a notice off the button')) return [];
    const asking = entries.filter((e) => views().includes(e) || (e.hidden && is('lets a hidden view ask for attention')));
    return asking.filter((e) => (e.notice || stale.has(e.id))
      && (e.id !== current()?.id || is('names the notice of the current view')));
  };
  /** Whether a faulty part reads this text as markup, so that the words with their signs no longer stand there. */
  const marked = (text: string | undefined, sample: Sample) => is(sample) && !!text && text.includes('<');
  const named = () => ids(is('names the last view that asks for attention') ? noticed().slice(-1) : noticed().slice(0, 1));
  const noticeShown = () => {
    if (is('says a notice and does not show it')) return [];
    return named().filter((id) => !marked(entries.find((e) => e.id === id)?.notice, 'reads the notice words as markup'));
  };
  const noticeSaid = () => (is('shows a notice and does not say it') ? [] : named());
  /** What is left of a text that is read as markup. */
  const unmarked = (text: string) => text.split('<').map((part, at) => (at ? part.slice(part.indexOf('>') + 1) : part)).join('');
  /** Of the element names that the case asks about, those of which no element was made from a given text. */
  const noElement = () => {
    const made = (text: string | undefined, sample: Sample, tag: string) => marked(text, sample) && text!.includes(`<${tag}>`);
    const asked = ((vector.expect as Record<string, unknown>).noElement as string[] | undefined) ?? [];
    return asked.filter((tag) => !(
      (hasButton() && made(current()?.words, 'reads the current name on the button as markup', tag))
      || (hasButton() && noticed().some((e) => made(e.notice, 'reads the notice words as markup', tag)))
      || (hasButton() && made(label, 'reads the label as markup', tag))
      || (open && seen().some((e) => made(e.words, 'reads the names in the list as markup', tag)))
    ));
  };

  /** `noticed` are the views that the button names for their notice. */
  const onButton = (noticed: string[]) => {
    if (!hasButton()) return { views: [] as string[], numbers: [] as number[] };
    const now = is('names the first view and not the current one') && current() ? views()[0] : current();
    const place = now ? views().findIndex((e) => e.id === now.id) + 1 : 0;
    return {
      views: [...new Set([...(now ? [now.id] : []), ...noticed])],
      numbers: [
        ...(now && !is('leaves the place off the button') ? [place] : []),
        ...(is('leaves the number of views off the button') ? [] : [views().length]),
      ],
    };
  };
  const long = () => !!current() && current()!.words.length > room;
  const listed = () => (form === 'button' && open ? ids(seen()) : []);
  const reachable = () => {
    const cut = (first.at === 'edge' && is('lets the list leave the window'))
      || (first.at === 'clipped' && is('lets the list be cut off'))
      || is('does not let a long list be scrolled');
    // A list of up to three views is not long: it is reached whole.
    return cut ? listed().slice(0, 3) : listed();
  };

  const observe = (): Record<string, () => unknown> => ({
    form: () => form,
    rowFault: () => {
      if (form !== 'row') return null;
      if (first.script === 'off') return is('keeps one line without script') ? 'cut' : need() > room ? 'wrap' : 'none';
      if (views().length < 2 || fits()) return 'none';
      return is('lets the row scroll') ? 'scroll' : is('lets the row wrap') ? 'wrap' : 'cut';
    },
    settled: () => !is('takes turns between the two forms'),
    landmark: () => {
      if (is('gives the part no landmark')) return null;
      if (views().length === 0 && !is('keeps a landmark when there is no view')) return null;
      return is('does not name the landmark') ? '' : label ?? '';
    },
    links: () => (is('leaves out the addresses of the links') || is('tells the links as menu items') ? [] : ids(seen())),
    linkNames: () => seen().map((e) => {
      if (is('does not tell the words of a link')) return '';
      const name = open && marked(e.words, 'reads the names in the list as markup') ? unmarked(e.words) : e.words;
      return e.notice ? `${name} ${e.notice}` : name; // the page writes the notice in the link, after its name
    }),
    menuOrTab: () => (is('tells the links as menu items') ? ids(seen()) : []),
    currentTold: () => (is('does not tell which view is current') ? [] : ids(seen().filter((e) => e.current))),
    currentMarked: () => {
      if (!open || is('marks the current view by colour only')) return [];
      if (is('marks every current view in the list')) return ids(seen().filter((e) => e.current));
      return ids(seen().filter((e) => e.id === current()?.id));
    },
    markedByPage: () => ids(entries.filter((e) => e.current)),
    warned: () => {
      if (label === undefined) return !is('does not warn about a missing label');
      if (is('warns although all is well')) return true;
      if (entries.some((e) => e.as === 'other') && !is('does not warn about an element that is no link')) return true;
      return entries.filter((e) => e.current).length > 1 && !is('does not warn about two current views');
    },
    kept: () => (is('takes out an element that is no link') ? [] : ids(entries.filter((e) => e.as === 'other'))),
    buttonTold: () => hasButton() && !is('does not tell the button as a button'),
    expanded: () => {
      if (is('does not tell that the list is open')) return false;
      return is('keeps saying open after it has closed') ? saidOpen : open;
    },
    shown: () => open && form === 'button',
    buttonShows: () => {
      if (is('does not show what it says')) return { views: [], numbers: [] };
      const drawn = onButton(is('says a notice and does not show it') ? [] : named());
      return marked(current()?.words, 'reads the current name on the button as markup') ? { ...drawn, views: drawn.views.filter((id) => id !== current()!.id) } : drawn;
    },
    buttonSays: () => (is('does not say what it shows') ? { views: [], numbers: [] } : onButton(noticeSaid())),
    nameNow: () => {
      const both = !is('does not say what it shows') && !is('does not show what it says');
      return both && hasButton() && current() ? [current()!.words] : [];
    },
    labelOnButton: () => {
      const there = hasButton() && !current() && !is('leaves the label off the button');
      const seenWhole = !is('does not show what it says') && !marked(label, 'reads the label as markup');
      return { shown: there && seenWhole, said: there && !is('does not say what it shows') };
    },
    nameWhole: () => hasButton() && !(long() && is('cuts off a long name')),
    inPlace: () => !(long() && is('lets a long name push the button out of its place')),
    noticeShown,
    noticeSaid,
    noticeSum: () => {
      const count = (named: number) => ({
        named, more: is('does not say how many more ask for attention') ? 0 : Math.max(0, noticed().length - 1),
      });
      return { shown: count(noticeShown().length), said: count(noticeSaid().length) };
    },
    adds: () => form === 'row' && entries.some((e) => e.notice) && is('adds words to the row for a notice'),
    focused: () => focused,
    pageScrolled: () => pageScrolled,
    threw: () => [...threw],
    noElement,
    keysLeft: () => [...keysLeft],
    clicks: () => [...clicks],
    focusAtClick: () => [...focusAtClick],
    followed: () => [...followed],
    cancelledBefore: () => [...cancelledBefore],
    open: () => {
      if (is('does not say by the property that the list is open')) return false;
      return is('says open by the property after the list has closed') ? saidOpen : open || stuckOpen;
    },
    events: () => [...events],
    eventsAtClick: () => [...eventsAtClick],
    aroundEvents: () => (is('keeps the event from bubbling') ? [] : events.filter((e) => typeof e !== 'string')),
    outerOpen: () => outerOpen,
    pageMoved: () => open && is('draws the list inside the page'),
    inWindow: () => !(open && is('lets the list leave the window')),
    reachable,
    parts: () => {
      if (form === 'row') return is('gives the row no part name') ? [] : ['row'];
      return [
        ...(hasButton() && !is('gives the button no part name') ? ['button'] : []),
        ...(open && !is('gives the list no part name') ? ['list'] : []),
      ];
    },
    smallTargets: () => (is('draws what is pressed smaller than a control')
      ? [...(hasButton() ? ['button'] : []), ...ids(seen())] : []),
  });

  for (const s of steps.slice(1)) {
    if (s.do === 'tab') move(1);
    else if (s.do === 'back-tab') move(-1);
    else if (s.do === 'key') {
      if (s.key === 'ArrowDown' || s.key === 'ArrowRight' || s.key === 'ArrowUp' || s.key === 'ArrowLeft') {
        const back = s.key === 'ArrowUp' || s.key === 'ArrowLeft';
        const moves = is('lets the arrows move the focus') || (back && is('moves the focus on the Up and Left arrows'));
        keysLeft.push(!moves && !is('keeps the arrows from the browser'));
        const links = ids(seen());
        if (moves && links.length) {
          focused = links[(links.indexOf(focused as string) + (back ? links.length - 1 : 1)) % links.length]!;
        }
      } else if (s.key === 'Escape') {
        if (!open || is('does not close on Escape')) continue;
        setOpen(false, 'escape');
        if (!is('does not give the focus back on Escape')) focused = 'button';
        if (first.inside === 'dialog' && is('lets Escape close what the part stands in')) outerOpen = false;
      } else if (s.key === 'Enter' && ids(seen()).includes(focused as string)) follow(focused!);
    } else if (s.do === 'press') {
      if (s.on === 'button') {
        if (!hasButton()) continue;
        focused = 'button';
        if (open) setOpen(false, 'button');
        else if (!is('does not open on a press')) {
          setOpen(true, 'button');
          if (is('moves the focus into the list when it opens')) focused = ids(seen())[0] ?? focused;
        }
      } else if (s.on === 'beside' || s.on === 'field') {
        focused = s.on;
        if (!is('does not close on a press beside it')) {
          const was = open;
          setOpen(false, 'outside');
          if (was && is('takes the focus back on a press beside it')) focused = 'button';
        }
      } else if (ids(seen()).includes(s.on!)) {
        focused = s.on!;
        follow(s.on!, s.held);
      }
    } else if (s.do === 'room') {
      room = sized(s.to as string);
      if (!is('does not measure anew when the room changes')) refit();
    } else if (s.do === 'text') {
      textScale = 2;
      if (!is('does not measure anew when the text grows')) refit();
    } else if (s.do === 'typeface') {
      faceScale = 1.3;
      if (!is('does not measure anew when the typeface changes')) refit();
    } else if (s.do === 'add') {
      const held = open && is('does not take up changes in the open list');
      if (!held && !is('does not take up an added view')) change(() => { entries = [...entries, s.view!]; }, true);
    } else if (s.do === 'remove') {
      const held = open && is('does not take up changes in the open list');
      if (!held && !is('does not take up a removed view')) {
        change(() => { entries = entries.filter((e) => e.id !== s.id); }, true);
      }
    } else if (s.do === 'clear') {
      const held = open && is('does not take up changes in the open list');
      if (!held && !is('does not take up a removed view')) {
        change(() => { entries = entries.filter((e) => e.as === 'other'); }, true);
      }
    } else if (s.do === 'take-out') {
      // What has the focus loses it with its place in the page.
      if (focused === 'button' || entries.some((e) => e.id === focused)) focused = null;
      if (open && !is('stays open when it is taken out of the page')) {
        setOpen(false, null);
        if (is('sends an event when it is taken out of the page')) emit(false, 'outside');
      }
    } else if (s.do === 'put-back') {
      refit();
    } else if (s.do === 'set') {
      pageSets(s.to as boolean);
    } else if (s.do === 'call') {
      callFocus(s.options);
    } else if (s.do === 'hide') {
      const held = open && is('does not take up changes in the open list');
      if (!held && !is('does not take up a view that is hidden later')) {
        change(() => { entries = entries.map((e) => (e.id === s.id ? { ...e, hidden: s.to as boolean } : e)); }, true);
      }
    } else if (s.do === 'reword') {
      const held = open && is('does not take up changes in the open list');
      if (!held && !is('does not take up a new name')) {
        entries = entries.map((e) => (e.id === s.id ? { ...e, words: s.words! } : e));
        if (!is('does not measure anew when a name changes')) refit();
      }
    } else if (s.do === 'current') {
      const held = open && is('does not take up changes in the open list');
      if (!held && !is('does not take up a new current view')) {
        entries = entries.map((e) => ({ ...e, current: e.id === s.id }));
      }
    } else if (s.do === 'notice') {
      const old = entries.find((e) => e.id === s.id)?.notice;
      if (s.words === null && old && is('keeps a notice that is gone')) stale.set(s.id!, old);
      entries = entries.map((e) => (e.id === s.id ? { ...e, notice: s.words ?? undefined } : e));
      refit();
    } else if (s.do === 'read') {
      const now = observe();
      readings.push(Object.fromEntries(s.of!.map((k) => [k, now[k]()])));
    }
  }

  return { ...Object.fromEntries(Object.entries(observe()).map(([k, f]) => [k, f()])), readings };
}
