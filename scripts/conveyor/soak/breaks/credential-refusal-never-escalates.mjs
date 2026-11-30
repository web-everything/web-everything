/** A refused review credential must leave a bounded worker opportunity, then a visible human hold. */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dispatchTimeoutRetry, timeoutGithubEffects } from '../../../operations/ci-heal-pr-dispatch.mjs';
import { executeOwedCiReruns } from '../../owed-ci-rerun-executor.mjs';
import { readTimeoutBudget, timeoutKey } from '../../timeout-retry-state.mjs';
import { planReconcile } from '../../reconcile-core.mjs';

export default {
  id: 'credential-refusal-never-escalates',
  title: 'an unanswered credential refusal escalates instead of re-planning forever',
  card: 'MQ-GATE-RERUN-LATCH-ALL-CALLERS',
  fixedBy: { sha: 'HEAD', where: 'review-daemon', paths: [
    'scripts/conveyor/timeout-retry-state.mjs', 'scripts/operations/ci-heal-pr-dispatch.mjs',
    'scripts/conveyor/reconcile-core.mjs',
  ] },
  fixPresent(root) {
    const state = readFileSync(join(root, 'scripts/conveyor/timeout-retry-state.mjs'), 'utf8');
    const dispatch = readFileSync(join(root, 'scripts/operations/ci-heal-pr-dispatch.mjs'), 'utf8');
    const planner = readFileSync(join(root, 'scripts/conveyor/reconcile-core.mjs'), 'utf8');
    return state.includes('credentialBlocked') && state.includes('CREDENTIAL_EXCUSE_WINDOW_MS')
      && dispatch.includes('credentialRefusedBy') && planner.includes('credentialBlocked');
  },
  async run({ dir = mkdtempSync(join(tmpdir(), 'credential-escalation-')) } = {}) {
    try {
      const repo = 'fixture/credential-escalation';
      const head = 'a'.repeat(40);
      const at = Date.parse('2026-11-30T00:43:08Z');
      const target = { run: 101, job: 202, attempt: 1 };
      const evidence = { eligible: true, repo, pr: 7685, head, signature: 'stale-fixture',
        infraCancelled: true, variant: 'stale-ci-rerun', cap: 1, jobs: [target] };
      const calls = [];
      const exec = (command, args) => {
        calls.push({ command, args: [...args] });
        if (command !== 'gh') throw new Error('unexpected executable');
        const prefix = `repos/${repo}`;
        const endpoint = args.at(-1);
        if (args.includes('POST') && endpoint === `${prefix}/actions/runs/${target.run}/rerun-failed-jobs`) {
          throw Object.assign(new Error('integration refused'), { stderr: 'gh: Resource not accessible by integration (HTTP 403)' });
        }
        if (endpoint === `${prefix}/pulls/${evidence.pr}`) return JSON.stringify({ state: 'open', head: { sha: head } });
        if (endpoint === `${prefix}/actions/jobs/${target.job}`) return JSON.stringify({ id: target.job, run_id: target.run,
          run_attempt: 1, status: 'completed', conclusion: 'failure' });
        if (endpoint === `${prefix}/actions/runs/${target.run}`) return JSON.stringify({ id: target.run,
          head_sha: head, run_attempt: 1, repository: { full_name: repo } });
        throw new Error(`unexpected fake GitHub call: ${JSON.stringify(args)}`);
      };
      const first = await executeOwedCiReruns({ rows: [{ kind: 'ci-timeout-rerun', prNumber: evidence.pr, timeoutRetry: evidence }],
        repo, root: dir, max: 1, checkStaleness: () => ({ fresh: true }),
        dispatchRetry: (entry, opts) => dispatchTimeoutRetry(entry, { ...opts, dir, root: dir,
          now: () => at, effects: timeoutGithubEffects({ exec }) }) });
      const replan = minutes => {
        const now = at + minutes * 60_000;
        const budget = readTimeoutBudget({ ...evidence, dir, now });
        const plan = planReconcile({ repo: 'we', now, agents: [], requiredChecks: ['test'], staleCiRerun: 'once-per-head',
          mainRedWindows: [], prs: [{ number: evidence.pr, state: 'OPEN', headRefOid: head,
            headRefName: 'lane/credential-fixture', labels: [], comments: [], mainGreenNow: { red: false, sha: 'b'.repeat(40) },
            statusCheckRollup: [{ name: 'test', status: 'COMPLETED', conclusion: 'FAILURE' }],
            owedCiRerunRetry: evidence, timeoutRetryBudget: budget }] });
        return { budget, plan };
      };
      return { first, young: replan(10), old: replan(31), calls,
        requests: JSON.parse(readFileSync(join(dir, `${timeoutKey(evidence)}.json`), 'utf8')).requests };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  },
  judge(report) {
    const violations = [];
    if (report.first.refused[0]?.reason !== 'retry-credential-refused') violations.push('review credential refusal was not classified');
    const record = report.requests[0];
    if (record?.status !== 'rejected' || record.credentialRefused !== true || record.credentialRefusedBy !== 'review-daemon'
        || Object.hasOwn(record, 'released')) violations.push('sent refusal lacks its named latch record or was released');
    if (report.calls.filter(call => call.args.includes('POST')).length !== 1) violations.push('replay did not send exactly one request');
    if (!report.young.plan.dispatch.some(row => row.kind === 'ci-timeout-rerun' && row.variant === 'stale-ci-rerun')) {
      violations.push('young refusal did not leave the worker rerun owed');
    }
    if (report.young.budget.rejected !== 0 || report.young.budget.excused !== 1) violations.push('young refusal was not excused once');
    if (!report.old.budget.credentialBlocked || report.old.budget.rejected !== 1) violations.push('old unanswered refusal was not blocked and counted');
    if (report.old.plan.dispatch.some(row => ['ci-timeout-rerun', 'ci-heal'].includes(row.kind))) violations.push('blocked head still planned a rerun or heal');
    const refusal = report.old.plan.refusals.find(row => row.kind === 'ci-heal-escalated' && row.prNumber === 7685);
    if (!refusal?.why.includes('review-daemon') || !refusal?.why.includes('actions: write')) violations.push('human hold lacks the caller and required permission');
    if (!report.old.plan.notes.some(row => row.kind === 'timeout-retry-needs-human' && row.prNumber === 7685
        && row.text === refusal?.why)) violations.push('human hold was not surfaced in the planner note');
    return violations;
  },
};
