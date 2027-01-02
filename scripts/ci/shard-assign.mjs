#!/usr/bin/env node
/**
 * @file shard-assign.mjs — card 11 (perf sweep 2026-10-07): assign test files to CI shards by MEASURED time.
 *
 * Why: vitest's own `--shard=i/N` splits by file count/hash, blind to cost, so unit shard 3 ran 6.4-6.9 min against
 * 3.0-5.0 for the others and the soak shards ran 4.9-13.4 min. Here each file carries a measured duration
 * (`scripts/ci/test-timings.json`) and a greedy longest-processing-time-first pass hands the next-heaviest file to
 * the lightest shard, which keeps the shards within about one file's cost of each other.
 *
 * Every file still lands in exactly ONE shard (the guard below proves it), so which tests run is unchanged and the
 * merged coverage is unchanged — only WHERE they run moves.
 *
 * New files: a file with no stored timing gets the MEDIAN of the stored timings for its suite (most test files are
 * small, so the median is a fair guess), so a brand-new test lands in a shard automatically with no list to edit.
 * The weekly bot (`.github/workflows/ci-timings-refresh.yml`) owns this shared map; PR authors leave it
 * to the bot: a PR check (scripts/ci/check-timings-bot-only.mjs) fails any non-bot PR that edits it, and --update
 * refuses to write outside that workflow. The bot refreshes from real CI data; a stale table only costs balance, never
 * correctness.
 *
 * CLI:
 *   node scripts/ci/shard-assign.mjs --suite=unit|soak --shard=<i>/<N>    one file per line, repo-relative
 *   node scripts/ci/shard-assign.mjs --suite=unit --group=covered|nocov --shard=<i>/<N>
 *                                    card 12: `covered` = tests that can reach a coverage-counted file, balanced over
 *                                    N shards; `nocov` = the rest (scripts/** tests that never load one), which CI
 *                                    runs WITHOUT --coverage (see coverage-reach.mjs). Use --shard=1/1 for nocov.
 *   node scripts/ci/shard-assign.mjs --suite=unit|soak|integration --update=<vitest-json>[,<vitest-json>...]
 *                                    rewrite that suite's timings from vitest `--reporter=json` reports
 *                                    (the CI shards upload theirs as `timing-<suite>-<shard>` artifacts)
 */

import { readFileSync, writeFileSync, existsSync, realpathSync, mkdtempSync, symlinkSync, rmSync, openSync, fstatSync, lstatSync, readSync, closeSync, constants } from 'node:fs';
import { basename, dirname, isAbsolute, join, normalize, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(HERE, '..', '..');
export const TIMINGS_FILE = join(HERE, 'test-timings.json');

/** Timings are portable POSIX repository-relative filenames, never checkout paths. */
export function assertTimingKeys(timings) {
  for (const map of [timings.unit ?? {}, timings.soak ?? {}, timings.integration ?? {}]) {
    for (const key of Object.keys(map)) {
      if (!key || key.includes('\\') || /^[A-Za-z]:/.test(key) || key.split('/').some(part => !part || part === '.' || part === '..')) {
        throw new Error('Invalid timing key: expected a repository-relative filename without parent traversal. Regenerate timings from reports in the matching checkout.');
      }
    }
  }
}

/**
 * The text of the regular file at `path` of at most `limit` bytes, or undefined for anything else. A link at `path` is
 * not followed, and nothing is read unless `allowed` answers yes. It is given the stat of the opened file, so that it can
 * tell whether a path still leads to that file, and the open descriptor.
 */
export function readBounded(path, limit, read = readSync, allowed = () => true) {
  let fd;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const stat = fstatSync(fd);
    if (stat.isFile() && stat.size <= limit && allowed(stat, fd)) {
      // Read into a buffer of the size just checked, so a file that grows cannot make the read larger.
      const buffer = Buffer.alloc(stat.size);
      let length = 0;
      let got;
      while (length < buffer.length && (got = read(fd, buffer, length, buffer.length - length, null)) > 0) length += got;
      return buffer.toString('utf8', 0, length);
    }
  } catch { /* the caller says what was not readable */ } finally {
    if (fd !== undefined) closeSync(fd);
  }
  return undefined;
}

export const COMMITTED_LIMIT = 1024 * 1024;

/** True when a step of the way is simply not there; a link, also one that leads nowhere, is something there. */
function isAbsent(root, name) {
  let at = root;
  for (const part of name.split('/')) {
    at = join(at, part);
    try { if (lstatSync(at).isSymbolicLink()) return false; } catch (error) { return error.code === 'ENOENT'; }
  }
  return false;
}

/** A name that stands for a file below the folder it is joined to: not absolute, and not one that climbs out. */
function assertWithin(name) {
  if (isAbsolute(name) || normalize(name).split(sep)[0] === '..') {
    throw new Error(`${name}: is not a file within the checkout`);
  }
}

const READ_TRIES = 3;

/** A committed file of the checkout, parsed; an error says which file, and which line if the parser gives one. */
export function readCommitted(root, name, parse) {
  assertWithin(name);
  const path = join(root, name);
  // The file must stand at its own path in the checkout, and that path must lead to the file that was opened. These
  // are separate lookups: folders that are swapped again and again during the check are not covered.
  let replaced;
  const inPlace = (opened, fd) => {
    if (realpathSync(path) !== join(realpathSync(root), name)) return false;
    const there = lstatSync(path);
    if (there.dev === opened.dev && there.ino === opened.ino) return true;
    replaced = fstatSync(fd).nlink === 0; // the opened file has no name left: another one was put in its place
    return false;
  };
  // A writer that renames a new file over this one (a refresh, a checkout) is no fault: open and check again.
  let text;
  for (let tries = 0; tries < READ_TRIES; tries += 1) {
    replaced = false;
    text = readBounded(path, COMMITTED_LIMIT, readSync, inPlace);
    if (!replaced) break;
  }
  if (text === undefined) {
    if (replaced) throw new Error(`${name}: was replaced while it was read`);
    throw new Error(`${name}: ${isAbsent(root, name)
      ? 'ENOENT, it is not there'
      : `must be a readable regular file of at most ${COMMITTED_LIMIT} bytes, not a link and not in a linked folder`}`);
  }
  try { return parse(text); } catch (error) {
    const line = error.mark?.line; // only the YAML parser gives a place
    throw new Error(`${name}: cannot be parsed${line === undefined ? '' : ` at line ${line + 1}`}`);
  }
}

/** `root` is the folder within which no link is taken; by default only the file itself is looked at. */
export function loadTimings(file = TIMINGS_FILE, root = dirname(file)) {
  const name = relative(root, file);
  assertWithin(name);
  if (isAbsent(root, name)) return { unit: {}, soak: {}, integration: {} };
  const parsed = readCommitted(root, name, JSON.parse);
  assertTimingKeys(parsed);
  return { unit: parsed.unit ?? {}, soak: parsed.soak ?? {}, integration: parsed.integration ?? {} };
}

export function median(values) {
  if (!values.length) return 1;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/**
 * Greedy longest-first assignment. `files` are repo-relative; `timings` maps file -> seconds (a missing file gets
 * the median of `timings`). Returns an array of `total` arrays (shard index 0-based), each sorted by name.
 * Deterministic: ties break by file name, then lowest shard index.
 */
export function assignByTime(files, timings, total) {
  if (!Number.isInteger(total) || total < 1) throw new Error(`shard-assign: total must be a positive integer, got "${total}"`);
  const fallback = median(Object.values(timings));
  const cost = (f) => (Number.isFinite(timings[f]) ? timings[f] : fallback);
  const sorted = [...new Set(files)].sort((a, b) => cost(b) - cost(a) || (a < b ? -1 : 1));
  const shards = Array.from({ length: total }, () => ({ load: 0, files: [] }));
  for (const f of sorted) {
    let best = shards[0];
    for (const s of shards) if (s.load < best.load) best = s;
    best.load += cost(f);
    best.files.push(f);
  }
  return shards.map((s) => s.files.sort());
}

/** Slowest shard relative to the mean, using the assignment's median fallback. */
export function balanceRatio(shards, timings) {
  const fallback = median(Object.values(timings));
  const loads = shards.map(files => files.reduce((sum, file) => sum + (Number.isFinite(timings[file]) ? timings[file] : fallback), 0));
  const mean = loads.reduce((sum, load) => sum + load, 0) / loads.length;
  if (!Number.isFinite(mean) || mean <= 0) throw new Error('Cannot measure balance without positive shard loads');
  return Math.max(...loads) / mean;
}

export function predictedBalance(files, timings, total) {
  // Without measurements the median fallback makes every shard look equal; refuse that false pass.
  const measured = files.filter((f) => Number.isFinite(timings[f]) && timings[f] >= 0).length;
  if (files.some((f) => Number.isFinite(timings[f]) && timings[f] < 0)) throw new Error('shard-assign: negative timing in the stored map; regenerate timings');
  if (!files.length || measured < files.length) {
    throw new Error(`shard-assign: only ${measured}/${files.length} files have measured timings (every file needs one); refresh timings before trusting a balance check`);
  }
  const shards = assignByTime(files, timings, total);
  if (shards.some((shard) => !shard.length)) throw new Error('shard-assign: the assignment leaves a shard empty, which CI rejects');
  return balanceRatio(shards, timings);
}

export function staleRatio(files, oldTimings, newTimings, total) {
  return balanceRatio(assignByTime(files, oldTimings, total), newTimings);
}

export function parseShardArg(argv) {
  const hit = argv.find((a) => a.startsWith('--shard='));
  const m = hit && /^--shard=(\d+)\/(\d+)$/.exec(hit);
  if (!m) throw new Error('usage: shard-assign.mjs --suite=unit|soak --shard=<i>/<N>');
  const shard = Number(m[1]);
  const total = Number(m[2]);
  if (shard < 1 || shard > total) throw new Error(`shard-assign: --shard index must be 1..${total}, got ${shard}`);
  return { shard, total };
}

/** Every unit-suite test file, repo-relative with posix separators, resolved by vitest itself from vitest.config.ts. */
export async function listUnitTestFiles(repoRoot = REPO_ROOT) {
  return listTestFiles(repoRoot);
}

/** Discover a configured suite without executing tests or setup hooks. */
export async function listTestFiles(repoRoot = REPO_ROOT, configFile = 'vitest.config.ts') {
  const { createVitest } = await import('vitest/node');
  // An ESM wrapper uses Vite's native ESM config loading. Its CommonJS loader
  // realpaths the config via ancestor-by-ancestor lstat, crossing host lane roots
  // even though discovery only needs files inside this repository.
  const scratch = mkdtempSync(join(tmpdir(), 'shard-inventory-'));
  let ctx;
  try {
    const config = join(scratch, 'vitest.config.mts');
    symlinkSync(join(repoRoot, 'node_modules'), join(scratch, 'node_modules'), 'dir');
    writeFileSync(join(scratch, 'package.json'), JSON.stringify({ type: 'module', workspaces: [] }));
    writeFileSync(config, `export { default } from ${JSON.stringify(join(repoRoot, configFile))};\n`);
    // Isolate Vite's workspace/config searches in scratch; glob the real repo via
    // test.dir using its unchanged include/exclude rules. No tests execute here.
    ctx = await createVitest('test', { watch: false, run: true, root: scratch, dir: repoRoot, config, setupFiles: [], globalSetup: [], reporters: [] }, {
      server: { watch: null },
      css: { postcss: {} },
    });
    const pairs = await ctx.globTestFiles([]);
    return pairs.map((p) => relative(repoRoot, Array.isArray(p) ? p[1] : p).split(sep).join('/')).sort();
  } finally {
    try { await ctx?.close(); }
    finally { rmSync(scratch, { recursive: true, force: true }); }
  }
}

/**
 * vitest takes file arguments as SUBSTRING filters, so a filter that is also a substring of another file's path
 * (`a.test.ts` vs `a.test.tsx`) would silently run that other file in this shard too. Returns the offending pairs.
 */
export function ambiguousFilters(shardFilesList, allFiles) {
  const bad = [];
  for (const f of shardFilesList) for (const other of allFiles) if (other !== f && other.includes(f)) bad.push([f, other]);
  return bad;
}

/** Fold vitest `--reporter=json` reports into `{ repoRelativeFile: seconds }` (largest sample wins per file). */
export function timingsFromReports(reports, repoRoot = REPO_ROOT) {
  const out = {};
  // Resolve existing filesystem aliases before checking containment (e.g. a temp
  // directory reached through a symlink). Missing historical paths remain lexical.
  const root = existsSync(repoRoot) ? realpathSync(repoRoot) : resolve(repoRoot);
  for (const report of reports) {
    for (const r of report.testResults ?? []) {
      const filename = resolve(repoRoot, r.name);
      const canonical = existsSync(filename) ? realpathSync(filename)
        : existsSync(dirname(filename)) ? join(realpathSync(dirname(filename)), basename(filename)) : filename;
      const rel = relative(root, canonical).split(sep).join('/');
      assertTimingKeys({ unit: { [rel]: 0 } });
      const secs = Math.max(0, (r.endTime - r.startTime) / 1000);
      if (Number.isFinite(secs)) out[rel] = Math.max(out[rel] ?? 0, Math.round(secs * 100) / 100);
    }
  }
  return out;
}

/** Shared --update format: replace one suite, preserve the others, and sort file keys. */
export function formatUpdatedTimings(all, suite, timings) {
  const sorted = Object.fromEntries(Object.entries(timings).sort(([a], [b]) => (a < b ? -1 : 1)));
  assertTimingKeys({ ...all, [suite]: sorted });
  const text = `${JSON.stringify({ _doc: 'Measured seconds per test file, used by scripts/ci/shard-assign.mjs to balance CI shards. The weekly ci-timings-refresh bot owns this file; PRs never edit it.', unit: {}, soak: {}, integration: {}, ...all, [suite]: sorted }, null, 1)}\n`;
  const bytes = Buffer.byteLength(text, 'utf8');
  if (bytes > COMMITTED_LIMIT) {
    throw new Error(`the timings would be ${bytes} bytes, more than the ${COMMITTED_LIMIT} bytes that can be read back`);
  }
  return text;
}

/** Only the weekly bot workflow owns the persisted sharding measurements. */
export function assertTimingsWriter(env = process.env) {
  if (env.GITHUB_ACTIONS !== 'true' || env.GITHUB_WORKFLOW !== 'Refresh CI test timings') {
    throw new Error('The weekly bot owns scripts/ci/test-timings.json; PRs never edit it. Only .github/workflows/ci-timings-refresh.yml may write it.');
  }
}

async function main(argv) {
  const suite = (argv.find((a) => a.startsWith('--suite=')) ?? '').slice('--suite='.length);
  if (!['unit', 'soak', 'integration'].includes(suite)) throw new Error('usage: shard-assign.mjs --suite=unit|soak (--shard=<i>/<N> | --update=<json,...>); --suite=integration --update=<json,...>');

  const update = argv.find((a) => a.startsWith('--update='));
  if (suite === 'integration' && (!update || argv.some(a => a.startsWith('--shard=') || a.startsWith('--group=')))) {
    throw new Error('shard-assign: --suite=integration requires --update=<json> and forbids --shard/--group');
  }
  if (update) {
    assertTimingsWriter();
    if (!update.slice('--update='.length)) throw new Error('shard-assign: --update requires a JSON report path');
    const reports = update.slice('--update='.length).split(',').filter(Boolean).map((p) => JSON.parse(readFileSync(p, 'utf8')));
    const all = loadTimings();
    const timings = timingsFromReports(reports);
    // An empty or malformed report must never wipe populated timings.
    const wellFormed = reports.every((r) => Array.isArray(r?.testResults) && r.testResults.every((t) =>
      t && typeof t.name === 'string' && Number.isFinite(t.startTime) && Number.isFinite(t.endTime) && t.endTime >= t.startTime));
    if (!wellFormed || !Object.keys(timings).length) {
      throw new Error('shard-assign: --update reports hold no timed test files; refusing to overwrite existing timings');
    }
    writeFileSync(TIMINGS_FILE, formatUpdatedTimings(all, suite, timings));
    process.stdout.write(`updated ${suite}: ${Object.keys(timings).length} files\n`);
    return 0;
  }

  const balance = argv.includes('--balance');
  if (balance && suite !== 'unit') throw new Error('--balance only applies to --suite=unit');
  const { shard, total } = balance
    ? { total: Number((argv.find(a => a.startsWith('--total=')) ?? '').slice(8)) }
    : parseShardArg(argv);
  if (!Number.isSafeInteger(total) || total < 1) throw new Error('--total must be a positive integer');
  if (suite === 'soak') {
    if (argv.some((a) => a.startsWith('--group='))) throw new Error('shard-assign: --group only applies to --suite=unit');
    // Use the soak runner's policy, including its exclusive baseline shard.
    const { shardFiles } = await import('../conveyor/soak/shard-files.mjs');
    const mine = shardFiles({ shard, total });
    if (mine.some((f) => /\s/.test(f))) throw new Error('shard-assign: a test path contains whitespace; the workflow cannot pass it as a filter');
    process.stdout.write(mine.length ? `${mine.join('\n')}\n` : '');
    return 0;
  }
  let files = await listUnitTestFiles();
  const group = (argv.find((a) => a.startsWith('--group=')) ?? '').slice('--group='.length);
  if (group && suite !== 'unit') throw new Error('shard-assign: --group only applies to --suite=unit');
  if (group && group !== 'covered' && group !== 'nocov') throw new Error('shard-assign: --group must be covered or nocov');
  const universe = files;
  if (group) {
    const { classifyTests } = await import('./coverage-reach.mjs');
    const split = await classifyTests(files);
    files = split[group];
  }
  if (balance) {
    const limit = Number((argv.find(a => a.startsWith('--max-ratio=')) ?? '--max-ratio=1.2').slice(12));
    if (!Number.isFinite(limit) || limit < 1) throw new Error('--max-ratio must be finite and at least 1');
    // The balance check must not pass an assignment CI's shard command would reject.
    const bad = ambiguousFilters(files, universe);
    if (bad.length) throw new Error(`shard-assign: filter is a substring of another test path: ${bad.map(([a, b]) => `${a} in ${b}`).join('; ')}`);
    if (files.some((f) => /\s/.test(f))) throw new Error('shard-assign: a test path contains whitespace; the workflow cannot pass it as a filter');
    const ratio = predictedBalance(files, loadTimings().unit, total);
    process.stdout.write(`predicted slowest/average ${ratio.toFixed(2)}\n`);
    return ratio > limit ? 3 : 0;
  }
  // Keep the soak CLI and its run-shard caller on the same partition (including baseline isolation).
  const mine = suite === 'soak'
    ? (await import('../conveyor/soak/shard-files.mjs')).shardFiles({ shard, total })
    : assignByTime(files, loadTimings()[suite], total)[shard - 1];
  if (suite === 'unit') {
    const bad = ambiguousFilters(mine, universe);
    if (bad.length) throw new Error(`shard-assign: filter is a substring of another test path: ${bad.map(([a, b]) => `${a} in ${b}`).join('; ')}`);
  }
  if (mine.some((f) => /\s/.test(f))) throw new Error('shard-assign: a test path contains whitespace; the workflow cannot pass it as a filter');
  process.stdout.write(mine.length ? `${mine.join('\n')}\n` : '');
  return 0;
}

const IS_CLI = process.argv[1] && realpathSync(resolve(process.argv[1])) === fileURLToPath(import.meta.url);
if (IS_CLI) {
  main(process.argv.slice(2)).then(
    (code) => { process.exitCode = code; },
    (e) => { process.stderr.write(`${e.message}\n`); process.exitCode = 2; },
  );
}
