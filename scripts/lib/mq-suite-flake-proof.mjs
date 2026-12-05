/** Narrow, expiring proof for the observed boundary-mutant suite-load race. No IO. */
export const MQ_SUITE_FLAKE_SIGNATURES = Object.freeze([Object.freeze({
  file: 'scripts/__tests__/multi-repo-checks.test.mjs',
  message: Object.freeze(/^ENOENT: no such file or directory, open '\/[^'\n]*\/scripts\/conveyor\/[a-z0-9-]+\.boundary-mutant-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.mjs'$/),
  expires: '2026-12-14T00:00:00Z',
  owner: 'DEFLAKE-BOUNDARY-MUTANT-TEMP',
})]);

/** Normalize CI lines, then accept only the captured suite-load grammar and consistent totals. */
export function suiteLogShape(plain) {
  if (typeof plain !== 'string') return null;
  const lines = plain.replace(/\x1b\[[0-9;]*m/g, '').replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z /gm, '')
    .split('\n').map(line => line.trimEnd());
  const text = lines.join('\n');
  const suites = lines.filter(line => /\bFailed Suites\b/.test(line));
  const fails = lines.flatMap((line, i) => /^\s*FAIL\s+/.test(line) ? [i] : []);
  const fileLines = lines.filter(line => /^\s*Test Files\b/.test(line));
  const testLines = lines.filter(line => /^\s*Tests\b/.test(line));
  const files = /^\s*Test Files {2}1 failed \| ([1-9][0-9]*) passed \(([1-9][0-9]*)\)$/.exec(fileLines[0] ?? '');
  const tests = /^\s*Tests {2}([1-9][0-9]*) passed(?: \| ([0-9]+) skipped)? \(([1-9][0-9]*)\)$/.exec(testLines[0] ?? '');
  if (suites.length !== 1 || !/^⎯+ Failed Suites 1 ⎯+$/.test(suites[0])
    || /\bFailed Tests\b|\bUnhandled (?:Rejection|Error)s?\b|^\s*Errors\s+\d+ errors?\b/mi.test(text)
    || fails.length !== 1 || fileLines.length !== 1 || testLines.length !== 1 || !files || !tests) return null;
  const counts = [Number(files[1]), Number(files[2]), Number(tests[1]), Number(tests[2] ?? 0), Number(tests[3])];
  if (counts.some(count => !Number.isSafeInteger(count))
    || 1 + counts[0] !== counts[1] || counts[2] + counts[3] !== counts[4]) return null;
  const fail = /^\s*FAIL\s+(\S+)\s+\[\s*(\S+)\s*\]$/.exec(lines[fails[0]]);
  if (!fail || fail[1] !== fail[2]) return null;
  const error = lines.slice(fails[0] + 1).find(line => line.trim());
  if (!error?.startsWith('Error: ')) return null;
  const errors = lines.slice(lines.indexOf(fileLines[0])).filter(line => line.startsWith('##[error]'));
  if (errors.length !== 1 || errors[0] !== '##[error]Process completed with exit code 1.') return null;
  return { file: fail[1], message: error.slice('Error: '.length).trim(), files: counts[1], tests: counts[4] };
}

/** Missing, malformed and elapsed expiry evidence is inactive. */
export function signatureActive(entry, now) {
  return typeof entry?.expires === 'string' && Number.isFinite(now)
    && Number.isFinite(Date.parse(entry.expires)) && now < Date.parse(entry.expires);
}

/** Only the frozen code-owned list can authorize the exception. */
export function matchSuiteFlake(file, message, now) {
  if (typeof file !== 'string' || typeof message !== 'string') return null;
  const matches = MQ_SUITE_FLAKE_SIGNATURES.filter(entry => entry.file === file
    && signatureActive(entry, now) && entry.message.test(message));
  return matches.length === 1 ? matches[0] : null;
}

const reportStatuses = new Set(['passed', 'failed', 'skipped', 'pending', 'todo']);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Validate the entire report, including assertions outside the target file. */
function uniqueFile(report, file) {
  if (!object(report) || !Array.isArray(report.testResults) || typeof file !== 'string'
    || report.testResults.some(entry => !object(entry) || typeof entry.name !== 'string'
      || typeof entry.message !== 'string' || !reportStatuses.has(entry.status)
      || !Array.isArray(entry.assertionResults) || entry.assertionResults.some(assertion => !object(assertion)
        || !reportStatuses.has(assertion.status) || assertion.status === 'failed'))) return null;
  const matches = report.testResults.filter(entry => entry.name === file || entry.name.endsWith(`/${file}`));
  return matches.length === 1 ? matches[0] : null;
}

/** The merge-group's complete report must agree with the log's file and test totals. */
export function fileLoadFailedOnly(report, file, message, totals) {
  const entry = uniqueFile(report, file);
  return entry !== null && report.success === false && report.numFailedTests === 0
    && report.numFailedTestSuites === 1 && Number.isSafeInteger(totals?.files) && totals.files > 0
    && Number.isSafeInteger(totals?.tests) && totals.tests > 0
    && report.testResults.length === totals.files && report.numTotalTests === totals.tests
    && entry.status === 'failed' && entry.assertionResults.length === 0
    && typeof message === 'string' && entry.message.trim() === message
    && report.testResults.filter(result => result.status === 'failed').length === 1;
}

export function fileWholePassed(report, file) {
  const entry = uniqueFile(report, file);
  return entry !== null && report.success === true && report.numFailedTests === 0
    && report.numFailedTestSuites === 0 && entry.status === 'passed'
    && entry.assertionResults.some(assertion => assertion.status === 'passed')
    && !report.testResults.some(result => result.status === 'failed');
}
