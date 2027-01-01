// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { redTeamOwedFor, breakOnAnotherRow, RED_TEAM_RELEASE_DISPATCH_KIND } from '../review-red-team-policy.mjs';
import { sealedBreakKeys } from '../red-team-shared.mjs';
import { VERDICTS } from '../jury-core.mjs';

describe('redTeamOwedFor: confirm-step accept of prevention-outstanding (live #6949)', () => {
  it('owes a red team when the run was confirmed accept', () => {
    expect(redTeamOwedFor({ verdict: { verdict: 'prevention-outstanding' }, findings: { confirm: 'accept' } })).toBe(true);
  });
  it('does not owe one without the accept confirm', () => {
    expect(redTeamOwedFor({ verdict: { verdict: 'prevention-outstanding' }, findings: {} })).toBe(false);
    expect(redTeamOwedFor({ verdict: { verdict: 'prevention-outstanding' }, findings: { confirm: 'reject' } })).toBe(false);
  });
  it('still owes on a plain accept and not on changes', () => {
    expect(redTeamOwedFor({ verdict: { verdict: 'accept' } })).toBe(true);
    expect(redTeamOwedFor({ verdict: { verdict: 'changes' }, findings: { confirm: 'accept' } })).toBe(false);
  });
});

describe('redTeamOwedFor: operator clearance over a needs-human review (CLEARANCE-OWES-RED-TEAM)', () => {
  const head = 'a'.repeat(40);
  const cleared = (over = {}) => ({ verdict: { verdict: 'needs-human' }, operatorClearedHead: head,
    findings: { read: { netBasis: { rev: head } } }, ...over });
  it('owes one pass when the job proved the clearance on the reviewed head, leaving the verdict as it was', () => {
    const payload = cleared();
    expect(redTeamOwedFor(payload)).toBe(true);
    expect(payload.verdict).toEqual({ verdict: 'needs-human' });
  });
  it.each([
    ['no flag', { operatorClearedHead: undefined }], ['another head', { operatorClearedHead: 'b'.repeat(40) }],
    ['a short head', { operatorClearedHead: 'a'.repeat(12) }], ['a carried verdict', { carriedFrom: 'b'.repeat(40) }],
    ['an unknown verdict', { verdict: { verdict: 'maybe' } }], ['no verdict', { verdict: {} }],
    ['no reviewed head', { findings: {} }],
  ])('owes nothing with %s', (_name, over) => {
    expect(redTeamOwedFor(cleared(over))).toBe(false);
  });
  it.each(Object.values(VERDICTS))('owes a proven clearance its pass whatever the review said: %s', verdict => {
    expect(redTeamOwedFor(cleared({ verdict: { verdict } }))).toBe(true);
  });
});

describe('the proof of a release', () => {
  const finding = { summary: 's', category: 'edge-case', file: 'x.mjs', line: 1, confirmedByRecheck: true };
  const ruledResult = { id: 'IC_1', at: 100 };
  const releasedBreakKeys = sealedBreakKeys([finding]);
  const earlier = { dispatchKind: 'review-seat', seat: 'red-team', status: 'ok', callId: 'first', findings: [finding], confirmedMissCount: 1 };
  const rerun = { dispatchKind: 'review-seat', seat: 'red-team', status: 'ok', callId: 'rerun', findings: [], ruledResult,
    releasedBreakKeys, releaseAwaitsPublication: true };
  const proof = at => ({ dispatchKind: RED_TEAM_RELEASE_DISPATCH_KIND, redTeamCallId: 'rerun', ruledResult: { ...ruledResult, at }, releasedBreakKeys });

  it.each([['the ruling of that time', 100, false], ['a ruling of another time', 101, true]])(
    'releases only for %s', (_name, at, held) => {
      expect(breakOnAnotherRow([earlier, rerun, proof(at)], rerun)).toBe(held);
    });
});
