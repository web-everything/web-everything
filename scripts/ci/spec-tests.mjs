#!/usr/bin/env node
/** Discover the tests that can read spec data, on each run. No workflow consumes this yet.
 * Usage: spec-tests.mjs --list | --part=<i>/<N> [--root=<checkout>]
 * Incomplete or empty evidence is an error: callers must run the full suite instead.
 */
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { createPathScan } from './coverage-reach.mjs';
import { REPO_ROOT, listUnitTestFiles, loadTimings, assignByTime, ambiguousFilters } from './shard-assign.mjs';

/** Drop comments that open a line, but keep the code after a block comment that closes on that line. */
const codeOf = (line) => {
  let rest = line.replace(/^\s*\*(?!\/)(?:(?!\*\/).)*\*\//, '').replace(/^\s*\*\//, '');
  for (let next; (next = rest.replace(/^\s*\/\*(?:(?!\*\/).)*\*\//, '')) !== rest;) rest = next;
  return /^\s*(?:\/\/|\*|\/\*)/.test(rest) ? '' : rest;
};
/** A line that starts with `*` is a comment only while a comment that opened a line is still open; else it is code. */
const namesData = text => {
  let open = false;
  return text.split(/\r?\n/).some(line => {
    const star = /^\s*\*/.test(line);
    const code = star && !open ? line : codeOf(line);
    if (open) open = !line.includes('*/');
    else if (!star && code === '') open = /^\s*\/\*/.test(line) && line.lastIndexOf('/*') > line.lastIndexOf('*/');
    return code.includes('_data');
  });
};

/** The card loader reads only projects/ and demos/, which are not spec data (see isSpecDataPath). */
export const CARD_LOADER = 'src/_data/backlog.js';
const CARD_LOADER_PATH = /_data(?:\/|['"`]\s*,\s*['"`])backlog\.js/g;

/** Helpers that name `_data` without reading spec data. An unlisted helper counts as a reader, so forgetting
 * one here costs time and never drops a test. Only a full-suite diff can change these files. */
export const NAME_ONLY = Object.freeze({
  'scripts/ci-card-only.mjs': 'path pattern',
  'scripts/lib/review-escalation.mjs': 'path pattern',
  'scripts/lib/review-care-exempt-paths.mjs': 'path list',
  'scripts/lib/review-ui-fast-lane.mjs': 'path pattern',
  'scripts/lib/dispatch-task-type.mjs': 'path prefixes',
  'scripts/lib/provider-routing.mjs': 'path prefixes',
  'scripts/lib/citation-check.mjs': 'path prefixes',
  'scripts/lib/hotpatch-guards.mjs': 'path pattern',
  'scripts/readiness/lane-partition.mjs': 'path lists and patterns',
  'scripts/readiness/test-selection.mjs': 'path prefixes',
  'scripts/check-standards-rules.mjs': 'path patterns and file names for messages; its callers load the data',
  'scripts/lane-drain.mjs': 'one derived file name',
  'scripts/operations/explore-io.mjs': 'touches a research topic only when it publishes one',
});

/** Computed loads whose target is known not to be spec data. An unlisted one counts as doubt. */
export const KNOWN_LOADS = Object.freeze({
  'scripts/readiness/remote-client-import.cjs': 'the remote client module',
  'scripts/operations/run.mjs': 'the pinned host guard, outside the repository',
});

const MODULE = /\.(?:m?js|cjs|jsx|[mc]?tsx?)$/;
/** The import.meta members that load nothing. */
const META = /^(?:url|dirname|filename|env|main|resolve|vitest)$/;
/** The members of `require` (or of a createRequire result) that load nothing. */
const INERT = /^(?:resolve|cache)$/;
/** The test runner's loaders of a real module; the mock forms load it to shape the mock. */
const ACTUAL = /^(?:importActual|requireActual|importMock|requireMock)$/;
const EQUALITY = new Set(['EqualsEqualsToken', 'EqualsEqualsEqualsToken', 'ExclamationEqualsToken', 'ExclamationEqualsEqualsToken']
  .map(name => ts.SyntaxKind[name]));
const isTestSupport = file => /(?:^|\/)(?:__tests__|__fixtures__|fixtures)\//.test(file);

/**
 * Literal import/require specifiers of one module, and whether it may load anything else (`computed`).
 * CLOSED LIST of understood forms: static import/export; TypeScript `import x = require()`; and import(), require(), a const made by createRequire(),
 * createRequire()() and dotted importActual/requireActual/importMock/requireMock, each called with one fixed string.
 * Escaping such a test-runner loader (assignment, destructuring, renamed import, passing it on, or naming it by a
 * string) is doubt without resolving its aliases. Any other use of these loaders (including a member beyond INERT,
 * such as require.bind), or of import.meta beyond META, is doubt, and doubt runs the test. A loader under any other
 * name (eval, vm, new Function, module.require, a name built from pieces) is the decided limit: the full run on main
 * covers it.
 */
export function moduleLoads(file, text) {
  const out = { specs: new Set(), computed: false };
  if (!MODULE.test(file) || !/\b(?:import|require|export|createRequire|importActual|requireActual|importMock|requireMock)\b|\\/.test(text)) return out;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  // By parsed name, not source text: an escaped identifier or a comment inside `m.createRequire` must not hide it.
  const isCreate = node => ts.isCallExpression(node) && (node.expression.name ?? node.expression).text === 'createRequire';
  const requires = new Set(['require']);
  const own = new Set(); // the functions and blocks that declare their own `require`: only inside them it is not the loader
  const scopeOf = node => { // a parameter belongs to its function, any other name to the block around it
    let up = node.parent;
    while (ts.isBindingElement(up) || ts.isObjectBindingPattern(up) || ts.isArrayBindingPattern(up)) up = up.parent;
    if (ts.isParameter(node) || ts.isParameter(up)) return ts.isParameter(node) ? up : up.parent;
    while (up.parent && !ts.isBlock(up) && !ts.isFunctionLike(up) && !ts.isForStatement(up) && !ts.isForInStatement(up) && !ts.isForOfStatement(up)) up = up.parent;
    return up;
  };
  const isOwn = node => { for (let up = node; up; up = up.parent) if (own.has(up)) return true; return false; };
  const visit = (node, fn) => { fn(node); ts.forEachChild(node, child => visit(child, fn)); };
  const used = new Set(); // every name the file mentions apart from the declaration that introduces it
  const keys = new Set(); // the names used as a computed member key
  const read = new Set(); // the names used for more than a `.has()` membership test
  visit(source, node => {
    if (ts.isIdentifier(node) && !(ts.isVariableDeclaration(node.parent) && node.parent.name === node)
      && !(ts.isPropertyAccessExpression(node.parent) && node.parent.expression === node && node.parent.name.text === 'has')) read.add(node.text);
    if (ts.isIdentifier(node) && !(ts.isVariableDeclaration(node.parent) && node.parent.name === node)) used.add(node.text);
    if (ts.isElementAccessExpression(node) && ts.isIdentifier(node.argumentExpression)) keys.add(node.argumentExpression.text);
    if (ts.isVariableDeclaration(node) && node.initializer && ts.isIdentifier(node.name) && isCreate(node.initializer)) requires.add(node.name.text);
    // A variable with no value (`declare const require: any`) declares the loader's type; it does not replace it.
    else if (((ts.isVariableDeclaration(node) && node.initializer) || ts.isParameter(node) || ts.isBindingElement(node))
      && node.name.getText(source) === 'require') own.add(scopeOf(node));
  });
  const exported = declaration => Boolean(ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Export);
  const understood = node => { // is this mention of a loader a call, a member such as require.resolve, or only a name?
    const up = node.parent;
    return (ts.isCallExpression(up) && up.expression === node) || ts.isTypeOfExpression(up)
      || (ts.isPropertyAccessExpression(up) && up.expression === node && INERT.test(up.name.text))
      || ((ts.isVariableDeclaration(up) || ts.isPropertyAccessExpression(up) || ts.isPropertyAssignment(up) || ts.isMethodDeclaration(up)
        || ts.isMethodSignature(up) || ts.isPropertySignature(up)) && up.name === node)
      || ((ts.isImportSpecifier(up) || ts.isBindingElement(up)) && !up.propertyName && up.name === node);
  };
  const membershipSet = node => { // `const names = new Set(['name'])`, only ever asked `names.has(x)`
    const made = node.parent, held = made?.parent;
    return ts.isNewExpression(made) && made.expression.getText(source) === 'Set' && ts.isVariableDeclaration(held)
      && ts.isIdentifier(held.name) && !read.has(held.name.text) && !exported(held);
  };
  const comparedOnly = node => { // `x === 'name'`, `case 'name'`, `['name'].includes(x)` and a membership Set yield no loader
    const up = node.parent;
    const other = ts.isBinaryExpression(up) && (up.left === node ? up.right : up.left);
    return (ts.isBinaryExpression(up) && EQUALITY.has(up.operatorToken.kind) && !(ts.isIdentifier(other) && keys.has(other.text)))
      || ts.isCaseClause(up)
      || (ts.isArrayLiteralExpression(up) && (membershipSet(up) || (ts.isPropertyAccessExpression(up.parent)
        && up.parent.expression === up && up.parent.name.text === 'includes' && ts.isCallExpression(up.parent.parent))));
  };
  /** Does the expression itself write `_data` in a string? A comment inside it does not count. */
  const spellsData = node => ((ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node))
    && node.text.includes('_data')) || Boolean(ts.forEachChild(node, spellsData));
  visit(source, node => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) out.specs.add(node.moduleSpecifier.text);
    if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      const from = node.moduleReference.expression;
      if (from && ts.isStringLiteralLike(from)) out.specs.add(from.text);
      else out.computed = true;
    }
    // Only a direct dotted call keeps an actual loader within the understood forms. All escapes retain the test.
    // A string that spells a loader can reach it in too many ways to list (keys, patterns, Reflect), so every such
    // string is doubt, except one that is only compared against, or a variable's value that nothing in the file reads.
    if (ts.isIdentifier(node) && ACTUAL.test(node.text)) {
      const member = ts.isPropertyAccessExpression(node.parent) && node.parent.name === node ? node.parent : null;
      if (!member || !ts.isCallExpression(member.parent) || member.parent.expression !== member) out.computed = true;
    }
    if (ts.isStringLiteralLike(node) && (ACTUAL.test(node.text) || node.text === 'createRequire')) {
      const up = node.parent;
      const label = ts.isVariableDeclaration(up) && up.initializer === node && ts.isIdentifier(up.name)
        && !used.has(up.name.text) && !exported(up);
      if (!label && !comparedOnly(node)) out.computed = true;
    }
    if (ts.isIdentifier(node) && (node.text === 'createRequire' || (requires.has(node.text) && !(node.text === 'require' && isOwn(node)))) && !understood(node)) out.computed = true;
    if (ts.isPropertyAccessExpression(node) && node.name.text === 'createRequire' && !understood(node)) out.computed = true;
    // An exported loader is called from a file that cannot tell it is one.
    if (isCreate(node) && !understood(node)
      && !(ts.isVariableDeclaration(node.parent) && ts.isIdentifier(node.parent.name) && !exported(node.parent))) out.computed = true;
    if (ts.isMetaProperty(node) && node.keywordToken === ts.SyntaxKind.ImportKeyword
      && !(ts.isPropertyAccessExpression(node.parent) && META.test(node.parent.name.text))) out.computed = true;
    if (!ts.isCallExpression(node)) return;
    const callee = node.expression;
    const loads = callee.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(callee) && requires.has(callee.text))
      || isCreate(callee) || (ts.isPropertyAccessExpression(callee) && ACTUAL.test(callee.name.text));
    const target = node.arguments[0];
    if (!loads || !target) return;
    if (ts.isStringLiteralLike(target)) out.specs.add(target.text);
    else if (!spellsData(target)) out.computed = true; // a named _data path is judged by its text
  });
  return out;
}

/**
 * The fixed strings that end each join() or resolve() call: `join(ROOT, 'scripts', 'x.mjs')` gives `scripts/x.mjs`.
 * A path held in a variable is not followed; the full run on main covers it.
 */
export function joinedPaths(file, text) {
  const out = new Set();
  if (!MODULE.test(file) || !/\b(?:join|resolve)\b/.test(text)) return out;
  const isJoin = node => ts.isCallExpression(node) && /^(?:join|resolve)$/.test((node.expression.name ?? node.expression).text ?? '');
  const tail = node => { // the trailing fixed pieces, and whether they are the whole path
    if (ts.isStringLiteralLike(node)) return { pieces: [node.text], whole: true };
    if (!isJoin(node)) return { pieces: [], whole: false };
    const pieces = [];
    for (const arg of [...node.arguments].reverse()) {
      const part = tail(arg);
      pieces.unshift(...part.pieces);
      if (!part.whole) return { pieces, whole: false };
    }
    return { pieces, whole: true };
  };
  const visit = node => {
    if (isJoin(node)) { const { pieces } = tail(node); if (pieces.length) out.add(pieces.join('/')); }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true));
  return out;
}

/**
 * A test is picked when it, or any file it points to directly, names `_data`; when a module it loads at any depth
 * reads spec data; or when such a module loads a target we cannot see (doubt runs the test, it never skips it).
 * Depth follows real imports only: following every path-like string reaches most of the suite.
 */
export function pickSpecTests(files, { repoRoot = REPO_ROOT, read = path => readFileSync(path, 'utf8') } = {}) {
  if (files.some(file => typeof file !== 'string' || !file || /\s/.test(file))) {
    throw new Error('spec-tests: whitespace or invalid test path; run the full suite');
  }
  const scan = createPathScan({ repoRoot });
  const texts = new Map(), loads = new Map();
  const textOf = file => {
    if (!texts.has(file)) texts.set(file, read(join(repoRoot, file)));
    return texts.get(file);
  };
  const isFile = path => { try { return statSync(join(repoRoot, path)).isFile(); } catch { return false; } };
  const pointed = new Map();
  /** The files a test or its support names: paths written whole, and paths joined from the root or its own folder. */
  const pointsTo = file => {
    if (!pointed.has(file)) {
      const joined = [...joinedPaths(file, textOf(file))].flatMap(path => [posix.normalize(path), posix.join(posix.dirname(file), path)])
        .filter(path => !/^(?:\.\.?(?:\/|$)|\/|node_modules\/)/.test(path) && path !== file && isFile(path));
      pointed.set(file, [...new Set([...scan(file).deps, ...joined])]);
    }
    return pointed.get(file);
  };
  const names = new Map();
  const mentions = file => {
    if (!names.has(file)) names.set(file, namesData(textOf(file)));
    return names.get(file);
  };
  const reads = file => mentions(file) && MODULE.test(file) && !Object.hasOwn(NAME_ONLY, file)
    && namesData(textOf(file).replace(CARD_LOADER_PATH, ''));
  const loadsOf = file => {
    if (!loads.has(file)) {
      const { specs, computed } = moduleLoads(file, textOf(file));
      const { targets } = scan(file);
      // A local target we cannot find is doubt too: a path, a `#` subpath import, a file: URL or a root alias.
      const lost = [...specs].some(spec => /^(?:[./#]|file:|[@~]\/)/.test(spec) && !targets.has(spec));
      loads.set(file, { doubt: (computed || lost) && !Object.hasOwn(KNOWN_LOADS, file), imports: [...specs].map(spec => targets.get(spec)).filter(Boolean) });
    }
    return loads.get(file);
  };
  const reaches = test => {
    const seen = new Set([test]);
    for (const file of seen) {
      if (file === CARD_LOADER) continue;
      if (reads(file)) return true;
      const { doubt, imports } = loadsOf(file);
      if (doubt) return true;
      for (const dep of file === test || isTestSupport(file) ? pointsTo(file) : imports) seen.add(dep);
    }
    return false;
  };
  const picked = files.filter(file => {
    // Read every direct dependency, so an unreadable one fails instead of being skipped.
    const direct = [file, ...pointsTo(file)].map(mentions);
    return direct.includes(true) || /^src\/_data\/(?:[^/]+\/)*__tests__\//.test(file) || reaches(file);
  });
  if (!picked.length) throw new Error('spec-tests: empty spec test list; run the full suite');
  if (ambiguousFilters(picked, files).length) throw new Error('spec-tests: ambiguous test filters; run the full suite');
  return [...new Set(picked)].sort();
}

export async function main(argv) {
  const roots = argv.filter(arg => arg.startsWith('--root='));
  const modes = argv.filter(arg => arg === '--list' || arg.startsWith('--part='));
  if (roots.length > 1 || modes.length !== 1 || argv.length !== roots.length + modes.length || roots.some(arg => arg === '--root=')) {
    throw new Error('spec-tests: use --list or --part=<i>/<N> [--root=<checkout>]; run the full suite on failure');
  }
  let part;
  if (modes[0] !== '--list') {
    const match = /^--part=(\d+)\/(\d+)$/.exec(modes[0]);
    if (!match) throw new Error('spec-tests: bad part; expected --part=<i>/<N>');
    const index = Number(match[1]), total = Number(match[2]);
    if (!Number.isSafeInteger(index) || !Number.isSafeInteger(total) || index < 1 || total < index) {
      throw new Error('spec-tests: part must be 1..N with safe positive integers');
    }
    part = { index, total };
  }
  const repoRoot = roots.length ? resolve(roots[0].slice('--root='.length)) : REPO_ROOT;
  const files = await listUnitTestFiles(repoRoot);
  let selected = pickSpecTests(files, { repoRoot });
  if (part) {
    if (part.total > selected.length) throw new Error('spec-tests: empty part; reduce N or run the full suite');
    selected = assignByTime(selected, loadTimings(join(repoRoot, 'scripts/ci/test-timings.json')).unit, part.total)[part.index - 1];
    if (!selected.length) throw new Error('spec-tests: empty part; run the full suite');
  }
  process.stdout.write(`${selected.join('\n')}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main(process.argv.slice(2)).catch(error => {
    process.stderr.write(`spec-tests: ${error.message}; run the full suite\n`);
    process.exitCode = 1;
  });
}
