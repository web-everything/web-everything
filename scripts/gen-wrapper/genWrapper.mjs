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
/** What HTML and the browsers run as code when it stands in an attribute, each after `on`. */
export const HANDLERS = new Set(`abort activate afterprint afterscriptexecute animationcancel animationend animationiteration animationstart appinstalled auxclick
  beforecopy beforecut beforeinput beforeinstallprompt beforeload beforematch beforepaste beforeprint beforescriptexecute beforetoggle beforeunload
  beforexrselect begin blur bounce cancel canplay canplaythrough change click close command contentvisibilityautostatechange contextlost contextmenu
  contextrestored copy cuechange cut dblclick devicemotion deviceorientation deviceorientationabsolute drag dragend dragenter dragexit dragleave dragover
  dragstart drop durationchange emptied encrypted end ended enterpictureinpicture error finish focus focusin focusout formdata freeze fullscreenchange
  fullscreenerror gamepadconnected gamepaddisconnected gesturechange gestureend gesturestart gotpointercapture hashchange input interest invalid keydown
  keypress keyup languagechange leavepictureinpicture load loadeddata loadedmetadata loadend loadstart location loseinterest lostpointercapture message
  messageerror mousedown mouseenter mouseleave mousemove mouseout mouseover mouseup mousewheel mozfullscreenchange mozfullscreenerror offline online
  orientationchange overscroll pagehide pagereveal pageshow pageswap paste pause play playing pointercancel pointerdown pointerenter pointerleave
  pointerlockchange pointerlockerror pointermove pointerout pointerover pointerrawupdate pointerup popstate prerenderingchange progress promptaction
  promptdismiss ratechange readystatechange rejectionhandled repeat reset resize resume scroll scrollend scrollsnapchange scrollsnapchanging search
  securitypolicyviolation seeked seeking select selectionchange selectstart show slotchange stalled start storage submit suspend timeupdate toggle
  touchcancel touchend touchmove touchstart transitioncancel transitionend transitionrun transitionstart unhandledrejection unload validationstatuschange
  visibilitychange volumechange waiting waitingforkey wheel zoom`.split(/\s+/));
const isHandler = (name) => /^on(?:webkit|ms)/i.test(name) || /^on/i.test(name) && HANDLERS.has(name.slice(2).toLowerCase());

/** Attributes in which `true` and `false` are words, where others are there or not. */
const isWord = (name) => /^(?:contenteditable|draggable|spellcheck|writingsuggestions|aria-.+)$/i.test(name);

/** An attribute holds text, so one that may be a list, an object or a function is left to the property that it stands for. */
const attributesOf = (decl) => (decl.attributes || []).filter((a) => {
  if (isHandler(a.name)) throw new Error(`genWrapper: attribute "${a.name}" of <${decl.tagName}> is an event handler of HTML, which no wrapper writes; declare an event`);
  const type = readType(a.type);
  if (!type.lists && !type.objects && !type.functions) return true;
  if (propertyMembers(decl).some((m) => m.name === attrFieldName(a))) return false;
  if (type.others.length || type.functions) return true; // a text can still be given, such as a function's name
  throw new Error(`genWrapper: attribute "${a.name}" of <${decl.tagName}> has the type "${a.type.text}", which no attribute can hold, and no property of that name can be set`);
});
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
const tsType = (type) => (type && type.text ? type.text : 'unknown');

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
 * The key that makes React 19 write an attribute. By the attribute's own name it would set a property wherever the
 * element has one: for `scroll` it would replace the element's method, and a read-only property would throw. No
 * property is written in capitals, and HTML lowercases only ASCII letters in attribute names.
 * A name that starts with `on` uses ASCII lowercase, as React has rules of its own for those.
 * Non-ASCII characters must stay unchanged, including those whose case mapping expands.
 */
const reactAttribute = (name) => `'${/^on/i.test(name)
  ? name.replace(/[A-Z]/g, (letter) => letter.toLowerCase())
  : name.replace(/[a-z]/g, (letter) => letter.toUpperCase())}'`;
/** What React writes there; nothing for null and undefined. */
const reactValue = (a) => (isWord(a.name) ? `${attrFieldName(a)} == null ? undefined : String(${attrFieldName(a)})` : attrFieldName(a));

// ── React emitter ────────────────────────────────────────────────────────────────────────
function reactWrapper(decl) {
  const tag = decl.tagName;
  const comp = pascal(decl.name);
  const attrs = attributesOf(decl);
  // Properties not already covered by a reflected attribute (avoid emitting both).
  const attrFields = new Set(attrs.map(attrFieldName));
  const props = propertyMembers(decl).filter((m) => !attrFields.has(m.name));
  const evs = eventsOf(decl);

  const propTypeLines = [
    ...attrs.map((a) => `  /** attribute */ ${attrFieldName(a)}?: ${tsType(a.type)};`),
    ...props.map((p) => `  /** property */ ${camel(p.name)}?: ${tsType(p.type)};`),
    ...evs.map((e) => `  ${eventHandlerName(e.name)}?: (event: ${e.type?.text || 'Event'}) => void;`),
    '  children?: React.ReactNode;',
  ];

  const destructure = [
    ...attrs.map((a) => attrFieldName(a)),
    ...props.map((p) => camel(p.name)),
    ...evs.map((e) => eventHandlerName(e.name)),
    'children',
  ].join(', ');

  // Reactive properties: assigned on the element instance, never serialized to attributes. One that is left out again
  // gets the value that the element had before the wrapper assigned any, whatever the element has made of it by itself
  // since; one that it did not have is taken off.
  const propEffects = props
    .map(
      (p) =>
        `      [${JSON.stringify(p.name)}, ${camel(p.name)}],`,
    )
    .join('\n');

  // Events: bridge DOM events to React-style handler props.
  const eventEffects = evs
    .map(
      (e) => `    if (${eventHandlerName(e.name)}) {
      const h = (event: Event) => ${eventHandlerName(e.name)}!(event as ${e.type?.text || 'Event'});
      el.addEventListener('${e.name}', h);
      cleanups.push(() => el.removeEventListener('${e.name}', h));
    }`,
    )
    .join('\n');

  // Attributes render inline on the element, so they are there when it connects, and in what a server writes.
  const attrProps = attrs.map((a) => `${reactAttribute(a.name)}: ${reactValue(a)}`).join(', ');

  return `import React, { useEffect, useRef } from 'react';

export interface ${comp}Props {
${propTypeLines.join('\n')}
}

/**
 * Consume-mode React wrapper for <${tag}> — GENERATED from its CEM by #821 (do not edit).
 * Renders the existing custom element and forwards props/events; it does not reimplement it.
 */
export function ${comp}({ ${destructure} }: ${comp}Props) {
  const ref = useRef<HTMLElement>(null);${props.length ? `
  const $own = useRef({ first: new Map<string, unknown>(), none: new Set<string>(), given: new Set<string>(), ever: new Set<string>() });` : ''}

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const cleanups: Array<() => void> = [];
${props.length ? `    const $element = el as unknown as Record<string, unknown>;
    const $props: Array<[string, unknown]> = [
${propEffects}
    ];
    const { first, none, given, ever } = $own.current;
    const $given = new Map($props.filter(([, value]) => value !== undefined));
    const look = (name: string) => {
      try {
        if (name in $element) first.set(name, $element[name]);
        else none.add(name);
      } catch { none.delete(name); } // it can't be read, so what is set will stay
    };
    // What the element has before anything is set, all at once, because one property can change another.
    if ($given.size) for (const [name] of $props) if (!first.has(name) && !ever.has(name)) look(name);
    // What is left out goes back before anything is set, so that it can't replace what is given: the last one first, and
    // once more what another one has changed or held back meanwhile. (Not what was read late: something was set by then.)
    const back = [...given].filter((name) => !$given.has(name)).reverse();
    for (const again of [false, true]) for (const name of back) {
      given.delete(name);
      try {
        if (first.has(name)) {
          if (!again || !none.has(name) && !Object.is($element[name], first.get(name))) $element[name] = first.get(name);
        } else if (none.has(name) && !again) {
          if (Object.prototype.hasOwnProperty.call($element, name)) delete $element[name];
          else $element[name] = undefined;
        }
      } catch (error) { if (!again) reportError(error); } // the page stays
    }
    // The element may have been defined since: what it did not have at first, it can have now.
    for (const name of $given.keys()) if (none.has(name) && !given.has(name)) look(name);
    for (const [name, value] of $given) {
      given.add(name);
      ever.add(name);
      $element[name] = value;
    }
` : ''}${eventEffects ? eventEffects + '\n' : ''}    return () => cleanups.forEach((c) => c());
  });

  return React.createElement('${tag}', { ref${attrProps ? ', ' + attrProps : ''} }, children);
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

  const propDefs = [
    // Without a default, Vue takes a boolean that is not given for `false`.
    ...attrs.map((a) => `    ${attrFieldName(a)}: { type: ${vuePropCtor(a.type)}, required: false${isWord(a.name) ? ', default: undefined' : ''} },`),
    ...props.map((p) => `    ${camel(p.name)}: { type: ${vuePropCtor(p.type)}, required: false },`),
  ].join('\n');

  const emits = evs.map((e) => `'${e.name}'`).join(', ');

  // Attributes are passed with `^`, so that Vue never sets a property of that name; a boolean one is there or not.
  // Properties via `.prop` to set the DOM property;
  // events via `onXxx` listeners that re-emit through Vue's emit.
  const renderBindings = [
    ...attrs.map((a) => `        '^${a.name}': ${vueAttribute(a)},`),
    ...props.map((p) => `        '.${p.name}': props.${camel(p.name)},`),
    ...evs.map((e) => `        '${eventHandlerName(e.name)}': (event: Event) => emit('${e.name}', event),`),
  ].join('\n');

  return `import { defineComponent, h } from 'vue';

/**
 * Consume-mode Vue wrapper for <${tag}> — GENERATED from its CEM by #821 (do not edit).
 * Renders the existing custom element and forwards props/events; it does not reimplement it.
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
        '${tag}',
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
