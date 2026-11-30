/** PR #7604: ordinary scope must not erase a borrowed decision's review requirement. */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const DISPATCH = 'scripts/conveyor/reconcile-fix-dispatch.mjs';

export default {
  id: 'borrowed-review-flag-lost',
  title: 'borrowed review requirement survives ordinary scope and posts before launch',
  card: 'PR #7604 borrowed requiresReview referral',
  fixedBy: { sha: 'HEAD', where: 'lane/direct-exec-review-gate', paths: [DISPATCH] },
  fixPresent(root) {
    return readFileSync(join(root, DISPATCH), 'utf8').includes('borrowed?.requiresReview === true');
  },
  async run({ sourceRoot = process.env.SOAK_TREE_ROOT || ROOT, log } = {}) {
    const imp = rel => import(pathToFileURL(join(sourceRoot, rel)).href);
    const { dispatchFix } = await imp(DISPATCH);
    const { stampAndMarkFixExecutor } = await imp('scripts/lib/fix-slot-borrow.mjs');
    const root = mkdtempSync(join(tmpdir(), 'soak-borrowed-review-'));
    const violations = [], observations = [];
    try {
      for (const requiresReview of [false, true]) {
        const events = [];
        let routedFlag;
        dispatchFix({ pr: 42, itemNum: '42', lane: 7, round: 1,
          laneRef: 'lane/42-fixture', scope: ['we:blocks/example.ts'] }, {
          root, repo: 'we', home: root, checkoutExists: () => true, readPackageJson: () => '{}',
          claimRoot: join(root, 'claims'), claimOwner: 'soak', readFixClaim: () => null,
          acquireClaim: () => ({ ok: true }), releaseClaim: () => {}, stampRunner: () => {},
          borrowed: { executor: 'codex', mode: 'direct', requiresReview, reason: 'borrowed-build-slot' },
          executorDecision: { executor: 'codex' },
          stampExecutor: o => {
            routedFlag = o.decision.requiresReview;
            return stampAndMarkFixExecutor(o, { post: () => events.push('post') });
          },
          readBrief: () => 'Fix {{PR_NUM}} {{LANE_REF}} {{LANE}} {{SCOPE}} {{SESSION_SLUG}}',
          readPushHold: () => null, readHistoryInputs: () => null, fixSettings: {}, loadLadder: () => ({ rungs: [] }),
          postNotice: () => {}, wrapFix: false,
          writeBorrowedPrompt: () => join(root, 'prompt.md'),
          spawnBorrowed: () => { events.push('launch'); return 'pid:123'; },
          spawnAgent: () => { throw Error('unexpected Claude launch'); },
          launchWrapped: () => { throw Error('unexpected wrapped launch'); },
        });
        const expected = requiresReview ? ['post', 'launch'] : ['launch'];
        observations.push({ requiresReview, routedFlag, events });
        if (routedFlag !== requiresReview || JSON.stringify(events) !== JSON.stringify(expected)) {
          violations.push(`borrowed requiresReview=${requiresReview}: routed=${routedFlag}, events=${events.join(',')}`);
        }
      }
      log?.(JSON.stringify(observations));
      return { violations, observations };
    } finally { rmSync(root, { recursive: true, force: true }); }
  },
  judge: report => report.violations,
};
