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

import ts from 'typescript';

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
/**
 * The one way in which a text of a manifest is written into a wrapper: as a JavaScript string of exactly that text.
 * What could end a script of a page, or a line, is written as an escape. Every other name in a wrapper is a checked identifier.
 */
const quoted = (text) => JSON.stringify(text).replace(/<(?=[/!])|[\u2028\u2029]/g, (sign) => `\\u${sign.charCodeAt(0).toString(16).padStart(4, '0')}`);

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
const KINDS = ['nothing', 'part', 'text', 'boolean', 'number', 'bigint or symbol', 'function', 'list', 'object', 'name of a boolean', 'name of a number', 'name', 'anything'];
const KIND_OF_NAME = [
  [/^(?:null|undefined)$/, 'nothing'], [/^string$/, 'text'], [/^(?:bigint|symbol|\d\w*n)$/, 'bigint or symbol'], [/^(?:boolean|true|false)$/, 'boolean'], [/^(?:number|\d.*)$/, 'number'],
  [/^function$/i, 'function'], [/^(?:readonly)?array$/i, 'list'], [/^(?:object|record)$/i, 'object'], [/^(?:Readonly|Weak)?(?:Map|Set)$/, 'object'],
  [/^(?:any|unknown)$/, 'anything'], [/^String$/, 'text'], [/^Boolean$/, 'boolean'], [/^Number$/, 'number'],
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
      return new Set([called ? 'function' : empty ? 'anything' : 'object']); // `{}` is anything but null
    }
    at++;
    if (start === '-') return single(); // a number
    if (/^['"`]/.test(start ?? '')) return new Set(['text']);
    if (start === '*') return new Set(['anything']);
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
  let readable = true;
  try { kinds = kindsOf(String(type?.text ?? '')); } catch { kinds = new Set(['part']); readable = false; }
  return {
    readable,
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

/** Reads a source as the kind of file that it is written to: `<a>` begins an element in a `.tsx` file, and nothing like it in a `.ts` file. */
const readFile = (source, extension) => ts.createSourceFile(`wrapper.${extension}`, source, ts.ScriptTarget.Latest, true, extension === 'tsx' ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
const kindsNamed = (names) => names.trim().split(/\s+/).map((name) => ts.SyntaxKind[name]);
/**
 * All that a type may be made of, down to its last sign: other types, names, plain texts and numbers. What isn't here is refused,
 * so nothing that TypeScript's parser lets pass in a type, now or later, is written without having been thought of.
 */
const PARTS_OF_A_TYPE = new Set(kindsNamed(`
  AnyKeyword BigIntKeyword BooleanKeyword NeverKeyword NullKeyword NumberKeyword ObjectKeyword StringKeyword SymbolKeyword UndefinedKeyword UnknownKeyword VoidKeyword
  ArrayType ConditionalType ConstructorType FunctionType IndexedAccessType InferType IntersectionType LiteralType MappedType NamedTupleMember OptionalType ParenthesizedType
  RestType TemplateLiteralType TemplateLiteralTypeSpan ThisType TupleType TypeLiteral TypeOperator TypePredicate TypeQuery TypeReference UnionType
  CallSignature ConstructSignature IndexSignature MethodSignature PropertySignature Parameter TypeParameter ComputedPropertyName
  Identifier QualifiedName PropertyAccessExpression StringLiteral NoSubstitutionTemplateLiteral TemplateHead TemplateMiddle TemplateTail
  NumericLiteral BigIntLiteral PrefixUnaryExpression TrueKeyword FalseKeyword
  AbstractKeyword AsKeyword AssertsKeyword ConstKeyword ExtendsKeyword InKeyword InferKeyword IsKeyword KeyOfKeyword NewKeyword ReadonlyKeyword ThisKeyword TypeOfKeyword UniqueKeyword
  AmpersandToken BarToken CloseBraceToken CloseBracketToken CloseParenToken ColonToken CommaToken DotDotDotToken DotToken EqualsGreaterThanToken EqualsToken GreaterThanToken
  LessThanToken MinusToken OpenBraceToken OpenBracketToken OpenParenToken PlusToken QuestionToken SemicolonToken SyntaxList`));
/** Where some of them may stand; elsewhere they are part of a value, or of no type. */
const ONLY_IN = new Map(Object.entries({
  AbstractKeyword: 'ConstructorType', InKeyword: 'TypeParameter', ReadonlyKeyword: 'TypeOperator MappedType PropertySignature IndexSignature',
  ConstKeyword: 'TypeParameter', DotToken: 'QualifiedName PropertyAccessExpression', EqualsToken: 'TypeParameter', MinusToken: 'PrefixUnaryExpression MappedType', PlusToken: 'MappedType',
  PrefixUnaryExpression: 'LiteralType', PropertyAccessExpression: 'ComputedPropertyName PropertyAccessExpression', TypePredicate: 'FunctionType CallSignature MethodSignature',
}).map(([name, places]) => [ts.SyntaxKind[name], kindsNamed(places)]));
/** If a node is a type with nothing else in it. `getChildren` gives each sign of the text, also one that the tree has no word for. Of the notes it gives some; they may stand anywhere. */
const isType = (node, file, parent) => PARTS_OF_A_TYPE.has(node.kind) && (ONLY_IN.get(node.kind)?.includes(parent) ?? true) &&
  (!ts.isIdentifier(node) || /^[\p{ID_Start}$_][\p{ID_Continue}$]*$/u.test(node.getText(file))) &&
  node.getChildren(file).every((child) => ts.isJSDoc(child) || isType(child, file, node.kind === ts.SyntaxKind.SyntaxList ? parent : node.kind));
/** The one TypeScript type that a text holds, without what stands around it; `undefined` where it holds anything else. */
const typeIn = (text) => {
  try {
    const file = readFile(`type X = ${text}`, 'tsx');
    const [first, ...more] = file.statements;
    if (!more.length && !file.parseDiagnostics.length && isType(first.type, file)) return first.type.getText(file);
  } catch { /* nested too deep to be read */ }
  return undefined;
};

/** A type that means the same in every file: words of TypeScript, texts and numbers, with `|` and brackets. */
const isPlain = (text) => /^(?:[\s|()[\]]|'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|(?<![\w$'"])(?:string|number|boolean|bigint|symbol|null|undefined|true|false|-?\d+(?:\.\d+)?))+$/.test(text);
/**
 * An attribute without a type of its own has the type of its field. Where that says nothing here, the attribute is `loose`:
 * it takes text, numbers and booleans, and the wrapper refuses lists, objects and functions when they are given. It is so
 * without a field or a type, with a list, an object or a function that can't be set, and with a name from another file.
 * A type of its own that says nothing, such as `unknown`, makes it loose too.
 */
const withFieldType = (decl, a, fields, settable) => {
  if (a.type?.text) return a;
  const field = fields.get(fieldOf(a));
  const { readable, lists, objects, functions } = readType(field?.type);
  if (!readable) throw new Error(`genWrapper: <${decl.tagName}> has a field ${JSON.stringify(field.name)} whose type can't be read: ${JSON.stringify(field.type.text)}`);
  if (lists || objects || functions) return settable.has(field.name) ? { ...a, type: field.type } : { ...a, type: undefined, loose: true };
  const text = field?.type?.text && typeIn(field.type.text);
  return text && isPlain(text) ? { ...a, type: { text } } : { ...a, type: undefined, loose: true };
};
/** If a type names a text besides `true`, `false` and nothing, as `'mixed'`, which no boolean can stand for. */
const hasOtherWord = (text) => [...text.matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|`[^`]*`/g)].some(([, one, two]) => !['true', 'false', ''].includes(one ?? two));
/** If a type is of this kind and no other, except for null and undefined. */
const isOnly = ({ readable, lists, objects, functions, others }, kind) => readable && !lists && !objects && !functions &&
  others.includes(kind) && others.every((one) => one === kind || one === 'nothing');
const attributesOf = (decl) => {
  const fields = new Map((decl.members || []).filter((m) => m.kind === 'field' && m.static !== true).map((m) => [m.name, m]));
  const settable = new Set(propertyMembers(decl).map((m) => m.name));
  const seen = new Map();
  return (decl.attributes || []).flatMap(({ loose: _, byProperty: __, ...given }, index) => { // the first two are ours, not the manifest's
    const place = `attributes[${index}]`;
    if (!isAttributeName(given.name)) throw new Error(`genWrapper: <${decl.tagName}> has an attribute name that not every browser can set, at ${place}.name`);
    const same = seen.get(folded(given.name));
    if (same !== undefined) throw new Error(`genWrapper: <${decl.tagName}> has two attributes that are one in HTML: ${JSON.stringify(same)} and ${JSON.stringify(given.name)}`);
    seen.set(folded(given.name), given.name);
    // `__proto__` is a name of JavaScript, but as the key of an object it replaces the prototype.
    if (given.fieldName && (typeof given.fieldName !== 'string' || given.fieldName === '__proto__' || !isVariable(given.fieldName))) {
      throw new Error(`genWrapper: <${decl.tagName}> has a field name that the wrapper cannot use, at ${place}.fieldName`);
    }
    if (isHandler(given.name)) throw new Error(`genWrapper: attribute "${given.name}" of <${decl.tagName}> may be an event handler of HTML, which no wrapper writes; choose another name or one with a hyphen, or declare an event`);
    const a = withFieldType(decl, given, fields, settable);
    const type = readType(a.type);
    if (!type.lists && !type.objects && !type.functions) {
      // Text in the attribute and a boolean in the property, as `pressed="false"`: the wrapper takes the boolean and sets the property.
      if (settable.has(fieldOf(a)) && isOnly(type, 'text') && !hasOtherWord(a.type.text) && isOnly(readType(fields.get(fieldOf(a)).type), 'boolean')) return [{ ...a, byProperty: true }];
      if (type.others.length && type.others.every((kind) => kind.startsWith('name'))) {
        throw new Error(`genWrapper: attribute "${a.name}" of <${decl.tagName}> has the type "${a.type.text}", a name that can't be looked up here; write out what it stands for`);
      }
      return [type.others.includes('anything') ? { ...a, type: undefined, loose: true } : a];
    }
    // An attribute holds text, so one that may be a list, an object or a function is left to the property that it stands for.
    if (settable.has(fieldOf(a))) return [];
    // Without one, only what is left of the type can be given.
    if (type.others.length) return [{ ...a, type: undefined, loose: true }];
    throw new Error(`genWrapper: attribute "${a.name}" of <${decl.tagName}> has the type "${a.type.text}", which no attribute can hold, and no property of that name can be set`);
  });
};
/** Where a member or an event stands in the manifest, for a message that must not repeat its text. */
const placeOf = (decl, list, { name }) => `${list}[${(decl[list] || []).findIndex((entry) => entry.name === name)}].name`;
/** A property is set on the element under its name, so `__proto__` would replace the element's prototype. An event may have it. */
const assertMemberNames = (decl) => {
  for (const [list, entries, refused] of [['members', propertyMembers(decl), '__proto__'], ['events', eventsOf(decl), '']]) {
    for (const entry of entries) {
      if (typeof entry.name !== 'string' || !entry.name || entry.name === refused) throw new Error(`genWrapper: <${decl.tagName}> has a name that no wrapper can write, at ${placeOf(decl, list, entry)}`);
    }
  }
};
/** No two of them may be one, or one of the two is lost, or the file does not parse. Each is `[name in the manifest, name made of it, its list, its entry]`. */
const assertNames = (decl, names) => {
  const seen = new Map();
  for (const [name, made, list, entry] of names) {
    if (!isVariable(made)) throw new Error(`genWrapper: <${decl.tagName}> has a name that no prop name can be made of, at ${placeOf(decl, list, entry)}`);
    if (seen.has(made)) throw new Error(`genWrapper: <${decl.tagName}> has two names that become one, ${JSON.stringify(made)}: ${JSON.stringify(seen.get(made))} and ${JSON.stringify(name)}`);
    seen.set(made, name);
  }
};
/** The names that must differ. An attribute that is left to its property counts under both: the field's name, which a second attribute for it would have, and the prop's, which is written. */
const propNames = (attrs, props) => [
  ...attrs.flatMap((a) => [...new Set([attrFieldName(a), ...(a.byProperty ? [propName(fieldOf(a))] : [])])].map((made) => [a.name, made, 'attributes', a])),
  ...props.map((p) => [p.name, propName(p.name), 'members', p]),
];
/** What a wrapper writes: attributes, and properties that no attribute stands for. Its names are those of all that is given, also of the attributes that are `left` to their property. */
const givenOf = (decl) => {
  assertMemberNames(decl);
  const all = attributesOf(decl);
  const without = (attributes) => {
    const covered = new Set(attributes.map((a) => fieldOf(a)));
    return propertyMembers(decl).filter((m) => !covered.has(m.name));
  };
  const attrs = all.filter((a) => !a.byProperty);
  return { attrs, props: without(attrs), names: propNames(all, without(all)), left: all.filter((a) => a.byProperty) };
};
/** Words that JavaScript keeps, and names that the React wrapper calls: a prop of such a name is read under `$` and the name. */
const TAKEN = new Set(('arguments await break case catch class const continue debugger default delete do else enum eval export extends false finally for function if ' +
  'implements import in instanceof interface let new null package private protected public return static super switch this throw true try typeof var void while with yield ' +
  'undefined Map Object React Set String reportError useLayoutEffect useRef').split(' '));
const local = (name) => (TAKEN.has(name) ? `$${name}` : name);
/** Values that a wrapper of this target reads by their name: a component of that name would hide them. */
const HIDDEN = { react: ['Map', 'Object', 'React', 'Set', 'String'], vue: [] };
const eventsOf = (decl) => decl.events || [];
const slotsOf = (decl) => decl.slots || [];
/** Property name an attribute reflects to (CEM `fieldName`), used to avoid double-emitting. */
const fieldOf = (a) => a.fieldName || camel(a.name);
/** React and Vue keep `key` and `ref` for themselves: a wrapper never receives them, so its props have other names. */
const propName = (name) => new Map([['key', 'elementKey'], ['ref', 'elementRef']]).get(camel(name)) ?? camel(name);
const attrFieldName = (a) => (['key', 'ref'].includes(fieldOf(a)) ? propName(fieldOf(a)) : fieldOf(a));

/** A name that a custom element can have: these letters, with a hyphen, and none of the names that SVG and MathML took before. */
const isTag = (name) => /^[a-z][-.\d_a-z\xB7\xC0-\xD6\xD8-\xF6\xF8-\u037D\u037F-\u1FFF\u200C\u200D\u203F\u2040\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD\u{10000}-\u{EFFFF}]*$/u.test(name) &&
  name.includes('-') && !/^(?:annotation-xml|color-profile|font-face(?:-(?:src|uri|format|name))?|missing-glyph)$/.test(name);

function assertCustomElement(decl) {
  if (!decl || !decl.customElement || !decl.tagName) {
    throw new Error(
      `genWrapper: declaration "${decl?.name ?? '?'}" is not a custom-element declaration ` +
        `(needs customElement:true + tagName). Consume mode wraps an existing tag — nothing to wrap. ` +
        `(flag, don't fake)`,
    );
  }
  if (typeof decl.tagName !== 'string' || !isTag(decl.tagName)) throw new Error('genWrapper: the tagName of a declaration is not a name that a custom element can have');
}

/** A name as it can stand in a comment of the wrapper. */
const asNote = (name) => name.replaceAll('*/', '* /');

/** The type of an attribute, a property or an event, as it is written into a wrapper. Every type text of a manifest comes through here. */
const tsType = (decl, kind, { name, type }, missing = 'unknown') => {
  if (!type?.text) return missing;
  const text = typeIn(String(type.text).replace(/(^\s*|\|\s*)function(?=\s*(?:\||$))/g, '$1Function'));
  if (text === undefined || /<[/!]|[\u2028\u2029]/.test(text)) throw new Error(`genWrapper: the ${kind} ${JSON.stringify(name)} of <${decl.tagName}> has a type that is not one TypeScript type which this generator writes: ${JSON.stringify(type.text)}`);
  return text;
};

/** What Vue is told where the type is clear. A boolean is not in it: beside others it would turn what is not given into `false`. */
const VUE_CTORS = [['functions', 'Function'], ['lists', 'Array'], ['objects', 'Object'], ['text', 'String'], ['number', 'Number']];
/** CEM type text → a Vue runtime prop constructor, or a list of them (best-effort; defaults to String). `null` lets every value in. */
const vuePropCtor = (type) => {
  const { others, ...read } = readType(type);
  const ctors = VUE_CTORS.filter(([kind]) => read[kind] || others.includes(kind)).map(([, ctor]) => ctor);
  if (others.includes('boolean') && others.length > 1 && !read.functions && !read.lists && !read.objects) {
    return others.every((kind) => /^(?:text|number|boolean)$/.test(kind)) ? `[${ctors.join(', ')}, Boolean]` : 'null'; // Boolean last, or '' becomes true
  }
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
const reactAttribute = (decl, name, members) => {
  const key = reactKey(name);
  if (members.has(key)) {
    throw new Error(`genWrapper: <${decl.tagName}> has a property ${JSON.stringify(key)}, the spelling under which React would write the attribute ${JSON.stringify(name)}`);
  }
  return quoted(key);
};
/** What a wrapper with loose attributes brings along to write them. */
const looseText = (decl, attrs) => (attrs.some((a) => a.loose) ? `
/** What an attribute without a known type gets. A list, an object or a function is reported and not written. */
const $text = (name: string, value: unknown, word = false) => {
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'object' || typeof value === 'function') {
    console.error(${quoted(`<${decl.tagName}>: a list, an object or a function can't be written as the attribute`)}, name);
    return undefined;
  }
  if (word || typeof value !== 'boolean') return String(value);
  return value ? '' : undefined;
};
` : '');
const written = (a, value) => `$text(${quoted(a.name)}, ${value}${isWord(a.name) ? ', true' : ''})`;

/** What React writes there; nothing for null and undefined. */
const reactValue = (a) => {
  const value = local(attrFieldName(a));
  if (a.loose) return written(a, value);
  return isWord(a.name) ? `${value} == null ? undefined : String(${value})` : value;
};

// ── React emitter ────────────────────────────────────────────────────────────────────────
function reactWrapper(decl) {
  const tag = decl.tagName;
  const comp = pascal(decl.name);
  const { attrs, props, names, left } = givenOf(decl);
  // Their types are checked although they are not written.
  for (const a of left) tsType(decl, 'attribute', a);
  const evs = eventsOf(decl);
  const handlers = evs.map((e) => [e.name, eventHandlerName(e.name), 'events', e]);
  assertNames(decl, [['children', 'children'], ...names, ...handlers]);

  const propTypeLines = [
    ...attrs.map((a) => `  /** attribute */ ${attrFieldName(a)}?: ${a.loose ? 'string | number | boolean | null' : tsType(decl, 'attribute', a)};`),
    ...props.map((p) => `  /** property */ ${propName(p.name)}?: ${tsType(decl, 'property', p)};`),
    ...evs.map((e) => `  ${eventHandlerName(e.name)}?: (event: ${tsType(decl, 'event', e, 'Event')}) => void;`),
    '  children?: React.ReactNode;',
  ];

  const destructure = [
    ...[...attrs.map(attrFieldName), ...props.map((p) => propName(p.name))].map((name) => (local(name) === name ? name : `${name}: ${local(name)}`)),
    ...evs.map((e) => eventHandlerName(e.name)),
    'children',
  ].join(', ');

  // Reactive properties: assigned on the element instance, never serialized to attributes, and in a layout effect: before the
  // browser shows the element or takes a press on it. One that is left out again
  // gets the value that the element had before the wrapper assigned any, whatever the element has made of it by itself
  // since; one that it did not have is taken off.
  const propEffects = props
    .map(
      (p) =>
        `      [${quoted(p.name)}, ${local(propName(p.name))}],`,
    )
    .join('\n');

  // Events: bridge DOM events to React-style handler props.
  const eventEffects = evs
    .map(
      (e) => `    if (${eventHandlerName(e.name)}) {
      const h = (event: Event) => ${eventHandlerName(e.name)}!(event as ${tsType(decl, 'event', e, 'Event')});
      $el.addEventListener(${quoted(e.name)}, h);
      $cleanups.push(() => $el.removeEventListener(${quoted(e.name)}, h));
    }`,
    )
    .join('\n');

  // Attributes are passed with the element itself, not set in an effect.
  const members = new Set((decl.members || []).filter((m) => m.static !== true).map((m) => m.name));
  const attrProps = attrs.map((a) => `${reactAttribute(decl, a.name, members)}: ${reactValue(a)}`).join(', ');

  return `import React, { useLayoutEffect, useRef } from 'react';

export interface ${comp}Props {
${propTypeLines.join('\n')}
}
${looseText(decl, attrs)}
/**
 * Consume-mode React wrapper for <${asNote(tag)}> — GENERATED from its CEM by #821 (do not edit).
 * Renders the existing custom element and forwards props/events; it does not reimplement it.
 * Made for React 19.
 */
export function ${comp}({ ${destructure} }: ${comp}Props) {
  const $ref = useRef<HTMLElement>(null);${props.length ? `
  const $own = useRef({ first: new Map<string, unknown>(), none: new Set<string>(), given: new Set<string>(), ever: new Set<string>(), owed: new Map<string, unknown>(), moved: new Set<string>() });` : ''}

  useLayoutEffect(() => {
    const $el = $ref.current;
    if (!$el) return;
    const $cleanups: Array<() => void> = [];
${props.length ? `    const $element = $el as unknown as Record<string, unknown>;
    const $props: Array<[string, unknown]> = [
${propEffects}
    ];
    const { first: $first, none: $none, given: $had, ever: $ever, owed: $owed, moved: $moved } = $own.current;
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
    // With them goes what another property held back before, unless it has changed since: that is somebody else's value.
    // Looked at on every draw: a change that was seen once counts, also when the value is the same again later.
    const $again = $back.length > 0;
    for (const [name, value] of $owed) if (!$given.has(name)) try {
      if (!Object.is($element[name], value)) $owed.delete(name);
      else if ($again) $back.push(name);
    } catch { /* it can't be read now */ }
    const $failed = new Set<string>();
    const $kept = new Set<string>();
    for (const again of [false, true]) for (const name of $back) {
      $had.delete(name);
      try {
        // One that a new limit has moved before has moved again since the others went back, and not to a first value: that is taken for
        // somebody else's change. One that no new limit has moved is written in any case: the element may round it on its way back.
        if (!again && $moved.has(name) && !Object.is($element[name], $owed.get(name)) && !$back.some((other) => Object.is($element[name], $first.get(other)))) $kept.add(name);
        if ($kept.has(name)) continue;
        if ($first.has(name)) {
          if (!again || !$none.has(name) && !Object.is($element[name], $first.get(name))) $element[name] = $first.get(name);
        } else if ($none.has(name) && !again) {
          if (Object.prototype.hasOwnProperty.call($element, name)) delete $element[name];
          else $element[name] = undefined;
        }
      } catch (error) { // the page stays
        if (!$failed.has(name)) reportError(error);
        $failed.add(name);
      }
    }
    // The element may have been defined since: what it did not have at first, it can have now.
    for (const name of $given.keys()) if ($none.has(name) && !$had.has(name)) $look(name);
    for (const [name, value] of $given) {
      $had.add(name);
      $ever.add(name);
      $owed.delete(name); // before it is written, as that can fail
      $moved.delete(name);
      $element[name] = value;
    }
    // What waits is read again after this draw's own changes: one that has moved to a value given here, such as a new limit, waits on.
    // Any other change is somebody else's, made while this draw was writing, and stays.
    for (const name of new Set([...$owed.keys(), ...$back])) {
      if ($kept.has(name)) $owed.delete(name);
      else try {
        const now = $element[name];
        const stands = Object.is(now, $owed.get(name)) || $back.includes(name) && !$moved.has(name);
        const mine = stands || [...$given.values()].some((value) => Object.is(value, now));
        if (!stands && mine) $moved.add(name);
        if (mine && $first.has(name) && !Object.is(now, $first.get(name))) $owed.set(name, now);
        else $owed.delete(name);
      } catch { /* it can't be read now, and waits on */ }
    }
` : ''}${eventEffects ? eventEffects + '\n' : ''}    return () => $cleanups.forEach((c) => c());
  });

  return React.createElement(${quoted(tag)}, { ref: $ref${attrProps ? ', ' + attrProps : ''} }, children);
}

export default ${comp};
`;
}

/** Vue lets null in at run time, but a page's own types would refuse it: a type that names null is written out. */
const takesNull = (type) => /\bnull\b/.test(type?.text) && isPlain(type.text);
/** How Vue is told of a prop. Without a default, it takes a boolean that is not given for `false`: right for one alone, not beside others. */
const vueProp = (decl, kind, field, name, ctor, word = false) => `    ${name}: { type: ${ctor}${takesNull(field.type) ? ` as unknown as PropType<${tsType(decl, kind, field)}>` : ''}, required: false${word || ctor.endsWith(', Boolean]') ? ', default: undefined' : ''} },`;
/** What Vue binds to an attribute: for `true` an empty one, for `false` none, except where these are words. */
const vueAttribute = (a) => {
  const value = `props.${attrFieldName(a)}`;
  if (a.loose) return written(a, value);
  if (isWord(a.name)) return `${value} == null ? null : String(${value})`;
  return readType(a.type).others.some((kind) => /boolean/.test(kind)) ? `${value} === true ? '' : ${value} === false ? null : ${value}` : value;
};

/**
 * The key under which Vue listens to an event of an element. From `onRowSelect` it makes `row-select`; a name that doesn't come
 * out of that as it is written stands after `on:`. An ending that Vue reads as an option of the listener can't be written.
 */
const vueListener = (decl, event) => {
  const key = eventHandlerName(event.name);
  // Also `click-once`: a page's `@click-once` is `onClickOnce`, with which Vue listens once to `click`.
  if (/(?:Once|Passive|Capture)$/.test(key)) throw new Error(`genWrapper: <${decl.tagName}> has an event whose last word Vue takes for an option of the listener, at ${placeOf(decl, 'events', event)}`);
  // Vue calls such a listener as a hook of its own: with a node of its tree and not with an event, or never.
  if (key.startsWith('onVnode')) throw new Error(`genWrapper: <${decl.tagName}> has an event that Vue takes for a hook of its own, at ${placeOf(decl, 'events', event)}`);
  const heard = key.slice(2).replace(/\B([A-Z])/g, '-$1').toLowerCase();
  return heard === event.name ? `'${key}'` : quoted(`on:${event.name}`);
};

/** The two statements by which a Vue wrapper hears of the definition of its element; nothing else of this kind may stand in the file. */
const vueWaits = (tag) => [
  'const $waits = new Set<() => void>(); // what the elements do that are shown and not yet defined',
  `if (!globalThis.customElements?.get(${quoted(tag)})) globalThis.customElements?.whenDefined?.(${quoted(tag)}).then(() => {
  for (const $told of $waits) $told();
  $waits.clear();
}, () => {});`,
];

// ── Vue emitter ──────────────────────────────────────────────────────────────────────────
function vueWrapper(decl) {
  const tag = decl.tagName;
  const comp = pascal(decl.name);
  const { attrs, props, names } = givenOf(decl);
  const evs = eventsOf(decl);
  assertNames(decl, names);
  // An event may not take the name of the two hooks that set the properties: Vue would run only one of them.
  assertNames(decl, [
    ...['onVnodeBeforeMount', 'onVnodeUpdated'].map((hook) => [`Vue's own ${hook}`, hook]),
    ...evs.map((e) => [e.name, eventHandlerName(e.name), 'events', e]),
  ]);

  const propDefs = [
    ...attrs.map((a) => vueProp(decl, 'attribute', a, attrFieldName(a), a.loose ? 'null' : vuePropCtor(a.type), isWord(a.name))),
    ...props.map((p) => vueProp(decl, 'property', p, propName(p.name), vuePropCtor(p.type), vuePropCtor(p.type) === 'Boolean')),
  ].join('\n');

  const emits = evs.map((e) => quoted(e.name)).join(', ');

  // Attributes are passed with `^`, Vue's sign for an attribute and not a property; a boolean one is there or not.
  // Assign properties in vnode hooks: Vue's .prop patcher coerces null
  // to false, '' or 0 based on the current value, losing custom-element states.
  // events via `onXxx` listeners that re-emit through Vue's emit.
  const renderBindings = [
    ...attrs.map((a) => `        ${quoted(`^${a.name}`)}: ${vueAttribute(a)},`),
    ...(props.length ? [
      `        onVnodeBeforeMount: $setProperties,`,
      `        onVnodeUpdated: $setProperties,`,
      `        onVnodeUnmounted: $gone,`,
    ] : []),
    ...evs.map((e) => `        ${vueListener(decl, e)}: (event: Event) => emit(${quoted(e.name)}, event),`),
  ].join('\n');

  return `import { defineComponent, h${[...attrs, ...props].some(({ type }) => takesNull(type)) ? ', type PropType' : ''} } from 'vue';
${looseText(decl, attrs)}${props.length ? `
// A definition can change what each given property reads. This module asks to be told as soon as it is loaded, and so hears of
// it before a page that asks later, and can tell the page's own changes from those of the definition.
${vueWaits(tag).join('\n')}
` : ''}/**
 * Consume-mode Vue wrapper for <${asNote(tag)}> — GENERATED from its CEM by #821 (do not edit).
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
${props.length ? `    let $last: unknown;
    let $told = () => {}; // notes what the definition has changed
    const $gone = () => { $waits.delete($told); };
    const $previous = new Map<string, unknown>();
    const $first = new Map<string, unknown>();
    const $none = new Set<string>(); // what the element did not have when it was looked at
    const $owed = new Map<string, unknown>(); // left out, and held back from its first value by what is given: what it reads now
    const $late = new Set<string>(); // looked at again once the element had it: others could have been given by then
    const $waiting = new Set<string>(); // given, and only kept by an element that isn't defined yet
    const $lost = new Set<string>(); // given, and replaced by a definition since: written again at the next draw
    const $unread = new Set<string>(); // lost because it could not be read then
    let $kind: unknown; // the element's prototype at that draw: a definition gives it another one
    type $Held = { value: unknown; copy: unknown };
    const $settled = new Map<string, $Held>(); // what each given one read when the last draw that wrote anything was over
    let $looked = false;
` : ''}    return () => {
${props.length ? `      const $given = new Map<string, unknown>([
${props.map((p) => `        [${quoted(p.name)}, props.${propName(p.name)}],`).join('\n')}
      ]);
      // Both run when the element has its new attributes: a property may depend on one. Mount runs before insertion.
      const $setProperties = ($node: { el: unknown }) => {
        if (!$node.el) return;
        const $element = $node.el as Record<string, unknown>;
        // Whether the element only keeps a property, as one that isn't defined yet does.
        const $keeps = (name: string) => 'value' in (Object.getOwnPropertyDescriptor($element, name) ?? {});
        const $defined = () => Object.getPrototypeOf($element) !== $kind || [...$waiting].some((name) => !$keeps(name));
        // Whether two lists, plain objects or dates hold the same, for a getter that gives a copy at each read. Of anything else,
        // and of what lies very deep, it can't be told: undefined.
        const $same = (one: unknown, other: unknown, deep = 0, seen = new WeakMap<object, WeakSet<object>>()): boolean | undefined => {
          if (Object.is(one, other)) return true;
          if (typeof one !== 'object' || typeof other !== 'object' || !one || !other) return typeof one === 'function' && typeof other === 'function' ? undefined : false;
          const kind = Object.getPrototypeOf(one);
          if (kind !== Object.getPrototypeOf(other)) return false;
          if (kind === Date.prototype) return Object.is(Number(one), Number(other));
          // A shared or cyclic pair is visited once in this comparison; distinct counterparts still need their own check.
          if (seen.get(one)?.has(other)) return true;
          if (deep > 9 || kind !== null && kind !== Object.prototype && kind !== Array.prototype) return undefined;
          let pairs = seen.get(one);
          if (!pairs) { pairs = new WeakSet<object>(); seen.set(one, pairs); }
          pairs.add(other);
          const names = Reflect.ownKeys(one); // of a list also its length
          if (names.length !== Reflect.ownKeys(other).length) return false;
          let sure = true;
          for (const name of names) {
            const same = Object.hasOwn(other, name) && $same(Reflect.get(one, name), Reflect.get(other, name), deep + 1, seen);
            if (same === false) return false;
            if (same === undefined) sure = false;
          }
          return sure || undefined;
        };
        // Keep the contents that can be compared apart from the element: even a fresh list can share its records with it.
        // The same depth and kinds as $same are copied; other values retain their identity.
        const $copy = (value: unknown, deep = 0, seen = new WeakMap<object, unknown>()): unknown => {
          if (typeof value !== 'object' || !value) return value;
          if (seen.has(value)) return seen.get(value);
          const kind = Object.getPrototypeOf(value);
          if (kind === Date.prototype) return new Date(Number(value));
          if (deep > 9 || kind !== null && kind !== Object.prototype && kind !== Array.prototype) return value;
          const copy = kind === Array.prototype ? [] : Object.create(kind);
          seen.set(value, copy);
          for (const name of Reflect.ownKeys(value)) {
            if (Array.isArray(copy) && name === 'length') continue;
            Object.defineProperty(copy, name, { value: $copy(Reflect.get(value, name), deep + 1, seen), writable: true,
              enumerable: Object.getOwnPropertyDescriptor(value, name)?.enumerable, configurable: true });
          }
          if (Array.isArray(copy)) copy.length = (value as unknown[]).length;
          return copy;
        };
        const $hold = (value: unknown): $Held => {
          try { return { value, copy: $copy(value) }; } catch { return { value, copy: value }; } // an opaque value keeps its identity
        };
        // What to give back: what stood there itself, as a setter may take only members of its own list; its copy where it was changed since.
        const $own = ({ value, copy }: $Held): unknown => {
          try { return $same(value, copy) ? value : copy; } catch { return copy; }
        };
        // Whether it reads as something else. Where two reads differ, what they hold is compared; where that can't be told, unsure.
        const $moved = (name: string, from: unknown, unsure = false, copy = from) => {
          const now = $element[name];
          if (Object.is(now, from)) return $same(now, copy) === false;
          const same = !Object.is(now, $element[name]) && $same(now, copy);
          return same === undefined ? unsure : !same;
        };
        if ($node.el !== $last) {
          $previous.clear(); $first.clear(); $none.clear(); $owed.clear(); $settled.clear(); $late.clear(); $lost.clear(); $unread.clear(); $looked = false; $last = $node.el;
          $gone();
          // What a definition changes is noted at once: what differs later is somebody else's change.
          $told = () => {
            if (!$defined()) return;
            $kind = Object.getPrototypeOf($element);
            for (const name of [...$waiting]) if (!$keeps(name)) $waiting.delete(name);
            for (const [name, value] of [...$settled]) try {
              // Compared with what it read then, not with the copy: a list changed in place is still there, so nobody has replaced it.
              if ($moved(name, value.value, true)) $lost.add(name); // also where it can't be told: then the given value is written again
              $settled.set(name, $hold($element[name]));
            } catch { $settled.delete(name); $lost.add(name); $unread.add(name); } // it can't be read: looked at again at the next draw
          };
          if (globalThis.customElements && !globalThis.customElements.get(${quoted(tag)})) $waits.add($told);
        }
        const $look = (name: string) => {
          $none.delete(name);
          try {
            if (!(name in $element)) $none.add(name);
            $first.set(name, $element[name]);
          } catch { $first.set(name, undefined); }
        };
        // What the element has before anything is set, all at once, because one property can change another. One that
        // can't be read yet is still set; when it is left out again, it is cleared.
        if (!$looked && [...$given.values()].some((value) => value !== undefined)) {
          $looked = true;
          for (const name of $given.keys()) $look(name);
        }
        // What is left out again goes back first, so that it can't replace what is given.
        // Twice, as one may be cut by a limit that goes back after it: the second time only what does not read as at first.
        const $back = [...$given.keys()].filter((name) => $given.get(name) === undefined && $previous.has(name));
        // With it goes what was held back before, unless it has changed since: that is somebody else's value.
        const $again = $back.length > 0;
        for (const [name, value] of $owed) if ($given.get(name) === undefined) try {
          if (!Object.is($element[name], value)) $owed.delete(name);
          else if ($again) $back.push(name);
        } catch { /* it can't be read now */ }
        // One that was looked at late goes back before the others: what it read at first may come from one of them.
        $back.sort((one, other) => Number($late.has(other)) - Number($late.has(one)));
        // One that no longer reads as the last draw left it was changed by somebody else, such as a person: that stays.
        // When a definition has come that was not noted, it can have changed them all, and so can somebody else: what is
        // given is then written again only if something is left out, which writes the given ones again anyway.
        const $missed = $defined();
        if ($missed && $back.length) for (const [name, value] of $given) if (value !== undefined && $previous.has(name)) $lost.add(name);
        const $theirs = new Map<string, $Held>();
        // One that could not be read and now reads as given has nothing to write. Reading as anything else, it is written: its own
        // default can't be told from what somebody else has set since.
        for (const name of $unread) try {
          if (!$moved(name, $given.get(name), true)) $lost.delete(name);
        } catch { /* it still can't be read, and is written */ }
        $unread.clear();
        const $writes = $back.length > 0 || $lost.size > 0 || [...$given].some(([name, value]) => value !== undefined && !($previous.has(name) && Object.is($previous.get(name), value)));
        if ($writes && $missed) $settled.clear();
        if ($writes) for (const [name, value] of $settled) try {
          if ($moved(name, value.value, false, value.copy)) $theirs.set(name, $hold($element[name]));
        } catch { /* it can't be read, and is written again */ }
        const $failed = new Map<string, unknown>();
        const $write = (name: string) => {
          try { $element[name] = $first.get(name); } catch (error) { if (!$failed.has(name)) $failed.set(name, error); } // told below
        };
        const $reads = (name: string) => { try { return $element[name]; } catch { return undefined; } };
        const $lates = $back.filter((name) => $late.has(name));
        let $over: string[] = []; // those looked at late that another one has moved on its own way back
        for (const again of [false, true]) {
          const $restore = (name: string) => {
            if (again) try { if (Object.is($element[name], $first.get(name))) return; } catch { return; } // it can't be read
            $write(name);
          };
          $lates.forEach($restore);
          const $stood = $lates.map($reads);
          $back.slice($lates.length).forEach($restore);
          $over = $lates.filter((name, at) => !Object.is($reads(name), $stood[at]));
        }
        for (const name of $back) {
          if (!$failed.has(name)) $previous.delete(name);
          else { $previous.set(name, $previous); $owed.delete(name); } // one that failed is tried again at the next update
        }
        // The element may have been defined since: what it did not have at first, it can have now.
        for (const [name, value] of $given) if (value !== undefined && $none.has(name) && !$previous.has(name)) {
          $look(name);
          if (!$none.has(name)) $late.add(name);
        }
        // Restoring another property, also by a setter that throws, can change one even when its prop is unchanged. So after
        // a way back all that is given is written again, and without one what a definition has replaced; what somebody else
        // has changed only if it has been moved since, when its turn comes.
        const $changed = (name: string) => {
          const held = $theirs.get(name);
          try { return !held || $moved(name, held.value, false, held.copy); } catch { return true; } // it can't be read
        };
        // Without a way back, what a definition has replaced is written, and one that somebody else has changed is not that.
        // Where such a write moves another given one, that one gets back what stood there: a person's choice, or a draft.
        if (!$back.length) for (const name of $theirs.keys()) $lost.delete(name);
        const $mends = !$back.length && $lost.size > 0;
        const $stands = new Map<string, $Held>(); // what each given one reads: before the first write, then after its own
        const $note = (name: string) => {
          try { $stands.set(name, $hold($element[name])); } catch { $stands.delete(name); } // it can't be read
        };
        if ($mends) for (const [name, value] of $given) if (value !== undefined) {
          $note(name);
          if (!$stands.has(name)) $lost.add(name); // nobody can tell later what stood there: what is given is written
        }
        const $wanted = new Map<string, $Held>(); // what each one that was written is to read
        const $refused: unknown[] = [];
        // In the manifest's order, and again for as long as a write moves one that has had its turn: at most once more
        // for each property, so that two that move each other come to an end.
        for (let $turn = 0, $wrote = true; $wrote && $turn <= $given.size; $turn++) {
          $wrote = false;
          for (const [name, value] of $given) {
            if (value === undefined) continue;
            if (!$turn) $owed.delete(name);
            const $due = !$turn && (($back.length ? $changed(name) : $lost.has(name)) || !$previous.has(name) || !Object.is($previous.get(name), value));
            const $stand = $stands.get(name);
            const $held = $wanted.get(name) ?? $stand;
            const $to = $due ? value : $held && $own($held);
            if (!$due) try {
              // One that could not be read after its own write is compared with what was written.
              if ($stand ? !$moved(name, $stand.value, false, $stand.copy) : !$mends || !$wanted.has(name)) continue;
              if (!$moved(name, $to)) continue;
            } catch { if (!$stands.has(name)) continue; } // a write has made it unreadable: it is written too
            $wrote = true;
            $wanted.set(name, $hold($to));
            try {
              $element[name] = $to;
              if (Object.is($to, value)) { $previous.set(name, value); $theirs.delete(name); }
              if ($mends) $note(name);
            } catch (error) { // the others are still written
              $stands.delete(name);
              $wanted.delete(name);
              if (Object.is($to, value)) $previous.set(name, $previous); // no prop has this value: it is written again at the next update
              $refused.push(error);
            }
          }
        }
        $lost.clear();
        // What does not read as at first waits, also when a value given here, such as a new limit, has moved it.
        for (const name of new Set([...$owed.keys(), ...$back])) {
          if ($given.get(name) !== undefined || !$first.has(name) || $none.has(name) || $failed.has(name)) continue;
          // What one looked at late read came from those given by then. Where one of them went back and moved it, that is over.
          if ($over.includes(name)) { $owed.delete(name); continue; }
          try {
            const now = $element[name];
            const mine = $back.includes(name) || Object.is(now, $owed.get(name)) || [...$given.values()].some((value) => Object.is(value, now));
            if (mine && !Object.is(now, $first.get(name))) $owed.set(name, now);
            else $owed.delete(name);
          } catch { /* it can't be read now, and waits on */ }
        }
        if ($writes) { $waiting.clear(); $kind = Object.getPrototypeOf($element); }
        if ($writes) for (const [name, value] of $given) if (value !== undefined && $none.has(name) && $keeps(name)) $waiting.add(name);
        if ($writes) for (const [name, value] of $given) if (!$theirs.has(name)) try {
          if (value === undefined) $settled.delete(name);
          else $settled.set(name, $hold($element[name]));
        } catch { $settled.delete(name); } // it can't be read
        // Every failure is told when what is given has been written: the first is thrown, so that Vue's own handling of
        // errors gets it, and the others are reported.
        const $errors = [...$failed.values(), ...$refused];
        for (const error of $errors.slice(1)) reportError(error);
        if ($errors.length) throw $errors[0];
      };
` : ''}      return h(
        ${quoted(tag)},
        {
${renderBindings}
        },
        slots.default ? slots.default() : undefined,
      );
    };
  },
});
`;
}

const EMITTERS = { react: reactWrapper, vue: vueWrapper };
/** The statements of a wrapper. One with loose attributes has `$text` before its last ones. */
const PARTS = {
  react: [ts.isImportDeclaration, ts.isInterfaceDeclaration, ts.isFunctionDeclaration, ts.isExportAssignment],
  vue: [ts.isImportDeclaration, ts.isExportAssignment],
};

/** File extension for a target's wrapper source. */
export const wrapperExtension = (target) => (target === 'vue' ? 'ts' : 'tsx');

/** Refuse source with unreadable syntax or anything beside the wrapper and its exact, single-use helpers. */
export function assertWrapperSource(source, target, tagName) {
  const file = readFile(source, wrapperExtension(target));
  const waits = target === 'vue' ? vueWaits(tagName).map((text) => text.replace(/; \/\/.*$/, ';')) : [];
  let text = readFile(looseText({ tagName }, [{ loose: true }]), wrapperExtension(target)).statements[0].getText();
  const parts = file.statements.filter((statement) => {
    if (text === statement.getText()) { text = undefined; return false; }
    return !(waits[0] === statement.getText() && waits.shift());
  });
  // Neither listener statement is needed without properties; if one is present, both must be present.
  if (file.parseDiagnostics.length || waits.length === 1 || !PARTS[target] || parts.length !== PARTS[target].length || !parts.every((statement, at) => PARTS[target][at](statement))) {
    throw new Error(`genWrapper: the ${target} wrapper of <${tagName}> would not be the file that is meant; a name or a type in its manifest does not fit`);
  }
}

/**
 * Generate consume-mode wrapper source for one CEM custom-element declaration + target.
 * @param {object} declaration A CEM `custom-element` declaration (customElement:true + tagName).
 * @param {('react'|'vue')} target
 * @returns {string} wrapper source
 */
export function generateWrapper(declaration, target) {
  assertCustomElement(declaration);
  if (typeof declaration.name !== 'string' || !declaration.name) throw new Error(`genWrapper: the declaration of <${declaration.tagName}> has no name`);
  const emit = EMITTERS[target];
  if (!emit) throw new Error(`genWrapper: unknown target "${target}" (supported: ${TARGETS.join(', ')})`);
  // A small letter first, as in `$mount`, would hide a function or a variable of the wrapper or of the browser.
  const component = pascal(declaration.name);
  if (!component || /^[a-z]/.test(component) || HIDDEN[target].includes(component)) throw new Error(`genWrapper: the name of the declaration of <${declaration.tagName}> is no name for a component, or would hide what its ${target} wrapper itself needs; choose another name`);
  const source = emit(declaration);
  // Whatever a manifest holds, the file is the one that is meant: it can be read, and nothing stands in it beside the wrapper.
  assertWrapperSource(source, target, declaration.tagName);
  return source;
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
