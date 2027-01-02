// @vitest-environment node
// Operator ruling review.fastUntilRelease20261226, patch 2: on a change with no way in, cosmetic and degraded findings, missing tests
// and owed prevention are follow-ups. Security, broken, unrecoverable, unrated and red-team breaks hold as always.
import { gqlAccount } from '../../lib/__tests__/helpers/our-account-facts.mjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RED_TEAM_MISS_DISPATCH_KIND } from '../../lib/review-red-team-policy.mjs';
import { createRegistry } from '../registry.mjs';
import { createMemoryRunStore } from '../run-store.mjs';
import { judgeOutcome } from '../cli-adapter.mjs';
import { ADVISORY_SEATS, REVIEW_EFFECTS, reviewPrOperation, shapeReadFinding } from '../review-pr.mjs';
import { fileItemForPreventionViaLandingJob, runReviewLoopOnce } from '../review-loop-cli.mjs';
import { runLandPreventionCardCli } from '../land-prevention-card.mjs';
import { createMemoryOutbox, outboxBeside } from '../../lib/follow-up-outbox.mjs';
import { spawnPreventionLandingJob } from '../../lib/prevention-landing-job.mjs';
import { validateEntry } from '../../conveyor/learnings-drop.mjs';
import { applyRedTeamGate } from '../red-team-gate-apply.mjs';
import { buildRedTeamTask, claudeFindingsFromLoop, renderRedTeamComment } from '../review-extra-seats.mjs';
import { buildRoundCardsFilingInput, roundCardsByKeyLine, roundCardsFindingKeys, roundCardsFindingsFingerprint, roundCardsHeldKeys, ROUND_CARD_RULES } from '../../lib/review-loop-policy.mjs';
import { CONFIRMED_BREAKS_DEFAULTS } from '../../lib/red-team-gate.mjs';
import { SECURITY_MARKS, couldBeSecurity, holdsNoWayIn, missingTestOnly, redTeamNoWayIn, securityMark } from '../../lib/review-red-team-policy.mjs';
import { SEND_BACK_ANSWERS, normalizeFinding, sendsBack } from '../../lib/jury-core.mjs';
import { WAYS_IN } from '../../lib/could-let-somebody-in.mjs';

const repo = 'web-everything/web-everything', head = 'a'.repeat(40), PLAIN = 'blocks/button/button.ts';

// The builder never writes a blank scope itself; one test asks for it to reach the caller's own check.
const blankScope = vi.hoisted(() => ({ on: false }));
vi.mock('../../lib/review-loop-policy.mjs', async importOriginal => {
  const original = await importOriginal();
  return { ...original, splitRoundCardsFilingInput: o => original.splitRoundCardsFilingInput(o)
    .map(part => ({ ...part, input: { ...part.input, ...(blankScope.on ? { scope: '   ' } : {}) } })) };
});

// The lighter rule applies only with a stored red-team history that is proven clean: give each test its own empty one.
let stateRoot;
const history = records => {
  mkdirSync(join(stateRoot, '.conveyor'), { recursive: true });
  writeFileSync(join(stateRoot, '.conveyor', 'run-scorecards.json'), JSON.stringify({ version: 1, records }));
};
const sendBackUnseen = vi.hoisted(() => ({ on: false }));
vi.mock('../../lib/review-red-team-policy.mjs', async importOriginal => {
  const original = await importOriginal();
  return { ...original, followUpOnly: o => original.followUpOnly(sendBackUnseen.on ? { ...o, read: { ...o.read, openOperatorSendBacks: [] } } : o) };
});
afterEach(() => { sendBackUnseen.on = false; });

beforeEach(() => {
  stateRoot = mkdtempSync(join(tmpdir(), 'follow-ups-'));
  history([]);
  vi.stubEnv('CONVEYOR_STATE_ROOT', stateRoot);
  vi.stubEnv('WE_RED_TEAM_SKIP_NO_WAY_IN', '1');
});
afterEach(() => { blankScope.on = false; vi.unstubAllEnvs(); rmSync(stateRoot, { recursive: true, force: true }); });

const reader = ({ paths = [PLAIN], labels = ['review:pending'] } = {}) => ({ pr, repo: r }) => ({
  state: 'OPEN', clearerId: undefined, createdAt: '', comments: [],
  detail: { pr, repo: r, title: 'a change', url: `https://example.invalid/${pr}`, labels, humanRequired: labels.includes('review:human'),
    reviewClass: labels.includes('review:human') ? 'human' : 'pending', disposition: { mode: 'converge', autoLand: false },
    escalationReason: [], advisoryComment: null, humanComment: null, diffStat: paths.map(path => ({ path, additions: 1, deletions: 0 })) },
  headRefName: 'lane/thing', body: 'd', net: { paths, base: 'abc123', rev: head, scored: true },
  diff: { text: '--- a/x\n+++ b/x\n+one line\n', scored: true },
});

const CLEAN = { summary: 'nothing blocking', findings: [] };
const finding = (o = {}) => ({ summary: 'the guard is inverted', file: PLAIN, line: 4, disposition: 'blocker', impactIfUnfixed: 'degraded', category: 'style', ...o });
const BLOCKING = { summary: 'one blocker', findings: [finding()] };
const BROKEN = { summary: 'one break', findings: [finding({ verdict: 'CONFIRMED', impactIfUnfixed: 'broken' })] };
const ACCESS_WORDS = [
  'anyone can read every customer record', 'any visitor can read the records',
  'the list is publicly readable', 'arbitrary file read through the name',
  'the ACL is not asked', 'the check of the caller is skipped', 'user input reaches eval',
  'the page shows another customer record', 'the request uses unvalidated input',
  'An attacker could get into the merge queue: an empty approver passes the new check',
  'Somebody could gain access without a password', 'Authentication is bypassed when the header is empty',
  'The new guard fails open on an empty value', 'The access token is written to the public log',
  'There are two ways in through this port',
  'A reviewer can approve their own change',
  'A pull request merges without a human review',
  'The approval check is skipped when the list is empty',
  'The guard accepts a missing value',
  'Any pull request can clear the label',
  'A stranger can read the records',
  'The port is reachable from outside',
  'Held-back text shows up in the comment',
  'An empty approver passes the new check, so the change merges',
  'The held-back text is printed in the comment',
];
const noCasePoint = over => finding({ file: 'scripts/a.mjs', category: 'logs', summary: 'the log line is vague',
  disposition: undefined, sendBackCase: 'none', securityReachableToday: false,
  introduced: true, worseThanBase: true, parallelizable: false, ...over });
// A referral with no category counts as security, so a claim that may be dropped or followed up names one.
const MISSING_TEST = finding({ summary: 'COVERAGE: no test pins the refusal', verdict: 'CONFIRMED', impactIfUnfixed: 'broken', category: 'coverage' });

function reduce({ correctness = BLOCKING, security = CLEAN, ...o } = {}) {
  const readPr = reader(o);
  const declaration = reviewPrOperation({ readPr, minNonClaudeSeats: 0 });
  const read = shapeReadFinding(readPr({ pr: 7, repo }), { pr: 7, repo });
  return declaration.steps.find(s => s.name === 'reduce').step.fn({ input: { lens: 'correctness' },
    findings: { read, judge: correctness, judgeSecurity: security } });
}

describe('review: ordinary findings become follow-ups', () => {
  const plainWaysIn = {
    'sign-in and access': 'A stranger can read the records',
    'reachable from outside': 'The port is reachable from outside',
    'keys and secrets': 'Held-back text shows up in the comment',
    'who may approve or merge': 'A reviewer can approve their own change',
    'guards on these': 'The guard accepts a missing value',
  };
  it.each(WAYS_IN)('the correctness seat sends back plain words for %s in every text location', way => {
    expect(plainWaysIn[way]).toBeTypeOf('string');
    for (const category of ['logs', 'guard', 'approval', 'access']) {
      for (const field of ['summary', 'failure_scenario']) {
        const f = noCasePoint({ category, [field]: plainWaysIn[way] });
        expect(sendsBack(f)).toBe(true);
        expect(sendsBack(normalizeFinding(normalizeFinding(f)))).toBe(true);
        const v = reduce({ paths: ['scripts/a.mjs'], correctness: { summary: 's', findings: [f] } });
        expect(v.verdict).toBe('changes');
        expect(v.listedPoints ?? []).toHaveLength(0);
      }
    }
  });

  it.each([undefined, null, '', 'invented', 'guard', 'approval', 'access', 'correctness/guard',
    'correctness', 'logs/guard', 'correctness/correctness/logs', 'invented/logs', 'Logs', ' logs', ['logs'], 'lo\u200bgs'])
  ('none requires a known harmless category: %j', category => {
    const f = noCasePoint({ category });
    expect(sendsBack(f)).toBe(true);
    expect(normalizeFinding(f)).not.toHaveProperty('sendBackCase');
    const v = reduce({ paths: ['scripts/a.mjs'], correctness: { summary: 's', findings: [f] } });
    expect(v.verdict).toBe('changes');
    expect(v.listedPoints ?? []).toHaveLength(0);
  });

  it.each(ADVISORY_SEATS)('the declared advisory prefix $lens preserves only a harmless category', ({ lens }) => {
    const f = noCasePoint({ category: `${lens}/logs` });
    expect(normalizeFinding(normalizeFinding(f)).sendBackCase).toBe('none');
    expect(sendsBack(f)).toBe(false);
    for (const category of [`${lens}/guard`, `${lens}/unknown`, `${lens}/${lens}/logs`]) {
      expect(normalizeFinding({ ...f, category })).not.toHaveProperty('sendBackCase');
    }
    expect(sendsBack({ ...f, summary: 'A reviewer can approve their own change' })).toBe(true);
  });

  it.each([
    ['Links for repeated lines name a place in a list, not one entry.', 'When the list changes, a saved link can open another entry. The existing case checks one snapshot only.'],
    ["The pagination model follows the current page's link despite PG-7 requiring that pressing it do nothing.", 'Whenever numbered pagination uses param, activate() handles links before checking whether the requested page is current, so pressing the current number records navigation. No case presses a number link.'],
  ])('the correctness reduce step keeps the recorded harmless point listed: %s', (summary, failure_scenario) => {
    const f = noCasePoint({ category: 'logic', summary, failure_scenario });
    expect(sendsBack(f)).toBe(false);
    const v = reduce({ paths: ['scripts/a.mjs'], correctness: { summary: 's', findings: [f] } });
    expect(v.verdict).toBe('accept');
    expect(v.listedPoints).toHaveLength(1);
  });

  it.each([
    ['coverage: no test', 'broken', false],
    ['needs COVERAGE: no test', 'broken', false],
    ['COVERAGE: no test', 'unrecoverable', false],
    ['COVERAGE: no test', 'broken', true],
  ])('missingTestOnly requires an exact leading label and recoverable impact: %s / %s', (summary, impactIfUnfixed, expected) => {
    expect(missingTestOnly(finding({ category: 'logic', summary, impactIfUnfixed }))).toBe(expected);
  });

  it.each(ACCESS_WORDS)('keeps an effect-only access finding in the strict review: %s', summary => {
    const f = finding({ category: 'correctness', summary });
    expect(couldBeSecurity(f)).toBe(true);
    const v = reduce({ correctness: { summary: 's', findings: [f] } });
    expect(v.verdict).toBe('changes');
    expect(v.followUps).toBeUndefined();
  });

  it.each(ACCESS_WORDS)('security text contradicts none before and after normalization: %s', summary => {
    const f = noCasePoint({ summary });
    expect(sendsBack(f)).toBe(true);
    expect(sendsBack(normalizeFinding(f))).toBe(true);
    expect(normalizeFinding(f)).not.toHaveProperty('sendBackCase');
  });

  it.each(ACCESS_WORDS.flatMap(summary => ['correctness', 'security'].map(seat => [seat, summary])))
  ('the reduce step sends back none with security text from %s: %s', (seat, summary) => {
    const v = reduce({ paths: ['scripts/a.mjs'], correctness: CLEAN,
      [seat]: { summary: 's', findings: [noCasePoint({ summary })] } });
    expect(v.verdict).toBe('changes');
    expect(v.listedPoints ?? []).toHaveLength(0);
    expect(v.followUps).toBeUndefined();
  });

  it.each(['correctness', 'security'])('a harmless %s point still accepts with none', seat => {
    const f = noCasePoint();
    expect(sendsBack(f)).toBe(false);
    const v = reduce({ paths: ['scripts/a.mjs'], correctness: CLEAN, [seat]: { summary: 's', findings: [f] } });
    expect(v.verdict).toBe(seat === 'security' ? 'changes' : 'accept');
    expect(v.listedPoints ?? []).toHaveLength(seat === 'security' ? 0 : 1);
  });

  it.each([
    'the log line is vague', 'A reviewer can approve their own change', 'A pull request merges without a human review',
  ])('an answer of none from the security seat is not read: %s', summary => {
    const v = reduce({ paths: ['scripts/a.mjs'], correctness: CLEAN, security: { summary: 's', findings: [noCasePoint({ summary })] } });
    expect(v.verdict).toBe('changes');
    expect(v.listedPoints ?? []).toHaveLength(0);
  });

  it.each([['judge', false], ['judgeCorrectnessAdvisory', true]])('the same point from %s is listed', (seat, correctnessAdvisory) => {
    const readPr = reader({ paths: ['scripts/a.mjs'] });
    const declaration = reviewPrOperation({ readPr, correctnessAdvisory, minNonClaudeSeats: 0 });
    const read = shapeReadFinding(readPr({ pr: 7, repo }), { pr: 7, repo });
    const v = declaration.steps.find(s => s.name === 'reduce').step.fn({ input: { lens: 'correctness' },
      findings: { read, judge: CLEAN, judgeSecurity: CLEAN, [seat]: { summary: 's', findings: [noCasePoint()] } } });
    expect(v.verdict).toBe('accept');
    expect(v.listedPoints).toHaveLength(1);
  });

  it.each([{ parallelizable: true }, { worseThanBase: false }])('a security point that is carved out is still listed: %j', over => {
    const v = reduce({ paths: ['scripts/a.mjs'], correctness: CLEAN, security: { summary: 's', findings: [noCasePoint(over)] } });
    expect(v.verdict).toBe('accept');
    expect(v.listedPoints).toHaveLength(1);
  });

  it('the red team is not told to skip a point that only its answer keeps from sending back', () => {
    const claudeFindings = claudeFindingsFromLoop({ findings: {
      judge: { findings: [noCasePoint({ summary: 'listed title' }), noCasePoint({ summary: 'carved title', parallelizable: true })] },
      judgeSecurity: { findings: [noCasePoint({ summary: 'security title' })] },
    } });
    const task = buildRedTeamTask({ pr: 7, repo, title: 't', dir: '/x', diffFile: '/x/d', bodyFile: '/x/b', claudeFindings });
    expect(task).not.toContain('listed title');
    expect(task).toContain('carved title');
    expect(task).toContain('security title');
  });

  it.each(SEND_BACK_ANSWERS)('the follow-up route holds every answer but none: %s', answer => {
    const f = finding({ impactIfUnfixed: 'cosmetic', sendBackCase: answer });
    expect(holdsNoWayIn(normalizeFinding(f))).toBe(answer !== 'none');
    const v = reduce({ correctness: { summary: 's', findings: [f] } });
    expect(v.verdict).toBe(answer === 'none' ? 'accept' : 'changes');
    expect(v.followUps ?? []).toHaveLength(answer === 'none' ? 1 : 0);
  });

  it('does not join independent harmless fields into a security phrase', () => {
    const f = noCasePoint({ failure_scenario: 'In any case none is lost.' });
    expect(couldBeSecurity(f)).toBe(false);
    expect(sendsBack(f)).toBe(false);
    expect(couldBeSecurity(noCasePoint({ failure_scenario: 'The client logs in.' }))).toBe(true);
  });

  it.each([
    ['scenario', { failure_scenario: 'anyone can read every customer record' }],
    ['root cause', { rootCause: 'the guard fails open' }],
    ['prevention', { prevention: 'check authorization', preventionCaptured: true }],
    ['nested text', { extra: { why: ['the guard fails open'] } }],
    ['own category', { category: 'authentication' }],
    ['security category', { category: 'security' }],
    ['prefixed own category', { category: 'security/authentication' }],
    ['camel case', { detail: 'failsOpen' }],
    ['separators', { detail: 'fails_open / access.control' }],
    ['line endings', { detail: 'fails\r\nopen\u2028on an empty value' }],
    ['quoted words', { detail: '`authentication` is bypassed' }],
    ['oversized text', { detail: 'x'.repeat(20_001) }],
    ['deep text', { extra: { a: { b: { c: { d: { e: { f: 'unread' } } } } } } }],
  ])('checks %s before none can discard a point or normalization can discard text', (_name, over) => {
    const f = noCasePoint(over);
    expect(sendsBack(f)).toBe(true);
    expect(sendsBack(normalizeFinding(f))).toBe(true);
    const v = reduce({ paths: ['scripts/a.mjs'], correctness: { summary: 's', findings: [f] } });
    expect(v.verdict).toBe('changes');
    expect(v.listedPoints ?? []).toHaveLength(0);
  });

  it('a confirmed broken advisory claim beside a cosmetic correctness finding keeps its referral', () => {
    const readPr = reader();
    const declaration = reviewPrOperation({ readPr, codexAdvisory: true, minNonClaudeSeats: 0 });
    const read = shapeReadFinding(readPr({ pr: 7, repo }), { pr: 7, repo });
    const v = declaration.steps.find(s => s.name === 'reduce').step.fn({ input: { lens: 'correctness' },
      findings: { read, judge: { summary: 's', findings: [finding({ impactIfUnfixed: 'cosmetic' })] },
        judgeSecurity: CLEAN, judgeAdvisory: { summary: 's', findings: [finding({ category: 'logic', verdict: 'CONFIRMED', impactIfUnfixed: 'broken', line: 8 })] } } });
    expect(v.verdict).toBe('changes');
    expect(v.referrals).toHaveLength(1);
    expect(v.referrals[0].original).toMatchObject({ category: 'logic', impactIfUnfixed: 'broken', line: 8 });
    expect(v.followUps).toBeUndefined();
  });
  it('a changes verdict from a seat other than security becomes an accept, with text, file and line kept', () => {
    const v = reduce();
    expect(v.verdict).toBe('accept');
    expect(v.followUps).toEqual([expect.objectContaining({ summary: 'the guard is inverted', file: PLAIN, line: 4 })]);
    expect(v.loop.outcome).toBe('converged');
  });

  it.each(['judge', 'judgeSecurity'])('a blocker the %s seat wrote itself sends back, whatever mark it wrote beside it; one its answers alone make is listed', (seat) => {
    const routed = finding({ file: 'scripts/a.mjs', category: 'logs', disposition: undefined, sendBackCase: 'none', securityReachableToday: false, introduced: true, worseThanBase: true, parallelizable: false });
    const verdictOf = f => reduce({ paths: ['scripts/a.mjs'], [seat === 'judge' ? 'correctness' : 'security']: { summary: 's', findings: [f] },
      ...(seat === 'judge' ? {} : { correctness: CLEAN }) }).verdict;
    expect(verdictOf(routed)).toBe(seat === 'judge' ? 'accept' : 'changes');
    expect(verdictOf({ ...routed, disposition: 'blocker' })).toBe('changes');
    expect(verdictOf({ ...routed, disposition: 'blocker', routedBlocker: true })).toBe('changes');
  });

  const miss = { dispatchKind: RED_TEAM_MISS_DISPATCH_KIND, repo, pr: 7 };

  it('a stored red-team miss with no published comment keeps the hold and the referrals', () => {
    history([miss]);
    const v = reduce({ correctness: { summary: 's', findings: [MISSING_TEST] } });
    expect(v.verdict).toBe('changes');
    expect(v.referrals).toHaveLength(1);
    expect(v.followUps).toBeUndefined();
  });

  it('a stored red-team miss with no published comment is not turned into an acceptance end to end', async () => {
    history([{ ...miss, pr: 1234 }]);
    const declaration = reviewPrOperation({ readPr: reader(), minNonClaudeSeats: 0 });
    const registry = createRegistry();
    registry.register(declaration);
    const fileItem = vi.fn(async () => ({ code: 0, lines: ['{}'] }));
    let calls = 0;
    const out = await runReviewLoopOnce({ declaration, registry, argv: ['--pr=1234', `--repo=${repo}`], store: createMemoryRunStore(),
      appendLearning: vi.fn(), publishNeedsYou: vi.fn(), mintRunId: () => 'r-miss', fileItem,
      sinks: Object.fromEntries(Object.values(REVIEW_EFFECTS).map(type => [type, async () => ({ ok: true })])),
      makeJudge: () => async () => judgeOutcome(calls++ === 0 ? BLOCKING : CLEAN, {}),
      findFiledRoundCards: () => null, findFiledPrevention: () => null, readAcceptancePr: () => ({ headRefOid: head, comments: [] }),
      advisorySettings: () => ({ value: { mode: 'off' } }), recordAdvisoryLoops: () => null, recordAdvisoryRating: () => null });
    expect(out.run.findings.reduce.verdict).toBe('changes');
    expect(out.run.findings.confirm).not.toBe('accept');
    expect(fileItem).not.toHaveBeenCalled();
  });

  it('a missing stored history holds too', () => {
    vi.stubEnv('CONVEYOR_STATE_ROOT', join(stateRoot, 'absent'));
    expect(reduce().verdict).toBe('changes');
  });

  it.each(['rootCause', 'prevention', 'detail', 'recheckReason'])('a security concern named only in %s holds', field => {
    const f = finding({ disposition: 'nit', [field]: 'an authorization check is missing' });
    expect(couldBeSecurity({ ...f, category: 'correctness/style' })).toBe(true);
  });

  const CONCERN = 'an authorization check is missing';
  it.each([
    ['rootCause', { rootCause: CONCERN }], ['prevention', { prevention: CONCERN, preventionCaptured: true }],
    ['detail', { detail: CONCERN }], ['recheckReason', { recheckReason: CONCERN }],
    ['an unknown field', { remarks: CONCERN }], ['a nested field', { extra: { why: [CONCERN] } }],
    ['reviewerCategory', { reviewerCategory: CONCERN, category: 'style' }],
  ])('through the reducer, a security concern named only in %s stays a bounce', (_name, over) => {
    const run = f => reduce({ correctness: { summary: 's', findings: [f] } });
    expect(run(finding()).verdict).toBe('accept');
    const v = run(finding(over));
    expect(v.verdict).toBe('changes');
    expect(v.followUps).toBeUndefined();
    // The shortened finding may have lost the words; the mark and the exemption still have the answer.
    expect(securityMark(v)).toBe(SECURITY_MARKS.SEEN);
    const read = shapeReadFinding(reader()({ pr: 7, repo }), { pr: 7, repo });
    const bare = { ...v, findings: [], deferredAdvisory: [], referrals: [] };
    expect(redTeamNoWayIn({ repo, read, loopPayload: { verdict: { ...bare, securityRaised: undefined } } })).toBe(false);
    expect(redTeamNoWayIn({ repo, read, loopPayload: { verdict: { ...bare, securityRaised: false } } })).toBe(true);
    expect(run(finding()).securityRaised).toBe(false);
    expect(redTeamNoWayIn({ repo, read, loopPayload: { verdict: bare } })).toBe(false);
    // The same finding from an advisory seat, with the other seats clean.
    const declaration = reviewPrOperation({ readPr: reader(), codexAdvisory: true, minNonClaudeSeats: 0 });
    const advisory = f => declaration.steps.find(s => s.name === 'reduce').step.fn({ input: { lens: 'correctness' },
      findings: { read, judge: CLEAN, judgeSecurity: CLEAN, judgeAdvisory: { summary: 's', findings: [f] } } });
    expect(advisory(finding()).securityRaised).toBeFalsy();
    const a = advisory(finding(over));
    expect(a.securityRaised).toBe(true);
    expect(securityMark(a)).toBe(SECURITY_MARKS.SEEN);
  });

  it('a seat that gives no findings list leaves the security question unanswered', () => {
    const v = reduce({ correctness: CLEAN, security: { summary: 'nothing' } });
    expect(v.verdict).toBe('accept');
    expect(v.securityRaised).toBeUndefined();
    expect(securityMark(v)).toBe(SECURITY_MARKS.SEEN);
    const raised = { summary: 's', findings: [finding({ summary: 'the token is printed' })] };
    expect(reduce({ correctness: { summary: 's' }, security: raised }).securityRaised).toBe(true);
  });

  it('a claim retired on one answer keeps follow-ups off', () => {
    const readPr = reader();
    const declaration = reviewPrOperation({ readPr, codexAdvisory: true, minNonClaudeSeats: 0 });
    const read = shapeReadFinding(readPr({ pr: 7, repo }), { pr: 7, repo });
    const claim = finding({ category: 'logic', verdict: 'CONFIRMED', impactIfUnfixed: 'broken', line: 8 });
    const v = declaration.steps.find(s => s.name === 'reduce').step.fn({ input: { lens: 'correctness' },
      findings: { read, judge: BLOCKING, judgeSecurity: CLEAN, judgeAdvisory: { summary: 's', findings: [claim] },
        judgeReferralVerifier: { summary: 'ran it', results: [{ index: 0, reproduced: false, evidence: `${PLAIN}:8 the guard holds on the head` }] } } });
    expect(v.uncorroboratedRetirements).toHaveLength(1);
    expect(v.followUps).toBeUndefined();
    expect(v.verdict).toBe('changes');
  });

  it('a send-back that names no finding takes no follow-up accept', () => {
    // The policy refuses an open send-back first; switch that off here so the reduce step's own guard is what holds.
    sendBackUnseen.on = true;
    const declaration = reviewPrOperation({ readPr: reader(), minNonClaudeSeats: 0 });
    const read = { ...shapeReadFinding(reader()({ pr: 7, repo }), { pr: 7, repo }), openOperatorSendBacks: [{ id: 1 }] };
    const v = declaration.steps.find(s => s.name === 'reduce').step.fn({ input: { lens: 'correctness' },
      findings: { read, judge: CLEAN, judgeSecurity: CLEAN } });
    expect(v.verdict).toBe('changes');
    expect(v.followUps).toBeUndefined();
  });

  it('a cosmetic finding is a follow-up', () => {
    const v = reduce({ correctness: { summary: 's', findings: [finding({ impactIfUnfixed: 'cosmetic' })] } });
    expect(v.verdict).toBe('accept');
    expect(v.followUps).toEqual([expect.objectContaining({ impactIfUnfixed: 'cosmetic' })]);
  });

  it('an open operator send-back with one cosmetic finding ends as changes, without follow-ups', () => {
    const declaration = reviewPrOperation({ readPr: reader(), minNonClaudeSeats: 0 });
    const read = { ...shapeReadFinding(reader()({ pr: 7, repo }), { pr: 7, repo }), openOperatorSendBacks: [{ id: 1 }] };
    const v = declaration.steps.find(s => s.name === 'reduce').step.fn({ input: { lens: 'correctness' },
      findings: { read, judge: { summary: 's', findings: [finding({ impactIfUnfixed: 'cosmetic' })] }, judgeSecurity: CLEAN } });
    expect(v.verdict).toBe('changes');
    expect(v.followUps).toBeUndefined();
  });

  it('an owed guard on a degraded finding is a follow-up', () => {
    const v = reduce({ correctness: { summary: 's', findings: [finding({ disposition: 'nit', prevention: 'a test for the branch' })] } });
    expect(v.verdict).toBe('accept');
    expect(v.followUps).toEqual([expect.objectContaining({ prevention: 'a test for the branch' })]);
  });

  it('a referral that is only about a missing test is dropped: it is a follow-up', () => {
    const v = reduce({ correctness: { summary: 's', findings: [MISSING_TEST] } });
    expect(v.verdict).toBe('accept');
    expect(v.referrals).toEqual([]);
    expect(v.followUps).toHaveLength(1);
  });

  const LOGIC_COVERAGE = { ...MISSING_TEST, category: 'logic' };
  const kept = (v, summary) => {
    expect(v.referrals.map(r => r.original.summary)).toEqual([summary]);
    expect(v.followUps).toBeUndefined();
    const read = shapeReadFinding(reader()({ pr: 7, repo }), { pr: 7, repo });
    expect(redTeamNoWayIn({ repo, read: { ...read, hadSecurityFinding: false }, loopPayload: { verdict: v } })).toBe(false);
  };
  const advisory = (correctness, claim) => {
    const readPr = reader();
    const declaration = reviewPrOperation({ readPr, codexAdvisory: true, minNonClaudeSeats: 0 });
    const read = shapeReadFinding(readPr({ pr: 7, repo }), { pr: 7, repo });
    return declaration.steps.find(s => s.name === 'reduce').step.fn({ input: { lens: 'correctness' },
      findings: { read, judge: correctness, judgeSecurity: CLEAN, judgeAdvisory: { summary: 's', findings: [claim] } } });
  };

  it('a held COVERAGE: claim of a nit keeps its referral on an accept', () => {
    const v = reduce({ correctness: { summary: 's', findings: [{ ...LOGIC_COVERAGE, disposition: 'nit', introduced: false, worseThanBase: false, parallelizable: true }] } });
    expect(v.verdict).toBe('accept');
    kept(v, MISSING_TEST.summary);
  });

  it('a harmless COVERAGE: claim keeps its referral when another finding holds the accept path', () => {
    const nit = finding({ summary: 'the total is off', category: 'logic', disposition: 'nit', line: 9, introduced: false, worseThanBase: false, parallelizable: true });
    const v = advisory({ summary: 's', findings: [nit] }, { ...MISSING_TEST, category: 'coverage' });
    expect(v.verdict).toBe('accept');
    kept(v, MISSING_TEST.summary);
  });

  it('a held COVERAGE: claim of an advisory seat keeps its referral beside a clean correctness seat', () => {
    kept(advisory(CLEAN, LOGIC_COVERAGE), MISSING_TEST.summary);
  });

  it("a later round: an advisory seat's missing-test finding moved to the card suggestions is still carded", () => {
    const readPr = args => ({ ...reader()(args), latestFix: { priorHead: 'b'.repeat(40), head, files: {} } });
    const declaration = reviewPrOperation({ readPr, codexAdvisory: true, minNonClaudeSeats: 0 });
    const read = shapeReadFinding(readPr({ pr: 7, repo }), { pr: 7, repo });
    const v = declaration.steps.find(s => s.name === 'reduce').step.fn({ input: { lens: 'correctness' },
      findings: { read, judge: CLEAN, judgeSecurity: CLEAN, judgeAdvisory: { summary: 's', findings: [MISSING_TEST] } } });
    expect(v.deferredAdvisory.map(f => f.summary)).toEqual([MISSING_TEST.summary]);
    expect(v.findings).toEqual([]);
    expect(v.verdict).toBe('accept');
    expect(v.referrals).toEqual([]);
    expect(v.followUps).toEqual([expect.objectContaining({ summary: MISSING_TEST.summary, file: PLAIN, line: 4 })]);
  });

  it('beside a real break the missing-test referral is dropped and the break is still referred', () => {
    const v = reduce({ correctness: { summary: 's', findings: [MISSING_TEST, { ...BROKEN.findings[0], category: 'logic' }] } });
    expect(v.verdict).toBe('changes');
    expect(v.referrals.map(r => r.original.summary)).toEqual(['the guard is inverted']);
    expect(v.followUps).toBeUndefined();
  });

  it.each([
    ['a confirmed broken finding', BROKEN.findings[0], 1],
    ['a confirmed unrecoverable finding', finding({ verdict: 'CONFIRMED', impactIfUnfixed: 'unrecoverable' }), 1],
    ['a broken finding not confirmed', finding({ verdict: 'PLAUSIBLE', impactIfUnfixed: 'broken' }), 0],
    ['a finding with no stated impact', finding({ impactIfUnfixed: undefined }), 0],
    ['a missing test with no stated impact', finding({ summary: 'COVERAGE: no test', impactIfUnfixed: undefined }), 0],
    ['a sentence that starts with the word coverage', finding({ category: 'logic', summary: "Coverage cleanup deletes the user's folder", verdict: 'CONFIRMED', impactIfUnfixed: 'broken' }), 1],
    ['a COVERAGE: label on unrecoverable damage', finding({ category: 'logic', summary: 'COVERAGE: no test', verdict: 'CONFIRMED', impactIfUnfixed: 'unrecoverable' }), 1],
  ])('%s holds as today', (_name, held, referrals) => {
    const v = reduce({ correctness: { summary: 's', findings: [finding({ impactIfUnfixed: 'cosmetic', line: 9 }), held] } });
    expect(v.verdict).toBe('changes');
    expect(v.referrals).toHaveLength(referrals);
    expect(v.followUps).toBeUndefined();
  });

  it.each([
    ['a security finding', { security: BLOCKING }],
    ['a security claim of another seat', { correctness: { summary: 's', findings: [finding({ category: 'security', verdict: 'CONFIRMED', impactIfUnfixed: 'broken' })] } }],
    ['a confirmed claim of the security seat', { security: BROKEN }],
    ['a listed path', { paths: [PLAIN, 'worker.js'] }],
    ['a review:human head', { labels: ['review:human'] }],
  ])('%s goes as today', (_name, o) => {
    const v = reduce(o);
    expect(v.verdict).not.toBe('accept');
    expect(v.followUps).toBeUndefined();
  });

  it('setting off goes as today, referral included', () => {
    vi.stubEnv('WE_RED_TEAM_SKIP_NO_WAY_IN', '0');
    const v = reduce({ correctness: { summary: 's', findings: [MISSING_TEST] } });
    expect(v.verdict).toBe('changes');
    expect(v.referrals).toHaveLength(1);
  });

  it.each([
    ['skipped', { summary: 'skipped', findings: [], skipped: { reason: 'provider-unresponsive' } }, /mandatory seat/],
    ['silent', { summary: '', findings: [] }, /no summary/],
  ])('a %s mandatory seat is still no accept', (_name, security, message) => {
    expect(() => reduce({ security })).toThrow(message);
  });
});

describe('review loop: the follow-up card never stands before the merge', () => {
  async function loop(fileItem, { json = false, appendLearning = vi.fn(() => ({ path: 'pool.jsonl' })), first = BLOCKING, store = createMemoryRunStore(), resume = false, findFiledRoundCards = () => null, findHeldRoundFindings, now, outbox } = {}) {
    const publishNeedsYou = vi.fn();
    const declaration = reviewPrOperation({ readPr: reader(), minNonClaudeSeats: 0 });
    const registry = createRegistry();
    registry.register(declaration);
    const seen = [];
    let calls = 0;
    const out = await runReviewLoopOnce({ declaration, registry, argv: resume ? ['--resume=r-follow-up'] : ['--pr=1234', `--repo=${repo}`, ...(json ? ['--json'] : [])], store, appendLearning, publishNeedsYou,
      sinks: Object.fromEntries(Object.values(REVIEW_EFFECTS).map(type => [type, async payload => { seen.push({ type, payload }); return { ok: true }; }])),
      makeJudge: () => async () => judgeOutcome(calls++ === 0 ? first : CLEAN, {}), mintRunId: () => 'r-follow-up', fileItem,
      findFiledRoundCards, ...(findHeldRoundFindings ? { findHeldRoundFindings } : {}), ...(now ? { now } : {}), ...(outbox ? { outbox } : {}), findFiledPrevention: () => null, readAcceptancePr: () => ({ headRefOid: head, comments: [] }),
      advisorySettings: () => ({ value: { mode: 'off' } }), recordAdvisoryLoops: () => null, recordAdvisoryRating: () => null });
    return { out, seen, appendLearning, publishNeedsYou };
  }

  it('already-accepted findings are filed as follow-ups', async () => {
    const findings = ['cosmetic', 'degraded'].map((impactIfUnfixed, i) => finding({
      summary: `${impactIfUnfixed} layout issue`, line: i + 4, impactIfUnfixed,
      disposition: 'nit', prevention: 'regression captured', preventionCaptured: true,
      introduced: false, worseThanBase: false, parallelizable: true,
    }));
    const first = { summary: 'accepted with minor findings', findings };
    expect(reduce({ correctness: first }).lensVerdicts.correctness).toBe('accept');
    const fileItem = vi.fn(async () => ({ code: 0, lines: ['{}'] }));
    const { out } = await loop(fileItem, { first });
    expect(out.run.findings.confirm).toBe('accept');
    // The panel writes the category under the seat's lens.
    expect(out.run.findings.reduce.followUps).toEqual(findings.map(f => expect.objectContaining({ ...f, category: `correctness/${f.category}` })));
    expect(fileItem).toHaveBeenCalledTimes(1);
    expect(fileItem.mock.calls[0][0].digest).toContain(findings[0].summary);
    expect(fileItem.mock.calls[0][0].digest).toContain(findings[1].summary);
  });

  it('a rejected landing call pools findings and requests attention', async () => {
    let argv;
    await loop(input => fileItemForPreventionViaLandingJob(input, { spawnJob: (card, o) => spawnPreventionLandingJob(card, { ...o,
      spawnDetached: args => { argv = args.slice(1); return { pid: 42 }; }, logPathFor: () => 'job.log', resolveSettingsEnv: () => null }) }));
    const publishNeedsYou = vi.fn(), appendLearning = vi.fn();
    const { code } = await runLandPreventionCardCli(argv, {
      land: async () => { throw new Error('token_x=madeupvalue'); }, publishNeedsYou, appendLearning, write: () => {}, writeErr: () => {},
    });
    expect(code).toBe(1);
    expect(appendLearning).toHaveBeenCalledTimes(1);
    expect(appendLearning.mock.calls[0][0].suggestion).toContain('the guard is inverted');
    expect(validateEntry(appendLearning.mock.calls[0][0]).errors).toEqual([]);
    expect(publishNeedsYou).toHaveBeenCalledTimes(1);
    expect(publishNeedsYou.mock.calls[0][0]).toMatchObject({ repo, pr: 1234, head, kind: 'follow-up-findings-unfiled' });
    expect(JSON.stringify([...appendLearning.mock.calls, ...publishNeedsYou.mock.calls])).not.toContain('madeupvalue');
  });

  it('a rejected landing call with the retract flags never calls retract', async () => {
    const retract = vi.fn();
    const { code } = await runLandPreventionCardCli(['--title=t', '--kind=story', '--size=2', '--digest=d', '--scope=we:a.ts', '--queue=true',
      '--session=job-1', `--retract-repo=${repo}`, '--retract-pr=1234', `--retract-head=${head}`],
    { land: async () => { throw new Error('the call failed'); }, retract, publishNeedsYou: vi.fn(), appendLearning: vi.fn(), write: () => {}, writeErr: () => {} });
    expect(code).toBe(1);
    expect(retract).not.toHaveBeenCalled();
  });

  it('asks for a person when neither the card nor the learnings pool can take the findings; the accept stays', async () => {
    const refuse = async () => ({ code: 1, lines: ['token_x=madeupvalue'] });
    const kept = await loop(refuse);
    expect(kept.publishNeedsYou).not.toHaveBeenCalled();
    const { out, seen, publishNeedsYou } = await loop(refuse, { appendLearning: () => { throw new Error('password = "made up value"'); } });
    expect(out.run.findings.confirm).toBe('accept');
    expect(seen.some(s => s.type === REVIEW_EFFECTS.LABEL)).toBe(true);
    expect(publishNeedsYou).toHaveBeenCalledTimes(1);
    expect(publishNeedsYou.mock.calls[0][0]).toMatchObject({ repo, pr: 1234, head, kind: 'follow-up-findings-unfiled' });
    expect(JSON.stringify(publishNeedsYou.mock.calls)).not.toMatch(/made up value|madeupvalue/);
  });

  it('a queued card whose landing job fails later asks for a person; a job that lands does not', async () => {
    let argv;
    const queue = input => fileItemForPreventionViaLandingJob(input, { spawnJob: (card, o) => spawnPreventionLandingJob(card, { ...o,
      spawnDetached: args => { argv = args.slice(1); return { pid: 42 }; }, logPathFor: () => 'job.log', resolveSettingsEnv: () => null }) });
    const { publishNeedsYou: fromReview } = await loop(queue);
    expect(fromReview).not.toHaveBeenCalled();
    const job = async result => {
      const publishNeedsYou = vi.fn();
      const appendLearning = vi.fn();
      await runLandPreventionCardCli(argv, { land: async () => result, publishNeedsYou, appendLearning, write: () => {}, writeErr: () => {} });
      return Object.assign(publishNeedsYou, { appendLearning });
    };
    expect(await job({ ok: true, step: 'done' })).not.toHaveBeenCalled();
    const failed = await job({ ok: false, step: 'acquire', reason: 'no lane free; token_x=madeupvalue' });
    expect(failed).toHaveBeenCalledTimes(1);
    expect(failed.mock.calls[0][0]).toMatchObject({ repo, pr: 1234, head, kind: 'follow-up-findings-unfiled' });
    expect(JSON.stringify(failed.mock.calls)).not.toContain('madeupvalue');
    expect(failed.appendLearning).toHaveBeenCalledTimes(1);
    const [entry] = failed.appendLearning.mock.calls[0];
    expect(entry.suggestion).toContain('the guard is inverted');
    expect(validateEntry(entry).errors).toEqual([]);
    expect(JSON.stringify(entry)).not.toContain('madeupvalue');
  });

  it('a job that dies reading its arguments still pools the findings and asks for a person', async () => {
    const publishNeedsYou = vi.fn(), appendLearning = vi.fn(), land = vi.fn();
    const { code } = await runLandPreventionCardCli(['--title=t', '--kind=story', '--size=2', '--digest=why\n\n1. the guard is inverted', '--scope=',
      '--queue=true', '--session=job-1', `--unfiled-repo=${repo}`, '--unfiled-pr=1234', `--unfiled-head=${head}`],
    { land, publishNeedsYou, appendLearning, write: () => {}, writeErr: () => {} });
    expect(code).toBe(1);
    expect(land).not.toHaveBeenCalled();
    expect(publishNeedsYou.mock.calls[0][0]).toMatchObject({ repo, pr: 1234, head, kind: 'follow-up-findings-unfiled' });
    expect(appendLearning.mock.calls[0][0].suggestion).toContain('the guard is inverted');
  });

  it('a follow-up that cites no file is not queued without a scope: it goes to the learnings pool', async () => {
    const fileItem = vi.fn(async () => ({ code: 0, lines: ['{}'] }));
    const { out, appendLearning } = await loop(fileItem, { first: { summary: 's', findings: [finding({ file: undefined, line: undefined })] } });
    expect(out.run.findings.confirm).toBe('accept');
    expect(fileItem).not.toHaveBeenCalled();
    expect(appendLearning).toHaveBeenCalledTimes(1);
    expect(out.lines.join('\n')).toContain('follow-up card NOT filed');
  });

  it('a scope of blanks counts as empty', async () => {
    blankScope.on = true;
    const fileItem = vi.fn(async () => ({ code: 0, lines: ['{}'] }));
    const { appendLearning } = await loop(fileItem);
    expect(fileItem).not.toHaveBeenCalled();
    expect(appendLearning).toHaveBeenCalledTimes(1);
  });

  it('a filing that ended well but cannot be read is not filed again on a resume', async () => {
    const store = createMemoryRunStore();
    const fileItem = vi.fn(async () => ({ code: 0, lines: ['not json'] }));
    await loop(fileItem, { store });
    await loop(fileItem, { store, resume: true });
    expect(fileItem).toHaveBeenCalledTimes(1);
  });

  it('the failure branch reads --name value, stays silent on a dry run, and passes no NaN and no empty list', async () => {
    const job = async argv => {
      const publishNeedsYou = vi.fn(), appendLearning = vi.fn(), printed = [];
      await runLandPreventionCardCli(argv, { land: vi.fn(), publishNeedsYou, appendLearning, write: () => {}, writeErr: l => printed.push(l) });
      return { publishNeedsYou, appendLearning, printed };
    };
    const spaced = await job(['--unfiled-repo', repo, '--unfiled-pr', '1234', '--digest', 'why\n\n1. the guard is inverted']);
    expect(spaced.publishNeedsYou.mock.calls[0][0]).toMatchObject({ repo, pr: 1234 });
    expect(spaced.appendLearning.mock.calls[0][0].suggestion).toContain('the guard is inverted');
    for (const dry of [['--dry-run'], ['--dry-run=true'], ['--dry-run', 'true']]) {
      const silent = await job([`--unfiled-repo=${repo}`, '--unfiled-pr=1234', ...dry]);
      expect(silent.publishNeedsYou, dry.join(' ')).not.toHaveBeenCalled();
      expect(silent.appendLearning, dry.join(' ')).not.toHaveBeenCalled();
    }
    for (const bad of ['abc', '-1', '1.5', '0', '']) {
      const odd = await job([`--unfiled-repo=${repo}`, `--unfiled-pr=${bad}`]);
      expect(odd.publishNeedsYou, bad).not.toHaveBeenCalled();
      expect(odd.appendLearning, bad).not.toHaveBeenCalled();
    }
    const [entry] = (await job([`--unfiled-repo=${repo}`, '--unfiled-pr=1234'])).appendLearning.mock.calls[0];
    expect(entry.suggestion).toContain("see the request's comment");
    expect(entry.summary).not.toContain('0 follow-up');
    expect(validateEntry(entry).errors).toEqual([]);
  });

  it('a hand-typed --unfiled-pr that is no pull request number is refused before anything runs', async () => {
    for (const bad of ['abc', '-1', '1.5', '0', '']) {
      const land = vi.fn(), errors = [];
      const { code } = await runLandPreventionCardCli(['--title=t', '--kind=story', '--size=2', '--digest=d', '--scope=we:a.ts', '--queue=true',
        '--session=job-1', `--unfiled-repo=${repo}`, `--unfiled-pr=${bad}`],
      { land, publishNeedsYou: vi.fn(), appendLearning: vi.fn(), write: () => {}, writeErr: l => errors.push(l) });
      expect(code, bad).toBe(1);
      expect(land, bad).not.toHaveBeenCalled();
      expect(errors.join(''), bad).toContain('--unfiled-pr must be a positive whole number');
    }
  });

  it('the failure branch prints the class of its own errors, never their text', async () => {
    const printed = [], boom = () => { throw new TypeError('token_x=madeupvalue'); };
    await runLandPreventionCardCli([`--unfiled-repo=${repo}`, '--unfiled-pr=1234'],
      { publishNeedsYou: boom, appendLearning: boom, write: () => {}, writeErr: l => printed.push(l) });
    expect(printed.filter(l => l.includes('TypeError'))).toHaveLength(2);
    expect(printed.join('')).not.toContain('madeupvalue');
  });

  it('a resume of a completed run does not queue the card again', async () => {
    const store = createMemoryRunStore();
    const fileItem = vi.fn(async () => ({ code: 0, lines: [JSON.stringify({ verdict: { num: null, rel: null }, queued: true, handle: 'pid:1' })] }));
    await loop(fileItem, { store });
    const { out } = await loop(fileItem, { store, resume: true });
    expect(out.run.findings.confirm).toBe('accept');
    expect(fileItem).toHaveBeenCalledTimes(1);
  });

  it('accepts, then files one card with the finding; the comment names the follow-ups', async () => {
    const cards = [];
    const { out, seen } = await loop(async input => { cards.push(input); return { code: 0, lines: ['{}'] }; });
    expect(out.run.findings.confirm).toBe('accept');
    expect(cards).toHaveLength(1);
    expect(cards[0].title).toContain('no-way-in');
    expect(cards[0].digest).toContain('the guard is inverted');
    expect(cards[0].digest).toContain(`${PLAIN}:4`);
    expect(JSON.stringify(seen)).toContain('Follow-ups, not blockers');
    expect(out.lines.join('\n')).toContain('1 finding(s) filed as a follow-up card');
  });

  const many = { summary: 'many small findings', findings: Array.from({ length: 30 }, (_, i) => finding({ impactIfUnfixed: 'cosmetic',
    summary: `layout issue number ${i} ${'x'.repeat(260)}`, line: i + 1 })) };
  const cardLines = text => (text.match(/^\d+\. /gm) ?? []).length;

  it('a set too large for one card is split over several, none cut, and a resume files none again', async () => {
    const store = createMemoryRunStore(), cards = [];
    const fileItem = vi.fn(async input => { cards.push(input); return { code: 0, lines: [JSON.stringify({ verdict: { rel: `backlog/x-${cards.length}.md` } })] }; });
    const { out } = await loop(fileItem, { store, first: many });
    const count = cards.length;
    expect(count).toBeGreaterThan(1);
    for (const card of cards) {
      expect(card.digest.length).toBeLessThanOrEqual(8000);
      expect(card.scope.length).toBeGreaterThan(0);
    }
    expect(cards.reduce((n, card) => n + cardLines(card.digest), 0)).toBe(out.run.findings.reduce.followUps.length);
    expect(out.lines.join('\n')).toContain(`filed as ${count} follow-up cards`);
    await loop(fileItem, { store, resume: true });
    expect(fileItem).toHaveBeenCalledTimes(count);
  });

  it('part 1 landed, the others queued: a resume after the receipts expire files only the queued parts again', async () => {
    const store = createMemoryRunStore(), filed = [], dead = new Set();
    // The first jobs are alive until the last resume finds them gone.
    const outbox = createMemoryOutbox({ alive: pid => !dead.has(pid) });
    const fileItem = vi.fn(async input => { filed.push(input.title); return { code: 0, lines: [JSON.stringify({ queued: true, handle: `pid:${4242 + dead.size}` })] }; });
    let landedSet = null;
    const findFiledRoundCards = (input, o) => {
      if (/part 1 of/.test(input.title)) landedSet ??= o.fingerprint;
      return o.fingerprint === landedSet ? { num: 7001, path: 'backlog/7001-part.md' } : null;
    };
    await loop(fileItem, { store, first: many, findFiledRoundCards, outbox });
    const queuedParts = [...filed];
    expect(queuedParts.length).toBeGreaterThan(0);
    await loop(fileItem, { store, resume: true, findFiledRoundCards, outbox });
    dead.add(4242);
    expect(filed).toEqual(queuedParts);
    await loop(fileItem, { store, resume: true, findFiledRoundCards, outbox, now: () => new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString() });
    expect(filed).toEqual([...queuedParts, ...queuedParts]);
    expect(filed.join()).not.toMatch(/part 1 of/);
  });

  const carded = async first => {
    const cards = [];
    const fileItem = vi.fn(async input => { cards.push(input); return { code: 0, lines: [JSON.stringify({ verdict: { rel: `backlog/x-${cards.length}.md` } })] }; });
    const { out } = await loop(fileItem, { first });
    return { cards, out };
  };

  it('a part whose findings cite no file borrows a cited place, and none is lost', async () => {
    const uncited = Array.from({ length: 30 }, (_, i) => finding({ impactIfUnfixed: 'cosmetic', summary: `uncited issue ${i} ${'x'.repeat(260)}`,
      file: undefined, line: undefined }));
    const { cards, out } = await carded({ summary: 's', findings: [finding({ impactIfUnfixed: 'cosmetic' }), ...uncited] });
    expect(cards.length).toBeGreaterThan(1);
    expect(cards.at(-1).digest).not.toContain(`${PLAIN}:4`);
    for (const card of cards) expect(card.scope).toBe(`we:${PLAIN}`);
    expect(cards.reduce((n, card) => n + cardLines(card.digest), 0)).toBe(out.run.findings.reduce.followUps.length);
  });

  it('a set whose scope is too long for one card is split, and the parts together hold every file', async () => {
    const paths = Array.from({ length: 16 }, (_, i) => `blocks/${'d'.repeat(150)}/file-${i}.ts`);
    const { cards } = await carded({ summary: 's', findings: paths.map((file, i) => finding({ impactIfUnfixed: 'cosmetic', summary: `issue ${i}`, file })) });
    expect(cards.length).toBeGreaterThan(1);
    for (const card of cards) expect(card.scope.length).toBeLessThanOrEqual(2000);
    expect(cards.flatMap(card => card.scope.split(',')).sort()).toEqual(paths.map(path => `we:${path}`).sort());
  });

  // The rule: a card's scope names only the reviewed repository; another repository's place stays on its line as text.
  it('a finding citing another repository adds nothing to the scope', async () => {
    const { cards } = await carded({ summary: 's', findings: [finding({ impactIfUnfixed: 'cosmetic', summary: 'local one' }),
      finding({ impactIfUnfixed: 'cosmetic', summary: 'foreign one', file: 'plateau:src/view.ts' })] });
    expect(cards).toHaveLength(1);
    expect(cards[0].scope).toBe(`we:${PLAIN}`);
    expect(cards[0].digest).toContain('`plateau:src/view.ts:4`');
  });

  it('when one part cannot be filed, only its findings go to the pool and the filed part is not filed again', async () => {
    const store = createMemoryRunStore(), cards = [];
    let calls = 0;
    const fileItem = vi.fn(async input => {
      calls += 1;
      if (calls === 2) return { code: 1, lines: ['lane pool exhausted'] };
      cards.push(input);
      return { code: 0, lines: [JSON.stringify({ verdict: { rel: `backlog/x-${calls}.md` } })] };
    });
    const { appendLearning } = await loop(fileItem, { store, first: many });
    const parts = calls;
    expect(appendLearning).toHaveBeenCalledTimes(1);
    expect(appendLearning.mock.calls[0][0].summary).not.toContain('with 30 follow-up');
    await loop(fileItem, { store, first: many, resume: true });
    // Only the part that failed is started again.
    expect(fileItem).toHaveBeenCalledTimes(parts + 1);
    expect(cards.reduce((n, card) => n + cardLines(card.digest), 0)).toBeGreaterThanOrEqual(30);
  });

  it.each([
    ['web-everything/web-everything', 'we:'],
    ['frontier-ui/frontierui', 'fui:'],
    ['plateauapp/plateau-app', 'plateau:'],
  ])('a card for %s names its places with %s, and a right prefix already there stays', (reviewed, locus) => {
    const cards = [finding({ file: 'src/a.ts', line: 3, summary: 'see src/a.ts and src/other.ts' }), finding({ file: `${locus}src/b.ts`, line: 5 })];
    const input = buildRoundCardsFilingInput({ repo: reviewed, pr: 7, head, decision: { rule: ROUND_CARD_RULES.NO_WAY_IN, cards } });
    expect(input.scope).toBe(`${locus}src/a.ts,${locus}src/b.ts`);
    expect(input.digest).toContain(`\`${locus}src/a.ts:3\``);
    expect(input.digest).toContain(`\`${locus}src/b.ts:5\``);
    expect(input.digest).toContain(`see ${locus}src/a.ts and ${locus}src/other.ts`);
    for (const other of ['we:', 'fui:', 'plateau:'].filter(p => p !== locus)) expect(input.digest).not.toContain(`${other}src/`);
  });

  it('two kinds of finding at one place are two; a reworded finding is still one', () => {
    const print = (...cards) => roundCardsFindingsFingerprint(cards);
    const style = finding({ category: 'correctness/style' });
    expect(print({ ...style, category: 'correctness/speed' })).not.toBe(print(style));
    expect(print({ ...style, summary: 'worded another way' })).toBe(print(style));
    expect(print({ ...style, category: 'correctness/Style' })).toBe(print(style));
  });

  it('a finding that was only put off goes on the follow-up card too, once', () => {
    const readPr = args => ({ ...reader()(args), latestFix: { priorHead: 'b'.repeat(40), head, files: {} } });
    const declaration = reviewPrOperation({ readPr, codexAdvisory: true, minNonClaudeSeats: 0 });
    const read = shapeReadFinding(readPr({ pr: 7, repo }), { pr: 7, repo });
    const later = finding({ summary: 'the label wraps', line: 8, disposition: 'nit', impactIfUnfixed: 'cosmetic' });
    const v = declaration.steps.find(s => s.name === 'reduce').step.fn({ input: { lens: 'correctness' },
      findings: { read, judge: CLEAN, judgeSecurity: CLEAN, judgeAdvisory: { summary: 's', findings: [later, later] } } });
    expect(v.deferredAdvisory.length).toBeGreaterThan(0);
    expect(v.verdict).toBe('accept');
    expect(v.followUps.map(f => f.summary)).toEqual(['the label wraps']);
  });

  it('names an owed guard on the card', async () => {
    const input = buildRoundCardsFilingInput({ repo, pr: 7, head, decision: { rule: ROUND_CARD_RULES.NO_WAY_IN, cards: [finding({ prevention: 'a test for the branch' })] } });
    expect(input.digest).toContain('Guard owed: a test for the branch');
  });

  it.each([
    ['web-everything/web-everything', 'webeverything:'],
    ['frontier-ui/frontierui', 'frontierui:'],
    ['plateauapp/plateau-app', 'plateau-app:'],
  ])('a long repository prefix on a file at the root of %s is kept as it is, never prefixed again', (reviewed, long) => {
    const input = buildRoundCardsFilingInput({ repo: reviewed, pr: 7, head, decision: { rule: ROUND_CARD_RULES.NO_WAY_IN,
      cards: [finding({ file: `${long}package.json`, line: 3, summary: `the name in ${long}package.json is wrong` })] } });
    expect(input.digest).toContain(`\`${long}package.json:3\``);
    expect(input.digest).toContain(`the name in ${long}package.json is wrong`);
    expect(input.digest).not.toMatch(new RegExp(`${long}(?:we|fui|plateau):`));
  });

  it('two later-round findings at one place with the same words but different kinds both reach the filing', () => {
    const readPr = args => ({ ...reader()(args), latestFix: { priorHead: 'b'.repeat(40), head, files: {} } });
    const declaration = reviewPrOperation({ readPr, codexAdvisory: true, minNonClaudeSeats: 0 });
    const read = shapeReadFinding(readPr({ pr: 7, repo }), { pr: 7, repo });
    const later = category => finding({ summary: 'the label wraps', line: 8, disposition: 'nit', impactIfUnfixed: 'cosmetic', category });
    const v = declaration.steps.find(s => s.name === 'reduce').step.fn({ input: { lens: 'correctness' },
      findings: { read, judge: CLEAN, judgeSecurity: CLEAN, judgeAdvisory: { summary: 's', findings: [later('style'), later('layout'), later('style')] } } });
    expect(v.verdict).toBe('accept');
    expect(v.followUps.map(f => f.category.split('/').at(-1))).toEqual(['style', 'layout']);
  });

  it('a card as built reads back its own ids and no others', () => {
    const text = '(finding ids `dead.0,beef.1`)';
    const cards = [finding({ summary: text, category: text, verdict: text, impactIfUnfixed: text, prevention: text })];
    const build = keys => `# a card\n\n${buildRoundCardsFilingInput({ repo, pr: 7, head, keys, decision: { rule: ROUND_CARD_RULES.NO_WAY_IN, cards } }).digest}`;
    expect(build()).toContain('dead.0');
    expect(roundCardsHeldKeys(build())).toEqual([]);
    const real = roundCardsFindingKeys(cards);
    expect(roundCardsHeldKeys(build(real))).toEqual(real);
  });

  it('two later-round findings that differ only in the guard still owed both reach the filing', () => {
    const readPr = args => ({ ...reader()(args), latestFix: { priorHead: 'b'.repeat(40), head, files: {} } });
    const declaration = reviewPrOperation({ readPr, codexAdvisory: true, minNonClaudeSeats: 0 });
    const read = shapeReadFinding(readPr({ pr: 7, repo }), { pr: 7, repo });
    const later = prevention => finding({ summary: 'the label wraps', line: 8, disposition: 'nit', impactIfUnfixed: 'cosmetic', prevention });
    const v = declaration.steps.find(s => s.name === 'reduce').step.fn({ input: { lens: 'correctness' },
      findings: { read, judge: CLEAN, judgeSecurity: CLEAN, judgeAdvisory: { summary: 's', findings: [later('a wrap test'), later('a width check'), later('a wrap test')] } } });
    expect(v.followUps.map(f => f.prevention)).toEqual(['a wrap test', 'a width check']);
  });

  const lots = { summary: 'many small findings', findings: Array.from({ length: 100 }, (_, i) => finding({ impactIfUnfixed: 'cosmetic',
    summary: `layout issue number ${i} ${'x'.repeat(260)}`, line: i + 1 })) };

  it('one start files a bounded number of cards; the rest stays owed and the next start files it', async () => {
    const store = createMemoryRunStore(), outbox = createMemoryOutbox(), cards = [];
    const fileItem = vi.fn(async input => { cards.push(input); return { code: 0, lines: [JSON.stringify({ verdict: { rel: `backlog/x-${cards.length}.md` } })] }; });
    const { out, appendLearning } = await loop(fileItem, { store, outbox, first: lots });
    expect(cards).toHaveLength(3);
    const owed = outbox.list().records.length;
    expect(owed).toBeGreaterThan(0);
    expect(out.lines.join('\n')).toContain(`${owed} of ${3 + owed} follow-up cards are still owed`);
    expect(appendLearning).not.toHaveBeenCalled();
    expect(store.read(out.run.id).input.roundCardsFiling).toBeUndefined();
    for (let i = 0; i < 3 && outbox.list().records.length; i += 1) await loop(fileItem, { store, outbox, resume: true });
    expect(outbox.list().records).toEqual([]);
    expect(cards).toHaveLength(3 + owed);
    expect(cards.reduce((n, card) => n + (card.digest.match(/^\d+\. /gm) ?? []).length, 0)).toBe(100);
  });

  it('recovery of owed cards and the present review share one budget of three per start', async () => {
    const store = createMemoryRunStore(), outbox = createMemoryOutbox();
    const fileItem = vi.fn(async () => ({ code: 0, lines: [JSON.stringify({ verdict: { rel: `backlog/x-${fileItem.mock.calls.length}.md` } })] }));
    const more = { ...lots, findings: [...lots.findings, ...lots.findings.map((f, i) => ({ ...f, summary: `second ${f.summary}`, line: 200 + i }))] };
    await loop(fileItem, { store, outbox, first: more });
    expect(outbox.list().records.length).toBeGreaterThan(3);
    fileItem.mockClear();
    await loop(fileItem, { store, outbox, resume: true });
    expect(fileItem).toHaveBeenCalledTimes(3);
  });

  it('one start reads each earlier run and the backlog once, not once per card', async () => {
    const memory = createMemoryRunStore(), seen = [];
    const old = { id: 'review-pr-old', op: 'review-pr', input: { repo, pr: 9999 } };
    let reads = 0;
    const store = { ...memory, list: () => [old.id, ...memory.list()], write: run => memory.write(run),
      read: id => { if (id !== old.id) return memory.read(id); reads += 1; return old; } };
    await loop(async () => ({ code: 0, lines: ['{}'] }), { store, first: lots, findFiledRoundCards: (_input, o) => { seen.push(o.cards); return null; } });
    expect(reads).toBe(1);
    expect(new Set(seen).size).toBe(1);
    expect(seen[0]()).toBe(seen[0]());
  });

  it('the follow-up route says which findings count as filed by their key alone', async () => {
    const other = finding({ summary: 'the second thing', line: 9, impactIfUnfixed: 'cosmetic' });
    const identities = roundCardsFindingKeys([finding({ category: 'correctness/style' })]);
    const fileItem = vi.fn(async () => ({ code: 0, lines: ['{}'] }));
    const { out } = await loop(fileItem, { first: { summary: 's', findings: [finding(), other] },
      findHeldRoundFindings: () => [{ num: '7001', path: 'backlog/7001-card.md', queued: false, identities }] });
    expect(fileItem).toHaveBeenCalledTimes(1);
    expect(out.lines.join('\n')).toContain(roundCardsByKeyLine(1));
  });

  it('a finding too large for any card goes the unfiled way with no receipt; the rest is filed', async () => {
    const store = createMemoryRunStore(), cards = [];
    const huge = finding({ summary: 'the huge one', file: `blocks/${'d'.repeat(2100)}/f.ts`, impactIfUnfixed: 'cosmetic' });
    const small = finding({ summary: 'the small one', impactIfUnfixed: 'cosmetic' });
    const fileItem = vi.fn(async input => { cards.push(input); return { code: 0, lines: [JSON.stringify({ verdict: { rel: 'backlog/x-1.md' } })] }; });
    const { out, appendLearning } = await loop(fileItem, { store, first: { summary: 's', findings: [huge, small] } });
    for (const card of cards) expect(card.scope.length).toBeLessThanOrEqual(2000);
    expect(cards).toHaveLength(1);
    expect(cards[0].digest).toContain('the small one');
    expect(out.lines.join('\n')).toContain('follow-up card NOT filed (a follow-up finding is too large for a card)');
    expect(appendLearning).toHaveBeenCalledTimes(1);
    // The pool entry is cut to its own length, so the long path is what shows which finding it took.
    expect(appendLearning.mock.calls[0][0].suggestion).toContain(`blocks/${'d'.repeat(100)}`);
    expect(appendLearning.mock.calls[0][0].suggestion).not.toContain('the small one');
    const saved = store.read(out.run.id).input;
    expect(saved.roundCardsFiling).toBeUndefined();
    expect(outboxBeside(store).kept(out.run.id).flatMap(r => r.identities))
      .toEqual(roundCardsFindingKeys([{ ...small, category: 'correctness/style' }]));
  });

  const FAILED_FILINGS = [
    ['refused', async () => ({ code: 1, lines: ['password = "made up value"', 'token_x=madeupvalue\nsecond line', 'key sk-made'] })],
    ['thrown', async () => { throw new Error('password = "made up value" token_x=madeupvalue'); }],
  ];

  it.each(FAILED_FILINGS)('a %s filing is a field of the one --json document and goes to the learnings pool', async (_name, fileItem) => {
    const { out, appendLearning } = await loop(fileItem, { json: true });
    expect(out.code).toBe(0);
    const text = out.lines.join('\n');
    expect(JSON.parse(text).followUpFilingError).toMatch(/^filing-(refused|failed):/);
    expect(appendLearning).toHaveBeenCalledTimes(1);
    const [entry] = appendLearning.mock.calls[0];
    expect(entry.suggestion).toContain('the guard is inverted');
    expect(validateEntry(entry).errors).toEqual([]);
    expect(`${text}${JSON.stringify(entry)}`).not.toMatch(/made up value|madeupvalue/);
  });

  it.each(FAILED_FILINGS)('a %s filing does not hold the merge and prints no value', async (_name, fileItem) => {
    const { out, seen } = await loop(fileItem);
    expect(out.run.findings.confirm).toBe('accept');
    expect(seen.some(s => s.type === REVIEW_EFFECTS.LABEL)).toBe(true);
    const text = out.lines.join('\n');
    expect(text).toContain('follow-up card NOT filed');
    expect(text).not.toMatch(/made up value|madeupvalue/);
  });
});

describe('red-team gate: a confirmed break on a change with no way in', () => {
  it('is sent back as always', async () => {
    const findings = [{ summary: 's', category: 'edge-case', impactIfUnfixed: 'broken', file: PLAIN, line: 3, confirmedByRecheck: true, recheckReason: 'real' }];
    const comments = [{ author: { login: 'web-everything', ...gqlAccount('web-everything') }, createdAt: '2026-12-26T02:04:41Z',
      body: renderRedTeamComment({ pr: 4722, rev: head, provider: 'codex', model: 'm', findings, recheckStatus: 'ok', foldedVerdict: 'changes' }) }];
    const calls = [];
    const io = { publishNeedsYou: () => {}, readPr: () => ({ headRefOid: head, labels: [{ name: 'review:accepted' }], comments }),
      readHead: () => head, readSetting: () => ({ value: CONFIRMED_BREAKS_DEFAULTS }), readRound: () => 1, dequeueSentBack: () => ({}),
      sendBack: () => { calls.push('sendBack'); return { ok: true }; }, appendSendBackEvent: async () => {},
      fileCard: () => ({ ok: true, session: 'x' }), postComment: ({ body }) => comments.push({ author: { login: 'web-everything', ...gqlAccount('web-everything') }, body }), log: () => {} };
    await applyRedTeamGate({ repo, pr: 4722 }, io);
    expect(calls).toContain('sendBack');
  });
});
