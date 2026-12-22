import { describe, expect, it, vi } from 'vitest';
import { decideWaiverClearanceLapse } from '../merge-ai-prs.mjs';
import { classifySkipReason } from '../lib/drain-skip-reasons.mjs';
import { clearanceLedgerRows } from '../lib/__tests__/fixtures/clearance-ledger-rows.mjs';

const HEAD = 'a'.repeat(40);
const CLEARED = 'c'.repeat(40);
const clearance = (head, author = 'chalbert', extra = '') => ({
  id: 'IC_clearance', author: { login: author }, createdAt: '2026-11-28T12:00:00Z',
  body: `<!-- reviewed-sha: ${head} -->\n<!-- cleared-human: chalbert -->${extra}`,
});

// Every effect is injected. No cwd, checkout, clock or host command is consulted.
function fixture({ head = HEAD, comments = [], exec, readComments, expectedHeadSha = HEAD } = {}) {
  const run = vi.fn(exec ?? (() => JSON.stringify({ headRefOid: head })));
  const read = vi.fn(readComments ?? (() => comments));
  const result = decideWaiverClearanceLapse({ pr: 3432, repo: 'fixture/repo', expectedHeadSha, exec: run, readComments: read,
    readLedgerEvents: () => clearanceLedgerRows({ repo: 'fixture/repo', pr: 3432, headSha: HEAD }) });
  return { result, run, read };
}

function expectUnreadable(result) {
  expect(result).toMatchObject({ action: 'defer', applyLabel: null });
  expect(result.reason).toMatch(/^review acceptance verification unreadable/);
  expect(classifySkipReason(result.reason)).toBe('review-hold');
}

describe('waiver clearance lapse', () => {
  it('no clearance history passes', () => {
    const { result, run, read } = fixture();
    expect(result.action).toBe('merge');
    expect(run).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith(3432, { repo: 'fixture/repo', exec: run });
    expect(run.mock.calls[0].slice(0, 2)).toEqual(['gh', ['pr', 'view', '3432', '--repo', 'fixture/repo', '--json', 'headRefOid']]);
  });

  it('clearance at the live head passes', () => {
    expect(fixture({ comments: [clearance(HEAD)] }).result.action).toBe('merge');
  });

  it('later-head clearance lapses without review:accepted', () => {
    const { result } = fixture({ comments: [clearance(CLEARED)] });
    expect(result).toMatchObject({ action: 'park', humanRequired: true });
    expect(result.reason).toMatch(/^review:human — human clearance lapsed/);
    expect(result.reason).toContain('a re-clear of this head is required');
    expect(classifySkipReason(result.reason)).toBe('review-hold');
  });

  it('carry-only thread lapses', () => {
    const { result } = fixture({ comments: [clearance(HEAD, 'chalbert', '\n<!-- human-clearance-carried: incomplete -->')] });
    expect(result).toMatchObject({ action: 'park', humanRequired: true });
    expect(result.reason).toContain('no human-original clearance on this thread');
  });

  it('forged clearance from an untrusted author is ignored', () => {
    expect(fixture({ comments: [clearance(CLEARED, 'foreign-user')] }).result.action).toBe('merge');
  });

  it.each([
    ['throw', () => { throw Error('head read failed'); }],
    ['non-JSON', () => '{'],
    ['missing headRefOid', () => '{}'],
    ['12-hex head', () => JSON.stringify({ headRefOid: HEAD.slice(0, 12) })],
  ])('unreadable head defers: %s', (_name, exec) => {
    const { result, run, read } = fixture({ exec });
    expectUnreadable(result);
    expect(run).toHaveBeenCalledTimes(1);
    expect(read).not.toHaveBeenCalled();
  });

  it('incomplete thread defers', () => {
    const { result, run, read } = fixture({ readComments: () => { throw Error('comment count disagrees with listed rows'); } });
    expectUnreadable(result);
    expect(run).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it.each([null, {}, 'partial'])('malformed thread %j defers', (comments) => {
    expectUnreadable(fixture({ comments }).result);
  });

  it('head differs from pass-start head defers', () => {
    const { result, read } = fixture({ head: CLEARED });
    expectUnreadable(result);
    expect(result.reason).toContain(HEAD.slice(0, 9));
    expect(result.reason).toContain(CLEARED.slice(0, 9));
    expect(read).not.toHaveBeenCalled();
  });

  it.each([null, undefined, '', HEAD.slice(0, 12)])('missing pass-start head defers (input=%j)', (expectedHeadSha) => {
    // Explicit undefined must reach the helper rather than the fixture's default.
    const run = vi.fn(() => JSON.stringify({ headRefOid: HEAD }));
    const read = vi.fn(() => []);
    expectUnreadable(decideWaiverClearanceLapse({ pr: 3432, repo: 'fixture/repo', expectedHeadSha, exec: run, readComments: read }));
    expect(read).not.toHaveBeenCalled();
  });

  it('head read is bounded', () => {
    const { run } = fixture();
    expect(run.mock.calls[0][2]).toMatchObject({ timeout: 60_000, maxBuffer: 67108864 });
  });

  it.each(['ETIMEDOUT', 'ENOBUFS'])('head read bound %s defers and requires another verification pass', (code) => {
    const { result, read } = fixture({ exec: () => { throw Object.assign(Error(code), { code }); } });
    expectUnreadable(result);
    expect(result.reason).toContain('merge deferred this pass');
    expect(read).not.toHaveBeenCalled();
  });
});
