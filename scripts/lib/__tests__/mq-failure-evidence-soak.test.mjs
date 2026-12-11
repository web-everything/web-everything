// #7747 attempt-1 logs: escape-stripped, untrimmed; exact byte counts:
// soak-shard-1=86262, soak-shard-3=107367, soak-shard-5=112628,
// soak-shard-6=118249, soak-shard-7=107290, soak-shard-8=110187, daemon-soak=5544.
import { describe, expect, it, vi } from 'vitest';
import yaml from 'js-yaml';
import { collectMqFailureEvidence, classifyMqFailureEvidence, cancelledRerunShape } from '../mq-failure-evidence.mjs';
import { buildMqFailureRoute } from '../mq-failure-route.mjs';
import { inspectMqReruns } from '../drain-mq-flake-rerun.mjs';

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
const group = (inner = [], result = outcome) => ['##[group]Run dependency gate',
  `echo "${outcome}"`, ...inner, 'exit 1', '##[endgroup]', result, exit].join('\n');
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

// Same producer and fixed expression map as FA-M; FA-N7 changes only the emitted outcome.
const { default: workflowSource } = await vi.importActual('../../../.github/workflows/ci.yml?raw');
function liveTranscript(result) {
  const step = yaml.safeLoad(workflowSource).jobs['daemon-soak'].steps.find(step => step.name === 'Gate on shard results');
  expect(step).toBeDefined();
  const expressions = {
    'github.event_name': 'merge_group',
    'needs.daemon-soak-scope.result': 'success',
    'needs.daemon-soak-scope.outputs.run': 'true',
    'needs.daemon-soak-scope.outputs.shards': '[1,2,3,4,5,6,7,8]',
    'needs.changes.result': 'success',
    'needs.changes.outputs.reuse': 'false',
    'needs.soak-shard.result': 'failure',
  };
  const script = step.run.replace(/\$\{\{\s*(.*?)\s*\}\}/g, (_match, expression) => {
    expect(Object.hasOwn(expressions, expression), `unmapped CI expression: ${expression}`).toBe(true);
    return expressions[expression];
  }).trimEnd().split('\n');
  const echo = script.join('\n').match(/^\s*echo "(One or more soak shards[^"\n]+)"$/m);
  expect(echo).not.toBeNull();
  expect(echo[1]).toBe(outcome);
  return [`##[group]Run ${script[0]}`, ...script.slice(1), 'shell: /usr/bin/bash -e {0}',
    '##[endgroup]', result, exit].join('\n');
}

describe('MQ soak failed-attempt evidence', () => {
  it('FA-1 all seven real attempt-1 logs classify real and build a recovery body', async () => {
    const { jobs, logs } = realFixture();
    const evidence = await collectMqFailureEvidence({ removal, io: ioFor(jobs, logs), limits: { maxLogBytes: 2 * 1024 * 1024 } });
    expect(classifyMqFailureEvidence(evidence)).toBe('real');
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
    const evidence = await collectMqFailureEvidence({ removal, io, limits: { maxLogBytes: 2 * 1024 * 1024 } });
    expect(io.listJobs).toHaveBeenCalledWith(expect.objectContaining({ filter: 'all', phase: 'cancelled' }));
    expect(io.readJobLog.mock.calls.map(([args]) => args.jobId)).toEqual(ids);
    expect(classifyMqFailureEvidence(evidence)).toBe('real');
    expect(evidence.failedJobs).toEqual(names);
    expect(evidence.assertions.some(line => /AssertionError: expected .* to deeply equal \[\]/.test(line))).toBe(true);
  });

  it('FA-N1 an unannotated crash after the closed block stays unknown', async () => {
    unknown(await collect(aggregate(`${group()}\nSegmentation fault (core dumped) crash`)));
  });
  it('FA-N2 an error annotation inside the script block stays unknown', async () => {
    unknown(await collect(aggregate(group(['##[error]Something else']))));
  });
  it('FA-N8 a derived job cannot hide a failing test or assertion inside a crafted Run block', async () => {
    const text = ['##[group]Run dependency gate', 'FAIL tests/changed.test.mjs > hidden', 'AssertionError: expected true',
      'exit 1', '##[endgroup]', exit].join('\n');
    const evidence = await collect(aggregate(text, { name: 'test', sibling: false }));
    expect(evidence.testFiles).toContain('tests/changed.test.mjs');
    expect(evidence.assertions).toContain('AssertionError: expected true');
  });
  it('FA-N9 a lowercase failure marker or independent Error text inside the block is still read', async () => {
    const hidden = ['##[group]Run dependency gate', 'runner: failure tests/changed.test.mjs > t', 'exit 1', '##[endgroup]', exit].join('\n');
    const evidence = await collect(aggregate(hidden, { name: 'test' }));
    expect(evidence.testFiles).toContain('tests/changed.test.mjs');
    unknown(await collect(aggregate(['##[group]Run dependency gate', 'Error: boom', 'exit 1', '##[endgroup]', exit].join('\n'), { name: 'test' })));
  });
  it('FA-N10 a stdout capture boundary inside the block is not dropped', async () => {
    const forged = ['##[group]Run dependency gate', 'stdout | tests/a.test.mjs', 'FAIL tests/forged.test.mjs > t', 'AssertionError: forged',
      '', 'exit 1', '##[endgroup]', exit].join('\n');
    const evidence = await collect(aggregate(forged, { name: 'test', sibling: false }));
    expect(evidence.testFiles).not.toContain('tests/forged.test.mjs');
  });
  it.each([
    ['test', '##[error]Unit shards did not succeed.'],
    ['coverage-merge', '##[error]Unit shards did not succeed; refusing incomplete coverage.'],
    ['daemon-soak', outcome],
  ])('FA-N3 %s with an unclosed Run block stays unknown', async (name, result) => {
    const echo = name === 'daemon-soak' ? `echo "${outcome}"` : `echo "::error::${result.slice('##[error]'.length)}"`;
    unknown(await collect(aggregate(['##[group]Run dependency gate', echo, 'exit 1', result, exit].join('\n'), { name })));
  });
  it('FA-N3c Runner Image is not a Run script opener', async () => {
    const result = '##[error]Unit shards did not succeed.';
    const text = ['##[group]Runner Image', '##[group]Run dependency gate',
      'echo "::error::Unit shards did not succeed."', 'exit 1', '##[endgroup]', result, exit].join('\n');
    expect((await collect(aggregate(text, { name: 'test' }))).complete).toBe(true);
  });
  it('FA-N4 daemon-soak upstream-only output needs an assertion sibling', async () => {
    unknown(await collect(aggregate(group(), { sibling: false })));
  });
  it('FA-N5 a plain cancelled outcome is not an accepted failure outcome', async () => {
    unknown(await collect(aggregate('One or more soak shards did not succeed (soak-shard result: cancelled).\nexit 1')));
  });
  it('FA-N6 a non-derived soak-shard cannot hide assertions in a fake Run group', async () => {
    const evidence = await collect(aggregate(`##[group]Run dependency gate\n${siblingLog}\n##[endgroup]`, { name: 'soak-shard (1)', sibling: false }));
    expect(classifyMqFailureEvidence(evidence)).toBe('real');
    expect(evidence.assertions).toContain('AssertionError: expected true');
    expect(evidence.testFiles).toContain('tests/soak.test.mjs');
  });
  it('FA-N7 trailing text on the live hosted outcome is rejected', async () => {
    unknown(await collect(aggregate(liveTranscript(`${outcome} All shards passed.`))));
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
