/**
 * @file constellation-boundary.mjs — imports that cross the planned homes of this repository's files (#5482).
 *
 * we:config/constellation-ownership.json gives every file one home. This module counts the imports from a file of one
 * home into a file of another, per pair of homes, and refuses new ones in the blocked pairs.
 *
 * we:config/constellation-boundary-allowlist.json names the blocked pairs, each with exactly the imports that exist
 * today. The list can only shrink: a new import fails, a listed import that is gone fails, and an entry that is not in
 * the list on main fails too, so an import and its entry cannot arrive in the same change. All other pairs are counted
 * and never block. Imports in test code are counted apart and never block. Test code that other code imports, through any
 * number of steps, counts as other code.
 *
 * Seen: relative imports with a complete, fixed text (static, re-export, `import('…')`, `require('…')`, and the `mock` family
 * of vitest) in JS and TS files. `require` finds what Node finds: also `.json`, `.node` and folders. If the `main` of a
 * package.json is absolute or leaves the repository, what it names depends on where the repository stands. Then the index file of
 * its folder always counts, and also the file that `main` names here, if it is in the repository. A comment or text that looks
 * like an import counts too. In a call a fixed path counts whatever follows it, except what is named below. In a choice (`||`,
 * `??`, `&&`, `? :`) that starts with a fixed path, each next fixed path counts too, up to the first part that is none.
 * Not seen:
 *   - package names, path aliases, and a route through a third home;
 *   - computed imports: a template with `${…}`, a text that is joined with `+`, and a text with a `.` after it, such as a call
 *     that changes it; also with a `!`, a type of plain names or a closing bracket before that sign. Two cases are seen: if the
 *     fixed text before the first computed part has a `?` or `#`, the path before that mark is complete, whatever follows; and a
 *     text before a `+` that has the ending of a JS or TS file counts as the path of that file;
 *   - in a choice, what follows a part that is no fixed path, such as `import(on ? '…' : '…')`;
 *   - a path in the source that is absolute, or that leaves the repository and comes back by the name of its folder;
 *   - a path with other capitals than the file has, which loads only on a disk that does not tell them apart;
 *   - what Node reads if a package.json holds `main` twice or with an escape in the key: here `JSON.parse` decides, and Node has a
 *     reader of its own;
 *   - a path written with escapes (`\x2e`, `%2e`);
 *   - `/// <reference path>`, `require.resolve('…')`, `import.meta.resolve('…')`, `import.meta.glob('…')` and
 *     `new URL('…', import.meta.url)`;
 *   - `createRequire(…)('…')`, `require?.('…')` and `import.defer('…')`;
 *   - a path that holds a quote before its `?` or `#`, or that ends with another quote than it starts with;
 *   - a route through a linked folder, or through a link that is no JS or TS file;
 *   - any other kind of file, such as the `.njk` and `.json` files that hold most definitions.
 *
 * Only regular files of at most MAX_BYTES are read. A JS or TS file, or one of the two configuration files, that is something
 * else fails the check by name. So does a file with an import path of more than MAX_PATH characters: that path is not
 * followed. Messages never repeat what a malformed file holds.
 */
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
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
// A path from the folder of the repository that leads out of it.
const OUTSIDE = /^\.\.(?:\/|$)/;

// The longest path that is followed. No file has a longer one, and joining it takes ever more time per character.
const MAX_PATH = 4096;

/** Gives `path` back, or fails if it is too long to follow. */
function followed(path) {
  if (path.length > MAX_PATH) throw new Error(`has a path of more than ${MAX_PATH} characters, which is not followed`);
  return path;
}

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
      list ??= [...text.matchAll(mark)].map((match) => match.index);
      let [low, high] = [0, list.length];
      while (low < high) { const middle = (low + high) >> 1; if (list[middle] < from) low = middle + 1; else high = middle; }
      return list[low] ?? -Infinity;
    };
  };
  const [close, newline] = [places(/\*\//g), places(/\n/g)];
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

/**
 * Gives a function: the files that `require(path)` in `from` can give in Node: the file, the file with an ending, or the folder.
 * It is one file, or none, or two if a `main` depends on where the repository stands.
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
    folders.set(manifest, [file, (!file || depends) && index(folder)].filter(Boolean));
    return folders.get(manifest);
  };
  return (from, path) => {
    const base = posix.join(posix.dirname(from), path);
    // A path that ends in a slash, "." or ".." is always a folder.
    const file = !/(?:^|\/)\.{0,2}$/.test(path) && asFile(base);
    return file ? [file] : asFolder(base);
  };
}

/** The relative paths in `text` that are imported, each with its place. Backticks count only in a call: elsewhere they are prose. */
function* pathsIn(text, from) {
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

/** The files that `text`, the content of `from`, imports, each with the place in `text` of its first import. */
function importsOf(from, text, fileSet, resolveRequire) {
  const found = new Map();
  for (const { path, place, call } of pathsIn(text, from)) {
    const look = (spec) => {
      const files = call === 'require' ? resolveRequire(from, spec) : [];
      return files.length ? files : [resolveSpecifier(from, spec.replace(/^\.{1,2}$/, '$&/'), fileSet)].filter(Boolean);
    };
    // For `require` a "?" or "#" is first a part of the name; for every other form a query or fragment comes first.
    // An import drops tabs and line breaks.
    const file = followed(path).split(/[?#]/)[0].replace(/[\t\r\n]/g, '');
    const [one, other] = call === 'require' ? [path, file] : [file, path];
    const files = look(one);
    for (const to of files.length ? files : look(other)) if (to !== from && !found.has(to)) found.set(to, place);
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

/** Test code that other code imports, through any number of steps: each path with the files that lead to it. */
function testCodeInUse(imports, homes) {
  const targets = new Map();
  for (const { from, to } of imports) targets.set(from, [...(targets.get(from) ?? []), to]);
  const ways = new Map();
  const queue = [...targets.keys()].filter((path) => homes.has(path) && !isTestCode(path));
  for (const path of queue) {
    for (const to of targets.get(path) ?? []) {
      if (!isTestCode(to) || ways.has(to)) continue;
      ways.set(to, [...(ways.get(path) ?? []), path]);
      queue.push(to);
    }
  }
  return ways;
}

/**
 * Every import between two homes, sorted. An untracked file without a home is left out: it gets one when it is added. One
 * with two homes is a failure at that file, like a tracked one.
 * @param {{tracked: string[], untracked?: string[], readText: (path: string) => string|null, map: object, roots?: string[]}} input
 *   `readText` gives null for a listed file that is not there. `tracked` must hold only files that are there: a file that is
 *   deleted but still listed would count as imported. `roots`: the absolute path of the repository, for a package.json whose
 *   `main` is absolute; more than one if a link leads to it
 * @returns {{from: string, to: string, pair: string, test: boolean, way: string[], line: number}[]}
 *   `way`: for test code that other code imports, the files that lead to it
 */
export function collectEdges({ tracked, untracked = [], readText, map, roots = ['/'] }) {
  const fileSet = new Set([...tracked, ...untracked]);
  const imports = [];
  const resolveRequire = requireResolver(fileSet, readText, roots);
  for (const from of fileSet) {
    if (!isGraphSourceFile(from)) continue;
    const text = at(from, () => readText(from));
    if (text === null) continue;
    for (const [to, place] of at(from, () => importsOf(from, text, fileSet, resolveRequire))) imports.push({ from, to, text, place });
  }

  const loose = new Set(untracked);
  const used = [...new Set(imports.flatMap(({ from, to }) => [from, to]))];
  const homes = homesOf(used.filter((path) => !loose.has(path)), map);
  for (const path of used.filter((file) => loose.has(file))) {
    try { homes.set(path, classify([path], map).files[0].destination); } catch (error) {
      if (!error.message.startsWith('Unclassified path: ')) at(path, () => { throw error; });
    }
  }

  const ways = testCodeInUse(imports, homes);
  return imports
    .filter(({ from, to }) => homes.has(from) && homes.has(to) && homes.get(from) !== homes.get(to))
    .map(({ from, to, text, place }) => ({
      from, to, pair: homes.get(from) + SEPARATOR + homes.get(to), test: isTestCode(from) && !ways.has(from), way: ways.get(from) ?? [],
      // The line of the path. Only computed for a finding.
      get line() { return text.slice(0, place).split('\n').length; },
    }))
    .sort((a, b) => byText(a.from, b.from) || byText(a.to, b.to));
}

/** Number of imports per pair of homes, sorted by pair. */
export function countPairs(edges) {
  const counts = {};
  for (const { pair } of edges) counts[pair] = (counts[pair] ?? 0) + 1;
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => byText(a, b)));
}

function parseAllowlist(text) {
  const { pairs } = parseJson(text) ?? {};
  if (!pairs || typeof pairs !== 'object' || Array.isArray(pairs)
    || !Object.values(pairs).every((list) => Array.isArray(list) && list.every((entry) => typeof entry === 'string'))) {
    throw new Error(`${ALLOWLIST_PATH} must hold "pairs": an object with a list of "from -> to" texts per pair`);
  }
  return pairs;
}

/**
 * Compare today's imports with the list, and the list with the one on main.
 * @param {{edges: object[], pairs: Record<string, string[]>, mainPairs: Record<string, string[]>|null}} input
 *   `mainPairs` is null when main has no list yet
 *   `files` of a finding: the other files whose change can cause it, so that a run limited to one of them fails too
 * @returns {{kind: string, file: string, files?: string[], message: string}[]}
 */
export function checkEdges({ edges, pairs, mainPairs }) {
  const findings = [];
  const add = (kind, file, message, more = {}) => findings.push({ kind, file, message, ...more });
  for (const [pair, listed] of Object.entries(pairs)) {
    const today = edges.filter((edge) => !edge.test && edge.pair === pair);
    const present = new Set(today.map(({ from, to }) => from + SEPARATOR + to));
    for (const edge of today) {
      if (listed.includes(edge.from + SEPARATOR + edge.to)) continue;
      add('constellation-boundary-new', edge.from,
        `${edge.from}:${edge.line} imports ${edge.to}, a new import from ${pair.replace(SEPARATOR, ' into ')}. These two parts will live in `
        + `different repositories (#5482). Remove the import, or move the shared part to the side of the importing file. Do not add it to `
        + `${ALLOWLIST_PATH}: that list can only shrink. If a file has the wrong home, correct ${OWNERSHIP_PATH}. `
        + 'A comment or text that looks like an import counts too; reword it.'
        + (edge.way.length ? ` This test code counts because other code imports it: ${[...edge.way, edge.from].join(' > ')}.` : ''),
        { files: [...edge.way, edge.to, OWNERSHIP_PATH, ALLOWLIST_PATH] });
    }
    for (const entry of listed) {
      if (!present.has(entry)) {
        const [from, to] = entry.split(SEPARATOR);
        add('constellation-boundary-stale', from,
          `${ALLOWLIST_PATH} still lists "${entry}" under "${pair}", but that import is gone. Remove the entry (#5482).`,
          { files: [to, OWNERSHIP_PATH, ALLOWLIST_PATH] });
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

/** What stands at `path`, without following a link; null for nothing, and for a folder, which git lists only by its files. */
function lookAt(root, path) {
  try {
    const stat = lstatSync(join(root, path));
    return stat.isDirectory() ? null : stat;
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes(error.code)) return null;
    throw error;
  }
}

/** The text of a regular file of at most MAX_BYTES, or null if it is not there. Looks before it reads: a device or a pipe never ends. */
function readRegular(root, path) {
  const stat = lookAt(root, path);
  if (!stat) return null;
  if (stat.isSymbolicLink()) throw new Error('is a link; only a regular file is read');
  if (!stat.isFile()) throw new Error('is not a regular file');
  if (stat.size > MAX_BYTES) throw new Error(`has more than ${MAX_BYTES} bytes`);
  return readFileSync(join(root, path), 'utf8');
}

/** The text of a configuration file: it must be there, and no folder on the way to it may be a link either. */
function readConfig(root, path) {
  if (!lookAt(root, path)) throw new Error('is not there');
  if (realpathSync(join(root, path)) !== join(realpathSync(root), path)) throw new Error('is a link, or in a linked folder');
  return readRegular(root, path);
}

function repositoryReader(root, options) {
  const read = (args) => readGit(args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  const list = (...flags) => read(['ls-files', '-z', ...flags]).split('\0').filter(Boolean);
  // The commit that this change shares with main.
  const base = 'base' in options ? options.base : pinnedMergeBase({ runGit: read });
  return {
    roots: [root, realpathSync(root)],
    tracked: [...new Set(list())].filter((path) => at(path, () => lookAt(root, path))),
    untracked: list('--others', '--exclude-standard'),
    readText: (path) => readRegular(root, path),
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
 * @param {{base?: string|null}} [options] `base`: the commit to compare the list with, for tests
 */
export function scanConstellationBoundary(root, options = {}) {
  try {
    const { roots, tracked, untracked, readText, readMain } = repositoryReader(root, options);
    const map = at(OWNERSHIP_PATH, () => parseJson(readConfig(root, OWNERSHIP_PATH)));
    const edges = collectEdges({ tracked, untracked, readText, map, roots });
    const pairs = at(ALLOWLIST_PATH, () => parseAllowlist(readConfig(root, ALLOWLIST_PATH)));
    const mainText = readMain(ALLOWLIST_PATH);
    const findings = checkEdges({ edges, pairs, mainPairs: mainText === null ? null : at(ALLOWLIST_PATH, () => parseAllowlist(mainText)) });
    const counts = countPairs(edges.filter((edge) => !edge.test));
    const testCounts = countPairs(edges.filter((edge) => edge.test));
    const total = (byPair) => Object.values(byPair).reduce((sum, n) => sum + n, 0);
    const blocked = Object.keys(pairs).map((pair) => `${pair} ${counts[pair] ?? 0}`).join(', ');
    const others = Object.entries(counts).filter(([pair]) => !pairs[pair]).map(([pair, n]) => `${pair} ${n}`).join(', ');
    return {
      errors: findings.map(({ message, ...where }) => ({ message, descriptor: { ...where, fix: 'model' } })),
      counts, testCounts,
      message: `Imports between planned homes: ${total(counts)}, and ${total(testCounts)} in test files. Blocked: ${blocked || 'none'}. Counted only: ${others || 'none'}.`,
    };
  } catch (error) {
    const file = error.failedAt;
    const message = `Imports between planned homes could not be checked (#5482)${file ? `, at ${file}` : ''}: ${error.message}`;
    return { errors: [{ message, descriptor: { kind: 'constellation-boundary-failed', ...(file ? { file } : {}) } }], counts: {}, testCounts: {}, message };
  }
}
