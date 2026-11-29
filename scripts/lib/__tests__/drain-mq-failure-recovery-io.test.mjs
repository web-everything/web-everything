import { describe, expect, it, vi } from 'vitest';
import { createDrainMqFailureRecoveryIo, routeMqFailureOnHold } from '../drain-mq-failure-recovery-io.mjs';
import { createMqFailureLedger } from '../mq-failure-ledger.mjs';
import { parseMqFailureRoute } from '../mq-failure-route.mjs';
import * as recoveryContract from '../drain-mq-failure-recovery.mjs';
import { admitMqFailureRoute } from '../../conveyor/mq-failure-intake.mjs';

const identity = { repo: 'acme/web', pr: 42, head: 'a'.repeat(40) };
const mergeHead = 'b'.repeat(40);
const branch = `gh-readonly-queue/main/pr-${identity.pr}-${'c'.repeat(40)}`;
const guard = { hold: true, cause: 'head-failed', line: `mq-same-head-failed: #42 head ${identity.head} — failed_checks` };
const failureLog = 'FAIL tests/widget.test.mjs > keeps state\nAssertionError: expected true';
function fixture(mode = 'real', jobLog = failureLog) {
  let state = {};
  const ledger = createMqFailureLedger({ io: { atomicUpdate(update) {
    const next = update(structuredClone(state)); state = structuredClone(next.state); return next.result;
  } } });
  const event = { __typename: 'RemovedFromMergeQueueEvent', reason: 'failed_checks',
    createdAt: '2026-11-08T10:00:00Z', beforeCommit: { oid: mergeHead,
      parents: { nodes: [{ oid: 'c'.repeat(40) }, { oid: identity.head }] } } };
  if (mode === 'wrong parent') event.beforeCommit.parents.nodes[1].oid = 'd'.repeat(40);
  if (mode === 'wrong reason') event.reason = 'manual';
  if (mode === 'missing merge commit') delete event.beforeCommit.oid;
  const events = [event];
  if (mode === 'unknown event') events.push({ __typename: 'FutureMergeQueueEvent', createdAt: '2026-11-08T10:01:00Z' });
  if (mode === 'unknown reason') events.push({ ...structuredClone(event), reason: 'future_removal_reason', createdAt: '2026-11-08T10:01:00Z' });
  if (mode === 'repeated matching removal') events.push({ ...structuredClone(event), createdAt: '2026-11-08T10:01:00Z' });
  if (mode === 'retry exhausted') events.push({ __typename: 'AddedToMergeQueueEvent', createdAt: '2026-11-08T10:01:00Z' });
  if (mode === 'oversized timeline') events.push(...Array.from({ length: 100 }, () => ({ __typename: 'AddedToMergeQueueEvent' })));
  const exec = vi.fn((file, args, options) => {
    expect(file).toBe('gh');
    if (mode === 'unreadable') throw new Error('unreadable remote');
    if (args.includes('graphql')) return JSON.stringify({ data: { repository: { pullRequest: {
      timelineItems: { nodes: events, pageInfo: { hasPreviousPage: mode === 'incomplete timeline' } },
    } } } });
    if (args[0] === 'pr' && args[1] === 'view') return JSON.stringify({ headRefOid: mode === 'stale head' ? 'd'.repeat(40) : identity.head,
      mergeStateStatus: mode === 'conflict' ? 'DIRTY' : 'CLEAN', baseRefName: 'main',
      labels: mode === 'unknown labels' ? null : [] });
    const endpoint = args.find(arg => arg.startsWith(`repos/${identity.repo}/`));
    if (args[0] === 'pr' && args[1] === 'comment') { expect(typeof options.input).toBe('string'); return ''; }
    if (args.includes('POST')) {
      const payload = JSON.parse(options.input);
      if (endpoint.endsWith('/labels')) { expect(payload.labels).toEqual(['mq-failure-recovery']); return JSON.stringify([{ name: 'mq-failure-recovery' }]); }
    }
    if (endpoint?.includes('/compare/')) {
      if (mode === 'ancestor lookup throws') throw new Error('compare unavailable');
      return JSON.stringify(mode === 'non-ancestor' ? { status: 'diverged', behind_by: 1 }
        : mode === 'ancestor unknown' ? {} : mode === 'ancestor behind' ? { status: 'ahead', behind_by: 1 }
        : { status: mode === 'identical ancestor' ? 'identical' : 'ahead', behind_by: 0 });
    }
    if (endpoint?.includes('/actions/runs?')) return JSON.stringify({ total_count: mode === 'oversized runs' ? 1001 : 1,
      workflow_runs: [{ id: 701, event: 'merge_group', head_sha: mode === 'wrong run commit' ? 'd'.repeat(40) : mergeHead,
        head_branch: branch, conclusion: 'failure' }] });
    if (endpoint?.includes('/actions/runs/701/jobs?')) {
      const sibling = mode === 'cancelled sibling' ? 'cancelled' : mode === 'timed out sibling' ? 'timed_out' : null;
      return JSON.stringify({ total_count: sibling ? 2 : 1, jobs: [{ id: 901, name: 'unit', status: 'completed', conclusion: 'failure' },
        ...(sibling ? [{ id: 902, name: 'e2e', status: 'completed', conclusion: sibling }] : [])] });
    }
    if (endpoint?.endsWith('/actions/jobs/901/logs')) {
      if (mode === 'expired log') throw new Error('410 expired');
      if (mode === 'ansi log') return `\u001b[31m${jobLog.replaceAll('\n', '\u001b[0m\n\u001b[31m')}\u001b[0m`;
      return mode === 'infra' ? 'The runner has lost communication with the server.'
        : mode === 'incomplete test paths' ? `${failureLog}\nFAIL unidentified failing test\nAssertionError: expected false`
        : mode === 'oversized log' ? failureLog + 'x'.repeat(300000) : failureLog;
    }
    throw new Error('Unexpected request');
  });
  const io = createDrainMqFailureRecoveryIo({ exec, ledger, now: () => 1000, withLock: fn => ({ ran: true, result: fn() }) });
  const log = vi.fn();
  const options = { ...identity, guard, dryRun: false, log, io, now: () => 1000 };
  return { options, exec, log, writes: () => exec.mock.calls.filter(([, args]) => args.includes('POST') || (args[0] === 'pr' && args[1] === 'comment')) };
}

it('UNSTABLE publishes only with readable all-green required checks', async () => {
  for (const required of [[], new Error('required checks unreadable'), 'malformed', null,
    [{ name: 'test', bucket: 'fail' }], [{ name: 'test', bucket: 'pending' }],
    [{ name: 'test', bucket: 'pass' }, { name: 'optional', bucket: 'skipping' }], 'red before comment', 'red before label']) {
    const f = fixture(), base = f.exec.getMockImplementation();
    const claim = vi.spyOn(f.options.io.ledger, 'claim');
    let locked = false, requiredReads = 0;
    f.exec.mockImplementation((file, args, opts) => {
      if (args.includes('--required')) {
        expect(opts.timeout).toBeLessThanOrEqual(30_000);
        expect(opts.throttle.deadlineMs).toBe(31_000);
        if (++requiredReads > 1) expect(locked).toBe(true);
        if (required instanceof Error) throw required;
        if (typeof required === 'string' && required.startsWith('red before')) return JSON.stringify([{
          name: 'test', bucket: requiredReads >= (required === 'red before comment' ? 2 : 3) ? 'fail' : 'pass',
        }]);
        return required === 'malformed' ? '{' : JSON.stringify(required);
      }
      const result = base(file, args, opts);
      if (args[0] === 'pr' && args[1] === 'view') return JSON.stringify({ ...JSON.parse(result), mergeStateStatus: 'UNSTABLE' });
      return result;
    });
    const io = createDrainMqFailureRecoveryIo({ exec: f.exec, ledger: f.options.io.ledger, now: () => 1000,
      withLock: fn => { locked = true; try { return { ran: true, result: fn() }; } finally { locked = false; } } });
    const result = await routeMqFailureOnHold({ ...f.options, io });
    const green = Array.isArray(required) && required.length === 2;
    const partial = typeof required === 'string' && required.startsWith('red before');
    expect(result.recoveryOutcome.status).toBe(green ? 'published' : partial ? 'partial' : 'declined');
    expect(claim).toHaveBeenCalledTimes(green || partial ? 1 : 0);
    expect(f.writes()).toHaveLength(green ? 2 : required === 'red before label' ? 1 : 0);
    if (!green) expect(result.reason).toMatch(/operator inspection required/i);
    expect(requiredReads).toBe(green || required === 'red before label' ? 3 : required === 'red before comment' ? 2 : 1);
  }
});

it('repeated head-bound failures publish at most once per head', async () => {
  for (const unknown of [null, { __typename: 'FutureMergeQueueEvent' }, { reason: 'future_reason' }]) {
    const f = fixture(), base = f.exec.getMockImplementation();
    const claim = vi.spyOn(f.options.io.ledger, 'claim');
    f.exec.mockImplementation((file, args, opts) => {
      const result = base(file, args, opts);
      if (!args.includes('graphql')) return result;
      const data = JSON.parse(result), nodes = data.data.repository.pullRequest.timelineItems.nodes;
      const removal = nodes[0];
      nodes.push(structuredClone(removal), structuredClone(removal));
      if (unknown) nodes.splice(1, 0, { ...structuredClone(removal), ...unknown });
      return JSON.stringify(data);
    });
    const first = await routeMqFailureOnHold(f.options);
    expect(first.recoveryOutcome.status).toBe(unknown ? 'declined' : 'published');
    expect(f.writes()).toHaveLength(unknown ? 0 : 2);
    const second = await routeMqFailureOnHold(f.options);
    expect(second.recoveryOutcome.status).toBe('declined');
    expect(second.reason).toMatch(/operator inspection required/i);
    expect(f.writes()).toHaveLength(unknown ? 0 : 2);
    expect(claim).toHaveBeenCalledTimes(unknown ? 0 : 2);
  }
});

describe('drain MQ failure production adapter', () => {
  it('real failure derives the timeline removal and emits comment plus label once per head', async () => {
    const f = fixture();
    expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: true, reason: expect.any(String) });
    const writes = f.writes();
    expect(writes).toHaveLength(2);
    const comment = writes.find(([, args]) => args[0] === 'pr' && args[1] === 'comment');
    const body = comment[2].input;
    expect(parseMqFailureRoute({ comment: { body, author: { login: 'chalbert' } }, expected: identity }))
      .toMatchObject({ ...identity, failedJobs: ['unit'], testFiles: ['tests/widget.test.mjs'], complete: true, stale: false });
    const runCall = f.exec.mock.calls.find(([, args]) => args.some(arg => arg.includes('/actions/runs?')));
    expect(runCall[1].join(' ')).toContain(`head_sha=${mergeHead}`);
    expect(runCall[1].join(' ')).not.toContain('branch=');
    expect(f.exec.mock.calls.some(([, args]) => args.includes(`repos/${identity.repo}/compare/${identity.head}...${mergeHead}`))).toBe(true);
    expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: false, reason: expect.stringMatching(/already/i) });
    expect(f.writes()).toHaveLength(2);
    expect(f.exec.mock.calls.every(([, , opts]) => Number.isFinite(opts.timeout) && Number.isFinite(opts.maxBuffer))).toBe(true);
  });

  it('job-log reads pass --allow-escape-sequences and an ANSI-colored log still routes with evidence', async () => {
    const f = fixture('ansi log', `${failureLog}\nAssertionError: expected false`);
    expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: true });
    const logCall = f.exec.mock.calls.find(([, args]) => args.some(arg => String(arg).endsWith('/actions/jobs/901/logs')));
    expect(logCall[1]).toContain('--allow-escape-sequences');
    expect(f.exec.mock.results[f.exec.mock.calls.indexOf(logCall)].value).toBe([
      '\u001b[31mFAIL tests/widget.test.mjs > keeps state\u001b[0m',
      '\u001b[31mAssertionError: expected true\u001b[0m',
      '\u001b[31mAssertionError: expected false\u001b[0m',
    ].join('\n'));
    const comment = f.writes().find(([, args]) => args[0] === 'pr' && args[1] === 'comment');
    expect(parseMqFailureRoute({ comment: { body: comment[2].input, author: { login: 'chalbert' } }, expected: identity }))
      .toMatchObject({ failedJobs: ['unit'], testFiles: ['tests/widget.test.mjs'], complete: true });
  });

  it.each(['infra', 'unreadable', 'wrong parent', 'wrong reason', 'missing merge commit', 'wrong run commit',
    'incomplete timeline', 'oversized timeline', 'stale head', 'conflict',
    'unknown labels', 'expired log', 'oversized log', 'oversized runs'])('retains the hold without writes for %s', async mode => {
    const f = fixture(mode);
    expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: false, reason: expect.any(String) });
    expect(f.writes()).toEqual([]);
  });

  it.each(['unknown event', 'unknown reason'])(
    'excludes ineligible timeline history without publication: %s', async mode => {
      const f = fixture(mode);
      expect(await routeMqFailureOnHold(f.options)).toMatchObject({
        routed: false, reason: expect.stringMatching(/operator inspection required/i),
      });
      expect(f.writes()).toEqual([]);
      // These exclusions must win before any Actions evidence read or publication is attempted.
      expect(f.exec.mock.calls.some(([, args]) => args.some(arg => arg.includes('/actions/')))).toBe(false);
    });

  it('dryRun performs no reads, claims or writes and leaves a later real attempt eligible', async () => {
    const f = fixture();
    expect(await routeMqFailureOnHold({ ...f.options, dryRun: true })).toMatchObject({ routed: false, reason: expect.stringMatching(/dry.run/i) });
    expect(f.exec).not.toHaveBeenCalled();
    expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: true });
  });

  it.each(['1', 'true'])('an omitted dryRun inherits DRY_RUN=%s: no reads, claims or writes', async value => {
    const previous = process.env.DRY_RUN;
    process.env.DRY_RUN = value;
    try {
      const f = fixture();
      const { dryRun: _explicit, ...omitted } = f.options; // the fixture passes dryRun:false; here the argument is absent
      expect(await routeMqFailureOnHold(omitted)).toMatchObject({ routed: false, reason: expect.stringMatching(/dry.run/i) });
      expect(f.exec).not.toHaveBeenCalled();
    } finally { if (previous === undefined) delete process.env.DRY_RUN; else process.env.DRY_RUN = previous; }
  });

  it.each([null, { hold: false, line: guard.line }, { hold: true, line: `quoted\n${guard.line}` },
    { hold: true, line: 'mq-same-head-retry: failed_checks' }])('does not read evidence without the precise held guard: %j', async badGuard => {
    const f = fixture();
    expect(await routeMqFailureOnHold({ ...f.options, guard: badGuard })).toMatchObject({ routed: false });
    expect(f.exec).not.toHaveBeenCalled();
  });

  it('throwing IO and throwing log callbacks never escape the best-effort boundary', async () => {
    const f = fixture();
    const result = await routeMqFailureOnHold({ ...f.options,
      io: { forRoute() { throw new Error('broken IO'); } }, log() { throw new Error('broken logger'); } });
    expect(result).toMatchObject({ routed: false, reason: expect.stringMatching(/operator|unreadable|unavailable/i) });
    expect(f.writes()).toEqual([]);
  });

  it('the shared call bound retains the hold with an operator-visible reason', async () => {
    const f = fixture();
    const io = createDrainMqFailureRecoveryIo({ exec: f.exec, ledger: f.options.io.ledger, maxCalls: 2, now: () => 1000, withLock: fn => ({ ran: true, result: fn() }) });
    expect(await routeMqFailureOnHold({ ...f.options, io })).toMatchObject({ routed: false, reason: expect.stringMatching(/operator|evidence|unreadable/i) });
    expect(f.exec.mock.calls.length).toBeLessThanOrEqual(2);
    expect(f.writes()).toEqual([]);
  });
});


describe('drain proven real failure routing', () => {
  it('proven real failure with incomplete paths publishes evidence for the normal fixer', async () => {
    const f = fixture('incomplete test paths');
    expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: true });
    expect(f.writes()).toHaveLength(2);
    const comment = f.writes().find(([, args]) => args[0] === 'pr' && args[1] === 'comment');
    const route = parseMqFailureRoute({ expected: identity, comment: {
      body: comment[2].input, author: { login: 'chalbert' },
    } });
    expect(route).toMatchObject({ ...identity, complete: false, failureProven: true, failedJobs: ['unit'],
      testFiles: ['tests/widget.test.mjs'], assertions: expect.arrayContaining(['FAIL unidentified failing test', 'AssertionError: expected false']) });
    expect(admitMqFailureRoute({ ...identity, route,
      changedFiles: { ...identity, complete: true, files: ['src/unrelated.mjs'] } }))
      .toMatchObject({ kind: 'fix', recoveryAction: 'fix', evidence: { complete: false, failedJobs: ['unit'] } });
  });
});


describe('drain sibling job conclusions', () => {
  it('a cancelled sibling (fail-fast) does not block routing the fully read failed job', async () => {
    const f = fixture('cancelled sibling');
    expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: true });
    expect(f.writes()).toHaveLength(2);
    // Only the failed job's log is read; the cancelled sibling contributes nothing.
    expect(f.exec.mock.calls.some(([, args]) => args.some(arg => String(arg).endsWith('/actions/jobs/902/logs')))).toBe(false);
  });
  it('a timed_out sibling stays incomplete: the collector would skip it, so it can never be proven away', async () => {
    const f = fixture('timed out sibling');
    expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: false });
    expect(f.writes()).toEqual([]);
  });
});

describe('drain production ancestry proof', () => {
  it.each(['real', 'identical ancestor'])('base-SHA branch routes only with positive compare proof: %s', async mode => {
    const f = fixture(mode);
    expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: true });
    expect(f.writes()).toHaveLength(2);
    expect(f.exec.mock.calls.some(([, args]) => args.includes(`repos/${identity.repo}/compare/${identity.head}...${mergeHead}`))).toBe(true);
  });
  it.each(['non-ancestor', 'ancestor lookup throws', 'ancestor unknown', 'ancestor behind'])(
    'unverified compare evidence cannot publish a route: %s', async mode => {
      const f = fixture(mode);
      expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: false });
      expect(f.writes()).toEqual([]);
    });
});


it('claims once per head and rechecks before each publication', async () => {
  for (const failure of ['none', 'comment', 'label', 'move before comment', 'move before label', 'unknown labels']) {
    let claimed = false, liveReads = 0;
    const ledger = { claim: vi.fn(async () => { if (claimed) return { claimed: false }; claimed = true; return { claimed: true }; }) };
    const event = { __typename: 'RemovedFromMergeQueueEvent', reason: 'failed_checks', createdAt: '2026-11-28T18:00:00Z', beforeCommit: {
      oid: mergeHead, parents: { nodes: [{ oid: 'c'.repeat(40) }, { oid: identity.head }] } } };
    const io = { ledger, assertRequiredChecks: vi.fn(() => {}),
      readTimeline: vi.fn(async () => ({ nodes: [event, { __typename: 'AddedToMergeQueueEvent' }, event,
        { __typename: 'AddedToMergeQueueEvent' }, event], hasPreviousPage: false })),
      readPr: vi.fn(async () => ({ headRefOid: (++liveReads >= (failure === 'move before comment' ? 2 : 3)
        && failure.startsWith('move')) ? 'f'.repeat(40) : identity.head, mergeStateStatus: 'UNSTABLE', baseRefName: 'main' })),
      collectEvidence: vi.fn(async () => ({ failedJobs: ['soak'], testFiles: ['scripts/conveyor/soak/a.test.mjs'],
        assertions: ['FAIL scripts/conveyor/soak/a.test.mjs > case', 'AssertionError: expected true'], complete: true })),
      readLabels: vi.fn(async () => ({ head: identity.head, labels: [], complete: failure !== 'unknown labels' })),
      postComment: vi.fn(async () => { if (failure === 'comment') throw Error('comment failed'); return { ok: true }; }),
      addLabel: vi.fn(async () => { if (failure === 'label') throw Error('label failed'); return { ok: true }; }),
    };
    const options = { ...identity, guard: { ...guard, cause: 'head-failed' }, io, dryRun: false, now: () => 1000, log: vi.fn() };
    const result = await routeMqFailureOnHold(options);
    expect(result.recoveryOutcome).toEqual({ version: 1, head: identity.head, status: failure === 'none' ? 'published' : failure === 'unknown labels' ? 'declined' : 'partial' });
    expect(io.postComment).toHaveBeenCalledTimes(['unknown labels', 'move before comment'].includes(failure) ? 0 : 1);
    expect(io.addLabel).toHaveBeenCalledTimes(['none', 'label'].includes(failure) ? 1 : 0);
    const before = io.postComment.mock.calls.length;
    liveReads = 0;
    expect((await routeMqFailureOnHold(options)).recoveryOutcome.status).toBe('declined');
    expect(io.postComment).toHaveBeenCalledTimes(before);
    expect(claimed).toBe(failure !== 'unknown labels');
  }
});


it.each(['repeated matching removal', 'retry exhausted'])('routes proven failures despite queue retry history: %s', async mode => {
  const f = fixture(mode);
  expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: true, recoveryOutcome: { status: 'published' } });
  expect(f.writes()).toHaveLength(2);
});


it('selects the latest removal group and permits a new head after a consumed claim', async () => {
  const f = fixture('repeated matching removal');
  const replacement = 'e'.repeat(40), newHead = 'f'.repeat(40);
  let activeHead = identity.head;
  const base = f.exec.getMockImplementation();
  f.exec.mockImplementation((file, args, options) => {
    const result = base(file, args, options);
    if (args.includes('graphql')) {
      const data = JSON.parse(result), events = data.data.repository.pullRequest.timelineItems.nodes;
      events[0].createdAt = '2026-11-28T20:00:00Z';
      events[1].createdAt = '2026-11-01T00:00:00Z'; // order, not dates
      events[1].beforeCommit.oid = replacement;
      for (const event of events) event.beforeCommit.parents.nodes[1].oid = activeHead;
      return JSON.stringify(data);
    }
    if (args[0] === 'pr' && args[1] === 'view') return JSON.stringify({ ...JSON.parse(result), headRefOid: activeHead });
    if (args.some(a => a.includes('/actions/runs?'))) return JSON.stringify({ total_count: 1, workflow_runs: [{ id: 701,
      event: 'merge_group', head_sha: replacement, head_branch: `gh-readonly-queue/main/pr-42-${activeHead}`, conclusion: 'failure' }] });
    return result;
  });
  expect((await routeMqFailureOnHold(f.options)).recoveryOutcome.status).toBe('published');
  expect(f.exec.mock.calls.find(([, a]) => a.some(x => x.includes('/actions/runs?')))[1].join(' ')).toContain(`head_sha=${replacement}`);
  expect((await routeMqFailureOnHold(f.options)).recoveryOutcome.status).toBe('declined');
  expect(f.writes()).toHaveLength(2);
  activeHead = newHead;
  expect((await routeMqFailureOnHold({ ...f.options, head: newHead })).recoveryOutcome.status).toBe('published');
  expect(f.writes()).toHaveLength(4);
});


it.each(['comment', 'label'])('production publication rechecks head inside the lock before %s', async phase => {
  const f = fixture(), base = f.exec.getMockImplementation();
  let locked = false, publicationReads = 0;
  f.exec.mockImplementation((file, args, options) => {
    if (args.includes('POST') || (args[0] === 'pr' && args[1] === 'comment')) expect(locked).toBe(true);
    const result = base(file, args, options);
    if (args.includes('headRefOid,mergeStateStatus,baseRefName,labels')) {
      expect(locked).toBe(true);
      if (++publicationReads === (phase === 'comment' ? 1 : 2)) return JSON.stringify({ ...JSON.parse(result), headRefOid: 'f'.repeat(40) });
    }
    return result;
  });
  const io = createDrainMqFailureRecoveryIo({ exec: f.exec, ledger: f.options.io.ledger, now: () => 1000,
    withLock: fn => { locked = true; try { return { ran: true, result: fn() }; } finally { locked = false; } } });
  expect((await routeMqFailureOnHold({ ...f.options, io })).recoveryOutcome.status).toBe('partial');
  expect(f.writes()).toHaveLength(phase === 'comment' ? 0 : 1);
  publicationReads = 0;
  expect((await routeMqFailureOnHold({ ...f.options, io })).recoveryOutcome.status).toBe('declined');
  expect(f.writes()).toHaveLength(phase === 'comment' ? 0 : 1);
});


it('passes measured completeness, live merge state and spent retries to the lower contract', async () => {
  const f = fixture('retry exhausted'), base = f.exec.getMockImplementation();
  f.exec.mockImplementation((file, args, opts) => {
    if (args.includes('--required')) return JSON.stringify([{ name: 'test', bucket: 'pass' }]);
    const result = base(file, args, opts);
    if (args.includes('graphql')) {
      const data = JSON.parse(result), nodes = data.data.repository.pullRequest.timelineItems.nodes;
      nodes.push({ __typename: 'AddedToMergeQueueEvent' });
      return JSON.stringify(data);
    }
    if (args[0] === 'pr' && args[1] === 'view') return JSON.stringify({ ...JSON.parse(result), mergeStateStatus: 'UNSTABLE' });
    return result;
  });
  const contract = vi.spyOn(recoveryContract, 'drainMqFailureRecovery');
  try {
    expect((await routeMqFailureOnHold(f.options)).recoveryOutcome.status).toBe('published');
    expect(contract).toHaveBeenCalledWith(expect.objectContaining({ hold: {
      reason: 'mq-same-head-failed', historyComplete: true, mergeState: 'UNSTABLE', retriesExhausted: true,
    } }));
  } finally { contract.mockRestore(); }
});


it('unconfirmed label response consumes the attempt and retains operator inspection', async () => {
  const f = fixture(), base = f.exec.getMockImplementation();
  f.exec.mockImplementation((file, args, opts) => {
    const result = base(file, args, opts);
    return args.includes('POST') ? '[]' : result;
  });
  expect((await routeMqFailureOnHold(f.options)).recoveryOutcome.status).toBe('partial');
  expect((await routeMqFailureOnHold(f.options)).recoveryOutcome.status).toBe('declined');
  expect(f.writes()).toHaveLength(2);
});


it('adds a recovery label removed before the locked comment publication', async () => {
  const f = fixture(), base = f.exec.getMockImplementation();
  f.exec.mockImplementation((file, args, opts) => {
    const result = base(file, args, opts);
    if (args.includes('headRefOid,labels')) return JSON.stringify({ ...JSON.parse(result), labels: [{ name: 'mq-failure-recovery' }] });
    return result;
  });
  expect((await routeMqFailureOnHold(f.options)).recoveryOutcome.status).toBe('published');
  expect(f.writes()).toHaveLength(2);
});
