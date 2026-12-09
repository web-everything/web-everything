/** Replay #7747: a cancelled rerun retains earlier failures unless success superseded them. */
import { collectMqFailureEvidence, classifyMqFailureEvidence } from '../../../lib/mq-failure-evidence.mjs';

const SOURCE = 'scripts/lib/mq-failure-evidence.mjs';

async function replay(counterpart) {
  const head = 'a'.repeat(40), merge = 'b'.repeat(40);
  const names = [...Array.from({ length: 6 }, (_, i) => `soak shard (${i + 1})`), 'daemon-soak'];
  const jobs = [1, 2].flatMap(run_attempt => [
    ...names.map((name, i) => ({ id: run_attempt * 100 + i + 1, name, run_attempt,
      conclusion: run_attempt === 1 ? 'failure' : counterpart })),
    ...Array.from({ length: 26 }, (_, i) => ({ id: run_attempt * 100 + i + 20,
      name: `passing ${i}`, run_attempt, conclusion: i === 25 ? 'skipped' : 'success' })),
  ]);
  const readLogs = [], filters = [];
  const evidence = await collectMqFailureEvidence({ removal: { repo: 'fixture/we', pr: 7747, head }, io: {
    async listRuns() { return { runs: [{ id: 47462793123, event: 'merge_group', conclusion: 'cancelled',
      head_sha: merge, head_branch: `gh-readonly-queue/main/pr-7747-${'c'.repeat(40)}` }], complete: true, nextPage: null }; },
    async isAncestor() { return true; },
    async listJobs({ filter }) { filters.push(filter); return { jobs, complete: true, nextPage: null }; },
    async readJobLog({ jobId }) {
      readLogs.push(jobId);
      return { text: 'FAIL tests/soak.test.mjs > replay\nAssertionError: expected 2 to be 3', complete: true };
    },
  } });
  return { evidence, classification: classifyMqFailureEvidence(evidence), readLogs, filters, names };
}

export default {
  id: 'drain-mq-cancelled-rerun-evidence',
  title: 'cancelled MQ reruns retain unsuperseded attempt-1 failures',
  card: 'DRAIN-MQ-CANCELLED-RERUN-EVIDENCE',
  fixedBy: { sha: 'pending', where: 'lane/drain-mq-cancelled-rerun-evidence', paths: [SOURCE] },
  fixPresent: { marker: 'cancelledRerunCounterparts' },
  async run({ log } = {}) {
    const retained = await replay('cancelled'), superseded = await replay('success');
    log?.(`cancelled rerun replay: retained=${retained.classification} superseded=${superseded.classification}`);
    return { retained, superseded };
  },
  judge({ retained, superseded }) {
    const violations = [];
    if (retained.classification !== 'real' || retained.evidence.complete !== true
      || JSON.stringify(retained.evidence.failedJobs) !== JSON.stringify(retained.names)
      || retained.evidence.testFiles.join(',') !== 'tests/soak.test.mjs'
      || !retained.evidence.assertions.includes('AssertionError: expected 2 to be 3')
      || retained.readLogs.join(',') !== '101,102,103,104,105,106,107'
      || retained.filters.join(',') !== 'all') violations.push('#7747 attempt-1 failures were hidden by the cancelled rerun');
    if (superseded.classification !== 'unknown' || superseded.evidence.complete !== false
      || superseded.evidence.failedJobs.length || superseded.evidence.testFiles.length
      || superseded.evidence.assertions.length || superseded.readLogs.length)
      violations.push('successful counterparts did not supersede the earlier failures');
    return violations;
  },
};
