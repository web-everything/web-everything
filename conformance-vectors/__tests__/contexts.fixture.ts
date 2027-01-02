/**
 * A logic model of contexts on a page. It draws nothing: it works out, from the steps of a case, what a driver would read
 * from a build that keeps the rules, or from one with a single fault. Every case takes the one path below, and every
 * fault is at work in every case.
 */
import type { ConformanceVector } from '../schema.js';

export const samples = [
  // CX-1: nearest provider
  'takes the farthest provider', 'starts at the box above the reader', 'stops at the nearest context of any name',
  'does not leave a shadow root', 'does not leave a closed shadow root', 'takes a missing member from further out',
  // CX-2: a new value tells
  'draws nothing after assign', 'draws nothing after set', 'never draws an attribute again', 'never looks at a condition again',
  'never looks at a list again', 'tells no script at assign', 'tells no script at set', 'notices a change inside',
  'compares a new value with the object it holds',
  // CX-3: one redraw
  'draws at each assignment', 'draws at every set', 'draws the first value of a go only', 'draws at the next frame and not within one wait',
  'tells a script the last value of a go only', 'tells a script only after a wait',
  'tells a script of a set only after a wait',
  // CX-4: only what changed
  'writes every text again', 'writes every attribute again', 'puts a new text node for the same words',
  'makes what a condition holds anew', 'draws the whole page anew',
  // CX-5: rows
  'makes every row anew', 'keeps rows by place although there is a key', 'takes a member as a key where none is named',
  'leaves a changed item of a kept row as it was', 'leaves kept rows in their old order', 'uses a gone row for a new key',
  'keeps a row whose key is gone', 'loses the focus when a row moves', 'loses what was typed when a row moves',
  'adds no row after the first drawing',
  'takes the member id as the key whatever the list names',
  // CX-6: the page moves
  'hears nothing from a provider that no text read at first', 'forgets a reader that was left with no provider',
  'keeps the provider after a move', 'leaves a script with the first provider it had', 'does not notice a provider put between',
  'does not notice a replaced provider', 'does not notice a provider taken away', 'does not draw when a provider is taken away',
  'takes back a provider that was taken away when it gets a value',
  'tells a subscriber of one context of every context of that name', 'ends a subscriber of one context when the page moves',
  'keeps the last text with none left',
  'keeps the last attribute with none left', 'keeps what a condition held with none left', 'keeps the rows with none left',
  // CX-7: paths
  'reads the member value as the whole value', 'shows the path for a missing member', 'keeps the old words when a member goes',
  'tells nothing about a missing member', 'tells about a missing member at each place',
  'tells about a missing member at each drawing', 'tells with the data in it', 'tells about a deeper member too',
  'tells the data in a second message',
  'tells the old value when a member goes', 'tells the old value when the first member of a path goes',
  'reads no member further down', 'reads a member further down only once',
  // CX-8: a value is text
  'lets a data address pass', 'lets a vbscript address pass', 'refuses only the addresses that run a script',
  'reads a text from set as markup', 'checks no address from set',
  'reads a text as markup', 'lets any address pass', 'knows a script address only as written in small letters',
  'reads the first text as markup', 'only trims a script address', 'checks addresses only after the first drawing',
  'checks no address in a row',
  'reads the first row text as markup', 'reads an updated row text as markup',
  'reads the first conditional text as markup', 'reads an updated conditional text as markup',
  'removes only the first address control character',
  'removes only one of each address control character',
  'checks no address on first conditional drawing', 'checks no address on conditional update',
  'leaves an empty address where it refuses one',
  'refuses every address', 'keeps the old address when it refuses one',
  // CX-9: letting go
  'still tells the script of a row that went', 'still tells the script of a condition that went',
  'still tells the script of a box that was taken out', 'still writes into what left the page', 'does not stop',
  'stops every subscriber at one stop', 'finishes the go for one that stopped itself',
  'tells one that another has just stopped', 'calls the subscribers of one context from a copy of the list',
  // CX-10: asking
  'gives a script the farthest provider', 'gives a script the first provider it found for a name', 'does not leave a shadow root for a script', 'loads once for each that asks',
  'loads again for one that asks later', 'gives nothing to a second that asks while it loads',
  'gives a second that asks the one now loading under that name', 'gives nothing where nobody has it', 'fails without the name',
] as const;
export type Sample = (typeof samples)[number];

type Box = {
  box: string; text?: string; attribute?: { name: string; path: string }; when?: { path: string; boxes: Box[] };
  list?: { path: string; key?: string; row: Box[] }; field?: true; shadow?: 'open' | 'closed'; mark?: true | 'text'; boxes?: Box[];
};
type Value = Record<string, unknown>;
type Context = { id: string; name: string; at: string; value: Value; loadedWhenAsked?: boolean; attached: boolean; loaded?: boolean };
type Row = { key: unknown; nodes: Drawn[] };
type Drawn = {
  spec: Box; parent?: Drawn; name: string; item?: Value; boxes: Drawn[]; held: Drawn[] | null; rows: Row[];
  text: string; node: number; attr: string | null; writes: number; typed: string; gone: boolean; drawn: boolean;
  pinned?: Map<string, Context>; way?: 'row' | 'condition' | 'box'; deaf?: boolean;
};
type Sub = { id: string; as: string; from?: Drawn; to?: Context; path: string; stopped: boolean; first?: Context; stops?: string };
type Step = {
  do: string; page?: Box; contexts?: Omit<Context, 'attached'>[]; values?: { context: string; value: Value }[]; until?: 'wait' | 'nothing'; of?: string[];
  context?: string; member?: string; value?: unknown; box?: string; to?: string; id?: string; name?: string; at?: string;
  words?: string; from?: string | string[]; path?: string; as?: string; whenTold?: { stop: string };
};

const copy = <T>(value: T): T => (value === undefined ? value : JSON.parse(JSON.stringify(value)) as T);
const plain = (words: string) => words.split('<').map((part, i) => (i ? part.slice(part.indexOf('>') + 1) : part)).join('');

export function runVector(vector: ConformanceVector, fault?: Sample): Record<string, unknown> {
  const is = (name: Sample) => fault === name;
  const contexts: Context[] = [];
  const subs: Sub[] = [];
  const calls: Record<string, unknown[]> = {};
  const asked: Record<string, unknown>[] = [];
  const told: { namesIt: boolean; message: string }[] = [];
  const toldOf = new Set<string>();
  const left: Drawn[] = [];
  const marks: { name: string; at: Drawn; node: number; text: boolean }[] = [];
  let loads = 0;
  let focused: Drawn | undefined;
  let selection: { at: Drawn; node: number; writes: number } | undefined;
  let count = 0;
  let root: Drawn | undefined;
  const readings: Record<string, unknown>[] = [];
  const given = new Set<string>();
  /** Every string of a value, however deep it stands. */
  const keep = (value: unknown): void => {
    if (typeof value === 'string') given.add(value);
    else if (typeof value === 'object' && value !== null) Object.values(value).forEach(keep);
  };

  // The page.
  const make = (spec: Box, parent?: Drawn, item?: Value): Drawn => {
    const made: Drawn = {
      spec, name: spec.box, boxes: [], held: null, rows: [], text: '', node: ++count, attr: null, writes: 0, typed: '',
      gone: false, drawn: false, ...(parent ? { parent } : {}), ...(item ? { item } : {}),
    };
    made.boxes = (spec.boxes ?? []).map((inner) => make(inner, made, item));
    return made;
  };
  const inner = (at: Drawn): Drawn[] => [...at.boxes, ...(at.held ?? []), ...at.rows.flatMap((r) => r.nodes)];
  const all = (at: Drawn): Drawn[] => [at, ...inner(at).flatMap(all)];
  const find = (name: string): Drawn => {
    const found = all(root!).find((one) => one.name === name);
    if (!found) throw new Error(`no box ${name}`);
    return found;
  };
  const leave = (at: Drawn, way: 'row' | 'condition' | 'box') => {
    for (const one of all(at)) {
      one.gone = true;
      one.way = way;
      left.push(one);
      if (focused === one) focused = undefined;
    }
  };

  // Providers and paths.
  const up = (at: Drawn, forScript: boolean): Drawn | undefined => {
    const shadow = at.parent?.spec.shadow;
    if (shadow && (is('does not leave a shadow root') || (is('does not leave a closed shadow root') && shadow === 'closed'))) {
      return undefined;
    }
    if (shadow && forScript && is('does not leave a shadow root for a script')) return undefined;
    return at.parent;
  };
  const provider = (reader: Drawn, name: string, forScript = false): Context | undefined => {
    const pinned = reader.pinned?.get(name);
    if (pinned) return pinned;
    const found: Context[] = [];
    let at: Drawn | undefined = is('starts at the box above the reader') ? up(reader, forScript) : reader;
    while (at) {
      const here = contexts.filter((c) => c.attached && c.at === at!.spec.box);
      const named = here.filter((c) => c.name === name).at(-1);
      if (named) found.push(named);
      else if (here.length && is('stops at the nearest context of any name')) break;
      at = up(at, forScript);
    }
    const farthest = is('takes the farthest provider') || (forScript && is('gives a script the farthest provider'));
    return farthest ? found.at(-1) : found[0];
  };
  let drawingSet = false;
  type Read = { ctx?: Context; value?: unknown; missing?: string; deeper?: boolean; none?: boolean };
  const read = (reader: Drawn, path: string, forScript = false): Read => {
    const [head = '', ...members] = path.split('.');
    const ctx = head === 'item' ? undefined : provider(reader, head, forScript);
    if (head !== 'item' && !ctx) return { none: true };
    let value: unknown = head === 'item' ? reader.item : ctx!.value;
    for (const [i, member] of members.entries()) {
      if (member === 'value' && is('reads the member value as the whole value')) return { ...(ctx ? { ctx } : {}), value };
      const has = typeof value === 'object' && value !== null && member in value;
      if (!has && i === 0 && is('takes a missing member from further out')) {
        const further = contexts.filter((c) => c.attached && c.name === head && c !== ctx && member in c.value).at(-1);
        if (further) return { ctx: further, value: further.value[member] };
      }
      if (!has || (i > 0 && (is('reads no member further down') || (reader.drawn && is('reads a member further down only once'))))) {
        return { ...(ctx ? { ctx } : {}), missing: member, deeper: i > 0 };
      }
      value = (value as Value)[member];
    }
    return { ...(ctx ? { ctx } : {}), value };
  };
  const tell = (reader: Drawn, got: Read) => {
    if (got.missing !== undefined && is('tells the data in a second message')) told.push({ namesIt: false, message: `it holds ${JSON.stringify(got.ctx?.value)}` });
    if (got.missing === undefined || (got.deeper && !is('tells about a deeper member too'))) return;
    if (is('tells nothing about a missing member')) return;
    const key = `${got.ctx?.id}.${got.missing}${is('tells about a missing member at each place') ? `#${reader.node}` : ''}`;
    if (toldOf.has(key) && !is('tells about a missing member at each drawing')) return;
    toldOf.add(key);
    told.push({ namesIt: true, message: `no member ${got.missing}${is('tells with the data in it') ? ` in ${JSON.stringify(got.ctx?.value)}` : ''}` });
  };
  const shown = (got: Read, path: string): string | null => {
    if (got.missing !== undefined) return is('shows the path for a missing member') ? path : null;
    if (got.value === undefined || got.value === null) return null;
    return typeof got.value === 'string' ? got.value : JSON.stringify(got.value);
  };

  // Drawing.
  const inBranch = (at: Drawn, kind: 'row' | 'condition'): boolean => {
    const parent = at.parent;
    if (!parent) return false;
    return (kind === 'row' ? parent.rows.some((row) => row.nodes.includes(at)) : Boolean(parent.held?.includes(at)))
      || inBranch(parent, kind);
  };
  /** A build that lets a reader go for good once it finds no provider. */
  const lose = (at: Drawn, got: Read) => {
    if (got.none && is('forgets a reader that was left with no provider')) at.deaf = true;
  };
  const setText = (at: Drawn, words: string) => {
    if (words !== at.text) {
      at.text = words;
      if (words !== '') at.writes += 1;
    } else if (words !== '' && at.drawn) {
      if (is('writes every text again')) at.writes += 1;
      if (is('puts a new text node for the same words')) {
        at.writes += 1;
        at.node = ++count;
      }
    }
  };
  const drawText = (at: Drawn) => {
    const path = at.spec.text!;
    if (at.deaf) return;
    const got = read(at, path);
    tell(at, got);
    lose(at, got);
    if (got.missing !== undefined && at.drawn && at.text !== '' && (is('tells the old value when a member goes')
      || (!got.deeper && is('tells the old value when the first member of a path goes')))) {
      told.push({ namesIt: false, message: `it was ${at.text}` });
    }
    if (got.none && is('keeps the last text with none left')) return;
    if (got.missing !== undefined && is('keeps the old words when a member goes') && at.drawn) return;
    const words = shown(got, path) ?? '';
    const markup = is('reads a text as markup') || (drawingSet && is('reads a text from set as markup')) || (!at.drawn && is('reads the first text as markup'))
      || (inBranch(at, 'row') && (at.drawn ? is('reads an updated row text as markup') : is('reads the first row text as markup')))
      || (inBranch(at, 'condition') && (at.drawn ? is('reads an updated conditional text as markup') : is('reads the first conditional text as markup')));
    setText(at, markup ? plain(words) : words);
  };
  const refused = (address: string) => {
    const scheme = /^[^/?#:]*(?=:)/.exec(address)?.[0];
    if (scheme === undefined || ['http', 'https', 'mailto', 'tel'].includes(scheme.toLowerCase())) return false;
    if (is('lets a data address pass')) return scheme.toLowerCase() !== 'data';
    if (is('lets a vbscript address pass')) return scheme.toLowerCase() !== 'vbscript';
    // The fault of looking for one word only, as it is written.
    if (is('knows a script address only as written in small letters')) return ['javascript', 'data', 'vbscript'].includes(scheme);
    // A build that refuses by a list of words can miss a disguised one; one that allows by a list can't.
    const byWords = is('refuses only the addresses that run a script') || is('only trims a script address')
      || is('removes only the first address control character') || is('removes only one of each address control character');
    return byWords ? ['javascript', 'data', 'vbscript'].includes(scheme.toLowerCase()) : true;
  };
  const drawAttribute = (at: Drawn) => {
    const { name, path } = at.spec.attribute!;
    if ((at.drawn && is('never draws an attribute again')) || at.deaf) return;
    const got = read(at, path);
    tell(at, got);
    lose(at, got);
    if (got.none && is('keeps the last attribute with none left')) return;
    if (got.missing !== undefined && is('keeps the old words when a member goes') && at.drawn) return;
    let value = shown(got, path);
    const unchecked = is('lets any address pass') || (drawingSet && is('checks no address from set')) || (!at.drawn && is('checks addresses only after the first drawing'))
      || (path.startsWith('item.') && is('checks no address in a row'))
      || (inBranch(at, 'condition') && (at.drawn
        ? is('checks no address on conditional update') : is('checks no address on first conditional drawing')));
    if (value !== null && name === 'href' && !unchecked) {
      const small = is('knows a script address only as written in small letters');
      const removed = new Set<string>();
      const seen = small ? value : is('only trims a script address') ? value.trim().toLowerCase()
        : is('removes only the first address control character') ? value.replace(/[\u0000-\u0020]/, '').toLowerCase()
        : is('removes only one of each address control character') ? value.replace(/[\u0000-\u0020]/g, (character) => {
          if (removed.has(character)) return character;
          removed.add(character);
          return '';
        }).toLowerCase()
        : value.replace(/[\u0000-\u0020]/g, '').toLowerCase();
      if (is('refuses every address')) value = null;
      else if (refused(seen)) {
        if (is('keeps the old address when it refuses one')) return;
        value = is('leaves an empty address where it refuses one') ? '' : null;
      }
    }
    if (value !== at.attr) {
      at.attr = value;
      if (value !== null) at.writes += 1;
    } else if (value !== null && at.drawn && is('writes every attribute again')) at.writes += 1;
  };
  const drawCondition = (at: Drawn) => {
    const when = at.spec.when!;
    if ((at.drawn && is('never looks at a condition again')) || at.deaf) return;
    const got = read(at, when.path);
    tell(at, got);
    lose(at, got);
    if (got.none && is('keeps what a condition held with none left')) return;
    const on = got.missing === undefined && Boolean(got.value);
    if (at.held && (!on || is('makes what a condition holds anew'))) {
      at.held.forEach((one) => leave(one, 'condition'));
      at.held = null;
    }
    if (on && !at.held) at.held = when.boxes.map((spec) => make(spec, at, at.item));
  };
  const drawList = (at: Drawn) => {
    const list = at.spec.list!;
    if ((at.drawn && is('never looks at a list again')) || at.deaf) return;
    const got = read(at, list.path);
    tell(at, got);
    lose(at, got);
    if (got.none && is('keeps the rows with none left')) return;
    const items = (Array.isArray(got.value) ? got.value : []) as Value[];
    const key = is('keeps rows by place although there is a key') ? undefined
      : list.key && is('takes the member id as the key whatever the list names') ? 'id'
      : list.key ?? (is('takes a member as a key where none is named') ? 'id' : undefined);
    const old = [...at.rows];
    const used = new Set<Row>();
    const now: Row[] = [];
    items.forEach((item, i) => {
      const id = key ? item[key] : i;
      let row = is('makes every row anew') ? undefined : old.find((one) => !used.has(one) && one.key === id);
      if (!row && is('uses a gone row for a new key')) {
        const gone = old.find((one) => !used.has(one) && !items.some((it) => it[key ?? 'id'] === one.key));
        if (gone) row = Object.assign(gone, { key: id });
      }
      if (row) {
        used.add(row);
        if (!is('leaves a changed item of a kept row as it was')) row.nodes.flatMap(all).forEach((one) => { one.item = item; });
        if (old.indexOf(row) !== i) {
          for (const one of row.nodes.flatMap(all)) {
            if (focused === one && is('loses the focus when a row moves')) focused = undefined;
            if (is('loses what was typed when a row moves')) one.typed = '';
          }
        }
      } else {
        if (at.drawn && is('adds no row after the first drawing') && !old.some((one) => one.key === id)) return;
        row = { key: id, nodes: list.row.map((spec) => make(spec, at, item)) };
      }
      now.push(row);
    });
    for (const row of old.filter((one) => !used.has(one))) {
      if (is('keeps a row whose key is gone') && key && !items.some((item) => item[key] === row.key)) now.push(row);
      else row.nodes.forEach((one) => leave(one, 'row'));
    }
    if (is('leaves kept rows in their old order')) {
      now.sort((x, y) => (old.includes(x) && old.includes(y) ? old.indexOf(x) - old.indexOf(y) : 0));
    }
    at.rows = now;
    now.forEach((row, i) => row.nodes.flatMap(all).forEach((one) => { one.name = `${one.spec.box}@${i + 1}`; }));
  };
  const draw = (at: Drawn) => {
    if (at.spec.text) drawText(at);
    if (at.spec.attribute) drawAttribute(at);
    if (at.spec.when) drawCondition(at);
    if (at.spec.list) drawList(at);
    at.drawn = true;
    inner(at).forEach(draw);
  };
  const anew = (at: Drawn, parent?: Drawn): Drawn => {
    const made: Drawn = { ...at, node: ++count, writes: 0, typed: '', ...(parent ? { parent } : {}) };
    made.boxes = at.boxes.map((one) => anew(one, made));
    made.held = at.held?.map((one) => anew(one, made)) ?? null;
    made.rows = at.rows.map((row) => ({ key: row.key, nodes: row.nodes.map((one) => anew(one, made)) }));
    at.gone = true;
    return made;
  };
  const redraw = () => {
    if (is('draws the whole page anew')) {
      root = anew(root!);
      focused = undefined;
    }
    draw(root!);
    if (is('still writes into what left the page')) left.filter((one) => one.spec.text).forEach(drawText);
  };

  // Scripts.
  let unwaited = false;
  let setWaiting = false;
  const foundFor = new Map<string, Context>();
  const readAtFirst = new Set<Context>();
  const unheard = (ctx: Context) => is('hears nothing from a provider that no text read at first') && !readAtFirst.has(ctx);
  const heard = (ctx: Context, bySet = false) => {
    if (unheard(ctx)) return () => {};
    const stoppedLater: string[] = [];
    if (unwaited && is(bySet ? 'tells a script of a set only after a wait' : 'tells a script only after a wait')) return () => {};
    for (const sub of subs.filter((one) => !one.stopped)) {
      if (sub.stopped) continue;
      if (sub.from?.gone) {
        const still = sub.from.way === 'row' ? is('still tells the script of a row that went')
          : sub.from.way === 'condition' ? is('still tells the script of a condition that went')
            : is('still tells the script of a box that was taken out');
        if (!still) continue;
      }
      const name = sub.path.split('.')[0]!;
      const from = sub.to ?? (is('leaves a script with the first provider it had') ? sub.first : provider(sub.from!, name, true));
      const anyOfThatName = sub.to?.name === ctx.name && is('tells a subscriber of one context of every context of that name');
      if (from !== ctx && !anyOfThatName) continue;
      const member = sub.path.split('.')[1]!;
      (calls[sub.as] ??= []).push(copy(ctx.value[member] ?? null));
      if (!sub.stops) continue;
      const self = sub.stops === sub.id;
      if ((self && is('finishes the go for one that stopped itself')) || (!self && is('tells one that another has just stopped'))
        || (!self && sub.to && is('calls the subscribers of one context from a copy of the list'))) {
        stoppedLater.push(sub.stops);
      } else subs.filter((one) => one.id === sub.stops).forEach((one) => { one.stopped = true; });
    }
    return () => subs.filter((one) => stoppedLater.includes(one.id)).forEach((one) => { one.stopped = true; });
  };

  const byId = (id: string) => contexts.find((c) => c.id === id)!;
  const pin = (at: Drawn) => {
    for (const one of all(at)) {
      const path = one.spec.text ?? one.spec.attribute?.path;
      const name = path?.split('.')[0];
      const ctx = name && name !== 'item' ? provider(one, name) : undefined;
      if (name && ctx) one.pinned = new Map([[name, ctx]]);
    }
  };

  const look = (): Record<string, unknown> => {
    const drawn = all(root!);
    const named = <T>(of: Drawn[], value: (one: Drawn) => T) => Object.fromEntries(of.map((one) => [one.name, value(one)]));
    return {
    seen: named(drawn.filter((one) => one.spec.text), (one) => (one.text.trim() === '' ? '' : one.text)),
    attributes: named(drawn.filter((one) => one.spec.attribute), (one) => one.attr),
    there: drawn.map((one) => one.name),
    same: Object.fromEntries(marks.map((m) => [m.name, m.at.gone || (m.text && m.at.node !== m.node) ? null : m.at.name])),
    focus: focused?.name ?? null,
    // New words, or the same ones written again, take the selection away.
    selected: selection && !selection.at.gone && selection.at.node === selection.node && selection.at.writes === selection.writes
      ? selection.at.text : '',
    typed: named(drawn.filter((one) => one.spec.field), (one) => one.typed),
    calls,
    asked,
    loads,
    writes: Object.fromEntries(marks.map((m) => [m.name, m.at.writes])),
    told: told.filter((one) => one.namesIt).length,
    dataTold: told.some(({ message }) => [...given].some((word) => message.includes(word))),
    };
  };

  for (const step of vector.steps as unknown as Step[]) {
    if (step.do === 'render') {
      contexts.push(...step.contexts!.map((c) => ({ ...c, value: copy(c.value), attached: true })));
      contexts.forEach((c) => keep(c.value));
      root = make(step.page!);
      draw(root);
      for (const one of all(root)) {
        const ctx = one.spec.text ? read(one, one.spec.text).ctx : undefined;
        if (ctx) readAtFirst.add(ctx);
        one.writes = 0;
        if (one.spec.mark) marks.push({ name: one.name, at: one, node: one.node, text: one.spec.mark === 'text' });
      }
    } else if (step.do === 'read') {
      const now = look();
      readings.push(copy(Object.fromEntries(step.of!.map((key) => [key, now[key]]))));
    } else if (step.do === 'assign') {
      unwaited = step.until === 'nothing';
      const later: (() => void)[] = [];
      const changed: Context[] = [];
      let drew = false;
      for (const next of step.values!) {
        const ctx = byId(next.context);
        if (is('compares a new value with the object it holds') && JSON.stringify(ctx.value) === JSON.stringify(next.value)) continue;
        ctx.value = copy(next.value);
        keep(ctx.value);
        changed.push(ctx);
        if (!ctx.attached && is('takes back a provider that was taken away when it gets a value')) ctx.attached = true;
        if (!is('tells no script at assign') && !is('tells a script the last value of a go only')) later.push(heard(ctx));
        if (is('draws at each assignment') || (is('draws the first value of a go only') && !drew)) {
          redraw();
          drew = true;
        }
      }
      if (is('tells a script the last value of a go only')) [...new Set(changed)].forEach((ctx) => later.push(heard(ctx)));
      later.forEach((run) => run());
      const skipped = is('draws nothing after assign') || is('draws at each assignment') || is('draws the first value of a go only')
        || (step.until === 'wait' && is('draws at the next frame and not within one wait'));
      if (changed.length && !skipped && !changed.every(unheard)) redraw();
    } else if (step.do === 'set') {
      const ctx = byId(step.context!);
      ctx.value = { ...ctx.value, [step.member!]: copy(step.value) };
      const goesOn = step.until === 'nothing';
      unwaited = goesOn;
      if (!is('tells no script at set')) heard(ctx, true)();
      // A right build draws once the script waits; a step that waits for nothing leaves the drawing to a later one.
      const atOnce = is('draws at each assignment') || is('draws at every set') || is('draws the whole page anew')
        || (is('draws the first value of a go only') && !setWaiting);
      const skipped = is('draws nothing after set') || (is('draws the first value of a go only') && setWaiting)
        || (step.until === 'wait' && is('draws at the next frame and not within one wait'));
      drawingSet = true;
      if (!skipped && (!goesOn || atOnce)) redraw();
      drawingSet = false;
      setWaiting = goesOn;
    } else if (step.do === 'change-inside') {
      const ctx = byId(step.context!);
      ctx.value[step.member!] = copy(step.value);
      if (is('notices a change inside')) {
        heard(ctx)();
        redraw();
      }
    } else if (step.do === 'move') {
      const moved = find(step.box!);
      const to = find(step.to!);
      if (is('keeps the provider after a move')) pin(moved);
      moved.parent!.boxes = moved.parent!.boxes.filter((one) => one !== moved);
      moved.parent = to;
      to.boxes.push(moved);
      if (is('ends a subscriber of one context when the page moves')) subs.filter((one) => one.to).forEach((one) => { one.stopped = true; });
      redraw();
    } else if (step.do === 'attach') {
      const same = contexts.filter((c) => c.attached && c.at === step.at && c.name === step.name);
      const unseen = same.length ? is('does not notice a replaced provider') : is('does not notice a provider put between');
      if (!unseen) same.forEach((c) => { c.attached = false; });
      contexts.push({ id: step.id!, name: step.name!, at: step.at!, value: copy(step.value as Value), attached: !unseen });
      redraw();
    } else if (step.do === 'detach') {
      if (!is('does not notice a provider taken away')) byId(step.context!).attached = false;
      if (is('forgets a reader that was left with no provider')) {
        for (const sub of subs) if (sub.from && !provider(sub.from, sub.path.split('.')[0]!, true)) sub.stopped = true;
      }
      if (!is('does not draw when a provider is taken away')) redraw();
    } else if (step.do === 'take-out') {
      const out = find(step.box!);
      out.parent!.boxes = out.parent!.boxes.filter((one) => one !== out);
      if (out.parent!.held) out.parent!.held = out.parent!.held.filter((one) => one !== out);
      leave(out, 'box');
      redraw();
    } else if (step.do === 'focus') {
      focused = find(step.box!);
    } else if (step.do === 'select') {
      const at = find(step.box!);
      selection = { at, node: at.node, writes: at.writes };
    } else if (step.do === 'type') {
      find(step.box!).typed += step.words!;
    } else if (step.do === 'subscribe') {
      const from = find(step.from as string);
      const as = step.as ?? step.id!;
      calls[as] ??= [];
      const first = provider(from, step.path!.split('.')[0]!, true);
      subs.push({
        id: step.id!, as, from, path: step.path!, stopped: false,
        ...(first ? { first } : {}), ...(step.whenTold ? { stops: step.whenTold.stop } : {}),
      });
    } else if (step.do === 'subscribe-one') {
      const as = step.as ?? step.id!;
      calls[as] ??= [];
      const to = byId(step.context!);
      subs.push({
        id: step.id!, as, to, path: `${to.name}.${step.member}`, stopped: false,
        ...(step.whenTold ? { stops: step.whenTold.stop } : {}),
      });
    } else if (step.do === 'stop') {
      if (is('does not stop')) continue;
      subs.filter((one) => one.id === step.id || is('stops every subscriber at one stop')).forEach((one) => { one.stopped = true; });
    } else if (step.do === 'ask') {
      /** The contexts whose code is on its way within this step. */
      const loading = new Set<Context>();
      for (const name of step.from as string[]) {
        const kept = is('gives a script the first provider it found for a name') ? foundFor.get(step.name!) : undefined;
        const ctx = kept ?? provider(find(name), step.name!, true);
        if (ctx) foundFor.set(step.name!, ctx);
        if (!ctx) {
          asked.push(is('gives nothing where nobody has it') ? { nothing: true }
            : { failed: is('fails without the name') ? null : step.name });
          continue;
        }
        const first = is('gives a second that asks the one now loading under that name')
          ? [...loading].find((one) => one.name === ctx.name) : undefined;
        if (first) {
          asked.push({ by: first.at });
          continue;
        }
        const onItsWay = loading.has(ctx);
        if (ctx.loadedWhenAsked && (!ctx.loaded || is('loads once for each that asks') || (!onItsWay && is('loads again for one that asks later')))) {
          if (onItsWay && is('gives nothing to a second that asks while it loads')) {
            asked.push({ nothing: true });
            continue;
          }
          loads += 1;
          ctx.loaded = true;
          loading.add(ctx);
        } else if (onItsWay && is('gives nothing to a second that asks while it loads')) {
          asked.push({ nothing: true });
          continue;
        }
        asked.push({ by: ctx.at });
      }
    }
  }

  const got: Record<string, unknown> = { ...look(), readings };
  // Give each result the order of members that the case names, so that only values are compared.
  const order = (want: unknown, have: unknown): unknown => {
    if (Array.isArray(have)) return have.map((item, i) => order(Array.isArray(want) ? want[i] : undefined, item));
    if (typeof have !== 'object' || have === null) return have;
    const known = typeof want === 'object' && want !== null ? Object.keys(want) : [];
    const keys = [...known.filter((k) => k in have), ...Object.keys(have).filter((k) => !known.includes(k)).sort()];
    return Object.fromEntries(keys.map((k) => [k, order((want as Value | undefined)?.[k], (have as Value)[k])]));
  };
  const expected = vector.expect as Record<string, unknown>;
  return Object.fromEntries(vector.observeVia.map((key) => [key, order(expected[key], got[key])]));
}
