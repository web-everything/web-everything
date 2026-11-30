/** Narrow, expiring proof for the observed boundary-mutant suite-load race. No IO. */
export const MQ_SUITE_FLAKE_SIGNATURES = Object.freeze([Object.freeze({
  file: 'scripts/__tests__/multi-repo-checks.test.mjs',
  message: Object.freeze(/^ENOENT: no such file or directory, open '\/[^'\n]*\/scripts\/conveyor\/[a-z0-9-]+\.boundary-mutant-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.mjs'$/),
  expires: '2026-12-14T00:00:00Z',
  owner: 'DEFLAKE-BOUNDARY-MUTANT-TEMP',
})]);

/** The caller retains the shared parser's complete-file-count check. */
export function suiteLogShape(plain) {
  if (typeof plain !== 'string') return null;
  const lines = plain.split('\n').map(line => line.trimEnd());
  const text = lines.join('\n');
  const suites = lines.filter(line => /\bFailed Suites\b/.test(line));
  const fails = lines.flatMap((line, i) => /^\s*FAIL\s+/.test(line) ? [i] : []);
  const summaries = lines.filter(line => /^\s*Tests\b/.test(line));
  const passed = /^\s*Tests\s+(\d+) passed((?:\s+\|\s+\d+ (?:skipped|pending|todo))*)(?:\s+\((\d+)\))?$/.exec(summaries[0] ?? '');
  const otherCounts = [...(passed?.[2] ?? '').matchAll(/(\d+) (skipped|pending|todo)/g)];
  const counts = [Number(passed?.[1]), ...otherCounts.map(match => Number(match[1]))];
  const total = counts.reduce((sum, count) => sum + count, 0);
  const files = lines.filter(line => /^\s*Test Files\s+/.test(line));
  if (suites.length !== 1 || !/\bFailed Suites 1\b/.test(suites[0])
    || /\bFailed Tests\b|\bUnhandled (?:Rejection|Error)s?\b|^\s*Errors\s+\d+ errors?\b/mi.test(text)
    || fails.length !== 1 || /^\s*Tests\s+\d+ failed\b/m.test(text)
    || summaries.length !== 1 || !passed || counts[0] < 1 || counts.some(count => !Number.isSafeInteger(count))
    || !Number.isSafeInteger(total) || (passed[3] !== undefined && Number(passed[3]) !== total)
    || new Set(otherCounts.map(match => match[2])).size !== otherCounts.length
    || files.length !== 1 || !/^\s*Test Files\s+1 failed\b/.test(files[0])) return null;
  const fail = /^\s*FAIL\s+(\S+)\s+\[\s*(\S+)\s*\]$/.exec(lines[fails[0]]);
  if (!fail || fail[1] !== fail[2]) return null;
  const error = lines.slice(fails[0] + 1).find(line => line.trim());
  if (!error?.startsWith('Error: ')) return null;
  const errors = lines.slice(lines.indexOf(files[0])).filter(line => line.startsWith('##[error]'));
  if (errors.length !== 1 || errors[0] !== '##[error]Process completed with exit code 1.') return null;
  return { file: fail[1], message: error.slice('Error: '.length).trim() };
}

/** Production uses only the code-owned list; the optional list is a pure expiry-test seam. */
export function matchSuiteFlake(file, message, now, list = MQ_SUITE_FLAKE_SIGNATURES) {
  if (typeof file !== 'string' || typeof message !== 'string' || !Number.isFinite(now) || !Array.isArray(list)) return null;
  const matches = list.filter(entry => entry?.file === file && entry.message instanceof RegExp
    && Number.isFinite(Date.parse(entry.expires)) && now < Date.parse(entry.expires)
    && entry.message.test(message));
  return matches.length === 1 ? matches[0] : null;
}

const reportStatuses = new Set(['passed', 'failed', 'skipped', 'pending', 'todo']);

function uniqueFile(report, file) {
  if (!Array.isArray(report?.testResults) || typeof file !== 'string'
    || report.testResults.some(entry => !entry || typeof entry !== 'object' || typeof entry.name !== 'string' || !reportStatuses.has(entry.status))) return null;
  const matches = report.testResults.filter(entry => entry.name === file || entry.name.endsWith(`/${file}`));
  if (matches.length !== 1) return null;
  const entry = matches[0];
  if (!Array.isArray(entry.assertionResults) || entry.assertionResults.some(a => !a || typeof a !== 'object' || !reportStatuses.has(a.status))) return null;
  return entry;
}

export function fileLoadFailedOnly(report, file, message) {
  const entry = uniqueFile(report, file);
  return entry !== null && entry.status === 'failed' && entry.assertionResults.length === 0
    && typeof entry.message === 'string' && entry.message.trim() === message
    && report.testResults.filter(result => result.status === 'failed').length === 1;
}

export function fileWholePassed(report, file) {
  const entry = uniqueFile(report, file);
  return entry !== null && entry.status === 'passed' && entry.assertionResults.some(a => a.status === 'passed')
    && !entry.assertionResults.some(a => a.status === 'failed')
    && !report.testResults.some(result => result.status === 'failed');
}
