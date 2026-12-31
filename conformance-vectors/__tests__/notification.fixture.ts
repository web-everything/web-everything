/**
 * A logic model of Notification. It draws nothing: it works out, from the steps of a case, what a right part would let a
 * driver observe, or what a part with one named fault would. It proves no driver.
 */
import type { ConformanceVector } from '../schema.js';

/** The faulty samples, by the words of their line in the harness contract. */
export const samples = [
  'draws a box while it is empty', 'catches a press while it is empty', 'is no landmark', 'has no name without a label',
  'keeps the first label', 'takes the focus when it shows one with an action', 'returns nothing when no id is given',
  'cannot close by the id it returned', 'reads the message as markup', 'takes an unknown severity as error',
  'does not know the word danger', 'takes a limit of zero as no limit', 'drops the sign of a limit below zero',
  'takes an unknown duration as indefinite', 'adds a second one for the id of one that is shown',
  'keeps the old time at the same id', 'announces again although the message is the same',
  'sends an event for an update', 'adds a second one for the id of one that waits',
  'moves a changed one that waits to the end', 'says everything politely', 'leaves the words of the action out',
  'says the words of the close button after the action', 'does not announce the first one after loading',
  'gives no severity when none is given', 'tells the kind by colour only', 'does not tell assistive technology the kind',
  'makes a new one wait at a limit of one', 'replaces without an event', 'sends no event for one that moves up',
  'rounds a limit that is no whole number down', 'gives an error the short time without a duration',
  'lets a success stay without a duration', 'takes the time from the kind although short or long is given',
  'lets an indefinite one leave', 'runs the time of one with an action', 'lets time run under the pointer',
  'starts the time again when the pointer leaves', 'lets time run while the focus is in the region',
  'starts the time again when the focus leaves', 'lets time run on a hidden page',
  'starts the time again when the page is seen again', 'keeps time still after the focused one is closed',
  'gives the close button no name', 'calls a close by the reader programmatic', 'takes Escape from outside the region',
  'closes the newest on Escape although another has the focus', 'does not take Escape in the region',
  'leaves for the page although a next one is shown', 'loses the focus when the last one with it leaves',
  'keeps the notification after its action', 'closes before it sends the action', 'sends events that do not bubble',
  'says that an event can be cancelled', 'cannot close one that waits', 'sends an event for an unknown id',
  'lets one that waits move up while it clears', 'starts the time again when it is moved',
  'loses the ones that wait when it is moved', 'falls behind the page when it is moved', 'announces again when it is moved',
  'announces a changed one while it waits', 'tells of a clear newest first', 'says a danger politely',
  'gives a danger the short time', 'makes up an id that the page gave',
] as const;
export type Sample = (typeof samples)[number];

type Step = {
  do: string;
  attributes?: Record<string, string>;
  message?: string;
  severity?: string;
  duration?: string;
  action?: { label: string; id: string };
  id?: string;
  of?: number;
  atLoad?: boolean;
  time?: 'short' | 'long';
  part?: 'half' | 'three-quarters';
  on?: string;
  hidden?: boolean;
};
type Note = {
  id: string;
  message: string;
  severity: string | undefined;
  duration: string;
  action?: { label: string; id: string };
  left: number;
  /** Shown with the word `danger`. */
  danger?: boolean;
};

/** The model's own lengths. A case never names them. */
const LENGTH = { short: 4, long: 10 } as const;
const PART = { half: 0.5, 'three-quarters': 0.75 } as const;
const SEVERITIES = ['info', 'success', 'warning', 'error'];

/** The text without its tags, also without one that is never closed. */
const withoutTags = (text: string): string =>
  text.split('<').map((piece, i) => (i === 0 ? piece : piece.split('>').slice(1).join('>'))).join('');

export function runVector(vector: ConformanceVector, fault?: Sample): Record<string, unknown> {
  const steps = vector.steps as unknown as Step[];
  const is = (sample: Sample) => fault === sample;
  const attributes: Record<string, string> = { ...steps[0].attributes };
  const limitText = attributes['stack-limit'];
  const asNumber = Number(limitText);
  let limit = Number.isInteger(asNumber) && asNumber > 0 ? asNumber : 1;
  if (limitText && !Number.isInteger(asNumber) && is('rounds a limit that is no whole number down')) {
    limit = Math.floor(asNumber);
  }

  if (asNumber === 0 && limitText && is('takes a limit of zero as no limit')) limit = Infinity;
  if (asNumber < 0 && is('drops the sign of a limit below zero')) limit = -asNumber;

  let shown: Note[] = [];
  let waiting: Note[] = [];
  const events: string[] = [];
  const said: string[] = [];
  const returned: string[] = [];
  const ids: string[] = [];
  const shownEach: string[][] = [];
  const leftToPage: boolean[] = [];
  let focused: string | null = null;
  let before: string | null = null;
  let pointed = false;
  let hidden = false;
  let above = true;
  let made = 0;
  let still = false;

  const inRegion = () => focused?.startsWith('note:') ?? false;
  const messages = () => shown.map((n) => n.message);

  const timeFor = (severity: string | undefined, duration: string | undefined, action: unknown) => {
    const calm = severity !== 'warning' && severity !== 'error';
    let given = duration === 'short' || duration === 'long' || duration === 'indefinite' ? duration : undefined;
    if (duration && !given && is('takes an unknown duration as indefinite')) given = 'indefinite';
    if (given !== 'indefinite' && is('takes the time from the kind although short or long is given')) given = undefined;
    let length = given ?? (calm ? 'short' : 'long');
    if (!given && severity === 'error' && is('gives an error the short time without a duration')) length = 'short';
    if (!given && severity === 'success' && is('lets a success stay without a duration')) length = 'indefinite';
    if (given === 'indefinite' && is('lets an indefinite one leave')) length = 'long';
    if (action && !is('runs the time of one with an action')) length = 'indefinite';
    return length;
  };
  const full = (duration: string) => (duration === 'indefinite' ? Infinity : LENGTH[duration as 'short' | 'long']);

  const say = (note: Note) => {
    const atOnce = (note.severity === 'warning' || note.severity === 'error') && !is('says everything politely')
      && !(note.danger && is('says a danger politely'));
    let words = note.message;
    if (note.action && !is('leaves the words of the action out')) words += ` ${note.action.label}`;
    if (note.action && is('says the words of the close button after the action')) words += ' Close';
    said.push(`${atOnce ? 'at once' : 'politely'}: ${words}`);
  };

  const display = (note: Note, movedUp: boolean, atLoad = false) => {
    shown.push(note);
    if (!(movedUp && is('sends no event for one that moves up'))) events.push(`shown ${note.id} ${note.severity}`);
    if (!(atLoad && is('does not announce the first one after loading'))) say(note);
  };

  const fill = () => {
    while (waiting.length && shown.length < limit) display(waiting.shift()!, true);
  };

  /** Take one out of the region; the focus moves first, and nothing moves up here. */
  const remove = (note: Note) => {
    const at = shown.indexOf(note);
    if (focused === `note:${note.message}`) {
      const next = shown[at + 1];
      if (next && !is('leaves for the page although a next one is shown')) focused = `note:${next.message}`;
      else focused = !next && is('loses the focus when the last one with it leaves') ? null : before;
      if (is('keeps time still after the focused one is closed')) still = true;
    }
    shown.splice(at, 1);
  };

  const close = (note: Note, reason: string, refill = true) => {
    events.push(`dismissed ${note.id} ${reason}`);
    remove(note);
    if (refill) fill();
  };

  const add = (step: Step) => {
    const word = step.severity === 'danger' && !is('does not know the word danger') ? 'error' : step.severity;
    let severity: string | undefined = SEVERITIES.includes(word ?? '') ? word : 'info';
    if (word && !SEVERITIES.includes(word) && is('takes an unknown severity as error')) {
      severity = 'error';
    }
    if (!step.severity && is('gives no severity when none is given')) severity = undefined;
    const given = step.id;
    if (given === undefined) do made += 1; while (ids.includes(`made-${made}`) && !is('makes up an id that the page gave'));
    const id = given ?? `made-${made}`;
    // A made-up id is new only when no other notification has it.
    const taken = given === undefined && ids.includes(id);
    ids.push(id);
    returned.push(given ?? (is('returns nothing when no id is given') ? '' : taken ? id : 'new'));
    const danger = step.severity === 'danger';
    const duration = danger && !step.duration && !step.action && is('gives a danger the short time')
      ? 'short' : timeFor(severity, step.duration, step.action);
    const note: Note = {
      id, message: step.message!, severity, duration, action: step.action, left: full(duration), danger,
    };

    const old = shown.find((n) => n.id === id);
    if (old && !is('adds a second one for the id of one that is shown')) {
      const changed = old.message !== note.message;
      if (is('keeps the old time at the same id')) note.left = old.left;
      shown[shown.indexOf(old)] = note;
      if (changed || is('announces again although the message is the same')) say(note);
      if (is('sends an event for an update')) events.push(`shown ${id} ${severity}`);
    } else if (waiting.some((n) => n.id === id) && !is('adds a second one for the id of one that waits')) {
      const at = waiting.findIndex((n) => n.id === id);
      if (waiting[at].message !== note.message && is('announces a changed one while it waits')) say(note);
      if (is('moves a changed one that waits to the end')) {
        waiting.splice(at, 1);
        waiting.push(note);
      } else waiting[at] = note;
    } else if (shown.length < limit) {
      display(note, false, step.atLoad);
    } else if (limit === 1 && !is('makes a new one wait at a limit of one')) {
      if (is('replaces without an event')) remove(shown[0]);
      else close(shown[0], 'replaced', false);
      display(note, false);
    } else waiting.push(note);

    if (step.action && is('takes the focus when it shows one with an action')) focused = `note:${note.message}`;
  };

  const pass = (amount: number) => {
    const paused = (pointed && !is('lets time run under the pointer'))
      || (inRegion() && !is('lets time run while the focus is in the region'))
      || (hidden && !is('lets time run on a hidden page'))
      || still;
    if (paused) return;
    let rest = amount;
    while (rest > 0) {
      const next = Math.min(...shown.map((n) => n.left), Infinity);
      const step = Math.min(next, rest);
      for (const n of shown) n.left -= step;
      rest -= step;
      for (const n of shown.filter((n) => n.left <= 0)) close(n, 'timeout');
      if (next === Infinity) break;
    }
  };

  const restart = () => {
    for (const n of shown) n.left = full(n.duration);
  };

  const byReader = (note: Note) => close(note, is('calls a close by the reader programmatic') ? 'programmatic' : 'user');
  const noteOf = (on: string) => shown.find((n) => n.message === on.slice(on.indexOf(':') + 1));

  for (const step of steps.slice(1)) {
    if (step.do === 'show') add(step);
    else if (step.do === 'wait') pass(LENGTH[step.time!] * (step.part ? PART[step.part] : 1));
    else if (step.do === 'look') shownEach.push(messages());
    else if (step.do === 'point') {
      pointed = step.on === 'region';
      if (!pointed && is('starts the time again when the pointer leaves')) restart();
    } else if (step.do === 'focus') {
      if (step.on!.startsWith('page:')) {
        if (inRegion() && is('starts the time again when the focus leaves')) restart();
        focused = step.on!;
      } else {
        if (!inRegion()) before = focused;
        focused = `note:${noteOf(step.on!)!.message}`;
      }
    } else if (step.do === 'visibility') {
      hidden = step.hidden!;
      if (!hidden && is('starts the time again when the page is seen again')) restart();
    } else if (step.do === 'key') {
      const own = inRegion() ? !is('does not take Escape in the region') : is('takes Escape from outside the region');
      leftToPage.push(!own);
      if (own && shown.length) {
        const newest = shown[shown.length - 1];
        const one = shown.find((n) => focused === `note:${n.message}`);
        byReader(is('closes the newest on Escape although another has the focus') ? newest : one ?? newest);
      }
    } else if (step.do === 'activate') {
      const note = noteOf(step.on!)!;
      if (step.on!.startsWith('close:')) byReader(note);
      else {
        const action = `action ${note.id} ${note.action!.id}`;
        if (is('keeps the notification after its action')) events.push(action);
        else if (is('closes before it sends the action')) {
          close(note, 'user');
          events.push(action);
        } else {
          events.push(action);
          close(note, 'user');
        }
      }
    } else if (step.do === 'dismiss') {
      const id = step.of ? (is('cannot close by the id it returned') ? '' : ids[step.of - 1]) : step.id!;
      const note = shown.find((n) => n.id === id);
      if (note) close(note, 'programmatic');
      else if (waiting.some((n) => n.id === id)) {
        if (!is('cannot close one that waits')) {
          waiting = waiting.filter((n) => n.id !== id);
          events.push(`dismissed ${id} programmatic`);
        }
      } else if (is('sends an event for an unknown id')) events.push(`dismissed ${id} programmatic`);
    } else if (step.do === 'clear') {
      const held = waiting;
      const from = events.length;
      if (!is('lets one that waits move up while it clears')) waiting = [];
      for (const n of [...shown]) close(n, 'programmatic', false);
      if (is('lets one that waits move up while it clears')) fill();
      else for (const n of held) events.push(`dismissed ${n.id} programmatic`);
      if (is('tells of a clear newest first')) events.push(...events.splice(from).reverse());
    } else if (step.do === 'change') {
      if (!is('keeps the first label')) Object.assign(attributes, step.attributes);
    } else if (step.do === 'move') {
      if (is('starts the time again when it is moved')) restart();
      if (is('loses the ones that wait when it is moved')) waiting = [];
      if (is('falls behind the page when it is moved')) above = false;
      if (is('announces again when it is moved')) shown.forEach(say);
    }
  }

  const markup = is('reads the message as markup');
  const seen = messages().map((m) => (markup ? withoutTags(m).trim() : m));
  const loud = shown.filter((n) => n.severity === 'warning' || n.severity === 'error');

  return {
    drawn: shown.length > 0 || is('draws a box while it is empty'),
    pressThrough: !is('catches a press while it is empty'),
    landmark: !is('is no landmark'),
    named: Boolean(attributes.label) || !is('has no name without a label'),
    name: attributes.label ?? 'Notifications',
    focused,
    returned,
    shown: seen,
    shownEach,
    noElement: markup ? [] : ['b', 'img'],
    events,
    eventBubbles: !is('sends events that do not bubble'),
    eventCancelable: is('says that an event can be cancelled'),
    said,
    marked: !is('tells the kind by colour only'),
    kindTold: is('does not tell assistive technology the kind') ? [] : loud.map((n) => n.message),
    closeNamed: is('gives the close button no name') ? [] : messages(),
    leftToPage,
    above,
  };
}
