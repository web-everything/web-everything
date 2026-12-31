/**
 * A logic model of the status line. It draws nothing: it works out, from the steps of a case, what a driver would read
 * from a part that keeps the rules, or from one with a single fault. Every case takes the one path below, and every
 * fault is at work in every case.
 */
import type { ConformanceVector } from '../schema.js';

export const samples = [
  // LS-1: seen
  'does not show the text', 'reads the text as markup', 'keeps room for an empty line', 'takes no room although keep-room is set',
  'keeps the room when keep-room is taken away', 'does not take the words inside for the text',
  'shows the words inside beside the text', 'says the words inside although there is a text',
  'does not notice changed words inside', 'shows the words of say',
  // LS-2: said
  'sends no event', 'also says what the shared region took', 'sends an event that cannot be cancelled',
  'takes a hearing for a taking', 'says nothing without a shared region',
  'makes the visible line a live region', 'makes a region for each line', 'writes into a region made that moment',
  'says everything twice', 'sends another kind', 'gives every message a new tag',
  'sends no language', 'reads only the lang on the line itself', 'takes the language of the page for every line',
  'does not mark the words of its own region', 'leaves the last language on its region', 'names en where there is no language',
  'sends an empty language', 'keeps the language that the line began with', 'says the words again at a changed language',
  // LS-3: not said
  'says the first text', 'does not read say-first', 'says the same text again', 'keeps waiting words at an empty text',
  'says an empty text', 'says every change of one turn', 'does not take back from the shared region',
  'says words that came back', 'says words that came back within a turn', 'says words that came back after a rest',
  'says words that came back in the background', 'says words that came back behind a dialog',
  'compares only with the first words', 'takes words that no region wrote for unsaid',
  'does not begin anew when emptied', 'begins anew only when the words were written',
  'takes an emptying within a turn for an emptied line',
  // LS-4: other words
  'says the text although say is set', 'says say again when the text changes', 'does not notice a changed say',
  'takes an empty say for none', 'keeps say after it is taken away',
  // LS-5: redraw
  'does not read the key', 'says nothing for a new line with a known key', 'takes the waiting words of the old line for said',
  'forgets a key after five minutes', 'keeps only ten keys', 'keeps every key', 'does not tell of two lines with one key',
  'lets the second line of a key count', 'tells of two lines while one replaces the other',
  'does not read a changed key', 'takes a changed key one write at a time', 'tells of two lines while rows change places',
  'keeps the tag of the old key',
  // LS-6: it waits
  'does not wait for rest', 'does not count a key', 'does not count a press', 'does not count scrolling',
  'counts a mouse that moves', 'waits two seconds', 'waits half a second', 'keeps the first words that waited',
  'says all the words that waited', 'waits for ever while the reader is busy', 'starts the thirty seconds again at new words',
  'waits for rest without wait', 'says in the background', 'drops what waited in the background',
  'takes the reader for at rest when the first line comes',
  // LS-7: polite
  'speaks at once', 'speaks at once while something else is said', 'lets the words of one line replace another',
  // LS-8: without script
  'hides the words inside without script', 'shows the text without script',
  // LS-9: dialogs
  'hands the words of a dialog to the region outside', 'keeps the region of a dialog outside it',
  'says behind a dialog at once', 'says all that waited behind a dialog', 'drops what waited behind a dialog',
  'waits behind a dialog that is not modal', 'holds the words of the dialog too',
  'looks for dialogs only in the page itself',
  // PP-3: long words
  'lets a long word push the page sideways', 'lets a long word leave its place', 'cuts a long word off',
  // one case for each branch of a rule, and for each property
  'takes an empty text for none', 'takes no text that a script sets', 'takes no say that a script sets',
  'takes no sayFirst that a script sets', 'takes no key that a script sets', 'takes no wait that a script sets',
  'takes no keepRoom that a script sets', 'says say again when it is set again', 'keeps waiting words at an empty say',
  'does not begin anew when it has said nothing', 'says the text whenever say is taken away',
  'says the new words at a new key', 'counts only the uses since the line came',
  'misses a dialog that another part opened',
  // LS-10: the tone and its sign
  'marks a tone by colour alone', 'draws the same sign for every tone', 'gives a line without a tone the neutral sign',
  'tells the sign to assistive technology', 'keeps the sign when the tone is taken away', 'does not follow a changed tone',
  'takes an unknown tone for neutral', 'keeps the sign at an unknown tone', 'does not warn about an unknown tone',
  'warns about every tone', 'warns about the first unknown tone word only', 'draws a sign on an empty line',
  'says the words again at a changed tone', 'says a changed tone with a second voice',
  'takes back waiting words at a changed tone', 'says waiting words at once at a changed tone',
  'says the words of a new line with another tone',
  // LS-5 with LS-3: a new line that brings back what was said
  'keeps the waiting words when a new line brings back what was said',
] as const;
export type Sample = (typeof samples)[number];

/** The tone words that the parts share; each has a sign of its own. */
const TONES = ['neutral', 'info', 'success', 'warning', 'error'];

type Attributes = Record<string, string | boolean | null>;
type Spec = { id: string; attributes: Attributes; inside?: string; in?: 'dialog'; around?: string; properties?: Attributes };
type Step = {
  do: string; lines?: Spec[]; shared?: 'takes' | 'listens' | 'none'; dialog?: boolean | 'shadow'; room?: string; script?: string; lang?: null;
  on?: string; attributes?: Attributes; words?: string; steps?: Step[]; ms?: number; line?: Spec; order?: string;
  count?: number; modal?: boolean; kind?: string; of?: string[]; property?: string; to?: string | boolean | null; from?: 'part';
};
/** The attribute behind each property. */
const attributeOf = (property: string) => (
  property === 'sayFirst' ? 'say-first' : property === 'keepRoom' ? 'keep-room' : property);
type Waiting = { words: string; since: number; behind?: true; away?: true; rest?: true; again?: true };
type Line = {
  id: string; attributes: Attributes; inside?: string; dialog: boolean; tag: string; key?: string;
  /** The words for the voice that the line had last. */
  had: string;
  /** The words that the line gave a region last; the words it began with while it has given none. */
  told: string;
  first: string;
  around?: string;
  began?: string | null;
  /** What changed in this turn and has not been looked at. */
  dirty?: { say: string | undefined; touched: boolean; moved: boolean; emptied: boolean; sayTouched: boolean };
  /** When the line came into the page. */
  born: number;
  /** Under `say`: the text that the line had last. */
  text: string;
  waiting: Waiting[];
  /** What `say` was when last read, for a faulty part that keeps it. */
  keptSay?: string;
  /** The tone that the line began with, and the last one that it knew. */
  firstTone?: string | boolean | null;
  lastTone?: string;
  /** Whether the developer was told about a tone word of this line. */
};
type Kept = { had: string; told: string; waiting: Waiting[]; tone?: string };
type Region = { name: string; made: number; dialog: boolean; queue: { words: string; line: string; at: number; lang: string | null }[]; first?: boolean;
  /** The language mark that the region carries. */
  mark?: string | null;
};

/**
 * `heard`: a part may have heard the reader before the page had a line. Without that it takes the coming of the first
 * line for a use of the reader, so that its first second counts as busy. Both are right.
 * `reverse`: of lines whose words come to be said at one time, the last one in the page goes first. No rule gives an
 * order between them, so that is right too.
 */
export function runVector(vector: ConformanceVector, fault?: Sample, heard = false, reverse = false): Record<string, unknown> {
  const is = (sample: Sample) => fault === sample;
  const steps = vector.steps as unknown as Step[];
  const page = steps[0]!;
  const pageLang = page.lang === null ? null : 'en';
  let hadLine = false;
  /** What a region has written last, by tag. */
  const wrote = new Map<string, string>();
  const scripted = page.script !== 'not run';
  let now = 0;
  let used = -1_000_000;
  let away = false;
  let modal: boolean | null = null;
  let byPart = false;
  let warned = false;
  /** The unknown tone words that the developer was told of, each once. */
  const tonesTold = new Set<string>();
  const warn = () => {
    warned = true;
  };
  let made = 0;
  let lastSaid = -1_000_000;
  const lines: Line[] = [];
  let fresh: Line[] = [];
  const kept = new Map<string, Kept & { at: number }>();
  const regions: Region[] = [];
  let sharedQueue: { words: string; tag: string; at: number; lang: string | null }[] = [];
  const saidIn: (string | null)[] = [];
  const said: { words: string; from: string }[] = [];
  const politeness: string[] = [];
  const unheard: string[] = [];
  const sent: unknown[] = [];
  const tags: string[] = [];
  const readings: Record<string, unknown>[] = [];

  const has = (l: Line, name: string) => l.attributes[name] !== undefined && l.attributes[name] !== null;
  const textOf = (l: Line): string => {
    if (has(l, 'text') && !(l.attributes.text === '' && is('takes an empty text for none'))) return l.attributes.text as string;
    return is('does not take the words inside for the text') ? '' : l.inside ?? '';
  };
  const sayOf = (l: Line): string | undefined => {
    let say = has(l, 'say') ? (l.attributes.say as string) : undefined;
    if (is('keeps say after it is taken away')) say ??= l.keptSay;
    if (is('takes an empty say for none') && say === '') say = undefined;
    if (is('says the text although say is set')) say = undefined;
    return say;
  };
  const voice = (l: Line) => sayOf(l) ?? textOf(l);
  /** The nearest language of the line; `null`: none. */
  const langOf = (l: Line): string | null => {
    if (is('takes the language of the page for every line')) return pageLang;
    const itself = typeof l.attributes.lang === 'string' ? l.attributes.lang : undefined;
    if (is('reads only the lang on the line itself')) return itself ?? null;
    return itself ?? l.around ?? pageLang;
  };
  /** What the line puts into the event; `undefined`: nothing. */
  const langSent = (l: Line): string | undefined => {
    if (is('sends no language')) return undefined;
    const lang = is('keeps the language that the line began with') ? l.began ?? null : langOf(l);
    if (lang !== null) return lang;
    if (is('names en where there is no language')) return 'en';
    return is('sends an empty language') ? '' : undefined;
  };
  const lineOf = (id: string) => lines.find((l) => l.id === id);

  /** The tone of the line, as one of the shared words; empty: none. */
  const toneOf = (l: Line): string => (TONES.includes(l.attributes.tone as string) ? (l.attributes.tone as string) : '');
  /** A tone word was written to the line: a right part remembers it, and tells the developer of one it does not know. */
  const toneWritten = (l: Line) => {
    const word = l.attributes.tone;
    if (toneOf(l)) l.lastTone = toneOf(l);
    if (typeof word !== 'string') return;
    if (is('warns about every tone')) {
      if (!toneOf(l)) tonesTold.add(word);
      return warn();
    }
    if (toneOf(l) || is('does not warn about an unknown tone')) return;
    if (tonesTold.size && is('warns about the first unknown tone word only')) return;
    tonesTold.add(word);
    warn();
  };
  /** The tone whose sign is drawn beside the words; `other`: a sign of no tone; empty: none. */
  const signOf = (l: Line): string => {
    if (!scripted || (seenOf(l) === '' && !is('draws a sign on an empty line'))) return '';
    const word = is('does not follow a changed tone') ? l.firstTone : l.attributes.tone;
    let sign = '';
    if (TONES.includes(word as string)) sign = word as string;
    else if (word === undefined || word === null) {
      if (is('keeps the sign when the tone is taken away')) sign = l.lastTone ?? '';
      else if (is('gives a line without a tone the neutral sign')) sign = 'neutral';
    } else if (is('takes an unknown tone for neutral')) sign = 'neutral';
    else if (is('keeps the sign at an unknown tone')) sign = l.lastTone ?? '';
    if (is('marks a tone by colour alone')) return '';
    return sign && is('draws the same sign for every tone') ? 'other' : sign;
  };

  const readAsMarkup = (words: string) => words.split('<')
    .map((piece, i) => (i === 0 ? piece : piece.slice(piece.indexOf('>') + 1))).join('');
  const seenOf = (l: Line): string => {
    if (!scripted) {
      if (is('hides the words inside without script')) return '';
      return is('shows the text without script') && has(l, 'text') ? (l.attributes.text as string) : l.inside ?? '';
    }
    let words = is('does not show the text') && has(l, 'text') ? '' : textOf(l);
    if (is('shows the words of say') && words === '') words = sayOf(l) ?? '';
    if (is('shows the words inside beside the text') && has(l, 'text') && l.inside) words = `${words} ${l.inside}`;
    return is('reads the text as markup') ? readAsMarkup(words) : words;
  };

  /** A region writes words: that is when they are said. */
  const write = (words: string, from: 'own' | 'shared', dialog: boolean, lang: string | null) => {
    const assertive = is('speaks at once') || (is('speaks at once while something else is said') && now - lastSaid < 1000);
    for (let n = is('says everything twice') ? 2 : 1; n > 0; n--) {
      said.push({ words, from });
      saidIn.push(lang);
      politeness.push(assertive ? 'assertive' : 'polite');
      if (modal === true && !dialog) unheard.push(words);
    }
    lastSaid = now;
  };

  const ownRegion = (l: Line): Region => {
    const inDialog = l.dialog && modal === true && !is('keeps the region of a dialog outside it');
    const name = `${inDialog ? 'dialog' : 'page'}${is('makes a region for each line') ? `-${l.id}` : ''}`;
    let region = regions.find((r) => r.name === name);
    if (!region) {
      region = { name, made: now, dialog: inDialog, queue: [] };
      regions.push(region);
    }
    return region;
  };

  /** The line hands its words on: to the shared region if that takes them, else to a region of the lines. */
  const send = (l: Line, words: string) => {
    const inDialog = l.dialog && modal === true;
    let taken = false;
    if (!is('sends no event') && !(inDialog && !is('hands the words of a dialog to the region outside'))) {
      const cancelable = !is('sends an event that cannot be cancelled');
      const bubbles = true;
      const tag = is('gives every message a new tag') ? `${l.tag}#${++made}` : l.tag;
      if (page.shared !== 'none') {
        if (!tags.includes(tag)) tags.push(tag);
        const lang = langSent(l);
        sent.push({
          kind: is('sends another kind') ? 'status' : 'count', words, tag: tags.indexOf(tag) + 1, bubbles, cancelable,
          ...(lang === undefined ? {} : { lang }),
        });
        if (page.shared === 'takes') {
          sharedQueue = sharedQueue.filter((m) => m.tag !== tag);
          // The shared region marks a message that has a language; without one the words take the page's.
          if (words !== '') sharedQueue.push({ words, tag, at: now + 150, lang: lang ?? pageLang });
          taken = cancelable;
        }
        if (is('takes a hearing for a taking')) taken = true;
      }
    }
    if (taken && !is('also says what the shared region took')) return;
    if (words === '' && !is('says an empty text')) {
      for (const region of regions) region.queue = region.queue.filter((q) => q.line !== l.tag);
      return;
    }
    if (is('says nothing without a shared region')) return;
    const region = ownRegion(l);
    if (is('lets the words of one line replace another')) region.queue = [];
    else if (!is('says every change of one turn') && !is('says all the words that waited')
      && !is('says all that waited behind a dialog')) region.queue = region.queue.filter((q) => q.line !== l.tag);
    region.queue.push({
      words, line: l.tag, at: is('writes into a region made that moment') ? now : Math.max(now, region.made + 150),
      lang: is('does not mark the words of its own region') ? null : langSent(l) ?? null,
    });
  };

  const rested = (l: Line, waiting: Waiting): boolean => {
    const waits = (l.attributes.wait === 'idle' || is('waits for rest without wait')) && !is('does not wait for rest');
    if (!waits) return true;
    if (away && !is('says in the background')) {
      waiting.away = true;
      return false;
    }
    if (used < l.born && is('counts only the uses since the line came')) return true;
    const rest = is('waits two seconds') ? 2000 : is('waits half a second') ? 500 : 1000;
    if (now - used >= rest) return true;
    return !is('waits for ever while the reader is busy') && now - waiting.since >= 30_000;
  };

  /** Whether the words are those that the line gave a region last, so that nothing is left to say. */
  const cameBack = (l: Line, waiting: Waiting): boolean => {
    if (waiting.again || is('says words that came back')) return false;
    if (is('takes words that no region wrote for unsaid')) return waiting.words === (wrote.get(l.tag) ?? l.first);
    if (waiting.behind && is('says words that came back behind a dialog')) return false;
    if (waiting.away && is('says words that came back in the background')) return false;
    if (waiting.rest && is('says words that came back after a rest')) return false;
    if (is('compares only with the first words')) return waiting.words === l.first && l.told === l.first;
    return waiting.words === l.told;
  };

  /** Everything whose time has come. */
  const run = () => {
    for (const l of reverse ? [...lines].reverse() : lines) {
      const [first] = l.waiting;
      if (!first) continue;
      const behind = modal !== null && !l.dialog && !(byPart && is('misses a dialog that another part opened'))
        && (modal || is('waits behind a dialog that is not modal')) && !is('says behind a dialog at once')
        && !(page.dialog === 'shadow' && is('looks for dialogs only in the page itself'));
      const held = l.dialog && modal === true && is('holds the words of the dialog too');
      if (behind) first.behind = true;
      if (behind || held) continue;
      if (!rested(l, first)) {
        first.rest = true;
        continue;
      }
      const out = l.waiting;
      l.waiting = [];
      for (const w of out) {
        if (cameBack(l, w)) continue;
        l.told = w.words;
        send(l, w.words);
      }
      keep(l);
    }
    for (const message of sharedQueue.filter((m) => m.at <= now)) {
      write(message.words, 'shared', false, message.lang);
      wrote.set(message.tag, message.words);
    }
    sharedQueue = sharedQueue.filter((m) => m.at > now);
    for (const region of regions) {
      for (const q of region.queue.filter((one) => one.at <= now)) {
        region.first ??= now - region.made >= 150;
        if (q.lang !== null || !is('leaves the last language on its region')) region.mark = q.lang;
        // Words without a mark take the language of the page.
        write(q.words, 'own', region.dialog, region.mark ?? pageLang);
        wrote.set(q.line, q.words);
      }
      region.queue = region.queue.filter((one) => one.at > now);
    }
  };

  const keep = (l: Line) => {
    if (l.key === undefined) return;
    kept.delete(l.key);
    kept.set(l.key, { had: l.had, told: l.told, waiting: l.waiting, tone: toneOf(l), at: now });
    trim();
  };
  const trim = () => {
    const most = is('keeps only ten keys') ? 10 : is('keeps every key') ? Infinity : 100;
    while (kept.size > most) kept.delete(kept.keys().next().value as string);
  };

  /** Words that the line now has for the voice, and did not say yet. */
  const want = (l: Line, words: string) => {
    if (words === '' && !is('says an empty text')) {
      if (is('keeps waiting words at an empty text')) return;
      if (sayOf(l) === '' && is('keeps waiting words at an empty say')) return;
      // An emptied line begins anew: empty is what it gave last.
      if (!is('does not begin anew when emptied') && !(l.told === l.first && is('does not begin anew when it has said nothing'))
        && !(is('begins anew only when the words were written') && wrote.get(l.tag) !== l.told)) l.told = '';
      l.waiting = [];
      for (const region of regions) region.queue = region.queue.filter((q) => q.line !== l.tag);
      if (sharedQueue.some((m) => m.tag === l.tag) && !is('does not take back from the shared region')) send(l, '');
      return;
    }
    const [first] = l.waiting;
    const since = first && !is('starts the thirty seconds again at new words') ? first.since : now;
    if (first && is('keeps the first words that waited')) return;
    if (first && (is('says all the words that waited') || (first.behind && is('says all that waited behind a dialog')))) {
      l.waiting.push({ words, since });
    } else {
      l.waiting = [{
        words, since, ...(first?.behind ? { behind: true as const } : {}), ...(first?.away ? { away: true as const } : {}),
        ...(first?.rest ? { rest: true as const } : {}),
      }];
    }
  };

  /** For a faulty part: words to be said although they are what was said last. */
  const wantAgain = (l: Line, words: string) => {
    want(l, words);
    const last = l.waiting.at(-1);
    if (last) last.again = true;
  };

  const connect = (spec: Spec): Line => {
    const attributes: Attributes = { ...spec.attributes };
    for (const [property, value] of Object.entries(spec.properties ?? {})) {
      if (!is(`takes no ${property} that a script sets` as Sample)) attributes[attributeOf(property)] = value;
    }
    const given = attributes.key;
    const l: Line = {
      id: spec.id, attributes, born: now, inside: spec.inside, dialog: spec.in === 'dialog',
      tag: `line-${spec.id}`, key: typeof given === 'string' && !is('does not read the key') ? given : undefined,
      had: '', told: '', first: '', around: spec.around, text: '', waiting: [], firstTone: attributes.tone,
    };
    toneWritten(l);
    if (!hadLine && !heard && !is('takes the reader for at rest when the first line comes')) used = now;
    hadLine = true;
    lines.push(l);
    fresh.push(l);
    return l;
  };

  /** A new line takes over what its key had; this is done when the turn ends. */
  const begin = (l: Line, rekeyed = false) => {
    if (l.key !== undefined && lines.some((o) => o !== l && !fresh.includes(o) && o.key === l.key)) {
      if (!is('does not tell of two lines with one key')) warn();
      if (is('lets the second line of a key count')) kept.delete(l.key);
      else l.key = undefined;
    }
    if (l.key !== undefined && !(rekeyed && is('keeps the tag of the old key'))) l.tag = `key-${l.key}`;
    const last = l.had;
    l.had = voice(l);
    l.told = l.had;
    l.first = l.had;
    l.began = langOf(l);
    l.text = textOf(l);
    l.keptSay = sayOf(l);
    let before = l.key === undefined ? undefined : kept.get(l.key);
    if (before && is('forgets a key after five minutes') && now - before.at > 300_000) before = undefined;
    if (before) {
      l.told = before.told;
      l.waiting = before.waiting;
      if (is('takes the waiting words of the old line for said')) {
        l.told = before.waiting.at(-1)?.words ?? before.told;
        l.waiting = [];
      }
      /* What the new line says is what was said last: the older words that waited are no longer what it says. */
      if (l.told === l.had && !is('keeps the waiting words when a new line brings back what was said')) l.waiting = [];
      if (l.told !== l.had && !is('says nothing for a new line with a known key')) want(l, l.had);
      else if (is('says the same text again') && l.had) wantAgain(l, l.had);
      else if (is('says the words of a new line with another tone') && before.tone !== toneOf(l) && l.had) wantAgain(l, l.had);
    } else if (rekeyed && l.had !== last && is('says the new words at a new key')) {
      wantAgain(l, l.had);
    } else if (is('says the first text') || (has(l, 'say-first') && !is('does not read say-first'))) {
      // The first words are to be said: there is nothing yet that they could repeat.
      l.told = '';
      if (l.had) want(l, l.had);
    }
    keep(l);
  };

  /** What changed: a line with another key begins anew; each other line looks at its words. */
  const settle = () => {
    const rekeyed: Line[] = [];
    for (const l of lines) {
      if (!l.dirty || fresh.includes(l)) continue;
      const given = l.attributes.key;
      const next = typeof given === 'string' && !is('does not read the key') ? given : undefined;
      if (next !== l.key && l.had !== undefined && given !== undefined && !is('does not read a changed key')) {
        if (is('tells of two lines while rows change places') && lines.some((o) => o !== l && o.key === next)) warn();
        l.key = next;
        l.waiting = [];
        l.dirty = undefined;
        rekeyed.push(l);
      }
    }
    fresh.push(...rekeyed);
    for (const l of rekeyed) {
      fresh = fresh.filter((o) => o !== l);
      // Until this one has its new key, the others that wait for theirs do not count.
      begin(l, true);
    }
    for (const l of lines) {
      if (!l.dirty) continue;
      const before = l.dirty;
      l.dirty = undefined;
      changed(l, before, before.touched);
    }
  };

  /** The end of a turn: new lines begin, and each line looks at what changed. */
  const turn = () => {
    if (scripted) {
      settle();
      // Lines that begin in one turn are taken in the order of the page; each counts for the next.
      while (fresh.length) {
        const [l] = fresh;
        fresh = fresh.slice(1);
        begin(l!);
      }
    }
    run();
  };

  const changed = (
    l: Line, before: { say: string | undefined; moved: boolean; emptied: boolean; sayTouched: boolean }, touched: boolean,
  ) => {
    if (!scripted) return;
    const words = voice(l);
    const text = textOf(l);
    if (before.emptied && words !== '' && is('takes an emptying within a turn for an emptied line')) wantAgain(l, words);
    else if (words !== l.had) {
      if (!(is('does not notice a changed say') && before.say !== sayOf(l))) want(l, words);
    } else if (touched && is('says the same text again') && words !== '') wantAgain(l, words);
    else if (before.sayTouched && words !== '' && sayOf(l) !== undefined && is('says say again when it is set again')) wantAgain(l, words);
    else if (before.say !== undefined && sayOf(l) === undefined && words !== '' && is('says the text whenever say is taken away')) {
      wantAgain(l, words);
    }
    else if (before.moved && is('says words that came back within a turn')) wantAgain(l, words);
    else if (text !== l.text && sayOf(l) !== undefined && is('says say again when the text changes')) wantAgain(l, words);
    l.had = words;
    l.text = text;
    l.keptSay = sayOf(l) ?? l.keptSay;
    keep(l);
  };

  /** What a faulty part does with the words when the tone changes; a right one does nothing. */
  const toneChanged = (l: Line) => {
    if (is('says the words again at a changed tone')) wantAgain(l, voice(l));
    if (is('says a changed tone with a second voice')) write(voice(l), 'own', false, langOf(l));
    if (is('takes back waiting words at a changed tone')) {
      l.waiting = [];
      for (const region of regions) region.queue = region.queue.filter((q) => q.line !== l.tag);
      sharedQueue = sharedQueue.filter((m) => m.tag !== l.tag);
    }
    if (is('says waiting words at once at a changed tone')) {
      const out = l.waiting;
      l.waiting = [];
      for (const w of out) {
        l.told = w.words;
        send(l, w.words);
      }
    }
  };

  const apply = (s: Step) => {
    if (s.do === 'set') {
      if (!is(`takes no ${s.property} that a script sets` as Sample)) {
        apply({ do: 'change', on: s.on, attributes: { [attributeOf(s.property!)]: s.to ?? null } });
      }
    } else if (s.do === 'change' || s.do === 'inside') {
      const l = lineOf(s.on!);
      if (!l) return;
      const before = { say: sayOf(l) };
      const toneBefore = l.attributes.tone ?? null;
      if (s.do === 'change') {
        for (const [name, value] of Object.entries(s.attributes!)) {
          if (name === 'keep-room' && value === null && is('keeps the room when keep-room is taken away')) continue;
          l.attributes[name] = value;
        }
      } else if (!is('does not notice changed words inside')) {
        l.inside = s.words;
        if (has(l, 'text') && is('says the words inside although there is a text')) want(l, s.words!);
      }
      l.dirty = {
        say: l.dirty ? l.dirty.say : before.say,
        touched: (l.dirty?.touched ?? false) || (s.attributes !== undefined && 'text' in s.attributes),
        moved: (l.dirty?.moved ?? false) || (l.had !== undefined && voice(l) !== l.had),
        emptied: (l.dirty?.emptied ?? false) || voice(l) === '',
        sayTouched: (l.dirty?.sayTouched ?? false) || (s.attributes !== undefined && 'say' in s.attributes),
      };
      if (s.attributes && 'lang' in s.attributes && is('says the words again at a changed language')) wantAgain(l, voice(l));
      if (s.attributes && 'tone' in s.attributes) {
        toneWritten(l);
        if ((l.attributes.tone ?? null) !== toneBefore) toneChanged(l);
      }
    } else if (s.do === 'together') {
      for (const inner of s.steps!) {
        apply(inner);
        if (is('says every change of one turn')) { settle(); run(); }
        else if (is('takes a changed key one write at a time')) settle();
      }
    } else if (s.do === 'pass') {
      for (let left = s.ms!; left > 0; left -= 50) {
        now += 50;
        run();
      }
    } else if (s.do === 'key') {
      if (!is('does not count a key') && (hadLine || heard)) used = now;
    }
    else if (s.do === 'press') { if (!is('does not count a press') && (hadLine || heard)) used = now; }
    else if (s.do === 'scroll') { if (!is('does not count scrolling') && (hadLine || heard)) used = now; }
    else if (s.do === 'move') { if (is('counts a mouse that moves') && (hadLine || heard)) used = now; }
    else if (s.do === 'background') away = true;
    else if (s.do === 'return') {
      away = false;
      if (is('drops what waited in the background')) for (const l of lines) l.waiting = [];
    } else if (s.do === 'remove') {
      const at = lines.findIndex((l) => l.id === s.on);
      if (at >= 0) lines.splice(at, 1);
    } else if (s.do === 'add') connect(s.line!);
    else if (s.do === 'rebuild') {
      const at = lines.findIndex((l) => l.id === s.on);
      const added = connect(s.line!);
      if (at < 0) return;
      if (is('tells of two lines while one replaces the other') && s.order === 'new-first' && added.key !== undefined) {
        warn();
      }
      lines.splice(at, 1);
    } else if (s.do === 'otherKeys') {
      /* One after another, each a line like any other: the turn ends when it is in, and again when it is out. */
      for (let n = 0; n < s.count!; n++) {
        const temporary = connect({ id: `other-${n}`, attributes: { key: `other-${n}` } });
        turn();
        lines.splice(lines.indexOf(temporary), 1);
        turn();
      }
    } else if (s.do === 'openDialog') { modal = s.modal!; byPart = s.from === 'part'; }
    else if (s.do === 'closeDialog') {
      modal = null;
      if (is('drops what waited behind a dialog')) {
        for (const l of lines) l.waiting = l.waiting.filter((w) => !w.behind);
      }
    } else if (s.do === 'other') {
      if (page.shared === 'takes') sharedQueue.push({ words: s.words!, tag: 'other', at: now + 150, lang: pageLang });
    } else if (s.do === 'read') {
      const view = observe();
      readings.push(Object.fromEntries(s.of!.map((k) => [k, view[k]!()])));
    }
  };

  /** The element names that the part made from a text of the page. */
  const made_ = () => (is('reads the text as markup')
    ? lines.flatMap((l) => [...textOf(l).matchAll(/<([a-z]+)>/g)].map((found) => found[1])) : []);
  const madeEver = new Set<string | undefined>();
  const long = () => lines.some((l) => seenOf(l).split(' ').some((word) => word.length > 40));
  const observe = (): Record<string, () => unknown> => ({
    seen: () => lines.map(seenOf),
    takesRoom: () => lines.map((l) => seenOf(l) !== ''
      ? true
      : has(l, 'keep-room') ? !is('takes no room although keep-room is set') : is('keeps room for an empty line')),
    said: () => said.map((s) => ({ ...s })),
    saidByWords: () => said.map((s) => ({ ...s })).sort((a, b) => (
      a.words === b.words ? Number(a.from > b.from) - Number(a.from < b.from) : a.words < b.words ? -1 : 1)),
    saidIn: () => [...saidIn],
    politeness: () => [...politeness],
    sent: () => [...sent],
    lineLive: () => is('makes the visible line a live region'),
    regions: () => regions.length,
    emptyFirst: () => regions.filter((r) => r.first !== undefined).map((r) => r.first),
    unheard: () => [...unheard],
    warned: () => warned,
    tonesTold: () => [...tonesTold],
    sign: () => lines.map(signOf),
    signsApart: () => lines.every((a) => lines.every((b) => toneOf(a) === toneOf(b) || signOf(a) !== signOf(b))),
    told: () => lines.map((l) => (signOf(l) && is('tells the sign to assistive technology')
      ? `${signOf(l)} ${seenOf(l)}` : seenOf(l))),
    noElement: () => (((vector.expect as Record<string, unknown>).noElement ?? []) as string[])
      .filter((tag) => !madeEver.has(tag)),
    sideways: () => long() && is('lets a long word push the page sideways'),
    inPlace: () => !(long() && is('lets a long word leave its place')),
    cutOff: () => (long() && is('cuts a long word off') ? lines.map(seenOf) : []),
  });
  const note = () => { for (const tag of made_()) madeEver.add(tag); };

  for (const spec of page.lines!) connect(spec);
  turn();
  note();
  for (const s of steps.slice(1)) {
    apply(s);
    turn();
    note();
  }

  return { ...Object.fromEntries(Object.entries(observe()).map(([k, f]) => [k, f()])), readings };
}
