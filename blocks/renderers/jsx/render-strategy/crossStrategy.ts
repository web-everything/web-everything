/**
 * crossStrategy — the Axis-2 lowering / lifting compiler (backlog #078).
 *
 * Spec:   /projects/webcomponents/#render-strategy-lowering
 * Report: reports/2026-06-06-render-strategy-axis.md (§4 — the correspondence contract)
 *
 * Where `htmlToJsx` / `jsxToHtml` convert *spelling* within one strategy (declarative-static),
 * this converts *across* strategies: the **vdom** dialect (JS control-flow — `.map()`, `&&`)
 * ⇄ the **declarative-static** dialect (directives — `<template is="for-each|if">`).
 *
 *   lower:  vdom JSX  →  declarative-static     (lower JS control-flow into directives)
 *   lift:   declarative-static  →  vdom JSX     (lift directives back into JS)
 *
 * ## The correspondence (report §4)
 *   {EXPR.map(A => BODY)}            ⇄  <template is="for-each" items="EXPR" item="A">BODY</template>
 *   {COND && BODY} / {COND ? B : null}  ⇄  <template is="if" condition="COND">BODY</template>
 *   onEVENT={namedFn}               ⇄  on:EVENT="namedFn($event)"     (named handlers only)
 *   {expr}  (eager, text position)  ⇄  {{ expr }}  (reactive path)    ⛔ LOSSY round-trip
 *
 * ## The one hard (lossy) boundary
 * Eager `{expr}` and reactive `{{ expr }}` look interchangeable but mean opposite things, and
 * the declarative side has TWO spellings of a reactive value (`{{ x }}` text and `bind-text="x"`
 * attribute). So a round-trip across this boundary is NOT guaranteed. The compiler never corrupts
 * silently: it canonicalises (`{{ }}` text, never `bind-text`, on the way back from vdom) and
 * RAISES A DIAGNOSTIC (`result.lossy === true`) whenever it crosses the boundary. See the
 * failing-by-design test in renderStrategy.crossStrategy.test.ts.
 *
 * ## POC scope (documented limitations)
 *  - `lower` is pattern-based, like `jsxToHtml`, and targets the canonical shapes above. `lift` reads the source once, tag by
 *    tag, and every value with a small reader of JavaScript (`readExpression`). What that reader doesn't know stays as it is,
 *    with a diagnostic. A real parser would come along into every page that uses the renderer.
 *  - `{COND && BODY}` shows a COND that is `0` or `NaN`, which the directive doesn't. Both spellings are the correspondence above.
 *  - `.map` / `&&` bodies are single elements (possibly nested); comma/await/complex expressions
 *    in the iterable or condition are out of scope.
 *  - Interpolation is converted in TEXT position (`>{x}<`); attribute expressions (`class={x}`)
 *    are out of scope (kept verbatim; `title="{{x}}"` is kept with a diagnostic).
 *  - The explicit `item="A"` alias on the declarative side is this compiler's reversible canonical;
 *    reconciling it with the For-Each block's item-relative `data-bind` form is a follow-up (#078 notes).
 */

export interface Diagnostic {
  /** Stable rule id, e.g. `eager-vs-reactive-interpolation`. */
  rule: string;
  /** Human-readable explanation. */
  message: string;
  /** The offending source fragment. */
  fragment: string;
}

export interface ConversionResult {
  /** The converted source. */
  code: string;
  /** True when the conversion crossed a non-round-trippable boundary (see diagnostics). */
  lossy: boolean;
  /** What was lossy and why — never empty when `lossy` is true. */
  diagnostics: Diagnostic[];
}

/** Strip one balanced pair of wrapping parens, if present. */
function unwrapParens(s: string): string {
  const t = s.trim();
  if (t.startsWith('(') && t.endsWith(')')) return t.slice(1, -1).trim();
  return t;
}

// ─────────────────────────────────────────────────────────────────────────────
// JavaScript: one reader for both directions
// ─────────────────────────────────────────────────────────────────────────────

/** One step of a path, and a path: the Web Expressions protocol, "One Place, One Value". */
const STEP = /^[A-Za-z0-9_-]+$/;
const ONE_PATH = /^@?[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/;
/** The older spelling also takes `$`, as `lower` writes it. */
const OLDER_PATH = /^@?[\w$-]+(?:\.[\w$-]+)*$/;
/** A name that JavaScript takes for a variable, or after a dot. */
const NAME = /^[A-Za-z_$][\w$]*$/;
/** Names that JavaScript keeps for itself, so no row can have one of them. */
const RESERVED = new Set(('arguments await break case catch class const continue debugger default delete do else enum eval export extends false '
  + 'finally for function if implements import in instanceof interface let new null package private protected public return static super '
  + 'switch this throw true try typeof var void while with yield').split(' '));
/** Those of them that are a value all the same. */
const VALUES = new Set(['arguments', 'eval', 'false', 'null', 'this', 'true']);
/** And those that are one together with the step after them. */
const WITH_STEP = /^(?:import\.meta|new\.target|super\.[^.]+)(?:\.|$)/;

/** Only the white space of HTML may stand around a path. */
const trimmed = (text: string): string => {
  let [from, to] = [0, text.length];
  while (from < to && '\t\n\f\r '.includes(text[from])) from++;
  while (from < to && '\t\n\f\r '.includes(text[to - 1])) to--;
  return text.slice(from, to);
};

/** The steps after the first, as JavaScript reads them; `later` is the dot from the second step on. */
const jsSteps = (steps: string[], later: '.' | '?.'): string =>
  steps.map((step, at) => {
    const dot = at ? later : '.';
    return NAME.test(step) ? `${dot}${step}` : `${dot === '.' ? '' : dot}[${JSON.stringify(step)}]`;
  }).join('');

/**
 * A path as JavaScript reads it: `@state.title` → `state.title`, `user.first-name` → `user["first-name"]`.
 * `null` means that JavaScript can't read it: it is no path, or starts with no JavaScript name or with a word that JavaScript
 * keeps for itself. After an `@` stands a name of the template, so `@true` and `@this` aren't the values of JavaScript.
 */
function jsPath(text: string): string | null {
  if (!OLDER_PATH.test(text)) return null;
  const [name, ...steps] = text.replace(/^@/, '').split('.');
  return NAME.test(name) && (!RESERVED.has(name) || VALUES.has(name) && !text.startsWith('@') || WITH_STEP.test(text)) ? name + jsSteps(steps, '.') : null;
}

/** A number as JavaScript writes it, without a sign. One with a leading zero, such as `010`, is none: strict code refuses it. */
const NUMBER = /0[xX][\da-fA-F](?:_?[\da-fA-F])*n?|0[bB][01](?:_?[01])*n?|0[oO][0-7](?:_?[0-7])*n?|(?:0|[1-9](?:_?\d)*)(?:n|(?:\.(?:\d(?:_?\d)*)?)?(?:[eE][+-]?\d(?:_?\d)*)?)|\.\d(?:_?\d)*(?:[eE][+-]?\d(?:_?\d)*)?/y;
const WORD = /[\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*/uy;
/** What may not follow a number at once, and what says that a word goes on. */
const WORD_GOES_ON = /[\p{ID_Continue}$\\]/uy;
const ESCAPE = String.raw`\\(?:u[\da-fA-F]{4}|u\{0*(?:10|[\da-fA-F])?[\da-fA-F]{1,4}\}|x[\da-fA-F]{2}|0(?!\d)|\r\n|[^ux\d])`;
const STRING = new RegExp(String.raw`'(?:[^'\\\r\n]|${ESCAPE})*'|"(?:[^"\\\r\n]|${ESCAPE})*"`, 'y');
const TEMPLATE_TEXT = new RegExp(String.raw`(?:[^\\$` + '`' + String.raw`]|\$(?!\{)|${ESCAPE})*`, 'y');
const SPACE = /\s*/y;
/** The operators between two values. `|` is not one of them, in a template it begins a filter; nor is `&`, which begins a character of HTML. */
const BETWEEN = /&&|\|\||\?\?|[=!]==?|<<|>>>?|<=|>=|[<>%^*/+-]/y;
const WORDS_BETWEEN = new Set(['in', 'instanceof']);
/** A path after an `@`, inside of an expression. */
const CONTEXT = /@[\w$-]+(?:\.[\w$-]+)*/y;

const matchAt = (pattern: RegExp, text: string, at: number): string | undefined => {
  pattern.lastIndex = at;
  return pattern.exec(text)?.[0];
};

/** The number that stands here, if one does and nothing goes on after it. */
const numberAt = (text: string, at: number): string | undefined => {
  const number = matchAt(NUMBER, text, at);
  return number && matchAt(WORD_GOES_ON, text, at + number.length) === undefined ? number : undefined;
};

/** Whether the whole text is one number, with a sign or without. */
const isNumber = (text: string): boolean => {
  const at = /^[+-]/.test(text) ? 1 : 0;
  return at + (numberAt(text, at)?.length ?? NaN) === text.length;
};

/** An expression as JavaScript. `loose` says that an operator in it binds less than `&&` does. */
interface Expression { js: string; loose: boolean }

/** Brackets in more brackets than these are not read: each level takes room on the stack. */
const DEEPEST_BRACKETS = 100;

/**
 * Reads a text that is one expression. It gives `null` for all that it doesn't know: assignments,
 * `++` and `--`, `**`, `|`, `&`, functions with a body in braces, regular expressions, comments, tagged templates. So what it gives is always
 * JavaScript, and what it doesn't give may be. A path such as `@user.name` in it is written as JavaScript reads it.
 */
function readExpression(text: string): Expression | null {
  let at = 0;
  let depth = 0;
  let js = '';
  let copied = 0;
  const FAIL = new Error('not read');
  const fail = (): never => { throw FAIL; };
  const skip = () => { at += matchAt(SPACE, text, at)!.length; };
  /** Takes this sign, if it comes next. */
  const takes = (sign: string): boolean => {
    skip();
    if (!text.startsWith(sign, at)) return false;
    at += sign.length;
    return true;
  };
  const needs = (sign: string) => { if (!takes(sign)) fail(); };
  const word = (): string | undefined => {
    skip();
    const found = matchAt(WORD, text, at);
    if (found === undefined || text[at + found.length] === '\\') return undefined;
    at += found.length;
    return found;
  };
  /** All up to the sign that ends it, with a comma between each two; one may stand at the end too. */
  const list = (end: string, one: () => void) => {
    while (!takes(end)) {
      one();
      if (!takes(',')) return needs(end);
    }
  };
  const spreadOrValue = () => { takes('...'); value(); };
  const isName = (name: string | undefined): name is string => name !== undefined && (!RESERVED.has(name) || VALUES.has(name));

  /** The names that the functions around this place give to what they get. */
  const own: Set<string>[] = [];
  /** The names that a function gives to what it gets; `null` where no function begins here. */
  const parameters = (): Set<string> | null => {
    const from = at;
    const names = new Set<string>();
    const isNew = (name: string | undefined): boolean => {
      if (name === undefined || RESERVED.has(name) || names.has(name)) return false;
      names.add(name);
      return true;
    };
    const one = (): boolean => {
      if (!takes('{')) return isNew(word());
      while (!takes('}')) {
        if (!isNew(word())) return false;
        if (!takes(',')) return takes('}');
      }
      return true;
    };
    const all = (): boolean => {
      if (!takes('(')) return isNew(word());
      while (!takes(')')) {
        if (!one()) return false;
        if (!takes(',')) return takes(')');
      }
      return true;
    };
    if (all()) {
      // No new line may stand before the arrow.
      const arrow = matchAt(/[^\S\r\n\u2028\u2029]*=>/y, text, at);
      if (arrow) { at += arrow.length; return names; }
    }
    at = from;
    return null;
  };

  const template = () => {
    for (;;) {
      at += matchAt(TEMPLATE_TEXT, text, at)!.length;
      if (text[at] === '`') { at++; return; }
      if (!text.startsWith('${', at)) fail();
      at += 2;
      value();
      needs('}');
    }
  };

  const member = () => {
    if (takes('...')) return value();
    if (takes('[')) { value(); needs(']'); needs(':'); return value(); }
    skip();
    const literal = matchAt(STRING, text, at) ?? numberAt(text, at);
    if (literal !== undefined) at += literal.length;
    const name = literal === undefined ? word() : undefined;
    if (literal === undefined && name === undefined) fail();
    // `__proto__: x` may stand only once, and sets something else. A backslash can hide it.
    if (name === '__proto__' || literal !== undefined && /__proto__|\\/.test(literal)) fail();
    if (takes(':')) return value();
    if (!isName(name) || VALUES.has(name)) fail();
  };

  /** One value without the operators around it. */
  const operand = () => {
    skip();
    const literal = matchAt(STRING, text, at) ?? numberAt(text, at);
    const context = literal === undefined ? matchAt(CONTEXT, text, at) : undefined;
    if (literal !== undefined) at += literal.length;
    else if (context !== undefined) {
      const path = jsPath(context) ?? fail();
      // `@a.b-1` could be a path or a difference here, and a function around it could have a value of that name.
      if (context.includes('-') || own.some((names) => names.has(/^[\w$]+/.exec(path)![0]))) fail();
      js += `${text.slice(copied, at)}${/[a-z]/.test(text[at - 1] ?? '') ? ' ' : ''}${path}`;
      at += context.length;
      copied = at;
      if (matchAt(WORD_GOES_ON, text, at) !== undefined) fail();
    } else if (takes('`')) template();
    else if (takes('(')) { value(); needs(')'); }
    else if (takes('[')) list(']', spreadOrValue);
    else if (takes('{')) list('}', member);
    else {
      const name = word();
      if (name === 'import') { needs('.'); if (word() !== 'meta') fail(); }
      else if (name === 'new') {
        do { const part = word(); if (!isName(part) || VALUES.has(part) && part !== 'this') fail(); } while (takes('.'));
        needs('(');
        list(')', spreadOrValue);
      } else if (!isName(name)) fail();
    }
    for (;;) {
      skip();
      const optional = matchAt(/\?\.(?!\d)/y, text, at) !== undefined;
      if (optional) at += 2;
      if (takes('(')) list(')', spreadOrValue);
      else if (takes('[')) { value(); needs(']'); }
      else if (optional || text[at] === '.' && takes('.')) { if (word() === undefined) fail(); }
      else return;
    }
  };

  const withSigns = () => {
    for (;;) {
      skip();
      const sign = matchAt(/(?:!|~|-(?!-)|\+(?!\+)|(?:typeof|void)(?![\p{ID_Continue}$\\]))/uy, text, at);
      if (!sign) return operand();
      at += sign.length;
    }
  };

  /** One value with all its operators; gives whether one of them binds less than `&&`. */
  const value = (): boolean => {
    if (++depth > DEEPEST_BRACKETS) fail();
    skip();
    const names = parameters();
    if (names) {
      skip();
      if (text[at] === '{') fail();
      own.push(names);
      value();
      own.pop();
      depth--;
      return true;
    }
    withSigns();
    const seen = new Set<string>();
    for (;;) {
      skip();
      let sign = matchAt(BETWEEN, text, at);
      if (sign === undefined) {
        const next = matchAt(WORD, text, at);
        if (next !== undefined && WORDS_BETWEEN.has(next)) sign = next;
      }
      if (sign === undefined) break;
      at += sign.length;
      // `a--b` and `a**b` are something else than they look like.
      if (/^[-+*]$/.test(sign) && text[at] === sign) fail();
      seen.add(sign);
      withSigns();
    }
    if (seen.has('??') && (seen.has('||') || seen.has('&&'))) fail();
    let loose = seen.has('??') || seen.has('||');
    if (text[at] === '?') {
      at++;
      value();
      needs(':');
      value();
      loose = true;
    }
    depth--;
    return loose;
  };

  try {
    const loose = value();
    if (at < text.length) fail();
    return { js: js + text.slice(copied), loose };
  } catch (error) {
    if (error !== FAIL) throw error;
    return null;
  }
}

/** A value of a template as JavaScript: a number, a path, or an expression that takes the whole text. */
function asJavaScript(written: string): Expression | null {
  const text = written.trim();
  if (isNumber(text)) return { js: text, loose: false };
  if (OLDER_PATH.test(text)) {
    const js = jsPath(text);
    return js === null ? null : { js, loose: false };
  }
  return readExpression(text);
}

/** The same for a condition, whose `!` may stand before a path. */
function asCondition(written: string): Expression | null {
  const [, not, text] = /^(!?)[\t\n\f\r ]*([\s\S]*)$/.exec(trimmed(written))!;
  if (!not || !isNumber(text) && !OLDER_PATH.test(text)) return asJavaScript(trimmed(written));
  const read = asJavaScript(text);
  return read && { js: `!${read.js}`, loose: false };
}

// ─────────────────────────────────────────────────────────────────────────────
// lower: vdom JSX → declarative-static
// ─────────────────────────────────────────────────────────────────────────────

/** An attribute with a value in braces, or braces alone (a spread), right in an opening tag; a quote or another tag around it has none. */
interface Braced { name: string; at: number; from: number; end: number }

/** The braces that stand right in the opening tag from `at` to `end`, each with the name before it and the one blank before that. */
function bracedIn(src: string, { after, afterBraces }: ReturnType<typeof endsIn>, at: number, end: number): Braced[] {
  const all: Braced[] = [];
  let named: { name: string; at: number; to: number } | undefined;
  for (let now = at + 1; now < end;) {
    const sign = src[now];
    if (sign === '"' || sign === "'") {
      const past = after(sign, now + 1);
      if (past < 0) break;
      now = past;
    } else if (sign === '{') {
      const past = afterBraces(now);
      if (past < 0) break;
      const own = named?.to === now ? named : undefined;
      all.push({ name: own?.name ?? '', at: own?.at ?? now, from: now, end: past });
      now = past;
    } else {
      const name = /\s/.test(sign) ? matchAt(/\s[^\s"'<>/={}]+\s*=\s*/y, src, now) : undefined;
      if (name) named = { name: name.slice(1, name.indexOf('=')).trim(), at: now, to: now + name.length };
      now += name?.length ?? 1;
    }
  }
  return all;
}

/** `onEVENT={namedFn}` → `on:EVENT="namedFn($event)"`; inline closures are lossy (dropped). */
function lowerEvents(src: string, diags: Diagnostic[]): string {
  const stays = (fragment: string) =>
    diags.push({ rule: 'inline-closure-handler', message: 'an inline handler has no declarative string form; it is left as it is.', fragment });
  /** Says it for the handlers of an element that stands in the braces of an attribute, which is JavaScript that stays. */
  const sayInside = (text: string, depth: number): void => {
    if (!text.includes('<')) return;
    if (depth >= DEEPEST_LOOPS) {
      const handler = /\son[a-zA-Z]+\s*=\s*\{/.exec(text)?.[0].trim();
      if (handler) diags.push({ rule: 'nested-too-deep', message: `it stands in more than ${DEEPEST_LOOPS} attributes in one another, which are not read here; it is left as it is.`, fragment: handler });
      return;
    }
    const ends = endsIn(text, true);
    for (const { kind, at, end } of piecesOf(text, ends)) {
      if (kind !== 'open') continue;
      for (const braces of bracedIn(text, ends, at, end)) {
        if (/^on[a-zA-Z]+$/.test(braces.name)) stays(text.slice(braces.at, braces.from + 1).trim());
        sayInside(text.slice(braces.from + 1, braces.end - 1), depth + 1);
      }
    }
  };
  const ends = endsIn(src, true);
  const { inText } = new Lift(src);
  let out = '';
  let done = 0;
  for (const { kind, at, end } of piecesOf(src, ends)) {
    if (kind !== 'open' || inText.has(at)) continue;
    for (const { name, at: begins, from, end: past } of bracedIn(src, ends, at, end)) {
      const evt = /^on([a-zA-Z]+)$/.exec(name)?.[1];
      const handler = src.slice(from + 1, past - 1);
      if (!evt) {
        sayInside(handler, 0);
        continue;
      }
      const named = handler.trim();
      const whole = src.slice(begins, past);
      if (!named || /[{}]/.test(named)) {
        stays(src.slice(begins, from + 1).trim());
        continue;
      }
      out += src.slice(done, begins);
      done = past;
      if (/^[\w$.]+$/.test(named)) out += ` on:${evt.toLowerCase()}="${named}($event)"`;
      // inline closure / expression — no string-behavior form, cannot reverse
      else diags.push({
        rule: 'inline-closure-handler',
        message: `on${evt}={…} is an inline handler with no declarative string form; dropped.`,
        fragment: whole.trim(),
      });
    }
  }
  return out + src.slice(done);
}

/**
 * Says for a place in the source whether the brace there is one of the template: a child of an element, or of nothing. Braces in
 * other braces are JavaScript that stays, so nothing in them is converted, and that is said. Braces in a tag or in a string
 * aren't converted either. Omit diagnostics during structural passes: another conversion may expose these braces later.
 */
function ownBraces(src: string, diags?: Diagnostic[]): (at: number) => boolean {
  const { outer, nested } = new Lift(src);
  return (at) => {
    if (nested.has(at)) diags?.push({ rule: 'braces-in-javascript', message: 'it stands in braces of JavaScript that stay as they are; it is left as it is.', fragment: src.slice(at, at + 80) });
    return outer.has(at);
  };
}

const INTERPOLATION = /\{\{[^{}]*\}\}/y;

/**
 * Says for each pair of braces that is still there as it was written, and that nothing was said about. Each step of `lower` leaves
 * what it doesn't read, so this is asked once, of what comes out.
 */
function sayWhatStays(out: string, diags: Diagnostic[]): void {
  const ends = endsIn(out);
  const { outer, nested } = new Lift(out);
  /** What was said, by how it begins: of braces that stay, a message holds the first 80 signs, or all of them. */
  const said = new Set(diags.filter(({ rule }) => rule !== 'eager-vs-reactive-interpolation').map(({ fragment }) => fragment.slice(0, 80)));
  const isSaid = (at: number): boolean => {
    const end = ends.afterBraces(at);
    return said.has(out.slice(at, at + 80)) || end > 0 && said.has(out.slice(at, Math.min(end, at + 80)));
  };
  // In the order of the source, so those in a pair of braces come right after it.
  let unsaid = -1;
  const say = (): void => {
    if (unsaid >= 0) diags.push({ rule: 'braces-not-read', message: 'no template says what stands in these braces; they are left as they are.', fragment: out.slice(unsaid, unsaid + 80) });
  };
  for (const at of [...outer, ...nested].sort((a, b) => a - b)) {
    if (outer.has(at)) {
      say();
      INTERPOLATION.lastIndex = at;
      unsaid = INTERPOLATION.test(out) ? -1 : at;
    }
    if (unsaid >= 0 && isSaid(at)) unsaid = -1;
  }
  say();
}

/** If the text is one element or fragment, with what is in it, and nothing beside it. */
function isOneElement(text: string): boolean {
  const named = text.replaceAll('<>', '<x>').replaceAll('</>', '</x>');
  const pieces = piecesOf(named, endsIn(named, true));
  const first = pieces[0];
  return first?.kind === 'open' && first.at === 0 && first.partner !== undefined && pieces[first.partner].end === named.length;
}

/** More loops or conditions than this in one another are not read: each level takes room on the stack, and reads its body again. */
const DEEPEST_LOOPS = 100;
const TOO_DEEP = Symbol('nested too deep');

/** Lower each `{EXPR.map(A => BODY)}` whose BODY is one element to a for-each template. `depth` counts the loops around. */
function lowerMaps(src: string, diags: Diagnostic[], depth = 0): string {
  const head = /\{\s*([\w.$]+)\.map\(\s*(?:\(\s*([\w$]+)\s*\)|([\w$]+))\s*=>/g;
  const ends = endsIn(src, true);
  // A condition may expose a skipped map later. Leave diagnostics for skipped braces to the final passes.
  const own = ownBraces(src);
  let out = '';
  let done = 0;
  for (let found = head.exec(src); found; found = head.exec(src)) {
    // Asked first, so that no body is read again and again in braces that stay.
    if (!own(found.index)) continue;
    const [opening, items, inParens, bare] = found;
    const end = ends.afterBraces(found.index);
    if (end < 0) continue;
    const call = src.slice(found.index + opening.length, end - 1).trim();
    if (!call.endsWith(')')) continue;
    let body = unwrapParens(call.slice(0, -1));
    const alias = inParens ?? bare;
    // Without parentheses, a brace begins the body of a function, and one without `return` gives nothing.
    if (call.startsWith('{')) diags.push({ rule: 'callback-without-value', message: 'the function has a body in braces, which no template says; the loop is left as it is.', fragment: src.slice(found.index, found.index + 80) });
    // Only what begins with "<" can be one element, so no other body is read to its end here.
    if (!body.startsWith('<') || !isOneElement(body)) continue;
    if (depth >= DEEPEST_LOOPS) throw TOO_DEEP;
    // Pull an optional `key={alias.K}` off the body's root element → key="K".
    let keyAttr = '';
    const inBody = endsIn(body, true);
    const [root] = piecesOf(body, inBody);
    // In a fragment there is no root that could have a key.
    const braced = root.at === 0 && root.kind === 'open' ? bracedIn(body, inBody, 0, root.end) : [];
    const key = braced.findIndex(({ name }) => name === 'key');
    const path = key < 0 ? undefined : /^\{\s*([\w$]+)\.([\w$]+)\s*\}$/.exec(body.slice(braced[key].from, braced[key].end));
    if (path?.[1] === alias) {
      // `lift` writes the key first, where a spread that stood before it would win.
      if (braced.slice(0, key).some(({ name }) => !name)) {
        diags.push({ rule: 'key-after-spread', message: 'the key stands after a spread, and a template says no order; the key is left on the element.', fragment: body.slice(braced[key].at, braced[key].end).trim() });
      } else {
        keyAttr = ` key="${path[2]}"`;
        body = body.slice(0, braced[key].at).trimEnd() + body.slice(braced[key].end);
      }
    }
    const open = `<template is="for-each" items="${items}" item="${alias}"${keyAttr}>`;
    out += `${src.slice(done, found.index)}${open}${lowerMaps(body, diags, depth + 1)}</template>`;
    done = head.lastIndex = end;
  }
  return out + src.slice(done);
}

/**
 * In JavaScript a `-` is never part of a name, in a path it is: `n-1` becomes `n - 1`, so that nobody reads it as a path.
 * The parts are those that JavaScript sees, so the `-` in `-.5e-3` stays. A text with `--` stays too, which `lower` then leaves.
 */
function lowerExpression(expr: string): string {
  const [, not, text] = /^(!?)\s*([\s\S]*)$/.exec(expr.trim())!;
  if (!text.includes('-') || !OLDER_PATH.test(text) || isNumber(text)) return expr.trim();
  let out = '';
  for (let at = 0; at < text.length;) {
    const part = numberAt(text, at) ?? matchAt(WORD, text, at) ?? text[at];
    if (part === '-' && text[at + 1] === '-' || /^\d$/.test(part) && numberAt(text, at) === undefined) return expr.trim();
    out += part === '-' ? ' - ' : part;
    at += part.length;
  }
  return not + out.trim();
}

/** A condition that can stand in an attribute as it is, or `null`. */
function readsAs(cond: string): Expression | null {
  return cond.includes('"') ? null : readExpression(cond);
}

/** Lower `{COND && BODY}` and `{COND ? BODY : null}` to an if template. `depth` counts the conditions around. */
function lowerConditionals(src: string, diags: Diagnostic[], depth = 0): string {
  /** Leaves all of it. Without braces in it, `lowerInterpolation` says so. */
  const leave = (whole: string): string => {
    if (/[{}]/.test(whole.slice(1, -1)) && /<[A-Za-z/>]/.test(whole)) diags.push({ rule: 'expression-with-markup', message: 'no template says what this expression with an element in it does; its own braces are left as they are, and what stands in it may be converted.', fragment: whole });
    return whole;
  };
  const template = (cond: string, body: string): string => {
    if (depth >= DEEPEST_LOOPS) throw TOO_DEEP;
    return `<template is="if" condition="${lowerExpression(cond)}">${lowerConditionals(lowerMaps(body, diags, depth + 1), diags, depth + 1)}</template>`;
  };
  /** Converts each expression that `head` begins, up to the brace that closes it. `bodyOf` gives its element, or `null` if it has another form. */
  const convert = (head: RegExp, bodyOf: (rest: string) => string | null, isCondition: (cond: string) => boolean): void => {
    const own = ownBraces(src);
    const ends = endsIn(src, true);
    let out = '';
    let done = 0;
    for (let found = head.exec(src); found; found = head.exec(src)) {
      const end = ends.afterBraces(found.index);
      // `sayWhatStays` says so.
      if (end < head.lastIndex) continue;
      const body = bodyOf(src.slice(head.lastIndex, end - 1));
      if (body === null) continue;
      const whole = src.slice(found.index, end);
      const cond = found[1].trim();
      out += src.slice(done, found.index);
      if (!isCondition(cond) || !isOneElement(body)) out += leave(whole);
      else out += own(found.index) ? template(cond, body) : whole;
      done = head.lastIndex = end;
    }
    src = out + src.slice(done);
  };
  // logical-and form. In `a || b && <x/>` the `&&` belongs to `b` alone, and no template says that.
  convert(/\{([^{}?]+?)&&\s*(?=<)/g, (rest) => rest.trim(), (cond) => readsAs(cond)?.loose === false);
  // ternary-with-null-else form. A function is always true, and its `?` is its own.
  convert(/\{([^{}?]+?)\?/g, (rest) => {
    const body = /^([\s\S]*):\s*null\s*$/.exec(rest)?.[1];
    return body === undefined ? null : unwrapParens(body);
  }, (cond) => readsAs(cond) !== null && !/^(?:[\w$]+|\([^()]*\))\s*=>/.test(cond));
  return src;
}

/** Eager text interpolation `>{expr}<` → reactive `{{ expr }}` (the lossy boundary). */
function lowerInterpolation(src: string, diags: Diagnostic[]): string {
  const own = ownBraces(src, diags);
  return src.replace(/(?<![={])\{([^{}]+)\}/g, (whole, written: string, offset: number) => {
    const expr = written.trim();
    if (!expr || !own(offset) || src[offset + whole.length] === '}') return whole;
    if (/<[A-Za-z/>]/.test(expr)) {
      diags.push({ rule: 'expression-with-markup', message: 'no template says what this expression with an element in it does; it is left as it is.', fragment: whole });
      return whole;
    }
    const lowered = lowerExpression(expr);
    if (!asJavaScript(lowered)) {
      diags.push({ rule: 'no-javascript-name', message: `"${expr}" is nothing that a template says; it is left as it is.`, fragment: whole });
      return whole;
    }
    diags.push({
      rule: 'eager-vs-reactive-interpolation',
      message: `eager {${expr}} lowered to reactive {{ ${expr} }}; evaluation semantics change — round-trip not guaranteed.`,
      fragment: `{${expr}}`,
    });
    return `{{ ${lowered} }}`;
  });
}

/**
 * `<Suspense>{use(E)}BODY</Suspense>` → `<template is="resource" from="E">BODY</template>`.
 *
 * LOSSY, lower-only (#337, ratified #124). The vdom `use(E)` reads the resource and SUSPENDS ON READ —
 * it throws to the nearest `<Suspense>` via the React scheduler. The declarative `<template
 * is="resource">` has no suspend-on-read: it is inert markup the **Resource Loader block** (id
 * `resource-loader`, `implementsIntent: loader`) resolves through the Loader Intent's explicit
 * `pending`/`success`/`error` state transitions (anti-flicker, version-token stale-drop and hierarchy
 * aggregation stay the Loader's — cross-referenced, never duplicated here). So the scheduler-integrated
 * suspension has no declarative equivalent and is dropped on the way down — flagged
 * `resource-suspends-on-read`, never silently. (#124: `<Resource>` is a declarative composition of the
 * Loader Intent — no new async model; suspend-on-read is the one vdom-only behavior that can't survive.)
 */
function lowerResource(src: string, diags: Diagnostic[]): string {
  const own = ownBraces(src, diags);
  const ends = endsIn(src, true);
  const pieces = piecesOf(src, ends);
  /** If the end tag stands in the braces of a child, so in a string or in another expression. */
  const isInBraces = (from: number, to: number): boolean => {
    for (const { kind, at, end } of pieces.slice(from + 1, to)) {
      if (kind !== 'text') continue;
      for (let now = src.indexOf('{', at); now >= 0 && now < end;) {
        const past = ends.afterBraces(now);
        if (past < 0 || past > pieces[to].at) return true;
        now = src.indexOf('{', past);
      }
    }
    return false;
  };
  let out = '';
  let done = 0;
  pieces.forEach(({ kind, at, end, partner }, index) => {
    if (kind !== 'open' || at < done || partner === undefined || src.slice(at, end) !== '<Suspense>') return;
    const read = matchAt(/\s*\{\s*use\([^()]+\)\s*\}/y, src, end);
    const ref = read && /\(([^()]+)\)/.exec(read)![1].trim();
    if (!ref || !own(end + read.indexOf('{'))) return;
    const close = pieces[partner];
    const whole = src.slice(at, close.end);
    const body = src.slice(end + read.length, close.at);
    /** Leaves all of it, and reads on after it. */
    const leave = (rule: string, message: string, fragment: string): void => {
      diags.push({ rule, message, fragment });
      out += src.slice(done, close.end);
      done = close.end;
    };
    if (ref.includes('"')) {
      return leave('resource-attribute-not-read', 'the resource expression contains a double quote, which cannot stand in its from attribute; the Suspense boundary is left as it is.', `use(${ref})`);
    }
    // `lowerInterpolation` says so.
    if (!asJavaScript(lowerExpression(ref))) return;
    // Conservatively leave self-closing boundaries too.
    if (/<Suspense(?=[\s/>])/.test(body)) {
      return leave('suspense-in-suspense', 'a <Suspense> stands in another, which is not read here; no resource template is made of them.', whole);
    }
    if (isInBraces(index, partner)) {
      return leave('suspense-not-read', 'an end tag of <Suspense> stands in braces, so it is not clear where the boundary ends; no resource template is made of it.', whole);
    }
    diags.push({
      rule: 'resource-suspends-on-read',
      message: `use(${ref}) suspends on read (throws to <Suspense> via the scheduler); the declarative <template is="resource"> resolves through the Resource Loader's explicit pending/success/error states instead — the suspend-on-read semantics have no declarative equivalent and are dropped.`,
      fragment: `use(${ref})`,
    });
    out += `${src.slice(done, at)}<template is="resource" from="${lowerExpression(ref)}">${body}</template>`;
    done = close.end;
  });
  return out + src.slice(done);
}

/**
 * Lower vdom JSX into the declarative-static dialect.
 */
export function lower(vdom: string): ConversionResult {
  const diagnostics: Diagnostic[] = [];
  let s = vdom.trim();
  s = lowerEvents(s, diagnostics);
  try {
    s = lowerMaps(s, diagnostics);
    s = lowerConditionals(s, diagnostics);
  } catch (error) {
    if (error !== TOO_DEEP) throw error;
    const source = vdom.trim();
    const tooDeep = { rule: 'nested-too-deep', message: `more than ${DEEPEST_LOOPS} loops or conditions stand in one another, which is not read here; the source is left as it is.`, fragment: source.slice(0, 80) };
    return { code: source, lossy: true, diagnostics: [tooDeep] };
  }
  // before lowerInterpolation, so the `{use(E)}` read is consumed here and not seen as a bare {expr}.
  s = lowerResource(s, diagnostics);
  s = lowerInterpolation(s, diagnostics);
  sayWhatStays(s, diagnostics);
  return { code: s, lossy: diagnostics.length > 0, diagnostics };
}

// ─────────────────────────────────────────────────────────────────────────────
// lift: declarative-static → vdom JSX
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The name of an element, as everything here reads it: `p`, `x-row`, `svg:path`, `menu.item`, `x-é`. A name that is not read
 * here would show what stands in the quotes of its tag as elements.
 */
const ELEMENT = /[\p{ID_Start}$_][^\s/<>"'`=(){}[\],;&|!?*+%^~@#\\]*/uy;
/** A name that a JSX reader takes for a tag; `ELEMENT` also reads others, to step over them. */
const JSX_WORD = String.raw`[\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d-]*`;
const JSX_NAME = new RegExp(String.raw`^${JSX_WORD}(?::${JSX_WORD}|(?:\.${JSX_WORD})*)$`, 'u');
/** An element that never has an end tag. */
const VOID = /^(?:area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i;

/** A piece of the source: a tag, a comment, or the text between two of them. */
interface Piece {
  kind: 'open' | 'close' | 'comment' | 'text';
  at: number;
  end: number;
  /** The name of a tag. */
  name: string;
  /** Of an opening tag: the number of the piece that closes it, its own where it needs none. Missing if there is none. */
  partner?: number;
  /** How many templates it stands in. */
  depth: number;
  /** Of an opening tag: its attributes, once they have been read. */
  attributes?: Attribute[];
  /** The braces and quotes in it that hold what this converter converts elsewhere. */
  unread?: string[];
}

/**
 * Finds where something ends in a source; -1 says nowhere. What has no end is noted, so that nothing is looked at twice.
 * With `jsx`, braces are read as JSX: in the text of an element, a quote or a slash is a letter.
 */
function endsIn(src: string, jsx = false) {
  const [noTag, noTemplate] = [0, 1].map(() => new Uint8Array(src.length + 1));
  /** From where on a sign is nowhere any more. */
  const missing = new Map<string, number>();
  /** For each sign: from where on it was last searched, and where it was found. */
  const found = new Map<string, { from: number; at: number }>();
  /** The place after the next `sign`. */
  const after = (sign: string, from: number): number => {
    if (from >= (missing.get(sign) ?? Infinity)) return -1;
    const last = found.get(sign);
    if (last && last.from <= from && from <= last.at) return last.at + sign.length;
    const at = src.indexOf(sign, from);
    if (at < 0) missing.set(sign, from);
    else found.set(sign, { from, at });
    return at < 0 ? -1 : at + sign.length;
  };
  /** The last text that was read in each kind of quotes. A quote of that kind in it is escaped, so a text from there ends in the same place. */
  const last: Record<string, { from: number; to: number; ends: boolean }> = {};
  /** The place after the quote that ends the text that begins here; without one on the line, after the next quote. */
  const afterText = (from: number): number => {
    const quote = src[from];
    if (quote === '`') return after(quote, from + 1);
    return endsOnLine(from) ? last[quote].to + 1 : after(quote, from + 1);
  };
  /** If the quote that stands here has one that ends its text. Only a backslash takes a text over the end of a line. */
  const endsOnLine = (from: number): boolean => {
    const quote = src[from];
    if (!(last[quote]?.from <= from && from < last[quote].to)) {
      const to = from + 1 + matchAt(quote === '"' ? /(?:[^"\\\r\n]|\\(?:\r\n|[^]))*/y : /(?:[^'\\\r\n]|\\(?:\r\n|[^]))*/y, src, from + 1)!.length;
      last[quote] = { from, to, ends: src[to] === quote };
    }
    return last[quote].ends;
  };
  /** For each place that was looked at: the place after the brace that closes around it, or -1. */
  const around = new Int32Array(src.length + 1);
  /** How many tags with braces in them are being read in one another; each takes room on the stack. */
  let tagsIn = 0;
  /**
   * The place after what begins with the `<` here, if it is a tag that opens or closes an element; else 0. `elements` are the
   * names of those that are open in the braces. Only one with an end tag counts, so that a `<` of JavaScript opens none.
   */
  const pastTag = (at: number, elements: string[]): number => {
    const closes = src[at + 1] === '/';
    const name = matchAt(ELEMENT, src, at + (closes ? 2 : 1)) ?? '';
    const from = at + (closes ? 2 : 1) + name.length;
    if (closes) {
      const rest = matchAt(/\s*>/y, src, from);
      if (rest === undefined || elements.at(-1) !== name) return 0;
      elements.pop();
      return from + rest.length;
    }
    if (!name && src[from] === '>') {
      if (after('</>', from + 1) < 0) return 0;
      elements.push(name);
      return from + 1;
    }
    if (!name || !/[\s/>]/.test(src[from] ?? '') || tagsIn >= DEEPEST_LOOPS) return 0;
    tagsIn++;
    const end = afterTag(from, name === 'template');
    tagsIn--;
    if (end < 0) return 0;
    if (src[end - 2] === '/') return end;
    if (after(`</${name}`, end) < 0) return 0;
    elements.push(name);
    return end;
  };
  /** The place after the brace that closes the one that stands here. */
  const afterBraces = (from: number): number => {
    if (around[from + 1]) return around[from + 1];
    /** The places seen in each brace that is still open, and the elements that are open in it. */
    const open: { seen: number[]; elements: string[] }[] = [{ seen: [], elements: [] }];
    for (let at = from + 1; ;) {
      const { seen, elements } = open[open.length - 1];
      // What was noted of a place holds for one in JavaScript, so not for one in the text of an element.
      const inText = elements.length > 0;
      const end = at < 0 || at >= src.length ? -1 : (inText ? 0 : around[at]) || (src[at] === '}' ? at + 1 : 0);
      if (end < 0) {
        for (const place of open.flatMap((brace) => brace.seen)) around[place] = -1;
        return -1;
      }
      if (!inText) seen.push(at);
      if (end) {
        for (const place of open.pop()!.seen) around[place] = end;
        if (!open.length) return end;
        at = end;
        continue;
      }
      const sign = src[at];
      const past = jsx && sign === '<' ? pastTag(at, elements) : 0;
      if (past) {
        at = past;
        continue;
      }
      if (sign === '{') open.push({ seen: [], elements: [] });
      if (inText) at++;
      // A quote or a brace in a comment is neither. A comment begins after a blank or one of `{(,;`; elsewhere it may be an address, a pattern or a text.
      else if (sign === '/' && /[*/]/.test(src[at + 1] ?? '') && /[\s{(,;]/.test(src[at - 1])) {
        const past = after(src[at + 1] === '*' ? '*/' : '\n', at + 2);
        at = past < 0 ? at + 1 : past;
      } else if (jsx && sign === '/' && src[at - 1] !== '<' && BEFORE_PATTERN.test(src.slice(Math.max(0, at - 60), at))) {
        // Nor is one in a regular expression.
        const past = afterPattern(at);
        at = past > 0 && past - at < 200 ? past : at + 1;
      } else at = /["'`]/.test(sign) ? afterText(at) : at + 1;
    }
  };
  /** For each place in a regular expression, outside and inside of its `[ ]`: the place after its last `/`, or -1. */
  const patterns = [0, 1].map(() => new Int32Array(src.length + 1));
  /** The place after the regular expression that begins with the `/` here; -1 if it has no end on its line. */
  const afterPattern = (from: number): number => {
    if (/[*/]/.test(src[from + 1] ?? '')) return -1;
    const seen: [number, number][] = [];
    let set = 0;
    let end = 0;
    for (let at = from + 1; !end;) {
      const sign = src[at];
      end = sign === undefined || /[\r\n\u2028\u2029]/.test(sign) ? -1 : patterns[set][at] || (sign === '/' && !set ? at + 1 : 0);
      if (end) break;
      seen.push([set, at]);
      if (sign === '[') set = 1;
      else if (sign === ']') set = 0;
      // What a backslash stands before is no sign of its own, but the end of the line is.
      at += sign === '\\' && !/[\r\n\u2028\u2029]/.test(src[at + 1] ?? '\n') ? 2 : 1;
    }
    for (const [inSet, at] of seen) patterns[inSet][at] = end;
    return end;
  };
  /** If the braces that begin here are the value of an attribute; blanks may stand after its `=`. */
  const isValue = (at: number): boolean => {
    let before = at - 1;
    while (/\s/.test(src[before] ?? '')) before--;
    return src[before] === '=';
  };
  /**
   * The place after the first `>` outside of quotes and of braces. Another `<` before it says that this is no tag; only a template
   * may have one, so that a broken one is seen and named.
   */
  const afterTag = (from: number, template: boolean): number => {
    const noEnd = template ? noTemplate : noTag;
    const seen: number[] = [];
    for (let at = from; at >= 0 && at < src.length && !noEnd[at];) {
      const sign = src[at];
      if (sign === '>') return at + 1;
      if (sign === '<' && !template) break;
      seen.push(at);
      at = sign === '"' || sign === "'" ? after(sign, at + 1) : sign === '{' && isValue(at) ? afterBraces(at) : at + 1;
    }
    for (const at of seen) noEnd[at] = 1;
    return -1;
  };
  return { after, afterBraces, afterPattern, afterTag, endsOnLine, isValue };
}

/**
 * Cuts the source into its tags and the text between them, in one walk. What begins like a tag and has no end is text.
 * A name such as `Link` is a component and has an end tag; `link` and `LINK` are the element of HTML, which has none.
 */
function piecesOf(src: string, { after, afterTag }: ReturnType<typeof endsIn>): Piece[] {
  const pieces: Piece[] = [];
  /** The opening tags of each name that are still open. */
  const open = new Map<string, number[]>();
  let depth = 0;
  let done = 0;
  const add = (kind: Piece['kind'], at: number, end: number, name = ''): number => {
    if (at > done) pieces.push({ kind: 'text', at: done, end: at, name: '', depth });
    done = end;
    return end > at ? pieces.push({ kind, at, end, name, depth }) - 1 : -1;
  };
  for (let at = src.indexOf('<'); at >= 0; at = src.indexOf('<', Math.max(at + 1, done))) {
    if (src.startsWith('<!--', at)) {
      const end = after('-->', at + 4);
      if (end > 0) add('comment', at, end);
      continue;
    }
    const closes = src[at + 1] === '/';
    const name = matchAt(ELEMENT, src, at + (closes ? 2 : 1));
    if (name === undefined) continue;
    const from = at + (closes ? 2 : 1) + name.length;
    const template = name === 'template';
    if (closes) {
      const rest = matchAt(/\s*>/y, src, from);
      if (rest === undefined) continue;
      const opened = open.get(name)?.pop();
      const closing = add('close', at, from + rest.length, name);
      if (opened === undefined) continue;
      pieces[opened].partner = closing;
      if (template) depth--;
      continue;
    }
    const end = /[\s/>]/.test(src[from] ?? '') ? afterTag(from, template) : -1;
    if (end < 0) continue;
    const opened = add('open', at, end, name);
    if (src[end - 2] === '/' || VOID.test(name) && !/^[A-Z].*[a-z]/.test(name)) pieces[opened].partner = opened;
    else {
      if (!open.has(name)) open.set(name, []);
      open.get(name)!.push(opened);
      if (template) depth++;
    }
  }
  add('text', src.length, src.length);
  return pieces;
}

/** An attribute of an opening tag, with one space before it. A value is what stands in its quotes, or without them. */
interface Attribute { name: string; value?: string; at: number; end: number }

const ATTRIBUTE = /\s([^\s"'<>/={}]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|((?:(?!\/>)[^\s"'<>={}`])+)))?/y;

/**
 * The names that a text reads from the page: the first step of a path, else every variable that JavaScript sees in it.
 * `escaped` says that one may be written with a backslash, so that it doesn't show which.
 */
function pageNames(text: string): { names: string[]; escaped: boolean } {
  const path = trimmed(text);
  if (OLDER_PATH.test(path)) return { names: path.startsWith('@') ? [] : [path.split('.')[0]], escaped: false };
  // Not what stands in quotes. Where a template literal, a regular expression or a comment may begin outside of them, or a
  // quote is left over, a quote need not begin a text; every word counts then.
  const unquoted = text.replace(/'(?:[^'\\]|\\[\s\S])*(?:(')|\\?$)|"(?:[^"\\]|\\[\s\S])*(?:(")|\\?$)/g, (whole, single, double) => (single ?? double ? ' ' : whole));
  const read = /[`/'"]/.test(unquoted) ? text : unquoted;
  // After a dot only what `...` spreads. JavaScript also reads `\u0061` in a name, as `a`.
  return { names: read.match(/(?<![\w$@])(?<!(?<!\.\.)\.)[A-Za-z_$][\w$]*/g) ?? [], escaped: read.includes('\\u') };
}

/**
 * What stands in `{{ }}`. It may hold a `}}` or a `{{` of its own, so each text goes from a `{{` to the last `}}` before
 * the next one, or up to that one. A quote that is cut in two by this is left over, and `pageNames` sees it.
 */
const interpolations = (body: string): string[] =>
  body.split('{{').slice(1).map((part) => (part.includes('}}') ? part.slice(0, part.lastIndexOf('}}')) : part));

/**
 * Why the loop's own name could hide a value of the page (without `@`) that the body reads, if it could. The name that an
 * inner loop gives does not count.
 */
const hidesPageValue = (body: string, read: Attribute[], alias: string): string | undefined => {
  const attributes = read.filter(({ name, value }) => value && /^(?:condition|bind-text|items|from|on:.*)$/.test(name))
    .map(({ name, value = '' }) => (name === 'condition' ? trimmed(value).replace(/^!/, '') : name === 'items' ? value.replace(/\sas\s+[\w$-]+\s*$/, '') : value));
  const texts = [...interpolations(body), ...attributes].map(pageNames);
  if (texts.some(({ names }) => names.includes(alias))) return `the body reads the page's "${alias}", which the loop's own "${alias}" would hide`;
  // JSX takes a name for a component unless it begins with a small letter.
  if ([...body.matchAll(/<([A-Za-z_$][\w$-]*)([.:])?/g)].some(([, name, sign]) => name === alias && (sign === '.' || !sign && !/^[a-z]/.test(name)))) {
    return `the body has an element of the page's "${alias}", which the loop's own "${alias}" would hide`;
  }
  if (texts.some(({ escaped }) => escaped)) return `the body has a name with a backslash in it, which could be the loop's own "${alias}"`;
  return undefined;
};

/** A template in this many others stays as it is: each level takes room on the stack. */
const DEEPEST = 500;

/** The resource spelling that emits the page's `use` and `Suspense` names. */
const RESOURCE = /^<template\s+is="resource"\s+from="([^"]+)"\s*\/?>$/;

/** If a `={{` stands beside a tag there, where it is a text and no object in JSX. The first tag is the one that the braces stand in. */
const hasTextAfterEquals = (inside: string): boolean => {
  let tag = true;
  for (const [sign] of inside.matchAll(/<[A-Za-z]?|=?>|=\{\{/g)) {
    if (sign === '={{') { if (!tag) return true; } else if (sign !== '=>') tag = sign.length === 2;
  }
  return false;
};

/** How far the end of one `{{ }}` is looked for, so that a long text with many of them is not read again and again. */
const LONGEST_INTERPOLATION = 2000;

/** Where the `}}` stands that ends what begins here, outside of its strings and braces; -1 if none is near. */
const closingOf = (whole: string, from: number): number => {
  const text = whole.slice(from, from + LONGEST_INTERPOLATION);
  let depth = 0;
  for (let at = 0; at < text.length;) {
    const string = matchAt(STRING, text, at) ?? matchAt(/`(?:[^`\\]|\\[^])*`/y, text, at);
    if (string !== undefined) at += string.length;
    else {
      if (!depth && text.startsWith('}}', at)) return from + at;
      if (text[at] === '{') depth++;
      else if (text[at] === '}') depth--;
      at++;
    }
  }
  return -1;
};

/**
 * What stands before a regular expression: after a name, a number or a bracket that closes, `/` divides. A `>` without a space
 * before it, or as the first on its line, may end a tag.
 */
const BEFORE_PATTERN = new RegExp(String.raw`(?:[({[,=:;&|?*%~<]|=>|\S[^\S\r\n]+>|(?:^|[^+])\+|(?:^|[^-])-|(?:^|[^\w$)\]!])!|`
  + String.raw`(?:^|[^\w$.])(?:typeof|return|void|in|of|case|delete|new|instanceof|else|do|await|yield|throw))\s{0,40}$`);

/** If a body begins or ends with a space that JSX would show. Blanks with a line break among them are none there. */
const hasEdgeSpace = (body: string): boolean =>
  [body.slice(0, body.length - body.trimStart().length), body.slice(body.trimEnd().length)].some((edge) => edge !== '' && !/^[ \t]*[\r\n][ \t\r\n]*$/.test(edge));

/** The directives that this converter knows. */
const DIRECTIVE = /^(?:for-each|if|resource)$/;

/**
 * Lifts a source in one walk over its pieces. Each piece is written once, and nothing that is written is read again, so what stays
 * as it is needs no protection from a later step.
 */
class Lift {
  readonly diagnostics: Diagnostic[] = [];
  private readonly ends: ReturnType<typeof endsIn>;
  private readonly pieces: Piece[];
  /** For a tag in a comment: where that comment ends. */
  private readonly comments = new Map<number, number>();
  private readonly stands: ('child' | 'code' | 'text')[];
  /** The places of the braces that no other brace is around, and of those that one is. Braces in a tag or a text are in neither. */
  readonly outer = new Set<number>();
  readonly nested = new Set<number>();
  /** The places of each `{{` that stands right in single braces, so in JavaScript. */
  private readonly inCode = new Set<number>();

  /** Where the tags begin that stand in a string of JavaScript. */
  readonly inText = new Set<number>();

  constructor(private readonly src: string) {
    this.ends = endsIn(src);
    this.pieces = piecesOf(src, this.ends);
    let stands = this.places();
    // A comment may be seen only once the tags before it are paired rightly.
    for (let seen = '', round = 0; round < 8; round++) {
      const now = [...this.comments].join(' ');
      if (now === seen) break;
      seen = now;
      this.pairAgain();
      this.comments.clear();
      stands = this.places();
    }
    this.stands = stands;
    stands.forEach((place, index) => { if (place === 'text') this.inText.add(this.pieces[index].at); });
  }

  all(): string {
    return this.between(0, this.pieces.length);
  }

  private written(index: number): string {
    return this.src.slice(this.pieces[index].at, this.pieces[index].end);
  }

  private note(rule: string, message: string, fragment: string): void {
    this.diagnostics.push({ rule, message, fragment });
  }

  /** The pieces from one up to another, lifted. */
  private between(from: number, to: number): string {
    let out = '';
    for (let index = from; index < to;) {
      const { kind, name } = this.pieces[index];
      const [code, next] = kind === 'text' ? [this.text(index), index + 1]
        : kind === 'comment' ? [this.comment(index), index + 1]
        : kind === 'close' ? [this.written(index), index + 1]
        : (name === 'template' ? this.template(index) : null) ?? this.tag(index);
      out += code;
      index = next;
    }
    return out;
  }

  private comment(index: number): string {
    this.note('comment-not-jsx', 'JSX has no comments like this one; it is left as it is.', this.written(index));
    return this.written(index);
  }

  private attributes(index: number): Attribute[] {
    const piece = this.pieces[index];
    if (piece.attributes) return piece.attributes;
    const { at: start, end, name } = piece;
    const all: Attribute[] = piece.attributes = [];
    let loose = false;
    /** If a value before it holds a `>`, where a tag may have ended. */
    let crossed = false;
    for (let at = start + name.length + 1; at > 0 && at < end;) {
      ATTRIBUTE.lastIndex = at;
      const read = ATTRIBUTE.exec(this.src);
      if (read) {
        const [whole, attribute, double, single, bare] = read;
        all.push({ name: attribute, value: double ?? single ?? bare, at, end: at + whole.length });
        at += whole.length;
      } else if (/["']/.test(this.src[at]) || this.src[at] === '{' && (this.src[at - 1] === '=' || !crossed && this.ends.isValue(at))) {
        const from = at;
        at = this.src[at] === '{' ? this.ends.afterBraces(at) : this.ends.after(this.src[at], at + 1);
        // A quote in a regular expression, a comment or a text can pair with one in a later tag, and then all between them is in here.
        const inside = this.src.slice(from, at < 0 ? end : at);
        // Without an end tag in it, only what comes from the first ">" on counts, and no "={{" in a tag, which is an object in JSX.
        const unread = inside.includes('</') ? /.\{\{|<\/?template[\s>]|\s(?:bind-text|on:[\w-]+)\s*=/s.test(inside)
          : /[^=]\{\{|<template[\s>]|\s(?:bind-text|on:[\w-]+)\s*=/.test(inside.slice(inside.indexOf('>') >>> 0)) || hasTextAfterEquals(inside);
        if (unread) (piece.unread ??= []).push(inside);
        crossed ||= inside.includes('>');
      } else {
        // Beside every value there are no braces like these in JSX, so a text may have ended up in this tag.
        if (!loose && this.src.startsWith('{{', at) && (crossed || !this.ends.isValue(at))) {
          loose = true;
          const close = this.src.indexOf('}}', at);
          (piece.unread ??= []).push(this.src.slice(at, close < 0 || close > end - 2 ? at + 2 : close + 2));
        }
        at++;
      }
    }
    return all;
  }

  /**
   * If code of the page may say a word from one piece up to another. Such code stands in single braces only. Without one beside the
   * `{{ }}` of texts there is none. With one, nothing here says what is code: a value in quotes may be the end of one string and
   * the beginning of the next. Then the word counts wherever it stands, but not as `@item` in `{{ }}`, which no JavaScript reads.
   */
  private says(from: number, to: number, word: string): boolean {
    const outside = this.pieces.slice(from, to).map(({ kind, at, end }) => {
      const written = this.src.slice(at, end);
      if (kind !== 'text') return written;
      return written.split('{{').map((part, count) => {
        if (!count) return part;
        // What is no expression may be an object at the beginning of single braces: `{{ a: { b: 1 } }[item.kind]}`. A name is none.
        const inside = part.slice(0, Math.max(0, part.lastIndexOf('}}')));
        return part.includes('}}') && (/^[\s\w$.@-]*$/.test(inside) || asJavaScript(inside)) ? part.slice(part.indexOf('}}') + 1) : `{${part}`;
      }).join(' ');
    }).join(' ');
    // A backslash can hide it.
    const has = (text: string) => (text.match(/@?[\w$]+|\\u/g) ?? []).some((name) => name === word || name === '\\u');
    return outside.includes('{') && (has(outside.replaceAll('@', ' ')) || has(this.src.slice(this.pieces[from].at, this.pieces[to].at)));
  }

  /** The one element that a template holds, if it holds one and nothing beside it. */
  private onlyElement(template: number): number | undefined {
    const blank = (index: number) => this.pieces[index].kind === 'text' && !this.written(index).trim();
    let [first, last] = [template + 1, this.pieces[template].partner! - 1];
    if (first <= last && blank(first)) first++;
    if (first <= last && blank(last)) last--;
    return first <= last && this.pieces[first].kind === 'open' && this.pieces[first].partner === last ? first : undefined;
  }

  /** If the body of a template begins or ends with a space that JSX would show. */
  private hasEdgeSpace(template: number): boolean {
    return hasEdgeSpace(this.src.slice(this.pieces[template].end, this.pieces[this.pieces[template].partner!].at));
  }

  /**
   * What is in a template, as one value in JavaScript: one element is that, and anything else needs a fragment around it, a space
   * at its edge too.
   */
  private asValue(template: number, body: string): string {
    if (this.hasEdgeSpace(template)) return `<>${body}</>`;
    const lifted = body.trim();
    return this.onlyElement(template) !== undefined && !lifted.startsWith('{') ? lifted : `<>${lifted}</>`;
  }

  /**
   * For each piece: if it stands right in the braces of JavaScript ('code') or in a string there ('text'). Between the tags of an
   * element in such braces it is a child again, as anywhere else.
   */
  private places(): ('child' | 'code' | 'text')[] {
    const { src, pieces } = this;
    /** What is open: braces, or an element. */
    const open: ('{' | '<')[] = [];
    /** For the closing tag of each open element: how much was open before it. */
    const outside = new Map<number, number>();
    let quote = '';
    /** Where a comment ends that reaches over tags. */
    let until = 0;
    const commentStarts = new Map<number, number>();
    const beforePattern = (at: number): boolean => {
      // Comments and any length of whitespace separate tokens, not expressions.
      let before = at;
      while (before > 0) {
        if (/\s/.test(src[before - 1])) before--;
        else if (commentStarts.has(before)) before = commentStarts.get(before)!;
        else break;
      }
      return BEFORE_PATTERN.test(src.slice(Math.max(0, before - 60), before));
    };
    /** Where each open brace stands, and how much was open before the outermost one. */
    const braceAt: number[] = [];
    let lowest = 0;
    this.outer.clear();
    this.nested.clear();
    this.inCode.clear();
    const noteText = (now: number) => {
      const brace = braceAt[open.length - 1];
      if (open.at(-1) === '{' && src.startsWith('{{', now) && src[brace + 1] !== '{' && src[brace - 1] !== '{') this.inCode.add(now);
    };
    // Skipping a lexical token must still protect the raw interpolations that text() will see later.
    let protectedUntil = 0;
    const protectCode = (from: number, past: number): void => {
      for (let now = Math.max(from, protectedUntil); now < past; now++) {
        if (src.startsWith('{{', now)) this.inCode.add(now);
      }
      protectedUntil = Math.max(protectedUntil, past);
    };
    return pieces.map(({ kind, at, end, partner }, index) => {
      const place = quote ? 'text' : open.at(-1) === '{' ? 'code' : 'child';
      if (end <= until) {
        if (kind === 'open' || kind === 'close') this.comments.set(index, until);
        return place;
      }
      if (quote && kind !== 'text') {
        if (src.slice(at, end).split(quote).length % 2 === 0) quote = '';
      } else if (kind === 'open' && partner !== undefined && partner > index) {
        outside.set(partner, open.length);
        open.push('<');
      } else if (kind === 'close') open.length = Math.min(open.length, outside.get(index) ?? open.length);
      else if (kind === 'text') {
        for (let now = Math.max(at, until); now < end; now++) {
          const sign = src[now];
          if (quote) {
            noteText(now);
            if (sign === '\\') {
              // An escaped character can still begin a raw `{{` that text() would convert.
              noteText(++now);
            }
            else if (sign === quote) quote = '';
          } else if (open.length && src.startsWith('<>', now)) {
            // A fragment is no piece, but its text is no code either.
            open.push('<');
            now++;
          } else if (open.at(-1) === '<' && src.startsWith('</>', now)) {
            open.pop();
            now += 2;
          } else if (sign === '{') {
            noteText(now);
            if (open[lowest] === '{' && lowest < open.length) this.nested.add(now);
            else {
              lowest = open.length;
              this.outer.add(now);
            }
            braceAt[open.length] = now;
            open.push('{');
          }
          else if (open.at(-1) !== '{') continue;
          else if (sign === '}') open.pop();
          else if (src.startsWith('/*', now)) {
            const past = this.ends.after('*/', now + 2);
            if (past > 0) commentStarts.set(past, now);
            protectCode(now, past < 0 ? src.length : past);
            now = Math.max(now, (until = past) - 1);
          }
          else if (src.startsWith('//', now) && src[now - 1] !== ':') {
            const from = now;
            while (now + 1 < src.length && !/[\r\n\u2028\u2029]/.test(src[now + 1])) now++;
            protectCode(from, now + 1);
            until = now + 1;
            commentStarts.set(until, from);
          }
          else if (sign === '/' && beforePattern(now)) {
            const past = this.ends.afterPattern(now);
            if (past > 0) {
              protectCode(now, past);
              if (past <= end) now = past - 1;
            }
          } else if (/["'`]/.test(sign)) {
            // One without a partner on its line begins no string: it may stand in what is not read here.
            if (sign === '`' ? this.ends.after(sign, now + 1) > 0 : this.ends.endsOnLine(now)) quote = sign;
          }
        }
      }
      return place;
    });
  }

  /** Pairs the tags anew, each comment on its own, if a tag stands in a comment. */
  private pairAgain(): void {
    const open = new Map<string, number[]>();
    this.pieces.forEach((piece, index) => {
      if (piece.kind !== 'open' && piece.kind !== 'close' || piece.partner === index) return;
      const name = `${this.comments.get(index) ?? ''} ${piece.name}`;
      if (piece.kind === 'open') {
        piece.partner = undefined;
        if (!open.has(name)) open.set(name, []);
        open.get(name)!.push(index);
      } else {
        const opened = open.get(name)?.pop();
        if (opened !== undefined) this.pieces[opened].partner = index;
      }
    });
  }

  /** What stands for a template, and the piece after it; `null` if it is no directive. */
  private template(index: number): [string, number] | null {
    const { at, depth, partner } = this.pieces[index];
    const open = this.written(index);
    const kinds = this.attributes(index).filter(({ name }) => name === 'type' || name === 'is').map(({ value }) => value ?? '');
    const kind = kinds.find((value) => DIRECTIVE.test(value));
    /** Leaves all of it, up to its end tag, as it is. */
    const leave = (rule: string, message: string): [string, number] => {
      this.note(rule, message, open);
      const next = (partner ?? this.pieces.length - 1) + 1;
      return [this.src.slice(at, this.pieces[next - 1].end), next];
    };
    if (depth >= DEEPEST && kinds.length) return leave('nested-too-deep', `it stands in ${depth} other templates; it is left as it is.`);
    if (kind === undefined) return null;
    // There, `{ok && {rows.map(…)}}` would be no JavaScript, and in a string it would be another text. A resource gives an element.
    const stands = this.stands[index];
    if (partner !== undefined && (stands === 'text' || stands === 'code' && kind !== 'resource')) {
      return leave('directive-in-code', `it stands in the braces of JavaScript${stands === 'text' ? ', in a string' : ''}; the ${kind} is left as it is.`);
    }
    const lifted = () => this.between(index + 1, partner!);
    if (kind === 'for-each') {
      const parts = /^<template\s+(type|is)="for-each"\s+items="([^"]*)"(?:\s+item="([^"]*)")?(?:\s+key="([^"]*)")?\s*>$/.exec(open);
      if (partner === undefined || !parts) {
        return leave('loop-not-read', `${partner === undefined ? 'it has no end tag' : 'its attributes are not written as this converter reads them'}; the for-each is left as it is.`);
      }
      const loop = this.loop(index, parts, lifted);
      return typeof loop === 'string' ? [loop, partner + 1] : leave(loop.rule, `${loop.message}; the for-each is left as it is.`);
    }
    if (partner === undefined) {
      this.note('directive-not-read', `it has no end tag; the ${kind} is left as it is.`, open);
      return [open, index + 1];
    }
    const condition = /^<template\s+is="if"\s+condition="([^"]+)"\s*>$/.exec(open)?.[1];
    const source = RESOURCE.exec(open)?.[1];
    const value = condition ?? source;
    if (value === undefined) return leave('directive-not-read', `its attributes are not written as this converter reads them; the ${kind} is left as it is.`);
    const read = condition === undefined ? asJavaScript(trimmed(value)) : asCondition(value);
    if (!read) return leave('no-javascript-name', `"${trimmed(value)}" is nothing that JavaScript reads; the ${kind} is left as it is.`);
    if (condition === undefined) return [liftResource(read.js, lifted()), partner + 1];
    // `<template is="if" condition="C">BODY</template>` → `{C && BODY}`
    return [`{${read.loose ? `(${read.js})` : read.js} && ${this.asValue(index, lifted())}}`, partner + 1];
  }

  /**
   * `<template type="for-each" items="E as A" [key="K"]>BODY</template>` → `{E.map(A => BODY)}`; without `as A` the
   * name is `item`. The older `is="for-each" items="E" item="A"` spelling, which `lower` still writes, lifts too.
   * A loop written `type` that the directive refuses, or that JavaScript would read in another way, gives the reason why it stays.
   */
  private loop(index: number, [, form, items, itemAlias, keyText]: RegExpExecArray, lifted: () => string): string | { rule: string; message: string } {
    const { end, partner } = this.pieces[index];
    const inside = this.pieces.slice(index + 1, partner!);
    const typed = form === 'type';
    const list = trimmed(items);
    const as = /[\t\n\f\r ]as[\t\n\f\r ]/.exec(list);
    const [source, asAlias] = as ? [trimmed(list.slice(0, as.index)), trimmed(list.slice(as.index + 4))] : [list, undefined];
    const key = trimmed(keyText ?? '');
    if (typed && itemAlias !== undefined) return { rule: 'loop-not-read', message: 'only the older spelling names the row with "item"; here a name stands after "as" in "items"' };
    const alias = asAlias ?? itemAlias ?? (typed ? 'item' : undefined);
    if (!alias) return { rule: 'loop-without-name', message: 'the older spelling gives no name for the row' };
    // The directive refuses what is not one path, so JSX that works would hide the mistake.
    const path = typed ? ONE_PATH : OLDER_PATH;
    const rows = jsPath(source);
    const wrong = !path.test(source) || rows === null ? source
      : !NAME.test(alias) || RESERVED.has(alias) || typed && !STEP.test(alias) ? alias
      : key && !path.test(key) ? key : undefined;
    if (wrong !== undefined) return { rule: 'loop-not-one-path', message: `"${wrong}" is not one path, or not a name that JavaScript takes` };
    // Both loop spellings must leave the names that resource lifting itself reads in scope.
    if ((alias === 'use' || alias === 'Suspense') && inside.some((piece) => piece.name === 'template' && piece.partner !== undefined && RESOURCE.test(this.src.slice(piece.at, piece.end)))) {
      return { rule: 'loop-name-hides-page-value', message: `the resource reads the page's "${alias}", which the loop's own "${alias}" would hide` };
    }
    // With `type`, `{{A}}` is the page's value and `{{@A}}` the row's. JavaScript has one variable for both.
    const hidden = typed ? hidesPageValue(this.src.slice(end, this.pieces[partner!].at), inside.flatMap(({ kind }, at) => (kind === 'open' ? this.attributes(index + 1 + at) : [])), alias) : undefined;
    if (hidden) return { rule: 'loop-name-hides-page-value', message: hidden };
    // The source doesn't say that name here, so whoever wrote it anywhere in JSX may well mean the page's.
    if (typed && asAlias === undefined && this.says(index + 1, partner!, alias)) {
      return { rule: 'loop-name-hides-page-value', message: `the body has braces and says "${alias}", and the loop gives that name without saying so; name the row with "as"` };
    }
    if (typed && asAlias === undefined && this.hasEdgeSpace(index)) {
      return { rule: 'loop-loses-space', message: `a space stands at the edge of its body${key ? '' : '; name the row with "as", and it is converted with that space'}` };
    }
    const root = this.onlyElement(index);
    if (!key) return `{${rows}.map(${alias} => ${this.asValue(index, lifted())})}`;
    if (root === undefined || this.pieces[root].name === 'template' || !JSX_NAME.test(this.pieces[root].name)) {
      return { rule: 'key-without-element', message: 'the key has no element to stand on, because the body is not one element with a name that JSX takes' };
    }
    if (this.hasEdgeSpace(index)) return { rule: 'loop-loses-space', message: 'a space at the edge of its body would be lost, as the key stands on the element alone' };
    if (this.attributes(root).some(({ name }) => name === 'key')) return { rule: 'key-already-there', message: 'the element in it has a key of its own' };
    // Keys are item-relative paths, optionally prefixed by the alias (with or without @). A row may lack a part of one.
    const steps = key.replace(/^@/, '');
    const relative = steps.startsWith(`${alias}.`) ? steps.slice(alias.length + 1) : steps;
    // An element is written as it was up to the end of its name, and the key stands right after that.
    const [body, name] = [lifted().trim(), `<${this.pieces[root].name}`];
    return `{${rows}.map(${alias} => ${name} key={${alias + jsSteps(relative.split('.'), '?.')}}${body.slice(name.length)})}`;
  }

  /**
   * An opening tag with its attributes, and the piece after it. `on:EVENT="fn($event)"` → `onEVENT={fn}`, for named handlers.
   *
   * `bind-text="x"` (reactive, row 10) is a SECOND declarative spelling of a reactive value. Lifting it to vdom collapses it onto
   * eager `{x}` — and lowering back yields `{{ x }}` text, never `bind-text`, so the round-trip is broken BY DESIGN. Flagged lossy.
   */
  private tag(index: number): [string, number] {
    const { at, end, partner } = this.pieces[index];
    let out = '';
    let done = at;
    let text: string | undefined;
    for (const attribute of this.attributes(index)) {
      const { name, value = '' } = attribute;
      const written = this.src.slice(attribute.at, attribute.end).trim();
      let code: string | undefined;
      if (name.startsWith('on:')) {
        const [, handler] = /^([\w$.]+)\(\$event\)$/.exec(value) ?? [];
        const js = handler === undefined ? null : jsPath(handler);
        if (js !== null && /^on:[a-zA-Z]+$/.test(name)) code = ` on${name.slice(3).toLowerCase()}={${js}}`;
        else this.note('handler-not-read', 'it is no handler with a name that JSX can take; it is left as it is.', written);
      } else if (name === 'bind-text' && text === undefined) {
        const read = asJavaScript(value);
        const empty = partner !== undefined && partner > index && this.src.slice(end, this.pieces[partner].at).trim() === '';
        if (!read) this.note('no-javascript-name', `"${value}" is nothing that JavaScript reads; it is left as it is.`, written);
        else if (!empty) this.note('bind-text-not-read', 'its element is not empty, or has no end tag; it is left as it is.', written);
        else {
          this.note('bind-text-collapses-to-eager', `bind-text="${value}" (reactive attribute) lifted to eager {${value}}; lowering back yields {{ ${value} }} text, not bind-text — round-trip broken by design.`, `bind-text="${value}"`);
          text = `{${read.js}}`;
          code = '';
        }
      } else if (value.includes('{{')) this.note('interpolation-in-attribute', 'only a text is converted; the attribute is left as it is.', written);
      if (code === undefined) continue;
      out += this.src.slice(done, attribute.at) + code;
      done = attribute.end;
    }
    out += this.src.slice(done, end);
    for (const braces of this.pieces[index].unread ?? []) this.note('directive-in-braces', 'what stands in the braces or quotes of a tag is left as it is.', braces);
    return text === undefined ? [out, index + 1] : [`${out}${text}${this.written(partner!)}`, partner! + 1];
  }

  /** Reactive `{{ expr }}` text → eager `{expr}`. `{{@name}}` reads a context; in JS it is the plain variable. */
  private text(index: number): string {
    const text = this.written(index);
    let out = '';
    let done = 0;
    for (let from = text.indexOf('{{'); from >= 0; from = text.indexOf('{{', done)) {
      const end = text.indexOf('}}', from + 2);
      // A `}}` in a string of it is not its end. What reads the template may well take it for one, so all of it stays.
      const past = /["'`{]/.test(text.slice(from + 2, end)) ? closingOf(text, from + 2) : -1;
      if (past >= 0 && past !== end && asJavaScript(text.slice(from + 2, past))) {
        this.note('interpolation-not-read', 'a "}}" stands in a string or in braces of it; it is left as it is.', text.slice(from, past + 2));
        out += text.slice(done, past + 2);
        done = past + 2;
        continue;
      }
      // Another `{{` before the end begins anew.
      const start = Math.max(from, text.lastIndexOf('{{', end - 2));
      if (end < 0 || start > from + 1) {
        this.note('interpolation-not-read', 'the braces have no end; they are left as they are.', text.slice(from, end < 0 ? from + 80 : start));
        out += text.slice(done, end < 0 ? text.length : start);
        done = end < 0 ? text.length : start;
        continue;
      }
      const [whole, value] = [text.slice(from, end + 2), text.slice(from + 2, end)];
      let read = asJavaScript(value);
      if (!read) this.note('no-javascript-name', `"${value.trim()}" is nothing that JavaScript reads; it is left as it is.`, whole);
      else if (this.inCode.has(this.pieces[index].at + from)) {
        // There, `{x}` would be an object, and in a string it would be another text.
        this.note('interpolation-in-code', 'it stands in the braces of JavaScript; it is left as it is.', whole);
        read = null;
      }
      out += text.slice(done, from) + (read ? `{${read.js}}` : whole);
      done = end + 2;
    }
    return out + text.slice(done);
  }
}

/**
 * `<template is="resource" from="E">BODY</template>` → `<Suspense>{use(E)}BODY</Suspense>` (and the
 * self-closing form → `<Suspense>{use(E)}</Suspense>`). The vdom spelling of the resource directive:
 * `use()` is React's read-a-resource-and-suspend primitive, wrapped by a `<Suspense>` boundary, so the
 * suspend-on-read is RE-INTRODUCED on the way up (not lossy upward — only `lowerResource` is). The
 * directive's named `loading`/`error` slots inside BODY map to the Loader's `pending`/`error` fallback
 * surfaces and its default children to `success`; that resolution is the Resource Loader block's
 * (cross-referenced, not duplicated) — this structural pass only restores the vdom shell and carries
 * BODY through, its slot templates included.
 */
const liftResource = (js: string, lifted: string): string => `<Suspense>{use(${js})}${lifted}</Suspense>`;

/**
 * Lift the declarative-static dialect back into vdom JSX.
 */
export function lift(declarative: string): ConversionResult {
  const reading = new Lift(declarative.trim());
  const code = reading.all();
  return { code, lossy: reading.diagnostics.length > 0, diagnostics: reading.diagnostics };
}

export default { lower, lift };
