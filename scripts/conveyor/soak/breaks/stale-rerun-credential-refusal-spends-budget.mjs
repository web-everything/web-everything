/** #7685: a review App credential refusal spent the sole stale rerun before the worker could send it. */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dispatchTimeoutRetry, timeoutGithubEffects } from '../../../operations/ci-heal-pr-dispatch.mjs';
import { executeOwedCiReruns } from '../../owed-ci-rerun-executor.mjs';
import { readTimeoutBudget, timeoutKey } from '../../timeout-retry-state.mjs';
import { planReconcile } from '../../reconcile-core.mjs';

export default {
  id: 'stale-rerun-credential-refusal-spends-budget',
  title: 'a review credential refusal leaves the stale rerun owed to the worker',
  card: 'MQ-GATE-RERUN-ON-MAIN-GREEN',
  fixedBy: { sha: 'HEAD', where: 'review-daemon', paths: [
    'scripts/operations/ci-heal-pr-dispatch.mjs', 'scripts/conveyor/owed-ci-rerun-executor.mjs',
  ] },
  fixPresent(root) {
    const source = readFileSync(join(root, 'scripts/operations/ci-heal-pr-dispatch.mjs'), 'utf8');
    return source.includes('credential-refused') && source.includes('credentialRefused');
  },
  async run({ dir = mkdtempSync(join(tmpdir(), 'stale-credential-replay-')) } = {}) {
    try {
      const repo = 'fixture/credential-replay';
      const head = 'ac0b2d2d'.padEnd(40, '0');
      const now = Date.parse('2026-11-30T00:43:08Z');
      const target = { run: 46327470982, job: 141549475234, attempt: 1 };
      const evidence = { eligible: true, repo, pr: 7685, head, signature: 'main-pending-hold',
        infraCancelled: true, variant: 'stale-ci-rerun', cap: 1, jobs: [target] };
      let worker = false;
      const calls = [];
      const exec = (command, args) => {
        calls.push({ command, args: [...args], worker });
        if (command !== 'gh') throw new Error('unexpected executable');
        const prefix = `repos/${repo}`;
        const endpoint = args.at(-1);
        if (args.includes('POST') && endpoint === `${prefix}/actions/runs/${target.run}/rerun-failed-jobs`) {
          if (!worker) throw Object.assign(new Error('integration refused'), {
            stderr: 'gh: Resource not accessible by integration (HTTP 403)',
          });
          return 'HTTP/2.0 201 Created\n\n';
        }
        if (endpoint === `${prefix}/pulls/${evidence.pr}`) return JSON.stringify({ state: 'open', head: { sha: head } });
        if (endpoint === `${prefix}/actions/jobs/${target.job}`) return JSON.stringify({ id: target.job, run_id: target.run,
          run_attempt: 1, status: 'completed', conclusion: 'failure' });
        if (endpoint === `${prefix}/actions/runs/${target.run}`) return JSON.stringify({ id: target.run,
          head_sha: head, run_attempt: 1, repository: { full_name: repo } });
        throw new Error(`unexpected fake GitHub call: ${JSON.stringify(args)}`);
      };
      const opts = { dir, root: dir, repo, now: () => now, effects: timeoutGithubEffects({ exec }) };
      const first = await executeOwedCiReruns({ rows: [{ kind: 'ci-timeout-rerun', prNumber: evidence.pr, timeoutRetry: evidence }],
        repo, root: dir, max: 1, checkStaleness: () => ({ fresh: true }),
        dispatchRetry: (entry, executorOpts) => dispatchTimeoutRetry(entry, { ...opts, ...executorOpts }) });
      const afterReview = readTimeoutBudget({ ...evidence, dir, now });
      const plan = planReconcile({ repo: 'we', now, requiredChecks: ['merge-gate'], staleCiRerun: 'once-per-head',
        prs: [{ number: evidence.pr, state: 'OPEN', headRefOid: head, headRefName: 'lane/credential-fixture',
          labels: [], comments: [], mainGreenNow: { red: false, sha: 'b'.repeat(40) },
          statusCheckRollup: [{ name: 'merge-gate', status: 'COMPLETED', conclusion: 'FAILURE' }],
          owedCiRerunRetry: evidence, timeoutRetryBudget: afterReview }] });
      const row = plan.dispatch.find(entry => entry.kind === 'ci-timeout-rerun' && entry.variant === 'stale-ci-rerun');
      worker = true;
      const second = row ? await dispatchTimeoutRetry(row.timeoutRetry, { ...opts, caller: 'ci-heal' }) : null;
      return { first, afterReview, planned: Boolean(row), second, calls,
        budget: readTimeoutBudget({ ...evidence, dir, now }),
        requests: JSON.parse(readFileSync(join(dir, `${timeoutKey(evidence)}.json`), 'utf8')).requests };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  },
  judge(report) {
    const violations = [];
    if (report.first.refused[0]?.reason !== 'retry-credential-refused') violations.push('review credential refusal was not classified');
    if (report.afterReview.rejected !== 0) violations.push('review credential refusal spent the planner budget');
    if (!report.planned) violations.push('stale rerun was no longer owed after the credential refusal');
    if (report.second?.status !== 'requested') violations.push('worker did not request the owed rerun');
    if (report.budget.rejected !== 0 || report.budget.confirmed !== 1 || report.budget.pending || report.budget.excused !== 1) violations.push('worker did not confirm the sole retry');
    if (report.requests[0]?.credentialRefused !== true || report.requests[0]?.credentialRefusedBy !== 'review-daemon'
        || Object.hasOwn(report.requests[0], 'released')) violations.push('review refusal lacks its latch record or was released');
    if (report.requests[1]?.status !== 'confirmed') violations.push('worker confirmation was not persisted');
    return violations;
  },
};
