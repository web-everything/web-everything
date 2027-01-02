// "No" counts only if a complete answer in one fixed form says it for every finding.
import { describe, expect, it, vi } from 'vitest';
import { gqlAccount } from '../../lib/__tests__/helpers/our-account-facts.mjs';
import { applyRecheck, buildMissRows, createRedTeamIo, parseSeatAnswer,priorRedTeamRow, RED_TEAM_SEAT, renderRedTeamComment, runRedTeam } from '../review-extra-seats.mjs';
import { redTeamBrokePr } from '../../lib/review-red-team-policy.mjs';
import { sealedBreakKeys } from '../../lib/red-team-shared.mjs';
import { hadSecurityFinding } from '../../lib/review-security-history.mjs';
import { isRedTeamSubLine, isWholeRedTeamComment, isWriterRedTeamComment, parseRedTeamComment, redTeamHoldDecision,
  redTeamMarker } from '../../lib/red-team-gate.mjs';
import { isKnownMachineBody } from '../../lib/accept-carry-forward.mjs';
import { informationalProvenance } from '../../lib/carried-provenance.mjs';
import { planRedTeamRecovery } from '../../lib/review-red-team-on-skip.mjs';
import { REVIEW_SEAT_DISPATCH_KIND } from '../../lib/provider-routing.mjs';
import { publishStoredRedTeamResult } from '../../lib/red-team-withheld-publish.mjs';
import { readSealedStatus, sealedFromStatus } from '../../lib/red-team-sealed-status.mjs';
import { readRecoveryWitness, recordRedTeamStatus } from '../../lib/drain-red-team-evidence.mjs';
import { resolveScorecardStorePath } from '../../conveyor/run-scorecard-store.mjs';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = 'web-everything/web-everything', PR = 5, REV = 'a'.repeat(40);
const found = { summary: 'the loop is wrong', category: 'edge-case', file: 'a.ts', line: 1, impactIfUnfixed: 'cosmetic', failure_scenario: 'x',
  findingClass: 'live-reproduced', classBasis: 'read' };
const check = (index = 0) => ({ index, confirmed: false, unverifiable: false, reason: 'relevant code refutes claim', filesRead: ['a.ts'],
  findingClass: 'live-reproduced', classBasis: 'read' });
const stored = { summary: 'the loop is wrong', category: 'edge-case', file: 'a.ts', line: 1, impactIfUnfixed: 'cosmetic', couldBeSecurity: false,
  confirmedByRecheck: false, recheckOutcome: 'not confirmed', filesRead: ['a.ts'] };
const rendered = { ...stored, findingClass: 'live-reproduced', classBasis: 'read', failure_scenario: 'x', recheckReason: 'relevant code refutes claim' };
const row = (over = {}) => ({ dispatchKind: REVIEW_SEAT_DISPATCH_KIND, seat: RED_TEAM_SEAT.seat, status: 'ok', provider: 'codex', model: 'm',
  callId: 'c', rev: REV, pr: PR, repo: REPO, recheckStatus: 'ok', confirmedMissCount: 0, foldedVerdict: 'accept', findingsCount: 1, findings: [stored], ...over });
const trusted = { author: { login: 'web-everything[bot]', ...gqlAccount('web-everything[bot]') } };
const comment = () => renderRedTeamComment({ pr: PR, rev: REV, provider: 'codex', model: 'm', recheckStatus: 'ok', foldedVerdict: 'accept',
  findings: [rendered] });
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

  it('a row with a non-empty list whose count does not match is not published', () => {
    expect(priorRedTeamRow([row({ findingsCount: 2 })], PR, REV, REPO)).toBeNull();
    expect(rowNo(row({ findingsCount: 2 }))).toBe(false);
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

const lineNames = comment().split('\n').map((line, index) => [index, line.slice(0, 40)]).slice(1);
const without_ = (body, index) => body.split('\n').filter((_, i) => i !== index).join('\n');

describe('only the whole comment is a "no"', () => {
  it.each([
    ['missing', b => b.replace('\n   - Files read: a.ts', '')],
    ['empty', b => b.replace('Files read: a.ts', 'Files read: ')],
    ['none', b => b.replace('Files read: a.ts', 'Files read: none')],
  ])('a not-confirmed finding with %s file-read evidence is rejected by every reader', async (_name, change) => {
    const body = change(comment());
    expect(isWriterRedTeamComment(body)).toBe(false);
    expect(commentNo(body)).toBe(false);
    expect(isKnownMachineBody(body, trusted)).toBe(false);
    expect(informationalProvenance(body, REV, PR)).toBe(false);
    const read = { ...sensitive, netChangedFiles: ['blocks/button/button.ts'], degraded: false,
      hasReferralRecord: false, hadSecurityFinding: hadSecurityFinding([{ ...trusted, body }]),
      diffScored: true, netBasis: { rev: REV, scored: true } };
    const loopPayload = { verdict: { verdict: 'accept', lenses: ['correctness', 'security'], findings: [],
      deferredAdvisory: [], referrals: [], securityRaised: false }, findings: { read } };
    const io = { now: () => 1_000, log: () => {}, readRecords: () => [],
      cliAvailable: () => { throw Error('provider reached'); } };
    const run = () => runRedTeam({ pr: PR, repo: REPO, loopPayload,
      env: { WE_REVIEW_RED_TEAM: '1', WE_REVIEW_EXTRA_SEATS: '1', WE_RED_TEAM_SKIP_NO_WAY_IN: '1' } }, io);
    expect(await run()).toEqual({ status: 'error', reason: 'provider reached' });
    expect(isWriterRedTeamComment(comment())).toBe(true);
    read.hadSecurityFinding = hadSecurityFinding([{ ...trusted, body: comment() }]);
    expect(await run()).toMatchObject({ status: 'skipped', policy: 'no-way-in' });
  });

  it.each([0, 1])('requires file-read evidence on finding %i even when another finding has it', index => {
    const body = renderRedTeamComment({ pr: PR, rev: REV, provider: 'codex', model: 'm', recheckStatus: 'ok',
      foldedVerdict: 'accept', findings: [rendered, rendered] });
    const lines = body.split('\n');
    const files = lines.flatMap((line, i) => line.startsWith('   - Files read:') ? [i] : []);
    lines.splice(files[index], 1);
    expect(isWriterRedTeamComment(body)).toBe(true);
    expect(isWriterRedTeamComment(lines.join('\n'))).toBe(false);
    expect(commentNo(lines.join('\n'))).toBe(false);
  });

  it.each([
    { confirmedByRecheck: true, recheckOutcome: 'confirmed' },
    { confirmedByRecheck: false, recheckOutcome: 'unverifiable' },
  ])('keeps writer comments whose tag permits missing file-read evidence: %j', over => {
    const body = renderRedTeamComment({ pr: PR, rev: REV, provider: 'codex', model: 'm', recheckStatus: 'ok',
      foldedVerdict: 'changes', findings: [{ ...rendered, ...over, filesRead: undefined }] });
    expect(isWriterRedTeamComment(body)).toBe(true);
    expect(commentNo(body)).toBe(false);
  });

  it.each(lineNames)('without line %i (%s)', (index) => {
    expect(commentNo(without_(comment(), index))).toBe(false);
  });

  it.each([
    ['no file read', b => b.replace('Files read: a.ts', 'Files read: none')],
    ['a failed second check', b => b.replace('re-check ok', 're-check error')],
    ['a pending second check', b => b.replace('re-check ok', 're-check pending')],
    ['a changes verdict with nothing confirmed', b => b.replace('verdict `accept`', 'verdict `changes`')],
    ['a needs-human verdict with nothing confirmed', b => b.replace('verdict `accept`', 'verdict `needs-human`')],
    ['another head in the head line', b => b.replace(`Head \`${'a'.repeat(12)}\``, `Head \`${'b'.repeat(12)}\``)],
    ['words after the model', b => b.replace('codex/m ·', 'codex/m (partial) ·')],
    ['another second-check reason', b => b.replace('relevant code refutes claim', 'demonstrated break')],
    ['no basis for the class', b => b.replace(' (basis: read)', '')],
  ])('%s', (_name, change) => {
    const body = change(comment());
    expect(body).not.toBe(comment());
    expect(commentNo(body)).toBe(false);
  });

  it('a clean comment with a changes verdict', () => {
    expect(commentNo(clean().replace('verdict `accept`', 'verdict `changes`'))).toBe(false);
  });
});

describe('an answer that contradicts itself is no "no"', () => {
  it('"changes" with no finding: the fresh answer publishes nothing', async () => {
    const w = world({ records: [], verdict: 'changes' });
    const out = await w.run();
    expect(out.status, out.reason).toBe('failed');
    expect(rowNo(w.records[0])).toBe(false);
    expect(w.posted).toEqual([]);
  });

  it('"changes" with no finding: the stored row', () => {
    const bad = row({ findings: [], findingsCount: 0, recheckStatus: 'not-needed', seatVerdict: 'changes', confirmedMissCount: 0 });
    expect(rowNo(bad)).toBe(false);
    expect(priorRedTeamRow([bad], PR, REV, REPO)).toBeNull();
  });

  it.each(['demonstrated break', 'insufficient evidence'])('not confirmed with "%s": the second check and the stored row', reason => {
    expect(answerNo({ checks: [{ ...check(), reason }] })).toBe(false);
    expect(rowNo(row({ findings: [{ ...stored, recheckReason: reason }] }))).toBe(false);
  });
});

// The real planner, guard and writer; only the outside world is made up.
const sensitive = { repo: REPO, title: 't', body: '', diffText: 'diff --git a/x b/x\n+x\n', netChangedFiles: ['.github/workflows/ci.yml'],
  netRenameSources: [], netBasis: { rev: REV } };
const payload = { verdict: { verdict: 'accept' }, findings: { read: sensitive } };
const world = ({ records, verdict = 'accept', findings = [] }) => {
  let status = { repo: REPO, pr: PR, head: REV, status: 'finished', result: 'ran' };
  const posted = [];
  const asked = vi.fn(async () => ({ report: { lastMessage: JSON.stringify({ lenses: { 'red-team': { verdict, findings } } }) } }));
  const io = { env: {}, now: () => Date.parse('2026-12-30T12:00:00Z'), log: () => {},
    readRecords: () => [...records], append: r => records.push(r),
    readRedTeamStatus: () => status, readRecoveryComments: () => [], listComments: () => [],
    redTeamStatus: next => { status = { ...status, ...next, head: REV }; },
    postComment: ({ body }) => posted.push(body), cliAvailable: () => true,
    reserveCalls: () => ({ callIds: [`call-${records.length}`], used: 0 }),
    makeScratch: () => '/nowhere/scratch', writeFile: () => {}, removeScratch: () => {}, readHeadMessage: () => '',
    writeRawAnswer: () => '/nowhere/raw', runSeat: asked, logTrial: () => true,
    runRecheck: async () => ({ checks: findings.map((_, i) => check(i)) }) };
  const run = extra => runRedTeam({ pr: PR, repo: REPO, lanePath: '/lane', env: {}, loopPayload: payload, ...extra }, io);
  const plan = () => planRedTeamRecovery({ repo: REPO, pr: PR, head: REV, rawWriter: { parsed: status, sha256: 'a'.repeat(64) },
    newest: payload, evidenceSha256: 'b'.repeat(64), seats: [...records], markers: { retry: false, redispatch: null } },
  { now: io.now(), env: {}, probe: {}, comments: [], setting: { retryCooldownMin: 30 } });
  return { io, run, plan, posted, asked, records, status: () => status };
};
const stuck = () => row({ findings: [], findingsCount: 1, recheckStatus: 'not-needed', confirmedMissCount: 0 });

it('resume renders an older row with the verdict that was checked, and the comment counts', async () => {
  const w = world({ records: [row({ findings: [rendered], foldedVerdict: undefined })] });
  expect((await w.run()).status).toBe('resumed');
  expect(w.posted[0]).toContain('recorded verdict `accept`');
  expect(isWholeRedTeamComment(w.posted[0])).toBe(true);
});

describe('an unfinished pass gets one more pass', () => {
  it.each([
    ['empty list', stuck],
    ['nonempty list', () => row({ findingsCount: 2 })],
    ['contradictory verdict', () => row({ findings: [], findingsCount: 0, recheckStatus: 'not-needed', seatVerdict: 'changes' })],
  ])('recovery of an unfinished %s permits the planned fresh call', async (_name, makeRow) => {
    const w = world({ records: [makeRow()] });
    const plan = w.plan();
    expect(plan).toMatchObject({ mode: 'fresh', retry: true });
    expect(await w.run({ redTeamMode: plan.mode })).toMatchObject({ status: 'ran' });
    expect(w.asked).toHaveBeenCalledTimes(1);
    expect(w.posted).toHaveLength(1);
    expect(w.plan().mode).not.toBe('fresh');
    await w.run({ redTeamMode: 'fresh' });
    expect(w.asked).toHaveBeenCalledTimes(1);
  });

  it('through the planner and the guard; the written row then starts nothing', async () => {
    const w = world({ records: [stuck()] });
    expect(w.plan()).toMatchObject({ mode: 'fresh', retry: true });
    const out = await w.run({ redTeamMode: 'fresh' });
    expect(out.status, out.reason).toBe('ran');
    expect(w.asked).toHaveBeenCalledTimes(1);
    expect(w.records).toHaveLength(2);
    expect(priorRedTeamRow(w.records, PR, REV, REPO)).toBe(w.records[1]);
    await w.run();
    await w.run({ redTeamMode: 'fresh' });
    w.plan();
    expect(w.asked).toHaveBeenCalledTimes(1);
  });

  it.each([['through the recovery path', { redTeamMode: 'fresh' }], ['through a normal review', {}]])(
    'and not a third one when that comes out unfinished too, %s', async (_name, extra) => {
      const w = world({ records: [stuck()], verdict: 'changes' });
      const first = await w.run(extra);
      expect(first.status, first.reason).toBe('failed');
      await w.run(extra);
      await w.run();
      expect(w.asked).toHaveBeenCalledTimes(1);
      expect(w.plan().mode).toBe('skip');
      expect(w.posted).toEqual([]);
    });

  it.each([['a refuted finding', 'changes', [{ ...found, findingClass: 'live-reproduced', classBasis: 'read' }]], ['nothing found', 'accept', []]])(
    'the real writer and reader keep a genuine "no": %s', async (_name, verdict, findings) => {
      const w = world({ records: [], verdict, findings });
      const out = await w.run();
      expect(out.status, out.reason).toBe('ran');
      expect(rowNo(w.records[0])).toBe(true);
      expect(w.posted).toHaveLength(1);
      expect(commentNo(w.posted[0])).toBe(true);
      expect(priorRedTeamRow(w.records, PR, REV, REPO)).toBe(w.records[0]);
    });
});

// Resume publishes a fixed list of fields; a row it would drop or rewrite something from is no finished pass.
const one = finding => () => row({ findings: [finding] });
const malformed = [
  ['an extra field', one({ ...stored, note: 'a security concern that was not checked' })],
  ['"unverifiable" beside "not confirmed"', one({ ...stored, unverifiable: true })],
  ['a re-check flag as text', one({ ...stored, confirmedByRecheck: 'true' })],
  ['a "no" without the re-check flag', one(without(stored, 'confirmedByRecheck'))],
  ['an unknown outcome', one({ ...stored, recheckOutcome: 'maybe' })],
  ['"confirmed" outcome without the flag', one({ ...stored, recheckOutcome: 'confirmed' })],
  ['one bad path among good ones', one({ ...stored, filesRead: ['a.ts', '../x'] })],
  ['an unknown extra class', one({ ...stored, findingClass: 'live-reproduced', alsoClasses: ['open-door'] })],
  ['an extra class without a class', one({ ...stored, alsoClasses: ['live-reproduced'] })],
  ['a security flag as text', one({ ...stored, securityReachableToday: 'yes' })],
  ['a reported security class beside "no"', one({ ...stored, reportedSecurityClass: 'security-reachable-today' })],
  ['a line as text', one({ ...stored, line: '1' })],
  ['a basis that is no text', one({ ...stored, classBasis: { note: 'x' } })],
  ['text longer than the writer stores', one({ ...stored, failure_scenario: 'x'.repeat(601) })],
  ['no category beside "no"', one(without(stored, 'category'))],
  ['a null second check', () => row({ recheckStatus: null })],
  ['no miss count beside a published "no"', () => without(row({ findings: [rendered] }), 'confirmedMissCount')],
  ['an unknown field that is null', one({ ...stored, note: null })],
  ...['securityReachableToday', 'confirmed', 'unverifiable', 'alsoClasses', 'recheckOutcome', 'couldBeSecurity']
    .map(key => [`a null ${key}`, one({ ...stored, [key]: null })]),
  ['a null reported security class', one({ ...stored, reportedSecurityClass: null })],
  ['an empty reported security class', one({ ...stored, reportedSecurityClass: '' })],
  ['a dropped finding beside "no"', () => row({ droppedFindings: 1, findings: [rendered] })],
  ['a security word only in the files read', one({ ...stored, filesRead: ['scripts/lib/auth.mjs'] })],
];

describe('a malformed nonempty row is no finished pass', () => {
  it.each(malformed)('%s: nothing is published and one fresh pass runs', async (_name, makeRow) => {
    const w = world({ records: [makeRow()] });
    expect(priorRedTeamRow(w.records, PR, REV, REPO)).toBeNull();
    expect(w.plan()).toMatchObject({ mode: 'fresh', retry: true });
    expect(w.posted).toEqual([]);
    // The second publisher reads the row through the same question.
    const published = vi.fn();
    publishStoredRedTeamResult({ status: { repo: REPO, pr: PR, head: REV }, statusDir: '/nowhere',
      withLock: (_path, run) => run(), readStatus: () => ({ repo: REPO, pr: PR, head: REV, status: 'finished', result: 'ran' }),
      writeStatus: () => {}, publishNeedsYou: () => {}, listComments: () => [], postComment: published,
      readSeatRow: () => priorRedTeamRow(w.records, PR, REV, REPO) });
    expect(published).not.toHaveBeenCalled();
    expect(await w.run({ redTeamMode: 'fresh' })).toMatchObject({ status: 'ran' });
    expect(w.asked).toHaveBeenCalledTimes(1);
  });

  it('a list holding something that is no finding is not published', async () => {
    const w = world({ records: [row({ findings: ['x'] })] });
    expect((await w.run()).status).toBe('error');
    expect(w.asked).not.toHaveBeenCalled();
    expect(w.posted).toEqual([]);
  });
});

// The seal counts either confirmation flag, so a row whose flags disagree is held: no pass, no comment, no new pass.
describe('a row with conflicting confirmation flags is held', () => {
  const conflicting = () => row({ findings: [{ ...stored, confirmed: true }] });
  const publish = (over) => {
    const posted = vi.fn(), written = [];
    const out = publishStoredRedTeamResult({ status: { repo: REPO, pr: PR, head: REV }, statusDir: '/nowhere',
      withLock: (_path, run) => run(), writeStatus: next => written.push(next), publishNeedsYou: () => {},
      listComments: () => [], postComment: posted, readStatus: () => ({ repo: REPO, pr: PR, head: REV, status: 'finished', result: 'ran' }),
      ...over });
    return { out, posted, written };
  };

  it.each([['the normal way', {}], ['the recovery way', { redTeamMode: 'fresh' }], ['a resume', { redTeamMode: 'resume' }]])(
    'no new pass and no comment, %s', async (_name, extra) => {
      const w = world({ records: [conflicting()] });
      expect(w.plan().mode).not.toBe('fresh');
      expect((await w.run(extra)).status).not.toMatch(/^(ran|resumed)$/);
      expect(w.asked).not.toHaveBeenCalled();
      expect(w.posted).toEqual([]);
      expect(w.records).toHaveLength(1);
    });

  it('the publisher holds it', () => {
    const { out, posted } = publish({ readSeatRow: () => priorRedTeamRow([conflicting()], PR, REV, REPO) });
    expect(out).toEqual({ status: 'held' });
    expect(posted).not.toHaveBeenCalled();
  });

  it.each([['a string', 'x'], ['null', null], ['a list', []]])('the publisher holds a row listing %s', (_name, entry) => {
    const { out, posted, written } = publish({ readSeatRow: () => row({ findings: [entry] }) });
    expect(out).toEqual({ status: 'held' });
    expect(posted).not.toHaveBeenCalled();
    expect(written.some(next => Array.isArray(next.sealedBreaks))).toBe(false);
  });

  it('a stored result listing a non-object is sealed as unreadable and not posted', () => {
    const { out, posted, written } = publish({ readStatus: () => ({ repo: REPO, pr: PR, head: REV, status: 'finished',
      result: { status: 'ran', comment: 'withheld', findings: ['x'] } }) });
    expect(out).toEqual({ status: 'retry' });
    expect(posted).not.toHaveBeenCalled();
    expect(written.at(-1).sealedBreaks).toBe('unreadable');
  });

  it('the hold decision reads such a list as unreadable', () => {
    expect(redTeamHoldDecision({ comments: [], pr: PR, head: REV, sealed: { findings: ['x'] } }).held).toBe(true);
    expect(redTeamHoldDecision({ comments: [], pr: PR, head: REV, sealed: { findings: [], foldedVerdict: 'accept', confirmedMissCount: 0 } }).held).toBe(false);
  });
});

describe('a reviewer\'s "no" carries its class and basis', () => {
  it.each(['findingClass', 'classBasis'])('without %s it is no "no"', key => expect(seatNo(without(found, key))).toBe(false));
  it('a blank basis is no basis', () => expect(seatNo({ ...found, classBasis: ' ' })).toBe(false));
});

describe('the comment a "no" is read from', () => {
  it('names only known extra classes', () => {
    const also = word => comment().replace('\n   - Security: none', `\n   - Also class: ${word}\n   - Security: none`);
    expect(commentNo(also('coverage-or-style'))).toBe(true);
    expect(commentNo(also('open-door'))).toBe(false);
    expect(commentNo(also('coverage-or-style, open-door'))).toBe(false);
  });

  it.each(['/etc/hosts', '../x.ts', 'a/../b.ts', '.git/config', 'a//b.ts'])('names repository files only: %s', path => {
    const body = comment().replace('Files read: a.ts', `Files read: a.ts, ${path}`);
    expect(isWriterRedTeamComment(body)).toBe(false);
    expect(commentNo(body)).toBe(false);
  });

  it('asks the files read for security words', () => {
    const body = comment().replace('Files read: a.ts', 'Files read: scripts/lib/auth.mjs');
    expect(isWriterRedTeamComment(body)).toBe(true);
    expect(commentNo(body)).toBe(false);
  });

  const quick = (run) => {
    const start = performance.now();
    const out = run();
    expect(performance.now() - start).toBeLessThan(500);
    return out;
  };
  const long = 'a'.repeat(30_000);
  it('is read quickly with two long fields', () => {
    const body = comment().replace('(basis: read)', `(basis: ${long})`).replace('Scenario: x', `Scenario: ${long}`);
    expect(quick(() => isWholeRedTeamComment(body))).toBe(true);
    expect(quick(() => isWholeRedTeamComment(body.replace('relevant code refutes claim', 'demonstrated break')))).toBe(false);
  });

  it('is not whole when longer than GitHub allows', () => {
    const body = comment().replace('Scenario: x', `Scenario: ${'a'.repeat(66_000)}`);
    expect(isWholeRedTeamComment(body)).toBe(false);
  });

  it('a long head line is read quickly', () => {
    const lines = comment().split('\n');
    expect(lines[3]).toContain('codex/m');
    lines[3] = lines[3].replace('codex/m', `${'/'.repeat(60_000)} x`);
    expect(quick(() => isWholeRedTeamComment(lines.join('\n')))).toBe(false);
  });

  // Long enough that trying the basis again after every arrow takes seconds.
  const classLine = `   - Class: ${' → fix-now (basis: '.repeat(20_000)}x`;
  it('a long class line is read quickly by the parser', () => {
    const parsed = quick(() => parseRedTeamComment(`${redTeamMarker(PR, REV)}\n1. [not confirmed] (a, b) — s\n${classLine}`));
    expect(parsed.findings).toHaveLength(1);
  });
  it('a long class line is read quickly by the sub-line check', () => {
    expect(quick(() => isRedTeamSubLine(classLine))).toBe(false);
  });

  it.each([
    ['a finding-shaped line', `1. [${' '.repeat(60_000)}x`],
    ['a policy line', `Red team not required on this head: ${'a'.repeat(60_000)}\u0001`],
    ['blank lines', `${'\n'.repeat(60_000)}x`],
  ])('%s is read quickly', (_name, text) => {
    const body = `${redTeamMarker(PR, REV)}\n${text}`;
    quick(() => [parseRedTeamComment(body), isWholeRedTeamComment(body), isRedTeamSubLine(text.split('\n').at(-1))]);
  });
});

// Every row of the head is looked at before a new pass, not only the newest.
describe('a head with a row that records a break starts no new pass', () => {
  const flags = [
    ['the second check\'s flag', () => row({ findings: [{ ...stored, confirmedByRecheck: true }], confirmedMissCount: 1, foldedVerdict: 'changes' })],
    ['the other flag', () => row({ findings: [{ ...stored, confirmed: true }] })],
  ];
  const ways = [['the normal way', {}], ['the recovery way', { redTeamMode: 'fresh' }]];

  describe.each(flags)('by %s', (_flag, broke) => {
    it('the planner plans none when a newer row is unfinished', () => {
      expect(world({ records: [broke(), stuck()] }).plan().mode).toBe('skip');
    });

    it.each(ways)('nothing runs or is posted when a newer row is unfinished, %s', async (_name, extra) => {
      const w = world({ records: [broke(), stuck()] });
      expect((await w.run(extra)).status).not.toBe('ran');
      expect(w.asked).not.toHaveBeenCalled();
      expect(w.posted).toEqual([]);
      expect(w.records).toHaveLength(2);
      // The retry is not spent on a pass that will not start.
      expect(w.status().retryCount).toBeUndefined();
    });

    it.each(ways)('no new pass with the rows in the other order, %s', async (_name, extra) => {
      const w = world({ records: [stuck(), broke()] });
      expect(w.plan().mode).not.toBe('fresh');
      await w.run(extra);
      expect(w.asked).not.toHaveBeenCalled();
      expect(w.posted.filter(body => body.includes('no break found'))).toEqual([]);
    });
  });

  it.each(ways)('one unfinished row alone still gets one fresh pass, %s', async (_name, extra) => {
    const w = world({ records: [stuck()] });
    await w.run(extra);
    await w.run(extra);
    expect(w.asked).toHaveBeenCalledTimes(1);
  });
});

describe('a stored row and a stored result pass the same check before they are published', () => {
  const broke = { ...rendered, confirmedByRecheck: true, recheckOutcome: 'confirmed', recheckReason: 'demonstrated break' };
  const evidence = finding => (finding.confirmedByRecheck === true || finding.confirmed === true
    ? { findings: [finding], confirmedMissCount: 1, foldedVerdict: 'changes' }
    : { findings: [finding], confirmedMissCount: 0, foldedVerdict: 'accept' });
  const publish = (status, readSeatRow) => {
    let current = { repo: REPO, pr: PR, head: REV, status: 'finished', ...status };
    const posted = vi.fn(), sealed = [];
    const run = () => publishStoredRedTeamResult({ status: { repo: REPO, pr: PR, head: REV }, statusDir: '/nowhere',
      withLock: (_path, fn) => fn(), readStatus: () => current, publishNeedsYou: () => {}, listComments: () => [],
      writeStatus: next => { current = next; sealed.push(next.sealedBreaks); }, postComment: posted, readSeatRow });
    return { run, posted, sealed, status: () => current };
  };
  const ways = {
    'a row': finding => publish({ result: 'ran' }, () => row(evidence(finding))),
    'a status result': finding => publish({ result: { status: 'ran', comment: 'withheld', ...evidence(finding) } }),
  };

  describe.each(Object.entries(ways))('%s', (_way, make) => {
    it.each([
      ['conflicting flags', { ...broke, confirmed: false }],
      ['the other conflicting flags', { ...rendered, confirmed: true }],
      ['an unknown field', { ...rendered, note: 'security concern' }],
      ['an unknown field on a break', { ...broke, note: 'security concern' }],
      ['an older name on a finding that records no break', { ...rendered, scenario: 'security concern' }],
    ])('with %s is not published, not sealed as a list and not thrown away', (_name, finding) => {
      const w = make(finding);
      const before = JSON.stringify(w.status().result);
      expect(w.run().status).not.toBe('posted');
      expect(w.run().status).not.toBe('posted');
      expect(w.posted).not.toHaveBeenCalled();
      expect(w.sealed.filter(Array.isArray)).toEqual([]);
      expect(JSON.stringify(w.status().result)).toBe(before);
    });

    it.each([['a clean finding', rendered], ['a confirmed break', broke]])('with %s is published once', (_name, finding) => {
      const w = make(finding);
      expect(w.run()).toEqual({ status: 'posted' });
      w.run();
      expect(w.posted).toHaveBeenCalledTimes(1);
    });
  });

  // The forms our own writers make, older ones included, still go through.
  it('the real writer\'s row with a confirmed break and a refuted finding is published', async () => {
    const two = [{ ...found, findingClass: 'live-reproduced', classBasis: 'read' }, { ...found, summary: 'another', classBasis: 'read' }];
    const w = world({ records: [], verdict: 'changes', findings: two });
    w.io.runRecheck = async () => ({ checks: [{ ...check(0), confirmed: true, reason: 'demonstrated break' }, check(1)] });
    const out = await w.run();
    expect(out.status, out.reason).toBe('ran');
    const fromRow = publish({ result: 'ran' }, () => w.records[0]);
    expect(fromRow.run()).toEqual({ status: 'posted' });
    const fromResult = publish({ result: { status: 'ran', comment: 'withheld', foldedVerdict: out.foldedVerdict,
      confirmedMissCount: out.confirmedMissCount, findings: out.findings } });
    expect(fromResult.run()).toEqual({ status: 'posted' });
  });

  it.each([
    ['the printed summary\'s short findings', { summary: 's', file: null, line: null, category: 'edge-case', confirmed: true }],
    ['an older finding with few fields', { summary: 's', confirmedByRecheck: true }],
  ])('%s are published', (_name, finding) => {
    expect(ways['a status result'](finding).run()).toEqual({ status: 'posted' });
  });
});

describe('the second check and a stored finding ask the same of a basis and the files read', () => {
  it.each(['', ' ', 7])('the basis %j is a "no" in neither', classBasis => {
    expect(answerNo({ checks: [{ ...check(), classBasis }] })).toBe(false);
    expect(seatNo({ ...found, classBasis })).toBe(false);
  });
  it.each([[[]], [['a.ts', '../x.ts']], [['a.ts', '.git/config']], [['/etc/hosts']], [['a.ts', '../.env']]])(
    'the files read %j are a "no" in neither', filesRead => {
      expect(answerNo({ checks: [{ ...check(), filesRead }] })).toBe(false);
      expect(rowNo(row({ findings: [{ ...stored, filesRead }] }))).toBe(false);
    });
  it('a named basis and repository paths are a "no" in both', () => {
    expect(answerNo({ checks: [{ ...check(), filesRead: ['a.ts', 'src/b.ts'] }] })).toBe(true);
    expect(rowNo(row({ findings: [{ ...stored, filesRead: ['a.ts', 'src/b.ts'] }] }))).toBe(true);
  });
});

describe('an honest row that does not say "no" is still published, never rerun', () => {
  it.each([
    ['possible security', one({ ...stored, couldBeSecurity: true })],
    ['unverifiable with no file read', one({ ...stored, recheckOutcome: 'unverifiable', filesRead: [] })],
    ['a failed second check', () => row({ recheckStatus: 'error', findings: [{ ...stored, couldBeSecurity: true, recheckOutcome: 'unverifiable', filesRead: [] }] })],
    ['dropped findings', () => row({ droppedFindings: 1, findings: [{ ...stored, couldBeSecurity: true }] })],
    ['a legacy finding with no security answer', one({ summary: 's', filesRead: ['a.ts'] })],
  ])('%s', async (_name, makeRow) => {
    const w = world({ records: [makeRow()] });
    expect(await w.run()).toMatchObject({ status: 'resumed' });
    expect(w.asked).not.toHaveBeenCalled();
    expect(commentNo(w.posted[0])).toBe(false);
  });

  it.each([
    ['a security finding', [{ ...found, summary: 'an auth bypass', findingClass: 'live-reproduced', classBasis: 'read' }], 'changes'],
    ['a finding with an extra class', [{ ...found, findingClass: 'live-reproduced', classBasis: 'read' }], 'changes'],
    ['an unclassified finding', [{ ...found, findingClass: 'live-reproduced', classBasis: '' }], 'changes'],
    ['a refuted finding its reviewer called "uncategorised"',
      [{ ...found, category: 'uncategorised', findingClass: 'live-reproduced', classBasis: 'read' }], 'changes'],
  ])('the real writer\'s row for %s is finished', async (_name, findings, verdict) => {
    const w = world({ records: [], verdict, findings });
    expect((await w.run()).status).toBe('ran');
    expect(priorRedTeamRow(JSON.parse(JSON.stringify(w.records)), PR, REV, REPO)).not.toBeNull();
    expect(priorRedTeamRow(w.records, PR, REV, REPO)).toBe(w.records[0]);
  });
});

const broken = { ...rendered, confirmedByRecheck: true, recheckOutcome: 'confirmed', recheckReason: 'demonstrated break' };
const broke = over => row({ findings: [broken], confirmedMissCount: 1, foldedVerdict: 'changes', callId: 'b', ...over });
const misses = () => buildMissRows({ pr: PR, repo: REPO, rev: REV, runCallId: 'b', redTeamProvider: 'codex', redTeamModel: 'm',
  builder: { provider: 'codex', model: 'm' }, confirmed: [broken] });
const breakRecords = [['review-seat', () => broke()], ...misses().map(miss => [`red-team-miss ${miss.missRole}`, () => ({ ...miss })])];
const rowOf = finding => (finding.confirmedByRecheck === true
  ? row({ findings: [finding], confirmedMissCount: 1, foldedVerdict: 'changes' }) : row({ findings: [finding] }));
const resumes = [['the normal way', {}], ['the recovery way', { redTeamMode: 'resume' }]];
const publisher = (readSeatRow, result = 'ran') => {
  let current = { repo: REPO, pr: PR, head: REV, status: 'finished', result };
  const posted = vi.fn();
  const run = () => publishStoredRedTeamResult({ status: { repo: REPO, pr: PR, head: REV }, statusDir: '/nowhere',
    withLock: (_path, fn) => fn(), readStatus: () => current, publishNeedsYou: () => {}, listComments: () => [],
    writeStatus: next => { current = next; }, postComment: posted, ...(readSeatRow ? { readSeatRow } : {}) });
  return { run, posted, sealed: () => sealedFromStatus(current, REV) };
};

describe('resume asks the same check as the publisher', () => {
  describe.each(resumes)('%s', (_way, extra) => {
    it.each([
      ['a break flag beside a "no"', { ...broken, confirmed: false }],
      ['a "no" beside the other break flag', { ...rendered, confirmed: true }],
      ['an unknown field on a break', { ...broken, note: 'see this' }],
    ])('%s publishes nothing and starts nothing', async (_name, finding) => {
      const w = world({ records: [rowOf(finding)] });
      const out = await w.run(extra);
      expect(out.status).not.toBe('resumed');
      expect(w.posted).toEqual([]);
      expect(w.asked).not.toHaveBeenCalled();
      expect(w.records).toHaveLength(1);
    });

    it.each([['a clean row', () => row()], ['a row with a break', () => broke()],
      ['an older row with no count and no verdict', () => without(without(row(), 'confirmedMissCount'), 'foldedVerdict')]])(
      '%s is published once', async (_name, make) => {
        const w = world({ records: [make()] });
        expect((await w.run(extra)).status).toBe('resumed');
        expect(w.posted).toHaveLength(1);
      });
  });
});

describe('a break on another row of the same head stops a clean row', () => {
  describe.each(breakRecords)('%s records a break independently', (_kind, make) => {
    it('the planner refuses recovery', () => {
      expect(redTeamBrokePr([make()], PR, REPO)).toBe(true);
      expect(world({ records: [make(), row()] }).plan().mode).toBe('skip');
    });

    it.each([...resumes, ['a fresh recovery', { redTeamMode: 'fresh' }]])('%s publishes nothing and launches nothing', async (_way, extra) => {
      const w = world({ records: [make(), row()] });
      expect((await w.run(extra)).status).not.toBe('resumed');
      expect(w.posted).toEqual([]);
      expect(w.asked).not.toHaveBeenCalled();
    });

    it('a lone break prevents a fresh pass after a failed writer', async () => {
      const w = world({ records: [make()] });
      w.io.redTeamStatus({ status: 'finished', result: 'failed' });
      const out = await w.run({ redTeamMode: 'fresh' });
      expect(out.reason).toBe('a stored row of this head records a break with no ruling on it; not re-run; inspect stored evidence before retrying — no call launched');
      expect(w.io.readRedTeamStatus().retryCount).toBeUndefined();
      expect(w.posted).toEqual([]);
      expect(w.asked).not.toHaveBeenCalled();
      expect(w.plan().mode).toBe('skip');
    });
  });

  it.each(misses())('a standalone $missRole miss prevents a normal fresh call', async miss => {
    const w = world({ records: [miss] });
    const out = await w.run();
    expect(out.status).toBe('error');
    expect(out.reason).toContain('records a break');
    expect(w.posted).toEqual([]);
    expect(w.asked).not.toHaveBeenCalled();
  });

  it.each(resumes)('nothing is published, %s', async (_name, extra) => {
    const w = world({ records: [broke(), row()] });
    expect((await w.run(extra)).status).not.toBe('resumed');
    expect(w.posted).toEqual([]);
    expect(w.asked).not.toHaveBeenCalled();
    expect(w.records).toHaveLength(2);
  });

  describe.each(resumes)('a break the newest row does not hold, %s', (_name, extra) => {
    const other = { ...broken, summary: 'another break', line: 2 };
    it.each([
      ['while the newest row has a break of its own', () => [broke(), broke({ findings: [other], callId: 'n' })]],
      ['while the newest row holds only one of two', () => [broke({ findings: [broken, other], confirmedMissCount: 2 }), broke({ callId: 'n' })]],
      ['with a miss count and an empty list', () => [broke({ findings: [], findingsCount: 0 }), row()]],
      ['with a miss count and no list', () => [broke({ findings: undefined }), row()]],
      ['with a miss count and text for a list', () => [broke({ findings: 'x' }), row()]],
      ['with a miss count and an unreadable list', () => [broke({ findings: [null] }), row()]],
      ['with a flag written as text', () => [row({ findings: [{ ...stored, confirmedByRecheck: 'true' }], callId: 'b' }), row()]],
      ['with the other flag written as a number', () => [row({ findings: [{ ...stored, confirmed: 1 }], callId: 'b' }), row()]],
    ])('%s stops the posting', async (_case, records) => {
      const w = world({ records: records() });
      expect((await w.run(extra)).status).not.toBe('resumed');
      expect(w.posted).toEqual([]);
      expect(w.asked).not.toHaveBeenCalled();
    });

    it('and is posted when the newest row holds the same break', async () => {
      const w = world({ records: [broke(), broke({ callId: 'n' })] });
      expect((await w.run(extra)).status).toBe('resumed');
      expect(w.posted).toHaveLength(1);
    });
  });

  it('the message says a new commit is needed', async () => {
    const w = world({ records: [broke(), row()] });
    expect((await w.run()).reason).toContain('a new commit');
    expect(w.plan().why).toContain('a new commit');
  });

  it('the recovery plan plans nothing', () => {
    expect(world({ records: [broke(), row()] }).plan().mode).toBe('skip');
    expect(world({ records: [row()] }).plan().mode).toBe('resume');
  });

  describe.each(breakRecords)('stored %s', (_kind, make) => {
    it.each([
      ['bare ran', 'ran'],
      ['withheld object', { status: 'ran', comment: 'withheld', foldedVerdict: 'accept', confirmedMissCount: 0, findings: [rendered] }],
      ['error object', { status: 'ran', comment: 'error', foldedVerdict: 'accept', confirmedMissCount: 0, findings: [rendered] }],
    ])('the older publishing way posts nothing, reading the real store: %s', (_name, result) => {
      const root = mkdtempSync(join(tmpdir(), 'break-elsewhere-'));
      try {
        vi.stubEnv('CONVEYOR_STATE_ROOT', root);
        mkdirSync(join(root, '.conveyor'), { recursive: true });
        const path = resolveScorecardStorePath(process.env);
        expect(path.startsWith(root)).toBe(true);
        const write = records => writeFileSync(path, JSON.stringify({ records }));
        write([make(), row()]);
        const held = publisher(undefined, result);
        expect(held.run().status).not.toBe('posted');
        expect(held.posted).not.toHaveBeenCalled();
        expect(redTeamHoldDecision({ comments: [{ ...trusted, body: clean() }], pr: PR, head: REV, sealed: held.sealed() }).held).toBe(true);
        writeFileSync(path, 'unreadable store');
        const unreadable = publisher(undefined, result);
        expect(unreadable.run()).toEqual({ status: 'held' });
        expect(unreadable.posted).not.toHaveBeenCalled();
        write([row()]);
        const free = publisher(undefined, result);
        expect(free.run()).toEqual({ status: 'posted' });
      } finally { vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true }); }
    });
  });

  const object = (comment, over = {}) => ({ status: 'ran', comment, foldedVerdict: 'accept', confirmedMissCount: 0, findings: [rendered], ...over });
  // A result in a status keeps only these fields of a finding.
  const kept = { summary: broken.summary, file: broken.file, line: broken.line, category: broken.category, confirmed: true };
  const attempt = ({ result, up = false, sealOnly = false, rows, before = {} }) => {
    let current = { repo: REPO, pr: PR, head: REV, status: 'finished', result, ...before };
    const posted = vi.fn();
    const out = publishStoredRedTeamResult({ status: { repo: REPO, pr: PR, head: REV }, statusDir: '/nowhere', sealOnly,
      withLock: (_path, fn) => fn(), readStatus: () => current, writeStatus: next => { current = next; }, publishNeedsYou: () => {},
      listComments: () => (up ? [{ ...trusted, body: clean() }] : []), postComment: posted, readHeadRows: rows });
    const held = redTeamHoldDecision({ comments: [{ ...trusted, body: clean() }], pr: PR, head: REV, sealed: sealedFromStatus(current, REV) }).held;
    return { status: out.status, posted, held };
  };
  const shapes = [['bare ran', 'ran'], ['withheld object', object('withheld')], ['error object', object('error')]];
  const table = shapes.flatMap(([name, result]) => [false, true].flatMap(up => [false, true].map(sealOnly =>
    [`${name}, comment ${up ? 'up' : 'not up'}${sealOnly ? ', seal only' : ''}`, { result, up, sealOnly }])));

  it.each(resumes)('a confirmed seat and its matching miss rows still publish, %s', async (_way, extra) => {
    const w = world({ records: [broke(), ...misses()] });
    expect(w.plan().mode).toBe('resume');
    expect((await w.run(extra)).status).toBe('resumed');
    expect(w.posted).toHaveLength(1);
    expect(w.asked).not.toHaveBeenCalled();
  });

  it.each(['ran', object('error', { foldedVerdict: 'changes', confirmedMissCount: 1, findings: [kept] })])(
    'the publisher retains matching confirmed evidence: %j', result => {
      const out = attempt({ result, rows: () => [broke(), ...misses()] });
      expect(out.status).toBe('posted');
      expect(out.posted).toHaveBeenCalledOnce();
    });

  it.each([{ repo: 'other/repo' }, { pr: PR + 1 }, { rev: 'b'.repeat(40) }])('a miss for another identity does not hold: %j', async identity => {
    const w = world({ records: [...misses().map(miss => ({ ...miss, ...identity })), row()] });
    expect((await w.run()).status).toBe('resumed');
    expect(w.posted).toHaveLength(1);
  });

  it.each([
    ['no list', { findings: undefined }], ['empty list', { findings: [] }], ['unreadable entry', { findings: [null] }],
    ['wrong count', { missCount: 2 }], ['no count', { missCount: undefined }],
  ])('a damaged standalone miss holds persistently: %s', (_name, over) => {
    const out = attempt({ result: 'ran', rows: () => [{ ...misses()[0], ...over }] });
    expect(out.status).toBe('held');
    expect(out.posted).not.toHaveBeenCalled();
    expect(out.held).toBe(true);
  });

  it.each(shapes)('a miss with different stored impact is not covered by a milder seat row: %s', (_name, shape) => {
    const miss = misses()[0];
    const result = shape === 'ran' ? shape : { ...shape, foldedVerdict: 'changes', confirmedMissCount: 1, findings: [kept] };
    const out = attempt({ result, rows: () => [
      { ...miss, findings: miss.findings.map(f => ({ ...f, impactIfUnfixed: 'broken' })) }, broke(),
    ] });
    expect(out.status).toBe('held');
    expect(out.posted).not.toHaveBeenCalled();
    expect(out.held).toBe(true);
  });

  describe.each([0, undefined])('unreadable older findings hold publication with miss count %s', confirmedMissCount => {
    it.each([undefined, null, 'unreadable', {}, [null], [7]].map(findings => ({ findings })))('rejects $findings before normalization', ({ findings }) => {
      const records = [row({ findings, confirmedMissCount, callId: 'older' }), row()];
      for (const [, result] of shapes) {
        const out = attempt({ result, rows: () => records });
        expect(out.status).toBe('held');
        expect(out.posted).not.toHaveBeenCalled();
        expect(out.held).toBe(true);
      }
    });
  });

  it.each([false, true])('a ruled rerun clears only earlier misses (miss after ruling: %s)', async after => {
    const ruled = row({ ruledResult: { id: 7, at: '2026-12-30T00:00:00Z' }, releasedBreakKeys: sealedBreakKeys([broken]) });
    const records = after ? [ruled, ...misses(), row()] : [...misses(), ruled, row()];
    const w = world({ records });
    expect((await w.run()).status).toBe(after ? 'error' : 'resumed');
    expect(w.posted).toHaveLength(after ? 0 : 1);
    expect(attempt({ result: object('error'), rows: () => records }).status).toBe(after ? 'held' : 'posted');
  });

  describe.each(table)('%s', (_name, shape) => {
    it.each([
      ['a row with a break beside it', () => [broke(), row()]],
      ['a miss whose seat row was lost', () => [...misses(), row()]],
      ['rows that cannot be read', () => { throw Error('unreadable'); }],
    ])('is held with %s', (_case, rows) => {
      const out = attempt({ ...shape, rows, before: { sealedBreaks: [] } });
      expect(out.status).toBe('held');
      expect(out.posted).not.toHaveBeenCalled();
      expect(out.held).toBe(true);
    });
  });

  it('a clean result from an older row is held when the newest row records a break', () => {
    expect(attempt({ result: object('withheld'), up: true, rows: () => [row(), broke()] }).status).toBe('held');
  });

  it.each([
    ['with its comment up is passed over', true, 'skipped'],
    ['with no comment is posted', false, 'posted'],
  ])('a single row with a break %s', (_name, up, status) => {
    const result = object('withheld', { foldedVerdict: 'changes', confirmedMissCount: 1, findings: [kept] });
    expect(attempt({ result, up, rows: () => [broke()] }).status).toBe(status);
  });

  it.each(breakRecords)('a pass finished through the seat io reads %s from its store', async (_kind, make) => {
    const root = mkdtempSync(join(tmpdir(), 'finish-break-'));
    try {
      // No `gh` on this path: a post that is tried cannot reach GitHub.
      const env = { WE_SHARED_RUNS_DIR: join(root, 'runs'), WE_RED_TEAM_STATUS_LABELS: 'false', PATH: '/nonexistent' };
      const storePath = join(root, 'records.json');
      writeFileSync(storePath, JSON.stringify({ records: [make(), row()] }));
      let out;
      const io = createRedTeamIo({ env, storePath, readCompleteComments: () => [],
        recordStatus: (input, { sealFinished }) => { recordRedTeamStatus(input, { env }); out = sealFinished({ repo: REPO, pr: PR, head: REV }); } });
      io.redTeamStatus({ repo: REPO, pr: PR, loopPayload: payload, status: 'finished', result: object('withheld') });
      expect(out).toEqual({ status: 'held' });
      expect(readSealedStatus({ repo: REPO, pr: PR, head: REV, env }).unreadable).toBe(true);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it('the recovery witness keeps an orphan miss in its head evidence', () => {
    const root = mkdtempSync(join(tmpdir(), 'miss-witness-'));
    try {
      const env = { WE_SHARED_RUNS_DIR: join(root, 'runs') };
      const records = [...misses(), row()];
      const witness = readRecoveryWitness({ repo: REPO, pr: PR, head: REV, env, list: () => [], readScorecards: () => records });
      const plan = planRedTeamRecovery({ ...witness, newest: payload,
        rawWriter: { parsed: { repo: REPO, pr: PR, head: REV, status: 'finished', result: 'ran' }, sha256: 'a'.repeat(64) } },
      { now: 1_000, env, probe: {}, comments: [], setting: { retryCooldownMin: 30 } });
      expect(plan.mode).toBe('skip');
      expect(plan.why).toContain('break');
      const cleanWitness = readRecoveryWitness({ repo: REPO, pr: PR, head: REV, env, list: () => [], readScorecards: () => [records.at(-1)] });
      expect(witness.evidenceSha256).not.toBe(cleanWitness.evidenceSha256);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  describe.each(resumes)('a row with no verdict value, %s', (_way, extra) => {
    it('publishes nothing beside a confirmed break', async () => {
      const w = world({ records: [broke({ foldedVerdict: null })] });
      expect((await w.run(extra)).status).not.toBe('resumed');
      expect(w.posted).toEqual([]);
      expect(w.asked).not.toHaveBeenCalled();
    });
  });

  describe.each(resumes)('an older row, %s', (_way, extra) => {
    it.each([
      ['whose verdict asks for changes', () => row({ findings: [], findingsCount: 0, foldedVerdict: 'changes', callId: 'o' })],
      ['whose outcome says confirmed', () => row({ findings: [{ ...stored, recheckOutcome: 'confirmed' }], callId: 'o' })],
    ])('%s and names no break stops the posting', async (_name, older) => {
      const w = world({ records: [older(), row()] });
      expect((await w.run(extra)).status).not.toBe('resumed');
      expect(w.posted).toEqual([]);
    });
  });

  it.each(['withheld', 'error'])('a whole-head hold survives an alert failure for a %s object', comment => {
    let current = { repo: REPO, pr: PR, head: REV, status: 'finished', sealedBreaks: [],
      result: { status: 'ran', comment, foldedVerdict: 'accept', confirmedMissCount: 0, findings: [rendered] } };
    const posted = vi.fn();
    expect(() => publishStoredRedTeamResult({ status: current, statusDir: '/nowhere', withLock: (_path, fn) => fn(),
      readStatus: () => current, writeStatus: next => { current = next; }, listComments: () => [], postComment: posted,
      readHeadRows: () => [broke(), row()], publishNeedsYou: () => { throw Error('feed down'); } })).toThrow('feed down');
    expect(current.sealedBreaks).toBe('unreadable');
    expect(current.publishAttempts).toBeUndefined();
    expect(posted).not.toHaveBeenCalled();
  });

  // The recovery way refuses every head with a ruled row, before and after.
  it('rows [break A, break B, ruled on B, clean] still hold the unruled break A', async () => {
    const other = { ...broken, summary: 'another break', line: 2 };
    const records = [broke({ findings: [other] }), broke(),
      row({ ruledResult: { id: 7, at: '2026-12-30T00:00:00Z' }, releasedBreakKeys: sealedBreakKeys([broken]) }), row()];
    const w = world({ records });
    expect((await w.run()).status).toBe('error');
    expect(w.posted).toEqual([]);
    const out = attempt({ result: object('error'), rows: () => records });
    expect(out.status).toBe('held');
    expect(out.held).toBe(true);
  });

  it.each([undefined, null, [], ['unreadable'], [JSON.stringify(['short'])]].map(releasedBreakKeys => ({ releasedBreakKeys })))(
    'a ruled row with missing or unreadable released keys $releasedBreakKeys does not discard earlier breaks', async ({ releasedBreakKeys }) => {
    const records = [broke(), row({ ruledResult: { id: 7 }, releasedBreakKeys }), row()];
    expect((await world({ records }).run()).status).toBe('error');
    expect(attempt({ result: object('error'), rows: () => records }).held).toBe(true);
  });

  it.each(['another break', 'different impact'])('a ruling does not clear an earlier miss with %s', variant => {
    const miss = misses()[0];
    const findings = miss.findings.map(f => ({ ...f, ...(variant === 'another break'
      ? { summary: 'another break' } : { impactIfUnfixed: 'broken' }) }));
    const records = [{ ...miss, findings }, row({ ruledResult: { id: 7 }, releasedBreakKeys: sealedBreakKeys([broken]) }), row()];
    const out = attempt({ result: object('error'), rows: () => records });
    expect(out.status).toBe('held');
    expect(out.held).toBe(true);
  });

  it('a clean row after a ruled rerun is not stopped by the break that was ruled on', async () => {
    const ruledStuck = row({ findings: [], findingsCount: 1, recheckStatus: 'not-needed', ruledResult: { id: 7, at: '2026-12-30T00:00:00Z' }, releasedBreakKeys: sealedBreakKeys([broken]), callId: 'r' });
    const w = world({ records: [broke(), ruledStuck, row()] });
    expect((await w.run()).status).toBe('resumed');
    expect(w.posted).toHaveLength(1);
  });

  it('a break recorded after the ruled rerun still stops it', async () => {
    const ruled = broke({ ruledResult: { id: 7, at: '2026-12-30T00:00:00Z' } });
    const w = world({ records: [ruled, row()] });
    expect((await w.run()).status).toBe('error');
    expect(w.posted).toEqual([]);
  });

  const ruling = { id: 7, at: '2026-12-30T00:00:00Z' };
  const releasing = over => row({ ruledResult: ruling, releasedBreakKeys: sealedBreakKeys([broken]), callId: 'r', ...over });
  const misclassified = () => {
    const key = JSON.parse(sealedBreakKeys([broken])[0]);
    key[6] = 'no-such-class';
    return [JSON.stringify(key)];
  };
  it.each([
    ['a ruling that is `false`', { ruledResult: false }],
    ['a ruling with no identity', { ruledResult: {} }],
    ['a ruling with no time', { ruledResult: { id: 7 } }],
    ['a rerun that did not complete', { status: 'error' }],
    ['a key with an unknown class', { releasedBreakKeys: misclassified() }],
    ['one unreadable key beside a good one', { releasedBreakKeys: [...sealedBreakKeys([broken]), 'unreadable'] }],
  ])('%s releases nothing', async (_name, over) => {
    const w = world({ records: [...misses(), releasing(over), row()] });
    expect((await w.run()).status).toBe('error');
    expect(w.posted).toEqual([]);
  });

  const proof = over => ({ dispatchKind: 'red-team-release', repo: REPO, pr: PR, rev: REV, redTeamCallId: 'r',
    ruledResult: ruling, releasedBreakKeys: sealedBreakKeys([broken]), ...over });
  it.each([
    ['no publication proof', [], 'error'],
    ['the proof of another call', [proof({ redTeamCallId: 'x' })], 'error'],
    ['the proof of another ruling', [proof({ ruledResult: { ...ruling, id: 8 } })], 'error'],
    ['its publication proof', [proof()], 'resumed'],
  ])('a ruled row that awaits publication, with %s', async (_name, proofs, status) => {
    const w = world({ records: [broke(), releasing({ releaseAwaitsPublication: true }), row(), ...proofs] });
    expect((await w.run()).status).toBe(status);
    expect(w.posted).toHaveLength(status === 'resumed' ? 1 : 0);
  });

  const another = { ...broken, summary: 'another break', line: 9 };
  it.each([
    ['a proof wider than the row', sealedBreakKeys([another])],
    ['no released keys on the row', undefined],
    ['unreadable released keys on the row', ['unreadable']],
  ])('a publication proof releases nothing the row does not name: %s', async (_name, releasedBreakKeys) => {
    const w = world({ records: [broke(), releasing({ releaseAwaitsPublication: true, releasedBreakKeys }), row(),
      proof({ releasedBreakKeys: sealedBreakKeys([broken, another]) })] });
    expect((await w.run()).status).toBe('error');
    expect(w.posted).toEqual([]);
  });

  it.each([undefined, 0])('a failed seat saying "confirmed" with no flag (count %s) starts no fresh pass', async confirmedMissCount => {
    const failed = row({ status: 'error', confirmedMissCount, foldedVerdict: undefined,
      findings: [{ ...stored, recheckOutcome: 'confirmed', confirmedByRecheck: undefined }] });
    const w = world({ records: [failed] });
    expect((await w.run()).status).toBe('error');
    expect(w.asked).not.toHaveBeenCalled();
    expect(w.plan().mode).toBe('skip');
  });

  const sameBreak = { ...broken, impactIfUnfixed: 'broken', securityReachableToday: true, couldBeSecurity: true };
  const withResult = finding => object('withheld', { foldedVerdict: 'changes', confirmedMissCount: 1, findings: [finding] });
  it.each([['a milder impact', { impactIfUnfixed: 'cosmetic' }], ['a "no" about security', { couldBeSecurity: false }]])(
    'a status with %s than its seat row is held', (_name, weaker) => {
      const out = attempt({ result: withResult({ ...kept, ...weaker }), rows: () => [broke({ findings: [sameBreak] })] });
      expect(out.status).toBe('held');
      expect(out.held).toBe(true);
      expect(out.posted).not.toHaveBeenCalled();
    });

  it('what a status leaves out is published from the seat row', () => {
    const out = attempt({ result: withResult(kept), rows: () => [broke({ findings: [sameBreak] })] });
    expect(out.status).toBe('posted');
    expect(out.posted.mock.calls[0][0].body).toContain('Security class: security-reachable-today');
    expect(out.posted.mock.calls[0][0].body).toContain('broken');
  });

  it.each(resumes)('a break that lands after admission stops the post, %s', async (_way, extra) => {
    const w = world({ records: [row()] });
    let locked = false;
    const readUnder = [];
    w.io.withRedTeamPublicationLock = (_key, fn) => { locked = true; try { return fn(); } finally { locked = false; } };
    w.io.listComments = () => { readUnder.push(locked); w.records.push(broke()); return []; };
    const out = await w.run(extra);
    expect(w.posted).toEqual([]);
    expect(out).toMatchObject({ status: 'resumed', comment: { status: 'error' } });
    expect(readUnder).toEqual([true]);
  });

  it('a lock that cannot be taken posts nothing', async () => {
    const w = world({ records: [row()] });
    w.io.withRedTeamPublicationLock = () => ({ ok: false, reason: 'red-team check lock failed' });
    expect(await w.run()).toMatchObject({ status: 'resumed', comment: { status: 'error', reason: 'red-team check lock failed' } });
    expect(w.posted).toEqual([]);
  });

  it('a stored result is not published from a store that cannot be read whole', async () => {
    const w = world({ records: [row()] });
    w.io.readRecords = options => { if (options?.strict) throw Error('EIO'); return [...w.records]; };
    expect(await w.run()).toMatchObject({ status: 'skipped', deferredByGuard: true });
    expect(w.posted).toEqual([]);
    expect(w.asked).not.toHaveBeenCalled();
  });

  it.each([['taken', true], ['not taken', false]])('evidence rows are written with the lock %s', async (_name, taken) => {
    const w = world({ records: [] });
    const inside = [];
    let locked = false;
    w.io.append = r => { inside.push(locked); w.records.push(r); };
    w.io.withRedTeamEvidenceLock = (_key, fn) => {
      if (!taken) return { ok: false, reason: 'red-team check lock failed' };
      locked = true;
      try { return fn(); } finally { locked = false; }
    };
    expect((await w.run()).status).toBe('ran');
    expect(inside).toEqual([taken]);
  });
});

describe('evidence and publication share one real lock', () => {
  const key = { repo: REPO, pr: PR, head: REV };
  // Another process holds the publication lock until the evidence write asks for it, then a little longer.
  const holder = `
    import { existsSync, writeFileSync } from 'node:fs';
    const [source, lockDir, dir, key] = process.argv.slice(1);
    const { createRedTeamIo } = await import(source);
    const io = createRedTeamIo({ env: { WE_RED_TEAM_CHECK_LOCK_DIR: lockDir } });
    const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
    io.withRedTeamPublicationLock(JSON.parse(key), () => {
      writeFileSync(dir + '/held', '');
      for (let i = 0; i < 3000 && !existsSync(dir + '/asked'); i += 1) sleep(10);
      sleep(500);
      writeFileSync(dir + '/published', '');
    });
  `;

  it('an evidence write waits for a publication in flight on the same head', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'red-team-lock-'));
    let child;
    try {
      const lockDir = join(dir, 'locks');
      child = spawn(process.execPath, ['--input-type=module', '-e', holder,
        pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '..', 'review-extra-seats.mjs')).href, lockDir, dir, JSON.stringify(key)], { stdio: 'inherit' });
      await vi.waitFor(() => expect(existsSync(join(dir, 'held'))).toBe(true), { timeout: 30_000, interval: 20 });
      const real = createRedTeamIo({ env: { WE_RED_TEAM_CHECK_LOCK_DIR: lockDir } });
      const w = world({ records: [] });
      const published = [];
      w.io.append = r => { published.push(existsSync(join(dir, 'published'))); w.records.push(r); };
      w.io.withRedTeamEvidenceLock = (id, fn) => { writeFileSync(join(dir, 'asked'), ''); return real.withRedTeamEvidenceLock(id, fn); };
      expect((await w.run()).status).toBe('ran');
      expect(published).toEqual([true]);
    } finally {
      child?.kill();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);

  it('evidence is still written when the lock cannot be taken', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'red-team-lock-'));
    try {
      // A file where the lock folder belongs: no lock can be made there.
      const lockDir = join(dir, 'locks');
      writeFileSync(lockDir, '');
      const real = createRedTeamIo({ env: { WE_RED_TEAM_CHECK_LOCK_DIR: lockDir } });
      const w = world({ records: [] });
      let refused;
      w.io.withRedTeamEvidenceLock = (id, fn) => (refused = real.withRedTeamEvidenceLock(id, fn));
      expect((await w.run()).status).toBe('ran');
      expect(refused).toMatchObject({ ok: false });
      expect(w.records).toHaveLength(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('the hold for a direct post checks the evidence before it takes the break keys', () => {
  const held = result => redTeamHoldDecision({ comments: [], pr: PR, head: REV,
    sealed: sealedFromStatus({ head: REV, status: 'finished', result }, REV) }).held;
  const short = { summary: 's', file: null, line: null, category: 'edge-case', confirmed: false };
  const direct = over => ({ status: 'ran', comment: 'posted', foldedVerdict: 'accept', confirmedMissCount: 0, findings: [short], ...over });

  it.each([
    ['a flag written as text', { findings: [{ ...short, confirmed: 'true' }] }],
    ['a "confirmed" outcome with neither flag', { findings: [{ summary: 's', recheckOutcome: 'confirmed' }] }],
    ['a miss count the list does not show', { confirmedMissCount: 1 }],
    ['"changes" with no break', { foldedVerdict: 'changes' }],
    ['no verdict', { foldedVerdict: null }],
    ['an empty list with no verdict and no count', { findings: [], foldedVerdict: undefined, confirmedMissCount: undefined }],
    ['a ruled result with a flag written as text', { ruledResult: { id: 7, at: 1 }, foldedVerdict: undefined, confirmedMissCount: undefined,
      findings: [{ ...short, confirmed: 'true' }] }],
    ['a ruling with no time and no verdict or count', { ruledResult: { id: 7 }, foldedVerdict: undefined, confirmedMissCount: undefined }],
  ])('%s holds', (_name, over) => expect(held(direct(over))).toBe(true));

  it.each([
    ['a whole result with no break', {}],
    ['a whole empty result', { findings: [] }],
    ['a ruled result written without a verdict and count', { ruledResult: { id: 7, at: 1 }, foldedVerdict: undefined, confirmedMissCount: undefined }],
  ])('%s does not hold', (_name, over) => expect(held(direct(over))).toBe(false));

  it('carried findings are the ones checked, whatever the stored verdict also holds', () => {
    const sealed = sealedFromStatus({ head: REV, status: 'finished', result: 'resumed', storedFindings: [{ ...short, confirmed: true }],
      storedVerdict: { findings: [], foldedVerdict: 'accept', confirmedMissCount: 0 } }, REV);
    expect(sealed.findings).toHaveLength(1);
    expect(redTeamHoldDecision({ comments: [], pr: PR, head: REV, sealed }).held).toBe(true);
  });

  it('the verdict and count stay with findings carried across a rewrite', () => {
    const root = mkdtempSync(join(tmpdir(), 'carried-verdict-'));
    try {
      const env = { WE_SHARED_RUNS_DIR: join(root, 'runs'), WE_RED_TEAM_STATUS_LABELS: 'false' };
      const input = { repo: REPO, pr: PR, loopPayload: payload, status: 'finished' };
      const after = over => {
        recordRedTeamStatus({ ...input, result: direct(over) }, { env });
        recordRedTeamStatus({ ...input, result: 'resumed' }, { env });
        return redTeamHoldDecision({ comments: [], pr: PR, head: REV, sealed: readSealedStatus({ repo: REPO, pr: PR, head: REV, env }) }).held;
      };
      expect(after({})).toBe(false);
      recordRedTeamStatus({ ...input, result: 'resumed' }, { env });
      expect(redTeamHoldDecision({ comments: [], pr: PR, head: REV, sealed: readSealedStatus({ repo: REPO, pr: PR, head: REV, env }) }).held).toBe(false);
      expect(after({ confirmedMissCount: 1 })).toBe(true);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});

describe('an empty list with no verdict and no count is stored as unreadable', () => {
  it('when its comment is already up', () => {
    let current = { repo: REPO, pr: PR, head: REV, status: 'finished', result: { status: 'ran', comment: 'withheld', findings: [] } };
    const out = publishStoredRedTeamResult({ status: { repo: REPO, pr: PR, head: REV }, statusDir: '/nowhere', withLock: (_path, fn) => fn(),
      readStatus: () => current, publishNeedsYou: () => {}, writeStatus: next => { current = next; }, postComment: () => {},
      readHeadRows: () => [], listComments: () => [{ ...trusted, body: clean() }] });
    expect(out.status).toBe('skipped');
    expect(current.sealedBreaks).toBe('unreadable');
  });
});

// A loop between these hangs a fresh import of them under the test runner.
describe('gate, policy and run result', () => {
  const lib = join(dirname(fileURLToPath(import.meta.url)), '../../lib');
  const names = ['red-team-gate.mjs', 'review-red-team-policy.mjs', 'red-team-run-result.mjs'].map(n => join(lib, n));
  const reached = (from, seen = new Set()) => {
    for (const [, path] of readFileSync(from, 'utf8').matchAll(/^(?:import|export)\s(?:[^;'"]*?\sfrom\s+)?['"](\.[^'"]+)['"]/gm)) {
      const next = join(dirname(from), path);
      if (!seen.has(next)) reached(next, seen.add(next));
    }
    return seen;
  };

  it('import each other in no circle, and the shared module imports none of them', () => {
    const loops = names.flatMap((a, i) => names.slice(i + 1).filter(b => reached(a).has(b) && reached(b).has(a)).map(b => [a, b]));
    expect(loops).toEqual([]);
    expect(names.filter(n => reached(join(lib, 'red-team-shared.mjs')).has(n))).toEqual([]);
  });
});
