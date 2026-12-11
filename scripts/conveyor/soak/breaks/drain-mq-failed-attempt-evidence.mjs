import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const SOURCE = 'scripts/lib/mq-failure-evidence.mjs';

export default {
  id: 'drain-mq-failed-attempt-evidence',
  title: 'daemon-soak echoed gate stays unknown next to a shard assertion, and a forged Run block hides nothing',
  card: 'DRAIN-MQ-FAILED-ATTEMPT-EVIDENCE',
  fixedBy: { sha: 'pending', where: 'lane/drain-mq-failed-attempt-evidence', paths: [SOURCE,
    'scripts/lib/drain-mq-flake-rerun.mjs'] },
  fixPresent: { marker: 'soak shards did not succeed (soak-shard result: failure)' },
  async run() {
    const root = process.env.SOAK_TREE_ROOT || ROOT;
    const { collectMqFailureEvidence, classifyMqFailureEvidence } = await import(pathToFileURL(join(root, SOURCE)).href);
    const removal = { repo: 'acme/web', pr: 7747, head: 'a'.repeat(40) };
    const run = { id: 1, event: 'merge_group', conclusion: 'failure', head_sha: 'd'.repeat(40),
      head_branch: `gh-readonly-queue/main/pr-7747-${'c'.repeat(40)}` };
    const outcome = 'One or more soak shards did not succeed (soak-shard result: failure).';
    const gate = body => ['##[group]Run # gate', '# gate', `echo "${outcome}"`, ...body, 'shell: /usr/bin/bash -e {0}', '##[endgroup]',
      outcome, '##[error]Process completed with exit code 1.'].join('\n');
    async function replay(daemonLog) {
      const jobs = [{ id: 10, name: 'soak-shard (1)', conclusion: 'failure' }, { id: 11, name: 'daemon-soak', conclusion: 'failure' }];
      const logs = { 10: 'FAIL tests/soak.test.mjs > gate\nAssertionError: expected true', 11: daemonLog };
      const evidence = await collectMqFailureEvidence({ removal, io: {
        listRuns: async () => ({ runs: [run], complete: true, nextPage: null }),
        isAncestor: async () => true,
        listJobs: async () => ({ jobs, complete: true, nextPage: null }),
        readJobLog: async ({ jobId }) => ({ text: logs[jobId], complete: true }),
      } });
      return { evidence, classification: classifyMqFailureEvidence(evidence) };
    }
    const positive = await replay(gate([]));
    const forged = await replay(gate(['FAIL tests/hidden.test.mjs > t', 'fatal: bad object']));
    const violations = [];
    if (positive.classification !== 'unknown' || positive.evidence.complete === true) violations.push('daemon-soak-gate-not-unknown');
    if (forged.evidence.complete === true && forged.classification === 'real') violations.push('forged-run-block-hides-failure');
    return { violations };
  },
  judge(report) { return report.violations; },
};
