#!/usr/bin/env node
// Refuses to publish a packed package that lacks a file it points to. Usage: check-packed-package.mjs <unpacked folder>
// The version must not be the placeholder 0.0.0 (a packed file is published without the package's `prepublishOnly`).
// It prints file names and counts only, never text from inside a file.
//
// Manifest fields checked: exports, imports, main, module, types, typings, typesVersions, bin, man, browser,
// directories.bin and directories.man. `exports` and `imports` must be in a form Node takes. In both, a key that ends in
// `/` or holds two `*` is refused, as is an empty list, and a target that ends in `/` or in a space, or holds `%`, `?`,
// `#`, a backslash, a control character or a part `.`, `..` or `node_modules`. Every `exports` target with `*` is refused,
// under any key. An `imports` key starting `#/` is refused: Node 22 does not load it, Node 26 does, and the package must
// work on both. A package name as an `imports` target is held to the same rules for its end, characters and parts, and is
// refused when it is a scope alone, as is a URL, a built-in module name or nothing. A target of an `imports` key with `*`
// must fit a packed file whose own name holds no `*`.
// Imports checked, read with TypeScript's parser from every .js .jsx .ts .tsx file and their m and c forms: import,
// export from, import(), require(), require.resolve(), import.meta.resolve(), new URL(…, import.meta.url),
// `declare module` of a path, and `/// <reference>` of a path; by a path or by the package's own name. An import that
// runs needs a file that can run; one for types only needs source or a declaration. `require.resolve()` and
// `import.meta.resolve()` run nothing, so they may also name a declaration. A computed name, a file the parser
// cannot read, and a source ending written in capitals are refused.
// Runtime self-imports check every reachable non-`types` target, respecting array order and `default` cutoffs.
// Conditions are considered possible independently; this does not choose a caller's active condition set.
//
// What is promised: in a package that passes, each path the check looks up is there, by the rules above and below. What
// is not: the check is no copy of Node's resolver, and that Node really loads an entry is shown only by loading it. The
// two lists below hold the forms known on 2026-12-26; they are not every form there is.
//
// Not checked: names of other packages and `#` names, also whether a package that `imports` names is there; `files`,
// the other `directories` and `scripts`; a `typesVersions` target with `*`; a JSDoc comment; a call written another way (`(require)(…)`, `require['resolve']`,
// `module['require']`, `import.meta['url']`, `new globalThis.URL`, a `require` under another name as from
// `createRequire`), `Worker`, `fetch` and files read by a built path; `@import` in a style sheet; that a .json file
// is JSON; types written in a script; a script that imports a .ts file (Node does not load that from an installed
// package) or a style sheet (bundlers take it, Node does not); a declaration as the file to run in `exports` or
// `imports`, unless source runs an import of it by the package's own name (right for a package of types only); any other file Node does not run, as `.css`, or `.ts` in an installed
// package, which the contracts package is made of, so it is never refused; an `.mjs` file behind `require`, which Node
// 22.1 does not load; conditions that shut each other out, as `{"import": {"require": …}}`, which nobody loads; which
// names a `*` of `imports` is asked with (one packed file has to fit); that a declaration which `require.resolve()` or
// `import.meta.resolve()` finds is then handed to something that runs it; which condition of `exports` or `imports` a caller
// takes, so an entry only for `import`, `require`, `types` or `browser` passes; a `null` in `exports` or `imports`, which
// shuts a name; a bundled `node_modules`; a declaration beside a runtime entry; that a path without an ending resolves in
// every Node mode; other capitals in a name where the file system ignores them; source that imports source, which Node
// does not load from an installed package; errors that are not of syntax, as a name declared twice; links and
// `publishConfig` (the publishing job holds those); a .json file imported without its attribute; `require` in a module;
// `import` in a .cjs file; a type import by the own name whose types are only under `require` or a word of its own.
//
// Refused although it may be right: an `exports` target with `*`, which Node fills in from a key with `*` and takes as
// written under any other key; `exports` or a subpath with only conditions of its own
// (`module-sync` and `node-addons` count as such); in `exports` or `imports`, a key that starts with `.` among
// conditions, a `%`, `?` or `#` in a target or a space at its end, a backslash or a control character in a target that
// starts with `./`, which Node reads past, an empty list, one Node skips in a list before a good one,
// a list in which one condition stands twice, where Node never reaches the second,
// a key that ends in `/` or holds two `*` beside good ones, which Node only passes over, and an `exports` key such as
// `./a/*/`, which Node does serve for a name with a `/` behind it; in `imports`, a built-in name
// under a condition Node does not use, a built-in name such as `fs` or `punycode` as a target, which `import` takes and
// `require` does not, and behind a package name a backslash, a control character or a part `.`, `..` or `node_modules`;
// a `main` without an ending;
// in source, `import { type A }` where only a declaration is there; a `require` that is a
// function's own parameter, with a computed name; a `require` inside `try`; a path with `?` or `%20`; `require` of a
// .json file without its ending or of a folder with its own `main`; a script that imports by a path only TypeScript or a
// bundler completes; a declaration that names `a.ts` where only `a.d.ts` is there; an old octal number; a very deeply
// bracketed expression.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { isBuiltin } from 'node:module';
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

/** The files that give the types of `from` without being it or adding an ending. */
const beside = from => [
  ...swapped(from, '.d.$1ts', '.$1ts'), ...(/\.jsx?$/.test(from) ? swapped(from, '.tsx') : []),
  // A declaration for another kind of file, as `a.d.css.ts` for `a.css`.
  ...(/\.([mc]?[jt]sx?|json)$/.test(from) ? [] : [from.replace(/\.([^./\\]+)$/, '.d.$1.ts')].filter(to => to !== from)),
];

/** Is there source or a declaration for a reference that is for types? A script without one does not count. */
const forTypes = from => [
  ...(TYPED.test(from) ? [from] : []), `${from}.ts`, `${from}.tsx`, `${from}.d.ts`,
  join(from, 'index.ts'), join(from, 'index.tsx'), join(from, 'index.d.ts'),
  ...beside(from),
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
// A part that steps away from where the path says. Node ignores capitals in `node_modules`.
const steps = path => path.split(/[/\\]/).some(part => ['.', '..', 'node_modules'].includes(part.toLowerCase()));
// A target is read as an address: `%`, `?`, `#`, a backslash, a control character or a space at the end can name
// another file than the one that is packed.
const odd = /[%?#\\\x00-\x1f]| $/;
const goodTarget = target => target.startsWith('./') && !steps(target.slice(2)) && !odd.test(target);
const goodValue = (value, other) => {
  if (value === null || value === undefined) return true;
  // Node loads no file or package named with a `/` behind it.
  if (typeof value === 'string') return !value.endsWith('/') && (goodTarget(value) || other(value));
  // Node takes an empty list as `null`.
  if (Array.isArray(value)) return value.length > 0 && value.every(entry => goodValue(entry, other));
  return typeof value === 'object'
    && Object.entries(value).every(([key, entry]) => !key.startsWith('.') && !listPlace(key) && goodValue(entry, other));
};
// Conditions that are all unknown words load for nobody, also one level down. In a list, one entry that loads is enough.
const knownAt = value => {
  if (Array.isArray(value)) return value.some(knownAt);
  if (value === null || typeof value !== 'object') return true;
  return Object.entries(value).some(([key, entry]) => (KNOWN.includes(key) || key.startsWith('types@')) && knownAt(entry));
};
const none = () => false;
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const keys = isObject(manifest.exports) ? Object.keys(manifest.exports) : [];
const bySubpath = keys.some(key => key.startsWith('.'));
/** The entries of `exports` by subpath, or of `imports`. Node finds no usual name by a key ending `/` or with two `*`. */
const goodEntry = ([key, value], named, other) => named(key)
  && !key.endsWith('/') && key.split('*').length <= 2 && goodValue(value, other) && knownAt(value);
/** The place of the first entry that is not good, counted from 1; 0 when all are. A place holds no text of the file. */
const badAt = (map, named, other) => Object.entries(map).findIndex(entry => !goodEntry(entry, named, other)) + 1;
const starred = value => (typeof value === 'string' ? value.includes('*') : Object.values(value ?? {}).some(starred));
const badExport = bySubpath
  ? badAt(manifest.exports, key => key === '.' || key.startsWith('./'), none)
  : 0;
const starredAt = bySubpath ? Object.values(manifest.exports).findIndex(starred) + 1 : 0;
const goodExports = !starred(manifest.exports) && (bySubpath
  ? badExport === 0
  : goodValue(manifest.exports, none) && knownAt(manifest.exports));
// A target of `imports` may also be another package: not a URL, a built-in module, nothing or a scope alone, and, like
// a path, without a part that steps away or a character of an address.
const packageName = target => target !== '' && !/^[./]|^@[^/]*$/.test(target) && !odd.test(target) && !steps(target)
  && !URL.canParse(target) && !isBuiltin(target);
const badImport = badAt(manifest.imports ?? {}, key => key.startsWith('#') && key !== '#' && !key.startsWith('#/'), packageName);

// Each entry is one target, how it must be there and, from `imports`, its key. `types` is a condition in `exports` and `imports` only.
const named = [];
const add = (value, kind, conditions = false, key = undefined) => {
  if (typeof value === 'string') named.push([value, kind, key]);
  else if (value && typeof value === 'object') {
    for (const [name, entry] of Object.entries(value)) {
      add(entry, conditions && /^types(@|$)/.test(name) ? 'types' : kind, conditions, key);
    }
  }
};
add(manifest.exports, 'file', true);
if (!named.length) stop('it names no `exports`.');
if (!goodExports || badImport) {
  const field = goodExports ? 'imports' : 'exports';
  // Of two faults in one map, the earlier entry is told.
  const place = goodExports ? badImport : Math.min(...[badExport, starredAt].filter(Boolean));
  const told = Number.isFinite(place) ? `\`${field}\`, entry ${place}` : `\`${field}\``;
  stop(`its \`exports\` or \`imports\` is not in a form Node takes (${told}).`);
}
const own = named.length;
for (const [key, value] of Object.entries(manifest.imports ?? {})) add(value, 'file', true, key);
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

const packed = readdirSync(root, { recursive: true })
  .filter(name => !name.split(sep).includes('node_modules') && isFile(join(root, name)));
/** Is there a packed file for a target with `*`? Each `*` stands for the same text, which may hold `/`. */
const fits = (target, kind) => {
  const [start, ...rest] = relative(root, resolve(root, target)).split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'));
  const shape = new RegExp(`^${start}(.+)${rest.join('(?:\\1)')}$`);
  // A file that is itself called `*` is not what a name asks for.
  return packed.some(name => !name.includes('*') && shape.test(name.split(sep).join('/')) && there([name, kind]));
};
const there = ([target, kind, key]) => {
  if (key?.includes('*') && target.includes('*')) return fits(target, kind);
  const path = resolve(root, target);
  if (kind === 'folder') return isFolder(path) && readdirSync(path).length > 0;
  if (kind === 'mapped') return forTypes(path);
  if (kind === 'run') return isFile(path) && !DECLARATION.test(path);
  return isFile(path) && (kind !== 'types' || TYPED.test(path) || forTypes(path));
};
const gone = named.filter(entry => !there(entry)).length;

const selfName = typeof manifest.name === 'string' ? manifest.name : undefined;
const isSelf = to => selfName !== undefined && (to === selfName || to.startsWith(`${selfName}/`));
/** Possible selections outside `types`: strings, null (blocked), or undefined (no matching condition). */
const runtimeTargets = value => {
  if (value === null || typeof value !== 'object') return new Set([value]);
  const targets = new Set();
  if (Array.isArray(value)) {
    // What the array gives when no entry has a target: null if one is blocked or there is none, else no match.
    let blocked = value.length === 0;
    let unmatched = !blocked;
    for (const entry of value) {
      const choices = runtimeTargets(entry);
      blocked ||= choices.has(null);
      unmatched &&= choices.has(undefined);
      for (const target of choices) if (typeof target === 'string') targets.add(target);
      // Node tries the next array entry only when this one has no target, not when its file cannot run.
      if (!choices.has(null) && !choices.has(undefined)) return targets;
    }
    if (blocked) targets.add(null);
    if (unmatched) targets.add(undefined);
    return targets;
  }
  for (const [key, entry] of Object.entries(value)) {
    if (/^types(@|$)/.test(key)) continue;
    const choices = runtimeTargets(entry);
    for (const target of choices) if (target !== undefined) targets.add(target);
    // A matching default stops at null too; an unmatched nested condition still allows the next key.
    if (key === 'default' && !choices.has(undefined)) return targets;
  }
  return targets.add(undefined);
};
/** A later runnable target cannot rescue a declaration that a runtime self-import may select. */
const runs = (value, lookedUp) => {
  const targets = [...runtimeTargets(value)].filter(target => typeof target === 'string');
  return targets.length > 0 && (lookedUp || targets.every(target => !DECLARATION.test(target)));
};
/** Does a target of this `exports` entry have types, looked for as for a path: the file or what stands beside it? */
const typedAt = value => {
  if (typeof value !== 'string') return value !== null && typeof value === 'object' && Object.values(value).some(typedAt);
  const path = resolve(root, value);
  return [...(TYPED.test(path) ? [path] : []), ...beside(path)].some(isFile);
};
/** Is this part of the package in `exports`, with what the reference needs? */
function exportsHold(to, kind) {
  const subpath = `.${to.slice(selfName.length)}`;
  const map = bySubpath ? manifest.exports : { '.': manifest.exports };
  // As Node does, the closest pattern counts: the longest part before the `*`, then the longest key.
  const [pattern] = Object.keys(map).filter(key => {
    const [start, end, more] = key.split('*');
    return end !== undefined && more === undefined && subpath.length >= start.length + end.length
      && subpath.startsWith(start) && subpath.endsWith(end);
  }).sort((a, b) => b.indexOf('*') - a.indexOf('*') || b.length - a.length);
  const entry = Object.hasOwn(map, subpath) ? map[subpath] : map[pattern];
  if (kind === 'effect') return entry !== null && entry !== undefined;
  return kind === 'types' ? typedAt(entry) : runs(entry, kind === 'lookup');
}

const KINDS = { '.tsx': ts.ScriptKind.TSX, '.jsx': ts.ScriptKind.JSX };
const literal = node => (node && ts.isStringLiteralLike(node) ? node.text : undefined);
const isMeta = node => node && ts.isMetaProperty(node) && node.keywordToken === ts.SyntaxKind.ImportKeyword;
const isMetaUrl = node => node && ts.isPropertyAccessExpression(node) && node.name.text === 'url' && isMeta(node.expression);

/** How a call takes a module name: `strict` calls must name it as written text, a `lookup` only gives its address. */
function loads(call) {
  const callee = call.expression;
  if (callee.kind === ts.SyntaxKind.ImportKeyword) return { strict: true };
  if (ts.isIdentifier(callee)) return callee.text === 'require' ? { strict: true } : undefined;
  if (!ts.isPropertyAccessExpression(callee)) return undefined;
  const of = callee.expression;
  const name = callee.name.text;
  if (name === 'resolve' && (isMeta(of) || (ts.isIdentifier(of) && of.text === 'require'))) return { strict: true, lookup: true };
  if (name !== 'require') return undefined;
  return { strict: ts.isIdentifier(of) && of.text === 'module' };
}

/** Each reference of a source file: the path as written (`undefined` when computed), and how it must be there. */
function references(source, declaration) {
  const found = [];
  const typed = !JS_ENDING.test(source.fileName);
  const module = (node, typesOnly, effect = false, lookup = false) => {
    const text = literal(node);
    // In a declaration, an import for its effect alone takes any file that is there.
    const kind = declaration && effect ? 'effect' : declaration || typesOnly ? 'types' : lookup ? 'lookup' : 'run';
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
      if (how && (how.strict || literal(node.arguments[0]) !== undefined)) module(node.arguments[0], false, false, how.lookup);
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
      if (kind === 'lookup' && isFile(from)) return false;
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
