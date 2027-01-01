/**
 * A logic model of the copy button. It draws nothing: it works out, from the steps of a case, what a driver would read
 * from a part that keeps the rules, or from one with a single fault. Every case takes the one path below, and every
 * fault is at work in every case. It proves no driver.
 */
import type { ConformanceVector } from '../schema.js';

/** The faulty samples, by the words of their line in the harness contract. */
export const samples = [
  // CB-1
  'trims the text', 'turns a character outside the basic plane into two question marks', 'reads the value attribute only',
  'writes a value set by script to the attribute', 'copies the first value it saw', 'ignores an attribute changed later',
  'reads from when it is built', 'copies what a field started with', 'takes the words of a part in place of its value',
  'makes line breaks between blocks', 'makes a line break for each br', 'copies markup', 'looks for from outside its own tree first',
  'finds from outside its shadow root', 'lets from win over value', 'does not warn about value and from',
  'puts the text into a warning',
  // CB-2
  'writes an empty text to the clipboard', 'says nothing of an empty press', 'sends no event for an empty press',
  'does not warn about from that names nothing', 'takes blanks for no text',
  // CB-3
  'says nothing after a copy', 'tells assistive technology nothing', 'shows no words to sight', 'does not say it again',
  'says it twice for one press', 'moves the focus after a copy', 'names the button after what happened',
  'draws a button with a mark only', 'writes twice for one press', 'keeps the old words at the next press',
  'keeps the words when the focus leaves', 'keeps the words at a press elsewhere', 'takes the words away by a clock',
  'says copied before the answer', 'shows the answer of the older press', 'sends one event for two presses',
  'does nothing at Space', 'does nothing at a press by pointer', 'shows an older refusal',
  'lets an older yes take the field away',
  // CB-3: what the words and the field are about changes
  'takes a changed value attribute for no change', 'takes a value set by script for no change',
  'takes a changed from for no change', 'takes a changed label for no change', 'keeps the words after a change',
  'keeps the field after a change', 'leaves the focus nowhere when a change takes the field',
  'takes the focus from elsewhere at a change', 'says something at a change', 'takes a value set again for a change',
  'takes a from or a label set again for a change', 'shows a yes that comes after a change',
  'shows a refusal that comes after a change', 'sends no event for an answer after a change',
  'follows the text of the from element',
  // no-field and password fields
  'takes no-field only as it is at the refusal', 'takes no-field only as it was at the press',
  'keeps the field when no-field is set', 'keeps the field words when no-field takes the field',
  'leaves the focus nowhere when no-field takes the field', 'takes the focus from elsewhere when no-field takes the field',
  'does not copy a password', 'takes a password field for any field', 'takes a password field only as it is at the refusal',
  'takes a password field only as it was at the press', 'warns about a password field',
  // CB-4
  'keeps the field at an empty press', 'leaves the focus nowhere at an empty press', 'takes the field at Escape from elsewhere',
  'shows no field', 'says copied when the clipboard refuses', 'says copied where there is no clipboard',
  'shows no field where there is no clipboard', 'shows the field for value only', 'shows the field on one line',
  'lets the field grow', 'lets the reader write in the field', 'gives the field no name', 'selects nothing in the field',
  'leaves the focus on the button', 'takes the focus back from elsewhere', 'does nothing where the focus is nowhere',
  'adds a second field', 'keeps the old text in the field', 'keeps the field after a press that works',
  'leaves the focus nowhere when the field goes', 'takes the field away when the focus leaves',
  'takes the failed words when the focus leaves', 'takes the failed words at a press elsewhere', 'ignores Escape',
  'closes on Escape from the field only', 'lets the dialog hear Escape', 'lets a popover hear Escape',
  'lets a drawer hear Escape', 'passes on a held Escape', 'swallows every Escape', 'leaves the focus behind at Escape',
  'keeps the failed words after Escape', 'tries the old way first', 'reads the text of the field as markup',
  // CB-5
  'sends the event before the attempt', 'sends an event that does not bubble', 'sends an event that can be cancelled',
  'puts the text into the event', 'puts a password into the event of a copy that worked', 'says ok when the copy failed', 'sends events after it is taken out',
  'draws the answer after it is put back', 'sends the event on the document itself, also once the part is out of the page',
  'puts the text into the event after the field changed its kind',
  'puts the text into the event of a copy that worked after the field changed its kind',
  // CB-6
  'shows a field in spite of no-field', 'says the field words with no-field', 'keeps the no-field words when the focus leaves',
  'shows the text beside the button', 'gives the text to the button as a description',
  // CB-7
  'says its words in English on every page', 'names the button in English on every page',
  'keeps the words of the old language', 'ignores copied-label', 'ignores failed-label',
  'ignores failed-label with no-field', 'ignores empty-label', 'ignores field-label', 'ignores label',
  'ignores a label changed later', 'keeps a label that was taken away', 'reads label as markup', 'reads copied-label as markup',
  'reads failed-label as markup',
  // CB-8 and PP
  'draws the button before its script has run', 'draws nothing once its script has run', 'lets a long word push the page sideways',
  'cuts long words off', 'makes the button small', 'draws faint words on a light page', 'keeps the light colours on a dark page',
  'draws its own colours', 'gives the button no part name', 'gives the words no part name', 'gives the field no part name',
  // one case for each branch of a rule, and for each property
  'takes the choice a part started with', 'lets from win over a value set by script', 'takes an empty value for no value',
  'takes no from that a script sets', 'takes no label that a script sets', 'takes no noField that a script sets',
  'takes no copiedLabel that a script sets', 'takes no failedLabel that a script sets', 'takes no fieldLabel that a script sets',
  'takes no emptyLabel that a script sets', 'takes a from or a label set by script for no change',
  'names the button after a refusal', 'names the button after an empty press', 'takes the failed words and the field away by a clock',
  'shows the answer that comes after a value set by script', 'shows the answer that comes after a changed from',
  'tells the old words after the language changes', 'reads empty-label as markup', 'reads failed-label as markup without a field',
  // CB-5: a part put back before the answer, and the text on the event beside its detail
  'looks only whether it is in the page when the answer comes', 'puts the text into a property of the event',
  'puts the text into a property of the event only where no-field is set',
] as const;
export type Sample = (typeof samples)[number];

type Attributes = Record<string, string | boolean | null>;
type Source = { id: string; kind: string; text?: string; lines?: string[]; in?: 'outside' };
type Step = {
  do: string; attributes?: Attributes; sources?: Source[]; clipboard?: string; lang?: string; inside?: string; room?: string;
  script?: string; look?: string; shadow?: true; with?: string; takesFocus?: false; write?: number; ok?: boolean;
  held?: number; to?: string | true; words?: string; text?: string; of?: string[]; property?: string; value?: string;
};
type Kind = 'copied' | 'failed' | 'not-copied' | 'empty';
type Said = { kind: Kind; lang: string };

/** The part's own words in English, as a part that doesn't follow the page's language would show them. */
const english: Record<Kind, string> = {
  copied: 'Copied', failed: 'Copy it from here', 'not-copied': 'Not copied', empty: 'Nothing to copy',
};

const withoutMarks = (text: string) => text.split('<').map((p, i) => (i ? p.slice(p.indexOf('>') + 1) : p)).join('');

/**
 * A reporting model for the harness contract, not a real driver. An omitted or undefined own value means the
 * driver could not read that key. Null, false and empty lists remain readable observations.
 */
export function reportVector(vector: ConformanceVector, observed: Readonly<Record<string, unknown>>) {
  const incomplete = vector.observeVia.filter((key) => !Object.hasOwn(observed, key) || observed[key] === undefined);
  const wrong = vector.observeVia.filter((key) => !incomplete.includes(key)
    && JSON.stringify(observed[key]) !== JSON.stringify(vector.expect[key]));
  return { id: vector.id, passed: incomplete.length === 0 && wrong.length === 0, incomplete, wrong };
}

export function runVector(vector: ConformanceVector, fault?: Sample): Record<string, unknown> {
  const is = (sample: Sample) => fault === sample;
  const steps = vector.steps as unknown as Step[];
  const spec: Step = steps[0] as Step;
  const attributes: Attributes = { ...spec.attributes };
  const sources: Source[] = (spec.sources ?? []).map((s) => ({ ...s }));
  const typed = new Map<string, string>();
  const builtTexts = new Map<Source, string>();
  let lang = spec.lang ?? 'en';
  let mode = spec.clipboard ?? 'works';
  let scripted = spec.script !== 'not run';
  let attached = true;
  let property: string | undefined;
  let firstValue: string | undefined;
  let focused: 'control' | 'field' | 'after' | null = null;
  let said = null as Said | null;
  /** What a faulty part draws when it comes back. */
  let late = null as Said | null;
  let field = null as { text: string } | null;
  let fields = 0;
  let clipboard: string | null = null;
  let outerOpen = true;
  let escapes = 0;
  let presses = 0;
  let oldWay = 0;
  let atEvent: unknown = null;
  let eventBubbles = true;
  let eventCancelable = false;
  let retyped = false;
  const writes: string[] = [];
  /** How often the part has been taken out. */
  let removals = 0;
  /** What a press keeps for its answer. */
  type Sent = {
    write: number; press: number; text: string; generation: number; removals: number; noField: boolean; password: boolean;
  };
  const pending: Sent[] = [];
  /** How often what stands there has stopped being about the part. */
  let generation = 0;
  const events: unknown[] = [];
  /** What an event carries beside its detail. */
  const onEvents: string[] = [];
  const announced: string[] = [];
  const warnings: string[] = [];
  const readings: Record<string, unknown>[] = [];

  const attribute = (name: string) => {
    const got = attributes[name];
    return typeof got === 'string' ? got : undefined;
  };
  const flag = (name: string) => attributes[name] !== undefined && attributes[name] !== null;

  /** The words set by the page for one of the part's own words, as a right or faulty part takes them. */
  const setWords = (name: string): string | undefined => {
    let words = attribute(name);
    if (name === 'copied-label' && is('ignores copied-label')) words = undefined;
    if (name === 'failed-label' && !flag('no-field') && is('ignores failed-label')) words = undefined;
    if (name === 'failed-label' && flag('no-field') && is('ignores failed-label with no-field')) words = undefined;
    if (name === 'empty-label' && is('ignores empty-label')) words = undefined;
    if (name === 'field-label' && is('ignores field-label')) words = undefined;
    if (words !== undefined && name === 'copied-label' && is('reads copied-label as markup')) words = withoutMarks(words);
    if (words !== undefined && name === 'failed-label' && is('reads failed-label as markup')) words = withoutMarks(words);
    if (words !== undefined && name === 'failed-label' && flag('no-field') && is('reads failed-label as markup without a field')) {
      words = withoutMarks(words);
    }
    if (words !== undefined && name === 'empty-label' && is('reads empty-label as markup')) words = withoutMarks(words);
    return words;
  };
  const wordsOf = (what: Said | null): string | null => {
    if (!what) return null;
    const names: Record<Kind, string> = {
      copied: 'copied-label', failed: 'failed-label', 'not-copied': 'failed-label', empty: 'empty-label',
    };
    const given = setWords(names[what.kind]);
    if (given !== undefined) return given;
    /* Words that the page has set are read as they stand, so a part that ignores them shows its own, unnamed. */
    if (attribute(names[what.kind]) !== undefined) return english[what.kind];
    const spoken = is('keeps the words of the old language') ? what.lang : is('says its words in English on every page') ? 'en' : lang;
    return spoken === lang ? what.kind : english[what.kind];
  };

  const name = () => {
    let label = is('ignores label') ? undefined : attribute('label');
    if (is('ignores a label changed later')) label = typeof spec.attributes?.label === 'string' ? spec.attributes.label : undefined;
    if (label === undefined && is('keeps a label that was taken away') && typeof spec.attributes?.label === 'string') {
      label = spec.attributes.label;
    }
    if (label !== undefined && is('reads label as markup')) label = withoutMarks(label);
    if (label !== undefined) return label;
    if (attribute('label') !== undefined) return 'Copy';
    return is('names the button in English on every page') && lang !== 'en' ? 'Copy' : 'own';
  };

  /** The text of the element that `from` names, as it is now. */
  const sourceText = (source: Source): string => {
    if (source.kind === 'blocks') return (source.lines ?? []).join(is('makes line breaks between blocks') ? '\n' : '');
    if (source.kind === 'breaks') return (source.lines ?? []).join(is('makes a line break for each br') ? '\n' : '');
    if (source.kind === 'marked') {
      const [before = '', bold = '', after = ''] = source.lines ?? [];
      return is('copies markup') ? `${before}<b>${bold}</b>${after}` : before + bold + after;
    }
    if (source.kind === 'radio-group' && is('takes the words of a part in place of its value')) return 'Apple Banana';
    const changed = typed.get(source.id);
    const isField = source.kind === 'input' || source.kind === 'textarea' || source.kind === 'password';
    if (changed !== undefined && !(isField && is('copies what a field started with'))
      && !(source.kind === 'radio-group' && is('takes the choice a part started with'))) return changed;
    return source.text ?? '';
  };
  const found = (id: string): Source | undefined => {
    const own = sources.find((s) => s.id === id && !s.in);
    const outer = sources.find((s) => s.id === id && s.in === 'outside');
    if (spec.shadow && outer && is('looks for from outside its own tree first')) return outer;
    if (spec.shadow && !own && is('finds from outside its shadow root')) return outer;
    return spec.shadow ? own : own ?? outer;
  };
  sources.forEach((s) => builtTexts.set(s, sourceText(s)));

  const textNow = (): string => {
    let value = property ?? attribute('value');
    if (is('reads the value attribute only')) value = attribute('value');
    if (is('copies the first value it saw') && firstValue !== undefined) value = firstValue;
    if (is('ignores an attribute changed later') && property === undefined) {
      value = typeof spec.attributes?.value === 'string' ? spec.attributes.value : undefined;
    }
    const id = attribute('from');
    const source = id === undefined ? undefined : found(id);
    if (value === '' && is('takes an empty value for no value')) value = undefined;
    if (value !== undefined && id !== undefined && !is('does not warn about value and from')) {
      warnings.push(is('puts the text into a warning') ? `Both value and from: ${value}` : 'Both value and from');
    }
    const fromWins = id !== undefined
      && (is('lets from win over value') || (property !== undefined && is('lets from win over a value set by script')));
    if (value !== undefined && !fromWins) return value;
    if (id === undefined) return '';
    if (!source) {
      if (!is('does not warn about from that names nothing')) warnings.push('from names nothing');
      return '';
    }
    return is('reads from when it is built') ? builtTexts.get(source) ?? '' : sourceText(source);
  };

  const event = (ok: boolean, text: string, secretField = false, hidden = flag('no-field')) => {
    atEvent ??= { clipboard };
    const detail: Record<string, unknown> = { ok: ok || is('says ok when the copy failed') };
    if (is('puts the text into the event')) detail.text = text;
    if (ok && secretField && is('puts a password into the event of a copy that worked')) detail.text = text;
    if (retyped && is('puts the text into the event after the field changed its kind')) detail.text = text;
    if (ok && retyped && is('puts the text into the event of a copy that worked after the field changed its kind')) {
      detail.text = text;
    }
    events.push(detail);
    if (is('puts the text into a property of the event')
      || (hidden && is('puts the text into a property of the event only where no-field is set'))) onEvents.push(text);
    if (is('sends an event that does not bubble')) eventBubbles = false;
    /* Sent on the document, it is never heard on the part. */
    if (is('sends the event on the document itself, also once the part is out of the page')) eventBubbles = false;
    if (is('sends an event that can be cancelled')) eventCancelable = true;
  };

  const say = (kind: Kind) => {
    said = { kind, lang };
    const words = wordsOf(said);
    if (words === null) return;
    if (!is('tells assistive technology nothing') && !(is('does not say it again') && announced.includes(words))) {
      announced.push(words);
    }
    if (is('says it twice for one press')) announced.push(words);
  };

  /** Whether `from` gives the text and names a password field now. */
  const password = (): boolean => {
    const id = attribute('from');
    if (id === undefined || (property ?? attribute('value')) !== undefined) return false;
    return found(id)?.kind === 'password';
  };

  /** Whether this refusal shows no field. */
  const hidden = (sent: Sent): boolean => {
    let flagged = sent.noField || flag('no-field');
    if (is('takes no-field only as it is at the refusal')) flagged = flag('no-field');
    if (is('takes no-field only as it was at the press')) flagged = sent.noField;
    let secretField = sent.password || password();
    if (is('takes a password field only as it is at the refusal')) secretField = password();
    if (is('takes a password field only as it was at the press')) secretField = sent.password;
    if (is('takes a password field for any field')) secretField = false;
    return (flagged && !is('shows a field in spite of no-field')) || secretField;
  };

  const refuse = (sent: Sent) => {
    const { text } = sent;
    if (hidden(sent)) {
      say(is('says the field words with no-field') ? 'failed' : 'not-copied');
      return;
    }
    if (is('shows no field') || (mode === 'none' && is('shows no field where there is no clipboard'))
      || (attribute('value') === undefined && property === undefined && is('shows the field for value only'))) {
      say('failed');
      return;
    }
    let shown = text;
    if (is('shows the field on one line')) shown = shown.split('\n').join(' ');
    if (is('reads the text of the field as markup')) shown = withoutMarks(shown);
    if (field && is('keeps the old text in the field')) shown = field.text;
    fields = is('adds a second field') && field ? fields + 1 : 1;
    field = { text: shown };
    say('failed');
    const nowhere = focused === null;
    if (is('leaves the focus on the button') || (nowhere && is('does nothing where the focus is nowhere'))) return;
    if (focused !== 'after' || is('takes the focus back from elsewhere')) focused = 'field';
  };

  const answer = (sent: Sent, ok: boolean) => {
    const { press, text } = sent;
    if (ok) clipboard = text;
    /* Out of the page now, or taken out since the press: either way the attempt is dropped. */
    const taken = sent.removals !== removals && !is('looks only whether it is in the page when the answer comes');
    if (!attached || taken) {
      /* The document is still there when the part is gone. */
      if (is('sends events after it is taken out')
        || is('sends the event on the document itself, also once the part is out of the page')) {
        event(ok, text, sent.password, sent.noField || flag('no-field'));
      }
      if (is('draws the answer after it is put back')) {
        late = { kind: ok ? 'copied' : 'failed', lang };
        if (attached) said = late;
      }
      return;
    }
    const newest = press === presses;
    const before = is('sends the event before the attempt');
    const silent = is('sends one event for two presses') && !newest;
    const stale = sent.generation !== generation;
    if (!before && !silent && !(stale && is('sends no event for an answer after a change'))) {
      event(ok, text, sent.password, sent.noField || flag('no-field'));
    }
    if (stale && !(ok ? is('shows a yes that comes after a change') : is('shows a refusal that comes after a change'))) {
      return;
    }
    if (!newest && ok && is('lets an older yes take the field away')) { field = null; fields = 0; }
    if (!newest && !is('shows the answer of the older press') && !(!ok && is('shows an older refusal'))) return;
    if (ok) {
      if (field && !is('keeps the field after a press that works')) {
        field = null;
        fields = 0;
        if (!is('leaves the focus nowhere when the field goes')) focused = 'control';
      }
      say('copied');
      if (is('moves the focus after a copy')) focused = null;
      return;
    }
    if (mode !== 'none' && is('says copied when the clipboard refuses')) { say('copied'); return; }
    if (mode === 'none' && is('says copied where there is no clipboard')) { say('copied'); return; }
    refuse(sent);
  };

  /** What the words and the field are about has become another thing. A faulty part may not tell a late answer. */
  const changed = (late = true) => {
    if (late) generation += 1;
    const stood = field !== null;
    if (!is('keeps the words after a change')) said = null;
    if (is('says something at a change')) announced.push('copied');
    if (!stood || is('keeps the field after a change')) return;
    field = null;
    fields = 0;
    if (focused === 'field') focused = is('leaves the focus nowhere when a change takes the field') ? null : 'control';
    else if (is('takes the focus from elsewhere at a change')) focused = 'control';
  };

  /** `set` and `change`: what they make of the value, `from`, the label and `no-field`. */
  const apply = (step: Step) => {
    const now = () => ({ value: property ?? attribute('value'), from: attribute('from'), label: attribute('label') });
    const before = now();
    const hadNoField = flag('no-field');
    const ofValue = step.do === 'set' && step.property === 'value';
    if (ofValue) property = step.to as string;
    else if (step.do === 'set') {
      const names: Record<string, string> = {
        from: 'from', label: 'label', noField: 'no-field', copiedLabel: 'copied-label', failedLabel: 'failed-label',
        fieldLabel: 'field-label', emptyLabel: 'empty-label',
      };
      const own = step.property ?? '';
      if (!is(`takes no ${own} that a script sets` as Sample)) attributes[names[own] ?? own] = step.to ?? null;
    } else Object.assign(attributes, step.attributes);
    const after = now();
    const named = (name: string) => step.do === 'change' && Object.hasOwn(step.attributes ?? {}, name);
    const valueAgain = is('takes a value set again for a change') && (ofValue || named('value'));
    const otherAgain = is('takes a from or a label set again for a change') && (named('from') || named('label'));
    const value = before.value !== after.value
      && !is(step.do === 'set' ? 'takes a value set by script for no change' : 'takes a changed value attribute for no change');
    const source = before.from !== after.from && !is('takes a changed from for no change');
    const label = before.label !== after.label && !is('takes a changed label for no change');
    const unseen = step.do === 'set' && !ofValue && is('takes a from or a label set by script for no change');
    const late = !(ofValue && is('shows the answer that comes after a value set by script'))
      && !(source && is('shows the answer that comes after a changed from'));
    if (((value || source || label) && !unseen) || valueAgain || otherAgain) changed(late);
    if (!hadNoField && flag('no-field') && field && !is('keeps the field when no-field is set')) {
      field = null;
      fields = 0;
      if (!is('keeps the field words when no-field takes the field')) said = { kind: 'not-copied', lang };
      if (focused === 'field') {
        focused = is('leaves the focus nowhere when no-field takes the field') ? null : 'control';
      } else if (is('takes the focus from elsewhere when no-field takes the field')) focused = 'control';
    }
  };

  const press = (step: Step) => {
    if (!scripted || !attached) return;
    if (step.with === 'Space' && is('does nothing at Space')) return;
    if (step.with === 'click' && is('does nothing at a press by pointer')) return;
    const inField = focused === 'field';
    focused = step.takesFocus === false ? null : 'control';
    presses += 1;
    if (!is('keeps the old words at the next press')) said = null;
    let text = textNow();
    if (firstValue === undefined) firstValue = text;
    if (is('trims the text')) text = text.trim();
    if (is('takes blanks for no text') && text.trim() === '') text = '';
    if (is('turns a character outside the basic plane into two question marks')) text = text.split('\u{1D11E}').join('??');
    if (is('tries the old way first')) oldWay += 1;
    if (text === '') {
      if (is('writes an empty text to the clipboard')) { writes.push(''); clipboard = ''; }
      if (field && !is('keeps the field at an empty press')) {
        field = null;
        fields = 0;
        if (inField && !is('leaves the focus nowhere at an empty press')) focused = 'control';
      }
      if (!is('sends no event for an empty press')) event(false, text);
      if (!is('says nothing of an empty press')) say('empty');
      return;
    }
    if (is('sends the event before the attempt')) event(mode !== 'refuses' && mode !== 'none', text);
    const secretField = password();
    if (secretField && is('warns about a password field')) warnings.push('from names a password field');
    if (secretField && is('does not copy a password')) text = '';
    const sent: Sent = {
      write: 0, press: presses, text, generation, removals, noField: flag('no-field'), password: secretField,
    };
    if (mode === 'none') { answer(sent, false); return; }
    writes.push(text);
    if (is('writes twice for one press')) writes.push(text);
    if (mode === 'waits') {
      pending.push({ ...sent, write: writes.length });
      if (is('says copied before the answer')) say('copied');
      return;
    }
    answer(sent, mode === 'works');
    if (is('says nothing after a copy') && mode === 'works') said = null;
  };

  const escape = (repeat: boolean, handled: boolean): boolean => {
    const here = focused === 'field' || (focused === 'control' && !is('closes on Escape from the field only'));
    let taken = false;
    if (field && here && !is('ignores Escape') && !repeat) {
      field = null;
      fields = 0;
      if (!is('keeps the failed words after Escape')) said = null;
      focused = is('leaves the focus behind at Escape') ? null : 'control';
      taken = true;
    }
    if (field && !here && !repeat && is('takes the field at Escape from elsewhere')) {
      field = null;
      fields = 0;
      said = null;
    }
    const inside = spec.inside;
    if (!inside) return taken;
    const heard = (taken && ((inside === 'dialog' && is('lets the dialog hear Escape'))
        || (inside === 'popover' && is('lets a popover hear Escape'))
        || (inside === 'drawer' && is('lets a drawer hear Escape'))))
      || (!taken && !is('swallows every Escape') && (!repeat || !handled || is('passes on a held Escape')));
    if (heard && outerOpen) { escapes += 1; outerOpen = false; }
    return taken;
  };

  const observe = (key: string): unknown => {
    const drawn = attached && (scripted ? !is('draws nothing once its script has run') : is('draws the button before its script has run'));
    const seenWords = is('shows no words to sight') ? null : wordsOf(said);
    let buttonText = name();
    if (is('draws a button with a mark only')) buttonText = '⧉';
    let shownName = name();
    if (said && is('names the button after what happened')) shownName = wordsOf(said) ?? shownName;
    const renamed = (said?.kind === 'empty' && is('names the button after an empty press'))
      || ((said?.kind === 'failed' || said?.kind === 'not-copied') && is('names the button after a refusal'));
    if (renamed) { shownName = wordsOf(said) ?? shownName; buttonText = shownName; }
    const text = property ?? attribute('value') ?? '';
    const wanted = (vector.expect[key] as string[] | undefined) ?? [];
    const exposedSeen = [buttonText, seenWords ?? '', field?.text ?? '', is('shows the text beside the button') ? text : ''];
    const exposedTold = [shownName, ...announced, field?.text ?? '', is('gives the text to the button as a description') ? text : ''];
    const long = spec.room === 'narrow';
    const words = [buttonText, seenWords ?? ''].filter((w) => w.length > 60);
    switch (key) {
      case 'writes': return [...writes];
      case 'clipboard': return clipboard;
      case 'saidSeen': return seenWords;
      case 'saidToAt':
        if (said && said.lang !== lang && is('tells the old words after the language changes')) return english[said.kind];
        return is('tells assistive technology nothing') ? null : wordsOf(said);
      case 'announced': return [...announced];
      case 'name': return shownName;
      case 'buttonText': return buttonText;
      case 'focused': return focused;
      case 'events': return events.map((e) => ({ ...(e as object) }));
      case 'notOnEvent': return wanted.filter((w) => !onEvents.some((one) => one.includes(w)));
      case 'eventBubbles': return eventBubbles;
      case 'eventCancelable': return eventCancelable;
      case 'atEvent': return atEvent;
      case 'warned': return warnings.length > 0;
      case 'warningsLack': return wanted.filter((w) => !warnings.some((one) => one.includes(w)));
      case 'valueAttribute':
        return is('writes a value set by script to the attribute') && property !== undefined ? property : attribute('value') ?? null;
      case 'field': return outerOpen ? field?.text ?? null : null;
      /* What stands in a closed dialog, popover or drawer is out of sight with it. */
      case 'fields': return outerOpen ? fields : 0;
      case 'fieldReadOnly': return Boolean(field) && !is('lets the reader write in the field');
      case 'fieldName': {
        if (!field || is('gives the field no name')) return null;
        const given = setWords('field-label');
        if (given !== undefined) return is('reads failed-label as markup') ? withoutMarks(given) : given;
        if (attribute('field-label') !== undefined) return 'Text to copy';
        return is('says its words in English on every page') && lang !== 'en' ? 'Text to copy' : 'own';
      }
      case 'fieldSelected': return Boolean(field) && !is('selects nothing in the field');
      case 'fieldScrolls': return Boolean(field) && (field?.text.split('\n').length ?? 0) > 10 && !is('lets the field grow');
      case 'noText': return wanted.filter((w) => !exposedSeen.some((one) => one.includes(w)));
      case 'notSaid': return wanted.filter((w) => !exposedTold.some((one) => one.includes(w)));
      case 'noElement': {
        /* Only words that are drawn, and that hold markup, can make an element. */
        const read = [
          is('reads label as markup') ? attribute('label') : undefined,
          is('reads copied-label as markup') && said?.kind === 'copied' ? attribute('copied-label') : undefined,
          is('reads failed-label as markup') && (said?.kind === 'failed' || said?.kind === 'not-copied') ? attribute('failed-label') : undefined,
          is('reads failed-label as markup') && field ? attribute('field-label') : undefined,
          is('reads the text of the field as markup') && field ? text : undefined,
          is('reads empty-label as markup') && said?.kind === 'empty' ? attribute('empty-label') : undefined,
          is('reads failed-label as markup without a field') && said?.kind === 'not-copied' ? attribute('failed-label') : undefined,
        ];
        const made = read.flatMap((words) => [...(words ?? '').matchAll(/<([a-z]+)>/g)].map((tag) => tag[1]));
        return wanted.filter((tag) => !made.includes(tag));
      }
      case 'drawn': return drawn;
      case 'outerOpen': return outerOpen;
      case 'escapes': return escapes;
      case 'oldWay': return oldWay;
      case 'sideways': return long && is('lets a long word push the page sideways');
      case 'cutOff': return long && is('cuts long words off') ? (words.length ? words : [field?.text ?? '']) : [];
      case 'smallTargets': return is('makes the button small') ? ['button'] : [];
      case 'faint':
        return (!spec.look && is('draws faint words on a light page'))
          || (spec.look === 'dark' && is('keeps the light colours on a dark page')) ? ['button'] : [];
      case 'ownColours': return spec.look === 'other colours' && is('draws its own colours') ? ['button'] : [];
      case 'parts':
        return [
          ...(is('gives the button no part name') ? [] : ['button']),
          ...(!said || is('gives the words no part name') ? [] : ['status']),
          ...(!field || is('gives the field no part name') ? [] : ['field']),
        ];
      case 'readings': return readings;
      default: return undefined;
    }
  };

  let handled = false;
  for (const step of steps.slice(1)) {
    switch (step.do) {
      case 'activate': press(step); break;
      case 'focus': focused = 'control'; break;
      case 'move': {
        const failedForm = field !== null;
        if (!is('keeps the words when the focus leaves')) {
          if (!failedForm) {
            if (!(said?.kind === 'not-copied' && is('keeps the no-field words when the focus leaves'))) said = null;
          } else if (is('takes the failed words when the focus leaves')) said = null;
        }
        if (field && is('takes the field away when the focus leaves')) { field = null; fields = 0; }
        focused = 'after';
        break;
      }
      case 'press-beside':
        focused = null;
        if (!field) {
          if (!is('keeps the words at a press elsewhere')) said = null;
        } else if (is('takes the failed words at a press elsewhere')) said = null;
        break;
      case 'wait':
        if (is('takes the words away by a clock') && !field) said = null;
        if (is('takes the failed words and the field away by a clock') && field) { said = null; field = null; fields = 0; }
        break;
      case 'answer': {
        const got = pending.find((p) => p.write === step.write);
        if (got) answer(got, step.ok !== false);
        break;
      }
      case 'clipboard': mode = (step.to as string | undefined) ?? mode; break;
      case 'choose': typed.set('cmd', step.value ?? ''); break;
      case 'key': {
        handled = false;
        for (let n = 0; n < (step.held ?? 1); n += 1) handled = escape(n > 0, handled) || handled;
        break;
      }
      case 'set': case 'change': apply(step); break;
      case 'retype': retyped = true; sources.filter((s) => s.id === 'cmd').forEach((s) => { s.kind = (step.to as string | undefined) ?? s.kind; }); break;
      case 'type': typed.set('cmd', step.words ?? ''); break;
      case 'content':
        typed.set('cmd', step.text ?? '');
        if (is('follows the text of the from element')) changed();
        break;
      case 'language': lang = (step.to as string | undefined) ?? lang; break;
      case 'take-out': removals += 1; attached = false; said = null; field = null; fields = 0; focused = null; break;
      case 'put-back':
        attached = true;
        if (late) said = late;
        break;
      case 'run': scripted = true; break;
      case 'read': readings.push(Object.fromEntries((step.of ?? []).map((key) => [key, observe(key)]))); break;
      default: throw new Error(`unknown step ${step.do}`);
    }
  }
  return Object.fromEntries(vector.observeVia.map((key) => [key, observe(key)]));
}
