import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mqSameHeadGuard } from '../drain-queue-safety.mjs';

const settings = vi.hoisted(() => ({ drain: {} }));
vi.mock('../settings-files.mjs', async importOriginal => ({
  ...await importOriginal(), readSettings: vi.fn(() => ({ drain: settings.drain })),
}));
// Exercise the real cascade with injected empty platform/operator/environment layers.
vi.mock('../policy-cascade.mjs', async importOriginal => {
  const actual = await importOriginal();
  return { ...actual, cascadePolicy: (policy, tool, options) => actual.cascadePolicy(policy, tool, {
    ...options, platform: {}, operatorOverride: {}, env: {}, envValues: {},
  }) };
});

const repo = 'fixture/drain', pr = 7827, head = 'a'.repeat(40), commit = 'b'.repeat(40);
const now = Date.parse('2026-11-01T14:00:00Z');
const step = (name, conclusion) => ({ name, conclusion });
const removed = (createdAt = '2026-11-01T13:45:00Z', oid = commit) => ({
  __typename: 'RemovedFromMergeQueueEvent', reason: 'failed_checks', createdAt,
  beforeCommit: { oid, parents: { nodes: [{ oid: 'c'.repeat(40) }, { oid: head }] } },
});
let root, fixtures;

function fixture({ integrationConclusion = 'failure' } = {}) {
  const check = (id, name, conclusion) => ({
    id, name, status: 'completed', conclusion, output: {}, head_sha: commit,
    // Actions job IDs deliberately differ from check-run IDs.
    details_url: `https://github.com/${repo}/actions/runs/201/job/${id + 9000}`,
    started_at: '2026-11-01T13:00:00Z', completed_at: '2026-11-01T13:10:00Z',
  });
  const checks = [
    check(21, 'CI / integration-part (scan-chain)', 'cancelled'),
    check(22, 'CI / integration', integrationConclusion), check(23, 'CI / test', 'failure'),
    check(24, 'merge-gate', 'success'), check(25, 'visual', 'skipped'),
  ];
  const jobs = new Map([
    [9022, { id: 9022, name: checks[1].name, head_sha: commit, status: 'completed', conclusion: integrationConclusion,
      steps: [step('Set up job', 'success'), step('Gate on integration results', integrationConclusion)] }],
    [9023, { id: 9023, name: checks[2].name, head_sha: commit, status: 'completed', conclusion: 'failure',
      steps: [step('Set up job', 'success'), step('Gate on shard results', 'failure')] }],
  ]);
  const events = [removed()], jobReads = [], logReads = [], unexpected = [], log = vi.fn();
  const exec = vi.fn((command, args) => {
    const refuse = () => {
      const message = `unexpected IO: ${command} ${args.join(' ')}`;
      unexpected.push(message);
      throw new Error(message);
    };
    if (command !== 'gh' || args.includes('POST') || args.includes('mutation')) return refuse();
    const response = pullRequest => JSON.stringify({ data: { repository: { pullRequest } } });
    if (args.some(arg => arg.includes('isInMergeQueue')))
      return response({ isInMergeQueue: false, headRefOid: head });
    if (args.some(arg => arg.includes('timelineItems'))) return response({ timelineItems: {
      nodes: events, pageInfo: { hasPreviousPage: false },
    } });
    if (args.includes('mergeStateStatus,headRefOid'))
      return JSON.stringify({ headRefOid: head, mergeStateStatus: 'CLEAN' });
    const endpoint = args.find(arg => arg.startsWith(`repos/${repo}/`));
    if (endpoint?.startsWith(`repos/${repo}/commits/${commit}/check-runs?`))
      return JSON.stringify({ total_count: checks.length, check_runs: checks });
    const match = endpoint?.match(/\/actions\/jobs\/(\d+)(\/logs)?$/);
    if (match) {
      const id = Number(match[1]);
      if (!checks.some(item => item.id + 9000 === id)) return refuse();
      if (match[2]) {
        logReads.push(id);
        return 'AssertionError: expected integration test to pass\n';
      }
      jobReads.push(id);
      if (!jobs.has(id)) return refuse();
      const job = jobs.get(id);
      if (job instanceof Error) throw job;
      return typeof job === 'string' ? job : JSON.stringify(job);
    }
    if (endpoint?.startsWith(`repos/${repo}/actions/workflows/ci.yml/runs?`)) {
      const runs = [{ id: 102, status: 'completed', conclusion: 'success',
        created_at: '2026-11-01T13:20:00Z', updated_at: '2026-11-01T13:20:00Z',
        path: '.github/workflows/ci.yml', head_branch: 'main', event: 'push' }];
      return JSON.stringify({ total_count: runs.length, workflow_runs: runs });
    }
    return refuse();
  });
  const f = { checks, jobs, events, exec, jobReads, logReads, unexpected, log,
    guard: () => mqSameHeadGuard({ repo, pr, head, now, exec, log, bindingLog: vi.fn(),
      appendEvent: null, quarantine: { readList: null },
      readFreeze: () => { throw new Error('unexpected freeze read'); },
    }) };
  fixtures.push(f);
  return f;
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'drain-integration-regroup-'));
  vi.spyOn(process, 'cwd').mockReturnValue(root);
  vi.useFakeTimers();
  vi.setSystemTime(now);
  vi.stubEnv('VITEST', '');
  vi.stubEnv('WE_UNDER_TEST', '');
  settings.drain = { mqAggregateJobs: ['test', 'coverage-merge', 'integration'] };
  fixtures = [];
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
  for (const f of fixtures) expect(f.unexpected).toEqual([]);
});

describe('cancelled integration shard with derived integration/test aggregates', () => {
  it('AUDIT-1 holds a failed integration summary even when explicitly configured as an aggregate', () => {
    const f = fixture(), result = f.guard();
    expect(result.hold, result.reason).toBe(true);
    expect(result.reason).toContain('operator must inspect');
    expect(result.line).not.toContain('aggregate derived: CI / integration');
    expect(f.log.mock.calls.flat().join('\n')).not.toContain('mq-same-head-retry:');
    expect(f.exec.mock.calls.some(([, args]) => args.includes('POST') || args.includes('mutation'))).toBe(false);
  });

  it('IR-1 retries cancelled integration jobs with a derived test aggregate', () => {
    const f = fixture({ integrationConclusion: 'cancelled' }), result = f.guard();
    expect(result.hold, result.reason).toBe(false);
    expect(result.line).toBe(`mq-same-head-retry: #${pr} head ${head} — failed_checks cancelled/regroup retry 1/2 (no failed required job; cancelled: CI / integration-part (scan-chain), CI / integration; aggregate derived: CI / test; PR CLEAN); derived aggregates skipped: CI / test`);
    expect(f.log).toHaveBeenCalledWith(result.line);
    expect(f.jobReads).toEqual([9023]);
    expect(f.logReads).toEqual([]);
    expect(f.exec.mock.calls.some(([, args]) => args.some(arg => arg.includes('/workflows/')))).toBe(false);
  });

  it('IR-2 holds when integration has an intrinsic failure alongside its summary', () => {
    const f = fixture();
    f.jobs.get(9022).steps[0].conclusion = 'failure';
    expect(f.guard().hold).toBe(true);
  });

  it('IR-3 holds a real integration-part failure without a cancelled/regroup retry', () => {
    const f = fixture();
    f.checks[0].conclusion = 'failure';
    expect(f.guard().hold).toBe(true);
    expect(f.log.mock.calls.flat().join('\n')).not.toContain('cancelled/regroup');
  });

  it('IR-4 holds with the existing tool aggregate list until the live setting changes', () => {
    settings.drain = { mqAggregateJobs: ['test', 'coverage-merge'] };
    expect(fixture().guard().hold).toBe(true);
  });

  it('IR-5 holds when the cancelled shard has no validated original candidate', () => {
    const f = fixture();
    delete f.checks[0].started_at;
    const result = f.guard();
    expect(result.hold).toBe(true);
    expect(result.reason).toContain('job attempt evidence unreadable or incomplete; operator must inspect failed jobs and enqueue manually');
  });

  it('IR-6 holds after two same-head cancelled/regroup re-enqueues', () => {
    const f = fixture({ integrationConclusion: 'cancelled' });
    f.events.unshift(removed('2026-11-01T11:45:00Z', 'd'.repeat(40)),
      { __typename: 'AddedToMergeQueueEvent', createdAt: '2026-11-01T11:50:00Z' },
      removed('2026-11-01T12:45:00Z', 'e'.repeat(40)),
      { __typename: 'AddedToMergeQueueEvent', createdAt: '2026-11-01T12:50:00Z' });
    const result = f.guard();
    expect(result.hold).toBe(true);
    expect(result.code).toBe('cancel-retries-spent');
    expect(result.line).toContain('cancelled/regroup retries already spent: 2/2');
  });
});
