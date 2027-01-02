// One check of a red-team record, asked by the merge check, the carry readers, stored rows and the publisher alike.
import { describe, expect, it } from 'vitest';
import { gqlAccount } from '../../lib/__tests__/helpers/our-account-facts.mjs';
import { RED_TEAM_SEAT, renderRedTeamComment } from '../review-extra-seats.mjs';
import { breakOnAnotherRow, finishedWholeRedTeamSeat, publishableEvidence } from '../../lib/review-red-team-policy.mjs';
import { redTeamEnqueueHold } from '../../lib/drain-queue-safety.mjs';
import { isPublishableRedTeamResult, parseRedTeamComment } from '../../lib/red-team-gate.mjs';
import { isKnownMachineBody } from '../../lib/accept-carry-forward.mjs';
import { informationalProvenance } from '../../lib/carried-provenance.mjs';
import { REVIEW_SEAT_DISPATCH_KIND } from '../../lib/provider-routing.mjs';

const PR = 5, REV = 'a'.repeat(40);
const finding = { summary: 'the loop is wrong', category: 'edge-case', file: 'a.ts', line: 1, impactIfUnfixed: 'cosmetic', couldBeSecurity: false,
  confirmedByRecheck: false, recheckOutcome: 'not confirmed', filesRead: ['a.ts'], findingClass: 'live-reproduced', classBasis: 'read',
  failure_scenario: 'x', recheckReason: 'relevant code refutes claim' };
const comment = (over = {}) => renderRedTeamComment({ pr: PR, rev: REV, provider: 'codex', model: 'm', recheckStatus: 'ok', foldedVerdict: 'accept',
  findings: [{ ...finding, ...over }] });
const trusted = { author: { login: 'web-everything[bot]', ...gqlAccount('web-everything[bot]') } };
const publishable = body => isPublishableRedTeamResult(parseRedTeamComment(body));
const hold = body => redTeamEnqueueHold({ comments: [{ ...trusted, body }], pr: PR, head: REV, env: {} });
const row = over => ({ dispatchKind: REVIEW_SEAT_DISPATCH_KIND, seat: RED_TEAM_SEAT.seat, status: 'ok', recheckStatus: 'ok', confirmedMissCount: 0,
  foldedVerdict: 'accept', findingsCount: 1, findings: [{ ...finding, ...over }] });

describe('a whole comment', () => {
  it('is read by the merge check and the carry readers', () => {
    expect(publishable(comment())).toBe(true);
    expect(hold(comment())).toBeNull();
    expect(isKnownMachineBody(comment(), trusted)).toBe(true);
    expect(informationalProvenance(comment(), REV, PR)).toBe(true);
  });
});

describe('a damaged or contradictory comment is no clean reading', () => {
  it.each([
    ['files read that say security beside "Security: none"', comment().replace('Files read: a.ts', 'Files read: scripts/lib/auth.mjs')],
    ['an unknown extra class', comment().replace('   - Security: none', '   - Also class: open-door\n   - Security: none')],
    ['a missing heading', comment().replace(/^### .*\n/m, '')],
    ['a missing closing line', comment().split('\n').slice(0, -2).join('\n')],
  ])('%s', (_name, body) => {
    expect(publishable(body)).toBe(false);
    expect(hold(body)).not.toBeNull();
    expect(isKnownMachineBody(body, trusted)).toBe(false);
    expect(informationalProvenance(body, REV, PR)).toBe(false);
  });
});

describe('a stored row and a stored result', () => {
  it('are whole with files read that a comment can show', () => {
    expect(finishedWholeRedTeamSeat(row({}))).toBe(true);
    expect(publishableEvidence(row({}))).toBe(true);
  });

  it.each([['the name "none"', 'none'], ['a path too long to post', 'a'.repeat(601)]])('a file read under %s is not', (_name, path) => {
    const r = row({ filesRead: [path] });
    expect(finishedWholeRedTeamSeat(r)).toBe(false);
    expect(publishableEvidence(r)).toBe(false);
  });
});

describe('an older finished row beside a newer clean one', () => {
  const empty = over => ({ ...row({}), findings: [], findingsCount: 0, recheckStatus: 'not-needed', ...over });
  const clean = empty({});

  it.each([
    ['needs-human with nothing listed', { foldedVerdict: 'needs-human' }],
    ['needs-human with no count', { foldedVerdict: 'needs-human', confirmedMissCount: undefined }],
    ['an unknown verdict', { foldedVerdict: 'maybe' }],
  ])('%s stops it', (_name, over) => {
    const older = empty(over);
    expect(finishedWholeRedTeamSeat(older)).toBe(true);
    expect(breakOnAnotherRow([older, clean], clean)).toBe(true);
  });

  it.each([
    ['a clean one', {}],
    ['one with no count and no verdict', { confirmedMissCount: undefined, foldedVerdict: undefined }],
    ['an unfinished one', { recheckStatus: 'error' }],
  ])('%s does not', (_name, over) => {
    expect(breakOnAnotherRow([empty(over), clean], clean)).toBe(false);
  });
});
