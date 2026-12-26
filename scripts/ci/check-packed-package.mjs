#!/usr/bin/env node
// Refuses to publish a packed package that lacks a file it points to. Usage: check-packed-package.mjs <unpacked folder>
// The version must not be the placeholder 0.0.0 (a packed file is published without the package's `prepublishOnly`).
// It prints file names and counts only, never text from inside a file.
//
// Manifest fields checked: exports, imports, main, module, types, typings, typesVersions, bin, man, browser,
// directories.bin and directories.man. `exports` and `imports` must be in a form Node takes.
// Imports checked, read with TypeScript's parser from every .js .jsx .ts .tsx file and their m and c forms: import,
// export from, import(), require(), require.resolve(), import.meta.resolve(), new URL(…, import.meta.url),
// `declare module` of a path, and `/// <reference>` of a path; by a path or by the package's own name. An import that
// runs needs a file that can run; one for types only needs source or a declaration. A computed name, a file the parser
// cannot read, and a source ending written in capitals are refused.
//
// Not checked: names of other packages and `#` names; `files`, the other `directories` and `scripts`; a
// `typesVersions` target with `*`; a JSDoc comment; a call written another way (`(require)(…)`, `require['resolve']`,
// `module['require']`, `import.meta['url']`, `new globalThis.URL`, a `require` under another name as from
// `createRequire`), `Worker`, `fetch` and files read by a built path; `@import` in a style sheet; that a .json file
// is JSON; types written in a script; a script that imports a .ts file (Node does not load that from an installed
// package) or a style sheet (bundlers take it, Node does not); a declaration as the file to run in `exports` (right
// for a package of types only); which condition of `exports` a caller takes; a bundled `node_modules`; a declaration beside a runtime entry; that a path without an
// ending resolves in every Node mode; other capitals in a name where the file system ignores them; source that imports
// source, which Node does not load from an installed package; errors that are not of syntax, as a name declared twice;
// links and `publishConfig` (the publishing job holds those).
//
// Refused although it may be right: an `exports` target with `*`; `exports` with only conditions of its own; a `main`
// without an ending; in source, `import { type A }` where only a declaration is there; a `require` that is a
// function's own parameter, with a computed name; a `require` inside `try`; a path with `?` or `%20`; `require` of a
// .json file without its ending or of a folder with its own `main`; a script that imports by a path only TypeScript or a
// bundler completes; a declaration that names `a.ts` where only `a.d.ts` is there; an old octal number; a very deeply
// bracketed expression.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import ts from 'typescript';

const stop = why => {
  console.error(`::error::The packed package is not published: ${why}`);
  process.exit(1);
};

const root = resolve(process.argv[2] ?? '.');
let manifest;
try {
  manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
} catch {
  stop('its package.json is missing or cannot be read.');
}
if (manifest.version === '0.0.0') stop('its version is the placeholder 0.0.0.');

const inside = path => path.startsWith(root + sep);
const isFile = path => inside(path) && existsSync(path) && statSync(path).isFile();
const isFolder = path => (path === root || inside(path)) && existsSync(path) && statSync(path).isDirectory();

const SOURCE = /\.([mc]?[jt]s|[jt]sx)$/;
const TYPED = /\.([mc]?ts|tsx|json)$/;
const DECLARATION = /\.d(\.[^./\\]+)?\.[mc]?ts$/;
const JS_ENDING = /\.([mc]?)jsx?$/;
const swapped = (path, ...endings) => (JS_ENDING.test(path) ? endings.map(end => path.replace(JS_ENDING, end)) : []);

/** Is there source or a declaration for a reference that is for types? A script without one does not count. */
const forTypes = from => [
  ...(TYPED.test(from) ? [from] : []), `${from}.ts`, `${from}.tsx`, `${from}.d.ts`,
  join(from, 'index.ts'), join(from, 'index.tsx'), join(from, 'index.d.ts'),
  ...swapped(from, '.d.$1ts', '.$1ts'), ...(/\.jsx?$/.test(from) ? swapped(from, '.tsx') : []),
  // A declaration for another kind of file, as `a.d.css.ts` for `a.css`.
  ...(/\.([mc]?[jt]sx?|json)$/.test(from) ? [] : [from.replace(/\.([^./\\]+)$/, '.d.$1.ts')].filter(to => to !== from)),
].some(isFile);

/** Is there a file that runs for an import that runs? A declaration does not count. */
const toRun = (from, typed) => [
  from, `${from}.js`, join(from, 'index.js'),
  ...(typed ? [`${from}.ts`, `${from}.tsx`, join(from, 'index.ts'), ...swapped(from, '.$1ts'),
    ...(/\.jsx?$/.test(from) ? swapped(from, '.tsx') : [])] : []),
].some(path => !DECLARATION.test(path) && isFile(path));

// The form of `exports` and `imports`, as Node takes them.
const KNOWN = ['default', 'import', 'require', 'node', 'types', 'browser'];
// Node takes no condition named like a place in a list: a number that reads back as written, from 0 to 2^32 - 2.
const listPlace = key => String(Number(key)) === key && Number(key) >= 0 && Number(key) < 2 ** 32 - 1;
const leaves = target => target.slice(2).split(/[/\\]/).some(part => ['.', '..', 'node_modules'].includes(part))
  || /%(2e|2f|5c)/i.test(target);
const goodTarget = target => target.startsWith('./') && !leaves(target);
const goodValue = (value, other) => {
  if (value === null || value === undefined) return true;
  if (typeof value === 'string') return goodTarget(value) || other(value);
  if (Array.isArray(value)) return value.every(entry => goodValue(entry, other));
  return typeof value === 'object'
    && Object.entries(value).every(([key, entry]) => !key.startsWith('.') && !listPlace(key) && goodValue(entry, other));
};
const none = () => false;
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const keys = isObject(manifest.exports) ? Object.keys(manifest.exports) : [];
const bySubpath = keys.some(key => key.startsWith('.'));
const goodExports = bySubpath
  ? Object.entries(manifest.exports).every(([key, value]) => (key === '.' || key.startsWith('./')) && goodValue(value, none))
  : goodValue(manifest.exports, none) && (!keys.length || keys.some(key => KNOWN.includes(key)));
// A target of `imports` may also be another package.
const goodImports = Object.entries(manifest.imports ?? {}).every(([key, value]) => key.startsWith('#') && key !== '#'
  && goodValue(value, target => !/^[./]/.test(target)));

// Each entry is one target and how it must be there. `types` is a condition in `exports` and `imports` only.
const named = [];
const add = (value, kind, conditions = false) => {
  if (typeof value === 'string') named.push([value, kind]);
  else if (value && typeof value === 'object') {
    for (const [key, entry] of Object.entries(value)) {
      add(entry, conditions && /^types(@|$)/.test(key) ? 'types' : kind, conditions);
    }
  }
};
add(manifest.exports, 'file', true);
if (!named.length) stop('it names no `exports`.');
if (!goodExports || !goodImports) stop('its `exports` or `imports` is not in a form Node takes.');
const own = named.length;
add(manifest.imports, 'file', true);
// A target of `imports` that does not start with a dot is another package.
named.splice(own, named.length - own, ...named.slice(own).filter(([target]) => target.startsWith('.')));
// A declaration cannot run, so it is no `main`, `module` or `bin`.
for (const key of ['main', 'module', 'bin']) add(manifest[key] || undefined, 'run');
add(manifest.man || undefined, 'file');
for (const key of ['types', 'typings']) add(manifest[key] || undefined, 'types');
if (typeof manifest.browser === 'string') add(manifest.browser, 'file');
else add(Object.values(manifest.browser ?? {}).filter(to => typeof to === 'string' && to.startsWith('.')), 'file');
for (const paths of Object.values(manifest.typesVersions ?? {})) {
  add(Object.values(paths ?? {}).flat().filter(to => typeof to === 'string' && !to.includes('*')), 'mapped');
}
for (const key of ['bin', 'man']) add(manifest.directories?.[key] || undefined, 'folder');

const there = ([target, kind]) => {
  const path = resolve(root, target);
  if (kind === 'folder') return isFolder(path) && readdirSync(path).length > 0;
  if (kind === 'mapped') return forTypes(path);
  if (kind === 'run') return isFile(path) && !DECLARATION.test(path);
  return isFile(path) && (kind !== 'types' || TYPED.test(path) || forTypes(path));
};
const gone = named.filter(entry => !there(entry)).length;

const selfName = typeof manifest.name === 'string' ? manifest.name : undefined;
const isSelf = to => selfName !== undefined && (to === selfName || to.startsWith(`${selfName}/`));
const runs = value => {
  if (typeof value === 'string') return true;
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value).some(([key, entry]) => !/^types(@|$)/.test(key) && runs(entry));
};
/** Is this part of the package in `exports`? */
function exportsHold(to, kind) {
  const subpath = `.${to.slice(selfName.length)}`;
  const map = bySubpath ? manifest.exports : { '.': manifest.exports };
  const pattern = Object.keys(map).find(key => {
    const [start, end, more] = key.split('*');
    return end !== undefined && more === undefined && subpath.length >= start.length + end.length
      && subpath.startsWith(start) && subpath.endsWith(end);
  });
  const entry = Object.hasOwn(map, subpath) ? map[subpath] : map[pattern];
  return kind === 'types' || kind === 'effect' ? entry !== null && entry !== undefined : runs(entry);
}

const KINDS = { '.tsx': ts.ScriptKind.TSX, '.jsx': ts.ScriptKind.JSX };
const literal = node => (node && ts.isStringLiteralLike(node) ? node.text : undefined);
const isMeta = node => node && ts.isMetaProperty(node) && node.keywordToken === ts.SyntaxKind.ImportKeyword;
const isMetaUrl = node => node && ts.isPropertyAccessExpression(node) && node.name.text === 'url' && isMeta(node.expression);

/** How a call takes a module name: `strict` calls must name it as written text. */
function loads(call) {
  const callee = call.expression;
  if (callee.kind === ts.SyntaxKind.ImportKeyword) return { strict: true };
  if (ts.isIdentifier(callee)) return callee.text === 'require' ? { strict: true } : undefined;
  if (!ts.isPropertyAccessExpression(callee)) return undefined;
  const of = callee.expression;
  const name = callee.name.text;
  if (name === 'resolve' && (isMeta(of) || (ts.isIdentifier(of) && of.text === 'require'))) return { strict: true };
  if (name !== 'require') return undefined;
  return { strict: ts.isIdentifier(of) && of.text === 'module' };
}

/** Each reference of a source file: the path as written (`undefined` when computed), and how it must be there. */
function references(source, declaration) {
  const found = [];
  const typed = !JS_ENDING.test(source.fileName);
  const module = (node, typesOnly, effect = false) => {
    const text = literal(node);
    // In a declaration, an import for its effect alone takes any file that is there.
    const kind = declaration && effect ? 'effect' : declaration || typesOnly ? 'types' : 'run';
    if (text === undefined || /^(\.\.?(\/|$)|\/)/.test(text) || isSelf(text)) found.push([text, kind]);
  };
  const look = node => {
    if (ts.isImportDeclaration(node)) module(node.moduleSpecifier, node.importClause?.isTypeOnly, !node.importClause);
    else if (ts.isExportDeclaration(node) && node.moduleSpecifier) module(node.moduleSpecifier, node.isTypeOnly);
    else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      module(node.moduleReference.expression, node.isTypeOnly);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) module(node.argument.literal, true);
    else if (ts.isModuleDeclaration(node) && ts.isStringLiteral(node.name)) module(node.name, true);
    else if (ts.isCallExpression(node)) {
      const how = loads(node);
      if (how && (how.strict || literal(node.arguments[0]) !== undefined)) module(node.arguments[0], false);
    } else if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'URL'
      && isMetaUrl(node.arguments?.[1])) {
      const text = literal(node.arguments[0]);
      if (text === undefined || !/^[a-z][a-z0-9+.-]+:/i.test(text)) found.push([text, 'url']);
    }
  };
  const todo = [source];
  while (todo.length) {
    const node = todo.pop();
    look(node);
    ts.forEachChild(node, child => { todo.push(child); });
  }
  for (const { fileName } of source.referencedFiles) found.push([fileName, 'types']);
  for (const { fileName } of source.typeReferenceDirectives) {
    if (/^\.\.?\//.test(fileName)) found.push([fileName, 'types']);
  }
  return { found, typed };
}

const unreadable = [];
const computed = [];
const broken = [];
const files = readdirSync(root, { recursive: true })
  .filter(name => new RegExp(SOURCE.source, 'i').test(name) && !name.split(sep).includes('node_modules') && isFile(join(root, name)));
for (const name of files) {
  const path = join(root, name);
  const shown = relative(root, path);
  try {
    // An ending in capitals is not loaded the same way everywhere.
    if (!SOURCE.test(name)) { unreadable.push(shown); continue; }
    const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true,
      KINDS[name.slice(name.lastIndexOf('.'))]);
    if (source.parseDiagnostics.length) { unreadable.push(shown); continue; }
    const { found, typed } = references(source, DECLARATION.test(name));
    if (found.some(([to]) => to === undefined)) computed.push(shown);
    const lacks = found.some(([to, kind]) => {
      if (to === undefined) return false;
      if (isSelf(to)) return !exportsHold(to, kind);
      const from = resolve(dirname(path), to);
      if (to.endsWith('/') && !isFolder(from)) return true;
      if (kind === 'url') return !isFile(from) && !isFolder(from);
      if (kind === 'effect') return !isFile(from) && !forTypes(from);
      return !(kind === 'types' ? forTypes(from) : toRun(from, typed));
    });
    if (lacks) broken.push(shown);
  } catch {
    unreadable.push(shown);
  }
}

if (gone || broken.length || computed.length || unreadable.length) {
  for (const name of broken) console.error(`imports a file that is not in the package: ${JSON.stringify(name)}`);
  for (const name of computed) console.error(`imports by a computed name: ${JSON.stringify(name)}`);
  for (const name of unreadable) console.error(`cannot be read as source: ${JSON.stringify(name)}`);
  stop(`${gone} of ${named.length} manifest entries name a file that is not in it, ${broken.length} files import one, `
    + `${computed.length} import by a computed name and ${unreadable.length} cannot be read.`);
}
console.log(`The packed package passed the check: ${named.length} manifest entries and ${files.length} source files.`);
