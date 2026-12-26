/**
 * A small reference model for the `one-value` cases, and faulty samples of it. It is not a build of Web
 * Expressions: it reads paths, `name(args)` calls and `| filter`, which is all the cases use.
 */
import type { ConformanceVector } from '../schema.js';

export const FAULTS = [
  'keeps only the last expression',
  'puts the list in reverse order',
  'lists nothing when there is only one',
  'adds a pipe as a further expression',
  'lets a pipe replace the whole list',
  'takes the first value in a text',
  'takes the last value in an attribute',
  'subscribes to the last value',
  'runs the first action',
  'runs every action',
  'takes the first of an argument',
  'counts only the list',
  'refuses without reporting',
  'reports an error that does not name the text',
  'reports and writes the last anyway',
  'refuses every text with a space',
  'refuses every text',
  'reads only the first word of a condition',
  'reads a condition as one name',
  'reads a match as one name',
  'reads only the first word of items',
  'drops the name after as',
  'counts only the list in an attribute',
  'counts only the list in a subscription',
  'shows a refused condition that starts with !',
  'checks only the first argument',
  'lets only the first pipe of a chain take the place',
  'counts a pipe in an attribute as two',
  'refuses space at the ends',
  'takes two expressions on two lines',
  'reports an empty text',
  'takes any text without a space as one path',
  'refuses a path step with -',
  'does not check key',
  'refuses a name with -',
  'takes any word as the name after as',
  'takes $ in a path',
  'takes letters outside ASCII in a path',
  'takes an empty step in a path',
  'refuses an empty key',
  'shows the default for an empty match',
  'takes $ in the name after as',
  'takes $ in key',
  'lists one path for each context',
  'leaves out the paths of the arguments',
  'leaves magic names out of the queries',
  'lists only the filter for a pipe',
  'skips a pipe that follows a pipe',
  'reports and subscribes to the first anyway',
  'refuses a filter used twice in a chain',
] as const;

export type Fault = (typeof FAULTS)[number];

interface Env {
  state: Record<string, unknown>;
  filters: Record<string, (v: unknown) => unknown>;
  calls: unknown[][];
  errors: string[];
}

/** An expression gives its value when it is called; `paths` are the context queries that it needs. */
type Expression = (() => unknown) & { paths?: string[] };

/** The form of a path: an optional `@`, then steps of ASCII letters, digits, `_` or `-`, with `.` between them. */
const PATH = /^@?[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*$/;
/** The name after `as` is one step of a path. */
const STEP = /^[A-Za-z0-9_-]+$/;

export function run(vector: ConformanceVector, fault?: Fault): Record<string, unknown> {
  const env: Env = { state: {}, filters: {}, calls: [], errors: [] };
  const handlers = new Set<string>();
  const out: Record<string, unknown> = {};

  const read = (path: string): unknown =>
    path.split('.').reduce<unknown>((at, key) => (at as Record<string, unknown> | undefined)?.[key], env.state);

  function parse(text: string): { list: Expression[]; success: boolean } {
    let list: Expression[] = [];
    let rest = text.trim();
    let piped = false;
    while (rest) {
      const pipe = /^\|\s*([A-Za-z]\w*)/.exec(rest);
      const call = /^([A-Za-z]\w*)\(([^()]*)\)/.exec(rest);
      const path = /^[A-Za-z]\w*(\.\w+)*/.exec(rest);
      const magic = /^\$(event|element|target)(\.\w+)*/.exec(rest);
      const previous = list.at(-1);
      let next: Expression;
      let combines = false;
      let taken: string;
      if (pipe && previous) {
        const name = pipe[1];
        if (fault === 'refuses a filter used twice in a chain' && previous.paths?.includes(`filters ${name}`)) break;
        next = piped && fault === 'skips a pipe that follows a pipe' ? () => previous() : () => env.filters[name](previous());
        next.paths = [...(fault === 'lists only the filter for a pipe' ? [] : previous.paths ?? []), `filters ${name}`];
        combines = !(piped && fault === 'lets only the first pipe of a chain take the place');
        piped = true;
        taken = pipe[0];
      } else if (call) {
        next = action(call[1], call[2]);
        taken = call[0];
      } else if (path) {
        const name = path[0];
        next = () => read(name);
        // A bare path reads the default context, `state`.
        next.paths = [`state ${name}`];
        taken = name;
      } else if (magic) {
        next = () => undefined;
        next.paths = fault === 'leaves magic names out of the queries' ? [] : [`$${magic[1]}`];
        taken = magic[0];
      } else break;
      if (!combines || fault === 'adds a pipe as a further expression') list.push(next);
      else if (fault === 'lets a pipe replace the whole list') list = [next];
      else list[list.length - 1] = next;
      rest = rest.slice(taken.length).trim();
    }
    if (fault === 'keeps only the last expression') list = list.slice(-1);
    if (fault === 'puts the list in reverse order') list.reverse();
    return { list, success: rest === '' };
  }

  function action(name: string, args: string): Expression {
    const parts = args.trim() ? args.split(',').map((a) => a.trim()) : [];
    const parsed = parts.map((part) => ({ part, ...parse(part) }));
    const call = () => {
      const values: unknown[] = [];
      for (const [index, { part, list, success }] of parsed.entries()) {
        const skipped = fault === 'takes the first of an argument' || (index > 0 && fault === 'checks only the first argument');
        if (!takesOne(list, success) && !skipped) return refuse(part);
        values.push(list[0]?.());
      }
      if (handlers.has(name)) env.calls.push([name, ...values]);
      return undefined;
    };
    const read = fault === 'leaves out the paths of the arguments' ? [] : parsed.flatMap(({ list }) => list.flatMap((e) => e.paths ?? []));
    // The action itself is read from the context `handlers`.
    return Object.assign(call, { paths: [`handlers ${name}`, ...read] });
  }

  function refuse(text: string): undefined {
    if (fault === 'refuses without reporting') return undefined;
    env.errors.push(fault === 'reports an error that does not name the text' ? 'more than one value' : `more than one value in "${text}"`);
    return undefined;
  }

  /** All of the text was read, and no more than one expression came out of it (none for an empty text). */
  function takesOne(list: Expression[], success: boolean, place?: string): boolean {
    const listOnly =
      fault === 'counts only the list' ||
      (place === 'attribute' && fault === 'counts only the list in an attribute') ||
      (place === 'subscribe' && fault === 'counts only the list in a subscription');
    return list.length <= 1 && (success || listOnly);
  }

  /** What a place that needs one value gets from a text: the expressions that it runs or reads. */
  function one(text: string, place: string): Expression[] {
    const { list, success } = parse(text);
    if (fault === 'refuses every text' || (fault === 'refuses every text with a space' && /\s/.test(text))) {
      refuse(text);
      return [];
    }
    if (
      (fault === 'refuses space at the ends' && text !== text.trim()) ||
      (fault === 'reports an empty text' && !text.trim()) ||
      (fault === 'counts a pipe in an attribute as two' && place === 'attribute' && text.includes('|'))
    ) {
      refuse(text);
      return [];
    }
    if (fault === 'takes two expressions on two lines' && text.includes('\n')) return list.slice(0, 1);
    if (takesOne(list, success, place)) return list;
    if (place === 'text' && fault === 'takes the first value in a text') return list.slice(0, 1);
    if (place === 'attribute' && fault === 'takes the last value in an attribute') return list.slice(-1);
    if (place === 'subscribe' && fault === 'subscribes to the last value') return list.slice(-1);
    if (place === 'event' && fault === 'runs the first action') return list.slice(0, 1);
    if (place === 'event' && fault === 'runs every action') return list;
    refuse(text);
    if (place === 'subscribe' && fault === 'reports and subscribes to the first anyway') return list.slice(0, 1);
    return fault === 'reports and writes the last anyway' ? list.slice(-1) : [];
  }

  /** `condition`, `match` and `items` read paths themselves; `words` is what stands where one path belongs. */
  function onePath(words: string, text: string): string | undefined {
    const word = words.trim();
    if (fault === 'refuses every text' || (fault === 'refuses every text with a space' && /\s/.test(text.trim()))) return refuse(text);
    // An empty text writes nothing and is no error.
    if (!word) return fault === 'reports an empty text' ? refuse(text) : undefined;
    if (fault === 'refuses a path step with -' && word.includes('-')) return refuse(text);
    if (PATH.test(word) || (fault === 'takes any text without a space as one path' && !/\s/.test(word))) return word;
    if (fault === 'takes $ in a path' && PATH.test(word.replaceAll('$', 'x'))) return word;
    if (fault === 'takes letters outside ASCII in a path' && PATH.test(word.replace(/\p{L}/gu, 'x'))) return word;
    if (fault === 'takes an empty step in a path' && PATH.test(word.replace(/\.+/g, '.'))) return word;
    refuse(text);
    return fault === 'reports and writes the last anyway' ? word.split(/\s+/).at(-1) : undefined;
  }

  let event: Expression[] = [];
  let watched: Expression | undefined;

  for (const step of vector.steps) {
    const text = step.text as string;
    switch (step.do) {
      case 'provideContext':
        Object.assign(env.state, step.value);
        break;
      case 'provideFilter':
        env.filters[step.name as string] = step.transform === 'appendX' ? (v) => `${v}x` : (v) => String(v).toUpperCase();
        break;
      case 'provideHandler':
        handlers.add(step.name as string);
        break;
      case 'parse': {
        const { list, success } = parse(text);
        out.values = fault === 'lists nothing when there is only one' && list.length === 1 ? [] : list.map((e) => e());
        out.success = success;
        let paths = [...new Set(list.flatMap((e) => e.paths ?? []))];
        if (fault === 'lists one path for each context') {
          paths = paths.filter((p, i) => paths.findIndex((q) => q.split(' ')[0] === p.split(' ')[0]) === i);
        }
        out.queries = paths.sort();
        break;
      }
      case 'showText':
        out.written = String(one(text, 'text')[0]?.() ?? '');
        break;
      case 'bindAttribute':
        out.written = one(text, 'attribute')[0]?.() ?? null;
        break;
      case 'subscribe': {
        const taken = one(text, 'subscribe');
        out.received = [];
        if (taken.length) watched = taken[0];
        break;
      }
      case 'setState':
        env.state[step.key as string] = step.value;
        // A subscriber hears a change of what its expression reads, as the parse gave it.
        if (watched?.paths?.some((p) => p === `state ${step.key}` || p.startsWith(`state ${step.key}.`)))
          (out.received as unknown[]).push(watched!());
        break;
      case 'bindEvent':
        event = one(text, 'event');
        break;
      case 'fireEvent':
        for (const expression of event) expression();
        out.calls = env.calls;
        break;
      case 'condition': {
        let words = text.trim();
        const negated = words.startsWith('!');
        if (negated) words = words.slice(1);
        let path: string | undefined;
        if (fault === 'reads only the first word of a condition') path = words.split(/\s+/)[0];
        else if (fault === 'reads a condition as one name') path = words;
        else path = onePath(words, text);
        // A refused condition shows nothing, with `!` in front or without.
        if (path === undefined) out.shown = negated && fault === 'shows a refused condition that starts with !';
        else out.shown = Boolean(read(path)) !== negated;
        break;
      }
      case 'match': {
        const path = fault === 'reads a match as one name' ? text.trim() : onePath(text, text);
        const value = path === undefined ? undefined : read(path);
        const cases = step.cases as string[];
        out.chosen = path === undefined ? null : cases.find((c) => c === value) ?? 'default';
        // An empty `match` shows no case, not even the default.
        if (!text.trim() && fault === 'shows the default for an empty match') out.chosen = 'default';
        break;
      }
      case 'items': {
        const as = /^(.*)\s+as\s+(\S+)$/.exec(text.trim());
        const words = as ? as[1] : text;
        const path = fault === 'reads only the first word of items' ? words.trim().split(/\s+/)[0] : onePath(words, text);
        // An empty `key` counts as no `key`.
        const key = step.key as string | undefined;
        const hasKey = key !== undefined && (key.trim() !== '' || fault === 'refuses an empty key');
        if (hasKey && !key.trim()) refuse(key);
        const keyRefused = path !== undefined && hasKey && fault !== 'does not check key' && (!key.trim() || onePath(fault === 'takes $ in key' ? key.replaceAll('$', 'x') : key, key) === undefined);
        const name = as?.[2];
        const nameRefused =
          name !== undefined &&
          fault !== 'takes any word as the name after as' &&
          (!STEP.test(fault === 'takes $ in the name after as' ? name.replaceAll('$', 'x') : name) || (fault === 'refuses a name with -' && name.includes('-')));
        if (nameRefused) refuse(name);
        const drawn = path !== undefined && !keyRefused && !nameRefused;
        out.items = drawn ? read(path) : [];
        out.name = !drawn || fault === 'drops the name after as' ? null : as?.[2] ?? null;
        break;
      }
      default:
        throw new Error(`unknown step ${step.do}`);
    }
  }
  out.error = env.errors.length ? env.errors.join('\n') : null;
  return out;
}

/** The keys of a case that the observation does not meet. */
export function failedKeys(vector: ConformanceVector, observed: Record<string, unknown>): string[] {
  return Object.entries(vector.expect)
    .filter(([key]) => key !== 'matchers')
    .filter(([key, want]) =>
      key === 'error' && typeof want === 'string'
        ? !(typeof observed.error === 'string' && observed.error.includes(want))
        : JSON.stringify(observed[key]) !== JSON.stringify(want))
    .map(([key]) => key);
}
