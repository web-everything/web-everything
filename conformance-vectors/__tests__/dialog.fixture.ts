/**
 * A logic model of the dialog. It draws nothing: it works out, from the steps of a case, what a right part would let a
 * driver observe, or what a part with one named fault would. It proves no driver.
 */
import type { ConformanceVector } from '../schema.js';

/** The faulty samples, by the words of their lines in the harness contract. */
export const samples = [
  'shows no title', 'does not name the dialog by the label', 'does not warn about a missing label',
  'warns although the dialog has a label', 'does not open by the property', 'does not open by the attribute',
  'says it is closed while it is shown', 'sends no dialog-opened', 'sends dialog-opened twice',
  'lets the pointer reach the page behind', 'lets assistive technology reach the page behind',
  'lets the page behind scroll', 'opens under what stands high on the page', 'does not move the focus into the dialog',
  'puts the focus on Close first', 'does not look for autofocus', 'lets Tab leave the dialog', 'shows no Close control',
  'does not close on Close', 'does not close on Escape', 'does not close on a press beside',
  'closes on a press that began inside', 'sends no dialog-cancel', 'closes although the page stopped it',
  'loses the content when stopped', 'moves the focus when stopped', 'does not ask on the back gesture',
  'asks before the page closes it', 'asks before a form closes it', 'does not close when the property is set to false',
  'does not close when the attribute is taken away', 'says it is open after it closed', 'does not say why it closed',
  'calls Escape a press beside', 'calls a press beside the Close control', 'calls the Close control Escape',
  'leaves the focus nowhere after closing', 'gives the focus back only when the reader closes',
  'leaves the focus nowhere when the earlier element is gone', 'goes to the start although there is main content',
  'goes to main content that is not there', 'sends dialog-closed before the focus is back',
  'sends dialog-closed twice', 'does not close for a dialog form', 'does not take the value of the pressed button',
  'closes for every form', 'keeps other forms from sending', 'closes every dialog on Escape',
  'closes every dialog on a press beside', 'lets long content push the actions out of sight',
  'cuts off long content', 'grows past a narrow window', 'makes the Close control too small',
  'moves the focus when content changes', 'keeps the old title', 'keeps the old name', 'does not show added content',
  'keeps the page locked after it is removed', 'moves although the reader asks for less',
  'gives the panel no part name', 'gives the title no part name', 'gives the Close control no part name',
  'gives the content no part name', 'gives the actions no part name', 'gives dialog-cancel no reason', 'calls the back gesture the Close control',
  'calls closing by the page Escape', 'calls closing by a form a press beside', 'does not open from the start',
  'puts the focus on a title that is not there',
  'returns to where the focus was, not to the control pressed last', 'passes over the dialog below',
  'closes although the page stopped the form', 'keeps the value of the last closing',
  'leaves the one inside open when the page closes the lower one', 'closes the lower one before the one inside it',
  'sends dialog-closed when it is taken out', 'is closed when it is put back', 'lets the events bubble',
  'closes at the second Escape without asking', 'closes at the second press beside without asking',
  'does not close on the back gesture', 'calls a closing by the back gesture a press beside',
  'leaves the focus nowhere after the back gesture', 'takes the value of the first button of the form',
  'closes first only those that stand inside the one the page closes',
  'reaches the actions before the content', 'does not open again after the reader closed it',
  'does not take in a dialog that is open from the start', 'loses the value of a button of the library',
] as const;
export type Sample = (typeof samples)[number];

type Item = { id: string; kind: string; words: string; value?: string; autofocus?: boolean };
type Step = {
  do: string;
  attributes?: Record<string, string | boolean | null>;
  content?: Item[];
  actions?: Item[];
  main?: false;
  raised?: true;
  width?: string;
  motion?: string;
  on?: string;
  of?: string | string[];
  property?: string;
  inside?: string;
  takesFocus?: boolean;
  event?: string;
  to?: boolean | string;
  words?: string;
  item?: Item;
  id?: string;
};
/** How the reader tried to close. */
type Way = 'key' | 'beside' | 'back';
type Dialog = {
  id: string; label?: string; first?: string; open: boolean; content: Item[]; actions: Item[]; from: string | null;
  inside?: string;
  /** The dialog the focus was in when this one opened. */
  openedFrom?: string;
};

export function runVector(vector: ConformanceVector, fault?: Sample): Record<string, unknown> {
  const steps = vector.steps as unknown as Step[];
  const is = (sample: Sample) => fault === sample;
  const page = steps[0];
  const mount = (id: string, s: Step): Dialog => {
    const label = typeof s.attributes!.label === 'string' ? s.attributes!.label : undefined;
    return { id, label, first: label, open: false, content: [...s.content!], actions: [...s.actions!], from: null, inside: s.inside };
  };

  const dialogs: Record<string, Dialog> = { first: mount('first', page) };
  let stack: Dialog[] = [];
  let opener = true;
  let focused: string | null = null;
  let stopping = false;
  let stoppingForms = false;
  /** The ways of the reader that the page has stopped. */
  const refused: Way[] = [];
  let taken: Dialog | undefined;
  const removed = new Set<string>();
  const closedOrder: string[] = [];
  let locked = false;
  let everOpened = false;
  let returnValue = '';
  const typed: Record<string, string> = {};
  const events: string[] = [];
  const reasons: (string | null)[] = [];
  const cancelReasons: (string | null)[] = [];
  const focusAtClosed: (string | null)[] = [];
  const submitted: string[] = [];
  const readings: Record<string, unknown>[] = [];
  const top = (): Dialog | undefined => stack[stack.length - 1];
  /** Where each `tab` step put the focus, in order. */
  const tabbed: (string | null)[] = [];

  const stops = (d: Dialog) => [
    ...(is('shows no Close control') ? [] : ['close']),
    ...(is('reaches the actions before the content') ? [...d.actions, ...d.content] : [...d.content, ...d.actions])
      .filter((i) => i.kind !== 'text').map((i) => i.id),
    ...(is('lets Tab leave the dialog') ? ['opener', 'behind'] : []),
  ];

  /** Set once the reader has closed a dialog. */
  let closedByTheReader = false;
  /** Set while the dialogs that are open from the start are opened. */
  let starting = false;

  const openIt = (d: Dialog) => {
    if (stack.includes(d)) return;
    if (closedByTheReader && is('does not open again after the reader closed it')) return;
    d.from = focused;
    const under = top();
    const holds = under && ['title', 'close', ...under.content.map((i) => i.id), ...under.actions.map((i) => i.id)];
    d.openedFrom = holds && focused !== null && holds.includes(focused) ? under!.id : undefined;
    d.open = true;
    stack = [...stack, d];
    if (d.id === 'first' && !is('keeps the value of the last closing')) returnValue = '';
    everOpened = true;
    if (!is('sends no dialog-opened')) events.push('dialog-opened');
    if (is('sends dialog-opened twice')) events.push('dialog-opened');
    if (is('does not move the focus into the dialog')) return;
    if (starting && is('does not take in a dialog that is open from the start')) return;
    const auto = [...d.content, ...d.actions].find((i) => i.autofocus);
    if (auto && !is('does not look for autofocus')) focused = auto.id;
    else if (is('puts the focus on Close first')) focused = 'close';
    else focused = d.label !== undefined || is('puts the focus on a title that is not there') ? 'title' : 'close';
  };

  const back = (d: Dialog): string | null => {
    if (d.from !== null && !removed.has(d.from)) return d.from;
    if (is('leaves the focus nowhere when the earlier element is gone')) return null;
    if (top() && !is('passes over the dialog below')) return 'title';
    if (page.main === false) return is('goes to main content that is not there') ? null : 'start';
    return is('goes to the start although there is main content') ? 'start' : 'main';
  };

  const close = (d: Dialog, reason: string, byReader: boolean, way?: Way) => {
    if (!stack.includes(d)) return;
    stack = stack.filter((one) => one !== d);
    d.open = false;
    if (byReader) closedByTheReader = true;
    let to = back(d);
    if (way === 'back' && is('calls a closing by the back gesture a press beside')) reason = 'outside';
    if (way === 'back' && is('leaves the focus nowhere after the back gesture')) to = null;
    if (is('leaves the focus nowhere after closing')) to = null;
    if (!byReader && is('gives the focus back only when the reader closes')) to = null;
    const early = is('sends dialog-closed before the focus is back');
    const at = early ? focused : to;
    focused = to;
    const times = is('sends dialog-closed twice') ? 2 : 1;
    for (let n = 0; n < times; n++) {
      events.push('dialog-closed');
      closedOrder.push(d.id);
      reasons.push(is('does not say why it closed') ? null : reason);
      focusAtClosed.push(at);
    }
  };

  const cancel = (reason: string) => {
    events.push('dialog-cancel');
    cancelReasons.push(is('gives dialog-cancel no reason') ? null : reason);
  };

  /** One of the reader's ways to close: the page is asked first. */
  const ask = (reason: string, way?: Way) => {
    const d = top();
    if (!d) return;
    const unasked = (way === 'key' && refused.includes(way) && is('closes at the second Escape without asking'))
      || (way === 'beside' && refused.includes(way) && is('closes at the second press beside without asking'));
    if (!unasked && !is('sends no dialog-cancel')) {
      cancel(reason);
      if (stopping && !is('closes although the page stopped it')) {
        if (way) refused.push(way);
        if (is('loses the content when stopped')) for (const k of Object.keys(typed)) delete typed[k];
        if (is('moves the focus when stopped')) focused = 'title';
        return;
      }
    }
    if (way === 'back' && is('does not close on the back gesture')) return;
    close(d, reason, true, way);
  };

  const byPage = (d: Dialog) => {
    if (!stack.includes(d)) return;
    if (is('asks before the page closes it')) {
      cancel('explicit');
      if (stopping) return;
    }
    const reason = is('calls closing by the page Escape') ? 'escape' : 'explicit';
    const over = is('leaves the one inside open when the page closes the lower one')
      ? [] : stack.slice(stack.indexOf(d) + 1).filter((one) => one.inside === d.id
        || (one.openedFrom === d.id && !is('closes first only those that stand inside the one the page closes')));
    const order = is('closes the lower one before the one inside it') ? [d, ...over] : [...over.reverse(), d];
    for (const one of order) close(one, reason, false);
  };

  const press = (on: string) => {
    const d = top();
    if (!d) return;
    if (on === 'close') {
      if (is('shows no Close control')) return;
      focused = 'close';
      if (!is('does not close on Close')) ask(is('calls the Close control Escape') ? 'escape' : 'explicit');
      return;
    }
    const item = [...d.content, ...d.actions].find((i) => i.id === on);
    if (!item) return;
    focused = item.id;
    if (item.kind === 'form-button' || item.kind === 'library-button') {
      if (is('does not close for a dialog form')) return;
      if (stoppingForms && !is('closes although the page stopped the form')) return;
      const taken = is('takes the value of the first button of the form')
        ? [...d.content, ...d.actions].find((i) => i.kind === 'form-button' || i.kind === 'library-button')! : item;
      const lost = item.kind === 'library-button' && is('loses the value of a button of the library');
      if (!is('does not take the value of the pressed button') && !lost) returnValue = taken.value!;
      if (is('asks before a form closes it')) cancel('explicit');
      close(d, is('calls closing by a form a press beside') ? 'outside' : 'explicit', false);
    } else if (item.kind === 'send-button') {
      if (!is('keeps other forms from sending')) submitted.push(item.id);
      if (is('closes for every form')) close(d, 'explicit', false);
    }
  };

  const behind = () => {
    const things = opener ? ['opener', 'behind'] : ['behind'];
    return stack.length === 0 && !locked ? things : [];
  };

  const observe = (): Record<string, () => unknown> => ({
    title: () => (top() ? (is('shows no title') ? '' : (is('keeps the old title') ? top()!.first : top()!.label) ?? '') : null),
    name: () => (top() ? (is('does not name the dialog by the label') ? '' : (is('keeps the old name') ? top()!.first : top()!.label) ?? '') : null),
    warned: () => is('warns although the dialog has a label')
      || (Object.values(dialogs).some((d) => d.first === undefined) && !is('does not warn about a missing label')),
    focusIn: () => {
      const d = top();
      const inside = d && ['title', 'close', ...d.content.map((i) => i.id), ...d.actions.map((i) => i.id)];
      return inside && focused !== null && inside.includes(focused) ? d!.id : null;
    },
    closedOrder: () => [...closedOrder],
    bubbled: () => (is('lets the events bubble') ? [...events] : []),
    closeSeen: () => (top() ? !is('shows no Close control') : null),
    openProperty: () => {
      const d = dialogs.first;
      if (stack.includes(d)) return !is('says it is closed while it is shown');
      return everOpened && is('says it is open after it closed') ? true : d.open;
    },
    shown: () => stack.map((d) => d.id),
    pointerReaches: () => (is('lets the pointer reach the page behind') ? ['opener', 'behind'] : behind()),
    readerReaches: () => (is('lets assistive technology reach the page behind') ? ['opener', 'behind'] : behind()),
    onTop: () => (top() ? !(page.raised && is('opens under what stands high on the page')) : null),
    pageScrolls: () => (stack.length === 0 && !locked) || is('lets the page behind scroll'),
    focused: () => focused,
    tabReached: () => tabbed.slice(0, 3).map(String).sort(),
    tabAgain: () => tabbed.length > 3 && tabbed[0] === tabbed[3],
    contentFirst: () => tabbed.includes('note') && (!tabbed.includes('done') || tabbed.indexOf('note') < tabbed.indexOf('done')),
    events: () => [...events],
    reasons: () => [...reasons],
    cancelReasons: () => [...cancelReasons],
    focusAtClosed: () => [...focusAtClosed],
    typed: () => typed.note ?? '',
    returnValue: () => returnValue,
    submitted: () => [...submitted],
    inSight: () => {
      const d = top();
      if (!d) return null;
      const long = d.content.some((i) => i.kind === 'text');
      const actions = long && is('lets long content push the actions out of sight') ? [] : d.actions.map((i) => i.id);
      return [...(is('shows no title') ? [] : ['title']), ...(is('shows no Close control') ? [] : ['close']), ...actions];
    },
    reachable: () => {
      const d = top();
      if (!d) return null;
      const long = d.content.some((i) => i.kind === 'text');
      const ids = d.content.map((i) => i.id);
      return long && is('cuts off long content') ? ids.slice(0, 1) : ids;
    },
    inWindow: () => (top() ? !(page.width === 'narrow' && is('grows past a narrow window')) : null),
    smallTargets: () => (top() ? (is('makes the Close control too small') ? ['close'] : []) : null),
    moved: () => everOpened && (page.motion !== 'reduced' || is('moves although the reader asks for less')),
    parts: () => (top() ? ([
      ['panel', 'gives the panel no part name'], ['title', 'gives the title no part name'],
      ['close', 'gives the Close control no part name'], ['content', 'gives the content no part name'],
      ['actions', 'gives the actions no part name'],
    ] as const).filter(([, sample]) => !is(sample)).map(([name]) => name) : []),
  });

  // A dialog that has `open` from the start.
  if (page.attributes!.open !== undefined && !is('does not open by the attribute')
    && !is('does not open from the start')) {
    starting = true;
    openIt(dialogs.first!);
    starting = false;
  }

  for (const s of steps.slice(1)) {
    const d = top();
    if (s.do === 'render-second') dialogs.second = mount('second', s);
    else if (s.do === 'focus') focused = s.on!;
    else if (s.do === 'press-page') {
      if (s.takesFocus !== false) focused = s.on!;
      openIt(dialogs.first);
      if (!is('returns to where the focus was, not to the control pressed last')) dialogs.first.from = s.on!;
    } else if (s.do === 'put-back') {
      if (!taken) continue;
      if (is('is closed when it is put back')) taken.open = false;
      else {
        stack = [...stack, taken];
        focused = 'title';
      }
      taken = undefined;
    }
    else if (s.do === 'set') {
      const one = dialogs[(s.of as string | undefined) ?? 'first'];
      if (s.to) {
        if (!is('does not open by the property')) openIt(one);
      } else if (!is('does not close when the property is set to false')) byPage(one);
    } else if (s.do === 'change') {
      const one = dialogs.first;
      if ('open' in s.attributes!) {
        if (s.attributes!.open !== null) {
          if (!is('does not open by the attribute')) openIt(one);
        } else if (!is('does not close when the attribute is taken away')) byPage(one);
      }
      if ('label' in s.attributes!) {
        one.label = s.attributes!.label as string;
        if (is('moves the focus when content changes')) focused = 'title';
      }
    } else if (s.do === 'tab') {
      if (!d) continue;
      const list = stops(d);
      focused = list[(list.indexOf(focused ?? '') + 1) % list.length];
      tabbed.push(focused);
    } else if (s.do === 'press') press(s.on!);
    else if (s.do === 'press-beside') {
      if (is('does not close on a press beside')) continue;
      const reason = is('calls a press beside the Close control') ? 'explicit' : 'outside';
      const below = is('closes every dialog on a press beside') ? stack.slice(0, -1) : [];
      const was = stack.length;
      ask(reason, 'beside');
      if (stack.length < was) for (const one of below.reverse()) close(one, reason, true);
    } else if (s.do === 'drag') {
      if (is('closes on a press that began inside')) ask('outside');
    } else if (s.do === 'key') {
      if (is('does not close on Escape')) continue;
      const reason = is('calls Escape a press beside') ? 'outside' : 'escape';
      const below = is('closes every dialog on Escape') ? stack.slice(0, -1) : [];
      const was = stack.length;
      ask(reason, 'key');
      if (stack.length < was) for (const one of below.reverse()) close(one, reason, true);
    } else if (s.do === 'back') {
      if (d && is('does not ask on the back gesture')) close(d, 'escape', true, 'back');
      else ask(is('calls the back gesture the Close control') ? 'explicit' : 'escape', 'back');
    } else if (s.do === 'stop') {
      if (s.event === 'submit') stoppingForms = true;
      else stopping = true;
    }
    else if (s.do === 'type') {
      if (d && d.content.some((i) => i.id === s.on)) {
        focused = s.on!;
        typed[s.on!] = s.words!;
      }
    } else if (s.do === 'add') {
      if (d && !is('does not show added content')) d.content.push(s.item!);
      if (is('moves the focus when content changes')) focused = 'title';
    } else if (s.do === 'remove-dialog') {
      if (d && is('keeps the page locked after it is removed')) locked = true;
      stack = stack.filter((one) => one !== d);
      taken = d;
      if (d && is('sends dialog-closed when it is taken out')) {
        events.push('dialog-closed');
        reasons.push('explicit');
        closedOrder.push(d.id);
        focusAtClosed.push(focused);
      }
    } else if (s.do === 'remove') {
      removed.add(s.id!);
      if (s.id === 'opener') opener = false;
      for (const one of Object.values(dialogs)) one.content = one.content.filter((i) => i.id !== s.id);
    } else if (s.do === 'read') {
      const now = observe();
      readings.push(Object.fromEntries((s.of as string[]).map((k) => [k, now[k]()])));
    }
  }

  return { ...Object.fromEntries(Object.entries(observe()).map(([k, f]) => [k, f()])), readings };
}
