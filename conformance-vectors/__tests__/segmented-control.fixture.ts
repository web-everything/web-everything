/**
 * A logic model of the segmented control. It draws nothing: it works out, from the steps of a case, what a right part
 * would let a driver observe, or what a part with one named fault would. It proves no driver.
 */
import type { ConformanceVector } from '../schema.js';

/** The faulty samples, by the words of their line in the harness contract. */
export const samples = [
  'does not tell that the choices are a group', 'gives the group no name', 'tells no choices',
  'does not tell which is chosen at the start', 'shows no chosen one at the start', 'shows the choice by a colour alone',
  'does not warn about a missing name', 'warns although the control has a name',
  'chooses the first when there is no value', 'takes no focus when none is chosen',
  'chooses the first for an unknown value', 'chooses a disabled one that value names',
  'puts the focus on a disabled first one', 'makes every option a stop', 'enters at the first when another is chosen',
  'stops at the ends', 'moves the focus without choosing', 'ignores the reading direction',
  'does not take Home and End', 'takes keys with a modifier', 'sends change twice for a choice',
  'sends no input event', 'sends events for pressing the chosen one', 'clears the choice on a second press',
  'sends events when the page sets the property', 'does not show a property set by the page',
  'does not follow the value attribute', 'sends events when the attribute changes',
  'clears the choice for an unknown property value', 'clears the choice for an unknown attribute value',
  'keeps the unknown word as value', 'lets the arrows choose a disabled one', 'lets a disabled one be pressed',
  'sends a disabled control', 'lets a disabled control be chosen in', 'keeps a disabled control as a stop',
  'sends the words in place of the value', 'sends an empty value when none is chosen',
  'cuts off the options that do not fit', 'hides options although there is room', 'spills out of its place', 'does not take up an added option',
  'does not let an added option be chosen', 'sends change when another one is removed',
  'chooses another when the chosen one is removed', 'sends no change when the chosen one is removed',
  'keeps sending the removed value', 'loses its stop when the chosen one is removed',
  'does not take the up and down arrows', 'turns up and down round on a right-to-left page', 'does not take Space',
  'keeps the choice when value is taken away', 'forgets a value that no option has yet',
  'sends events when the option of the value comes', 'loses the choice when the options are drawn anew',
  'clears the choice on a reset',
  'keeps the old form value on a reset', 'keeps the stop where it was before an arrow chose',
  'lets the property choose a disabled one', 'lets the attribute choose a disabled one',
] as const;
export type Sample = (typeof samples)[number];

type Attributes = Record<string, string | boolean | null>;
type Option = { value: string; words: string; disabled?: boolean };
type Step = {
  do: string;
  attributes?: Attributes;
  options?: Option[];
  dir?: 'rtl';
  width?: 'narrow' | 'wide';
  on?: string;
  key?: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown' | 'Home' | 'End' | ' ';
  held?: string;
  to?: string;
  option?: Option;
  value?: string;
  of?: string[];
};

export function runVector(vector: ConformanceVector, fault?: Sample): Record<string, unknown> {
  const steps = vector.steps as unknown as Step[];
  const is = (sample: Sample) => fault === sample;
  const first = steps[0];
  let attributes: Attributes = { ...first.attributes };
  const attr = (name: string) => (typeof attributes[name] === 'string' ? (attributes[name] as string) : undefined);
  const has = (name: string) => attributes[name] !== undefined && attributes[name] !== null;

  let options = [...first.options!];
  const find = (value: string | null | undefined) => options.find((o) => o.value === value);
  const open = () => options.filter((o) => !o.disabled);

  /** The chosen value at the start. */
  const start = (): string | null => {
    const word = attr('value');
    const named = find(word);
    if (named && (!named.disabled || is('chooses a disabled one that value names'))) return named.value;
    if (word === undefined && is('chooses the first when there is no value')) return options[0].value;
    if (word !== undefined && !named && is('chooses the first for an unknown value')) return options[0].value;
    return null;
  };
  let chosen: string | null = start();
  let focused: string | null = null;
  /** Where a faulty part leaves its stop once an arrow has chosen. */
  let stale: string | null = null;
  /** What a faulty part keeps for the form after the chosen one has gone. */
  let kept: string | undefined;
  let word: string | undefined;
  let changedByPage = false;
  let removedChosen = false;
  /** A value that no option had when the page gave it. */
  let awaited = find(chosen) || find(attr('value')) ? undefined : attr('value');
  const events: string[] = [];
  const keysLeft: boolean[] = [];
  const readings: Record<string, unknown>[] = [];

  const choose = (value: string) => {
    awaited = undefined;
    if (value === chosen) {
      if (is('sends events for pressing the chosen one')) events.push('input', 'change');
      if (is('clears the choice on a second press')) chosen = null;
      return;
    }
    chosen = value;
    if (!is('sends no input event')) events.push('input');
    events.push('change');
    if (is('sends change twice for a choice')) events.push('change');
  };

  const disabled = () => has('disabled');
  const stops = (): string[] => {
    if (disabled() && !is('keeps a disabled control as a stop')) return [];
    if (is('makes every option a stop')) return open().map((o) => o.value);
    if (removedChosen && is('loses its stop when the chosen one is removed')) return [];
    if (stale !== null) return [stale];
    if (chosen !== null) return [is('enters at the first when another is chosen') ? open()[0].value : chosen];
    if (is('takes no focus when none is chosen')) return [];
    if (is('puts the focus on a disabled first one')) return [options[0].value];
    return [open()[0].value];
  };

  const sent = (): Record<string, string[]> => {
    if (disabled() && !is('sends a disabled control')) return {};
    const name = attr('name')!;
    if (kept !== undefined && is('keeps the old form value on a reset')) return { [name]: [kept] };
    if (chosen === null) {
      if (kept !== undefined) return { [name]: [kept] };
      return is('sends an empty value when none is chosen') ? { [name]: [''] } : {};
    }
    return { [name]: [is('sends the words in place of the value') ? find(chosen)!.words : chosen] };
  };

  const choices = () => {
    return is('tells no choices') ? [] : options.map((o) => o.value);
  };
  /** Whether the choice is still that of the start: nobody chose, set or removed anything yet. */
  let untouched = true;
  const told = () => (chosen === null || (untouched && is('does not tell which is chosen at the start')) ? [] : [chosen]);
  const seen = () => {
    if (chosen === null || (untouched && is('shows no chosen one at the start'))) return [];
    if (changedByPage && is('does not show a property set by the page')) return [first.attributes!.value];
    return [chosen];
  };

  const observe = (): Record<string, () => unknown> => ({
    choices,
    chosen: told,
    seenChosen: seen,
    focused: () => focused,
    stops,
    sent,
    events: () => [...events],
    value: () => word ?? chosen,
  });

  const step = (by: 1 | -1) => {
    const list = is('lets the arrows choose a disabled one') ? options : open();
    let at = list.findIndex((o) => o.value === focused) + by;
    if (is('stops at the ends')) at = Math.max(0, Math.min(list.length - 1, at));
    else at = (at + list.length) % list.length;
    return list[at].value;
  };

  for (const s of steps.slice(1)) {
    const before = chosen;
    if (s.do === 'tab') focused = stops()[0] ?? null;
    else if (s.do === 'key' && s.key === ' ') {
      if (focused !== null && !is('does not take Space')) choose(focused);
    } else if (s.do === 'key') {
      const taken = !s.held || is('takes keys with a modifier');
      if (s.held) keysLeft.push(!taken);
      if (!taken) continue;
      let to: string;
      if (s.key === 'Home' || s.key === 'End') {
        if (is('does not take Home and End')) continue;
        to = s.key === 'Home' ? open()[0].value : open()[open().length - 1].value;
      } else if (s.key === 'ArrowUp' || s.key === 'ArrowDown') {
        if (is('does not take the up and down arrows')) continue;
        const turned = first.dir === 'rtl' && is('turns up and down round on a right-to-left page');
        to = step((s.key === 'ArrowDown') !== turned ? 1 : -1);
      } else {
        const rtl = first.dir === 'rtl' && !is('ignores the reading direction');
        to = step((s.key === 'ArrowRight') !== rtl ? 1 : -1);
      }
      focused = to;
      if (is('keeps the stop where it was before an arrow chose')) stale ??= chosen;
      if (!is('moves the focus without choosing')) choose(to);
    } else if (s.do === 'press') {
      const option = find(s.on);
      if (!option) continue;
      if (disabled() && !is('lets a disabled control be chosen in')) continue;
      if (option.disabled && !is('lets a disabled one be pressed')) continue;
      if (!first.options!.some((o) => o.value === s.on) && is('does not let an added option be chosen')) continue;
      focused = option.value;
      choose(option.value);
    } else if (s.do === 'set') {
      const target = find(s.to);
      if (target && (!target.disabled || is('lets the property choose a disabled one'))) {
        chosen = s.to!;
        awaited = undefined;
        changedByPage = true;
        if (is('sends events when the page sets the property')) events.push('input', 'change');
      } else if (!target) {
        if (is('clears the choice for an unknown property value')) chosen = null;
        if (is('keeps the unknown word as value')) word = s.to;
      }
    } else if (s.do === 'change') {
      attributes = { ...attributes, ...s.attributes };
      if ('value' in s.attributes!) {
        const to = attr('value');
        awaited = find(to) ? undefined : to;
        if (to === undefined) {
          if (!is('keeps the choice when value is taken away')) chosen = null;
        } else if (!find(to)) {
          if (is('clears the choice for an unknown attribute value')) chosen = null;
        } else if (!is('does not follow the value attribute')
          && (!find(to)!.disabled || is('lets the attribute choose a disabled one'))) {
          chosen = to!;
          if (is('sends events when the attribute changes')) events.push('input', 'change');
        }
      }
    } else if (s.do === 'add') {
      if (!is('does not take up an added option')) options = [...options, s.option!];
      if (awaited !== undefined && find(awaited) && !find(awaited)!.disabled && !is('forgets a value that no option has yet')) {
        chosen = awaited;
        awaited = undefined;
        if (is('sends events when the option of the value comes')) events.push('input', 'change');
      }
    } else if (s.do === 'redraw') {
      // New options with the same values, in one go: nothing that the page or the reader could see has changed.
      if (is('loses the choice when the options are drawn anew')) chosen = null;
    } else if (s.do === 'reset') {
      if (is('keeps the old form value on a reset') && chosen !== null) kept = chosen;
      chosen = is('clears the choice on a reset') ? null : start();
    } else if (s.do === 'remove') {
      options = options.filter((o) => o.value !== s.value);
      if (s.value === chosen) {
        removedChosen = true;
        if (is('keeps sending the removed value')) kept = chosen;
        chosen = is('chooses another when the chosen one is removed') ? options[0].value : null;
        if (!is('sends no change when the chosen one is removed')) events.push('change');
      } else if (is('sends change when another one is removed')) events.push('change');
    } else if (s.do === 'read') {
      const now = observe();
      readings.push(Object.fromEntries(s.of!.map((k) => [k, now[k]()])));
    }
    if (chosen !== before) untouched = false;
  }

  const now = observe();
  const narrow = first.width === 'narrow';
  const named = attr('label') !== undefined;

  return {
    ...Object.fromEntries(Object.entries(now).map(([k, f]) => [k, f()])),
    keysLeft,
    readings,
    groupTold: !is('does not tell that the choices are a group'),
    groupName: is('gives the group no name') ? '' : attr('label') ?? '',
    moreThanColour: !is('shows the choice by a colour alone'),
    warned: named ? is('warns although the control has a name') : !is('does not warn about a missing name'),
    reachable: narrow && is('cuts off the options that do not fit') ? options.slice(0, 2).map((o) => o.value) : options.map((o) => o.value),
    seenAtOnce: is('hides options although there is room') || (narrow && is('cuts off the options that do not fit'))
      ? options.slice(0, 2).map((o) => o.value) : options.map((o) => o.value),
    inPlace: !(narrow && is('spills out of its place')),
  };
}
