/**
 * A logic model of Code View. It draws nothing: it works out, from the steps of a case, what a right part would let a
 * driver observe, or what a part with one named fault would. It proves no driver.
 */
import type { ConformanceVector } from '../schema.js';

/** The faulty samples, by the words of their line in the harness contract. */
export const samples = [
  'reads the source as markup', 'leaves out the indent of code', 'adds line numbers to what a selection takes',
  'shows the content in place of code', 'loses code set before it was defined', 'keeps the indent of the page',
  'takes away the whole indent of each line', 'reads the content once', 'follows the content after code was set',
  'hides the source until the script has run', 'ignores the class on code', 'takes the class over language',
  'guesses a language for an unknown word', 'shows nothing where it cannot highlight',
  'makes an element for each part of the source', 'loses other colours when one is drawn again',
  'loses other colours when one is removed', 'copies what is selected', 'copies without the last line break',
  'draws a button with a mark only', 'gives the button no name', 'draws no button where it cannot highlight', 'ignores no-copy',
  'says the success to assistive technology only', 'says the success to sight only', 'moves the focus after a copy',
  'says copied when the clipboard refuses', 'says copied where there is no clipboard',
  'drops the focus where there is no clipboard', 'sends the event before the attempt',
  'sends an event that does not bubble after a copy', 'leaves the text out of the event after a copy',
  'says ok when the copy failed',
  'wraps long lines', 'lets the page scroll sideways', 'gives the region no stop', 'ignores label',
  'gives the region no name without a label', 'makes a stop of source that fits',
  'loses the focus when code is set', 'keeps copying the first source', 'ignores a language set later',
  'builds the button anew when language is set', 'leaves a blank box for no source', 'keeps the button with no source',
] as const;
export type Sample = (typeof samples)[number];

type Content = { text: string; class?: string; bare?: boolean };
type Step = {
  do: string;
  attributes?: Record<string, string>;
  code?: string;
  content?: Content;
  define?: boolean;
  noHighlighting?: boolean;
  clipboard?: 'refuses' | 'none';
  width?: number;
  on?: string;
  with?: string;
  text?: string;
  at?: number;
};
type Part = {
  first: Step;
  attributes: Record<string, string>;
  code?: string;
  firstCode?: string;
  content: Content;
  contentAtDefine: string;
  defined: boolean;
  focused: 'control' | null;
  said: string | null;
};

const known = ['html', 'css', 'js'];

/** The text without its tags, also without one that is never closed. */
const withoutTags = (text: string): string =>
  text.split('<').map((piece, i) => (i === 0 ? piece : piece.split('>').slice(1).join('>'))).join('');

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
  const steps = vector.steps as unknown as Step[];
  const is = (sample: Sample) => fault === sample;
  const parts: Part[] = [];
  let selection: string | null = null;
  let clipboard: string | null = null;
  const events: unknown[] = [];
  let atEvent: unknown = null;
  let lostColours = false;
  const colouredEach: boolean[][] = [];

  const trim = (text: string) => {
    const lines = text.split('\n');
    while (lines.length && !/\S/.test(lines[0])) lines.shift();
    while (lines.length && !/\S/.test(lines[lines.length - 1])) lines.pop();
    const indents = lines.filter((l) => /\S/.test(l)).map((l) => l.length - l.trimStart().length);
    const shared = Math.min(...indents);
    if (is('keeps the indent of the page')) return lines.join('\n');
    if (is('takes away the whole indent of each line')) return lines.map((l) => l.trimStart()).join('\n');
    return lines.map((l) => l.slice(shared)).join('\n');
  };

  /** The source as the part shows it. */
  const sourceOf = (part: Part): string => {
    if (!part.defined) return is('hides the source until the script has run') ? '' : part.content.text;
    if (part.first.noHighlighting && is('shows nothing where it cannot highlight')) return '';
    const fromContent = trim(is('reads the content once') ? part.contentAtDefine : part.content.text);
    let code = part.code;
    if (part.first.code !== undefined && part.first.content && is('shows the content in place of code')) code = undefined;
    if (code !== undefined && is('follows the content after code was set') && part.content.text !== part.contentAtDefine) {
      code = undefined;
    }
    let source = code ?? fromContent;
    if (code !== undefined && is('leaves out the indent of code')) source = source.replace(/^ +/gm, '');
    if (is('reads the source as markup')) source = withoutTags(source).replace(/&amp;/g, '&');
    return source;
  };

  const languageOf = (part: Part) => {
    const fromClass = is('ignores the class on code') ? undefined : part.content.class?.replace('language-', '');
    const own = part.attributes.language;
    if (is('takes the class over language')) return fromClass ?? own;
    return own ?? fromClass;
  };
  const colours = (part: Part): string | null => {
    if (!part.defined || !sourceOf(part) || part.first.noHighlighting || lostColours) return null;
    const language = languageOf(part);
    // With no language a part may colour what many languages share; that is not the colouring of any one language.
    if (language === undefined) return 'shared';
    if (known.includes(language)) return language;
    return is('guesses a language for an unknown word') ? 'guessed' : null;
  };
  const hasButton = (part: Part) => {
    if (!part.defined || (part.first.noHighlighting && is('draws no button where it cannot highlight'))) return false;
    if ('no-copy' in part.attributes && !is('ignores no-copy')) return false;
    return sourceOf(part) !== '' || is('keeps the button with no source');
  };
  const snapshot = () => colouredEach.push(parts.map((p) => colours(p) !== null));
  const define = (part: Part) => {
    part.defined = true;
    if (part.first.define === false && is('loses code set before it was defined')) part.code = undefined;
    part.contentAtDefine = part.content.text;
  };

  const press = (part: Part) => {
    if (!hasButton(part)) return;
    const kind = part.first.clipboard;
    let text = is('keeps copying the first source') ? (part.firstCode ?? sourceOf(part)) : sourceOf(part);
    if (is('copies what is selected') && selection !== null) text = selection;
    if (is('copies without the last line break')) text = text.replace(/\n$/, '');
    const ok = kind === undefined;
    const send = () => {
      if (ok && is('sends an event that does not bubble after a copy')) return;
      atEvent ??= { clipboard };
      events.push({
        ok: ok || is('says ok when the copy failed'),
        ...(ok && is('leaves the text out of the event after a copy') ? {} : { text }),
      });
    };
    if (is('sends the event before the attempt')) send();
    if (ok) clipboard = text;
    if (!is('sends the event before the attempt')) send();
    part.said = ok ? 'copied' : 'failed';
    if (kind === 'refuses' && is('says copied when the clipboard refuses')) part.said = 'copied';
    if (kind === 'none' && is('says copied where there is no clipboard')) part.said = 'copied';
    part.focused = 'control';
    if (ok && is('moves the focus after a copy')) part.focused = null;
    if (kind === 'none' && is('drops the focus where there is no clipboard')) part.focused = null;
  };

  for (const step of steps) {
    const part = parts[step.at ?? parts.length - 1];
    if (['set', 'change', 'remove'].includes(step.do) && !colouredEach.length) snapshot();
    if (step.do === 'render') {
      const made: Part = {
        first: step,
        attributes: { ...step.attributes },
        code: step.code,
        firstCode: step.code,
        content: step.content ?? { text: '' },
        contentAtDefine: '',
        defined: false,
        focused: null,
        said: null,
      };
      parts.push(made);
      if (step.define !== false) define(made);
    } else if (step.do === 'define') define(part);
    else if (step.do === 'focus') part.focused = 'control';
    else if (step.do === 'activate') press(part);
    else if (step.do === 'select') selection = step.text!;
    else if (step.do === 'content') part.content = { ...part.content, text: step.text! };
    else if (step.do === 'set') {
      part.code = step.code;
      if (is('loses the focus when code is set')) part.focused = null;
      if (is('loses other colours when one is drawn again') && parts.length > 1) lostColours = true;
      snapshot();
    } else if (step.do === 'change') {
      if (!is('ignores a language set later')) Object.assign(part.attributes, step.attributes);
      if (is('builds the button anew when language is set')) part.focused = null;
      snapshot();
    } else if (step.do === 'remove') {
      parts.splice(step.at!, 1);
      if (is('loses other colours when one is removed')) lostColours = true;
      snapshot();
    }
  }

  const last = parts[parts.length - 1];
  const source = sourceOf(last);
  const wide = last.first.width !== undefined && source.split('\n').some((line) => line.length * 8 > last.first.width!);
  const fits = !wide;
  const scrolls = wide && !is('wraps long lines') && !is('lets the page scroll sideways');
  const empty = last.defined && source === '';
  let said = last.said;
  if (empty) said = is('leaves a blank box for no source') ? null : 'empty';
  const success = said === 'copied';

  return {
    source: empty ? null : source,
    selectedCopy: is('adds line numbers to what a selection takes')
      ? source.split('\n').map((line, i) => `${i + 1} ${line}`).join('\n')
      : source,
    noElement: is('reads the source as markup') ? [] : ((vector.expect.noElement as string[] | undefined) ?? []),
    coloured: colours(last) !== null,
    sameColours: colours(last) !== null && colours(last) === colours(parts[0]),
    sourceWhole: !is('makes an element for each part of the source'),
    colouredEach,
    hasButton: hasButton(last),
    buttonWords: !is('draws a button with a mark only'),
    named: !is('gives the button no name'),
    clipboard,
    saidSeen: success && is('says the success to assistive technology only') ? null : said,
    saidToAt: success && is('says the success to sight only') ? null : said,
    focused: last.focused,
    events,
    eventBubbles: !is('sends an event that does not bubble after a copy'),
    atEvent,
    scrolls,
    pageScrolls: wide && is('lets the page scroll sideways'),
    sourceStop: fits ? is('makes a stop of source that fits') : scrolls && !is('gives the region no stop'),
    regionName: is('ignores label') ? 'Code' : (last.attributes.label ?? 'Code'),
    regionNamed: !(last.attributes.label === undefined && is('gives the region no name without a label')),
  };
}
