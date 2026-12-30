/**
 * A logic model of the menu behind a button. It draws nothing: it works out, from the steps of a case, what a right
 * part would let a driver observe, or what a part with one named fault would. It proves no driver.
 */
import type { ConformanceVector } from '../schema.js';

/** The faulty samples, by the words of their line in the harness contract. */
export const samples = [
  'does not tell the button as a button', 'does not tell that the button opens a menu',
  'does not tell whether the menu is open', 'keeps saying open after it has closed',
  'tells no state while the menu is closed',
  'gives the button no name', 'names the button with what is seen on it', 'gives the menu no name',
  'shows the label although the page gave what is seen', 'does not warn about a missing label',
  'warns although there is a label', 'does not tell the items as menu items', 'does not tell the words of an item',
  'tells a separator as an item', 'lets a separator take the focus', 'does not tell the name of a group',
  'takes an element that is no item for one', 'takes out an element that is no item',
  'does not warn about an element that is no item', 'does not open on a press', 'does not open on Enter',
  'does not open on Space', 'does not open on ArrowDown', 'does not open on ArrowUp',
  'chooses the first item with the key that opens it', 'goes to the first item on ArrowUp',
  'does not move the focus when the reader opens it', 'takes the focus when the page opens it',
  'leaves the focus on the button when the page opens it', 'does not open when the page sets the property',
  'does not close when the page sets the property', 'does not follow the open attribute when it is set',
  'does not follow the open attribute when it is taken away', 'starts closed although open is set',
  'does not set the open attribute', 'keeps the open attribute after it has closed',
  'does not read as open in the property', 'stops at the ends', 'does not take the arrows',
  'does not take Home and End', 'does not take letters', 'goes to the first item that begins with the letter',
  'takes keys with a modifier', 'does not click a pressed item', 'does not click on Enter', 'does not click on Space',
  'does not click a link on Space', 'clicks an item twice', 'stays open after a choice',
  'does not give the focus back after a choice', 'takes the focus back although the page has moved it',
  'does not follow a link', 'follows every link in the same tab', 'does not close on Escape',
  'lets Escape close what the menu stands in', 'does not give the focus back on Escape', 'does not close on Tab',
  'goes to the start of the page on Tab', 'does not close on a press beside it',
  'takes the focus back on a press beside it', 'lets a disabled item be chosen',
  'passes over an item with aria-disabled', 'does not tell that an item is disabled',
  'shows a disabled item like any other', 'stops on a natively disabled button', 'draws the list inside the page',
  'lets the list leave the window', 'lets the list be cut off', 'does not let a long list be scrolled',
  'does not take up an added item', 'does not take up changed words', 'loses the focus when its item is removed',
  'goes to the first item when the focused one is removed', 'takes the button away when no item is left',
  'shows an empty list', 'sends no toggle event', 'sends toggle before it has opened or closed',
  'sends toggle twice', 'sends toggle when nothing changes',
  'draws what is pressed smaller than a control', 'takes only items that stand directly in the control',
  'chooses with a key held down from opening', 'clicks before the menu has closed',
  'clicks before the focus is back on the button', 'does not close on a press on the button',
  'loses the focus on a press on the button that closes it', 'leaves the focus in the list when the page closes it',
  'takes the focus to the button when the page closes it from elsewhere',
  'goes to the first item when all items are replaced', 'does not take up items that replace all of them',
  'does not open when the first item comes', 'gives the button no part name', 'gives the list no part name',
  'lets a disabled link be chosen with the space bar', 'lets a disabled link be opened by a press with Control',
  'lets a disabled link be opened by Enter with Control', 'sends a click to a natively disabled button',
  'closes on a press on a natively disabled button', 'goes to the last item on every ArrowUp',
  'leaves a press on a link to the browser',
] as const;
export type Sample = (typeof samples)[number];

type Attributes = Record<string, string | boolean | null>;
type Item = {
  id: string; words?: string; as?: 'link' | 'separator' | 'other'; group?: string; off?: 'aria' | 'native';
  takesFocus?: boolean; wrapped?: number;
};
type Step = {
  do: string;
  attributes?: Attributes;
  items?: Item[];
  button?: string;
  inside?: 'dialog';
  at?: 'edge' | 'clipped';
  width?: 'narrow';
  text?: 'large';
  on?: string;
  key?: string;
  held?: string;
  to?: boolean;
  item?: Item;
  id?: string;
  words?: string;
  of?: string[];
};

export function runVector(vector: ConformanceVector, fault?: Sample): Record<string, unknown> {
  const steps = vector.steps as unknown as Step[];
  const is = (sample: Sample) => fault === sample;
  const first = steps[0];
  const given = (name: string) => first.attributes![name];
  const label = typeof given('label') === 'string' ? (given('label') as string) : undefined;

  let entries = [...first.items!];
  /** Whether the list finds an entry at all. */
  const found = (e: Item) => !(e.wrapped && is('takes only items that stand directly in the control'));
  /** What the list takes for an item. */
  const items = () => entries.filter((e) =>
    found(e) && e.as !== 'separator' && (e.as !== 'other' || is('takes an element that is no item for one')));
  /** What the focus can go to. */
  const stops = () => entries.filter((e) => {
    if (!found(e)) return false;
    if (e.as === 'separator') return is('lets a separator take the focus');
    if (e.as === 'other') return is('takes an element that is no item for one');
    if (e.off === 'native') return is('stops on a natively disabled button');
    if (e.off === 'aria') return !is('passes over an item with aria-disabled');
    return true;
  });

  let open = given('open') === true && !is('starts closed although open is set');
  let openAttribute = given('open') === true;
  let focused: string | null = 'before';
  let outerOpen = true;
  const events: string[] = [];
  const clicks: string[] = [];
  const followed: string[] = [];
  const keysLeft: boolean[] = [];
  const atClick: { shown: boolean; focused: string | null }[] = [];
  const readings: Record<string, unknown>[] = [];
  /** What a faulty part keeps saying after it has closed. */
  let saidOpen = open;

  const send = (now: boolean) => {
    if (is('sends no toggle event')) return;
    const state = (is('sends toggle before it has opened or closed') ? !now : now) ? 'open' : 'closed';
    events.push(state);
    if (is('sends toggle twice')) events.push(state);
  };
  const setOpen = (to: boolean) => {
    if (open === to) {
      if (is('sends toggle when nothing changes')) send(to);
      return;
    }
    open = to;
    if (to) {
      saidOpen = true;
      if (!is('does not set the open attribute')) openAttribute = true;
    } else if (!is('keeps the open attribute after it has closed')) openAttribute = false;
    send(to);
  };
  const toFirst = () => {
    focused = stops()[0]?.id ?? focused;
  };
  const toLast = () => {
    const list = stops();
    focused = list[list.length - 1]?.id ?? focused;
  };
  /** Whether the focus is on something in the list. */
  const inList = () => open && entries.some((e) => e.id === focused);

  const openByReader = (end: 'first' | 'last') => {
    setOpen(true);
    if (is('does not move the focus when the reader opens it')) return;
    if (end === 'last' && !is('goes to the first item on ArrowUp')) toLast();
    else toFirst();
  };
  const openByPage = () => {
    const onButton = focused === 'button';
    setOpen(true);
    if (is('takes the focus when the page opens it')) toFirst();
    else if (onButton && !is('leaves the focus on the button when the page opens it')) toFirst();
  };
  const closeByPage = () => {
    const was = inList();
    const wasOpen = open;
    setOpen(false);
    if (was && !is('leaves the focus in the list when the page closes it')) focused = 'button';
    else if (wasOpen && !was && is('takes the focus to the button when the page closes it from elsewhere')) focused = 'button';
  };

  const choose = (id: string, how: 'press' | 'Enter' | ' ', held?: string) => {
    const item = items().find((e) => e.id === id);
    if (!item || item.off === 'native') return;
    const link = item.as === 'link';
    const slips = link && ((how === ' ' && is('lets a disabled link be chosen with the space bar'))
      || (how === 'press' && !!held && is('lets a disabled link be opened by a press with Control')));
    if (item.off === 'aria' && !is('lets a disabled item be chosen') && !slips) return;
    const clicked = !(how === 'press' && is('does not click a pressed item'))
      && !(how === 'Enter' && is('does not click on Enter'))
      && !(how === ' ' && is('does not click on Space'))
      && !(how === ' ' && link && is('does not click a link on Space'));
    /** The page hears the click: its handler may move the focus, and a link is followed. */
    const click = () => {
      if (!clicked) return;
      const times = is('clicks an item twice') ? 2 : 1;
      for (let n = 0; n < times; n += 1) {
        clicks.push(id);
        atClick.push({ shown: shown(), focused });
      }
      if (link && !is('does not follow a link')) {
        followed.push(held && !is('follows every link in the same tab') ? `${id} in a new tab` : id);
      }
      if (item.takesFocus) focused = 'field';
    };
    const close = () => {
      if (!is('stays open after a choice')) setOpen(false);
    };
    const back = () => {
      if (!is('stays open after a choice') && !is('does not give the focus back after a choice')) focused = 'button';
    };
    if (how === 'press' && link && !held && is('leaves a press on a link to the browser')) {
      click();
    } else if (is('clicks before the menu has closed')) {
      click();
      close();
      if (focused !== 'field') back();
    } else if (is('clicks before the focus is back on the button')) {
      close();
      click();
      if (focused !== 'field') back();
    } else {
      close();
      back();
      click();
    }
    if (item.takesFocus && clicked && is('takes the focus back although the page has moved it')) focused = 'button';
  };

  const move = (name: string) => {
    const list = stops();
    if (list.length === 0) return;
    const at = list.findIndex((e) => e.id === focused);
    if (name === 'ArrowDown' || name === 'ArrowUp') {
      if (is('does not take the arrows')) return;
      let to = at + (name === 'ArrowDown' ? 1 : -1);
      if (name === 'ArrowUp' && is('goes to the last item on every ArrowUp')) to = list.length - 1;
      else if (is('stops at the ends')) to =Math.max(0, Math.min(list.length - 1, to));
      else to = (to + list.length) % list.length;
      focused = list[to].id;
    } else if (name === 'Home' || name === 'End') {
      if (!is('does not take Home and End')) focused = list[name === 'Home' ? 0 : list.length - 1].id;
    } else if (name.length === 1) {
      if (is('does not take letters')) return;
      const from = is('goes to the first item that begins with the letter') ? 0 : at + 1;
      const order = [...list.slice(from), ...list.slice(0, from)];
      focused = order.find((e) => e.words?.toLowerCase().startsWith(name))?.id ?? focused;
    }
  };

  const keyDown = (name: string) => {
    if (focused === 'button') {
      if (name === 'Enter' && is('does not open on Enter')) return;
      if (name === ' ' && is('does not open on Space')) return;
      if (name === 'ArrowDown' && is('does not open on ArrowDown')) return;
      if (name === 'ArrowUp' && is('does not open on ArrowUp')) return;
      if (name === 'Enter' || name === ' ') {
        openByReader('first');
        if (is('chooses the first item with the key that opens it') && focused !== 'button') choose(focused!, name);
      } else if (name === 'ArrowDown') openByReader('first');
      else if (name === 'ArrowUp') openByReader('last');
      else if (name === 'Escape' && open) setOpen(false);
      else if (name === 'Tab') focused = 'after';
      return;
    }
    if (!inList()) return;
    if (name === 'Escape') {
      if (is('does not close on Escape')) return;
      setOpen(false);
      if (!is('does not give the focus back on Escape')) focused = 'button';
      if (first.inside === 'dialog' && is('lets Escape close what the menu stands in')) outerOpen = false;
    } else if (name === 'Tab') {
      if (!is('does not close on Tab')) setOpen(false);
      focused = is('goes to the start of the page on Tab') ? 'before' : 'after';
    } else if (name === 'Enter' || name === ' ') choose(focused!, name);
    else move(name);
  };

  /**
   * What the browser does with a key that the part leaves to it: `Enter` with `Control` or `Meta` on a link clicks it
   * and opens it in a new tab. A part cancels that on a disabled link.
   */
  const browserKey = (name: string, held: string) => {
    if (name !== 'Enter' || held === 'Alt' || !inList()) return;
    const item = items().find((e) => e.id === focused);
    if (!item || item.as !== 'link') return;
    if (item.off === 'aria' && !is('lets a disabled item be chosen')
      && !is('lets a disabled link be opened by Enter with Control')) return;
    clicks.push(item.id);
    atClick.push({ shown: shown(), focused });
    followed.push(`${item.id} in a new tab`);
  };

  const shown = () => open && (items().length > 0 || is('shows an empty list'));
  const listed = () => (shown() ? items() : []);
  const many = () => listed().map((e) => e.id);
  /** What is told as a menu item. */
  const told = () => {
    if (is('does not tell the items as menu items')) return [];
    return is('tells a separator as an item') && shown() ? entries.filter((e) => e.as !== 'other') : listed();
  };

  const observe = (): Record<string, () => unknown> => ({
    buttonTold: () => !is('does not tell the button as a button')
      && !(items().length === 0 && is('takes the button away when no item is left')),
    opensMenu: () => !is('does not tell that the button opens a menu'),
    expanded: () => {
      if (is('does not tell whether the menu is open')) return null;
      if (!open && is('tells no state while the menu is closed')) return null;
      return is('keeps saying open after it has closed') ? saidOpen : open;
    },
    buttonName: () => {
      if (is('gives the button no name')) return '';
      if (is('names the button with what is seen on it') && first.button) return first.button;
      return label ?? '';
    },
    buttonShows: () => (first.button && !is('shows the label although the page gave what is seen') ? first.button : label ?? ''),
    menuName: () => (is('gives the menu no name') ? '' : label ?? ''),
    warned: () => {
      if (label === undefined) return !is('does not warn about a missing label');
      if (is('warns although there is a label')) return true;
      return entries.some((e) => e.as === 'other') && !is('does not warn about an element that is no item');
    },
    shown,
    openProperty: () => open && !is('does not read as open in the property'),
    openAttribute: () => openAttribute,
    focused: () => focused,
    items: () => told().map((e) => e.id),
    itemNames: () => told().map((e) => (is('does not tell the words of an item') ? '' : e.words ?? '')),
    separators: () => {
      if (!shown() || is('tells a separator as an item')) return 0;
      return entries.filter((e) => e.as === 'separator').length;
    },
    groups: () => (is('does not tell the name of a group') ? [] : [...new Set(listed().flatMap((e) => (e.group ? [e.group] : [])))]),
    kept: () => (is('takes out an element that is no item') ? [] : entries.filter((e) => e.as === 'other').map((e) => e.id)),
    disabledTold: () => (is('does not tell that an item is disabled') ? [] : listed().filter((e) => e.off).map((e) => e.id)),
    disabledSeen: () => (is('shows a disabled item like any other') ? [] : listed().filter((e) => e.off).map((e) => e.id)),
    clicks: () => [...clicks],
    followed: () => [...followed],
    events: () => [...events],
    outerOpen: () => outerOpen,
    keysLeft: () => [...keysLeft],
    atClick: () => [...atClick],
    pageMoved: () => shown() && is('draws the list inside the page'),
    inWindow: () => !(shown() && is('lets the list leave the window')),
    reachable: () => {
      const cut = (first.at === 'edge' && is('lets the list leave the window'))
        || (first.at === 'clipped' && is('lets the list be cut off'))
        || is('does not let a long list be scrolled');
      // A list of up to three items is not long: it is reached whole.
      return cut ? many().slice(0, 3) : many();
    },
    parts: () => [
      ...(is('gives the button no part name') ? [] : ['button']), ...(is('gives the list no part name') ? [] : ['list']),
    ],
    smallTargets: () => (is('draws what is pressed smaller than a control') ? ['button', ...many()] : []),
  });

  for (const s of steps.slice(1)) {
    if (s.do === 'tab') focused = 'button';
    else if (s.do === 'key') {
      const taken = !s.held || is('takes keys with a modifier');
      if (s.held) keysLeft.push(!taken);
      if (taken) keyDown(s.key!);
      else browserKey(s.key!, s.held!);
    } else if (s.do === 'hold') {
      keyDown(s.key!);
      // The platform repeats the key, now on whatever has the focus.
      if (inList() && is('chooses with a key held down from opening')) choose(focused!, s.key as 'Enter' | ' ');
    } else if (s.do === 'press') {
      if (s.on === 'button') {
        if (items().length === 0 && is('takes the button away when no item is left')) continue;
        focused = 'button';
        if (open && shown()) {
          if (is('does not close on a press on the button')) continue;
          setOpen(false);
          if (is('loses the focus on a press on the button that closes it')) focused = null;
        } else if (open) setOpen(false);
        else if (!is('does not open on a press')) openByReader('first');
      } else if (s.on === 'beside') {
        focused = 'beside';
        if (!is('does not close on a press beside it')) {
          setOpen(false);
          if (is('takes the focus back on a press beside it')) focused = 'button';
        }
      } else if (shown() && entries.some((e) => e.id === s.on)) {
        if (entries.some((e) => e.id === s.on && e.off === 'native')) {
          // The platform sends no click to a button that it has turned off; only a faulty part does something.
          if (is('sends a click to a natively disabled button')) clicks.push(s.on!);
          if (is('closes on a press on a natively disabled button')) setOpen(false);
          continue;
        }
        focused = s.on!;
        choose(s.on!, 'press', s.held);
      }
    } else if (s.do === 'set') {
      if (s.to) {
        if (!is('does not open when the page sets the property')) openByPage();
      } else if (!is('does not close when the page sets the property')) closeByPage();
    } else if (s.do === 'change') {
      if (s.attributes!.open === true) {
        openAttribute = true;
        if (!is('does not follow the open attribute when it is set')) openByPage();
      } else if (s.attributes!.open === null) {
        openAttribute = false;
        if (!is('does not follow the open attribute when it is taken away')) closeByPage();
      }
    } else if (s.do === 'add') {
      const none = items().length === 0;
      if (!is('does not take up an added item')) entries = [...entries, s.item!];
      if (none && open && is('does not open when the first item comes')) open = false;
    } else if (s.do === 'reword') {
      if (!is('does not take up changed words')) entries = entries.map((e) => (e.id === s.id ? { ...e, words: s.words } : e));
    } else if (s.do === 'replace') {
      const at = stops().findIndex((e) => e.id === focused);
      if (!is('does not take up items that replace all of them')) entries = [...s.items!];
      if (at >= 0) {
        const left = stops();
        if (is('loses the focus when its item is removed')) focused = null;
        else focused = left[is('goes to the first item when all items are replaced') ? 0 : at]?.id ?? 'button';
      }
    } else if (s.do === 'remove') {
      const before = stops();
      const at = before.findIndex((e) => e.id === s.id);
      entries = entries.filter((e) => e.id !== s.id);
      if (focused === s.id) {
        const left = stops();
        if (is('loses the focus when its item is removed')) focused = null;
        else if (is('goes to the first item when the focused one is removed')) focused = left[0]?.id ?? 'button';
        else focused = left[at]?.id ?? left[at - 1]?.id ?? 'button';
      }
    } else if (s.do === 'read') {
      const now = observe();
      readings.push(Object.fromEntries(s.of!.map((k) => [k, now[k]()])));
    }
  }

  return { ...Object.fromEntries(Object.entries(observe()).map(([k, f]) => [k, f()])), readings };
}
