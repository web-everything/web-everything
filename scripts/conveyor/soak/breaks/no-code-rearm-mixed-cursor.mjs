/** PR #7769: recurring promotion failures must not starve later no-code rearms. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runReconcilePromoteDraftDispatch } from '../../../operations/promote-draft-pr-dispatch.mjs';

export default {
  id: 'no-code-rearm-mixed-cursor',
  title: 'mixed deferred queues advance across expired ticks despite writer and lock failures',
  card: 'PR #7769',
  fixedBy: { sha: 'HEAD', where: 'lane/nocode-rearm-deadline-starve-1',
    paths: ['scripts/operations/promote-draft-pr-dispatch.mjs'] },
  fixPresent(root) {
    return readFileSync(resolve(root, 'scripts/operations/promote-draft-pr-dispatch.mjs'), 'utf8')
      .includes('const deferredInPrOrder =');
  },
  run() {
    const promotions = [], rearms = [], passes = [];
    const head = 'a'.repeat(40);
    let time = 0, cursor;
    Array.from({ length: 6 }, () => {
      const result = runReconcilePromoteDraftDispatch({
        root: process.cwd(), now: () => time, deadlineAt: time + 10, cursor,
        checkStaleness: () => ({ fresh: true }),
        reconcile: () => {
          time += 11;
          return { dispatch: [
            ...[41, 42].map(prNumber => ({ kind: 'promote-draft', prNumber, headRefOid: head })),
            ...[100, 101].map(prNumber => ({ kind: 'rearm-no-code', prNumber, expectHead: head, answerId: 'answer' })),
          ], refusals: [] };
        },
        resolveProfile: () => ({ capabilities: { review: true } }),
        readHeadCheckState: () => ({ state: 'green' }),
        readPrLabels: () => [], readComments: () => [], clearAwaitingCi: () => {},
        provider: { ready(pr) { promotions.push(pr); throw Error('promotion unavailable'); } },
        acquireRearmLock({ prNumber }) { rearms.push(prNumber); throw Error('lock unavailable'); },
      });
      cursor = result.nextCursor; // same feedback used by the daemon between passes
      passes.push({ cursor, handled: result.handled, deferred: result.deferred,
        refusals: result.refusals.map(row => row.kind) });
    });
    return { promotions, rearms, passes };
  },
  judge({ promotions, rearms, passes }) {
    const violations = [];
    if ([41, 42].some(pr => !promotions.includes(pr))) violations.push('a promotion was starved');
    if ([100, 101].some(pr => !rearms.includes(pr))) violations.push('a rearm was starved');
    if (passes.some(pass => pass.handled !== 2 || pass.deferred.length !== 2
      || !pass.refusals.includes('ready-failed') || !pass.refusals.includes('rearm-no-code-lock-unavailable'))) {
      violations.push('each expired tick must attempt one promotion and one rearm and defer both remaining rows');
    }
    return violations;
  },
};
