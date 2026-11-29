import { expect, it, vi } from 'vitest';
import { readHeadCommitDate } from '../head-commit-date.mjs';

const sha = 'a'.repeat(40), date = '2026-11-01T00:00:00.000Z', clock = Date.parse(date);
const commit = { sha, committer: { date } };
const fixture = ({ output = JSON.stringify(commit), live = JSON.stringify({ headRefOid: sha }), over = {}, error } = {}) => {
  const exec = vi.fn((_f, args) => { if (error) throw error; return args[0] === 'api' ? output : live; });
  return { exec, result: readHeadCommitDate({ repo: 'o/n', number: 1, headRefOid: sha, exec, now: () => clock, ...over }) };
};
it('head-reader-timeout-buffer-boundary and lowercase exact argv', () => {
  const { result, exec } = fixture({ over: { headRefOid: sha.toUpperCase() } });
  expect(result).toEqual({ ok: true, value: date });
  expect(exec.mock.calls.map(c => c[1])).toEqual([['api', `repos/o/n/git/commits/${sha}`], ['pr', 'view', '1', '--json', 'headRefOid', '--repo=o/n']]);
  for (const [file, , opts] of exec.mock.calls) { expect(file).toBe('gh'); expect(opts).toMatchObject({ timeout: 60_000, maxBuffer: 1_048_576 }); }
});
it('keeps the existing 60-second cap on both reads and refuses either timeout without retrying', () => {
  for (const timeoutAt of [1, 2]) {
    const exec = vi.fn((_file, args) => {
      if (exec.mock.calls.length === timeoutAt) throw Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' });
      return JSON.stringify(args[0] === 'api' ? commit : { headRefOid: sha });
    });
    const result = readHeadCommitDate({ repo: 'o/n', number: 1, headRefOid: sha, exec, now: () => clock });
    expect(result).toEqual({ ok: false, reason: 'gh: timeout' });
    expect(exec).toHaveBeenCalledTimes(timeoutAt);
    expect(exec.mock.calls.map(([, , opts]) => opts.timeout)).toEqual(Array(timeoutAt).fill(60_000));
  }
});
it.each([undefined, null, '-o/n', 'a/..', 'a/.', 'o/n\n', {}, 'o', 'o/n/x'])('head-reader-repo-grammar %s', repo => {
  const r = fixture({ over: { repo } }); expect(r.result).toBeNull(); expect(r.exec).not.toHaveBeenCalled();
});
it.each([
  ['invalid arguments', { over: { number: 0 } }], ['invalid arguments', { over: { number: Number.MAX_SAFE_INTEGER + 1 } }],
  ...[7, 39, 41].map(n => ['invalid arguments', { over: { headRefOid: 'a'.repeat(n) } }]),
  ...[-1, 300_001, Infinity, NaN, '0'].map(toleranceMs => ['invalid arguments', { over: { toleranceMs } }]),
  ['invalid arguments', { over: { exec: undefined } }], ['clock unreadable', { over: { now: () => { throw 42; } } }],
  ['clock unreadable', { over: { now: () => Infinity } }], ['gh: timeout', { error: Error('timeout\nsecret') }],
  ['head commit malformed-json: empty', { output: '' }], ['head commit sha invalid', { output: '{}' }],
  ['head commit sha mismatch', { output: JSON.stringify({ ...commit, sha: 'b'.repeat(40) }) }],
  ['head commit date missing', { output: JSON.stringify({ sha }) }],
  ['head commit date not text (number)', { output: JSON.stringify({ sha, committer: { date: 1 } }) }],
  ['head commit date not a date', { output: JSON.stringify({ sha, committer: { date: 'bad' } }) }],
  ['head commit date in the future', { output: JSON.stringify({ sha, committer: { date: new Date(clock + 300_001).toISOString() } }) }],
  ['live head sha invalid', { live: '{}' }], ['head moved during read', { live: JSON.stringify({ headRefOid: 'b'.repeat(40) }) }],
])('head-date-reason-table %s', (reason, opts) => expect(fixture(opts).result).toEqual({ ok: false, reason }));
it.each([null, {}, Symbol(), 1n, new Proxy({}, {}), Object.create(null), Buffer.from('{'), '{'])('head-date-never-throws %s', output => {
  expect(fixture({ output }).result).toMatchObject({ ok: false, reason: expect.any(String) });
});
it.each(['2026-11-01T01:00:00+01:00', 'November 1, 2026 00:00:00 GMT'])('head-reader-date-output-format %s', dateText => {
  expect(fixture({ output: JSON.stringify({ sha, committer: { date: dateText } }) }).result).toEqual({ ok: true, value: date });
});
it.each([0, 300_000])('head-reader-future-boundary-inclusive %s', toleranceMs => {
  const value = new Date(clock + toleranceMs).toISOString();
  expect(fixture({ over: { toleranceMs }, output: JSON.stringify({ sha, committer: { date: value } }) }).result).toEqual({ ok: true, value });
});
