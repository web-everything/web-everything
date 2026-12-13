// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMqFailureLedger } from '../mq-failure-ledger.mjs';
import { collectMqFailureEvidence, classifyMqFailureEvidence } from '../mq-failure-evidence.mjs';
import { drainMqFailureRecovery } from '../drain-mq-failure-recovery.mjs';
import { parseMqFailureRoute } from '../mq-failure-route.mjs';
import { admitMqFailureRoute } from '../../conveyor/mq-failure-intake.mjs';

const H = 'a'.repeat(40), M = 'b'.repeat(40), H2 = 'c'.repeat(40);
const T0 = Date.parse('2026-11-30T12:00:00Z'), HOUR = 3_600_000;
const identity = { repo: 'fixture/decline', pr: 7754, head: H };
const date = ms => new Date(ms).toISOString();
const realLog = 'FAIL tests/widget.test.mjs > retains state\nAssertionError: expected true\n';
const infraLog = 'The runner has lost communication with the server.\n##[error]Process completed with exit code 1.\n';
const completed = (extra = {}) => ({ id: 1, name: 'unit', head_sha: M, status: 'completed', conclusion: 'failure',
  started_at: date(T0 - 120_000), completed_at: date(T0 + 1000),
  details_url: `https://github.com/${identity.repo}/actions/runs/800/job/31`, ...extra });
const removal = (createdAt = date(T0), commit = M) => ({ __typename: 'RemovedFromMergeQueueEvent',
  reason: 'failed_checks', createdAt, beforeCommit: { oid: commit, parents: { nodes: [{ oid: H2 }, { oid: H }] } } });
const unknown = () => ({ failedJobs: [], assertions: [], testFiles: [], complete: false });
const real = () => ({ failedJobs: ['unit'], assertions: ['FAIL tests/widget.test.mjs > retains state'],
  testFiles: ['tests/widget.test.mjs'], complete: true });
let safety, routeIo, root, worlds;

async function loadFreshPass() {
  vi.resetModules();
  const policy = await import('../policy-cascade.mjs');
  const settings = await import('../settings-files.mjs');
  vi.spyOn(settings, 'readSettings').mockReturnValue({ drain: {} });
  // Pin all policy layers; no checkout, operator override or host settings enter this world.
  vi.spyOn(policy, 'cascadePolicy').mockImplementation((_name, _tool, options) =>
    ({ value: { ...options.standard }, sources: {}, invalid: [] }));
  safety = await import('../drain-queue-safety.mjs');
  routeIo = await import('../drain-mq-failure-recovery-io.mjs');
}
beforeEach(async () => {
  worlds = [];
  root = mkdtempSync(join(tmpdir(), 'mq-decline-'));
  vi.spyOn(process, 'cwd').mockReturnValue(root);
  vi.useFakeTimers(); vi.setSystemTime(T0);
  await loadFreshPass();
});
afterEach(() => {
  try { for (const f of worlds) f.assertIo(); }
  finally {
    vi.restoreAllMocks(); vi.useRealTimers();
    rmSync(root, { recursive: true, force: true });
  }
});

function world() {
  let ledgerState = {};
  const ledger = createMqFailureLedger({ io: { atomicUpdate(update) {
    const next = update(structuredClone(ledgerState)); ledgerState = next.state; return next.result;
  } } });
  const f = { now: T0, events: [removal()], checks: [completed()], labels: ['ready-to-merge'],
    head: H, mergeState: 'CLEAN', evidence: unknown(), log: vi.fn(), calls: [], publications: [],
    refreshKeys: new Set(), ledger, ledgerState: () => ledgerState, refreshStates: [], posted: [],
    collectorCalls: 0, unexpected: [] };
  f.store = { has: vi.fn(key => f.refreshKeys.has(key)), claim: vi.fn(key => {
    if (f.refreshKeys.has(key)) return false;
    f.refreshKeys.add(key); return true;
  }) };
  f.allow = vi.fn(() => {
    f.log('policy · drainWorkflowEditHuman=off (standard)');
    f.log('human-only approvalLicensesEnqueue=true (standard)');
    return f.allowed !== false;
  });
  f.exec = vi.fn((file, args, options) => {
    f.calls.push(args);
    if (file !== 'gh') throw new Error('Unexpected process');
    expect(options.timeout).toBeGreaterThan(0); expect(options.maxBuffer).toBeGreaterThan(0);
    const endpoint = args.find(arg => arg.startsWith(`repos/${identity.repo}/`)) ?? '';
    if (args.some(arg => arg.includes('isInMergeQueue'))) return JSON.stringify({ data: { repository: {
      pullRequest: { headRefOid: H, isInMergeQueue: false } } } });
    if (args.some(arg => arg.includes('timelineItems'))) return JSON.stringify({ data: { repository: {
      pullRequest: { timelineItems: { nodes: f.events, pageInfo: { hasPreviousPage: false } } } } } });
    if (args.includes('PUT')) {
      expect(args).toContain(`expected_head_sha=${H}`);
      if (f.putError) throw f.putError;
      if (f.head !== H) throw new Error('expected_head_sha mismatch (HTTP 422)');
      if (f.moveOnPut) f.head = H2;
      return '{}';
    }
    if (args.includes('POST')) {
      expect(endpoint).toMatch(/\/actions\/runs\/\d+\/rerun-failed-jobs$/);
      f.posted.push(endpoint);
      const error = f.postErrors?.[f.posted.length - 1];
      if (error) throw error;
      return '';
    }
    if (args.includes('mergeStateStatus,headRefOid,statusCheckRollup')) {
      const state = f.refreshStates.shift() ?? f.mergeState;
      return JSON.stringify({ headRefOid: f.head, mergeStateStatus: state,
        statusCheckRollup: [{ name: 'unit', status: 'COMPLETED', conclusion: 'SUCCESS' }] });
    }
    if (args.includes('--required')) return JSON.stringify([{ name: 'unit', bucket: 'pass' }]);
    if (args.includes('labels,headRefOid')) {
      if (f.labelError) throw f.labelError;
      return JSON.stringify({ headRefOid: f.labelHead ?? f.head, labels: f.labels });
    }
    if (args.includes('mergeStateStatus,headRefOid')) return JSON.stringify({ headRefOid: f.head, mergeStateStatus: f.mergeState });
    if (endpoint.includes('/check-runs')) {
      if (f.historyError) throw new Error('history unavailable');
      return f.historyPage ? f.historyPage(endpoint) : JSON.stringify({ total_count: f.checks.length, check_runs: f.checks });
    }
    if (/\/actions\/jobs\/\d+\/logs$/.test(endpoint)) return realLog;
    if (endpoint.includes('/actions/workflows/ci.yml/runs?')) {
      if (f.mainError) throw new Error('main history unavailable');
      return JSON.stringify({ total_count: f.mainRuns?.length ?? 0, workflow_runs: f.mainRuns ?? [] });
    }
    f.unexpected.push(args); throw new Error(`Unported fixture IO: ${args.join(' ')}`);
  });
  f.collect = vi.fn(async () => { f.collectorCalls++; if (f.evidenceError) throw f.evidenceError; return f.evidence; });
  f.io = { ledger, readTimeline: async () => ({ nodes: f.events, hasPreviousPage: false }),
    readPr: vi.fn(async () => ({ headRefOid: f.head, mergeStateStatus: f.mergeState,
      baseRefName: 'main', state: 'OPEN', isDraft: false })),
    collectEvidence: (...args) => f.collect(...args),
    readLabels: async () => {
      if (f.labelError) throw f.labelError;
      return { head: f.labelHead ?? f.head, complete: true, labels: f.labels };
    },
    postComment: async ({ body }) => { if (f.beforeComment) await f.beforeComment(); f.publications.push({ body }); },
    addLabel: async ({ label }) => { f.publications.push({ label }); },
  };
  f.guard = ({ routeFirstFailure = true, refresh = true, now = f.now } = {}) => safety.mqSameHeadGuard({ ...identity,
    exec: f.exec, log: f.log, now, dryRun: false, readFreeze: () => ({ frozen: false }),
    quarantine: { readList: () => ({ ok: false, error: 'fixture has no quarantine' }), now: () => now },
    refresh: refresh ? { store: f.store, allow: f.allow } : undefined, routeFirstFailure });
  f.route = (guard, extra = {}) => routeIo.routeMqFailureOnHold({ ...identity, guard,
    io: f.io, dryRun: false, authorize: () => true, now: f.now, log: f.log, ...extra });
  f.puts = () => f.calls.filter(args => args.includes('PUT'));
  f.lines = () => f.log.mock.calls.map(([line]) => line);
  f.slot = () => ledgerState[JSON.stringify([identity.repo, identity.pr, H, 'route'])];
  f.assertIo = () => expect(f.unexpected).toEqual([]);
  worlds.push(f);
  return f;
}

async function collected(logs) {
  return collectMqFailureEvidence({ removal: { ...identity, mergeGroupHead: M }, io: {
    listRuns: async () => ({ runs: [{ id: 46803873744, event: 'merge_group', conclusion: 'failure', head_sha: M,
      head_branch: `gh-readonly-queue/main/pr-${identity.pr}-${H2}` }], complete: true, nextPage: null }),
    isAncestor: async () => true,
    listJobs: async () => ({ jobs: logs.map((_, i) => ({ id: i + 1, name: 'unit', conclusion: 'failure' })), complete: true, nextPage: null }),
    readJobLog: async ({ jobId }) => ({ text: logs[jobId - 1], complete: true }),
  } });
}

describe('decline ownership marker outcomes', () => {
  const state = (f, kinds) => expect(f.ledgerState()).toEqual(Object.fromEntries(kinds.map(kind =>
    [JSON.stringify([identity.repo, identity.pr, H, kind]), true])));
  const comments = f => f.publications.filter(value => value.body);
  const writeGuard = (f, arrange) => {
    const guard = f.guard();
    return { ...guard, refreshAfterDecline: args => {
      if (args.phase === 'write') arrange?.();
      return guard.refreshAfterDecline(args);
    } };
  };
  it('W1 decline_marker_then_real_evidence_routes_once', async () => {
    const f = world(), guard = writeGuard(f, () => f.exec.mockImplementationOnce(() => JSON.stringify({ headRefOid: H2 })));
    await f.route(guard); state(f, ['route', 'route-decline']);
    f.evidence = real(); f.log.mockClear();
    expect(await f.route(guard)).toMatchObject({ routed: true }); expect(comments(f)).toHaveLength(1);
    expect(f.lines().some(line => line.includes('held by an earlier exit'))).toBe(false);
    expect(await f.route(guard)).toMatchObject({ routed: false, reason: 'Already routed this head' });
    expect(f.lines().some(line => line.includes('held by an earlier exit'))).toBe(true);
    expect(comments(f)).toHaveLength(1);
  });
  it('W3 decline_put_accepted_writes_no_marker', async () => {
    const f = world(); await f.route(f.guard()); state(f, ['route']); expect(f.puts()).toHaveLength(1);
  });
  it('W4 decline_route_refused_writes_no_marker', async () => {
    const f = world(); await f.ledger.claim({ ...identity, kind: 'route' });
    const claim = vi.spyOn(f.ledger, 'claim'); await f.route(f.guard());
    expect(claim.mock.calls.map(([args]) => args.kind)).toEqual(['route']); state(f, ['route']);
  });
  it('W5 decline_marker_write_throws_fails_closed', async () => {
    const f = world(), claim = f.ledger.claim;
    f.ledger.claim = vi.fn(args => { if (args.kind === 'route-decline') throw new Error('fixture storage unavailable'); return claim(args); });
    await f.route(writeGuard(f, () => f.refreshStates.push('BLOCKED')));
    expect(f.lines().some(line => line.includes('route decline marker not written'))).toBe(true); state(f, ['route']);
    f.evidence = real(); expect(await f.route(f.guard())).toMatchObject({ routed: false }); expect(comments(f)).toHaveLength(0);
  });
  it.each(['transport', '5xx', 'undefined', 'other'])('W6 decline_refresh_ambiguous_writes_no_marker: %s', async mode => {
    const f = world(), guard = f.guard(), claim = vi.spyOn(f.ledger, 'claim');
    if (mode === 'transport') f.putError = Object.assign(new Error('transport'), { stderr: 'error connecting to api.github.com' });
    if (mode === '5xx') f.putError = Object.assign(new Error('server'), { stderr: 'gh: Server Error (HTTP 502)' });
    const offered = ['undefined', 'other'].includes(mode) ? { ...guard, refreshAfterDecline: ({ phase }) =>
      phase === 'check' ? 'ready' : mode === 'other' ? { outcome: 'other' } : undefined } : guard;
    await f.route(offered); state(f, ['route']);
    expect(claim.mock.calls.map(([args]) => args.kind)).toEqual(['route']);
    expect(f.lines()).toContain('mq-failure-recovery: #7754 route decline marker not written: refresh outcome ambiguous');
    f.evidence = real(); expect(await f.route(guard)).toMatchObject({ routed: false }); expect(comments(f)).toHaveLength(0);
  });
  it('W7 decline_blocked_before_write_writes_marker', async () => {
    const f = world(); await f.route(writeGuard(f, () => f.refreshStates.push('BLOCKED')));
    state(f, ['route', 'route-decline']); expect(f.puts()).toHaveLength(0);
  });
  it('W8 decline_put_rejected_writes_marker', async () => {
    const f = world(); f.putError = Object.assign(new Error('rejected'), { stderr: 'gh: Validation Failed (HTTP 422)' });
    await f.route(f.guard()); state(f, ['route', 'route-decline']); expect(f.puts()).toHaveLength(1);
  });
});

describe('MQ-ROUTE-EXIT-1 exit and contract', () => {
  it('a readable incomplete unknown decline gets main refresh in the same call, with ordered logs and fresh reads', async () => {
    const f = world(), guard = f.guard(); f.log.mockClear();
    expect(await f.route(guard)).toMatchObject({ routed: false });
    expect(f.puts()).toHaveLength(1); expect(f.slot()).toBe(true);
    const lines = f.lines().filter(line => /^mq-(failure-recovery|same-head-refresh):/.test(line));
    expect(lines).toEqual([
      `mq-failure-recovery: #7754 Unproven or non-defect evidence; hold retained for operator inspection`,
      `mq-failure-recovery: #7754 evidence head=${H} class=unknown complete=false failureProven=false claim=none failed=0 runs= jobs=`,
      `mq-failure-recovery: #7754 route declined at this head; main refresh offered`,
      `mq-failure-recovery: #7754 route slot claimed for main refresh`,
      `mq-same-head-refresh: #7754 head ${H} — update-branch requested`,
    ]);
    const claim = f.lines().indexOf(lines[3]), put = f.lines().indexOf(lines[4]);
    expect(f.lines().slice(claim + 1, put)).toEqual([
      'policy · drainWorkflowEditHuman=off (standard)', 'human-only approvalLicensesEnqueue=true (standard)',
    ]);
    expect(f.calls.filter(args => args.includes('labels,headRefOid'))).toHaveLength(2);
    expect(f.store.claim).toHaveBeenCalledTimes(1); f.assertIo();
  });
  it('complete infra evidence through the production collector also declines', async () => {
    const f = world(); f.evidence = await collected([infraLog]);
    expect(f.evidence.complete).toBe(true); expect(classifyMqFailureEvidence(f.evidence)).toBe('infra');
    await f.route(f.guard()); expect(f.puts()).toHaveLength(1); f.assertIo();
  });
  it('real evidence through the production collector routes', async () => {
    const f = world(); f.evidence = await collected([realLog]);
    expect(classifyMqFailureEvidence(f.evidence)).toBe('real');
    expect(await f.route(f.guard())).toMatchObject({ routed: true });
    expect(f.puts()).toHaveLength(0); expect(f.publications).toHaveLength(2); f.assertIo();
  });
  it.each(['evidence throw', 'labels throw', 'labels wrong head'])('unreadable evidence or labels are not a decline: %s', async mode => {
    const f = world(), guard = f.guard();
    if (mode === 'evidence throw') f.evidenceError = new Error('unreadable');
    if (mode === 'labels throw') f.labelError = new Error('unreadable');
    if (mode === 'labels wrong head') f.labelHead = H2;
    await f.route(guard);
    expect(f.puts()).toHaveLength(0); expect(f.slot()).toBeUndefined();
    expect(f.lines().filter(line => line.includes('not a decline ('))).toEqual([expect.stringContaining(
      mode === 'evidence throw' ? 'evidence=throw' : mode === 'labels throw' ? 'labels=throw' : 'labels=incomplete')]);
  });
  it.each(['real', 'claim refused', 'claim throws', 'authorization', 'dry run'])('a non-decline gets no refresh: %s', async mode => {
    const f = world(), guard = f.guard(), refresh = vi.fn();
    const offered = { ...guard, refreshAfterDecline: refresh };
    f.evidence = real();
    if (mode === 'claim refused') f.io.ledger = { claim: async () => ({ claimed: false }) };
    if (mode === 'claim throws') f.io.ledger = { claim: async () => { throw new Error('ledger unavailable'); } };
    await f.route(offered, { authorize: () => mode !== 'authorization', dryRun: mode === 'dry run' });
    expect(refresh).not.toHaveBeenCalled(); expect(f.puts()).toHaveLength(0);
  });
  it('refreshAfterDecline property contract', () => {
    const f = world(), guard = f.guard();
    expect(Object.getOwnPropertyDescriptor(guard, 'refreshAfterDecline')).toMatchObject({ enumerable: false, value: expect.any(Function) });
    expect(Object.keys(guard)).toEqual(['hold', 'line']); expect(Object.hasOwn(guard, 'rerunState')).toBe(false);
    expect(guard).toMatchObject({ cause: 'head-failed', routeOffered: true, mainRunId: null });
    for (const name of ['cause', 'routeOffered', 'reason', 'mainRunId']) expect(Object.getOwnPropertyDescriptor(guard, name).enumerable).toBe(false);
    expect(Object.hasOwn(f.guard({ refresh: false }), 'refreshAfterDecline')).toBe(false);
    f.events[0].reason = 'ci_failure';
    expect(Object.hasOwn(f.guard(), 'refreshAfterDecline')).toBe(false);
  });
  it('check phase never writes or claims', () => {
    const f = world(), guard = f.guard();
    expect(guard.refreshAfterDecline({ now: T0, phase: 'check' })).toBe('ready');
    expect(f.puts()).toEqual([]); expect(f.store.claim).not.toHaveBeenCalled(); expect(f.slot()).toBeUndefined();
  });
  it.each([
    ['closed', { state: 'CLOSED' }], ['draft', { isDraft: true }], ['non-main base', { baseRefName: 'release' }],
    ['unknown state', { state: undefined }], ['unknown draft', { isDraft: undefined }],
    ['unknown base', { baseRefName: undefined }], ['unreadable PR', null], ['PR read throws', 'throw'],
  ].flatMap(([name, live]) => ['evidence collection', 'route-slot claim'].map(stage => [name, stage, live])))(
    'exit revalidates live PR eligibility: %s after %s', async (_name, stage, live) => {
      const f = world(), guard = f.guard(), readPr = f.io.readPr.getMockImplementation();
      let changed = false;
      f.io.readPr.mockImplementation(async args => {
        const current = await readPr(args);
        if (!changed) return current;
        if (live === 'throw') throw new Error('PR unavailable');
        return live === null ? null : { ...current, ...live };
      });
      f.collect.mockImplementationOnce(async () => {
        f.collectorCalls++;
        await Promise.resolve();
        if (stage === 'evidence collection') changed = true;
        return f.evidence;
      });
      const claim = f.ledger.claim;
      f.ledger.claim = async args => {
        const result = await claim(args);
        if (result.claimed && stage === 'route-slot claim') changed = true;
        return result;
      };
      const result = await f.route(guard);
      expect(f.puts()).toHaveLength(0); expect(f.publications).toHaveLength(0);
      expect(result).toMatchObject({ routed: false,
        reason: 'MQ recovery evidence or IO unavailable; operator inspection required' });
      expect(f.io.readPr).toHaveBeenCalledTimes(2);
      expect(f.store.claim).not.toHaveBeenCalled(); expect(f.slot()).toBe(true);
      expect(guard.hold).toBe(true);
    });
  it('exit live eligibility revalidation preserves UNSTABLE refresh with green required checks', async () => {
    const f = world(), guard = f.guard();
    f.collect.mockImplementationOnce(async () => {
      f.collectorCalls++; f.mergeState = 'UNSTABLE'; return f.evidence;
    });
    await f.route(guard);
    expect(f.io.readPr).toHaveBeenCalledTimes(2);
    expect(f.calls.filter(args => args.includes('--required'))).toHaveLength(2);
    expect(f.puts()).toHaveLength(1); expect(f.publications).toHaveLength(0);
    expect(f.slot()).toBe(true); expect(guard.hold).toBe(true);
  });
  it('direct route call and fresh guard→queue pass after the PUT collect again but never PUT twice', async () => {
    const f = world(), guard = f.guard();
    await f.route(guard); await f.route(guard);
    const next = f.guard(); expect(next.routeOffered).toBe(true);
    const queue = routeIo.createMqFailureRouteQueue();
    queue.beginPass(); expect(queue.add({ ...identity, guard: next, dryRun: false, authorize: () => true,
      io: f.io, now: T0, log: f.log })).toBe(true);
    await queue.complete();
    expect(f.collectorCalls).toBe(3); expect(f.puts()).toHaveLength(1);
    expect(f.lines()).toContain(`mq-same-head-refresh: #7754 head ${H} — skipped (already requested)`);
  });
  it('a route label left on the PR does not block a later exit refresh', async () => {
    const f = world(); f.labels.push('mq-failure-recovery');
    await f.route(f.guard()); expect(f.puts()).toHaveLength(1);
  });
});

describe('rerun protection at every refresh path', () => {
  it.each(['CLEAN', 'UNSTABLE', 'exit'])('a rerun requested in this pass blocks every refresh: %s', async path => {
    const f = world(); f.checks = [completed({ completed_at: date(T0 - 60_000) })];
    if (path === 'UNSTABLE') f.mergeState = 'UNSTABLE';
    const guard = f.guard({ routeFirstFailure: path === 'exit' });
    if (path === 'exit') await f.route(guard);
    expect(f.posted).toHaveLength(1); expect(f.puts()).toHaveLength(0);
    expect(f.lines().some(line => /skipped \(rerun in flight/.test(line))).toBe(true); f.assertIo();
  });
  it.each(['CLEAN', 'UNSTABLE', 'exit'])('POST succeeds then evidence becomes null: %s still defers', async path => {
    const f = world(); f.checks = [completed({ completed_at: date(T0 - 60_000) })]; f.mainError = true;
    if (path === 'UNSTABLE') f.mergeState = 'UNSTABLE';
    const guard = f.guard({ routeFirstFailure: path === 'exit' });
    if (path === 'exit') await f.route(guard);
    expect(f.posted).toHaveLength(1); expect(f.puts()).toHaveLength(0); f.assertIo();
  });
  it.each(['partial', 'timeout', 'refused', 'unparenthesized', 'two accepted', 'budget after success'])('POST outcome survives evidence processing: %s', async mode => {
    if (mode === 'budget after success') {
      const producer = await import('../drain-mq-flake-rerun.mjs');
      const request = producer.requestMqReruns;
      vi.spyOn(producer, 'requestMqReruns').mockImplementation(options => {
        let calls = 0;
        return request({ ...options, spend: () => {
          if (++calls === 2) throw new Error('fixture evidence budget exhausted');
          options.spend();
        } });
      });
    }
    for (const path of ['CLEAN', 'UNSTABLE', 'exit']) {
      const f = world(); f.checks = [completed({ completed_at: date(T0 - 60_000) })];
      if (['partial', 'two accepted', 'budget after success'].includes(mode)) f.checks.push(completed({ id: 2, name: 'other', completed_at: date(T0 - 60_000),
        details_url: `https://github.com/${identity.repo}/actions/runs/801/job/32` }));
      f.postErrors = mode === 'partial' ? [null, new Error('HTTP 422')]
        : mode === 'timeout' ? [Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })]
        : mode === 'refused' ? [Object.assign(new Error('refused'), { stderr: 'gh: Unprocessable Entity (HTTP 422)' })]
        : mode === 'unparenthesized' ? [Object.assign(new Error('refused'), { stderr: 'HTTP 422 Unprocessable' })] : [];
      if (path === 'UNSTABLE') f.mergeState = 'UNSTABLE';
      const guard = f.guard({ routeFirstFailure: path === 'exit' });
      if (path === 'exit') await f.route(guard);
      expect(f.posted).toHaveLength(['partial', 'two accepted'].includes(mode) ? 2 : 1);
      expect(f.puts()).toHaveLength(mode === 'refused' ? 1 : 0); f.assertIo();
    }
  });
  it('the exec wrapper keeps claim dedupe over three sightings', () => {
    const f = world(); f.checks = [completed({ completed_at: date(T0 - 60_000) })];
    f.guard(); f.guard(); f.guard(); expect(f.posted).toHaveLength(1); f.assertIo();
  });
  it('a second guard before check-history catches up still refuses an exit refresh', async () => {
    const f = world(); f.checks = [completed({ completed_at: date(T0 - 60_000) })];
    for (const sighting of [1, 2, 3]) {
      await f.route(f.guard());
      expect(f.collectorCalls).toBe(sighting);
      expect(f.posted).toHaveLength(1);
      expect(f.puts()).toHaveLength(0);
      expect(f.slot()).toBeUndefined();
    }
  });
  it('an ambiguous submission stays protected when the next guard deduplicates the POST', async () => {
    const f = world(); f.checks = [completed({ completed_at: date(T0 - 60_000) })];
    f.postErrors = [Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })];
    await f.route(f.guard()); await f.route(f.guard());
    expect(f.posted).toHaveLength(1); expect(f.puts()).toHaveLength(0);
    expect(f.slot()).toBeUndefined();
  });
  it('a deduplicated definitive refusal does not become a submission', async () => {
    const f = world(); f.checks = [completed({ completed_at: date(T0 - 60_000) })];
    f.postErrors = [Object.assign(new Error('refused'), { stderr: 'gh: Unprocessable Entity (HTTP 422)' })];
    await f.route(f.guard()); await f.route(f.guard());
    expect(f.posted).toHaveLength(1); expect(f.puts()).toHaveLength(1);
    expect(f.lines().some(line => line.includes('rerun in flight'))).toBe(false);
  });
  it('a retained submission uses the normal ceiling once the running attempt is visible', async () => {
    const f = world(), original = completed({ completed_at: date(T0 - 60_000) });
    f.checks = [original]; await f.route(f.guard());
    f.checks.push(completed({ id: 2, status: 'in_progress', conclusion: null, started_at: date(T0), completed_at: null,
      details_url: `https://github.com/${identity.repo}/actions/runs/800/job/32` }));
    f.now = T0 + HOUR - 1; await f.route(f.guard()); expect(f.puts()).toHaveLength(0);
    f.now = T0 + HOUR; await f.route(f.guard());
    expect(f.posted).toHaveLength(1); expect(f.puts()).toHaveLength(1);
    expect(f.lines().some(line => line.includes('rerun deferral expired at 60:00'))).toBe(true);
  });
  it('a retained submission does not block a later completed failed attempt', async () => {
    const f = world(), original = completed({ completed_at: date(T0 - 60_000) });
    f.checks = [original]; await f.route(f.guard());
    f.checks.push(completed({ id: 2, started_at: date(T0), completed_at: date(T0 + 60_000),
      details_url: `https://github.com/${identity.repo}/actions/runs/800/job/32` }));
    f.now = T0 + 2 * 60_000; await f.route(f.guard());
    expect(f.posted).toHaveLength(1); expect(f.puts()).toHaveLength(1);
  });
  it('refused POSTs in fresh processes never defer', async () => {
    const f = world(); f.checks = [completed({ completed_at: date(T0 - 60_000) })];
    const refusal = Object.assign(new Error('refused'), { stderr: 'gh: Unprocessable Entity (HTTP 422)' });
    f.postErrors = [refusal, refusal];
    await f.route(f.guard()); expect(f.posted).toHaveLength(1); expect(f.puts()).toHaveLength(1);
    await loadFreshPass();
    await f.route(f.guard()); expect(f.posted).toHaveLength(2); expect(f.puts()).toHaveLength(1);
    expect(f.lines().some(line => line.includes('rerun in flight'))).toBe(false);
  });
  it('an ambiguous POST that GitHub started defers through the next pass and expires', async () => {
    const f = world(), original = completed({ completed_at: date(T0 - 60_000) });
    f.checks = [original]; f.postErrors = [Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })];
    await f.route(f.guard()); expect(f.posted).toHaveLength(1); expect(f.puts()).toHaveLength(0);
    // A second sighting in this process keeps the ambiguous submission's claim.
    f.guard(); expect(f.posted).toHaveLength(1);
    await loadFreshPass();
    f.checks = [original, completed({ id: 2, status: 'in_progress', conclusion: null, started_at: date(T0), completed_at: null,
      details_url: `https://github.com/${identity.repo}/actions/runs/800/job/32` })];
    f.now = T0 + 20 * 60_000;
    await f.route(f.guard()); expect(f.posted).toHaveLength(1); expect(f.puts()).toHaveLength(0);
    await loadFreshPass(); f.now = T0 + HOUR;
    await f.route(f.guard()); expect(f.posted).toHaveLength(1); expect(f.puts()).toHaveLength(1);
  });
  it('a green rerun ends the hold with no refresh', async () => {
    const f = world(), original = completed({ completed_at: date(T0 - 60_000) });
    const rerun = completed({ id: 2, status: 'in_progress', conclusion: null, started_at: date(T0), completed_at: null,
      details_url: `https://github.com/${identity.repo}/actions/runs/800/job/32` });
    f.checks = [original, rerun];
    for (const now of [T0 + 5 * 60_000, T0 + 30 * 60_000]) {
      f.now = now; await f.route(f.guard()); expect(f.puts()).toHaveLength(0);
    }
    rerun.status = 'completed'; rerun.conclusion = 'success'; rerun.completed_at = date(T0 + 39 * 60_000);
    f.mainRuns = [{ id: 90, path: '.github/workflows/ci.yml', head_branch: 'main', event: 'push',
      status: 'completed', conclusion: 'success', created_at: date(T0 - 120_000), updated_at: date(T0 - 60_000) }];
    f.now = T0 + 40 * 60_000;
    expect(f.guard().hold).toBe(false); expect(f.puts()).toHaveLength(0);
  });
  it('the signal survives the two-removal memoized path', () => {
    const f = world(); f.events.push(removal(date(T0 + 1000)));
    f.checks = [completed({ completed_at: date(T0 - 60_000) })];
    f.guard({ routeFirstFailure: false });
    expect(f.posted).toHaveLength(1); expect(f.puts()).toHaveLength(0);
  });
  it('CLEAN then UNSTABLE with an active rerun: exact ceiling and route clock propagation', async () => {
    const f = world(); f.checks = [completed({ status: 'in_progress', conclusion: null, started_at: date(T0), completed_at: null })];
    const guard = f.guard();
    await f.route(guard, { now: T0 + HOUR - 1 }); expect(f.puts()).toHaveLength(0);
    f.mergeState = 'UNSTABLE'; f.now = T0 + 20 * 60_000; f.guard(); expect(f.puts()).toHaveLength(0);
    f.now = T0 + HOUR - 1; f.guard(); expect(f.puts()).toHaveLength(0);
    f.mergeState = 'CLEAN'; f.log.mockClear();
    await f.route(guard, { now: T0 + HOUR }); expect(f.puts()).toHaveLength(1);
    const lines = f.lines().filter(line => /^mq-(failure-recovery|same-head-refresh):/.test(line));
    expect(lines[1]).toBe(`mq-failure-recovery: #7754 evidence head=${H} class=unknown complete=false failureProven=false claim=none failed=0 runs= jobs=`);
    expect(lines[3]).toContain('rerun deferral expired at 60:00');
    expect(lines[4]).toContain('route slot claimed'); expect(lines[5]).toContain('update-branch requested');
    expect(f.lines().filter(line => line.includes('rerun deferral expired'))).toHaveLength(1);
  });
  it.each([false, true])('unread history defers until 60:00 from the latest removal; two=%s', async two => {
    const f = world(); f.historyError = true;
    if (two) f.events.push(removal(date(T0 + 50 * 60_000), H2));
    const end = T0 + (two ? 110 : 60) * 60_000;
    for (const now of [T0 + HOUR - 1, end - 1]) {
      f.now = now; f.guard({ routeFirstFailure: false }); expect(f.puts()).toHaveLength(0);
    }
    f.now = end; f.guard({ routeFirstFailure: false }); expect(f.puts()).toHaveLength(1);
    expect(f.calls.filter(args => args.some(a => a.includes('/check-runs'))).every(args => args.join(' ').includes(two ? H2 : M))).toBe(true);
  });
  it('invalid removalAt and a non-completed check without a start never expire', async () => {
    const f = world(); f.now = T0 + 3 * HOUR; f.historyError = true; f.events[0].createdAt = 'invalid';
    f.guard({ routeFirstFailure: false }); expect(f.puts()).toHaveLength(0);
    f.events[0].createdAt = date(T0); f.historyError = false;
    f.checks = [completed({ status: 'queued', conclusion: null, started_at: null, completed_at: null })];
    await f.route(f.guard()); expect(f.puts()).toHaveLength(0);
  });
  it('a completed failed rerun allows refresh; holds without failed_checks keep main refresh', async () => {
    const f = world(); await f.route(f.guard()); expect(f.puts()).toHaveLength(1);
    const other = world(); other.events[0].reason = 'ci_failure';
    other.guard(); expect(other.puts()).toHaveLength(1);
  });
  it.each(['duplicate id', 'missing id', 'count mismatch', 'five page bound', 'empty page', 'malformed page'])(
    'unread check history reader refusal holds before the ceiling: %s', mode => {
      const f = world(); let pages = 0;
      f.historyPage = () => {
        pages++;
        if (mode === 'malformed page') return '{';
        const rows = mode === 'empty page' ? [] : mode === 'duplicate id' ? [completed(), completed()]
          : mode === 'missing id' ? [completed({ id: undefined })]
          : [completed({ id: pages })];
        return JSON.stringify({ total_count: mode === 'five page bound' ? 501 : mode === 'count mismatch' ? (pages === 1 ? 3 : 4) : rows.length, check_runs: rows });
      };
      f.guard({ routeFirstFailure: false }); expect(f.puts()).toHaveLength(0);
      expect(pages).toBe(mode === 'five page bound' ? 5 : mode === 'count mismatch' ? 2 : 1);
      expect(f.calls.some(args => args.some(a => /\/actions\/runs\?/.test(a)))).toBe(false);
    });
  it.each([
    { status: undefined }, { status: 'weird' }, { status: 42 }, { completed_at: undefined }, { completed_at: 'not-a-date' },
    { status: 'in_progress', started_at: 'not-a-date' }, { status: 'in_progress', started_at: date(T0 + 300_001) },
    { head_sha: H2 }, { head_sha: undefined },
  ])('an invalid check record defers with no ceiling: %j', async extra => {
    const f = world(); f.checks = [completed({ started_at: date(T0 - 3 * HOUR), ...extra })];
    const guard = f.guard();
    await f.route(guard, { now: T0 + 3 * HOUR });
    expect(f.puts()).toHaveLength(0);
    expect(f.lines().some(line => line.includes('invalid check record'))).toBe(true);
  });
  it('the five-minute future boundary is exact and uses the injected clock', () => {
    vi.setSystemTime(T0 + 10 * HOUR);
    expect(safety.mqCheckHistoryState([completed({ status: 'in_progress', started_at: date(T0 + 300_000) })], M, T0))
      .toEqual({ checksState: 'valid', inFlight: true, activeStartedAt: T0 + 300_000 });
    expect(safety.mqCheckHistoryState([completed({ status: 'in_progress', started_at: date(T0 + 300_001) })], M, T0))
      .toEqual({ checksState: 'invalid' });
  });
  it.each(['given', 'reversed', 'shuffled'])('aggregation: null blocks expiry and newest dated start wins: %s', async order => {
    const arrange = rows => order === 'reversed' ? rows.reverse() : order === 'shuffled' ? [rows.at(-1), ...rows.slice(0, -1)] : rows;
    const active = (id, at) => completed({ id, status: 'in_progress', conclusion: null, started_at: at === null ? null : date(at), completed_at: null });
    const f = world(); f.checks = arrange([active(1, T0 - 2 * HOUR), active(2, null)]);
    await f.route(f.guard(), { now: T0 + 3 * HOUR }); expect(f.puts()).toHaveLength(0);
    const g = world(); g.checks = arrange([active(1, T0 - 2 * HOUR), active(2, T0 - 10 * 60_000), completed({ id: 3 })]);
    const guard = g.guard();
    await g.route(guard, { now: T0 + 50 * 60_000 - 1 }); expect(g.puts()).toHaveLength(0);
    await g.route(guard, { now: T0 + 50 * 60_000 }); expect(g.puts()).toHaveLength(1);
    expect(safety.mqCheckHistoryState([completed()], M, T0)).toMatchObject({ checksState: 'valid', inFlight: false, activeStartedAt: null });
  });
  it('a repeated identical deferral in one process logs once', async () => {
    const f = world(); f.checks = [completed({ status: 'in_progress', conclusion: null, started_at: date(T0), completed_at: null })];
    const guard = f.guard();
    await f.route(guard, { now: T0 + 12 * 60_000 }); await f.route(guard, { now: T0 + 12 * 60_000 });
    expect(f.lines().filter(line => line.includes('refresh deferred 12 of 60 min'))).toHaveLength(1);
  });
  it('a new pass logs the same deferral again', async () => {
    const f = world(); f.checks = [completed({ status: 'in_progress', conclusion: null, started_at: date(T0), completed_at: null })];
    await f.route(f.guard(), { now: T0 + 12 * 60_000 });
    await loadFreshPass();
    await f.route(f.guard(), { now: T0 + 12 * 60_000 });
    expect(f.lines().filter(line => line.includes('refresh deferred 12 of 60 min'))).toHaveLength(2);
  });
});

describe('route-slot exclusion and retained claims', () => {
  it.each(['BLOCKED', 'head moved', 'authorization', 'labels', 'PUT refused'])('write-phase failure after claiming retains the slot: %s', async mode => {
    const f = world(), guard = f.guard();
    const claim = f.ledger.claim;
    f.ledger.claim = async args => {
      const result = await claim(args);
      if (result.claimed) {
        if (mode === 'BLOCKED') f.refreshStates.push('BLOCKED');
        if (mode === 'head moved') f.head = H2;
        if (mode === 'authorization') f.allowed = false;
        if (mode === 'labels') f.labels.push('review:changes');
        if (mode === 'PUT refused') f.putError = new Error('expected_head_sha mismatch (HTTP 422)');
      }
      return result;
    };
    await f.route(guard);
    expect(f.slot()).toBe(true); expect(f.publications).toHaveLength(0);
    expect(f.puts()).toHaveLength(mode === 'PUT refused' ? 1 : 0);
    f.head = H; f.refreshStates = []; f.allowed = true; f.labels = ['ready-to-merge']; f.putError = undefined;
    await f.route(guard);
    expect(f.lines().some(line => line.includes(mode === 'PUT refused' ? 'skipped (already requested)' : 'route slot already owned; no refresh'))).toBe(true);
    expect(f.puts()).toHaveLength(mode === 'PUT refused' ? 1 : 0);
  });
  it('a check-phase failure claims nothing and is retried', async () => {
    const f = world(), guard = f.guard(); f.refreshStates.push('BLOCKED');
    await f.route(guard); expect(f.slot()).toBeUndefined(); expect(f.puts()).toHaveLength(0);
    await f.route(guard); expect(f.slot()).toBe(true); expect(f.puts()).toHaveLength(1);
  });
  it('a route slot read throw retains the hold without fallthrough', async () => {
    const f = world(); f.io.ledger = { claim: async () => { throw new Error('unreadable'); } };
    await f.route(f.guard()); expect(f.puts()).toHaveLength(0);
    expect(f.lines()).toContain('mq-failure-recovery: #7754 route slot unreadable; hold retained');
  });
  it.each([undefined, {}, { claimed: 'yes' }])('an ambiguous route slot result holds without writes: %j', async claim => {
    const f = world(); f.io.ledger = { claim: async () => claim };
    await f.route(f.guard()); expect(f.puts()).toHaveLength(0); expect(f.publications).toHaveLength(0);
    expect(f.lines()).toContain('mq-failure-recovery: #7754 route slot unreadable; hold retained');
  });
  it('revert after the slot claim, before a successful PUT; failed exit then newly real evidence', async () => {
    const f = world(), guard = f.guard();
    const claim = f.ledger.claim;
    f.ledger.claim = async args => { const result = await claim(args); f.refreshStates.push('BLOCKED'); return result; };
    await f.route(guard); expect(f.slot()).toBe(true); expect(f.puts()).toHaveLength(0);
    f.ledger.claim = vi.fn(claim);
    const core = (head, evidence) => drainMqFailureRecovery({ removal: { ...identity, head, mergeGroupHead: M },
      hold: { reason: 'mq-same-head-failed', historyComplete: true, mergeState: 'CLEAN', retriesExhausted: false },
      ledger: f.ledger, io: { ...f.io, collectEvidence: async () => evidence }, dryRun: false });
    expect(await core(H, { ...unknown(), complete: true })).toMatchObject({ note: expect.stringContaining('Unproven') });
    expect(f.ledger.claim).not.toHaveBeenCalled();
    expect(await core(H, real())).toMatchObject({ action: 'routed' });
    expect(f.publications).toHaveLength(2);
    expect(await core(H, real())).toMatchObject({ note: 'Already routed this head' });
    expect(f.ledger.claim.mock.calls.slice(-2).map(([args]) => args.kind)).toEqual(['route-pub', 'route-real']);
    expect(f.publications).toHaveLength(2);
    expect(await core(H2, unknown())).toMatchObject({ note: expect.stringContaining('Unproven') });
    expect(await core(H2, real())).toMatchObject({ action: 'routed' });
    f.publications = []; f.evidence = await collected([realLog]);
    await f.route(guard);
    expect(f.lines()).toContain('mq-failure-recovery: #7754 route slot held by an earlier exit; real evidence not routed');
    expect(f.publications).toHaveLength(0); expect(f.puts()).toHaveLength(0);
  });
  it('exit wins the slot: the concurrent route publishes nothing', async () => {
    const f = world(), guard = f.guard(), claim = f.ledger.claim;
    f.ledger.claim = async args => {
      const result = await claim(args);
      if (result.claimed) {
        f.evidence = real();
        expect(await f.route(guard)).toMatchObject({ reason: 'Already routed this head' });
      }
      return result;
    };
    await f.route(guard); expect(f.publications).toHaveLength(0); expect(f.puts()).toHaveLength(1);
  });
  it('route wins the slot: no exit PUT; consumer admission at H proceeds', async () => {
    const f = world(), guard = f.guard(); f.evidence = real();
    let resume; const paused = new Promise(resolve => { resume = resolve; });
    let reached; const atWrite = new Promise(resolve => { reached = resolve; });
    f.beforeComment = async () => { reached(); await paused; };
    const publishing = f.route(guard); await atWrite;
    f.evidence = unknown(); await f.route(guard); expect(f.puts()).toHaveLength(0);
    resume(); expect(await publishing).toMatchObject({ routed: true });
    const parsed = parseMqFailureRoute({ comment: { body: f.publications[0].body, author: { login: 'chalbert' } }, expected: identity });
    expect(admitMqFailureRoute({ ...identity, route: parsed, changedFiles: { ...identity, complete: true, files: [] } }))
      .toMatchObject({ kind: 'fix', head: H });
    expect(f.head).toBe(H); expect(f.publications).toHaveLength(2);
  });
  it('a publication started before an unrelated head move is partial; the consumer refuses', async () => {
    const f = world(), guard = f.guard(); f.evidence = real();
    f.io.postComment = async ({ body }) => { f.publications.push({ body }); f.head = H2; };
    expect(await f.route(guard)).toMatchObject({ reason: expect.stringContaining('Route publication incomplete') });
    expect(f.publications).toHaveLength(1);
    const parsed = parseMqFailureRoute({ comment: { body: f.publications[0].body, author: { login: 'chalbert' } }, expected: { ...identity, head: H2 } });
    expect(admitMqFailureRoute({ ...identity, head: H2, route: parsed })).toBeNull();
  });
  it('a route started after the exit moves the head fails its live check', async () => {
    const f = world(), guard = f.guard(); f.moveOnPut = true;
    await f.route(guard); expect(f.head).toBe(H2);
    f.evidence = real(); expect(await f.route(guard)).toMatchObject({ reason: expect.stringContaining('Live head') });
    expect(f.publications).toHaveLength(0); expect(f.puts()).toHaveLength(1);
  });
});
