// @vitest-environment node
/** Pure planner contract: policy, leases, immutable membership and remote-history recovery. */
import { describe, expect, it } from 'vitest';
import { loadCardBatchPolicy } from '../../lib/card-batch-policy.mjs';
import { mergeMembers, planAdmit, planReconcile } from '../card-batch.mjs';

const policy = loadCardBatchPolicy();
const now = Date.parse('2026-10-06T12:00:00Z');
const input = { kind: 'prevention', cardPath: 'backlog/5192-card.md', idemKey: 'one' };
const member = { cardId: '5192', idemKey: 'one', commitSha: 'h1', source: { repo: 'org/repo' }, admittedAt: now };
const state = { batchRef: 'lane/card-batch-prevention-7', seq: 7, headSha: 'h1', openedAt: now,
  lease: { owner: 'alice', expiresAt: now + 1000 }, members: [member] };
const plan = (overrides = {}) => planAdmit({ state: null, input, policy, now, owner: 'alice', ...overrides });

describe('card batch planner', () => {
  it('allocates monotonically and retains an open ref', () => {
    expect(plan()).toEqual({ action: 'admit', seq: 1, batchRef: 'lane/card-batch-prevention-1' });
    expect(plan({ state: { seq: 7 } })).toMatchObject({ seq: 8, batchRef: 'lane/card-batch-prevention-8' });
    expect(plan({ state, input: { ...input, idemKey: 'two' } })).toMatchObject({ action: 'admit', seq: 7, batchRef: state.batchRef });
  });
  it.each([
    ['unknown-kind', { input: { ...input, kind: 'bogus' } }],
    ['invalid-policy', { policy: {} }],
    ['invalid-policy', { policy: { ...policy, mystery: {} } }],
    ['kind-disabled', { input: { ...input, kind: 'prepare' } }],
    ['ineligible-change', { input: { ...input, cardPath: 'src/code.mjs' } }],
    ['ineligible-change', { input: { ...input, cardPath: 'backlog/sub/5192-card.md' } }],
    ['lease-held', { state, owner: 'bob' }],
    ['head-mismatch', { state, input: { ...input, remoteHead: 'foreign' } }],
    ['head-mismatch', { state, input: { ...input, remoteHead: null } }],
    ['batch-sealed', { state: { ...state, sealedAt: now }, input: { ...input, idemKey: 'two' } }],
  ])('refuses %s without mutation', (reason, overrides) => {
    const before = JSON.stringify(overrides);
    expect(plan(overrides)).toEqual({ action: 'refuse', reason });
    expect(JSON.stringify(overrides)).toBe(before);
  });
  it('takes over an expired lease, including exact expiry', () => {
    expect(plan({ state, now: now + 1000, owner: 'bob' })).toMatchObject({ action: 'dedupe', member });
  });
  it('dedupes with the original object, including sealed batches', () => {
    expect(plan({ state }).member).toBe(member);
    expect(plan({ state: { ...state, sealedAt: now } }).member).toBe(member);
  });
  it('merges membership without overwriting history or mutating inputs', () => {
    const additions = [{ ...member, commitSha: 'replacement' }, { ...member, idemKey: 'two' }];
    expect(mergeMembers(state.members, additions)).toEqual([member, additions[1]]);
    expect(state.members).toEqual([member]);
  });
  const entry = { parentSha: 'h1', commitSha: 'h2', batchRef: state.batchRef,
    cardPath: 'backlog/5193-card.md', member: { ...member, idemKey: 'two', commitSha: 'h2' } };
  it('reconciles a continuous suffix and exposes the new head for a retry', () => {
    const result = planReconcile(state, [entry]);
    expect(result).toMatchObject({ action: 'reconcile', state: { headSha: 'h2', members: [member, entry.member] } });
    expect(plan({ state, input: { ...input, remoteHead: 'h2', remoteLogEntries: [entry] } })).toEqual(result);
    expect(state.headSha).toBe('h1');
  });
  it.each([
    { parentSha: 'wrong' }, { batchRef: 'sealed-old-ref' }, { cardPath: 'package.json' },
    { member }, { member: { ...entry.member, commitSha: 'wrong' } },
  ])('refuses inconsistent recovery evidence %j', change => {
    expect(planReconcile(state, [{ ...entry, ...change }])).toEqual({ action: 'refuse', reason: 'head-mismatch' });
  });
  it('requires recovery evidence to reach the observed remote head', () => {
    expect(plan({ state, input: { ...input, remoteHead: 'h3', remoteLogEntries: [entry] } })).toEqual({ action: 'refuse', reason: 'head-mismatch' });
  });
});


import * as capPlan from '../card-batch.mjs';
describe('prevention batch cap planner', () => {
  it.each([
    ['both off allows', null, null, undefined, undefined, null],
    ['day at bound', 6, null, 6, undefined, 'batch-cap-day'],
    ['day below bound', 6, null, 5, undefined, null],
    ['open at bound', null, 2, undefined, 2, 'batch-cap-open'],
    ['day before open', 6, 2, 6, 0, 'batch-cap-day'],
    ['zero open beats unknown day', 6, 0, null, undefined, 'batch-cap-open'],
    ['zero day beats unknown open', 0, 2, undefined, null, 'batch-cap-day'],
    ['both zero', 0, 0, undefined, undefined, 'batch-cap-day'],
    ['zero beats invalid cap', 0, '2', undefined, undefined, 'batch-cap-day'],
    ['zero open beats invalid cap', -1, 0, undefined, undefined, 'batch-cap-open'],
    ...[-1, '2', 1.5, undefined].map(c => ['invalid cap', c, null, 0, 0, 'batch-cap-unknown']),
    ...[undefined, null, NaN, -1, 1.5].map(c => ['enabled cap with bad count', 6, null, c, undefined, 'batch-cap-unknown']),
  ])('%s', (_name, maxPerDay, maxOpenPrs, createdToday, openPrs, reason) => {
    expect(capPlan.planBatchCap({ maxPerDay, maxOpenPrs, createdToday, openPrs })).toBe(reason);
  });
  it.each([
    ['2026-12-04T03:30:00Z', '2026-12-03'], ['2026-12-04T05:30:00Z', '2026-12-04'],
    ['2026-11-01T03:30:00Z', '2026-10-31'], ['x', null], [null, null],
  ])('capDayET %s', (value, day) => { expect(capPlan.capDayET(value)).toBe(day); });
});

describe('cap proof checkers', () => {
  const at = '2026-12-03T18:00:00Z';
  const batchRef = 'lane/card-batch-prevention-12';
  const opening = { at, decision: 'opened', batchRef, confirmedBy: 'push', cap: { maxPerDay: 6, maxOpenPrs: 2, createdToday: 5, openPrs: 1 } };
  const pr = { ref: batchRef, created: at, state: 'closed', merged: true };
  const lines = (...rows) => rows.map(row => JSON.stringify(row) + '\n').join('');
  const check = (ledgerText = lines(opening), prs = [pr], since = at) => capPlan.checkCapLedger({ ledgerText, prs, since });
  it('logged opening passes', () => { expect(check().status).toBe('pass'); });
  it('unlogged batch PR deleted before the final snapshot is a violation', () => { expect(check('').status).toBe('fail'); });
  it('duplicate opened lines fail', () => { expect(check(lines(opening, opening)).status).toBe('fail'); });
  it('duplicate opening records fail without a matching PR in the window', () => {
    for (const prs of [[], [{ ref: 'other', created: at }], [{ ...pr, created: '2026-12-02T00:00:00Z' }]]) {
      expect(check(lines(opening, opening), prs)).toMatchObject({ status: 'fail',
        violations: [{ batchRef, reason: 'opening-count', count: 2 }] });
    }
  });
  it('opening at its own bound fails', () => { expect(check(lines({ ...opening, cap: { ...opening.cap, openPrs: 2 } })).status).toBe('fail'); });
  it('opening with a non-numeric count for its own enabled bound fails', () => {
    expect(check(lines({ ...opening, cap: { ...opening.cap, openPrs: '1' } })).status).toBe('fail');
  });
  it('legacy opening counts for (a) and skips (b)', () => { expect(check(lines({ ...opening, cap: null, legacy: true })).status).toBe('pass'); });
  it('postdeployment uncapped recovery is indistinguishable from legacy', () => {
    expect(check(lines({ ...opening, confirmedBy: 'recovery', cap: null, legacy: true })).status).toBe('pass');
  });
  it.each([
    ['cap null without legacy fails', { ...opening, cap: null }],
    ['missing at fails', { ...opening, at: undefined }], ['unparseable at fails', { ...opening, at: 'x' }],
    ['refusal without reason fails', { at, decision: 'refused' }],
    ['invalid bound fails', { ...opening, cap: { ...opening.cap, maxPerDay: '6' } }],
    ['unknown decision fails', { at, decision: 'other' }],
  ])('%s', (_name, row) => { expect(check(lines(row)).status).toBe('fail'); });
  it('non-JSON complete line fails', () => { expect(check('oops\n').status).toBe('fail'); });
  it('torn last line is incomplete, never pass', () => { expect(check(lines(opening) + '{').status).toBe('incomplete'); });
  it('invalid since is incomplete', () => { expect(check('', [], 'x').status).toBe('incomplete'); });
  it.each([[{ ref: batchRef, created: 'x' }], [{ created: at }], null])('PR row with unparseable created or missing ref is incomplete: %j', rows => {
    expect(check('', rows).status).toBe('incomplete');
  });
  it('remainder PR needs no line', () => { expect(check('', [{ ...pr, ref: batchRef + '-r1' }]).status).toBe('pass'); });
  it('full page inside the window is incomplete', () => {
    expect(check('', Array.from({ length: 100 }, () => ({ ...pr, ref: 'other' }))).status).toBe('incomplete');
  });
  it('full page ending before the window is complete', () => {
    expect(check('', Array.from({ length: 100 }, () => ({ ref: 'other', created: '2026-12-02T00:00:00Z' }))).status).toBe('pass');
  });
  it('empty ledger and no batch PRs passes', () => { expect(check('', []).status).toBe('pass'); });
  it.each([
    ['second-generation extraction overlap passes', ['7', '5-r1', '5-r2'], 1, 'pass'],
    ['unrelated remainder grants no allowance', ['7', '8', '5-r1'], 0, 'fail'],
    ['first-generation overlap passes', ['7', '5', '5-r1'], 1, 'pass'],
    ['interleaved extraction across a closed intermediate passes', ['7', '5', '5-r2'], 1, 'pass'],
    ['lineage allowance never covers a new head', ['5', '5-r1', '7', '8'], 1, 'fail'],
    ['two lineages in flight each get one', ['5', '5-r1', '6', '6-r2'], 2, 'pass'],
  ])('%s', (_name, suffixes, allowance, status) => {
    const rows = suffixes.map(suffix => ({ ref: 'lane/card-batch-prevention-' + suffix }));
    const result = capPlan.checkOpenSnapshot({ rows, maxOpenPrs: 2 });
    expect(result).toMatchObject({ status, allowance, open: rows.map(row => row.ref) });
    expect(result.lineages.flatMap(lineage => lineage.refs)).toHaveLength(allowance ? allowance * 2 : 0);
  });
  it('full open snapshot is incomplete', () => {
    expect(capPlan.checkOpenSnapshot({ rows: Array.from({ length: 100 }, () => ({ ref: 'other' })), maxOpenPrs: 2 }).status).toBe('incomplete');
  });
  it.each([{}, [{}], null])('malformed open snapshot is incomplete: %j', rows => {
    expect(capPlan.checkOpenSnapshot({ rows, maxOpenPrs: 2 }).status).toBe('incomplete');
  });
  it('filing and extract refs are ignored', () => {
    expect(capPlan.checkOpenSnapshot({ rows: [{ ref: 'lane/card-batch-filing-1' }, { ref: 'card-extract-1' }], maxOpenPrs: 2 }))
      .toMatchObject({ status: 'pass', open: [], allowance: 0, lineages: [] });
  });
  it('card held in the window and gone without admission or prune fails', () => {
    expect(capPlan.checkSpoolAccounting({ heldRels: ['held'], startRels: ['start'], endRels: [], admittedRels: [], prunedRels: [] }))
      .toEqual({ status: 'fail', missing: ['held', 'start'] });
  });
  it('card held and drained inside the window passes', () => {
    expect(capPlan.checkSpoolAccounting({ heldRels: ['held'], startRels: ['start', 'keep'], endRels: ['keep'], admittedRels: ['held'], prunedRels: ['start'] }))
      .toEqual({ status: 'pass', missing: [] });
  });
});
