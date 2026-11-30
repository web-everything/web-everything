import { describe, it, expect, vi } from 'vitest';
import { createHolderStateReader, FIX_SCOPE_DEFAULTS, resolveFixScopePolicy } from '../fix-scope-policy.mjs';
import { filterFixesByInFlightScope } from '../reconcile-fix-dispatch.mjs';

const NOW = Date.parse('2026-11-30T14:40:49Z');
const SINCE = new Date(NOW - 500 * 60_000).toISOString();
const scope = ['we:shared.mjs'];

function run(fixClaims = []) {
  const reader = createHolderStateReader({ repo: 'owner/project', exec: vi.fn(() => JSON.stringify({
    data: { repository: { pullRequests: {
      nodes: [{ number: 90, headRefOid: 'holder-head', baseRefName: 'main', isInMergeQueue: false,
        labels: { nodes: ['review:accepted', 'ready-to-merge', 'red-team:blocked'].map(name => ({ name })) } }],
      pageInfo: { hasNextPage: false, endCursor: null },
    } } },
  })) });
  const policy = resolveFixScopePolicy({ env: {}, platform: {}, readTool: () => ({ fixScope: { priorityBypass: false } }) });
  const landingHolders = reader.landingPrs(policy.value.waitForLandingHolder.holderStates)
    .map(pr => ({ pr, scope, headRefOid: reader.stateFor(pr).headRefOid }));
  const regionOverlap = vi.fn(() => ({ overlap: true, conflict: true, why: 'trial merge conflicts' }));
  const out = filterFixesByInFlightScope([{ pr: 80, scope, waitingSince: SINCE }], [], fixClaims, {
    now: NOW, maxWaitMinutes: 60, rebaseExempt: null, policy, regionOverlap,
    holderState: pr => reader.stateFor(pr), landingHolders,
    landingBlockedSince: new Map([['80:90', SINCE]]),
  });
  return { out, regionOverlap };
}

describe('stuck landing holder release', () => {
  it('synthetic-only stuck holder: the waiter is not blocked and nothing is escalated', () => {
    const { out, regionOverlap } = run();
    expect(out.planned.map(entry => entry.pr)).toEqual([80]);
    expect(out.refusals).toEqual([]);
    expect(out.landingHolds).toEqual([]);
    expect(out.landingEscalations).toEqual([]);
    expect(out.scopeDecisions.some(row => row.holder === 90)).toBe(false);
    expect(regionOverlap).not.toHaveBeenCalled();
  });

  it('live-claim stuck holder: admitted past with the stuck reason', () => {
    const { out, regionOverlap } = run([{ meta: { pr: 90, scope } }]);
    expect(out.planned.map(entry => entry.pr)).toEqual([80]);
    expect(out.scopeDecisions).toContainEqual(expect.objectContaining({
      pr: 80, holder: 90, rule: 'waitForLandingHolder', decision: 'admitted',
      why: expect.stringContaining('holder carries red-team:blocked, which the drain will not land'),
    }));
    expect(out.refusals).toEqual([]);
    expect(out.landingHolds).toEqual([]);
    expect(out.landingEscalations).toEqual([]);
    expect(regionOverlap).toHaveBeenCalledWith(expect.objectContaining({ pr: 80 }), expect.objectContaining({ pr: 90 }), scope[0]);
  });

  it.each(['synthetic-only', 'live-claim'])('released waiters still respect accepted fixers and live claims (%s holder)', source => {
    const x = 'we:x.mjs', y = 'we:y.mjs', z = 'we:z.mjs';
    const stuck = { labels: ['review:accepted', 'red-team:blocked'], baseRefName: 'main', inMergeQueue: false };
    const states = new Map([
      [10, stuck], [90, stuck],
      [95, { labels: ['review:accepted'], baseRefName: 'main', inMergeQueue: false, headRefOid: 'live-head' }],
    ]);
    const claims = [
      { heartbeatAt: new Date(NOW).toISOString(), meta: { pr: 95, scope: [y] } },
      ...(source === 'live-claim' ? [{ heartbeatAt: new Date(NOW).toISOString(), meta: { pr: 90, scope: [x, y, z] } }] : []),
    ];
    const out = filterFixesByInFlightScope([
      { pr: 10, scope: [x], waitingSince: SINCE },
      { pr: 80, scope: [x], waitingSince: SINCE },
      { pr: 81, scope: [y], waitingSince: SINCE },
      { pr: 82, scope: [z], waitingSince: SINCE },
    ], [], claims, {
      now: NOW, maxWaitMinutes: 60, rebaseExempt: null,
      policy: { value: { ...FIX_SCOPE_DEFAULTS, priorityBypass: false }, sources: {} },
      regionOverlap: () => ({ overlap: true, conflict: true, why: 'trial merge conflicts' }),
      holderState: pr => states.get(pr) ?? null, landingHolders: [], landingBlockedSince: new Map(),
    });
    expect(out.planned.map(entry => entry.pr)).toEqual([10, 82]);
    expect(out.refusals.map(entry => entry.pr)).toEqual([80, 81]);
    expect(out.scopeDecisions).toContainEqual(expect.objectContaining({
      pr: 80, holder: 10, decision: 'blocked', why: 'overlapping fix already accepted this pass',
    }));
    expect(out.scopeDecisions).toContainEqual(expect.objectContaining({
      pr: 81, holder: 95, decision: 'blocked', why: expect.stringContaining('holder is landing (review:accepted)'),
    }));
    if (source === 'live-claim') expect(out.scopeDecisions).toContainEqual(expect.objectContaining({
      pr: 82, holder: 90, decision: 'admitted', why: expect.stringContaining('holder carries red-team:blocked, which the drain will not land'),
    }));
  });
});
