/**
 * A logic model of the checkbox and the checkbox group. It draws nothing: it works out, from the steps of a case, what
 * a right part would let a driver observe, or what a part with one named fault would. It proves no driver.
 */
import type { ConformanceVector } from '../schema.js';

/** The faulty samples, by the words of their line in the harness contract. */
export const samples = [
  'draws its own box in place of the input', 'sends on in place of the value', 'sends nothing for a box without a value',
  'sends a box the reader has switched off', 'sends a disabled box', 'lets a disabled box be pressed',
  'gives the box no name', 'hides the label of a box', 'does nothing when the label is pressed',
  'sends no events when a press switches off', 'sends events when the page sets checked',
  'does not show a state the page sets', 'keeps the box on when the attribute is taken away',
  'sends events when the attribute changes', 'does not take Space', 'changes the box with Enter',
  'keeps Enter from the form', 'tells partly on as off', 'draws partly on like off', 'sends partly on as a value',
  'keeps the box partly on after a press', 'does not show partly on that the page sets',
  'sends events when the page sets partly on', 'keeps partly on when the attribute is taken away',
  'drops the focus when the label changes', 'builds the box anew when the label changes',
  'keeps the old name for sending', 'does not tell that the boxes are a group', 'gives the group no name',
  'shows no label on the group', 'sends only the first box of a group', 'says none where some are on',
  'says all where some are on', 'sends one change for each box from the box above', 'only switches on from the box above',
  'switches on a disabled box', 'switches off a disabled box', 'lets the change of a box reach the page too',
  'sends only the pressed value', 'sends a change when the page sets a box', 'does not follow the page in the box above',
  'gives the box above no name', 'keeps sending what the group sent at the start',
] as const;
export type Sample = (typeof samples)[number];

type Attributes = Record<string, string | boolean | null>;
type Option = { value: string; checked?: boolean; disabled?: boolean };
type Step = {
  do: string;
  part?: 'checkbox' | 'checkbox-group';
  attributes?: Attributes;
  options?: Option[];
  on?: string;
  key?: ' ' | 'Enter';
  property?: 'checked' | 'indeterminate';
  to?: boolean;
  of?: string[];
};
type State = 'on' | 'off' | 'mixed';

export function runVector(vector: ConformanceVector, fault?: Sample): Record<string, unknown> {
  const steps = vector.steps as unknown as Step[];
  const is = (sample: Sample) => fault === sample;
  const first = steps[0];
  const isGroup = first.part === 'checkbox-group';
  let attributes: Attributes = { ...first.attributes };
  const attr = (name: string) => (typeof attributes[name] === 'string' ? (attributes[name] as string) : undefined);
  const has = (name: string) => attributes[name] !== undefined && attributes[name] !== null;

  const options = (first.options ?? []).map((o) => ({ value: o.value, checked: !!o.checked, disabled: !!o.disabled }));
  let checked = has('checked');
  let mixed = has('indeterminate');
  let focused: string | null = null;
  let switchedOff = false;
  /** Whether the state of now was set by the page and not by the reader. */
  let setByPage = false;
  let sentName = attr('name');
  const events: string[] = [];
  const changes: string[] = [];
  const values: string[][] = [];
  const enterLeft: boolean[] = [];
  const readings: Record<string, unknown>[] = [];

  const on = () => options.filter((o) => o.checked).map((o) => o.value);
  const trueAbove = (): State => {
    const n = on().length;
    if (n === 0) return 'off';
    return n === options.length ? 'on' : 'mixed';
  };
  const above = (): State => {
    if (trueAbove() !== 'mixed') return trueAbove();
    if (is('says none where some are on')) return 'off';
    if (is('says all where some are on')) return 'on';
    return 'mixed';
  };
  let followed: State | undefined;

  const groupChange = (pressed?: string) => {
    changes.push('group');
    values.push(is('sends only the pressed value') && pressed ? [pressed] : on());
  };

  /** The reader presses a box, with a pointer, on its label or with Space. */
  const pressBox = () => {
    if (has('disabled') && !is('lets a disabled box be pressed')) return;
    checked = !checked;
    if (mixed && !is('keeps the box partly on after a press')) mixed = false;
    switchedOff = !checked;
    setByPage = false;
    if (switchedOff && is('sends no events when a press switches off')) return;
    events.push('input', 'change');
  };

  const pressOption = (value: string) => {
    const option = options.find((o) => o.value === value)!;
    if (option.disabled && !is('lets a disabled box be pressed')) return;
    option.checked = !option.checked;
    if (is('lets the change of a box reach the page too')) changes.push(value);
    groupChange(value);
  };

  const pressAbove = () => {
    const to = is('only switches on from the box above') ? true : trueAbove() !== 'on';
    for (const option of options) {
      const skip = option.disabled
        && !(to && is('switches on a disabled box'))
        && !(!to && is('switches off a disabled box'));
      if (skip) continue;
      option.checked = to;
      if (is('sends one change for each box from the box above')) changes.push(option.value);
    }
    groupChange();
  };

  const toldState = (): State => {
    if (mixed) return is('tells partly on as off') ? 'off' : 'mixed';
    return checked ? 'on' : 'off';
  };
  const seenState = (): State => {
    if (mixed) return is('draws partly on like off') ? 'off' : 'mixed';
    if (setByPage && is('does not show a state the page sets')) return 'off';
    return checked ? 'on' : 'off';
  };

  const sent = (): Record<string, string[]> => {
    if (isGroup) {
      const held = is('keeps sending what the group sent at the start')
        ? (first.options ?? []).map((o) => ({ value: o.value, checked: !!o.checked, disabled: !!o.disabled })) : options;
      const list = held.filter((o) => o.checked && (!o.disabled || is('sends a disabled box'))).map((o) => o.value);
      const kept = is('sends only the first box of a group') ? list.slice(0, 1) : list;
      return kept.length ? { [attr('name')!]: kept } : {};
    }
    if (has('disabled') && !is('sends a disabled box')) return {};
    const under = sentName!;
    if (mixed && !checked && is('sends partly on as a value')) return { [under]: ['mixed'] };
    if (!checked) return switchedOff && is('sends a box the reader has switched off') ? { [under]: ['on'] } : {};
    if (attr('value') === undefined && is('sends nothing for a box without a value')) return {};
    if (is('sends on in place of the value')) return { [under]: ['on'] };
    return { [under]: [attr('value') ?? 'on'] };
  };

  const observe = (): Record<string, () => unknown> => ({
    inputType: () => (is('draws its own box in place of the input') ? null : 'checkbox'),
    checked: () => checked,
    sent,
    told: toldState,
    sign: seenState,
    selectAll: () => followed ?? above(),
    boxes: on,
  });

  for (const step of steps.slice(1)) {
    if (step.do === 'focus') focused = 'box';
    else if (step.do === 'pressLabel') {
      if (!is('does nothing when the label is pressed')) pressBox();
    } else if (step.do === 'press') {
      if (step.on === 'box') pressBox();
      else if (step.on === 'selectAll') pressAbove();
      else pressOption(step.on!);
    } else if (step.do === 'key') {
      if (step.key === ' ') {
        if (!is('does not take Space')) pressBox();
      } else {
        enterLeft.push(!is('keeps Enter from the form') && !is('changes the box with Enter'));
        if (is('changes the box with Enter')) checked = !checked;
      }
    } else if (step.do === 'set') {
      if (step.on !== 'box') {
        if (is('does not follow the page in the box above')) followed = above();
        options.find((o) => o.value === step.on)!.checked = step.to!;
        if (is('sends a change when the page sets a box')) groupChange();
      } else if (step.property === 'checked') {
        checked = step.to!;
        setByPage = true;
        if (is('sends events when the page sets checked')) events.push('input', 'change');
      } else {
        if (!is('does not show partly on that the page sets')) mixed = step.to!;
        if (is('sends events when the page sets partly on')) events.push('input', 'change');
      }
    } else if (step.do === 'change') {
      attributes = { ...attributes, ...step.attributes };
      const changed = step.attributes!;
      if ('checked' in changed) {
        if (!is('keeps the box on when the attribute is taken away')) checked = has('checked');
        if (is('sends events when the attribute changes')) events.push('input', 'change');
      }
      if ('indeterminate' in changed && !is('keeps partly on when the attribute is taken away')) {
        mixed = has('indeterminate');
      }
      if ('name' in changed && !is('keeps the old name for sending')) sentName = attr('name');
      if ('label' in changed) {
        if (is('drops the focus when the label changes')) focused = null;
        if (is('builds the box anew when the label changes')) checked = has('checked');
      }
    } else if (step.do === 'read') {
      const now = observe();
      readings.push(Object.fromEntries(step.of!.map((k) => [k, now[k]()])));
    }
  }

  const now = observe();
  const label = attr('label')!;

  return {
    ...Object.fromEntries(Object.entries(now).map(([k, f]) => [k, f()])),
    events,
    changes,
    values,
    enterLeft,
    readings,
    focused,
    name: is('gives the box no name') ? '' : label,
    labelSeen: isGroup ? !is('shows no label on the group') : !is('hides the label of a box'),
    groupTold: !is('does not tell that the boxes are a group'),
    selectAllName: is('gives the box above no name') ? '' : attr('select-all') ?? '',
    groupName: is('gives the group no name') ? '' : label,
  };
}
