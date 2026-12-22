#!/usr/bin/env node
/** Discover the one-hop spec-data readers on each run. No workflow consumes this yet.
 * Usage: spec-tests.mjs --list | --part=<i>/<N> [--root=<checkout>]
 * Incomplete or empty evidence is an error: callers must run the full suite instead.
 */
import { readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createPathScan } from './coverage-reach.mjs';
import { REPO_ROOT, listUnitTestFiles, loadTimings, assignByTime, ambiguousFilters } from './shard-assign.mjs';

const namesData = text => text.split(/\r?\n/).some(line => !/^\s*(?:\/\/|\*|\/\*)/.test(line) && line.includes('_data'));

/** Read every candidate and its direct dependencies; an opaque scan alone cannot prove readability. */
export function pickSpecTests(files, { repoRoot = REPO_ROOT, read = path => readFileSync(path, 'utf8') } = {}) {
  if (files.some(file => typeof file !== 'string' || !file || /\s/.test(file))) {
    throw new Error('spec-tests: whitespace or invalid test path; run the full suite');
  }
  const scan = createPathScan({ repoRoot });
  const cache = new Map();
  const mentions = file => {
    if (!cache.has(file)) cache.set(file, namesData(read(join(repoRoot, file))));
    return cache.get(file);
  };
  const picked = [];
  for (const file of files) {
    let selected = mentions(file) || /^src\/_data\/(?:[^/]+\/)*__tests__\//.test(file);
    for (const dep of scan(file).deps) {
      const direct = mentions(dep);
      selected ||= direct;
    }
    if (selected) picked.push(file);
  }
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
