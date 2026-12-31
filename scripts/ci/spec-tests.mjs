#!/usr/bin/env node
/** Picks the tests of the two light CI tiers.
 * --tier=spec (default): the tests that name spec data, themselves or in a file they name directly. This saves time; it is not proof. A test that reads spec data in any other way is left out on purpose, and the full run covers it: in the merge group, or on main where the group runs the standards tier. So a merge group must never use this list. Do not add loading forms here.
 * --tier=standards: see pickStandardsTests. A merge group may use it; the full suite then runs on main.
 * Usage: spec-tests.mjs --list | --part=<i>/<N> [--tier=spec|standards] [--root=<checkout>]
 * Incomplete or empty evidence is an error: callers must run the full suite instead.
 */
import { readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createPathScan } from './coverage-reach.mjs';
import { REPO_ROOT, listUnitTestFiles, loadTimings, assignByTime, ambiguousFilters } from './shard-assign.mjs';

export function pickSpecTests(files, { repoRoot = REPO_ROOT, read = path => readFileSync(path, 'utf8') } = {}) {
  if (files.some(file => typeof file !== 'string' || !file || /\s/.test(file))) {
    throw new Error('spec-tests: whitespace or invalid test path; run the full suite');
  }
  const scan = createPathScan({ repoRoot });
  const names = file => read(join(repoRoot, file)).includes('_data');
  const picked = files.filter(file => file.startsWith('src/_data/') || [file, ...scan(file).deps].some(names));
  if (!picked.length) throw new Error('spec-tests: empty spec test list; run the full suite');
  if (ambiguousFilters(picked, files).length) throw new Error('spec-tests: ambiguous test filters; run the full suite');
  return [...new Set(picked)].sort();
}

/**
 * STANDARDS TIER. Every unit test vitest finds outside the delivery tools' folders, plus the few tests inside
 * scripts/ that check the standards' own files and that `check:standards` does not cover.
 */
const TOOL_TEST_FOLDERS = /^(?:scripts|skills-src|bun-trial)\//;
export const STANDARDS_OWN_SCRIPT_TESTS = Object.freeze([
  'scripts/__tests__/backlog-resolved-split.test.mjs', // reads page templates
  'scripts/__tests__/browser-test-folders.test.mjs', // the folders of the browser tests
  'scripts/__tests__/element-member-name-conformance.test.mjs', // block data: element member names
  'scripts/__tests__/expression-text-contract.test.mjs', // the expression description template
  'scripts/__tests__/intents-plugs-fold-acceptance.test.mjs', // intent and plug data
  'scripts/__tests__/intents-plugs-fold-contracts.test.mjs', // plug data
  'scripts/__tests__/plug-summary-markup.test.mjs', // only safe markup in plug data and descriptions
  'scripts/__tests__/repo-scan-tests.test.mjs', // a new test that reads the whole repository must be registered
  'scripts/__tests__/testing-notes-advisory.test.mjs', // the anchors AGENTS.md points to
  'scripts/__tests__/undeclared-deps.test.mjs', // imports of the code under src/
  'scripts/ci/__tests__/shard-assign.test.mjs', // a removed test needs its line in removed-tests.json
  'scripts/gen-wrapper/__tests__/genWrapper.test.mjs', // custom-elements.json and block data give working wrappers
  'scripts/lib/__tests__/could-let-somebody-in.test.mjs', // names refused anywhere in the tree
  'scripts/lib/__tests__/hermetic-test-scan.test.mjs', // live reads in any test file
  'scripts/readiness/__tests__/forge-flagged-name-rule.test.mjs', // content of any file with a credential-like name
  'scripts/readiness/__tests__/forge-key-structure-tracked.test.mjs', // custom-elements.json holds no key-like data
]);

export function pickStandardsTests(files) {
  if (!Array.isArray(files) || files.some(file => typeof file !== 'string' || !file || /\s/.test(file))) {
    throw new Error('spec-tests: whitespace or invalid test path; run the full suite');
  }
  const own = files.filter(file => !TOOL_TEST_FOLDERS.test(file));
  // An odd listing (a broken discovery, a renamed folder) must not pass as "these are all the tests".
  for (const tree of ['blocks/', 'conformance-vectors/', 'src/']) {
    if (!own.some(file => file.startsWith(tree))) throw new Error(`spec-tests: no test found under ${tree}; run the full suite`);
  }
  const missing = STANDARDS_OWN_SCRIPT_TESTS.filter(test => !files.includes(test));
  if (missing.length) throw new Error(`spec-tests: missing ${missing.join(', ')}; run the full suite`);
  const picked = [...own, ...STANDARDS_OWN_SCRIPT_TESTS];
  if (ambiguousFilters(picked, files).length) throw new Error('spec-tests: ambiguous test filters; run the full suite');
  return [...new Set(picked)].sort();
}

export async function main(argv) {
  const roots = argv.filter(arg => arg.startsWith('--root='));
  const modes = argv.filter(arg => arg === '--list' || arg.startsWith('--part='));
  const tiers = argv.filter(arg => arg.startsWith('--tier='));
  if (roots.length > 1 || modes.length !== 1 || argv.length !== roots.length + modes.length + tiers.length
    || tiers.length > 1 || tiers.some(arg => arg !== '--tier=spec' && arg !== '--tier=standards') || roots.some(arg => arg === '--root=')) {
    throw new Error('spec-tests: use --list or --part=<i>/<N> [--tier=spec|standards] [--root=<checkout>]; run the full suite on failure');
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
  let selected = tiers[0] === '--tier=standards' ? pickStandardsTests(files) : pickSpecTests(files, { repoRoot });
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
