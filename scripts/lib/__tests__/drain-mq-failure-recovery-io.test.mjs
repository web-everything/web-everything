import { describe, expect, it, vi } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDrainMqFailureRecoveryIo, routeMqFailureOnHold } from '../drain-mq-failure-recovery-io.mjs';
import { acquireGhSlotSync, releaseGhSlotSync, execFileSyncThrottled } from '../gh-throttle.mjs';
import { createMqFailureLedger } from '../mq-failure-ledger.mjs';
import { parseMqFailureRoute } from '../mq-failure-route.mjs';
import { admitMqFailureRoute } from '../../conveyor/mq-failure-intake.mjs';

const identity = { repo: 'acme/web', pr: 42, head: 'a'.repeat(40) };
const mergeHead = 'b'.repeat(40);
const branch = `gh-readonly-queue/main/pr-${identity.pr}-${'c'.repeat(40)}`;
const guard = { hold: true, line: `mq-same-head-failed: #42 head ${identity.head} — failed_checks` };
const failureLog = 'FAIL tests/widget.test.mjs > keeps state\nAssertionError: expected true';
function fixture(mode = 'real', jobLog = failureLog, caseIdentity = identity) {
  const identity = caseIdentity;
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
      mergeStateStatus: mode === 'conflict' ? 'DIRTY' : 'CLEAN', baseRefName: 'main', state: 'OPEN', isDraft: false,
      labels: mode === 'unknown labels' ? null : [{ name: 'ready-to-merge' }] });
    const endpoint = args.find(arg => arg.startsWith(`repos/${identity.repo}/`));
    if (args[0] === 'pr' && args[1] === 'comment') { expect(typeof options.input).toBe('string'); return ''; }
    if (args.includes('POST')) {
      const payload = JSON.parse(options.input);
      if (endpoint.endsWith('/labels')) { expect(payload.labels).toEqual(['mq-failure-recovery']); return '[]'; }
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
  const io = createDrainMqFailureRecoveryIo({ exec, ledger });
  const log = vi.fn();
  const options = { ...identity, guard, dryRun: false, log, io, authorize: () => true };
  return { options, exec, log, writes: () => exec.mock.calls.filter(([, args]) => args.includes('POST') || (args[0] === 'pr' && args[1] === 'comment')) };
}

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
    'incomplete timeline', 'oversized timeline', 'retry exhausted', 'stale head', 'conflict',
    'unknown labels', 'expired log', 'oversized log', 'oversized runs'])('retains the hold without writes for %s', async mode => {
    const f = fixture(mode);
    expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: false, reason: expect.any(String) });
    expect(f.writes()).toEqual([]);
  });

  it.each(['unknown event', 'unknown reason', 'repeated matching removal'])(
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
    const io = createDrainMqFailureRecoveryIo({ exec: f.exec, maxCalls: 2 });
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


// Every route effect is injected. No live ledger, clock, checkout or subprocess is consulted.
function orderedFixture({ mutate = () => {}, recoveryLabel = false } = {}) {
  const base = fixture();
  const order = [], claims = new Set();
  const live = { headRefOid: identity.head, mergeStateStatus: 'CLEAN', baseRefName: 'main', state: 'OPEN', isDraft: false };
  const labeled = { complete: true, head: identity.head, labels: ['ready-to-merge', ...(recoveryLabel ? ['mq-failure-recovery'] : [])] };
  const effect = (name, fn) => vi.fn(async (...args) => { order.push(name); return fn(...args); });
  const io = {
    readTimeline: effect('timeline', args => base.options.io.readTimeline(args)),
    readPr: effect('readPr', () => structuredClone(live)),
    readLabels: effect('readLabels', () => structuredClone(labeled)),
    collectEvidence: effect('evidence', args => base.options.io.collectEvidence(args)),
    ledger: { claim: effect('claim', args => {
      const key = JSON.stringify(args);
      if (claims.has(key)) return { claimed: false };
      claims.add(key); return { claimed: true };
    }) },
    postComment: effect('comment', () => ({ ok: true })),
    addLabel: effect('label', () => ({ ok: true })),
  };
  let stage = 0;
  const authorize = effect('authorize', () => mutate(['A0', 'W1', 'W2'][stage++], { live, labeled, order }) ?? true);
  const options = { ...base.options, io, authorize };
  const counts = () => ({ authorize: authorize.mock.calls.length, timeline: io.readTimeline.mock.calls.length,
    pr: io.readPr.mock.calls.length, labels: io.readLabels.mock.calls.length, evidence: io.collectEvidence.mock.calls.length,
    claim: io.ledger.claim.mock.calls.length, retained: claims.size,
    comments: io.postComment.mock.calls.length, writes: io.addLabel.mock.calls.length });
  return { options, io, order, counts, claims, live, labeled, authorize, log: base.log,
    run: () => routeMqFailureOnHold(options) };
}
const beforeClaim = { timeline: 1, pr: 1, labels: 1, evidence: 1, claim: 1, retained: 1 };
const authorizationRefusal = stage => stage === 'A0'
  ? { authorize: 1, timeline: 0, pr: 0, labels: 0, evidence: 0, claim: 0, retained: 0, comments: 0, writes: 0 }
  : { ...beforeClaim, authorize: stage === 'W1' ? 2 : 3, pr: stage === 'W1' ? 1 : 2,
    labels: stage === 'W1' ? 1 : 2, comments: stage === 'W1' ? 0 : 1, writes: 0 };

describe('authorized first-failure writes', () => {
  it('blocking label added during authorization prevents the comment', async () => {
    const f = orderedFixture({ mutate(stage, { labeled }) {
      if (stage === 'W1') labeled.labels.push('review:changes');
    } });
    expect(await f.run()).toMatchObject({ routed: false, reason: expect.stringContaining('attempt consumed') });
    expect(f.counts()).toEqual({ ...beforeClaim, authorize: 2, pr: 2, labels: 2, comments: 0, writes: 0 });
    expect(f.order).toEqual(['authorize', 'timeline', 'readPr', 'evidence', 'readLabels', 'claim', 'authorize', 'readPr', 'readLabels']);
    expect(f.log).toHaveBeenCalledWith(expect.stringContaining('operator inspection required'));
  });

  it('live head or state change during authorization prevents each write', async () => {
    for (const stage of ['W1', 'W2']) {
      const f = orderedFixture({ mutate(at, { live }) {
        if (at === stage) { if (stage === 'W1') live.headRefOid = 'd'.repeat(40); else live.mergeStateStatus = 'UNSTABLE'; }
      } });
      expect(await f.run()).toMatchObject({ routed: false });
      expect(f.counts()).toEqual({ ...authorizationRefusal(stage), pr: stage === 'W1' ? 2 : 3 });
      expect(f.log).toHaveBeenCalledWith(expect.stringContaining('attempt consumed'));
    }
  });

  it('final live checks immediately precede each write', async () => {
    const f = orderedFixture();
    expect(await f.run()).toMatchObject({ routed: true });
    expect(f.order).toEqual(['authorize', 'timeline', 'readPr', 'evidence', 'readLabels', 'claim',
      'authorize', 'readPr', 'readLabels', 'comment', 'authorize', 'readPr', 'readLabels', 'label']);
    expect(f.counts()).toEqual({ ...beforeClaim, authorize: 3, pr: 3, labels: 3, comments: 1, writes: 1 });
  });

  it.each([undefined, null, true, 'allow'])('missing or non-function authorize declines before any read: %s', async authorize => {
    const f = orderedFixture();
    expect(await routeMqFailureOnHold({ ...f.options, authorize })).toMatchObject({ routed: false, reason: expect.stringMatching(/authoriz/i) });
    expect(f.counts()).toEqual({ ...authorizationRefusal('A0'), authorize: 0 });
  });

  it.each([false, true])('authorization is rechecked before the comment and, when the label is absent, before the label (%s)', async recoveryLabel => {
    const f = orderedFixture({ recoveryLabel });
    expect(await f.run()).toMatchObject({ routed: true });
    expect(f.counts()).toEqual({ ...beforeClaim, authorize: recoveryLabel ? 2 : 3,
      pr: recoveryLabel ? 2 : 3, labels: recoveryLabel ? 2 : 3, comments: 1, writes: recoveryLabel ? 0 : 1 });
  });

  it.each(['A0', 'W1', 'W2'].flatMap(stage => ['throws', 'false', 'undefined', 'null', 'truthy'].map(value => [stage, value])))(
    'authorization throws or returns non-boolean at A0 W1 W2: %s %s', async (stage, value) => {
      const f = orderedFixture();
      let call = 0;
      f.authorize.mockImplementation(async () => {
        if (['A0', 'W1', 'W2'][call++] !== stage) return true;
        if (value === 'throws') throw new Error('fixture authorization unavailable');
        return { false: false, undefined: undefined, null: null, truthy: 'true' }[value];
      });
      expect(await f.run()).toMatchObject({ routed: false });
      expect(f.counts()).toEqual(authorizationRefusal(stage));
      expect(f.log).toHaveBeenCalledWith(expect.stringMatching(stage === 'A0' ? /authoriz/i : /attempt consumed/));
    });

  it.each(['W1', 'W2'].flatMap(stage => ['closed', 'draft', 'retargeted', 'missing state', 'missing draft', 'head moved', 'UNSTABLE', 'unreadable PR'].map(kind => [stage, kind])))(
    'closed draft or retargeted PR refuses each write: %s %s', async (stage, kind) => {
      const f = orderedFixture({ mutate(at, { live }) {
        if (at !== stage) return;
        if (kind === 'closed') live.state = 'CLOSED';
        if (kind === 'draft') live.isDraft = true;
        if (kind === 'retargeted') live.baseRefName = 'release';
        if (kind === 'missing state') delete live.state;
        if (kind === 'missing draft') delete live.isDraft;
        if (kind === 'head moved') live.headRefOid = 'e'.repeat(40);
        if (kind === 'UNSTABLE') live.mergeStateStatus = 'UNSTABLE';
        if (kind === 'unreadable PR') f.io.readPr.mockRejectedValueOnce(new Error('unreadable PR'));
      } });
      expect(await f.run()).toMatchObject({ routed: false });
      expect(f.counts()).toEqual({ ...authorizationRefusal(stage), pr: stage === 'W1' ? 2 : 3 });
    });

  it.each(['W1', 'W2'].flatMap(stage => ['incomplete', 'wrong head', 'malformed', 'unreadable', 'review:changes', 'review:human', 'review:pending', 'red-team:pending', 'red-team:blocked', 'ready removed'].map(kind => [stage, kind])))(
    'incomplete or wrong-head labels refuse each write: %s %s', async (stage, kind) => {
      const f = orderedFixture({ mutate(at, { labeled }) {
        if (at !== stage) return;
        if (kind === 'incomplete') labeled.complete = false;
        else if (kind === 'wrong head') labeled.head = 'e'.repeat(40);
        else if (kind === 'malformed') labeled.labels = [null];
        else if (kind === 'unreadable') f.io.readLabels.mockRejectedValueOnce(new Error('labels unavailable'));
        else if (kind === 'ready removed') labeled.labels = [];
        else labeled.labels.push(kind);
      } });
      expect(await f.run()).toMatchObject({ routed: false });
      expect(f.counts()).toEqual({ ...authorizationRefusal(stage), pr: stage === 'W1' ? 2 : 3, labels: stage === 'W1' ? 2 : 3 });
    });

  it('blocking label arrives during W2', async () => {
    const f = orderedFixture({ mutate(at, { labeled }) { if (at === 'W2') labeled.labels.push('review:changes'); } });
    expect(await f.run()).toMatchObject({ routed: false });
    expect(f.counts()).toEqual({ ...beforeClaim, authorize: 3, pr: 3, labels: 3, comments: 1, writes: 0 });
  });

  it('route requests use main\'s bounded request with no deadline layer', () => {
    const exec = vi.fn(() => JSON.stringify({ headRefOid: identity.head, labels: [] }));
    const io = createDrainMqFailureRecoveryIo({ exec, ledger: {} });
    for (let index = 0; index < 128; index++) io.readLabels(identity);
    expect(() => io.readLabels(identity)).toThrow('MQ evidence call bound reached; operator inspection required');
    expect(exec).toHaveBeenCalledTimes(128);
    for (const [, , options] of exec.mock.calls) {
      expect(options).toMatchObject({ timeout: 30000, maxBuffer: 1024 * 1024, throttle: { maxAttempts: 1 } });
      expect(options).not.toHaveProperty('deadline');
      expect(options).not.toHaveProperty('onExpiry');
    }
  });

  it('adapter rejects a hold that is not the plain first failure', async () => {
    const f = fixture('retry exhausted');
    expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: false });
    expect(f.exec.mock.calls).toHaveLength(1);
    expect(f.writes()).toHaveLength(0);
  });
  it('adapter rejects two head-bound failed_checks removals', async () => {
    const f = fixture('repeated matching removal');
    expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: false });
    expect(f.exec.mock.calls).toHaveLength(1);
    expect(f.writes()).toHaveLength(0);
  });
  it.each(['first read', 'write recheck'])('adapter rejects UNSTABLE at first read and at the write recheck: %s', async when => {
    const f = orderedFixture({ mutate(at, { live }) {
      if (at === (when === 'first read' ? 'A0' : 'W1')) live.mergeStateStatus = 'UNSTABLE';
    } });
    expect(await f.run()).toMatchObject({ routed: false });
    expect(f.counts()).toEqual(when === 'first read'
      ? { authorize: 1, timeline: 1, pr: 1, labels: 0, evidence: 0, claim: 0, retained: 0, comments: 0, writes: 0 }
      : { ...authorizationRefusal('W1'), pr: 2 });
  });
  it('second pass at H makes no publication', async () => {
    const f = orderedFixture();
    expect(await f.run()).toMatchObject({ routed: true });
    expect(await f.run()).toMatchObject({ routed: false, reason: 'Already routed this head' });
    expect(f.counts()).toEqual({ authorize: 4, timeline: 2, pr: 4, labels: 4, evidence: 2, claim: 2, retained: 1, comments: 1, writes: 1 });
  });
});


it('route requests reject the 129th call and preserve the timeline timeout override', () => {
  const f = fixture();
  const io = createDrainMqFailureRecoveryIo({ exec: f.exec, ledger: f.options.io.ledger });
  io.readTimeline(identity);
  for (let call = 1; call < 128; call++) io.readLabels(identity);
  expect(() => io.readLabels(identity)).toThrow('MQ evidence call bound reached; operator inspection required');
  expect(f.exec).toHaveBeenCalledTimes(128);
  for (const [, args, opts] of f.exec.mock.calls) {
    expect(opts.timeout).toBe(args.includes('graphql') ? 60000 : 30000);
    expect(opts.throttle.maxAttempts).toBe(1);
  }
});

it('same-head UNSTABLE during write throttle wait prevents publication and fixer dispatch', async () => {
  const root = mkdtempSync(join(tmpdir(), 'mq-route-throttle-'));
  const previous = process.env;
  const cwd = vi.spyOn(process, 'cwd').mockReturnValue(root);
  try {
    writeFileSync(join(root, 'preferences.json'), '{}');
    process.env = { VITEST: 'true', HOME: root, TMPDIR: root, WE_GH_THROTTLE_COST_HEADERS: '0', WE_PLATFORM_PREFERENCES_FILE: join(root, 'preferences.json') };
    const routedIdentity = { ...identity, repo: 'web-everything/web-everything' };
    const f = fixture('real', failureLog, routedIdentity), baseExec = f.exec.getMockImplementation();
    let state = 'CLEAN', comment;
    const lockRoot = join(root, 'throttle');
    expect(acquireGhSlotSync({ lockRoot, cap: 1, owner: 'occupied' }).ok).toBe(true);
    const waited = vi.fn(() => {
      expect(state).toBe('CLEAN');
      state = 'UNSTABLE';
      releaseGhSlotSync({ lockRoot, cap: 1, owner: 'occupied' });
    });
    const exec = vi.fn((file, args, opts) => {
      if (args[0] === 'pr' && args[1] === 'view') {
        const live = JSON.parse(baseExec(file, args, opts)); live.mergeStateStatus = state;
        return JSON.stringify(live);
      }
      if (args[0] === 'pr' && args[1] === 'comment') {
        return execFileSyncThrottled(file, args, { ...opts, throttle: { ...opts.throttle,
          lockRoot, cap: 1, sleep: waited,
          execFileSync: (_file, argv, options) => { comment = options.input; return baseExec(file, argv, options); },
        } });
      }
      return baseExec(file, args, opts);
    });
    const io = createDrainMqFailureRecoveryIo({ exec, ledger: f.options.io.ledger });
    expect(await routeMqFailureOnHold({ ...f.options, repo: routedIdentity.repo, io })).toMatchObject({ routed: false });
    expect(waited).toHaveBeenCalledTimes(1);
    expect(state).toBe('UNSTABLE');
    expect(comment).toBeUndefined();
    // A refused write releases its slot and retains the spent recovery claim.
    expect(acquireGhSlotSync({ lockRoot, cap: 1, owner: 'after-refusal' }).ok).toBe(true);
    releaseGhSlotSync({ lockRoot, cap: 1, owner: 'after-refusal' });
    expect(await routeMqFailureOnHold({ ...f.options, repo: routedIdentity.repo, io }))
      .toMatchObject({ routed: false });
    expect(exec.mock.calls.filter(([, args]) => args.includes('POST'))).toHaveLength(0);
    const { planReconcile } = await import('../../conveyor/reconcile-core.mjs');
    const plan = planReconcile({ repo: 'we', now: 1800000000000, agents: [], durableCounts: {}, prs: [{
      number: 42, state: 'OPEN', isDraft: false, headRefOid: identity.head, headRefName: 'lane/fixture',
      labels: [{ name: 'review:accepted' }, { name: 'ready-to-merge' }], mergeStateStatus: state,
      statusCheckRollup: [{ name: 'test', status: 'completed', conclusion: 'success' }],
      comments: comment ? [{ body: comment, author: { login: 'chalbert' } }] : [], files: [{ path: 'src/unrelated.mjs' }], filesComplete: true,
    }] });
    expect(plan.dispatch).toEqual([]);
  } finally { process.env = previous; cwd.mockRestore(); rmSync(root, { recursive: true, force: true }); }
});
