import { describe, expect, it, vi } from 'vitest';
import { createDrainMqFailureRecoveryIo, routeMqFailureOnHold, createMqFailureRouteQueue } from '../drain-mq-failure-recovery-io.mjs';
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
  const labels = [{ name: 'ready-to-merge' }];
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
      labels: mode === 'unknown labels' ? null : labels });
    const endpoint = args.find(arg => arg.startsWith(`repos/${identity.repo}/`));
    if (args[0] === 'pr' && args[1] === 'comment') { expect(typeof options.input).toBe('string'); return ''; }
    if (args.includes('POST')) {
      const payload = JSON.parse(options.input);
      if (endpoint.endsWith('/labels')) {
        expect(payload.labels).toEqual(['mq-failure-recovery']);
        for (const name of payload.labels) if (!labels.some(label => label.name === name)) labels.push({ name });
        return JSON.stringify(labels);
      }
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
    const claim = vi.spyOn(f.options.io.ledger, 'claim');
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
    claim.mockClear();
    expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: false, reason: expect.stringMatching(/already/i) });
    expect(claim.mock.calls.map(([args]) => args.kind)).toEqual(['route']);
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
