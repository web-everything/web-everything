/**
 * LIVE (pull requests 8106 and 8121): the drain asked for a second attempt of a failed merge-group run after the
 * queue had dropped the entry, and its own next round cancelled that attempt because the queue branch was gone.
 * The head then stayed on hold, never confirmed. Replay of the cancel pass with injected IO: no processes or network.
 */
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const SOURCE = 'scripts/lib/merge-queue-obsolete-runs.mjs';

export default {
  id: 'merge-queue-rerun-cancelled-by-cleanup',
  title: 'a requested second attempt is cancelled by the next clean-up round',
  card: 'SOAK-BEFORE-QUEUE',
  fixedBy: { sha: 'pending', where: 'lane/soak-before-queue', paths: [SOURCE] },
  fixPresent: { marker: 'QUEUE_RERUN_EVIDENCE' },
  async run({ sourceRoot = process.env.SOAK_TREE_ROOT || ROOT } = {}) {
    const { cancelObsoleteQueueRuns } = await import(pathToFileURL(join(sourceRoot, SOURCE)).href);
    const head = 'a'.repeat(40), nowMs = Date.parse('2026-01-01T12:00:00Z');
    const attempt = { id: 1, name: 'CI', event: 'merge_group', status: 'in_progress', head_sha: 'd'.repeat(40),
      head_branch: `gh-readonly-queue/main/pr-7-${'c'.repeat(40)}`, created_at: '2026-01-01T10:00:00Z' };
    const replay = (runAttempt, pullRequest, currentAttempt = runAttempt) => {
      let cancels = 0;
      cancelObsoleteQueueRuns({ repo: 'acme/web', nowMs, log: () => {},
        settings: { cancelObsoleteRuns: 'on', minAgeSeconds: 30, sources: {}, invalid: [] },
        exec: (_command, args) => {
          if (args.includes('POST')) { cancels++; return ''; }
          if (args.includes('graphql')) return JSON.stringify({ data: { repository: { pullRequest,
            object: { parents: { nodes: [{ oid: 'b'.repeat(40) }, { oid: head }] } } } } });
          if (args[1] === 'repos/acme/web/actions/runs/1') return JSON.stringify({ ...attempt, run_attempt: currentAttempt });
          if (args.some(a => a.includes('status=in_progress'))) return JSON.stringify([{ workflow_runs: [{ ...attempt, run_attempt: runAttempt }] }]);
          if (args.some(a => a.includes('status=queued'))) return JSON.stringify([{ workflow_runs: [] }]);
          return '[[]]';
        } });
      return cancels;
    };
    const open = { state: 'OPEN', headRefOid: head, isInMergeQueue: false };
    const violations = [];
    if (replay(2, open) !== 0) violations.push('second-attempt-cancelled');
    if (replay(undefined, open, 3) !== 0) violations.push('run-without-listed-attempt-cancelled');
    if (replay(1, open) !== 1) violations.push('first-attempt-on-a-gone-branch-kept');
    if (replay(2, { ...open, isInMergeQueue: true }) !== 1) violations.push('second-attempt-kept-after-requeue');
    return { violations };
  },
  judge(report) { return report.violations; },
};
