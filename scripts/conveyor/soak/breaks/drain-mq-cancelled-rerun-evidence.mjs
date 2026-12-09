/** Live #7747: a merge-group run whose rerun (attempt 2) was cancelled hid attempt 1's real failures from the drain. */
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../../../..');
const PATHS = ['scripts/lib/mq-failure-evidence.mjs', 'scripts/lib/drain-mq-failure-recovery-io.mjs'];
const HEAD = 'a'.repeat(40), GROUP = 'c'.repeat(40);
const LOG = 'FAIL tests/widget.test.mjs > keeps state\nAssertionError: expected true to be false';

// One merge-group run (latest conclusion `conclusion`) with the given all-attempt job rows.
async function collect(sourceRoot, conclusion, rows) {
  const { collectMqFailureEvidence, classifyMqFailureEvidence } = await import(pathToFileURL(join(sourceRoot, PATHS[0])).href);
  const removal = { repo: 'web-everything/web-everything', pr: 7747, head: HEAD, mergeGroupHead: GROUP };
  const evidence = await collectMqFailureEvidence({ removal, io: {
    listRuns: async () => ({ runs: [{ id: 701, event: 'merge_group', conclusion, head_sha: GROUP,
      head_branch: `gh-readonly-queue/main/pr-7747-${'d'.repeat(40)}` }], complete: true, nextPage: null }),
    isAncestor: async () => true,
    listJobs: async () => ({ jobs: rows, complete: true, nextPage: null }),
    readJobLog: async () => ({ text: LOG, complete: true }),
  } });
  return { evidence, cls: classifyMqFailureEvidence(evidence) };
}
const row = (id, name, run_attempt, conclusion) => ({ id, name, run_attempt, conclusion, status: 'completed' });

export default {
  id: 'drain-mq-cancelled-rerun-evidence',
  title: 'a cancelled rerun after a real first-attempt failure must not hide the failure evidence from the drain',
  card: 'live #7747 mq-same-head-failed held by a cancelled rerun (run 47462793123)',
  fixedBy: { sha: 'HEAD', where: 'lane/drain-mq-cancelled-rerun-evidence', paths: PATHS },
  fixPresent: { marker: 'decidingFailedJobs' },
  async run({ sourceRoot = ROOT, log } = {}) {
    const violations = [];
    // #7747: attempt 1 has 7 failures, the latest attempt is cancelled -> real evidence of the 7 failed jobs.
    const rows = Array.from({ length: 7 }, (_, i) => [row(10 + i, `shard ${i}`, 1, 'failure'), row(20 + i, `shard ${i}`, 2, 'cancelled')]).flat();
    const live = await collect(sourceRoot, 'cancelled', rows);
    if (live.cls !== 'real' || live.evidence.failedJobs.length !== 7) {
      violations.push(`cancelled rerun hid attempt-1 failures: class=${live.cls}, failedJobs=${live.evidence.failedJobs.length}, expected real with 7`);
    }
    log?.(`#7747 shape: class=${live.cls} failed=${live.evidence.failedJobs.length}\n`);
    // Superseded failure: fail, then success -> the failure was resolved, so there is no evidence.
    const resolved = await collect(sourceRoot, 'cancelled', [row(1, 'unit', 1, 'failure'), row(2, 'unit', 2, 'success')]);
    if (resolved.cls === 'real' || resolved.evidence.failedJobs.length) {
      violations.push(`a failure superseded by a later success counted as evidence: class=${resolved.cls}`);
    }
    log?.(`fail-then-success: class=${resolved.cls} failed=${resolved.evidence.failedJobs.length}\n`);
    return { violations };
  },
  judge: report => report.violations,
};
