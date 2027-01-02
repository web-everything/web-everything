/**
 * A repair pass that reads one request afresh asks whose it is with its own reader, the real one. Only the `gh`
 * answer is made up. Every account here is made up.
 */
import { describe, it, expect, vi } from 'vitest';
import { runReconcileFixDispatch } from '../../conveyor/reconcile-fix-dispatch.mjs';
import { planReconcile } from '../../conveyor/reconcile-core.mjs';
import sendBack from '../../conveyor/__tests__/fixtures/pr7312-red-team-send-back.json';

vi.unmock('../../lib/our-account.mjs');
vi.unmock('../../lib/request-owner-io.mjs');

const asked = vi.hoisted(() => []);
vi.mock('node:child_process', async (original) => {
  const real = await original();
  const execFileSync = (file, args, options) => {
    if (file !== 'gh' || args[1] !== '-X') return real.execFileSync(file, args, options);
    asked.push(args[3]);
    return JSON.stringify({ user: { id: 1, type: 'User' }, head: { repo: { full_name: 'o/r' } }, base: { repo: { full_name: 'o/r' } } });
  };
  return { ...real, default: { ...real, execFileSync }, execFileSync };
});

describe('the owner reader a repair pass brings itself', () => {
  it('is asked for the request read afresh, and another account gets no repair', () => {
    const head = 'a'.repeat(40), now = Date.parse('2026-11-21T20:07:50Z');
    const fresh = { number: 7312, state: 'OPEN', isDraft: false, headRefName: 'lane/3438-wire-reconcile-pass',
      headRefOid: head, baseRefName: 'main', labels: [{ name: 'review:changes' }], mergeStateStatus: 'CLEAN',
      statusCheckRollup: [{ name: 'gate', status: 'COMPLETED', conclusion: 'SUCCESS' }], rowsComplete: true, rowsHead: head, comments: [] };
    const reconcile = vi.fn(({ readPrs } = {}) => planReconcile({ agents: [], now,
      prs: readPrs ? readPrs() : [{ ...fresh, requestOwner: 'ours' }] }));
    const dispatch = vi.fn();

    runReconcileFixDispatch({ root: '/repo', checkStaleness: () => ({ fresh: true, behind: 0 }), now, clock: () => now,
      stepLog: () => {}, reconcile, replanFreshPr: reconcile, readFreshPr: () => ({ ...fresh, comments: [sendBack], commentsComplete: true }),
      findItemFn: () => null, loadItems: () => [], pickFreeLanes: () => [2], fetchItemlessDiffPaths: () => [], dispatch,
      tryResume: () => null, listBuildClaims: () => [], listFixClaims: () => [], priorityShadow: null });

    expect(asked).toEqual(['repos/web-everything/web-everything/pulls/7312']);
    expect(reconcile).toHaveBeenCalledTimes(2);
    expect(reconcile.mock.calls[1][0].readPrs()[0].requestOwner).toBe('not-ours');
    expect(dispatch).not.toHaveBeenCalled();
  });
});
