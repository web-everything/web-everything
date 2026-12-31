/**
 * A logic model of the tooltip. It draws nothing: it works out, from the steps of a case, what a right part would let a
 * driver observe, or what a part with one named fault would. It proves no driver.
 */
import type { ConformanceVector } from '../schema.js';

/** The faulty samples, by the words of their lines in the harness contract. */
export const samples = [
  'does not tell the words as a description', 'tells the words only while they are seen',
  'drops the description of the page', 'uses the words as the name',
  'does not warn about a missing for', 'does not warn about an unknown for', 'warns although the control is there',
  'does not find a control that comes later', 'opens at once for a passing pointer',
  'does not open when the pointer rests', 'does not open for the keyboard', 'waits before opening for the keyboard',
  'opens when the focus comes from a press', 'does not close on a press of the control',
  'closes on the way to the tooltip', 'closes by a clock', 'closes although the control has the focus',
  'closes although the pointer is there', 'stays open when pointer and focus have left', 'does not close on Escape',
  'lets Escape close what is around as well', 'takes Escape when nothing is seen', 'moves the focus on Escape',
  'opens again although the reader stayed', 'does not open again after Escape', 'shows two tooltips at once',
  'makes the tooltip a stop for Tab', 'makes a tooltip that scrolls a stop for Tab',
  'takes the focus on a press', 'does not warn about something to press',
  'ignores placement', 'takes start as the left side', 'does not turn at the edge', 'covers the control',
  'is cut off by the box around the control', 'leaves the window with large text', 'keeps the old words in sight',
  'keeps telling the old words', 'stays open when the control is removed',
  'stays in sight when the tooltip is removed', 'keeps the description when the tooltip is removed',
  'blocks the long press', 'gives the panel no part name',
  'does not close on Escape with the focus elsewhere', 'keeps to a side that has no room',
  'opens again once the pointer has left, although the focus stays',
  'opens again once the focus has left, although the pointer stays',
  'leaves its description on a control that is removed',
  'takes the description of the page from a control that is removed',
  'opens again after a press once the pointer has left, although the focus stays',
  'opens again after a press once the focus has left, although the pointer stays',
] as const;
export type Sample = (typeof samples)[number];

type Control = { id: string; name: string; description?: string };
type Tip = { for?: string; words: string; placement?: string; button?: string };
type Step = {
  do: string;
  controls?: Control[];
  tooltips?: Tip[];
  around?: string;
  box?: string;
  edge?: string;
  room?: string;
  dir?: 'rtl';
  width?: string;
  textSize?: string;
  on?: string;
  for?: string;
  key?: string;
  of?: string | string[];
  to?: string;
  control?: Control;
  id?: string;
};
/** One tooltip as the part holds it: `told` is what was first read, `gone` whether the page removed it. */
type Held = Tip & { first: string; gone: boolean };

export function runVector(vector: ConformanceVector, fault?: Sample): Record<string, unknown> {
  const steps = vector.steps as unknown as Step[];
  const is = (sample: Sample) => fault === sample;
  const page = steps[0];

  let controls: Control[] = [...page.controls!];
  const atStart = new Set(controls.map((c) => c.id));
  const tips: Held[] = page.tooltips!.map((t) => ({ ...t, first: t.words, gone: false }));
  /** The control a tooltip describes, if it is on the page. */
  const controlOf = (t: Held) => controls.find((c) => c.id === t.for
    && (atStart.has(c.id) || !is('does not find a control that comes later')));
  const tipOf = (id: string | null) => tips.find((t) => !t.gone && t.for === id && controlOf(t));

  let pointer: { control?: string; tip?: Held } = {};
  let focused: string | null = null;
  let aroundOpen = page.around !== undefined;
  let open: Held[] = [];
  const dismissed = new Set<Held>();
  /** Of those, the ones that a press on the control closed. */
  const byPress = new Set<Held>();
  const longPressLeft: boolean[] = [];
  const readings: Record<string, unknown>[] = [];

  const reached = (t: Held) => pointer.tip === t || (pointer.control !== undefined && pointer.control === t.for)
    || focused === t.for;
  const show = (t: Held | undefined) => {
    if (!t || open.includes(t)) return;
    if (dismissed.has(t)) return;
    open = is('shows two tooltips at once') ? [...open, t] : [t];
  };
  const dismiss = (t: Held) => {
    open = open.filter((o) => o !== t);
    if (!is('opens again although the reader stayed')) dismissed.add(t);
  };
  /** After the pointer or the focus moved. */
  const settle = () => {
    for (const t of [...dismissed]) {
      const pointerLeft = pointer.tip !== t && pointer.control !== t.for;
      if ((!reached(t) && !is('does not open again after Escape'))
        || (pointerLeft && is('opens again once the pointer has left, although the focus stays'))
        || (focused !== t.for && is('opens again once the focus has left, although the pointer stays'))
        || (byPress.has(t) && pointerLeft
          && is('opens again after a press once the pointer has left, although the focus stays'))
        || (byPress.has(t) && focused !== t.for
          && is('opens again after a press once the focus has left, although the pointer stays'))) {
        dismissed.delete(t);
        byPress.delete(t);
      }
    }
    open = open.filter((t) => reached(t) || is('stays open when pointer and focus have left'));
  };

  /** Whether the words are too many for the window, so that the reader scrolls them. */
  const scrolls = (t: Held) => page.width === 'narrow' && page.textSize === 'large' && t.words.length > 2000;
  // A part with a fault that makes a tooltip a stop draws its box right after the control, in the order of `Tab`.
  const stopsInOrder = () => [
    ...controls.flatMap((c) => {
      const tip = tipOf(c.id);
      const stop = is('makes the tooltip a stop for Tab') ? tip !== undefined
        : is('makes a tooltip that scrolls a stop for Tab') && open.some((t) => t === tip && scrolls(t));
      return stop ? [c.id, 'tooltip'] : [c.id];
    }),
    'after',
  ];

  const names = () => Object.fromEntries(controls.map((c) => {
    const t = tipOf(c.id);
    return [c.id, t && is('uses the words as the name') ? t.words : c.name];
  }));
  /** What is told as the description of each control that the page has taken out. */
  const removed: [string, string[]][] = [];
  const described = () => Object.fromEntries([...controls.map(describedNow), ...removed]);
  const describedNow = (c: Control): [string, string[]] => {
    const list: string[] = [];
    const t = tips.find((one) => one.for === c.id && controlOf(one)
      && (!one.gone || is('keeps the description when the tooltip is removed')));
    const told = t && !is('does not tell the words as a description') && !is('uses the words as the name')
      && (open.includes(t) || !is('tells the words only while they are seen'));
    if (c.description && !(told && is('drops the description of the page'))) list.push(c.description);
    if (told) list.push(is('keeps telling the old words') ? t!.first : t!.words);
    return [c.id, list.sort()];
  };

  const seen = () => tips.filter((t) => open.includes(t)).map((t) => (is('keeps the old words in sight') ? t.first : t.words));
  const single = () => tips.find((t) => open.includes(t));
  const side = (): string | null => {
    const t = single();
    if (!t) return null;
    let asked = is('ignores placement') ? 'top' : t.placement ?? 'top';
    if (asked === 'start' && page.dir === 'rtl' && is('takes start as the left side')) asked = 'end';
    if (page.room && (asked === 'start' || asked === 'end') && !is('keeps to a side that has no room')) return 'top';
    if (page.edge === asked && !is('does not turn at the edge')) return asked === 'top' ? 'bottom' : 'top';
    return asked;
  };
  const whole = (): boolean | null => {
    if (!single()) return null;
    if (page.edge !== undefined && side() === page.edge) return false;
    if (page.room && (side() === 'start' || side() === 'end')) return false;
    if (page.box && is('is cut off by the box around the control')) return false;
    return !(page.textSize && is('leaves the window with large text'));
  };
  const warned = () => {
    if (is('warns although the control is there')) return true;
    return tips.some((t) => (t.for === undefined && !is('does not warn about a missing for'))
      || (t.for !== undefined && !controls.some((c) => c.id === t.for) && !is('does not warn about an unknown for'))
      || (t.button !== undefined && !is('does not warn about something to press')));
  };

  const observe = (): Record<string, () => unknown> => ({
    names,
    described,
    seen,
    focused: () => focused,
    warned,
    aroundOpen: () => aroundOpen,
    placed: side,
    aboveOrBelow: () => (single() ? side() === 'top' || side() === 'bottom' : null),
    whole,
    covers: () => (single() ? is('covers the control') : null),
    longPressLeft: () => [...longPressLeft],
    parts: () => (single() && !is('gives the panel no part name') ? ['panel'] : []),
  });

  for (const s of steps.slice(1)) {
    if (s.do === 'hover') {
      pointer = { control: s.on };
      settle();
      if (is('opens at once for a passing pointer')) show(tipOf(s.on!));
    } else if (s.do === 'wait') {
      if (focused !== null && is('waits before opening for the keyboard')) show(tipOf(focused));
      if (pointer.control !== undefined && !is('does not open when the pointer rests')) show(tipOf(pointer.control));
      if (s.for === 'long' && is('closes by a clock')) open = [];
    } else if (s.do === 'travel') {
      const t = single();
      if (!t) continue;
      if (is('closes on the way to the tooltip')) open = [];
      pointer = { tip: t };
      settle();
    } else if (s.do === 'away') {
      pointer = {};
      if (focused !== null && is('closes although the control has the focus')) open = [];
      settle();
    } else if (s.do === 'tab' || s.do === 'back-tab') {
      const stops = stopsInOrder();
      const at = stops.indexOf(focused ?? '') + (s.do === 'tab' ? 1 : -1);
      focused = stops[Math.max(0, Math.min(at, stops.length - 1))];
      if (is('closes although the pointer is there')) open = open.filter((t) => t.for === focused);
      settle();
      if (!is('does not open for the keyboard') && !is('waits before opening for the keyboard')) show(tipOf(focused));
    } else if (s.do === 'press') {
      if (s.on === 'tooltip') {
        if (is('takes the focus on a press')) focused = 'tooltip';
        continue;
      }
      pointer = { control: s.on };
      focused = s.on!;
      settle();
      const t = tipOf(s.on!);
      if (!t) continue;
      if (is('opens when the focus comes from a press')) show(t);
      else if (!is('does not close on a press of the control')) {
        byPress.add(t);
        dismiss(t);
      }
    } else if (s.do === 'long-press') {
      longPressLeft.push(!is('blocks the long press'));
    } else if (s.do === 'key') {
      if (open.length === 0) {
        if (!is('takes Escape when nothing is seen')) aroundOpen = false;
        continue;
      }
      if (is('does not close on Escape')) continue;
      if (is('does not close on Escape with the focus elsewhere') && !open.some((t) => t.for === focused)) {
        aroundOpen = false;
        continue;
      }
      for (const t of [...open]) dismiss(t);
      if (is('lets Escape close what is around as well')) aroundOpen = false;
      if (is('moves the focus on Escape')) focused = null;
    } else if (s.do === 'words') {
      for (const t of tips) if (t.for === s.of) t.words = s.to!;
    } else if (s.do === 'add') {
      controls = [...controls, s.control!];
    } else if (s.do === 'remove') {
      const t = tipOf(s.id!);
      const gone = controls.find((c) => c.id === s.id);
      if (gone) {
        // The part takes back what it put on the control, and leaves what the page gave.
        let left = describedNow(gone)[1];
        if (t && !is('leaves its description on a control that is removed')) {
          left = left.filter((words) => words !== t.words && words !== t.first);
        }
        if (is('takes the description of the page from a control that is removed')) left = [];
        removed.push([gone.id, left]);
      }
      controls = controls.filter((c) => c.id !== s.id);
      if (focused === s.id) focused = null;
      if (pointer.control === s.id) pointer = {};
      if (t && !is('stays open when the control is removed')) open = open.filter((o) => o !== t);
    } else if (s.do === 'remove-tooltip') {
      for (const t of tips) {
        if (t.for !== s.of) continue;
        t.gone = true;
        if (!is('stays in sight when the tooltip is removed')) open = open.filter((o) => o !== t);
      }
    } else if (s.do === 'read') {
      const now = observe();
      readings.push(Object.fromEntries((s.of as string[]).map((k) => [k, now[k]()])));
    }
  }

  return { ...Object.fromEntries(Object.entries(observe()).map(([k, f]) => [k, f()])), readings };
}
