import { describe, expect, it, vi } from 'vitest';
import { createDrainMqFailureRecoveryIo, routeMqFailureOnHold, createMqFailureRouteQueue } from '../drain-mq-failure-recovery-io.mjs';
import { createMqFailureLedger } from '../mq-failure-ledger.mjs';
import * as ledgerModule from '../mq-failure-ledger.mjs';
import { buildMqFailureRoute } from '../mq-failure-route.mjs';
import { classifyMqFailureEvidence } from '../mq-failure-evidence.mjs';
import { parseMqFailureRoute } from '../mq-failure-route.mjs';
import { admitMqFailureRoute } from '../../conveyor/mq-failure-intake.mjs';
import { readBoundedPrCommentBodies } from '../../conveyor/pr-comments-complete.mjs';

const identity = { repo: 'acme/web', pr: 42, head: 'a'.repeat(40) };
const mergeHead = 'b'.repeat(40);
const branch = `gh-readonly-queue/main/pr-${identity.pr}-${'c'.repeat(40)}`;
const guard = { hold: true, line: `mq-same-head-failed: #42 head ${identity.head} — failed_checks` };
const failureLog = 'FAIL tests/widget.test.mjs > keeps state\nAssertionError: expected true';
describe('cutover comment history production reader', () => {
  it.each([0, -1, 21, Infinity, 1.5])('invalid shared-reader page bound %s fails closed before IO', maxPages => {
    const gh = vi.fn();
    expect(readBoundedPrCommentBodies(42, { repo: 'fixture/comments', gh, maxPages }))
      .toEqual({ complete: false, bodies: [] });
    expect(gh).not.toHaveBeenCalled();
  });
  it('missing shared-reader identity fails closed before IO', () => {
    const gh = vi.fn();
    expect(readBoundedPrCommentBodies(42, { gh })).toEqual({ complete: false, bodies: [] });
    expect(gh).not.toHaveBeenCalled();
  });
  function reader(page, maxCalls = 128) {
    const exec = vi.fn((file, args, options) => {
      expect(file).toBe('gh'); expect(options.timeout).toBe(30000); expect(options.maxBuffer).toBe(1024 * 1024);
      expect(args[0]).toBe('api'); expect(args[1]).toMatch(/^repos\/fixture\/comments\/issues\/42\/comments\?per_page=100&page=\d+$/);
      return JSON.stringify(page(Number(new URL(`https://fixture/${args[1]}`).searchParams.get('page'))));
    });
    const io = createDrainMqFailureRecoveryIo({ exec, maxCalls, ledger: { claim: () => { throw new Error('unexpected claim'); } } });
    return { io, exec, read: () => io.readRouteComments({ repo: 'fixture/comments', pr: 42 }) };
  }
  const full = () => Array.from({ length: 100 }, () => ({ body: 'unrelated comment' }));
  it('clear terminal page completes the history', async () => {
    const f = reader(() => []); expect(await f.read()).toEqual({ complete: true, bodies: [] });
    expect(f.exec).toHaveBeenCalledTimes(1);
  });
  it('page-two match retains the full exact-head route body', async () => {
    const body = buildMqFailureRoute({ ...ledgerModule.ROUTE_REAL_CUTOVER[0], complete: true, failedJobs: ['unit'],
      testFiles: ['tests/widget.test.mjs'], assertions: [failureLog] });
    const f = reader(page => page === 1 ? full() : [{ body }]);
    const result = await f.read(); expect(result.complete).toBe(true); expect(result.bodies).toHaveLength(101);
    expect(result.bodies[100]).toBe(body); expect(f.exec).toHaveBeenCalledTimes(2);
  });
  it.each([{}, [{ body: null }], [null], Array.from({ length: 101 }, () => ({ body: '' }))].map(page => [page]))(
    'malformed page or non-string body fails closed: %j', async page => {
      const f = reader(() => page); expect(await f.read()).toMatchObject({ complete: false });
      expect(f.exec).toHaveBeenCalledTimes(1);
    });
  it('request errors fail closed', async () => {
    const f = reader(() => { throw new Error('request failed'); });
    expect(await f.read()).toMatchObject({ complete: false }); expect(f.exec).toHaveBeenCalledTimes(1);
  });
  it('shared call-bound throw fails closed without another external call', async () => {
    const f = reader(full, 1); expect(await f.read()).toMatchObject({ complete: false });
    expect(f.exec).toHaveBeenCalledTimes(1);
  });
  it('20 full pages hold for operator inspection instead of claiming completeness', async () => {
    const f = reader(full); expect(await f.read()).toMatchObject({ complete: false }); expect(f.exec).toHaveBeenCalledTimes(20);
  });
  it('cutover wrapper forwards comment history before attempting route-real', async () => {
    const id = ledgerModule.ROUTE_REAL_CUTOVER[0], claims = [];
    const io = { ledger: { claim: vi.fn(async args => { claims.push(args.kind); return { claimed: false }; }) },
      readPr: async () => ({ headRefOid: id.head, mergeStateStatus: 'CLEAN', baseRefName: 'main', state: 'OPEN', isDraft: false }),
      readTimeline: async () => ({ hasPreviousPage: false, nodes: [{ __typename: 'RemovedFromMergeQueueEvent', reason: 'failed_checks',
        createdAt: '2026-12-01T00:00:00Z', beforeCommit: { oid: mergeHead, parents: { nodes: [{ oid: 'f'.repeat(40) }, { oid: id.head }] } } }] }),
      readLabels: async () => ({ complete: true, head: id.head, labels: [] }),
      collectEvidence: async () => ({ complete: true, failedJobs: ['unit'], testFiles: ['tests/widget.test.mjs'], assertions: [failureLog] }),
      readRouteComments: vi.fn(async () => { expect(claims).toEqual(['route-pub']); return { complete: false, bodies: [] }; }),
      postComment: vi.fn(), addLabel: vi.fn() };
    expect(await routeMqFailureOnHold({ ...id, io, dryRun: false, authorize: () => true, now: Date.parse('2026-12-01T00:00:00Z'),
      guard: { hold: true, line: `mq-same-head-failed: #${id.pr} head ${id.head} — failed_checks` } }))
      .toMatchObject({ routed: false, reason: 'Cutover refused: route comment history not clear' });
    expect(io.readRouteComments).toHaveBeenCalledWith({ repo: id.repo, pr: id.pr });
    expect(claims).toEqual(['route-pub']); expect(io.postComment).not.toHaveBeenCalled(); expect(io.addLabel).not.toHaveBeenCalled();
  });
});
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
      // The full response carries commits and patches; only a --jq projection keeps it small.
      if (mode === 'large compare' && !args.includes('--jq') && 2 * 1024 * 1024 > options.maxBuffer)
        throw new Error('spawnSync gh ENOBUFS');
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
      // The real child process fails the read when stdout passes maxBuffer.
      if (Buffer.byteLength(jobLog) > options.maxBuffer) throw new Error('spawnSync gh ENOBUFS');
      if (mode === 'ansi log') return `\u001b[31m${jobLog.replaceAll('\n', '\u001b[0m\n\u001b[31m')}\u001b[0m`;
      return mode === 'infra' ? 'The runner has lost communication with the server.'
        : mode === 'incomplete test paths' ? `${failureLog}\nFAIL unidentified failing test\nAssertionError: expected false`
        : mode === 'oversized log' ? failureLog + 'x'.repeat(2 * 1024 * 1024)
        : mode === 'shard-sized log' ? jobLog : failureLog;
    }
    throw new Error('Unexpected request');
  });
  const io = createDrainMqFailureRecoveryIo({ exec, ledger });
  const log = vi.fn();
  const options = { ...identity, guard, dryRun: false, authorize: () => true, log, io };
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

  // Live #7687 (621 KB) and #7698 (1.34 MB): whole unit-shard logs overflowed a 256 KiB read, so a real
  // failure was declined as unproven on every drain pass.
  it.each([621164, 1343849, 2 * 1024 * 1024])('a real unit-shard log of %i bytes is read whole and routes', async bytes => {
    const passing = '✓ tests/other.test.mjs > passes\n';
    const tail = `\n${failureLog}`;
    const room = bytes - Buffer.byteLength(tail);
    const jobLog = `${passing.repeat(Math.floor(room / Buffer.byteLength(passing)))}${'.'.repeat(room % Buffer.byteLength(passing))}${tail}`;
    expect(Buffer.byteLength(jobLog)).toBe(bytes);
    const f = fixture('shard-sized log', jobLog);
    expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: true });
    expect(f.writes()).toHaveLength(2);
  });

  it('a compare response over the read bound is projected, so ancestry is still proven', async () => {
    const f = fixture('large compare');
    expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: true });
    const compare = f.exec.mock.calls.find(([, args]) => args.some(arg => String(arg).includes('/compare/')));
    expect(compare[1].slice(-2)).toEqual(['--jq', '{status: .status, behind_by: .behind_by}']);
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


describe('route authorization and publication boundary', () => {
  function tracked() {
    const f = fixture();
    const order = [];
    const active = f.options.io.forRoute();
    const claim = vi.spyOn(active.ledger, 'claim');
    const mutable = { state: 'OPEN', isDraft: false, baseRefName: 'main' };
    let blocked = false;
    const io = { ...active, forRoute: undefined,
      readPr: async args => { order.push('readPr'); return { ...await active.readPr(args), ...mutable }; },
      readLabels: async args => { order.push('readLabels'); const labels = await active.readLabels(args);
        return blocked ? { ...labels, labels: [...labels.labels, 'review:human'] } : labels; },
      postComment: args => { order.push('comment'); return active.postComment(args); },
      addLabel: args => { order.push('label'); return active.addLabel(args); },
    };
    return { ...f, claim, order, mutable, block: () => { blocked = true; },
      options: { ...f.options, io, authorize: () => { order.push('authorize'); return true; } } };
  }
  it.each([undefined, null, true, 'yes'])('missing or non-function authorize declines before any read: %j', async authorize => {
    const f = tracked();
    expect(await routeMqFailureOnHold({ ...f.options, authorize })).toMatchObject({ routed: false });
    expect(f.exec).not.toHaveBeenCalled(); expect(f.claim).not.toHaveBeenCalled();
  });
  it.each([0, 1, 2].flatMap(stage => ['throws', 'false', 'undefined', 'truthy'].map(mode => [stage, mode])))(
    'authorize refuses at A0/W1/W2 stage %i with %s', async (stage, mode) => {
      const f = tracked(); let calls = 0;
      const authorize = () => {
        if (calls++ !== stage) return true;
        if (mode === 'throws') throw Error('authorization unavailable');
        return mode === 'false' ? false : mode === 'truthy' ? 1 : undefined;
      };
      expect(await routeMqFailureOnHold({ ...f.options, authorize })).toMatchObject({ routed: false });
      expect(calls).toBe(stage + 1);
      expect(f.claim).toHaveBeenCalledTimes(stage === 0 ? 0 : 1);
      expect(f.writes()).toHaveLength(stage === 2 ? 1 : 0);
      if (stage === 0) expect(f.exec).not.toHaveBeenCalled();
    });
  it('blocking label added during authorization prevents the comment', async () => {
    const f = tracked(); let calls = 0;
    const authorize = () => { if (++calls === 2) f.block(); return true; };
    expect(await routeMqFailureOnHold({ ...f.options, authorize })).toMatchObject({ routed: false });
    expect(f.claim).toHaveBeenCalledTimes(1); expect(f.writes()).toHaveLength(0);
  });
  it('final live checks immediately precede each write', async () => {
    const f = tracked();
    expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: true });
    for (const write of ['comment', 'label']) {
      const at = f.order.indexOf(write);
      expect(f.order.slice(at - 3, at + 1)).toEqual(['authorize', 'readPr', 'readLabels', write]);
    }
  });
  it.each([1, 2].flatMap(stage => [{ state: 'CLOSED' }, { isDraft: true }, { baseRefName: 'release' }].map(mutation => [stage, mutation])))(
    'closed draft or retargeted PR refuses write %i: %j', async (stage, mutation) => {
      const f = tracked(); let calls = 0;
      const authorize = () => { if (calls++ === stage) Object.assign(f.mutable, mutation); return true; };
      expect(await routeMqFailureOnHold({ ...f.options, authorize })).toMatchObject({ routed: false });
      expect(f.writes()).toHaveLength(stage - 1);
    });
  it('route request timeouts preserve the 60 second timeline and 30 second default', async () => {
    const f = fixture();
    expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: true });
    for (const [, args, opts] of f.exec.mock.calls) {
      expect(opts.timeout).toBe(args.includes('graphql') ? 60_000 : 30_000);
      expect(opts.throttle.maxAttempts).toBe(1);
    }
  });
});

describe('pass-local MQ route FIFO', () => {
  const offer = (overrides = {}) => ({ ...identity, guard: { ...guard, cause: 'head-failed', routeOffered: true },
    dryRun: false, authorize: () => true, ...overrides });
  function queue(result = () => ({ routed: true })) {
    const events = []; let active = 0;
    const route = vi.fn(async input => {
      expect(++active).toBe(1); events.push(`start:${input.repo}#${input.pr}@${input.head}`);
      try { return await result(input); }
      finally { events.push(`end:${input.repo}#${input.pr}@${input.head}`); active--; }
    });
    const log = vi.fn();
    return { route, log, events, q: createMqFailureRouteQueue({ route, cap: 3, log }) };
  }
  it('overflow is dropped at beginPass and runs only when re-offered', async () => {
    const f = queue(); const offers = [1, 2, 3, 4].map(pr => offer({ pr }));
    f.q.beginPass(); offers.forEach(o => expect(f.q.add(o)).toBe(true)); await f.q.complete();
    expect(f.route.mock.calls.map(([o]) => o.pr)).toEqual([1, 2, 3]);
    expect(f.log.mock.calls.filter(([s]) => /overflow/.test(s))).toHaveLength(1);
    f.q.beginPass(); offers.forEach(o => f.q.add(o)); await f.q.complete();
    expect(f.route.mock.calls.map(([o]) => o.pr)).toEqual([1, 2, 3, 4]);
    f.q.beginPass(); offers.forEach(o => f.q.add(o)); await f.q.complete(); expect(f.route).toHaveBeenCalledTimes(4);
    expect(f.events.map(s => s.split(':')[0])).toEqual(['start', 'end', 'start', 'end', 'start', 'end', 'start', 'end']);
  });
  it('repeated offers in one pass run once', async () => {
    const f = queue(); expect(f.q.add(offer())).toBe(true); expect(f.q.add(offer())).toBe(false);
    await f.q.complete(); expect(f.route).toHaveBeenCalledTimes(1);
  });
  it('a changed head is a new attempt', async () => {
    const f = queue(); f.q.add(offer()); await f.q.complete(); f.q.beginPass();
    f.q.add(offer({ head: 'd'.repeat(40) })); await f.q.complete(); expect(f.route).toHaveBeenCalledTimes(2);
  });
  it('the same PR number in two repositories is two attempts', async () => {
    const f = queue(); f.q.add(offer()); f.q.add(offer({ repo: 'acme/other' })); await f.q.complete();
    expect(f.route).toHaveBeenCalledTimes(2);
  });
  it('a throwing route is logged, counted as attempted and does not stop the next', async () => {
    const f = queue(o => { if (o.pr === 1) throw Error('unreadable'); return { routed: true }; });
    [1, 2, 3].forEach(pr => f.q.add(offer({ pr })));
    await expect(f.q.complete()).resolves.toBeUndefined(); expect(f.route).toHaveBeenCalledTimes(3);
    expect(f.log).toHaveBeenCalledWith('mq-failure-recovery: #1 route threw; hold retained');
    f.q.beginPass(); expect(f.q.add(offer({ pr: 1 }))).toBe(false); await f.q.complete(); expect(f.route).toHaveBeenCalledTimes(3);
  });
  it('a declined route is never retried in this process', async () => {
    const f = queue(() => ({ routed: false })); f.q.add(offer()); await f.q.complete();
    f.q.beginPass(); expect(f.q.add(offer())).toBe(false); await f.q.complete(); expect(f.route).toHaveBeenCalledTimes(1);
  });
  it('add during complete is dropped', async () => {
    let release; const f = queue(() => new Promise(resolve => { release = resolve; }));
    f.q.add(offer()); const done = f.q.complete();
    expect(f.q.add(offer({ pr: 43 }))).toBe(false); await f.q.complete();
    release({ routed: true }); await done; expect(f.route).toHaveBeenCalledTimes(1);
  });
  it.each([{ dryRun: true }, { dryRun: undefined }, { guard: { ...guard, cause: 'unknown', routeOffered: true } },
    { guard: { ...guard, cause: 'head-failed' } }, { authorize: null }, { head: null }])(
    'queue ignores dry-run, unknown-cause and non-offered holds: %j', async overrides => {
      const f = queue(); expect(f.q.add(offer(overrides))).toBe(false); await f.q.complete(); expect(f.route).not.toHaveBeenCalled();
    });
});


const rerunJob = (id, name, conclusion, run_attempt) => ({ id, name, conclusion, run_attempt, status: 'completed' });
const rerunPair = (name = 'A', conclusion = 'cancelled', id = 1001) => [
  rerunJob(id, name, 'failure', 1), rerunJob(id + 1, name, conclusion, 2),
];
function liveShapeRows() {
  const first = Array.from({ length: 33 }, (_, i) => rerunJob(1000 + i,
    i < 6 ? `soak-shard-${i + 1}` : i === 6 ? 'daemon-soak' : `passing-${i}`,
    i < 7 ? 'failure' : i === 32 ? 'skipped' : 'success', 1));
  return [...first, ...first.map((j, i) => ({ ...j, id: j.id + 100, run_attempt: 2,
    conclusion: i < 7 ? 'cancelled' : j.conclusion }))];
}
// Extend the existing exec/timeline/publication builder. The endpoint stub honours filter=all;
// default reads expose the latest attempt, just as Actions does. Per-world state is memory only.
function rerunWorld({ conclusion = 'cancelled', rows = liveShapeRows(), claimed = false, maxCalls = 128 } = {}) {
  const seed = fixture();
  const f = { identity: { ...identity }, runs: [{ id: 701, event: 'merge_group', head_sha: mergeHead,
    head_branch: branch, conclusion }], jobs: new Map([[701, rows]]), logs: new Map(),
    pageFault: null, runFault: null, compare: null, allOnly: false, unexpected: [] };
  const state = new Set();
  const ledger = { claim: vi.fn(async args => {
    const key = JSON.stringify([args.repo, args.pr, args.head, args.kind]);
    if (claimed || state.has(key)) return { claimed: false };
    state.add(key); return { claimed: true };
  }) };
  const exec = vi.fn((file, args, options) => {
    expect(file).toBe('gh');
    const endpoint = args.find(a => a.startsWith(`repos/${identity.repo}/`));
    if (args.includes('graphql')) return JSON.stringify({ data: { repository: { pullRequest: { timelineItems: {
      nodes: [{ __typename: 'RemovedFromMergeQueueEvent', reason: 'failed_checks', createdAt: '2026-11-08T10:00:00Z',
        beforeCommit: { oid: mergeHead, parents: { nodes: [{ oid: 'c'.repeat(40) }, { oid: f.identity.head }] } } }],
      pageInfo: { hasPreviousPage: false } } } } } });
    if (args[0] === 'pr' && args[1] === 'view') return JSON.stringify({ headRefOid: f.identity.head,
      mergeStateStatus: 'CLEAN', baseRefName: 'main', state: 'OPEN', isDraft: false, labels: [{ name: 'ready-to-merge' }] });
    if (endpoint?.includes('/actions/runs?')) return JSON.stringify(f.runFault?.() ?? { total_count: f.runs.length,
      workflow_runs: f.runs });
    if (endpoint?.includes('/compare/')) return JSON.stringify(f.compare ? f.compare(endpoint) : { status: 'ahead', behind_by: 0 });
    const jobs = endpoint?.match(/\/actions\/runs\/(\d+)\/jobs\?/);
    if (jobs) {
      const runId = Number(jobs[1]), query = new URLSearchParams(endpoint.split('?')[1]), page = Number(query.get('page'));
      const fault = f.pageFault?.({ runId, page, all: query.get('filter') === 'all' });
      if (fault) return JSON.stringify(fault);
      let selected = f.jobs.get(runId) ?? [];
      if (query.get('filter') !== 'all') {
        const last = Math.max(...selected.map(j => j.run_attempt ?? 1));
        selected = f.allOnly ? [] : selected.filter(j => (j.run_attempt ?? 1) === last);
      }
      return JSON.stringify({ total_count: selected.length, jobs: selected.slice((page - 1) * 100, page * 100) });
    }
    const jobLog = endpoint?.match(/\/actions\/jobs\/(\d+)\/logs$/);
    if (jobLog) {
      const text = f.logs.get(Number(jobLog[1])) ?? failureLog;
      if (text instanceof Error) throw text;
      if (Buffer.byteLength(text) > options.maxBuffer) throw Error('ENOBUFS');
      return text;
    }
    try { return seed.exec(file, args, options); }
    catch (error) { f.unexpected.push(args); throw error; }
  });
  const io = createDrainMqFailureRecoveryIo({ exec, ledger, maxCalls });
  const log = vi.fn();
  Object.assign(f, { exec, io, ledger, log,
    collect: () => io.collectEvidence({ removal: { ...f.identity, mergeGroupHead: mergeHead } }),
    route: (overrides = {}) => routeMqFailureOnHold({ ...f.identity, io, log, dryRun: false, authorize: () => true,
      guard: { ...guard, line: `mq-same-head-failed: #${f.identity.pr} head ${f.identity.head} — failed_checks` }, ...overrides }),
    writes: () => exec.mock.calls.filter(([, args]) => args.includes('POST') || (args[0] === 'pr' && args[1] === 'comment')),
    summaries: () => log.mock.calls.map(([line]) => line).filter(line => line.includes(' evidence head=')),
    jobEndpoints: () => exec.mock.calls.flatMap(([, args]) => args.filter(a => /\/actions\/runs\/\d+\/jobs\?/.test(a))),
  });
  return f;
}
function addBase(f) {
  f.runs.unshift({ ...f.runs[0], id: 700, conclusion: 'failure' });
  f.jobs.set(700, [rerunJob(901, 'base-unit', 'failure', 1)]);
  return f;
}
function expectUnknown(e) {
  expect(e.complete).toBe(false); expect(e.failureProven).not.toBe(true);
  expect(classifyMqFailureEvidence(e)).toBe('unknown');
}
function routeBody(f, expected = f.identity) {
  const comment = f.writes().find(([, args]) => args[0] === 'pr' && args[1] === 'comment');
  expect(comment).toBeDefined();
  return parseMqFailureRoute({ expected, comment: { body: comment[2].input, author: { login: 'chalbert' } } });
}

describe('cancelled rerun adapter contract T1-T31', () => {
  it('T1 jobs_endpoint_filter_all_for_cancelled_reads_only exact gh argv and 66-row fixture', async () => {
    const f = addBase(rerunWorld()); const e = await f.collect();
    expect(f.jobEndpoints()).toEqual([
      `repos/${identity.repo}/actions/runs/700/jobs?per_page=100&page=1`,
      `repos/${identity.repo}/actions/runs/701/jobs?filter=all&per_page=100&page=1`,
    ]);
    for (const endpoint of f.jobEndpoints()) {
      const call = f.exec.mock.calls.find(([, args]) => args.includes(endpoint));
      expect(call[1]).toEqual(['api', endpoint]);
    }
    expect(liveShapeRows()).toHaveLength(66); expect(e.failedJobs).toHaveLength(8);
    expect(classifyMqFailureEvidence(e)).toBe('real'); expect(f.unexpected).toEqual([]);
  });
  it('T13 route_slot_claimed_nothing_published with base-real failure-run evidence', async () => {
    const f = rerunWorld({ conclusion: 'failure', rows: [rerunJob(901, 'unit', 'failure', 1)], claimed: true });
    expect(classifyMqFailureEvidence(await f.collect())).toBe('real');
    expect(await f.route()).toMatchObject({ routed: false }); expect(f.writes()).toEqual([]);
    expect(f.ledger.claim.mock.calls.map(([args]) => args.kind)).toEqual(['route-pub', 'route-real']);
    expect(f.log.mock.calls.some(([line]) => line.includes('route slot held by an earlier exit; real evidence not routed'))).toBe(true);
  });
  it.each([true, false])('T14 adapter_through_collector_cancelled_latest filter honoured=%s', async filterHonoured => {
    const f = rerunWorld();
    if (!filterHonoured) f.pageFault = ({ runId, page }) => {
      const rows = f.jobs.get(runId).filter(j => j.run_attempt === 2);
      return { total_count: rows.length, jobs: page === 1 ? rows : [] };
    };
    const e = await f.collect();
    if (filterHonoured) { expect(e.failedJobs).toEqual(liveShapeRows().slice(0, 7).map(j => j.name)); expect(e.complete).toBe(true); expect(classifyMqFailureEvidence(e)).toBe('real'); }
    else { expectUnknown(e); expect(e.failedJobs).toEqual([]); }
  });
  it.each(['a failure page 2', 'b missing page 2', 'c cancelled page 2'])(
    'T15 adapter_through_collector_page_two_failure %s', async mode => {
      const cancelled = mode.startsWith('c');
      const fillers = Array.from({ length: 100 }, (_, i) => rerunJob(3000 + i, `page-padding-${i}`, 'success', 2));
      const rows = cancelled ? [...fillers, ...liveShapeRows()] : [...fillers, rerunJob(1001, 'A', 'failure', 2)];
      const f = rerunWorld({ conclusion: cancelled ? 'cancelled' : 'failure', rows });
      if (mode.startsWith('b')) f.pageFault = ({ page }) => page === 2 ? { total_count: rows.length, jobs: [] } : null;
      const e = await f.collect();
      if (mode.startsWith('b')) { expectUnknown(e); expect(await f.route()).toMatchObject({ routed: false }); expect(f.writes()).toEqual([]); }
      else { expect(e.failedJobs).toEqual(cancelled ? liveShapeRows().slice(0, 7).map(j => j.name) : ['A']);
        expect(classifyMqFailureEvidence(e)).toBe('real'); expect(e.complete).toBe(true); }
      const endpoints = f.jobEndpoints();
      expect(endpoints.some(a => a.endsWith('page=2'))).toBe(true);
      if (cancelled) expect(endpoints.every(a => a.includes('?filter=all&'))).toBe(true);
    });
  it('T18 stale_attempt_failure_not_counted when run latest is failure', async () => {
    const f = rerunWorld({ conclusion: 'failure', rows: [...rerunPair('A', 'success'), rerunJob(1010, 'B', 'failure', 2)] });
    const e = await f.collect(); expect(e.failedJobs).toEqual(['B']); expect(classifyMqFailureEvidence(e)).toBe('real');
    expect(f.exec.mock.calls.some(([, args]) => args.some(a => a.endsWith('/actions/jobs/1001/logs')))).toBe(false);
    expect(f.jobEndpoints().every(a => !a.includes('filter='))).toBe(true);
  });
  it.each(['T23 stale_failure_dropped_infra_remains', 'T25 assertion_then_infra_failure_gives_infra'])(
    '%s', async title => {
      const same = title.startsWith('T25');
      const rows = same ? rerunPair('A', 'failure') : [...rerunPair('A', 'success'), rerunJob(1010, 'B', 'failure', 2)];
      const f = rerunWorld({ conclusion: 'failure', rows });
      f.logs.set(same ? 1002 : 1010, 'The runner has lost communication with the server.');
      const e = await f.collect(); expect(e.failedJobs).toEqual([same ? 'A' : 'B']);
      expect(classifyMqFailureEvidence(e)).toBe('infra');
      expect(await f.route()).toMatchObject({ routed: false }); expect(f.writes()).toEqual([]);
      expect(f.exec.mock.calls.some(([, args]) => args.some(a => a.endsWith('/actions/jobs/1001/logs')))).toBe(false);
    });
  const hazards = ['1 duplicate name', '1 bad attempt', '2 timed_out', '2 startup_failure', '2 action_required',
    '3 ancestry false', '3 ancestry unreadable', '4 unreadable log', '4 unparsed log', '4 nameless failure',
    '4 nameless non-failure', '4 derived without assertions', '5 budget reserve', '6 total_count over 1000'];
  it.each(hazards)('T28 base_real_stays_head_real_parity (%s)', async mode => {
    const f = addBase(rerunWorld({ rows: rerunPair() }));
    const rows = f.jobs.get(701);
    if (mode === '1 duplicate name') rows.push({ ...rows[0], id: 1010 });
    if (mode === '1 bad attempt') rows[0].run_attempt = null;
    if (mode.startsWith('2 ')) {
      rows.push(rerunJob(1010, 'unread', mode.slice(2), 1));
      // A phase-A filter=all regression must not expose this earlier timed-out row either.
      f.jobs.set(700, [rerunJob(900, 'old timeout', mode.slice(2), 1), rerunJob(901, 'base-unit', 'failure', 2)]);
    }
    if (mode.startsWith('3 ')) {
      let compares = 0;
      f.compare = () => { if (++compares === 1) return { status: 'ahead', behind_by: 0 };
        if (mode.endsWith('false')) return { status: 'diverged', behind_by: 1 }; throw Error('ancestry unreadable'); };
    }
    if (mode === '4 unreadable log') f.logs.set(1001, Error('410'));
    if (mode === '4 unparsed log') f.logs.set(1001, 'process exited 1');
    if (mode === '4 nameless failure') delete rows[0].name;
    if (mode === '4 nameless non-failure') rows.push(rerunJob(1010, '', 'success', 3));
    if (mode === '4 derived without assertions') {
      rows[0].name = rows[1].name = 'test';
      f.logs.set(1001, 'Some required jobs were not successful.');
    }
    if (mode === '5 budget reserve') {
      // More than 120 read calls if phase B runs to completion; publication must retain eight calls.
      for (let i = 0; i < 61; i++) {
        const id = 701 + i;
        if (i) f.runs.push({ ...f.runs[1], id });
        f.jobs.set(id, [rerunJob(2000 + i, `cancelled-${i}`, 'cancelled', 2)]);
      }
    }
    if (mode === '6 total_count over 1000') f.pageFault = ({ runId }) => runId === 701 ? { total_count: 1001, jobs: rows } : null;
    // Exercise the real route, not only collection: a base-real head must still publish both writes.
    expect(await f.route()).toMatchObject({ routed: true });
    expect(f.writes()).toHaveLength(2); expect(f.ledger.claim).toHaveBeenCalledTimes(1);
    const route = routeBody(f); expect(route.failedJobs).toContain('base-unit');
    expect(classifyMqFailureEvidence(route)).toBe('real'); expect(f.unexpected).toEqual([]);
    if (mode === '5 budget reserve') {
      expect(f.exec.mock.calls.length).toBeLessThanOrEqual(128);
      const phaseBCalls = f.jobEndpoints().filter(a => !a.includes('/700/jobs?'));
      // The baseline ignores cancelled runs. On the implementation, pin that the reserve is reached.
      if (phaseBCalls.length) { expect(phaseBCalls.length).toBeGreaterThan(40); expect(phaseBCalls.length).toBeLessThan(61);
        expect(route.complete).toBe(false); expect(route.failureProven).toBe(true); }
    }
  });
  it.each([undefined, null, 'bad-sha'])('T31 invalid_head_sha_rejects_whole_page_unchanged %j', async head_sha => {
    const f = addBase(rerunWorld()); f.runs[1].head_sha = head_sha;
    const e = await f.collect(); expectUnknown(e);
    expect(e.failedJobs).toEqual([]); expect(e.assertions).toEqual([]); expect(e.testFiles).toEqual([]);
    expect(f.jobEndpoints()).toEqual([]);
    expect(await f.route()).toMatchObject({ routed: false }); expect(f.writes()).toEqual([]);
  });
});

describe('MQ evidence summary T20-T21', () => {
  it.each([true, false])('T20 evidence_summary_log_line claimed=%s exact seven-job trace', async claimed => {
    const f = rerunWorld({ claimed });
    expect(await f.route()).toMatchObject({ routed: !claimed });
    expect(f.summaries()).toEqual([`mq-failure-recovery: #42 evidence head=${identity.head} class=real complete=true failureProven=false claim=${claimed ? 'refused' : 'won'} failed=7 runs=701:cancelled:7 jobs=${liveShapeRows().slice(0, 7).map(j => encodeURIComponent(j.name)).join(',')}`]);
    if (claimed) { expect(f.writes()).toEqual([]); expect(f.log.mock.calls.map(([s]) => s)).toContain('mq-failure-recovery: #42 route slot held by an earlier exit; real evidence not routed'); }
    else expect(f.writes()).toHaveLength(2);
  });
  it('T20 evidence_summary_log_line non-real latest-only shape has no failure count', async () => {
    const f = rerunWorld({ rows: liveShapeRows().filter(j => j.run_attempt === 2) });
    expect(await f.route()).toMatchObject({ routed: false }); expect(f.writes()).toEqual([]);
    expect(f.summaries()).toEqual([`mq-failure-recovery: #42 evidence head=${identity.head} class=unknown complete=false failureProven=false claim=none failed=0 runs=701:cancelled:0 jobs=`]);
  });
  it.each(['main first', 'sibling first'])('T20 evidence_summary_log_line cancelled sibling trace %s', async order => {
    const f = rerunWorld({ claimed: true }); f.runs.push({ ...f.runs[0], id: 702 });
    f.jobs.set(702, [rerunJob(2001, 'empty sibling', 'cancelled', 2)]);
    if (order === 'sibling first') f.runs.reverse();
    await f.route();
    const trace = order === 'main first' ? '701:cancelled:7,702:cancelled:0' : '702:cancelled:0,701:cancelled:7';
    expect(f.summaries()).toHaveLength(1); expect(f.summaries()[0]).toContain(`failed=7 runs=${trace} jobs=`);
    expect(f.summaries()[0]).toContain('class=real'); expect(f.summaries()[0]).toContain('claim=refused');
    expect(f.writes()).toEqual([]);
  });
  it('T20 evidence_summary_log_line two-page run appears exactly once with raw counts summed', async () => {
    const f = rerunWorld({ claimed: true, rows: [...Array.from({ length: 100 }, (_, i) => rerunJob(3000 + i, `page-padding-${i}`, 'success', 2)), ...liveShapeRows()] });
    await f.route(); expect(f.summaries()).toHaveLength(1);
    expect(f.summaries()[0]).toContain('failed=7 runs=701:cancelled:7 jobs=');
    expect(f.summaries()[0].match(/701:cancelled:7/g)).toHaveLength(1);
    expect(f.jobEndpoints()).toHaveLength(2);
  });
  it.each(['two heads same PR', 'two PRs'])('T20 evidence_summary_log_line per-route isolation %s', async mode => {
    const f = rerunWorld(); await f.route();
    f.identity = { ...identity, head: 'e'.repeat(40), pr: mode === 'two PRs' ? 43 : 42 };
    f.runs = [{ ...f.runs[0], id: 702, head_branch: `gh-readonly-queue/main/pr-${f.identity.pr}-${'c'.repeat(40)}` }];
    f.jobs.set(702, [rerunJob(2001, 'only-second', 'cancelled', 2)]);
    await f.route();
    expect(f.summaries()).toHaveLength(2);
    expect(f.summaries()[0]).toContain(`head=${identity.head} class=real`);
    expect(f.summaries()[0]).toContain('claim=won failed=7 runs=701:cancelled:7');
    expect(f.summaries()[1]).toBe(`mq-failure-recovery: #${f.identity.pr} evidence head=${f.identity.head} class=unknown complete=false failureProven=false claim=none failed=0 runs=702:cancelled:0 jobs=`);
    expect(f.summaries()[1]).not.toContain('701:'); expect(f.summaries()[1]).not.toContain(identity.head);
    expect(f.writes()).toHaveLength(2);
  });
  it('T20 evidence_summary_log_line fake io without evidenceTrace has empty runs', async () => {
    const f = fixture(), active = f.options.io.forRoute();
    const fake = { ...active, forRoute: undefined, evidenceTrace: undefined,
      collectEvidence: async () => ({ failedJobs: [], testFiles: [], assertions: [], complete: false }) };
    expect(await routeMqFailureOnHold({ ...f.options, io: fake })).toMatchObject({ routed: false });
    const lines = f.log.mock.calls.map(([s]) => s).filter(s => s.includes(' evidence head='));
    expect(lines).toEqual([`mq-failure-recovery: #42 evidence head=${identity.head} class=unknown complete=false failureProven=false claim=none failed=0 runs= jobs=`]);
    expect(f.writes()).toEqual([]);
  });
  it('T21 evidence_summary_log_bounded thirty names limited to ten and eighty code points', async () => {
    const names = ['x'.repeat(500), 'line\ncontrol\u0001name', ' runs=1:failure:9 class=real',
      `${'a'.repeat(79)}😀tail`, 'lone\ud800surrogate', ...Array.from({ length: 25 }, (_, i) => `job-${i}`)];
    const f = rerunWorld({ conclusion: 'failure', rows: names.map((n, i) => rerunJob(1000 + i, n, 'failure', 1)), claimed: true });
    f.logs.set(1000, `${failureLog}\nprivate log text never belongs in the summary`);
    await f.route();
    const expectedNames = [encodeURIComponent('x'.repeat(80)), 'line%0Acontrolname', '%20runs%3D1%3Afailure%3A9%20class%3Dreal',
      encodeURIComponent(`${'a'.repeat(79)}😀`), encodeURIComponent('lone�surrogate'), ...names.slice(5, 10).map(encodeURIComponent)];
    expect(f.summaries()).toHaveLength(1);
    expect(f.summaries()[0]).toMatch(new RegExp(`^mq-failure-recovery: #42 evidence head=${identity.head} class=real complete=true failureProven=false claim=refused failed=30 runs=701:failure:30 jobs=`));
    const jobs = f.summaries()[0].split(' jobs=')[1];
    expect(jobs.replace(/[ ,]*\+20 more$/, '')).toBe(expectedNames.join(','));
    expect(jobs).toMatch(/\+20 more$/);
    const line = f.summaries()[0];
    expect(line).not.toMatch(/[\x00-\x1f\x7f\u2028\u2029]/); expect(line).not.toContain('private log text');
    expect(line).not.toContain(' runs=1:failure:9 class=real'); expect(line).not.toContain('x'.repeat(81));
    expect(f.writes()).toEqual([]);
  });
  it('T21 evidence_summary_log_bounded encoding failure logs trusted fallback and preserves publication', async () => {
    const f = rerunWorld({ conclusion: 'failure', rows: [rerunJob(1001, 'unit', 'failure', 1)] });
    const encode = vi.spyOn(globalThis, 'encodeURIComponent').mockImplementation(() => { throw Error('forced encoding failure'); });
    let result;
    try { result = await f.route(); } finally { encode.mockRestore(); }
    expect(result).toMatchObject({ routed: true }); expect(f.writes()).toHaveLength(2);
    expect(f.summaries()).toEqual([`mq-failure-recovery: #42 evidence head=${identity.head} class=real complete=true failureProven=false claim=won failed=1 runs=701:failure:1 jobs=unavailable`]);
  });
});
