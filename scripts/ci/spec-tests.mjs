#!/usr/bin/env node
/** Picks the tests that name spec data, themselves or in a file they name directly. This saves time; it is not proof. A test that reads spec data in any other way is left out on purpose, and the full run in the merge group covers it. So a merge group must never use this list. Do not add loading forms here.
 * Usage: spec-tests.mjs --list | --part=<i>/<N> [--root=<checkout>]
 * Incomplete or empty evidence is an error: callers must run the full suite instead.
 */
import { readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createPathScan } from './coverage-reach.mjs';
import { REPO_ROOT, listUnitTestFiles, loadTimings, liveTimings, assignByTime, ambiguousFilters } from './shard-assign.mjs';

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
    selected = assignByTime(selected, liveTimings(loadTimings(join(repoRoot, 'scripts/ci/test-timings.json')).unit, repoRoot), part.total)[part.index - 1];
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
