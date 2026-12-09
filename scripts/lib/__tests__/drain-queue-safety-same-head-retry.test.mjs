// @vitest-environment node
/** @repo-scanning-test scope=files — the CI producer pin scans an injected temporary workflow tree. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import unreadableBreak from '../../conveyor/soak/breaks/mq-unreadable-log-single-retry.mjs';
import { mqSameHeadGuard, decideMqSameHead, createMqSameHeadRefreshStore } from '../drain-queue-safety.mjs';
import * as mqReruns from '../drain-mq-flake-rerun.mjs';
import * as policyCascade from '../policy-cascade.mjs';
import * as settingsFiles from '../settings-files.mjs';
import { scopedScanFiles } from '../repo-scan-tests.mjs';

// A merge-queue failed_checks removal whose ONLY failing tests are in the active red-main quarantine
// earns exactly one retry per head. Everything else (and anything unreadable) stays declined.
const head = '6499b61098f2' + '0'.repeat(28);
const prior = 'a'.repeat(40);
const mergeCommit = 'b'.repeat(40);
const pr = 6499, repo = 'fixture/drain';
const NOW = 1_800_000_000_000;
const FILE = 'scripts/lib/__tests__/flaky.test.mjs';
const NAME = 'suite > case';
const AGG = '##[error]Unit shards did not succeed.\n##[error]Process completed with exit code 1.\n';

const removed = () => ({
  __typename: 'RemovedFromMergeQueueEvent', reason: 'failed_checks', createdAt: '2026-11-07T22:21:51Z',
  beforeCommit: { oid: mergeCommit, parents: { nodes: [{ oid: prior }, { oid: head }] } },
});
const added = { __typename: 'AddedToMergeQueueEvent', createdAt: '2026-11-07T23:00:00Z' };
const entry = (test, extra = {}) => ({ test, brokenSha: prior, owner: 'o', reason: 'r', addedAt: NOW - 1000, expiresAt: NOW + 3_600_000, ...extra });
const logOf = (...failures) => `${failures.map(([file, name]) => ` FAIL  ${file} > ${name}`).join('\n')}\n Test Files  ${new Set(failures.map(([file]) => file)).size} failed | 160 passed (161)\n      Tests  ${failures.length} failed | 7000 passed (7001)\n##[error]Process completed with exit code 1.\n`;

function fixture(test) {
  const f = {
    events: [removed()], live: { headRefOid: head, mergeStateStatus: 'CLEAN' },
    list: { ok: true, list: { version: 1, entries: [entry(`${FILE}::${NAME}`)], mode: 'quarantine' } },
    checks: [
      { id: 31, name: 'test-shard (5)', status: 'completed', conclusion: 'failure', output: { title: '', summary: '' } },
      { id: 32, name: 'test', status: 'completed', conclusion: 'failure', output: { title: '', summary: '' } },
      { id: 33, name: 'coverage-merge', status: 'completed', conclusion: 'failure', output: { title: '', summary: '' } },
      { id: 34, name: 'test-shard (1)', status: 'completed', conclusion: 'success', output: { title: '', summary: '' } },
    ],
    logs: { 31: logOf([FILE, NAME]), 32: AGG, 33: AGG }, log: vi.fn(),
  };
  f.exec = vi.fn((command, args) => {
    if (command !== 'gh') throw new Error('unexpected non-GitHub IO');
    if (args.some(arg => arg.includes('isInMergeQueue')))
      return JSON.stringify({ data: { repository: { pullRequest: { isInMergeQueue: false, headRefOid: head } } } });
    if (args.some(arg => arg.includes('timelineItems')))
      return JSON.stringify({ data: { repository: { pullRequest: { timelineItems: { nodes: f.events, pageInfo: { hasPreviousPage: false } } } } } });
    if (args.includes('mergeStateStatus,headRefOid')) return JSON.stringify(f.live);
    const endpoint = args.find(arg => arg.startsWith(`repos/${repo}/`)) ?? '';
    if (endpoint.includes('/check-runs')) return JSON.stringify({ total_count: f.checks.length, check_runs: f.checks });
    const meta = /\/actions\/jobs\/(\d+)$/.exec(endpoint);
    if (meta) {
      const check = f.checks.find(c => String(c.id) === meta[1]);
      return JSON.stringify({ name: f.jobName?.[meta[1]] ?? check?.name, head_sha: f.jobSha ?? mergeCommit });
    }
    const job = /\/actions\/jobs\/(\d+)\/logs/.exec(endpoint);
    if (job) {
      if (f.logs[job[1]] === undefined) throw new Error('log unavailable');
      return f.logs[job[1]];
    }
    // The main-CI history must not be needed for quarantine-covered failures.
    throw new Error(`unexpected GitHub read: ${args.join(' ')}`);
  });
  f.guard = () => mqSameHeadGuard({ repo, pr, head, exec: f.exec, log: f.log,
    quarantine: { readList: () => f.list, now: () => NOW } });
  test(f);
}

const declined = f => f.log.mock.calls.map(([line]) => line).filter(line => /^mq-same-head-retry-declined:/.test(line));

describe('S1 copy histories through mqSameHeadGuard', () => {
  const actualCascade = policyCascade.cascadePolicy;
  let root;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'mq-s1-copies-'));
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.spyOn(settingsFiles, 'readSettings').mockReturnValue({ drain: {} });
    vi.spyOn(policyCascade, 'cascadePolicy').mockImplementation((policy, tool, options) =>
      actualCascade(policy, tool, { ...options, env: {}, platform: {}, operatorOverride: {} }));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    rmSync(root, { recursive: true, force: true });
  });

  const historyFixture = (test, { secondAggregator = false, cancelledRegroup = false } = {}) => fixture(f => {
    const removedAt = Date.parse(removed().createdAt);
    const c = (id, name, start, end, conclusion = 'failure') => ({
      id: id + 1000, name, status: 'completed', conclusion, head_sha: mergeCommit,
      app: { slug: 'github-actions', id: 15368 },
      started_at: new Date(removedAt + start).toISOString(), completed_at: new Date(removedAt + end).toISOString(),
      details_url: `https://github.com/${repo}/actions/runs/800/job/${id}`,
      output: { title: '', summary: '' },
    });
    const name = cancelledRegroup ? 'test' : 'soak-shard (5)';
    f.checks = [c(31, name, -240_000, -180_000), c(41, name, -240_000, -180_000),
      ...(cancelledRegroup ? [c(32, 'cancelled-job', -120_000, -60_000, 'cancelled')]
        : [c(32, 'daemon-soak', -120_000, -60_000)]),
      ...(secondAggregator ? [c(42, 'daemon-soak', 60_000, 120_000)] : [])];
    f.logs = { 31: 'AssertionError: fixture failure\n', 41: 'AssertionError: parallel fixture failure\n',
      32: 'AssertionError: fixture failure\n' };
    f.list = { ok: false, error: 'fixture has no quarantine' };
    const base = f.exec;
    f.exec = vi.fn((command, args, options) => {
      if (args.includes('POST') && args.at(-1) === `repos/${repo}/actions/runs/800/rerun-failed-jobs`) return '';
      if (args.some(arg => arg.includes('/actions/workflows/ci.yml/runs?'))) return JSON.stringify({ total_count: 0, workflow_runs: [] });
      return base(command, args, options);
    });
    f.guard = () => mqSameHeadGuard({ repo, pr, head, exec: f.exec, log: f.log, now: NOW,
      readFreeze: () => ({ frozen: false, source: 'fixture' }),
      quarantine: { readList: () => f.list, now: () => NOW } });
    test(f);
  });
  const posts = f => f.exec.mock.calls.filter(([, args]) => args.includes('POST')).map(([, args]) => args);

  it('#7754 shape holds for ambiguous shard failures and the second aggregator failure', () => historyFixture(f => {
    const result = f.guard();
    expect(result.hold).toBe(true);
    expect(result.reason).toContain('rerun failed; operator must inspect failed jobs and enqueue manually');
    expect(posts(f)).toEqual([]);
  }, { secondAggregator: true }));

  it('cancelled-regroup with ambiguous equal-timestamp failures holds', () => historyFixture(f => {
    const result = f.guard();
    expect(result.hold).toBe(true);
    expect(result.reason).toContain('rerun failed; operator must inspect failed jobs and enqueue manually');
    expect(posts(f)).toEqual([]);
  }, { cancelledRegroup: true }));

  it('suspected copy-only history holds without a rerun POST on repeated sightings', () => historyFixture(f => {
    const result = f.guard();
    expect(result.hold).toBe(true);
    expect(result.reason).toContain('rerun failed; operator must inspect failed jobs and enqueue manually');
    expect(posts(f)).toEqual([]);
    expect(f.guard().hold).toBe(true);
    expect(posts(f)).toHaveLength(0);
    expect(f.exec.mock.calls.some(([, args]) => args.includes(`repos/${repo}/actions/jobs/41/logs`))).toBe(true);
  }));
});

function causePreferences(fn) {
  const root = mkdtempSync(join(tmpdir(),'same-head-cause-'));
  try {
    const preferences = join(root,'preferences.json');
    writeFileSync(preferences,'{}');
    vi.stubEnv('WE_PLATFORM_PREFERENCES_FILE',preferences);
    fn();
  } finally { vi.unstubAllEnvs(); rmSync(root,{recursive:true,force:true}); }
}

describe('typed same-head hold causes', () => {
  it.each(['confirmed failure','queue read error','incomplete timeline','untyped event','merge conflict','authorized retry'])(
    'keeps the hold shape and refresh gate for %s', scenario => causePreferences(() => fixture(f => {
      const base = f.exec;
      f.exec = vi.fn((command,args,opts) => {
        if (scenario === 'queue read error' && args.some(a => a.includes('isInMergeQueue'))) throw new Error('fixture unreadable queue');
        if (scenario === 'incomplete timeline' && args.some(a => a.includes('timelineItems')))
          return JSON.stringify({data:{repository:{pullRequest:{timelineItems:{nodes:f.events,pageInfo:{hasPreviousPage:true}}}}}});
        return base(command,args,opts);
      });
      if (scenario === 'untyped event') f.events.push({reason:'failed_checks'});
      if (scenario === 'merge conflict') { f.events[0].reason = 'merge_conflict'; f.live.mergeStateStatus = 'BLOCKED'; }
      if (scenario !== 'authorized retry') { f.list = {ok:false,error:'fixture no retry evidence'}; f.checks = []; }
      const has = vi.fn(() => true);
      const decision = mqSameHeadGuard({repo,pr,head,exec:f.exec,log:f.log,now:NOW,readFreeze:() => null,
        quarantine:{readList:() => f.list,now:() => NOW}, refresh:{store:{has}}});
      expect(Object.keys(decision)).toEqual(['hold','line']);
      expect(decision.hold).toBe(scenario !== 'authorized retry');
      expect(decision.cause).toBe(scenario === 'confirmed failure' ? 'head-failed' : scenario === 'authorized retry' ? null : 'unknown');
      // store.has is the first effect of mqSameHeadRefresh; only the confirmed hold reaches it.
      expect(has).toHaveBeenCalledTimes(scenario === 'confirmed failure' ? 1 : 0);
    })));

  it('exports the closed same-head cause vocabulary', async () => {
    const { MQ_SAME_HEAD_CAUSES } = await import('../drain-queue-safety.mjs');
    expect(MQ_SAME_HEAD_CAUSES).toEqual(['head-failed','unknown']);
    expect(Object.isFrozen(MQ_SAME_HEAD_CAUSES)).toBe(true);
  });
});

it('mqSameHeadGuard reads ANSI-colored job logs with the escape flag and reaches the quarantine retry decision', () => fixture(f => {
  const base = f.exec;
  f.exec = vi.fn((command, args, opts) => {
    const endpoint = args.find(arg => arg.startsWith(`repos/${repo}/`)) ?? '';
    if (/\/actions\/jobs\/\d+\/logs$/.test(endpoint) && !args.includes('--allow-escape-sequences'))
      throw new Error('log contains escape sequences; use --allow-escape-sequences');
    const result = base(command, args, opts);
    return /\/actions\/jobs\/\d+\/logs$/.test(endpoint) ? `\x1b[31m${result}\x1b[0m` : result;
  });
  expect(f.guard().hold).toBe(false);
  expect(f.log.mock.calls.some(([line]) => line.startsWith('mq-same-head-retry:'))).toBe(true);
  expect(declined(f)).toEqual([]);
  const reads = f.exec.mock.calls.filter(([, args]) => args.some(arg => /\/actions\/jobs\/\d+\/logs$/.test(arg)));
  expect(reads.length).toBeGreaterThan(0);
  expect(reads.every(([, args]) => args.includes('--allow-escape-sequences'))).toBe(true);
}));

describe('merge-queue same-head retry for unreadable failed-job logs', () => {
  const REMOVED_AT = Date.parse('2026-11-07T22:21:51Z');
  const setup = test => fixture(f => {
    f.list = { ok: false, error: 'no quarantine' };
    f.checks = [{ ...f.checks[0], name: 'test-shard (1)', head_sha: mergeCommit,
      started_at: new Date(REMOVED_AT - 120_000).toISOString(),
      completed_at: new Date(REMOVED_AT - 60_000).toISOString(),
      details_url: `https://github.com/${repo}/actions/runs/800/job/31` }];
    delete f.logs[31];
    f.mainRuns = [{ id: 900, head_sha: 'c'.repeat(40), path: '.github/workflows/ci.yml',
      head_branch: 'main', event: 'push', status: 'completed', conclusion: 'success',
      created_at: new Date(REMOVED_AT + 600_000).toISOString(),
      updated_at: new Date(REMOVED_AT + 660_000).toISOString() }];
    f.logErrors = {};
    const base = f.exec;
    f.exec = vi.fn((command, args, opts) => {
      const endpoint = args.find(arg => typeof arg === 'string' && arg.startsWith(`repos/${repo}/`)) ?? '';
      if (endpoint.includes('/actions/workflows/ci.yml/runs')) {
        const runs = endpoint.includes('created=<') ? (f.beforeRuns ?? []) : f.mainRuns;
        return JSON.stringify({ total_count: runs.length, workflow_runs: runs });
      }
      const job = /\/actions\/jobs\/(\d+)\/logs/.exec(endpoint);
      if (job && f.logErrors[job[1]]) throw f.logErrors[job[1]];
      if (endpoint === `repos/${repo}/actions/jobs/32` && f.aggregateJob)
        return JSON.stringify(f.aggregateJob);
      return base(command, args, opts);
    });
    f.guard = () => mqSameHeadGuard({ repo, pr, head, exec: f.exec, log: f.log, now: REMOVED_AT + 3_600_000,
      quarantine: { readList: () => f.list, now: () => NOW } });
    test(f);
  });
  const expectHeld = f => {
    expect(f.guard().hold).toBe(true);
    expect(f.log.mock.calls.some(([line]) => line.startsWith('mq-same-head-retry:'))).toBe(false);
  };

  describe('unreadable log failure diagnostics', () => {
    let root, reruns;
    const escape = 'the response contains terminal escape sequences; pass --allow-escape-sequences to output it anyway';
    const originalReason = 'job log evidence unreadable or incomplete; operator must inspect failed jobs and enqueue manually';
    beforeEach(() => {
      root = mkdtempSync(join(tmpdir(), 'mq-log-failure-'));
      const preferences = join(root, 'preferences.json');
      writeFileSync(preferences, '{}');
      vi.stubEnv('WE_PLATFORM_PREFERENCES_FILE', preferences);
      vi.spyOn(process, 'cwd').mockReturnValue(root);
      vi.spyOn(Date, 'now').mockReturnValue(REMOVED_AT + 3_600_000);
      reruns = vi.spyOn(mqReruns, 'requestMqReruns');
    });
    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
      rmSync(root, { recursive: true, force: true });
    });
    const diagnostics = test => setup(f => {
      f.checks[0] = { ...f.checks[0], name: 'test-shard (4)',
        details_url: `https://github.com/${repo}/actions/runs/800/job/141699318739` };
      f.logErrors[141699318739] = { stderr: escape };
      f.guard = () => mqSameHeadGuard({ repo, pr, head, exec: f.exec, log: f.log,
        now: REMOVED_AT + 3_600_000, readFreeze: () => ({ frozen: false, source: 'fixture' }),
        quarantine: { readList: () => f.list, now: () => NOW } });
      test(f);
    });
    const heldWithoutReruns = (f, decision) => {
      expect(decision.hold).toBe(true);
      expect(reruns).toHaveBeenCalled();
      expect(reruns.mock.calls.every(([options]) => options.eligible === false)).toBe(true);
      expect(f.exec.mock.calls.some(([, args]) => args.includes('POST'))).toBe(false);
      expect(f.log.mock.calls.some(([line]) => line.startsWith('mq-same-head-retry:'))).toBe(false);
    };

    it('names the read failure kind when a failed job log is unreadable', () => diagnostics(f => {
      const decision = f.guard();
      heldWithoutReruns(f, decision);
      const segment = `${originalReason}; read failure: escape-refused on job 141699318739`;
      expect(decision.reason).toContain(segment);
      expect(decision.reason).toMatch(/; main run 900$/);
      expect(declined(f)).toHaveLength(1);
      expect(declined(f)[0]).toContain(segment);
      expect(declined(f)[0]).toMatch(/; failed check\(s\): test-shard \(4\)$/);
    }));

    it('names the lowest unreadable job id by number and counts the rest', () => diagnostics(f => {
      const check = f.checks[0];
      f.checks = [{ ...check, id: 7, details_url: `https://github.com/${repo}/actions/runs/800/job/100` },
      { ...check, id: 8, name: 'test-shard (5)', details_url: `https://github.com/${repo}/actions/runs/800/job/99` }];
      f.logErrors = { 99: new Error('gh: Gone (HTTP 410)'), 100: { code: 'ENOBUFS' } };
      const decision = f.guard();
      heldWithoutReruns(f, decision);
      // Pin pre-change IO: diagnostics must add no requests or alter read bounds/argv.
      expect(f.exec.mock.calls).toHaveLength(8);
      const logCalls = f.exec.mock.calls.filter(([, args]) => args.some(arg => /\/actions\/jobs\/\d+\/logs$/.test(arg)));
      expect(logCalls.map(([command, args, opts]) => [command, args, {
        encoding: opts.encoding, timeout: opts.timeout, maxBuffer: opts.maxBuffer,
        stdio: opts.stdio, maxAttempts: opts.throttle.maxAttempts,
      }])).toEqual([100, 99].map(id => ['gh', ['api', '--allow-escape-sequences', `repos/${repo}/actions/jobs/${id}/logs`],
        { encoding: 'utf8', timeout: 60_000, maxBuffer: 4 * 1024 * 1024,
          stdio: ['ignore', 'pipe', 'pipe'], maxAttempts: 1 }]));
      const segment = `${originalReason}; read failure: gone on job 99 (+1 more)`;
      expect(decision.reason).toContain(segment);
      expect(declined(f)[0]).toContain(segment);
      expect(declined(f)[0]).toMatch(/; failed check\(s\): test-shard \(4\), test-shard \(5\)$/);
      expect(decision.reason.match(/; read failure:[^;]*/g)).toEqual(['; read failure: gone on job 99 (+1 more)']);
    }));

    it('a rerun reason still wins over the unreadable segment', () => diagnostics(f => {
      f.checks.push({ ...f.checks[0], id: 35,
        started_at: new Date(REMOVED_AT - 50_000).toISOString(),
        completed_at: new Date(REMOVED_AT - 10_000).toISOString(),
        details_url: `https://github.com/${repo}/actions/runs/800/job/141699318740` });
      const decision = f.guard();
      heldWithoutReruns(f, decision);
      for (const reason of [decision.reason, declined(f)[0]]) {
        expect(reason).toContain('rerun failed; operator must inspect failed jobs and enqueue manually');
        expect(reason).not.toContain('read failure:');
      }
    }));

    it.each([
      ['escape-refused', { stderr: escape }], ['too-large', { code: 'ENOBUFS' }],
      ['timeout', { code: 'ETIMEDOUT' }], ['rate-limited', new Error('gh: rate limit (HTTP 403)')],
      ['gone', new Error('gh: Gone (HTTP 410)')], ['not-found', new Error('gh: Not Found (HTTP 404)')],
      ['auth', new Error('gh: Forbidden (HTTP 403)')], ['empty', null],
      ['other', new Error('unknown read failure ghp_0123456789abcdefSECRET\x1b[31m')],
    ])('an unreadable log still never retries: %s', (kind, error) => diagnostics(f => {
      f.logErrors[141699318739] = error;
      if (kind === 'empty') f.logs[141699318739] = ' \n';
      const decision = f.guard();
      heldWithoutReruns(f, decision);
      expect(decision.reason).toContain(`${originalReason}; read failure: ${kind} on job 141699318739`);
      expect(decision.reason).not.toContain('ghp_');
      expect(declined(f).join('\n')).not.toContain('ghp_');
    }));
  });

  it.each(['unreadable', 'empty', 'whitespace-only', 'escape-only'])(
    'holds a %s log with valid head/timestamps, blank summaries, green main and PR CLEAN', kind => setup(f => {
      if (kind === 'empty') f.logs[31] = '';
      if (kind === 'whitespace-only') f.logs[31] = ' \n';
      if (kind === 'escape-only') f.logs[31] = '\x1b[31m\x1b[0m';
      if (kind === 'unreadable') f.logErrors[31] = Object.assign(new Error('HTTP 404: Not Found'), { status: 1 });
      expectHeld(f);
      expect(declined(f).join('\n')).toContain('job log evidence unreadable or incomplete; operator must inspect failed jobs and enqueue manually');
      expect(f.exec.mock.calls.some(([, args]) => args.includes('POST'))).toBe(false);
    }));

  it('holds unreadable logs with whitespace-only output title and summary', () => setup(f => {
    f.checks[0].output = { title: ' \n', summary: '\t' };
    expectHeld(f);
    expect(declined(f).join('\n')).toContain('job log evidence unreadable or incomplete');
  }));

  it.each(['title', 'summary'])('holds with unreadable logs and non-empty output %s', field => setup(f => {
    f.checks[0].output[field] = 'AssertionError: expected true to be false';
    expectHeld(f);
    expect(declined(f).join('\n')).toContain('job log evidence unreadable or incomplete');
  }));

  it.each(['title', 'summary'])('holds when output %s is missing', field => setup(f => {
    delete f.checks[0].output[field];
    expectHeld(f);
  }));

  const withRedMainBefore = f => {
    f.beforeRuns = [{ ...f.mainRuns[0], id: 899, conclusion: 'failure',
      created_at: new Date(REMOVED_AT - 600_000).toISOString(),
      updated_at: new Date(REMOVED_AT - 60_000).toISOString() }];
  };

  it('holds unreadable logs even when main was red at removal', () => setup(f => {
    withRedMainBefore(f);
    f.events = [removed(), added, removed()];
    expectHeld(f);
  }));

  it.each(['assertion', 'infrastructure'])('holds mixed unreadable and readable %s logs even when main was red', kind => setup(f => {
    withRedMainBefore(f);
    f.checks.push({ ...f.checks[0], id: 35, name: 'test-shard (2)',
      details_url: `https://github.com/${repo}/actions/runs/800/job/35` });
    f.logs[35] = kind === 'assertion' ? logOf([FILE, NAME]) : 'could not fetch object from promisor remote';
    expectHeld(f);
    expect(declined(f).join('\n')).toContain('job log evidence unreadable or incomplete');
  }));

  it.each(['head_sha', 'started_at', 'completed_at'])('holds without validated %s identity', field => setup(f => {
    delete f.checks[0][field];
    withRedMainBefore(f);
    expectHeld(f);
  }));

  it('holds when rerun inspection reports a failed rerun', () => setup(f => {
    f.checks.push({ ...f.checks[0], id: 35,
      started_at: new Date(REMOVED_AT - 50_000).toISOString(),
      completed_at: new Date(REMOVED_AT - 10_000).toISOString(),
      details_url: `https://github.com/${repo}/actions/runs/800/job/35` });
    expectHeld(f);
  }));

  it.each([
    ['ENOBUFS', 'read failed'], ['ETIMEDOUT', 'read failed'],
    ['ERR_CHILD_PROCESS_STDIO_MAXBUFFER', 'read failed'],
    [undefined, 'stdout maxBuffer length exceeded'], [undefined, 'command timed out'],
  ])('holds bounded log read failure %s / %s', (code, message) => setup(f => {
    f.logErrors[31] = Object.assign(new Error(message), { code });
    withRedMainBefore(f);
    expectHeld(f);
    expect(declined(f).join('\n')).toContain('job log evidence unreadable or incomplete');
  }));

  it.each(['unvalidated', 'derived'])('holds unreadable logs with an %s aggregate candidate', kind => setup(f => {
    f.checks.push({ ...f.checks[0], id: 32, name: 'test',
      details_url: `https://github.com/${repo}/actions/runs/800/job/32` });
    delete f.logs[32];
    if (kind === 'derived') f.aggregateJob = { id: 32, name: 'test', head_sha: mergeCommit,
      status: 'completed', conclusion: 'failure',
      steps: [{ name: 'Gate on shard results', conclusion: 'failure' }] };
    expectHeld(f);
  }));

  it.each(['queued', 'in_progress', 'cancelled'])('holds when a newer main run is %s', status => setup(f => {
    f.mainRuns.push({ ...f.mainRuns[0], id: 901,
      status: status === 'cancelled' ? 'completed' : status,
      conclusion: status === 'cancelled' ? 'cancelled' : null,
      created_at: new Date(REMOVED_AT + 700_000).toISOString(),
      updated_at: new Date(REMOVED_AT + 800_000).toISOString() });
    expectHeld(f);
  }));

  it('holds when the newest main success is stale', () => setup(f => {
    f.mainRuns[0].created_at = new Date(REMOVED_AT - 10_800_000).toISOString();
    f.mainRuns[0].updated_at = new Date(REMOVED_AT - 10_000_000).toISOString();
    expectHeld(f);
  }));

  it('detects the soak fix by holding unreadable logs and rejects retry authorization', () => {
    const root = mkdtempSync(join(tmpdir(), 'mq-unreadable-feature-'));
    try {
      mkdirSync(join(root, 'scripts/lib'), { recursive: true });
      writeFileSync(join(root, 'scripts/lib/drain-queue-safety.mjs'),
        `export const decideMqSameHead = () => ({ hold: false, line: 'unreadable-log retry 1/1' });`);
      expect(unreadableBreak.fixPresent(root)).toBe(false);
      writeFileSync(join(root, 'scripts/lib/drain-queue-safety.mjs'),
        `export const decideMqSameHead = () => ({ hold: true, line: 'held' });`);
      expect(unreadableBreak.fixPresent(root)).toBe(true);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it.each(['second removal', 're-queued', 're-queued and failed again'])('holds unreadable logs after %s', kind => setup(f => {
    f.events = kind === 'second removal' ? [removed(), removed()]
      : kind === 're-queued' ? [removed(), added] : [removed(), added, removed()];
    expectHeld(f);
    expect(f.log.mock.calls[0][0]).toMatch(/operator must inspect history and enqueue manually|— failed_checks$/);
  }));

  it('keeps a readable non-infrastructure failure held', () => setup(f => {
    f.logs[31] = logOf([FILE, NAME]);
    expectHeld(f);
    expect(declined(f).join('\n')).toContain('failed check(s): test-shard (1)');
  }));

  it('holds when another failed job has a readable non-infrastructure log', () => setup(f => {
    f.checks.push({ ...f.checks[0], id: 35, name: 'test-shard (2)',
      details_url: `https://github.com/${repo}/actions/runs/800/job/35` });
    f.logs[35] = logOf([FILE, NAME]);
    expectHeld(f);
  }));

  it.each(['merge-gate', 'review-gate'])('keeps an unreadable %s log held with the existing reason', name => setup(f => {
    f.checks[0].name = name;
    expectHeld(f);
    expect(declined(f).join('\n')).toContain('job log evidence unreadable or incomplete; operator must inspect failed jobs and enqueue manually');
  }));

  it('holds when main CI is not green', () => setup(f => {
    f.mainRuns[0].conclusion = 'failure';
    expectHeld(f);
    expect(declined(f).join('\n')).toContain('job log evidence unreadable or incomplete');
  }));

  it('holds when the PR is not CLEAN', () => setup(f => {
    f.live.mergeStateStatus = 'BEHIND';
    expectHeld(f);
    expect(declined(f).join('\n')).toContain('job log evidence unreadable or incomplete');
  }));
});

describe('merge-queue same-head retry for quarantined failures', () => {
  it('allows one retry when every failing test is in the active quarantine', () => fixture(f => {
    const result = f.guard();
    expect(result.hold).toBe(false);
    expect(f.log.mock.calls).toHaveLength(1);
    expect(f.log.mock.calls[0][0]).toMatch(/^mq-same-head-retry: #6499 head \w+ — failed_checks quarantine retry 1\/1/);
  }));

  it('accepts a whole-file quarantine entry for the failing file', () => fixture(f => {
    f.list.list.entries = [entry(FILE)];
    expect(f.guard().hold).toBe(false);
  }));

  it('declines when a failing test is NOT quarantined', () => fixture(f => {
    f.logs[31] = logOf([FILE, 'a different case']);
    expect(f.guard().hold).toBe(true);
    expect(declined(f)).toHaveLength(1);
  }));

  it('declines when only some of several failing shards are covered', () => fixture(f => {
    f.checks.push({ id: 35, name: 'test-shard (2)', status: 'completed', conclusion: 'failure', output: { title: '', summary: '' } });
    f.logs[35] = logOf(['scripts/lib/__tests__/other.test.mjs', 'x']);
    expect(f.guard().hold).toBe(true);
  }));

  it('declines when the only failures are aggregators (nothing proves what failed)', () => fixture(f => {
    f.checks[0].conclusion = 'success';
    expect(f.guard().hold).toBe(true);
  }));

  it.each(['quarantine list unreadable', 'quarantine list throws', 'job log unavailable', 'job log incomplete',
    'quarantine entry expired', 'entry for another job', 'PR not CLEAN', 'list not in quarantine mode',
    'job bound to another commit', 'job name mismatch', 'summary counts an unlisted failing test',
    'aggregator shows an uncovered failure', 'truncated test name', 'aggregator log has no dependency failure',
    'aggregator has an independent error', 'unhandled error alongside the listed failure',
    'unit job has a later independent error', 'aggregator log is truncated'])('fails closed: %s', kind => fixture(f => {
    if (kind === 'quarantine list unreadable') f.list = { ok: false, error: 'offline' };
    if (kind === 'quarantine list throws') f.guard = () => mqSameHeadGuard({ repo, pr, head, exec: f.exec, log: f.log,
      quarantine: { readList: () => { throw new Error('boom'); }, now: () => NOW } });
    if (kind === 'job log unavailable') delete f.logs[31];
    if (kind === 'job log incomplete') f.logs[31] = ` FAIL  ${FILE} > ${NAME}\n`;
    if (kind === 'quarantine entry expired') f.list.list.entries = [entry(`${FILE}::${NAME}`, { expiresAt: NOW - 1 })];
    if (kind === 'entry for another job') f.list.list.entries = [entry(`${FILE}::${NAME}`, { job: 'integration' })];
    if (kind === 'list not in quarantine mode') f.list.list.mode = 'stop';
    if (kind === 'job bound to another commit') f.jobSha = prior;
    if (kind === 'job name mismatch') f.jobName = { 31: 'test-shard (1)' };
    if (kind === 'summary counts an unlisted failing test') f.logs[31] = f.logs[31].replace('Tests  1 failed', 'Tests  2 failed');
    if (kind === 'aggregator shows an uncovered failure') f.logs[32] = logOf(['scripts/lib/__tests__/other.test.mjs', 'x']);
    if (kind === 'aggregator log has no dependency failure') f.logs[32] = '';
    if (kind === 'aggregator has an independent error') f.logs[32] = `${AGG}##[error]ReferenceError: x is not defined\n`;
    if (kind === 'unhandled error alongside the listed failure') f.logs[31] += ' Errors  1 error\n Unhandled Rejection\n';
    if (kind === 'unit job has a later independent error') f.logs[31] = f.logs[31].replace('##[error]Process', '##[error]Artifact upload failed: permission denied\n##[error]Process');
    if (kind === 'aggregator log is truncated') f.logs[32] = '##[error]Unit shards did not succeed.\n';
    if (kind === 'truncated test name') {
      const long = 'n'.repeat(200);
      f.list.list.entries = [entry(`${FILE}::${long.slice(0, 200)}`)];
      f.logs[31] = logOf([FILE, long]);
    }
    if (kind === 'PR not CLEAN') f.live.mergeStateStatus = 'BEHIND';
    expect(f.guard().hold).toBe(true);
    expect(f.log.mock.calls[0][0]).toMatch(/^mq-same-head-failed: #6499 head \w+ — failed_checks/);
  }));

  it('allows no third retry on the same head', () => fixture(f => {
    f.events = [removed(), added, removed(), added, removed()];
    const result = f.guard();
    expect(result.hold).toBe(true);
    expect(f.log.mock.calls[0][0]).toMatch(/failed_checks/);
  }));

  it('allows no retry again once the retried head was re-enqueued and left the queue', () => fixture(f => {
    f.events = [removed(), added, removed(), added];
    expect(f.guard().hold).toBe(true);
    expect(f.log.mock.calls[0][0]).toMatch(/already spent/);
  }));
});

// Evidence-backed flake: no quarantine entry, but the failing test passed on the PR head's own CI and on a
// main run created after the ejection. One retry per head; everything else stays declined.
describe('merge-queue same-head retry for evidence-backed flakes', () => {
  const REMOVED_AT = Date.parse('2026-11-07T22:21:51Z');
  const mainSha = 'c'.repeat(40);
  const run = (id, conclusion, createdMs) => ({ id, head_sha: mainSha, path: '.github/workflows/ci.yml', head_branch: 'main', event: 'push',
    status: 'completed', conclusion, created_at: new Date(createdMs).toISOString(), updated_at: new Date(createdMs + 60_000).toISOString() });
  const green = (id, name) => ({ id, name, status: 'completed', conclusion: 'success', output: { title: '', summary: '' },
    details_url: `https://github.com/${repo}/actions/runs/7/job/${id}` });
  const setup = (test, tweak = () => {}) => fixture(f => {
    f.list = { ok: false, error: 'no quarantine' };
    for (const c of f.checks) c.details_url = `https://github.com/${repo}/actions/runs/800/job/${c.id}`;
    f.headChecks = [green(41, 'test-shard (5)'), green(42, 'test'), green(43, 'coverage-merge')];
    f.mainRuns = [run(900, 'success', REMOVED_AT + 600_000)];
    // Vitest JSON reporter output (CI uploads it as the timing-unit-<shard> artifact), one per run.
    const result = (status = 'passed', file = FILE, title = 'case') => ({ testResults: [{ name: `/work/web-everything/${file}`,
      assertionResults: [{ ancestorTitles: ['suite'], title, fullName: `suite ${title}`, status }] }] });
    f.headJson = result(); f.mainJson = result();
    const base = f.exec;
    f.exec = vi.fn((command, args, opts) => {
      const endpoint = args.find(arg => typeof arg === 'string' && arg.startsWith(`repos/${repo}/`)) ?? '';
      if (endpoint.includes(`/commits/${head}/check-runs`)) return JSON.stringify({ total_count: f.headChecks.length, check_runs: f.headChecks });
      if (/\/actions\/runs\/7$/.test(endpoint)) return JSON.stringify({ id: 7, path: f.headRunPath ?? '.github/workflows/ci.yml', head_sha: head });
      if (/\/actions\/jobs\/44$/.test(endpoint)) return JSON.stringify({ id: 44, run_id: 7, name: 'test-shard (2)', head_sha: f.job44Sha ?? head });
      if (/\/actions\/jobs\/41$/.test(endpoint)) return JSON.stringify({ id: 41, run_id: f.headJobRunId ?? 7, name: 'test-shard (5)', head_sha: head });
      if (command === 'funzip') return opts.input ?? '';
      const art = /\/actions\/runs\/(7|900)\/artifacts/.exec(endpoint);
      if (art) return JSON.stringify({ total_count: 1, artifacts: [{ id: art[1] === '7' ? 701 : 9001, name: /name=(timing-unit-\d)/.exec(endpoint)[1], expired: false,
        workflow_run: { id: Number(art[1]), head_sha: art[1] === '7' ? (f.artifactHeadSha ?? head) : mainSha } }] });
      if (endpoint.endsWith('/actions/artifacts/701/zip')) return JSON.stringify(f.headJson);
      if (endpoint.endsWith('/actions/artifacts/9001/zip')) return JSON.stringify(f.mainJson);
      if (endpoint.includes('/actions/workflows/ci.yml/runs')) {
        const runs = endpoint.includes('created=<') ? [] : f.mainRuns;
        return JSON.stringify({ total_count: runs.length, workflow_runs: runs });
      }
      return base(command, args, opts);
    });
    f.guard = () => mqSameHeadGuard({ repo, pr, head, exec: f.exec, log: f.log, now: REMOVED_AT + 3_600_000,
      quarantine: { readList: () => f.list, now: () => NOW } });
    tweak(f);
    test(f);
  });

  it('re-enqueues once when the failing test passed on the PR head CI and on a later main run', () => setup(f => {
    const result = f.guard();
    expect(result.hold).toBe(false);
    expect(f.log.mock.calls[0][0]).toMatch(/^mq-same-head-retry: #6499 head \w+ — failed_checks flake retry 1\/1/);
  }));

  it('still retries when an unrelated workflow (review-gate) failed on the PR head', () => setup(f => {
    expect(f.guard().hold).toBe(false);
  }, f => {
    f.headChecks.push({ ...green(60, 'review-gate'), conclusion: 'failure' }, { ...green(61, 'review-gate'), conclusion: 'cancelled' });
  }));

  it('declines with a reason when a same-named head check failed after its success', () => setup(f => {
    expect(f.guard().hold).toBe(true);
    expect(f.log.mock.calls.map(([l]) => l).join('\n')).toMatch(/flake evidence: .*PR head/);
  }, f => {
    f.headChecks.push({ ...green(62, 'test'), conclusion: 'failure', completed_at: '2999-01-01T00:00:00Z' });
    f.headChecks[1].completed_at = '2026-11-01T00:00:00Z';
  }));

  it('matches the real report shape: an empty first ancestor title and a leading space in fullName', () => setup(f => {
    expect(f.guard().hold).toBe(false);
  }, f => {
    for (const json of [f.headJson, f.mainJson]) Object.assign(json.testResults[0].assertionResults[0],
      { ancestorTitles: ['', ' suite  '], title: ' case ', fullName: '  suite   case' });
  }));

  it.each(['a longer test name that only starts with the failing name', 'a shorter prefix of the failing name'])('does not match by prefix or substring: %s', kind => setup(f => {
    expect(f.guard().hold).toBe(true);
  }, f => {
    const a = f.headJson.testResults[0].assertionResults[0];
    if (kind.startsWith('a longer')) a.title = 'case and more'; else a.title = 'cas';
    f.mainJson = f.headJson;
  }));

  it.each(['PR head CI had a failure', 'PR head CI has no unit shard', 'main run predates the ejection', 'main run failed',
    'PR not CLEAN', 'uncovered second failing job', 'test file not listed as passed on PR head CI',
    'test file not listed as passed on main', 'test failed again on main shard', 'file name only a prefix match', 'file has skipped tests', 'file ran zero tests', 'a different test in the same file passed', 'artifact JSON unparsable', 'artifact built from another commit', 'check run points at another repository', 'failed check details URL names another job',
    'PR head run is another workflow', 'PR head job belongs to another run', 'second failing shard job belongs to another run'])('stays refused: %s', kind => setup(f => {
    expect(f.guard().hold).toBe(true);
    expect(f.log.mock.calls[0][0]).toMatch(/^mq-same-head-failed: #6499/);
  }, f => {
    if (kind === 'PR head CI had a failure') f.headChecks[0].conclusion = 'failure';
    if (kind === 'PR head CI has no unit shard') f.headChecks = [green(42, 'test')];
    if (kind === 'main run predates the ejection') f.mainRuns = [run(900, 'success', REMOVED_AT - 600_000)];
    if (kind === 'main run failed') f.mainRuns = [run(900, 'failure', REMOVED_AT + 600_000)];
    if (kind === 'PR not CLEAN') f.live.mergeStateStatus = 'BEHIND';
    if (kind === 'test file not listed as passed on PR head CI') f.headJson = { testResults: [] };
    if (kind === 'test file not listed as passed on main') f.mainJson = { testResults: [] };
    if (kind === 'test failed again on main shard') f.mainJson.testResults[0].assertionResults[0].status = 'failed';
    if (kind === 'file name only a prefix match') { f.headJson.testResults[0].name += '.other.test.mjs'; f.mainJson = f.headJson; }
    if (kind === 'file has skipped tests') { f.headJson.testResults[0].assertionResults[0].status = 'skipped'; f.mainJson = f.headJson; }
    if (kind === 'file ran zero tests') { f.headJson.testResults[0].assertionResults = []; f.mainJson = f.headJson; }
    if (kind === 'a different test in the same file passed') { f.headJson.testResults[0].assertionResults[0].title = 'other'; f.headJson.testResults[0].assertionResults[0].fullName = 'suite other'; }
    if (kind === 'artifact JSON unparsable') f.mainJson = 'not json{';
    if (kind === 'artifact built from another commit') f.artifactHeadSha = prior;
    if (kind === 'second failing shard job belongs to another run') {
      f.checks.push({ id: 36, name: 'test-shard (2)', status: 'completed', conclusion: 'failure', output: { title: '', summary: '' },
        details_url: `https://github.com/${repo}/actions/runs/800/job/36` });
      f.logs[36] = logOf(['scripts/lib/__tests__/other.test.mjs', 'x']);
      f.headChecks.push(green(44, 'test-shard (2)'));
      const two = { testResults: [{ name: '/w/scripts/lib/__tests__/other.test.mjs', assertionResults: [{ ancestorTitles: [], title: 'x', fullName: 'x', status: 'passed' }] }] };
      f.headJson.testResults.push(...two.testResults); f.mainJson.testResults.push(...two.testResults);
      f.job44Sha = prior;
    }
    if (kind === 'PR head run is another workflow') f.headRunPath = '.github/workflows/other.yml';
    if (kind === 'PR head job belongs to another run') f.headJobRunId = 8;
    if (kind === 'failed check details URL names another job') f.checks[0].details_url = `https://github.com/${repo}/actions/runs/7/job/999`;
    if (kind === 'check run points at another repository') f.headChecks[0].details_url = 'https://github.com/evil/other/actions/runs/7/job/41';
    if (kind === 'uncovered second failing job') {
      f.checks.push({ id: 36, name: 'test-shard (2)', status: 'completed', conclusion: 'failure', output: { title: '', summary: '' } });
      f.logs[36] = logOf(['scripts/lib/__tests__/other.test.mjs', 'x']);
    }
  }));

  describe('card-only deciding main flake proof', () => {
    let root;
    beforeEach(() => {
      root = mkdtempSync(join(tmpdir(), 'mq-card-only-'));
      const preferences = join(root, 'preferences.json');
      writeFileSync(preferences, '{}');
      vi.stubEnv('WE_PLATFORM_PREFERENCES_FILE', preferences);
      vi.spyOn(process, 'cwd').mockReturnValue(root);
      vi.spyOn(Date, 'now').mockReturnValue(REMOVED_AT + 3_600_000);
    });
    afterEach(() => {
      vi.restoreAllMocks(); vi.unstubAllEnvs();
      rmSync(root, { recursive: true, force: true });
    });
    const artifact = (runId, shard, sha) => ({ id: runId * 100 + Number(shard), name: `timing-unit-${shard}`,
      expired: false, workflow_run: { id: runId, head_sha: sha } });
    const noTestJob = (shard = 5) => ({ id: 9000 + shard, run_id: 900, head_sha: mainSha,
      name: `test-shard (${shard})`, status: 'completed', conclusion: 'success', steps: [
        { name: 'Card-only unit scope receipt', conclusion: 'success' },
        { name: `Unit suite shard ${shard}/9 (coverage, no per-shard bar)`, conclusion: 'skipped' },
        { name: 'Unit suite no-coverage group (scripts tests)', conclusion: 'skipped' },
        { name: 'Full test run (no quarantine exclusions)', conclusion: 'skipped' },
        { name: 'Upload shard timings', conclusion: 'skipped' },
      ] });
    const cardOnlySetup = (test, tweak = () => {}) => setup(test, f => {
      f.mainRuns.push({ ...run(899, 'success', REMOVED_AT - 10_800_000), head_sha: prior });
      f.mqRuns = [{ ...run(901, 'success', REMOVED_AT + 60_000), event: 'merge_group', head_branch: 'gh-readonly-queue/main/pr-1' }];
      f.jobs = { total_count: 1, jobs: [noTestJob()] };
      f.artifacts = { 7: [artifact(7, 5, head)], 900: [], 901: [artifact(901, 5, mainSha)], 899: [artifact(899, 5, prior)] };
      f.reports = { 705: f.headJson, 90105: structuredClone(f.mainJson), 89905: structuredClone(f.mainJson), 90005: f.mainJson };
      f.lists = {};
      const delegate = f.exec;
      f.exec = vi.fn((command, args, opts) => {
        const endpoint = args.find(arg => typeof arg === 'string' && arg.startsWith(`repos/${repo}/`)) ?? '';
        if (command === 'gh' && args.some(arg => ['POST', 'PATCH', 'PUT', 'DELETE'].includes(arg)))
          throw new Error('fixture refuses writes');
        if (endpoint.endsWith('/actions/runs/900/jobs?filter=latest&per_page=100')) {
          if (f.jobs instanceof Error) throw f.jobs;
          return typeof f.jobs === 'string' ? f.jobs : JSON.stringify(f.jobs);
        }
        if (endpoint === `repos/${repo}/actions/runs?event=merge_group&head_sha=${mainSha}&per_page=100`) {
          if (f.mqRuns instanceof Error) throw f.mqRuns;
          return typeof f.mqRuns === 'string' ? f.mqRuns : JSON.stringify(f.mqList ?? { total_count: f.mqRuns.length, workflow_runs: f.mqRuns });
        }
        const list = /\/actions\/runs\/(\d+)\/artifacts\?name=timing-unit-(\d+)&per_page=100$/.exec(endpoint);
        if (list) {
          const key = `${list[1]}:${list[2]}`;
          if (f.lists[key] instanceof Error) throw f.lists[key];
          if (key in f.lists) return typeof f.lists[key] === 'string' ? f.lists[key] : JSON.stringify(f.lists[key]);
          const rows = (f.artifacts[list[1]] ?? []).filter(a => a?.name === `timing-unit-${list[2]}`);
          return JSON.stringify({ total_count: rows.length, artifacts: rows });
        }
        const zip = /\/actions\/artifacts\/(\d+)\/zip$/.exec(endpoint);
        if (zip) {
          if (!(zip[1] in f.reports)) throw new Error('fixture report missing');
          const report = f.reports[zip[1]];
          if (report instanceof Error) throw report;
          return typeof report === 'string' ? report : JSON.stringify(report);
        }
        // Exercise real pagination to calibrate the shared budget without adding a production budget seam.
        if (f.extraCheckPages && endpoint.includes(`/commits/${mergeCommit}/check-runs`)) {
          const rows = [...f.checks, ...Array.from({ length: (f.extraCheckPages - 1) * 100 + 1 - f.checks.length }, (_, n) =>
            ({ id: 1000 + n, name: 'unrelated', status: 'completed', conclusion: 'success' }))];
          const page = Number(new URLSearchParams(endpoint.split('?')[1]).get('page'));
          return JSON.stringify({ total_count: rows.length, check_runs: rows.slice((page - 1) * 100, page * 100) });
        }
        return delegate(command, args, opts);
      });
      f.guard = () => mqSameHeadGuard({ repo, pr, head, exec: f.exec, log: f.log,
        now: REMOVED_AT + 3_600_000, readFreeze: () => ({ error: 'fixture' }), quarantine: { readList: null } });
      tweak(f);
    });
    const calls = (f, suffix) => f.exec.mock.calls.filter(([command, args]) => command === 'gh'
      && args.includes(`repos/${repo}/${suffix}`));
    const mqReads = f => calls(f, 'actions/runs?event=merge_group&head_sha=' + mainSha + '&per_page=100');
    const baseReads = f => f.exec.mock.calls.filter(([, args]) => args.some(arg => /\/runs\/899\/artifacts/.test(arg)));
    const expectMiss = (f, cause) => {
      const result = f.guard();
      expect(result.hold).toBe(true);
      expect(result.reason).toContain(`flake evidence: per-test pass proof missing, unreadable, expired or not from this shard (fails closed) (${cause})`);
      expect(f.exec.mock.calls.some(([, args]) => args.includes('POST'))).toBe(false);
    };

    it('retries once when deciding ran no tests and the exact-sha merge-queue run has the report', () => cardOnlySetup(f => {
      const result = f.guard();
      expect(result.hold).toBe(false);
      expect(result.line).toContain('failed_checks flake retry 1/1');
      expect(result.mainRunId).toBe(900);
      expect(calls(f, 'actions/runs/900/jobs?filter=latest&per_page=100')).toHaveLength(1);
      expect(mqReads(f)).toHaveLength(1);
      expect(calls(f, 'actions/runs/901/artifacts?name=timing-unit-5&per_page=100')).toHaveLength(1);
      expect(calls(f, 'actions/artifacts/90105/zip')).toHaveLength(1);
      expect(baseReads(f)).toHaveLength(0);
    }));

    it('never falls through when the deciding report shows the test failed', () => cardOnlySetup(f => {
      expectMiss(f, 'test not passed in the deciding main report');
      expect(baseReads(f)).toHaveLength(0);
      expect(mqReads(f)).toHaveLength(0);
      expect(calls(f, 'actions/runs/900/jobs?filter=latest&per_page=100')).toHaveLength(0);
    }, f => {
      f.artifacts[900] = [artifact(900, 5, mainSha)];
      f.mainJson.testResults[0].assertionResults[0].status = 'failed';
    }));

    const listCases = [
      ['count mismatch', () => ({ total_count: 1, artifacts: [] }), 'report artifact list malformed or incomplete'],
      ['oversized count', () => ({ total_count: 101, artifacts: Array(101).fill({}) }), 'report artifact list malformed or incomplete'],
      ['negative count', () => ({ total_count: -1, artifacts: [] }), 'report artifact list malformed or incomplete'],
      ['unsafe count', () => ({ total_count: 0.5, artifacts: [] }), 'report artifact list malformed or incomplete'],
      ['missing rows', () => ({ total_count: 0 }), 'report artifact list malformed or incomplete'],
      ['unparsable list', () => '{', 'report artifact list malformed or incomplete'],
      ['unexpected name', () => ({ total_count: 1, artifacts: [{ name: 'other' }] }), 'report artifact list malformed or incomplete'],
      ['empty entry', () => ({ total_count: 1, artifacts: [{}] }), 'report artifact list malformed or incomplete'],
      ['null entry', () => ({ total_count: 1, artifacts: [null] }), 'report artifact list malformed or incomplete'],
      ['valid plus unexpected name', a => ({ total_count: 2, artifacts: [a, { name: 'other' }] }), 'report artifact list malformed or incomplete'],
      ['valid plus expired', a => ({ total_count: 2, artifacts: [a, { ...a, expired: true }] }), 'report artifact ambiguous'],
      ['valid plus wrong run', a => ({ total_count: 2, artifacts: [a, { ...a, workflow_run: { id: 1, head_sha: prior } }] }), 'report artifact ambiguous'],
      ['expired', a => ({ total_count: 1, artifacts: [{ ...a, expired: true }] }), 'report artifact expired'],
      ['expiry unknown', a => ({ total_count: 1, artifacts: [{ ...a, expired: undefined }] }), 'report artifact expired'],
      ['invalid id', a => ({ total_count: 1, artifacts: [{ ...a, id: 0 }] }), 'report artifact malformed'],
      ['wrong run', a => ({ total_count: 1, artifacts: [{ ...a, workflow_run: { ...a.workflow_run, id: 1 } }] }), 'report artifact not from this run or commit'],
      ['wrong sha', a => ({ total_count: 1, artifacts: [{ ...a, workflow_run: { ...a.workflow_run, head_sha: mergeCommit } }] }), 'report artifact not from this run or commit'],
    ];
    for (const [side, runId, sha] of [['PR head', 7, head], ['deciding', 900, mainSha], ['merge-queue', 901, mainSha]]) {
      it.each(listCases)(`${side} strict artifact list: %s`, (_label, make, cause) => cardOnlySetup(f => {
        expectMiss(f, cause);
        expect(baseReads(f)).toHaveLength(0);
        if (runId !== 901) expect(mqReads(f)).toHaveLength(0);
      }, f => { f.lists[`${runId}:5`] = make(artifact(runId, 5, sha)); }));
    }
    it.each([7, 901])('missing artifact on required run %s refuses', runId => cardOnlySetup(f => {
      expectMiss(f, 'report artifact missing');
    }, f => { f.artifacts[runId] = []; }));

    const jobCases = [
      ['truncated', f => { f.jobs = { total_count: 120, jobs: Array.from({ length: 100 }, (_, i) => ({ ...noTestJob(), id: i + 1 })) }; }, 'deciding jobs list malformed or incomplete'],
      ['duplicate ids', f => { f.jobs.jobs.push({ ...noTestJob(), name: 'other' }); f.jobs.total_count++; }, 'deciding jobs list malformed or incomplete'],
      ['unparsable jobs', f => { f.jobs = '{'; }, 'deciding jobs list malformed or incomplete'],
      ['empty jobs', f => { f.jobs = { total_count: 0, jobs: [] }; }, 'deciding jobs list malformed or incomplete'],
      ['unsafe job id', f => { f.jobs.jobs[0].id = 1.5; }, 'deciding jobs list malformed or incomplete'],
      ...['run_id', 'head_sha'].map(key => [`wrong ${key}`, f => { f.jobs.jobs.push({ ...noTestJob(), id: 9900, name: 'other', [key]: key === 'run_id' ? 1 : prior }); f.jobs.total_count++; }]),
      ['two shard jobs', f => { f.jobs.jobs.push({ ...noTestJob(), id: 9900 }); f.jobs.total_count++; }],
      ['unfinished shard', f => { f.jobs.jobs[0].status = 'in_progress'; }],
      ['failed shard', f => { f.jobs.jobs[0].conclusion = 'failure'; }],
      ['missing steps', f => { delete f.jobs.jobs[0].steps; }],
      ['no receipt', f => { f.jobs.jobs[0].steps.shift(); }],
      ['skipped receipt', f => { f.jobs.jobs[0].steps[0].conclusion = 'skipped'; }],
      ['two receipts', f => { f.jobs.jobs[0].steps.push({ ...f.jobs.jobs[0].steps[0] }); }],
      ...['success', 'failure', 'missing', 'duplicate'].map(state => [`upload ${state}`, f => {
        const steps = f.jobs.jobs[0].steps;
        if (state === 'missing') steps.pop();
        else if (state === 'duplicate') steps.push({ ...steps.at(-1) });
        else steps.at(-1).conclusion = state;
      }]),
      ['unit suite ran', f => { f.jobs.jobs[0].steps[1].conclusion = 'success'; }],
      ['full run ran', f => { f.jobs.jobs[0].steps[3].conclusion = 'success'; }],
      ...['Full test run (no quarantine exclusions)', 'Unit suite no-coverage group', 'Unit suite shard '].map(prefix =>
        [`missing ${prefix}`, f => { f.jobs.jobs[0].steps = f.jobs.jobs[0].steps.filter(s => !s.name.startsWith(prefix)); }]),
      ...['Unit suite shard ', 'Unit suite no-coverage group', 'Full test run (no quarantine exclusions)'].map(prefix =>
        [`duplicate ${prefix}`, f => { const steps = f.jobs.jobs[0].steps; steps.push({ ...steps.find(s => s.name.startsWith(prefix)) }); }]),
      ['extra unit suite ran', f => { f.jobs.jobs[0].steps.push({ name: 'Unit suite extra', conclusion: 'success' }); }],
      ['no unit suite', f => { f.jobs.jobs[0].steps = f.jobs.jobs[0].steps.filter(s => !s.name.startsWith('Unit suite ')); }],
    ];
    it.each(jobCases)('strict no-test jobs evidence: %s', (_label, tweak, cause = 'deciding run job evidence is not a card-only shard') => cardOnlySetup(f => {
      expectMiss(f, cause);
      expect(baseReads(f)).toHaveLength(0);
    }, tweak));

    it.each([
      ['green exact-base predates removal but no merge-queue run', f => { f.mqRuns = []; }, 'no merge-queue CI run for the deciding commit'],
      ['predates removal', f => { f.mqRuns[0].created_at = new Date(REMOVED_AT - 1).toISOString(); }, 'merge-queue CI run predates the ejection'],
      ['unknown creation time', f => { f.mqRuns[0].created_at = 'unknown'; }, 'merge-queue CI run predates the ejection'],
      ['failed', f => { f.mqRuns[0].conclusion = 'failure'; }, 'merge-queue CI run for the deciding commit not green'],
      ['unfinished', f => { f.mqRuns[0].status = 'in_progress'; }, 'merge-queue CI run for the deciding commit not green'],
      ['wrong branch', f => { f.mqRuns[0].head_branch = 'main'; }, 'merge-queue CI run for the deciding commit not green'],
      ['two CI runs', f => { f.mqRuns.push({ ...f.mqRuns[0], id: 902 }); }, 'merge-queue CI run for the deciding commit ambiguous'],
      ['count mismatch', f => { f.mqList = { total_count: 2, workflow_runs: f.mqRuns }; }, 'merge-queue run list malformed or incomplete'],
      ['oversized list', f => { f.mqList = { total_count: 101, workflow_runs: [] }; }, 'merge-queue run list malformed or incomplete'],
      ['unparsable list', f => { f.mqRuns = '{'; }, 'merge-queue run list malformed or incomplete'],
      ['duplicate ids', f => { f.mqRuns.push({ ...f.mqRuns[0] }); }, 'merge-queue run list malformed or incomplete'],
      ['unsafe id', f => { f.mqRuns[0].id = 1.5; }, 'merge-queue run list malformed or incomplete'],
      ['nonpositive id', f => { f.mqRuns[0].id = 0; }, 'merge-queue run list malformed or incomplete'],
      ...['head_sha', 'event'].map(key => [`wrong ${key}`, f => { f.mqRuns[0][key] = key === 'head_sha' ? prior : 'push'; }, 'merge-queue run list malformed or incomplete']),
      ['merge-queue lacks test', f => { f.reports[90105] = { testResults: [] }; }, 'test not passed in the merge-queue report'],
      ['merge-queue test failed', f => { f.reports[90105].testResults[0].assertionResults[0].status = 'failed'; }, 'test not passed in the merge-queue report'],
      ['head test failed', f => { f.headJson.testResults[0].assertionResults[0].status = 'failed'; }, 'test not passed in the PR head report'],
      ['head identity mismatch', f => { f.headJobRunId = 8; }, 'PR head run or job identity mismatch'],
      ['unreadable merge-queue list', f => { f.mqRuns = new Error('fixture merge-queue list timed out'); }, 'fixture merge-queue list timed out'],
    ])('exact-sha merge-queue and head rules: %s', (_label, tweak, cause) => cardOnlySetup(f => {
      expectMiss(f, cause);
      expect(baseReads(f)).toHaveLength(0);
    }, tweak));

    it('ignores non-CI merge-queue workflows for the same commit', () => cardOnlySetup(f => {
      expect(f.guard().hold).toBe(false);
      expect(baseReads(f)).toHaveLength(0);
    }, f => { f.mqRuns.push(...['merge-gate', 'soak'].map((name, i) => ({ ...f.mqRuns[0], id: 910 + i, path: `.github/workflows/${name}.yml` }))); }));

    it.each([
      ['unreadable deciding list', f => { f.lists['900:5'] = new Error('fixture list timed out'); }, 'fixture list timed out'],
      ['unparsable report', f => { f.artifacts[900] = [artifact(900, 5, mainSha)]; f.reports[90005] = '{'; }, 'unparsable report'],
      ['missing report results', f => { f.artifacts[900] = [artifact(900, 5, mainSha)]; f.reports[90005] = {}; }, 'unparsable report'],
      ['unreadable head identity', f => { const delegate = f.exec; f.exec = vi.fn((cmd, args, opts) => {
        if (args.includes(`repos/${repo}/actions/runs/7`)) throw new Error('fixture identity timed out');
        return delegate(cmd, args, opts);
      }); }, 'fixture identity timed out'],
      ['unreadable jobs', f => { f.jobs = new Error('fixture jobs timed out'); }, 'fixture jobs timed out'],
    ])('the miss names itself: %s', (_label, tweak, cause) => cardOnlySetup(f => expectMiss(f, cause), tweak));

    it('sanitizes and bounds the first miss cause', () => cardOnlySetup(f => {
      const reason = f.guard().reason;
      const cause = reason.split('(fails closed) (')[1].split(')')[0];
      expect(cause).toBe(`read  ${'x'.repeat(300)}`.slice(0, 200));
      expect(cause).not.toMatch(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/);
    }, f => { f.lists['900:5'] = new Error(`read\n\x1b${'x'.repeat(300)}`); }));

    it.each(['second removal', 'prior re-enqueue', 'not CLEAN', 'stale deciding', 'deciding before removal'])('gates unchanged with fallback available: %s', kind => cardOnlySetup(f => {
      const result = f.guard();
      expect(result.hold).toBe(true);
      if (kind !== 'prior re-enqueue') {
        expect(result.reason).not.toContain('flake evidence:');
        expect(f.exec.mock.calls.some(([, args]) => args.some(arg => /\/artifacts|\/runs\/900\/jobs/.test(arg)))).toBe(false);
      }
    }, f => {
      if (kind === 'second removal') f.events.push(removed());
      if (kind === 'prior re-enqueue') f.events.push(added);
      if (kind === 'not CLEAN') f.live.mergeStateStatus = 'BEHIND';
      if (kind === 'stale deciding') f.mainRuns[0].updated_at = new Date(REMOVED_AT - 10_800_000).toISOString();
      if (kind === 'deciding before removal') f.mainRuns[0] = run(900, 'success', REMOVED_AT - 600_000);
    }));

    it.each([12, 11])('exact bounded reads with entry budget %s after the head-check listing', units => cardOnlySetup(f => {
      const result = f.guard();
      expect(calls(f, 'actions/runs/900/jobs?filter=latest&per_page=100')).toHaveLength(1);
      expect(mqReads(f)).toHaveLength(1);
      expect(baseReads(f)).toHaveLength(0);
      if (units === 12) {
        expect(result.hold).toBe(false);
        expect(calls(f, 'actions/runs/901/artifacts?name=timing-unit-5&per_page=100')).toHaveLength(1);
        // Head identity 2, head report 2, absent deciding report 2, jobs 1, MQ list 1, MQ report 2.
        const start = f.exec.mock.calls.findIndex(([, args]) => args.includes(`repos/${repo}/actions/runs/7`));
        const end = f.exec.mock.calls.findIndex(([, args]) => args.includes(`repos/${repo}/actions/artifacts/90105/zip`));
        expect(f.exec.mock.calls.slice(start, end + 1).filter(([cmd]) => cmd === 'gh')).toHaveLength(9);
        expect(f.exec.mock.calls.filter(([cmd]) => cmd === 'funzip')).toHaveLength(2);
      } else {
        expect(result.hold).toBe(true);
        expect(result.reason).toContain('(retry evidence budget exhausted)');
        expect(calls(f, 'actions/runs/901/artifacts?name=timing-unit-5&per_page=100')).toHaveLength(0);
      }
    }, f => {
      // Entry budget: 30 - check pages(2 or 3) - unit log(1) - six aggregate metadata+logs(12)
      // - main pages(2) - head checks(1) = 12 or 11. Real pagination spends the extra unit.
      f.checks = [f.checks[0], ...Array.from({ length: 6 }, (_, n) => ({ ...f.checks[1], id: 50 + n,
        details_url: `https://github.com/${repo}/actions/runs/800/job/${50 + n}` }))];
      for (const c of f.checks.slice(1)) f.logs[c.id] = AGG;
      f.extraCheckPages = units === 12 ? 2 : 3;
    }));

    it('caches absent deciding reports and all reports across two tests in each of two shards', () => cardOnlySetup(f => {
      // Entry budget 20: 30 - checks(1) - unit logs(2) - aggregate metadata+logs(4) - main pages(2) - head checks(1).
      // The two shards cost 10 + 8 units, with jobs and the MQ run list shared; the report guard reserves two units.
      expect(f.guard().hold).toBe(false);
      expect(calls(f, 'actions/runs/900/jobs?filter=latest&per_page=100')).toHaveLength(1);
      expect(mqReads(f)).toHaveLength(1);
      expect(baseReads(f)).toHaveLength(0);
      for (const shard of [5, 2]) for (const runId of [7, 900, 901]) {
        expect(calls(f, `actions/runs/${runId}/artifacts?name=timing-unit-${shard}&per_page=100`)).toHaveLength(1);
        if (runId !== 900) expect(calls(f, `actions/artifacts/${runId * 100 + shard}/zip`)).toHaveLength(1);
      }
      for (const id of [41, 44]) expect(calls(f, `actions/jobs/${id}`)).toHaveLength(1);
      expect(calls(f, 'actions/runs/7')).toHaveLength(2); // Once per head job, as before.
    }, f => {
      f.checks = [f.checks[0], { ...f.checks[0], id: 36, name: 'test-shard (2)',
        details_url: `https://github.com/${repo}/actions/runs/800/job/36` }, ...f.checks.slice(1, 3)];
      f.headChecks.push(green(44, 'test-shard (2)'));
      f.jobs.jobs.push(noTestJob(2)); f.jobs.total_count++;
      for (const id of [31, 36]) f.logs[id] = logOf([FILE, NAME], [FILE, 'suite > other']);
      for (const json of [f.headJson, f.reports[90105]]) json.testResults[0].assertionResults.push({ ancestorTitles: ['suite'], title: 'other', status: 'passed' });
      f.artifacts[7].push(artifact(7, 2, head)); f.artifacts[901].push(artifact(901, 2, mainSha));
      f.reports[702] = f.headJson; f.reports[90102] = f.reports[90105];
    }));

    it('pins ci.yml card-only receipt, skipped tests and timing artifact producer', async () => {
      // Load producer text through Vite; every runtime filesystem read uses the injected temp root.
      const { default: workflowSource } = await vi.importActual('../../../.github/workflows/ci.yml?raw');
      const { default: yaml } = await import('js-yaml');
      mkdirSync(join(root, '.github/workflows'), { recursive: true });
      writeFileSync(join(root, '.github/workflows/ci.yml'), workflowSource);
      const files = scopedScanFiles(readdirSync(join(root, '.github/workflows')).map(name => `.github/workflows/${name}`));
      for (const file of files) {
        const steps = yaml.safeLoad(readFileSync(join(root, file), 'utf8')).jobs['test-shard'].steps;
        const receipt = steps.filter(s => s.name === 'Card-only unit scope receipt');
        expect(receipt).toHaveLength(1);
        expect(receipt[0].if).toContain("needs.changes.outputs.light == 'true'");
        for (const prefix of ['Unit suite shard ', 'Unit suite no-coverage group', 'Full test run (no quarantine exclusions)', 'Upload shard timings']) {
          const matches = steps.filter(s => s.name?.startsWith(prefix));
          expect(matches).toHaveLength(1);
          expect(matches[0].if).toContain("needs.changes.outputs.light != 'true'");
        }
        expect(steps.find(s => s.name === 'Upload shard timings').with.name).toBe('timing-unit-${{ matrix.shard }}');
      }
    });
  });

  describe('readable overlong stdout beside independent retry proofs', () => {
    let root;
    beforeEach(() => {
      root = mkdtempSync(join(tmpdir(), 'mq-overlong-proof-'));
      const preferences = join(root, 'preferences.json');
      writeFileSync(preferences, '{}');
      vi.stubEnv('WE_PLATFORM_PREFERENCES_FILE', preferences);
      vi.spyOn(process, 'cwd').mockReturnValue(root);
      vi.spyOn(Date, 'now').mockReturnValue(REMOVED_AT + 3_600_000);
    });
    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
      rmSync(root, { recursive: true, force: true });
    });
    const overlongSetup = (test, tweak = () => {}) => setup(f => {
      f.guard = () => mqSameHeadGuard({ repo, pr, head, exec: f.exec, log: f.log,
        now: REMOVED_AT + 3_600_000, readFreeze: () => ({ frozen: false, source: 'fixture' }),
        quarantine: { readList: () => f.list, now: () => NOW } });
      test(f);
    }, f => {
      f.logs[31] = `${'x'.repeat(700)}\n${f.logs[31]}`;
      tweak(f);
    });
    const rerunFixture = (f, confirmed = false) => {
      const original = { ...f.checks[0], head_sha: mergeCommit,
        started_at: new Date(REMOVED_AT - 120_000).toISOString(),
        completed_at: new Date(REMOVED_AT - 60_000).toISOString() };
      f.checks = [original];
      if (confirmed) f.checks.push({ ...original, id: 35, conclusion: 'success',
        details_url: `https://github.com/${repo}/actions/runs/800/job/35`,
        started_at: new Date(REMOVED_AT + 60_000).toISOString(),
        completed_at: new Date(REMOVED_AT + 120_000).toISOString() });
      const base = f.exec;
      f.exec = vi.fn((command, args, opts) => {
        if (command === 'gh' && JSON.stringify(args) === JSON.stringify(['api', '-X', 'POST', `repos/${repo}/actions/runs/800/rerun-failed-jobs`])) return '';
        return base(command, args, opts);
      });
    };
    const posts = f => f.exec.mock.calls.filter(([, args]) => args.includes('POST'));

    it('an overlong stdout line no longer blocks a proven named-test flake', () => overlongSetup(f => {
      expect(f.guard().hold).toBe(false);
      expect(f.log.mock.calls[0][0]).toMatch(/^mq-same-head-retry: #6499 head \w+ — failed_checks flake retry 1\/1/);
      expect(posts(f)).toHaveLength(0);
    }));

    it('an overlong line no longer blocks the rerun request', () => overlongSetup(f => {
      const result = f.guard();
      expect(result.hold).toBe(true);
      expect(posts(f).map(([, args]) => args)).toEqual([['api', '-X', 'POST', `repos/${repo}/actions/runs/800/rerun-failed-jobs`]]);
      expect(result.reason).toContain('rerun requested; wait for successful rerun evidence before enqueueing');
      expect(result.reason).not.toContain('512-character');
    }, f => rerunFixture(f)));

    it('an overlong line no longer blocks a rerun-confirmed retry', () => overlongSetup(f => {
      expect(f.guard().hold).toBe(false);
      expect(f.log.mock.calls[0][0]).toContain('failed_checks infra retry 1/2 (main green, PR CLEAN, rerun-green — rerun-confirmed flake)');
      expect(posts(f)).toHaveLength(0);
    }, f => rerunFixture(f, true)));

    it.each(['flake', 'rerun', 'rerun-confirmed'])('an unreadable log still holds the %s route without artifacts or POSTs', route => overlongSetup(f => {
      const result = f.guard();
      expect(result.hold).toBe(true);
      expect(result.reason).toContain('job log evidence unreadable or incomplete; operator must inspect failed jobs and enqueue manually');
      expect(posts(f)).toHaveLength(0);
      expect(f.exec.mock.calls.some(([command, args]) => command === 'funzip' || args.some(arg => arg.includes('/artifacts')))).toBe(false);
    }, f => {
      if (route !== 'flake') rerunFixture(f, route === 'rerun-confirmed');
      delete f.logs[31];
    }));

    it('keeps the exact long-line fallback when main was red and no independent proof exists', () => overlongSetup(f => {
      const result = f.guard();
      expect(result.hold).toBe(true);
      expect(result.reason).toContain('non-infrastructure job log within 512-character line scan limit; operator must inspect failed jobs and enqueue manually');
      expect(posts(f)).toHaveLength(0);
    }, f => {
      f.checks = [f.checks[0]];
      const base = f.exec;
      f.exec = vi.fn((command, args, opts) => {
        if (command === 'gh' && args.some(arg => arg.includes('/actions/workflows/ci.yml/runs') && arg.includes('created=<')))
          return JSON.stringify({ total_count: 1, workflow_runs: [run(899, 'failure', REMOVED_AT - 600_000)] });
        return base(command, args, opts);
      });
      f.headJson = { testResults: [] };
    }));

    it('keeps a suite-level failure with overlong stdout held with the per-test proof reason (#7698 shape)', () => overlongSetup(f => {
      const result = f.guard();
      expect(result.hold).toBe(true);
      expect(result.reason).toContain('flake evidence: per-test pass proof missing');
      expect(result.reason).not.toContain('512-character');
      expect(posts(f)).toHaveLength(0);
    }, f => {
      f.logs[31] = `${'x'.repeat(700)}\n Failed Suites 1\n FAIL  scripts/__tests__/multi-repo-checks.test.mjs [ scripts/__tests__/multi-repo-checks.test.mjs ]\nError: ENOENT: no such file or directory\n Test Files  1 failed | 160 passed (161)\n      Tests  15091 passed (15091)\n##[error]Process completed with exit code 1.\n`;
    }));

    it.each(['missing exit marker', 'unhandled error', 'wrong failed-test count'])('an overlong line does not bypass flake log completeness: %s', kind => overlongSetup(f => {
      const result = f.guard();
      expect(result.hold).toBe(true);
      expect(result.reason).toContain('flake evidence: per-test pass proof missing');
      expect(result.reason).not.toContain('512-character');
    }, f => {
      if (kind === 'missing exit marker') f.logs[31] = f.logs[31].replace('##[error]Process completed with exit code 1.\n', '');
      if (kind === 'unhandled error') f.logs[31] += ' Unhandled Errors  1\n';
      if (kind === 'wrong failed-test count') f.logs[31] = f.logs[31].replace('Tests  1 failed', 'Tests  2 failed');
    }));

    it('a second removal cannot spend another flake retry without exact-test proof', () => overlongSetup(f => {
      const result = f.guard();
      expect(result.hold).toBe(true);
      expect(result.line).toContain('failed_checks (exact-test proof missing, unreadable or incomplete)');
      expect(posts(f)).toHaveLength(0);
    }, f => { f.events = [removed(), added, removed()]; }));

    it('holds a third removal on the same head at the existing retry bound', () => overlongSetup(f => {
      const result = f.guard();
      expect(result.hold).toBe(true);
      expect(result.reason).toContain('retry bound reached');
      expect(posts(f)).toHaveLength(0);
    }, f => { f.events = [removed(), removed(), removed()]; }));
  });

  it('does not grant a second flake retry after the head was re-enqueued and failed again', () => setup(f => {
    expect(f.guard().hold).toBe(true);
  }, f => { f.events = [removed(), added, removed()]; }));
});

// Exact-test extra retry: unlike the first-removal flake route, the second-removal proof comes
// from structured reports, job steps, annotations and a bounded log summary. Zip/funzip are injected.
describe('merge-queue exact-test extra retry after two failed_checks removals', () => {
  const exactPr = 6903;
  const file = 'scripts/conveyor/__tests__/hung-session.test.mjs';
  const title = 'the session reaper call site (makeIdleFinishedResolver) never opts in: idle row + dangling call stays unfinished';
  const removedAt = Date.parse('2026-11-07T23:21:51Z');
  const iso = ms => new Date(ms).toISOString();
  const firstMq = 'd'.repeat(40), mainSha = 'c'.repeat(40);
  const check = (id, name, runId, conclusion = 'success') => ({
    id, name, status: 'completed', conclusion, completed_at: iso(removedAt - 60_000),
    output: { title: '', summary: '' },
    details_url: `https://github.com/${repo}/actions/runs/${runId}/job/${id}`,
  });
  const report = (status, testTitle = title) => ({
    numFailedTests: status === 'failed' ? 1 : 0, numFailedTestSuites: status === 'failed' ? 1 : 0,
    numRuntimeErrorTestSuites: 0, numTotalTests: 1, numPassedTests: status === 'passed' ? 1 : 0,
    success: status === 'passed', testResults: [{ name: `/work/web-everything/${file}`,
      status, message: '', assertionResults: [{ ancestorTitles: [], title: testTitle, fullName: testTitle, status,
        failureMessages: status === 'failed' ? ['AssertionError: expected unfinished to be finished'] : [] }] }],
  });
  const artifact = (id, shard, runId, sha) => ({ id, name: `timing-unit-${shard}`, expired: false,
    workflow_run: { id: runId, head_sha: sha } });
  const assertion = json => json.testResults[0].assertionResults[0];

  const ts = line => `2026-11-16T07:54:50.5192657Z ${line}`;
  const shardLog = (summary = ['Test Files  1 failed | 172 passed (173)', '     Tests  1 failed | 8911 passed (8912)',
    '   Start at  07:42:56', '   Duration  714.36s (transform 20.49s, setup 4.01s)']) =>
    `${'x'.repeat(600)}\n${ts(' FAIL  scripts/x.test.mjs > a test')}\n${summary.map(line => ts(` ${line}`)).join('\n')}\n`
    + `${ts('##[error]Process completed with exit code 1.')}\n${ts('Post job cleanup.')}\n`;
  const shardAnnotations = (...extra) => [
    { annotation_level: 'warning', message: 'Node.js 20 is deprecated. The following actions target Node.js 20' },
    { annotation_level: 'failure', message: 'Process completed with exit code 1.' },
    { annotation_level: 'notice', message: 'The ubuntu-latest label will migrate to Ubuntu 26' }, ...extra];
  function exactFixture(test) {
    const f = {
      events: [
        { ...added, createdAt: iso(removedAt - 3_600_000) },
        { ...removed(), createdAt: iso(removedAt - 3_000_000), beforeCommit: { oid: firstMq,
          parents: { nodes: [{ oid: prior }, { oid: head }] } } },
        { ...added, createdAt: iso(removedAt - 600_000) },
        { ...removed(), createdAt: iso(removedAt) },
      ],
      live: { headRefOid: head, mergeStateStatus: 'CLEAN' },
      mqChecks: [check(31, 'test-shard (1)', 800, 'failure'), check(32, 'test', 800, 'failure'),
        check(33, 'coverage-merge', 800, 'failure')],
      headChecks: [check(41, 'test-shard (1)', 7), check(42, 'test', 7), check(43, 'coverage-merge', 7),
        check(44, 'test-shard (2)', 7)],
      runs: {
        800: { id: 800, path: '.github/workflows/ci.yml', event: 'merge_group', head_sha: mergeCommit },
        7: { id: 7, path: '.github/workflows/ci.yml', event: 'pull_request', head_sha: head },
        900: { id: 900, path: '.github/workflows/ci.yml', event: 'push', head_branch: 'main', head_sha: mainSha,
          status: 'completed', conclusion: 'success', created_at: iso(removedAt + 600_000), updated_at: iso(removedAt + 660_000) },
      },
      artifacts: { 800: [artifact(8001, 1, 800, mergeCommit)],
        7: [artifact(701, 1, 7, head), artifact(702, 2, 7, head)] },
      reports: { 8001: report('failed'), 701: report('passed'), 702: report('passed', 'an unrelated test') },
      // Deliberately beyond the old log parser's 512-character bound; structured proof must ignore it.
      logs: { 31: shardLog(), 32: AGG, 33: AGG },
      annotations: { 31: shardAnnotations() },
      log: vi.fn(), jobs: {},
    };
    for (const c of [...f.mqChecks, ...f.headChecks]) {
      const mq = c.id < 40;
      f.jobs[c.id] = { id: c.id, run_id: mq ? 800 : 7, name: c.name, head_sha: mq ? mergeCommit : head,
        status: 'completed', conclusion: c.conclusion, steps: [
          { name: 'Set up job', status: 'completed', conclusion: 'success' },
          { name: c.name === 'test' ? 'Gate on shard results' : c.name === 'coverage-merge'
            ? 'Require successful shards' : 'Unit suite shard 1/9 (coverage, no per-shard bar)',
          status: 'completed', conclusion: c.conclusion },
        ] };
    }
    f.mainRuns = [f.runs[900]];
    f.now = removedAt + 3_600_000;
    f.mainHead = mainSha;
    f.artifacts[900] = [artifact(901, 1, 900, mainSha), artifact(902, 2, 900, mainSha)];
    f.reports[901] = report('passed');
    f.reports[902] = report('passed', 'an unrelated test');
    f.runJobs = { 7: f.headChecks.filter(c => c.name.startsWith('test-shard')).map(c => f.jobs[c.id]),
      900: [1, 2].map(n => ({ id: 950 + n, run_id: 900, name: `test-shard (${n})`, head_sha: mainSha,
        status: 'completed', conclusion: 'success' })) };
    const page = (endpoint, key, rows) => {
      const query = new URLSearchParams(endpoint.split('?')[1]);
      const start = (Number(query.get('page') ?? 1) - 1) * 100;
      return JSON.stringify({ total_count: rows.length, [key]: rows.slice(start, start + 100) });
    };
    f.exec = vi.fn((command, args, opts) => {
      if (command === 'funzip') return String(opts.input);
      if (command !== 'gh') throw new Error(`unexpected command: ${command}`);
      if (args.some(arg => arg.includes('isInMergeQueue')))
        return JSON.stringify({ data: { repository: { pullRequest: { isInMergeQueue: false, headRefOid: head } } } });
      if (args.some(arg => arg.includes('timelineItems')))
        return JSON.stringify({ data: { repository: { pullRequest: { timelineItems: {
          nodes: f.events, pageInfo: { hasPreviousPage: false },
        } } } } });
      if (args.includes('mergeStateStatus,headRefOid')) return JSON.stringify(f.liveReads?.length ? f.liveReads.shift() : f.live);
      const endpoint = args.find(arg => arg.startsWith(`repos/${repo}/`)) ?? '';
      const path = endpoint.split('?')[0];
      if (path.endsWith('/git/ref/heads/main')) return JSON.stringify({ object: { sha: f.mainHead } });
      if (path === `repos/${repo}/commits/${mergeCommit}/check-runs`)
        return page(endpoint, 'check_runs', f.mqChecks);
      if (path === `repos/${repo}/commits/${head}/check-runs`)
        return page(endpoint, 'check_runs', f.headChecks);
      if (path.endsWith('/actions/workflows/ci.yml/runs')) {
        const query = new URLSearchParams(endpoint.split('?')[1]);
        const runs = f.mainRuns.filter(r => (!query.has('status') || r.status === query.get('status'))
          && (!query.has('created') || Date.parse(r.created_at) < Date.parse(query.get('created').slice(1))));
        return JSON.stringify({ total_count: runs.length, workflow_runs: runs });
      }
      const runId = /\/actions\/runs\/(\d+)$/.exec(path)?.[1];
      if (runId && f.runs[runId]) return JSON.stringify(f.runs[runId]);
      const jobsRun = /\/actions\/runs\/(\d+)\/jobs$/.exec(path)?.[1];
      if (jobsRun && f.runJobs[jobsRun]) return page(endpoint, 'jobs', f.runJobs[jobsRun]);
      if (/\/actions\/runs\/\d+\/rerun-failed-jobs$/.test(path) && args.includes('POST')) return '';
      const jobId = /\/actions\/jobs\/(\d+)$/.exec(path)?.[1];
      if (jobId && f.jobs[jobId]) return JSON.stringify(f.jobs[jobId]);
      const annId = /\/check-runs\/(\d+)\/annotations$/.exec(path)?.[1];
      if (annId) {
        if (f.annotations[annId] === undefined) throw new Error('annotations unavailable');
        return JSON.stringify(f.annotations[annId]);
      }
      const crId = /\/check-runs\/(\d+)$/.exec(path)?.[1];
      if (crId && f.annotations[crId] !== undefined)
        return JSON.stringify({ id: Number(crId), output: { annotations_count: f.annotationCount?.[crId] ?? f.annotations[crId].length } });
      const logId = /\/actions\/jobs\/(\d+)\/logs$/.exec(path)?.[1];
      if (logId && f.logs[logId] !== undefined) return f.logs[logId];
      const artifactRun = /\/actions\/runs\/(\d+)\/artifacts$/.exec(path)?.[1];
      if (artifactRun) {
        const name = new URLSearchParams(endpoint.split('?')[1]).get('name');
        const artifacts = (f.artifacts[artifactRun] ?? []).filter(a => !name || a.name === name);
        return page(endpoint, 'artifacts', artifacts);
      }
      const zipId = /\/actions\/artifacts\/(\d+)\/zip$/.exec(path)?.[1];
      if (zipId && f.reports[zipId] !== undefined) {
        const json = f.reports[zipId];
        return Buffer.from(typeof json === 'string' ? json : JSON.stringify(json));
      }
      throw new Error(`unexpected or unavailable fixture read: ${command} ${args.join(' ')}`);
    });
    f.guard = () => mqSameHeadGuard({ repo, pr: exactPr, head, exec: f.exec, log: f.log,
      now: f.now, readFreeze: () => null,
      quarantine: { readList: () => ({ ok: false, error: 'no quarantine' }), now: () => NOW } });
    test(f);
  }

  const expectExtraRetry = f => {
    const result = f.guard();
    // Readable aggregate steps need no aggregate logs; the staged readers reuse the shard log.
    const logReads = f.exec.mock.calls.flatMap(([, args]) => args.filter(arg => /\/logs(?:\?|$)/.test(arg)));
    expect(logReads).toEqual([`repos/${repo}/actions/jobs/31/logs`]);
    expect(result.hold).toBe(false);
    expect(f.log.mock.calls.map(([line]) => line)).toContainEqual(
      expect.stringMatching(/^mq-same-head-retry: #6903 head \w+ — .*exact-test retry 2\/2/));
  };
  const expectExactHold = (f, reason = /failed_checks/) => {
    const result = f.guard();
    expect(result.hold).toBe(true);
    // Legacy infra classification may read aggregate/gate logs before exact-test evidence is attempted.
    // All such reads must still belong to this removal's failed jobs.
    const failedIds = f.mqChecks.filter(c => c.conclusion === 'failure').map(c => c.id);
    for (const [, args] of f.exec.mock.calls) {
      for (const arg of args) {
        const id = /\/actions\/jobs\/(\d+)\/logs$/.exec(arg)?.[1];
        if (id) expect(failedIds).toContain(Number(id));
      }
    }
    expect(result.line).toMatch(/^mq-same-head-failed: #6903 head \w+ — failed_checks/);
    expect(result.line).toMatch(reason);
    expect(f.log.mock.calls[0]).toEqual([result.line]);
    expect(f.log.mock.calls.some(([line]) => /^mq-same-head-retry:/.test(line))).toBe(false);
  };

  it('#6903 allows exact-test retry 2/2 from structured reports without classifying over-long log lines', () => exactFixture(f => {
    expect(f.logs[31].split('\n')[0].length).toBeGreaterThan(512);
    expectExtraRetry(f);
  }));

  const closedCases = [
    ...['failure', 'timed_out'].map(conclusion => [`newest main run is ${conclusion} after an older success`, f => {
      f.mainRuns.push({ ...f.runs[900], id: 901, conclusion, created_at: iso(removedAt + 700_000) });
    }]),
    ['day-old main success is not for the current main head', f => { f.now += 86_400_000; f.mainHead = prior; }],
    ['day-old main success has unreadable current main head', f => { f.now += 86_400_000; f.mainHead = null; }],
    ['day-old main success has a newer unfinished run for the current head', f => {
      f.now += 86_400_000;
      f.mainRuns.push({ ...f.runs[900], id: 901, status: 'in_progress', conclusion: null,
        created_at: iso(removedAt + 700_000) });
    }],
    ...['numFailedTestSuites'].flatMap(counter => [
      [`MQ report is missing ${counter}`, f => { delete f.reports[8001][counter]; }],
      [`MQ report has unreadable ${counter}`, f => { f.reports[8001][counter] = 'NaN'; }],
      [`MQ report has excessive ${counter}`, f => { f.reports[8001][counter] = 2; }],
    ]),
    ['MQ report runtime counter alone records an error', f => { f.reports[8001].numRuntimeErrorTestSuites = 1; }],
    ['MQ failed file has a runtime error message alongside the assertion', f => {
      f.reports[8001].testResults[0].message = 'Error: teardown crashed';
    }],
    ...['run_id', 'head_sha', 'name', 'id'].map(key => [`failed shard job has wrong ${key}`, f => {
      f.jobs[31][key] = key === 'head_sha' ? prior : key === 'name' ? 'other job' : 99;
    }]),
    ['failed shard job steps are unreadable', f => { delete f.jobs[31].steps; }],
    ['failed shard job fails outside the unit suite step', f => { f.jobs[31].steps[1].name = 'Upload artifacts'; }],
    ['failed shard job has no failed step', f => { f.jobs[31].steps[1].conclusion = 'success'; }],
    ...['failure', 'cancelled', 'timed_out', 'neutral'].map(conclusion => [`failed shard has another ${conclusion} step`, f => {
      f.jobs[31].steps[0].conclusion = conclusion;
    }]),
    ['main run lacks the exact test', f => { f.reports[901] = report('passed', 'different test'); }],
    ['exact test failed on main', f => { f.reports[901] = report('failed'); }],
    ['exact test is duplicated across main shards', f => { f.reports[902] = report('passed'); }],
    ['main report artifact is unreadable', f => { delete f.reports[902]; }],
    ['main artifact has another run identity', f => { f.artifacts[900][0].workflow_run.id = 899; }],
    ['main artifact has another head identity', f => { f.artifacts[900][0].workflow_run.head_sha = prior; }],
    ['main run detail has another head identity', f => {
      f.mainRuns = [{ ...f.runs[900] }]; f.runs[900].head_sha = prior;
    }],
    ['main timing artifacts exceed the bounded scan; operator must inspect manually', f => {
      f.artifacts[900] = Array.from({ length: 17 }, (_, i) => artifact(910 + i, i + 1, 900, mainSha));
    }],
    ['MQ report has two failed tests', f => {
      f.reports[8001].testResults[0].assertionResults.push({ ...assertion(f.reports[8001]), title: 'another failure' });
      Object.assign(f.reports[8001], { numFailedTests: 2, numTotalTests: 2 });
    }],
    ['MQ report has zero failed assertions despite numFailedTests 1', f => { assertion(f.reports[8001]).status = 'passed'; }],
    ['MQ report numFailedTests is not 1 despite one failed assertion', f => { f.reports[8001].numFailedTests = 2; }],
    ['MQ report has a suite-level runtime failure', f => {
      f.reports[8001].numRuntimeErrorTestSuites = 1;
      f.reports[8001].numFailedTestSuites = 2;
      f.reports[8001].testResults.push({ name: '/work/scripts/other.test.mjs', status: 'failed',
        message: 'Error: suite failed to load', assertionResults: [] });
    }],
    ['MQ artifact is missing', f => { f.artifacts[800] = []; }],
    ['MQ artifact is expired', f => { f.artifacts[800][0].expired = true; }],
    ['MQ artifact belongs to another run', f => { f.artifacts[800][0].workflow_run.id = 799; }],
    ['MQ artifact belongs to another head_sha', f => { f.artifacts[800][0].workflow_run.head_sha = firstMq; }],
    ['MQ artifact is ambiguous', f => {
      f.artifacts[800].push({ ...f.artifacts[800][0], id: 8002 });
      f.reports[8002] = report('failed');
    }],
    ['MQ artifact is unreadable', f => { delete f.reports[8001]; }],
    ['MQ report is unparsable', f => { f.reports[8001] = '{not json'; }],
    ['two MQ shards failed', f => {
      f.mqChecks.push(check(35, 'test-shard (2)', 800, 'failure'));
      f.jobs[35] = { ...f.jobs[31], id: 35, name: 'test-shard (2)' };
      f.artifacts[800].push(artifact(8002, 2, 800, mergeCommit));
      f.reports[8002] = report('failed', 'an unrelated test');
      f.logs[35] = logOf([file, 'an unrelated test']);
    }],
    ['an extra non-aggregator merge-gate check failed', f => {
      f.mqChecks.push(check(36, 'merge-gate', 800, 'failure'));
      f.jobs[36] = { ...f.jobs[31], id: 36, name: 'merge-gate' };
      f.logs[36] = 'merge-gate: HOLD — unrelated policy failure\n';
    }],
    ['test aggregator failed a step other than its gate', f => { f.jobs[32].steps[0].conclusion = 'failure'; }],
    ['coverage-merge aggregator failed a step other than its gate', f => { f.jobs[33].steps[0].conclusion = 'failure'; }],
    ['aggregator gate steps are unreadable', f => { delete f.jobs[32].steps; }],
    ['head run lacks the exact test', f => { f.reports[701] = report('passed', 'a different test'); }],
    ['exact test failed on head', f => { f.reports[701] = report('failed'); }],
    ['exact test is duplicated across two head shards', f => { f.reports[702] = report('passed'); }],
    ['exact test passes on one head shard but fails on another', f => { f.reports[702] = report('failed'); }],
    ['head artifact is unreadable', f => { delete f.reports[701]; }],
    ['another head shard artifact is unreadable', f => { delete f.reports[702]; }],
    ['head job identity mismatches the run', f => { f.jobs[41].run_id = 8; }],
    ['head job identity mismatches the name', f => { f.jobs[41].name = 'test-shard (9)'; }],
    ['head job identity mismatches the head SHA', f => { f.jobs[41].head_sha = prior; }],
    ['head run is not ci.yml', f => { f.runs[7].path = '.github/workflows/other.yml'; }],
    ['head run is not a pull_request run', f => { f.runs[7].event = 'push'; }],
    ['head run is for another head SHA', f => { f.runs[7].head_sha = prior; }],
    ['main success predates the second removal (but follows the first)', f => {
      Object.assign(f.runs[900], { created_at: iso(removedAt - 300_000), updated_at: iso(removedAt - 240_000) });
    }],
    ['main has only a failed run', f => { f.runs[900].conclusion = 'failure'; }],
    ['main has only an in-progress run', f => { Object.assign(f.runs[900], { status: 'in_progress', conclusion: null }); }],
    ...['BLOCKED', 'UNSTABLE', null].map(state => [`mergeStateStatus is ${state}`, f => { f.live.mergeStateStatus = state; }]),
    ['same-named head shard has an unfinished row', f => {
      f.headChecks.push({ ...check(45, 'test-shard (1)', 7), status: 'in_progress', conclusion: null, completed_at: null });
    }],
    ['same-named head shard failed newer than the newest success', f => {
      f.headChecks.push({ ...check(45, 'test-shard (1)', 7, 'failure'), completed_at: iso(removedAt) });
    }],
    ['same-named head shard failure ties the newest success', f => {
      f.headChecks.push(check(45, 'test-shard (1)', 7, 'failure'));
    }],
    ['head shard success has missing completed_at even with started_at', f => {
      delete f.headChecks[0].completed_at; f.headChecks[0].started_at = iso(removedAt - 120_000);
    }],
    ['another same-named head row has missing completed_at', f => {
      const row = check(45, 'test-shard (1)', 7, 'failure'); delete row.completed_at; f.headChecks.push(row);
    }],
    ['head shard has unparsable completed_at', f => { f.headChecks[0].completed_at = 'not a timestamp'; }],
    ['head shard has no successful row', f => { f.headChecks[0].conclusion = 'failure'; }],
    ['head test differs only by case', f => { assertion(f.reports[701]).title = title.toUpperCase(); }],
    ['head test differs by an extra word', f => { assertion(f.reports[701]).title = `${title} again`; }],
    ['head test is in a different report file', f => { f.reports[701].testResults[0].name += '.other'; }],
  ];
  it.each(closedCases)('holds exact-test retry 2/2 when %s', (_name, mutate) => exactFixture(f => {
    mutate(f);
    expectExactHold(f);
  }));

  it('allows the exact test to pass in a different head shard (shard reassignment)', () => exactFixture(f => {
    [f.reports[701], f.reports[702]] = [f.reports[702], f.reports[701]];
    expectExtraRetry(f);
  }));

  it('allows whitespace-padded titles and empty root ancestors to normalise to the same test id', () => exactFixture(f => {
    assertion(f.reports[8001]).ancestorTitles = ['session lifecycle'];
    assertion(f.reports[901]).ancestorTitles = ['session lifecycle'];
    Object.assign(assertion(f.reports[701]), { ancestorTitles: ['', '  session   lifecycle  ', ''],
      title: `  ${title.replaceAll(' ', '  ')}  `, fullName: '  session lifecycle ' + title });
    expectExtraRetry(f);
  }));

  it('allows the real vitest report shape where numRuntimeErrorTestSuites is absent', () => exactFixture(f => {
    delete f.reports[8001].numRuntimeErrorTestSuites;
    expectExtraRetry(f);
  }));

  describe('the final CLEAN/head check is its own uncached live read', () => {
    it.each([
      ['the PR becomes BLOCKED during evidence collection', { headRefOid: head, mergeStateStatus: 'BLOCKED' }],
      ['the head changes during evidence collection', { headRefOid: 'f'.repeat(40), mergeStateStatus: 'CLEAN' }],
    ])('holds when %s', (_name, later) => exactFixture(f => {
      // Early reads see CLEAN on the tested head; every later live read sees the changed state.
      // Evidence readers share one memoized call (the first read); the final authorizing read is a separate one.
      f.liveReads = [{ headRefOid: head, mergeStateStatus: 'CLEAN' }];
      f.live = later;
      expectExactHold(f);
    }));

    it('still allows when the final live read is CLEAN on the same head', () => exactFixture(f => {
      f.liveReads = [{ headRefOid: head, mergeStateStatus: 'CLEAN' }];
      expectExtraRetry(f);
    }));

    it('takes the final PR-state read last, after every evidence read', () => exactFixture(f => {
      f.guard();
      const calls = f.exec.mock.calls.map(([, args]) => args);
      const lastLive = calls.map(args => args.includes('mergeStateStatus,headRefOid')).lastIndexOf(true);
      const lastEvidence = calls.map(args => args.some(arg => /\/(?:artifacts|actions\/runs|check-runs|git\/ref)/.test(arg))).lastIndexOf(true);
      expect(lastLive).toBeGreaterThan(lastEvidence);
    }));
  });

  it('reads only the failed shard log summary tail, never an aggregator log', () => exactFixture(f => {
    f.guard();
    const reads = f.exec.mock.calls.flatMap(([, args]) => args.filter(arg => /\/logs(?:\?|$)/.test(arg)));
    expect(reads).toEqual([`repos/${repo}/actions/jobs/31/logs`]);
  }));

  describe('annotations and final summary (R953 residual: unhandled errors beside the sole failed test)', () => {
    const holdCases = [
      ['an extra unhandled-error failure annotation', f => { f.annotations[31] = shardAnnotations(
        { annotation_level: 'failure', message: 'Unhandled Rejection: boom' }); }],
      ['a failure annotation that is not the exit-code line', f => { f.annotations[31][1].message = 'Unhandled Error: boom'; }],
      ['no failure annotation at all', f => { f.annotations[31] = shardAnnotations().filter(a => a.annotation_level !== 'failure'); }],
      ['two exit-code failure annotations', f => { f.annotations[31] = shardAnnotations(
        { annotation_level: 'failure', message: 'Process completed with exit code 1.' }); }],
      ['an unreadable annotations list', f => { delete f.annotations[31]; }],
      ['an incomplete annotations list (count exceeds list)', f => { f.annotationCount = { 31: 4 }; }],
      ['a paginated annotations count above one page', f => { f.annotationCount = { 31: 101 }; }],
      ['an Errors line in the final summary', f => { f.logs[31] = shardLog(['Test Files  1 failed | 172 passed (173)',
        '     Tests  1 failed | 8911 passed (8912)', '     Errors  1 error', '   Start at  07:42:56', '   Duration  714.36s (x)']); }],
      ['a missing summary', f => { f.logs[31] = `${'x'.repeat(600)}\n##[error]Process completed with exit code 1.\n`; }],
      ['a truncated summary (no Duration line)', f => { f.logs[31] = shardLog(['Test Files  1 failed | 172 passed (173)',
        '     Tests  1 failed | 8911 passed (8912)']); }],
      ['two failed test files in the summary', f => { f.logs[31] = shardLog(['Test Files  2 failed | 171 passed (173)',
        '     Tests  1 failed | 8911 passed (8912)', '   Start at  07:42:56', '   Duration  1s (x)']); }],
      ['two failed tests in the summary', f => { f.logs[31] = shardLog(['Test Files  1 failed | 172 passed (173)',
        '     Tests  2 failed | 8910 passed (8912)', '   Start at  07:42:56', '   Duration  1s (x)']); }],
      ['two summary blocks (ambiguous)', f => { f.logs[31] = `${shardLog()}${shardLog()}`; }],
      ['an unreadable job log', f => { delete f.logs[31]; }],
      ['no failed test file in the JSON report', f => { f.reports[8001].testResults[0].status = 'passed'; }],
    ];
    it.each(holdCases)('holds on %s', (_name, mutate) => exactFixture(f => { mutate(f); expectExactHold(f); }));

    it('allows the real #6903 shape: warning + exit-code failure + notice, over-long lines, plain summary', () => exactFixture(f => {
      expectExtraRetry(f);
    }));
  });

  it('holds when a fresh main success has a newer unfinished main run', () => exactFixture(f => {
    f.mainRuns.push({ ...f.runs[900], id: 902, status: 'in_progress', conclusion: null,
      created_at: iso(removedAt + 700_000) });
    expect(f.guard().hold).toBe(true);
  }));

  it('holds when a higher-ID unfinished main run shares the deciding success timestamp', () => exactFixture(f => {
    f.mainRuns.push({ ...f.runs[900], id: 902, status: 'in_progress', conclusion: null });
    expect(f.guard().hold).toBe(true);
  }));

  it('allows an older lower-ID unfinished main run at the same timestamp', () => exactFixture(f => {
    f.mainRuns.push({ ...f.runs[900], id: 899, status: 'in_progress', conclusion: null });
    expectExtraRetry(f);
  }));

  it.each([['head', 7, 1], ['main', 900, 1], ['head', 7, 0], ['main', 900, 0]])(
    'holds when a %s shard timing artifact is missing (run %s, index %s)', (_name, runId, index) => exactFixture(f => {
    // Cover both the target's artifact and an unrelated shard that could hide a second occurrence.
    f.artifacts[runId].splice(index, 1);
    expect(f.guard().hold).toBe(true);
  }));

  it.each([['head', 7], ['main', 900]])('holds when %s shard job evidence is incomplete', (_name, runId) => exactFixture(f => {
    delete f.runJobs[runId];
    expect(f.guard().hold).toBe(true);
  }));

  it.each([['head', 7], ['main', 900]])('holds when %s has duplicate timing artifacts hiding a missing shard', (_name, runId) => exactFixture(f => {
    f.artifacts[runId][1].name = 'timing-unit-1';
    expect(f.guard().hold).toBe(true);
  }));

  it('holds when both a head shard job and its artifact are missing but the head check remains', () => exactFixture(f => {
    f.runJobs[7].pop();
    f.artifacts[7].pop();
    expect(f.guard().hold).toBe(true);
  }));

  it.each([['head', 7], ['main', 900]].flatMap(([name, runId]) =>
    ['run_id', 'head_sha', 'conclusion', 'status'].map(key => [name, runId, key])))(
    'holds when a %s shard job has invalid identity or completion (%s, %s)', (_name, runId, key) => exactFixture(f => {
      f.runJobs[runId][1][key] = { run_id: 999, head_sha: prior, conclusion: 'failure', status: 'in_progress' }[key];
      expect(f.guard().hold).toBe(true);
    }));

  it('holds when the shared retry-evidence budget is exhausted', () => exactFixture(f => {
    for (let n = 3; n <= 16; n++) {
      for (const [runId, sha, offset] of [[7, head, 7000], [900, mainSha, 9000]]) {
        const id = offset + n;
        f.artifacts[runId].push(artifact(id, n, runId, sha));
        f.reports[id] = report('passed', `unrelated test ${n}`);
        f.runJobs[runId].push({ id, name: `test-shard (${n})`, run_id: runId, head_sha: sha,
          status: 'completed', conclusion: 'success' });
      }
    }
    for (const rows of [f.mqChecks, f.headChecks]) {
      while (rows.length < 500) rows.push(check(10000 + rows.length, 'unrelated', 800));
    }
    for (const runId of [7, 900]) {
      while (f.artifacts[runId].length < 500) f.artifacts[runId].push({ id: 20000 + f.artifacts[runId].length,
        name: 'unrelated-artifact' });
      while (f.runJobs[runId].length < 500) f.runJobs[runId].push({ id: 30000 + f.runJobs[runId].length,
        name: 'unrelated-job' });
    }
    const result = f.guard();
    expect(result.hold).toBe(true);
    const ghCalls = f.exec.mock.calls.filter(([command]) => command === 'gh');
    // Two guard reads (queue state and timeline) precede the shared evidence allowance.
    expect(ghCalls).toHaveLength(68 + 2);
    expect(f.exec.mock.calls.some(([, args]) => args.some(a => a.includes('status=completed&created=')))).toBe(true);
    expect(f.exec.mock.calls.some(([, args]) => args.includes(`repos/${repo}/actions/artifacts/901/zip`))).toBe(true);
    expect(result.reason).toMatch(/operator must inspect|enqueue manually/);
  }));

  it.each([false, true])('staged evidence readers reach the ANSI-log rerun decision with the escape flag and issue each request only once (refused=%s)', refused => exactFixture(f => {
    f.mqChecks = [check(31, 'test-shard (1)', 800, 'failure')];
    Object.assign(f.mqChecks[0], { head_sha: mergeCommit, started_at: iso(removedAt - 120_000) });
    f.logs[31] = `\x1b[31m${shardLog().slice(601)}\x1b[0m`; // An ordinary test failure, eligible for a job rerun.
    const underlying = f.exec.getMockImplementation();
    f.exec.mockImplementation((command, args, opts) => {
      if (args.some(arg => /\/actions\/jobs\/\d+\/logs$/.test(arg)) && !args.includes('--allow-escape-sequences'))
        throw new Error('log contains escape sequences; use --allow-escape-sequences');
      if (refused && args.includes('POST')) throw new Error('ambiguous rerun response');
      return underlying(command, args, opts);
    });
    expect(f.guard().hold).toBe(false);
    // The base requests a rerun and the exact reader revisits the same merge-group checks.
    expect(f.exec.mock.calls.filter(([, args]) => args.includes(`repos/${repo}/actions/artifacts/8001/zip`))).toHaveLength(1);
    expect(f.exec.mock.calls.filter(([, args]) => args.some(a => a.includes(`commits/${mergeCommit}/check-runs`)))).toHaveLength(1);
    expect(f.guard().hold).toBe(false);
    expect(f.exec.mock.calls.filter(([, args]) => args.includes('POST') && args.includes(`repos/${repo}/actions/runs/800/rerun-failed-jobs`))).toHaveLength(1);
    const logReads = f.exec.mock.calls.filter(([, args]) => args.some(arg => /\/actions\/jobs\/\d+\/logs$/.test(arg)));
    expect(logReads).toHaveLength(2); // One read per guard invocation, shared by the staged readers.
    expect(logReads.every(([, args]) => args.includes('--allow-escape-sequences'))).toBe(true);
  }));

  it.each(['merge-gate freeze', 'runner-loss pattern', 'aggregator log fallback'])('only proven merge-gate freeze permits the two-removal retry: %s', route => exactFixture(f => {
    const infraLog = 'fatal: could not fetch abc123 from promisor remote\n';
    if (route === 'merge-gate freeze') {
      f.mqChecks = [check(36, 'merge-gate', 800, 'failure')];
      f.logs[36] = '2026-11-07T23:00:00Z hold  red-main-freeze  main is RED (freeze: fixture)\n';
    } else if (route === 'runner-loss pattern') {
      f.mqChecks = [check(31, 'test-shard (1)', 800, 'failure')];
      f.logs[31] = infraLog;
    } else {
      f.logs[31] = f.logs[32] = f.logs[33] = infraLog;
      delete f.jobs[32].steps;
      delete f.jobs[33].steps;
    }
    f.artifacts = {}; f.reports = {};
    expect(f.guard().hold).toBe(route !== 'merge-gate freeze');
    expect(f.exec.mock.calls.some(([, args]) => args.some(a => /\/logs$/.test(a)))).toBe(true);
    if (route === 'aggregator log fallback') {
      expect(f.exec.mock.calls.some(([, args]) => args.includes(`repos/${repo}/actions/jobs/32/logs`))).toBe(true);
      expect(f.exec.mock.calls.some(([, args]) => args.includes(`repos/${repo}/actions/jobs/33/logs`))).toBe(true);
    }
    if (route === 'merge-gate freeze') expect(f.log.mock.calls[0][0]).toMatch(/infra retry 2\/2/);
  }));

  it('holds when numRuntimeErrorTestSuites is present but unreadable', () => exactFixture(f => {
    f.reports[8001].numRuntimeErrorTestSuites = 'NaN';
    expect(f.guard().hold).toBe(true);
  }));

  it('allows an older same-named head failure when a strictly newer success exists', () => exactFixture(f => {
    f.headChecks.push({ ...check(45, 'test-shard (1)', 7, 'failure'), completed_at: iso(removedAt - 120_000) });
    expectExtraRetry(f);
  }));

  it('allows an old success when it is the newest run for current main HEAD', () => exactFixture(f => {
    f.now += 86_400_000;
    expectExtraRetry(f);
  }));

  it.each(['cancelled', 'startup_failure', 'stale', 'action_required'])('ignores newer main %s runs', conclusion => exactFixture(f => {
    f.mainRuns.push({ ...f.runs[900], id: 901, conclusion, created_at: iso(removedAt + 700_000) });
    expectExtraRetry(f);
  }));

  it('allows reassignment to another main shard within a bounded gh budget', () => exactFixture(f => {
    [f.reports[901], f.reports[902]] = [f.reports[902], f.reports[901]];
    expectExtraRetry(f);
    // Evidence readers share 68 calls; the guard itself reads queue state and timeline separately.
    expect(f.exec.mock.calls.filter(([command]) => command === 'gh').length).toBeLessThanOrEqual(68 + 2);
  }));

  it('holds with the existing cap line after a third failed removal on the same head', () => exactFixture(f => {
    f.events.push({ ...added, createdAt: iso(removedAt + 60_000) }, { ...removed(), createdAt: iso(removedAt + 120_000) });
    expectExactHold(f, /failed_checks \(3 removals on this head\); operator must inspect history and enqueue manually/);
  }));

  it('holds with the existing spent-retries line after a third Added event (already queued twice after failure)', () => exactFixture(f => {
    f.events.push({ ...added, createdAt: iso(removedAt + 60_000) });
    expectExactHold(f, /failed_checks \(the two infrastructure retries were already spent\); operator must inspect history and enqueue manually/);
  }));

  it('an authorized infrastructure retry has null cause and never invokes refresh', () => causePreferences(() => exactFixture(f => {
    f.mqChecks = [check(31, 'test-shard (1)', 800, 'cancelled')];
    f.artifacts = {}; f.reports = {};
    const has = vi.fn(() => true);
    const result = mqSameHeadGuard({ repo,pr:exactPr,head,exec:f.exec,log:f.log,now:f.now,readFreeze:() => null,
      quarantine:{readList:() => ({ok:false,error:'fixture no quarantine'}),now:() => NOW},refresh:{store:{has}} });
    expect(result.hold).toBe(false);
    expect(result.cause).toBeNull();
    expect(Object.keys(result)).toEqual(['hold','line']);
    expect(has).not.toHaveBeenCalled();
    expect(f.log.mock.calls[0][0]).toMatch(/infra retry 2\/2/);
  })));

  it('preserves the two-removal infrastructure retry route without exact-test report evidence', () => exactFixture(f => {
    f.mqChecks = [check(31, 'test-shard (1)', 800, 'cancelled')];
    f.artifacts = {}; f.reports = {};
    expect(f.guard().hold).toBe(false);
    expect(f.log.mock.calls[0][0]).toMatch(/^mq-same-head-retry: #6903 head \w+ — failed_checks infra retry 2\/2/);
  }));
});


describe('first real failure route offer', () => {
  it.each([
    ['failing', [{ name: 'test', status: 'COMPLETED', conclusion: 'FAILURE' }]],
    ['pending', [{ name: 'test', status: 'IN_PROGRESS' }]],
    ['pending alongside success', [{ name: 'test', status: 'COMPLETED', conclusion: 'SUCCESS' },
      { name: 'lint', status: 'QUEUED' }]],
    ['missing', undefined], ['null', null], ['empty', []], ['non-array', {}],
    ['malformed row', [null]], ['unknown conclusion', [{ status: 'COMPLETED', conclusion: 'UNKNOWN' }]],
    ['unreadable', new Error('checks offline')], ['invalid JSON', '{'],
  ])('CLEAN recovery refuses %s rollup evidence before offering a route or mutating', (scenario, rollup) => causePreferences(() => fixture(f => {
    f.list = { ok: false, error: 'real failure, no retry proof' }; f.checks = [];
    const allow = vi.fn(() => true), claim = vi.fn(() => true);
    const store = { has: vi.fn(() => false), claim };
    const base = f.exec;
    const exec = vi.fn((file, args, opts) => {
      if (args.includes('mergeStateStatus,headRefOid,statusCheckRollup')) {
        if (rollup instanceof Error) throw rollup;
        if (scenario === 'invalid JSON') return rollup;
        return JSON.stringify({ headRefOid: head, mergeStateStatus: 'CLEAN', statusCheckRollup: rollup });
      }
      if (args.includes('labels,headRefOid')) return JSON.stringify({ headRefOid: head, labels: [{ name: 'ready-to-merge' }] });
      if (args.includes('PUT')) return '{}';
      return base(file, args, opts);
    });
    const result = mqSameHeadGuard({ repo, pr, head, exec, log: f.log, now: NOW, readFreeze: () => null,
      quarantine: { readList: () => f.list, now: () => NOW }, refresh: { store, allow }, routeFirstFailure: true });
    expect(result).toMatchObject({ hold: true, line: expect.stringMatching(/ — failed_checks$/) });
    expect(result.routeOffered).toBe(false);
    expect(allow).not.toHaveBeenCalled(); expect(claim).not.toHaveBeenCalled();
    expect(exec.mock.calls.some(([, args]) => args.includes('PUT') || args.includes('POST')
      || (args[0] === 'pr' && args[1] === 'comment'))).toBe(false);
  })));

  it.each(['CLEAN', 'UNSTABLE', 'two removals', 're-entry', 'spent retries', 'unknown cause', 'default caller'])(
    'routeFirstFailure skips refresh only for route-shape holds read CLEAN: %s', scenario => causePreferences(() => fixture(f => {
      f.list = { ok: false, error: 'real failure, no retry proof' }; f.checks = [];
      if (scenario === 'two removals') f.events.push({ ...removed(), createdAt: '2026-11-07T22:22:51Z' });
      if (scenario === 're-entry') f.events.push(added);
      if (scenario === 'spent retries') f.events.push(added, { ...removed(), createdAt: '2026-11-07T23:01:00Z' });
      const allow = vi.fn(() => true), claim = vi.fn(() => true);
      const store = { has: vi.fn(() => false), claim };
      const put = vi.fn(); const base = f.exec;
      const exec = vi.fn((file, args, opts) => {
        if (args.includes('mergeStateStatus,headRefOid,statusCheckRollup')) return JSON.stringify({ headRefOid: head,
          mergeStateStatus: scenario === 'UNSTABLE' ? 'UNSTABLE' : 'CLEAN',
          statusCheckRollup: [{ name: 'test', status: 'COMPLETED', conclusion: 'SUCCESS' }] });
        if (args.includes('labels,headRefOid')) return JSON.stringify({ headRefOid: head, labels: [{ name: 'ready-to-merge' }] });
        if (args.includes('--required')) return JSON.stringify([{ name: 'test', bucket: 'pass' }]);
        if (args.includes('PUT')) { put(); return '{}'; }
        if (scenario === 'unknown cause' && args.some(a => a.includes('timelineItems'))) throw Error('timeline unreadable');
        return base(file, args, opts);
      });
      const result = mqSameHeadGuard({ repo, pr, head, exec, log: f.log, now: NOW, readFreeze: () => null,
        quarantine: { readList: () => f.list, now: () => NOW }, refresh: { store, allow }, routeFirstFailure: scenario !== 'default caller' });
      expect(result.hold).toBe(true); expect(result.routeOffered).toBe(scenario === 'CLEAN');
      expect(Object.keys(result)).toEqual(['hold', 'line']);
      if (scenario === 'CLEAN') {
        expect(put).not.toHaveBeenCalled(); expect(allow).not.toHaveBeenCalled(); expect(claim).not.toHaveBeenCalled();
        expect(f.log).toHaveBeenCalledWith(expect.stringContaining('skipped (first real failure offered to the recovery route)'));
      } else if (scenario !== 'unknown cause') {
        expect(put).toHaveBeenCalledTimes(1); expect(allow).toHaveBeenCalledTimes(1); expect(claim).toHaveBeenCalledTimes(1);
      } else { expect(put).not.toHaveBeenCalled(); }
    })));

  // A refresh claim spent at H (e.g. by a pre-upgrade update-branch that failed) gates only the refresh,
  // never the separate recovery route: the route still needs the same live CLEAN + green read.
  it.each([
    ['spent claim', 'CLEAN', { has: () => true }, true],
    ['unreadable ledger', 'CLEAN', { has: () => { throw Error('ledger locked'); } }, true],
    ['no store', 'CLEAN', null, true],
    ['spent claim, UNSTABLE', 'UNSTABLE', { has: () => true }, false],
    ['spent claim, not CLEAN', 'BLOCKED', { has: () => true }, false],
  ])('a %s never blocks the first-failure recovery route (%s)', (scenario, mergeState, ledger, offered) => causePreferences(() => fixture(f => {
    f.list = { ok: false, error: 'real failure, no retry proof' }; f.checks = [];
    const allow = vi.fn(() => true), claim = vi.fn(() => true);
    const store = ledger && { has: vi.fn(ledger.has), claim };
    const put = vi.fn(); const base = f.exec;
    const exec = vi.fn((file, args, opts) => {
      if (args.includes('mergeStateStatus,headRefOid,statusCheckRollup')) return JSON.stringify({ headRefOid: head,
        mergeStateStatus: mergeState, statusCheckRollup: [{ name: 'test', status: 'COMPLETED', conclusion: 'SUCCESS' }] });
      if (args.includes('labels,headRefOid')) return JSON.stringify({ headRefOid: head, labels: [{ name: 'ready-to-merge' }] });
      if (args.includes('--required')) return JSON.stringify([{ name: 'test', bucket: 'pass' }]);
      if (args.includes('PUT')) { put(); return '{}'; }
      return base(file, args, opts);
    });
    const result = mqSameHeadGuard({ repo, pr, head, exec, log: f.log, now: NOW, readFreeze: () => null,
      quarantine: { readList: () => f.list, now: () => NOW }, refresh: { store, allow }, routeFirstFailure: true });
    expect(result.hold).toBe(true); expect(result.routeOffered).toBe(offered);
    // The spent/unreadable claim is never re-spent and no refresh is ever authorized or requested.
    expect(put).not.toHaveBeenCalled(); expect(allow).not.toHaveBeenCalled(); expect(claim).not.toHaveBeenCalled();
    // The route is offered only after the live CLEAN + green read; a refresh path never reads labels on a spent claim.
    expect(exec.mock.calls.some(([, args]) => args.includes('mergeStateStatus,headRefOid,statusCheckRollup'))).toBe(true);
    expect(exec.mock.calls.some(([, args]) => args.includes('labels,headRefOid'))).toBe(false);
  })));

  it('a spent claim still short-circuits a non-route hold before any live refresh read', () => causePreferences(() => fixture(f => {
    f.list = { ok: false, error: 'real failure, no retry proof' }; f.checks = [];
    f.events.push({ ...removed(), createdAt: '2026-11-07T22:22:51Z' });
    const allow = vi.fn(() => true), claim = vi.fn(() => true);
    const store = { has: vi.fn(() => true), claim };
    const base = f.exec;
    const exec = vi.fn((file, args, opts) => base(file, args, opts));
    const result = mqSameHeadGuard({ repo, pr, head, exec, log: f.log, now: NOW, readFreeze: () => null,
      quarantine: { readList: () => f.list, now: () => NOW }, refresh: { store, allow }, routeFirstFailure: true });
    expect(result.hold).toBe(true); expect(result.routeOffered).toBe(false);
    expect(exec.mock.calls.some(([, args]) => args.includes('mergeStateStatus,headRefOid,statusCheckRollup'))).toBe(false);
    expect(store.has).toHaveBeenCalled(); expect(allow).not.toHaveBeenCalled(); expect(claim).not.toHaveBeenCalled();
  })));
});

// The timeout fixtures keep all IO in the injected exec. No real GitHub call is made.
describe('checks_timed_out acceptance guard', () => {
  const timeoutPr = 7526, timeoutEntry = 'c'.repeat(40), failedEntry = 'd'.repeat(40);
  const queueAdd = { ...added, createdAt: '2026-12-02T17:00:00Z' };
  const timeout = (testedHead = head, reason = 'checks_timed_out') => ({ ...removed(), reason,
    createdAt: '2026-12-02T18:08:15Z',
    beforeCommit: { oid: timeoutEntry, parents: { nodes: [{ oid: prior }, { oid: testedHead }] } },
  });
  const run = (conclusion = 'success', extra = {}) => ({ id: 71, event: 'merge_group', head_sha: timeoutEntry,
    head_branch: `gh-readonly-queue/main/pr-${timeoutPr}-${prior}`, status: 'completed', conclusion, ...extra });
  const check = (conclusion = 'success', extra = {}) => ({ id: 81, head_sha: timeoutEntry,
    name: 'external', app: { slug: 'external', id: 99 }, status: 'completed', conclusion, ...extra });
  const suffix = ` (raw reason "checks_timed_out"; removed 2026-12-02 13:08 ET; merge_group commit ${timeoutEntry.slice(0, 12)}: runs 0; check runs 0; statuses 0; batch window runs 0; required checks: green 2/2)`;
  const nonClean = ['failure', 'cancelled', 'timed_out', 'startup_failure', 'action_required', 'stale', undefined, 'in_progress'];
  function timeoutFixture(test) {
    fixture(f => {
      Object.assign(f, { events: [queueAdd, timeout()], queued: false, queueHead: head, previousPage: false,
        runs: { total_count: 0, workflow_runs: [] }, entryChecks: { total_count: 0, check_runs: [] },
        status: { sha: timeoutEntry, state: 'pending', total_count: 0, statuses: [] },
        required: [{ name: 'test', bucket: 'pass' }, { name: 'merge-gate', bucket: 'pass' }],
        window: { total_count: 0, workflow_runs: [] }, compare: { status: 'ahead' }, calls: [],
        live: { headRefOid: head, mergeStateStatus: 'UNSTABLE', statusCheckRollup: [{ name: 'test', status: 'COMPLETED', conclusion: 'SUCCESS' }] },
      });
      const base = f.exec;
      const answer = value => { if (value instanceof Error) throw value; return typeof value === 'string' ? value : JSON.stringify(value); };
      f.exec = vi.fn((command, args, opts) => {
        f.calls.push({ command, args, opts });
        if (command !== 'gh') throw new Error('unexpected non-GitHub IO');
        if (args.some(a => a.includes('isInMergeQueue'))) return answer({ data: { repository: { pullRequest: { isInMergeQueue: f.queued, headRefOid: f.queueHead } } } });
        if (args.some(a => a.includes('timelineItems'))) return f.timelineReply === undefined
          ? answer({ data: { repository: { pullRequest: { timelineItems: { nodes: f.events, pageInfo: { hasPreviousPage: f.previousPage } } } } } }) : answer(f.timelineReply);
        const endpoint = args.find(a => a.startsWith(`repos/${repo}/`)) ?? '';
        if (f.throwAt?.(args, endpoint)) throw new Error('fixture evidence unavailable');
        if (endpoint.includes('actions/runs?event=merge_group&head_sha=')) return answer(f.runs);
        if (endpoint.includes('actions/runs?event=merge_group&created=')) return answer(f.window);
        if (endpoint.includes(`/commits/${timeoutEntry}/check-runs`)) return answer(f.entryChecks);
        if (endpoint.includes(`/commits/${timeoutEntry}/status`)) return answer(f.status);
        if (endpoint.includes('/compare/')) return answer(f.compare);
        if (args.includes('--required')) return answer(f.required);
        if (args.includes('mergeStateStatus,headRefOid,statusCheckRollup')) return answer(f.live);
        if (args.includes('labels,headRefOid')) return answer({ labels: [{ name: 'ready-to-merge' }], headRefOid: head });
        if (endpoint.endsWith('/update-branch') || endpoint.endsWith('/rerun-failed-jobs')) return '{}';
        if (endpoint.includes('/actions/workflows/ci.yml/runs?')) return answer({ total_count: 1, workflow_runs: [{ id: 901,
          event: 'push', head_branch: 'main', head_sha: prior, status: 'completed', conclusion: 'success', created_at: '2026-12-02T18:09:00Z' }] });
        return base(command, args, opts);
      });
      f.guard = (options = {}) => mqSameHeadGuard({ repo, pr: timeoutPr, head, exec: f.exec, log: f.log,
        now: Date.parse('2026-12-02T20:00:00Z'), readFreeze: () => ({ frozen: false, source: 'fixture' }),
        quarantine: { readList: () => f.list, now: () => NOW }, ...options });
      test(f);
    });
  }
  it('timed_out_queue_membership_unreadable_holds', () => {
    for (const queued of [null, undefined]) timeoutFixture(f => {
      f.queued = queued; // isInMergeQueue null, then missing; the head still matches
      const result = f.guard({ allowAlreadyQueued: false });
      expect(result.hold).toBe(true);
      // The real queue reader reports an error for a non-boolean isInMergeQueue, so the guard holds before any enqueue.
      expect(result.line).toContain('unreadable or mismatched live merge-queue state');
      expect(writes(f)).toEqual([]);
      expect(f.calls.some(({ args }) => args.some(a => a.includes('enqueuePullRequest')))).toBe(false);
      // And the decision itself never releases on a non-false queued value (the guard now passes undefined, not false).
      for (const missing of [undefined, null]) {
        const removalEvidence = { byEvent: new Map([[f.events[1], {
          rawReason: '"checks_timed_out"', removedEt: '2026-12-02 13:08 ET',
          runs: { state: 'read', count: 0, byConclusion: {} },
          checks: { state: 'read', checkRuns: {}, statuses: {}, combinedState: 'pending' },
          coverage: { state: 'shown', windowRuns: 0 },
        }]]), queued: missing, required: { state: 'green', passed: 2, total: 2 } };
        const direct = decideMqSameHead({ pr: timeoutPr, head, timeline: { nodes: f.events, hasPreviousPage: false }, removalEvidence });
        expect(direct.hold).toBe(true);
        expect(direct.line).toContain('awaiting the queue outcome');
      }
    });
  });
  function retryJobs(f, commit = timeoutEntry) {
    f.checks = [{ id: 131, name: 'test-shard (5)', status: 'completed', conclusion: 'failure', head_sha: commit,
      app: { slug: 'github-actions', id: 15368 }, details_url: `https://github.com/${repo}/actions/runs/800/job/31`,
      started_at: '2026-12-02T18:00:00Z', completed_at: '2026-12-02T18:01:00Z', output: { title: '', summary: '' } }];
    f.logs = { 31: 'AssertionError: fixture failure\n' };
    f.list = { ok: false, error: 'no quarantine' };
  }
  const reads = f => f.calls.filter(({ args }) => args.includes('--required') || args.some(a =>
    /actions\/runs\?event=merge_group|\/commits\/.*\/(check-runs|status)|\/compare\//.test(a)));
  const writes = f => f.calls.filter(({ args }) => args.some(a => ['POST', 'PUT'].includes(a) || a.includes('rerun-failed-jobs')));
  const expectNoWrite = (f, result) => {
    expect(writes(f)).toEqual([]);
    expect(result.routeOffered).toBe(false);
    expect(result.refreshAfterDecline).toBeUndefined();
  };
  function permissive(f, test) {
    const dir = mkdtempSync(join(tmpdir(), 'timeout-refresh-'));
    const path = join(dir, 'state.json');
    const store = createMqSameHeadRefreshStore({ path });
    const allow = vi.fn(() => true);
    try { test({ refresh: { store, allow }, routeFirstFailure: true }, path, allow); }
    finally { rmSync(dir, { recursive: true, force: true }); }
  }
  it('T1 timed_out_guard_reads_exact_evidence', () => timeoutFixture(f => {
    const previous = process.env.WE_GH_READ_MEMO_DIR;
    process.env.WE_GH_READ_MEMO_DIR = join(tmpdir(), 'timeout-memo');
    try {
      const result = f.guard();
      const expected = [
        ['api', `repos/${repo}/actions/runs?event=merge_group&head_sha=${timeoutEntry}&per_page=100`],
        ['api', `repos/${repo}/commits/${timeoutEntry}/check-runs?filter=all&per_page=100&page=1`],
        ['api', `repos/${repo}/commits/${timeoutEntry}/status?per_page=100`],
        ['api', `repos/${repo}/actions/runs?event=merge_group&created=2026-12-02T17:00:00.000Z..2026-12-02T18:08:15.000Z&per_page=100`],
        ['pr', 'checks', String(timeoutPr), '--repo', repo, '--required', '--json', 'name,bucket'],
      ];
      expect(reads(f).map(c => c.args)).toEqual(expected);
      for (const { opts } of reads(f)) {
        expect(opts.env).toBeDefined(); expect(opts.throttle.env).toBeDefined();
        expect(opts.env).not.toHaveProperty('WE_GH_READ_MEMO_DIR');
        expect(opts.throttle.env).not.toHaveProperty('WE_GH_READ_MEMO_DIR');
      }
      expect(f.calls).toHaveLength(7); // live queue, timeline, five evidence reads
      expect(f.calls.some(({ args }) => args.includes('mergeStateStatus,headRefOid,statusCheckRollup') || args.some(a => /actions\/jobs|\/logs|\/compare\//.test(a)))).toBe(false);
      expectNoWrite(f, result);
      // T2 reader half: pending with no rows is clean even while the PR is UNSTABLE.
      expect(result.hold).toBe(false);
      expect(result.line).toBe(`mq-same-head-retry: #${timeoutPr} head ${head} — checks_timed_out infra retry 1/2${suffix}`);
      for (const state of ['failure', 'error']) {
        f.status.state = state;
        const held = f.guard(); expect(held.hold).toBe(true);
        expect(held.line).toContain(`statuses 0 (combined ${state})`);
      }
    } finally {
      if (previous === undefined) delete process.env.WE_GH_READ_MEMO_DIR;
      else process.env.WE_GH_READ_MEMO_DIR = previous;
    }
  }));

  it('T5 non_clean_run_hold_only', () => {
    for (const conclusion of nonClean) timeoutFixture(f => {
      f.live.mergeStateStatus = 'CLEAN';
      retryJobs(f);
      f.logs[31] = 'The runner has received a shutdown signal.\n';
      f.runs = { total_count: 1, workflow_runs: [run(conclusion, conclusion === 'in_progress' ? { status: 'in_progress', conclusion: null } : conclusion === undefined ? { conclusion: undefined } : {})] };
      const result = f.guard({ routeFirstFailure: true });
      expect(result.hold).toBe(true); expect(result.cause).toBe('unknown'); expectNoWrite(f, result);
      expect(f.calls.some(({ args }) => args.some(a => /actions\/jobs\/|actions\/workflows/.test(a)))).toBe(false);
      expect(result.line).toContain('hold only, not retried');
      expect(result.line).toContain('raw reason "checks_timed_out"');
      expect(result.line.endsWith(' — failed_checks')).toBe(false);
    });
  });

  it('T7a timed_out_older_head_alone_released', () => {
    for (const reason of [undefined, 'manual', 'merged']) timeoutFixture(f => {
      const event = timeout(prior);
      f.events = [queueAdd, event, ...(reason ? [timeout(head, reason)] : [])];
      const removalEvidence = { byEvent: new Map([[event, {
        rawReason: '"checks_timed_out"', removedEt: '2026-12-02 13:08 ET',
        runs: { state: 'read', count: 0, byConclusion: {} },
        checks: { state: 'read', checkRuns: {}, statuses: {}, combinedState: 'pending' },
      }]]), required: { state: 'green', passed: 2, total: 2 }, queued: false };
      const audit = `mq-same-head-retry: #${timeoutPr} head ${head} — checks_timed_out on an older head only; not retried, not counted (1 older-head removals)`;
      const result = decideMqSameHead({ pr: timeoutPr, head, timeline: { nodes: f.events, hasPreviousPage: false }, removalEvidence });
      expect(result.hold).toBe(false); expect(result.line).toContain(audit);
      expect(result.line).toContain('raw reason "checks_timed_out"');
      const guarded = f.guard(); expect(guarded.hold).toBe(false);
      expect(guarded.line).toContain(audit); expect(guarded.line).not.toContain('infra retry');
      expect(f.log.mock.calls.map(([line]) => line)).toEqual([guarded.line]);
    });
  });

  it('T12 ci_failure_bound_hold_carries_evidence', () => timeoutFixture(f => {
    const event = timeout(head, 'ci_failure'); f.events = [queueAdd, event];
    expect(decideMqSameHead({ pr: timeoutPr, head, timeline: { nodes: f.events, hasPreviousPage: false } }).line)
      .toBe(`mq-same-head-failed: #${timeoutPr} head ${head} — ci_failure`);
    const result = f.guard(); expect(result.hold).toBe(true);
    expect(result.line).toContain('— ci_failure (raw reason "ci_failure"; removed 2026-12-02 13:08 ET;');
    expect(result.line).toContain('runs 0; check runs 0; statuses 0; required checks: green 2/2');
  }));

  it('T13 required_not_green_holds', () => {
    for (const required of [[], [{ name: 'test', bucket: 'pass' }, { name: 'merge-gate', bucket: 'pending' }],
      [{ name: 'test', bucket: 'fail' }], [{ name: 'test', bucket: 'cancel' }], new Error('offline'), 'not json']) timeoutFixture(f => {
      f.required = required;
      const result = f.guard(); expect(result.hold).toBe(true);
      const state = required instanceof Error || typeof required === 'string' ? 'unreadable' : 'not green';
      const pending = Array.isArray(required) && required.some(c => c.bucket === 'pending');
      const removalEvidence = { byEvent: new Map([[f.events[1], {
        rawReason: '"checks_timed_out"', removedEt: '2026-12-02 13:08 ET',
        runs: { state: 'read', count: 0, byConclusion: {} },
        checks: { state: 'read', checkRuns: {}, statuses: {}, combinedState: 'pending' },
        coverage: { state: 'shown', windowRuns: 0 },
      }]]), queued: false, required: { state, passed: pending ? 1 : 0, total: Array.isArray(required) ? required.length : 0,
        pending: pending ? ['merge-gate'] : [], failing: Array.isArray(required) ? required.filter(c => ['fail', 'cancel'].includes(c.bucket)).map(c => c.name) : [] } };
      const direct = decideMqSameHead({ pr: timeoutPr, head, timeline: { nodes: f.events, hasPreviousPage: false }, removalEvidence });
      for (const held of [result, direct]) {
        expect(held.hold).toBe(true);
        expect(held.line).toContain(`required checks ${state}`); expect(held.line).toContain(`required checks: ${state}`);
        if (pending) expect(held.line).toContain('checks_timed_out; required checks not green' + suffix.replace('green 2/2)', 'not green 1/2 (pending "merge-gate"))')); // names print JSON-quoted (Change 5)
        if (Array.isArray(required) && required.some(c => c.bucket === 'cancel')) expect(held.line).toContain('failing "test"');
      }
    });
  });

  it('T14 failed_checks_only_history_unchanged', () => {
    for (const quarantined of [true, false]) fixture(f => {
      if (!quarantined) { f.list = { ok: false, error: 'no quarantine' }; f.checks = []; }
      const result = f.guard();
      const calls = f.exec.mock.calls.map(([, args]) => args);
      expect(calls).toEqual([
        ['api', 'graphql', '-f', expect.stringContaining('isInMergeQueue'), '-f', 'owner=fixture', '-f', 'name=drain', '-F', `pr=${pr}`],
        ['api', 'graphql', '-f', expect.stringContaining('timelineItems'), '-f', 'owner=fixture', '-f', 'name=drain', '-F', `number=${pr}`],
        ['api', `repos/${repo}/commits/${mergeCommit}/check-runs?filter=all&per_page=100&page=1`],
        ...(quarantined ? [
          ['api', `repos/${repo}/actions/jobs/31`],
          ['api', '--allow-escape-sequences', `repos/${repo}/actions/jobs/31/logs`],
          ['api', `repos/${repo}/actions/jobs/32`], ['api', '--allow-escape-sequences', `repos/${repo}/actions/jobs/32/logs`],
          ['api', `repos/${repo}/actions/jobs/33`], ['api', '--allow-escape-sequences', `repos/${repo}/actions/jobs/33/logs`],
          ['pr', 'view', String(pr), '--repo', repo, '--json', 'mergeStateStatus,headRefOid'],
        ] : []),
      ]);
      expect(f.log.mock.calls.map(([line]) => line)).toEqual(quarantined
        ? [`mq-same-head-retry: #${pr} head ${head} — failed_checks quarantine retry 1/1 (every failing test quarantined, PR CLEAN); failed check(s): test-shard (5), test, coverage-merge`]
        : [`mq-same-head-failed: #${pr} head ${head} — failed_checks`, `mq-same-head-retry-declined: #${pr} head ${head} — retry evidence unreadable or incomplete`]);
      expect(result.hold).toBe(!quarantined);
    });
  });

  it('T15 cause_and_route_for_timed_out_hold', () => timeoutFixture(f => permissive(f, (options, path) => {
    f.required[1].bucket = 'pending';
    const result = f.guard(options);
    expect(result.hold).toBe(true); expect(result.cause).toBe('unknown'); expectNoWrite(f, result);
    expect(existsSync(path)).toBe(false); expect(result.line).toContain('raw reason "checks_timed_out"');
    expect(result.line).toContain('required checks: not green 1/2');
  })));

  it('T16 admission_recheck_reads_again', () => timeoutFixture(f => {
    const first = f.guard(); const firstReads = reads(f).length;
    f.required[1].bucket = 'pending';
    const second = f.guard({ allowAlreadyQueued: false });
    expect(second.hold).toBe(true); expect(reads(f)).toHaveLength(firstReads * 2);
    expect(firstReads).toBe(5); expect(first.hold).toBe(false);
    expect(second.line).toContain('required checks not green');
  }));

  it('T17 queue_head_mismatch_reads_nothing', () => timeoutFixture(f => {
    f.queueHead = prior;
    const result = f.guard(); expect(result.hold).toBe(true);
    expect(result.line).toContain('unreadable or mismatched live merge-queue state'); expect(reads(f)).toEqual([]);
  }));

  function shapeFaults() {
    const validRun = run(), validCheck = check();
    const pages = (row, key) => [
      { total_count: 101, [key]: [row] }, { [key]: [row] }, { total_count: 2, [key]: [row] },
      { total_count: 2, [key]: [row, row] },
    ];
    return [
      ...pages(validRun, 'workflow_runs').map(runs => ({ runs })),
      ...[{ event: 'push' }, { head_sha: prior }, { head_branch: `gh-readonly-queue/main/pr-42-${prior}` },
        { head_branch: null }, { head_branch: `gh-readonly-queue/main/pr-75260-${prior}` }]
        .map(extra => ({ runs: { total_count: 1, workflow_runs: [run('success', extra)] } })),
      ...pages(validCheck, 'check_runs').map(entryChecks => ({ entryChecks })),
      { entryChecks: { total_count: 1, check_runs: [check('success', { head_sha: prior })] } },
      ...[101, undefined, 1].map(total_count => ({ status: { sha: timeoutEntry, state: 'pending', total_count, statuses: [] } })),
      { status: { sha: prior, state: 'pending', total_count: 0, statuses: [] } },
      { status: { sha: timeoutEntry, state: 'pending', total_count: 0 } },
    ];
  }
  it('T18a run_list_shape_refused_holds', () => {
    for (const fault of shapeFaults()) timeoutFixture(f => {
      Object.assign(f, fault); const result = f.guard(); expect(result.hold).toBe(true); expectNoWrite(f, result);
    });
  });
  it('T18b run_list_shape_refused_text', () => {
    for (const fault of shapeFaults()) timeoutFixture(f => {
      Object.assign(f, fault); expect(f.guard().line).toContain('entry evidence unreadable');
    });
  });

  const throwSteps = [args => args.some(a => a.includes('head_sha=')), args => args.some(a => a.includes('/check-runs')),
    args => args.some(a => a.includes('/status?')), args => args.includes('--required')];
  it('T19a gather_throws_holds', () => {
    for (const step of throwSteps) timeoutFixture(f => permissive(f, (options, path) => {
      f.throwAt = step; let result;
      expect(() => { result = f.guard(options); }).not.toThrow();
      expect(result.hold).toBe(true); expectNoWrite(f, result); expect(existsSync(path)).toBe(false);
    }));
    timeoutFixture(f => {
      const event = f.events[1], copy = structuredClone(event);
      const removalEvidence = { byEvent: new Map([[copy, {
        runs: { state: 'read', count: 0, byConclusion: {} }, checks: { state: 'read', checkRuns: {}, statuses: {}, combinedState: 'pending' },
        coverage: { state: 'shown', windowRuns: 0 },
      }]]), required: { state: 'green', passed: 2, total: 2 }, queued: false };
      expect(decideMqSameHead({ pr: timeoutPr, head, timeline: { nodes: f.events, hasPreviousPage: false }, removalEvidence }).hold).toBe(true);
    });
  });
  it('T19b gather_throws_text', () => {
    for (const step of throwSteps) timeoutFixture(f => { f.throwAt = step; expect(f.guard().line).toContain('unreadable'); });
  });

  it('T20 evidence_text_bounded', () => {
    timeoutFixture(f => {
      const reason = 'x'.repeat(20) + '\n' + 'x'.repeat(479);
      f.events[1].reason = reason;
      const result = f.guard();
      expect(f.log).toHaveBeenCalledTimes(1); expect(result.line).not.toMatch(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/);
      expect(result.line).toContain(JSON.stringify(reason.slice(0, 64))); expect(result.line).not.toContain('x'.repeat(65));
    });
    timeoutFixture(f => {
      f.required = Array.from({ length: 12 }, (_, i) => ({ name: `check${i}`, bucket: 'pending' }));
      const result = f.guard(); expect(result.line).toContain('+7 more');
      for (let i = 0; i < 5; i++) expect(result.line).toContain(`"check${i}"`);
      for (let i = 5; i < 12; i++) expect(result.line).not.toContain(`"check${i}"`);
    });
    timeoutFixture(f => {
      f.required = ['already spent', 'unreadable ; failed_checks', 'mq-same-head x', 'infra retry 1/2', 'checks_timed_out']
        .map(name => ({ name, bucket: 'pending' }));
      const result = f.guard(), required = result.line.split('required checks:')[1];
      expect(required).toBeDefined();
      for (const count of [13, 26, 14, 15, 16]) expect(required).toContain(`"<withheld: ${count} chars>"`);
      expect(required).not.toMatch(/already spent|unreadable|incomplete|failed_checks|mq-same-head|infra retry|checks_timed_out/i);
      expect(result.line.endsWith(' — failed_checks')).toBe(false);
    });
    timeoutFixture(f => {
      f.required = [{ name: 'a' + String.fromCodePoint(0x202E) + 'b' + String.fromCodePoint(0x200B) + 'c', bucket: 'pending' }];
      const result = f.guard(); expect(result.line).toContain('"a\\u202eb\\u200bc"');
      expect(result.line).not.toMatch(/[\u202e\u200b]/u);
    });
  });

  it('T22a read_bound_four_holds', () => timeoutFixture(f => {
    f.events = Array.from({ length: 6 }, () => timeout());
    const result = f.guard(); expect(result.hold).toBe(true);
    expect(f.calls.filter(({ args }) => args.some(a => a.includes('head_sha='))).length).toBeLessThanOrEqual(4);
  }));
  it('T22b read_bound_four_text', () => {
    // Newest-first slots: make either the fifth or sixth event the first one decided.
    for (const count of [5, 6]) for (const unbound of [false, true]) timeoutFixture(f => {
      f.events = Array.from({ length: count }, (_, i) => timeout(head, i === 0 ? 'future_failure' : 'checks_timed_out'));
      if (unbound) for (const event of f.events.slice(2)) event.beforeCommit = null;
      expect(f.guard().line).toContain('not read (bound 4)');
    });
  });

  it('T25 clean_completed_runs_release', () => timeoutFixture(f => {
    f.runs = { total_count: 3, workflow_runs: ['success', 'skipped', 'neutral'].map((c, i) => run(c, { id: 71 + i })) };
    f.entryChecks = { total_count: 2, check_runs: [check('success'), check('neutral', { id: 82 })] };
    f.status = { sha: timeoutEntry, state: 'success', total_count: 1, statuses: [{ id: 91, context: 'external', state: 'success' }] };
      const event = f.events[1];
      const tally = (rows, key) => rows.reduce((out, row) => {
        const value = key === 'state' ? row.state : row.status === 'completed' ? row.conclusion ?? 'other' : 'in_progress';
        out[value] = (out[value] ?? 0) + 1; return out;
      }, {});
      const removalEvidence = { byEvent: new Map([[event, {
        rawReason: JSON.stringify(event.reason), removedEt: '2026-12-02 13:08 ET',
        runs: { state: 'read', count: f.runs.workflow_runs.length, byConclusion: tally(f.runs.workflow_runs, 'conclusion') },
        checks: { state: 'read', checkRuns: tally(f.entryChecks.check_runs, 'conclusion'), statuses: tally(f.status.statuses, 'state'), combinedState: f.status.state },
        coverage: { state: 'shown', windowRuns: 0 },
      }]]), required: { state: 'green', passed: 2, total: 2 }, queued: false };
      const direct = decideMqSameHead({ pr: timeoutPr, head, timeline: { nodes: f.events, hasPreviousPage: false }, removalEvidence });
    for (const result of [direct, f.guard()]) {
      expect(result.hold).toBe(false); expect(result.line).toContain('infra retry 1/2');
      expect(result.line).toContain('runs 3 [success 1, skipped 1, neutral 1]');
    }
  }));

  it('T27 no_rerun_post_for_timed_out', () => timeoutFixture(f => {
    retryJobs(f);
    f.runs = { total_count: 1, workflow_runs: [run('failure')] };
    const result = f.guard(); expect(result.hold).toBe(true); expect(writes(f)).toEqual([]);
  }));
  it('T28 no_refresh_put_for_timed_out', () => {
    for (const nonCleanEntry of [false, true]) timeoutFixture(f => permissive(f, (options, path) => {
      if (nonCleanEntry) { retryJobs(f); f.runs = { total_count: 1, workflow_runs: [run('failure')] }; }
      else f.required[1].bucket = 'pending';
      const result = f.guard(options); expect(result.hold).toBe(true); expectNoWrite(f, result); expect(existsSync(path)).toBe(false);
    }));
  });
  it('T29 no_route_for_timed_out', () => {
    for (const nonCleanEntry of [false, true]) timeoutFixture(f => permissive(f, (options) => {
      if (nonCleanEntry) { retryJobs(f); f.events = [timeout()]; f.runs = { total_count: 1, workflow_runs: [run('failure')] }; }
      else f.required[1].bucket = 'pending';
      const result = f.guard(options); expect(result.hold).toBe(true); expect(result.cause).toBe('unknown'); expectNoWrite(f, result);
    }));
  });

  it('T31 entry_check_runs_or_status_not_clean', () => {
    for (const mode of ['in_progress', 'failure', 'pending', 'status-failure', 'error', 'clean-run-pending-check']) timeoutFixture(f => {
      let detail;
      if (['in_progress', 'failure', 'clean-run-pending-check'].includes(mode)) {
        const progress = mode !== 'failure';
        f.entryChecks = { total_count: 1, check_runs: [check(progress ? null : 'failure', { status: progress ? 'in_progress' : 'completed' })] };
        detail = `check runs 1 [${progress ? 'in_progress' : 'failure'} 1]`;
        if (mode === 'clean-run-pending-check') f.runs = { total_count: 1, workflow_runs: [run('success')] };
      } else {
        const state = mode === 'status-failure' ? 'failure' : mode;
        f.status.statuses = [{ id: 91, context: 'external', state }]; f.status.total_count = 1;
        detail = `statuses 1 [${state} 1]`;
      }
        const event = f.events[1];
      const tally = (rows, key) => rows.reduce((out, row) => {
        const value = key === 'state' ? row.state : row.status === 'completed' ? row.conclusion ?? 'other' : 'in_progress';
        out[value] = (out[value] ?? 0) + 1; return out;
      }, {});
      const removalEvidence = { byEvent: new Map([[event, {
        rawReason: JSON.stringify(event.reason), removedEt: '2026-12-02 13:08 ET',
        runs: { state: 'read', count: f.runs.workflow_runs.length, byConclusion: tally(f.runs.workflow_runs, 'conclusion') },
        checks: { state: 'read', checkRuns: tally(f.entryChecks.check_runs, 'conclusion'), statuses: tally(f.status.statuses, 'state'), combinedState: f.status.state },
        coverage: { state: 'shown', windowRuns: 0 },
      }]]), required: { state: 'green', passed: 2, total: 2 }, queued: false };
      const direct = decideMqSameHead({ pr: timeoutPr, head, timeline: { nodes: f.events, hasPreviousPage: false }, removalEvidence });
    for (const result of [direct, f.guard()]) {
        expect(result.hold).toBe(true); expect(result.line).toContain('hold only, not retried');
        expect(result.line).toContain(detail); expect(result.line).not.toContain('external');
      }
    });
  });

  it('T32 mixed_history_no_evidence_read_no_post', () => {
    const setup = (f, mode) => {
      const failed = { ...removed(), createdAt: '2026-12-02T18:08:15Z', beforeCommit: { oid: failedEntry, parents: { nodes: [{ oid: prior }, { oid: head }] } } };
      f.events = mode === 'control' ? [failed] : [queueAdd, timeout(mode === 'prior' ? prior : head), failed];
      f.live.mergeStateStatus = 'CLEAN'; f.list = { ok: false, error: 'no quarantine' };
      if (mode === 'non-clean') f.runs = { total_count: 1, workflow_runs: [run('failure')] };
      retryJobs(f, failedEntry);
    };
    timeoutFixture(f => {
      setup(f, 'control'); f.guard();
      expect(f.calls.filter(({ args }) => args.includes('POST') && args.some(a => a.endsWith('/rerun-failed-jobs'))).length).toBeGreaterThan(0);
    });
    for (const mode of ['clean', 'non-clean', 'prior']) timeoutFixture(f => {
      setup(f, mode); const result = f.guard({ routeFirstFailure: true });
      expect(result.hold).toBe(true); expectNoWrite(f, result);
      expect(f.calls.some(({ args }) => args.some(a => a.includes(`/commits/${failedEntry}/check-runs`) || a.includes('/actions/jobs/')))).toBe(false);
      expect(result.reason).toContain('retry evidence not read: the history has a checks_timed_out removal (hold only)');
      expect(f.log.mock.calls.map(([line]) => line).join('\n')).toContain('retry evidence not read: the history has a checks_timed_out removal (hold only)');
    });
  });

  it('T33 timeline_unreadable_holds_no_throw', () => {
    for (const reply of [{ errors: [{ message: 'x' }] }, 'not json', new Error('offline'), 'null-node']) timeoutFixture(f => permissive(f, (options, path) => {
      if (reply === 'null-node') f.events.unshift(null); else f.timelineReply = reply;
      let result; expect(() => { result = f.guard(options); }).not.toThrow();
      expect(result.hold).toBe(true); expect(result.line).toContain(reply === 'null-node' ? 'unreadable merge-queue event' : 'unreadable merge-queue timeline');
      expect(reads(f)).toEqual([]); expectNoWrite(f, result); expect(existsSync(path)).toBe(false);
    }));
    const removalEvidence = { byEvent: new Map([[timeout(), { runs: { state: 'read', count: 0 } }]]), required: { state: 'green' } };
    let result; expect(() => { result = decideMqSameHead({ pr: timeoutPr, head, timeline: { error: 'unreadable merge-queue timeline' }, removalEvidence }); }).not.toThrow();
    expect(result.hold).toBe(true); expect(result.line).toContain('unreadable merge-queue timeline');
  });

  it('T34 conclusion_enum_only', () => timeoutFixture(f => {
    f.runs = { total_count: 1, workflow_runs: [run('failed_checks')] };
    f.entryChecks = { total_count: 1, check_runs: [check('unreadable')] };
    f.status.statuses = [{ id: 91, context: 'external', state: 'already_spent' }]; f.status.total_count = 1;
    const result = f.guard(); expect(result.hold).toBe(true);
    for (const part of ['runs 1 [other 1]', 'check runs 1 [other 1]', 'statuses 1 [other 1]']) expect(result.line).toContain(part);
    const counts = result.line.slice(result.line.indexOf(': runs '), result.line.indexOf('; required checks:'));
    expect(counts).not.toMatch(/failed_checks|unreadable|already spent|already_spent/);
  }));

  it('T35 truncated_history_no_gather', () => timeoutFixture(f => {
    f.previousPage = true;
    const result = f.guard(); expect(result.hold).toBe(true); expect(result.line).toContain('incomplete timeline at 100-event cap');
    expect(reads(f)).toEqual([]);
  }));

  it('T36 serialized_second_decision_holds', async () => {
    for (const visibility of ['timeline', 'queue', 'both']) {
      let finish;
      timeoutFixture(f => { finish = (async () => {
        let lock = Promise.resolve(), adds = 0;
        const withLock = fn => { const next = lock.then(fn); lock = next.catch(() => {}); return next; };
        const admission = () => withLock(() => {
          const result = f.guard({ allowAlreadyQueued: false });
          if (!result.hold) {
            adds++;
            if (visibility !== 'queue') f.events.push({ ...queueAdd, createdAt: '2026-12-02T18:10:00Z' });
            if (visibility !== 'timeline') f.queued = true;
          }
          return result;
        });
        const decisions = await Promise.all([admission(), admission()]);
        expect(decisions.filter(d => !d.hold)).toHaveLength(1); expect(adds).toBe(1);
        expect(decisions[0].line).toContain('checks_timed_out infra retry 1/2');
        expect(decisions[1].hold).toBe(true); expect(decisions[1].line).toContain('already re-enqueued after the timed-out removal');
      })(); });
      await finish;
    }
  });

  const batchArms = ['covering', 'window-throw', 'window-malformed', 'window-oversize', 'no-add', 'bad-time', 'reversed',
    'compare-throw', 'compare-malformed', 'compare-unknown', 'four-runs'];
  function batch(f, mode) {
    f.window = { total_count: 1, workflow_runs: [run('failure', { head_sha: failedEntry, head_branch: `gh-readonly-queue/main/pr-42-${prior}` })] };
    if (mode === 'window-throw') f.window = new Error('offline');
    if (mode === 'window-malformed') f.window = 'not json';
    if (mode === 'window-oversize') f.window.total_count = 101;
    if (mode === 'no-add') f.events.shift();
    if (mode === 'bad-time' || mode === 'reversed') f.events[0] = { ...queueAdd, createdAt: mode === 'bad-time' ? 'not time' : '2026-12-03T17:00:00Z' };
    if (mode === 'compare-throw') f.compare = new Error('offline');
    if (mode === 'compare-malformed') f.compare = 'not json';
    if (mode === 'compare-unknown') f.compare = { status: 'unknown' };
    if (mode === 'four-runs') {
      f.window = { total_count: 4, workflow_runs: Array.from({ length: 4 }, (_, i) => run('failure', { id: 71 + i, head_sha: failedEntry })) };
      f.compare = { status: 'diverged' };
    }
  }
  it('T37a failed_batch_zero_entry_results_holds', () => {
    for (const mode of batchArms) timeoutFixture(f => {
      batch(f, mode); const enqueue = vi.fn(); const result = f.guard();
      if (!result.hold) enqueue();
      expect(result.hold).toBe(true); expect(writes(f)).toEqual([]); expect(enqueue).not.toHaveBeenCalled();
    });
  });
  it('T37b unrelated_window_failure_releases', () => {
    for (const status of ['diverged', 'behind']) timeoutFixture(f => {
      batch(f, 'covering'); f.compare = { status };
      const result = f.guard(); expect(result.hold).toBe(false); expect(result.line).toContain('infra retry 1/2');
      expect(result.line).toContain('batch window runs 1 [failure 1]');
    });
  });
  it('T37c failed_batch_coverage_text', () => {
    for (const mode of batchArms) timeoutFixture(f => {
      batch(f, mode); expect(f.guard().line).toContain(mode === 'covering' ? 'non-clean covering merge_group batch run' : 'entry-to-batch coverage not shown');
    });
  });
});
