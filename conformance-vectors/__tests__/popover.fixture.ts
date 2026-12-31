/**
 * A logic model of the popover. It draws nothing: it works out, from the steps of a case, what a right part would let a
 * driver observe, or what a part with one named fault would. It proves no driver.
 */
import type { ConformanceVector } from '../schema.js';

/** The faulty samples, by the words of their lines in the harness contract. */
export const samples = [
  'does not tell the button whether it is open', 'does not warn without a button', 'does not warn about two buttons',
  'lets the second button count', 'does not name the panel', 'takes the words of the button before the label',
  'does not take the name from the button', 'shows the name in the wide form', 'gives the sheet no heading',
  'does not warn without a name', 'warns although there is a name and one button', 'takes the limit as still narrow',
  'turns to a sheet one pixel late', 'does not read narrow-below', 'reads an unreadable narrow-below as zero',
  'keeps the form when the window changes', 'closes when the window changes', 'sends an event when the form changes',
  'loses what was typed when the form changes', 'loses the scroll place when the form changes',
  'moves the focus when the form changes', 'leaves the focus out of reach when the form changes', 'opens under what stands high on the page', 'opens away from its button',
  'pushes the page', 'is cut off by what it stands in', 'leaves the window', 'cuts off long content',
  'keeps the page behind out of reach in the wide form', 'lets the page behind be reached in the narrow form',
  'tells the wide form as a dialog', 'tells the sheet as a group', 'places the panel at the end of the page for readers',
  'leaves the panel out of the Tab order after the button', 'stands in the middle instead of the lower edge',
  'shows no Close control', 'lets Tab leave the sheet', 'lets long content push Close out of sight',
  'does not open on a press', 'does not open on Enter', 'does not open on a blank', 'does not close on the button',
  'moves the focus into the wide panel', 'does not look for autofocus', 'looks for autofocus when the page opens it',
  'leaves the focus on the button in the narrow form', 'does not close on Escape', 'closes what it stands in too',
  'leaves the focus nowhere after closing', 'does not close on a press beside',
  'pulls the focus to the button after a press beside', 'leaves the focus where the press beside was in the narrow form',
  'stays open when the focus goes on', 'closes when the reader goes to another window',
  'takes the focus back from another window',
  'stays open when a link is followed', 'gives the focus to the button after the click',
  'takes the focus back from the page after a link', 'closes for a link with a modifier key',
  'closes for a link that opens a new tab', 'closes although the page cancelled the click',
  'closes on any press inside', 'does not close on Close', 'closes together with what was opened from inside',
  'sends an event when the page opens or closes it', 'moves the focus when the page opens or closes it',
  'does not move the focus into a sheet that the page opens',
  'looks for no autofocus in a sheet that the page opens',
  'does not open by the property', 'does not open by the attribute', 'does not open from the start',
  'does not reflect the attribute', 'says it is closed while it is shown', 'sends no event', 'sends the event twice',
  'sends the event before the change', 'calls every closing Escape', 'lets the page stop the event',
  'does not show added content', 'keeps the old name and heading', 'moves the focus when content changes',
  'keeps the page locked after it is removed', 'stays open when the button goes', 'sends an event when the button goes',
  'leaves the focus nowhere when the button goes', 'moves although the reader asks for less',
  'hides the content without script', 'gives no part names', 'makes the Close control too small',
  'does not let the event bubble', 'lets Shift with Tab leave the sheet from the first place',
  'lets Shift with Tab leave the sheet from the heading', 'leaves the focus on the button in a sheet without a label',
  'leaves the focus where it was when the page opens a sheet without a label',
  'leaves a focus elsewhere on the page behind the sheet when the form changes', 'reads a changed label as markup',
  'reads the label as markup', 'reads the words of the button as markup',
  'opens below a button at the lower edge', 'reads a narrow-below of zero as none',
  'squeezes the panel into the little room below',
] as const;
export type Sample = (typeof samples)[number];

type Item = {
  id: string; kind: string; words: string; autofocus?: boolean; opens?: string; takesFocus?: boolean; cancels?: boolean;
};
type Step = {
  do: string;
  attributes?: Record<string, string | boolean | null>;
  buttons?: string[];
  content?: Item[];
  window?: number;
  main?: false;
  raised?: true;
  inside?: string;
  at?: string;
  textSize?: string;
  motion?: string;
  script?: string;
  on?: string;
  held?: string;
  key?: string;
  property?: string;
  to?: boolean | number | string;
  words?: string;
  item?: Item;
  id?: string;
  of?: string[];
};
type Event = { open: boolean; reason: string };

export function runVector(vector: ConformanceVector, fault?: Sample): Record<string, unknown> {
  const steps = vector.steps as unknown as Step[];
  const is = (sample: Sample) => fault === sample;
  const page = steps[0];
  const attributes = { ...page.attributes! };
  const buttons = [...page.buttons!];
  let label = typeof attributes.label === 'string' ? attributes.label : undefined;
  const firstLabel = label;
  const content = [...page.content!];
  let window = page.window ?? 1024;
  let open = false;
  let attribute = false;
  let buttonGone = false;
  let partGone = false;
  let locked = false;
  let focused: string | null = null;
  let inner = null as Item | null;
  let outerOpen = page.inside === 'dialog';
  let typed = '';
  let scrollPlace = '';
  let everOpened = false;
  let windowLeft = false;
  const clicks: string[] = [];
  let stopping = false;
  const events: Event[] = [];
  const openAtEvent: boolean[] = [];
  const followed: string[] = [];
  const focusAtClick: (string | null)[] = [];
  const readings: Record<string, unknown>[] = [];

  const limit = (): number => {
    const given = attributes['narrow-below'];
    if (given === undefined || given === null || is('does not read narrow-below')) return 600;
    const n = Number(given);
    if (n === 0 && is('reads a narrow-below of zero as none')) return 600;
    if (Number.isFinite(n)) return n;
    return is('reads an unreadable narrow-below as zero') ? 0 : 600;
  };
  const narrow = () => {
    if (is('takes the limit as still narrow')) return window <= limit();
    if (is('turns to a sheet one pixel late')) return window < limit() - 1;
    return window < limit();
  };
  let formAtOpen = false;
  const isSheet = () => (is('keeps the form when the window changes') ? formAtOpen : narrow());
  const words = () => buttons[is('lets the second button count') && buttons.length > 1 ? 1 : 0] ?? '';
  /** What is left of a text that is read as markup: the signs and the element names are gone. */
  const readAsMarkup = (text: string) => text.split('<')
    .map((piece, i) => (i === 0 ? piece : piece.slice(piece.indexOf('>') + 1))).join('');
  let labelChanged = false;
  const labelIsMarkup = () => is('reads the label as markup') || (labelChanged && is('reads a changed label as markup'));
  const labelText = (text = '') => (labelIsMarkup() ? readAsMarkup(text) : text);
  const buttonText = (text: string) => (is('reads the words of the button as markup') ? readAsMarkup(text) : text);
  const name = (current = label): string => {
    if (is('does not name the panel')) return '';
    const fromButton = is('does not take the name from the button') ? '' : buttonText(words());
    if (is('takes the words of the button before the label')) return fromButton || labelText(current);
    return labelText(is('keeps the old name and heading') ? firstLabel : current) || fromButton;
  };
  /** The element names that the part made from a host text. */
  const made = () => {
    const from = labelIsMarkup() ? label
      : is('reads the words of the button as markup') && label === undefined ? words() : undefined;
    return [...(from ?? '').matchAll(/<([a-z]+)>/g)].map((found) => found[1]);
  };
  const focusable = () => content.filter((i) => i.kind !== 'text');

  /** A change of state: by the reader with a reason, by the page without one. */
  const become = (to: boolean, reason?: string) => {
    if (open === to) return;
    const before = open;
    if (reason !== undefined && stopping && is('lets the page stop the event')) return;
    open = to;
    attribute = is('does not reflect the attribute') ? attribute : to;
    if (to) {
      everOpened = true;
      formAtOpen = narrow();
    } else inner = null;
    const said = reason !== undefined ? reason : is('sends an event when the page opens or closes it') ? 'button' : undefined;
    if (said === undefined || is('sends no event')) return;
    const event = { open: to, reason: !to && is('calls every closing Escape') ? 'escape' : said };
    for (let n = is('sends the event twice') ? 2 : 1; n > 0; n--) {
      events.push(event);
      openAtEvent.push(is('sends the event before the change') ? before : to);
    }
  };

  /** The reader closes it; `to` is where the focus then belongs, `undefined`: leave it. */
  const close = (reason: string, to?: string | null) => {
    if (!open) return;
    become(false, reason);
    if (open) return;
    if (to !== undefined) focused = is('leaves the focus nowhere after closing') ? null : to;
  };

  const byButton = () => {
    if (buttons.length === 0 || buttonGone) return;
    if (open) {
      if (!is('does not close on the button')) close('button', 'button');
      return;
    }
    focused = 'button';
    become(true, 'button');
    if (!open) return;
    const auto = is('does not look for autofocus') ? undefined : content.find((i) => i.autofocus);
    if (narrow()) {
      if (is('leaves the focus on the button in the narrow form')) return;
      if (label === undefined && is('leaves the focus on the button in a sheet without a label')) return;
      focused = auto ? auto.id : label !== undefined || buttons[0] ? 'title' : 'close';
    } else if (auto) focused = auto.id;
    else if (is('moves the focus into the wide panel')) focused = focusable()[0]?.id ?? 'button';
  };

  const byPage = (to: boolean) => {
    const was = open;
    become(to);
    if (was === open) return;
    if (is('moves the focus when the page opens or closes it')) focused = 'button';
    else if (to && !narrow() && is('looks for autofocus when the page opens it')) {
      focused = content.find((i) => i.autofocus)?.id ?? focused;
    } else if (to && narrow()) {
      if (is('does not move the focus into a sheet that the page opens')) return;
      if (label === undefined && is('leaves the focus where it was when the page opens a sheet without a label')) return;
      const auto = is('does not look for autofocus') || is('looks for no autofocus in a sheet that the page opens')
        ? undefined : content.find((i) => i.autofocus);
      focused = auto?.id ?? 'title';
    }
    else if (!to && content.some((i) => i.id === focused)) focused = 'button';
  };

  /** A pointer outside the panel, on the page control `on` or on nothing. */
  const outside = (on: string | null) => {
    if (inner) {
      focused = inner.id;
      inner = null;
      if (is('closes together with what was opened from inside')) close('outside', 'button');
      return;
    }
    const sheet = open && isSheet();
    if (!sheet || is('lets the page behind be reached in the narrow form')) focused = on;
    if (!open || is('does not close on a press beside')) return;
    if (sheet) close('outside', is('leaves the focus where the press beside was in the narrow form') ? on : 'button');
    else close('outside', is('pulls the focus to the button after a press beside') ? 'button' : on);
  };

  const press = (on: string, held?: string) => {
    if (on === 'before' || on === 'after') return outside(on);
    if (on === 'button') {
      if (open && isSheet()) return outside(null);
      focused = 'button'; // a press gives a button the focus, whatever the part does with the press
      if (!is('does not open on a press') || open) byButton();
      return;
    }
    if (on === 'button-2') {
      if (is('lets the second button count')) byButton();
      return;
    }
    if (!open) return;
    if (on === 'close') {
      if (!isSheet() || is('shows no Close control')) return;
      focused = 'close';
      if (!is('does not close on Close')) close('close', 'button');
      return;
    }
    const item = content.find((i) => i.id === on);
    if (!item) return;
    if (item.kind === 'text') {
      if (is('closes on any press inside')) close('outside', 'button');
      return;
    }
    focused = item.id;
    if (item.kind === 'link') {
      const away = held !== undefined || item.opens === 'new-tab';
      if (!away && !is('gives the focus to the button after the click') && !is('stays open when a link is followed')) focused = 'button';
      focusAtClick.push(focused);
      clicks.push(item.id);
      if (item.takesFocus) focused = 'field';
      if (item.cancels) {
        if (is('closes although the page cancelled the click')) close('link', 'button');
        return;
      }
      followed.push(away ? `${item.id} in a new tab` : item.id);
      if (held !== undefined && is('closes for a link with a modifier key')) close('link', 'button');
      if (item.opens === 'new-tab' && is('closes for a link that opens a new tab')) close('link', 'button');
      if (away || is('stays open when a link is followed')) return;
      const keep = item.takesFocus && !is('takes the focus back from the page after a link');
      close('link', keep ? undefined : 'button');
    } else if (item.kind === 'inner') {
      inner = item;
      focused = 'inner';
    } else if (is('closes on any press inside')) close('outside', 'button');
  };

  const tabOrder = (): string[] => {
    if (open && isSheet()) {
      const own = [...(is('shows no Close control') ? [] : ['close']), ...focusable().map((i) => i.id)];
      return is('lets Tab leave the sheet') ? ['before', 'button', ...own, 'after'] : own;
    }
    const own = open && !is('leaves the panel out of the Tab order after the button') ? focusable().map((i) => i.id) : [];
    const late = open && is('leaves the panel out of the Tab order after the button') ? focusable().map((i) => i.id) : [];
    return ['before', 'button', ...own, 'after', ...late];
  };
  const tab = (step: 1 | -1) => {
    const list = tabOrder();
    const at = list.indexOf(focused ?? '');
    if (step === -1 && open && isSheet()
      && ((at === 0 && is('lets Shift with Tab leave the sheet from the first place'))
        || (focused === 'title' && is('lets Shift with Tab leave the sheet from the heading')))) {
      focused = 'button';
      return;
    }
    focused = list[at < 0 ? (step === 1 ? 0 : list.length - 1) : (at + step + list.length) % list.length];
    if (!open || isSheet() || is('stays open when the focus goes on')) return;
    if (focused !== 'button' && !content.some((i) => i.id === focused)) close('focus');
  };

  const reaches = () => {
    const out = open && !partGone && isSheet();
    if (locked || (out && !is('lets the page behind be reached in the narrow form'))) return [];
    if (open && !partGone && !out && is('keeps the page behind out of reach in the wide form')) return [];
    return ['before', 'after'];
  };

  const shown = () => open && !partGone;
  const whenShown = <T>(value: () => T): T | null => (shown() ? value() : null);
  const hasText = () => content.some((i) => i.kind === 'text');
  const observe = (): Record<string, () => unknown> => ({
    shown,
    form: () => whenShown(() => (isSheet() ? 'sheet' : 'beside')),
    openProperty: () => (shown() && is('says it is closed while it is shown') ? false : open),
    openAttribute: () => attribute,
    buttonTold: () => (buttons.length === 0 || buttonGone || is('does not tell the button whether it is open')
      ? null : open ? 'open' : 'closed'),
    warned: () => {
      if (buttons.length === 0 && !is('does not warn without a button')) return true;
      if (buttons.length > 1 && !is('does not warn about two buttons')) return true;
      if (buttons.length === 1 && !buttons[0] && !label && !is('does not warn without a name')) return true;
      return is('warns although there is a name and one button');
    },
    name: () => whenShown(() => name()),
    role: () => whenShown(() => (isSheet()
      ? is('tells the sheet as a group') ? 'group' : 'dialog'
      : is('tells the wide form as a dialog') ? 'dialog' : 'group')),
    heading: () => whenShown(() => (isSheet()
      ? is('gives the sheet no heading') ? '' : name()
      : is('shows the name in the wide form') ? name() : '')),
    closeSeen: () => whenShown(() => isSheet() && !is('shows no Close control')),
    focused: () => focused,
    noElement: () => (((vector.expect as Record<string, unknown>).noElement ?? []) as string[])
      .filter((tag) => !made().includes(tag)),
    events: () => [...events],
    bubbled: () => (is('does not let the event bubble') ? [] : [...events]),
    focusInPanel: () => whenShown(() => focused === 'title' || focused === 'close' || focused === 'inner'
      || content.some((i) => i.id === focused)),
    openAtEvent: () => [...openAtEvent],
    pointerReaches: reaches,
    readerReaches: reaches,
    pageScrolls: () => reaches().length > 0,
    onTop: () => whenShown(() => !(page.raised && is('opens under what stands high on the page'))),
    byButton: () => whenShown(() => !isSheet() && !is('opens away from its button')),
    above: () => whenShown(() => !isSheet() && !(page.at === 'bar'
      && (is('opens below a button at the lower edge') || is('squeezes the panel into the little room below')))),
    pageMoved: () => everOpened && is('pushes the page'),
    cutOff: () => whenShown(() => page.at === 'clipped' && is('is cut off by what it stands in')),
    inWindow: () => whenShown(() => !(page.at !== undefined && is('leaves the window'))
      && !(page.at === 'bar' && is('opens below a button at the lower edge'))),
    reachable: () => whenShown(() => {
      const ids = content.map((i) => i.id);
      if (page.at === 'bar' && is('squeezes the panel into the little room below')) return [];
      return hasText() && is('cuts off long content') ? ids.slice(0, 1) : ids;
    }),
    inSight: () => whenShown(() => [
      ...(isSheet() && !is('gives the sheet no heading') ? ['title'] : []),
      ...(isSheet() && !is('shows no Close control') && !(hasText() && is('lets long content push Close out of sight')) ? ['close'] : []),
    ]),
    atLowerEdge: () => whenShown(() => isSheet() && !is('stands in the middle instead of the lower edge')),
    typed: () => typed,
    scrollPlace: () => scrollPlace,
    followed: () => [...followed],
    clicks: () => [...clicks],
    windowLeft: () => windowLeft,
    focusAtClick: () => [...focusAtClick],
    innerOpen: () => inner !== null,
    outerOpen: () => outerOpen,
    moved: () => everOpened && (page.motion !== 'reduced' || is('moves although the reader asks for less')),
    parts: () => whenShown(() => (is('gives no part names') ? [] : isSheet()
      ? ['panel', ...(is('gives the sheet no heading') ? [] : ['title']), ...(is('shows no Close control') ? [] : ['close'])]
      : ['panel'])),
    smallTargets: () => whenShown(() => (is('makes the Close control too small') ? ['close'] : [])),
    readerOrder: () => ['before', 'button',
      ...(shown() && !is('places the panel at the end of the page for readers') ? ['panel'] : []), 'after',
      ...(shown() && is('places the panel at the end of the page for readers') ? ['panel'] : [])],
    seenOrder: () => ['before', 'button',
      ...(page.script === 'off' && !is('hides the content without script') ? content.map((i) => i.id) : []), 'after'],
  });

  if (attributes.open === true && !is('does not open by the attribute') && !is('does not open from the start')) byPage(true);

  for (const s of steps.slice(1)) {
    if (s.do === 'press') press(s.on!, s.held);
    else if (s.do === 'press-beside') outside(null);
    else if (s.do === 'focus') focused = s.on!;
    else if (s.do === 'key') {
      if (s.key === 'Escape') {
        if (is('does not close on Escape')) continue;
        if (inner) {
          focused = inner.id;
          inner = null;
          if (is('closes together with what was opened from inside')) close('escape', 'button');
        } else if (open) {
          close('escape', 'button');
          if (is('closes what it stands in too')) outerOpen = false;
        } else outerOpen = false;
      } else if (focused === 'button') {
        const not = s.key === 'Enter' ? is('does not open on Enter') : is('does not open on a blank');
        if (!not || open) byButton();
      }
    } else if (s.do === 'tab') tab(1);
    else if (s.do === 'back-tab') tab(-1);
    else if (s.do === 'set') {
      if (!s.to || !is('does not open by the property')) byPage(s.to as boolean);
    } else if (s.do === 'change') {
      const next = s.attributes!;
      if ('open' in next) {
        if (next.open === null) byPage(false);
        else if (!is('does not open by the attribute')) byPage(true);
        attribute = next.open !== null;
      }
      if ('label' in next) {
        label = next.label as string;
        labelChanged = true;
        if (is('moves the focus when content changes')) focused = 'title';
      }
    } else if (s.do === 'width') {
      const before = narrow();
      window = s.to as number;
      if (!open || before === narrow()) continue;
      if (is('closes when the window changes')) become(false, 'outside');
      if (is('sends an event when the form changes')) events.push({ open: true, reason: 'button' });
      if (is('loses what was typed when the form changes')) typed = '';
      if (is('loses the scroll place when the form changes')) scrollPlace = '';
      if (open && !is('leaves the focus out of reach when the form changes')) {
        const inside = focused === 'title' || focused === 'close' || focused === 'inner' || content.some((i) => i.id === focused);
        const stays = focused !== 'button' && is('leaves a focus elsewhere on the page behind the sheet when the form changes');
        if (isSheet() && !inside && !stays) focused = 'title';
        else if (!isSheet() && (focused === 'title' || focused === 'close')) focused = 'button';
      }
      if (is('moves the focus when the form changes')) focused = isSheet() ? 'close' : 'after';
    } else if (s.do === 'type') {
      if (open && content.some((i) => i.id === s.on)) {
        focused = s.on!;
        typed = s.words!;
      }
    } else if (s.do === 'scroll') {
      if (open) scrollPlace = s.to as string;
    } else if (s.do === 'add') {
      if (!is('does not show added content')) content.push(s.item!);
      if (is('moves the focus when content changes')) focused = 'title';
    } else if (s.do === 'leave-window') {
      windowLeft = !is('takes the focus back from another window');
      if (is('closes when the reader goes to another window')) close('focus');
    } else if (s.do === 'stop') stopping = true;
    else if (s.do === 'remove-part') {
      if (open && isSheet() && is('keeps the page locked after it is removed')) locked = true;
      partGone = true;
    } else if (s.do === 'remove' || s.do === 'hide') {
      buttonGone = true;
      if (!open || is('stays open when the button goes')) continue;
      become(false, is('sends an event when the button goes') ? 'button' : undefined);
      focused = is('leaves the focus nowhere when the button goes') ? null : page.main === false ? 'start' : 'main';
    } else if (s.do === 'read') {
      const now = observe();
      readings.push(Object.fromEntries(s.of!.map((k) => [k, now[k]()])));
    }
  }

  return { ...Object.fromEntries(Object.entries(observe()).map(([k, f]) => [k, f()])), readings };
}
