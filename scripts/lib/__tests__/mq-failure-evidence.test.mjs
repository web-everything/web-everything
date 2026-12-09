import { describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import yaml from 'js-yaml';
import { collectMqFailureEvidence, classifyMqFailureEvidence } from '../mq-failure-evidence.mjs';
import { drainMqFailureRecovery } from '../drain-mq-failure-recovery.mjs';
import { createDrainMqFailureRecoveryIo } from '../drain-mq-failure-recovery-io.mjs';
import { classifyMqFailureIntake, admitMqFailureRoute } from '../../conveyor/mq-failure-intake.mjs';

// Load the current producer as raw fixture data through Vitest: 1.6's related walker strips
// static ?raw queries and would parse YAML as JavaScript. Runtime fs reads stay in the temp repo.
const { default: workflowSource } = await vi.importActual('../../../.github/workflows/ci.yml?raw');

const removal = { repo: 'acme/web', pr: 42, head: 'a'.repeat(40) };
const baseHead = 'c'.repeat(40), mergeHead = 'd'.repeat(40);
const run = { id: 701, event: 'merge_group', head_branch: `gh-readonly-queue/main/pr-42-${baseHead}`, head_sha: mergeHead, conclusion: 'failure' };
const failed = { id: 901, name: 'unit (node 22)', conclusion: 'failure', run_attempt: 1 };
const log = '\u001b[31m FAIL  scripts/lib/__tests__/widget.test.mjs > widget > preserves state\u001b[0m\nAssertionError: expected 2 to be 3\n';

// IO pages explicitly carry completeness; no fixture invokes gh or reads live state.
function fixture() {
  return {
    listRuns: vi.fn(async () => ({ runs: [run], complete: true, nextPage: null })),
    isAncestor: vi.fn(async ({ descendant }) => descendant === mergeHead),
    listJobs: vi.fn(async () => ({ jobs: [failed], complete: true, nextPage: null })),
    readJobLog: vi.fn(async () => ({ text: log, complete: true })),
  };
}
const collect = (io, limits) => collectMqFailureEvidence({ removal, io, limits });

describe('current CI aggregate messages through hasOnlyUpstreamFailure', () => {
  it.each([
    ['coverage-merge', 'Require successful shards', false],
    ['coverage-merge', 'Require successful shards', true],
    ['test', 'Gate on shard results', false],
    ['test', 'Gate on shard results', true],
  ])('accepts the current %s / %s workflow text (hosted=%s)', async (job, stepName, hosted) => {
    const root = mkdtempSync(join(tmpdir(), 'mq-workflow-'));
    try {
      const workflows = join(root, '.github', 'workflows');
      mkdirSync(workflows, { recursive: true });
      const path = join(workflows, 'ci.yml');
      writeFileSync(path, workflowSource);
      const workflow = yaml.safeLoad(readFileSync(path, 'utf8'));
      const step = workflow.jobs[job].steps.find(step => step.name === stepName);
      expect(step, `${job}: ${stepName}`).toBeDefined();
      const echo = step.run.match(/^\s*(echo "::error::(Unit shards[^"\n]+)")$/m);
      expect(echo, `${job}: shard failure echo`).not.toBeNull();
      const lines = [echo[1], 'exit 1', `##[error]${echo[2]}`,
        '##[error]Process completed with exit code 1.'];
      if (hosted) lines.unshift('##[group]Run dependency gate');
      const io = fixture();
      io.listJobs.mockResolvedValue({ jobs: [failed, { id: 902, name: job, conclusion: 'failure', run_attempt: 1 }], complete: true, nextPage: null });
      io.readJobLog.mockImplementation(async ({ jobId }) => ({ text: jobId === failed.id ? log : lines.join('\n'), complete: true }));
      expect((await collect(io)).complete, `${job}: current upstream-only transcript`).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('mq failure evidence', () => {
  it('binds merge_group branch to PR/head, strips ANSI, and extracts job, test and assertion names', async () => {
    const io = fixture();
    io.listRuns.mockResolvedValue({ runs: [
      { ...run, id: 1, event: 'pull_request' },
      { ...run, id: 2, head_branch: `gh-readonly-queue/main/pr-43-${baseHead}` },
      { ...run, id: 3, head_branch: `gh-readonly-queue/main/pr-42-${baseHead}`, head_sha: 'e'.repeat(40) }, run,
    ], complete: true, nextPage: null });
    const evidence = await collect(io);
    expect(evidence).toEqual({ failedJobs: [failed.name], testFiles: ['scripts/lib/__tests__/widget.test.mjs'],
      assertions: ['FAIL  scripts/lib/__tests__/widget.test.mjs > widget > preserves state', 'AssertionError: expected 2 to be 3'], complete: true });
    expect(io.listRuns).toHaveBeenCalledWith(expect.objectContaining({ repo: removal.repo }));
    expect(io.listJobs).toHaveBeenCalledTimes(1);
    expect(io.listJobs).toHaveBeenCalledWith(expect.objectContaining({ repo: removal.repo, runId: 701, page: 1 }));
    expect(io.readJobLog).toHaveBeenCalledTimes(1);
    expect(io.readJobLog).toHaveBeenCalledWith(expect.objectContaining({ repo: removal.repo, jobId: 901 }));
    expect(JSON.stringify(evidence)).not.toContain('\u001b');
    expect(classifyMqFailureEvidence(evidence)).toBe('real');
  });

  it('paginates jobs and reads every failed job but never a successful job log', async () => {
    const io = fixture();
    io.listJobs.mockImplementation(async ({ page }) => page === 1
      ? { jobs: [{ id: 900, name: 'lint', conclusion: 'success', run_attempt: 1 }, failed], complete: true, nextPage: 2 }
      : { jobs: [{ id: 902, name: 'browser', conclusion: 'failure', run_attempt: 1 }], complete: true, nextPage: null });
    io.readJobLog.mockImplementation(async ({ jobId }) => ({ text: jobId === 901 ? log
      : 'FAIL tests/navigation.spec.ts > menu\nAssertionError: missing menu', complete: true }));
    expect(await collect(io)).toMatchObject({ failedJobs: [failed.name, 'browser'],
      testFiles: ['scripts/lib/__tests__/widget.test.mjs', 'tests/navigation.spec.ts'], complete: true });
    expect(io.listJobs.mock.calls.map(([args]) => args.page)).toEqual([1, 2]);
    expect(io.readJobLog.mock.calls.map(([args]) => args.jobId)).toEqual([901, 902]);
  });

  it('paginates runs before concluding no bound run exists', async () => {
    const io = fixture();
    io.listRuns.mockImplementation(async ({ page }) => ({ runs: page === 1 ? [] : [run], complete: true, nextPage: page === 1 ? 2 : null }));
    expect((await collect(io)).complete).toBe(true);
    expect(io.listRuns.mock.calls.map(([args]) => args.page)).toEqual([1, 2]);
  });

  it.each(['expired', 'unparseable', 'truncated', 'one-unreadable-job'])('misparsed/incomplete evidence fails closed: %s', async mode => {
    const io = fixture();
    if (mode === 'expired') io.readJobLog.mockRejectedValue(new Error('410 logs expired'));
    if (mode === 'unparseable') io.readJobLog.mockResolvedValue({ text: 'process exited 1', complete: true });
    if (mode === 'truncated') io.readJobLog.mockResolvedValue({ text: log, complete: false });
    if (mode === 'one-unreadable-job') {
      io.listJobs.mockResolvedValue({ jobs: [failed, { ...failed, id: 902, name: 'browser' }], complete: true, nextPage: null });
      io.readJobLog.mockImplementation(async ({ jobId }) => { if (jobId === 902) throw new Error('410'); return { text: log, complete: true }; });
    }
    const evidence = await collect(io);
    expect(evidence.complete).toBe(false);
    expect(classifyMqFailureEvidence(evidence)).toBe('unknown');
  });

  it.each(['no-run', 'history-error', 'incomplete-runs', 'incomplete-jobs'])('refuses unknown binding/history: %s', async mode => {
    const io = fixture();
    if (mode === 'no-run') io.listRuns.mockResolvedValue({ runs: [], complete: true, nextPage: null });
    if (mode === 'history-error') io.listRuns.mockRejectedValue(new Error('unreadable'));
    if (mode === 'incomplete-runs') io.listRuns.mockResolvedValue({ runs: [run], complete: false, nextPage: null });
    if (mode === 'incomplete-jobs') io.listJobs.mockResolvedValue({ jobs: [failed], complete: false, nextPage: null });
    expect((await collect(io)).complete).toBe(false);
  });

  it('classifies explicit runner loss as infra, while real assertions veto infra wording', async () => {
    const io = fixture();
    io.readJobLog.mockResolvedValue({ text: 'The runner has lost communication with the server.', complete: true });
    expect(classifyMqFailureEvidence(await collect(io))).toBe('infra');
    io.readJobLog.mockResolvedValue({ text: `The runner has lost communication with the server.\n${log}`, complete: true });
    expect(classifyMqFailureEvidence(await collect(io))).toBe('real');
  });

  it('bounds pagination and log size; oversized input stays incomplete for fix/operator inspection', async () => {
    const io = fixture();
    io.listJobs.mockImplementation(async ({ page }) => ({ jobs: [failed], complete: true, nextPage: page + 1 }));
    expect((await collect(io, { maxPages: 2, maxLogBytes: 1024 })).complete).toBe(false);
    expect(io.listJobs.mock.calls.length).toBeLessThanOrEqual(2);
    const oversized = fixture();
    oversized.readJobLog.mockResolvedValue({ text: log + 'x'.repeat(1025), complete: true });
    expect((await collect(oversized, { maxPages: 2, maxLogBytes: 1024 })).complete).toBe(false);
  });
});


describe('mq failure per-marker path attribution', () => {
  it('normalises every absolute failure path before declaring evidence complete', async () => {
    const io = fixture();
    io.readJobLog.mockResolvedValue({ text: [
      'FAIL tests/outside.test.mjs > outside', 'AssertionError: expected true',
      'FAIL /workspace/tests/inside.test.mjs > inside', 'AssertionError: expected false',
    ].join('\n'), complete: true });
    expect(await collect(io)).toMatchObject({
      testFiles: ['tests/outside.test.mjs', 'tests/inside.test.mjs'], complete: true,
    });
  });

  it.each(['FAIL unidentified test', 'failure: unidentified test', '\nAssertionError: unidentified test',
    'FAIL /unknown-root/tests/inside.test.mjs > inside',
    'AssertionError: /unknown-root/tests/inside.test.mjs > inside',
    'FAIL tests/other.test.mjs /unknown-root/tests/inside.test.mjs > inside'])('unattributed failure marker prevents completeness: %s', marker => {
    const io = fixture();
    io.readJobLog.mockResolvedValue({ text: `FAIL tests/outside.test.mjs > outside\nAssertionError: expected true\n${marker}`, complete: true });
    return expect(collect(io)).resolves.toMatchObject({
      testFiles: marker.includes('tests/other.test.mjs') ? ['tests/outside.test.mjs', 'tests/other.test.mjs'] : ['tests/outside.test.mjs'],
      complete: false,
    });
  });
});


describe('mq proven failure versus path completeness', () => {
  it('proven real failure with incomplete paths remains real while refresh stays blocked', async () => {
    const io = fixture();
    io.readJobLog.mockResolvedValue({ text: `${log}\nFAIL unidentified failing test\nAssertionError: expected false`, complete: true });
    const evidence = await collect(io);
    expect(evidence).toMatchObject({ complete: false, failureProven: true, failedJobs: [failed.name],
      testFiles: ['scripts/lib/__tests__/widget.test.mjs'] });
    expect(evidence.assertions).toContain('AssertionError: expected false');
    expect(classifyMqFailureEvidence(evidence)).toBe('real');
  });
});


describe('mq merge-group ancestry binding', () => {
  it('accepts the real PR 6499 branch base SHA only after proving PR-head ancestry', async () => {
    const liveRemoval = { repo: 'web-everything/web-everything', pr: 6499, head: 'b61098f219912effa23af28b37bcd63fc0270796' };
    const io = fixture();
    io.listRuns.mockResolvedValue({ runs: [{ ...run, id: 42419082611,
      head_branch: 'gh-readonly-queue/main/pr-6499-2f277907d10c6025a2c5514a87f1d416cbcc3912' }], complete: true, nextPage: null });
    expect(await collectMqFailureEvidence({ removal: liveRemoval, io })).toMatchObject({ complete: true, failedJobs: [failed.name] });
    expect(io.isAncestor).toHaveBeenCalledWith({ repo: liveRemoval.repo, ancestor: liveRemoval.head, descendant: mergeHead });
    expect(io.listJobs).toHaveBeenCalledWith(expect.objectContaining({ runId: 42419082611 }));
  });

  it.each(['non-ancestor', 'throws', 'missing reader', 'unknown proof', 'missing merge SHA', 'malformed branch'])(
    'unverified merge-group ancestry yields empty evidence: %s', async mode => {
      const io = fixture();
      if (mode === 'non-ancestor') io.isAncestor.mockResolvedValue(false);
      if (mode === 'throws') io.isAncestor.mockRejectedValue(new Error('compare unavailable'));
      if (mode === 'missing reader') delete io.isAncestor;
      if (mode === 'unknown proof') io.isAncestor.mockResolvedValue(undefined);
      if (mode === 'missing merge SHA') io.listRuns.mockResolvedValue({ runs: [{ ...run, head_sha: undefined }], complete: true, nextPage: null });
      if (mode === 'malformed branch') io.listRuns.mockResolvedValue({ runs: [{ ...run, head_branch: run.head_branch + '\n' }], complete: true, nextPage: null });
      expect(await collect(io)).toEqual({ failedJobs: [], testFiles: [], assertions: [], complete: false });
      expect(io.listJobs).not.toHaveBeenCalled();
      expect(io.readJobLog).not.toHaveBeenCalled();
    });
});


// ANSI-normalized excerpt copied from PR 6499's test-shard (5) log. Keep this inline and hermetic.
const log6499 = [
  '2026-11-07T22:09:13.9991847Z stderr | scripts/lib/__tests__/daemon-rebuild-overlay-main-sync.test.mjs > overlay main sync > refuses a passing empty describe suite before publication',
  '2026-11-07T22:09:13.9994023Z overlay-main-sync failed ref=lane/fix step=tests: tests: ambiguous test inventory: TAP leaves differ from typed-test counts; empty suites may be present',
  '2026-11-07T22:09:13.9994810Z ',
  '2026-11-07T22:09:38.2817277Z stderr | scripts/lib/__tests__/daemon-rebuild-overlay-main-sync.test.mjs > overlay main sync > tests failure preserves structured incomplete report evidence ahead of the output tail',
  '2026-11-07T22:09:38.2824492Z overlay-main-sync failed ref=lane/fix step=tests: tests: command failed or incomplete; operator review required: overlay.test.mjs > suite > structured case | ooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooterfooter',
  '2026-11-07T22:09:38.2829412Z ',
  '2026-11-07T22:09:38.2830984Z stderr | scripts/lib/__tests__/daemon-rebuild-overlay-main-sync.test.mjs > overlay main sync > tests failure includes stdout diagnostics when stderr is empty and no names are known',
  '2026-11-07T22:09:38.2832320Z overlay-main-sync failed ref=lane/fix step=tests: tests: command failed or incomplete; operator review required: AssertionError: stdout-only diagnostic',
  '2026-11-07T22:09:38.2832805Z ',
  '2026-11-07T22:10:28.2097150Z ❯ scripts/lib/__tests__/delivery-policy.test.mjs > policy journal > serializes two child-process appends with stale lock into intact JSON lines',
  '2026-11-07T22:17:16.4166900Z FAIL  scripts/lib/__tests__/delivery-policy.test.mjs > policy journal > serializes two child-process appends with stale lock into intact JSON lines',
  '2026-11-07T22:17:16.4180960Z AssertionError: expected +0 to be 1 // Object.is equality',
].join('\n');

describe('mq captured-output filtering', () => {
  it('PR 6499 real log excerpt extracts only delivery-policy with complete paths', async () => {
    const io = fixture();
    io.listJobs.mockResolvedValue({ jobs: [{ ...failed, name: 'test-shard (5)' }], complete: true, nextPage: null });
    io.readJobLog.mockResolvedValue({ text: log6499, complete: true });
    const evidence = await collect(io);
    expect(evidence).toMatchObject({ testFiles: ['scripts/lib/__tests__/delivery-policy.test.mjs'],
      failedJobs: ['test-shard (5)'], complete: true });
    expect(evidence.assertions).toContain('AssertionError: expected +0 to be 1 // Object.is equality');
    expect(evidence.assertions.some(line => /stdout-only|overlay|stderr/.test(line))).toBe(false);
    expect(evidence.assertions.some(line => line.startsWith('❯ scripts/lib/__tests__/delivery-policy.test.mjs'))).toBe(true);
  });

  it.each(['stdout', 'stderr'])('a real FAIL after the blank ending a timestamped %s block is still counted', async stream => {
    const io = fixture();
    io.readJobLog.mockResolvedValue({ text: [
      `2026-11-07T22:09:38.2817277Z \u001b[90m${stream}\u001b[2m | scripts/x.test.mjs > logs a fake failure\u001b[0m`,
      '2026-11-07T22:09:38.2824492Z FAIL scripts/phantom.test.mjs > fake',
      '2026-11-07T22:09:38.2824500Z AssertionError: captured diagnostic',
      '2026-11-07T22:09:38.2829412Z ',
      '2026-11-07T22:17:16.4166900Z FAIL tests/real.test.mjs > actual failure',
      '2026-11-07T22:17:16.4180960Z AssertionError: actual failure',
    ].join('\n'), complete: true });
    const evidence = await collect(io);
    expect(evidence).toMatchObject({ testFiles: ['tests/real.test.mjs'], complete: true });
    expect(evidence.assertions.some(line => /phantom|captured|scripts\/x/.test(line))).toBe(false);
  });

  it('captured output alone cannot prove any real failure', async () => {
    const io = fixture();
    io.readJobLog.mockResolvedValue({ text: 'stderr | scripts/x.test.mjs > diagnostic\nFAIL scripts/phantom.test.mjs > fake\nAssertionError: fake', complete: true });
    const evidence = await collect(io);
    expect(evidence).toMatchObject({ testFiles: [], assertions: [], complete: false });
    expect(classifyMqFailureEvidence(evidence)).toBe('unknown');
  });
});


describe('mq derived failed jobs', () => {
  const shard = { id: 901, name: 'test-shard (5)', conclusion: 'failure', run_attempt: 1 };
  const aggregates = [
    { id: 902, name: 'coverage-merge', conclusion: 'failure', run_attempt: 1 },
    { id: 903, name: 'test', conclusion: 'failure', run_attempt: 1 },
  ];
  const shardLog = 'FAIL scripts/lib/__tests__/delivery-policy.test.mjs > policy journal > serializes two child-process appends with stale lock into intact JSON lines\nAssertionError: expected +0 to be 1';
  const aggregateShellLog = [
    '2026-11-07T22:17:17.0000000Z ##[group]Run if [ "failure" != "success" ]; then',
    '2026-11-07T22:17:17.0000001Z if [ "failure" != "success" ]; then',
    '2026-11-07T22:17:17.0000002Z ##[endgroup]',
  ].join('\n');
  function jobsFixture(jobs) {
    const io = fixture();
    io.listJobs.mockResolvedValue({ jobs, complete: true, nextPage: null });
    io.readJobLog.mockImplementation(async ({ jobId }) => ({ text: jobId === shard.id ? shardLog
      : 'Some required jobs were not successful.', complete: true }));
    return io;
  }

  it.each(['plain', 'workflow prefix and matrix suffix', 'aggregates first', 'real aggregate shell lines', 'unattributed aggregate status markers'])(
    'PR 6499 shard plus derived jobs stays complete and classifies refresh: %s', async shape => {
      const derived = shape === 'workflow prefix and matrix suffix'
        ? aggregates.map(job => ({ ...job, name: `CI / ${job.name} (node 22)` })) : aggregates;
      const jobs = shape === 'aggregates first' ? [...derived, shard] : [shard, ...derived];
      const io = jobsFixture(jobs);
      if (shape === 'real aggregate shell lines' || shape === 'unattributed aggregate status markers') {
        io.readJobLog.mockImplementation(async ({ jobId }) => ({ text: jobId === shard.id ? shardLog
          : aggregateShellLog + '\nSome required jobs were not successful.'
            + (shape === 'unattributed aggregate status markers' ? '\nfailure: upstream shard failed' : ''), complete: true }));
      }
      const evidence = await collect(io);
      expect(evidence).toMatchObject({ complete: true, failedJobs: jobs.map(job => job.name),
        testFiles: ['scripts/lib/__tests__/delivery-policy.test.mjs'] });
      expect(evidence.assertions).toContain('AssertionError: expected +0 to be 1');
      expect(io.readJobLog).toHaveBeenCalledTimes(3);
      expect(classifyMqFailureEvidence(evidence)).toBe('real');
      expect(classifyMqFailureIntake({ ...removal, route: { ...removal, ...evidence, version: 1, stale: false },
        changedFiles: { ...removal, files: ['src/unrelated.mjs'], complete: true } })).toBe('refresh');
    });

  it.each(['lint', 'build', 'unknown job', 'coverage-merge-extra', 'CI / lint (node 22)'])(
    'an unrelated unparsed failed job stays incomplete even alongside a proven shard: %s', async name => {
      const evidence = await collect(jobsFixture([shard, ...aggregates, { id: 904, name, conclusion: 'failure', run_attempt: 1 }]));
      expect(evidence.complete).toBe(false);
      expect(classifyMqFailureEvidence(evidence)).toBe('unknown');
    });

  it.each([{ names: ['coverage-merge'] }, { names: ['test'] }, { names: ['coverage-merge', 'test'] }])(
    'aggregate-only failed jobs cannot certify evidence: $names', async ({ names }) => {
      const evidence = await collect(jobsFixture(names.map((name, index) => ({ id: 902 + index, name, conclusion: 'failure', run_attempt: 1 }))));
      expect(evidence).toMatchObject({ complete: false, testFiles: [], assertions: [] });
      expect(classifyMqFailureEvidence(evidence)).toBe('unknown');
    });

  it('an aggregate cannot borrow assertion evidence from another run', async () => {
    const io = jobsFixture([]);
    io.listRuns.mockResolvedValue({ runs: [run, { ...run, id: 702 }], complete: true, nextPage: null });
    io.listJobs.mockImplementation(async ({ runId }) => ({ jobs: runId === run.id ? [shard] : aggregates, complete: true, nextPage: null }));
    const evidence = await collect(io);
    expect(evidence.complete).toBe(false);
    expect(classifyMqFailureEvidence(evidence)).toBe('unknown');
  });

  it.each(['unreadable', 'truncated'])('a derived job still requires a readable complete log: %s', async mode => {
    const io = jobsFixture([shard, aggregates[0]]);
    io.readJobLog.mockImplementation(async ({ jobId }) => {
      if (jobId === 901) return { text: shardLog, complete: true };
      if (mode === 'unreadable') throw new Error('log unavailable');
      return { text: '', complete: false };
    });
    const evidence = await collect(io);
    expect(evidence.complete).toBe(false);
    expect(classifyMqFailureEvidence(evidence)).toBe('unknown');
  });

  it.each(['coverage-merge', 'test'])('aggregate %s with real assertions is parsed and attributed as a normal job', async name => {
    const io = jobsFixture([shard, { id: 902, name, conclusion: 'failure', run_attempt: 1 }]);
    io.readJobLog.mockImplementation(async ({ jobId }) => ({ text: jobId === shard.id ? shardLog
      : aggregateShellLog + '\nFAIL tests/aggregate.test.mjs > reports assertion\nAssertionError: expected true', complete: true }));
    const evidence = await collect(io);
    expect(evidence).toMatchObject({ complete: true, failedJobs: [shard.name, name],
      testFiles: ['scripts/lib/__tests__/delivery-policy.test.mjs', 'tests/aggregate.test.mjs'] });
    expect(evidence.assertions).toContain('FAIL tests/aggregate.test.mjs > reports assertion');
    expect(evidence.assertions).toContain('AssertionError: expected true');
  });

  it('an aggregate with unattributed real assertions cannot use the exemption', async () => {
    const io = jobsFixture([shard, aggregates[0]]);
    io.readJobLog.mockImplementation(async ({ jobId }) => ({ text: jobId === shard.id ? shardLog
      : aggregateShellLog + '\nFAIL unidentified test\nAssertionError: expected true', complete: true }));
    expect(await collect(io)).toMatchObject({ complete: false, failureProven: true,
      testFiles: ['scripts/lib/__tests__/delivery-policy.test.mjs'],
      assertions: expect.arrayContaining(['FAIL unidentified test', 'AssertionError: expected true']) });
  });

  it('unknown lint with only the aggregate shell noise remains incomplete', async () => {
    const io = jobsFixture([shard, ...aggregates, { id: 904, name: 'lint', conclusion: 'failure', run_attempt: 1 }]);
    io.readJobLog.mockImplementation(async ({ jobId }) => ({ text: jobId === shard.id ? shardLog
      : jobId === 904 ? aggregateShellLog : 'Some required jobs were not successful.', complete: true }));
    const evidence = await collect(io);
    expect(evidence.failedJobs).toContain('lint');
    expect(evidence.complete).toBe(false);
    expect(classifyMqFailureEvidence(evidence)).toBe('unknown');
  });

  it('aggregate-only shell noise cannot certify complete evidence', async () => {
    const io = jobsFixture(aggregates);
    io.readJobLog.mockResolvedValue({ text: aggregateShellLog, complete: true });
    const evidence = await collect(io);
    expect(evidence).toMatchObject({ complete: false, testFiles: [], assertions: [] });
    expect(classifyMqFailureEvidence(evidence)).toBe('unknown');
  });

  it.each(['coverage-merge', 'test'])(
    'independent aggregate error prevents refresh: %s', async name => {
      const io = jobsFixture([shard, { id: 902, name, conclusion: 'failure', run_attempt: 1 }]);
      io.readJobLog.mockImplementation(async ({ jobId }) => ({ text: jobId === shard.id ? shardLog
        : 'Error: ENOENT: missing coverage artifact', complete: true }));
      const evidence = await collect(io);
      expect(evidence.complete).toBe(false);
      expect(classifyMqFailureIntake({ ...removal, route: { ...removal, ...evidence, version: 1, stale: false },
        changedFiles: { ...removal, files: ['src/unrelated.mjs'], complete: true } })).toBe('fix');
    });

  it.each(['', aggregateShellLog, 'Some required jobs were not successful.\nError: ENOENT: missing coverage artifact',
    'Some required jobs were not successful.\nartifact merge unexpectedly terminated'])(
    'aggregate exemption refuses missing or contradictory upstream-only proof: %j', async text => {
      const io = jobsFixture([shard, aggregates[0]]);
      io.readJobLog.mockImplementation(async ({ jobId }) => ({ text: jobId === shard.id ? shardLog : text, complete: true }));
      const evidence = await collect(io);
      expect(evidence.complete).toBe(false);
      expect(classifyMqFailureIntake({ ...removal, route: { ...removal, ...evidence, version: 1, stale: false },
        changedFiles: { ...removal, files: ['src/unrelated.mjs'], complete: true } })).toBe('fix');
    });

  it('an aggregate cannot borrow infrastructure wording as a parsed test assertion', async () => {
    const io = jobsFixture([shard, aggregates[0]]);
    io.readJobLog.mockResolvedValue({ text: '', complete: true });
    io.readJobLog.mockResolvedValueOnce({ text: 'The runner has lost communication with the server.', complete: true });
    const evidence = await collect(io);
    expect(evidence.complete).toBe(false);
    expect(classifyMqFailureEvidence(evidence)).toBe('unknown');
  });
});

// #6499 regression (R772): real lines from the merge-group run's test-shard (5), coverage-merge and test logs.
describe('mq failure evidence: real #6499 log shapes', () => {
  const shardLog = [
    'list=$(node scripts/ci/shard-assign.mjs --suite=unit --group=covered --shard=5/9) || { echo "::error::shard-assign failed; refusing to run an unfiltered suite"; exit 1; }',
    ' ❯ scripts/lib/__tests__/delivery-policy.test.mjs  (187 tests | 1 failed) 34228ms'.trim(),
    '❯ scripts/lib/__tests__/delivery-policy.test.mjs > policy journal > serializes two child-process appends with stale lock into intact JSON lines',
    'probation-build-run #4291 [codex]: escalated-needs-human — already-done landing failed: landOne: cited commit is on main',
    '⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯',
    'FAIL  scripts/lib/__tests__/delivery-policy.test.mjs > policy journal > serializes two child-process appends with stale lock into intact JSON lines',
    'AssertionError: expected +0 to be 1 // Object.is equality',
    '❯ scripts/lib/__tests__/delivery-policy.test.mjs:1203:75',
    'Test Files  1 failed | 160 passed (161)',
    'Tests  1 failed | 7581 passed (7582)',
  ].join('\n');
  const ghAggregate = (annotation) => ['##[group]Run if [ "failure" != "success" ]; then', 'if [ "failure" != "success" ]; then',
    `  echo "::error::${annotation}"`, '  exit 1', 'fi', '##[endgroup]', `##[error]${annotation}`,
    '##[error]Process completed with exit code 1.'].join('\n');
  const jobs = [{ id: 901, name: 'test-shard (5)', conclusion: 'failure', run_attempt: 1 },
    { id: 902, name: 'coverage-merge', conclusion: 'failure', run_attempt: 1 }, { id: 903, name: 'test', conclusion: 'failure', run_attempt: 1 }];
  const io = (logs) => ({ ...fixture(), listJobs: vi.fn(async () => ({ jobs, complete: true, nextPage: null })),
    readJobLog: vi.fn(async ({ jobId }) => ({ text: logs[jobId], complete: true })) });

  it('ordinary lines containing failed/Failed are not unattributed failure markers', async () => {
    const evidence = await collect(io({ 901: shardLog, 902: ghAggregate('Unit shards did not succeed; refusing incomplete coverage.'),
      903: ghAggregate('Unit shards did not succeed.') }));
    expect(evidence).toMatchObject({ complete: true, failedJobs: ['test-shard (5)', 'coverage-merge', 'test'],
      testFiles: ['scripts/lib/__tests__/delivery-policy.test.mjs'] });
  });
  // Break found by the red-team gate: the `test` aggregate also fails on the integration job, and ci.yml words that
  // "Integration did not succeed." The integration job's own assertion must survive and admit recovery.
  const integrationLog = ['FAIL scripts/lib/__tests__/git-merge.integration.test.mjs > merge', 'AssertionError: expected 1 to be 2'].join('\n');
  it.each(['Integration did not succeed.', 'Standards did not succeed.', 'Host paths did not succeed.'])(
    'a test aggregate failing with the CI gate wording %j is a recognized upstream outcome', async annotation => {
      const evidence = await collect({ ...fixture(),
        listJobs: vi.fn(async () => ({ complete: true, nextPage: null, jobs: [
          { id: 911, name: 'integration', conclusion: 'failure', run_attempt: 1 }, { id: 903, name: 'test', conclusion: 'failure', run_attempt: 1 }] })),
        readJobLog: vi.fn(async ({ jobId }) => ({ complete: true, text: jobId === 911 ? integrationLog : ghAggregate(annotation) })) });
      expect(evidence).toMatchObject({ complete: true, failedJobs: ['integration', 'test'],
        testFiles: ['scripts/lib/__tests__/git-merge.integration.test.mjs'] });
      expect(classifyMqFailureEvidence(evidence)).toBe('real');
    });
  it('an integration-gate aggregate with no sibling assertion stays unknown', async () => {
    const evidence = await collect({ ...fixture(),
      listJobs: vi.fn(async () => ({ complete: true, nextPage: null, jobs: [{ id: 903, name: 'test', conclusion: 'failure', run_attempt: 1 }] })),
      readJobLog: vi.fn(async () => ({ complete: true, text: ghAggregate('Integration did not succeed.') })) });
    expect(evidence.complete).toBe(false);
    expect(classifyMqFailureEvidence(evidence)).toBe('unknown');
  });
  it('a hosted aggregate log with an extra unrelated ##[error] stays incomplete', async () => {
    const evidence = await collect(io({ 901: shardLog,
      902: `${ghAggregate('Unit shards did not succeed; refusing incomplete coverage.')}\n##[error]ENOENT: coverage artifact missing`,
      903: ghAggregate('Unit shards did not succeed.') }));
    expect(evidence.complete).toBe(false);
  });
  it.each(['Error: ENOENT: missing artifact', 'runner: FAIL unidentified test', 'failure: independent artifact failure'])(
    'a hosted aggregate log carrying independent failure text %j never authorizes refresh', async extra => {
      const evidence = await collect(io({ 901: shardLog,
        902: `${ghAggregate('Unit shards did not succeed; refusing incomplete coverage.')}\n${extra}`,
        903: ghAggregate('Unit shards did not succeed.') }));
      expect(evidence.complete).toBe(false);
    });
  it.each(['TypeError: Cannot read properties of undefined', 'artifact merge: Error: ENOENT: missing artifact'])(
    'hosted aggregate log with embedded error text %j never authorizes refresh', async extra => {
      const evidence = await collect(io({ 901: shardLog,
        902: `${ghAggregate('Unit shards did not succeed; refusing incomplete coverage.')}\n${extra}`,
        903: ghAggregate('Unit shards did not succeed.') }));
      expect(evidence.complete).toBe(false);
    });
  it('an uppercase FAILED failure line in a changed file is still collected', async () => {
    const evidence = await collect(io({ 901: `${shardLog}\nFAILED tests/inside.test.mjs > breaks`,
      902: ghAggregate('Unit shards did not succeed; refusing incomplete coverage.'), 903: ghAggregate('Unit shards did not succeed.') }));
    expect(evidence.testFiles).toContain('tests/inside.test.mjs');
  });
  it('an unterminated captured-output block cannot hide a later real FAIL', async () => {
    const text = `FAIL  scripts/lib/__tests__/delivery-policy.test.mjs > a\nAssertionError: x\nstderr | scripts/a.test.mjs > passing\nnoise without blank line\nFAIL  tests/inside.test.mjs > breaks\nAssertionError: y\nTest Files  1 failed | 1 passed (2)`;
    const evidence = await collect(io({ 901: text, 902: ghAggregate('Unit shards did not succeed; refusing incomplete coverage.'),
      903: ghAggregate('Unit shards did not succeed.') }));
    expect(evidence.complete).toBe(false);
  });
  it('hosted aggregate with an independent diagnostic (artifact merge unexpectedly terminated) never authorizes refresh', async () => {
    const evidence = await collect(io({ 901: shardLog,
      902: `${ghAggregate('Unit shards did not succeed; refusing incomplete coverage.')}\nartifact merge unexpectedly terminated`,
      903: ghAggregate('Unit shards did not succeed.') }));
    expect(evidence.complete).toBe(false);
  });
  it('a captured block that swallows a FAIL before a later blank is caught by the runner summary totals', async () => {
    const text = ['FAIL  scripts/lib/__tests__/delivery-policy.test.mjs > a', 'AssertionError: x',
      'stderr | scripts/a.test.mjs > passing', 'FAIL  tests/inside.test.mjs > breaks', 'AssertionError: y', '',
      'Test Files  2 failed | 1 passed (3)', 'Tests  2 failed | 5 passed (7)'].join('\n');
    const evidence = await collect(io({ 901: text, 902: ghAggregate('Unit shards did not succeed; refusing incomplete coverage.'),
      903: ghAggregate('Unit shards did not succeed.') }));
    expect(evidence.complete).toBe(false);
  });
  it('an embedded labelled lowercase failure line is collected so a changed file blocks refresh', async () => {
    const evidence = await collect(io({ 901: `${shardLog}\nrunner: failure tests/inside.test.mjs > breaks`,
      902: ghAggregate('Unit shards did not succeed; refusing incomplete coverage.'), 903: ghAggregate('Unit shards did not succeed.') }));
    expect(evidence.testFiles).toContain('tests/inside.test.mjs');
  });
  it('vitest unhandled errors (stackless rejection) keep evidence incomplete so refresh is never chosen', async () => {
    const evidence = await collect(io({ 901: `${shardLog}\nUnhandled Rejection\nErrors  1 error`,
      902: ghAggregate('Unit shards did not succeed; refusing incomplete coverage.'), 903: ghAggregate('Unit shards did not succeed.') }));
    expect(evidence.complete).toBe(false);
  });
});

// Real-shape vitest failure output (ANSI-stripped): blank separators, the "- Expected / + Received" diff body, an echoed
// source frame, "❯" stack/progress rows and the runner's own summary. Paths are repo-relative.
const vitestGolden = [
  ' ❯ scripts/lib/__tests__/widget.test.mjs  (4 tests | 1 failed) 31ms',
  '   × widget > preserves state 4ms',
  '',
  '⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯',
  '',
  ' FAIL  scripts/lib/__tests__/widget.test.mjs > widget > preserves state',
  '',
  'AssertionError: expected 2 to be 3 // Object.is equality',
  '',
  '- Expected',
  '+ Received',
  '',
  '- 3',
  '+ 2',
  '',
  ' ❯ scripts/lib/__tests__/widget.test.mjs:12:19',
  '     10|   it(\'preserves state\', () => {',
  '     11|     const state = build();',
  '     12|     expect(state.n).toBe(3); // FAIL when n drifts',
  '       |                     ^',
  '     13|   });',
  ' ❯ node_modules/vitest/dist/chunks/runner.js:123:9',
  '',
  '⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯',
  '',
  ' Test Files  1 failed | 3 passed (4)',
  '      Tests  1 failed | 10 passed (11)',
].join('\n');

describe('mq failure evidence: real vitest output shapes', () => {
  const one = text => { const f = fixture(); f.readJobLog.mockResolvedValue({ text, complete: true }); return collect(f); };
  it('a single outside-diff vitest failure with summary, diff body, code frame and stack rows is complete', async () => {
    expect(await one(vitestGolden)).toMatchObject({ testFiles: ['scripts/lib/__tests__/widget.test.mjs'], complete: true });
  });
  it('a Playwright-shaped failure is never refresh-eligible: paths unattributed, but the failure is proven for the normal fixer', async () => {
    // Policy pin: Playwright prints its spec path on a "N) [project] › path" row that carries no failure marker, so
    // attribution stays unproven (complete=false) and the PR goes to the ordinary fixer, never a mechanical refresh.
    const text = ['Running 3 tests using 1 worker', '', '  1) [chromium] › tests/e2e/login.spec.ts:12:5 › login › shows error ───', '',
      '    Error: expect(received).toBe(expected) // Object.is equality', '', '    Expected: "a"', '    Received: "b"', '',
      '        at /workspace/tests/e2e/login.spec.ts:12:13', '', '  1 failed', '  2 passed (4s)'].join('\n');
    const evidence = await one(text);
    expect(evidence).toMatchObject({ complete: false, failureProven: true });
    expect(classifyMqFailureEvidence(evidence)).toBe('real');
  });
  it('blank lines and the diff body between FAIL and its assertion detail do not break attribution', async () => {
    const text = ' FAIL  tests/x.test.mjs > a > b\n\nAssertionError: expected 2 to be 3\n\n- Expected\n+ Received\n\nExpected: 3\nReceived: 2\n';
    expect(await one(text)).toMatchObject({ testFiles: ['tests/x.test.mjs'], complete: true });
  });
  it('an unknown line between FAIL and its detail still ends attribution (no inherited path)', async () => {
    const text = ' FAIL  tests/x.test.mjs > a > b\nsome unrelated runner chatter\nAssertionError: expected 2 to be 3\n';
    expect((await one(text)).complete).toBe(false);
  });
  it.each([' ❯ Proxy.<anonymous> tests/x.test.mjs:5:3', ' ❯ Module.helper tests/x.test.mjs:5:3',
    ' ❯ new Widget tests/x.test.mjs:5:3', ' ❯ node_modules/vitest/dist/runner.js:1:2'])(
    'a named stack-frame row keeps a single outside-diff failure complete: %s', async frame => {
      const text = ` FAIL  tests/x.test.mjs > t\nAssertionError: expected 1 to be 2\n\n${frame}\n\n Test Files  1 failed (1)\n      Tests  1 failed (1)\n`;
      expect(await one(text)).toMatchObject({ testFiles: ['tests/x.test.mjs'], complete: true });
    });
  it('an echoed source frame quoting FAIL is not a failure marker', async () => {
    const text = ' FAIL  tests/x.test.mjs > a\nAssertionError: x\n  3| expect(status).toBe("FAIL");\n   |                    ^\n';
    expect(await one(text)).toMatchObject({ testFiles: ['tests/x.test.mjs'], complete: true });
  });
  // The lone "my" + "widget.test.mjs" split is the whole-token rule: no summary totals are present to rescue it.
  it.each([
    ['space', ' FAIL  tests/my widget.test.mjs > example'],
    ['tab', ' FAIL  tests/my\twidget.test.mjs > example'],
    ['no-break space', ' FAIL  tests/my\u00a0widget.test.mjs > example'],
    ['double-quoted', ' FAIL  "tests/my widget.test.mjs" > example'],
    ['single-quoted', " FAIL  'tests/my widget.test.mjs' > example"],
    ['Windows directory', ' FAIL  C:\\my dir\\widget.test.mjs > example'],
    ['progress row', ' ❯ tests/my widget.test.mjs  (1 test | 1 failed) 5ms\n FAIL  tests/x.test.mjs > ok'],
    // Whitespace AFTER a "(" / "[" / " > " cut must still be seen; no vitest summary is present to rescue these.
    ['space after a parenthesis', ' FAIL  dir (x) z/a.test.mjs > t1'],
    ['space after a bracket', ' FAIL  dir [x] a.test.mjs > t1'],
    ['glued parenthesis', ' FAIL  foo(a.test.mjs > t'],
    ['named frame with a spaced path', ' FAIL  tests/x.test.mjs > ok\n ❯ Proxy.<anonymous> tests/my widget.test.mjs:5:3'],
  ])('space-containing failure paths cannot authorize an outside-diff refresh: %s', async (_name, heading) => {
    const evidence = await one(`${heading}\nAssertionError: expected 2 to be 3\n`);
    expect(evidence.complete).toBe(false);
    const decision = classifyMqFailureIntake({ ...removal, route: { ...removal, ...evidence, stale: false },
      changedFiles: { ...removal, complete: true, files: ['tests/my widget.test.mjs'] } });
    expect(decision).toBe('fix');
  });

  // Every accepted failure-marker form crossed with a whitespace-containing path: none may authorize a refresh.
  const spaced = 'tests/my widget.test.mjs';
  it.each([
    ['FAIL', ` FAIL  ${spaced} > breaks`], ['FAILED', ` FAILED  ${spaced} > breaks`],
    ['labelled lowercase failure', `runner: failure ${spaced} > breaks`], ['bare lowercase failure', `failure ${spaced} > breaks`],
    ['labelled failure, no suite cut', `runner: failure ${spaced}`], ['progress row', ` ❯ ${spaced}  (1 test | 1 failed) 5ms`],
    ['AssertionError text', `AssertionError: expected failure in ${spaced}`], ['Error: expect text', `Error: expect(x) failed in ${spaced}`],
    ['Expected detail', `Expected: ${spaced}`], ['Received detail', `Received: ${spaced}`],
  ])('space-containing path after a %s marker, following a valid outside-diff failure, selects fix', async (_name, line) => {
    const evidence = await one(` FAIL  tests/other.test.mjs > a\nAssertionError: expected 1 to be 2\n${line}\n`);
    expect(evidence.complete).toBe(false);
    const decision = classifyMqFailureIntake({ ...removal, route: { ...removal, ...evidence, stale: false },
      changedFiles: { ...removal, complete: true, files: [spaced] } });
    expect(decision).toBe('fix');
  });
  // Spaced paths whose FIRST component has the space, so no "/" precedes the tail: found by the second review.
  it.each([
    ['assertion text, bare filename', 'AssertionError: boom at my widget.test.mjs:3:4'],
    ['assertion text, nested tail', 'AssertionError: boom at my widget/a.test.mjs:1:1'],
    ['Error: expect text', 'Error: expect(received) at my widget/b.test.mjs:1:1'],
    ['labelled failure, two spaces after the label', 'runner:  failure my widget.test.mjs > t'],
    ['Expected detail', 'Expected: my widget.test.mjs'],
  ])('bare-word spaced path after a marker (%s) is ambiguous and selects fix', async (_name, line) => {
    const evidence = await one(` FAIL  tests/other.test.mjs > a\nAssertionError: expected 1 to be 2\n${line}\n`);
    expect(evidence.complete).toBe(false);
    const decision = classifyMqFailureIntake({ ...removal, route: { ...removal, ...evidence, stale: false },
      changedFiles: { ...removal, complete: true, files: [spaced, 'my widget.test.mjs', 'my widget/a.test.mjs', 'my widget/b.test.mjs'] } });
    expect(decision).toBe('fix');
  });
  it.each([
    ['at', 'AssertionError: boom at tests/a.test.mjs:3:4'],
    ['in', 'AssertionError: boom in tests/a.test.mjs'],
    ['a named frame', 'AssertionError: boom\n ❯ Proxy.<anonymous> tests/a.test.mjs:5:3'],
  ])('a connective or named-frame word before a path (%s) keeps the evidence complete', async (_name, line) => {
    expect((await one(` FAIL  tests/a.test.mjs > t\n${line}\n`)).complete).toBe(true);
  });
  it('a list of complete test paths after a marker is not mistaken for a spaced path', async () => {
    const evidence = await one(' FAIL  tests/a.test.mjs > t\nAssertionError: see tests/a.test.mjs tests/b.test.mjs\n');
    expect(evidence).toMatchObject({ complete: true });
  });
});

describe('mq failure evidence: pathological log lines are bounded', () => {
  const one = text => { const f = fixture(); f.readJobLog.mockResolvedValue({ text, complete: true }); return collect(f); };
  // The old trailing-bracket regex took ~2s on 80KB of " [" and quadrupled per doubling.
  it.each([
    ['FAIL with repeated " ["', ` FAIL  ${' ['.repeat(120 * 1024)}`],
    ['progress row with repeated " ["', ` ❯ ${' ['.repeat(120 * 1024)}`],
    ['FAIL with a long whitespace run', ` FAIL  tests/a.test.mjs${' '.repeat(250 * 1024)}x`],
    ['labelled failure with repeated " ["', `runner: failure ${' ['.repeat(120 * 1024)}`],
  ])('%s is parsed in bounded time and keeps path evidence incomplete', async (_name, line) => {
    const started = performance.now();
    const evidence = await one(`${line}\nAssertionError: x\n`);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(evidence.complete).toBe(false);
  });
  // The preceding-word scan once used an unanchored regex: 120 such lines (245KB) blocked the dispatcher for ~9s.
  it.each([
    ['a parenthesis-glued run', ` FAIL x${'(a.test.js)'.repeat(185)}`],
    ['a long non-space word before a path', ` FAIL ${'x'.repeat(1900)} tests/a.test.mjs`],
  ])('path scan over many marker lines (%s) is linear', async (_name, line) => {
    const started = performance.now();
    await one(`${Array.from({ length: 120 }, () => line).join('\n')}\nAssertionError: x\n`);
    expect(performance.now() - started).toBeLessThan(1500);
  });
  it('a long line inside a passing test\'s captured stdout does not cost the refresh route', async () => {
    const text = ` FAIL  tests/a.test.mjs > t\nAssertionError: x\n\nstdout | tests/b.test.mjs > passes\n${'x'.repeat(5000)}\n\n Test Files  1 failed | 1 passed (2)\n      Tests  1 failed | 1 passed (2)\n`;
    expect((await one(text)).complete).toBe(true);
  });
  it('a long runner line outside a captured block keeps path evidence incomplete', async () => {
    expect((await one(` FAIL  tests/a.test.mjs > t\nAssertionError: ${'x'.repeat(3000)}\n`)).complete).toBe(false);
  });
  it('a normal trailing "[ file ]" suffix is still cut (the linear strip keeps the old behaviour)', async () => {
    expect(await one(' FAIL  tests/a.test.mjs [ tests/a.test.mjs ]\nAssertionError: x\n')).toMatchObject({ complete: true });
  });
});


// All-attempt acceptance fixtures retain the existing run/job/log builders above.
describe('mq cancelled rerun acceptance', () => {
  function attempts(conclusion = 'cancelled') {
    const io = fixture();
    const failures = Array.from({ length: 7 }, (_, i) => ({ ...failed, id: 901 + i,
      name: i === 6 ? 'daemon-soak' : `soak-shard (${i + 1})`, run_attempt: 1 }));
    const jobs = [...failures,
      ...Array.from({ length: 25 }, (_, i) => ({ id: 1000 + i, name: `passing ${i}`, conclusion: 'success', run_attempt: 1 })),
      { id: 1100, name: 'skipped', conclusion: 'skipped', run_attempt: 1 },
      ...failures.map((job, i) => ({ ...job, id: 1200 + i, conclusion: 'cancelled', run_attempt: 2 }))];
    io.listRuns.mockResolvedValue({ runs: [{ ...run, conclusion }], complete: true, nextPage: null });
    io.listJobs.mockResolvedValue({ jobs, complete: true, nextPage: null });
    io.readJobLog.mockImplementation(async ({ jobId }) => ({
      text: `FAIL tests/attempt-${jobId}.test.mjs > attempt one\nAssertionError: expected ${jobId} to pass`, complete: true }));
    return { io, failures, jobs };
  }
  function empty(evidence) {
    expect(evidence).toEqual({ failedJobs: [], testFiles: [], assertions: [], complete: false });
    expect(classifyMqFailureEvidence(evidence)).toBe('unknown');
  }
  async function unpublished(evidence) {
    const claim = vi.fn(), postComment = vi.fn(), addLabel = vi.fn();
    expect(await drainMqFailureRecovery({ removal, dryRun: false,
      hold: { reason: 'mq-same-head-failed', historyComplete: true, mergeState: 'CLEAN', retriesExhausted: false },
      ledger: { claim }, io: { collectEvidence: async () => evidence,
        readLabels: async () => ({ complete: true, labels: [] }), postComment, addLabel } })).toMatchObject({ action: 'skip' });
    expect(claim).not.toHaveBeenCalled();
    expect(postComment).not.toHaveBeenCalled(); expect(addLabel).not.toHaveBeenCalled();
  }

  it('positive_cancelled_latest_attempt1_failed', async () => {
    const { io, failures, jobs } = attempts();
    expect(jobs).toHaveLength(40);
    const evidence = await collect(io);
    expect(evidence).toEqual({ complete: true, failedJobs: failures.map(job => job.name),
      testFiles: failures.map(job => `tests/attempt-${job.id}.test.mjs`),
      assertions: failures.flatMap(job => [`FAIL tests/attempt-${job.id}.test.mjs > attempt one`,
        `AssertionError: expected ${job.id} to pass`]) });
    expect(io.readJobLog.mock.calls.map(([args]) => args.jobId)).toEqual(failures.map(job => job.id));
    expect(classifyMqFailureEvidence(evidence)).toBe('real');
  });
  it('cancelled_no_failed_job_in_any_attempt', async () => {
    const { io, jobs } = attempts();
    io.listJobs.mockResolvedValue({ jobs: jobs.filter(job => job.conclusion !== 'failure'), complete: true, nextPage: null });
    empty(await collect(io)); expect(io.readJobLog).not.toHaveBeenCalled();
  });
  it('success_latest_not_read', async () => {
    const { io } = attempts('success');
    empty(await collect(io)); expect(io.listJobs).not.toHaveBeenCalled(); expect(io.readJobLog).not.toHaveBeenCalled();
  });
  it.each(['false', 'unreadable'])('ancestry_fails (%s)', async mode => {
    const { io } = attempts();
    if (mode === 'false') io.isAncestor.mockResolvedValue(false);
    else io.isAncestor.mockRejectedValue(new Error('compare unreadable'));
    empty(await collect(io)); expect(io.listJobs).not.toHaveBeenCalled(); expect(io.readJobLog).not.toHaveBeenCalled();
  });
  it('failure_latest_no_failed_job', async () => {
    const { io } = attempts('failure');
    io.listJobs.mockResolvedValue({ jobs: [{ ...failed, conclusion: 'success' }], complete: true, nextPage: null });
    empty(await collect(io)); expect(io.readJobLog).not.toHaveBeenCalled();
  });
  it('filter_latest_only_data', async () => {
    const { io, jobs } = attempts();
    io.listJobs.mockResolvedValue({ jobs: jobs.filter(job => job.run_attempt === 2), complete: true, nextPage: null });
    empty(await collect(io)); expect(io.readJobLog).not.toHaveBeenCalled();
  });
  it('failure_latest_single_attempt_unchanged', async () => {
    const io = fixture(), evidence = await collect(io);
    expect(evidence).toEqual({ complete: true, failedJobs: [failed.name],
      testFiles: ['scripts/lib/__tests__/widget.test.mjs'], assertions: [
        'FAIL  scripts/lib/__tests__/widget.test.mjs > widget > preserves state', 'AssertionError: expected 2 to be 3'] });
    expect(classifyMqFailureEvidence(evidence)).toBe('real');
  });
  it('per_job_latest_attempt_no_attempt2_row', async () => {
    const { io } = attempts();
    // Reverse attempt order: shard A has no attempt-2 row and must still count.
    io.listJobs.mockResolvedValue({ jobs: [{ ...failed, id: 902, name: 'shard B', run_attempt: 2 },
      { ...failed, name: 'shard\u0001 A', run_attempt: 1 }], complete: true, nextPage: null });
    const evidence = await collect(io);
    expect(evidence).toMatchObject({ complete: true, failedJobs: ['shard B', 'shard A'],
      testFiles: ['tests/attempt-902.test.mjs', 'tests/attempt-901.test.mjs'],
      assertions: ['FAIL tests/attempt-902.test.mjs > attempt one', 'AssertionError: expected 902 to pass',
        'FAIL tests/attempt-901.test.mjs > attempt one', 'AssertionError: expected 901 to pass'] });
    expect(classifyMqFailureEvidence(evidence)).toBe('real');
  });
  it.each(['timed_out', 'startup_failure', 'action_required'])('other_conclusions_not_candidates (%s)', async conclusion => {
    const { io } = attempts(conclusion);
    empty(await collect(io)); expect(io.listJobs).not.toHaveBeenCalled(); expect(io.readJobLog).not.toHaveBeenCalled();
  });
  it.each(['a', 'b', 'c'])('cancelled_sibling_does_not_hide_real_run (%s)', async shape => {
    const { io, failures, jobs } = attempts(shape === 'a' ? 'failure' : 'cancelled');
    const primary = { ...run, conclusion: shape === 'a' ? 'failure' : 'cancelled' };
    const sibling = { ...run, id: 702, conclusion: 'cancelled' };
    io.listRuns.mockResolvedValue({ runs: [primary, sibling], complete: true, nextPage: null });
    const noFailures = jobs.filter(job => job.conclusion !== 'failure');
    io.listJobs.mockImplementation(async ({ runId }) => ({ jobs: runId === 701 && shape !== 'c' ? jobs : noFailures,
      complete: true, nextPage: null }));
    const evidence = await collect(io);
    if (shape === 'c') empty(evidence);
    else {
      expect(evidence).toMatchObject({ complete: true, failedJobs: failures.map(job => job.name) });
      expect(classifyMqFailureEvidence(evidence)).toBe('real');
    }
  });
  it('two_runs_second_failure_run_has_no_failed_job', async () => {
    const io = fixture();
    io.listRuns.mockResolvedValue({ runs: [run, { ...run, id: 702 }], complete: true, nextPage: null });
    io.listJobs.mockImplementation(async ({ runId }) => ({ jobs: runId === 701 ? [failed] : [{ ...failed, conclusion: 'success' }],
      complete: true, nextPage: null }));
    const evidence = await collect(io);
    expect(evidence).toMatchObject({ complete: false, failedJobs: [failed.name] });
    expect(evidence.failureProven).not.toBe(true);
    expect(classifyMqFailureEvidence(evidence)).toBe('unknown');
    await unpublished(evidence);
  });

  it('cancelled_latest_earlier_failure_latest_success', async () => {
    const { io } = attempts();
    io.listJobs.mockResolvedValue({ jobs: [failed,
      { ...failed, id: 902, conclusion: 'success', run_attempt: 2 }], complete: true, nextPage: null });
    const evidence = await collect(io);
    empty(evidence);
    expect(io.readJobLog).not.toHaveBeenCalled();
    await unpublished(evidence);
  });

  // T22: cancelled runs are required here; skipped/neutral never decide under F7.4.
  it.each(['skipped', 'neutral'])(
    'cancelled_latest_earlier_failure_retained (%s)', async conclusion => {
      const { io } = attempts();
      io.listJobs.mockResolvedValue({ jobs: [failed,
        { ...failed, id: 902, conclusion, run_attempt: 2 }], complete: true, nextPage: null });
      const evidence = await collect(io);
      expect(evidence).toEqual({ complete: true, failedJobs: [failed.name],
        testFiles: ['tests/attempt-901.test.mjs'], assertions: [
          'FAIL tests/attempt-901.test.mjs > attempt one', 'AssertionError: expected 901 to pass'] });
      expect(classifyMqFailureEvidence(evidence)).toBe('real');
      expect(io.readJobLog.mock.calls.map(([args]) => args.jobId)).toEqual([901]);
    });

  it.each(['success', 'skipped', 'neutral'])(
    'latest_success_or_failure_decides_with_infra_remaining (%s)', async conclusion => {
      const latest = [{ ...failed, id: 902, conclusion, run_attempt: 2 },
        { ...failed, id: 903, name: 'B', run_attempt: 2 }];
      const readJobLog = vi.fn(jobId => jobId === 903 ? 'The runner has lost communication with the server.' : log);
      const exec = vi.fn((file, args) => {
        expect(file).toBe('gh');
        const endpoint = args.find(arg => arg.startsWith(`repos/${removal.repo}/`));
        if (endpoint?.includes('/actions/runs?')) return JSON.stringify({ total_count: 1, workflow_runs: [run] });
        if (endpoint?.includes('/compare/')) return JSON.stringify({ status: 'ahead', behind_by: 0 });
        if (endpoint?.includes('/actions/runs/701/jobs?')) {
          // GitHub defaults to the latest attempt; older rows require filter=all.
          const query = new URLSearchParams(endpoint.split('?')[1]);
          const jobs = (query.get('filter') === 'all' ? [failed, ...latest] : latest)
            .map(job => ({ ...job, status: 'completed' }));
          return JSON.stringify({ total_count: jobs.length, jobs });
        }
        const request = endpoint?.match(/\/actions\/jobs\/(\d+)\/logs$/);
        if (request) return readJobLog(Number(request[1]));
        throw new Error('Unexpected request');
      });
      const io = createDrainMqFailureRecoveryIo({ exec });
      const evidence = await io.collectEvidence({ removal: { ...removal, mergeGroupHead: mergeHead } });
      if (conclusion === 'success') {
        expect(evidence).toEqual({ failedJobs: ['B'], testFiles: [], assertions: ['The runner has lost communication with the server.'], complete: true });
        expect(classifyMqFailureEvidence(evidence)).toBe('infra');
        expect(readJobLog.mock.calls.map(([jobId]) => jobId)).toEqual([903]);
        await unpublished(evidence);
      } else {
        // T23 stays a non-cancelled failure run: B fails in attempt 2.
        expect(evidence).toEqual({ failedJobs: [failed.name, 'B'],
          testFiles: ['scripts/lib/__tests__/widget.test.mjs'], assertions: [
            'FAIL  scripts/lib/__tests__/widget.test.mjs > widget > preserves state',
            'AssertionError: expected 2 to be 3', 'The runner has lost communication with the server.'], complete: true });
        expect(classifyMqFailureEvidence(evidence)).toBe('real');
        expect(readJobLog.mock.calls.map(([jobId]) => jobId)).toEqual([901, 903]);
      }
    });

  it('failure_then_skipped_no_mechanical_refresh', async () => {
    const { io } = attempts('cancelled');
    io.listJobs.mockResolvedValue({ jobs: [failed,
      { ...failed, id: 902, conclusion: 'skipped', run_attempt: 2 }], complete: true, nextPage: null });
    const evidence = await collect(io);
    expect(evidence).toEqual({ complete: true, failedJobs: [failed.name],
      testFiles: ['tests/attempt-901.test.mjs'], assertions: [
        'FAIL tests/attempt-901.test.mjs > attempt one', 'AssertionError: expected 901 to pass'] });
    expect(classifyMqFailureEvidence(evidence)).toBe('real');
    expect(io.readJobLog.mock.calls.map(([args]) => args.jobId)).toEqual([901]);
    const input = { ...removal, route: { ...removal, ...evidence, version: 1, stale: false },
      changedFiles: { ...removal, complete: true, files: ['tests/attempt-901.test.mjs'] } };
    expect(classifyMqFailureIntake(input)).toBe('fix');
    const admitted = admitMqFailureRoute(input);
    expect(admitted).toEqual({ kind: 'fix', ...removal, recoveryAction: 'fix', evidence });
    expect(admitted.recoveryAction).not.toBe('refresh');
  });

  it.each([
    ['missing', undefined], ['string', '2'], ['float', 1.5], ['null', null], ['duplicate name', 1],
  ].flatMap(([shape, value]) => [false, true].map(afterEvidence => ({ shape, value, afterEvidence }))))(
    'attempt_data_malformed_fails_closed ($shape, afterEvidence=$afterEvidence)', async ({ shape, value, afterEvidence }) => {
      const io = fixture();
      const malformed = { ...failed, id: 903, name: 'malformed', conclusion: 'success', run_attempt: value };
      if (shape === 'missing') delete malformed.run_attempt;
      const rows = shape === 'duplicate name'
        ? [failed, { ...failed, id: 902, conclusion: 'success' }] : [failed, malformed];
      io.listRuns.mockResolvedValue({ runs: afterEvidence ? [run, { ...run, id: 702 }] : [run],
        complete: true, nextPage: null });
      io.listJobs.mockImplementation(async ({ runId }) => ({
        jobs: afterEvidence && runId === 701 ? [failed] : rows, complete: true, nextPage: null }));
      const evidence = await collect(io);
      if (afterEvidence) expect(io.readJobLog).toHaveBeenCalledWith(expect.objectContaining({ jobId: failed.id }));
      empty(evidence);
      await unpublished(evidence);
    });

  it('fail_success_cancelled_gives_unknown', async () => {
    const { io } = attempts();
    io.listJobs.mockResolvedValue({ jobs: [
      { ...failed, id: 903, conclusion: 'cancelled', run_attempt: 3 }, failed,
      { ...failed, id: 902, conclusion: 'success', run_attempt: 2 }], complete: true, nextPage: null });
    const evidence = await collect(io);
    empty(evidence);
    expect(io.readJobLog).not.toHaveBeenCalled();
    await unpublished(evidence);
  });

});
