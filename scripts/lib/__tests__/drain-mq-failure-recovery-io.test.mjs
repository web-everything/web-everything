import { describe, expect, it, vi } from 'vitest';
import { createDrainMqFailureRecoveryIo, routeMqFailureOnHold, createMqFailureRouteQueue } from '../drain-mq-failure-recovery-io.mjs';
import { createMqFailureLedger } from '../mq-failure-ledger.mjs';
import { parseMqFailureRoute } from '../mq-failure-route.mjs';
import { classifyMqFailureEvidence } from '../mq-failure-evidence.mjs';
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


const attemptJob = (id, name, attempt, conclusion) => ({ id, name, run_attempt: attempt, conclusion, status: 'completed' });
function cancelledRows(names = ['A']) {
  return [1, 2].flatMap(attempt => names.map((name, i) => attemptJob(1000 + attempt * 100 + i, name, attempt,
    attempt === 1 ? 'failure' : 'cancelled')));
}
function recoveryWorld({ conclusion = 'cancelled', jobs = cancelledRows(), runs, jobsByRun = {}, logs = {},
  pageError = false, total, compare, held = false } = {}) {
  const f = fixture(); const original = f.exec.getMockImplementation();
  const runRow = (id, end = conclusion) => ({ id, event: 'merge_group', head_sha: mergeHead, head_branch: branch, conclusion: end });
  const rows = runs ?? [runRow(701)];
  f.exec.mockImplementation((file, args, options) => {
    const endpoint = args.find(a => a.startsWith(`repos/${identity.repo}/`)) ?? '';
    if (endpoint.includes('/actions/runs?')) return JSON.stringify({ total_count: rows.length, workflow_runs: rows });
    if (endpoint.includes('/compare/') && compare) return compare(endpoint);
    const match = /\/actions\/runs\/(\d+)\/jobs\?/.exec(endpoint);
    if (match) {
      const all = jobsByRun[Number(match[1])] ?? jobs;
      const latest = Math.max(...all.map(j => j.run_attempt ?? 1));
      const selected = endpoint.includes('filter=all') ? all : all.filter(j => (j.run_attempt ?? 1) === latest);
      const page = Number(new URL(`https://fixture/${endpoint}`).searchParams.get('page'));
      if (page === 2 && pageError === 'throws') throw Error('page two unreadable');
      return JSON.stringify({ total_count: total ?? selected.length,
        jobs: page === 2 && pageError ? [] : selected.slice((page - 1) * 100, page * 100) });
    }
    const logMatch = /\/actions\/jobs\/(\d+)\/logs$/.exec(endpoint);
    if (logMatch) {
      const text = logs[Number(logMatch[1])] ?? failureLog;
      if (text instanceof Error) throw text;
      return text;
    }
    return original(file, args, options);
  });
  const ledger = f.options.io.ledger;
  if (held) ledger.claim({ ...identity, kind: 'route' });
  f.options.io = createDrainMqFailureRecoveryIo({ exec: f.exec, ledger });
  f.evidence = () => f.options.io.forRoute().collectEvidence({ removal: { ...identity, mergeGroupHead: mergeHead } });
  f.jobCalls = () => f.exec.mock.calls.filter(([, args]) => args.some(a => /\/actions\/runs\/\d+\/jobs\?/.test(a)));
  f.summary = () => f.log.mock.calls.map(([line]) => line).filter(line => line.includes(' evidence head='));
  return f;
}
function adapterRun(id, conclusion = 'failure', head = mergeHead) {
  return { id, event: 'merge_group', head_sha: head, head_branch: branch, conclusion };
}
function expectAdapterUnknown(evidence) {
  expect(evidence.complete).toBe(false); expect(evidence.failureProven).not.toBe(true);
  expect(classifyMqFailureEvidence(evidence)).toBe('unknown');
}

describe('cancelled rerun production IO red-first contract', () => {
  it.each(['failure', 'cancelled'])('T1 jobs_endpoint_filter_all_for_cancelled_reads_only %s', async conclusion => {
    const names = [...Array.from({ length: 6 }, (_, i) => `soak shard (${i + 1})`), 'daemon-soak'];
    const jobs = cancelledRows(names);
    for (const attempt of [1, 2]) for (let i = 0; i < 26; i++) jobs.push(attemptJob(2000 + attempt * 100 + i,
      `passing ${i}`, attempt, i === 25 ? 'skipped' : 'success'));
    expect(jobs).toHaveLength(66);
      const f = recoveryWorld({ conclusion, jobs }); await f.evidence();
      expect(f.jobCalls().map(([, args]) => args)).toEqual([
        ['api', `repos/${identity.repo}/actions/runs/701/jobs?${conclusion === 'cancelled' ? 'filter=all&' : ''}per_page=100&page=1`],
      ]);
  });
  it.each(['timed_out', 'startup_failure', 'action_required'])('T10 timed_out_job_keeps_page_incomplete %s', async conclusion => {
    const jobs = [attemptJob(901, 'A', 1, 'failure'), attemptJob(902, 'B', 1, conclusion)];
    const f = recoveryWorld({ conclusion: 'failure', jobs }); expectAdapterUnknown(await f.evidence());
    expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: false }); expect(f.writes()).toEqual([]);
  });
  it.each([undefined, null, 1])('T11 conclusion_not_string_is_invalid %s', async conclusion => {
    const f = recoveryWorld({ runs: [adapterRun(701), { ...adapterRun(702), conclusion }] });
    const evidence = await f.evidence(); expectAdapterUnknown(evidence); expect(evidence.failedJobs).toEqual([]);
    expect(f.jobCalls()).toEqual([]);
  });
  it('T12 duplicate_job_id_across_attempts_refused', async () => {
    const jobs = cancelledRows(); jobs[1].id = jobs[0].id;
    const f = recoveryWorld({ conclusion: 'failure', jobs: [attemptJob(901, 'base', 2, 'failure'), ...jobs] });
    // Duplicate identities on a complete page, including rows from different attempts, are refused.
    const original = f.exec.getMockImplementation();
    f.exec.mockImplementation((file, args, opts) => args.some(a => a.includes('/701/jobs?'))
      ? JSON.stringify({ total_count: jobs.length, jobs }) : original(file, args, opts));
    expectAdapterUnknown(await f.evidence());
    expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: false }); expect(f.writes()).toEqual([]);
  });
  it('T13 route_slot_claimed_nothing_published', async () => {
    const f = recoveryWorld({ conclusion: 'failure', jobs: [attemptJob(901, 'unit', 1, 'failure')], held: true });
    const claim = vi.spyOn(f.options.io.ledger, 'claim');
    expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: false, reason: expect.stringMatching(/already/i) });
    expect(claim).toHaveBeenCalledTimes(1); expect(claim).toHaveBeenCalledWith({ ...identity, mergeGroupHead: mergeHead, kind: 'route' });
    expect(f.writes()).toEqual([]);
  });
  it.each([true, false])('T14 adapter_through_collector_cancelled_latest filter honoured=%s', async honour => {
    const f = recoveryWorld({ jobs: honour ? cancelledRows() : cancelledRows().filter(j => j.run_attempt === 2) });
    const evidence = await f.evidence();
    expect(classifyMqFailureEvidence(evidence)).toBe(honour ? 'real' : 'unknown');
    if (honour) expect(evidence).toMatchObject({ complete: true, failedJobs: ['A'], testFiles: ['tests/widget.test.mjs'] });
    else expectAdapterUnknown(evidence);
  });
  it.each(['failure positive', 'failure missing', 'failure throws', 'cancelled positive'])(
    'T15 adapter_through_collector_page_two_failure %s', async mode => {
      const cancelled = mode.startsWith('cancelled');
      const jobs = Array.from({ length: 100 }, (_, i) => attemptJob(3000 + i, `passing ${i}`, cancelled ? 2 : 1, 'success'));
      jobs.push(...(cancelled ? cancelledRows() : [attemptJob(901, 'unit', 1, 'failure')]));
      const f = recoveryWorld({ conclusion: cancelled ? 'cancelled' : 'failure', jobs,
        pageError: mode.endsWith('missing') ? 'missing' : mode.endsWith('throws') ? 'throws' : false });
      const evidence = await f.evidence();
      if (mode.endsWith('positive')) {
        expect(classifyMqFailureEvidence(evidence)).toBe('real');
        expect(evidence.failedJobs).toEqual([cancelled ? 'A' : 'unit']); expect(f.jobCalls()).toHaveLength(2);
      } else {
        expectAdapterUnknown(evidence); expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: false });
        expect(f.writes()).toEqual([]);
      }
    });
  it('T18 stale_attempt_failure_not_counted', async () => {
    const f = recoveryWorld({ conclusion: 'failure', jobs: [attemptJob(901, 'A', 1, 'failure'),
      attemptJob(902, 'A', 2, 'success'), attemptJob(903, 'B', 2, 'failure')] });
    const evidence = await f.evidence(); expect(evidence.failedJobs).toEqual(['B']); expect(classifyMqFailureEvidence(evidence)).toBe('real');
    expect(f.exec.mock.calls.some(([, args]) => args.some(a => a.endsWith('/901/logs')))).toBe(false);
    expect(f.jobCalls()[0][1].join(' ')).not.toContain('filter=');
  });
  it.each(['A passed', 'A failed'])('T25 assertion_then_infra_failure_gives_infra %s', async mode => {
    const f = recoveryWorld({ conclusion: 'failure', jobs: [attemptJob(901, 'A', 1, 'failure'),
      attemptJob(902, 'A', 2, mode === 'A passed' ? 'success' : 'failure'), attemptJob(903, 'B', 2, 'failure')],
      logs: { 901: failureLog, 902: 'The runner has lost communication with the server.', 903: 'The runner has lost communication with the server.' } });
    const evidence = await f.evidence(); expect(classifyMqFailureEvidence(evidence)).toBe('infra');
    expect(evidence.failedJobs).toEqual(mode === 'A passed' ? ['B'] : ['A', 'B']);
    expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: false }); expect(f.writes()).toEqual([]);
  });
  it.each(['duplicate', 'bad attempt', 'timed_out', 'startup_failure', 'action_required', 'ancestry false', 'ancestry unreadable',
    'log unreadable', 'log unparsed', 'nameless', 'derived', 'oversized'])(
    'T28 base_real_stays_head_real_parity %s', async mode => {
      let jobs = cancelledRows();
      if (mode === 'duplicate') jobs.push({ ...jobs[1], id: 9999 });
      if (mode === 'bad attempt') jobs[0].run_attempt = '1';
      if (['timed_out', 'startup_failure', 'action_required'].includes(mode)) jobs[1].conclusion = mode;
      if (mode === 'nameless') jobs[0].name = '';
      if (mode === 'derived') jobs = cancelledRows(['test']);
      const f = recoveryWorld({ runs: [adapterRun(701), adapterRun(702, 'cancelled')],
        jobsByRun: { 701: [attemptJob(901, 'unit', 1, 'failure')], 702: jobs },
        logs: { 1100: mode === 'log unreadable' ? Error('expired') : mode === 'log unparsed' ? 'unparsed exit 1'
          : mode === 'derived' ? 'Unit shards did not all succeed; coverage merge is skipped.' : failureLog } });
      const original = f.exec.getMockImplementation(); let comparisons = 0;
      f.exec.mockImplementation((file, args, opts) => {
        if (args.some(a => a.includes('/compare/')) && ++comparisons % 2 === 0 && mode.startsWith('ancestry')) {
          if (mode === 'ancestry unreadable') throw Error('compare unavailable');
          return JSON.stringify({ status: 'diverged', behind_by: 1 });
        }
        if (mode === 'oversized' && args.some(a => a.includes('/702/jobs?'))) return JSON.stringify({ total_count: 1001, jobs: [] });
        return original(file, args, opts);
      });
      const evidence = await f.evidence(); expect(classifyMqFailureEvidence(evidence)).toBe('real');
      expect(evidence.failedJobs).toContain('unit');
      comparisons = 0;
      expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: true }); expect(f.writes()).toHaveLength(2);
    });
  it('T28(5) base_real_stays_head_real_parity publication survives the shared 128-call budget', async () => {
    const baseJobs = Array.from({ length: 100 }, (_, i) => attemptJob(4000 + i, `unit-${i}`, 1, 'failure'));
    const large = [...cancelledRows(['unit-0']), ...Array.from({ length: 998 }, (_, i) => attemptJob(6000 + i, `passing-${i}`, 2, 'success'))];
    const runs = [adapterRun(701), ...Array.from({ length: 15 }, (_, i) => adapterRun(702 + i, 'cancelled'))];
    const jobsByRun = Object.fromEntries(runs.map(r => [r.id, r.id === 701 ? baseJobs : r.id === 702 ? large : []]));
    const f = recoveryWorld({ runs, jobsByRun });
    expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: true });
    expect(f.writes()).toHaveLength(2); expect(f.exec.mock.calls.length).toBeLessThanOrEqual(128);
    const body = f.writes().find(([, args]) => args[0] === 'pr' && args[1] === 'comment')[2].input;
    expect(parseMqFailureRoute({ comment: { body, author: { login: 'chalbert' } }, expected: identity }).failedJobs).toHaveLength(100);
  });
  it('T31 invalid_head_sha_rejects_whole_page_unchanged', async () => {
    const f = recoveryWorld({ runs: [adapterRun(701), adapterRun(702, 'cancelled', 'invalid')] });
    const evidence = await f.evidence(); expectAdapterUnknown(evidence); expect(evidence.failedJobs).toEqual([]);
    expect(f.jobCalls()).toEqual([]);
    expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: false }); expect(f.writes()).toEqual([]);
  });
  it.each([true, false])('T20 evidence_summary_log_line held=%s', async held => {
    const names = Array.from({ length: 7 }, (_, i) => `shard ${i}`);
    const f = recoveryWorld({ jobs: cancelledRows(names), held });
    expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: !held });
    expect(f.summary()).toEqual([`mq-failure-recovery: #42 evidence head=${identity.head} class=real complete=true failureProven=false claim=${held ? 'refused' : 'won'} failed=7 runs=701:cancelled:7 jobs=${names.map(encodeURIComponent).join(',')}`]);
    if (held) { expect(f.writes()).toEqual([]); expect(f.log.mock.calls.map(([line]) => line)).toContain('mq-failure-recovery: #42 route slot held by an earlier exit; real evidence not routed'); }
  });
  it('T20 evidence_summary_log_line unknown', async () => {
    const f = recoveryWorld({ jobs: cancelledRows().filter(j => j.run_attempt === 2) });
    await routeMqFailureOnHold(f.options);
    expect(f.summary()).toEqual([`mq-failure-recovery: #42 evidence head=${identity.head} class=unknown complete=false failureProven=false claim=none failed=0 runs=701:cancelled:0 jobs=`]);
  });
  it.each([false, true])('T20 evidence_summary_log_line sibling order reversed=%s', async reverse => {
    const runs = [adapterRun(701, 'cancelled'), adapterRun(702, 'cancelled')];
    if (reverse) runs.reverse();
    const f = recoveryWorld({ runs, jobs: cancelledRows(Array.from({ length: 7 }, (_, i) => `shard ${i}`)), jobsByRun: { 702: [] }, held: true });
    await routeMqFailureOnHold(f.options);
    expect(f.summary()).toHaveLength(1);
    expect(f.summary()[0]).toContain(`failed=7 runs=${reverse ? '702:cancelled:0,701:cancelled:7' : '701:cancelled:7,702:cancelled:0'} jobs=`);
  });
  it('T20 evidence_summary_log_line two-page run listed once', async () => {
    const jobs = [...Array.from({ length: 100 }, (_, i) => attemptJob(3000 + i, `passing ${i}`, 2, 'success')), ...cancelledRows()];
    const f = recoveryWorld({ jobs }); await routeMqFailureOnHold(f.options);
    expect(f.summary()).toHaveLength(1); expect(f.summary()[0]).toContain('failed=1 runs=701:cancelled:1 jobs=A');
  });
  it('T20 evidence_summary_log_line fake io without trace', async () => {
    const f = recoveryWorld({ conclusion: 'failure', jobs: [attemptJob(901, 'unit', 1, 'failure')] });
    const io = f.options.io.forRoute(); delete io.forRoute; delete io.evidenceTrace;
    expect(await routeMqFailureOnHold({ ...f.options, io })).toMatchObject({ routed: true });
    expect(f.summary()).toHaveLength(1); expect(f.summary()[0]).toContain('claim=won failed=0 runs= jobs=unit');
  });
  it('T21 evidence_summary_log_bounded', async () => {
    const names = ['x'.repeat(500), ' runs=1:failure:9 class=real', 'line\nbreak\u0001',
      'a'.repeat(79) + '😀tail', 'lone\ud800', ...Array.from({ length: 25 }, (_, i) => `job ${i}`)];
    const f = recoveryWorld({ conclusion: 'failure', jobs: names.map((name, i) => attemptJob(2000 + i, name, 1, 'failure')) });
    expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: true });
    expect(f.summary()).toHaveLength(1); const line = f.summary()[0];
    const expected = names.slice(0, 10).map(name => encodeURIComponent(Array.from(name.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').toWellFormed()).slice(0, 80).join('')));
    expect(line).toContain(`jobs=${expected.join(',')}`);
    expect(line).toMatch(/\+20 more$/);
    expect(line.split('jobs=')[1].split('+')[0].replace(/[, ]+$/, '').split(',')).toHaveLength(10);
    expect(line).not.toMatch(/[\r\n\u0001]/); expect(line).not.toContain('AssertionError');
    expect(line).not.toContain(' runs=1:failure:9 class=real');
  });
  it('T21 evidence_summary_log_bounded encoding fallback never drops the line', async () => {
    const f = recoveryWorld({ conclusion: 'failure', jobs: [attemptJob(901, 'unit', 1, 'failure')] });
    const encoding = vi.spyOn(globalThis, 'encodeURIComponent').mockImplementation(() => { throw Error('encoding unavailable'); });
    try {
      expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: true });
      expect(f.summary()).toHaveLength(1); expect(f.summary()[0]).toContain('jobs=unavailable');
    } finally { encoding.mockRestore(); }
  });
});


describe('evidence summary route identity isolation', () => {
  it.each(['head', 'PR'])('T20 evidence_summary_log_line isolates two %s identities and claim state', async dimension => {
    const f = recoveryWorld({ conclusion: 'failure', jobs: [attemptJob(901, 'unit', 1, 'failure')] });
    const original = f.exec.getMockImplementation(); let second = false;
    const nextHead = 'e'.repeat(40), nextPr = dimension === 'PR' ? 43 : 42;
    f.exec.mockImplementation((file, args, options) => {
      const response = original(file, args, options);
      return second && typeof response === 'string' ? response.replaceAll(identity.head, nextHead)
        .replaceAll('pr-42-', `pr-${nextPr}-`).replaceAll('"id":701', '"id":702') : response;
    });
    expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: true });
    second = true;
    // Refuse the next identity: claim=won from the preceding route must not leak.
    f.options.io.ledger.claim({ ...identity, pr: nextPr, head: nextHead, kind: 'route' });
    expect(await routeMqFailureOnHold({ ...f.options, pr: nextPr, head: nextHead })).toMatchObject({ routed: false });
    expect(f.summary()).toHaveLength(2);
    expect(f.summary()[0]).toBe(`mq-failure-recovery: #42 evidence head=${identity.head} class=real complete=true failureProven=false claim=won failed=1 runs=701:failure:1 jobs=unit`);
    expect(f.summary()[1]).toBe(`mq-failure-recovery: #${nextPr} evidence head=${nextHead} class=real complete=true failureProven=false claim=refused failed=1 runs=702:failure:1 jobs=unit`);
    expect(f.writes()).toHaveLength(2);
  });
});
