/**
 * A logic model of the radio group. It draws nothing: it works out, from the steps of a case, what a driver would read
 * from a part that keeps the rules, or from one with a single fault. Every case takes the one path below, and every
 * fault is at work in every case.
 */
import type { ConformanceVector } from '../schema.js';

export const samples = [
  // RG-1: the field
  'does not tell the choices as a group', 'gives the group no name', 'hides every label', 'shows a hidden label',
  'names each choice after the group', 'does not warn about a missing label', 'warns about a hidden label',
  'does nothing when the label is pressed', 'chooses when the label is pressed', 'drops the help while an error is shown',
  'does not show the help under the choices', 'does not describe the group with the error', 'does not call an error wrong',
  'tells wrong and required on each choice', 'says a new error at once and again at every change',
  'does not say an error that comes', 'leaves the error when it is taken away', 'leaves a taken-away error in the description',
  'still calls a group wrong after its error is gone', 'does not tell that the group is required',
  'shows no sign of required', 'calls a required group wrong at the start', 'does not call an empty required group wrong',
  'does not notice that the reader left', 'does not notice that the reader tried to send', 'stays wrong after a choice',
  'says missing in English on every page', 'says nothing of a missing choice', 'leaves disabled choices usable',
  'sends the choice of a disabled group', 'forgets the choice when disabled',
  'does not warn about readonly', 'lets readonly stop a choice', 'sends the value under another name',
  'sends the choice twice',
  'sends nothing for a choice', 'sends an empty text when nothing is on', 'moves the focus when words change',
  'loses the choice when words change', 'keeps the old label of the group', 'focuses the first choice always',
  'focuses the first choice though it is off', 'says an invalid group is valid', 'says that the check passes',
  'says a group with a choice is invalid', 'says that the check fails with a choice', 'keeps passing the check after a reset',
  'sends the form though a required group is empty', 'never sends a form with a required group',
  'fails the check of a group that is not required',
  // RG-2: the choices
  'drops the groups', 'makes two groups of a group in two pieces', 'does not take the options property',
  'does not take the options of the page', 'lets the own options win over the property',
  'mixes the own options and the property', 'leaves the own options in sight', 'moves the own options away',
  'shows the own options until the script runs', 'does not follow added options', 'does not follow removed options',
  'does not follow reworded options', 'drops the help of an own option', 'drops the help of a choice of the property',
  'does not tell the help', 'puts the help into the name', 'reads a label as markup', 'reads a help as markup',
  'does not warn about two choices with one value', 'takes the last of two choices with one value',
  'offers a choice that is off',
  // RG-3: the start
  'takes the first choice at the start', 'takes the first choice when choices come', 'does not take the value attribute',
  'does not take the selected option', 'takes the first option marked selected',
  'puts the option marked selected over the value attribute', 'takes an empty value attribute for none',
  'does not warn about a start value that no choice has', 'does not go back at a reset', 'resets to nothing always',
  'resets past the selected option', 'sends events at a reset',
  // RG-4: values that are not there
  'does not take a value that the page sets', 'sends events when the page sets a value', 'warns about every value the page sets',
  'keeps the old choice for a value that is not there', 'does not warn about a value that is not there',
  'warns before the turn has ended', 'warns while there are no choices', 'forgets the value that waits for its choice',
  'sends events when a waiting choice arrives', 'brings back the waiting value after the reader has chosen',
  'brings back the waiting value after the page has set another', 'keeps the old words of a choice',
  'loses the choice when choices are set anew', 'keeps a choice that is gone', 'takes the first choice when the chosen one goes',
  'sends events when choices are set anew', 'loses the focus when choices are set anew', 'builds every choice anew',
  'writes the choices anew by their place',
  // RG-5: keys
  'makes each choice a stop for Tab', 'enters at the first choice with Tab', 'enters at the last choice with Shift and Tab',
  'skips the group with Tab', 'chooses when Tab enters', 'keeps the focus in the group at Tab',
  'leaves forward at Shift and Tab', 'ignores the arrow down', 'ignores the arrow right', 'ignores the arrow up',
  'ignores the arrow left', 'moves with the arrows without choosing', 'stops at the ends', 'goes onto a choice that is off',
  'stops before a choice that is off', 'starts the arrows from no choice', 'ignores Space', 'takes a choice back with Space',
  // RG-6: events
  'sends no input event', 'sends no change event', 'sends change twice', 'sends events for the choice that is on',
  'takes the choice back at a second press',
  // RG-7: look and two groups
  'puts the choices side by side', 'takes no press beside the words', 'takes no press on the help',
  'takes a press on a row that is off', 'draws only a small dot to press', 'tells the chosen one by colour alone',
  'draws no mark on the chosen one', 'shares the choice of two groups outside a form',
  'shares the choice of two groups in two forms', 'shares the choice of groups with two names',
  'does not warn about one name twice in a form', 'warns about one name twice outside a form',
  'lets the arrows cross into the next group', 'makes one stop of two groups', 'lets a long word push the page sideways',
  'lets a long word leave its place', 'cuts a long word off',
  // changes and starts of other kinds
  'does not follow content written anew', 'loses its choices when the content is written anew',
  'leaves the content written anew in sight', 'keeps the start it took before all settings were given',
  'shows the first choice until the turn after a reset', 'forgets at the next change what the browser put back',
  'takes what the browser puts back as set by the page', 'loses at the next change what the page set through the form',
  'draws a hidden option', 'does not start at a hidden option',
  // Enter, read-only, a check by the page and the page's own listener
  'does nothing at Enter', 'chooses the focused choice at Enter', 'sends at Enter though a required group is empty',
  'lets readonly drop the requirement', 'has no Tab stop when a hidden option is the start',
  'takes a check by the page for a try to send', 'keeps the choice of the reader over what the page set at input',
  'puts the choice of the reader back at the next change of a setting',
  // Text, what is taken away or comes again, and what is followed after a change
  'reads the label of the group as markup', 'reads the help of the group as markup', 'reads the error as markup',
  'reads the words of a group of choices as markup', 'says an error only the first time it comes',
  'keeps requiring after required is taken away', 'stays disabled after the page allows again',
  'says that the reported check passes', 'says that the reported check fails with a choice',
  'draws a hidden option that is not the start', 'does not follow a changed own option',
  'brings back the start after the reader has chosen', 'keeps the old stop when the page sets a value',
  'lets a long help of the group push the page sideways', 'cuts a long error off',
] as const;
export type Sample = (typeof samples)[number];

type Attributes = Record<string, string | boolean | null>;
type Choice = {
  value: string; label: string; help?: string; group?: string; disabled?: boolean; selected?: boolean; hidden?: boolean;
};
type Drawn = Choice & { off?: boolean; element: number };
type Page = { attributes: Attributes; own?: Choice[]; options?: Choice[] };
type Spec = Page & {
  lang?: string; room?: 'narrow'; script?: 'not run'; forms?: 'none' | 'two'; second?: Page; optionsFirst?: boolean;
  setsBack?: string;
};
type Step = {
  do: string; attributes?: Attributes; of?: string[]; words?: string; at?: 'help' | 'beside'; value?: string;
  options?: Choice[]; steps?: Step[]; choice?: Choice; choices?: Choice[]; to?: string; key?: string;
};
type Intent = { from: 'start' | 'reader' } | { from: 'page'; value: string };
type Group = {
  attributes: Attributes; own: Choice[]; followed: Choice[]; property?: Choice[]; scripted: boolean; drawn: Drawn[];
  on: string | null; intent: Intent; waiting?: string; left: boolean; tried: boolean; missingShown: boolean;
  /* What the page or the browser did that a faulty part gets wrong later. */
  gone?: boolean; unhidden?: boolean; restored?: boolean; throughForm?: boolean; pendingReset?: boolean;
  startTouched?: boolean; hadChoices?: boolean;
  wasRequired?: boolean; wasDisabled?: boolean; wantedStart?: string; oldStop?: string | null;
};
/** Where the focus is: before the groups, after them, nowhere, or on the choice of a group. */
type Focus = 'before' | 'after' | null | { group: number; value: string };

const unmarked = (text: string) => text.split('<').map((piece, i) => (i ? piece.slice(piece.indexOf('>') + 1) : piece)).join('');

export function runVector(vector: ConformanceVector, fault?: Sample): Record<string, unknown> {
  const is = (sample: Sample) => fault === sample;
  const steps = vector.steps as unknown as Step[];
  const spec = steps[0] as unknown as Spec;
  const lang = spec.lang ?? 'en';
  let elements = 0;
  let focused: Focus = 'before';
  /** The part itself dropped the focus. What it says on its own is heard all the same: a live region speaks wherever the focus is. */
  let dropped = false;
  let warned = false;
  let submits: boolean | null = null;
  const formChecks: boolean[] = [];
  /** The last choice of the reader that the page's listener set back. */
  let readerPick: string | null = null;
  let everChosen = false;
  const events: string[] = [];
  const announced: { words: string; politeness: string }[] = [];
  const readings: Record<string, unknown>[] = [];
  let marked = new Map<string, number>();

  const makeGroup = (page: Page): Group => ({
    attributes: { ...page.attributes }, own: [...(page.own ?? [])], followed: [...(page.own ?? [])],
    property: page.options, scripted: spec.script !== 'not run', drawn: [], on: null, intent: { from: 'start' },
    left: false, tried: false, missingShown: false,
  });
  const groups = [makeGroup(spec), ...(spec.second ? [makeGroup(spec.second)] : [])];

  const attr = (g: Group, name: string) => {
    const got = g.attributes[name];
    return typeof got === 'string' ? got : undefined;
  };
  const has = (g: Group, name: string) => g.attributes[name] !== undefined && g.attributes[name] !== null;
  const disabled = (g: Group) => has(g, 'disabled')
    || Boolean(g.wasDisabled && is('stays disabled after the page allows again'));
  const asked = (g: Group) => has(g, 'required')
    || Boolean(g.wasRequired && is('keeps requiring after required is taken away'));
  const saidErrors = new Set<string>();

  const send = (name: 'input' | 'change') => {
    if (name === 'input' && is('sends no input event')) return;
    if (name === 'change' && is('sends no change event')) return;
    events.push(name);
    if (name === 'change' && is('sends change twice')) events.push(name);
    if (name === 'input') listener();
  };
  /** The page's own `input` listener, where it has one: it sets the value back. */
  const listener = () => {
    const back = spec.setsBack;
    if (back === undefined || groups[0].on === back) return;
    if (is('keeps the choice of the reader over what the page set at input')) return;
    readerPick = groups[0].on;
    perform({ do: 'set', value: back });
  };
  const sendBoth = () => { send('input'); send('change'); };

  const choices = (g: Group): Choice[] => {
    if (!g.scripted || g.gone) return [];
    const own = is('does not take the options of the page') ? [] : g.followed;
    const given = is('does not take the options property') ? undefined : g.property;
    if (!given) return own;
    if (is('mixes the own options and the property')) return [...own, ...given];
    return is('lets the own options win over the property') && own.length ? own : given;
  };
  const draw = (g: Group) => {
    const before = g.drawn;
    g.drawn = choices(g).filter((c) => !(c.hidden && is('does not start at a hidden option')))
      .map((c) => (c.hidden && !c.selected && is('draws a hidden option that is not the start')
        ? { ...c, hidden: false } : c)).map((choice, place) => {
      const same = before.find((d) => d.value === choice.value && d.label === choice.label);
      const sameValue = before.find((d) => d.value === choice.value);
      const old = is('builds every choice anew') ? undefined
        : is('writes the choices anew by their place') ? before[place] : same ?? sameValue;
      let label = is('keeps the old words of a choice') && sameValue ? sameValue.label : choice.label;
      let help = choice.help;
      if (is('drops the help of an own option') && !g.property) help = undefined;
      if (is('drops the help of a choice of the property') && g.property) help = undefined;
      if (is('reads a label as markup')) label = unmarked(label);
      if (is('reads a help as markup') && help !== undefined) help = unmarked(help);
      const off = Boolean(choice.disabled) && !is('offers a choice that is off');
      return { ...choice, label, help, off, element: old?.element ?? ++elements };
    });
  };
  const find = (g: Group, value: string) => {
    const all = g.drawn.filter((d) => d.value === value);
    return is('takes the last of two choices with one value') ? all[all.length - 1] : all[0];
  };
  /** The choices that are drawn: a hidden one is none of them. */
  const visible = (g: Group) => g.drawn.filter((d) => !d.hidden || is('draws a hidden option'));
  const startValue = (g: Group): string | null => {
    const picked = is('does not take the selected option') ? [] : g.drawn.filter((d) => d.selected);
    const selected = is('takes the first option marked selected') ? picked[0] : picked[picked.length - 1];
    const none = is('takes an empty value attribute for none') && attr(g, 'value') === '';
    const attribute = none || is('does not take the value attribute') ? undefined : attr(g, 'value');
    if (attribute !== undefined && !(selected && is('puts the option marked selected over the value attribute'))) {
      return attribute;
    }
    if (selected) return selected.value;
    return is('takes the first choice at the start') ? g.drawn[0]?.value ?? null : null;
  };

  /** Which choice is on once the choices are drawn; `anew`: they were there before and have been set again. */
  const settle = (g: Group, anew: boolean) => {
    const was = g.on;
    const bringBack = (is('brings back the waiting value after the reader has chosen') && g.intent.from === 'reader')
      || (is('brings back the waiting value after the page has set another') && g.intent.from === 'page');
    if (bringBack && g.waiting !== undefined && find(g, g.waiting)) { g.on = g.waiting; return; }
    if (g.intent.from === 'reader' && is('brings back the start after the reader has chosen')
      && g.wantedStart !== undefined && find(g, g.wantedStart)) { g.on = g.wantedStart; return; }
    if (!g.drawn.length) {
      if (g.intent.from === 'page' && is('forgets the value that waits for its choice')) g.intent = { from: 'start' };
      g.on = is('keeps a choice that is gone') ? g.on : null;
      return;
    }
    if (anew && was !== null && is('loses the choice when choices are set anew')) { g.on = null; g.intent = { from: 'start' }; return; }
    if (g.intent.from === 'reader') {
      if (was !== null && find(g, was)) return;
      if (is('keeps a choice that is gone')) return;
      if (is('takes the first choice when the chosen one goes')) { g.on = g.drawn[0].value; return; }
      g.intent = { from: 'start' };
    }
    if (g.intent.from === 'page') {
      const wanted = g.intent.value;
      if (find(g, wanted)) {
        if (was !== wanted && is('sends events when a waiting choice arrives')) sendBoth();
        g.on = wanted;
        return;
      }
      g.waiting = wanted;
      if (is('keeps a choice that is gone') && was !== null) return;
      if (is('takes the first choice when the chosen one goes') && was !== null) { g.on = g.drawn[0].value; return; }
      g.on = is('keeps the old choice for a value that is not there') ? was : null;
      if (is('forgets the value that waits for its choice')) g.intent = { from: 'start' };
      return;
    }
    const start = startValue(g);
    if (start !== null && find(g, start)) { g.on = start; return; }
    if (start !== null) { g.waiting = start; g.wantedStart = start; }
    g.on = null;
    if (anew && is('takes the first choice when choices come')) g.on = g.drawn[0].value;
    if (start !== null && is('keeps the old choice for a value that is not there')) g.on = was;
  };

  /** What a part does at the end of a turn: it warns about a wanted value that no choice has. */
  const endTurn = () => {
    groups.forEach((g) => {
      /* The settings of the start that came in one turn with the first choices count as if they came before them. */
      if (g.startTouched && !g.hadChoices && g.intent.from === 'start'
        && !is('keeps the start it took before all settings were given')) settle(g, false);
      if (g.pendingReset) { g.pendingReset = false; settle(g, false); }
      g.startTouched = false;
      g.hadChoices = g.drawn.length > 0;
      const twice = new Set(g.drawn.map((d) => d.value)).size < g.drawn.length;
      if (twice && !is('does not warn about two choices with one value')) warned = true;
      const wanted = g.intent.from === 'page' ? g.intent.value : g.intent.from === 'start' ? attr(g, 'value') : undefined;
      if (wanted === undefined) return;
      if (!g.drawn.length) {
        if (g.scripted && is('warns while there are no choices')) warned = true;
        return;
      }
      if (find(g, wanted)) return;
      const atStart = g.intent.from === 'start';
      if (is('does not warn about a value that is not there')) return;
      if (atStart && is('does not warn about a start value that no choice has')) return;
      warned = true;
    });
  };

  /** The choice that Tab reaches: the one that is on, else the first that isn't off. */
  const stop = (g: Group): string | null => {
    if (disabled(g) && !is('leaves disabled choices usable')) return null;
    if (g.on !== null && find(g, g.on)?.hidden && is('has no Tab stop when a hidden option is the start')) return null;
    const on = g.oldStop !== undefined && is('keeps the old stop when the page sets a value') ? g.oldStop : g.on;
    if (on !== null && !is('enters at the first choice with Tab') && visible(g).some((d) => d.value === on)) return on;
    const usable = visible(g).filter((d) => !d.off || is('focuses the first choice though it is off'));
    return usable[0]?.value ?? null;
  };
  const at = (group: number, value: string): Focus => ({ group, value });
  const focusStop = (group: number) => {
    const g = groups[group];
    const value = is('focuses the first choice always') ? visible(g)[0]?.value ?? null
      : is('focuses the first choice though it is off') && g.on === null ? visible(g)[0]?.value ?? null : stop(g);
    if (value !== null) focused = at(group, value);
  };

  /** The focus moves; a group that it leaves notes that the reader has left it. */
  const moveTo = (next: Focus) => {
    const was = focused && typeof focused === 'object' ? focused.group : undefined;
    const now = next && typeof next === 'object' ? next.group : undefined;
    if (was !== undefined && was !== now && !is('does not notice that the reader left')) groups[was].left = true;
    focused = next;
  };

  const tabStops = (): Focus[] => {
    const list: Focus[] = [];
    groups.forEach((g, i) => {
      if (is('makes each choice a stop for Tab')) {
        if (!disabled(g)) visible(g).filter((d) => !d.off).forEach((d) => list.push(at(i, d.value)));
        return;
      }
      if (i > 0 && is('makes one stop of two groups')) return;
      const value = stop(g);
      if (value !== null && !is('skips the group with Tab')) list.push(at(i, value));
    });
    return list;
  };
  const same = (a: Focus, b: Focus) => JSON.stringify(a) === JSON.stringify(b);
  const tabFrom = (back: boolean) => {
    const inside = focused !== null && typeof focused === 'object';
    if (inside && is('keeps the focus in the group at Tab')) return;
    let list = tabStops();
    if (back && is('enters at the last choice with Shift and Tab')) {
      list = list.map((stopped) => {
        const g = groups[(stopped as { group: number }).group];
        const usable = visible(g).filter((d) => !d.off);
        return at((stopped as { group: number }).group, usable[usable.length - 1].value);
      });
    }
    if (inside && back && is('leaves forward at Shift and Tab')) { moveTo('after'); return; }
    const here = focused as Focus;
    let next: Focus;
    if (here === 'before') next = list[0] ?? 'after';
    else if (here === 'after') next = list[list.length - 1] ?? 'before';
    else {
      const index = list.findIndex((one) => same(one, here));
      next = list[index + (back ? -1 : 1)] ?? (back ? 'before' : 'after');
    }
    moveTo(next);
    if (next && typeof next === 'object' && is('chooses when Tab enters')) readerChoose(next.group, next.value);
  };

  /** Two groups of one name share their choice where the platform, or a fault, makes them. */
  const shares = (a: Group, b: Group) => {
    const oneName = attr(a, 'name') === attr(b, 'name');
    if (!oneName) return is('shares the choice of groups with two names');
    if (spec.forms === 'none') return is('shares the choice of two groups outside a form');
    if (spec.forms === 'two') return is('shares the choice of two groups in two forms');
    return true;
  };
  const unshare = (group: number) => {
    if (groups[group].on === null) return;
    groups.forEach((other, i) => { if (i !== group && shares(groups[group], other)) other.on = null; });
  };

  function readerChoose(group: number, value: string) {
    const g = groups[group];
    if (disabled(g) && !is('leaves disabled choices usable')) return;
    if (has(g, 'readonly') && is('lets readonly stop a choice')) return;
    if (g.on === value) {
      if (is('takes the choice back at a second press')) { g.on = null; sendBoth(); return; }
      if (is('sends events for the choice that is on')) sendBoth();
      return;
    }
    g.on = value;
    everChosen = true;
    g.intent = { from: 'reader' };
    unshare(group);
    sendBoth();
  }

  const arrow = (name: string) => {
    if (!focused || typeof focused !== 'object') return;
    const { group, value } = focused;
    const g = groups[group];
    const ignored: Record<string, Sample> = {
      ArrowDown: 'ignores the arrow down', ArrowRight: 'ignores the arrow right', ArrowUp: 'ignores the arrow up',
      ArrowLeft: 'ignores the arrow left',
    };
    if (is(ignored[name])) return;
    const by = name === 'ArrowDown' || name === 'ArrowRight' ? 1 : -1;
    const list: { group: number; value: string; off?: boolean }[] = [];
    groups.forEach((one, i) => {
      if (i === group || is('lets the arrows cross into the next group')) {
        visible(one).forEach((d) => list.push({ group: i, value: d.value, off: d.off }));
      }
    });
    let index = list.findIndex((one) => one.group === group && one.value === value);
    if (g.on === null && is('starts the arrows from no choice')) index = by > 0 ? -1 : list.length;
    let next = index;
    for (let tried = 0; tried < list.length; tried += 1) {
      next += by;
      if (next < 0 || next >= list.length) {
        if (is('stops at the ends')) return;
        next = (next + list.length) % list.length;
      }
      if (!list[next].off || is('goes onto a choice that is off')) break;
      if (is('stops before a choice that is off')) return;
    }
    const to = list[next];
    moveTo(at(to.group, to.value));
    if (to.off) return;
    if (!is('moves with the arrows without choosing')) readerChoose(to.group, to.value);
  };

  const required = (g: Group) => asked(g) && !(has(g, 'readonly') && is('lets readonly drop the requirement'));
  const missing = (g: Group) => required(g) && g.on === null && !(disabled(g))
    && !is('does not call an empty required group wrong')
    && (g.left || g.tried || is('calls a required group wrong at the start'));
  /** Whether the platform's own check of the group passes. */
  const passes = (g: Group) => {
    if (has(g, 'required') && is('keeps passing the check after a reset') && everChosen) return true;
    if (!required(g)) return !is('fails the check of a group that is not required');
    return g.on !== null || disabled(g);
  };
  const missingWords = (g: Group) => {
    if (is('says nothing of a missing choice')) return undefined;
    if (!(missing(g) || (is('stays wrong after a choice') && g.missingShown))) return undefined;
    return lang === 'de' && !is('says missing in English on every page') ? 'Bitte wählen' : 'Choose one';
  };

  let takenAway: string | undefined;
  /** A given text as the part draws it: as words, unless a fault reads it as markup. */
  const drawnText = (text: string | undefined, fault: Sample) => (text !== undefined && is(fault) ? unmarked(text) : text);
  const labelText = (g: Group) => drawnText(attr(g, 'label'), 'reads the label of the group as markup');
  const errorText = (g: Group) => drawnText(attr(g, 'error'), 'reads the error as markup');
  const groupName = (g: Group) => (is('gives the group no name') ? '' : labelText(g) ?? '');
  const seenError = (g: Group) => errorText(g) ?? (is('leaves the error when it is taken away') ? takenAway : undefined);
  const describedError = (g: Group) => errorText(g)
    ?? (is('leaves a taken-away error in the description') || is('leaves the error when it is taken away') ? takenAway : undefined);
  const seenHelp = (g: Group) => (attr(g, 'error') && is('drops the help while an error is shown')
    ? undefined : drawnText(attr(g, 'help'), 'reads the help of the group as markup'));
  const present = (list: (string | undefined)[]) => list.filter((one): one is string => Boolean(one));
  const seenLabel = (g: Group) => {
    if (is('hides every label')) return undefined;
    if (has(g, 'label-hidden') && !is('shows a hidden label')) return undefined;
    return labelText(g);
  };
  const around = (g: Group) => present([seenLabel(g), seenHelp(g), seenError(g), missingWords(g)]);
  const below = (g: Group) => present([
    is('does not show the help under the choices') ? undefined : seenHelp(g), seenError(g), missingWords(g),
  ]);
  const description = (g: Group) => present([
    seenHelp(g), is('does not describe the group with the error') ? undefined : describedError(g), missingWords(g),
  ]).join(' ');
  const invalid = (g: Group) => {
    if (is('does not call an error wrong') && attr(g, 'error')) return false;
    if (is('still calls a group wrong after its error is gone') && takenAway) return true;
    return Boolean(attr(g, 'error')) || missing(g) || (is('stays wrong after a choice') && g.missingShown);
  };

  const onDrawn = (g: Group) => {
    const found = g.on === null ? undefined : find(g, g.on);
    return found && visible(g).includes(found) ? found : undefined;
  };
  const told = () => present(groups.map((g) => onDrawn(g)?.label));
  const seen = () => (is('draws no mark on the chosen one') ? [] : told());
  const helps = (g: Group, when: boolean) => Object.fromEntries(
    visible(g).filter((d) => when && d.help !== undefined).map((d) => [d.label, d.help]),
  );
  /** What one form would send with these groups in it: each name with all its values, in order. */
  const entriesOf = (inForm: Group[]) => {
    const all = new Map<string, string[]>();
    inForm.forEach((g) => {
      const name = attr(g, 'name');
      if (!name || (disabled(g) && !is('sends the choice of a disabled group'))) return;
      const key = is('sends the value under another name') ? 'value' : name;
      const add = (...values: string[]) => all.set(key, [...(all.get(key) ?? []), ...values]);
      if (g.on !== null && !is('sends nothing for a choice')) add(...(is('sends the choice twice') ? [g.on, g.on] : [g.on]));
      else if (g.on === null && is('sends an empty text when nothing is on')) add('');
    });
    return Object.fromEntries([...all].map(([key, values]) => [key, values.length === 1 ? values[0]! : values]));
  };
  /** Two forms are two sendings, so what they would send stands apart, one entry for each form. */
  const sent = () => {
    if (spec.forms === 'none') return {};
    return spec.forms === 'two' ? groups.map((g) => entriesOf([g])) : entriesOf(groups);
  };
  const list = (g: Group) => {
    const out: ({ label: string; value: string; off?: true } | { group: string; choices: unknown[] })[] = [];
    let last: { group: string; choices: unknown[] } | undefined;
    visible(g).forEach((d) => {
      const entry = { label: d.label, value: d.value, ...(d.off ? { off: true as const } : {}) };
      if (!d.group || is('drops the groups')) { out.push(entry); last = undefined; return; }
      const found = is('makes two groups of a group in two pieces') ? (last?.group === d.group ? last : undefined)
        : (out.find((one) => 'group' in one && one.group === d.group) as typeof last);
      if (found) { found.choices.push(entry); last = found; return; }
      last = { group: d.group, choices: [entry] };
      out.push(last);
      if (is('reads the words of a group of choices as markup')) last.group = unmarked(d.group);
    });
    return out;
  };

  const labels = () => groups.flatMap((g) => visible(g).map((d) => d.label));
  const longOf = (words: string) => spec.room === 'narrow' && words.split(' ').some((word) => word.length > 40);
  const longWords = () => groups.flatMap((g) => [
    ...present([seenLabel(g), seenHelp(g), seenError(g)]), ...g.drawn.flatMap((d) => present([d.label, d.help])),
  ]).filter(longOf);
  const longAround = () => groups.flatMap((g) => present([seenHelp(g)])).filter(longOf);
  const longError = () => groups.flatMap((g) => present([seenError(g)])).filter(longOf);

  const observe = (key: string): unknown => {
    const g = groups[0];
    const wanted = (vector.expect as Record<string, unknown>)[key];
    const entries = (test: (entry: string) => boolean) => (wanted as string[]).filter(test);
    switch (key) {
      case 'sent': return sent();
      case 'name': return groupName(g);
      case 'labelSeen': return Boolean(seenLabel(g));
      case 'groupTold': return !is('does not tell the choices as a group');
      case 'choiceNames': return visible(g).map((d) => [
        is('names each choice after the group') ? attr(g, 'label') : undefined, d.label,
        is('puts the help into the name') ? d.help : undefined,
      ].filter(Boolean).join(' '));
      case 'toldOnChoices': return is('tells wrong and required on each choice') && (invalid(g) || has(g, 'required'))
        ? labels() : [];
      case 'focused': {
        if (focused === null || typeof focused !== 'object') return focused;
        const { group, value } = focused;
        return find(groups[group], value)?.label ?? null;
      }
      case 'warned': return warned;
      case 'text': return entries((entry) => around(g).includes(entry));
      case 'noText': return entries((entry) => !around(g).includes(entry));
      case 'seenBelow': return entries((entry) => below(g).includes(entry));
      case 'descriptionHas': return entries((entry) => description(g).includes(entry));
      case 'notSaid': return entries((entry) => ![...around(g), groupName(g), description(g)].some((said) => said.includes(entry)));
      case 'invalid': return invalid(g);
      case 'announced': return [...announced];
      case 'requiredTold': return asked(g) && !is('does not tell that the group is required');
      case 'requiredSeen': return asked(g) && !is('shows no sign of required');
      case 'reportPasses':
        if (!passes(g)) return is('says that the reported check passes');
        return !(g.on !== null && is('says that the reported check fails with a choice'));
      case 'value': return g.on;
      case 'valid':
        if (!passes(g)) return is('says an invalid group is valid');
        return !(g.on !== null && is('says a group with a choice is invalid'));
      case 'checkPasses':
        if (!passes(g)) return is('says that the check passes');
        return !(g.on !== null && is('says that the check fails with a choice'));
      case 'submits': return submits;
      case 'formChecks': return [...formChecks];
      case 'values': return groups.map((one) => one.on);
      case 'events': return [...events];
      case 'on': return told();
      case 'seenOn': return seen();
      case 'list': return list(g);
      case 'stray': return !is('leaves the own options in sight') && !g.gone && !g.unhidden
        && !(is('shows the own options until the script runs') && !g.scripted)
        ? [] : g.own.map((c) => c.label);
      case 'ownKept': return is('moves the own options away') ? [] : g.own.map((c) => c.label);
      case 'stillThere': return entries((entry) => g.drawn.some((d) => d.label === entry && marked.get(d.value) === d.element));
      case 'helpUnder': return helps(g, true);
      case 'helpTold': return helps(g, !is('does not tell the help'));
      case 'stacked': return !is('puts the choices side by side');
      case 'moreThanColour': return !is('tells the chosen one by colour alone') && seen().length > 0;
      case 'sideways': return (longWords().length > 0 && is('lets a long word push the page sideways'))
        || (longAround().length > 0 && is('lets a long help of the group push the page sideways'));
      case 'inPlace': return !(longWords().length > 0 && is('lets a long word leave its place'));
      case 'cutOff': return is('cuts a long word off') ? longWords() : is('cuts a long error off') ? longError() : [];
      case 'smallTargets': return is('draws only a small dot to press') ? labels() : [];
      case 'readings': return [...readings];
      default: throw new Error(`the model does not know the key ${key}`);
    }
  };

  const choose = (words: string, where?: 'help' | 'beside') => {
    const group = groups.findIndex((g) => visible(g).some((d) => d.label === words));
    if (group < 0) return;
    const choice = visible(groups[group]).find((d) => d.label === words)!;
    if (where === 'beside' && is('takes no press beside the words')) return;
    if (where === 'help' && is('takes no press on the help')) return;
    if (choice.off && !(where === 'beside' && is('takes a press on a row that is off'))) return;
    if (disabled(groups[group]) && !is('leaves disabled choices usable')) return;
    moveTo(at(group, choice.value));
    readerChoose(group, choice.value);
  };

  /** The reader tries to send the form. */
  const trySend = () => {
    groups.forEach((one) => { if (!is('does not notice that the reader tried to send')) one.tried = true; });
    submits = groups.every(passes) || is('sends the form though a required group is empty');
    if (is('never sends a form with a required group') && groups.some((one) => has(one, 'required'))) submits = false;
  };

  const pressEnter = () => {
    if (!focused || typeof focused !== 'object') return;
    if (is('does nothing at Enter')) { submits = false; return; }
    if (is('chooses the focused choice at Enter')) readerChoose(focused.group, focused.value);
    if (is('sends at Enter though a required group is empty')) { submits = true; return; }
    trySend();
  };

  const redraw = (g: Group) => {
    const before = g.on;
    draw(g);
    if (g.restored) { g.restored = false; g.on = null; g.intent = { from: 'start' }; }
    settle(g, true);
    if (before !== g.on && is('sends events when choices are set anew')) sendBoth();
    if (focused && typeof focused === 'object' && groups[focused.group] === g) {
      const stays = find(g, focused.value);
      if (is('loses the focus when choices are set anew')) focused = null;
      else if (!stays) focusStop(focused.group);
    }
  };

  const perform = (step: Step) => {
    const g = groups[0];
    switch (step.do) {
      case 'render':
        groups.forEach((one) => {
          draw(one);
          const all = one.attributes;
          if (spec.optionsFirst && is('keeps the start it took before all settings were given')) {
            one.attributes = { ...all, value: null };
          }
          settle(one, false);
          one.attributes = all;
        });
        groups.forEach((one, i) => unshare(i));
        if (spec.forms !== 'none') {
          const names = groups.map((one) => attr(one, 'name'));
          if (spec.forms !== 'two' && names.length > 1 && names[0] === names[1]
            && !is('does not warn about one name twice in a form')) warned = true;
        }
        if (groups.length > 1 && spec.forms === 'none' && is('warns about one name twice outside a form')) warned = true;
        groups.forEach((one) => {
          if (!has(one, 'label') && !is('does not warn about a missing label')) warned = true;
          if (has(one, 'label-hidden') && is('warns about a hidden label')) warned = true;
          if (has(one, 'readonly') && !is('does not warn about readonly')) warned = true;
        });
        break;
      case 'focus': focusStop(0); break;
      case 'leave': moveTo('after'); break;
      case 'tab': moveTo('before'); tabFrom(false); break;
      case 'shiftTab': moveTo('after'); tabFrom(true); break;
      case 'pressLabel':
        if (is('does nothing when the label is pressed')) break;
        focusStop(0);
        if (is('chooses when the label is pressed') && g.drawn[0]) readerChoose(0, g.drawn[0].value);
        break;
      case 'key':
        if (step.key === 'Enter') pressEnter();
        else if (step.key === 'Tab') tabFrom(false);
        else if (step.key === 'ShiftTab') tabFrom(true);
        else if (step.key === 'Space') {
          if (!focused || typeof focused !== 'object' || is('ignores Space')) break;
          const { group, value } = focused;
          if (groups[group].on === value && is('takes a choice back with Space')) { groups[group].on = null; sendBoth(); break; }
          readerChoose(group, value);
        } else arrow(step.key!);
        break;
      case 'choose': choose(step.words!, step.at); break;
      case 'send': trySend(); break;
      case 'checkForm':
        formChecks.push(groups.every(passes) || is('says that the check passes'));
        if (is('takes a check by the page for a try to send')) groups.forEach((one) => { one.tried = true; });
        break;
      case 'reset':
        groups.forEach((one) => {
          if (is('does not go back at a reset')) return;
          const before = one.on;
          one.intent = { from: 'start' };
          one.left = false;
          one.tried = false;
          if (is('resets to nothing always')) one.on = null;
          else if (is('resets past the selected option')) one.on = attr(one, 'value') ?? null;
          else settle(one, true);
          if (before !== one.on && is('sends events at a reset')) sendBoth();
          if (is('shows the first choice until the turn after a reset')) {
            one.on = visible(one).find((d) => !d.off)?.value ?? null;
            one.pendingReset = true;
          }
        });
        break;
      case 'browserPutsBack': {
        g.on = step.value!;
        everChosen = true;
        g.intent = is('takes what the browser puts back as set by the page')
          ? { from: 'page', value: step.value! } : { from: 'reader' };
        if (is('forgets at the next change what the browser put back')) { g.intent = { from: 'start' }; g.restored = true; }
        unshare(0);
        break;
      }
      case 'setThroughForm':
      case 'set': {
        if (step.do === 'setThroughForm') g.throughForm = true;
        if (is('does not take a value that the page sets')) break;
        const before = g.on;
        g.oldStop = before;
        g.intent = { from: 'page', value: step.value! };
        if (find(g, step.value!)) g.on = step.value!;
        else {
          g.waiting = step.value;
          g.on = is('keeps the old choice for a value that is not there') ? before : null;
          if (is('forgets the value that waits for its choice') && !g.drawn.length) g.intent = { from: 'start' };
          if (is('warns before the turn has ended')) warned = true;
        }
        if (is('warns about every value the page sets')) warned = true;
        if (before !== g.on && is('sends events when the page sets a value')) sendBoth();
        break;
      }
      case 'setOptions': g.property = step.options; redraw(g); break;
      case 'addOwn':
        g.own = [...g.own, step.choice!];
        if (!is('does not follow added options')) g.followed = [...g.followed, step.choice!];
        redraw(g);
        break;
      case 'removeOwn':
        g.own = g.own.filter((c) => c.label !== step.words);
        if (!is('does not follow removed options')) g.followed = g.followed.filter((c) => c.label !== step.words);
        redraw(g);
        break;
      case 'rewordOwn': {
        const reword = (c: Choice) => (c.label === step.words ? { ...c, label: step.to! } : c);
        g.own = g.own.map(reword);
        if (!is('does not follow reworded options')) g.followed = g.followed.map(reword);
        redraw(g);
        break;
      }
      case 'changeOwn': {
        const { words, help, disabled: isOff } = step as unknown as { words: string; help?: string; disabled?: boolean };
        const alter = (c: Choice) => (c.label === words ? { ...c, help, disabled: isOff } : c);
        g.own = g.own.map(alter);
        if (!is('does not follow a changed own option')) g.followed = g.followed.map(alter);
        redraw(g);
        break;
      }
      case 'rewriteOwn': {
        const before = g.followed;
        g.own = [...step.choices!];
        let next = [...g.own];
        if (is('does not follow added options')) next = next.filter((c) => before.some((b) => b.value === c.value));
        if (is('does not follow removed options')) {
          next = [...next, ...before.filter((b) => !g.own.some((c) => c.value === b.value))];
        }
        g.followed = is('does not follow content written anew') ? before : next;
        g.gone = is('loses its choices when the content is written anew');
        g.unhidden = is('leaves the content written anew in sight');
        redraw(g);
        break;
      }
      case 'run': g.scripted = true; draw(g); settle(g, false); break;
      case 'mark': marked = new Map(g.drawn.map((d) => [d.value, d.element])); break;
      case 'together': step.steps!.forEach(perform); break;
      case 'change': {
        const before = { ...g.attributes };
        if (has(g, 'required')) g.wasRequired = true;
        if (has(g, 'disabled')) g.wasDisabled = true;
        g.attributes = { ...g.attributes, ...step.attributes };
        Object.entries(step.attributes!).forEach(([name, value]) => { if (value === null) delete g.attributes[name]; });
        const inside = (Boolean(focused) && typeof focused === 'object') || (focused === null && dropped);
        if (before.error && !has(g, 'error')) takenAway = before.error as string;
        const newError = attr(g, 'error');
        const came = newError !== undefined && newError !== before.error
          && !(saidErrors.has(newError) && is('says an error only the first time it comes'));
        if (came && inside) saidErrors.add(newError);
        if (!is('does not say an error that comes')) {
          if (came && inside) announced.push({ words: newError, politeness: 'polite' });
          else if (inside && newError !== undefined && is('says a new error at once and again at every change')) {
            announced.push({ words: newError, politeness: 'polite' });
          }
        }
        if (has(g, 'readonly') && !is('does not warn about readonly')) warned = true;
        if (disabled(g) && !is('leaves disabled choices usable')) {
          if (is('forgets the choice when disabled')) g.on = null;
          if (inside) focused = null;
        }
        if ('label' in step.attributes! && is('keeps the old label of the group')) g.attributes.label = before.label;
        if (inside && !disabled(g) && is('moves the focus when words change')) { focused = null; dropped = true; }
        if (!disabled(g) && is('loses the choice when words change')) { g.on = null; g.intent = { from: 'start' }; }
        if ('value' in step.attributes!) g.startTouched = true;
        if (readerPick !== null && is('puts the choice of the reader back at the next change of a setting')) g.on = readerPick;
        if (g.restored || (g.throughForm && is('loses at the next change what the page set through the form'))) {
          g.restored = false;
          g.throughForm = false;
          g.intent = { from: 'start' };
          g.on = null;
          settle(g, false);
        }
        break;
      }
      case 'read': readings.push(Object.fromEntries(step.of!.map((key) => [key, observe(key)]))); break;
      default: throw new Error(`the model does not know the step ${step.do}`);
    }
    if (groups.length && missingWords(groups[0]) !== undefined) groups[0].missingShown = true;
  };

  steps.forEach((step) => { perform(step); endTurn(); });
  return Object.fromEntries(vector.observeVia.map((key) => [key, observe(key)]));
}
