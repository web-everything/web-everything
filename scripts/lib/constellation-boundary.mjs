/**
 * @file constellation-boundary.mjs — imports that cross the planned homes of this repository's files (#5482).
 *
 * we:config/constellation-ownership.json gives every file one home. This module counts the imports from a file of one
 * home into a file of another, per pair of homes, and refuses new ones in the blocked pairs.
 *
 * we:config/constellation-boundary-allowlist.json names the blocked pairs, each with exactly the imports that exist today. The list
 * can only shrink: a new import fails, a listed import that is gone fails, and an entry that is not in the list on main fails too,
 * so an import and its entry cannot arrive in the same change. All other pairs are counted and never block. Imports in test code
 * are counted apart and never block. Test code that other code imports, through any number of steps, counts as other code. For that
 * question alone a second reader counts as well. It goes by text patterns, so it also takes a path in a comment or a text and in
 * `import('…/a.mjs' + x)`. An import whose file neither reader can name is not known: a home that starts a blocked pair may hold no
 * computed one, but one in another home leaves the test code counted as test code, such as `import(`…/${name}.test.mjs`)`,
 * `import(`./a.mjs${x}`)`, `import('./' + 'a.mjs')`, `import('…/a.mjs'.trim())`, or a text with a computed path, `eval("import('./'
 * + x)")`.
 *
 * TypeScript's parser reads every JS and TS file. Seen: relative imports (static, re-export, `import a = require('…')`, types, and
 * calls of `import`, `require` and the `mock` family of vitest, also with `new`, and with a sign such as `$` or `#` before the
 * name, as in `$require` and `this.#require`), whatever brackets, types, `await` or `0, ` stand around the function, its object or
 * its name in quotes. No other kind of node loads a file: a tagged template hands a list to `require`, which refuses it. `require`
 * finds what Node finds: also `.json`, `.node` and folders. If the `main` of a package.json is absolute or leaves the repository,
 * what it names depends on where the repository stands. Then the index file of its folder always counts, and also the file that
 * `main` names here, if it is in the repository. Beside such a `main` an `index.mjs` or `index.ts` does not count: Node never loads
 * them as the index of a folder. What only looks like an import, in a comment or text, does not count, except for the question
 * whether test code is used. A type in a JSDoc comment counts where TypeScript attaches the comment to code.
 *
 * Every fixed text that can be the value of the argument counts, through `||`, `??`, `&&`, `? :`, a comma, brackets, types and
 * `await`. Any other value, also a joined or assigned text or a template with a computed part, cannot be followed; only for the
 * `mock` family an object, a function or an `import(…)` is no path. If only the query or fragment is computed, as in
 * `import(`./a.mjs?v=${n}`)`, the file before it counts too. The same goes for code in a text that is run by `eval`, `Function`,
 * `setTimeout` or `setInterval`, and for a file with an error for the parser; what it still finds there counts. In a home that
 * starts a blocked pair all of these are refused, outside test code; elsewhere they are counted.
 *
 * Not seen:
 *   - package names, path aliases, and a route through a third home; also a package name that climbs out: `require('x/../../a.js')`;
 *   - a path in the source that is absolute, or that leaves the repository and comes back by the name of its folder;
 *   - a path with other capitals than the file has, which loads only on a disk that does not tell them apart;
 *   - what Node reads if a package.json holds `main` twice or with an escape in the key: here `JSON.parse` decides, and Node has a
 *     reader of its own;
 *   - what an address changes in the path of an `import`: `%2e` and other escapes, and a backslash for a slash;
 *   - `/// <reference path>`, `@jsxImportSource`, `@vitest-environment`, `declare module '…'`, and a path that is given to any other
 *     function, such as `require.resolve('…')`, `import.meta.glob('…')`, `new URL('…', import.meta.url)` or `new Worker('…')`;
 *   - `createRequire(…)('…')`, and any of these functions under another name, computed or handed on: `const load = require`,
 *     `require.call(null, '…')`, `['…'].map(require)`, `(require || other)('…')`, `(load = require)('…')`, `module['req' +
 *     'uire']('…')`;
 *   - code in a text that is run in another way, for example by `node:vm`, by another program, as in `node -e`, by a script in an
 *     HTML text, by a timer that gets the text in a variable or from a call, by `(() => {}).constructor('…')`, or by `eval` or
 *     `Function` under another name, computed or handed on: `eval.call(null, '…')`, `Reflect.construct(Function, ['…'])`,
 *     `['…'].map(eval)`, `(eval || other)('…')`, `top.eval('…')`;
 *   - a text for `setTimeout` or `setInterval` if the file has a function of its own with that name anywhere: declared, imported,
 *     or a parameter; but a call that holds the word `import` or `require`, or a text that would load a file, is refused all the
 *     same. `declare`, a type and a global object, as in `const { setTimeout } = globalThis`, give none, but a global object under
 *     another name is not recognised. The other way round, `eval` of an own object named `self`, `window` or `global`, and an own
 *     function named `Function`, count as the real ones;
 *   - in a CommonJS file, what follows `<!--`, which is a comment there and two signs for the parser. A variable named `await`
 *     is read as one only if the file has an error as a module and none as a script;
 *   - a route through a linked folder, or through a link that is no JS or TS file;
 *   - any other kind of file, such as the `.njk` and `.json` files that hold most definitions.
 *
 * Only regular files of at most MAX_BYTES are read. A listed file in a linked folder fails the check by name. So does a JS or TS
 * file, or one of the two configuration files, that is something else, a file with an import path of more than MAX_PATH characters,
 * also in a comment or text, which is not followed, a file that is nested too deeply for the parser, and a file that is written in
 * place while it is read. That is seen by its size and its time of writing, so not if the size stays and the clock has not moved
 * on, or if the time is set back. So does a file of which fewer or more bytes are read than its size says. A file that is replaced
 * or deleted after it is opened, before its path is looked at again, fails the check too: run it again. One that is replaced by
 * renaming later is read whole in its old text, as if the check had run a moment earlier. A program that swaps a folder for a link
 * and back in a simple loop during the check gets a file outside read at times; nothing of it is repeated. A byte-order mark at
 * the start of a package.json or of code is skipped, as in Node; the readers of the two configuration files do not skip it, so
 * there it fails the check, as does any file in UTF-16 with a byte-order mark. Without a mark it is read as UTF-8: a JS or TS
 * file in UTF-16 then mostly counts as one with an error for the parser, but its bytes can also be other code that the parser
 * takes, and nothing tells that. Messages never repeat what a malformed file holds.
 */
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync } from 'node:fs';
import { join, posix } from 'node:path';
import ts from 'typescript';
import { pinnedMergeBase } from '../readiness/test-selection.mjs';
import { classify } from './constellation-ownership.mjs';
import { readGit } from './proc-read.mjs';
import { isGraphSourceFile, resolveSpecifier } from './related-test-selection.mjs';

export const OWNERSHIP_PATH = 'config/constellation-ownership.json';
export const ALLOWLIST_PATH = 'config/constellation-boundary-allowlist.json';

const SEPARATOR = ' -> ';
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// A path from the folder of the repository that leads out of it.
const OUTSIDE = /^\.\.(?:\/|$)/;

// The longest path that is followed. No file has a longer one, and joining it takes ever more time per character.
const MAX_PATH = 4096;

/** Gives `path` back, or fails if it is too long to follow. */
function followed(path) {
  if (path.length > MAX_PATH) throw new Error(`has a path of more than ${MAX_PATH} characters, which is not followed`);
  return path;
}

/**
 * Gives a function: the files that `require(path)` in `from` can give in Node: the file, the file with an ending, or the folder.
 * It is one file, or none, or two if a `main` depends on where the repository stands. For a folder also its `manifest`, there or not.
 * The answer for a folder is kept, so its package.json is read once, however often and in whatever way it is named.
 * `roots`: the folder of the repository, in each way that an absolute `main` can name it.
 */
function requireResolver(fileSet, readText, roots) {
  const find = (paths) => paths.find((file) => fileSet.has(file));
  const asFile = (file) => find([file, `${file}.js`, `${file}.json`, `${file}.node`]);
  const index = (folder) => find(['index.js', 'index.json', 'index.node'].map((name) => posix.join(folder, name)));
  const folders = new Map();
  const asFolder = (folder) => {
    const manifest = posix.join(folder, 'package.json');
    if (folders.has(manifest)) return folders.get(manifest);
    const main = fileSet.has(manifest) && at(manifest, () => {
      const text = readText(manifest);
      // Node accepts one UTF-8 BOM at the start of a package manifest. Other JSON readers keep their own policy.
      const value = parseJson(text?.charCodeAt(0) === 0xFEFF ? text.slice(1) : text)?.main;
      return typeof value === 'string' && followed(value);
    });
    // As Node does: an absolute path starts at the root of the disk, and "lib/" finds lib.js before the folder.
    const target = main && roots.map((root) => posix.relative(root, posix.resolve(root, folder, main)) || '.').find((path) => !OUTSIDE.test(path));
    const file = target && (asFile(target) ?? index(target));
    const depends = main && (posix.isAbsolute(main) || OUTSIDE.test(posix.join(folder, main)));
    folders.set(manifest, { files: [file, (!file || depends) && index(folder)].filter(Boolean), manifest });
    return folders.get(manifest);
  };
  return (from, path) => {
    const base = posix.join(posix.dirname(from), path);
    // A path that ends in a slash, "." or ".." is always a folder.
    const file = !/(?:^|\/)\.{0,2}$/.test(path) && asFile(base);
    return file ? { files: [file] } : asFolder(base);
  };
}

const { SyntaxKind: KIND } = ts;
// The words with which code can load a file.
const LOADS = /import|require|mock/i;
// The names of a call that imports. `$`, `#` or a letter outside ASCII can stand before them, as in `$require` and `this.#require`.
const CALL = /(?:^|[$#\x80-\uffff])(importActual|importMock|import|require|mock|doMock|unmock|doUnmock)$/;
// The value of a choice is either side; that of "&&" the right side, because an empty left side names no file.
const EITHER = new Set([KIND.BarBarToken, KIND.QuestionQuestionToken]);

const signOf = (node) => (ts.isBinaryExpression(node) ? node.operatorToken.kind : undefined);

// Everything that can stand around an expression without another value: `(a)`, `a as T`, `a satisfies T`, `a!`, `<T>a`, `a<T>`, `await a`.
const WRAPPERS = new Set([
  KIND.ParenthesizedExpression, KIND.AsExpression, KIND.SatisfiesExpression, KIND.NonNullExpression, KIND.TypeAssertionExpression,
  KIND.ExpressionWithTypeArguments, KIND.AwaitExpression,
]);

/** `node` without what stands around it, also without `0, `. Every name, object and argument goes through here before it is looked at. */
function bare(node) {
  for (;;) {
    if (WRAPPERS.has(node.kind)) node = node.expression;
    else if (signOf(node) === KIND.CommaToken) node = node.right;
    else return node;
  }
}

// What runs a text as code. A timer does so only if it gets a text.
const RUNNERS = new Set([KIND.CallExpression, KIND.NewExpression, KIND.TaggedTemplateExpression]);
const RUNS = new Set(['eval', 'Function']);
const TIMERS = new Set(['setTimeout', 'setInterval']);
const GLOBALS = new Set(['globalThis', 'global', 'window', 'self']);

/** The function that is called, also with `new`: `(0, module.require as any)('…')` calls `module.require`. */
const calledFunction = (call) => bare(call.expression ?? call.tag);

/** The last name in `node`: `require` for `module.require` and `module['require']`. */
function nameOf(node) {
  // Also `import.defer('…')`.
  if (node.kind === KIND.ImportKeyword || (ts.isMetaProperty(node) && node.keywordToken === KIND.ImportKeyword)) return 'import';
  if (ts.isElementAccessExpression(node)) { const name = bare(node.argumentExpression); return ts.isStringLiteralLike(name) ? name.text : ''; }
  return (ts.isPropertyAccessExpression(node) ? node.name : node).text;
}

const calledName = (call) => nameOf(calledFunction(call));

/** The expressions that can be the value of `argument`. A condition is no value. */
function* choicesOf(argument) {
  for (const left = [argument]; left.length;) {
    const node = bare(left.pop());
    const sign = signOf(node);
    if (ts.isConditionalExpression(node)) left.push(node.whenFalse, node.whenTrue);
    else if (EITHER.has(sign)) left.push(node.right, node.left);
    else if (sign === KIND.AmpersandAmpersandToken) left.push(node.right);
    else yield node;
  }
}

/** Whether `node` is a text, also a template or a text that is joined to something. */
function isText(node) {
  while (signOf(node) === KIND.PlusToken) {
    if (isText(bare(node.right))) return true;
    node = bare(node.left);
  }
  return ts.isStringLiteralLike(node) || ts.isTemplateExpression(node);
}

const isMember = (node) => ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node);
const isGlobal = (node) => GLOBALS.has(nameOf(bare(node)));

/** Whether `node` is a global object, or a timer of one. */
const ofGlobal = (node) => isGlobal(node) || (isMember(node) && TIMERS.has(nameOf(node)) && isGlobal(node.expression));

/**
 * The timers that the file has as functions of its own. What it only declares as a type or with `declare`, or takes from a global
 * object, is none.
 */
function ownTimers(source) {
  const own = new Set();
  for (const left = [source]; left.length;) {
    const node = left.pop();
    if (node.flags & ts.NodeFlags.Ambient) continue;
    ts.forEachChild(node, (child) => { left.push(child); });
    const named = [];
    if (ts.isVariableDeclaration(node) || ts.isFunctionDeclaration(node)) named.push(node);
    if ((ts.isImportClause(node) || ts.isImportEqualsDeclaration(node)) && !node.isTypeOnly) {
      named.push(node);
      for (const one of node.namedBindings?.elements ?? []) if (!one.isTypeOnly) named.push(one);
    }
    if (ts.isFunctionLike(node) && node.body) for (const one of node.parameters) named.push(one);
    while (named.length) {
      const { name, initializer } = named.pop();
      if (!name?.elements && !TIMERS.has(name?.text)) continue;
      if (initializer && [...choicesOf(initializer)].some(ofGlobal)) continue;
      if (name.elements) for (const one of name.elements) named.push(one);
      else own.add(name.text);
    }
  }
  return own;
}

/** Whether `node` runs a text as code: `eval(…)`, `new Function(…)`, `setTimeout('…')`; also as `globalThis.eval(…)`, not `page.eval(…)`. */
function runsText(node) {
  if (!RUNNERS.has(node.kind)) return false;
  const given = node.template ?? node.arguments?.[0];
  const called = calledFunction(node);
  const name = nameOf(called);
  if (!given || !(RUNS.has(name) || TIMERS.has(name))) return false;
  return (!isMember(called) || isGlobal(called.expression)) && (RUNS.has(name) || [...choicesOf(given)].some(isText));
}

/** The parts of a joined text or a template, in their order; or null. */
const partsOf = (node) => (signOf(node) === KIND.PlusToken ? [node.left, node.right]
  : ts.isTemplateExpression(node) ? [node.head, ...node.templateSpans.flatMap((span) => [span.expression, span.literal])] : null);
const isFixed = (node) => ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node);

/**
 * The texts in the call `node`: their fixed parts, with a `0` for each computed one. A text in a computed part counts by itself. What
 * runs a text of its own in there is left out: it has its own turn.
 */
function* textsOf(node) {
  for (const left = [...(node.arguments ?? [node.template])]; left.length;) {
    let code = '';
    for (const parts = [left.pop()]; parts.length;) {
      const part = bare(parts.pop());
      const inner = partsOf(part);
      if (inner) for (const one of inner.reverse()) parts.push(one);
      else if (isFixed(part)) code += part.text;
      else { code += '0'; if (!runsText(part)) ts.forEachChild(part, (child) => { left.push(child); }); }
    }
    yield code;
  }
}

/** Whether a text in the call `node` would load a file if it were run. */
const loadsFile = (node, from) => [...textsOf(node)].some((code) => LOADS.test(code) && [...pathsIn(code, from)].some((one) => !one.unreadable));

/** The expression that names what `node` imports, if it is an import, and the kind of call. */
function importOf(node) {
  if (ts.isCallExpression(node) || ts.isNewExpression(node)) { const call = CALL.exec(calledName(node))?.[1]; return call ? [node.arguments?.[0], call] : []; }
  if (ts.isExternalModuleReference(node)) return [node.expression, 'require'];
  if (ts.isImportTypeNode(node)) return [node.argument.literal ?? node.argument, 'import'];
  return ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isJSDocImportTag(node) ? [node.moduleSpecifier, 'import'] : [];
}

/** The path of a text of which only the query or fragment is computed: `./a.mjs?` for `./a.mjs?v=${n}` and for `'./a.mjs' + '?v=' + n`; or null. */
function pathBeforeQuery(argument) {
  let start = '';
  for (const left = [argument]; left.length;) {
    const node = bare(left.pop());
    if (signOf(node) === KIND.PlusToken) { left.push(node.right, node.left); continue; }
    const text = ts.isTemplateExpression(node) ? node.head.text : ts.isStringLiteralLike(node) ? node.text : '';
    start += text;
    if (!ts.isStringLiteralLike(node) || /[?#]/.test(text)) break;
  }
  return /^\.{1,2}\/[^?#]*[?#]/.exec(start)?.[0] ?? null;
}

/** Whether `node` is what a mock can get in the place of a path: a function, an object, or `import('…')`, which counts by itself. */
const isMocked = (node) => ts.isFunctionLike(node) || ts.isObjectLiteralExpression(node) || (ts.isCallExpression(node) && calledName(node) === 'import');

/**
 * The relative paths that `argument` can give, each with its expression; `path` is null for a part that is no fixed text.
 * If only the query or fragment is computed, the path before it is given too. `call`: the kind of call.
 */
function* valuesOf(argument, call) {
  for (const node of choicesOf(argument)) {
    if (ts.isStringLiteralLike(node)) { if (/^\.{1,2}(?:\/|$)/.test(node.text)) yield { node, path: node.text }; }
    // `import` turns an object into a text: `import({ toString: () => '…' })`. `require` refuses one, so none belongs there either.
    else if (call === 'import' || call === 'require' || !isMocked(node)) {
      const before = pathBeforeQuery(node);
      if (before) yield { node, path: before };
      yield { node, path: null };
    }
  }
}

/**
 * The relative paths that `text` imports, each with its place and line. `path` is null for one that is computed, for code that is run
 * from a text, and for an error in the text.
 */
function* pathsIn(text, from) {
  let source;
  const read = (asModule) => ts.createSourceFile(from, text, {
    languageVersion: ts.ScriptTarget.Latest, setExternalModuleIndicator: (file) => { file.externalModuleIndicator = asModule; },
  }, false);
  try {
    // Read as a module, "await" is the keyword everywhere. If that gives an error, it may be a script, where "await" can be a name.
    // If that gives one too, it is a module again. One at a time, because a large file takes much memory.
    for (const asModule of [true, undefined, true]) {
      source = undefined;
      source = read(asModule);
      if (!source.parseDiagnostics.length || !text.includes('await')) break;
    }
  } catch { throw new Error('is nested too deeply to read'); }
  // The parser knows all line ends, and lists them once per file.
  const where = (place) => ({ place, line: source.getLineAndCharacterOfPosition(place).line + 1 });
  if (source.parseDiagnostics.length) yield { path: null, ...where(source.parseDiagnostics[0].start), unreadable: true };
  const runs = [];
  for (const left = [source]; left.length;) {
    const node = left.pop();
    ts.forEachChild(node, (child) => { left.push(child); });
    for (const comment of node.jsDoc ?? []) left.push(comment);
    const [argument, call] = importOf(node);
    if (argument) for (const { node: value, path } of valuesOf(argument, call)) yield { path, ...where(value.getStart(source)), call };
    if (runsText(node)) runs.push(node);
  }
  const own = runs.length ? ownTimers(source) : null;
  // One word at a time: a list of all of them would hold an object for each word of a large file.
  const words = own?.size ? text.matchAll(/\b(?:import|require)\b/g) : [].values();
  let word = words.next().value;
  for (const node of runs.sort((a, b) => a.pos - b.pos)) {
    const here = where(node.getStart(source));
    while (word?.index < here.place) word = words.next().value;
    // A timer of the file's own, such as the one of node:timers/promises, runs no text; but one that is to load a file is no name.
    if (!own.has(calledFunction(node).text) || word?.index < node.end || loadsFile(node, from)) yield { path: null, ...here, code: true };
  }
}

// The reader by text patterns, from here to the end of pathsByPattern. It read the imports before the parser did, and is kept with
// the same answers for one question: does other code import a test file (testCodeInUse)? There its answer is added to the parser's. So
// an import that made test code count as used before the parser still does, in whatever way it is written. It also takes what only
// looks like an import; that can only take an exemption away. Nothing else uses it: it gives no import between homes and no computed
// one. Do not extend it. What should be seen as an import belongs in pathsIn.

// The words before an import. After a word with a bracket the path is an argument.
const WORD = /\b(?:from|(importActual|importMock|import|require|mock|doMock|unmock|doUnmock))/g;
// The complete path of a template in which only the query or fragment is computed. What follows does not matter.
const COMPUTED_QUERY = /`(\.{1,2}(?:\/(?:[^'"`?#$]|\$(?!\{))*)?)[?#](?:[^`$]|\$(?!\{))*\$\{/y;
// The query or fragment may hold the other two kinds of quote, and a template may hold line breaks.
const QUOTED = /(['"])(\.{1,2}(?:\/[^'"`\n?#]*(?:[?#](?:(?!\1)[^\n])*)?)?)\1/y;
const TEMPLATE = /(`)(\.{1,2}(?:\/[^'"`?#]*(?:[?#][^`]*)?)?)`/y;
// A type of plain names. After any other type the path counts, whatever follows.
const TYPE = /(?:as|satisfies)\s+[\w$.]+(?:\[\])*(?:\s*[|&]\s*[\w$.]+(?:\[\])*)*/y;
// What stands between the parts of a choice.
const CHOICE = /\|\||\?\?|&&|[?:]/y;
const BLANKS = /\s*/y;

/** Match `pattern` exactly at `place`. */
function matchAt(pattern, text, place) {
  pattern.lastIndex = place;
  // The engine gives up on a text without an end that fills a file.
  try { return pattern.exec(text); } catch { throw new Error('has a text that is too long to read as a path'); }
}

/**
 * Gives a function: from a place in `text` to the place after all blanks and comments there. Every answer is kept and the ends
 * of comments are listed once, so a text full of comments that never end does not take a new search to its end for each.
 */
function gapSkipper(text) {
  const places = (mark) => {
    let list;
    return (from) => {
      if (!list) {
        // Only the places: an object for each match in a large file can take more memory than there is.
        list = [];
        for (let place = text.indexOf(mark); place >= 0; place = text.indexOf(mark, place + mark.length)) list.push(place);
      }
      let [low, high] = [0, list.length];
      while (low < high) { const middle = (low + high) >> 1; if (list[middle] < from) low = middle + 1; else high = middle; }
      return list[low] ?? -Infinity;
    };
  };
  const [close, newline] = [places('*/'), places('\n')];
  const known = new Map();
  return (start) => {
    const passed = [];
    let place = start;
    while (!known.has(place)) {
      passed.push(place);
      const next = place + matchAt(BLANKS, text, place)[0].length;
      const mark = text.slice(next, next + 2);
      const end = mark === '/*' ? close(next + 2) + 2 : mark === '//' ? newline(next + 2) + 1 : next;
      if (end > next) place = end; else known.set(place, next);
    }
    for (const one of passed) known.set(one, known.get(place));
    return known.get(place);
  };
}

/** The relative paths in `text` that are imported, each with its place. Backticks count only in a call: elsewhere they are prose. */
function* pathsByPattern(text, from) {
  const skip = gapSkipper(text);
  // Parse at most once, and only for a computed query. A regex cannot find the closing backtick when interpolation holds
  // another template, a quoted backtick, a regex or a comment. The parser gives spans without evaluating any source.
  let templateEnds;
  const templateEnd = (place) => {
    if (!templateEnds) {
      templateEnds = new Map();
      const source = ts.createSourceFile(from, text, ts.ScriptTarget.Latest, false);
      const pending = [source];
      while (pending.length) {
        const node = pending.pop();
        if (ts.isTemplateExpression(node)) {
          const tail = node.templateSpans.at(-1).literal;
          if (tail.kind === ts.SyntaxKind.TemplateTail && !tail.isUnterminated) templateEnds.set(node.getStart(source), node.end);
        }
        ts.forEachChild(node, (child) => { pending.push(child); });
      }
    }
    return templateEnds.get(place);
  };
  // Many words can lead to one place, through a comment that all of them leave open. So each place is read once per kind of
  // word, and the end of each run of "!" and types is kept, as the skipper does for blanks and comments.
  const read = new Set();
  const first = (kind, place) => { const key = kind + place; return !read.has(key) && read.add(key); };
  const kept = new Map();
  const pastTypes = (start) => {
    const passed = [];
    let place = start;
    while (!kept.has(place)) {
      passed.push(place);
      const length = text[place] === '!' ? 1 : matchAt(TYPE, text, place)?.[0].length;
      if (length) place = skip(place + length); else kept.set(place, place);
    }
    for (const one of passed) kept.set(one, kept.get(place));
    return kept.get(place);
  };
  for (const { 0: word, 1: call, index } of text.matchAll(WORD)) {
    let place = skip(index + word.length);
    if (!call || text[place] !== '(') {
      // Only `from` and `import` take a path without a bracket.
      if ((call && call !== 'import') || !first('static ', place)) continue;
      const path = matchAt(QUOTED, text, place)?.[2];
      if (path) yield { path, place, call };
      continue;
    }
    place = skip(place + 1);
    for (let depth = 1; first(call === 'require' ? 'require ' : 'call ', place);) {
      for (; text[place] === '('; place = skip(place + 1)) depth += 1;
      const computed = matchAt(COMPUTED_QUERY, text, place);
      const [whole, quote, path] = computed ? [computed[0], '`', computed[1]] : (matchAt(QUOTED, text, place) ?? matchAt(TEMPLATE, text, place)) || [];
      if (!whole || (!computed && quote === '`' && path.includes('${'))) break;
      if (computed) {
        yield { path, place, call };
      }
      // Apparent imports in comments/strings, or incomplete source, may have no parsed template. Keep their prefix
      // accounting, but do not guess an endpoint inside interpolation and mistake its contents for a choice arm.
      const end = computed ? templateEnd(place) : place + whole.length;
      if (end === undefined) break;
      let next = pastTypes(skip(end));
      for (; text[next] === ')' && depth > 1; depth -= 1) next = pastTypes(skip(next + 1));
      // Joined or changed: complete only if the query or fragment has begun, or if what is joined follows the ending of a JS or
      // TS file. Any other sign, also an unknown one, counts.
      const open = { '+': !isGraphSourceFile(path.trimEnd()), '.': true }[text[next]];
      if (!computed && (!open || /[?#]/.test(path))) yield { path, place, call };
      const sign = matchAt(CHOICE, text, next);
      if (!sign) break;
      place = skip(next + sign[0].length);
    }
  }
}

/**
 * The files that `paths`, read in `from`, name, each with the line of its first path and the package.json files asked on the way to it.
 * `asked` gets each package.json that a `require` asks.
 */
function importsOf(from, paths, fileSet, gone, resolveRequire, asked) {
  const found = new Map();
  for (const { path, line, call } of paths) {
    const look = (spec) => {
      const { files, manifest: tried } = call === 'require' ? resolveRequire(from, spec) : { files: [] };
      // Check the source before normalization can remove its query or fragment with a ".." segment.
      const manifest = tried && (!/[?#]/.test(spec) || fileSet.has(tried) || gone.has(tried)) ? tried : undefined;
      if (manifest) asked.add(manifest);
      // A package.json that gave no file still counts: a change in it can be why the file is now found another way.
      return { files: files.length ? files : [resolveSpecifier(from, spec.replace(/^\.{1,2}$/, '$&/'), fileSet)].filter(Boolean), manifest };
    };
    // For `require` a "?" or "#" is first a part of the name; for every other form a query or fragment comes first.
    // An import drops tabs and line breaks, and at the end every sign up to the blank.
    // Only the start of a run is tried, so that blanks in the middle of a path do not take time for each blank after them.
    const address = call === 'require' ? followed(path) : followed(path).replace(/(?<![\0- ])[\0- ]+$/, '');
    const file = address.split(/[?#]/)[0].replace(/[\t\r\n]/g, '');
    const [one, other] = call === 'require' ? [path, file] : [file, path];
    const first = look(one);
    const second = first.files.length ? undefined : look(other);
    // The first look counts also when it finds nothing: a change in its package.json can be why the second one is taken.
    const manifests = [first.manifest, second?.manifest].filter(Boolean);
    for (const to of (second ?? first).files) if (to !== from && !found.has(to)) found.set(to, { line, manifests });
  }
  return found;
}

/** Run `read`; a failure carries the file at which it happened. */
function at(file, read) {
  try { return read(); } catch (error) { throw Object.assign(new Error(error.message), { failedAt: error.failedAt ?? file }); }
}

/** JSON.parse without the text of the file in its message. */
function parseJson(text) {
  try { return JSON.parse(text); } catch { throw new Error('malformed'); }
}

/** The value of a configuration file. */
function parseConfig(text) {
  if (text.startsWith('\ufeff')) throw new Error('starts with a byte-order mark; save it without one');
  return parseJson(text);
}

/** Test code: a test file by name, or a file in a test, fixture or mock folder. */
export function isTestCode(path) {
  return /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(path) || /(?:^|\/)__(?:tests|fixtures|mocks)__\//.test(path) || path.startsWith('tests/');
}

/** The home of each path. A path without exactly one home is a failure at that path. */
function homesOf(paths, map) {
  at(OWNERSHIP_PATH, () => classify([], map));
  try { return new Map(classify(paths, map).files.map((file) => [file.path, file.destination])); } catch (error) {
    for (const path of paths) at(path, () => classify([path], map));
    throw error;
  }
}

const DIRECT = { way: [], manifests: [] };

/** Test code that other code imports, through any number of steps: each path with the files that lead to it, and the package.json files that chose them. */
function testCodeInUse(imports, homes) {
  const targets = new Map();
  for (const one of imports) targets.set(one.from, [...(targets.get(one.from) ?? []), one]);
  const ways = new Map();
  const queue = [...targets.keys()].filter((path) => homes.has(path) && !isTestCode(path));
  for (const path of queue) {
    for (const { to, manifests: asked } of targets.get(path) ?? []) {
      if (!isTestCode(to) || ways.has(to)) continue;
      const { way, manifests } = ways.get(path) ?? DIRECT;
      ways.set(to, { way: [...way, path], manifests: [...manifests, ...asked] });
      queue.push(to);
    }
  }
  return ways;
}

/**
 * Every import between two homes, sorted. An untracked file without a home is left out: it gets one when it is added. One
 * with two homes is a failure at that file, like a tracked one.
 * @param {{tracked: string[], untracked?: string[], gone?: Set<string>, readText: (path: string) => string|null, map: object, roots?: string[], computed?: object[], asked?: Map<string, Set<string>>}} input
 *   `readText` gives null for a listed file that is not there. `tracked` must hold only files that are there: a file that is
 *   deleted but still listed would count as imported. `roots`: the absolute path of the repository, for a package.json whose
 *   `main` is absolute; more than one if a link leads to it. `computed`: a list that gets each import that cannot be followed, each
 *   place that runs a text as code, and each file that cannot be parsed. `asked`: a map that gets, for each file, the package.json files that its `require`s ask, there or not;
 *   one asked from a path with a "?" or "#" only if it is there or in `gone`, the files that git still lists or that main or the last commit has
 * @returns {{from: string, to: string, pair: string, test: boolean, way: string[], line: number, manifests: string[]}[]}
 *   `way`: for test code that other code imports, the files that lead to it. `manifests`: the package.json files
 *   asked on the way to `to` and to the files that lead to it
 */
export function collectEdges({ tracked, untracked = [], gone = new Set(), readText, map, roots = ['/'], computed = [], asked = new Map() }) {
  const fileSet = new Set([...tracked, ...untracked]);
  const imports = [];
  // What looks like an import to the text patterns. Only for testCodeInUse.
  const alike = [];
  const unfollowed = [];
  const resolveRequire = requireResolver(fileSet, readText, roots);
  for (const from of fileSet) {
    if (!isGraphSourceFile(from)) continue;
    const text = at(from, () => readText(from));
    if (text === null) continue;
    const places = [];
    const manifests = new Set();
    at(from, () => {
      const paths = [];
      for (const one of pathsIn(text, from)) (one.path === null ? places : paths).push(one);
      paths.sort((a, b) => a.place - b.place);
      for (const [to, where] of importsOf(from, paths, fileSet, gone, resolveRequire, manifests)) imports.push({ from, to, ...where });
      for (const [to, { manifests: chose }] of importsOf(from, pathsByPattern(text, from), fileSet, gone, resolveRequire, new Set())) alike.push({ from, to, manifests: chose });
    });
    if (manifests.size) asked.set(from, manifests);
    for (const { line, unreadable, code } of places.sort((a, b) => a.place - b.place)) unfollowed.push({ from, line, unreadable, code });
  }

  const loose = new Set(untracked);
  const used = [...new Set([...imports.flatMap(({ from, to }) => [from, to]), ...alike.map(({ from }) => from), ...unfollowed.map(({ from }) => from)])];
  const homes = homesOf(used.filter((path) => !loose.has(path)), map);
  for (const path of used.filter((file) => loose.has(file))) {
    try { homes.set(path, classify([path], map).files[0].destination); } catch (error) {
      if (!error.message.startsWith('Unclassified path: ')) at(path, () => { throw error; });
    }
  }

  const ways = testCodeInUse([...imports, ...alike], homes);
  for (const { from, ...one } of unfollowed) {
    if (homes.has(from)) computed.push({ from, ...one, home: homes.get(from), test: isTestCode(from) && !ways.has(from), ...(ways.get(from) ?? DIRECT) });
  }
  return imports
    .filter(({ from, to }) => homes.has(from) && homes.has(to) && homes.get(from) !== homes.get(to))
    .map(({ from, to, line, manifests: asked }) => {
      const { way, manifests } = ways.get(from) ?? DIRECT;
      return {
        from, to, pair: homes.get(from) + SEPARATOR + homes.get(to), test: isTestCode(from) && !ways.has(from), way, line,
        manifests: [...manifests, ...asked],
      };
    })
    .sort((a, b) => byText(a.from, b.from) || byText(a.to, b.to));
}

/** Number of imports per pair of homes, sorted by pair. */
export function countPairs(edges) {
  const counts = {};
  for (const { pair } of edges) counts[pair] = (counts[pair] ?? 0) + 1;
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => byText(a, b)));
}

function parseAllowlist(text) {
  const { pairs } = parseConfig(text) ?? {};
  if (!pairs || typeof pairs !== 'object' || Array.isArray(pairs)
    || !Object.values(pairs).every((list) => Array.isArray(list) && list.every((entry) => typeof entry === 'string'))) {
    throw new Error(`${ALLOWLIST_PATH} must hold "pairs": an object with a list of "from -> to" texts per pair`);
  }
  return pairs;
}

/**
 * Compare today's imports with the list, and the list with the one on main.
 * An import that cannot be followed, in a home that starts a blocked pair, could be one that is refused, so it is refused too.
 * @param {{edges: object[], pairs: Record<string, string[]>, mainPairs: Record<string, string[]>|null, computed?: object[], asked?: Map<string, Set<string>>}} input
 *   `mainPairs` is null when main has no list yet
 *   `files` of a finding: the other files whose change can cause it, so that a run limited to one of them fails too
 * @returns {{kind: string, file: string, files?: string[], message: string}[]}
 */
export function checkEdges({ edges, pairs, mainPairs, computed = [], asked = new Map() }) {
  const findings = [];
  const add = (kind, file, message, more = {}) => findings.push({ kind, file, message, ...more });
  const because = ({ way, from }) => (way.length ? ` This test code counts because other code imports it: ${[...way, from].join(' > ')}. A comment or text that looks like an import counts for this too.` : '');
  const starts = new Set(Object.keys(pairs).map((pair) => pair.split(SEPARATOR)[0]));
  for (const one of computed.filter(({ home, test }) => !test && starts.has(home))) {
    add('constellation-boundary-computed', one.from,
      (one.unreadable ? `${one.from}:${one.line} cannot be read as JavaScript or TypeScript, so its imports cannot all be checked (#5482). Correct it.`
        : one.code ? `${one.from}:${one.line} runs a text as code, so its imports cannot be checked against the boundary of ${one.home} (#5482). Write it as code of the file.`
        : `${one.from}:${one.line} imports a path that is computed, so it cannot be checked against the boundary of ${one.home} (#5482). Write each path as one fixed text.`)
        + because(one), { files: [...one.way, ...one.manifests, OWNERSHIP_PATH, ALLOWLIST_PATH] });
  }
  for (const [pair, listed] of Object.entries(pairs)) {
    const today = edges.filter((edge) => !edge.test && edge.pair === pair);
    const present = new Set(today.map(({ from, to }) => from + SEPARATOR + to));
    for (const edge of today) {
      if (listed.includes(edge.from + SEPARATOR + edge.to)) continue;
      add('constellation-boundary-new', edge.from,
        `${edge.from}:${edge.line} imports ${edge.to}, a new import from ${pair.replace(SEPARATOR, ' into ')}. These two parts will live in `
        + `different repositories (#5482). Remove the import, or move the shared part to the side of the importing file. Do not add it to `
        + `${ALLOWLIST_PATH}: that list can only shrink. If a file has the wrong home, correct ${OWNERSHIP_PATH}.`
        + because(edge),
        { files: [...edge.way, edge.to, ...edge.manifests, OWNERSHIP_PATH, ALLOWLIST_PATH] });
    }
    for (const entry of listed) {
      if (!present.has(entry)) {
        const [from, to] = entry.split(SEPARATOR);
        add('constellation-boundary-stale', from,
          `${ALLOWLIST_PATH} still lists "${entry}" under "${pair}", but that import is gone. Remove the entry (#5482).`,
          { files: [to, ...(asked.get(from) ?? []), OWNERSHIP_PATH, ALLOWLIST_PATH] });
      }
    }
    if (listed.some((entry, i) => i > 0 && byText(listed[i - 1], entry) >= 0)) {
      add('constellation-boundary-order', ALLOWLIST_PATH, `${ALLOWLIST_PATH}: sort the entries of "${pair}" and list each one once.`);
    }
  }
  for (const [pair, before] of Object.entries(mainPairs ?? {})) {
    if (!pairs[pair]) {
      add('constellation-boundary-grew', ALLOWLIST_PATH, `${ALLOWLIST_PATH} no longer blocks "${pair}", which main does. Put the pair back (#5482).`);
      continue;
    }
    for (const entry of pairs[pair]) {
      if (!before.includes(entry)) {
        add('constellation-boundary-grew', ALLOWLIST_PATH,
          `${ALLOWLIST_PATH} has a new entry "${entry}" under "${pair}". The list can only shrink: remove the entry and the import (#5482).`);
      }
    }
  }
  return findings;
}

/** The largest file that is read. The largest JS or TS file here has under a tenth of it (2026-12-25). */
export const MAX_BYTES = 8 * 1024 * 1024;

/** Run `look`; null if nothing is there. */
function ifThere(look) {
  try { return look(); } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes(error.code)) return null;
    throw error;
  }
}

const IN_LINK = 'is in a linked folder, which is not followed';
const CHANGED = 'changed while it was read; run the check again';

/**
 * Gives a function: what stands at a path, without following a link; null for nothing, and for a folder, which git lists only by
 * its files. A path in a linked folder is refused. Each folder is looked at once.
 */
function looker(root) {
  const folders = new Map([['.', false]]);
  const linked = (folder) => {
    if (!folders.has(folder)) folders.set(folder, linked(posix.dirname(folder)) || !!ifThere(() => lstatSync(join(root, folder)))?.isSymbolicLink());
    return folders.get(folder);
  };
  return (path) => {
    if (linked(posix.dirname(path))) throw new Error(IN_LINK);
    const stat = ifThere(() => lstatSync(join(root, path)));
    return stat?.isDirectory() ? null : stat;
  };
}

const FILES = { openSync, fstatSync, readSync, closeSync };

// Every file is read into the same place, with room for one byte more than is allowed.
const BYTES = Buffer.allocUnsafeSlow(MAX_BYTES + 1);

/**
 * The text of a regular file of at most MAX_BYTES, or null if it is not there. It is opened first, without following a link and
 * without waiting for a pipe. All that is asked and read after that is about the opened file, whatever then stands at its path.
 */
function readRegular(root, path, files) {
  const full = join(root, path);
  let file;
  try { file = ifThere(() => files.openSync(full, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)); } catch (error) {
    throw error.code === 'ELOOP' ? new Error('is a link; only a regular file is read') : error;
  }
  if (file === null) return null;
  try {
    const stat = files.fstatSync(file);
    if (!stat.isFile()) throw new Error('is not a regular file');
    // A folder on the way can be a link. Then the real path is another one.
    let there;
    let real;
    try { real = realpathSync(full); there = lstatSync(full); } catch { /* It is gone, or a folder is just being replaced. */ }
    if (real && real !== join(realpathSync(root), path)) throw new Error(IN_LINK);
    if (there?.ino !== stat.ino || there.dev !== stat.dev) throw new Error(CHANGED);
    let size = 0;
    for (let more = 1; more && size < BYTES.length; size += more) more = files.readSync(file, BYTES, size, BYTES.length - size, null);
    // Not the time of its last change of any kind: a file that is only renamed still holds the same.
    const after = files.fstatSync(file);
    if (after.size !== stat.size || after.mtimeMs !== stat.mtimeMs) throw new Error(CHANGED);
    if (size > MAX_BYTES) throw new Error(`has more than ${MAX_BYTES} bytes`);
    // An end that comes too early would leave out the imports after it.
    if (size !== stat.size) throw new Error(CHANGED);
    // As UTF-8 such a text would hold no import at all.
    if (size > 1 && ['fffe', 'feff'].includes(BYTES.toString('hex', 0, 2))) throw new Error('is written in UTF-16; only UTF-8 is read');
    return BYTES.toString('utf8', 0, size);
  } finally { files.closeSync(file); }
}

/** The text of a configuration file, which must be there. */
function readConfig(readText, path) {
  const text = readText(path);
  if (text === null) throw new Error('is not there');
  return text;
}

function repositoryReader(root, options) {
  const read = (args) => readGit(args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  const list = (...flags) => read(['ls-files', '-z', ...flags]).split('\0').filter(Boolean);
  const lookAt = looker(root);
  // The commit that this change shares with main.
  const base = 'base' in options ? options.base : pinnedMergeBase({ runGit: read });
  const listed = [...new Set(list())];
  return {
    roots: [root, realpathSync(root)],
    tracked: listed.filter((path) => at(path, () => lookAt(path))),
    gone: new Set([...listed, ...(base ? [base, 'HEAD'].flatMap((commit) => read(['ls-tree', '-r', '-z', '--name-only', commit]).split('\0')) : [])]),
    untracked: list('--others', '--exclude-standard'),
    readText: (path) => readRegular(root, path, { ...FILES, ...options.files }),
    readMain(path) {
      if (!base) throw new Error('no common commit with origin/main, so the list cannot be compared. Fetch origin/main and run again');
      return read(['ls-tree', '--name-only', base, '--', path]).trim() ? read(['show', `${base}:${path}`]) : null;
    },
  };
}

/**
 * The rule as check:standards runs it. A failure to look is a finding of the kind `constellation-boundary-failed`, never a
 * clean result. It names the file at which it happened, if there is one; check:standards never turns it into a note.
 * @param {string} root
 * @param {{base?: string|null, files?: object}} [options] for tests. `base`: the commit to compare the list with. `files`: what takes the
 *   place of `openSync`, `fstatSync`, `readSync` or `closeSync`
 */
export function scanConstellationBoundary(root, options = {}) {
  try {
    const { roots, tracked, untracked, gone, readText, readMain } = repositoryReader(root, options);
    const map = at(OWNERSHIP_PATH, () => parseConfig(readConfig(readText, OWNERSHIP_PATH)));
    const computed = [];
    const asked = new Map();
    const edges = collectEdges({ tracked, untracked, gone, readText, map, roots, computed, asked });
    const pairs = at(ALLOWLIST_PATH, () => parseAllowlist(readConfig(readText, ALLOWLIST_PATH)));
    const mainText = readMain(ALLOWLIST_PATH);
    const findings = checkEdges({ edges, computed, asked, pairs, mainPairs: mainText === null ? null : at(ALLOWLIST_PATH, () => parseAllowlist(mainText)) });
    const counts = countPairs(edges.filter((edge) => !edge.test));
    const testCounts = countPairs(edges.filter((edge) => edge.test));
    const total = (byPair) => Object.values(byPair).reduce((sum, n) => sum + n, 0);
    const blocked = Object.keys(pairs).map((pair) => `${pair} ${counts[pair] ?? 0}`).join(', ');
    const others = Object.entries(counts).filter(([pair]) => !pairs[pair]).map(([pair, n]) => `${pair} ${n}`).join(', ');
    const inTests = computed.filter(({ test }) => test).length;
    return {
      errors: findings.map(({ message, ...where }) => ({ message, descriptor: { ...where, fix: 'model' } })),
      counts, testCounts, computed,
      message: `Imports between planned homes: ${total(counts)}, and ${total(testCounts)} in test files. Blocked: ${blocked || 'none'}. Counted only: ${others || 'none'}.`
        + (computed.length ? ` Not followed, because the path is computed, a text is run as code, or the file cannot be parsed: ${computed.length - inTests}, and ${inTests} in test files.` : ''),
    };
  } catch (error) {
    const file = error.failedAt;
    const message = `Imports between planned homes could not be checked (#5482)${file ? `, at ${file}` : ''}: ${error.message}`;
    return { errors: [{ message, descriptor: { kind: 'constellation-boundary-failed', ...(file ? { file } : {}) } }], counts: {}, testCounts: {}, computed: [], message };
  }
}
