// A red-team comment counts as a finished result only when its heading, recorded verdict, list and closing line say
// the same. One that reports a confirmed break holds its request whatever else it says.
import { describe, expect, it } from 'vitest';
import { gqlAccount } from '../../lib/__tests__/helpers/our-account-facts.mjs';
import { RED_TEAM_SEAT, renderRedTeamComment } from '../review-extra-seats.mjs';
import { breakOnAnotherRow } from '../../lib/review-red-team-policy.mjs';
import { RED_TEAM_BREAK_HOLD, redTeamClearProof, redTeamEnqueueHold } from '../../lib/drain-queue-safety.mjs';
import { isPublishableRedTeamResult, parseRedTeamComment, readRedTeamDisposition, redTeamForHead,
  redTeamMarker } from '../../lib/red-team-gate.mjs';
import { isKnownMachineBody } from '../../lib/accept-carry-forward.mjs';
import { informationalProvenance } from '../../lib/carried-provenance.mjs';
import { hadSecurityFinding } from '../../lib/review-security-history.mjs';
import { storedRedTeamSecurity } from '../../lib/red-team-run-result.mjs';
import { REVIEW_SEAT_DISPATCH_KIND } from '../../lib/provider-routing.mjs';

const PR = 5, REV = 'a'.repeat(40), NEXT = 'b'.repeat(40);
const refuted = { summary: 'the loop is wrong', category: 'edge-case', file: 'a.ts', line: 1, impactIfUnfixed: 'cosmetic', couldBeSecurity: false,
  confirmedByRecheck: false, recheckOutcome: 'not confirmed', filesRead: ['a.ts'], findingClass: 'live-reproduced', classBasis: 'read',
  failure_scenario: 'x', recheckReason: 'relevant code refutes claim' };
const confirmed = impact => ({ ...refuted, summary: `a ${impact} break`, impactIfUnfixed: impact, confirmedByRecheck: true,
  recheckOutcome: 'confirmed', recheckReason: 'demonstrated break' });
const unverifiable = { ...refuted, summary: 'unread', recheckOutcome: 'unverifiable', filesRead: [], recheckReason: 'insufficient evidence' };
const render = (findings, over = {}) => renderRedTeamComment({ pr: PR, rev: REV, provider: 'codex', model: 'm', findings,
  recheckStatus: findings.length ? 'ok' : 'not-needed', foldedVerdict: 'accept', ...over });

const trusted = { author: { login: 'web-everything[bot]', ...gqlAccount('web-everything[bot]') } };
const posted = (body, createdAt = '2027-01-01T00:00:00Z') => ({ ...trusted, body, createdAt });
const publishable = body => isPublishableRedTeamResult(parseRedTeamComment(body));
const hold = (comments, head = REV) => redTeamEnqueueHold({ comments, pr: PR, head, env: {} });
const disposition = body => readRedTeamDisposition({ comments: [posted(body)], pr: PR, head: REV, env: {} });

/** Every reader's answer for one comment. */
const readAs = (body, head = REV) => ({
  publishable: publishable(body),
  held: hold([posted(body)], head),
  clear: redTeamClearProof({ comments: [posted(body)], pr: PR, head }).ok,
  carried: isKnownMachineBody(body, trusted),
  provenance: informationalProvenance(body, head, PR),
});
const expectNotCounted = body => {
  const read = readAs(body);
  expect(read).toMatchObject({ publishable: false, clear: false, carried: false, provenance: false });
  expect(read.held).not.toBeNull();
  expect(hadSecurityFinding([posted(body)])).toBe(true);
};

const replaceHeading = (body, heading) => body.replace(/^### .*$/m, `### Post-accept red team — ${heading}`);
const dropClosing = body => body.split('\n').slice(0, -2).join('\n');
const nothing = 'The red team tried to break this change and reported nothing.';

describe('an empty list is whole only when the rest of the comment says nothing was found', () => {
  it.each([
    ['a heading that reports a confirmed break', replaceHeading(render([]), "1 possible break(s), 1 confirmed by Claude's re-check")],
    ['a heading that reports a possible break', replaceHeading(render([]), "1 possible break(s), 0 confirmed by Claude's re-check")],
    ['a second check beside no finding', render([]).replace(' · recorded verdict', ' · re-check ok · recorded verdict')],
    ['the verdict "changes"', render([], { foldedVerdict: 'changes' })],
    ['the closing line of a list', render([]).replace(nothing, "A confirmed break is recorded as a miss for the accepting review and for the builder's model.")],
  ])('%s', (_name, body) => expectNotCounted(body));
});

describe('a confirmed finding does not spare the comment the check', () => {
  const beside = (impact, second = refuted) => render([confirmed(impact), second]);
  it.each([
    ['cosmetic, beside files read that say security', beside('cosmetic').replace(/(Security: none[\s\S]*?Security: none[\s\S]*?)Files read: a\.ts/, '$1Files read: scripts/lib/auth.mjs')],
    ['degraded, beside an unknown extra class', beside('degraded').replace(/(2\. [\s\S]*?)   - Security: none/, '$1   - Also class: open-door\n   - Security: none')],
    ['cosmetic, beside a "no" that says "demonstrated break"', beside('cosmetic', { ...refuted, recheckReason: 'demonstrated break' })],
    ['cosmetic, with a heading that counts none confirmed', replaceHeading(render([confirmed('cosmetic')]), "1 possible break(s), 0 confirmed by Claude's re-check")],
    ['cosmetic, with no closing line', dropClosing(render([confirmed('cosmetic')]))],
    ['cosmetic, with no second check named', render([confirmed('cosmetic')]).replace(' · re-check ok', '')],
    ['cosmetic, with no recorded verdict', render([confirmed('cosmetic')], { foldedVerdict: null })],
  ])('%s', (_name, body) => {
    expect(readAs(body)).toMatchObject({ publishable: false, carried: false, provenance: false });
    expect(hold([posted(body)])).not.toBeNull();
  });
});

describe('a "not confirmed" whose second check says otherwise', () => {
  it.each(['demonstrated break', 'insufficient evidence'])('"%s"', reason => expectNotCounted(render([{ ...refuted, recheckReason: reason }])));
});

describe('a file read that a stored row may not name', () => {
  it.each([
    ['a path too long to post', 'a'.repeat(601)],
    ['"none" beside a path', 'none, a.ts'],
  ])('%s', (_name, path) => {
    expectNotCounted(render([refuted]).replace('Files read: a.ts', `Files read: ${path}`));
    expect(publishable(render([unverifiable, confirmed('cosmetic')]).replace(/Files read: a\.ts/, `Files read: ${path}`))).toBe(false);
  });
});

describe('a contradictory comment that reports a confirmed break still holds it and sends it back', () => {
  const broken = render([confirmed('broken'), refuted], { foldedVerdict: 'changes' });
  it.each([
    ['as written', broken],
    ['a wrong count in the heading', replaceHeading(broken, 'no break found')],
    ['no heading', broken.replace(/^### .*\n/m, '')],
    ['no closing line', dropClosing(broken)],
    ['no recorded verdict', render([confirmed('broken')], { foldedVerdict: null })],
    ['a "no" beside it that says "demonstrated break"', render([confirmed('broken'), { ...refuted, recheckReason: 'demonstrated break' }], { foldedVerdict: 'changes' })],
  ])('%s', (_name, body) => {
    const read = disposition(body);
    expect(read.sendBack.map(f => f.index)).toEqual([1]);
    expect(hold([posted(body)])).toBe(RED_TEAM_BREAK_HOLD);
    expect(isKnownMachineBody(body, trusted)).toBe(false);
    expect(informationalProvenance(body, REV, PR)).toBe(false);
    expect(hadSecurityFinding([posted(body)])).toBe(true);
  });
});

describe('a newer damaged comment does not let an older clean one count again', () => {
  it.each([
    ['an empty list under a break heading', replaceHeading(render([]), "1 possible break(s), 1 confirmed by Claude's re-check")],
    ['a shortened comment', dropClosing(render([]))],
    ['a marker alone', redTeamMarker(PR, REV)],
  ])('%s', (_name, damaged) => {
    const comments = [posted(render([])), posted(damaged, '2027-01-01T01:00:00Z')];
    expect(hold([comments[0]])).toBeNull();
    expect(hold(comments)).not.toBeNull();
    expect(redTeamClearProof({ comments, pr: PR, head: REV }).ok).toBe(false);
    expect(isPublishableRedTeamResult(redTeamForHead(comments, PR, REV))).toBe(false);
  });
});

describe('what the writer writes reads as before', () => {
  const clean = { publishable: true, held: null, clear: true, carried: true, provenance: true };
  it.each([
    ['no finding', render([])],
    ['only not confirmed', render([refuted, refuted])],
    ['unverifiable after a second check', render([unverifiable])],
    ['unverifiable, the second check failed', render([{ ...unverifiable, recheckReason: 'the Claude re-check did not complete' }], { recheckStatus: 'error' })],
    ['not confirmed with a withheld reason', render([{ ...refuted, recheckReason: 'reason withheld' }])],
  ])('%s', (_name, body) => {
    const read = readAs(body);
    // A withheld reason and a failed second check are no "no" for the history reader; every other reader counts them.
    expect(read).toEqual(clean);
  });

  it.each([
    ['cosmetic', render([confirmed('cosmetic')])],
    ['degraded', render([confirmed('degraded')])],
    ['cosmetic beside not confirmed and unverifiable', render([confirmed('cosmetic'), refuted, unverifiable])],
  ])('confirmed and %s', (_name, body) => expect(readAs(body)).toMatchObject({ publishable: true, held: null, clear: true, carried: true }));

  it.each(['accept', 'changes', 'needs-human'])('a confirmed break under the verdict "%s"', foldedVerdict => {
    const body = render([confirmed('broken'), refuted], { foldedVerdict });
    expect(publishable(body)).toBe(true);
    expect(hold([posted(body)])).toBe(RED_TEAM_BREAK_HOLD);
  });

  it('a carried result, which still shows the head it was read on', () => {
    const body = render([refuted]).replace(redTeamMarker(PR, REV), redTeamMarker(PR, NEXT));
    expect(publishable(body)).toBe(true);
    expect(hold([posted(body)], NEXT)).toBeNull();
    expect(informationalProvenance(body, NEXT, PR)).toBe(true);
  });

  it('the canonical "not required" record', () => {
    expect(publishable(`${redTeamMarker(PR, REV)}\n\nRed team not required on this head: no way in`)).toBe(true);
  });
});

describe('a ruling exempts a stored row only when it is whole', () => {
  const row = over => ({ dispatchKind: REVIEW_SEAT_DISPATCH_KIND, seat: RED_TEAM_SEAT.seat, status: 'ok', recheckStatus: 'not-needed',
    confirmedMissCount: 0, foldedVerdict: 'accept', findingsCount: 0, findings: [], ...over });
  const ruling = { id: '0123456789abcdef', at: 1 };
  const releasedBreakKeys = [JSON.stringify(['edge-case', 'broken', 'a.ts', 1, 's', null, null, null, [], false])];
  const whole = { ruledResult: ruling, releasedBreakKeys, callId: 'r' };
  const held = over => breakOnAnotherRow([row({ foldedVerdict: 'needs-human', ...over }), row({})], row({}));

  it.each([
    ['`false`', { ruledResult: false }],
    ['an empty object', { ruledResult: {} }],
    ['no time', { ruledResult: { id: ruling.id } }],
    ['no call', { callId: undefined }],
    ['no released keys', { releasedBreakKeys: undefined }],
    ['no publication proof', { releaseAwaitsPublication: true }],
  ])('a ruling with %s', (_name, over) => expect(held({ ...whole, ...over })).toBe(true));

  it('a whole ruling', () => expect(held(whole)).toBe(false));

  it('a row with a malformed ruling is still looked at for security findings', () => {
    const security = row({ findings: [{ ...refuted, category: 'security' }], findingsCount: 1 });
    for (const ruledResult of [false, {}, { id: 7 }]) {
      expect(storedRedTeamSecurity({}, [row({}), { ...security, ruledResult, callId: 'r' }])).toBe(true);
    }
    // The running rerun's own row is part of the result being published.
    expect(storedRedTeamSecurity({}, [row({}), { ...security, ...whole }])).toBe(false);
  });
});
