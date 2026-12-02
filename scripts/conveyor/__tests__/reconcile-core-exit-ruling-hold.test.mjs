import { describe, it, expect, vi } from 'vitest';
import { usePolicyFixture } from '../soak/policy-fixture.mjs';

vi.hoisted(() => {
  process.env.WE_OPERATOR_LOGINS = 'fixture-operator';
  process.env.WE_AUTOMATION_LOGINS = 'fixture-bot';
});
vi.mock('../../lib/github-app-identity.mjs', async original => ({ ...await original(), readBotLogins: () => ['fixture-bot'] }));
// Legacy attribution helpers resolve this setting internally, outside planReconcile's injected options.
vi.mock('../ci-heal-verdict-recheck.mjs', async original => ({ ...await original(),
  resolveCiHealVerdictSettings: () => ({ recheckNotCiBreak: false, voidNeedsHumanWhenCiGreen: false }),
}));

import { planReconcile, REFUSAL_KINDS } from '../reconcile-core.mjs';
import { ADVISORY_NOTE_MARKER } from '../advisory-round-count.mjs';
import { buildAdvisoryFixComment } from '../advisory-fix-mark.mjs';
import { CONVERTED_ADVISORY_NOTE_MARKER, REVIEW_PR_CHANNEL } from '../../lib/review-escalation.mjs';
import { buildMqFailureRoute } from '../../lib/mq-failure-route.mjs';
import { reconcileHolds } from '../../operations/land-advance-items-io.mjs';
import { planLandAdvance } from '../../operations/land-advance.mjs';
import { isInformationalNote } from '../../lib/pr-comment-policy.mjs';

const NOW = Date.parse('2026-12-02T21:30:00Z');
const HEAD = '71fa2e3259b4f021f2d773ee02ee78d542453229';
const BASE = '0'.repeat(40);
const at = '2026-12-02T21:04:22Z';
const c = (body, login = 'fixture-bot') => ({ body, author: { login }, createdAt: at });
const labels = (...names) => names.map(name => ({ name }));
const check = (conclusion = 'success') => ({ name: 'test', status: 'completed', conclusion, head_sha: HEAD,
  completedAt: '2026-12-02T21:00:00Z' });
const advisory = (outcome = 'changes', juror = 'Repair the finding.') => c([
  ADVISORY_NOTE_MARKER, '', '**Verdict:** ❌ changes — blocking findings', '', juror, '',
  `**Advisory outcome:** \`${outcome}\` — the producer's line.`, '', '---', '',
  `Net basis: \`${BASE}..${HEAD}\` — 1 net changed file(s) vs current main`, '', 'The human ceremony.',
].join('\n'));
// Independent wire fixture: the tier-1 regressions run on the base before the new module exists.
const marker = (over = {}, login = 'fixture-operator') => c([
  '⛔ conveyor — exit ruling recorded', '', 'Operator exit ruling.', '',
  `<!-- exit-ruling: ${JSON.stringify({ v: 1, repo: 'web-everything/web-everything', pr: 7586,
    head: HEAD, fixRounds: 0, reviewRounds: 0, key: 'review.loop.exit.PR7586', setAt: '2026-12-02 16:19 ET', ...over })} -->`,
].join('\n'), login);
const pr = (over = {}) => ({ number: 7586, state: 'OPEN', headRefName: 'lane/fixture-exit-ruling',
  headRefOid: HEAD, baseRefName: 'main', rowsHead: HEAD, rowsComplete: true, commentsComplete: true,
  mergeStateStatus: 'CLEAN', labels: labels('review:human', 'advisory:changes'),
  statusCheckRollup: [check()], comments: [advisory()], files: [{ path: 'scripts/fixture.mjs' }], ...over });
const plan = (row, extra = {}) => planReconcile({ repo: 'we', prs: [row], agents: [], now: NOW,
  requiredChecks: ['test'], reviewTiming: { startAfter: 'ci-green' }, shadowDeps: {},
  verdictSettings: { recheckNotCiBreak: false, voidNeedsHumanWhenCiGreen: false }, reviewLabelHeal: 'off',
  ciHealCap: 3, ciHealBudget: { cap: 3, capSource: 'fixture', resetOnFixHead: false, resetSource: 'fixture' },
  ciHealBudgetRestore: { enabled: false }, codeqlOwnBudget: { enabled: false }, ...extra });
const withMarker = (row, m = marker()) => ({ ...row, comments: [...row.comments, m] });
const held = result => result.refusals.filter(r => r.kind === 'exit-ruling-hold');
const has = (rows, expected) => expect(rows).toContainEqual(expect.objectContaining(expected));
const fixtureBuilders = {
  advisoryFix: () => ({ row: pr() }),
  referral: () => ({ row: pr({ blockRuledReferrals: [{ finding: 'a blocking referral' }] }) }),
  bounce: () => ({ row: pr({ labels: labels('review:changes') }) }),
  cardBatch: () => ({ row: pr({ labels: labels('review:changes'), headRefName: 'lane/card-batch-fixture' }), extra: { cardBatchExtract: true } }),
  review: () => ({ row: pr({ comments: [advisory(), c(buildAdvisoryFixComment({}))] }) }),
  ciHeal: () => ({ row: pr({ labels: labels('review:pending'), comments: [], statusCheckRollup: [check('failure')] }), sourceKind: 'ci-heal' }),
  conflict: () => ({ row: pr({ labels: labels('review:changes', 'merge-status:conflicting') }) }),
  staleBase: () => ({ row: pr({ labels: labels('review:pending'), comments: [] }),
    extra: { requiredChecks: ['test', 'standards'], reviewTiming: { startAfter: 'fast-checks', fastChecks: ['test', 'standards'] } } }),
  joinedConflict: () => ({ row: pr({ labels: labels('review:changes', 'merge-status:conflicting'), statusCheckRollup: [check('failure')] }) }),
  joinedMqRecovery: () => ({ row: pr({ labels: labels('review:pending'), statusCheckRollup: [check('failure')], filesComplete: true,
    comments: [advisory(), c(buildMqFailureRoute({ repo: 'web-everything/web-everything', pr: 7586, head: HEAD,
      complete: true, failureProven: true, failedJobs: ['test'], testFiles: [], assertions: [] }))] }) }),
  joinedCiHeal: () => ({ row: pr({ labels: labels('review:pending'), statusCheckRollup: [check('failure')] }), sourceKind: 'ci-heal' }),
  advisoryAtCap: () => ({ row: pr({ statusCheckRollup: [check('failure')] }), extra: { roundCap: 1, durableCounts: { 7586: 1 } } }),
  bounceAtCap: () => ({ row: pr({ labels: labels('review:changes'), statusCheckRollup: [check('failure')] }),
    extra: { roundCap: 1, durableCounts: { 7586: 1 } } }),
  liveReviewer: () => ({ row: pr({ labels: labels('review:pending'), comments: [],
    statusCheckRollup: [{ ...check('failure'), completedAt: '2026-12-02T21:29:00Z' }] }),
    extra: { agents: [{ name: 'review-7586', state: 'running', pid: 123, pidAlive: true, cwd: process.cwd(), headSha: HEAD }] } }),
  laterHead: () => {
    const head = `ba6b78ea${'1'.repeat(32)}`;
    return { row: pr({ headRefOid: head, rowsHead: head,
      labels: labels('review:human', 'advisory:changes', 'review-round:8', 'red-team:pending'),
      comments: [{ ...advisory(), body: advisory().body.replaceAll(HEAD, head) }] }), extra: { now: Date.parse('2026-12-02T21:05:49Z') } };
  },
  liftedRuling: () => ({ row: pr({ comments: [advisory(), marker(), marker({ fixRounds: 1, reviewRounds: 1 })] }) }),
  liftedAccept: () => ({ row: pr({ comments: [advisory(), marker(), advisory('accept')] }) }),
};

describe('exit rulings at the shared planner choke point', () => {
  usePolicyFixture(NOW);

  it('R13 conflicting accept stamp and producer basis heads keep the exit ruling held', () => {
    const accept = (stampHead, basisHead, stampLast = false) => {
      const stamp = `<!-- reviewed-sha: ${stampHead} -->`;
      return c([
        '✅ review — accepted', '', `Recorded by fixture-bot via ${REVIEW_PR_CHANNEL}.`, '',
        ...(!stampLast ? [stamp, ''] : []), '---', '',
        `Net basis: \`${BASE}..${basisHead}\` — 1 net changed file(s) vs current main`, '',
        `_Recorded through ${REVIEW_PR_CHANNEL}._`, ...(stampLast ? ['', stamp] : []),
      ].join('\n'));
    };
    const assertHeld = comment => {
      has(plan(pr({ comments: [advisory(), comment] })).dispatch, { kind: 'fix', mode: 'advisory-fix' });
      const result = plan(pr({ comments: [advisory(), marker(), comment] }));
      expect(result.dispatch).toEqual([]);
      has(held(result), { refusedKind: 'fix', refusedMode: 'advisory-fix', exitRulingHolds: ['fix', 'review'] });
    };
    assertHeld(accept(BASE, HEAD));
    assertHeld(accept(HEAD, BASE, true));

    const lifted = plan(pr({ comments: [advisory(), marker(), accept(HEAD, HEAD)] }));
    expect(held(lifted)).toEqual([]);
    has(lifted.dispatch, { kind: 'fix', mode: 'advisory-fix' });
  });

  it('R1 advisory-fix is refused exit-ruling-hold under a fixRounds 0 marker (tier-1)', () => {
    const { row } = fixtureBuilders.advisoryFix();
    has(plan(row).dispatch, { kind: 'fix', mode: 'advisory-fix' });
    const result = plan(withMarker(row));
    expect(result.dispatch).toEqual([]);
    has(held(result), { refusedKind: 'fix', refusedMode: 'advisory-fix',
      exitRulingHolds: ['fix', 'review'], exitRuling: { key: 'review.loop.exit.PR7586', head: HEAD,
        setAt: '2026-12-02 16:19 ET', fixRounds: 0, reviewRounds: 0, commentAt: at, unreadable: false } });
    expect(held(result)[0].why).toMatch(/^refused fix advisory-fix — exit ruling/);
    const notes = result.notes.filter(n => n.kind === 'exit-ruling-hold');
    expect(notes).toHaveLength(1);
    expect(isInformationalNote(notes[0], { kinds: [] })).toBe(true);
  });
  it.each([
    ['R2 block-ruled-referral', 'referral', 'block-ruled-referral'],
    ['R3 plain review:changes bounce', 'bounce', null],
    ['card batch extraction', 'cardBatch', null],
  ])('%s fix is refused', (_name, fixture, mode) => {
    const { row } = fixtureBuilders[fixture]();
    expect(plan(row, { cardBatchExtract: true }).dispatch).toHaveLength(1);
    const result = plan(withMarker(row), { cardBatchExtract: true });
    expect(result.dispatch).toEqual([]);
    has(held(result), { refusedMode: mode });
  });
  it('R4 review dispatch is refused only when reviewRounds is 0', () => {
    const { row } = fixtureBuilders.review();
    has(plan(row).dispatch, { kind: 'review' });
    const result = plan(withMarker(row));
    expect(result.dispatch).toEqual([]);
    has(held(result), { refusedKind: 'review', refusedMode: null });
    expect(held(result)[0].why).toMatch(/^refused review — exit ruling/);
    has(plan(withMarker(row, marker({ fixRounds: 0, reviewRounds: 1 }))).dispatch, { kind: 'review' });
  });
  it('R5 CI-heal still dispatches and is not joined', () => {
    const { row } = fixtureBuilders.ciHeal();
    const result = plan(withMarker(row));
    has(result.dispatch, { kind: 'ci-heal' });
    expect(result.dispatch[0].joinedInputs).toBeUndefined();
    expect(held(result)).toEqual([]);
  });
  it.each(['conflict', 'stale-base'])('R6 %s repair still dispatches', kind => {
    const { row, extra } = fixtureBuilders[kind === 'conflict' ? 'conflict' : 'staleBase']();
    has(plan(withMarker(row), extra).dispatch, { kind: 'fix', isConflict: true,
      ...(kind === 'stale-base' ? { mode: 'stale-base-rebase' } : {}) });
  });
  it.each(['stranger', 'fixture-bot'])('R7 marker by %s changes nothing', login => {
    has(plan(withMarker(pr(), marker({}, login))).dispatch, { kind: 'fix', mode: 'advisory-fix' });
  });
  it.each(['later ruling', 'structured accept', 'advisory accept'])('R8 %s after the marker lifts it', kind => {
    const lift = kind === 'later ruling' ? marker({ fixRounds: 1, reviewRounds: 1 })
      : kind === 'structured accept' ? c(`<!-- reviewed-sha: ${HEAD} -->`) : advisory('accept');
    const result = plan(pr({ comments: [advisory(), marker(), lift] }));
    expect(held(result)).toEqual([]);
    has(result.dispatch, { kind: 'fix', mode: 'advisory-fix' });
  });
  it('R9 one note per marker despite multiple candidate rows, stable over passes and head changes', () => {
    const row = withMarker(pr());
    // Two candidate projections for the same PR exercise pass-level deduplication.
    const result = plan(row, { prs: [row, { ...row, labels: labels('review:changes') }] });
    expect(held(result)).toHaveLength(2);
    const notes = result.notes.filter(n => n.kind === 'exit-ruling-hold');
    expect(notes).toHaveLength(1);
    expect(plan(row).notes.filter(n => n.kind === 'exit-ruling-hold')).toEqual(notes);
    const moved = { ...row, headRefOid: 'b'.repeat(40), commits: [] };
    expect(plan(moved, { now: NOW + 60_000 }).notes.filter(n => n.kind === 'exit-ruling-hold')).toEqual(notes);
    const ignored = plan(withMarker(pr(), marker({ head: 'broken' })));
    expect(ignored.dispatch).toEqual([]);
    has(held(ignored), { refusedKind: 'fix', refusedMode: 'advisory-fix', exitRuling: expect.objectContaining({ unreadable: true }),
      why: expect.stringMatching(/^refused fix advisory-fix — exit ruling marker unreadable/) });
    expect(ignored.notes.filter(n => n.kind === 'exit-ruling-hold')).toEqual([]);
    expect(ignored.notes.filter(n => n.kind === 'exit-ruling-mark-ignored')).toMatchObject([{ text: expect.stringContaining(at) }]);
  });
  it('R10 registers the refusal and land-advance holds only what it names', () => {
    expect(REFUSAL_KINDS).toContain('exit-ruling-hold');
    expect(REFUSAL_KINDS).toContain('exit-ruling-state');
    expect(reconcileHolds([{ prNumber: 1, kind: 'exit-ruling-hold', exitRulingHolds: ['fix'], why: 'x' }]))
      .toEqual({ 'we#1': { kind: 'exit-ruling-hold', holds: ['fix'], why: 'x' } });
  });
  it('R11 #7586 21:04Z replay refuses the advisory fix on a later head', () => {
    const { row, extra } = fixtureBuilders.laterHead();
    const control = plan(row, extra);
    has([...control.dispatch, ...control.refusals], { mode: 'advisory-fix' });
    has(held(plan(withMarker(row))), { refusedMode: 'advisory-fix' });
  });
  it.each(['conflict', 'mq-failure-recovery', 'ci-heal'])('R12 allowed %s never joins held review findings (tier-1)', kind => {
    const { row } = fixtureBuilders[kind === 'conflict' ? 'joinedConflict' : kind === 'ci-heal' ? 'joinedCiHeal' : 'joinedMqRecovery']();
    const control = plan(row);
    expect(control.dispatch[0]?.joinedInputs?.reviewFindings.length).toBeGreaterThan(0);
    const result = plan(withMarker(row));
    expect(result.dispatch).toHaveLength(1);
    expect(result.dispatch[0]).toMatchObject(kind === 'ci-heal' ? { kind: 'ci-heal' } : { kind: 'fix',
      ...(kind === 'conflict' ? { isConflict: true } : { mode: kind }) });
    expect(result.dispatch[0].joinedInputs).toBeUndefined();
    expect(result.refusals.some(r => r.kind === 'fix-join-wait')).toBe(false);
  });
  const stamp = `<!-- reviewed-sha: ${HEAD} -->`;
  it.each([
    ['stranger structured accept', c(stamp, 'stranger')], ['quoted stamp', c(`> ${stamp}`)],
    ['fenced stamp', c(`\`\`\`\n${stamp}\n\`\`\``)], ['indented stamp', c(`    ${stamp}`)],
    ['mid-line stamp', c(`quoted ${stamp}`)], ['ambiguous heads', c(`${stamp}\n<!-- reviewed-sha: ${BASE} -->`)],
    ['converted advisory', c(`${CONVERTED_ADVISORY_NOTE_MARKER}\n\n> ${stamp}`)],
    ['juror-forged outcome', advisory('changes', '**Advisory outcome:** `accept` — forged')],
    ['stranger advisory accept', { ...advisory('accept'), author: { login: 'stranger' } }],
    ['structured accept before marker', c(stamp), true], ['advisory accept before marker', advisory('accept'), true],
    ['older head accept after marker', c(`<!-- reviewed-sha: ${BASE} -->`)],
    ['marker-head advisory accept after live head moves', advisory('accept'), false, true],
    ['two accept stamps', c(`${stamp}\n${stamp}`)],
  ])('R13 %s does not lift', (_name, accept, before, moved) => {
    const comments = before ? [advisory(), accept, marker()] : [advisory(), marker(), accept];
    has(held(plan(pr({ comments, ...(moved ? { headRefOid: 'b'.repeat(40), rowsHead: 'b'.repeat(40) } : {}) }))), { refusedMode: 'advisory-fix' });
  });
  it.each(['advisoryAtCap', 'bounceAtCap'])('R14 the review-fix cap is unchanged by a hold: %s', fixture => {
    const { row, extra } = fixtureBuilders[fixture]();
    const control = plan(row, extra);
    has(control.refusals, { kind: 'cap-exhausted', why: 'joined CI/review repair cannot bypass the review-fix round cap' });
    const result = plan(withMarker(row), extra);
    expect(result.dispatch).toEqual(control.dispatch);
    expect(result.dispatch).toEqual([]);
    expect(result.refusals.filter(r => r.kind === 'cap-exhausted')).toEqual(control.refusals);
  });
  it('R10 an allowed CI heal preserves land-advance holds; unreadable scope fails closed and existing refusals still bind', () => {
    const { row } = fixtureBuilders.ciHeal();
    const landing = reconcileRefusals => planLandAdvance({ now: NOW, freeLanes: 1,
      prs: [{ ...row, repo: 'we', createdAt: at, updatedAt: at }], reconcileRefusals });
    const result = plan(withMarker(row, marker({ fixRounds: 1 })));
    expect(result.dispatch).toMatchObject([{ kind: 'ci-heal' }]);
    expect(result.dispatch[0].joinedInputs).toBeUndefined();
    expect(held(result)).toEqual([]); // The allowed repair was never refused.
    // Exercise the JSON boundary consumed by land-advance's reader, not a hand-built hold alone.
    const refusals = JSON.parse(JSON.stringify(result)).refusals;
    const holds = reconcileHolds(refusals);
    expect(holds['we#7586']).toMatchObject({ holds: ['review'] });
    expect(landing(holds).rows[0]).toMatchObject({ owedAction: 'dispatch-review', dispatchable: false,
      refusal: { why: expect.stringContaining('review.loop.exit.PR7586') } });
    expect(landing(holds).proposed).toEqual([]);

    const both = plan(withMarker(row));
    expect(both.dispatch).toMatchObject([{ kind: 'ci-heal' }]);
    has(both.refusals, { kind: 'exit-ruling-state', exitRulingHolds: ['fix', 'review'] });
    expect(reconcileHolds(both.refusals)['we#7586'].holds).toEqual(['fix', 'review']);
    const fixOnly = plan(withMarker(row, marker({ reviewRounds: 1 })));
    const fixHolds = reconcileHolds(fixOnly.refusals);
    expect(fixHolds['we#7586'].holds).toEqual(['fix']);
    expect(landing(fixHolds).rows[0]).toMatchObject({ owedAction: 'dispatch-review', dispatchable: true });
    const lifted = plan({ ...row, comments: [marker(), marker({ fixRounds: 1, reviewRounds: 1 })] });
    expect(reconcileHolds(lifted.refusals)).toEqual({});

    const live = { prNumber: 7586, kind: 'live-process', why: 'a bound session has a LIVE pid' };
    expect(reconcileHolds([live, ...fixOnly.refusals])['we#7586'].holds).toEqual(expect.arrayContaining(['fix', 'review']));
    expect(reconcileHolds([...fixOnly.refusals, live])['we#7586'].holds).toEqual(expect.arrayContaining(['fix', 'review']));
    const unreadable = reconcileHolds(refusals.map(r => ({ ...r, exitRulingHolds: [] })))['we#7586'];
    expect(unreadable.holds).toEqual(['review', 'fix']);
    expect(unreadable.why).toContain('re-post it with record-decision.mjs --marker-only');
    expect(reconcileHolds(plan(withMarker(row, marker({ v: 2 }))).refusals)['we#7586'].holds).toEqual(['fix', 'review']);
  });
  it.each([0, 1])('R16 a live reviewer is protected as on main (reviewRounds=%s)', reviewRounds => {
    const { row, extra } = fixtureBuilders.liveReviewer();
    const control = plan(row, extra);
    expect(control.dispatch).toEqual([]);
    expect(control.refusals.some(r => ['fix-join-wait', 'live-process', 'live-session'].includes(r.kind))).toBe(true);
    const result = plan(withMarker(row, marker({ reviewRounds })), extra);
    expect(result.dispatch).toEqual(control.dispatch);
    expect(result.refusals.filter(r => r.kind !== 'exit-ruling-state')).toEqual(control.refusals);
  });
  it.each(Object.keys(fixtureBuilders))('R15 the hold only removes dispatches: %s', fixture => {
    const { row, extra, sourceKind } = fixtureBuilders[fixture]();
    const control = plan(row, extra);
    for (const mark of [marker(), marker({ reviewRounds: 1 }), marker({ fixRounds: 1 }), marker({ v: 2 })]) {
      const result = plan(withMarker(row, mark), extra);
      for (const dispatched of result.dispatch) {
        expect(control.dispatch.some(base => base.prNumber === dispatched.prNumber && base.mode === dispatched.mode
          && (base.kind === dispatched.kind || (base.joinedInputs && sourceKind === dispatched.kind)))).toBe(true);
        if (mark.body.includes('"fixRounds":0') || mark.body.includes('"v":2')) expect(dispatched.joinedInputs).toBeUndefined();
      }
    }
  });
  it('holds incomplete threads before planning or interpreting a lift', () => {
    const row = pr({ commentsComplete: false, comments: [marker(), ...Array.from({ length: 99 }, () => c('comment'))] });
    expect(plan(row).dispatch).toEqual([]);
    has(plan(row).refusals, { kind: 'thread-truncated' });
  });
});
