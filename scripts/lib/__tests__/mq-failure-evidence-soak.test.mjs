// #7747 attempt-1 logs: escape-stripped, untrimmed except the leading BOM and one home-path term
// (standards R971); exact byte counts:
// soak-shard-1=86259, soak-shard-3=107364, soak-shard-5=112631,
// soak-shard-6=118246, soak-shard-7=107287, soak-shard-8=110184, daemon-soak=5541.
import { describe, expect, it, vi } from 'vitest';
import yaml from 'js-yaml';
import * as evidence from '../mq-failure-evidence.mjs';
import { buildMqFailureRoute } from '../mq-failure-route.mjs';
import { inspectMqReruns } from '../drain-mq-flake-rerun.mjs';

const { collectMqFailureEvidence, classifyMqFailureEvidence, cancelledRerunShape } = evidence;

const removal = { repo: 'web-everything/web-everything', pr: 7747, head: 'cd5288873cfdd764b3d14d544aa88c0f3e375a13' };
const mergeHead = 'd'.repeat(40);
const run = { id: 47462793123, event: 'merge_group',
  head_branch: `gh-readonly-queue/main/pr-7747-${'c'.repeat(40)}`,
  head_sha: mergeHead, conclusion: 'failure', run_attempt: 1 };
const maxLogBytes = 2 * 1024 * 1024;
const names = [1, 3, 5, 6, 7, 8].map(n => `soak-shard (${n})`).concat('daemon-soak');
const files = [1, 3, 5, 6, 7, 8].map(n => `soak-shard-${n}.log`).concat('daemon-soak.log');
// Raw imports preserve the untrimmed fixture text and work in Vitest's browser-like environment.
const fixtureLogs = await Promise.all(files.map(async file =>
  (await vi.importActual(`./fixtures/mq-7747/${file}?raw`)).default));
const ids = [145492278096, 145492278170, 145492278081, 145492278265, 145492278129, 145492278166, 145499253607];
const siblingLog = 'FAIL tests/soak.test.mjs > gate\nAssertionError: expected true';
const outcome = 'One or more soak shards did not succeed (soak-shard result: failure).';
const exit = '##[error]Process completed with exit code 1.';
const page = jobs => ({ jobs, complete: true, nextPage: null });
function ioFor(jobs, logs, selectedRun = run) {
  return {
    listRuns: vi.fn(async () => ({ runs: [selectedRun], complete: true, nextPage: null })),
    isAncestor: vi.fn(async ({ ancestor, descendant }) => ancestor === removal.head && descendant === mergeHead),
    listJobs: vi.fn(async () => page(jobs)),
    readJobLog: vi.fn(async ({ jobId }) => ({ text: logs.get(jobId), complete: true })),
  };
}
const collect = io => collectMqFailureEvidence({ removal, io });
function realFixture() {
  const logs = new Map(files.map((file, i) => {
    const text = fixtureLogs[i], byteLength = Buffer.byteLength(text);
    expect(byteLength, `${file}: exceeds production log bound; operator inspection required`).toBeLessThanOrEqual(maxLogBytes);
    expect(byteLength, `${file}: exceeds repository fixture size; ruling required`).toBeLessThanOrEqual(1024 * 1024);
    return [ids[i], text];
  }));
  return { jobs: names.map((name, i) => ({ id: ids[i], name, conclusion: 'failure', run_attempt: 1 })), logs };
}
const group = (inner = [], result = outcome) => ['##[group]Run # dependency gate',
  '# dependency gate', `echo "${outcome}"`, ...inner, 'exit 1',
  'shell: /usr/bin/bash -e {0}', '##[endgroup]', result, exit].join('\n');
function aggregate(text, { name = 'daemon-soak', sibling = true } = {}) {
  const jobs = [{ id: 1, name, conclusion: 'failure' }];
  if (sibling) jobs.push({ id: 2, name: 'soak-shard (1)', conclusion: 'failure' });
  return ioFor(jobs, new Map([[1, text], [2, siblingLog]]));
}
function unknown(evidence) {
  expect(classifyMqFailureEvidence(evidence)).toBe('unknown');
  expect(evidence.complete).toBe(false);
  expect(evidence.failureProven).not.toBe(true);
}

// Build the hosted daemon-soak transcript from the live CI gate and fixed expression values.
const { default: workflowSource } = await vi.importActual('../../../.github/workflows/ci.yml?raw');
const workflow = yaml.safeLoad(workflowSource);
const gateExpressions = {
  'daemon-soak': {
    'github.event_name': 'merge_group',
    'needs.daemon-soak-scope.result': 'success',
    'needs.daemon-soak-scope.outputs.run': 'true',
    'needs.daemon-soak-scope.outputs.shards': '[1,2,3,4,5,6,7,8]',
    'needs.changes.result': 'success',
    'needs.changes.outputs.reuse': 'false',
    'needs.soak-shard.result': 'failure',
  },

};
function expandedGate(job) {
  const name = job === 'coverage-merge' ? 'Require successful shards' : 'Gate on shard results';
  const step = workflow.jobs[job].steps.find(step => step.name === name);
  expect(step, `${job}: ${name}`).toBeDefined();
  const expressions = gateExpressions[job];
  return step.run.replace(/\$\{\{\s*(.*?)\s*\}\}/g, (_match, expression) => {
    expect(Object.hasOwn(expressions, expression), `unmapped CI expression: ${expression}`).toBe(true);
    return expressions[expression];
  }).trimEnd().split('\n').map(line => line.trim());
}
function liveTranscript(result = outcome) {
  const script = expandedGate('daemon-soak');
  const echo = script.join('\n').match(/^\s*echo "(One or more soak shards[^"\n]+)"$/m);
  expect(echo).not.toBeNull();
  expect(echo[1]).toBe(outcome);
  return [`##[group]Run ${script[0]}`, ...script, 'shell: /usr/bin/bash -e {0}',
    '##[endgroup]', result, exit].join('\n');
}

const notProven = e => !(classifyMqFailureEvidence(e) === 'real' && e.complete === true);

describe('MQ soak failed-attempt evidence', () => {
  it('FA-1 all seven real attempt-1 logs stay NOT proven without Run-block skipping', async () => {
    const { jobs, logs } = realFixture();
    const collection = collectMqFailureEvidence({ removal, io: ioFor(jobs, logs), limits: { maxLogBytes: 2 * 1024 * 1024 } });
    await expect(collection).resolves.toBeDefined();
    const evidence = await collection;
    expect(notProven(evidence)).toBe(true);
    expect(evidence.failedJobs).toEqual(names);
    // The real shard assertions are vitest AssertionError lines; the pr-unreadable text lives in the VIOLATION payload.
    expect(evidence.assertions.some(line => /AssertionError: expected .* to deeply equal \[\]/.test(line))).toBe(true);
    expect([...logs.values()].some(text => text.includes('refusing to launch ci-heal: pr-unreadable'))).toBe(true);
    expect(() => buildMqFailureRoute({ ...removal, ...evidence })).not.toThrow();
  });

  it('FA-2 cancelled phase-B run reads the seven failed first-attempt logs', async () => {
    const { jobs, logs } = realFixture();
    const rows = [...jobs, ...jobs.map((job, i) => ({ ...job, id: 2000 + i, run_attempt: 2, conclusion: 'cancelled' }))];
    expect(cancelledRerunShape(rows)).toBe(true);
    const io = ioFor(rows, logs, { ...run, conclusion: 'cancelled', run_attempt: 2 });
    const collection = collectMqFailureEvidence({ removal, io, limits: { maxLogBytes: 2 * 1024 * 1024 } });
    await expect(collection).resolves.toBeDefined();
    const evidence = await collection;
    expect(io.listJobs).toHaveBeenCalledWith(expect.objectContaining({ filter: 'all', phase: 'cancelled' }));
    expect(io.readJobLog.mock.calls.map(([args]) => args.jobId)).toEqual(ids);
    expect(notProven(evidence)).toBe(true);
    expect(evidence.failedJobs).toEqual(names);
    expect(evidence.assertions.some(line => /AssertionError: expected .* to deeply equal \[\]/.test(line))).toBe(true);
  });

  it('FA-N4 daemon-soak upstream-only output needs an assertion sibling', async () => {
    unknown(await collect(aggregate(group(), { sibling: false })));
  });
  it('FA-FALLBACK a hosted derived log with an echoed script block stays unknown', async () => {
    const evidence = await collect(aggregate(liveTranscript()));
    unknown(evidence);
    expect(notProven(evidence)).toBe(true);
  });
  it('FA-C1 daemon-soak with its own assertion outside the block needs no sibling', async () => {
    const evidence = await collect(aggregate(`##[group]Run dependency gate\necho gate\n##[endgroup]\n${siblingLog}`, { sibling: false }));
    expect(classifyMqFailureEvidence(evidence)).toBe('real');
    expect(evidence.assertions).toContain('AssertionError: expected true');
  });
});

const pending = 'rerun pending or incomplete; operator must inspect failed jobs before retrying';
const cancelled = 'rerun cancelled; failure evidence goes to the recovery route';
const check = (id, name, conclusion, later = false, extra = {}) => ({
  id: id + 1000, name, head_sha: removal.head, status: 'completed', conclusion,
  started_at: later ? '2026-11-01T12:03:00Z' : '2026-11-01T12:00:00Z',
  completed_at: later ? '2026-11-01T12:04:00Z' : '2026-11-01T12:01:00Z',
  details_url: `https://github.com/${removal.repo}/actions/runs/201/job/${id}`, ...extra,
});
const rerunGroup = (id, name, conclusion, extra = {}) => [
  check(id, name, 'failure'), check(id + 1, name, conclusion, true, extra),
];
function inspect(checks, reason) {
  // Deliberately no now: terminal cancellation must not depend on a deadline.
  const result = inspectMqReruns({ checks, repo: removal.repo, commit: removal.head,
    removedAt: Date.parse('2026-11-01T12:02:00Z'), maxFailures: 1 });
  expect(result).toMatchObject({ confirmed: false, candidates: [], candidateJobs: [] });
  expect(result.reason).toBe(reason);
}
describe('MQ cancelled rerun reason', () => {
  it('RC-1 one completed cancelled successor reports the recovery route without now', () => {
    inspect(rerunGroup(10, 'unit', 'cancelled'), cancelled);
  });
  it('RC-2 an in-progress successor keeps the pending reason', () => {
    inspect(rerunGroup(10, 'unit', null, { status: 'in_progress', completed_at: null }), pending);
  });
  it('RC-3 cancelled plus successful successors keep the pending reason', () => {
    inspect([...rerunGroup(10, 'unit', 'cancelled'), ...rerunGroup(20, 'coverage', 'success')], pending);
  });
  it('RC-4 cancelled plus in-progress successors keep the pending reason', () => {
    inspect([...rerunGroup(10, 'unit', 'cancelled'),
      ...rerunGroup(20, 'coverage', null, { status: 'in_progress', completed_at: null })], pending);
  });
  it('RC-5 three groups with only cancelled successors report the recovery route', () => {
    inspect([...rerunGroup(10, 'unit', 'cancelled'), ...rerunGroup(20, 'coverage', 'cancelled'),
      ...rerunGroup(30, 'soak', 'cancelled')], cancelled);
  });
  it('RC-7a completed/cancelled with a null completion timestamp stays pending', () => {
    inspect(rerunGroup(10, 'unit', 'cancelled', { completed_at: null }), pending);
  });
  it('RC-7b two later cancelled attempts in one group stay pending', () => {
    inspect([...rerunGroup(10, 'unit', 'cancelled'), check(12, 'unit', 'cancelled', true,
      { started_at: '2026-11-01T12:05:00Z', completed_at: '2026-11-01T12:06:00Z' })], pending);
  });
});
