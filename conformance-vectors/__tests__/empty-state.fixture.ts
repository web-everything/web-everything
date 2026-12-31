/**
 * A logic model of the empty page or panel. It draws nothing: it works out, from the steps of a case, what a driver would
 * read from a part that keeps the rules, or from one with a single fault. Every case takes the one path below, and every
 * fault is at work in every case.
 */
import type { ConformanceVector } from '../schema.js';

const reasons = [
  'none', 'no-match', 'part', 'unread', 'withheld', 'reading', 'not-connected', 'not-chosen',
] as const;
/** Each property and its attribute. */
const PROPERTIES: ReadonlyArray<readonly [string, string]> = [
  ['reason', 'reason'], ['label', 'label'], ['text', 'text'], ['headingLevel', 'heading-level'],
  ['noneLabel', 'none-label'], ['noMatchLabel', 'no-match-label'], ['partLabel', 'part-label'],
  ['unreadLabel', 'unread-label'], ['withheldLabel', 'withheld-label'], ['readingLabel', 'reading-label'],
  ['notConnectedLabel', 'not-connected-label'], ['notChosenLabel', 'not-chosen-label'],
];
/** Blanks, and blanks together with characters that nobody can see. */
const BLANKS = /^[ \t\r\n]*$/;
const UNSEEN = /^[ \t\r\n\u00AD\u200B-\u200D\u2060\uFEFF]*$/;
/** The languages that the modelled part has words in. */
const LANGUAGES = ['en', 'de'];

export const samples = [
  // EP-1 and EP-4: what it is, and the order
  'draws nothing of its own', 'puts the reason before the title', 'puts the sentence before the reason',
  'puts the elements of the page first', 'turns the elements of the page around', 'draws no heading',
  'draws an empty heading without a label', 'does not tell of a missing label', 'takes an empty label for one',
  'takes a label of blanks for one', 'takes characters nobody sees for a label', 'takes a soft hyphen for a label',
  'strips unseen characters from a label', 'keeps the heading after the label is taken away',
  'draws no heading for a label that comes later', 'always draws level 3', 'takes any heading level',
  'cuts the heading level to a whole number', 'keeps the first heading level', 'makes an id from the label',
  'draws one heading for two parts with one label', 'draws a button of its own',
  // EP-4: a reference instead of a label
  'does not read a reference', 'takes any reference for words', 'takes an element without words for one',
  'reads only the first id of a reference', 'looks for a reference in the document only',
  'looks for a reference in every tree', 'reads a reference only once', 'draws a heading from a reference',
  'lets a reference stand before the label', 'keeps the heading where a reference stands in for the label',
  // EP-2: the reason
  'takes an unknown reason for none', 'takes an empty reason for none', 'takes a missing reason for none',
  'does not tell of a reason it cannot read', 'tells of a bad reason at every drawing',
  'draws before the turn has ended', 'warns before the turn has ended', 'keeps the first reason',
  'takes part for none', 'takes no-match for none', 'takes withheld for unread', 'takes not-connected for unread',
  'takes not-chosen for none', 'takes reading for none', 'takes unread for none',
  // EP-3: the words
  'says no reason where the page gives a sentence', 'writes a zero for none', 'says the same for none and part',
  'says its words in English on every page', 'keeps the words of the old language', 'does not read the labels',
  'shows the words for another reason', 'does not use unread-label for a bad reason', 'shows empty words',
  'shows blank words', 'shows words that nobody can see', 'keeps words that were taken away', 'keeps the words of the old reason',
  'keeps the first words for a reason', 'says its own words beside the page words',
  'never marks the language of its words', 'marks the page words with its own language', 'reads words as markup',
  // EP-5: the tone
  'never warns', 'warns for not-connected', 'warns for every reason', 'warns by colour without the words of the reason',
  'keeps the warning after the reason changes', 'draws the tone of the first reason',
  // EP-6: a change
  'draws the elements anew at a change', 'moves the focus at a change', 'moves the elements at the end of the turn',
  'moves a new element into place at the end of the turn', 'says each change', 'is a live region',
  // EP-7: inside the tag
  'shows the bare words beside its own', 'tells the bare words that it does not show',
  'shows bare words that come later', 'takes the elements away with the bare words',
  'takes a blank between elements for bare words', 'takes words between elements away with their blanks',
  'takes the blanks away with the bare words', 'hides the words inside without script', 'draws its words before the script',
  'says that there is nothing before the reason', 'drops an element that comes later',
  // EP-8: shared
  'lets a long word push the page sideways', 'lets a long word leave its place', 'cuts a long word off',
  // the properties
  'has no properties for its attributes', 'does not read a property that is set',
  'has no properties for its labels', 'keeps the reason at a property set to null',
] as const;
export type Sample = (typeof samples)[number];

type Attributes = Record<string, string | null>;
type Thing = { kind: string; id?: string; words: string };
type Spec = { id: string; attributes: Attributes; content?: Thing[] };
type Other = { id: string; words: string; in?: 'document' };
type Step = {
  do: string; others?: Other[]; other?: Other; tree?: 'shadow';
  parts?: Spec[]; lang?: string; room?: string; script?: string; on?: string; attributes?: Attributes;
  steps?: Step[]; property?: string; to?: string | number | null; of?: string[]; thing?: Thing;
};
type Piece = { own: string } | { page: string } | { child: string };
type Heading = { level: number | null; words: string } | null;
type Warning = { part: string; setting: string };
/** An element of the page, or bare words. `same`: it is still the very one that the page put there. */
type Item = Thing & { same: boolean; late: boolean; fresh?: boolean };
type Part = {
  id: string; attributes: Attributes; content: Item[];
  drawn: boolean; drawings: Piece[][]; last: string;
  firstReason?: string | null; firstLevel?: string | null; firstLang?: string;
  firstWords: Map<string, string>; kept: Map<string, string>; keptLabel?: string; oldWords?: string;
  noLabelAtFirst?: boolean; firstTone?: string; hadWarning: boolean;
  toldReason: boolean; toldLabel: boolean;
  firstReference?: string | null;
};

export function runVector(vector: ConformanceVector, fault?: Sample): Record<string, unknown> {
  const is = (sample: Sample) => fault === sample;
  const steps = vector.steps as unknown as Step[];
  const parts: Part[] = [];
  const warnings: Warning[] = [];
  const said: unknown[] = [];
  const presses: string[] = [];
  const readings: Record<string, unknown>[] = [];
  let lang = 'en';
  let scripted = true;
  let narrow = false;
  let focused: string | null = null;
  const others: Other[] = [];
  let shadow = false;

  const value = (p: Part, name: string): string | undefined => {
    const given = p.attributes[name];
    return typeof given === 'string' ? given : undefined;
  };

  /** The words that `aria-labelledby` leads to, or `null`. */
  const referred = (p: Part): string | null => {
    const reference = value(p, 'aria-labelledby');
    if (reference === undefined || is('does not read a reference')) return null;
    if (is('takes any reference for words')) return reference;
    let ids = reference.split(' ').filter(Boolean);
    if (is('reads only the first id of a reference')) ids = ids.slice(0, 1);
    const own = others.filter((o) => !shadow || o.in !== 'document');
    const outside = shadow ? others.filter((o) => o.in === 'document') : [];
    const where = is('looks for a reference in the document only') ? (shadow ? outside : own)
      : is('looks for a reference in every tree') ? [...own, ...outside] : own;
    const found = ids.flatMap((id) => where.find((o) => o.id === id) ?? []);
    if (is('takes an element without words for one') && found.length) return found.map((o) => o.words.trim()).join(' ').trim();
    const words = found.map((o) => o.words.trim()).filter(Boolean).join(' ');
    return words === '' ? null : words;
  };
  const referenceOf = (p: Part): string | null => (
    is('reads a reference only once') && p.firstReference !== undefined ? p.firstReference : referred(p));

  /** The reason that counts, and whether it is one that the part can read. */
  const reasonOf = (p: Part): { reason: string; bad: boolean; given: string | undefined } => {
    const given = is('keeps the first reason') ? p.firstReason ?? undefined : value(p, 'reason');
    if (given === undefined) return { reason: is('takes a missing reason for none') ? 'none' : 'unread', bad: true, given };
    if (given === '') return { reason: is('takes an empty reason for none') ? 'none' : 'unread', bad: true, given };
    if (!(reasons as ReadonlyArray<string>).includes(given)) {
      return { reason: is('takes an unknown reason for none') ? 'none' : 'unread', bad: true, given };
    }
    const swapped: Partial<Record<Sample, [string, string]>> = {
      'takes part for none': ['part', 'none'], 'takes no-match for none': ['no-match', 'none'],
      'takes withheld for unread': ['withheld', 'unread'], 'takes not-connected for unread': ['not-connected', 'unread'],
      'takes not-chosen for none': ['not-chosen', 'none'], 'takes reading for none': ['reading', 'none'],
      'takes unread for none': ['unread', 'none'],
    };
    const swap = fault === undefined ? undefined : swapped[fault];
    return { reason: swap && swap[0] === given ? swap[1] : given, bad: false, given };
  };

  const labelOf = (p: Part): string | undefined => {
    let given = value(p, 'label');
    if (given === undefined && is('keeps the heading after the label is taken away')) given = p.keptLabel;
    if (given === undefined) return undefined;
    if (given === '') return is('takes an empty label for one') ? given : undefined;
    if (BLANKS.test(given)) return is('takes a label of blanks for one') ? given : undefined;
    if (UNSEEN.test(given)) {
      return is('takes characters nobody sees for a label')
        || (is('takes a soft hyphen for a label') && given.includes('\u00AD')) ? given : undefined;
    }
    return is('strips unseen characters from a label') ? given.replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, '') : given;
  };

  /** The page's words for the reason, if they count. */
  const replaced = (p: Part): string | undefined => {
    if (is('does not read the labels')) return undefined;
    const { reason, bad } = reasonOf(p);
    const name = `${reason}-label`;
    if (bad && is('does not use unread-label for a bad reason')) return undefined;
    let given = value(p, name);
    if (is('keeps words that were taken away') && given === undefined) given = p.kept.get(name);
    if (is('keeps the first words for a reason')) given = p.firstWords.get(name) ?? given;
    if (is('keeps the words of the old reason') && p.oldWords !== undefined) given = p.oldWords;
    if (is('shows the words for another reason') && given === undefined) {
      given = reasons.map((r) => value(p, `${r}-label`)).find((one) => one !== undefined);
    }
    if (given === undefined) return undefined;
    if (given === '') return is('shows empty words') ? given : undefined;
    if (BLANKS.test(given)) return is('shows blank words') ? given : undefined;
    if (UNSEEN.test(given)) return is('shows words that nobody can see') ? given : undefined;
    return given;
  };

  const ownLang = (p: Part): string => {
    if (is('keeps the words of the old language')) return p.firstLang ?? lang;
    return lang;
  };

  /** The words that say the reason, as pieces. */
  const reasonPieces = (p: Part): Piece[] => {
    const { reason } = reasonOf(p);
    if (reason === 'unread' && is('warns by colour without the words of the reason')) return [];
    const own = (): Piece => {
      if (is('says its words in English on every page') && lang !== 'en' && LANGUAGES.includes(lang)) {
        return { page: `en words for ${reason}` };
      }
      const used = ownLang(p);
      if (used !== lang && LANGUAGES.includes(used) && LANGUAGES.includes(lang)) return { page: `${used} words for ${reason}` };
      if (reason === 'none' && is('writes a zero for none')) return { page: '0 orders' };
      if (reason === 'part' && is('says the same for none and part')) return { own: 'none' };
      return { own: reason };
    };
    if (is('says no reason where the page gives a sentence') && value(p, 'text')) return [];
    const given = replaced(p);
    if (given === undefined) return [own()];
    if (is('says its own words beside the page words')) return [own(), { page: given }];
    return [{ page: given }];
  };

  const headingOf = (p: Part): Heading => {
    if (!p.drawn || is('draws no heading') || is('draws nothing of its own')) return null;
    let words = labelOf(p);
    if (is('draws a heading from a reference')) words ??= referenceOf(p) ?? undefined;
    if (is('lets a reference stand before the label')) words = referenceOf(p) ?? words;
    if (is('keeps the heading where a reference stands in for the label') && referenceOf(p) !== null) words ??= p.keptLabel;
    if (is('draws no heading for a label that comes later') && p.noLabelAtFirst) words = undefined;
    if (words === undefined) return is('draws an empty heading without a label') ? { level: 3, words: '' } : null;
    if (is('draws one heading for two parts with one label')
      && parts.slice(0, parts.indexOf(p)).some((other) => labelOf(other) === words)) return null;
    const given = is('keeps the first heading level') ? p.firstLevel ?? undefined : value(p, 'heading-level');
    const n = Number(given ?? NaN);
    let level: number | null = Number.isInteger(n) && n >= 2 && n <= 6 ? n : 3;
    if (is('always draws level 3')) level = 3;
    if (is('takes any heading level') && given !== undefined) level = Number.isNaN(n) ? null : n;
    if (is('cuts the heading level to a whole number') && n >= 2 && n <= 6) level = Math.floor(n);
    return { level, words };
  };

  const itemPiece = (item: Item): Piece => (item.kind === 'text' ? { page: item.words } : { child: item.id ?? '' });
  const elements = (p: Part) => p.content.filter((item) => item.kind !== 'text');

  /** What the part draws of the content: the elements of the page, and bare words only where a fault lets them. */
  const contentPieces = (p: Part): Piece[] => {
    let shown = p.content.filter((item) => item.kind !== 'text'
      || is('shows the bare words beside its own') || (item.late && is('shows bare words that come later')));
    if (is('takes the elements away with the bare words') && p.content.some((item) => item.kind === 'text')) shown = [];
    if (is('drops an element that comes later')) shown = shown.filter((item) => !item.late);
    if (is('turns the elements of the page around')) shown = [...shown].reverse();
    return shown.map(itemPiece);
  };

  const ownPieces = (p: Part): Piece[] => {
    if (is('draws nothing of its own')) return [];
    const words = headingOf(p)?.words ?? (is('draws no heading') ? labelOf(p) : undefined);
    const heading: Piece[] = words === undefined || words === '' ? [] : [{ page: words }];
    const reason = reasonPieces(p);
    const text = value(p, 'text');
    const sentence: Piece[] = text === undefined || text === '' ? [] : [{ page: text }];
    if (is('puts the reason before the title')) return [...reason, ...heading, ...sentence];
    if (is('puts the sentence before the reason')) return [...heading, ...sentence, ...reason];
    return [...heading, ...reason, ...sentence];
  };

  /** Markup read as markup leaves only the words between the tags. */
  const stripped = (words: string) => words.split('<')
    .map((piece, i) => (i === 0 ? piece : piece.slice(piece.indexOf('>') + 1))).join('');
  const shownAs = (piece: Piece): Piece => (
    is('reads words as markup') && 'page' in piece ? { page: stripped(piece.page) } : piece);

  const seenOf = (p: Part): Piece[] => {
    if (!p.drawn) {
      const inside = is('hides the words inside without script')
        ? p.content.filter((item) => item.kind !== 'text') : p.content;
      const early: Piece[] = is('draws its words before the script') ? ownPieces({ ...p, drawn: true }) : [];
      return [...early, ...inside.map(itemPiece)];
    }
    const own = ownPieces(p).map(shownAs);
    const content = contentPieces(p);
    return is('puts the elements of the page first') ? [...content, ...own] : [...own, ...content];
  };

  const toldOf = (p: Part): Piece[] => {
    const seen = seenOf(p);
    if (!p.drawn || !is('tells the bare words that it does not show')) return seen;
    return [...seen, ...p.content.filter((item) => item.kind === 'text').map(itemPiece)];
  };

  const toneOf = (p: Part): string => {
    const { reason } = reasonOf(p);
    if (is('never warns')) return 'neutral';
    if (is('warns for every reason')) return 'warning';
    if (is('keeps the warning after the reason changes') && p.hadWarning) return 'warning';
    if (is('draws the tone of the first reason') && p.firstTone !== undefined) return p.firstTone;
    if (is('warns for not-connected') && reason === 'not-connected') return 'warning';
    return reason === 'unread' ? 'warning' : 'neutral';
  };

  const note = (p: Part) => {
    const seen = seenOf(p);
    const text = JSON.stringify(seen);
    if (text !== p.last) {
      p.drawings.push(seen);
      p.last = text;
    }
  };

  /** What the developer is told of a part, as its settings stand now. */
  const warn = (p: Part) => {
    const { bad } = reasonOf(p);
    if (bad && !is('does not tell of a reason it cannot read') && (!p.toldReason || is('tells of a bad reason at every drawing'))) {
      warnings.push({ part: p.id, setting: 'reason' });
      p.toldReason = true;
    }
    const referring = referenceOf(p) !== null;
    if (p.firstReference === undefined) p.firstReference = referred(p);
    if (labelOf(p) === undefined && !referring && !p.toldLabel && !is('does not tell of a missing label')) {
      warnings.push({ part: p.id, setting: 'label' });
      p.toldLabel = true;
    }
  };

  const draw = (p: Part) => {
    if (!scripted) {
      note(p);
      return;
    }
    if (!p.drawn) {
      p.firstReason = value(p, 'reason') ?? null;
      p.firstLevel = value(p, 'heading-level') ?? null;
      p.firstLang = lang;
      p.noLabelAtFirst = labelOf(p) === undefined;
      for (const [name, given] of Object.entries(p.attributes)) {
        if (name.endsWith('-label') && typeof given === 'string') p.firstWords.set(name, given);
      }
      if (is('says that there is nothing before the reason')) {
        const first: Piece[] = [...(labelOf(p) === undefined ? [] : [{ page: labelOf(p)! }]), { own: 'none' }];
        p.drawings.push(first);
        // Drawings that look the same in a row are one, so the next one is set against this one.
        p.last = JSON.stringify(first);
      }
      p.drawn = true;
      p.firstTone = toneOf(p);
    }
    note(p);
    if (toneOf(p) === 'warning') p.hadWarning = true;
  };

  /** The page's turn ends: each part draws what its settings now say. */
  const turn = () => {
    for (const p of parts) {
      draw(p);
      if (p.drawn) warn(p);
    }
  };

  /** A part is told of a new setting. */
  const settle = (p: Part, name: string) => {
    const given = value(p, name);
    if (given !== undefined) {
      if (name === 'label') p.keptLabel = given;
      if (name.endsWith('-label')) p.kept.set(name, given);
    }
  };

  const changed = (p: Part, names: string[]) => {
    if (!p.drawn) return;
    if (is('draws the elements anew at a change')) {
      for (const item of p.content) item.same = false;
      focused = null;
    }
    if (is('moves the focus at a change')) focused = null;
    if (is('says each change') && names.includes('reason')) said.push({ part: p.id, words: reasonPieces(p) });
  };

  const assign = (p: Part, entries: [string, string | null][]) => {
    const before = replaced(p);
    const reasonBefore = reasonOf(p).reason;
    for (const [name, given] of entries) {
      settle(p, name);
      p.attributes[name] = given;
      settle(p, name);
    }
    if (reasonOf(p).reason !== reasonBefore && before !== undefined) p.oldWords = before;
    changed(p, entries.map(([name]) => name));
  };

  const find = (id: string | undefined) => parts.find((p) => p.id === id);
  const holder = (id: string | undefined) => parts.flatMap((p) => elements(p)).find((item) => item.id === id);

  /** What a part does as soon as a setting is made, where a fault does not wait for the turn to end. */
  const early = () => {
    for (const p of parts) {
      if (is('draws before the turn has ended')) {
        draw(p);
        warn(p);
      }
      if (is('warns before the turn has ended') && scripted) warn(p);
    }
  };

  const apply = (s: Step) => {
    if (s.do === 'render') {
      lang = s.lang ?? 'en';
      scripted = s.script !== 'not run';
      narrow = s.room === 'narrow';
      shadow = s.tree === 'shadow';
      others.push(...(s.others ?? []));
      for (const spec of s.parts!) {
        const p: Part = {
          id: spec.id, attributes: { ...spec.attributes },
          content: (spec.content ?? []).map((thing) => ({ ...thing, same: true, late: false })),
          drawn: false, drawings: [], last: '', firstWords: new Map(), kept: new Map(), hadWarning: false,
          toldReason: false, toldLabel: false,
        };
        for (const name of Object.keys(p.attributes)) settle(p, name);
        parts.push(p);
      }
      early();
    } else if (s.do === 'put') {
      others.push(s.other!);
    } else if (s.do === 'change') {
      const p = find(s.on);
      if (p) assign(p, Object.entries(s.attributes!));
      early();
    } else if (s.do === 'set') {
      const p = find(s.on);
      const name = PROPERTIES.find(([property]) => property === s.property)?.[1];
      if (!p || name === undefined) return;
      if (is('does not read a property that is set')) return;
      if (name.endsWith('-label') && is('has no properties for its labels')) return;
      if (name === 'reason' && s.to === null && is('keeps the reason at a property set to null')) return;
      assign(p, [[name, s.to === null || s.to === undefined ? null : String(s.to)]]);
      early();
    } else if (s.do === 'together') {
      for (const inner of s.steps!) apply(inner);
    } else if (s.do === 'run') {
      scripted = true;
    } else if (s.do === 'language') {
      lang = String(s.to);
    } else if (s.do === 'add') {
      const p = find(s.on);
      if (p) p.content.push({ ...s.thing!, same: true, late: true, fresh: true });
    } else if (s.do === 'focus') {
      const item = holder(s.on);
      if (item?.same && (item.kind === 'button' || item.kind === 'link')) focused = s.on!;
    } else if (s.do === 'activate') {
      const item = holder(s.on);
      if (item?.same && (item.kind === 'button' || item.kind === 'link')) {
        focused = s.on!;
        presses.push(s.on!);
      }
    } else if (s.do === 'read') {
      const view = observe();
      readings.push(Object.fromEntries(s.of!.map((k) => [k, view[k]!()])));
    }
  };

  const text = (piece: Piece) => ('own' in piece ? `own ${piece.own}` : 'page' in piece ? piece.page : '');
  const wordsOf = (p: Part) => seenOf(p).map(text).join(' ');
  const longWords = () => narrow && parts.some((p) => wordsOf(p).split(' ').some((word) => word.length > 40));
  const expected = vector.expect as Record<string, unknown>;

  const observe = (): Record<string, () => unknown> => ({
    seen: () => parts.map(seenOf),
    told: () => parts.map(toldOf),
    drawings: () => parts.map((p) => [...p.drawings]),
    heading: () => parts.map(headingOf),
    warnings: () => warnings.map((w) => ({ ...w })),
    tone: () => parts.map(toneOf),
    // The words of the reason are the word beside the colour.
    toneWithoutColour: () => parts.map((p) => (reasonPieces(p).length === 0 ? 'neutral' : toneOf(p))),
    gaps: () => parts.map((p) => {
      const ids = contentPieces(p).flatMap((piece) => ('child' in piece ? [piece.child] : []));
      return ids.slice(1).map((id, i) => {
        const at = (one: string) => p.content.findIndex((item) => item.id === one);
        const between = p.content.slice(at(ids[i]!) + 1, at(id)).map((item) => item.words);
        if (between.length === 0) return false;
        if (is('takes the blanks away with the bare words')) return false;
        const blank = between.every((words) => BLANKS.test(words));
        return !is(blank ? 'takes a blank between elements for bare words'
          : 'takes words between elements away with their blanks');
      });
    }),
    alike: () => {
      const all = parts.map((p) => JSON.stringify(seenOf(p)));
      return parts.flatMap((a, i) => parts.slice(i + 1)
        .filter((_, j) => all[i] === all[i + j + 1]).map((b) => [a.id, b.id]));
    },
    digits: () => parts.map((p) => seenOf(p).map((piece) => ('page' in piece ? piece.page : '')).join('').replace(/\D/g, '')),
    marked: () => parts.map((p) => {
      if (replaced(p) !== undefined) return is('marks the page words with its own language') ? 'own' : 'page';
      if (LANGUAGES.includes(lang)) return 'page';
      return is('never marks the language of its words') ? 'wrong' : 'own';
    }),
    children: () => parts.map((p) => {
      const shown = contentPieces(p);
      return shown.flatMap((piece) => ('child' in piece
        && p.content.some((item) => item.id === piece.child && item.same) ? [piece.child] : []));
    }),
    controls: () => parts.map((p) => {
      const ofPage = contentPieces(p).flatMap((piece) => ('child' in piece
        && p.content.some((item) => item.id === piece.child && (item.kind === 'button' || item.kind === 'link'))
        ? [piece.child] : []));
      return is('draws a button of its own') && reasonOf(p).reason === 'unread' ? ['the part', ...ofPage] : ofPage;
    }),
    focused: () => focused,
    presses: () => [...presses],
    said: () => [...said],
    partLive: () => is('is a live region'),
    labelIds: () => (is('makes an id from the label')
      ? parts.flatMap((p) => (labelOf(p) === undefined ? [] : [labelOf(p)!.toLowerCase()])) : []),
    noElement: () => ((expected.noElement ?? []) as string[]).filter((tag) => !(is('reads words as markup')
      && parts.some((p) => Object.values(p.attributes).some((given) => (given ?? '').includes(`<${tag}`))))),
    sideways: () => longWords() && is('lets a long word push the page sideways'),
    inPlace: () => !(longWords() && is('lets a long word leave its place')),
    cutOff: () => (longWords() && is('cuts a long word off') ? parts.map(seenOf) : []),
    properties: () => parts.map((p) => (is('has no properties for its attributes') ? {} : Object.fromEntries(
      PROPERTIES.filter(([, name]) => value(p, name) !== undefined
        && !(name.endsWith('-label') && is('has no properties for its labels')))
        .map(([property, name]) => [property, name === 'heading-level' ? Number(value(p, name)) : value(p, name)]),
    ))),
  });

  /** How often a part's drawing has changed. */
  const drawn = () => parts.reduce((sum, p) => sum + p.drawings.length, 0);

  for (const s of steps) {
    const before = drawn();
    apply(s);
    turn();
    // Elements that are moved while drawing lose the focus.
    if (before > 0 && drawn() > before && is('moves the elements at the end of the turn')) focused = null;
    for (const item of parts.flatMap(elements)) {
      if (item.fresh && item.id === focused && is('moves a new element into place at the end of the turn')) focused = null;
      item.fresh = false;
    }
  }

  return { ...Object.fromEntries(Object.entries(observe()).map(([k, f]) => [k, f()])), readings };
}
