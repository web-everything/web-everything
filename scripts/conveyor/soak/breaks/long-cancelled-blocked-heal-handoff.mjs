/** PR #8385: a BLOCKED head exhausted its single long-cancelled rerun and never reached ci-heal. */
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export default {
  id: 'long-cancelled-blocked-heal-handoff',
  title: 'a long-cancelled BLOCKED head gets one rerun and then a guarded ci-heal or operator handoff',
  card: 'PR #8385 advisory handoff finding',
  fixedBy: { sha: 'HEAD', where: 'lane/we-cancel-once-4', paths: ['scripts/conveyor/reconcile-core.mjs'] },
  fixPresent: { marker: 'blockedCancelledHealRollup' },
  async runCase({ gate = 'build', job = gate, conclusion = 'CANCELLED' } = {}) {
    const root = process.env.SOAK_TREE_ROOT || new URL('../../../../', import.meta.url).pathname;
    const { readTimeoutEvidence, enrichPrsWithTimeoutEvidence } = await import(pathToFileURL(join(root, 'scripts/conveyor/reconcile-pass.mjs')).href);
    const { planReconcile } = await import(pathToFileURL(join(root, 'scripts/conveyor/reconcile-core.mjs')).href);
    const repo = 'o/r', head = 'c'.repeat(40), now = Date.parse('2026-10-09T19:20:00Z');
    const url = (run, job) => `https://github.com/${repo}/actions/runs/${run}/job/${job}`;
    const pr = { number: 7, state: 'OPEN', requestOwner: 'ours', headRefName: 'lane/long-cancelled', headRefOid: head,
      rowsComplete: true, rowsHead: head, mergeStateStatus: 'BLOCKED', labels: [{ name: 'ready-to-merge' }], comments: [],
      statusCheckRollup: [
        { name: job, status: 'COMPLETED', conclusion: 'CANCELLED', detailsUrl: url(200, 11), completedAt: '2026-10-09T18:25:00Z' },
        ...(job === gate ? [] : [{ name: gate, status: 'COMPLETED', conclusion, detailsUrl: url(200, 13), completedAt: '2026-10-09T18:25:01Z' }]),
        { name: gate, status: 'COMPLETED', conclusion: 'SUCCESS', detailsUrl: url(100, 12), completedAt: '2026-10-09T18:26:00Z' },
      ] };
    const exec = (_command, args) => {
      const path = args[1];
      if (/\/pulls\/7$/.test(path)) return JSON.stringify({ head: { sha: head }, base: { sha: 'b' }, state: 'open', changed_files: 1 });
      if (/pulls\/7\/files/.test(path)) return JSON.stringify([{ filename: 'a.ts' }]);
      if (/check-runs/.test(path)) return JSON.stringify({ total_count: job === gate ? 2 : 3, check_runs: [
        { name: gate, status: 'completed', conclusion: 'success', details_url: url(100, 12), check_suite: { id: 10 } },
        { name: job, status: 'completed', conclusion: 'cancelled', details_url: url(200, 11), check_suite: { id: 20 } },
        ...(job === gate ? [] : [{ name: gate, status: 'completed', conclusion: conclusion.toLowerCase(), details_url: url(200, 13), check_suite: { id: 20 } }]),
      ] });
      if (/\/status$/.test(path)) return JSON.stringify({ total_count: 0 });
      if (/actions\/jobs\/11$/.test(path)) return JSON.stringify({ id: 11, run_id: 200, run_attempt: 1, head_sha: head,
        name: job, status: 'completed', conclusion: 'cancelled', runner_name: 'runner',
        started_at: '2026-10-09T18:00:00Z', completed_at: '2026-10-09T18:25:00Z',
        steps: [{ name: 'Build', conclusion: 'cancelled' }] });
      if (/actions\/runs\/200$/.test(path)) return JSON.stringify({ id: 200, head_sha: head, run_attempt: 1,
        path: '.github/workflows/ci.yml', repository: { full_name: repo } });
      throw new Error(`unexpected evidence read: ${path}`);
    };
    const plan = budget => planReconcile({
      prs: enrichPrsWithTimeoutEvidence([pr], { repo, enabled: true, infraMode: 'rerun', readBudget: () => budget,
        read: (row, opts) => readTimeoutEvidence(row, { ...opts, exec }) }),
      agents: [], now, requiredChecks: [gate],
    });
    return { gate, job, before: plan({ confirmed: 0, pending: false }),
      after: plan({ confirmed: 1, pending: false }), rejected: plan({ confirmed: 0, rejected: 1, pending: false }) };
  },
  async run() {
    return Promise.all([
      {},
      { gate: 'test', job: 'test-shard (1)', conclusion: 'FAILURE' },
      { gate: 'test', job: 'test-shard (1)', conclusion: 'CANCELLED' },
      { gate: 'daemon-soak', job: 'soak-shard (1)', conclusion: 'FAILURE' },
      { gate: 'daemon-soak', job: 'soak-shard (1)', conclusion: 'CANCELLED' },
    ].map(options => this.runCase(options)));
  },
  judge(reports) {
    const violations = [];
    for (const { gate, job, before, after, rejected } of reports) {
      if (before.dispatch.length !== 1 || before.dispatch[0].kind !== 'ci-timeout-rerun'
          || before.dispatch[0].timeoutRetry.cap !== 1) violations.push('long cancellation did not get exactly one mechanical rerun');
      for (const [name, plan] of Object.entries({ after, rejected })) {
        const healed = plan.dispatch.length === 1 && plan.dispatch[0].kind === 'ci-heal'
          && plan.dispatch[0].failingRequiredChecks.includes(gate);
        const surfaced = plan.notes.some(note => note.kind === 'blocked-cancelled-rerun-exhausted'
          && note.attempts === 1 && note.cap === 1 && note.text.includes('a person must look'));
        if (!healed && (job === gate || !surfaced)) {
          violations.push(`${gate}/${job}/${name}: exhausted single rerun produced neither a guarded heal nor an operator handoff`);
        }
      }
    }
    return violations;
  },
};
