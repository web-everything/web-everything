/**
 * @file constellation-boundary.mjs — imports that cross the planned homes of this repository's files (#5482).
 *
 * we:config/constellation-ownership.json gives every file one home. This module counts the imports from a file of one
 * home into a file of another, per pair of homes, and refuses new ones in the blocked pairs.
 *
 * we:config/constellation-boundary-allowlist.json names the blocked pairs, each with exactly the imports that exist
 * today. The list can only shrink: a new import fails, a listed import that is gone fails, and an entry that is not in
 * the list on main fails too, so an import and its entry cannot arrive in the same change. All other pairs are counted
 * and never block. Imports in test files are counted apart and never block.
 *
 * Seen: the usual relative imports with a fixed text (static, re-export, `import('…')`, `require('…')`) in JS and TS files,
 * read by the reader the related-test selection already uses. A comment or text that looks like one counts too.
 * Not seen:
 *   - package names, path aliases, computed imports, and a route through a third home;
 *   - `import('…', { with: … })`, `import('…',)` with a trailing comma, and a comment before the path;
 *   - `import'…'` without a space, `/// <reference path>`, `require.resolve('…')` and `new URL('…', import.meta.url)`;
 *   - any other kind of file, such as the `.njk` and `.json` files that hold most definitions.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pinnedMergeBase } from '../readiness/test-selection.mjs';
import { classify } from './constellation-ownership.mjs';
import { readGit } from './proc-read.mjs';
import { isGraphSourceFile, resolvedImportsOf } from './related-test-selection.mjs';

export const OWNERSHIP_PATH = 'config/constellation-ownership.json';
export const ALLOWLIST_PATH = 'config/constellation-boundary-allowlist.json';

const SEPARATOR = ' -> ';
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Test code: a test file by name, or a file in a test, fixture or mock folder. */
export function isTestCode(path) {
  return /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(path) || /(?:^|\/)__(?:tests|fixtures|mocks)__\//.test(path) || path.startsWith('tests/');
}

/**
 * Every import between two homes, sorted. An untracked file without a home is left out: it gets one when it is added.
 * @param {{tracked: string[], untracked?: string[], readText: (path: string) => string|null, map: object}} input
 *   `readText` gives null for a listed file that is not there
 * @returns {{from: string, to: string, pair: string, test: boolean, line: number}[]}
 */
export function collectEdges({ tracked, untracked = [], readText, map }) {
  const fileSet = new Set([...tracked, ...untracked]);
  const imports = [];
  for (const from of fileSet) {
    if (!isGraphSourceFile(from)) continue;
    const text = readText(from);
    if (text === null) continue;
    for (const to of resolvedImportsOf(from, text, fileSet)) imports.push({ from, to, text });
  }

  const loose = new Set(untracked);
  const used = [...new Set(imports.flatMap(({ from, to }) => [from, to]))];
  const homes = new Map(classify(used.filter((path) => !loose.has(path)), map).files.map((file) => [file.path, file.destination]));
  for (const path of used.filter((file) => loose.has(file))) {
    try { homes.set(path, classify([path], map).files[0].destination); } catch { /* no home yet */ }
  }

  return imports
    .filter(({ from, to }) => homes.has(from) && homes.has(to) && homes.get(from) !== homes.get(to))
    .map(({ from, to, text }) => ({
      from, to, pair: homes.get(from) + SEPARATOR + homes.get(to), test: isTestCode(from),
      get line() { return importLine(from, to, text, fileSet); },
    }))
    .sort((a, b) => byText(a.from, b.from) || byText(a.to, b.to));
}

/** The line on which the import of `to` is complete. Only computed for a finding. */
function importLine(from, to, text, fileSet) {
  const lines = text.split('\n');
  const single = lines.findIndex((line) => resolvedImportsOf(from, line, fileSet).includes(to));
  if (single !== -1) return single + 1;
  return lines.findIndex((_, i) => resolvedImportsOf(from, lines.slice(0, i + 1).join('\n'), fileSet).includes(to)) + 1;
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
 * @returns {{kind: string, file: string, message: string}[]}
 */
export function checkEdges({ edges, pairs, mainPairs }) {
  const findings = [];
  const add = (kind, file, message) => findings.push({ kind, file, message });
  for (const [pair, listed] of Object.entries(pairs)) {
    const today = edges.filter((edge) => !edge.test && edge.pair === pair);
    const present = new Set(today.map(({ from, to }) => from + SEPARATOR + to));
    for (const edge of today) {
      if (listed.includes(edge.from + SEPARATOR + edge.to)) continue;
      add('constellation-boundary-new', edge.from,
        `${edge.from}:${edge.line} imports ${edge.to}, a new import from ${pair.replace(SEPARATOR, ' into ')}. These two parts will live in `
        + `different repositories (#5482). Remove the import, or move the shared part to the side of the importing file. Do not add it to `
        + `${ALLOWLIST_PATH}: that list can only shrink. If a file has the wrong home, correct ${OWNERSHIP_PATH}. `
        + 'A comment or text that looks like an import counts too; reword it.');
    }
    for (const entry of listed) {
      if (!present.has(entry)) {
        add('constellation-boundary-stale', entry.split(SEPARATOR)[0],
          `${ALLOWLIST_PATH} still lists "${entry}" under "${pair}", but that import is gone. Remove the entry (#5482).`);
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
 * The rule as check:standards runs it. A failure to look is a finding, never a clean result.
 * @param {string} root
 * @param {{base?: string|null}} [options] `base`: the commit to compare the list with, for tests
 */
export function scanConstellationBoundary(root, options = {}) {
  try {
    const { tracked, untracked, readText, readMain } = repositoryReader(root, options);
    const edges = collectEdges({ tracked, untracked, readText, map: JSON.parse(readFileSync(join(root, OWNERSHIP_PATH), 'utf8')) });
    const pairs = parseAllowlist(readFileSync(join(root, ALLOWLIST_PATH), 'utf8'));
    const mainText = readMain(ALLOWLIST_PATH);
    const findings = checkEdges({ edges, pairs, mainPairs: mainText === null ? null : parseAllowlist(mainText) });
    const counts = countPairs(edges.filter((edge) => !edge.test));
    const testCounts = countPairs(edges.filter((edge) => edge.test));
    const total = (byPair) => Object.values(byPair).reduce((sum, n) => sum + n, 0);
    const blocked = Object.keys(pairs).map((pair) => `${pair} ${counts[pair] ?? 0}`).join(', ');
    const others = Object.entries(counts).filter(([pair]) => !pairs[pair]).map(([pair, n]) => `${pair} ${n}`).join(', ');
    return {
      errors: findings.map(({ kind, file, message }) => ({ message, descriptor: { kind, file, fix: 'model' } })),
      counts, testCounts,
      message: `Imports between planned homes: ${total(counts)}, and ${total(testCounts)} in test files. Blocked: ${blocked || 'none'}. Counted only: ${others || 'none'}.`,
    };
  } catch (error) {
    const message = `Imports between planned homes could not be checked (#5482): ${error.message}`;
    return { errors: [{ message, descriptor: { kind: 'constellation-boundary-failed', file: ALLOWLIST_PATH } }], counts: {}, testCounts: {}, message };
  }
}
