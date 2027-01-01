// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decideMqSameHead, mqSameHeadGuard } from '../drain-queue-safety.mjs';
import * as policyCascade from '../policy-cascade.mjs';
import { UNIT_GROUPS } from '../../ci/mq-result-reuse.mjs';
import { evaluateGroup, evaluatePrGates } from '../merge-gate-ci.mjs';
import { formatPrResult } from '../merge-gate-verdict.mjs';
import { readRedTeamThreadFact } from '../../merge-gate-check.mjs';

const repo = 'fixture/drain', pr = 6665;
const head = 'a'.repeat(40), mergeCommit = 'b'.repeat(40);
const now = Date.parse('2026-11-11T22:00:00Z');
const removal = () => ({
  __typename: 'RemovedFromMergeQueueEvent', reason: 'failed_checks', createdAt: '2026-11-11T21:11:00Z',
  beforeCommit: { oid: mergeCommit, parents: { nodes: [{ oid: 'c'.repeat(40) }, { oid: head }] } },
});
const run = (id, conclusion, created_at, updated_at) => ({
  id, conclusion, created_at, updated_at, status: 'completed', head_sha: 'c'.repeat(40),
  path: '.github/workflows/ci.yml', head_branch: 'main', event: 'push',
});
const shard = (i, conclusion = 'cancelled') => ({ id: 100 + i, name: `ci / test-shard (${i})`, status: 'completed', conclusion, output: { title: '', summary: '' } });
const GATE_ROWS = ['required-check-read', 'candidate-label', 'producer-certified', 'default-base', 'required-check-green',
  'codeql', 'mergeable', 'landable-state', 'non-empty-body', 'red-team', 'review-hold-labels', 'review-acceptance',
  'manifest-baseline', 'test-gaming', 'head-pin', 'freshness', 'red-main-freeze', 'duplicate-id-on-main', 'couple-whole',
  'blocked-by', 'overlap-yield', 'card-group', 'pass-cap', 'ledger'];
const TS = '2026-11-16T02:19:19.9Z';
const PENDING_ROW = `${TS}   fail-closed       red-main-freeze        red-main freeze unreadable: main CI run 43786703233 is being re-run (attempt 2) — verdict pending`;
const fullLog = ({ pr: n = pr, rows = {}, drop = [], extra = [], header = true, final = true } = {}) => [
  header && `${TS} #${n}: HOLD`,
  ...GATE_ROWS.filter(n => !drop.includes(n)).map(n => rows[n] ?? (n === 'red-main-freeze' ? PENDING_ROW : `${TS}   pass              ${n.padEnd(22)} ok`)),
  ...extra, final && `${TS} merge-gate: HOLD — held: #${n}`].filter(Boolean).join('\n');
const FREEZE = '2026-11-11T21:02:22Z   hold              red-main-freeze        main is RED (freeze: main CI red since ac12ebdb5)';
let gateLog = FREEZE;
const goodRun = () => ({ id: 1, path: '.github/workflows/merge-gate.yml', event: 'merge_group', head_sha: mergeCommit });
let runMeta = goodRun();
const goodJob = () => ({ id: 50, run_id: 1, name: 'merge-gate', workflow_name: 'Merge gate', head_sha: mergeCommit, status: 'completed', conclusion: 'failure' });
let jobMeta = goodJob(), freezeState = { frozen: false };
const gate = (log = FREEZE) => { gateLog = log;
  return { id: 50, name: 'ci / merge-gate', status: 'completed', conclusion: 'failure', output: { title: null, summary: null },
    details_url: `https://github.com/${repo}/actions/runs/1/job/50` }; };

// Main was red when the PR was removed (21:11Z) and is green now.
const redAtRemoval = [run(2, 'success', '2026-11-11T21:30:00Z', '2026-11-11T21:40:00Z'),
  run(1, 'failure', '2026-11-11T20:50:00Z', '2026-11-11T21:05:00Z')];
// Main looked green (or had no earlier completed run) when the PR was removed: only the job evidence can excuse it.
const greenAtRemoval = [run(2, 'success', '2026-11-11T21:30:00Z', '2026-11-11T21:40:00Z'),
  run(1, 'success', '2026-11-11T20:50:00Z', '2026-11-11T21:05:00Z')];

const endpoint0 = args => args.find(arg => arg.startsWith(`repos/${repo}/`));
let aggregateMeta = null, aggregateJobs = [];

function fixture(checks, mainRuns = redAtRemoval, views = [], removals = 1) {
  const log = vi.fn();
  let viewed = 0;
  const exec = vi.fn((command, args) => {
    if (args.some(arg => arg.includes('isInMergeQueue')))
      return JSON.stringify({ data: { repository: { pullRequest: { isInMergeQueue: false, headRefOid: head } } } });
    if (args.some(arg => arg.includes('timelineItems')))
      return JSON.stringify({ data: { repository: { pullRequest: { timelineItems: { nodes: Array.isArray(removals) ? removals : Array.from({ length: removals }, removal), pageInfo: { hasPreviousPage: false } } } } } });
    if (args.includes('mergeStateStatus,headRefOid'))
      return JSON.stringify({ headRefOid: head, mergeStateStatus: 'CLEAN', ...views[Math.min(viewed++, views.length - 1)] });
    if (endpoint0(args) === `repos/${repo}/actions/jobs/60`) return JSON.stringify(aggregateMeta);
    if (endpoint0(args) === `repos/${repo}/actions/runs/9`)
      return JSON.stringify({ id: 9, path: '.github/workflows/ci.yml', event: 'merge_group', head_sha: mergeCommit });
    if (endpoint0(args)?.startsWith(`repos/${repo}/actions/runs/9/attempts/1/jobs?`))
      return JSON.stringify({ total_count: aggregateJobs.length, jobs: aggregateJobs });
    const endpoint = args.find(arg => arg.startsWith(`repos/${repo}/`));
    if (endpoint?.startsWith(`repos/${repo}/commits/${mergeCommit}/check-runs?`))
      return JSON.stringify({ total_count: checks.length, check_runs: checks });
    if (endpoint?.startsWith(`repos/${repo}/actions/workflows/ci.yml/runs?`)) {
      const query = new URLSearchParams(endpoint.split('?')[1]);
      let selected = [...mainRuns].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
      const before = query.get('created');
      if (before?.startsWith('<')) selected = selected.filter(item => Date.parse(item.created_at) < Date.parse(before.slice(1)));
      return JSON.stringify({ total_count: selected.length, workflow_runs: selected });
    }
    if (endpoint === `repos/${repo}/actions/jobs/50/logs`) return gateLog;
    if (endpoint === `repos/${repo}/actions/jobs/50`) return JSON.stringify(jobMeta);
    if (endpoint === `repos/${repo}/actions/runs/1`) { if (runMeta === null) throw new Error('run unreadable'); return JSON.stringify(runMeta); }
    const mainMatch = endpoint?.match(/\/actions\/runs\/(\d+)(?:\/attempts\/(\d+))?$/);
    if (mainMatch) {
      const item = mainRuns.find(r => r.id === Number(mainMatch[1]));
      if (item) return JSON.stringify({ ...item, ...(mainMatch[2] ? { run_attempt: Number(mainMatch[2]) } : {}) });
    }
    if (endpoint?.includes('/logs')) throw new Error('no log');
    throw new Error(`unexpected GitHub read: ${args.join(' ')}`);
  });
  return { log, guard: () => mqSameHeadGuard({ repo, pr, head, exec, log, quarantine: { readList: null }, readFreeze: () => freezeState }),
    retried: () => log.mock.calls.some(([line]) => String(line).startsWith('mq-same-head-retry:')) };
}

describe('same-head MQ ejection caused by a red-main freeze or cancelled shards retries once main is green', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(now); jobMeta = goodJob(); runMeta = goodRun(); freezeState = { frozen: false }; });
  afterEach(() => vi.useRealTimers());

  it('retries when the merge-gate failed with the red-main-freeze hold and every other failure is cancelled', () => {
    const f = fixture([gate(), ...[1, 2, 3].map(i => shard(i))]);
    expect(f.guard().hold).toBe(false);
    expect(f.retried()).toBe(true);
  });

  it('retries a freeze ejection with more than 10 cancelled shards (no log reads)', () => {
    const f = fixture([gate(), ...Array.from({ length: 14 }, (_, i) => shard(i + 1))]);
    expect(f.guard().hold).toBe(false);
  });

  it('retries when every failed job is cancelled, even above the 10-job limit', () => {
    const f = fixture(Array.from({ length: 14 }, (_, i) => shard(i + 1)));
    expect(f.guard().hold).toBe(false);
  });

  it('retries a freeze ejection even when main looked green at removal', () => {
    const f = fixture([gate(), ...[1, 2].map(i => shard(i))], greenAtRemoval);
    expect(f.guard().hold).toBe(false);
  });

  it('still holds a real failing shard next to the freeze hold', () => {
    const f = fixture([gate(), shard(1, 'failure'), shard(2)], greenAtRemoval);
    expect(f.guard().hold).toBe(true);
  });

  it('still holds a merge-gate failure that is not the red-main-freeze hold', () => {
    const f = fixture([gate('2026-11-11T21:02:22Z   hold              required-checks        2 tests failed'), shard(1)], greenAtRemoval);
    expect(f.guard().hold).toBe(true);
  });

  it('still holds a merge-gate with a second hold reason next to the freeze', () => {
    const f = fixture([gate(`${FREEZE}\n2026-11-11T21:02:23Z   hold              required-checks        test red`), shard(1)], greenAtRemoval);
    expect(f.guard().hold).toBe(true);
  });

  it('still holds a merge-gate whose log does not show the freeze hold', () => {
    const f = fixture([gate('not a gate log'), shard(1)], greenAtRemoval);
    expect(f.guard().hold).toBe(true);
  });

  it('retries when the only merge-gate failure is the red-main freeze unreadable while main CI re-ran (transient fail-closed)', () => {
    const f = fixture([gate(fullLog())], [{ ...run(43786703233, 'success', '2026-11-11T21:30:00Z', '2026-11-11T21:40:00Z'), run_attempt: 2 }, greenAtRemoval[1]]);
    expect(f.guard().hold).toBe(false);
    expect(f.retried()).toBe(true);
  });

  it('still holds an unreadable freeze next to another fail-closed reason', () => {
    const line = '2026-11-16T02:19:19.9232865Z   fail-closed       red-main-freeze        red-main freeze unreadable: main CI run 1 is being re-run (attempt 2) — verdict pending\n2026-11-16T02:19:19.9Z   fail-closed       codeql                 unreadable';
    const f = fixture([gate(line)], greenAtRemoval);
    expect(f.guard().hold).toBe(true);
  });

  it('holds an unreadable freeze that is not the pending-rerun case', () => {
    const f = fixture([gate('2026-11-16T02:19:19Z   fail-closed       red-main-freeze        red-main freeze unreadable: HTTP 403')], greenAtRemoval);
    expect(f.guard().hold).toBe(true);
  });

  it('holds a pending-rerun freeze while a main run is still unfinished', () => {
    const line = '2026-11-16T02:19:19Z   fail-closed       red-main-freeze        red-main freeze unreadable: main CI run 1 is being re-run (attempt 2) — verdict pending';
    const open = { ...run(3, null, '2026-11-11T21:50:00Z', '2026-11-11T21:50:00Z'), status: 'in_progress', conclusion: null };
    const f = fixture([gate(fullLog())], [open, ...greenAtRemoval]);
    expect(f.guard().hold).toBe(true);
  });

  it('holds a pending-rerun freeze when the named run is missing or was cancelled', () => {
    const line = '2026-11-16T02:19:19Z   fail-closed       red-main-freeze        red-main freeze unreadable: main CI run 43786703233 is being re-run (attempt 2) — verdict pending';
    expect(fixture([gate(fullLog())], greenAtRemoval).guard().hold).toBe(true);
    expect(fixture([gate(fullLog())], [run(43786703233, 'cancelled', '2026-11-11T21:35:00Z', '2026-11-11T21:36:00Z'), ...greenAtRemoval]).guard().hold).toBe(true);
  });

  const PENDING = '2026-11-16T02:19:19Z   fail-closed       red-main-freeze        red-main freeze unreadable: main CI run 43786703233 is being re-run (attempt 2) — verdict pending';
  it('holds when the named attempt is not the run latest attempt', () => {
    const r = { ...run(43786703233, 'success', '2026-11-11T21:30:00Z', '2026-11-11T21:40:00Z'), run_attempt: 1 };
    expect(fixture([gate(fullLog())], [r, greenAtRemoval[1]]).guard().hold).toBe(true);
  });
  it('holds when a second hold sits outside the old 64 KiB tail window', () => {
    // A tail-only scan would see just the valid table below (one freeze row) and retry; the whole log shows two rows.
    const stray = `${TS}   hold              codeql                 CodeQL check failed`;
    const log = `${stray}\n${'x'.repeat(70 * 1024)}\n${fullLog()}`;
    const r = { ...run(43786703233, 'success', '2026-11-11T21:30:00Z', '2026-11-11T21:40:00Z'), run_attempt: 2 };
    expect(fixture([gate(log)], [r, greenAtRemoval[1]]).guard().hold).toBe(true);
  });
  it('holds when the gate log is too large to classify', () => {
    const log = `${'x'.repeat(4 * 1024 * 1024)}\n${PENDING}`;
    const r = { ...run(43786703233, 'success', '2026-11-11T21:30:00Z', '2026-11-11T21:40:00Z'), run_attempt: 2 };
    expect(fixture([gate(log)], [r, greenAtRemoval[1]]).guard().hold).toBe(true);
  });

  const att2 = [{ ...run(43786703233, 'success', '2026-11-11T21:30:00Z', '2026-11-11T21:40:00Z'), run_attempt: 2 }, greenAtRemoval[1]];
  const att2red = [att2[0], redAtRemoval[1]];
  it('holds a lone freeze row with no gate table', () => {
    expect(fixture([gate(PENDING_ROW)], att2).guard().hold).toBe(true);
  });
  it('holds when the final merge-gate HOLD line is missing', () => {
    expect(fixture([gate(fullLog({ final: false }))], att2).guard().hold).toBe(true);
  });
  it('holds when the #N: HOLD header is missing', () => {
    expect(fixture([gate(fullLog({ header: false }))], att2).guard().hold).toBe(true);
  });
  it('holds when an expected gate row is missing', () => {
    expect(fixture([gate(fullLog({ drop: ['ledger'] }))], att2).guard().hold).toBe(true);
  });
  it('holds when a malformed extra row sits in the table', () => {
    expect(fixture([gate(fullLog({ extra: [`${TS}   ??  garbled row`] }))], att2).guard().hold).toBe(true);
  });
  it('retries on a structurally complete log (control)', () => {
    expect(fixture([gate(fullLog())], att2).guard().hold).toBe(false);
  });
  it('holds when the log table belongs to another PR', () => {
    expect(fixture([gate(fullLog({ pr: 6903 }))], att2).guard().hold).toBe(true);
  });
  it('holds while a manual freeze is active, whatever the rerun state', () => {
    freezeState = { frozen: true, kind: 'manual', reason: 'operator' };
    expect(fixture([gate(fullLog())], att2).guard().hold).toBe(true);
  });
  it('holds when the shared freeze is unreadable', () => {
    freezeState = { error: 'branch unreadable' };
    expect(fixture([gate(fullLog())], att2).guard().hold).toBe(true);
  });
  it('holds when the log job is not the merge_group Merge gate run for this merge commit', () => {
    for (const bad of [{ name: 'other-job' }, { workflow_name: 'CI' }, { head_sha: 'd'.repeat(40) }, { conclusion: 'success' }]) {
      jobMeta = { ...goodJob(), ...bad };
      expect(fixture([gate(fullLog())], att2).guard().hold).toBe(true);
    }
  });
  it('holds when the job run is not the merge-gate workflow merge_group run for this merge commit (display names are not identity)', () => {
    for (const bad of [{ path: '.github/workflows/ci.yml' }, { event: 'push' }, { head_sha: 'd'.repeat(40) }, null]) {
      runMeta = bad === null ? null : { ...goodRun(), ...bad };
      expect(fixture([gate(fullLog())], att2).guard().hold).toBe(true);
    }
    runMeta = goodRun(); jobMeta = { ...goodJob(), run_id: 2 };
    expect(fixture([gate(fullLog())], att2).guard().hold).toBe(true);
  });
  it('main red at removal, green now, active manual freeze: no retry (blocked beats the main-red fallback)', () => {
    freezeState = { frozen: true, kind: 'manual', reason: 'operator' };
    expect(fixture([gate(fullLog())], att2red).guard().hold).toBe(true);
  });
  it('main red at removal, green now, unreadable gate log: no retry', () => {
    expect(fixture([gate(fullLog({ drop: ['ledger'] }))], att2red).guard().hold).toBe(true);
  });
  it('main red at removal, green now, no freeze: the retry still works', () => {
    expect(fixture([gate(fullLog())], att2red).guard().hold).toBe(false);
  });
});


// Incident facts are fixed here; mutations below remove one proof at a time.
function pendingFixture(edit = () => {}) {
  const n = 7496, N = 45625379144, group = 45637335054, summaryId = 139288907316;
  const bound = { run_id: group, run_attempt: 1, head_sha: mergeCommit, status: 'completed' };
  const parts = ['scan-chain', 'sim-scenarios', 'lane-pool-a', 'lane-pool-b', 'parallel'];
  const summary = { ...bound, id: summaryId, name: 'integration', conclusion: 'failure',
    steps: [{ name: 'Set up job', conclusion: 'success' }, { name: 'Gate on integration results', conclusion: 'failure' },
      { name: 'Complete job', conclusion: 'success' }] };
  const check = job => ({ ...job, details_url: `https://github.com/${repo}/actions/runs/${group}/job/${job.id}` });
  const cancelled = Array.from({ length: 27 }, (_, i) => ({ ...bound, id: 200 + i,
    name: i < 5 ? `integration-part (${parts[i]})` : `cancelled-${i}`, conclusion: 'cancelled' }));
  const latest = { ...run(N, 'success', '2026-11-11T21:30:00Z', '2026-11-11T21:40:00Z'), run_attempt: 3 };
  const state = {
    checks: [{ ...gate(), id: 139286224799 }, check(summary), ...cancelled,
      ...Array.from({ length: 6 }, (_, i) => ({ id: 300 + i, name: `passing-${i}`, status: 'completed', conclusion: 'success' }))],
    jobs: [summary, { ...bound, id: 199, name: 'changes', conclusion: 'success' }, ...cancelled],
    summary, groupRun: { id: group, path: '.github/workflows/ci.yml', event: 'merge_group', head_sha: mergeCommit },
    latest, named: { ...latest, run_attempt: 2, conclusion: 'failure' },
    main: [latest, greenAtRemoval[1]],
    log: fullLog({ pr: n }).replaceAll('43786703233', String(N)),
    gateJob: goodJob(), gateRun: goodRun(), freeze: { frozen: false }, clean: 'CLEAN',
    events: [removal()], overrides: new Map(),
  };
  edit(state);
  const calls = [], log = vi.fn();
  const exec = vi.fn((_command, args) => {
    const endpoint = args.find(a => a.startsWith(`repos/${repo}/`));
    if (!endpoint) {
      if (args.some(a => a.includes('isInMergeQueue'))) return JSON.stringify({ data: { repository: { pullRequest: { isInMergeQueue: false, headRefOid: head } } } });
      if (args.some(a => a.includes('timelineItems'))) return JSON.stringify({ data: { repository: { pullRequest: { timelineItems: { nodes: state.events, pageInfo: { hasPreviousPage: false } } } } } });
      if (args.includes('mergeStateStatus,headRefOid')) return JSON.stringify({ headRefOid: head, mergeStateStatus: state.clean });
      throw new Error('unexpected non-API read');
    }
    calls.push(endpoint);
    if (state.overrides.has(endpoint)) {
      const value = state.overrides.get(endpoint);
      if (value instanceof Error) throw value;
      return JSON.stringify(value);
    }
    if (endpoint.includes('/check-runs?')) return JSON.stringify({ total_count: state.checks.length, check_runs: state.checks });
    if (endpoint.endsWith('/jobs/50/logs')) return state.log;
    if (endpoint.endsWith('/jobs/50')) return JSON.stringify(state.gateJob);
    if (endpoint.endsWith('/runs/1')) return JSON.stringify(state.gateRun);
    if (endpoint.includes('/workflows/ci.yml/runs?')) {
      const items = endpoint.includes('created=<') ? [state.atRemoval ?? greenAtRemoval[1]] : state.main;
      return JSON.stringify({ total_count: items.length, workflow_runs: items });
    }
    if (endpoint.endsWith(`/runs/${N}/attempts/2`)) return JSON.stringify(state.named);
    if (endpoint.endsWith(`/runs/${N}`)) return JSON.stringify(state.latest);
    if (endpoint.endsWith(`/runs/${group}`)) return JSON.stringify(state.groupRun);
    if (endpoint.includes(`/runs/${group}/attempts/1/jobs?`)) return JSON.stringify({ total_count: state.jobs.length, jobs: state.jobs });
    const job = state.jobs.find(j => endpoint.endsWith(`/jobs/${j.id}`));
    if (job) return JSON.stringify(job);
    throw new Error(`unexpected read ${endpoint}`);
  });
  return { state, calls, exec, log, guard: () => mqSameHeadGuard({ repo, pr: n, head, now, exec, log,
    quarantine: { readList: null }, readFreeze: () => state.freeze }) };
}

const holdPending = edit => expect(pendingFixture(edit).guard().hold).toBe(true);

describe('pending freeze beside a summary failed only by cancelled needs (#7496)', () => {
  it('retries the #7496 shape', () => {
    const f = pendingFixture();
    expect(f.state.checks).toHaveLength(35);
    const result = f.guard();
    expect(result.hold, result.reason).toBe(false);
    expect(f.log.mock.calls.flat().join('\n')).toContain('infra retry 1/2');
  });
  it.each(['failure', 'timed_out', 'skipped', 'neutral', 'pending', 'missing', 'duplicated', 'extra', 'unknown', 'startup_failure'])(
    'holds when an integration-part member is %s', value => holdPending(s => {
      const j = s.jobs.find(j => j.name === 'integration-part (parallel)');
      if (value === 'missing') s.jobs.splice(s.jobs.indexOf(j), 1);
      else if (value === 'duplicated' || value === 'extra') s.jobs.push({ ...j, id: 999, name: value === 'extra' ? 'integration-part (other)' : j.name });
      else { j.conclusion = value; if (value === 'pending') j.status = 'in_progress'; }
    }));
  it.each(['cancelled', 'failure'])('holds when changes is %s', value => holdPending(s => { s.jobs[1].conclusion = value; }));
  it('holds when every need succeeded', () => holdPending(s => s.jobs.slice(2).forEach(j => { j.conclusion = 'success'; })));
  it.each([{ run_id: 7 }, { run_attempt: 2 }, { head_sha: head }, { id: 7 }, { name: 'other' }, { status: 'in_progress' }])(
    'holds when the summary binds to another run, attempt, commit or identity: %j', bad => holdPending(s => Object.assign(s.summary, bad)));
  it('holds when the summary binds to another workflow', () => holdPending(s => { s.groupRun.path = '.github/workflows/other.yml'; }));
  it.each([undefined, 0, -1, 1.5, '1', Number.MAX_SAFE_INTEGER + 1])('holds when run_attempt is missing or invalid: %s', value => holdPending(s => { s.summary.run_attempt = value; }));
  it.each(['absent', 'duplicated'])('holds when the summary is %s in its attempt jobs', value => holdPending(s => {
    if (value === 'absent') s.jobs.shift(); else s.jobs.push({ ...s.summary });
  }));
  it.each(['unreadable', 'truncated', 'inconsistent'])('holds when the attempt jobs list is %s', value => holdPending(s => {
    const endpoint = `repos/${repo}/actions/runs/45637335054/attempts/1/jobs?per_page=100&page=1`;
    s.overrides.set(endpoint, value === 'unreadable' ? new Error('unreadable') : { total_count: value === 'truncated' ? 999 : 1, jobs: s.jobs });
  }));
  it('holds a failed summary that is not in the P map, whatever drain.mqAggregateJobs says', () => {
    vi.stubEnv('WE_DRAIN_MQ_AGGREGATE_JOBS', '["other-summary"]');
    try { holdPending(s => { s.summary.name = 'other-summary'; s.checks[1].name = 'other-summary'; }); }
    finally { vi.unstubAllEnvs(); }
  });
  it.each(['test', 'coverage-merge'])('retries a proven %s summary on P independently of aggregate settings', name => {
    vi.stubEnv('WE_DRAIN_MQ_AGGREGATE_JOBS', '["other-summary"]');
    try {
      const f = pendingFixture(s => {
        s.summary.name = name; s.checks[1].name = name;
        s.summary.steps[1].name = name === 'test' ? 'Gate on shard results' : 'Require successful shards';
        const bound = { run_id: 45637335054, run_attempt: 1, head_sha: mergeCommit, status: 'completed' };
        s.jobs = [s.summary, { ...bound, id: 199, name: 'changes', conclusion: 'success' },
          ...Array.from({ length: UNIT_GROUPS }, (_, i) => ({ ...bound, id: 400 + i, name: `test-shard (${i + 1})`, conclusion: 'cancelled' }))];
        if (name === 'test') s.jobs.push(...['integration', 'standards', 'coverage-merge', 'host-paths'].map((n, i) => ({ ...bound, id: 500 + i, name: n, conclusion: 'success' })),
          { ...bound, id: 510, name: 'spec-tests', conclusion: 'skipped' });
      });
      expect(f.guard().hold).toBe(false);
    } finally { vi.unstubAllEnvs(); }
  });
  it.each(['run_id', 'run_attempt', 'head_sha'])('holds when an attempt job has mismatched %s', key => holdPending(s => { s.jobs[1][key] = key === 'head_sha' ? head : 99; }));
  it.each(['id', 'event', 'head_sha'])('holds when the CI run has mismatched %s', key => holdPending(s => { s.groupRun[key] = key === 'id' ? 99 : key === 'event' ? 'push' : head; }));
  it.each(['unreadable', 'foreign repo', 'query URL', 'missing steps', 'duplicate failed summary step'])(
    'holds when the summary evidence is %s', value => holdPending(s => {
      if (value === 'unreadable') s.overrides.set(`repos/${repo}/actions/jobs/139288907316`, new Error('unreadable'));
      if (value === 'foreign repo') s.checks[1].details_url = 'https://github.com/other/repo/actions/runs/45637335054/job/139288907316';
      if (value === 'query URL') s.checks[1].details_url += '?other=1';
      if (value === 'missing steps') delete s.summary.steps;
      if (value === 'duplicate failed summary step') s.summary.steps.push({ ...s.summary.steps[1] });
    }));
  it('holds an oversized five-page attempt jobs list and names operator inspection', () => {
    const f = pendingFixture(s => {
      for (let page = 1; page <= 5; page++) s.overrides.set(
        `repos/${repo}/actions/runs/45637335054/attempts/1/jobs?per_page=100&page=${page}`,
        { total_count: 501, jobs: Array.from({ length: 100 }, (_, i) => ({ ...s.jobs[1], id: page * 1000 + i })) });
    });
    const result = f.guard();
    expect(result.hold).toBe(true);
    expect(result.reason).toContain('operator must inspect');
    expect(f.calls.filter(c => c.includes('/attempts/1/jobs?'))).toHaveLength(5);
  });
  it('holds an extra failed step', () => holdPending(s => s.summary.steps.push({ name: 'Install', conclusion: 'failure' })));
  it('holds a #7487-shaped soak-shard failure', () => holdPending(s => s.checks.push({ id: 999, name: 'soak-shard (1)', status: 'completed', conclusion: 'failure' })));
  it.each(['unrecognized log', 'invalid gate URL'])('a failed P-map summary with %s holds and never falls to the main-red retry', value => {
    const f = pendingFixture(s => {
      s.atRemoval = { ...greenAtRemoval[1], conclusion: 'failure' };
      // Under the 10-job cap, with a readable non-infra log, so only the main-red fallback could authorize.
      s.checks = s.checks.filter(c => !/^cancelled-/.test(c.name));
      s.overrides.set(`repos/${repo}/actions/jobs/139288907316/logs`, 'AssertionError: expected 1 to be 2\n');
      if (value === 'unrecognized log') s.log = 'unrecognized gate output\n';
      else s.checks[0].details_url = 'https://github.com/other/repo/actions/runs/45637335054/job/139286224799';
    });
    const result = f.guard();
    expect(result.hold).toBe(true);
    expect(f.log.mock.calls.flat().join('\n')).not.toContain('infra retry');
  });
  it('on branch R a proven failed integration with 29 failed or cancelled jobs retries', () => {
    const f = redSummaryFixture();
    expect(f.state.checks.filter(c => c.conclusion !== 'success')).toHaveLength(29);
    expect(f.guard().hold).toBe(false);
    expect(f.log.mock.calls.flat().join('\n')).toContain('infra retry 1/2 (main green, PR CLEAN, infra)');
  });
  it.each(['incomplete log', 'gate job', 'gate run', 'shared freeze', 'stale main', 'unfinished run', 'not CLEAN'])(
    'P guards: %s', value => holdPending(s => {
      if (value === 'incomplete log') s.log = s.log.split('\n').slice(1).join('\n');
      if (value === 'gate job') s.gateJob.head_sha = head;
      if (value === 'gate run') s.gateRun.event = 'push';
      if (value === 'shared freeze') s.freeze = { error: 'unreadable' };
      if (value === 'stale main') s.latest.updated_at = '2026-11-11T18:00:00Z';
      if (value === 'unfinished run') s.main.push({ ...s.latest, id: 77, status: 'in_progress', conclusion: null });
      if (value === 'not CLEAN') s.clean = 'BLOCKED';
    }));
  it.each(['second blocking row', 'main not green', 'not CLEAN'])('R guards: %s', value => holdPending(s => {
    s.checks.splice(1, 1); s.log = FREEZE;
    if (value === 'second blocking row') s.log += `\n${TS}   hold              codeql                 failure`;
    if (value === 'main not green') s.latest.conclusion = 'failure';
    if (value === 'not CLEAN') s.clean = 'BLOCKED';
  }));
});

describe('settled green (ruling 9)', () => {
  it('accepts a later successful attempt (attempt 2 failure, attempt 3 success)', () => {
    const f = pendingFixture(s => s.checks.splice(1, 1));
    expect(f.guard().hold).toBe(false);
  });
  it.each(['failure', 'cancelled', 'unfinished'])('holds when the latest attempt is %s', value => holdPending(s => {
    s.latest.conclusion = value === 'unfinished' ? null : value;
    if (value === 'unfinished') s.latest.status = 'in_progress';
  }));
  it.each([undefined, 0, 1.5, '3', Number.MAX_SAFE_INTEGER + 1])('holds an invalid latest attempt %s', value => holdPending(s => { s.latest.run_attempt = value; }));
  it('holds a duplicated named run in the newest page', () => holdPending(s => { s.main.push({ ...s.latest }); }));
  it('holds a missing main commit', () => holdPending(s => { delete s.latest.head_sha; }));
  it('holds when the named run is outside the newest 100', () => holdPending(s => { s.main = greenAtRemoval; }));
  it.each(['latest unreadable', 'named unreadable', 'latest id', 'latest attempt', 'latest conclusion', 'latest sha', 'latest workflow', 'latest event', 'latest branch', 'named id', 'named attempt', 'named unfinished'])(
    'holds when runs/{N} or attempts/{A} is unreadable or mismatched: %s', value => holdPending(s => {
      const latest = { ...s.latest }, named = { ...s.named };
      const targets = { 'latest id': [latest, 'id', 9], 'latest attempt': [latest, 'run_attempt', 4],
        'latest conclusion': [latest, 'conclusion', 'failure'], 'latest sha': [latest, 'head_sha', head],
        'latest workflow': [latest, 'path', 'other'], 'latest event': [latest, 'event', 'merge_group'],
        'latest branch': [latest, 'head_branch', 'other'], 'named id': [named, 'id', 9],
        'named attempt': [named, 'run_attempt', 3], 'named unfinished': [named, 'status', 'in_progress'] };
      if (targets[value]) { const [obj, key, v] = targets[value]; obj[key] = v; }
      s.overrides.set(`repos/${repo}/actions/runs/45625379144`, value === 'latest unreadable' ? new Error('unreadable') : latest);
      s.overrides.set(`repos/${repo}/actions/runs/45625379144/attempts/2`, value === 'named unreadable' ? new Error('unreadable') : named);
    }));
  it('names the freeze attempt in the decline', () => {
    const f = pendingFixture(s => { s.latest.run_attempt = 1; });
    const result = f.guard();
    expect(result.hold).toBe(true);
    expect(result.reason).toMatch(/45625379144.*attempt 2.*latest attempt 1.*success/);
  });
});

function summaries(s, count) {
  for (let i = 1; i < count; i++) {
    const j = { ...s.summary, id: s.summary.id + i };
    s.jobs.push(j);
    s.checks.push({ ...j, details_url: `https://github.com/${repo}/actions/runs/45637335054/job/${j.id}` });
  }
}

// Synthetic R+S cases reuse the injected #7496 reader, clock, repo and head.
function redSummaryFixture(edit = () => {}) {
  const f = pendingFixture(s => {
    s.log = fullLog({ pr: 7496, rows: { 'red-main-freeze': FREEZE } });
    // API check-runs and attempt-jobs are independent responses, not aliased objects.
    s.jobs = s.jobs.map(j => j === s.summary ? j : structuredClone(j));
    edit(s);
  });
  const guard = f.guard;
  f.guard = () => {
    // Exercise the real resolver with explicit empty layers; never consult checkout
    // preferences, the operator store, ambient settings or ~/.claude.
    const cascade = policyCascade.cascadePolicy;
    const spy = vi.spyOn(policyCascade, 'cascadePolicy').mockImplementation((name, tool, options) =>
      cascade(name, tool, { ...options, platform: {}, operatorOverride: {}, env: {}, log: () => {} }));
    try { return guard(); } finally { spy.mockRestore(); }
  };
  return f;
}

const RS = 'pending freeze evidence unreadable or incomplete; operator must inspect failed jobs and enqueue manually';
function expectRedSummaryHold(edit, reason = RS) {
  const f = redSummaryFixture(edit);
  expect(f.guard().hold).toBe(true);
  const lines = f.log.mock.calls.flat();
  const decline = lines.find(line => line.startsWith('mq-same-head-retry-declined:'));
  expect(decline?.split(' — ')[1].split('; failed check(s):')[0]).toBe(reason);
  expect(lines.some(line => line.startsWith('mq-same-head-retry:'))).toBe(false);
  return f;
}

function redSummaryKind(s, name) {
  s.summary.name = name; s.checks[1].name = name;
  s.summary.steps[1].name = name === 'test' ? 'Gate on shard results' : 'Require successful shards';
  const bound = { run_id: 45637335054, run_attempt: 1, head_sha: mergeCommit, status: 'completed' };
  s.jobs = [s.summary, { ...bound, id: 199, name: 'changes', conclusion: 'success' },
    ...Array.from({ length: UNIT_GROUPS }, (_, i) => ({ ...bound, id: 400 + i, name: `test-shard (${i + 1})`, conclusion: 'cancelled' }))];
  if (name === 'test') s.jobs.push(...['integration', 'standards', 'coverage-merge', 'host-paths'].map((n, i) =>
    ({ ...bound, id: 500 + i, name: n, conclusion: 'success' })),
    { ...bound, id: 510, name: 'spec-tests', conclusion: 'skipped' });
}

describe.each(['P', 'R+S'])('spec-tests freeze proof on %s', branch => {
  function specFixture(edit = () => {}) {
    return redSummaryFixture(s => {
      if (branch === 'P') s.log = fullLog({ pr: 7496 }).replaceAll('43786703233', '45625379144');
      redSummaryKind(s, 'test');
      edit(s);
    });
  }
  it('accepts exactly one completed skipped whole job', () => {
    expect(specFixture().guard().hold).toBe(false);
  });
  it.each(['missing', 'duplicate', 'unfinished', 'bare success', 'bare cancelled', 'bare failure', 'mixed matrix', 'partial matrix', 'failed part', 'skipped part', 'extra part'])(
    'holds %s spec-tests evidence and names manual inspection', kind => {
      const f = specFixture(s => {
        const whole = s.jobs.find(j => j.name === 'spec-tests');
        if (kind === 'missing') s.jobs = s.jobs.filter(j => j !== whole);
        else if (kind === 'duplicate') s.jobs.push({ ...whole, id: 511 });
        else if (kind === 'unfinished') whole.status = 'in_progress';
        else if (kind.startsWith('bare ')) whole.conclusion = kind.slice(5);
        else {
          s.jobs = s.jobs.filter(j => j !== whole);
          s.jobs.push(...[1, 2, 3, 4, 5].map(part => ({ ...whole, id: 510 + part, name: `spec-tests (${part})`, conclusion: 'success' })));
          if (kind === 'mixed matrix') s.jobs.push(whole);
          if (kind === 'partial matrix') s.jobs.pop();
          if (kind === 'extra part') s.jobs.push({ ...whole, id: 516, name: 'spec-tests (6)', conclusion: 'success' });
          if (kind === 'failed part' || kind === 'skipped part') s.jobs.at(-1).conclusion = kind === 'failed part' ? 'failure' : 'skipped';
        }
      });
      const result = f.guard();
      expect(result.hold).toBe(true);
      expect(result.reason).toContain('operator must inspect');
      expect(f.log.mock.calls.flat().some(line => line.startsWith('mq-same-head-retry:'))).toBe(false);
    });
  it('accepts a complete successful or cancelled matrix with a cancelled dependency', () => {
    const f = specFixture(s => {
      const whole = s.jobs.find(j => j.name === 'spec-tests');
      s.jobs = s.jobs.filter(j => j !== whole);
      s.jobs.push(...[1, 2, 3, 4, 5].map(part => ({ ...whole, id: 510 + part, name: `spec-tests (${part})`, conclusion: part === 3 ? 'cancelled' : 'success' })));
    });
    expect(f.guard().hold).toBe(false);
  });
});

function secondRedSummary(s, bad = false) {
  // A separate CI run: integration itself is a failed summary in the first run,
  // so it cannot be a successful/cancelled need of test in that same attempt.
  const second = structuredClone(s);
  redSummaryKind(second, 'test');
  const group = 45637335055;
  second.summary.id = 139288907317;
  for (const j of second.jobs) { j.run_id = group; }
  if (bad) second.jobs.find(j => j.name === 'test-shard (3)').conclusion = 'failure';
  s.checks.push({ ...second.summary, details_url: `https://github.com/${repo}/actions/runs/${group}/job/${second.summary.id}` });
  s.overrides.set(`repos/${repo}/actions/jobs/${second.summary.id}`, second.summary);
  s.overrides.set(`repos/${repo}/actions/runs/${group}`, { ...s.groupRun, id: group });
  s.overrides.set(`repos/${repo}/actions/runs/${group}/attempts/1/jobs?per_page=100&page=1`,
    { total_count: second.jobs.length, jobs: second.jobs });
}

describe('main-is-red freeze beside a summary failed only by cancelled needs (#7697 shape)', () => {
  it('R+S retries with a proven integration above the ten-failed-job log-scan limit', () => {
    const f = redSummaryFixture();
    expect(f.state.checks.filter(c => c.conclusion !== 'success')).toHaveLength(29);
    expect(f.guard().hold).toBe(false);
    expect(f.log.mock.calls.flat().join('\n')).toContain('infra retry 1/2 (main green, PR CLEAN, infra)');
  });
  it('R+S uses R\'s completed green main rule while a newer main run is in progress', () => {
    const f = redSummaryFixture(s => {
      s.main.push({ ...s.latest, id: 77, created_at: '2026-11-11T21:50:00Z',
        updated_at: '2026-11-11T21:50:00Z', status: 'in_progress', conclusion: null });
    });
    expect(f.guard().hold).toBe(false);
    expect(f.log.mock.calls.flat().join('\n')).toContain('infra retry 1/2 (main green, PR CLEAN, infra)');
  });
  it('R+S retries the reported 30-check shape with 28 cancellations and two failures', () => {
    // Reconstructed shape only: this does not replace the required captured-input replay.
    const f = redSummaryFixture(s => {
      s.checks = s.checks.filter(check => check.conclusion !== 'success');
      s.checks.push({ id: 999, name: 'cancelled-27', status: 'completed', conclusion: 'cancelled' });
      s.atRemoval = redAtRemoval[1];
      s.main.push({ ...s.latest, id: 77, created_at: '2026-11-11T21:50:00Z',
        updated_at: '2026-11-11T21:50:00Z', status: 'in_progress', conclusion: null });
    });
    expect(f.state.checks).toHaveLength(30);
    expect(f.state.checks.filter(check => check.conclusion === 'cancelled')).toHaveLength(28);
    expect(f.state.checks.filter(check => check.conclusion === 'failure')).toHaveLength(2);
    expect(f.guard().hold).toBe(false);
    expect(f.log.mock.calls.flat().join('\n')).toContain('infra retry 1/2 (main green, PR CLEAN, infra)');
    const logReads = f.calls.filter(call => call.endsWith('/logs'));
    expect(logReads).toEqual([`repos/${repo}/actions/jobs/50/logs`]);
  });
  it.each(['header removed', 'final removed', 'row missing', 'row duplicated'])(
    'R+S holds an incomplete gate log: %s', value => expectRedSummaryHold(s => {
      const lines = s.log.split('\n');
      if (value === 'header removed') lines.shift();
      if (value === 'final removed') lines.pop();
      if (value === 'row missing') lines.splice(1, 1);
      if (value === 'row duplicated') lines.splice(1, 0, lines[1]);
      s.log = lines.join('\n');
    }));
  it('R+S holds a second blocking row inside the table', () => expectRedSummaryHold(s => {
    s.log = s.log.replace(/pass(\s+codeql\s+)/, 'hold$1');
  }));
  it('R+S holds an extra hold row outside the table', () => expectRedSummaryHold(s => {
    s.log += `\n${TS}   hold              codeql                 failure`;
  }));
  it('R+S holds an oversized gate log', () => expectRedSummaryHold(s => {
    s.log = `${'x'.repeat(4 * 1024 * 1024)}\n${s.log}`;
  }));
  it('R+S holds a malformed freeze row', () => expectRedSummaryHold(s => {
    s.log = s.log.replace(FREEZE, FREEZE.replace('hold', 'fail-closed'));
  }));
  it('R+S holds an unreadable gate log', () => expectRedSummaryHold(s => {
    s.overrides.set(`repos/${repo}/actions/jobs/50/logs`, new Error('timeout'));
  }));
  it('R+S holds a gate job on another commit', () => expectRedSummaryHold(s => { s.gateJob.head_sha = head; }));
  it('R+S holds a gate run with event push', () => expectRedSummaryHold(s => { s.gateRun.event = 'push'; }));
  it('R+S holds a gate run from another workflow path', () => expectRedSummaryHold(s => {
    s.gateRun.path = '.github/workflows/ci.yml';
  }));
  it('R+S holds an unreadable shared freeze', () => expectRedSummaryHold(s => { s.freeze = { error: 'unreadable' }; }));
  it('R+S holds an active shared freeze', () => expectRedSummaryHold(s => { s.freeze = { frozen: true }; }));
  it('R+S holds a summary with an extra failed step', () => expectRedSummaryHold(s => {
    s.summary.steps.push({ name: 'Install', conclusion: 'failure' });
  }));
  it.each(['failed', 'skipped', 'missing'])('R+S holds an integration-part need that was %s', value => expectRedSummaryHold(s => {
    const index = s.jobs.findIndex(j => j.name === 'integration-part (parallel)');
    if (value === 'missing') s.jobs.splice(index, 1);
    else s.jobs[index].conclusion = value === 'failed' ? 'failure' : value;
  }));
  it('R+S holds a cancelled changes need', () => expectRedSummaryHold(s => { s.jobs[1].conclusion = 'cancelled'; }));
  it('R+S holds all needs successful', () => expectRedSummaryHold(s => {
    s.jobs.slice(2).forEach(j => { j.conclusion = 'success'; });
  }));
  it.each(['run_id', 'run_attempt'])(
    'R+S holds a summary job whose %s differs from the jobs list', key => expectRedSummaryHold(s => {
      s.jobs[0] = { ...s.summary, [key]: 99 };
      s.overrides.set(`repos/${repo}/actions/jobs/${s.summary.id}`, s.summary);
    }));
  it.each(['total_count mismatch', 'duplicate id'])(
    'R+S holds malformed attempt-jobs pagination: %s', value => expectRedSummaryHold(s => {
      if (value === 'duplicate id') s.jobs.push({ ...s.jobs[1] });
      else s.overrides.set(`repos/${repo}/actions/runs/45637335054/attempts/1/jobs?per_page=100&page=1`,
        { total_count: 1, jobs: s.jobs });
    }));
  it('R+S holds when the budget runs out before the summary proof', () => {
    const f = expectRedSummaryHold(s => summaries(s, 9));
    expect(f.calls).toHaveLength(28);
    expect(f.calls.some(c => c.includes('/workflows/ci.yml/runs?'))).toBe(false);
  });
  it('an unmapped failure next to the freeze stays on the ordinary route', () => expectRedSummaryHold(s => {
    Object.assign(s.checks.find(c => c.name === 'cancelled-5'), { name: 'soak-shard (1)', conclusion: 'failure' });
  }, 'failed-job count exceeds 10-job limit; operator must inspect failed jobs and enqueue manually'));
  it('a real failing test-shard next to the freeze stays on the ordinary route, compact fixture', () => expectRedSummaryHold(s => {
    s.checks[0].name = 'merge-gate';
    s.checks = [s.checks[0], s.checks[1], { ...shard(3, 'failure'), name: 'test-shard (3)',
      details_url: `https://github.com/${repo}/actions/runs/45637335054/job/103` }];
    s.overrides.set(`repos/${repo}/actions/jobs/${s.summary.id}/logs`, 'AssertionError: expected 1 to be 2\n');
    s.overrides.set(`repos/${repo}/actions/jobs/103/logs`, 'AssertionError: expected 1 to be 2\n');
    s.overrides.set(`repos/${repo}/commits/${head}/check-runs?filter=all&per_page=100&page=1`, new Error('head checks unreadable'));
  }, 'non-infrastructure failed check(s): merge-gate, integration, test-shard (3); main was not red at removal'));
  it.each(['failure', 'stale'])('R+S holds while main is not green or stale: %s', value => expectRedSummaryHold(s => {
    if (value === 'stale') {
      s.latest.updated_at = '2026-11-11T18:00:00Z';
      s.overrides.set(`repos/${repo}/git/ref/heads/main`, { object: { sha: head } });
    } else s.latest.conclusion = value;
  }, `main CI is not green (newest completed run 45625379144 ${value === 'stale'
    ? 'stale (older than 2h); wait for fresh main CI before retrying' : 'concluded failure'})`));
  it('R+S holds a PR that is not CLEAN', () => expectRedSummaryHold(s => { s.clean = 'BLOCKED'; }, 'PR is not CLEAN (BLOCKED)'));
  it('R+S holds a third failed removal', () => expectRedSummaryHold(s => {
    s.events.push({ ...removal(), createdAt: '2026-11-11T21:12:00Z' }, { ...removal(), createdAt: '2026-11-11T21:13:00Z' });
  }, 'retry bound reached (this head already had its single retry)'));
  it.each(['coverage-merge', 'test'])('R+S retries with %s as the proven summary', name => {
    const f = redSummaryFixture(s => redSummaryKind(s, name));
    expect(f.guard().hold).toBe(false);
    expect(f.log.mock.calls.flat().join('\n')).toContain('infra retry 1/2 (main green, PR CLEAN, infra)');
  });
  it('R+S retries with integration and test both proven', () => {
    const f = redSummaryFixture(s => secondRedSummary(s));
    expect(f.guard().hold).toBe(false);
    expect(f.calls.filter(c => c.includes('/attempts/1/jobs?'))).toHaveLength(2);
    expect(f.log.mock.calls.flat().join('\n')).toContain('infra retry 1/2 (main green, PR CLEAN, infra)');
  });
  it('R+S holds when one of two summaries fails its proof', () => expectRedSummaryHold(s => secondRedSummary(s, true)));
  it('R+S takes retry 2/2 after a second R+S removal', () => {
    const f = redSummaryFixture(s => {
      s.events.push({ __typename: 'AddedToMergeQueueEvent', createdAt: '2026-11-11T21:12:00Z' },
        { ...removal(), createdAt: '2026-11-11T21:13:00Z' });
    });
    expect(f.guard().hold).toBe(false);
    expect(f.log.mock.calls.flat().join('\n')).toContain('infra retry 2/2 (main green, PR CLEAN, infra)');
    expect(f.exec.mock.calls.at(-1)[1]).toEqual(['pr', 'view', '7496', '--repo', repo, '--json', 'mergeStateStatus,headRefOid']);
    expect(f.exec.mock.calls.filter(([, args]) => args.includes('mergeStateStatus,headRefOid'))).toHaveLength(2);
    expect(f.calls.filter(c => c.includes('/attempts/1/jobs?'))).toHaveLength(1);
  });
  it('R+S applies the R main rule without P-only named-run reads', () => {
    const f = redSummaryFixture(s => { s.main = greenAtRemoval; });
    expect(f.guard().hold).toBe(false);
    expect(f.calls).not.toContain(`repos/${repo}/actions/runs/45625379144`);
    expect(f.exec.mock.calls.every(([command]) => command === 'gh')).toBe(true);
  });
});

describe('budget', () => {
  it('#7496 path makes the exact call list', () => {
    const f = pendingFixture();
    expect(f.guard().hold).toBe(false);
    expect(f.calls).toEqual([
      `repos/${repo}/commits/${mergeCommit}/check-runs?filter=all&per_page=100&page=1`,
      `repos/${repo}/actions/jobs/50/logs`, `repos/${repo}/actions/jobs/50`, `repos/${repo}/actions/runs/1`,
      `repos/${repo}/actions/jobs/139288907316`, `repos/${repo}/actions/runs/45637335054`,
      `repos/${repo}/actions/runs/45637335054/attempts/1/jobs?per_page=100&page=1`,
      `repos/${repo}/actions/workflows/ci.yml/runs?branch=main&event=push&per_page=100`,
      `repos/${repo}/actions/workflows/ci.yml/runs?branch=main&event=push&status=completed&created=<2026-11-11T21:11:00.000Z&per_page=100`,
      `repos/${repo}/actions/runs/45625379144`, `repos/${repo}/actions/runs/45625379144/attempts/2`,
    ]);
  });
  it('holds at exhaustion before the proof, keeping the 2-call reserve', () => {
    const f = pendingFixture(s => summaries(s, 9));
    expect(f.guard().hold).toBe(true);
    expect(f.calls).toHaveLength(28);
    expect(f.calls.some(c => c.includes('/workflows/ci.yml/runs?'))).toBe(false);
  });
  it('holds at exhaustion before the ruling 9 reads', () => {
    const f = pendingFixture(s => summaries(s, 8));
    expect(f.guard().hold).toBe(true);
    expect(f.calls).toHaveLength(30);
    expect(f.calls).not.toContain(`repos/${repo}/actions/runs/45625379144`);
  });
  it('counts the gate-run read', () => {
    const f = pendingFixture(s => summaries(s, 8)); f.guard();
    expect(f.calls).toContain(`repos/${repo}/actions/runs/1`);
    expect(f.calls).toHaveLength(30);
  });
  it('grants 2/2 after one manual re-add and holds the third', () => {
    const add = { __typename: 'AddedToMergeQueueEvent', createdAt: '2026-11-11T21:12:00Z' };
    const f = pendingFixture(s => { s.events.push(add, { ...removal(), createdAt: '2026-11-11T21:13:00Z' }); });
    expect(f.guard().hold).toBe(false);
    expect(f.log.mock.calls.flat().join('\n')).toContain('infra retry 2/2');
    holdPending(s => { s.events.push(add, { ...add, createdAt: '2026-11-11T21:13:00Z' }); });
  });
});

describe('a queue run that merge-gate held only while waiting for the red team lets the same head enter again', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(now); jobMeta = goodJob(); runMeta = goodRun(); freezeState = { frozen: false }; });
  afterEach(() => vi.useRealTimers());
  const passRow = `${TS}   pass              ${'red-main-freeze'.padEnd(22)} no freeze`;
  const redRow = (reason, status = 'hold') => `${TS}   ${status.padEnd(17)} ${'red-team'.padEnd(22)} ${reason}`;
  const NO_RESULT = 'waiting for the red team: no result yet on this head';
  const waitLog = (reason = NO_RESULT, rows = {}, status) =>
    fullLog({ rows: { 'red-main-freeze': passRow, 'red-team': redRow(reason, status), ...rows } });

  const times = { head_sha: mergeCommit, started_at: '2026-11-11T21:01:00Z', completed_at: '2026-11-11T21:02:30Z' };
  const redGate = log => ({ ...gate(log), ...times });
  const mainRed = [run(2, 'failure', '2026-11-11T21:30:00Z', '2026-11-11T21:40:00Z'), greenAtRemoval[1]];
  const aggregate = { id: 60, name: 'ci / test', status: 'completed', conclusion: 'failure', ...times,
    details_url: `https://github.com/${repo}/actions/runs/9/job/60` };
  const bound = { run_id: 9, run_attempt: 1, head_sha: mergeCommit, status: 'completed' };
  const summaryJob = (...more) => ({ ...bound, id: 60, name: 'ci / test', conclusion: 'failure',
    steps: [{ name: 'Set up job', conclusion: 'success' }, { name: 'Gate on shard results', conclusion: 'failure' }, ...more] });
  // The summary's own run: its dependencies, the first shard with the given conclusion.
  const aggregateRun = (summary, firstShard = 'cancelled') => {
    aggregateMeta = summary;
    aggregateJobs = [summary, ...['changes', 'integration', 'standards', 'coverage-merge', 'host-paths', 'spec-tests',
      ...Array.from({ length: UNIT_GROUPS }, (_, i) => `test-shard (${i + 1})`)].map((name, i) => ({ ...bound, id: 600 + i, name,
      conclusion: name === 'spec-tests' ? 'skipped' : name === 'test-shard (1)' ? firstShard : 'success' }))];
  };
  const holds = (checks, mainRuns = greenAtRemoval, views, removals) => fixture(checks, mainRuns, views, removals).guard().hold;

  it.each(['hold', 'fail-closed'])('releases the head with no rerun and no operator (%s row)', status => {
    const f = fixture([redGate(waitLog(undefined, {}, status))], greenAtRemoval);
    expect(f.guard().hold).toBe(false);
    expect(f.retried()).toBe(true);
    expect(f.log.mock.calls.flat().join('\n')).toContain('red-team wait retry 1/2');
  });
  // The log as the gate itself writes it: its own thread read, rows and printer, nothing hand-made.
  const printedLog = (readComments) => {
    const redTeamThread = readRedTeamThreadFact({ repo, num: pr, head, labels: [], readComments, readHold: () => ({ ok: true }) });
    const doc = 'diff --git a/docs/a.md b/docs/a.md\n@@ -0,0 +1 @@\n+doc\n';
    const result = evaluatePrGates({ repo, num: pr, defaultBranch: 'main',
      pr: { number: pr, title: 't', body: 'A real body', baseRefName: 'main', headRefName: 'lane/x', headRefOid: head,
        isCrossRepository: false, labels: [{ name: 'ready-to-merge' }, { name: 'review:accepted' }],
        commits: [{ oid: head, messageHeadline: 'x', messageBody: 'Co-Authored-By: Claude <noreply@anthropic.com>' }], statusCheckRollup: [] },
      manifest: { live: null },
      netSignals: { scored: true, changedFiles: ['docs/a.md'], diffLines: 2, humanBasisFiles: ['docs/a.md'], cumulativeDiffLines: 2,
        basisNarrowed: true, netDiffText: { text: doc, scored: true, rev: head }, diffHunks: '' },
      acceptance: { headSha: head, acceptedSha: head, acceptedDiff: null, acceptedContribution: null, operatorClearance: null,
        humanClearedSha: null, headDiff: null, headContribution: null, headReadFailed: false },
      bodyHistory: { bodies: ['A real body'], complete: true }, duplicateIds: { main: [], group: [] },
      redMain: { source: 'freeze board', frozen: false }, enqueueClearance: null,
      redTeamCheck: { ok: true, reason: 'red-team check run succeeded on head' }, redTeamThread,
      ledger: { authority: 'labels', folded: null, derived: null }, pinnedHead: { sha: head }, gatePaths: { files: ['docs/a.md'] },
    }, { mergeEvent: 'merge_group', redTeamInQueue: { value: 'hold' }, write: () => {} });
    const verdict = evaluateGroup([result], { complete: true, reasons: [] });
    return `${formatPrResult(result)}\nmerge-gate: HOLD — ${verdict.reason}`.split('\n').map((line) => `${TS} ${line}`).join('\n');
  };
  it('releases on the log the gate prints for a head with no result yet', () => {
    expect(holds([redGate(printedLog(() => []))])).toBe(false);
  });
  it('holds on the log the gate prints for an unreadable thread', () => {
    expect(holds([redGate(printedLog(() => { throw new Error('HTTP 502'); }))])).toBe(true);
  });
  it('releases beside cancelled runs, and beside an aggregate that failed at its summary step only', () => {
    expect(holds([redGate(waitLog()), shard(1)])).toBe(false);
    aggregateRun(summaryJob());
    expect(holds([redGate(waitLog()), shard(1), aggregate])).toBe(false);
  });
  it('keeps the hold when the cancelled check is not a dependency that failed the aggregate', () => {
    aggregateRun(summaryJob(), 'success');
    const unrelated = { id: 130, name: 'ci / lint', status: 'completed', conclusion: 'cancelled' };
    expect(holds([redGate(waitLog()), unrelated, aggregate])).toBe(true);
  });
  it.each([
    ['an older log whose thread was unreadable', 'waiting for the red team: comment thread unreadable or incomplete after 3 tries'],
    ['an older log whose result was not published', 'waiting for the red team: a result for this head is not published yet, or that hold is unreadable'],
    ['an older log with no recorded result', 'waiting for the red team: post-accept red team has no recorded result on the live head'],
    ['an older log with an unsealed result','waiting for the red team: post-accept red team result is not published yet (stored evidence not sealed); hold until the sweep publishes it'],
    ['a not-published result', 'red-team evidence unread: post-accept red team result is not published yet (stored evidence not sealed)'],
  ])('keeps the hold for %s', (_name, reason) => {
    expect(holds([redGate(waitLog(reason))])).toBe(true);
  });
  const evidence = { infra: 'red-team-wait', mainGreen: true, mergeState: 'CLEAN' };
  const added = { __typename: 'AddedToMergeQueueEvent', createdAt: '2026-11-11T21:12:00Z' };
  const decide = nodes => decideMqSameHead({ pr, head, mergeState: 'CLEAN', retryEvidence: evidence,
    timeline: { nodes, hasPreviousPage: false } });
  it('releases one removal on red-team-wait evidence', () => expect(decide([removal()]).hold).toBe(false));
  it('still holds a third removal', () => expect(decide([removal(), removal(), removal()]).hold).toBe(true));
  it('still holds when the second re-entry is spent', () => {
    expect(decide([removal(), added, removal(), added]).hold).toBe(true);
  });
  // The same two caps through the whole guard, with a real wait log.
  it.each([['a third removal', 3], ['a spent second re-entry', [removal(), added, removal(), added]]])(
    'the guard holds %s', (_name, removals) => {
      expect(holds([redGate(waitLog())], greenAtRemoval, [], removals)).toBe(true);
    });
  // One open rerun elsewhere must not carry a job whose own rerun ended without a verdict.
  const rerunOf = (check, id, conclusion) => ({ ...check, id, conclusion, started_at: '2026-11-11T21:03:00Z',
    completed_at: '2026-11-11T21:04:00Z', details_url: check.details_url.replace(/[0-9]+$/, String(id)) });
  it.each(['cancelled', 'timed_out'])('keeps the hold for an aggregate whose rerun was %s beside a gate with none', conclusion => {
    aggregateRun(summaryJob());
    expect(holds([redGate(waitLog()), shard(1), aggregate, rerunOf(aggregate, 61, conclusion)])).toBe(true);
  });
  it.each(['cancelled', 'timed_out'])('keeps the hold for a gate whose rerun was %s beside an aggregate with none', conclusion => {
    aggregateRun(summaryJob());
    const red = { ...redGate(waitLog()), head_sha: mergeCommit };
    expect(holds([red, shard(1), aggregate, rerunOf(red, 52, conclusion)])).toBe(true);
  });
  const otherViews = [
    ['UNSTABLE', { mergeStateStatus: 'UNSTABLE' }],
    ['BLOCKED', { mergeStateStatus: 'BLOCKED' }],
    ['unknown', { mergeStateStatus: null }],
    ['on a moved head', { headRefOid: 'e'.repeat(40) }],
  ];
  it.each(otherViews)('keeps the hold when the PR is %s', (_name, view) => {
    expect(holds([redGate(waitLog())], greenAtRemoval, [view])).toBe(true);
  });
  // After a second removal the state is read once more, last: the first read is CLEAN, only that one sees the change.
  it('releases after a second removal when the last read is still CLEAN', () => {
    expect(holds([redGate(waitLog())], greenAtRemoval, [], 2)).toBe(false);
  });
  it.each(otherViews)('keeps the hold when the PR is %s only at the last read', (_name, later) => {
    expect(holds([redGate(waitLog())], greenAtRemoval, [{}, later], 2)).toBe(true);
  });
  it('keeps the hold while main CI is red', () => {
    expect(holds([redGate(waitLog())], mainRed)).toBe(true);
  });
  it('keeps the hold while another check is still running', () => {
    expect(holds([redGate(waitLog()), { id: 120, name: 'ci / lint', status: 'in_progress', conclusion: null }])).toBe(true);
  });
  it('keeps the hold for an aggregate that failed by itself', () => {
    aggregateRun(summaryJob({ name: 'Enforce coverage thresholds', conclusion: 'failure' }));
    expect(holds([redGate(waitLog()), shard(1), aggregate])).toBe(true);
  });
  it('keeps the hold after a second failed merge-gate attempt', () => {
    const second = { ...redGate(waitLog()), id: 51, started_at: '2026-11-11T21:03:00Z', completed_at: '2026-11-11T21:04:00Z',
      details_url: `https://github.com/${repo}/actions/runs/1/job/51` };
    expect(holds([redGate(waitLog()), second])).toBe(true);
  });
  it.each([
    ['workflow', { path: '.github/workflows/other.yml' }],
    ['event', { event: 'pull_request' }],
    ['commit', { head_sha: 'e'.repeat(40) }],
  ])('keeps the hold when the run has the wrong %s', (_name, over) => {
    runMeta = { ...goodRun(), ...over };
    expect(holds([redGate(waitLog())])).toBe(true);
  });
  it.each([['name', { name: 'other' }], ['workflow name', { workflow_name: 'CI' }], ['commit', { head_sha: 'e'.repeat(40) }]])(
    'keeps the hold when the job has the wrong %s', (_name, over) => {
      jobMeta = { ...goodJob(), ...over };
      expect(holds([redGate(waitLog())])).toBe(true);
    });
  it.each([
    ['after the footer', `${waitLog()}\n${TS}   hold              ${'codeql'.padEnd(22)} late`],
    ['before the tables', `${TS}   fail-closed       ${'codeql'.padEnd(22)} early\n${waitLog()}`],
  ])('keeps the hold for a blocking row %s', (_name, log) => {
    expect(holds([redGate(log)])).toBe(true);
  });
  it.each([
    ['an open confirmed break', waitLog('post-accept red team confirmed a break requiring send-back')],
    ['the blocked label', waitLog('state is red-team:blocked')],
    ['unread or unpublished evidence', waitLog('red-team evidence unread: comment thread unreadable')],
    ['a second blocking row', waitLog(undefined, { codeql: `${TS}   hold              ${'codeql'.padEnd(22)} CodeQL check failed` })],
    ['a truncated table', fullLog({ rows: { 'red-team': redRow('waiting for the red team: x') }, final: false })],
  ])('keeps the hold for %s', (_name, log) => {
    expect(holds([redGate(log)])).toBe(true);
  });
  const groupLog = (other, mine = null) => {
    const table = (num, red) => fullLog({ pr: num, final: false, rows: { 'red-main-freeze': passRow, ...(red ? { 'red-team': redRow(red) } : {}) } })
      .replace(`#${num}: HOLD`, `#${num}: ${red ? 'HOLD' : 'PASS'}`);
    const held = [mine && `#${pr}`, other && '#77'].filter(Boolean).join(', ');
    return `${table(pr, mine)}\n${table(77, other)}\n${TS} merge-gate: HOLD — held: ${held}`;
  };
  it('releases a good companion of a group that failed only on another member waiting', () => {
    expect(holds([redGate(groupLog(NO_RESULT))])).toBe(false);
    expect(holds([redGate(groupLog(NO_RESULT, NO_RESULT))])).toBe(false);
  });
  it('keeps a companion with its own blocking row missing from the final held list', () => {
    const log = groupLog(NO_RESULT, NO_RESULT).replace(`held: #${pr}, #77`, 'held: #77');
    expect(holds([redGate(log)])).toBe(true);
  });
  it('keeps the hold for a log with two final HOLD lines', () => {
    const log = `${waitLog()}\n${TS} merge-gate: HOLD — held: #${pr}`;
    expect(holds([redGate(log)])).toBe(true);
  });
  it('keeps a companion held when another member has an open break', () => {
    expect(holds([redGate(groupLog('post-accept red team confirmed a break requiring send-back'))])).toBe(true);
  });
  it('keeps the hold next to a real failing check', () => {
    expect(holds([redGate(waitLog()), shard(1, 'failure')])).toBe(true);
  });
  it('keeps the hold when the job URL names another run than the job belongs to', () => {
    const gateCheck = redGate(waitLog());
    expect(holds([{ ...gateCheck, details_url: gateCheck.details_url.replace('/runs/1/', '/runs/2/') }])).toBe(true);
  });
  it('releases beside more than ten cancelled shards, and not when one of them really failed', () => {
    const shards = Array.from({ length: 14 }, (_, i) => shard(i + 1));
    expect(holds([redGate(waitLog()), ...shards])).toBe(false);
    expect(holds([redGate(waitLog()), ...shards, shard(15, 'failure')])).toBe(true);
  });
  it('releases beside more than ten cancelled shards and a proven failed aggregate, not an unproven one', () => {
    const checks = () => [redGate(waitLog()), ...Array.from({ length: 14 }, (_, i) => shard(i + 1)), aggregate];
    aggregateRun(summaryJob());
    expect(holds(checks())).toBe(false);
    aggregateRun(summaryJob({ name: 'Enforce coverage thresholds', conclusion: 'failure' }));
    expect(holds(checks())).toBe(true);
    aggregateRun(summaryJob(), 'success');
    expect(holds(checks())).toBe(true);
  });
  // The reason and the freeze row are both acceptable here: only the missing piece can hold these.
  it.each([
    ['with one gate row missing', { drop: ['codeql'] }],
    ['without its final line', { final: false }],
  ])('keeps the hold for a wait log %s', (_name, cut) => {
    const rows = { 'red-main-freeze': passRow, 'red-team': redRow(NO_RESULT) };
    expect(holds([redGate(fullLog({ rows }))])).toBe(false);
    expect(holds([redGate(fullLog({ rows, ...cut }))])).toBe(true);
  });
});
