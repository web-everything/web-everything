/**
 * A logic model of the Stepper. It draws nothing: it works out, from the steps of a case, what a right part would let a
 * driver observe, or what a part with one named fault would. It proves no driver.
 */
import type { ConformanceVector } from '../schema.js';

/** The faulty samples, by the words of their line in the harness contract. */
export const samples = [
  'shows every step', 'keeps the other steps in the accessibility tree', 'does not name the part',
  'does not warn about a part with no name', 'does not warn about a step with no name',
  'does not count a step with no name', 'builds a step anew on return', 'does not take a next button',
  'does not take a previous button', 'does not take a mark', 'does not take the property step',
  'takes previous on the first step as a change', 'does not say that previous is not available',
  'takes the steps of an inner stepper', 'takes the buttons of an inner stepper', 'takes step zero as the first',
  'takes a step past the end as the last', 'takes a step that is no number as the first',
  'does not warn about a step that is no step', 'lets a mark jump ahead when locked',
  'lets the page jump ahead when locked', 'refuses a jump by the page without saying so',
  'holds a step set to the next one as locked', 'does not let a step be taken again',
  'takes the following step set by the page for a jump in free mode',
  'takes a mark to the following step for Next in free mode',
  'lets the reader go no further than one step', 'marks steps ahead as available',
  'takes free as locked', 'asks a jump in free mode', 'asks nothing on next in free mode',
  'does not ask the fields', 'focuses the last faulty field', 'does not focus a faulty field',
  'asks the fields of every step', 'does not send a request', 'ignores a cancelled request',
  'asks before going back', 'says nothing when the fields stop it', 'asks the fields only of a button',
  'sends the request before it asks the fields', 'ignores Enter in a one-line field', 'lets Enter send the form',
  'takes Enter in a many-line field as Next', 'takes Enter on a button as Next',
  'finishes without asking the fields', 'sends a request before it finishes', 'marks two steps as current', 'marks no step as current',
  'shows done by colour only', 'writes done over the words of the page', 'gives the done word no name for styling',
  'counts a step left by a mark as done', 'counts a blocked step as done', 'forgets done on the way back',
  'counts the current step as done', 'does not write the place', 'writes the place without the total',
  'does not tell a mark as a button', 'sends the change before the new step stands',
  'sends no change', 'does not move the focus', 'moves the focus to the first field',
  'focuses the step at the first drawing', 'says the new place', 'makes the step a Tab stop',
  'sends flow-complete only once', 'goes back to the first step after finishing',
  'sends a change when nothing changed', 'writes the place into the heading', 'keeps the old count after a change',
  'counts a step that is off', 'keeps a removed step current', 'shows the one before when the current one goes',
  'leaves the focus nowhere when the current step goes', 'takes the focus when it was elsewhere',
  'sends a change when a step goes', 'raises an error with no step left', 'reads a name as HTML',
  'does not tell the steps as groups', 'does not name the steps',
  'asks only for empty fields', 'keeps its events from bubbling', 'keeps flow-complete from bubbling',
  'jumps over a faulty step between', 'stays where it was when a step between is faulty',
  'goes to a faulty step between without asking the page', 'asks the page for each step of a jump',
  'finishes with a faulty step before', 'asks the steps before the shown one first', 'shows the last faulty step',
  'asks the fields of a hidden inner step', 'asks no field of an inner stepper',
  'forgets done when the steps are redrawn', 'goes back to the first step when the steps are redrawn',
  'goes by the place when the steps are redrawn', 'takes a new step in an old place as done',
  'goes on to the next one when a new step stands in the place',
  'makes the first step of a name current when the steps are redrawn',
  'takes every step of a done name as done when the steps are redrawn',
  'matches the steps of one name from the last',
  'shows nothing when none of the old steps is left',
] as const;
export type Sample = (typeof samples)[number];

type Field = { id: string; as: 'line' | 'text'; required?: boolean; check?: 'mail'; value?: string };
type Page = {
  id: string;
  name: string | null;
  off?: boolean;
  heading?: string;
  fields?: Field[];
  inner?: { label: string; steps: Page[] };
};
type Step = {
  do: string;
  label?: string | null;
  attributes?: Record<string, string>;
  steps?: Page[];
  marks?: string[];
  place?: boolean;
  form?: boolean;
  cancels?: 'all' | 'first' | 'later' | number;
  on?: string;
  key?: string;
  field?: string;
  text?: string;
  property?: string;
  to?: unknown;
  at?: number;
  step?: Page;
  id?: string;
  of?: string[];
};
type How = 'next' | 'prev' | 'mark' | 'page';

export function runVector(vector: ConformanceVector, fault?: Sample): Record<string, unknown> {
  const steps = vector.steps as unknown as Step[];
  const first = steps[0];
  const is = (sample: Sample) => fault === sample;
  const free = first.attributes?.progression === 'free' && !is('takes free as locked');
  const done = new Set<string>();
  const values: Record<string, string> = {};
  const allFields: string[] = [];
  const events: string[] = [];
  const innerEvents: string[] = [];
  const atEvents: unknown[] = [];
  const readings: unknown[] = [];
  const said: string[] = [];
  let focused: string | null = 'before';
  let warned = false;
  let threw = false;
  let formSent = 0;
  let requests = 0;
  let countFrozen: number | null = null;

  const learn = (page: Page) => {
    for (const f of page.fields ?? []) {
      values[f.id] = f.value ?? '';
      allFields.push(f.id);
    }
  };

  const make = (label: string | null, pages: Page[]) => ({ label, pages: [...pages], current: null as Page | null });
  type Part = ReturnType<typeof make>;
  const outer = make(first.label ?? null, first.steps!);
  const innerPage = first.steps!.find((p) => p.inner);
  const nested: Part | null = innerPage ? make(innerPage.inner!.label, innerPage.inner!.steps) : null;

  const counted = (part: Part): Page[] => {
    const own = part.pages.filter((p) => (!p.off || is('counts a step that is off'))
      && (p.name !== null || !is('does not count a step with no name')));
    if (part === outer && nested && is('takes the steps of an inner stepper')) return [...own, ...nested.pages];
    return own;
  };
  const at = (part: Part) => counted(part).indexOf(part.current!) + 1;
  const total = (part: Part) => countFrozen ?? counted(part).length;

  for (const p of outer.pages) {
    learn(p);
    for (const q of p.inner?.steps ?? []) learn(q);
  }
  outer.current = counted(outer)[0] ?? null;
  if (nested) nested.current = counted(nested)[0] ?? null;

  const reach = (part: Part) => {
    const list = counted(part);
    const open = list.findIndex((p) => !done.has(p.id));
    return open < 0 ? list.length : open + 1;
  };
  const reachable = (part: Part, to: number) => free || to < at(part) || to <= reach(part);

  const shownOf = (part: Part) => {
    if (!part.current) return [];
    return is('shows every step') ? counted(part).map((p) => p.id) : [part.current.id];
  };
  const currentMarks = () => {
    if (!outer.current || is('marks no step as current')) return [];
    const marks = [at(outer)];
    if (is('marks two steps as current') && at(outer) > 1) marks.unshift(at(outer) - 1);
    // Only a mark that the page has can be told as the current step.
    return marks.filter((n) => n <= (first.marks?.length ?? 0)).map((n) => `mark${n}`);
  };
  const place = () => {
    if (!first.place || !outer.current || is('does not write the place')) return '';
    return is('writes the place without the total') ? `${at(outer)}` : `${at(outer)} of ${total(outer)}`;
  };

  const emit = (part: Part, name: string) => {
    if (part !== outer) {
      innerEvents.push(name);
      return;
    }
    events.push(name);
    atEvents.push({ name, shown: shownOf(outer), current: currentMarks(), step: at(outer), place: place() });
  };

  /** The fields of a step that count for the browser's check: also those of the shown step of a stepper inside it. */
  const fieldsIn = (p: Page): Field[] => {
    if (!p.inner || !nested || is('asks no field of an inner stepper')) return p.fields ?? [];
    const shown = is('asks the fields of a hidden inner step') ? nested.pages : nested.pages.filter((q) => q === nested.current);
    return [...(p.fields ?? []), ...shown.flatMap((q) => q.fields ?? [])];
  };
  const faultyFields = (part: Part, page?: Page) => {
    const pages = page ? [page] : is('asks the fields of every step') ? counted(part) : [part.current!];
    return pages.flatMap(fieldsIn).filter((f) => (values[f.id] === '' ? f.required
      : f.check === 'mail' && !/^[^@\s]+@[^@\s]+$/.test(values[f.id]) && !is('asks only for empty fields')));
  };
  /** True: the fields stop it. */
  const fieldsStop = (part: Part, to: number | 'none', how: How) => {
    if (is('does not ask the fields') || (how === 'page' && is('asks the fields only of a button'))) return false;
    const faulty = faultyFields(part);
    if (faulty.length === 0) return false;
    if (!is('does not focus a faulty field')) {
      focused = faulty[is('focuses the last faulty field') ? faulty.length - 1 : 0].id;
    }
    if (is('sends the request before it asks the fields') && to !== 'none') emit(part, `step-request ${at(part)}>${to}`);
    if (!is('says nothing when the fields stop it')) emit(part, `step-blocked ${at(part)}>${to} fields`);
    return true;
  };

  const change = (part: Part, to: number) => {
    const from = at(part);
    if (is('sends the change before the new step stands')) emit(part, `step-change ${from}>${to}`);
    part.current = counted(part)[to - 1];
    if (is('builds a step anew on return')) for (const f of part.current.fields ?? []) values[f.id] = f.value ?? '';
    if (!is('sends the change before the new step stands') && !is('sends no change')) {
      emit(part, `step-change ${from}>${to}`);
    }
    if (is('says the new place')) said.push(`Step ${to} of ${total(part)}`);
    if (!is('does not move the focus')) {
      focused = is('moves the focus to the first field')
        ? part.current.fields?.[0]?.id ?? `step:${part.current.id}`
        : `step:${part.current.id}`;
    }
  };

  const saysNo = () => {
    requests += 1;
    return (first.cancels === 'all' || (first.cancels === 'first' && requests === 1)
      || (first.cancels === 'later' && requests > 1) || first.cancels === requests)
      && !is('ignores a cancelled request');
  };
  const faultyAmong = (part: Part, pages: Page[]) => {
    if (is('does not ask the fields')) return undefined;
    const faulty = pages.filter((p) => faultyFields(part, p).length > 0);
    return faulty[is('shows the last faulty step') ? faulty.length - 1 : 0];
  };
  /** Shows a faulty step that was not the shown one, and says there what is wrong. */
  const stopAt = (part: Part, page: Page, to: number | 'none') => {
    const faulty = faultyFields(part, page);
    change(part, counted(part).indexOf(page) + 1);
    if (!is('does not focus a faulty field')) focused = faulty[is('focuses the last faulty field') ? faulty.length - 1 : 0].id;
    if (!is('says nothing when the fields stop it')) emit(part, `step-blocked ${at(part)}>${to} fields`);
  };

  const go = (part: Part, to: number, how: How) => {
    const from = at(part);
    if (to === from) {
      if (is('sends a change when nothing changed')) emit(part, `step-change ${from}>${to}`);
      return;
    }
    const forward = to > from;
    const next = how === 'next' || (how === 'page' && to === from + 1 && !is('holds a step set to the next one as locked')
      && !(free && is('takes the following step set by the page for a jump in free mode')))
      || (free && how === 'mark' && to === from + 1 && is('takes a mark to the following step for Next in free mode'));
    if (forward) {
      const within = reachable(part, to)
        && !(is('lets the reader go no further than one step') && to > from + 1)
        && !(is('does not let a step be taken again') && how === 'mark' && to > from + 1);
      const through = next
        || within
        || (how === 'page' && is('lets the page jump ahead when locked'))
        || (how === 'mark' && is('lets a mark jump ahead when locked'));
      if (!through) {
        if (!is('refuses a jump by the page without saying so')) emit(part, `step-blocked ${from}>${to} locked`);
        return;
      }
    }
    const asks = forward
      ? (free ? (next && !is('asks nothing on next in free mode')) || is('asks a jump in free mode') : true)
      : is('asks before going back');
    if (asks) {
      if (fieldsStop(part, to, how)) {
        if (is('counts a blocked step as done')) done.add(part.current!.id);
        return;
      }
      const between = forward && !is('jumps over a faulty step between')
        ? faultyAmong(part, counted(part).slice(from, to - 1)) : undefined;
      if (between && is('stays where it was when a step between is faulty')) {
        emit(part, `step-blocked ${from}>${to} fields`);
        return;
      }
      const goal = between ? counted(part).indexOf(between) + 1 : to;
      if (!is('does not send a request') && !(between && is('goes to a faulty step between without asking the page'))) {
        if (is('asks the page for each step of a jump')) {
          for (let n = from + 1; n < goal; n += 1) emit(part, `step-request ${n - 1}>${n}`);
        }
        emit(part, `step-request ${from}>${goal}`);
        if (saysNo()) {
          emit(part, `step-blocked ${from}>${goal} page`);
          if (is('counts a blocked step as done')) done.add(part.current!.id);
          return;
        }
      }
      if (between) {
        stopAt(part, between, to);
        return;
      }
    }
    if (forward && (next || (how === 'mark' && is('counts a step left by a mark as done')))) done.add(part.current!.id);
    if (how === 'prev' && is('forgets done on the way back')) for (const p of counted(part).slice(to - 1)) done.delete(p.id);
    change(part, to);
  };

  let finished = 0;
  const next = (part: Part, how: How = 'next') => {
    if (!part.current) {
      if (is('raises an error with no step left')) threw = true;
      return;
    }
    if (at(part) < counted(part).length) return go(part, at(part) + 1, how);
    if (!is('finishes without asking the fields')) {
      const others = () => (is('finishes with a faulty step before') ? undefined
        : faultyAmong(part, counted(part).filter((p) => p !== part.current)));
      const before = is('asks the steps before the shown one first') ? others() : undefined;
      if (!before && fieldsStop(part, 'none', how)) return;
      const faulty = before ?? others();
      if (faulty) {
        if (is('asks before going back')) emit(part, `step-request ${at(part)}>${counted(part).indexOf(faulty) + 1}`);
        stopAt(part, faulty, 'none');
        return;
      }
    }
    if (is('sends a request before it finishes')) emit(part, `step-request ${at(part)}>none`);
    finished += 1;
    if (!(is('sends flow-complete only once') && finished > 1)) emit(part, 'flow-complete');
    if (is('goes back to the first step after finishing')) {
      part.current = counted(part)[0];
      done.clear();
    }
  };
  const previous = (part: Part) => {
    if (!part.current) return;
    if (at(part) === 1) {
      if (is('takes previous on the first step as a change')) emit(part, 'step-change 1>1');
      return;
    }
    go(part, at(part) - 1, 'prev');
  };

  /** The part that a button or field belongs to. */
  const partOf = (on: string) => (nested && (on.startsWith('inner-') || nested.pages.some((p) => (p.fields ?? []).some((f) => f.id === on)))
    ? nested : outer);
  const isField = (id: string) => allFields.includes(id);
  const fieldOf = (id: string) => [...outer.pages, ...(nested?.pages ?? [])].flatMap((p) => p.fields ?? []).find((f) => f.id === id);
  /**
   * Whether a reader can reach it: a field, or a button of the inner stepper, only while its step is shown. A case that
   * asks for something else is wrong, so the right part refuses it aloud; a faulty one does nothing then.
   */
  const inReach = (on: string) => {
    const has = (p: Page | null) => (p?.fields ?? []).some((f) => f.id === on);
    const outerSeen = is('shows every step') ? counted(outer) : [outer.current];
    const inside = innerPage !== undefined && outerSeen.some((p) => p?.id === innerPage.id);
    const ok = on.startsWith('inner-') ? inside
      : !isField(on) || outerSeen.some(has) || (inside && has(nested!.current));
    if (!ok && !fault) throw new Error(`${vector.id}: no reader can reach ${on}`);
    return ok;
  };
  const activate = (on: string) => {
    const part = partOf(on);
    const both = part !== outer && is('takes the buttons of an inner stepper');
    const act = (one: Part) => {
      if (on.endsWith('next') && !is('does not take a next button')) next(one);
      else if (on.endsWith('prev') && !is('does not take a previous button')) previous(one);
      else if (on.startsWith('mark') && !is('does not take a mark')) {
        const to = Number(on.slice(4));
        if (to > counted(one).length) return;
        if (to < at(one) || reachable(one, to) || is('lets a mark jump ahead when locked')) go(one, to, 'mark');
      }
    };
    act(part);
    if (both) act(outer);
  };

  /** The browser sends a form only when its own check finds no fault in any field, also in a step that is not seen. */
  const sendForm = () => {
    const fields = [...outer.pages, ...(nested?.pages ?? [])].flatMap((p) => p.fields ?? []);
    const faulty = fields.some((f) => (values[f.id] === '' ? f.required
      : f.check === 'mail' && !/^[^@\s]+@[^@\s]+$/.test(values[f.id])));
    if (!faulty) formSent += 1;
  };

  const order = () => {
    const stepped = outer.current
      ? [...(is('makes the step a Tab stop') ? [`step:${outer.current.id}`] : []), ...(outer.current.fields ?? []).map((f) => f.id)]
      : [];
    return ['before', ...(first.marks ?? []).map((_, i) => `mark${i + 1}`), ...stepped, 'prev', 'next', 'after'];
  };
  const tab = (by: 1 | -1) => {
    const list = order();
    let i = list.indexOf(focused!);
    if (i < 0 && focused?.startsWith('step:')) {
      // The step itself is no stop: Tab goes on into it, Shift with Tab to what stands before it.
      const from = list.indexOf(outer.current!.fields?.[0]?.id ?? 'prev');
      i = by === 1 ? from - 1 : from;
    }
    focused = list[i + by] ?? null;
  };

  const drop = (page: Page, change_: () => void) => {
    const was = outer.current;
    const before = counted(outer);
    const i = before.indexOf(page);
    const wasCount = before.length;
    const inside = focused !== null && (focused === `step:${page.id}` || (page.fields ?? []).some((f) => f.id === focused));
    change_();
    if (is('keeps the old count after a change')) countFrozen = wasCount;
    if (was !== page) return;
    if (is('keeps a removed step current')) return;
    const left = counted(outer);
    const same = left.find((p) => p.id === page.id);
    if (same) {
      outer.current = same;
      return;
    }
    const after = before.slice(i + 1).find((p) => left.includes(p));
    const earlier = before.slice(0, i).reverse().find((p) => left.includes(p));
    outer.current = (is('shows the one before when the current one goes') ? earlier ?? after : after ?? earlier) ?? null;
    if (inside || is('takes the focus when it was elsewhere')) {
      focused = outer.current && !is('leaves the focus nowhere when the current step goes') ? `step:${outer.current.id}` : null;
    }
    if (outer.current && is('sends a change when a step goes')) emit(outer, `step-change ${i + 1}>${at(outer)}`);
    if (!outer.current && is('raises an error with no step left')) threw = true;
  };

  const observe = (): Record<string, unknown> => {
    const current = outer.current;
    const list = counted(outer);
    const marks = first.marks ?? [];
    const doneMarks = list.map((p, i) => ({ p, mark: `mark${i + 1}`, i }))
      .filter(({ p, i }) => i < marks.length && (done.has(p.id) || (is('counts the current step as done') && p === current)))
      .map(({ mark }) => mark);
    // A word written over the page's words does not stand after them.
    const over = is('writes done over the words of the page');
    const spoken = is('shows done by colour only') || over ? [] : doneMarks;
    const told = () => (!current ? [] : is('keeps the other steps in the accessibility tree') ? list : [current]);
    /** One name for each step that is told. */
    const stepName = () => {
      if (is('does not tell the steps as groups')) return [];
      return told().map((p) => {
        if (is('does not name the steps')) return '';
        const name = p.name === null ? null : is('reads a name as HTML') ? p.name.split('<')[0] : p.name;
        const words = `Step ${p === current ? at(outer) : list.indexOf(p) + 1} of ${total(outer)}`;
        return name === null ? words : `${words}: ${name}`;
      });
    };
    const partName = () => {
      if (is('does not name the part') || outer.label === null) return '';
      return is('reads a name as HTML') ? outer.label.split('<')[0] : outer.label;
    };
    const unavailable: string[] = [];
    if (at(outer) === 1 && !is('does not say that previous is not available')) unavailable.push('prev');
    if (!is('marks steps ahead as available')) {
      marks.forEach((_, i) => {
        const to = i + 1;
        if (to !== at(outer) && (to > list.length || !(to < at(outer) || reachable(outer, to)))) unavailable.push(`mark${to}`);
      });
    }
    return {
      shown: shownOf(outer),
      told: told().map((p) => p.id),
      partName: partName(),
      stepName: stepName(),
      warned: warned
        || (outer.label === null && !is('does not warn about a part with no name'))
        || (outer.pages.some((p) => p.name === null) && !is('does not warn about a step with no name')),
      focused,
      said: [...said],
      events: [...events],
      aroundEvents: is('keeps its events from bubbling') ? []
        : events.filter((name) => name !== 'flow-complete' || !is('keeps flow-complete from bubbling')),
      atEvents: [...atEvents],
      step: current ? at(outer) : 0,
      current: currentMarks(),
      done: spoken,
      unavailable,
      place: place(),
      typed: Object.fromEntries(Object.entries(values).filter(([id]) => allFields.includes(id))),
      formSent,
      parts: is('gives the done word no name for styling') ? [] : spoken,
      markWords: marks.map((words, i) => (over && doneMarks.includes(`mark${i + 1}`) ? '' : words)),
      markTold: marks.map(() => (is('does not tell a mark as a button') ? 'tab' : 'button')),
      headings: shownOf(outer).map((id) => (current?.id === id ? current : list.find((p) => p.id === id)!))
        .filter((p) => p.heading !== undefined)
        .map((p) => (is('writes the place into the heading') ? `${at(outer)}. ${p.heading}` : p.heading!)),
      innerShown: nested ? shownOf(nested) : [],
      innerStep: nested?.current ? at(nested) : 0,
      innerEvents: [...innerEvents],
      threw,
      readings: [...readings],
    };
  };

  if (is('focuses the step at the first drawing') && outer.current) focused = `step:${outer.current.id}`;

  for (const step of steps.slice(1)) {
    if (['press', 'focus', 'type'].includes(step.do) && !inReach((step.on ?? step.field)!)) continue;
    if (step.do === 'press') {
      focused = step.on!;
      if (!isField(step.on!)) activate(step.on!);
    } else if (step.do === 'focus') focused = step.on!;
    else if (step.do === 'tab') tab(1);
    else if (step.do === 'back-tab') tab(-1);
    else if (step.do === 'type') values[step.field!] = step.text!;
    else if (step.do === 'key') {
      const on = focused!;
      if (isField(on)) {
        const field = fieldOf(on)!;
        const part = partOf(on);
        if (field.as === 'line') {
          if (!is('ignores Enter in a one-line field')) next(part);
          if (first.form && (is('lets Enter send the form') || is('ignores Enter in a one-line field'))) sendForm();
        } else if (is('takes Enter in a many-line field as Next')) next(part);
        else values[on] += '\n';
      } else if (is('takes Enter on a button as Next')) {
        next(outer);
        if (on.endsWith('prev')) previous(outer);
      } else activate(on);
    } else if (step.do === 'set') {
      if (is('does not take the property step')) continue;
      const n = counted(outer).length;
      let to = step.to as number;
      if (typeof step.to !== 'number' || !Number.isInteger(to) || to < 1 || to > n) {
        if (!is('does not warn about a step that is no step')) warned = true;
        if (step.to === 0 && is('takes step zero as the first')) to = 1;
        else if (typeof step.to === 'number' && to > n && is('takes a step past the end as the last')) to = n;
        else if (typeof step.to !== 'number' && is('takes a step that is no number as the first')) to = 1;
        else continue;
      }
      go(outer, to, 'page');
    } else if (step.do === 'add') {
      const page = step.step!;
      learn(page);
      outer.pages.splice(step.at!, 0, page);
      if (is('keeps the old count after a change')) countFrozen = counted(outer).length - 1;
      outer.current ??= counted(outer)[0] ?? null;
    } else if (step.do === 'remove') {
      const page = outer.pages.find((p) => p.id === step.id)!;
      drop(page, () => outer.pages.splice(outer.pages.indexOf(page), 1));
    } else if (step.do === 'off') {
      const i = outer.pages.findIndex((p) => p.id === step.id);
      const page = outer.pages[i];
      const changed = { ...page, off: step.to as boolean };
      drop(page, () => {
        outer.pages[i] = changed;
        if (outer.current === page && !changed.off) outer.current = changed;
      });
      outer.current ??= counted(outer)[0] ?? null;
    } else if (step.do === 'swap') {
      const old = counted(outer);
      const was: Page | null = outer.current;
      const i = old.indexOf(was!);
      const inside = focused !== null && was !== null
        && (focused === `step:${was.id}` || (was.fields ?? []).some((f) => f.id === focused));
      const oldDone = old.map((p) => done.has(p.id));
      outer.pages = step.steps!.map((p) => ({ ...p }));
      outer.pages.forEach(learn);
      if (is('keeps the old count after a change')) countFrozen = old.length;
      const now = counted(outer);
      /* A step is matched by its name and by how many steps of that name stand before it. */
      const nameAt = (list: Page[], p: Page) => JSON.stringify([p.name, list.slice(0, list.indexOf(p))
        .filter((q) => q.name === p.name).length]);
      const nowAt = (p: Page) => nameAt(is('matches the steps of one name from the last') ? [...now].reverse() : now, p);
      const oldDoneOnes = old.filter((p) => p.name !== null && done.has(p.id));
      const kept = new Set(oldDoneOnes.map((p) => nameAt(old, p)));
      const keptNames = new Set(oldDoneOnes.map((p) => p.name));
      const wasKept = (p: Page) => p.name !== null
        && (is('takes every step of a done name as done when the steps are redrawn') ? keptNames.has(p.name) : kept.has(nowAt(p)));
      const same = (q: Page) => (q.name === null ? undefined : now.find((p) => p.name !== null && nowAt(p) === nameAt(old, q)));
      const known = (p: Page) => p.name !== null && old.some((q) => q.name === p.name);
      const byPlace = is('goes by the place when the steps are redrawn');
      done.clear();
      now.forEach((p, n) => {
        if (is('forgets done when the steps are redrawn')) return;
        if (byPlace ? oldDone[n] : wasKept(p) || (is('takes a new step in an old place as done') && !known(p) && oldDone[n])) {
          done.add(p.id);
        }
      });
      const named: Page | undefined = !was || was.name === null ? undefined
        : is('makes the first step of a name current when the steps are redrawn') ? now.find((p) => p.name === was.name)
          : same(was);
      const inPlace = now[i] && !known(now[i]) && !is('goes on to the next one when a new step stands in the place') ? now[i] : undefined;
      const survivor = (list: Page[]) => list.map(same).find(Boolean);
      outer.current = (is('goes back to the first step when the steps are redrawn') ? now[0]
        : byPlace ? now[i] ?? now.at(-1)
          : named ?? inPlace ?? survivor(old.slice(i + 1)) ?? survivor(old.slice(0, i).reverse())
            ?? (is('shows nothing when none of the old steps is left') ? undefined : now.at(-1))) ?? null;
      if (inside || is('takes the focus when it was elsewhere')) {
        focused = outer.current && !is('leaves the focus nowhere when the current step goes') ? `step:${outer.current.id}` : null;
      }
      if (outer.current && is('sends a change when a step goes')) emit(outer, `step-change ${i + 1}>${at(outer)}`);
    } else if (step.do === 'read') {
      const now = observe();
      readings.push(Object.fromEntries(step.of!.map((k) => [k, now[k]])));
    }
  }

  return observe();
}
