// "No" counts only if a complete answer in one fixed form says it for every finding.
import { describe, expect, it, vi } from 'vitest';
import { gqlAccount } from '../../lib/__tests__/helpers/our-account-facts.mjs';
import { applyRecheck, parseSeatAnswer, priorRedTeamRow, RED_TEAM_SEAT, renderRedTeamComment, runRedTeam } from '../review-extra-seats.mjs';
import { redTeamBrokePr } from '../../lib/review-red-team-policy.mjs';
import { hadSecurityFinding } from '../../lib/review-security-history.mjs';
import { isKnownMachineBody } from '../../lib/accept-carry-forward.mjs';
import { informationalProvenance } from '../../lib/carried-provenance.mjs';
import { REVIEW_SEAT_DISPATCH_KIND } from '../../lib/provider-routing.mjs';

const REPO = 'web-everything/web-everything', PR = 5, REV = 'a'.repeat(40);
const found = { summary: 'the loop is wrong', category: 'edge-case', file: 'a.ts', line: 1, impactIfUnfixed: 'cosmetic', failure_scenario: 'x' };
const check = (index = 0) => ({ index, confirmed: false, unverifiable: false, reason: 'relevant code refutes claim', filesRead: ['a.ts'],
  findingClass: 'live-reproduced', classBasis: 'read' });
const stored = { summary: 'the loop is wrong', category: 'edge-case', file: 'a.ts', line: 1, impactIfUnfixed: 'cosmetic', couldBeSecurity: false,
  confirmedByRecheck: false, recheckOutcome: 'not confirmed', filesRead: ['a.ts'] };
const row = (over = {}) => ({ dispatchKind: REVIEW_SEAT_DISPATCH_KIND, seat: RED_TEAM_SEAT.seat, status: 'ok', provider: 'codex', model: 'm',
  callId: 'c', rev: REV, pr: PR, repo: REPO, recheckStatus: 'ok', confirmedMissCount: 0, foldedVerdict: 'accept', findingsCount: 1, findings: [stored], ...over });
const trusted = { author: { login: 'web-everything[bot]', ...gqlAccount('web-everything[bot]') } };
const comment = () => renderRedTeamComment({ pr: PR, rev: REV, provider: 'codex', model: 'm', recheckStatus: 'ok', foldedVerdict: 'accept',
  findings: [{ ...stored, recheckReason: 'relevant code refutes claim' }] });
const clean = () => renderRedTeamComment({ pr: PR, rev: REV, provider: 'codex', model: 'm', findings: [], recheckStatus: 'not-needed', foldedVerdict: 'accept' });
const answerNo = value => applyRecheck([found], value)[0].couldBeSecurity === undefined;
const seatNo = finding => {
  const out = parseSeatAnswer(JSON.stringify({ lenses: { 'red-team': { verdict: 'changes', findings: [finding] } } }), [RED_TEAM_SEAT])['red-team'];
  return out.ok && out.findings[0].couldBeSecurity === undefined;
};
const rowNo = r => !redTeamBrokePr([r], PR, REPO);
const commentNo = body => !hadSecurityFinding([{ ...trusted, body }]);
const without = (object, key) => Object.fromEntries(Object.entries(object).filter(([k]) => k !== key));

describe('a complete "no" gives the skip its answer', () => {
  it('from the re-check, the seat, the stored row and the comment', () => {
    expect(answerNo({ checks: [check()] })).toBe(true);
    expect(seatNo(found)).toBe(true);
    expect(rowNo(row())).toBe(true);
    expect(rowNo(row({ findings: [], findingsCount: 0, recheckStatus: 'not-needed' }))).toBe(true);
    expect(commentNo(comment())).toBe(true);
    expect(commentNo(clean())).toBe(true);
  });
});

describe('one change to a complete "no" gives no skip', () => {
  it.each([
    ['an extra field in the check', { checks: [{ ...check(), category: 'note' }] }],
    ['an extra field beside the checks', { checks: [check()], note: 'x' }],
    ['a missing field', { checks: [without(check(), 'unverifiable')] }],
    ['a missing check', { checks: [] }],
    ['a second entry', { checks: [check(), check(1)] }],
    ['a string instead of false', { checks: [{ ...check(), confirmed: 'false' }] }],
    ['null', { checks: [{ ...check(), unverifiable: null }] }],
    ['an unknown class', { checks: [{ ...check(), findingClass: 'other' }] }],
    ['an index out of range', { checks: [check(1)] }],
    ['an index as text', { checks: [{ ...check(), index: '0' }] }],
    ['an entry that is a list', { checks: [[check()]] }],
  ])('re-check: %s', (_name, value) => expect(answerNo(value)).toBe(false));

  it('re-check: an index twice', () => {
    expect(applyRecheck([found, found], { checks: [check(0), check(0)] }).map(f => f.couldBeSecurity)).toEqual([true, true]);
  });

  it.each([
    ['an extra field', { ...found, note: 'x' }], ['a missing field', without(found, 'file')],
    ['an unknown class', { ...found, findingClass: 'other' }], ['null for text', { ...found, category: null }],
  ])('seat finding: %s', (_name, finding) => expect(seatNo(finding)).toBe(false));

  it.each([
    ['an extra field', { findings: [{ ...stored, note: 'x' }] }],
    ['a missing answer', { findings: [without(stored, 'couldBeSecurity')] }],
    ['a second entry', { findings: [stored, stored] }],
    ['a string instead of false', { findings: [{ ...stored, couldBeSecurity: 'false' }] }],
    ['null', { findings: [{ ...stored, couldBeSecurity: null }] }],
    ['a count one too high', { findingsCount: 2 }],
    ['a count one too low', { findingsCount: 0 }],
    ['a dropped finding', { droppedFindings: 1 }],
  ])('stored row: %s', (_name, over) => expect(rowNo(row(over))).toBe(false));

  const lines = body => body.split('\n');
  const at = (body, start) => lines(body).findIndex(l => l.startsWith(start));
  const splice = (body, index, remove, ...add) => { const out = lines(body); out.splice(index, remove, ...add); return out.join('\n'); };
  it.each([
    ['a line before the first finding', b => splice(b, at(b, '1. '), 0, '   - Security: none')],
    ['a line twice', b => splice(b, at(b, '   - Re-check'), 0, lines(b)[at(b, '   - Re-check')])],
    ['a line in the wrong place', b => { const s = at(b, '   - Security'), out = lines(b); [out[s], out[s + 1]] = [out[s + 1], out[s]]; return out.join('\n'); }],
    ['an unknown line', b => splice(b, at(b, '1. ') + 1, 0, 'see also')],
    ['shortened text', b => b.slice(0, b.lastIndexOf('\n'))],
    ['shortened head line', b => splice(b, 3, 1, lines(b)[3].slice(0, -10))],
    ['a count off by one', b => b.replace('1 possible break(s)', '2 possible break(s)')],
    ['an index off by one', b => b.replace('\n1. ', '\n2. ')],
    ['a missing answer line', b => splice(b, at(b, '   - Security'), 1)],
  ])('comment: %s', (_name, change) => {
    const body = change(comment());
    expect(body).not.toBe(comment());
    expect(commentNo(body)).toBe(false);
  });
});

describe('the four places', () => {
  it('a re-check answer for no finding is a yes, whatever its category says', () => {
    expect(answerNo({ checks: [check(), { index: 7, category: 'security' }] })).toBe(false);
  });

  it('a security field beside harmless checks is a yes', () => {
    expect(answerNo({ checks: [check()], securityReachableToday: true })).toBe(false);
  });

  it('a row with a dropped finding and an empty list is not published as "reported nothing"; the pass runs again, once', async () => {
    const bad = row({ findings: [], findingsCount: 1, recheckStatus: 'not-needed' });
    expect(priorRedTeamRow([bad], PR, REV, REPO)).toBeNull();
    const posted = [];
    const io = { env: {}, now: () => 1_000, log: vi.fn(), readRecords: () => [bad], listComments: () => [],
      postComment: ({ body }) => posted.push(body), cliAvailable: () => { throw Error('provider reached'); } };
    const read = { repo: REPO, title: 't', body: '', diffText: 'diff --git a/x b/x\n+x\n', netChangedFiles: ['worker.js'], netRenameSources: [], netBasis: { rev: REV } };
    const out = await runRedTeam({ pr: PR, repo: REPO, lanePath: '/lane', env: {}, loopPayload: { verdict: { verdict: 'accept' }, findings: { read } } }, io);
    expect(out).toEqual({ status: 'error', reason: 'provider reached' });
    expect(posted).toEqual([]);
    // The row the new pass writes is whole, so the next run resumes it.
    const whole = row({ findings: [], findingsCount: 0, recheckStatus: 'not-needed', callId: 'd' });
    expect(priorRedTeamRow([bad, whole], PR, REV, REPO)).toBe(whole);
    // The newest decides: an older clean row never stands in for one that cannot be read.
    expect(priorRedTeamRow([whole, bad], PR, REV, REPO)).toBeNull();
  });

  it.each([
    ['a ruled rerun with a wrong count', { findings: [], findingsCount: 1, recheckStatus: 'not-needed', ruledResult: { id: 7, at: '2026-12-30T00:00:00Z' } }, 'not-owed'],
    ['a finding that is no object', { findings: [null], findingsCount: 1 }, 'error'],
  ])('%s: nothing is published and nothing runs again', async (_name, fields, status) => {
    const bad = row(fields);
    expect(priorRedTeamRow([bad], PR, REV, REPO)).toBe(bad);
    const posted = [], asked = vi.fn(() => { throw Error('provider reached'); });
    const io = { env: {}, now: () => 1_000, log: vi.fn(), readRecords: () => [bad], listComments: () => [],
      postComment: ({ body }) => posted.push(body), cliAvailable: asked };
    const read = { repo: REPO, title: 't', body: '', diffText: 'diff --git a/x b/x\n+x\n', netChangedFiles: ['worker.js'], netRenameSources: [], netBasis: { rev: REV } };
    const out = await runRedTeam({ pr: PR, repo: REPO, lanePath: '/lane', env: {}, loopPayload: { verdict: { verdict: 'accept' }, findings: { read } } }, io);
    expect(out.status, out.reason).toBe(status);
    expect(asked).not.toHaveBeenCalled();
    expect(posted).toEqual([]);
  });

  it('a row with a recorded break is still published', () => {
    const broke = row({ findingsCount: 2, confirmedMissCount: 1, findings: [{ ...stored, confirmedByRecheck: true }] });
    expect(priorRedTeamRow([broke], PR, REV, REPO)).toBe(broke);
  });

  it('a Security line with no finding of its own is no "no" for the history or the carry readers', () => {
    const body = comment().replace('\n1. ', '\n   - Security: possible\n1. ');
    expect(commentNo(body)).toBe(false);
    expect(isKnownMachineBody(body, trusted)).toBe(false);
    expect(informationalProvenance(body, REV, PR)).toBe(false);
    expect(isKnownMachineBody(comment(), trusted)).toBe(true);
    expect(informationalProvenance(comment(), REV, PR)).toBe(true);
  });
});
