import { describe, it, expect, vi } from 'vitest';
import { appendFileSync } from 'node:fs';
import { prestagePorts } from './fixtures/merge-ai-prs-fake-ports.mjs';
import { runInProcess } from './fixtures/merge-ai-prs-cli-harness.mjs';
import { createPrestageWorld } from './fixtures/merge-ai-prs-prestage-world.mjs';
import { createMqFailureRouteQueue, createDrainMqFailureRecoveryIo, routeMqFailureOnHold } from '../lib/drain-mq-failure-recovery-io.mjs';
import { buildSkipReasons, formatSkipReasonsLine } from '../lib/drain-skip-reasons.mjs';
import { parseDrainSkips } from '../operations/pr-sweep-io.mjs';
import { assessPrSweep } from '../operations/pr-sweep-core.mjs';
import { classifyStall } from '../conveyor/pr-stall-classify.mjs';
vi.mock('node:child_process', async () => (await import('./fixtures/merge-ai-prs-cli-harness.mjs')).childProcessMock);
vi.setConfig({ testTimeout: 120_000 });
const head = 'a'.repeat(40), group = 'b'.repeat(40), repo = 'web-everything/web-everything';
const event = { __typename: 'RemovedFromMergeQueueEvent', reason: 'failed_checks', createdAt: '2026-11-28T18:00:00Z',
  beforeCommit: { oid: group, parents: { nodes: [{ oid: 'c'.repeat(40) }, { oid: head }] } } };
const guard = { hold: true, cause: 'head-failed', line: 'mq-same-head-failed: #42 held' };
let routeMode = 'published';
const world = createPrestageWorld((argv, opts) => runInProcess(argv, { ...opts, ports: { ...prestagePorts,
  gh(args, env) {
    const endpoint = args.find(a => a.startsWith('repos/')) || '';
    let result;
    if (endpoint.includes('/actions/runs?event=merge_group')) result = { total_count: 1, workflow_runs: [{ id: 701, event: 'merge_group', head_sha: group,
      head_branch: `gh-readonly-queue/main/pr-42-${head}`, conclusion: 'failure' }] };
    if (endpoint.includes('/actions/runs/701/jobs?')) result = { total_count: 1, jobs: [{ id: 901, name: 'soak', status: 'completed', conclusion: 'failure' }] };
    if (endpoint.endsWith('/actions/jobs/901/logs')) result = 'FAIL scripts/conveyor/soak/route.test.mjs > routes\nAssertionError: expected true';
    if (endpoint.includes('/compare/')) result = { status: 'ahead', behind_by: 0 };
    if (args.includes('POST') && endpoint.endsWith('/labels')) result = [{ name: 'mq-failure-recovery' }];
    if (args[0] === 'pr' && args[1] === 'comment') result = '';
    if (routeMode === 'declined' && endpoint.includes('/actions/runs?event=merge_group')) result = { total_count: 0, workflow_runs: [] };
    if (routeMode === 'timeout' && endpoint.includes('/actions/runs?event=merge_group')) vi.setSystemTime(new Date(Date.now() + 30_000));
    if (routeMode === 'partial' && args.includes('POST') && endpoint.endsWith('/labels')) {
      appendFileSync(env.PRESTAGE_LOG, JSON.stringify(args) + '\n');
      return { status: 1, stdout: '', stderr: 'fixture label publication failed' };
    }
    if (result !== undefined) {
      appendFileSync(env.PRESTAGE_LOG, JSON.stringify(args) + '\n');
      return { status: 0, stdout: typeof result === 'string' ? result : JSON.stringify(result), stderr: '' };
    }
    return prestagePorts.gh(args, env);
  },
} }));

it('routes both confirmed hold sites without enqueue or refresh', async () => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-28T19:00:00Z'));
  try {
    for (const callback of [false, true]) for (const mode of ['published', 'declined', 'partial', 'timeout', 'unknown']) {
      routeMode = mode;
      const unknown = mode === 'unknown';
      await world(async ({ pr, run }) => {
        pr.mergeStateStatus = 'CLEAN'; pr.statusCheckRollup[0].status = 'COMPLETED'; pr.statusCheckRollup[0].conclusion = 'SUCCESS';
        pr.mqTimeline = [structuredClone(event)]; pr.mqTimelineErrors = unknown;
        pr.inQueue = callback; pr.loseQueueAfterAdmission = callback;
        const next = await run();
        expect(next.report.enqueueOutcomes).toMatchObject([{ kind: 'mq-same-head-failed', outcome: 'not-enqueued', cause: unknown ? 'unknown' : 'head-failed' }]);
        expect(next.calls.some(a => a.includes('update-branch') || a.some(x => x.includes('enqueuePullRequest')))).toBe(false);
        const row = next.report.skipReasons.find(r => r.num === 42);
        expect(row).toMatchObject({ kind: 'mq-same-head-failed', source: 'enqueueOutcomes' });
        if (unknown) expect(row.recoveryOutcome).toBeUndefined();
        else expect(row.recoveryOutcome, next.stderr).toEqual({ version: 1, head, status: mode });
        const parsed = parseDrainSkips(next.stderr);
        expect(parsed.rows).toContainEqual(row);
        const owned = assessPrSweep({ now: Date.now(), prs: [{ ...pr, repo, updatedAt: '2026-11-28T16:00:00Z' }], drainSkips: parsed.rows }).prs[0];
        expect(owned.actor).toBe(mode === 'published' ? 'fixer' : 'operator');
        expect(classifyStall({ row: owned, head })?.lane).toBe(mode === 'published' ? 'system' : 'operator');
        expect(next.calls.filter(a => a[0] === 'pr' && a[1] === 'comment' && a[a.indexOf('--body-file') + 1] === '-')).toHaveLength(['published', 'partial'].includes(mode) ? 1 : 0);
      }, { slug: repo });
    }
  } finally { routeMode = 'published'; vi.useRealTimers(); }
});

it('route and pass deadlines retain operator-owned hold', async () => {
  let time = 1000;
  const now = () => time, exec = vi.fn((_file, _args, opts) => {
    expect(opts.timeout).toBeLessThanOrEqual(30_000);
    expect(opts.throttle.deadlineMs).toBeLessThanOrEqual(61_000);
    time += opts.timeout;
    throw Object.assign(Error('fixture timeout'), { code: 'ETIMEDOUT' });
  });
  const ledger = { claim: vi.fn() }, io = createDrainMqFailureRecoveryIo({ exec, ledger, now });
  const queue = createMqFailureRouteQueue({ now, io, dryRun: false, log: vi.fn() });
  const rows = [42, 43, 44].map(num => ({ num, repo, headSha: head, kind: 'mq-same-head-failed', outcome: 'not-enqueued', reason: guard.line }));
  for (const r of rows) queue.add({ repo, pr: r.num, head, guard });
  await queue.complete(rows);
  expect(exec).toHaveBeenCalledTimes(2); expect(time).toBe(61_000); expect(ledger.claim).not.toHaveBeenCalled();
  expect(rows.every(r => r.recoveryOutcome.status === 'timeout' && r.reason.includes('mq-failure-recovery:'))).toBe(true);
  exec.mockClear();
  const dry = createMqFailureRouteQueue({ now, io, dryRun: true, log: vi.fn() });
  dry.add({ repo, pr: 42, head, guard }); await dry.complete(rows);
  expect(exec).not.toHaveBeenCalled(); expect(ledger.claim).not.toHaveBeenCalled();
});

it('emitted recovery outcome survives parsing into both ownership consumers', async () => {
  const now = Date.parse('2026-11-28T19:00:00Z');
  for (const site of ['immediate', 'callback']) for (const status of ['published', 'declined', 'partial', 'timeout', undefined, 'malformed', 'wrong-head']) {
    const outcome = status && { version: 1, head: status === 'wrong-head' ? 'f'.repeat(40) : head, status: status === 'wrong-head' ? 'published' : status };
    const enqueued = { repo, num: 42, headSha: head, outcome: 'not-enqueued', kind: 'mq-same-head-failed', reason: `${guard.line}; mq-failure-recovery: ${site}`, recoveryOutcome: outcome };
    const rows = buildSkipReasons({ verdicts: [{ repo, num: 42, decision: 'merge' }], enqueueOutcomes: [enqueued] });
    const parsed = parseDrainSkips(formatSkipReasonsLine(rows));
    expect(parsed.rows[0].recoveryOutcome).toEqual(outcome);
    const pr = { repo, number: 42, headRefOid: head, labels: [{ name: 'ready-to-merge' }, { name: 'review:accepted' }], comments: [],
      statusCheckRollup: [], updatedAt: '2026-11-28T17:00:00Z' };
    const row = assessPrSweep({ now, prs: [pr], drainSkips: parsed.rows, liveJobs: [] }).prs[0];
    expect(row.actor).toBe(status === 'published' ? 'fixer' : 'operator');
    const classified = classifyStall({ row, head });
    expect(classified.lane).toBe(status === 'published' ? 'system' : 'operator');
  }
});


it('the extracted helper injects guard, route work, refresh options and strategy at both hold sites', async () => {
  const { main } = await import('../merge-ai-prs.mjs');
  const helper = main.toString().match(/  function enqueueWithSameHeadGuard[^]*?\n  }/)[0].trim().replace(/__vite_ssr_import_\d+__\./g, '');
  for (const callback of [false, true]) for (const cause of ['head-failed', 'unknown']) {
    const pending = [], log = vi.fn(), refreshed = vi.fn();
    const queue = createMqFailureRouteQueue({ dryRun: false, now: () => 1000, log,
      io: { readTimeline: async () => { pending.push('read'); return { error: 'fixture unknown' }; } } });
    const guardRead = vi.fn(opts => {
      expect(opts.suppressRefreshOnHeadFailure).toBe(true);
      if (callback && opts.allowAlreadyQueued !== false) return { hold: false };
      return { ...guard, cause };
    });
    const strategy = { enqueue: vi.fn((_c, _h, options) => {
      const decision = options.sameHeadAdmission();
      return { enqueued: false, kind: 'mq-same-head-failed', cause: decision.cause, reason: decision.line };
    }) };
    const run = new Function('DRY_RUN', 'assertCapability', 'localSlug', 'createMqSameHeadRefreshOptions',
      'mqSameHeadRefreshStore', 'mqSameHeadGuard', 'mqFailureRoutes', 'mergeStrategy', 'process', `return (${helper});`)(
      false, () => null, repo, () => ({ refresh: refreshed }), {}, guardRead, queue, strategy, { stderr: { write: log } });
    const result = run({ num: 42, repo }, head, {}, () => false);
    expect(result).toMatchObject({ enqueued: false, kind: 'mq-same-head-failed', cause });
    expect(strategy.enqueue).toHaveBeenCalledTimes(callback ? 1 : 0);
    expect(refreshed).not.toHaveBeenCalled();
    expect(pending).toEqual([]);
    const rows = [{ ...result, repo, num: 42, headSha: head }];
    await queue.complete(rows);
    expect(pending).toHaveLength(cause === 'head-failed' ? 1 : 0);
  }
});


it('prestage emits a completed publication outcome before its early return', async () => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-28T19:00:00Z'));
  try {
    await world(async ({ pr, run }) => {
      expect((await run()).stderr).toContain('eligible=true');
      pr.mergeStateStatus = 'CLEAN'; pr.statusCheckRollup[0].status = 'COMPLETED'; pr.statusCheckRollup[0].conclusion = 'SUCCESS';
      pr.mqTimeline = [structuredClone(event)];
      const result = await run(true);
      expect(result.report.prestaged).toBe(true);
      expect(parseDrainSkips(result.stderr).rows[0]).toMatchObject({ kind: 'mq-same-head-failed', source: 'enqueueOutcomes',
        recoveryOutcome: { version: 1, head, status: 'published' } });
      expect(result.calls.some(a => a.includes('update-branch') || a.some(x => x.includes('enqueuePullRequest')))).toBe(false);
    }, { slug: repo });
  } finally { vi.useRealTimers(); }
});
