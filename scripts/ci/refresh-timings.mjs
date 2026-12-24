#!/usr/bin/env node
/** Refresh unit timings from CI evidence. Refusals exit 2 without replacing existing timings.
 * CLI: --dir=<downloaded-reports> | --run=<id|latest> | --runs=<1..5> [--min-stale=<ratio>]
 * Soak is left unchanged: run-shard.mjs currently supplies no JSON reporter/output option.
 */
import { readdir, readFile, writeFile, rename, rm, mkdtemp, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import yaml from 'js-yaml';
import { assertTimingsWriter, REPO_ROOT, TIMINGS_FILE, listUnitTestFiles, timingsFromReports, loadTimings, formatUpdatedTimings, median, staleRatio, liveTimings } from './shard-assign.mjs';

/** Recursively parse unit reports only; malformed or unreadable evidence throws. Report filenames are appended to `names`. */
export async function foldReports(dir, names = []) {
  const reports = [];
  for (const entry of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) reports.push(...await foldReports(path, names));
    else if (/^timing-unit-.*\.json$/.test(entry.name)) {
      names.push(entry.name);
      if (!entry.isFile()) throw new Error(`Invalid report file: ${entry.name}`);
      const report = JSON.parse(await readFile(path, 'utf8'));
      if (!report || !Array.isArray(report.testResults) || report.testResults.some(r =>
        !r || typeof r.name !== 'string' || !Number.isFinite(r.startTime) ||
        !Number.isFinite(r.endTime) || r.endTime < r.startTime)) {
        throw new Error(`Invalid unit report: ${entry.name}`);
      }
      reports.push(report);
    }
  }
  return reports;
}

/** The CI unit shard ids from ci.yml's test-shard matrix; each uploads one timing-unit-<id> report. Unreadable or unexpected shapes throw. */
export function expectedUnitShards(repoRoot = REPO_ROOT) {
  let shards;
  try {
    shards = yaml.safeLoad(readFileSync(join(repoRoot, '.github', 'workflows', 'ci.yml'), 'utf8'))?.jobs?.['test-shard']?.strategy?.matrix?.shard;
  } catch (error) {
    throw new Error(`Cannot read the CI unit shard matrix (${error.message})`);
  }
  if (!Array.isArray(shards) || !shards.length || !shards.every(Number.isInteger) || new Set(shards).size !== shards.length) {
    throw new Error('ci.yml test-shard matrix is not a non-empty list of distinct shard numbers');
  }
  return shards;
}

/** Exactly one report per shard: a duplicate or stray file must not stand in for a missing shard. */
function shardReportProblem(names, shards) {
  const expected = shards.map(shard => `timing-unit-${shard}.json`);
  const missing = expected.filter(name => !names.includes(name));
  const duplicate = [...new Set(names.filter((name, i) => names.indexOf(name) !== i))];
  const unexpected = names.filter(name => !expected.includes(name));
  const problems = [['missing', missing], ['duplicate', duplicate], ['unexpected', unexpected]]
    .filter(([, list]) => list.length).map(([kind, list]) => `${kind} ${list.join(', ')}`);
  return problems.length ? `Found ${names.length} unit reports; need exactly one per CI unit shard (${shards.length}): ${problems.join('; ')}` : null;
}

/** Each run contributes at most one observation per file. Missing files do not contribute zeroes. */
export function medianTimings(perRun) {
  const samples = new Map();
  for (const timings of perRun) for (const [file, seconds] of Object.entries(timings)) {
    if (!samples.has(file)) samples.set(file, []);
    samples.get(file).push(seconds);
  }
  return Object.fromEntries([...samples].map(([file, values]) => [file, median(values)]));
}

/** Validate all evidence before atomically replacing the unit map, preserving soak timings. */
export async function refreshFromDir({ dir, timingsFile = TIMINGS_FILE, repoRoot = REPO_ROOT, io = {}, dirs, minStale, total = 9 }) {
  const { writeFile: write = writeFile, rename: move = rename } = io;
  let pending;
  try {
    assertTimingsWriter();
    const perRun = [];
    let count = 0;
    const files = await listUnitTestFiles(repoRoot);
    // Every run in the window must be complete and individually cover 90% of current files; no run may hide behind another.
    for (const runDir of dirs ?? [dir]) {
      const names = [];
      const reports = await foldReports(runDir, names);
      const problem = shardReportProblem(names, expectedUnitShards(repoRoot));
      if (problem) return { ok: false, reason: `${problem}. Download all timing-unit-* artifacts from one successful full CI run.` };
      const one = timingsFromReports(reports, repoRoot);
      const reached = files.filter(file => Object.hasOwn(one, file)).length;
      if (!files.length || reached / files.length < 0.9) {
        return { ok: false, reason: `Unit timing coverage ${reached}/${files.length} is below 90% in one run. Use current successful full CI runs or rerun CI on main.` };
      }
      perRun.push(one);
      count += reports.length;
    }
    const measured = medianTimings(perRun);
    // Keep current files only: a run built before a rename/delete still reports the old name.
    const timings = Object.fromEntries(files.filter(file => Object.hasOwn(measured, file)).map(file => [file, measured[file]]));
    const covered = Object.keys(timings).length;
    if (!files.length || covered / files.length < 0.9) {
      return { ok: false, reason: `Unit timing coverage ${covered}/${files.length} is below 90%. Use a current successful full CI run or rerun CI on main.` };
    }
    const all = loadTimings(timingsFile);
    // CI balances only the coverage-reaching group across the shards; the no-coverage group is one separate shard.
    const { classifyTests } = await import('./coverage-reach.mjs');
    // A fixture repo has no vitest coverage config to classify against, so its files all count as covered.
    const split = io.classify ?? (repoRoot === REPO_ROOT ? classifyTests : async (all) => ({ covered: all }));
    const group = (await split(files)).covered;
    // The old assignment is the one CI makes, so dead entries are left out of it; `obsolete` below still counts them.
    const ratio = staleRatio(group, liveTimings(all.unit, repoRoot), timings, total);
    // A stored map that no longer measures the current files is stale regardless of its apparent balance.
    const known = new Set(files);
    const obsolete = Object.keys(all.unit).filter(file => !known.has(file)).length;
    const storedCoverage = files.filter(file => Number.isFinite(all.unit[file]) && all.unit[file] >= 0).length / Math.max(files.length, 1);
    const balance = `stale ratio old-assignment-on-new-timings ${ratio.toFixed(2)}`;
    if (minStale !== undefined && ratio < minStale && covered === files.length && storedCoverage === 1 && obsolete === 0 && Object.values(all.unit).every(v => Number.isFinite(v) && v >= 0)) return { ok: true, reason: `${balance}; assignment still balanced.` };
    const output = formatUpdatedTimings(all, 'unit', timings);
    pending = `${timingsFile}.${randomUUID()}.pending`;
    await write(pending, output, { flag: 'wx' });
    await move(pending, timingsFile);
    return { ok: true, reason: `Updated unit timings from ${count} reports: ${covered}/${files.length} current files covered. ${balance}.` };
  } catch (error) {
    return { ok: false, reason: `Timing refresh refused: ${error.message}. Check the downloaded reports and retry with complete CI evidence.` };
  } finally {
    if (pending) await rm(pending, { force: true });
  }
}

const RUN_LOOKBACK = 50;
const GH_OPTIONS = { cwd: REPO_ROOT, encoding: 'utf8', timeout: 120_000, maxBuffer: 1024 * 1024 };

/** Successful light/reused pushes have no timing artifacts. Select evidence before downloading it.
 * The bounded lookback may yield fewer samples than requested; no samples requires an explicit run.
 * Partial timing sets still reach the report validator, which refuses them without writing.
 */
function timingRuns(count, exec) {
  const found = JSON.parse(exec('gh', ['run', 'list', '--workflow=ci.yml', '--branch=main', '--status=success', '--event=push', `--limit=${RUN_LOOKBACK}`, '--json=databaseId'], GH_OPTIONS));
  if (!Array.isArray(found) || found.length > RUN_LOOKBACK || found.some(r => !/^\d+$/.test(String(r?.databaseId ?? ''))) ||
      new Set(found.map(r => String(r.databaseId))).size !== found.length) throw new Error('No valid CI run window; supply --run=<id> or retry after successful main CI pushes');
  const selected = [];
  for (const run of found) {
    const id = String(run.databaseId);
    const listing = JSON.parse(exec('gh', ['api', `repos/{owner}/{repo}/actions/runs/${id}/artifacts?per_page=100`], GH_OPTIONS));
    if (!Array.isArray(listing.artifacts) || !Number.isInteger(listing.total_count) || listing.total_count < 0 ||
        listing.total_count > 100 || listing.total_count !== listing.artifacts.length ||
        listing.artifacts.some(a => !a || typeof a.name !== 'string' || typeof a.expired !== 'boolean')) {
      throw new Error(`Incomplete artifact listing for CI run ${id}; supply --run=<id> with complete timing artifacts`);
    }
    if (listing.artifacts.some(a => a.name.startsWith('timing-unit-') && !a.expired)) selected.push(id);
    if (selected.length === count) break;
  }
  if (!selected.length) throw new Error(`No timing artifacts in the latest ${RUN_LOOKBACK} successful main CI pushes; supply --run=<id> or run full CI on main`);
  return selected;
}

/** Download with bounded argv-based GitHub calls; no shell interpolation of run IDs. */
export async function downloadReports(run, dir, { exec } = {}) {
  exec ??= (await import('../lib/gh-throttle.mjs')).execFileSyncThrottled;
  const id = run === 'latest' ? timingRuns(1, exec)[0] : run;
  if (!/^\d+$/.test(id)) throw new Error('No valid CI run ID; supply --run=<id> or wait for a successful ci.yml push on main.');
  exec('gh', ['run', 'download', id, '--pattern=timing-unit-*', '--dir', dir], GH_OPTIONS);
}

/** Select a bounded rolling window; each run downloads into its own directory. */
export async function downloadRuns(runs, dir, { exec } = {}) {
  if (!Number.isInteger(runs) || runs < 1 || runs > 5) throw new Error('--runs must be 1..5; use --run=<id> for a specific run');
  exec ??= (await import('../lib/gh-throttle.mjs')).execFileSyncThrottled;
  const found = timingRuns(runs, exec);
  const dirs = [];
  for (const id of found) {
    const target = join(dir, id);
    await mkdir(target);
    await downloadReports(id, target, { exec });
    dirs.push(target);
  }
  return dirs;
}

export async function main(argv, { exec, ...options } = {}) {
  const sources = argv.filter(a => /^--(?:dir=.+|run=(?:latest|\d+)|runs=[1-5])$/.test(a));
  const threshold = argv.filter(a => /^--min-stale=(?:\d+(?:\.\d+)?)$/.test(a));
  if (sources.length > 1 || threshold.length > 1 || sources.length + threshold.length !== argv.length ||
      argv.some(a => /[\x00-\x1f\x7f-\x9f\u2028\u2029]/.test(a)) ||
      (!sources.length && !threshold.length) || (threshold.length && (!Number.isFinite(Number(threshold[0].slice(12))) || Number(threshold[0].slice(12)) < 1))) {
    throw new Error('usage: refresh-timings.mjs --dir=<reports> | --run=<id|latest> | --runs=<1..5> [--min-stale=<ratio>]');
  }
  assertTimingsWriter();
  const source = sources[0] ?? '--runs=5';
  let scratch;
  try {
    const dir = source.startsWith('--dir=') ? resolve(source.slice(6))
      : (scratch = await mkdtemp(join(tmpdir(), 'ci-timings-')));
    let dirs;
    if (source.startsWith('--runs=')) dirs = await downloadRuns(Number(source.slice(7)), dir, { exec });
    else if (scratch) await downloadReports(source.slice(6), dir, { exec });
    const result = await refreshFromDir({ ...options, dir, dirs, minStale: threshold.length ? Number(threshold[0].slice(12)) : undefined });
    process[result.ok ? 'stdout' : 'stderr'].write(`${result.reason.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ')}\n`);
    return result.ok ? 0 : 2;
  } finally {
    if (scratch) await rm(scratch, { recursive: true, force: true });
  }
}

if (process.argv[1] && realpathSync(resolve(process.argv[1])) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code; }, error => {
    process.stderr.write(`${error.message.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ')}\n`);
    process.exitCode = 2;
  });
}
