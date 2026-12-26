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
 *  - Pattern-based (no full JS/JSX parser), like `jsxToHtml`. Targets the canonical shapes above.
 *  - `.map` / `&&` bodies are single elements (possibly nested); comma/await/complex expressions
 *    in the iterable or condition are out of scope.
 *  - Interpolation is converted in TEXT position (`>{x}<`); attribute expressions (`class={x}`)
 *    are out of scope (kept verbatim).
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
// lower: vdom JSX → declarative-static
// ─────────────────────────────────────────────────────────────────────────────

/** `onEVENT={namedFn}` → `on:EVENT="namedFn($event)"`; inline closures are lossy (dropped). */
function lowerEvents(src: string, diags: Diagnostic[]): string {
  return src.replace(
    /\son([a-zA-Z]+)=\{\s*([^{}]+?)\s*\}/g,
    (whole, evt: string, handler: string) => {
      const named = handler.trim();
      if (/^[\w$.]+$/.test(named)) {
        return ` on:${evt.toLowerCase()}="${named}($event)"`;
      }
      // inline closure / expression — no string-behavior form, cannot reverse
      diags.push({
        rule: 'inline-closure-handler',
        message: `on${evt}={…} is an inline handler with no declarative string form; dropped.`,
        fragment: whole.trim(),
      });
      return '';
    }
  );
}

/** Lower a single `{EXPR.map(A => BODY)}` occurrence to a for-each template. */
function lowerMaps(src: string): string {
  const re = /\{\s*([\w.$]+)\.map\(\s*\(?\s*([\w$]+)\s*\)?\s*=>\s*([\s\S]*?)\s*\)\s*\}/g;
  return src.replace(re, (_whole, items: string, alias: string, rawBody: string) => {
    let body = unwrapParens(rawBody);
    // Pull an optional `key={alias.K}` off the body's root element → key="K".
    let keyAttr = '';
    body = body.replace(
      new RegExp(`\\s+key=\\{\\s*${alias}\\.([\\w$]+)\\s*\\}`),
      (_m, k: string) => {
        keyAttr = ` key="${k}"`;
        return '';
      }
    );
    const open = `<template is="for-each" items="${items}" item="${alias}"${keyAttr}>`;
    return `${open}${lowerMaps(body)}</template>`;
  });
}

/**
 * In JavaScript a `-` is never part of a name, in a path it is: `n-1` becomes `n - 1`, so that nobody reads it as a path.
 * The `-` of a number such as `1e-3` stays, and so does a text with `--`, which `lift` then refuses.
 */
const lowerExpression = (expr: string): string =>
  /^!?\s*[\w$-]+(?:\.[\w$-]+)*$/.test(expr.trim()) && !expr.includes('--')
    ? expr.replace(/(?<![\w$.])\d[\d.]*e-\d+|-/gi, (part) => (part === '-' ? ' - ' : part)).trim()
    : expr.trim();

/** Lower `{COND && BODY}` and `{COND ? BODY : null}` to an if template. */
function lowerConditionals(src: string): string {
  // logical-and form
  src = src.replace(
    /\{\s*([^{}?]+?)\s*&&\s*(<[\s\S]*?>(?:[\s\S]*?<\/[\w-]+>)?|<[\w-][^<>]*\/>)\s*\}/g,
    // In `a || b && <x/>` the `&&` belongs to `b` alone, and no template says that.
    (whole, cond: string, body: string) =>
      (bindsLess(cond) ? whole : `<template is="if" condition="${lowerExpression(cond)}">${body.trim()}</template>`)
  );
  // ternary-with-null-else form
  src = src.replace(
    /\{\s*([^{}?]+?)\s*\?\s*([\s\S]*?)\s*:\s*null\s*\}/g,
    (_w, cond: string, body: string) =>
      `<template is="if" condition="${lowerExpression(cond)}">${unwrapParens(body)}</template>`
  );
  return src;
}

/** Eager text interpolation `>{expr}<` → reactive `{{ expr }}` (the lossy boundary). */
function lowerInterpolation(src: string, diags: Diagnostic[]): string {
  return src.replace(/(?<![={])\{\s*([^{}]+?)\s*\}(?!\})/g, (_w, expr: string) => {
    diags.push({
      rule: 'eager-vs-reactive-interpolation',
      message: `eager {${expr.trim()}} lowered to reactive {{ ${expr.trim()} }}; evaluation semantics change — round-trip not guaranteed.`,
      fragment: `{${expr.trim()}}`,
    });
    return `{{ ${lowerExpression(expr)} }}`;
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
  return src.replace(
    /<Suspense>\s*\{\s*use\(\s*([^()]+?)\s*\)\s*\}([\s\S]*?)<\/Suspense>/g,
    (_w, from: string, body: string) => {
      const ref = from.trim();
      diags.push({
        rule: 'resource-suspends-on-read',
        message: `use(${ref}) suspends on read (throws to <Suspense> via the scheduler); the declarative <template is="resource"> resolves through the Resource Loader's explicit pending/success/error states instead — the suspend-on-read semantics have no declarative equivalent and are dropped.`,
        fragment: `use(${ref})`,
      });
      return `<template is="resource" from="${ref}">${body}</template>`;
    }
  );
}

/**
 * Lower vdom JSX into the declarative-static dialect.
 */
export function lower(vdom: string): ConversionResult {
  const diagnostics: Diagnostic[] = [];
  let s = vdom.trim();
  s = lowerEvents(s, diagnostics);
  s = lowerMaps(s);
  s = lowerConditionals(s);
  // before lowerInterpolation, so the `{use(E)}` read is consumed here and not seen as a bare {expr}.
  s = lowerResource(s, diagnostics);
  s = lowerInterpolation(s, diagnostics);
  return { code: s, lossy: diagnostics.length > 0, diagnostics };
}

// ─────────────────────────────────────────────────────────────────────────────
// lift: declarative-static → vdom JSX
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
const trimmed = (text: string): string => text.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '');

/** Puts a text aside that stays as it is, and gives what stands for it meanwhile: a number after `mark`, with a mark of its own at the end. */
type Keep = ((text: string) => string) & { readonly mark: string };

/**
 * Finds the tags with this name, opening and closing, as group 1. It also steps over every other opening tag as a whole,
 * without a group, so that a tag in the text of an attribute counts for nothing.
 * @internal Exported for direct tests of the regex construction boundary.
 */
export const tagsNamed = (name: string): RegExp => {
  const written = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Only a template may have a `<` outside of quotes, so that a broken one is seen and named.
  const other = name === 'template' ? `[^>"']` : `[^<>"']`;
  return new RegExp(`(<${written}(?=[\\s/>])(?:"[^"]*"|'[^']*'|${other})*>|</${written}\\s*>)|<[A-Za-z](?:"[^"]*"|'[^']*'|[^<>"'])*>`, 'g');
};

/** An element that never has an end tag. */
const VOID = /^(?:area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i;

/** Whether a body is one element, with nothing beside it. What it can't tell counts as more. */
function isOneElement(body: string): boolean {
  const name = /^<([A-Za-z][\w.:-]*)/.exec(body)?.[1];
  if (!name) return false;
  const tags = tagsNamed(name);
  let open = 0;
  for (let tag = tags.exec(body); tag; tag = tags.exec(body)) {
    if (!tag[1]) continue;
    if (tag[0].startsWith('</')) open--;
    else if (!tag[0].endsWith('/>') && !VOID.test(name)) open++;
    if (open <= 0) return tags.lastIndex === body.length;
  }
  return false;
}

/** A body that has been lifted, as one value in JavaScript: one element is that, and anything else needs a fragment around it. */
const asValue = (body: string, lifted: string): string =>
  (isOneElement(body.trim()) && !lifted.trim().startsWith('{') ? lifted.trim() : `<>${lifted.trim()}</>`);

/** Whether a text needs brackets before `&&`: it has an operator that binds less, outside of quotes and brackets. */
function bindsLess(text: string): boolean {
  let rest = text.replace(/'(?:[^'\\]|\\[\s\S])*'|"(?:[^"\\]|\\[\s\S])*"|`(?:[^`\\]|\\[\s\S])*`/g, ' ');
  for (let round = 0, before = ''; round < 20 && rest !== before; round++) {
    before = rest;
    rest = rest.replace(/\([^()[\]{}]*\)|\[[^()[\]{}]*\]|\{[^()[\]{}]*\}/g, ' ');
  }
  return /\|\||\?(?!\.\D)|,|(?<![=!<>])=(?!=)/.test(rest);
}

/** The steps after the first, as JavaScript reads them; `later` is the dot from the second step on. */
const jsSteps = (steps: string[], later: '.' | '?.'): string =>
  steps.map((step, at) => {
    const dot = at ? later : '.';
    return NAME.test(step) ? `${dot}${step}` : `${dot === '.' ? '' : dot}[${JSON.stringify(step)}]`;
  }).join('');

/**
 * A path as JavaScript reads it: `@state.title` → `state.title`, `user.first-name` → `user["first-name"]`.
 * Any other text comes back as it is. `null` means that JavaScript can't read it: a path that starts with no
 * JavaScript name or with a word that JavaScript keeps for itself, or an `@` before something that is no path.
 */
function jsPath(text: string): string | null {
  if (!OLDER_PATH.test(text)) return text.startsWith('@') ? null : text;
  const [name, ...steps] = text.replace(/^@/, '').split('.');
  return NAME.test(name) && (!RESERVED.has(name) || VALUES.has(name) || WITH_STEP.test(text)) ? name + jsSteps(steps, '.') : null;
}

/** A numeric value stands for itself, including a unary sign before decimal or radix notation. */
const jsValue = (text: string): string | null =>
  (/^[+-]?(?:\d|\.\d)/.test(text) && !Number.isNaN(Number(text.replace(/^[+-]/, ''))) ? text : jsPath(text));

/**
 * The names that a text reads from the page: the first step of a path, else every variable that JavaScript sees in it.
 * `escaped` says that one may be written with a backslash, so that it doesn't show which.
 */
function pageNames(text: string): { names: string[]; escaped: boolean } {
  const path = trimmed(text);
  if (OLDER_PATH.test(path)) return { names: path.startsWith('@') ? [] : [path.split('.')[0]], escaped: false };
  // Not what stands in quotes. Where a template literal, a regular expression or a comment may begin outside of them, or a
  // quote is left over, a quote need not begin a text; every word counts then.
  const unquoted = text.replace(/'(?:[^'\\]|\\[\s\S])*'|"(?:[^"\\]|\\[\s\S])*"/g, ' ');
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
const hidesPageValue = (body: string, alias: string): string | undefined => {
  // Looked ahead only, so that a text such as `Valid from="` can't take the next attribute along.
  const attributes = [...body.matchAll(/\s(?=condition="[\t\n\f\r ]*!?([^"]+)"|(?:bind-text|items|from|on:[\w-]+)="([^"]+)")/g)]
    .map(([, condition, value]) => condition ?? value.replace(/\sas\s+[\w-]+\s*$/, ''));
  const texts = [...interpolations(body), ...attributes].map(pageNames);
  if (texts.some(({ names }) => names.includes(alias))) return `the body reads the page's "${alias}", which the loop's own "${alias}" would hide`;
  if (texts.some(({ escaped }) => escaped)) return `the body has a name with a backslash in it, which could be the loop's own "${alias}"`;
  return undefined;
};

/** A template in the source: its opening tag, where it stands, and where its body and all of it end. Without an end tag, `end` is missing. */
interface Template { open: string; depth: number; at: number; from: number; end?: number; after: number }

/** All templates in the source, in the order of their opening tags, each with the end tag that belongs to it. */
function templatesIn(src: string): Template[] {
  const tags = tagsNamed('template');
  const all: Template[] = [];
  const open: Template[] = [];
  for (let tag = tags.exec(src); tag; tag = tags.exec(src)) {
    if (!tag[1]) continue;
    if (tag[0].startsWith('</')) {
      const template = open.pop();
      if (template) Object.assign(template, { end: tag.index, after: tags.lastIndex });
      continue;
    }
    const template: Template = { open: tag[0], depth: open.length, at: tag.index, from: tags.lastIndex, after: src.length };
    all.push(template);
    // `lower` and `lift` both know `<template … />`
    if (tag[0].endsWith('/>')) Object.assign(template, { end: template.from, after: template.from });
    else open.push(template);
  }
  return all;
}

/**
 * Lifts the templates that are a directive (a loop, an if, a resource) with what is in them, however they are nested.
 * One that can't be lifted goes to `keep` as a whole. Of any other template only the inside is lifted.
 */
function liftTemplates(src: string, diags: Diagnostic[], keep: Keep): string {
  const templates = templatesIn(src);
  let next = 0;
  const between = (from: number, to: number): string => {
    let out = '';
    let done = from;
    while (next < templates.length && templates[next].at < to) {
      const template = templates[next++];
      if (template.at < done) continue; // in one that stays as it is
      const written = liftTemplate(template, src, () => between(template.from, template.end!), diags, keep);
      if (written === null) continue;
      out += src.slice(done, template.at) + written;
      done = template.after;
    }
    return out + src.slice(done, to);
  };
  return between(0, src.length);
}

/** A template in this many others stays as it is: each level takes room on the stack. */
const DEEPEST = 500;

/** The resource spelling that emits the page's `use` and `Suspense` names. */
const RESOURCE = /^<template\s+is="resource"\s+from="([^"]+)"\s*\/?>$/;

/** What stands for one template; `null` if it is no directive that this converter knows. `lifted` gives its lifted body. */
function liftTemplate({ open, depth, at, from, end, after }: Template, src: string, lifted: () => string, diags: Diagnostic[], keep: Keep): string | null {
  const whole = src.slice(at, after);
  if (depth >= DEEPEST && /\s(?:type|is)\s*=/.test(open)) {
    diags.push({ rule: 'nested-too-deep', message: `it stands in ${depth} other templates; it is left as it is.`, fragment: open });
    return keep(whole);
  }
  if (/\s(?:type|is)\s*=\s*(["']?)for-each\1(?=[\s/>])/.test(open)) {
    const parts = /^<template\s+(type|is)="for-each"\s+items="([^"]*)"(?:\s+item="([^"]*)")?(?:\s+key="([^"]*)")?\s*>$/.exec(open);
    if (end !== undefined && parts) return liftLoop(parts, src.slice(from, end), whole, lifted, diags, keep);
    const message = end !== undefined ? 'its attributes are not written as this converter reads them' : 'it has no end tag';
    diags.push({ rule: 'loop-not-read', message: `${message}; the for-each is left as it is.`, fragment: open });
    return keep(whole);
  }
  if (end === undefined) return null;
  const leave = (text: string, name: string) => {
    diags.push({ rule: 'no-javascript-name', message: `"${text}" is nothing that JavaScript reads; the ${name} is left as it is.`, fragment: open });
    return keep(whole);
  };
  const condition = /^<template\s+is="if"\s+condition="([^"]+)"\s*>$/.exec(open)?.[1];
  if (condition !== undefined) return liftConditional(condition, src.slice(from, end), lifted, (text) => leave(text, 'if'));
  const source = RESOURCE.exec(open)?.[1];
  if (source !== undefined) return liftResource(source, lifted, (text) => leave(text, 'resource'));
  return null;
}

/**
 * `<template type="for-each" items="E as A" [key="K"]>BODY</template>` → `{E.map(A => BODY)}`; without `as A` the
 * name is `item`. The older `is="for-each" items="E" item="A"` spelling, which `lower` still writes, lifts too.
 * A loop written `type` that the directive refuses, or that JavaScript would read in another way, goes to `keep`.
 */
function liftLoop([open, form, items, itemAlias, keyText]: RegExpExecArray, body: string, whole: string, lifted: () => string, diags: Diagnostic[], keep: Keep): string {
  const typed = form === 'type';
  const [, source, asAlias] = /^([\s\S]*?)(?:[\t\n\f\r ]+as[\t\n\f\r ]+([\s\S]*))?$/.exec(trimmed(items))!;
  const key = trimmed(keyText ?? '');
  const alias = asAlias ?? itemAlias ?? (typed ? 'item' : undefined);
  const leave = (rule: string, message: string) => {
    diags.push({ rule, message: `${message}; the for-each is left as it is.`, fragment: open });
    return keep(whole);
  };
  if (!alias) return leave('loop-without-name', 'the older spelling gives no name for the row');
  // The directive refuses what is not one path, so JSX that works would hide the mistake.
  const path = typed ? ONE_PATH : OLDER_PATH;
  const list = jsPath(source);
  const wrong = !path.test(source) || list === null ? source
    : !NAME.test(alias) || RESERVED.has(alias) || typed && !STEP.test(alias) ? alias
    : key && !path.test(key) ? key : undefined;
  if (wrong !== undefined) return leave('loop-not-one-path', `"${wrong}" is not one path, or not a name that JavaScript takes`);
  // Both loop spellings must leave the names that resource lifting itself reads in scope.
  if ((alias === 'use' || alias === 'Suspense') && templatesIn(body).some(({ open, end }) => end !== undefined && RESOURCE.test(open))) {
    return leave('loop-name-hides-page-value', `the resource reads the page's "${alias}", which the loop's own "${alias}" would hide`);
  }
  // With `type`, `{{A}}` is the page's value and `{{@A}}` the row's. JavaScript has one variable for both.
  const hidden = typed ? hidesPageValue(body, alias) : undefined;
  if (hidden) return leave('loop-name-hides-page-value', hidden);
  if (key && !(/^\s*<(?!template[\s/>])[\w-]+/.test(body) && isOneElement(body.trim()))) {
    return leave('key-without-element', 'the key has no element to stand on, because the body is not one element');
  }
  let inner = lifted().trim();
  if (key) {
    // Keys are item-relative paths, optionally prefixed by the alias (with or without @). A row may lack a part of one.
    const path = key.replace(/^@/, '');
    const relativePath = path.startsWith(`${alias}.`) ? path.slice(alias.length + 1) : path;
    const expression = alias + jsSteps(relativePath.split('.'), '?.');
    inner = inner.replace(/^(\s*<[\w-]+)/, (root) => `${root} key={${expression}}`);
  }
  return `{${list}.map(${alias} => ${asValue(body, inner)})}`;
}

/** `<template is="if" condition="C">BODY</template>` → `{C && BODY}`. */
function liftConditional(condition: string, body: string, lifted: () => string, leave: (text: string) => string): string {
  const [, not, text] = /^(!?)[\t\n\f\r ]*([\s\S]*)$/.exec(trimmed(condition))!;
  const js = jsValue(text);
  if (!js) return leave(text);
  return `{${bindsLess(js) ? `(${not}${js})` : `${not}${js}`} && ${asValue(body, lifted())}}`;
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
function liftResource(from: string, lifted: () => string, leave: (text: string) => string): string {
  const js = jsValue(trimmed(from));
  return js ? `<Suspense>{use(${js})}${lifted()}</Suspense>` : leave(trimmed(from));
}

/** `on:EVENT="fn($event)"` → `onEVENT={fn}` (named handlers). */
function liftEvents(src: string): string {
  return src.replace(
    /\son:([a-zA-Z]+)="([\w$.]+)\(\$event\)"/g,
    (_w, evt: string, fn: string) => ` on${evt.toLowerCase()}={${fn}}`
  );
}

/** Reactive `{{ expr }}` text → eager `{expr}`. `{{@name}}` reads a context; in JS it is the plain variable. */
function liftInterpolation(src: string, diags: Diagnostic[]): string {
  return src.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (whole, expr: string) => {
    const js = jsValue(expr.trim());
    if (js !== null) return `{${js}}`;
    diags.push({ rule: 'no-javascript-name', message: `"${expr}" is nothing that JavaScript reads; it is left as it is.`, fragment: whole });
    return whole;
  });
}

/**
 * The `bind-text="x"` attribute form (reactive, row 10) is a SECOND declarative spelling of a
 * reactive value. Lifting it to vdom collapses it onto eager `{x}` — and lowering back yields
 * `{{ x }}` text, never `bind-text`, so the round-trip is broken BY DESIGN. Flagged lossy.
 */
function liftBindText(src: string, diags: Diagnostic[], keep: Keep): string {
  return src.replace(
    /<([\w-]+)([^>]*?)\sbind-text="([^"]+)"([^>]*?)>\s*<\/\1>/g,
    (_w, tag: string, pre: string, expr: string, post: string) => {
      diags.push({
        rule: 'bind-text-collapses-to-eager',
        message: `bind-text="${expr}" (reactive attribute) lifted to eager {${expr}}; lowering back yields {{ ${expr} }} text, not bind-text — round-trip broken by design.`,
        fragment: `bind-text="${expr}"`,
      });
      // `liftInterpolation` writes it as JavaScript. It can't read braces, so a value with some is written here.
      const js = /[{}]/.test(expr) ? jsValue(expr.trim()) : null;
      return `<${tag}${pre}${post}>${js === null ? `{{${expr}}}` : keep(`{${js}}`)}</${tag}>`;
    }
  );
}

/**
 * Lift the declarative-static dialect back into vdom JSX.
 */
export function lift(declarative: string): ConversionResult {
  const diagnostics: Diagnostic[] = [];
  let s = declarative.trim();
  // What stays as it is waits here, so that no later step changes what is in it.
  const kept: string[] = [];
  let code = 0xe000; // for private use, so hardly ever there
  while (s.includes(String.fromCharCode(code))) code++;
  const [mark, end] = [String.fromCharCode(code), String.fromCharCode(code + 1)];
  const keep: Keep = Object.assign((text: string) => `${mark}${kept.push(text) - 1}${end}`, { mark });
  s = liftTemplates(s, diagnostics, keep);
  s = liftBindText(s, diagnostics, keep);
  s = liftEvents(s);
  s = liftInterpolation(s, diagnostics);
  // The last one first: it can hold an earlier one.
  for (let at = kept.length - 1; at >= 0; at--) s = s.replace(`${mark}${at}${end}`, () => kept[at]);
  return { code: s, lossy: diagnostics.length > 0, diagnostics };
}

export default { lower, lift };
