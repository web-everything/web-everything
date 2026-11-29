import { describe, expect, it, vi } from 'vitest';
import { createDrainMqFailureRecoveryIo, routeMqFailureOnHold } from '../drain-mq-failure-recovery-io.mjs';
import { createMqFailureLedger } from '../mq-failure-ledger.mjs';
import { parseMqFailureRoute } from '../mq-failure-route.mjs';
import { admitMqFailureRoute } from '../../conveyor/mq-failure-intake.mjs';

const identity = { repo: 'acme/web', pr: 42, head: 'a'.repeat(40) };
const mergeHead = 'b'.repeat(40);
const branch = `gh-readonly-queue/main/pr-${identity.pr}-${'c'.repeat(40)}`;
const guard = { hold: true, line: `mq-same-head-failed: #42 head ${identity.head} — failed_checks` };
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
  const io = createDrainMqFailureRecoveryIo({ exec, ledger, now: () => 1000 });
  const log = vi.fn();
  const options = { ...identity, guard, dryRun: false, log, io, authorize: () => true, now: () => 1000 };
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

// All ports and the clock are private to each scenario; no host or checkout reads.
function boundaryFixture() {
  const base = fixture();
  let time = 1000;
  const io = {
    readTimeline: vi.fn(base.options.io.readTimeline), readPr: vi.fn(base.options.io.readPr),
    collectEvidence: vi.fn(base.options.io.collectEvidence), readLabels: vi.fn(base.options.io.readLabels),
    postComment: vi.fn(base.options.io.postComment), addLabel: vi.fn(base.options.io.addLabel),
    ledger: { claim: vi.fn(base.options.io.ledger.claim) },
  };
  const authorize = vi.fn(() => true);
  return { ...base, io, authorize, expire: () => { time = 2000; },
    options: { ...base.options, io, authorize, now: () => time, deadline: 2000 } };
}
const refused = [undefined, null, 1, 'true', false, 'throws'];
const authResult = value => { if (value === 'throws') throw Error('authorization unreadable'); return value; };
const invalidLive = [
  ['closed', { state: 'CLOSED' }], ['draft', { isDraft: true }],
  ['missing state', { state: undefined }], ['missing draft', { isDraft: undefined }],
  ['moved head', { headRefOid: 'd'.repeat(40) }], ['wrong base', { baseRefName: 'other' }],
];
const invalidLabels = [
  ...['review:changes', 'review:pending', 'review:human', 'red-team:blocked', 'red-team:pending'].map(label =>
    [label, { labels: ['ready-to-merge', label], complete: true, head: identity.head }]),
  ['missing ready-to-merge', { labels: ['review:accepted'], complete: true, head: identity.head }],
  ['malformed labels', { labels: ['ready-to-merge', {}], complete: true, head: identity.head }],
  ['incomplete labels', { labels: ['ready-to-merge'], complete: false, head: identity.head }],
  ['missing labels', { complete: true, head: identity.head }],
  ['oversized labels', { labels: ['ready-to-merge', ...Array.from({ length: 99 }, (_, n) => `label-${n}`)], complete: true, head: identity.head }],
  ['duplicate labels', { labels: ['ready-to-merge', 'ready-to-merge'], complete: true, head: identity.head }],
  ['changed label head', { labels: ['ready-to-merge'], complete: true, head: 'd'.repeat(40) }],
];

describe('route authorization and live publication boundaries', () => {
  it.each([undefined, null, true, 1, 'authorize'])('missing or non-function authorize declines before any read: %s', async authorize => {
    const f = boundaryFixture();
    expect(await routeMqFailureOnHold({ ...f.options, authorize })).toEqual({ routed: false,
      reason: 'Authorization refused or unreadable; operator inspection required' });
    expect(f.exec).not.toHaveBeenCalled(); expect(f.io.ledger.claim).not.toHaveBeenCalled();
  });
  it.each(refused)('A0 refuses strictly: %s', async value => {
    const f = boundaryFixture(); f.authorize.mockImplementation(() => authResult(value));
    expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: false, reason: expect.stringMatching(/Authorization refused/) });
    expect(f.exec).not.toHaveBeenCalled(); expect(f.io.ledger.claim).not.toHaveBeenCalled();
  });
  for (const stage of [1, 2]) {
    it.each(refused)(`authorization is rechecked at W${stage}: %s`, async value => {
      const f = boundaryFixture();
      f.authorize.mockImplementationOnce(() => true);
      if (stage === 2) f.authorize.mockImplementationOnce(() => true);
      f.authorize.mockImplementation(() => authResult(value));
      expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: false, reason: expect.stringMatching(/attempt consumed/) });
      expect(f.io.ledger.claim).toHaveBeenCalledTimes(1);
      expect(f.io.postComment).toHaveBeenCalledTimes(stage - 1); expect(f.io.addLabel).not.toHaveBeenCalled();
      expect((await f.io.ledger.claim({ ...identity, kind: 'route' })).claimed).toBe(false);
    });
  }
  it('authorization is rechecked before the comment and, when the label is absent, before the label', async () => {
    const f = boundaryFixture(); expect((await routeMqFailureOnHold(f.options)).routed).toBe(true);
    expect(f.authorize).toHaveBeenCalledTimes(3);
    expect(f.io.readPr).toHaveBeenCalledTimes(3); expect(f.io.readLabels).toHaveBeenCalledTimes(3);
  });
  it('label already present skips W2 and the label write', async () => {
    const f = boundaryFixture(); f.io.readLabels.mockResolvedValue({ head: identity.head, complete: true, labels: ['ready-to-merge', 'mq-failure-recovery'] });
    expect((await routeMqFailureOnHold(f.options)).routed).toBe(true);
    expect(f.authorize).toHaveBeenCalledTimes(2); expect(f.io.addLabel).not.toHaveBeenCalled();
  });
  for (const boundary of [0, 1, 2]) {
    it.each(invalidLive)(`live gate ${boundary} rejects %s`, async (_name, patch) => {
      const f = boundaryFixture(), original = f.io.readPr.getMockImplementation();
      let reads = 0;
      f.io.readPr.mockImplementation(async args => ({ ...await original(args), ...(reads++ === boundary ? patch : {}) }));
      expect((await routeMqFailureOnHold(f.options)).routed).toBe(false);
      expect(f.io.ledger.claim).toHaveBeenCalledTimes(boundary === 0 ? 0 : 1);
      expect(f.io.postComment).toHaveBeenCalledTimes(boundary === 2 ? 1 : 0); expect(f.io.addLabel).not.toHaveBeenCalled();
      if (boundary) expect((await f.io.ledger.claim({ ...identity, kind: 'route' })).claimed).toBe(false);
    });
    it.each(invalidLabels)(`label gate ${boundary} rejects %s`, async (_name, labels) => {
      const f = boundaryFixture(), original = f.io.readLabels.getMockImplementation();
      let reads = 0;
      f.io.readLabels.mockImplementation(args => reads++ === boundary ? labels : original(args));
      expect((await routeMqFailureOnHold(f.options)).routed).toBe(false);
      expect(f.io.ledger.claim).toHaveBeenCalledTimes(boundary === 0 ? 0 : 1);
      expect(f.io.postComment).toHaveBeenCalledTimes(boundary === 2 ? 1 : 0); expect(f.io.addLabel).not.toHaveBeenCalled();
      if (boundary) expect((await f.io.ledger.claim({ ...identity, kind: 'route' })).claimed).toBe(false);
    });
  }
  it('adapter rejects a hold that is not the plain first failure', async () => {
    const f = boundaryFixture(), t = await f.io.readTimeline(identity);
    t.nodes.push({ __typename: 'AddedToMergeQueueEvent', createdAt: '2026-11-08T10:01:00Z' },
      { __typename: 'RemovedFromMergeQueueEvent', reason: 'manual', createdAt: '2026-11-08T10:02:00Z' });
    f.io.readTimeline.mockResolvedValue(t);
    expect((await routeMqFailureOnHold(f.options)).routed).toBe(false); expect(f.io.readPr).not.toHaveBeenCalled();
  });
  it('adapter rejects two head-bound failed_checks removals', async () => {
    const f = fixture('repeated matching removal'); expect((await routeMqFailureOnHold(f.options)).routed).toBe(false);
    expect(f.exec.mock.calls.some(([, a]) => a[0] === 'pr')).toBe(false);
  });
  it.each([0, 1, 2])('adapter rejects UNSTABLE at live read %s', async boundary => {
    const f = boundaryFixture(), original = f.io.readPr.getMockImplementation(); let reads = 0;
    f.io.readPr.mockImplementation(async args => ({ ...await original(args), ...(reads++ === boundary ? { mergeStateStatus: 'UNSTABLE' } : {}) }));
    expect((await routeMqFailureOnHold(f.options)).routed).toBe(false);
    expect(f.io.ledger.claim).toHaveBeenCalledTimes(boundary === 0 ? 0 : 1);
    expect(f.io.postComment).toHaveBeenCalledTimes(boundary === 2 ? 1 : 0); expect(f.io.addLabel).not.toHaveBeenCalled();
      if (boundary) expect((await f.io.ledger.claim({ ...identity, kind: 'route' })).claimed).toBe(false);
  });
  it('second pass at H makes no publication', async () => {
    const f = boundaryFixture(); await routeMqFailureOnHold(f.options);
    expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: false, reason: expect.stringMatching(/Already/) });
    expect(f.writes()).toHaveLength(2);
  });
});

describe('route step deadlines', () => {
  for (const [name, expireAfter, comments, claimed] of [
    ['timeout before evidence', 'readPr', 0, false], ['timeout before labels', 'collectEvidence', 0, false],
    ['timeout before claim', 'readLabels', 0, false], ['timeout at W1', 'claim', 0, true], ['timeout at W2', 'postComment', 1, true],
  ]) it(name, async () => {
    const f = boundaryFixture(), target = expireAfter === 'claim' ? f.io.ledger : f.io;
    const original = target[expireAfter].getMockImplementation();
    target[expireAfter].mockImplementation(async args => { const result = await original(args); f.expire(); return result; });
    expect(await routeMqFailureOnHold(f.options)).toEqual({ routed: false, reason: claimed ? 'timeout; attempt consumed, operator inspection required' : 'timeout' });
    expect(f.io.ledger.claim).toHaveBeenCalledTimes(claimed ? 1 : 0);
    expect(f.io.postComment).toHaveBeenCalledTimes(comments); expect(f.io.addLabel).not.toHaveBeenCalled();
    if (expireAfter === 'readPr') { expect(f.io.collectEvidence).not.toHaveBeenCalled(); expect(f.io.readLabels).not.toHaveBeenCalled(); }
    if (expireAfter === 'collectEvidence') expect(f.io.readLabels).not.toHaveBeenCalled();
    if (claimed) expect((await f.io.ledger.claim({ ...identity, kind: 'route' })).claimed).toBe(false);
  });
  it.each([0, 1, 2])('late authorization at A0/W1/W2 %s is expiry', async stage => {
    const f = boundaryFixture(); let count = 0;
    f.authorize.mockImplementation(() => { if (count++ === stage) f.expire(); return true; });
    expect(await routeMqFailureOnHold(f.options)).toEqual({ routed: false, reason: stage ? 'timeout; attempt consumed, operator inspection required' : 'timeout' });
    expect(f.io.ledger.claim).toHaveBeenCalledTimes(stage ? 1 : 0);
    expect(f.io.postComment).toHaveBeenCalledTimes(stage === 2 ? 1 : 0); expect(f.io.addLabel).not.toHaveBeenCalled();
  });
  it('deadline expiry during nested authorization reads or before the claim prevents claim and writes', async () => {
    const f = boundaryFixture(), nested = vi.fn();
    f.authorize.mockImplementation(() => { nested(); nested(); f.expire(); nested(); return true; });
    expect(await routeMqFailureOnHold(f.options)).toEqual({ routed: false, reason: 'timeout' });
    expect(nested).toHaveBeenCalledTimes(3); expect(f.exec).not.toHaveBeenCalled(); expect(f.io.ledger.claim).not.toHaveBeenCalled();
  });
  it('unrelated publication errors are not relabelled timeout', async () => {
    const f = boundaryFixture(); f.io.postComment.mockRejectedValue(Error('write refused'));
    expect(await routeMqFailureOnHold(f.options)).toMatchObject({ reason: 'Route publication incomplete; attempt consumed, operator inspection required' });
  });
  it.each(Array.from({ length: 13 }, (_, index) => index))('each adapter subprocess %s refuses nonpositive remaining time', async stop => {
    const f = fixture(); let time = 1000, calls = 0;
    const exec = vi.fn((file, args, opts) => {
      expect(opts.timeout).toBeGreaterThanOrEqual(1); expect(opts.timeout).toBeLessThanOrEqual(2000 - time);
      const result = f.exec(file, args, opts); if (calls++ === stop) time = 2000; return result;
    });
    const io = createDrainMqFailureRecoveryIo({ exec, ledger: f.options.io.ledger });
    const result = await routeMqFailureOnHold({ ...f.options, io, now: () => time, deadline: 2000 });
    // Expiry after the final submitted write may succeed.
    if (stop < 12)
      expect(result.reason).toMatch(/^timeout/);
    expect(exec).toHaveBeenCalledTimes(stop + 1);
  });
  it.each([0, -1, 0.5])('request with %s ms remaining does not spawn', async remaining => {
    const f = fixture(), io = createDrainMqFailureRecoveryIo({ exec: f.exec, ledger: f.options.io.ledger,
      now: () => 1000, deadline: 1000 + remaining });
    await io.readTimeline(identity); expect(f.exec).not.toHaveBeenCalled();
  });
});
