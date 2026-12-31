/**
 * A logic model of the field with suggestions. It draws nothing: it works out, from the steps of a case, what a driver
 * would read from a part that keeps the rules, or from one with a single fault. Every case takes the one path below, and
 * every fault is at work in every case.
 */
import type { ConformanceVector } from '../schema.js';

export const samples = [
  // AC-1: the field
  'gives the field no name', 'hides every label', 'shows a hidden label', 'takes the placeholder for the name',
  'does not warn about a missing label', 'warns about every label', 'does nothing when the label is pressed',
  'drops the help while an error is shown', 'does not show the error', 'does not describe the field with the help',
  'does not call an error wrong', 'does not say an error that comes', 'says an error assertively',
  'leaves the error when it is taken away', 'leaves a taken-away error in the description',
  'still calls the field wrong after its error is gone', 'does not tell that the field is required',
  'shows no sign of required', 'calls a required field wrong at the start', 'does not notice that the reader left',
  'sends a form though a required field is empty', 'does not call a refused empty field wrong',
  'never sends a form with a required field', 'says that the check always passes', 'says that the value is always valid',
  'takes every type for text', 'keeps an unknown type', 'sends the value under another name', 'reads value as nothing',
  'drops a text that is not in the list', 'empties a text that is not in the list on leaving',
  'sends an event when the page sets a value', 'does not take a value that the page sets', 'sends no input event',
  'sends no change event', 'keeps the list of a readonly field', 'lets the reader type in a readonly field',
  'takes no focus when readonly', 'sends nothing for a readonly field', 'leaves a disabled field usable',
  'sends a disabled field', 'leaves the platform memory on', 'keeps the memory off when the page names something',
  'moves the cursor to the end when words change', 'keeps the old label', 'does not pass unknown attributes on',
  // AC-2: the suggestions
  'filters the suggestions by the text', 'sorts the suggestions', 'drops the notes', 'drops the groups',
  'makes two groups of a group in two pieces', 'offers a suggestion that is off', 'shows both of two with one id',
  'takes the last of two with one id', 'does not warn about two with one id', 'reads words as markup',
  // AC-3: the list
  'does not open with the focus', 'does not open when the page moves the focus', 'does not open for suggestions that come',
  'opens a list while the focus is elsewhere', 'shows an empty box', 'says an empty list is open',
  'keeps the old list when the suggestions go', 'does not open again with typing', 'does not open with the arrow down',
  'does not open with the arrow up', 'stays open after picking', 'opens again when suggestions are set after picking',
  'ignores Escape', 'opens again when suggestions are set after Escape', 'stays open after leaving',
  'opens when suggestions are set after leaving', 'empties the text at Escape', 'empties a search field at Escape',
  'lets the first Escape reach the page', 'keeps every Escape from the page', 'does not tell that the list is open',
  'tells a list open that is closed', 'says nothing about its list being closed',
  // AC-4: keys
  'marks the first at once always', 'never marks at once', 'marks at once one that is off', 'ignores the arrow down',
  'ignores the arrow up', 'moves the arrow up forwards', 'starts the arrow up at the first', 'stops at the ends',
  'marks a suggestion that is off', 'stops before one that is off', 'moves the focus into the list',
  'sends the form at a pick by Enter', 'keeps Enter though none is marked', 'picks the first at Enter with none marked',
  'picks at Enter in a closed list', 'takes left and right for the list', 'takes Home and End for the list',
  'picks the marked one at Tab', 'keeps the focus at Tab', 'picks at Enter while composing',
  'sends the form at Enter while composing', 'moves the mark while composing', 'marks what the pointer is over',
  'picks what the pointer is over at Enter', 'takes the focus from the field at a press', 'does not take a press',
  'picks one that is off', 'picks at the end of a finger scroll', 'does not scroll by finger',
  // AC-5: waiting
  'keeps the mark after typing', 'picks the old one at Enter while waiting', 'keeps Enter while waiting without mark-first',
  'sends the form at Enter while waiting with mark-first', 'marks with an arrow while waiting',
  'does not wait after erasing', 'still waits when the same ones are set', 'does not mark the first at the answer',
  'ignores a press while waiting', 'still waits when the very same list is set',
  // AC-6: picking
  'puts the id into the field', 'sends no pick event', 'sends the pick event twice', 'leaves the id out of the pick',
  'leaves the label out of the pick', 'sends the pick before the text is in the field', 'sends a pick that does not bubble',
  'sends a pick that can be cancelled', 'sends input at a pick', 'sends change at a pick', 'sends no change after picking',
  'sends change at every leaving', 'compares with the text at the start only', 'sends change when the text is back',
  // AC-7: set anew
  'keeps the mark by its place', 'loses the mark when suggestions are set anew', 'keeps the mark of one that is gone',
  'marks none when the marked one is gone', 'keeps the mark of one that turns off', 'jumps to the top when set anew',
  'stays scrolled after the text changed', 'keeps the old suggestions',
  // AC-8: told
  'does not tell that there is a list', 'does not tell which is marked', 'leaves the note out of the marked one',
  'leaves the group out of the marked one', 'says the count for each letter', 'does not wait for a pause',
  'does not say the count', 'says the count assertively', 'counts the first answer', 'does not show the status',
  'does not say the status', 'says the count beside the status', 'shows no status without suggestions',
  'says the list is open for a status alone',
  // AC-9: look
  'pushes the page down', 'leaves the window', 'lies under the keyboard', 'does not scroll inside',
  'leaves the marked one out of sight', 'draws no mark', 'tells the mark by colour alone', 'cuts a long word off',
  'lets a long word push the page sideways', 'draws suggestions too small to press', 'draws faint words',
  'draws faint words on a dark page',
  // one branch of a rule
  'calls a field wrong after a quiet check', 'says that the reported check always passes',
  'says that the reported check never passes',
  'keeps no type but search and email', 'says the error again at every change',
  'reads the words around the field as markup', 'reads the status as markup', 'shows no placeholder',
  'reads the placeholder as markup', 'keeps the placeholder over the text', 'shows an empty box after typing',
  'opens again when suggestions are set after a pick by Enter', 'stays closed after a pick',
  'stays closed when the focus comes back', 'wraps onto one that is off', 'keeps the mark told in a closed list',
  'takes Home and End for the list while one is marked', 'moves the mark up while composing',
  'marks at once only when the focus comes in', 'still waits after an empty answer',
  'marks the first again at every set with mark-first', 'marks none when the marked one turns off with mark-first',
  'does not bring a moved mark into sight', 'says the count only once', 'says and shows only the first status',
  'leaves a status that is taken away', 'scrolls to the mark downwards only', 'draws a colour of its own',
  'draws a small input', 'draws the field in a colour of its own', 'draws the help in a colour of its own',
  'draws the status in a colour of its own', 'draws the list on a colour of its own',
] as const;
export type Sample = (typeof samples)[number];

type Attributes = Record<string, string | boolean | null>;
type Suggestion = { id: string; label: string; note?: string; group?: string; disabled?: boolean };
type Step = {
  do: string; attributes?: Attributes; suggestions?: Suggestion[]; words?: string; value?: string; key?: string;
  on?: string; to?: string; of?: string[];
};
type Spec = Step & { inside?: 'dialog'; room?: number; keyboard?: 'up'; look?: 'dark' };

const unmarked = (text: string) => text.split('<').map((piece, i) => (i ? piece.slice(piece.indexOf('>') + 1) : piece)).join('');

export function runVector(vector: ConformanceVector, fault?: Sample): Record<string, unknown> {
  const is = (sample: Sample) => fault === sample;
  const steps = vector.steps as unknown as Step[];
  const spec = steps[0] as Spec;
  const room = spec.room ?? Infinity;

  const attributes: Attributes = { ...spec.attributes };
  let given: Suggestion[] = [];
  /** The list that the page set last, whether or not the part took it. */
  let lastSet: Suggestion[] = [];
  let text = typeof attributes.value === 'string' ? attributes.value : '';
  let base = text;
  const start = text;
  let cursor = text.length;
  let focused: 'before' | 'field' | 'after' | null = 'before';
  let closed = false;
  let waiting = false;
  let composing = false;
  let marked: string | null = null;
  let top = 0;
  let left = false;
  let tried = false;
  let warned = false;
  let formSends = 0;
  let escapes = 0;
  let outerOpen = true;
  let answers = 0;
  let firstCount = 0;
  let countDue = false;
  let statusDue = false;
  let takenAway: string | undefined;
  let quietlyChecked = false;
  let pickedByEnter = false;
  let countsSaid = 0;
  let firstStatus: string | undefined;
  const events: string[] = [];
  const picked: Record<string, unknown>[] = [];
  const announced: Record<string, unknown>[] = [];
  const readings: Record<string, unknown>[] = [];

  const has = (name: string) => attributes[name] !== undefined && attributes[name] !== null;
  const attr = (name: string) => (typeof attributes[name] === 'string' ? attributes[name] as string : undefined);
  const disabled = () => has('disabled') && !is('leaves a disabled field usable');
  const readonly = () => has('readonly');

  /** The suggestions in the order in which they are drawn. */
  const items = (): Suggestion[] => {
    let all = given.map((one) => (is('reads words as markup') ? {
      ...one, label: unmarked(one.label),
      ...(one.note !== undefined ? { note: unmarked(one.note) } : {}),
      ...(one.group !== undefined ? { group: unmarked(one.group) } : {}),
    } : one));
    if (!is('shows both of two with one id')) {
      const of = (one: Suggestion) => all.filter((other) => other.id === one.id);
      all = all.filter((one) => (is('takes the last of two with one id') ? of(one).at(-1) : of(one)[0]) === one);
    }
    if (is('offers a suggestion that is off')) all = all.map(({ disabled: _, ...one }) => one);
    if (is('drops the notes')) all = all.map(({ note: _, ...one }) => one);
    if (is('drops the groups')) all = all.map(({ group: _, ...one }) => one);
    if (is('filters the suggestions by the text') && text) {
      all = all.filter((one) => one.label.toLowerCase().includes(text.toLowerCase()));
    }
    if (is('sorts the suggestions')) all = [...all].sort((a, b) => a.label.localeCompare(b.label));
    if (is('makes two groups of a group in two pieces')) return all;
    const names = [...new Set(all.map((one) => one.group ?? `\0${one.id}`))];
    return names.flatMap((name) => all.filter((one) => (one.group ?? `\0${one.id}`) === name));
  };

  const open = () => {
    if (!items().length) return false;
    if (readonly() && !is('keeps the list of a readonly field')) return false;
    if (disabled()) return false;
    if (closed) return false;
    return focused === 'field' || is('opens a list while the focus is elsewhere') || (left && is('stays open after leaving'));
  };
  const first = () => {
    const marks = (has('mark-first') || is('marks the first at once always')) && !is('never marks at once');
    if (!marks) return null;
    const all = items();
    return (is('marks at once one that is off') ? all[0] : all.find((one) => !one.disabled))?.id ?? null;
  };
  const current = () => (open() && marked !== null ? items().find((one) => one.id === marked) : undefined);
  const keepInSight = () => {
    const at = items().findIndex((one) => one.id === marked);
    if (at < 0 || is('leaves the marked one out of sight')) return;
    if (at < top && !is('scrolls to the mark downwards only')) top = at;
    if (at >= top + room) top = at - room + 1;
  };
  const unhide = () => {
    closed = false;
    marked = waiting ? null : first();
    top = 0;
  };
  const hide = () => { closed = true; if (!is('keeps the mark told in a closed list')) marked = null; };

  const valid = () => !(has('required') && !text) && !(attr('type') === 'email' && text !== '' && !text.includes('@'));
  const invalid = () => {
    if (has('error')) return !is('does not call an error wrong');
    if (takenAway !== undefined && is('still calls the field wrong after its error is gone')) return true;
    if (quietlyChecked && is('calls a field wrong after a quiet check') && !valid()) return true;
    if (!has('required') || text) return false;
    if (is('calls a required field wrong at the start')) return true;
    return (left && !is('does not notice that the reader left'))
      || (tried && !is('does not call a refused empty field wrong'));
  };

  const emit = (name: string) => {
    if (name === 'input' && is('sends no input event')) return;
    if (name === 'change' && is('sends no change event')) return;
    events.push(name);
  };
  const changed = () => {
    if (is('sends change at every leaving')) { emit('change'); return; }
    const against = is('compares with the text at the start only') ? start : base;
    if (is('sends change when the text is back') ? events.includes('input') && !events.includes('change')
      : text !== against) { emit('change'); base = text; }
  };

  const textChanged = (erased = false) => {
    if (!(erased && is('does not wait after erasing'))) waiting = true;
    const wasClosed = closed;
    if (!(wasClosed && is('does not open again with typing')) && !(picked.length && is('stays closed after a pick'))) closed = false;
    if (!(is('keeps the mark after typing') || is('picks the old one at Enter while waiting'))) marked = null;
    if (waiting) countDue = true;
    if (is('says the count for each letter')) sayCount();
  };
  const sayCount = () => {
    if (!countDue || is('does not say the count')) return;
    const count = is('counts the first answer') && answers ? firstCount : items().length;
    if (countsSaid && is('says the count only once')) return;
    if (count) { countsSaid += 1; announced.push({ count, politeness: is('says the count assertively') ? 'assertive' : 'polite' }); }
  };
  const pauseNow = () => {
    const status = attr('status');
    if (status !== undefined) {
      const repeat = firstStatus !== undefined && is('says and shows only the first status');
      firstStatus ??= status;
      if ((statusDue || countDue) && !repeat && !is('does not say the status')) announced.push({ words: status, politeness: 'polite' });
      if (is('says the count beside the status')) sayCount();
    } else if (!is('says the count for each letter')) sayCount();
    countDue = false;
    statusDue = false;
  };

  const enterField = (by: 'tab' | 'page' | 'label') => {
    if (disabled()) return;
    if (readonly() && is('takes no focus when readonly')) return;
    focused = 'field';
    cursor = text.length;
    const stays = (by !== 'page' && is('does not open with the focus'))
      || (by === 'page' && is('does not open when the page moves the focus'));
    closed = stays || (left && is('stays closed when the focus comes back'));
    marked = waiting ? null : first();
    top = 0;
  };
  const goAway = () => {
    if (focused !== 'field') { focused = 'after'; return; }
    focused = 'after';
    composing = false;
    left = true;
    if (is('empties a text that is not in the list on leaving') && !given.some((one) => one.label === text)) {
      text = '';
      cursor = 0;
    }
    changed();
    marked = null;
    if (!is('stays open after leaving')) closed = true;
  };

  const choose = (one: Suggestion) => {
    if (one.disabled && !is('picks one that is off')) return;
    const before = text;
    text = is('puts the id into the field') ? one.id : one.label;
    cursor = text.length;
    waiting = false;
    if (!is('stays open after picking')) hide();
    if (is('sends input at a pick')) emit('input');
    if (!is('sends no pick event')) {
      const detail = {
        ...(is('leaves the id out of the pick') ? {} : { id: one.id }),
        ...(is('leaves the label out of the pick') ? {} : { label: one.label }),
        field: is('sends the pick before the text is in the field') ? before : text,
        bubbles: !is('sends a pick that does not bubble'),
        cancelable: is('sends a pick that can be cancelled'),
      };
      const times = is('sends the pick event twice') ? 2 : 1;
      for (let i = 0; i < times; i += 1) { picked.push(detail); emit('suggestion-pick'); }
    }
    if (is('sends change at a pick')) { emit('change'); base = text; }
    if (is('sends no change after picking')) base = text;
  };

  const trySend = () => {
    tried = true;
    if (is('never sends a form with a required field') && has('required')) return;
    if (valid() || is('sends a form though a required field is empty')) formSends += 1;
  };

  const arrow = (to: 1 | -1) => {
    if (composing && !is('moves the mark while composing') && !(to === -1 && is('moves the mark up while composing'))) return;
    if (readonly() && !is('keeps the list of a readonly field')) return;
    if (to === 1 && is('ignores the arrow down')) return;
    if (to === -1 && is('ignores the arrow up')) return;
    if (!open()) {
      if (to === 1 && is('does not open with the arrow down')) return;
      if (to === -1 && is('does not open with the arrow up')) return;
      unhide();
      return;
    }
    if (waiting && !is('marks with an arrow while waiting')) return;
    const all = items().filter((one) => !one.disabled || is('marks a suggestion that is off'));
    if (!all.length) return;
    const step = is('moves the arrow up forwards') ? 1 : to;
    const at = all.findIndex((one) => one.id === marked);
    let next = at < 0 ? (step === 1 || is('starts the arrow up at the first') ? 0 : all.length - 1) : at + step;
    next = is('stops at the ends') ? Math.max(0, Math.min(all.length - 1, next)) : (next + all.length) % all.length;
    if (is('stops before one that is off') && at >= 0) {
      const drawn = items();
      const neighbour = drawn[drawn.findIndex((one) => one.id === marked) + step];
      if (neighbour?.disabled) return;
    }
    marked = all[next].id;
    if (at >= 0 && next !== at + step && is('wraps onto one that is off')) {
      const drawn = items();
      marked = drawn[step === 1 ? 0 : drawn.length - 1].id;
    }
    if (is('moves the focus into the list')) focused = null;
    else keepInSight();
  };

  const enterKey = () => {
    if (composing) {
      composing = false;
      if (is('picks at Enter while composing')) { const one = current(); if (one) choose(one); }
      if (is('sends the form at Enter while composing')) trySend();
      return;
    }
    if (waiting && !is('picks the old one at Enter while waiting')) {
      if (has('mark-first')) {
        if (is('sends the form at Enter while waiting with mark-first')) trySend();
        return;
      }
      if (is('keeps Enter while waiting without mark-first')) return;
    }
    let one = current();
    if (!one && is('picks at Enter in a closed list') && closed) one = items()[0];
    if (!one && is('picks the first at Enter with none marked') && open()) one = items()[0];
    if (one) {
      pickedByEnter = true;
      choose(one);
      if (is('sends the form at a pick by Enter')) trySend();
      return;
    }
    if (is('keeps Enter though none is marked') && open()) return;
    trySend();
  };

  const escapeKey = () => {
    if (composing) { composing = false; return; }
    const search = attr('type') === 'search';
    const wasOpen = open();
    if (wasOpen && !is('ignores Escape')) {
      hide();
      if (is('empties the text at Escape') || (search && is('empties a search field at Escape'))) { text = ''; cursor = 0; }
      if (!is('lets the first Escape reach the page')) return;
    }
    if (is('keeps every Escape from the page')) return;
    escapes += 1;
    if (spec.inside === 'dialog') outerOpen = false;
  };

  const offer = (suggestions: Suggestion[]) => {
    const wasOpen = open();
    const oldPlace = items().findIndex((one) => one.id === marked);
    if (!is('keeps the old suggestions') && !(is('keeps the old list when the suggestions go') && !suggestions.length)) {
      given = suggestions;
    }
    if (new Set(given.map((one) => one.id)).size < given.length && !is('does not warn about two with one id')) warned = true;
    answers += 1;
    if (answers === 1) firstCount = items().length;
    const answered = waiting;
    if (!is('still waits when the same ones are set') && !(!suggestions.length && is('still waits after an empty answer'))) waiting = false;
    if (closed) {
      const reopen = (focused === 'field' && is('opens again when suggestions are set after picking') && picked.length)
        || (focused === 'field' && is('opens again when suggestions are set after a pick by Enter') && pickedByEnter)
        || (focused === 'field' && is('opens again when suggestions are set after Escape') && !picked.length)
        || (focused !== 'field' && is('opens when suggestions are set after leaving'));
      if (reopen) { closed = false; marked = first(); }
      if (reopen && focused !== 'field') reopened = true;
      return;
    }
    if (!wasOpen && is('does not open for suggestions that come')) { closed = true; return; }
    if (waiting) return;
    const all = items();
    if (answered) {
      marked = is('does not mark the first at the answer') ? null : first();
      if (is('keeps the mark after typing')) marked = all.some((one) => one.id === marked) ? marked : first();
      if (!is('stays scrolled after the text changed')) top = 0;
    } else {
      const same = all.find((one) => one.id === marked);
      if (is('loses the mark when suggestions are set anew')) marked = first();
      else if (is('keeps the mark by its place') && oldPlace >= 0) marked = all[oldPlace]?.id ?? first();
      else if (marked !== null && !same && is('keeps the mark of one that is gone')) marked = all[Math.max(0, oldPlace)]?.id ?? null;
      else if (marked !== null && !same && is('marks none when the marked one is gone')) marked = null;
      else if (!same || (same.disabled && !is('keeps the mark of one that turns off'))) marked = first();
      if (is('jumps to the top when set anew')) top = 0;
      if (has('mark-first') && is('marks the first again at every set with mark-first')) marked = first();
      if (has('mark-first') && same?.disabled && is('marks none when the marked one turns off with mark-first')) marked = null;
    }
    if (!wasOpen && marked === null) marked = first();
    if (!wasOpen && !answered && is('marks at once only when the focus comes in')) marked = null;
    top = Math.max(0, Math.min(top, all.length - Math.min(room, all.length)));
    if (!answered && !is('does not bring a moved mark into sight')) keepInSight();
  };
  let reopened = false;

  const changeAttributes = (next: Attributes) => {
    const before = { ...attributes };
    Object.entries(next).forEach(([name, value]) => {
      if (value === null) delete attributes[name];
      else attributes[name] = value;
    });
    if ('label' in next && is('keeps the old label')) attributes.label = before.label;
    if (before.error && !has('error')) takenAway = before.error as string;
    const came = attr('error');
    if (came !== undefined && (came !== before.error || is('says the error again at every change'))
      && focused === 'field' && !is('does not say an error that comes')) {
      announced.push({ words: came, politeness: is('says an error assertively') ? 'assertive' : 'polite' });
    }
    if ('status' in next) statusDue = true;
    if ('label' in next && is('moves the cursor to the end when words change')) cursor = text.length;
    if (disabled() && focused === 'field') focused = null;
  };

  const perform = (step: Step) => {
    switch (step.do) {
      case 'render':
        lastSet = step.suggestions ?? [];
        offer(lastSet);
        answers = 0;
        if (!has('label') && !is('does not warn about a missing label')) warned = true;
        if (has('label') && is('warns about every label')) warned = true;
        break;
      case 'tab':
        if (focused === 'field') break;
        focused = 'before';
        enterField('tab');
        if ((focused as string) !== 'field') focused = 'after';
        break;
      case 'focus': enterField('page'); break;
      case 'pressLabel': if (!is('does nothing when the label is pressed')) enterField('label'); break;
      case 'leave': goAway(); break;
      case 'type':
        for (const letter of step.words!) {
          if (focused !== 'field') break;
          if (readonly() && !is('lets the reader type in a readonly field')) break;
          const most = attr('maxlength');
          if (most !== undefined && text.length >= Number(most) && !is('does not pass unknown attributes on')) break;
          text = text.slice(0, cursor) + letter + text.slice(cursor);
          cursor += 1;
          emit('input');
          textChanged();
        }
        break;
      case 'compose':
        if (focused !== 'field') break;
        composing = true;
        text = text.slice(0, cursor) + step.words + text.slice(cursor);
        cursor += step.words!.length;
        emit('input');
        textChanged();
        break;
      case 'key':
        if (focused !== 'field') break;
        switch (step.key) {
          case 'ArrowDown': arrow(1); break;
          case 'ArrowUp': arrow(-1); break;
          case 'ArrowLeft':
            if (is('takes left and right for the list')) arrow(-1);
            else cursor = Math.max(0, cursor - 1);
            break;
          case 'ArrowRight':
            if (is('takes left and right for the list')) arrow(1);
            else cursor = Math.min(text.length, cursor + 1);
            break;
          case 'Home':
            if (marked !== null && is('takes Home and End for the list while one is marked')) marked = items()[0]?.id ?? null;
            else if (is('takes Home and End for the list')) marked = items()[0]?.id ?? null;
            else cursor = 0;
            break;
          case 'End':
            if (marked !== null && is('takes Home and End for the list while one is marked')) marked = items().at(-1)?.id ?? null;
            else if (is('takes Home and End for the list')) marked = items().at(-1)?.id ?? null;
            else cursor = text.length;
            break;
          case 'Backspace':
            if (readonly() || cursor === 0) break;
            text = text.slice(0, cursor - 1) + text.slice(cursor);
            cursor -= 1;
            emit('input');
            textChanged(true);
            break;
          case 'Enter': enterKey(); break;
          case 'Escape': escapeKey(); break;
          case 'Tab': {
            const one = current();
            if (one && is('picks the marked one at Tab')) choose(one);
            if (!is('keeps the focus at Tab')) goAway();
            break;
          }
          default: throw new Error(`the model does not know the key ${step.key}`);
        }
        break;
      case 'offer': lastSet = step.suggestions!; offer(lastSet); break;
      case 'offerAgain': if (!is('still waits when the very same list is set')) offer(lastSet); break;
      case 'set':
        if (is('does not take a value that the page sets')) break;
        text = step.value!;
        base = text;
        cursor = text.length;
        if (is('sends an event when the page sets a value')) emit('change');
        break;
      case 'change': changeAttributes(step.attributes!); break;
      case 'point': {
        const one = open() ? items().find((item) => item.label === step.on) : undefined;
        if (!one || one.disabled) break;
        if (is('marks what the pointer is over')) marked = one.id;
        if (is('picks what the pointer is over at Enter')) pointed = one;
        break;
      }
      case 'press': {
        const one = open() ? items().find((item) => item.label === step.on) : undefined;
        if (!one || is('does not take a press')) break;
        if (waiting && is('ignores a press while waiting')) break;
        if (is('takes the focus from the field at a press')) focused = null;
        choose(one);
        break;
      }
      case 'swipe': {
        if (!open()) break;
        if (!is('does not scroll by finger')) top = items().findIndex((item) => item.label === step.to);
        if (is('picks at the end of a finger scroll')) choose(items().find((item) => item.label === step.on)!);
        break;
      }
      case 'scroll': if (open()) top = items().findIndex((item) => item.label === step.to); break;
      case 'pause':
        if (!is('does not wait for a pause')) pauseNow();
        break;
      case 'read': readings.push(Object.fromEntries(step.of!.map((name) => [name, observe(name)]))); break;
      default: throw new Error(`the model does not know the step ${step.do}`);
    }
  };
  let pointed: Suggestion | undefined;

  const drawnList = () => {
    if (!open()) return [];
    const out: Record<string, unknown>[] = [];
    let group: { group: string; choices: unknown[] } | undefined;
    for (const one of items()) {
      const shape = {
        label: one.label,
        ...(one.note !== undefined ? { note: one.note } : {}),
        ...(one.disabled ? { off: true } : {}),
      };
      if (one.group === undefined) { out.push(shape); group = undefined; continue; }
      if (group?.group !== one.group) { group = { group: one.group, choices: [] }; out.push(group); }
      group.choices.push(shape);
    }
    return out;
  };

  /** The words around the field: label, help, error and the sign of required. */
  const written = (words: string) => (is('reads the words around the field as markup') ? unmarked(words) : words);
  const around = () => [
    attr('label'),
    has('error') && is('drops the help while an error is shown') ? undefined : attr('help'),
    is('does not show the error') ? undefined : attr('error') ?? (is('leaves the error when it is taken away') ? takenAway : undefined),
  ].filter((words): words is string => words !== undefined).map(written);
  const description = () => [
    is('does not describe the field with the help') ? undefined : attr('help'),
    attr('error') ?? (is('leaves a taken-away error in the description') || is('leaves the error when it is taken away')
      ? takenAway : undefined),
  ].filter(Boolean).join(' ');
  const entries = (name: string, holds: (entry: string) => boolean) => (
    (vector.expect[name] as string[]).filter(holds));
  const longWords = () => [attr('status'), ...(open() ? items().flatMap((one) => [one.label, one.note, one.group]) : [])]
    .filter((words): words is string => words !== undefined && words.length > 40);
  const underList = () => {
    const status = attr('status') ?? (is('leaves a status that is taken away') ? firstStatus : undefined);
    if (status === undefined || focused !== 'field' || is('does not show the status')) return '';
    if (!items().length && is('shows no status without suggestions')) return '';
    if (is('reads the status as markup')) return unmarked(status);
    if (is('says and shows only the first status') && firstStatus !== undefined) return firstStatus;
    return status;
  };
  const inSight = () => (open()
    ? (is('does not scroll inside') ? items() : items().slice(top, top + room)).map((one) => one.label) : []);

  function observe(name: string): unknown {
    switch (name) {
      case 'name': {
        if (is('gives the field no name')) return '';
        if (is('takes the placeholder for the name') && has('placeholder')) return attr('placeholder');
        return written(attr('label') ?? '');
      }
      case 'hint': {
        const words = attr('placeholder');
        if (words === undefined || is('shows no placeholder') || (text && !is('keeps the placeholder over the text'))) return '';
        return is('reads the placeholder as markup') ? unmarked(words) : words;
      }
      case 'reportPasses': return is('says that the reported check always passes') || (valid() && !is('says that the reported check never passes'));
      case 'ownColours': return [
        ...(is('draws the field in a colour of its own') ? ['field'] : []),
        ...(is('draws the help in a colour of its own') ? ['help'] : []),
        ...(is('draws the status in a colour of its own') ? ['status'] : []),
        ...(is('draws the list on a colour of its own') ? ['list'] : []),
        ...(is('draws a colour of its own') ? items().map((one) => one.label) : []),
      ];
      case 'labelSeen':
        if (is('hides every label')) return false;
        return has('label') && (!has('label-hidden') || is('shows a hidden label'));
      case 'warned': return warned;
      case 'focused': return focused;
      case 'text': return entries(name, (entry) => around().includes(entry));
      case 'noText': return entries(name, (entry) => !around().includes(entry));
      case 'seenBelow': return entries(name, (entry) => around().slice(1).includes(entry));
      case 'descriptionHas': return entries(name, (entry) => description().includes(entry));
      case 'notSaid': return entries(name, (entry) => !around().includes(entry) && !description().includes(entry));
      case 'invalid': return invalid();
      case 'requiredTold': return has('required') && !is('does not tell that the field is required');
      case 'requiredSeen': return has('required') && !is('shows no sign of required');
      case 'valid': return is('says that the value is always valid') || valid();
      case 'checkPasses': quietlyChecked = true; return is('says that the check always passes') || valid();
      case 'inputType': {
        const given_ = attr('type') ?? 'text';
        if (is('takes every type for text')) return 'text';
        if (is('keeps no type but search and email')) return ['search', 'email'].includes(given_) ? given_ : 'text';
        if (is('keeps an unknown type')) return given_;
        return ['text', 'search', 'email', 'url', 'tel', 'password'].includes(given_) ? given_ : 'text';
      }
      case 'value': return is('reads value as nothing') ? '' : (is('drops a text that is not in the list')
        && !given.some((one) => one.label === text) ? '' : text);
      case 'inField': return text;
      case 'cursor': return cursor;
      case 'sent': {
        if (disabled() && !is('sends a disabled field')) return {};
        if (readonly() && is('sends nothing for a readonly field')) return {};
        const value = is('drops a text that is not in the list') && !given.some((one) => one.label === text) ? '' : text;
        return { [is('sends the value under another name') ? 'value' : attr('name')!]: value };
      }
      case 'memory': {
        if (is('leaves the platform memory on')) return 'on';
        if (is('keeps the memory off when the page names something') || is('does not pass unknown attributes on')) return 'off';
        return attr('autocomplete') ?? 'off';
      }
      case 'events': return [...events];
      case 'picked': return [...picked];
      case 'formSends': return formSends;
      case 'escapes': return escapes;
      case 'outerOpen': return outerOpen;
      case 'shown': return outerOpen && (open() || reopened || (is('shows an empty box') && focused === 'field' && !items().length)
        || (is('shows an empty box after typing') && focused === 'field' && !items().length && events.includes('input')));
      case 'expanded': {
        if (!outerOpen) return false; // a closed dialog hides the list too
        if (is('does not tell that the list is open')) return false;
        if (is('tells a list open that is closed') && closed) return true;
        if (is('says an empty list is open') && focused === 'field' && !items().length && !has('status')) return true;
        if (is('says the list is open for a status alone') && has('status') && !items().length) return true;
        if (is('says nothing about its list being closed') && !(open() || reopened)) return 'not told';
        return open() || reopened;
      }
      case 'hasList': return !is('does not tell that there is a list');
      case 'list': return drawnList();
      case 'marked': {
        const one = is('keeps the mark told in a closed list') ? items().find((item) => item.id === marked) : current();
        return one && !is('does not tell which is marked') ? [one.label] : [];
      }
      case 'seenMarked': {
        const one = current();
        return one && !is('draws no mark') ? [one.label] : [];
      }
      case 'markedHas': {
        const one = current();
        const said = one && !is('does not tell which is marked') ? [
          one.label,
          is('leaves the note out of the marked one') ? undefined : one.note,
          is('leaves the group out of the marked one') ? undefined : one.group,
        ] : [];
        return entries(name, (entry) => said.includes(entry));
      }
      case 'announced': return [...announced];
      case 'underList': return underList();
      case 'inSight': return inSight();
      case 'markedInSight': return current() !== undefined && inSight().includes(current()!.label);
      case 'scrollsInside': return open() && items().length > room && !is('does not scroll inside');
      case 'inWindow':
        if (is('leaves the window') || (is('does not scroll inside') && items().length > room)) return false;
        return !(spec.keyboard === 'up' && is('lies under the keyboard'));
      case 'pageMoved': return is('pushes the page down') && open();
      case 'moreThanColour': return current() !== undefined && !is('tells the mark by colour alone') && !is('draws no mark');
      case 'cutOff': return is('cuts a long word off') ? longWords() : [];
      case 'sideways': return longWords().length > 0 && is('lets a long word push the page sideways');
      case 'smallTargets':
        if (is('draws a small input')) return ['field'];
        return is('draws suggestions too small to press') && open() ? items().map((one) => one.label) : [];
      case 'faint':
        if (is('draws faint words')) return ['Capital of France'];
        return spec.look === 'dark' && is('draws faint words on a dark page') ? ['Capital of France'] : [];
      case 'readings': return [...readings];
      default: throw new Error(`the model does not know the key ${name}`);
    }
  }

  steps.forEach((step) => {
    perform(step);
    if (pointed && step.do === 'key' && step.key === 'Enter') choose(pointed);
  });
  return Object.fromEntries(vector.observeVia.map((name) => [name, observe(name)]));
}
