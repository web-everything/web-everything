import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const SOURCE = 'scripts/lib/mq-failure-evidence.mjs';

export default {
  id: 'drain-mq-cancelled-rerun-evidence',
  title: 'cancelled MQ rerun preserves seven earlier failures and drops a superseded failure',
  card: 'DRAIN-MQ-CANCELLED-RERUN-EVIDENCE',
  fixedBy: { sha: 'pending', where: 'lane/drain-mq-cancelled-rerun-evidence', paths: [SOURCE,
    'scripts/lib/drain-mq-failure-recovery-io.mjs'] },
  fixPresent: { marker: 'cancelledRerunShape' },
  async run() {
    const root = process.env.SOAK_TREE_ROOT || ROOT;
    const { collectMqFailureEvidence, classifyMqFailureEvidence } = await import(pathToFileURL(join(root, SOURCE)).href);
    const removal = { repo: 'acme/web', pr: 7747, head: 'a'.repeat(40) };
    const run = { id: 47462793123, event: 'merge_group', conclusion: 'cancelled', head_sha: 'd'.repeat(40),
      head_branch: `gh-readonly-queue/main/pr-7747-${'c'.repeat(40)}` };
    const first = Array.from({ length: 33 }, (_, i) => ({ id: 1000 + i, name: i < 6 ? `soak-shard-${i + 1}`
      : i === 6 ? 'daemon-soak' : `passing-${i}`, conclusion: i < 7 ? 'failure' : i === 32 ? 'skipped' : 'success',
      status: 'completed', run_attempt: 1 }));
    const rows = [...first, ...first.map((job, i) => ({ ...job, id: job.id + 100,
      run_attempt: 2, conclusion: i < 7 ? 'cancelled' : job.conclusion }))];
    async function replay(jobs) {
      const readIds = [];
      const evidence = await collectMqFailureEvidence({ removal, io: {
        listRuns: async () => ({ runs: [run], complete: true, nextPage: null }),
        isAncestor: async ({ ancestor, descendant }) => ancestor === removal.head && descendant === run.head_sha,
        listJobs: async () => ({ jobs, complete: true, nextPage: null }),
        readJobLog: async ({ jobId }) => {
          readIds.push(jobId);
          return { text: `FAIL scripts/fixture-${jobId}.test.mjs > preserves evidence\nAssertionError: expected true`, complete: true };
        },
      } });
      return { evidence, readIds, classification: classifyMqFailureEvidence(evidence) };
    }
    const positive = await replay(rows);
    const negative = await replay([first[0], { ...first[0], id: 1100, run_attempt: 2, conclusion: 'success' }]);
    const violations = [];
    if (positive.classification !== 'real' || positive.evidence.complete !== true) violations.push('cancelled-rerun-not-real');
    if (JSON.stringify(positive.evidence.failedJobs) !== JSON.stringify(first.slice(0, 7).map(j => j.name))) violations.push('seven-failure-names');
    if (JSON.stringify(positive.readIds) !== JSON.stringify(first.slice(0, 7).map(j => j.id))) violations.push('attempt-one-logs-only');
    if (positive.evidence.testFiles.length !== 7 || !positive.evidence.assertions.includes('AssertionError: expected true')) violations.push('assertion-evidence-missing');
    if (negative.classification === 'real' || negative.evidence.complete !== false
      || negative.evidence.failedJobs.length || negative.evidence.testFiles.length || negative.evidence.assertions.length
      || negative.readIds.length) violations.push('superseded-failure-counted');
    return { violations };
  },
  judge(report) { return report.violations; },
};
