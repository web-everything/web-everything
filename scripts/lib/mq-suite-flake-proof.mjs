/** Narrow, expiring proof for the observed boundary-mutant suite-load race. No IO. */
export const MQ_SUITE_FLAKE_SIGNATURES = Object.freeze([Object.freeze({
  file: 'scripts/__tests__/multi-repo-checks.test.mjs',
  message: Object.freeze(/^ENOENT: no such file or directory, open '\/[^'\n]*\/scripts\/conveyor\/[a-z0-9-]+\.boundary-mutant-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.mjs'$/),
  expires: '2026-12-14T00:00:00Z',
  owner: 'DEFLAKE-BOUNDARY-MUTANT-TEMP',
})]);

/** One complete, observed Vitest suite-load summary; unknown wording is not evidence. */
export function suiteLogShape(plain) {
  if (typeof plain !== 'string') return null;
  const lines = plain.replace(/\x1b\[[0-9;]*m/g, '').replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z /gm, '')
    .split('\n').map(line => line.trimEnd());
  const text = lines.join('\n');
  const suites = lines.filter(line => /\bFailed Suites\b/.test(line));
  const fails = lines.flatMap((line, i) => /^\s*FAIL\s+/.test(line) ? [i] : []);
  const files = lines.filter(line => /^\s*Test Files\b/.test(line));
  const tests = lines.filter(line => /^\s*Tests\b/.test(line));
  const fileCounts = /^\s*Test Files {2}1 failed \| ([1-9][0-9]*) passed \(([1-9][0-9]*)\)$/.exec(files[0] ?? '');
  const testCounts = /^\s*Tests {2}([1-9][0-9]*) passed(?: \| ([0-9]+) skipped)? \(([1-9][0-9]*)\)$/.exec(tests[0] ?? '');
  if (suites.length !== 1 || !/^⎯+ Failed Suites 1 ⎯+$/.test(suites[0])
    || /\bFailed Tests\b|\bUnhandled (?:Rejection|Error)s?\b|^\s*Errors\s+\d+ errors?\b/mi.test(text)
    || fails.length !== 1 || files.length !== 1 || tests.length !== 1 || !fileCounts || !testCounts) return null;
  const [filePassed, fileTotal] = fileCounts.slice(1).map(Number);
  const testPassed = Number(testCounts[1]), skipped = Number(testCounts[2] ?? 0), testTotal = Number(testCounts[3]);
  if (![filePassed, fileTotal, testPassed, skipped, testTotal].every(Number.isSafeInteger)
    || filePassed + 1 !== fileTotal || testPassed + skipped !== testTotal) return null;
  const fail = /^\s*FAIL\s+(\S+)\s+\[\s*(\S+)\s*\]$/.exec(lines[fails[0]]);
  if (!fail || fail[1] !== fail[2]) return null;
  const error = lines.slice(fails[0] + 1).find(line => line.trim());
  if (!error?.startsWith('Error: ')) return null;
  const errors = lines.slice(lines.indexOf(files[0])).filter(line => line.startsWith('##[error]'));
  if (errors.length !== 1 || errors[0] !== '##[error]Process completed with exit code 1.') return null;
  return { file: fail[1], message: error.slice('Error: '.length).trim(), files: fileTotal, tests: testTotal };
}

/** Expiry only narrows the code-owned signature; callers cannot extend it. */
export function signatureActive(entry, now) {
  return typeof entry?.expires === 'string' && Number.isFinite(now)
    && Number.isFinite(Date.parse(entry.expires)) && now < Date.parse(entry.expires);
}

export function matchSuiteFlake(file, message, now) {
  if (typeof file !== 'string' || typeof message !== 'string' || !Number.isFinite(now)) return null;
  const matches = MQ_SUITE_FLAKE_SIGNATURES.filter(entry => entry.file === file && signatureActive(entry, now)
    && entry.message.test(message));
  return matches.length === 1 ? matches[0] : null;
}

const reportStatuses = new Set(['passed', 'failed', 'skipped', 'pending', 'todo']);

function uniqueFile(report, file) {
  if (!Array.isArray(report?.testResults) || typeof file !== 'string'
    || report.testResults.some(entry => !entry || typeof entry !== 'object' || typeof entry.name !== 'string'
      || !reportStatuses.has(entry.status) || !Array.isArray(entry.assertionResults)
      || entry.assertionResults.some(a => !a || typeof a !== 'object' || !reportStatuses.has(a.status) || a.status === 'failed'))) return null;
  const matches = report.testResults.filter(entry => entry.name === file || entry.name.endsWith(`/${file}`));
  if (matches.length !== 1) return null;
  const entry = matches[0];
  if (!Array.isArray(entry.assertionResults) || entry.assertionResults.some(a => !a || typeof a !== 'object' || !reportStatuses.has(a.status))) return null;
  return entry;
}

export function fileLoadFailedOnly(report, file, message, files = report?.testResults?.length, tests = report?.numTotalTests) {
  const entry = uniqueFile(report, file);
  return entry !== null && report.success === false && report.numFailedTests === 0 && report.numFailedTestSuites === 1
    && Number.isSafeInteger(files) && files > 0 && report.testResults.length === files
    && Number.isSafeInteger(tests) && tests > 0 && report.numTotalTests === tests
    && entry.status === 'failed' && entry.assertionResults.length === 0
    && typeof entry.message === 'string' && entry.message.trim() === message
    && report.testResults.filter(result => result.status === 'failed').length === 1;
}

export function fileWholePassed(report, file) {
  const entry = uniqueFile(report, file);
  return entry !== null && report.success === true && report.numFailedTests === 0 && report.numFailedTestSuites === 0
    && entry.status === 'passed' && entry.assertionResults.some(a => a.status === 'passed')
    && !entry.assertionResults.some(a => a.status === 'failed')
    && !report.testResults.some(result => result.status === 'failed');
}
