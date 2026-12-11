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

// Same producer and fixed expression map as FA-M; FA-N7 changes only the emitted outcome.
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
  test: {
    'needs.changes.result': 'success',
    'needs.integration.result': 'success',
    'needs.standards.result': 'success',
    'needs.host-paths.result': 'success',
    'needs.changes.outputs.light': 'false',
    'needs.test-shard.result': 'failure',
    'needs.coverage-merge.result': 'failure',
  },
  'coverage-merge': { 'needs.test-shard.result': 'failure' },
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

const shellMarker = 'shell: /usr/bin/bash -e {0}';
const notProven = e => !(classifyMqFailureEvidence(e) === 'real' && e.complete === true);
const seen = (e, line) => e.assertions.includes(line) || notProven(e);
// Insert after the exact first-line echo, so these probes exercise an ARMED block.
function midBlock(line) {
  const lines = liveTranscript().split('\n');
  lines.splice(2, 0, line);
  return lines.join('\n');
}

describe('r5 Run-block allowlist and framing', () => {
  it.each(['daemon-soak', 'test', 'coverage-merge'])('FA-AL-M mirrors every live %s gate line', job => {
    const lines = expandedGate(job);
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(evidence.isEchoedScriptLine(line), line).toBe(true);
  });
  it('FA-AL-M mirrors daemon-soak fixture lines 32-73, first-line echo through shell', () => {
    const lines = fixtureLogs[fixtureLogs.length - 1].split('\n').slice(31, 73)
      .map(line => line.replace(/^\S+Z /, '').trim());
    expect(lines).toHaveLength(42);
    expect(lines[0]).toBe(expandedGate('daemon-soak')[0]);
    expect(lines.at(-1)).toBe(shellMarker);
    for (const line of lines) expect(evidence.isEchoedScriptLine(line), line).toBe(true);
  });

  it.each([
    ['AL1', '#FAIL a.test.ts > t'],
    ['AL1', 'FAIL a.test.ts > t # c'],
    ['AL2', 'if [ "a b" = "c" ]; then'],
    ['AL2', 'if [ "x" -eq "y" ]; then'],
    ['AL2', 'if [ "x" = "y" ]; then FAIL a.test.ts > t'],
    ['AL2', 'if [ "a" = "b" ] && [ "c" = "d" ] && [ "e" = "f" ]; then'],
    ['AL2', 'if [ "$x" = "y" ]; then'],
    ['AL3', 'echo FAIL a.test.ts > t'],
    ['AL3', 'echo "a" "FAIL b"'],
    ['AL3', 'echo "a" >> "$GITHUB_ENV"'],
    ['AL3', 'echo "a"; exit 2'],
    ['AL3', 'echo "a"; npm test'],
    ['AL3', 'echo "a" FAIL'],
    ['AL4', 'exit 2'],
    ['AL4', 'exit 1 FAIL'],
    ['AL5', 'fi FAIL'],
    ['AL5', 'fi;;'],
    ['AL6', 'case "a b" in'],
    ['AL6', 'case "x" in FAIL'],
    ['AL6', 'case $x in'],
    ['AL7/AL8', 'FAIL a.test.ts) ;;'],
    ['AL7/AL8', 'true) echo "x" ;;'],
    ['AL7/AL8', 'x) ;; FAIL'],
    ['AL7/AL8', 'x)y'],
    ['AL9', '*) echo "x"; exit 0 ;;'],
    ['AL9', '*) npm test ;;'],
    ['AL9', '*) echo "x"; exit 1 ;; FAIL'],
    ['AL10', 'esac FAIL'],
    ['AL11', 'shell: /bin/sh -e {0}'],
    ['AL11', 'shell: /usr/bin/bash -e {0} FAIL'],
    ['unlisted', 'env:'],
    ['unlisted', 'with:'],
    ['unlisted', ''],
  ])('FA-AL-U rejects %s boundary: %j', (_shape, line) => {
    expect(evidence.isEchoedScriptLine(line)).toBe(false);
  });

  it.each([
    'FAIL a.test.ts > t',
    'Test Files  1 failed (1)',
    'Tests  1 failed (3)',
    'failure scripts/x.test.mjs > t',
    'Error: boom',
    'stdout | a.test.ts > t',
    'fatal: bad object',
    'Exception in thread "main"',
    'Segmentation fault (core dumped)',
    'Error: Test timed out in 5000ms.',
    'AssertionError: expected 1 to be 2',
    '❯ a.test.ts:3:1',
    '# AssertionError: independent failure',
    'echo "Error: independent crash"',
    'echo "runner: failure tests/changed.test.mjs > t"',
    'echo "FAIL tests/changed.test.mjs > t"',
    '*) echo "FAIL tests/changed.test.mjs > t"; exit 1 ;;',
  ])('FA-AL-R rejects and sees audit regression: %s', async line => {
    const collected = await collect(aggregate(midBlock(line)));
    // Soft assertion runs both guarantees even when the collector still skips the line.
    expect.soft(seen(collected, line), 'assertion retained or evidence not proven').toBe(true);
    expect(evidence.isEchoedScriptLine(line)).toBe(false);
  });
  it('FA-AL-R control: unmodified armed FA-M with an assertion sibling is real and complete', async () => {
    const collected = await collect(aggregate(liveTranscript()));
    expect(classifyMqFailureEvidence(collected)).toBe('real');
    expect(collected.complete).toBe(true);
  });

  it('FA-FR-0 a rejected Run header is scanned as evidence, not skipped', async () => {
    const lines = liveTranscript().split('\n');
    lines.splice(0, 1, '##[group]Run FAIL tests/changed.test.mjs > t');
    const collected = await collect(aggregate(lines.join('\n')));
    expect(collected.testFiles).toContain('tests/changed.test.mjs');
  });
  it.each([true, false])('FA-FR-1 overlong guard precedes skip (marker=%s)', async marker => {
    const line = '# ' + 'x'.repeat(2100) + (marker ? 'FAIL a.test.ts > t' : '');
    if (marker) expect(line.indexOf('FAIL')).toBeGreaterThan(2048);
    const collected = await collect(aggregate(midBlock(line)));
    if (marker) expect(notProven(collected)).toBe(true);
    else expect(collected.complete).toBe(false);
  });
  it.each(['missing first-line echo', 'non-allowlisted header'])('FA-FR-2 disarms %s', async shape => {
    const lines = liveTranscript().split('\n');
    if (shape === 'missing first-line echo') lines.splice(1, 1);
    else lines.splice(0, 2, '##[group]Run npm test', 'npm test', 'echo "x (result: failure)."');
    const collected = await collect(aggregate(lines.join('\n')));
    if (shape === 'missing first-line echo') unknown(collected);
    else expect(notProven(collected)).toBe(true);
  });
  it('FA-FR-3 an armed block without the shell close marker stays unknown', async () => {
    const text = liveTranscript().split('\n').filter(line => line !== shellMarker).join('\n');
    unknown(await collect(aggregate(text)));
  });
  it('FA-FR-4 a nested group inside an armed block stays unknown', async () => {
    unknown(await collect(aggregate(midBlock('##[group]Run x'))));
  });
  it('FA-FR-5 a comment after AL11 and before endgroup is evidence', async () => {
    const line = '# FAIL a.test.ts > t';
    const lines = liveTranscript().split('\n');
    lines.splice(lines.indexOf(shellMarker) + 1, 0, line);
    expect(seen(await collect(aggregate(lines.join('\n'))), line)).toBe(true);
  });
  it.each([false, true])('FA-FR-6 uses block is scanned (failure ref=%s)', async negative => {
    const job = 'coverage-merge';
    const script = expandedGate(job);
    const annotation = script.find(line => line.startsWith('echo "::error::'));
    expect(annotation).toBeDefined();
    const result = annotation.slice('echo "::error::'.length, -1);
    const line = 'ref: FAIL a.test.ts > t';
    const text = ['##[group]Run actions/checkout@v4', 'with:', 'path: web-everything',
      ...(negative ? [line] : []), '##[endgroup]',
      `##[group]Run ${script[0]}`, ...script, shellMarker, '##[endgroup]',
      `##[error]${result}`, exit].join('\n');
    const collected = await collect(aggregate(text, { name: job }));
    if (negative) expect(seen(collected, line)).toBe(true);
    else expect(collected.complete).toBe(true);
  });
});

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
    const text = ['##[group]Runner Image', '##[group]Run # dependency gate', '# dependency gate',
      'echo "::error::Unit shards did not succeed."', 'exit 1', 'shell: /usr/bin/bash -e {0}', '##[endgroup]', result, exit].join('\n');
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
