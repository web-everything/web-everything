import { describe, it, expect, vi } from 'vitest';
import { createHolderStateReader, resolveFixScopePolicy } from '../fix-scope-policy.mjs';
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
});
