// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { prestagePorts } from './fixtures/merge-ai-prs-fake-ports.mjs';
import { runInProcess } from './fixtures/merge-ai-prs-cli-harness.mjs';
import { createPrestageWorld } from './fixtures/merge-ai-prs-prestage-world.mjs';
import { createMqFailureRouteQueue, createDrainMqFailureRecoveryIo, routeMqFailureOnHold } from '../lib/drain-mq-failure-recovery-io.mjs';
import { buildSkipReasons, formatSkipReasonsLine } from '../lib/drain-skip-reasons.mjs';
import { parseDrainSkips } from '../operations/pr-sweep-io.mjs';
import { assessPrSweep } from '../operations/pr-sweep-core.mjs';
import { classifyStall } from '../conveyor/pr-stall-classify.mjs';
import { createMqSameHeadRefreshOptions } from '../lib/drain-queue-safety.mjs';
vi.mock('node:child_process', async () => (await import('./fixtures/merge-ai-prs-cli-harness.mjs')).childProcessMock);
vi.setConfig({ testTimeout: 120_000 });
const head = 'a'.repeat(40), group = 'b'.repeat(40), repo = 'web-everything/web-everything';
const event = { __typename: 'RemovedFromMergeQueueEvent', reason: 'failed_checks', createdAt: '2026-11-28T18:00:00Z',
  beforeCommit: { oid: group, parents: { nodes: [{ oid: 'c'.repeat(40) }, { oid: head }] } } };
const guard = { hold: true, cause: 'head-failed', line: 'mq-same-head-failed: #42 held' };
let routeMode = 'published';

async function holdSiteFixture(callback, authorization = 'allowed', sharedIo) {
  const { main } = await import('../merge-ai-prs.mjs');
  const helper = main.toString().match(/  function enqueueWithSameHeadGuard[^]*?\n  }/)[0].trim().replace(/__vite_ssr_import_\d+__\./g, '');
  let claimed = false, guardReads = 0;
  const io = sharedIo ?? {
    ledger: { claim: vi.fn(() => { if (claimed) return { claimed: false }; claimed = true; return { claimed: true }; }) },
    readTimeline: vi.fn(() => ({ nodes: [event, { __typename: 'AddedToMergeQueueEvent' }, event,
      { __typename: 'AddedToMergeQueueEvent' }, event], hasPreviousPage: false })),
    readPr: vi.fn(() => ({ headRefOid: head, baseRefName: 'main', mergeStateStatus: 'CLEAN' })),
    collectEvidence: vi.fn(() => ({ complete: true, failedJobs: ['soak'], testFiles: ['scripts/conveyor/soak/route.test.mjs'],
      assertions: ['FAIL scripts/conveyor/soak/route.test.mjs > routes', 'AssertionError: expected true'] })),
    readLabels: vi.fn(() => ({ head, complete: true, labels: [] })),
    postComment: vi.fn(() => ({ ok: true })), addLabel: vi.fn(() => ({ ok: true })),
  };
  const enqueueAllowed = vi.fn(() => {
    if (authorization === 'unreadable comments') throw Error('comments unreadable');
    return !['red-team enqueue hold', 'unlicensed human-only workflow edit'].includes(authorization);
  });
  const approvedHeadHold = vi.fn((_candidate, _head, options) => {
    expect(options).toEqual({ strict: true });
    return authorization === 'strict approved-head hold';
  });
  const enqueue = vi.fn(() => ({ enqueued: true }));
  const strategy = { enqueue: vi.fn((_candidate, _head, options) => {
    const decision = options.sameHeadAdmission();
    if (decision.hold) return { enqueued: false, kind: 'mq-same-head-failed', cause: decision.cause, reason: decision.line };
    return enqueue();
  }) };
  const queue = createMqFailureRouteQueue({ io, localRepo: repo, dryRun: false, now: () => 1000 });
  const refresh = vi.fn(args => createMqSameHeadRefreshOptions({ ...args, enqueueAllowed }));
  const run = new Function('DRY_RUN', 'assertCapability', 'localSlug', 'createMqSameHeadRefreshOptions',
    'mqSameHeadRefreshStore', 'mqSameHeadGuard', 'mqFailureRoutes', 'mergeStrategy', 'process', `return (${helper});`)(
    false, () => null, repo, refresh, { claim: vi.fn() }, () => {
      if (callback && ++guardReads % 2 === 1) return { hold: false };
      return guard;
    }, queue, strategy, { stderr: { write: vi.fn() } });
  return { io, enqueueAllowed, approvedHeadHold, enqueue, strategy, queue,
    run: () => run({ num: 42 }, head, {}, approvedHeadHold) };
}

it('spent-retry route publishes once and never releases the hold', async () => {
  for (const callback of [false, true]) {
    let f = await holdSiteFixture(callback);
    for (const pass of [0, 1]) {
      if (pass) f = await holdSiteFixture(callback, 'allowed', f.io);
      const outcome = f.run();
      expect(outcome).toMatchObject({ enqueued: false, kind: 'mq-same-head-failed', cause: 'head-failed' });
      const rows = [{ ...outcome, repo, num: 42, headSha: head, outcome: 'not-enqueued' }];
      await f.queue.complete(rows);
      expect(rows[0].recoveryOutcome.status).toBe(pass === 0 ? 'published' : 'declined');
      const skips = buildSkipReasons({ verdicts: [{ repo, num: 42, decision: 'merge' }], enqueueOutcomes: rows });
      const owner = assessPrSweep({ now: 1000, prs: [{ repo, number: 42, headRefOid: head,
        labels: [{ name: 'ready-to-merge' }, { name: 'review:accepted' }], comments: [] }], drainSkips: skips }).prs[0];
      expect(owner.actor).toBe(pass === 0 ? 'fixer' : 'operator');
      expect(f.io.postComment).toHaveBeenCalledTimes(1);
      expect(f.io.addLabel).toHaveBeenCalledTimes(1);
      expect(f.enqueue).not.toHaveBeenCalled();
      expect(f.strategy.enqueue).toHaveBeenCalledTimes(callback ? 1 : 0);
    }
    // Only the named hermetic read/write ports exist; no update-branch port is available.
    expect(f.io.ledger.claim).toHaveBeenCalledTimes(2);
  }
});

it('route requires refresh authorization at both hold sites', async () => {
  for (const callback of [false, true]) for (const authorization of ['red-team enqueue hold',
    'unlicensed human-only workflow edit', 'strict approved-head hold', 'unreadable comments', 'allowed']) {
    const f = await holdSiteFixture(callback, authorization);
    const outcome = f.run();
    expect(outcome).toMatchObject({ enqueued: false, kind: 'mq-same-head-failed' });
    expect(f.enqueueAllowed).toHaveBeenCalledTimes(1); // synchronous, when the hold is added
    expect(f.approvedHeadHold).toHaveBeenCalledTimes(['strict approved-head hold', 'allowed'].includes(authorization) ? 1 : 0);
    const rows = [{ ...outcome, repo, num: 42, headSha: head, outcome: 'not-enqueued' }];
    await f.queue.complete(rows);
    const allowed = authorization === 'allowed';
    expect(rows[0].recoveryOutcome.status).toBe(allowed ? 'published' : 'declined');
    if (!allowed) expect(rows[0].reason).toContain('refresh authorization refused or unreadable (red-team, workflow/human licence or approved-head); hold retained; operator inspection required');
    expect(f.io.readTimeline).toHaveBeenCalledTimes(allowed ? 1 : 0);
    expect(f.io.readPr).toHaveBeenCalledTimes(allowed ? 3 : 0);
    expect(f.io.ledger.claim).toHaveBeenCalledTimes(allowed ? 1 : 0);
    expect(f.io.postComment).toHaveBeenCalledTimes(allowed ? 1 : 0);
    expect(f.io.addLabel).toHaveBeenCalledTimes(allowed ? 1 : 0);
    expect(f.enqueue).not.toHaveBeenCalled();
    const skips = buildSkipReasons({ verdicts: [{ repo, num: 42, decision: 'merge' }], enqueueOutcomes: rows });
    expect(assessPrSweep({ now: 1000, prs: [{ repo, number: 42, headRefOid: head,
      labels: [{ name: 'ready-to-merge' }, { name: 'review:accepted' }], comments: [] }], drainSkips: skips }).prs[0].actor)
      .toBe(allowed ? 'fixer' : 'operator');
  }
});
const world = createPrestageWorld((argv, opts) => runInProcess(argv, { ...opts,
  env: { ...opts.env, WE_PLATFORM_PREFERENCES_FILE: join(opts.cwd, 'preferences.json') },
  ports: { ...prestagePorts,
  gh(args, env) {
    const pr = JSON.parse(readFileSync(env.PRESTAGE_PR, 'utf8'));
    if (args.some(a => a.includes('comments{totalCount}'))) return { status: 0,
      stdout: JSON.stringify({ data: { repository: { pullRequest: { comments: { totalCount: pr.comments.length } } } } }), stderr: '' };
    // The strategy reads pages with --slurp; shared comment readers request
    // individual JSON/TSV rows. Preserve both gh output contracts.
    if (args.includes('--slurp') && args.some(a => a.includes('/comments'))) return prestagePorts.gh(args, env);
    if (args.includes('--paginate') && args.some(a => a.includes('/comments'))) return { status: 0,
      stdout: pr.comments.map((c, i) => args.some(a => a.includes('@tsv'))
        ? [c.body.replaceAll('\\', '\\\\').replaceAll('\n', '\\n').replaceAll('\t', '\\t'),
          c.createdAt, c.author.login, `IC_fixture_${i}`, `https://example.test/comment/${i}`].join('\t')
        : JSON.stringify({ ...c, id: `IC_fixture_${i}`, url: `https://example.test/comment/${i}` })).join('\n'), stderr: '' };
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
  git(args, env) {
    if (args.includes('ls-tree') && args.includes('.lane-manifest.json')) return { status: 0, stdout: '', stderr: '' };
    return prestagePorts.git(args, env);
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
      false, () => null, repo, () => ({ refresh: refreshed, allow: () => true }), {}, guardRead, queue, strategy, { stderr: { write: log } });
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
