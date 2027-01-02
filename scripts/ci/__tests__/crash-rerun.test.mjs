// @vitest-environment node
// A crash of the test program with no failed test runs the part once more; anything else stays red. The log lines
// below are copied from real runs (timestamps and colors removed, long frames cut).
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { crashForm, main, RERUN_EXIT } from '../crash-rerun.mjs';

const nodeCrash = (frame) => [
  ' ✓ scripts/lib/__tests__/queue-file-overlap.test.mjs  (23 tests) 24ms',
  'Error: child boom',
  '',
  '#',
  '# Fatal error in , line 0',
  '# Check failed: (location_) != nullptr.',
  '#',
  '#FailureMessage Object: 0x7f087abe8590',
  '----- Native stack trace -----',
  '',
  ' 1: 0x1032ad1  [node (vitest)]',
  ' 2: 0x2a6d74b V8_Fatal(char const*, ...) [node (vitest)]',
  ` 3: 0x17596e3 v8::internal::SourceTextModule::${frame}(v8::internal::Isolate*, v8::internal::Handle<v8::internal::SourceTextModule>) [node (vitest)]`,
  ' 4: 0x128ed51 v8::internal::Builtin_CallAsyncModuleFulfilled(int, unsigned long*, v8::internal::Isolate*) [node (vitest)]',
].join('\n');
const FULFILLED = nodeCrash('AsyncModuleExecutionFulfilled');

const lost = (title) => [
  `⎯⎯⎯⎯ ${title} ⎯⎯⎯⎯⎯`,
  'Error: [vitest-worker]: Timeout calling "onTaskUpdate"',
  ' ❯ Object.onTimeoutError node_modules/vitest/dist/vendor/rpc.joBhAkyK.js:61:15',
  ' ❯ processTimers node:internal/timers:521:7',
  '',
  'This error originated in "scripts/lib/__tests__/daemon-rebuild-auto-rebase.test.mjs" test file.',
  '',
].join('\n');
const WORKER = [
  ' ✓ scripts/operations/__tests__/review-time-limits.test.mjs  (7 tests) 10ms',
  'Error: child boom',
  '⎯⎯⎯⎯⎯⎯ Unhandled Errors ⎯⎯⎯⎯⎯⎯',
  '',
  'Vitest caught 3 unhandled errors during the test run.',
  'This might cause false positive tests. Resolve unhandled errors to make sure your tests are not affected.',
  '',
  lost('Unhandled Rejection'), lost('Unhandled Rejection'), lost('Unhandled Error'),
  '⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯',
  '',
  ' Test Files  218 passed (219)',
  '      Tests  13312 passed | 3 skipped (13383)',
  '     Errors  3 errors',
  '[tmp-leak] tests left 196 temp entries (max 50, mode warn): 52× agent-launch, 40× quiet.',
].join('\n');

const report = (overrides = {}) => JSON.stringify({
  numFailedTests: 0, numFailedTestSuites: 0, success: true,
  testResults: [{ status: 'passed', message: '', assertionResults: [{ status: 'passed' }] }], ...overrides,
});

describe('the two forms, and no other', () => {
  it.each(['AsyncModuleExecutionFulfilled', 'ExecuteAsyncModule'])('Node dies in SourceTextModule::%s', (frame) => {
    expect(crashForm({ exit: 133, log: nodeCrash(frame), report: null })).toBe('node-v8-module');
  });
  it('accepts multiple fatal sections when each has its own recognized stack', () => {
    expect(crashForm({ exit: 133, log: `${FULFILLED}\n${nodeCrash('ExecuteAsyncModule')}` })).toBe('node-v8-module');
  });
  it('vitest loses its worker, in a part with a report and in one without', () => {
    expect(crashForm({ exit: 1, log: WORKER, report: report() })).toBe('vitest-lost-worker');
    expect(crashForm({ exit: 1, log: WORKER })).toBe('vitest-lost-worker');
  });
  it('reads through colors', () => {
    expect(crashForm({ exit: 1, log: WORKER.replace(/^( Test Files)/m, '\u001b[2m$1\u001b[22m') })).toBe('vitest-lost-worker');
  });

  it.each([
    ['with more text after its total', ' Test Files  219 passed (219) (retried)'],
    ['without its total', ' Test Files  219 passed'],
    ['that counts nothing', ' Test Files  no tests'],
  ])('a second file summary %s keeps it red', (_name, line) => {
    for (const log of [`${WORKER}\n${line}`, `${line}\n${WORKER}`]) {
      expect(crashForm({ exit: 1, log, report: report() })).toBeNull();
    }
  });

  it.each([0, 2, 124, 134, 137, 139, 143])('exit %i is never repeated', (exit) => {
    expect(crashForm({ exit, log: FULFILLED })).toBeNull();
    expect(crashForm({ exit, log: WORKER })).toBeNull();
  });
  it('each form has its own exit code', () => {
    expect(crashForm({ exit: 1, log: FULFILLED })).toBeNull();
    expect(crashForm({ exit: 133, log: WORKER })).toBeNull();
  });

  it.each([
    ['a failed test', '   × adds two numbers'],
    ['a failed suite file', ' ❯ scripts/a.test.mjs  (5 tests | 1 failed) 20ms'],
    ['a file that did not load', ' ❯ scripts/a.test.mjs  (0 test)'],
    ['a FAIL line', ' FAIL  scripts/a.test.mjs > adds'],
    ['a failed-tests block', '⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯'],
    ['a failed-suites block', '⎯⎯⎯⎯⎯⎯ Failed Suites 2 ⎯⎯⎯⎯⎯⎯'],
    ['a summary with a failed file', ' Test Files  1 failed | 217 passed (219)'],
    ['a summary with a failed test', '      Tests  1 failed | 13311 passed (13383)'],
  ])('%s in the output keeps either form red', (_name, line) => {
    for (const [exit, log] of [[133, FULFILLED], [1, WORKER]]) {
      expect(crashForm({ exit, log: `${line}\n${log}` })).toBeNull();
      expect(crashForm({ exit, log: `${log}\n${line}` })).toBeNull();
    }
  });

  it.each([
    ['unreadable', '{"numFailedTests":0'], ['empty', ''], ['another shape', '[]'],
    ['with a failed test', report({ numFailedTests: 1 })], ['with a failed suite', report({ numFailedTestSuites: 1 })],
    ['with a failed file', report({ testResults: [{ status: 'failed', message: '', assertionResults: [] }] })],
    ['with a file error', report({ testResults: [{ status: 'passed', message: 'boom', assertionResults: [] }] })],
    ['with a failed assertion', report({ testResults: [{ status: 'passed', message: '', assertionResults: [{ status: 'failed' }] }] })],
    ...[undefined, null, 'true', 1, false].map((success) => [`with \`success\` as ${JSON.stringify(success)}`, report({ success })]),
    ...[undefined, null, '', 'crashed', 'fail'].map((status) => [`with a test of status ${JSON.stringify(status)}`,
      report({ testResults: [{ status: 'passed', message: '', assertionResults: [{ status: 'passed' }, { status }] }] })]),
  ])('a report that is %s keeps either form red', (_name, text) => {
    expect(crashForm({ exit: 133, log: FULFILLED, report: text })).toBeNull();
    expect(crashForm({ exit: 1, log: WORKER, report: text })).toBeNull();
  });
  it('a lost worker leaves Vitest alive, so a report that should be there and is not keeps it red', () => {
    expect(crashForm({ exit: 1, log: WORKER, report: null })).toBeNull();
  });

  it.each([
    ['another V8 frame', nodeCrash('Evaluate')],
    ['no fatal error line', FULFILLED.replace('# Fatal error in , line 0', '# note')],
    ['the frame named without V8_Fatal above it', FULFILLED.replace('V8_Fatal(', 'Other(')],
    ['the name alone', 'AsyncModuleExecutionFulfilled\nTrace/breakpoint trap (core dumped)'],
    ['an unhandled error printed before the crash', `Vitest caught 1 unhandled error during the test run.\n${FULFILLED}`],
    ['an earlier fatal error of another kind', `# Fatal error in , line 0\n# unknown\n${FULFILLED}`],
    ['a second fatal error of another kind', `${FULFILLED}\n# Fatal error in , line 0\n# unknown`],
    ['an earlier truncated fatal header', `# Fatal error\n${FULFILLED}`],
    ['a later truncated fatal header', `${FULFILLED}\n# Fatal error`],
    ['a fatal header between the required frames', FULFILLED.replace(' 3: 0x17596e3', '# Fatal error in , line 0\n 3: 0x17596e3')],
  ])('exit 133 with %s stays red', (_name, log) => {
    expect(crashForm({ exit: 133, log })).toBeNull();
  });

  it.each([
    ['one other error beside the timeouts', WORKER.replace('Error: [vitest-worker]: Timeout calling "onTaskUpdate"', 'TypeError: x is not a function')],
    ['a timeout of another call', WORKER.replace('"onTaskUpdate"', '"onUserConsoleLog"')],
    ['more errors counted than shown', WORKER.replace('Errors  3 errors', 'Errors  4 errors')],
    ['more errors caught than shown', WORKER.replace('caught 3', 'caught 4')],
    ['no test summary', WORKER.replace(' Test Files  218 passed (219)\n', '')],
    ['no errors summary', WORKER.replace('     Errors  3 errors\n', '')],
    ['a fatal error beside it', `# Fatal error in , line 0\n${WORKER}`],
    ['the timeout text alone', 'Error: [vitest-worker]: Timeout calling "onTaskUpdate"'],
  ])('a lost worker with %s stays red', (_name, log) => {
    expect(crashForm({ exit: 1, log })).toBeNull();
  });

  const SUMMARY = ' Test Files  218 passed (219)';
  it.each([
    ['every file accounted for', WORKER.replace(SUMMARY, ' Test Files  219 passed (219)')],
    ['every file passed or skipped', WORKER.replace(SUMMARY, ' Test Files  217 passed | 2 skipped (219)')],
    ['no file total', WORKER.replace(SUMMARY, ' Test Files  218 passed')],
    ['a failed global teardown', `${WORKER}\nerror during global teardown of vitest.globalSetup.mjs Error: made up`],
    ['a failed close', `${WORKER}\nerror during close Error: made up`],
  ])('a lost worker with %s stays red', (_name, log) => {
    expect(crashForm({ exit: 1, log, report: report() })).toBeNull();
  });
  it('a file is still missing when others are skipped', () => {
    expect(crashForm({ exit: 1, log: WORKER.replace(SUMMARY, ' Test Files  216 passed | 2 skipped (219)') })).toBe('vitest-lost-worker');
  });

  it.each([
    ['a report', FULFILLED, report()],
    ['a file summary', `${FULFILLED}\n Test Files  219 passed (219)`, null],
    ['a test summary', `      Tests  13383 passed (13383)\n${FULFILLED}`, undefined],
  ])('exit 133 after %s stays red: Vitest had not died before it', (_name, log, text) => {
    expect(crashForm({ exit: 133, log, report: text })).toBeNull();
  });

  it('many worker errors are read without copying the rest of the log for each', () => {
    const count = 2000;
    const log = [
      `Vitest caught ${count} unhandled errors during the test run.`,
      ...Array.from({ length: count }, () => lost('Unhandled Rejection')),
      ' Test Files  218 passed (219)', '      Tests  1 passed (2)', `     Errors  ${count} errors`,
    ].join('\n');
    const lines = log.split('\n').length;
    const slice = Array.prototype.slice;
    let copied = 0;
    const spy = vi.spyOn(Array.prototype, 'slice').mockImplementation(function counting(...args) {
      const out = Reflect.apply(slice, this, args);
      copied += out.length;
      return out;
    });
    let form;
    try { form = crashForm({ exit: 1, log }); } finally { spy.mockRestore(); }
    expect(form).toBe('vitest-lost-worker');
    expect(copied).toBeLessThan(lines * 10);
  });
});

const timedOut = (ms = 5000, kind = 'Test', knob = 'testTimeout') => `${kind} timed out in ${ms}ms.\nIf this is a long-running ${kind.toLowerCase()}, pass a timeout value as the last argument or configure it globally with "${knob}".`;
const slowReport = ({ messages = [timedOut()], file = {}, ...top } = {}) => JSON.stringify({
  numFailedTests: 1, numFailedTestSuites: 2, success: false,
  testResults: [{ status: 'failed', message: '', assertionResults: [{ status: 'passed' }, { status: 'failed', failureMessages: messages }], ...file },
    { status: 'passed', message: '', assertionResults: [{ status: 'skipped' }] }],
  ...top,
});
// The end of a real run with one test over its limit.
const SLOW = [
  ' ❯ scripts/conveyor/soak/daemon-soak.soak.test.mjs  (6 tests | 1 failed) 1582978ms',
  '     → Test timed out in 1560000ms.',
  '⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯',
  ' FAIL  scripts/conveyor/soak/daemon-soak.soak.test.mjs > 50 real daemon ticks',
  'Error: Test timed out in 1560000ms.',
  ' Test Files  1 failed (1)',
  '      Tests  1 failed | 5 passed (6)',
].join('\n');
const teardown = (error) => `error during global teardown of /home/${'runner'}/work/we/we/vitest.globalSetup.mjs Error: ${error}`;
const STILL_WRITING = teardown("ENOTEMPTY: directory not empty, rmdir '/tmp/we-vitest-1001/2475-QWIDyx/sim-world-ltodOw'");

describe('a run in which only time limits ran out', () => {
  const form = (overrides = {}) => crashForm({ exit: 1, log: SLOW, report: slowReport(), attempt: '1', ...overrides });
  it('asks for a second run', () => {
    expect(form()).toBe('test-timeout');
  });
  it('also with the temp folder still being written to at teardown', () => {
    expect(form({ log: `${SLOW}\n${STILL_WRITING}\n    at Object.rmdirSync (node:fs:1193:11)` })).toBe('test-timeout');
  });
  it.each(['2', '3', undefined, ''])('only on the first attempt of a workflow run, not attempt %j', (attempt) => {
    expect(crashForm({ exit: 1, log: SLOW, report: slowReport(), attempt })).toBeNull();
  });
  it.each([0, 124, 133, 137])('only for exit 1, not %i', (exit) => {
    expect(form({ exit })).toBeNull();
  });

  it.each([
    ['another failed test', slowReport({ numFailedTests: 2, messages: [timedOut()], file: { assertionResults: [{ status: 'failed', failureMessages: [timedOut()] }, { status: 'failed', failureMessages: ['expected 1 to be 2'] }] } })],
    ['a second error in the timed out test', slowReport({ messages: [timedOut(), 'expected 1 to be 2'] })],
    ['a hook that timed out', slowReport({ messages: [timedOut(10000, 'Hook', 'hookTimeout')] })],
    ['the sentence inside a longer message', slowReport({ messages: [`child said: ${timedOut()}`] })],
    ['text after the sentence', slowReport({ messages: [`${timedOut()}\nexpected 1 to be 2`] })],
    ['the first line alone', slowReport({ messages: ['Test timed out in 5000ms.'] })],
    ['no message', slowReport({ messages: [] })],
    ['a suite that failed to load', slowReport({ numFailedTestSuites: 2, testResults: [
      { status: 'failed', message: '', assertionResults: [{ status: 'failed', failureMessages: [timedOut()] }] },
      { status: 'failed', message: 'Cannot find module', assertionResults: [] }] })],
    ['a failed file without a failed test', slowReport({ testResults: [
      { status: 'failed', message: '', assertionResults: [{ status: 'failed', failureMessages: [timedOut()] }] },
      { status: 'failed', message: '', assertionResults: [] }] })],
    ['a failed test the count leaves out', slowReport({ numFailedTests: 2 })],
    ['an unfinished test', slowReport({ file: { assertionResults: [{ status: 'failed', failureMessages: [timedOut()] }, { status: 'pending' }] } })],
    ['no failed test', report()], ['success', slowReport({ success: true })], ['cut short', slowReport().slice(0, -20)],
    ['empty', ''], ['another shape', '[]'], ['not there', null],
  ])('stays red with a report of %s', (_name, text) => {
    expect(form({ report: text })).toBeNull();
  });
  it('stays red without a report, whatever the log says', () => {
    expect(crashForm({ exit: 1, log: SLOW, attempt: '1' })).toBeNull();
    expect(form({ report: report({ success: false, numFailedTests: 1 }) })).toBeNull();
  });

  it.each([
    ['an unhandled error', `${SLOW}\nVitest caught 1 unhandled error during the test run.\n     Errors  1 error`],
    ['an unhandled rejection block', `${SLOW}\n⎯⎯⎯⎯ Unhandled Rejection ⎯⎯⎯⎯⎯`],
    ['an errors count', `${SLOW}\n     Errors  2 errors`],
    ['a fatal error', `# Fatal error in , line 0\n${SLOW}`],
    ['a failed suite', `⎯⎯⎯⎯⎯⎯ Failed Suites 1 ⎯⎯⎯⎯⎯⎯\n${SLOW}`],
    ['a failing temp-file check', `${SLOW}\n[tmp-leak] tests left 94 temp entries (max 50, mode fail): 2× x.`],
    ['a coverage error', `${SLOW}\nERROR: Coverage for lines (1%) does not meet global threshold (2%)`],
    ['another teardown error', `${SLOW}\n${teardown('EACCES: permission denied')}`],
    ['a folder outside the temp root', `${SLOW}\n${teardown(`ENOTEMPTY: directory not empty, rmdir '/home/${'runner'}/work/x'`)}`],
    ['both kinds of teardown error', `${SLOW}\n${STILL_WRITING}\n${teardown('boom')}`],
    ['a failed close', `${SLOW}\nerror during close Error: made up`],
    ['no summary (cut log)', SLOW.split('\n').slice(0, -2).join('\n')],
    ['a summary cut short', SLOW.replace('      Tests  1 failed | 5 passed (6)', '      Tes')],
    ['a summary with more failures', SLOW.replace('Tests  1 failed', 'Tests  2 failed')],
    ['nothing', ''],
  ])('stays red with %s in the log', (_name, log) => {
    expect(form({ log })).toBeNull();
  });
  it('a test that prints the sentence and a summary cannot ask for a repeat', () => {
    const printed = `${timedOut()}\n      Tests  1 failed (1)\n${STILL_WRITING}`;
    expect(form({ log: `${printed}\n${SLOW}`, report: slowReport({ messages: ['expected 1 to be 2'] }) })).toBeNull();
    expect(form({ log: printed, report: report({ success: false }) })).toBeNull();
  });
});

let dir;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'crash-rerun-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('the command', () => {
  function call(log, { exit = 133, reportText } = {}) {
    const logFile = join(dir, 'part.log'), reportFile = join(dir, 'report.json'), clean = join(dir, 'coverage.json'), summary = join(dir, 'summary');
    writeFileSync(logFile, log); writeFileSync(clean, 'first run');
    if (reportText !== undefined) writeFileSync(reportFile, reportText);
    let out = '';
    const status = main(['--part=test-shard (7)', `--exit=${exit}`, `--log=${logFile}`, `--report=${reportFile}`, `--clean=${clean}`],
      { env: { GITHUB_STEP_SUMMARY: summary }, write: (text) => { out += text; } });
    return { status, out, report: existsSync(reportFile), clean: existsSync(clean), summary: existsSync(summary) ? readFileSync(summary, 'utf8') : '' };
  }

  it('asks for the second run, removes what the first left, and records it with a fixed beginning', () => {
    const r = call(WORKER, { exit: 1, reportText: report() });
    expect(r).toMatchObject({ status: RERUN_EXIT, report: false, clean: false, summary: 'CRASH-RERUN part=test-shard (7) form=vitest-lost-worker exit=1\n' });
    expect(r.out).toBe('::notice title=CRASH-RERUN::CRASH-RERUN part=test-shard (7) form=vitest-lost-worker exit=1\n');
  });
  it('leaves a red run as it is: files kept, nothing recorded', () => {
    const r = call('   × fails\n' + FULFILLED, { reportText: report() });
    expect(r).toMatchObject({ status: 0, report: true, clean: true, summary: '' });
    expect(r.out).not.toContain('::notice');
  });
  it('records a time-limit repeat the same way, and says nothing of the log or report when it refuses one', () => {
    const logFile = join(dir, 'part.log'), reportFile = join(dir, 'report.json');
    const run = (text, attempt) => {
      writeFileSync(logFile, SLOW); writeFileSync(reportFile, text);
      let out = '';
      const status = main(['--part=soak-shard (1)', '--exit=1', `--log=${logFile}`, `--report=${reportFile}`], { env: { GITHUB_RUN_ATTEMPT: attempt }, write: (t) => { out += t; } });
      return { status, out };
    };
    expect(run(slowReport(), '1')).toEqual({ status: RERUN_EXIT, out: '::notice title=CRASH-RERUN::CRASH-RERUN part=soak-shard (1) form=test-timeout exit=1\n' });
    for (const secret of ['token = "made up secret value"', 'api_key=made-up-lowercase-value', 'KEY="made up\nvalue over\nlines"', 'password: "made up cut sho']) {
      const r = run(slowReport({ messages: [secret] }), '1');
      expect(r.status).toBe(0);
      expect(r.out).not.toMatch(/made.up/);
    }
  });
  it('an unreadable log or a bad call stays red', () => {
    const write = () => {};
    expect(main(['--part=p', '--exit=133', `--log=${join(dir, 'missing')}`], { env: {}, write })).toBe(0);
    for (const argv of [[], ['--part=p', '--exit=133'], ['--part=a\n::b', '--exit=133', '--log=x']]) expect(main(argv, { env: {}, write })).toBe(0);
  });
  it.each([
    'token = "made up secret value"', 'api_key=made-up-lowercase-value', 'KEY="made up\nvalue over\nlines"', 'password: "made up cut sho',
  ])('never repeats what the log or the report holds: %j', (secret) => {
    for (const [log, options] of [
      [`${secret}\n${FULFILLED}`, {}], [`${secret}\n   × x`, {}],
      [WORKER, { exit: 1, reportText: `{"x": ${secret}` }],
    ]) {
      const r = call(log, options);
      expect(r.out + r.summary).not.toMatch(/made.up/);
    }
  });
});

// The four suite steps of the workflow, run under bash with a made-up test program that fails in each form.
describe('ci.yml: a part runs once more after a crash, and only then', () => {
  const { jobs } = yaml.load(readFileSync(new URL('../../../.github/workflows/ci.yml', import.meta.url), 'utf8'));
  const program = fileURLToPath(new URL('../crash-rerun.mjs', import.meta.url));
  const STEPS = [
    ['test-shard', 'Unit suite shard', 'test-shard (1)', true, '40m'],
    ['test-shard', 'Unit suite no-coverage group', 'test-shard (1)', true, '40m'],
    ['integration-part', 'Real-git integration suite', 'integration-part (parallel)', true, '20m'],
    ['soak-shard', 'Soak shard', 'soak-shard (1)', true, '40m'],
  ];

  /** `runs`: [exit code, output] of the first call and of every later one. */
  function runStep(job, prefix, runs, hasReport) {
    const step = jobs[job].steps.find((s) => s.name?.startsWith(prefix));
    const script = step.run.replaceAll('${{ matrix.shard }}', '1').replaceAll('${{ matrix.group }}', 'parallel');
    const bin = join(dir, 'bin');
    mkdirSync(bin, { recursive: true }); mkdirSync(join(dir, 'coverage'), { recursive: true });
    runs.forEach(([code, out, json = report()], i) => { writeFileSync(join(dir, `out${i}`), `${out}\n`); writeFileSync(join(dir, `code${i}`), String(code)); writeFileSync(join(dir, `report${i}`), json); });
    writeFileSync(join(bin, 'node'), [
      '#!/bin/bash',
      'case "$1" in',
      '  scripts/ci/shard-assign.mjs) echo a.test.ts ;;',
      '  scripts/ci/quarantine-skip.mjs|scripts/ci/shard-failure-summary.mjs) exit 0 ;;',
      `  scripts/ci/crash-rerun.mjs) shift; exec '${process.execPath}' '${program}' "$@" ;;`,
      'esac',
    ].join('\n'));
    // The made-up test program: writes a report where asked to, unless Node "died".
    writeFileSync(join(bin, 'npm'), [
      '#!/bin/bash',
      'n=0; [ -f calls ] && n=$(wc -l < calls); n=$((n)); printf "%s\\n" "$*" >> calls',
      '[ "$n" -gt 1 ] && n=1',
      'code=$(cat "code$n"); cat "out$n"',
      'for a in "$@"; do case "$a" in --outputFile.json=*) [ "$code" = 133 ] || cp "report$n" "${a#*=}" ;; esac; done',
      'exit "$code"',
    ].join('\n'));
    // Stands in for coreutils' `timeout`, which macOS doesn't have; records how long the one run may take.
    writeFileSync(join(bin, 'timeout'), '#!/bin/bash\nprintf "%s %s\\n" "$1" "$2" >> limits\nshift 2\nexec "$@"\n');
    chmodSync(join(bin, 'timeout'), 0o755);
    chmodSync(join(bin, 'node'), 0o755); chmodSync(join(bin, 'npm'), 0o755);
    const output = join(dir, 'output'), summary = join(dir, 'summary');
    writeFileSync(output, '');
    const r = spawnSync('bash', ['-e', '-c', script], { cwd: dir, encoding: 'utf8', timeout: 20_000,
      env: { PATH: `${bin}:/usr/bin:/bin`, HOME: dir, TMPDIR: dir, RUNNER_TEMP: dir, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary, GITHUB_RUN_ATTEMPT: '1' } });
    const calls = readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n');
    return { status: r.status, stderr: r.stderr, calls, limits: readFileSync(join(dir, 'limits'), 'utf8').trim().split('\n'), full: readFileSync(output, 'utf8'),
      summary: existsSync(summary) ? readFileSync(summary, 'utf8') : '', hasReport };
  }

  describe.each(STEPS)('%s / %s', (job, prefix, part, hasReport, limit) => {
    it.each([
      ['Node crashes', 133, FULFILLED, 'node-v8-module'],
      ['the worker is lost', 1, WORKER, 'vitest-lost-worker'],
    ])('%s, then green: green, the same command twice, one record', (_name, code, log, form) => {
      const r = runStep(job, prefix, [[code, log], [0, 'all passed']], hasReport);
      expect(r.status, r.stderr).toBe(0);
      expect(r.calls).toHaveLength(2);
      expect(r.calls[1]).toBe(r.calls[0]);
      // Each run by itself has the time one run had before, however long the job may last.
      expect(r.limits).toEqual([`--kill-after=30s ${limit}`, `--kill-after=30s ${limit}`]);
      expect(r.full).toBe('full=true\n');
      expect(r.summary).toBe(`CRASH-RERUN part=${part} form=${form} exit=${code}\n`);
    });
    it('a run over a time limit, then green: green, the same command and limit twice', () => {
      const r = runStep(job, prefix, [[1, SLOW, slowReport()], [0, 'all passed']], hasReport);
      expect(r.status, r.stderr).toBe(0);
      expect(r.calls).toHaveLength(2);
      expect(r.calls[1]).toBe(r.calls[0]);
      expect(r.limits).toEqual([`--kill-after=30s ${limit}`, `--kill-after=30s ${limit}`]);
      expect(r.summary).toBe(`CRASH-RERUN part=${part} form=test-timeout exit=1\n`);
    });
    it('a second run over a time limit is red, with no third run', () => {
      const r = runStep(job, prefix, [[1, SLOW, slowReport()], [1, SLOW, slowReport()]], hasReport);
      expect(r.status).toBe(1);
      expect(r.calls).toHaveLength(2);
    });
    it('the second result counts, also a red one', () => {
      const r = runStep(job, prefix, [[133, FULFILLED], [1, '   × fails']], hasReport);
      expect(r.status).toBe(1);
      expect(r.calls).toHaveLength(2);
      expect(r.full).toBe('');
    });
    it('a second crash is not repeated', () => {
      const r = runStep(job, prefix, [[133, FULFILLED], [133, FULFILLED]], hasReport);
      expect(r.status).toBe(133);
      expect(r.calls).toHaveLength(2);
    });
    it.each([
      [1, '   × fails'], [133, '   × fails'], [137, 'Killed'], [124, 'stopped at its limit'],
      [133, `# Fatal error in , line 0\n# unknown\n${FULFILLED}`],
      [133, `${FULFILLED}\n# Fatal error in , line 0\n# unknown`],
    ])('exit %i with output %j runs once', (code, log) => {
      const r = runStep(job, prefix, [[code, log], [0, 'all passed']], hasReport);
      expect(r.status).toBe(code);
      expect(r.calls).toHaveLength(1);
      expect(r.summary).toBe('');
    });
  });
});
