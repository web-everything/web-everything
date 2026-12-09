import { expect, it, vi } from 'vitest';
import b from './drain-mq-cancelled-rerun-evidence.mjs';
import { validateBreakShape } from '../breaks-shape.mjs';
import { cancelledRerunCounterparts, collectMqFailureEvidence, classifyMqFailureEvidence } from '../../../lib/mq-failure-evidence.mjs';

it(b.title, async () => {
  expect(validateBreakShape(b, `${b.id}.mjs`)).toBe(b);
  expect(b.fixPresent).toEqual({ marker: 'cancelledRerunCounterparts' });
  expect(b.judge(await b.run({}))).toEqual([]);
});

it('the declared marker executes the pure counterpart rule without mutating rows', () => {
  const failure = Object.freeze({ name: 'A', run_attempt: 1, conclusion: 'failure' });
  const jobs = Object.freeze([failure, Object.freeze({ name: 'A', run_attempt: 2, conclusion: 'cancelled' })]);
  expect(cancelledRerunCounterparts(jobs)).toEqual({ held: true, counted: [failure], problem: false });
  expect(cancelledRerunCounterparts([failure, { ...jobs[1], conclusion: 'success' }]))
    .toEqual({ held: true, counted: [], problem: false });
});

const invalidHistories = [
  ['only attempt 1', jobs => jobs.filter(job => job.run_attempt === 1)],
  ['only attempt 2', jobs => jobs.map(job => ({ ...job, run_attempt: 2 }))],
  ['a gap between attempts 1 and 3', jobs => jobs.map(job => ({ ...job, run_attempt: job.run_attempt === 2 ? 3 : 1 }))],
  ['a third attempt', jobs => [...jobs, { id: 30, name: 'A', run_attempt: 3, conclusion: 'success' }]],
  ...[undefined, null, '2', 1.5, 0, -1].map(run_attempt => [
    `invalid attempt metadata ${String(run_attempt)} on a nonfailed row`,
    jobs => [...jobs, { id: 30, name: 'passing', run_attempt, conclusion: 'success' }],
  ]),
  ...[1, 2].flatMap(run_attempt => [
    ...[undefined, null, '', 42].map(name => [
      `a nonempty string name missing in attempt ${run_attempt}: ${String(name)}`,
      jobs => [...jobs, { id: 30, name, run_attempt, conclusion: 'success' }],
    ]),
    [`a duplicate ${run_attempt === 1 ? 'failure' : 'counterpart'} name in attempt ${run_attempt}`, jobs => [
      ...jobs, { ...jobs.find(job => job.run_attempt === run_attempt), id: 30 },
    ]],
    [`a duplicate unrelated success name in attempt ${run_attempt}`, jobs => [
      ...jobs, ...[30, 31].map(id => ({ id, name: 'passing', run_attempt, conclusion: 'success' })),
    ]],
  ]),
  ['an attempt-2 failure counterpart', jobs => jobs.map(job => job.run_attempt === 2 ? { ...job, conclusion: 'failure' } : job)],
  ['an unrelated attempt-2 failure', jobs => [...jobs, { id: 30, name: 'B', run_attempt: 2, conclusion: 'failure' }]],
  ['a missing counterpart', jobs => jobs.map(job => job.run_attempt === 2 ? { ...job, name: 'other' } : job)],
  ['a missing counterpart for a second earlier failure', jobs => [...jobs, { id: 30, name: 'B', run_attempt: 1, conclusion: 'failure' }]],
];

it.each(invalidHistories)('rejects %s before reading any job log', async (_name, malformed) => {
  const jobs = malformed([
    { id: 10, name: 'A', run_attempt: 1, conclusion: 'failure' },
    { id: 20, name: 'A', run_attempt: 2, conclusion: 'cancelled' },
  ]);
  expect(cancelledRerunCounterparts(jobs)).toEqual({ held: false, counted: [], problem: true });
  const readJobLog = vi.fn(async () => ({
    text: 'FAIL tests/soak.test.mjs > replay\nAssertionError: expected 2 to be 3', complete: true,
  }));
  const listJobs = vi.fn(async () => ({ jobs, complete: true, nextPage: null }));
  const evidence = await collectMqFailureEvidence({
    removal: { repo: 'fixture/we', pr: 7747, head: 'a'.repeat(40) },
    io: {
      async listRuns() { return { runs: [{ id: 1, event: 'merge_group', conclusion: 'cancelled',
        head_sha: 'b'.repeat(40), head_branch: `gh-readonly-queue/main/pr-7747-${'c'.repeat(40)}` }],
      complete: true, nextPage: null }; },
      async isAncestor() { return true; },
      listJobs,
      readJobLog,
    },
  });
  expect(listJobs).toHaveBeenCalledTimes(1);
  expect(listJobs).toHaveBeenCalledWith({ repo: 'fixture/we', runId: 1, filter: 'all', phase: 'B', page: 1 });
  expect(readJobLog).not.toHaveBeenCalled();
  expect(evidence).toEqual({ failedJobs: [], testFiles: [], assertions: [], complete: false });
  expect(classifyMqFailureEvidence(evidence)).toBe('unknown');
});

it('the judge detects both lost retained evidence and leaked superseded evidence', async () => {
  const report = await b.run({});
  expect(b.judge({ ...report, retained: { ...report.retained, classification: 'unknown' } })).toHaveLength(1);
  expect(b.judge({ ...report, superseded: { ...report.superseded, readLogs: [101] } })).toHaveLength(1);
});

it('a later unreadable phase-B log retains earlier assertion proof from the same run', async () => {
  const head = 'a'.repeat(40);
  const jobs = [1, 2].flatMap(run_attempt => ['A', 'B'].map((name, i) => ({
    id: run_attempt * 10 + i, name, run_attempt, conclusion: run_attempt === 1 ? 'failure' : 'cancelled',
  })));
  const evidence = await collectMqFailureEvidence({ removal: { repo: 'fixture/we', pr: 7747, head }, io: {
    async listRuns() { return { runs: [{ id: 1, event: 'merge_group', conclusion: 'cancelled',
      head_sha: 'b'.repeat(40), head_branch: `gh-readonly-queue/main/pr-7747-${'c'.repeat(40)}` }],
    complete: true, nextPage: null }; },
    async isAncestor() { return true; },
    async listJobs() { return { jobs, complete: true, nextPage: null }; },
    async readJobLog({ jobId }) {
      if (jobId === 11) throw Error('expired');
      return { text: 'FAIL tests/soak.test.mjs > replay\nAssertionError: expected 2 to be 3', complete: true };
    },
  } });
  expect(evidence).toMatchObject({ complete: false, failureProven: true, failedJobs: ['A', 'B'] });
  expect(classifyMqFailureEvidence(evidence)).toBe('real');
});
