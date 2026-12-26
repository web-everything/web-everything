/**
 * genWrapper.mjs — consume-mode per-framework wrapper generator (#821).
 *
 * ⚠ REFERENCE FIXTURE, NOT A STANDARD (#855 B2 / #892). The canonical generator was re-homed to
 * Frontier UI (`frontierui/tools/gen-wrapper/`) — codegen is impl/tooling, never a `@webeverything`
 * standard; only the CEM *contract* crosses the WE→FUI seam, code never does. This WE copy is kept
 * solely as a CEM-subordinate reference (the #461 "reference impl, not the definition" pattern) that
 * lets WE materialize + diff sample wrappers; the WE-owned conformance is the generator-agnostic
 * behavioral vectors + runner (`wrapper-conformance/`, #891), which judge ANY generator's output.
 *
 * Pure: `(declaration, target) => wrapperSource` (a string). No DOM, no FUI import — the
 * output is a code artifact that crosses the layer seam to the FUI Block Explorer panel
 * (#753, locus:frontierui) and the #506 conformance gate.
 *
 * Input is a Custom Elements Manifest `custom-element` declaration (schema 2.1.0, the WE
 * `custom-elements-manifest` protocol derived by scripts/gen-cem.mjs): `tagName` +
 * `attributes` + `members` (kind:'field' = reactive properties) + `events` + `slots`.
 *
 * CONSUME MODE (per #811's ruling): the wrapper *renders the existing custom element* and
 * forwards props → attributes/properties and wires events. It does NOT reimplement the
 * component — full idiomatic native source is the separate, deferred author mode (#818).
 * Precedent: Lit-Labs `gen-wrapper-*` / Stencil output-targets / `@lit/react`.
 *
 * "Flag, don't fake": a declaration that is not a custom element (no `tagName`) has no tag
 * to wrap — the generator throws rather than fabricate one.
 *
 * A React wrapper is made for React 19. Server rendering with a Vue wrapper needs Vue 3.5.27 or later.
 * No test here renders with React or Vue (#8773).
 */

export const TARGETS = ['react', 'vue'];

// ── name helpers ───────────────────────────────────────────────────────────────────────
const pascal = (s) =>
  String(s)
    .replace(/(^|[-_\s]+)([a-zA-Z0-9])/g, (_, __, c) => c.toUpperCase())
    .replace(/[^a-zA-Z0-9]/g, '');
const camel = (s) => {
  const p = pascal(s);
  return p.charAt(0).toLowerCase() + p.slice(1);
};
/** DOM event name → React-style handler prop, e.g. `change` → `onChange`. */
const eventHandlerName = (name) => 'on' + pascal(name);

// ── CEM declaration projections ──────────────────────────────────────────────────────────
/** Reactive properties = public field members that can be set (CEM `members` with kind 'field'). */
const propertyMembers = (decl) =>
  (decl.members || []).filter((m) => m.kind === 'field' && m.privacy !== 'private' && m.static !== true && !m.readonly);
/**
 * Splits a type text into its signs, names and quoted texts. Blanks, new lines and comments only stand between them.
 * Throws for a text that is no type.
 */
const typeTokens = (text) => {
  const token = /\s+|\/\*[\s\S]*?\*\/|\/\/[^\n]*|(=>|\.\.\.|'(?:[^'\\]|\\[\s\S])*'|"(?:[^"\\]|\\[\s\S])*"|`(?:[^`\\]|\\[\s\S])*`|[\w$\u0080-\uffff]+|[[\](){}<>|&?:;,.=!*+-])/y;
  const tokens = [];
  const newLines = new Set(); // the tokens that begin a line, for the one place where that counts
  let newLine = false;
  while (token.lastIndex < text.length) {
    const at = token.lastIndex;
    const match = token.exec(text);
    if (!match) throw new SyntaxError(`no type: ${text.slice(at)}`);
    if (!match[1]) newLine ||= /[\r\n\u2028\u2029]/.test(match[0]);
    else {
      if (newLine) newLines.add(tokens.length);
      newLine = false;
      tokens.push(match[1]);
    }
  }
  return { tokens, newLines };
};
const CLOSING = new Map([['(', ')'], ['[', ']'], ['{', '}'], ['<', '>']]);
const CLOSINGS = new Set(CLOSING.values());
/** What a value of a type can be, the strongest first: of `string & { brand: 'x' }` the text counts, of a function with fields the function. */
const KINDS = ['nothing', 'part', 'text', 'boolean', 'number', 'bigint or symbol', 'function', 'list', 'object', 'name of a boolean', 'name of a number', 'name'];
const KIND_OF_NAME = [
  [/^(?:null|undefined)$/, 'nothing'], [/^string$/, 'text'], [/^(?:bigint|symbol|\d\w*n)$/, 'bigint or symbol'], [/^boolean$/, 'boolean'], [/^(?:number|\d.*)$/, 'number'],
  [/^function$/i, 'function'], [/^(?:readonly)?array$/i, 'list'], [/^(?:object|record)$/i, 'object'], [/^(?:Readonly|Weak)?(?:Map|Set)$/, 'object'],
  [/boolean/i, 'name of a boolean'], [/number/i, 'name of a number'], [/^/, 'name'],
];

/** The kinds of value that a type text allows, read once from left to right as TypeScript does. */
const kindsOf = (text) => {
  const { tokens, newLines } = typeTokens(text);
  // Where each bracket ends.
  const ends = new Map();
  const open = [];
  tokens.forEach((token, index) => {
    if (CLOSING.has(token)) open.push(index);
    else if (CLOSINGS.has(token)) {
      const start = open.pop();
      if (CLOSING.get(tokens[start]) !== token) throw new SyntaxError(`"${token}" closes nothing`);
      ends.set(start, index);
    }
  });
  if (open.length) throw new SyntaxError(`"${tokens[open[0]]}" is not closed`);
  let at = 0;
  const take = (...wanted) => (wanted.includes(tokens[at]) ? tokens[at++] : undefined);
  /** Goes past the bracket that starts here. */
  const skip = () => { at = ends.get(at) + 1; };
  /** What a function gives back reaches to the end of the bracket that it stands in. */
  const skipRest = () => { while (at < tokens.length && !/^[)\]}>,]$/.test(tokens[at])) { if (ends.has(at)) skip(); else at++; } };

  /** Whether an object type has a member without a name, `(value: string): number` or `new (): Row`: it is a function then. */
  const canBeCalled = (from, to) => {
    let begins = true; // a member begins here
    let typed = false; // its type has begun
    for (let index = from; index < to; index = (ends.get(index) ?? index) + 1) {
      const sign = tokens[index];
      // A new line also ends a member, where its type can end.
      begins ||= typed && newLines.has(index) && !/^(?:[:|&?.=]|=>|keyof|readonly|unique|infer|is|asserts|extends|typeof|new|abstract)$/.test(tokens[index - 1]);
      if (begins && /^[(<]$/.test(tokens[sign === 'new' ? index + 1 : index])) return true;
      if (begins) typed = false;
      typed ||= sign === ':';
      begins = sign === ';' || sign === ',';
    }
    return false;
  };

  const whole = () => {
    take('|');
    const kinds = new Set(both());
    while (take('|')) for (const kind of both()) kinds.add(kind);
    if (tokens[at] !== 'extends') return kinds;
    skipRest(); // worked out by a condition
    return new Set(['part']);
  };
  const both = () => {
    take('&');
    let kinds = postfixed();
    while (take('&')) {
      const more = postfixed();
      kinds = new Set([...kinds].flatMap((a) => [...more].map((b) => KINDS[Math.min(KINDS.indexOf(a), KINDS.indexOf(b))])));
    }
    return kinds;
  };
  const postfixed = () => {
    if (take('keyof', 'unique', 'infer')) { postfixed(); return new Set(['part']); }
    if (take('...')) { postfixed(); return new Set(['list']); }
    if (take('readonly', '?', '!')) return postfixed();
    let kinds = single();
    for (;;) {
      if (tokens[at] === '[') {
        kinds = new Set([ends.get(at) === at + 1 ? 'list' : 'part']); // Row[] or Row['name']
        skip();
      } else if (!take('=', '!') && !(tokens[at] === '?' && (at + 1 === tokens.length || /^[)\]}>,|]$/.test(tokens[at + 1])) && take('?'))) return kinds;
    }
  };
  const single = () => {
    if (tokens[at] === 'abstract' && tokens[at + 1] === 'new') at++;
    if (tokens[at] === 'new' && /^[(<]$/.test(tokens[at + 1] ?? '')) at++;
    if (tokens[at] === '<') skip(); // the types that a function is given
    const start = tokens[at];
    if (start === '(' && tokens[ends.get(at) + 1] === '=>') { skip(); skipRest(); return new Set(['function']); }
    if (start === '(') {
      const end = ends.get(at++);
      const kinds = whole();
      if (at !== end) throw new SyntaxError('no type in the brackets');
      at++;
      return kinds;
    }
    if (start === '[') { skip(); return new Set(['list']); }
    if (start === '{') {
      const empty = ends.get(at) === at + 1;
      const called = canBeCalled(at + 1, ends.get(at));
      skip();
      return new Set([called ? 'function' : empty ? 'name' : 'object']); // `{}` is anything but null
    }
    at++;
    if (start === '-') return single(); // a number
    if (/^['"`]/.test(start ?? '')) return new Set(['text']);
    if (start === '*') return new Set(['name']);
    if (!/^[\w$\u0080-\uffff]/.test(start ?? '')) throw new SyntaxError(`"${start}" starts no type`);
    return named(start);
  };
  const named = (start) => {
    if (start === 'function' && tokens[at] === '(') { skipRest(); return new Set(['function']); } // as JSDoc writes it
    let name = start === 'typeof' ? `typeof ${tokens[at++]}` : start;
    if (/import$/.test(name) && tokens[at] === '(') skip();
    while (tokens[at] === '.' && tokens[at + 1] !== '<') { name += `.${tokens[at + 1]}`; at += 2; }
    take('.'); // Array.<string>
    if (tokens[at] !== '<') return new Set([KIND_OF_NAME.find(([pattern]) => pattern.test(name))[1]]);
    const end = ends.get(at);
    if (!/^(?:Readonly|Partial|Required|NonNullable)$/.test(name)) { skip(); return new Set([KIND_OF_NAME.find(([pattern]) => pattern.test(name))[1]]); }
    at++;
    const kinds = whole();
    if (at !== end) throw new SyntaxError(`${name} takes one type`);
    at++;
    return kinds;
  };

  if (!tokens.length) return new Set();
  const kinds = whole();
  if (at < tokens.length) throw new SyntaxError(`"${tokens[at]}" is left over`);
  return kinds;
};

/**
 * What a type text allows: `lists`, `objects` and `functions`, which no attribute can hold, and the `others`.
 * A name alone, such as `Row`, doesn't tell, so it is one of the others, and so is a text that can't be read.
 */
const readType = (type) => {
  let kinds;
  try { kinds = kindsOf(String(type?.text ?? '')); } catch { kinds = new Set(['part']); }
  return {
    lists: kinds.has('list'), objects: kinds.has('object'), functions: kinds.has('function'),
    others: [...kinds].filter((kind) => !['nothing', 'list', 'object', 'function'].includes(kind)),
  };
};
/**
 * HTML runs what stands in an event handler attribute as code. A name of `on` and letters only, in any case, may be one.
 * The few words below are none.
 */
const isHandler = (name) => /^on[a-z]+$/i.test(name) && !/^(?:once|online|only|ontop)$/i.test(name);

/** A name that `setAttribute` takes: a letter, `_` or `:` first, then also digits, `-` and `.`. */
const isAttributeName = (name) => typeof name === 'string' && /^(?:[A-Za-z_:]|(?=[\u00c0-\uffff])\p{L})(?:[A-Za-z0-9_:.-]|(?=[\u00c0-\uffff])[\p{L}\p{M}])*$/u.test(name);
/** HTML folds the ASCII letters of an attribute name, and no others. */
const folded = (name) => name.replace(/[A-Z]/g, (letter) => letter.toLowerCase());
/** A property is read in the wrapper by its name, so it has to be a name of JavaScript. `$` begins the wrapper's own. */
const isVariable = (name) => /^(?!\$)[\p{ID_Start}_][\p{ID_Continue}$\u200c\u200d]*$/u.test(name);

/** Attributes in which `true` and `false` are words, where others are there or not. */
const isWord = (name) => /^(?:contenteditable|draggable|spellcheck|writingsuggestions|aria-.+)$/i.test(name);

/** An attribute holds text, so one that may be a list, an object or a function is left to the property that it stands for. */
/** The type of the attribute's field. One that can't be set gives a list, an object or a function to nobody, so it isn't taken. */
const fieldType = (decl, a) => {
  const field = (decl.members || []).find((m) => m.kind === 'field' && m.static !== true && m.name === attrFieldName(a));
  const { lists, objects, functions } = readType(field?.type);
  return (lists || objects || functions) && !propertyMembers(decl).includes(field) ? undefined : field?.type;
};
const attributesOf = (decl) => (decl.attributes || []).map((a) => (a.type?.text ? a : { ...a, type: fieldType(decl, a) })).filter((a, at, all) => {
  if (!isAttributeName(a.name)) throw new Error(`genWrapper: <${decl.tagName}> has an attribute name that not every browser can set: ${JSON.stringify(a.name)}`);
  const same = all.slice(0, at).find((other) => folded(other.name) === folded(a.name));
  if (same) throw new Error(`genWrapper: <${decl.tagName}> has two attributes that are one in HTML: ${JSON.stringify(same.name)} and ${JSON.stringify(a.name)}`);
  if (a.fieldName && !isVariable(a.fieldName)) throw new Error(`genWrapper: <${decl.tagName}> has a field name that the wrapper cannot use: ${JSON.stringify(a.fieldName)}`);
  if (isHandler(a.name)) throw new Error(`genWrapper: attribute "${a.name}" of <${decl.tagName}> may be an event handler of HTML, which no wrapper writes; choose another name or one with a hyphen, or declare an event`);
  const type = readType(a.type);
  if (!type.lists && !type.objects && !type.functions) return true;
  if (propertyMembers(decl).some((m) => m.name === attrFieldName(a))) return false;
  if (type.others.length || type.functions) return true; // a text can still be given, such as a function's name
  throw new Error(`genWrapper: attribute "${a.name}" of <${decl.tagName}> has the type "${a.type.text}", which no attribute can hold, and no property of that name can be set`);
});
/** No two of them may be one, or one of the two is lost, or the file does not parse. Each is `[name in the manifest, name made of it]`. */
const assertNames = (decl, names) => {
  const seen = new Map();
  for (const [name, made] of names) {
    if (!isVariable(made)) throw new Error(`genWrapper: <${decl.tagName}> has a name that no prop name can be made of: ${JSON.stringify(name)}`);
    if (seen.has(made)) throw new Error(`genWrapper: <${decl.tagName}> has two names that become one, ${JSON.stringify(made)}: ${JSON.stringify(seen.get(made))} and ${JSON.stringify(name)}`);
    seen.set(made, name);
  }
};
const propNames = (attrs, props) => [...attrs.map((a) => [a.name, attrFieldName(a)]), ...props.map((p) => [p.name, camel(p.name)])];
/** Words that JavaScript keeps, and names that the React wrapper calls: a prop of such a name is read under `$` and the name. */
const TAKEN = new Set(('arguments await break case catch class const continue debugger default delete do else enum eval export extends false finally for function if ' +
  'implements import in instanceof interface let new null package private protected public return static super switch this throw true try typeof var void while with yield ' +
  'undefined Map Object React Set String reportError useEffect useRef').split(' '));
const local = (name) => (TAKEN.has(name) ? `$${name}` : name);
const eventsOf = (decl) => decl.events || [];
const slotsOf = (decl) => decl.slots || [];
/** Property name an attribute reflects to (CEM `fieldName`), used to avoid double-emitting. */
const attrFieldName = (a) => a.fieldName || camel(a.name);

function assertCustomElement(decl) {
  if (!decl || !decl.customElement || !decl.tagName) {
    throw new Error(
      `genWrapper: declaration "${decl?.name ?? '?'}" is not a custom-element declaration ` +
        `(needs customElement:true + tagName). Consume mode wraps an existing tag — nothing to wrap. ` +
        `(flag, don't fake)`,
    );
  }
}

/** CEM type ({ text }) → a TS type annotation string. */
const tsType = (type) => (type && type.text ? type.text.replace(/(^\s*|\|\s*)function(?=\s*(?:\||$))/g, '$1Function') : 'unknown');

/** What Vue is told where the type is clear. A boolean is not in it: beside others it would turn what is not given into `false`. */
const VUE_CTORS = [['functions', 'Function'], ['lists', 'Array'], ['objects', 'Object'], ['text', 'String'], ['number', 'Number']];
/** CEM type text → a Vue runtime prop constructor, or a list of them (best-effort; defaults to String). `null` lets every value in. */
const vuePropCtor = (type) => {
  const { others, ...read } = readType(type);
  const ctors = VUE_CTORS.filter(([kind]) => read[kind] || others.includes(kind)).map(([, ctor]) => ctor);
  if (ctors.length && others.every((kind) => kind === 'text' || kind === 'number')) return ctors.length > 1 ? `[${ctors.join(', ')}]` : ctors[0];
  if (read.functions || read.lists || read.objects || others.includes('bigint or symbol')) return 'null';
  if (others.some((kind) => /boolean/.test(kind))) return 'Boolean';
  if (others.some((kind) => /number/.test(kind))) return 'Number';
  return 'String';
};

/**
 * The key that makes React 19 write an attribute. React sets a property instead where the element has one under the key:
 * for `scroll` it would replace the element's method, and a read-only property would throw. So the first letter is
 * small and the others are capitals, a spelling that a property is unlikely to have (`uRL`, `sCROLL`); HTML reads it as
 * the same name. A name with one letter gets its capital. Only ASCII letters change.
 */
const reactKey = (name) => {
  const one = (name.match(/[a-z]/gi) || []).length === 1;
  let first = !one;
  return name.replace(/[a-z]/gi, (letter) => {
    const small = first;
    first = false;
    return small ? letter.toLowerCase() : letter.toUpperCase();
  });
};
/** The key, where no declared property of the element has that very spelling. */
const reactAttribute = (decl, name) => {
  const key = reactKey(name);
  if ((decl.members || []).some((m) => m.static !== true && m.name === key)) {
    throw new Error(`genWrapper: <${decl.tagName}> has a property ${JSON.stringify(key)}, the spelling under which React would write the attribute ${JSON.stringify(name)}`);
  }
  return JSON.stringify(key);
};
/** What React writes there; nothing for null and undefined. */
const reactValue = (a) => {
  const value = local(attrFieldName(a));
  return isWord(a.name) ? `${value} == null ? undefined : String(${value})` : value;
};

// ── React emitter ────────────────────────────────────────────────────────────────────────
function reactWrapper(decl) {
  const tag = decl.tagName;
  const comp = pascal(decl.name);
  const attrs = attributesOf(decl);
  // Properties not already covered by a reflected attribute (avoid emitting both).
  const attrFields = new Set(attrs.map(attrFieldName));
  const props = propertyMembers(decl).filter((m) => !attrFields.has(m.name));
  const evs = eventsOf(decl);
  const handlers = evs.map((e) => [e.name, eventHandlerName(e.name)]);
  assertNames(decl, [['children', 'children'], ...propNames(attrs, props), ...handlers]);

  const propTypeLines = [
    ...attrs.map((a) => `  /** attribute */ ${attrFieldName(a)}?: ${tsType(a.type)};`),
    ...props.map((p) => `  /** property */ ${camel(p.name)}?: ${tsType(p.type)};`),
    ...evs.map((e) => `  ${eventHandlerName(e.name)}?: (event: ${e.type?.text || 'Event'}) => void;`),
    '  children?: React.ReactNode;',
  ];

  const destructure = [
    ...[...attrs.map(attrFieldName), ...props.map((p) => camel(p.name))].map((name) => (local(name) === name ? name : `${name}: ${local(name)}`)),
    ...evs.map((e) => eventHandlerName(e.name)),
    'children',
  ].join(', ');

  // Reactive properties: assigned on the element instance, never serialized to attributes. One that is left out again
  // gets the value that the element had before the wrapper assigned any, whatever the element has made of it by itself
  // since; one that it did not have is taken off.
  const propEffects = props
    .map(
      (p) =>
        `      [${JSON.stringify(p.name)}, ${local(camel(p.name))}],`,
    )
    .join('\n');

  // Events: bridge DOM events to React-style handler props.
  const eventEffects = evs
    .map(
      (e) => `    if (${eventHandlerName(e.name)}) {
      const h = (event: Event) => ${eventHandlerName(e.name)}!(event as ${e.type?.text || 'Event'});
      $el.addEventListener(${JSON.stringify(e.name)}, h);
      $cleanups.push(() => $el.removeEventListener(${JSON.stringify(e.name)}, h));
    }`,
    )
    .join('\n');

  // Attributes are passed with the element itself, not set in an effect.
  const attrProps = attrs.map((a) => `${reactAttribute(decl, a.name)}: ${reactValue(a)}`).join(', ');

  return `import React, { useEffect, useRef } from 'react';

export interface ${comp}Props {
${propTypeLines.join('\n')}
}

/**
 * Consume-mode React wrapper for <${tag.replaceAll('*/', '* /')}> — GENERATED from its CEM by #821 (do not edit).
 * Renders the existing custom element and forwards props/events; it does not reimplement it.
 * Made for React 19.
 */
export function ${comp}({ ${destructure} }: ${comp}Props) {
  const $ref = useRef<HTMLElement>(null);${props.length ? `
  const $own = useRef({ first: new Map<string, unknown>(), none: new Set<string>(), given: new Set<string>(), ever: new Set<string>() });` : ''}

  useEffect(() => {
    const $el = $ref.current;
    if (!$el) return;
    const $cleanups: Array<() => void> = [];
${props.length ? `    const $element = $el as unknown as Record<string, unknown>;
    const $props: Array<[string, unknown]> = [
${propEffects}
    ];
    const { first: $first, none: $none, given: $had, ever: $ever } = $own.current;
    const $given = new Map($props.filter(([, value]) => value !== undefined));
    const $look = (name: string) => {
      try {
        if (name in $element) $first.set(name, $element[name]);
        else $none.add(name);
      } catch { $none.delete(name); $ever.add(name); } // it can't be read, so what is set will stay, and it isn't read later
    };
    // What the element has before anything is set, all at once, because one property can change another.
    if ($given.size) for (const [name] of $props) if (!$first.has(name) && !$ever.has(name)) $look(name);
    // What is left out goes back before anything is set, so that it can't replace what is given: the last one first, and
    // once more what another one has changed or held back meanwhile. (Not what was read late: something was set by then.)
    const $back = [...$had].filter((name) => !$given.has(name)).reverse();
    for (const again of [false, true]) for (const name of $back) {
      $had.delete(name);
      try {
        if ($first.has(name)) {
          if (!again || !$none.has(name) && !Object.is($element[name], $first.get(name))) $element[name] = $first.get(name);
        } else if ($none.has(name) && !again) {
          if (Object.prototype.hasOwnProperty.call($element, name)) delete $element[name];
          else $element[name] = undefined;
        }
      } catch (error) { if (!again) reportError(error); } // the page stays
    }
    // The element may have been defined since: what it did not have at first, it can have now.
    for (const name of $given.keys()) if ($none.has(name) && !$had.has(name)) $look(name);
    for (const [name, value] of $given) {
      $had.add(name);
      $ever.add(name);
      $element[name] = value;
    }
` : ''}${eventEffects ? eventEffects + '\n' : ''}    return () => $cleanups.forEach((c) => c());
  });

  return React.createElement(${JSON.stringify(tag)}, { ref: $ref${attrProps ? ', ' + attrProps : ''} }, children);
}

export default ${comp};
`;
}

/** What Vue binds to an attribute: for `true` an empty one, for `false` none, except where these are words. */
const vueAttribute = (a) => {
  const value = `props.${attrFieldName(a)}`;
  if (isWord(a.name)) return `${value} == null ? null : String(${value})`;
  return vuePropCtor(a.type) === 'Boolean' ? `${value} === true ? '' : ${value} === false ? null : ${value}` : value;
};

// ── Vue emitter ──────────────────────────────────────────────────────────────────────────
function vueWrapper(decl) {
  const tag = decl.tagName;
  const comp = pascal(decl.name);
  const attrs = attributesOf(decl);
  const attrFields = new Set(attrs.map(attrFieldName));
  const props = propertyMembers(decl).filter((m) => !attrFields.has(m.name));
  const evs = eventsOf(decl);
  assertNames(decl, propNames(attrs, props));
  assertNames(decl, evs.map((e) => [e.name, eventHandlerName(e.name)]));

  const propDefs = [
    // Without a default, Vue takes a boolean that is not given for `false`.
    ...attrs.map((a) => `    ${attrFieldName(a)}: { type: ${vuePropCtor(a.type)}, required: false${isWord(a.name) ? ', default: undefined' : ''} },`),
    ...props.map((p) => `    ${camel(p.name)}: { type: ${vuePropCtor(p.type)}, required: false },`),
  ].join('\n');

  const emits = evs.map((e) => JSON.stringify(e.name)).join(', ');

  // Attributes are passed with `^`, Vue's sign for an attribute and not a property; a boolean one is there or not.
  // Properties via `.prop` to set the DOM property;
  // events via `onXxx` listeners that re-emit through Vue's emit.
  const renderBindings = [
    ...attrs.map((a) => `        ${JSON.stringify(`^${a.name}`)}: ${vueAttribute(a)},`),
    ...props.map((p) => `        ${JSON.stringify(`.${p.name}`)}: props.${camel(p.name)},`),
    ...evs.map((e) => `        '${eventHandlerName(e.name)}': (event: Event) => emit(${JSON.stringify(e.name)}, event),`),
  ].join('\n');

  return `import { defineComponent, h } from 'vue';

/**
 * Consume-mode Vue wrapper for <${tag.replaceAll('*/', '* /')}> — GENERATED from its CEM by #821 (do not edit).
 * Renders the existing custom element and forwards props/events; it does not reimplement it.
 * Server rendering with this wrapper needs Vue 3.5.27 or later.
 */
export default defineComponent({
  name: '${comp}',
  props: {
${propDefs}
  },
  emits: [${emits}],
  setup(props, { slots, emit }) {
    return () =>
      h(
        ${JSON.stringify(tag)},
        {
${renderBindings}
        },
        slots.default ? slots.default() : undefined,
      );
  },
});
`;
}

const EMITTERS = { react: reactWrapper, vue: vueWrapper };

/** File extension for a target's wrapper source. */
export const wrapperExtension = (target) => (target === 'vue' ? 'ts' : 'tsx');

/**
 * Generate consume-mode wrapper source for one CEM custom-element declaration + target.
 * @param {object} declaration A CEM `custom-element` declaration (customElement:true + tagName).
 * @param {('react'|'vue')} target
 * @returns {string} wrapper source
 */
export function generateWrapper(declaration, target) {
  assertCustomElement(declaration);
  const emit = EMITTERS[target];
  if (!emit) throw new Error(`genWrapper: unknown target "${target}" (supported: ${TARGETS.join(', ')})`);
  return emit(declaration);
}

/**
 * Pull the custom-element declarations out of a CEM manifest ({ modules: [...] }).
 * @returns {Array<{ declaration: object, module: string }>}
 */
export function customElementDeclarations(manifest) {
  const out = [];
  for (const mod of manifest?.modules || []) {
    for (const decl of mod.declarations || []) {
      if (decl.customElement && decl.tagName) out.push({ declaration: decl, module: mod.path });
    }
  }
  return out;
}
