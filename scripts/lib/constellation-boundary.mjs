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
 * Seen: relative imports with a fixed text (static, re-export, `import('…')`, `require('…')`) in JS and TS files. The reader
 * of the related-test selection finds the usual forms; FIXED_IMPORT below adds the rare ones. A comment or text that looks
 * like an import counts too.
 * Not seen:
 *   - package names, path aliases, computed imports, and a route through a third home;
 *   - a path written with escapes (`\x2e`, `%2e`);
 *   - `/// <reference path>`, `require.resolve('…')`, `import.meta.resolve('…')`, `import.meta.glob('…')` and
 *     `new URL('…', import.meta.url)`;
 *   - `createRequire(…)('…')`, `require?.('…')`, `import(('…'))` and `import.defer('…')`;
 *   - any other kind of file, such as the `.njk` and `.json` files that hold most definitions.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pinnedMergeBase } from '../readiness/test-selection.mjs';
import { classify } from './constellation-ownership.mjs';
import { readGit } from './proc-read.mjs';
import { isGraphSourceFile, resolveSpecifier, resolvedImportsOf } from './related-test-selection.mjs';

export const OWNERSHIP_PATH = 'config/constellation-ownership.json';
export const ALLOWLIST_PATH = 'config/constellation-boundary-allowlist.json';

const SEPARATOR = ' -> ';
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// Blanks and comments that may stand between the parts of an import.
const GAP = String.raw`(?:\s|\/\*[^*]*\*+(?:[^/*][^*]*\*+)*\/|\/\/[^\n]*\n)*`;
// Every import with a fixed relative path. Unlike the shared reader it allows no blank, a comment, and more after the path.
// Backticks count only inside `import(…)` and `require(…)`: after a bare "from" they are prose in a comment, never an import.
const FIXED_IMPORT = new RegExp(String.raw`\b(?:(?:from|import)${GAP}(?!\x60)|(?:import|require)${GAP}\(${GAP})(['"\x60])(\.{1,2}/[^'"\x60\n]*)\1`, 'g');

/** The files that `text`, the content of `from`, imports: what the shared reader finds, and the forms it does not read. */
function importsOf(from, text, fileSet) {
  const found = new Set(resolvedImportsOf(from, text, fileSet));
  for (const [, , path] of text.matchAll(FIXED_IMPORT)) {
    const to = resolveSpecifier(from, path.split(/[?#]/)[0], fileSet);
    if (to && to !== from) found.add(to);
  }
  return found;
}

/** Run `read`; a failure carries the file at which it happened. */
function at(file, read) {
  try { return read(); } catch (error) { throw Object.assign(new Error(error.message, { cause: error }), { failedAt: error.failedAt ?? file }); }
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
 * @param {{tracked: string[], untracked?: string[], readText: (path: string) => string|null, map: object}} input
 *   `readText` gives null for a listed file that is not there
 * @returns {{from: string, to: string, pair: string, test: boolean, way: string[], line: number}[]}
 *   `way`: for test code that other code imports, the files that lead to it
 */
export function collectEdges({ tracked, untracked = [], readText, map }) {
  const fileSet = new Set([...tracked, ...untracked]);
  const imports = [];
  for (const from of fileSet) {
    if (!isGraphSourceFile(from)) continue;
    const text = at(from, () => readText(from));
    if (text === null) continue;
    for (const to of importsOf(from, text, fileSet)) imports.push({ from, to, text });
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
    .map(({ from, to, text }) => ({
      from, to, pair: homes.get(from) + SEPARATOR + homes.get(to), test: isTestCode(from) && !ways.has(from), way: ways.get(from) ?? [],
      get line() { return importLine(from, to, text, fileSet); },
    }))
    .sort((a, b) => byText(a.from, b.from) || byText(a.to, b.to));
}

/** The line on which the path of the import of `to` stands. Only computed for a finding. */
function importLine(from, to, text, fileSet) {
  const lines = text.split('\n');
  const single = lines.findIndex((line) => importsOf(from, line, fileSet).has(to));
  if (single !== -1) return single + 1;
  return lines.findIndex((_, i) => importsOf(from, lines.slice(0, i + 1).join('\n'), fileSet).has(to)) + 1;
}

/** Number of imports per pair of homes, sorted by pair. */
export function countPairs(edges) {
  const counts = {};
  for (const { pair } of edges) counts[pair] = (counts[pair] ?? 0) + 1;
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => byText(a, b)));
}

function parseAllowlist(text) {
  const { pairs } = JSON.parse(text);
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

function repositoryReader(root, options) {
  const read = (args) => readGit(args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  const list = (...flags) => read(['ls-files', '-z', ...flags]).split('\0').filter(Boolean);
  // The commit that this change shares with main.
  const base = 'base' in options ? options.base : pinnedMergeBase({ runGit: read });
  return {
    tracked: [...new Set(list())],
    untracked: list('--others', '--exclude-standard'),
    readText(path) {
      try { return readFileSync(join(root, path), 'utf8'); } catch (error) {
        if (['ENOENT', 'ENOTDIR', 'EISDIR'].includes(error.code)) return null;
        throw error;
      }
    },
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
    const { tracked, untracked, readText, readMain } = repositoryReader(root, options);
    const map = at(OWNERSHIP_PATH, () => JSON.parse(readFileSync(join(root, OWNERSHIP_PATH), 'utf8')));
    const edges = collectEdges({ tracked, untracked, readText, map });
    const pairs = at(ALLOWLIST_PATH, () => parseAllowlist(readFileSync(join(root, ALLOWLIST_PATH), 'utf8')));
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
