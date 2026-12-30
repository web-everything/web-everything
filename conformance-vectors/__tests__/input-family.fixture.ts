/**
 * A logic model of the text field and the number field. It draws nothing: it works out, from the steps of a case, what a
 * right part would let a driver observe, or what a part with one named fault would. It proves no driver.
 */
import type { ConformanceVector } from '../schema.js';

/** The faulty samples, by the words of their line in the harness contract. */
export const samples = [
  'sends the value under another name', 'reads every type as text', 'says an invalid input is valid',
  'says that the check passes', 'keeps an unknown type word', 'gives the field no name',
  'does nothing when the label is pressed', 'hides every label', 'shows a label that is to be hidden',
  'names a hidden label to nobody', 'does not warn about a missing label', 'takes the placeholder as the label',
  'names the field after its placeholder',
  'does not show the help under the field', 'drops the help while an error is shown',
  'does not describe the field with the error', 'does not tell that the field is wrong',
  'says an error that comes twice', 'says an error that comes as an alert', 'keeps the words of an error taken away',
  'keeps telling that the field is wrong', 'does not tell that it is required', 'shows no sign of required',
  'calls an empty required field wrong at once', 'sends events when the page sets the value',
  'does not show the value the page sets', 'sends no change event', 'sends change twice', 'builds the input anew when words change',
  'moves the cursor to the end when words change', 'drops the focus when words change',
  'drops the attributes it does not know', 'lets a read-only field be typed in', 'does not send a read-only field',
  'makes read-only text impossible to copy', 'sends a disabled field', 'lets a disabled field take the focus',
  'draws no focus mark', 'reads an empty field as 0', 'does not pass on badInput', 'calls an empty number field wrong',
  'does not call no number wrong', 'cuts a large number to max', 'raises a small number to min',
  'rounds a number to the step', 'leaves out the next step from between two', 'does not call a number between two steps wrong',
  'does not say what is allowed above max', 'does not say what is allowed below min',
  'does not say what is allowed between steps', 'puts its own words over the error of the page',
  'names the buttons without the label', 'names both buttons alike', 'counts the steps from 0',
  'sends no events from the buttons', 'adds decimals without rounding', 'steps past the ends',
  'does not say that a button is at its end', 'does not take the arrow keys', 'keeps the buttons with no-steps',
  'changes the number on scroll', 'does not show the unit', 'does not tell the unit', 'sends the unit with the value',
  'starts the steps at the value attribute before min', 'counts the steps from the number in the field',
] as const;
export type Sample = (typeof samples)[number];

type Attributes = Record<string, string | boolean | null>;
type Step = {
  do: string;
  part?: 'text-field' | 'number-field';
  attributes?: Attributes;
  text?: string;
  button?: 'less' | 'more';
  key?: 'ArrowUp' | 'ArrowDown';
  value?: string | number;
  at?: number;
  of?: string[];
};

const types = ['text', 'search', 'email', 'url', 'tel', 'password'];
const passedOn = ['maxlength', 'autocomplete', 'inputmode', 'data-row'];
const numeric = /^-?(\d+(\.\d+)?|\.\d+)$/;
/** How many decimals a number has, also one that is written with an exponent, such as 1e-7. */
const decimals = (n: number) => {
  const [digits, power = '0'] = String(n).split('e');
  return Math.max(0, (digits.split('.')[1]?.length ?? 0) - Number(power));
};
/** A number as a reader would type it, a small one without an exponent, however many decimals it has. */
const written = (n: number) => {
  const [digits, power] = String(n).split('e-');
  if (power === undefined) return String(n);
  return `${n < 0 ? '-' : ''}0.${'0'.repeat(Number(power) - 1)}${digits.replace('-', '').replace('.', '')}`;
};
/** The number with no more than that many decimals. A double has at most 17 digits that count. */
const rounded = (n: number, places: number) => {
  const digits = Number(n.toExponential().split('e')[1]) + 1 + places;
  if (n === 0 || digits > 17) return n;
  if (digits > 0) return Number(n.toPrecision(digits));
  return digits === 0 && Math.abs(n) >= Number(`5e${-places - 1}`) ? Math.sign(n) * Number(`1e${-places}`) : 0;
};

export function runVector(vector: ConformanceVector, fault?: Sample): Record<string, unknown> {
  const steps = vector.steps as unknown as Step[];
  const is = (sample: Sample) => fault === sample;
  const first = steps[0];
  const isNumber = first.part === 'number-field';
  let attributes: Attributes = { ...first.attributes };
  const attr = (name: string) => {
    const got = attributes[name];
    return typeof got === 'string' ? got : undefined;
  };
  const has = (name: string) => attributes[name] !== undefined && attributes[name] !== null;
  const num = (name: string) => (attr(name) === undefined ? undefined : Number(attr(name)));

  let content = attr('value') ?? '';
  let caret = content.length;
  let focused: string | null = null;
  let changed = false;
  let readerTyped = false;
  let copied: string | null = null;
  const events: string[] = [];
  const announced: { words: string; politeness: string }[] = [];
  const readings: Record<string, unknown>[] = [];
  const send = (name: string) => {
    events.push(name);
  };

  const value = (): string | number | null => {
    if (!isNumber) return content;
    if (content === '') return is('reads an empty field as 0') ? 0 : null;
    return numeric.test(content) ? Number(content) : null;
  };
  const badInput = () => isNumber && content !== '' && !numeric.test(content);
  /** Where the steps start: `min`, else the `value` attribute, else 0. */
  const base = (): number => {
    if (is('counts the steps from 0')) return 0;
    const min = num('min');
    const given = num('value');
    if (is('starts the steps at the value attribute before min') && Number.isFinite(given)) return given!;
    if (min !== undefined) return min;
    if (is('counts the steps from the number in the field')) return Number(value() ?? 0);
    return Number.isFinite(given) ? given! : 0;
  };
  const outOfRange = (): 'above' | 'below' | 'between' | null => {
    const n = value();
    if (!isNumber || typeof n !== 'number' || content === '') return null;
    const max = num('max');
    const min = num('min');
    const step = num('step');
    if (max !== undefined && n > max) return 'above';
    if (min !== undefined && n < min) return 'below';
    if (step !== undefined) {
      const steps = (n - base()) / step;
      if (Math.abs(steps - Math.round(steps)) > 1e-7) return 'between';
    }
    return null;
  };
  const ownWords = () => {
    const where = outOfRange();
    if (where === 'above' && !is('does not say what is allowed above max')) return `At most ${attr('max')}`;
    if (where === 'below' && !is('does not say what is allowed below min')) return `At least ${attr('min')}`;
    if (where === 'between' && !is('does not say what is allowed between steps')) return `In steps of ${attr('step')}`;
    return undefined;
  };
  const errorWords = () => {
    if (is('puts its own words over the error of the page')) return ownWords() ?? attr('error');
    return attr('error') ?? ownWords();
  };
  /** Words the page took away that a faulty part still shows and says. */
  let stale: string | undefined;

  const label = () => attr('label') ?? (is('takes the placeholder as the label') ? attr('placeholder') : undefined);
  const hidden = () => has('label-hidden') && !is('shows a label that is to be hidden');
  const labelSeen = () => label() !== undefined && !hidden() && !is('hides every label');
  const helpWords = () => (errorWords() && is('drops the help while an error is shown') ? undefined : attr('help'));
  const words = (list: (string | undefined)[]) => list.filter((w): w is string => w !== undefined);
  const seenWords = () => words([
    labelSeen() ? label() : undefined, helpWords(), errorWords(), stale,
    is('does not show the unit') ? undefined : attr('unit'),
    has('required') && !is('shows no sign of required') ? 'required' : undefined,
  ]);
  const description = () => words([
    helpWords(), has('help') && is('does not describe the field with the error') ? undefined : errorWords(), stale,
    is('does not tell the unit') ? undefined : attr('unit'),
  ]);
  const name = () => {
    if (!has('label-hidden') && !has('placeholder') && is('gives the field no name')) return '';
    if (has('label-hidden') && is('names a hidden label to nobody')) return '';
    if (has('label') && has('placeholder') && is('names the field after its placeholder')) return attr('placeholder')!;
    return label() ?? '';
  };
  const invalid = () => {
    if (is('does not tell that the field is wrong') && attr('error') !== undefined) return false;
    if (stale !== undefined && is('keeps telling that the field is wrong')) return true;
    if (badInput()) return !is('does not call no number wrong');
    if (outOfRange() === 'between' && is('does not call a number between two steps wrong')) return false;
    if (errorWords() !== undefined || outOfRange()) return true;
    if (has('required') && content === '') return is('calls an empty required field wrong at once');
    return isNumber && content === '' && is('calls an empty number field wrong');
  };
  const inputType = () => {
    if (isNumber) return 'number';
    const given = attr('type') ?? 'text';
    if (is('reads every type as text')) return 'text';
    return types.includes(given) || is('keeps an unknown type word') ? given : 'text';
  };
  const validInput = () => !(has('required') && content === '')
    && !(!isNumber && attr('type') === 'email' && content !== '' && !content.includes('@'))
    && !badInput() && !outOfRange();

  const usable = () => !has('disabled');
  const locked = () => !usable() || (has('readonly') && !is('lets a read-only field be typed in'));

  const stepBy = (by: 1 | -1, pressed = false) => {
    if (locked()) return;
    const at = value();
    if (typeof at !== 'number') return;
    const step = num('step') ?? 1;
    const min = num('min');
    const max = num('max');
    const start = base();
    let next = at + by * step;
    const along = (next - start) / step;
    if (Math.abs(along - Math.round(along)) > 1e-7) {
      const down = by > 0 !== is('leaves out the next step from between two');
      next = start + (down ? Math.floor(along) : Math.ceil(along)) * step;
    }
    if (!is('adds decimals without rounding')) next = rounded(next, Math.max(decimals(step), decimals(start)));
    if (!is('steps past the ends') && ((max !== undefined && next > max) || (min !== undefined && next < min))) return;
    content = written(next);
    caret = content.length;
    if (!(pressed && !has('max') && is('sends no events from the buttons'))) {
      send('input');
      send('change');
    }
  };
  const atEnd = () => {
    const at = value();
    if (typeof at !== 'number' || is('does not say that a button is at its end')) return [];
    const step = num('step') ?? 1;
    const min = num('min');
    const max = num('max');
    return [
      ...(min !== undefined && at - step < min ? ['less'] : []),
      ...(max !== undefined && at + step > max ? ['more'] : []),
    ];
  };

  /** What the field does when the reader is done with what they typed. */
  const done = () => {
    const n = value();
    if (!isNumber || typeof n !== 'number') return;
    const max = num('max');
    const min = num('min');
    const step = num('step');
    if (max !== undefined && n > max && is('cuts a large number to max')) content = String(max);
    if (min !== undefined && n < min && is('raises a small number to min')) content = String(min);
    if (step !== undefined && is('rounds a number to the step')) content = String(Math.round(n / step) * step);
  };

  for (const step of steps.slice(1)) {
    if (step.do === 'focus') {
      if (usable() || is('lets a disabled field take the focus')) focused = 'field';
    } else if (step.do === 'leave') {
      done();
      if (changed && !is('sends no change event')) send('change');
      if (changed && is('sends change twice')) send('change');
      changed = false;
      focused = null;
    } else if (step.do === 'pressLabel') {
      if (!is('does nothing when the label is pressed')) focused = 'field';
    } else if (step.do === 'type') {
      if (locked()) continue;
      focused = 'field';
      content = content.slice(0, caret) + step.text! + content.slice(caret);
      caret += step.text!.length;
      changed = true;
      readerTyped = true;
      for (const _ of step.text!) send('input');
    } else if (step.do === 'caret') caret = step.at!;
    else if (step.do === 'set') {
      if (!is('does not show the value the page sets')) content = String(step.value);
      caret = content.length;
      if (is('sends events when the page sets the value')) {
        send('input');
        send('change');
      }
    } else if (step.do === 'change') {
      const before = attr('error');
      attributes = { ...attributes, ...step.attributes };
      if (is('drops the attributes it does not know')) attributes = { ...attributes, maxlength: null };
      const after = attr('error');
      if (before !== undefined && after === undefined
        && (is('keeps the words of an error taken away') || is('keeps telling that the field is wrong'))) {
        stale = is('keeps the words of an error taken away') ? before : '';
      }
      if (after !== undefined && after !== before && focused === 'field') {
        const politeness = is('says an error that comes as an alert') ? 'assertive' : 'polite';
        announced.push({ words: after, politeness });
        if (is('says an error that comes twice')) announced.push({ words: after, politeness });
      }
      if (is('builds the input anew when words change')) {
        content = '';
        caret = 0;
      }
      if (is('moves the cursor to the end when words change')) caret = content.length;
      if (is('drops the focus when words change') && step.attributes!.label !== undefined) focused = null;
    } else if (step.do === 'scroll') {
      if (is('changes the number on scroll')) stepBy(1);
    } else if (step.do === 'copy') copied = is('makes read-only text impossible to copy') ? '' : content;
    else if (step.do === 'press') stepBy(step.button === 'more' ? 1 : -1, true);
    else if (step.do === 'key') {
      if (!is('does not take the arrow keys')) stepBy(step.key === 'ArrowUp' ? 1 : -1);
    } else if (step.do === 'read') {
      const now: Record<string, () => unknown> = {
        value,
        badInput: () => badInput() && !is('does not pass on badInput'),
        invalid,
        atEnd,
      };
      readings.push(Object.fromEntries(step.of!.map((k) => [k, now[k]()])));
    }
  }

  const expected = vector.expect as Record<string, unknown>;
  const asked = (k: string) => (expected[k] ?? []) as string[];
  const within = (list: string[], entry: string) => list.some((w) => w.includes(entry));

  const sent = (): Record<string, string> => {
    if (has('disabled') && !is('sends a disabled field')) return {};
    if (has('readonly') && is('does not send a read-only field')) return {};
    const under = readerTyped && is('sends the value under another name') ? 'field' : attr('name')!;
    return { [under]: is('sends the unit with the value') && has('unit') ? `${content} ${attr('unit')}` : content };
  };
  const buttons = () => (isNumber && (!has('no-steps') || is('keeps the buttons with no-steps')) ? ['less', 'more'] : []);
  const buttonName = (button: string) => {
    if (is('names both buttons alike')) return label() ?? '';
    const what = button === 'less' ? 'Less' : 'More';
    return is('names the buttons without the label') ? what : `${what} ${label() ?? ''}`;
  };
  const missing = attr('label') === undefined;

  return {
    sent: sent(),
    inputType: inputType(),
    valid: validInput() || is('says an invalid input is valid'),
    checkPasses: validInput() || is('says that the check passes'),
    name: name(),
    labelSeen: labelSeen(),
    focused,
    warned: missing && !(!has('placeholder') && is('does not warn about a missing label'))
      && !(has('placeholder') && is('takes the placeholder as the label')),
    text: asked('text').filter((e) => within(seenWords(), e)),
    noText: asked('noText').filter((e) => !within(seenWords(), e)),
    seenBelow: is('does not show the help under the field') ? [] : asked('seenBelow').filter((e) => within(seenWords(), e)),
    descriptionHas: asked('descriptionHas').filter((e) => within(description(), e)),
    notSaid: asked('notSaid').filter((e) => !within([name(), ...seenWords(), ...description()], e)),
    toldHas: asked('toldHas').filter((e) => within([name(), ...description()], e)),
    invalid: invalid(),
    announced,
    requiredTold: has('required') && !is('does not tell that it is required'),
    requiredSeen: within(seenWords(), 'required'),
    value: value(),
    typed: content,
    caret,
    events,
    onInput: Object.fromEntries(passedOn
      .filter((k) => has(k) && !is('drops the attributes it does not know'))
      .map((k) => [k, attributes[k]])),
    copied,
    focusSeen: !is('draws no focus mark'),
    readings,
    namedWithLabel: buttons().filter((b) => buttonName(b).includes(label()!)),
    namesDiffer: buttonName('less') !== buttonName('more'),
    buttons: buttons(),
  };
}
