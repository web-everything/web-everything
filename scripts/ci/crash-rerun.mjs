#!/usr/bin/env node
/**
 * A CRASH OF THE TEST PROGRAM IS NOT A RED TEST, and a run in which only time limits ran out gets a second try.
 * `ci.yml` asks this after a part of the tests (test-shard, integration-part, soak-shard) ended red. In exactly
 * three forms the step runs the same command once more, whole, with the same limits, and that second result counts:
 *   - test-timeout: exit 1, the JSON report names at least one failed test, every message of every failed test is
 *     Vitest's `Test timed out in <n>ms` text, no file or suite failed by itself, and the log shows no other error.
 *     The proof of which tests failed is the report, never a line of the log. A hook that ran out of time stays red:
 *     it can leave shared state half made, and the report does not carry the errors of every suite hook. Only on the
 *     first attempt of a workflow run (`GITHUB_RUN_ATTEMPT` is 1). One teardown error is allowed here, because a
 *     test that ran out of time can still be writing: `ENOTEMPTY` while the run's own temp folder is removed.
 *   - node-v8-module (no test failed): exit 133 after V8's `# Fatal error`, the frame under `V8_Fatal` being
 *     `SourceTextModule::AsyncModuleExecutionFulfilled` or `SourceTextModule::ExecuteAsyncModule`. Vitest dies
 *     with it: no summary, no report.
 *   - vitest-lost-worker (no test failed): exit 1, every unhandled error is `[vitest-worker]: Timeout calling "onTaskUpdate"`, no
 *     teardown or close error, the summary names no failed file or test, and it counts at least one file fewer
 *     than its total (the lost one). With every file accounted for, nothing is missing and the first result stands.
 * In doubt it stays red. The shell around it has no loop, so a part runs twice at most.
 *
 * Usage: node scripts/ci/crash-rerun.mjs --part=<name> --exit=<code> --log=<file> [--report=<json>] [--clean=<file>]...
 * Exit 75 = run the part once more (the report and every --clean file of the first run are removed first). Any
 * other exit = the first result stands. Nothing from the log or the report is ever printed.
 *
 * COUNTING: each repetition writes one summary line and one notice annotation, both beginning `CRASH-RERUN `.
 * One GitHub API call per run lists them (GraphQL, with the run's `check_suite_node_id`):
 *   node(id: $suite) { ... on CheckSuite { checkRuns(first: 100) { nodes { name annotations(first: 50) { nodes { message } } } } } }
 */
import { appendFileSync, existsSync, readFileSync, rmSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { stripVTControlCharacters } from 'node:util';

export const RERUN_EXIT = 75;
export const MARK = 'CRASH-RERUN';
const MAX_BYTES = 64 * 1024 * 1024;

const LOST_WORKER = 'Error: [vitest-worker]: Timeout calling "onTaskUpdate"';
const V8_MODULE_FRAME = /^\s*\d+: 0x[0-9a-f]+ v8::internal::SourceTextModule::(?:AsyncModuleExecutionFulfilled|ExecuteAsyncModule)\(v8::internal::Isolate\*, /;
const ERROR_HEADER = /^⎯+ *(?:Unhandled Rejection|Unhandled Error|Uncaught Exception) *⎯+$/;
// What the default reporter prints for a failed test or a failed suite file. A passing line never looks like this.
const FAILED_LINES = [
  /^\s*×\s/u,
  /^\s*❯\s+\S.*\(\d+ tests?\b/u,
  /^\s*FAIL\s+\S/,
  /\bFailed (?:Tests|Suites) \d+\b/,
  /^\s*(?:Test Files|Tests)\s.*\bfailed\b/,
];

const SUMMARY_LINE = /^\s*(?:Test Files|Tests)\s+(?:\d|no tests\b)/;
// What Vitest prints when a global teardown or its own close fails: an error beside the ones it counted.
const TEARDOWN_ERROR = /^\s*error during (?:global teardown|close)\b/i;

// The whole message Vitest gives a test that ran out of time, and nothing around it.
const TIMED_OUT = /^Test timed out in \d+ms\.\nIf this is a long-running test, pass a timeout value as the last argument or configure it globally with "testTimeout"\.$/;
// The one teardown error that follows from a test still writing while the run's temp folder is removed.
const STILL_WRITING = /^error during global teardown of \S+\/vitest\.globalSetup\.mjs Error: ENOTEMPTY: directory not empty, rmdir '[^']*\/we-vitest-\d+\/\d+-[A-Za-z0-9]+\/[^']*'$/;
// Errors beside the failed tests: any one of them keeps a run with timeouts red.
const BESIDE_TIMEOUTS = [
  /^# Fatal error/,
  /Vitest caught \d+ unhandled error/,
  /^\s*Errors\s+\d+ errors?\s*$/,
  /\bFailed Suites \d+\b/,
  /\[tmp-leak\].*\bmode fail\b/,
  /^\s*ERROR: Coverage /,
];

// What Vitest's JSON reporter writes for a test that did not fail (`pending`: not finished, as in a lost file).
const NOT_FAILED = new Set(['passed', 'skipped', 'todo', 'pending']);

/** True only for a report that reads as a JSON run with no failed test and no failed suite file. */
function reportIsClean(text) {
  try {
    const report = JSON.parse(text);
    return report?.numFailedTests === 0 && report.numFailedTestSuites === 0 && report.success === true
      && Array.isArray(report.testResults) && report.testResults.every((file) => file?.status === 'passed' && !file.message
        && Array.isArray(file.assertionResults) && file.assertionResults.every((test) => NOT_FAILED.has(test?.status)));
  } catch {
    return false;
  }
}

/** The number of failed tests when each of them only ran out of time and nothing else failed; otherwise 0. */
function timedOutTests(text) {
  try {
    const report = JSON.parse(text);
    let count = 0;
    for (const file of report.testResults) {
      const failed = file.assertionResults.filter((test) => !['passed', 'skipped', 'todo'].includes(test.status));
      const onlyTimeouts = failed.every((test) => test.status === 'failed' && test.failureMessages.length > 0
        && test.failureMessages.every((message) => typeof message === 'string' && TIMED_OUT.test(message)));
      if (!onlyTimeouts || file.message !== '' || file.status !== (failed.length ? 'failed' : 'passed')) return 0;
      count += failed.length;
    }
    return report.success === false && report.numFailedTests === count ? count : 0;
  } catch {
    return 0;
  }
}

/** True when the log shows that the run got to its end with `count` failed tests and no other error. */
function timeLimitsOnly(lines, count) {
  if (!count) return false;
  if (lines.some((line) => BESIDE_TIMEOUTS.some((pattern) => pattern.test(line)) || ERROR_HEADER.test(line.trim())
    || (TEARDOWN_ERROR.test(line) && !STILL_WRITING.test(line)))) return false;
  const summary = lines.findLast((line) => /^\s*Tests\s+(?:\d|no tests\b)/.test(line));
  return Number(/^\s*Tests\s+(\d+) failed\b/.exec(summary ?? '')?.[1]) === count;
}

function nodeCrashed(lines) {
  const fatal = lines.flatMap((line, i) => (line.startsWith('# Fatal error') ? [i] : []));
  return fatal.length > 0 && fatal.every((start, index) => {
    if (!lines[start].startsWith('# Fatal error in ')) return false;
    // A fatal section cannot borrow another section's stack, even when its header was cut short.
    const frames = lines.slice(start, Math.min(start + 20, fatal[index + 1] ?? lines.length));
    const v8 = frames.findIndex((line) => /^\s*\d+: 0x[0-9a-f]+ V8_Fatal\(/.test(line));
    return v8 !== -1 && V8_MODULE_FRAME.test(frames[v8 + 1] ?? '');
  }) && !lines.some((line) => /Vitest caught \d+ unhandled error/.test(line) || ERROR_HEADER.test(line.trim()));
}

/** True when the file summary counts fewer passed and skipped files than its total: a file's result is missing. */
function fileMissing(summary) {
  const [, passed, others, total] = summary;
  const accounted = [...others.matchAll(/\d+/g)].reduce((sum, [n]) => sum + Number(n), Number(passed));
  return accounted < Number(total);
}

function workerLost(lines) {
  if (lines.some((line) => line.startsWith('# Fatal error') || TEARDOWN_ERROR.test(line))) return false;
  const only = (pattern) => {
    const hits = lines.flatMap((line) => { const hit = pattern.exec(line); return hit ? [hit] : []; });
    return hits.length === 1 ? hits[0] : null;
  };
  const caught = only(/^Vitest caught (\d+) unhandled errors? during the test run\./)?.[1];
  const counted = only(/^\s*Errors\s+(\d+) errors?\s*$/)?.[1];
  // Every file-summary line is counted, whole or not, and only then is the form of the one line asked.
  const summaries = lines.filter((line) => /^\s*Test Files\b/.test(line));
  const files = summaries.length === 1
    ? /^\s*Test Files\s+(\d+) passed((?: \| \d+ (?:skipped|todo))*) \((\d+)\)\s*$/.exec(summaries[0]) : null;
  const tests = only(/^\s*Tests\s+(\d+) passed\b/);
  const headers = lines.flatMap((line, i) => (ERROR_HEADER.test(line.trim()) ? [i] : []));
  // Blank lines are stepped over in place: a copy of the rest of the log for each error would grow with its square.
  const firstLineAfter = (i) => {
    let next = i + 1;
    while (next < lines.length && !lines[next].trim()) next += 1;
    return lines[next]?.trim();
  };
  return Boolean(caught && files && tests) && fileMissing(files) && Number(caught) > 0 && counted === caught
    && headers.length === Number(caught) && headers.every((i) => firstLineAfter(i) === LOST_WORKER);
}

/**
 * @param {{exit: number, log: string, report?: string|null, attempt?: string}} run `report`: its text; null =
 *   expected but not there; undefined = this part writes none. `attempt`: the workflow run's attempt number.
 * @returns {'test-timeout'|'node-v8-module'|'vitest-lost-worker'|null} the form, or null: the first result stands.
 */
export function crashForm({ exit, log, report, attempt } = {}) {
  if ((exit !== 133 && exit !== 1) || typeof log !== 'string') return null;
  const lines = stripVTControlCharacters(log).split(/\r?\n/);
  if (exit === 1 && attempt === '1' && typeof report === 'string' && timeLimitsOnly(lines, timedOutTests(report))) return 'test-timeout';
  if (lines.some((line) => FAILED_LINES.some((pattern) => pattern.test(line)))) return null;
  if (typeof report === 'string' && !reportIsClean(report)) return null;
  // Node dies with Vitest in it: a report or a summary means the run had got to its end.
  if (exit === 133) return typeof report !== 'string' && !lines.some((line) => SUMMARY_LINE.test(line)) && nodeCrashed(lines) ? 'node-v8-module' : null;
  // A lost worker leaves Vitest alive, so its report must be there when the part writes one.
  return report !== null && workerLost(lines) ? 'vitest-lost-worker' : null;
}

function readBounded(path) {
  if (statSync(path).size > MAX_BYTES) throw new Error('too large');
  return readFileSync(path, 'utf8');
}

export function main(argv, { env = process.env, write = (text) => process.stdout.write(text) } = {}) {
  const all = (name) => argv.filter((a) => a.startsWith(`--${name}=`)).map((a) => a.slice(name.length + 3));
  const [part] = all('part'), [exit] = all('exit'), [logPath] = all('log'), [reportPath] = all('report');
  try {
    if (!part || !/^[A-Za-z0-9 ()_-]{1,80}$/.test(part) || !/^\d{1,3}$/.test(exit ?? '') || !logPath) return 0;
    let report;
    if (reportPath !== undefined) report = existsSync(reportPath) ? readBounded(reportPath) : null;
    const form = crashForm({ exit: Number(exit), log: readBounded(logPath), report, attempt: env.GITHUB_RUN_ATTEMPT });
    if (!form) {
      write(`crash-rerun: ${part} stays red (exit ${Number(exit)}): neither a known crash nor only time limits.\n`);
      return 0;
    }
    // Nothing of the first run may be taken for the second one's.
    for (const file of [reportPath, ...all('clean')]) if (file) rmSync(file, { force: true });
    const line = `${MARK} part=${part} form=${form} exit=${Number(exit)}`;
    write(`::notice title=${MARK}::${line}\n`);
    try {
      if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${line}\n`);
    } catch { /* the annotation stands */ }
    return RERUN_EXIT;
  } catch {
    write('crash-rerun: the run could not be read; it stays red.\n');
    return 0;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
