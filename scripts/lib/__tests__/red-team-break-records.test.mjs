// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { encodeBreakRecord, decodeBreakRecords, BREAK_RECORD_PREFIX } from '../red-team-break-records.mjs';
import { readRedTeamBreakRecords } from '../red-team-check-run.mjs';
import { renderRedTeamComment } from '../../operations/review-extra-seats.mjs';

const fixtureApp = 123;
const head = 'a'.repeat(40), repo = 'o/r', pr = 7, appId = fixtureApp;
const identity = { repo, pr, head, appId };
const finding = { summary: 'break', category: 'edge-case', impactIfUnfixed: 'broken', file: 'scripts/x.mjs', line: 3, confirmedByRecheck: true };
const comment = { id: 'IC_break', createdAt: '2026-12-10T01:00:00Z', author: { id: 332649731, type: 'Bot' },
  body: renderRedTeamComment({ pr, rev: head, provider: 'codex', model: 'm', findings: [finding], recheckStatus: 'ok', foldedVerdict: 'changes' }) };
const run = (comments = [comment]) => ({ id: 1, name: 'red-team', external_id: `${repo}#${pr}`, head_sha: head,
  app: { id: appId }, status: 'completed', conclusion: 'failure',
  output: { title: 'Red team held', text: encodeBreakRecord({ ...identity, comments }) } });
const decode = checkRuns => decodeBreakRecords({ ...identity, checkRuns });

describe('durable red-team break records', () => {
  it('retains an earlier break after a newer clean round and deduplicates retried publications', () => {
    expect(decode([run(), { ...run([]), id: 2, conclusion: 'success' }, run()])).toEqual([comment]);
  });
  it.each([
    ['foreign app', { app: { id: 1 } }], ['foreign PR', { external_id: 'o/r#8' }],
    ['foreign repo', { external_id: 'other/r#7' }], ['old head', { head_sha: 'b'.repeat(40) }],
  ])('ignores a record from a %s', (_name, fields) => expect(decode([{ ...run(), ...fields }])).toEqual([]));
  it('does not snapshot untrusted comments or ordinary edited notes', () => {
    const rows = [{ ...comment, author: { id: 1, type: 'User' } }, { ...comment, body: 'Review parked.' }];
    expect(decode([run(rows)])).toEqual([]);
  });
  it('refuses a missing or edited break already present in the stored seal', () => {
    expect(() => encodeBreakRecord({ ...identity, comments: [], sealed: { findings: [finding] } }))
      .toThrow(/stored evidence/);
    expect(() => encodeBreakRecord({ ...identity, comments: [comment], sealed: { unreadable: true } }))
      .toThrow(/stored evidence/);
  });
  it.each(['failure', 'success'])('a legacy %s round without a snapshot holds until a new head', conclusion => {
    expect(() => decode([{ ...run(), conclusion, output: { title: 'Red team held' } }])).toThrow(/new head/);
  });
  it.each(['Policy-clear: Red team clear', 'Live-check: Red team clear'])('a %s publication is not a round', title => {
    expect(decode([{ ...run(), output: { title } }])).toEqual([]);
  });
  it.each([
    'broken JSON', BREAK_RECORD_PREFIX + '{',
    BREAK_RECORD_PREFIX + JSON.stringify({ ...identity, pr: 8, comments: [comment] }),
    BREAK_RECORD_PREFIX + JSON.stringify({ ...identity, comments: [{ ...comment, id: null }] }),
    BREAK_RECORD_PREFIX + JSON.stringify({ ...identity, comments: [{ ...comment, createdAt: 'bad' }] }),
    BREAK_RECORD_PREFIX + JSON.stringify({ ...identity, comments: [{ ...comment, body: 'Review parked.' }] }),
    BREAK_RECORD_PREFIX + ' '.repeat(60_000),
  ])('refuses malformed, mismatched or oversized evidence %#', text => {
    expect(() => decode([{ ...run(), output: { text } }])).toThrow();
  });
  it('refuses an oversized snapshot instead of truncating it', () => {
    expect(() => encodeBreakRecord({ ...identity, comments: [{ ...comment, body: comment.body + 'x'.repeat(60_000) }] })).toThrow(/bound/);
  });
  it.each([
    { total_count: 2, check_runs: [run()] }, { total_count: 101, check_runs: Array(101).fill(run()) },
    { total_count: 1, check_runs: null },
  ])('the GitHub reader fails closed on incomplete history %#', data => {
    expect(() => readRedTeamBreakRecords({ repo, pr, headSha: head, appId, gh: () => JSON.stringify(data) })).toThrow(/incomplete/);
  });
  it('the bounded GitHub reader reads all runs rather than only the latest', () => {
    const gh = (args, options) => {
      expect(args[1]).toContain('filter=all&per_page=100');
      expect(options.timeout).toBe(60_000);
      return JSON.stringify({ total_count: 2, check_runs: [run([]), run()] });
    };
    expect(readRedTeamBreakRecords({ repo, pr, headSha: head, appId, gh })).toEqual([comment]);
  });
});
