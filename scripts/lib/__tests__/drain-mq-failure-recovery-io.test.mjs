import { describe, expect, it, vi } from 'vitest';
import { createDrainMqFailureRecoveryIo, routeMqFailureOnHold, createMqFailureRouteQueue } from '../drain-mq-failure-recovery-io.mjs';
import { classifyMqFailureEvidence } from '../mq-failure-evidence.mjs';
import { createMqFailureLedger } from '../mq-failure-ledger.mjs';
import { parseMqFailureRoute } from '../mq-failure-route.mjs';
import { admitMqFailureRoute } from '../../conveyor/mq-failure-intake.mjs';

const identity = { repo: 'acme/web', pr: 42, head: 'a'.repeat(40) };
const mergeHead = 'b'.repeat(40);
const branch = `gh-readonly-queue/main/pr-${identity.pr}-${'c'.repeat(40)}`;
const guard = { hold: true, line: `mq-same-head-failed: #42 head ${identity.head} — failed_checks` };
const failureLog = 'FAIL tests/widget.test.mjs > keeps state\nAssertionError: expected true';
function fixture(mode = 'real', jobLog = failureLog, scenario = {}) {
  const subject = scenario.identity ?? identity;
  let state = {};
  const ledger = createMqFailureLedger({ io: { atomicUpdate(update) {
    const next = update(structuredClone(state)); state = structuredClone(next.state); return next.result;
  } } });
  const event = { __typename: 'RemovedFromMergeQueueEvent', reason: 'failed_checks',
    createdAt: '2026-11-08T10:00:00Z', beforeCommit: { oid: mergeHead,
      parents: { nodes: [{ oid: 'c'.repeat(40) }, { oid: subject.head }] } } };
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
    if (args[0] === 'pr' && args[1] === 'view') return JSON.stringify({ headRefOid: mode === 'stale head' ? 'd'.repeat(40) : subject.head,
      mergeStateStatus: mode === 'conflict' ? 'DIRTY' : 'CLEAN', baseRefName: 'main', state: 'OPEN', isDraft: false,
      labels: mode === 'unknown labels' ? null : [{ name: 'ready-to-merge' }] });
    const endpoint = args.find(arg => arg.startsWith(`repos/${subject.repo}/`));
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
    if (scenario.runs && endpoint?.includes('/actions/runs?')) return JSON.stringify({
      total_count: scenario.runs.length, workflow_runs: scenario.runs.map(row => ({
        event: 'merge_group', head_sha: mergeHead,
        head_branch: `gh-readonly-queue/main/pr-${subject.pr}-${'c'.repeat(40)}`, ...row })) });
    const jobRequest = endpoint?.match(/\/actions\/runs\/(\d+)\/jobs\?/);
    if (scenario.jobs && jobRequest) {
      const query = new URLSearchParams(endpoint.split('?')[1]);
      const rows = scenario.jobs(Number(jobRequest[1]), query);
      return JSON.stringify({ total_count: rows.length, jobs: rows.slice((Number(query.get('page')) - 1) * 100,
        Number(query.get('page')) * 100), ...scenario.pageOverride?.(query) });
    }
    const logRequest = endpoint?.match(/\/actions\/jobs\/(\d+)\/logs$/);
    if (scenario.jobs && logRequest) return scenario.log?.(Number(logRequest[1])) ?? jobLog;
    if (endpoint?.includes('/actions/runs?')) return JSON.stringify({ total_count: mode === 'oversized runs' ? 1001 : 1,
      workflow_runs: [{ id: 701, event: 'merge_group', head_sha: mode === 'wrong run commit' ? 'd'.repeat(40) : mergeHead,
        head_branch: branch, conclusion: 'failure' }] });
    if (endpoint?.includes('/actions/runs/701/jobs?')) {
      const sibling = mode === 'cancelled sibling' ? 'cancelled' : mode === 'timed out sibling' ? 'timed_out' : null;
      return JSON.stringify({ total_count: sibling ? 2 : 1, jobs: [{ id: 901, name: 'unit', status: 'completed', conclusion: 'failure', run_attempt: 1 },
        ...(sibling ? [{ id: 902, name: 'e2e', status: 'completed', conclusion: sibling, run_attempt: 1 }] : [])] });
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
  const options = { ...subject, guard, dryRun: false, authorize: () => true, log, io };
  return { options, exec, log, ledger, writes: () => exec.mock.calls.filter(([, args]) => args.includes('POST') || (args[0] === 'pr' && args[1] === 'comment')) };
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


// Shape of the retained 33 first-attempt and seven cancelled rerun jobs.
describe('drain all-attempt acceptance', () => {
  const job = (id, name, conclusion = 'failure', run_attempt = 1) => ({ id, name, conclusion, run_attempt, status: 'completed' });
  const failedNames = [...Array.from({ length: 6 }, (_, i) => `soak-shard (${i + 1})`), 'daemon-soak'];
  function attempts(overrides = {}) {
    const failures = failedNames.map((name, i) => job(901 + i, name));
    const latest = failures.map((row, i) => ({ ...row, id: 1200 + i, conclusion: 'cancelled', run_attempt: 2 }));
    const all = [...failures, ...Array.from({ length: 25 }, (_, i) => job(1000 + i, `passing ${i}`, 'success')),
      job(1100, 'skipped', 'skipped'), ...latest];
    return fixture('real', failureLog, { runs: [{ id: 701, conclusion: 'cancelled' }],
      jobs: () => all, ...overrides, latest, all });
  }
  const read = f => f.options.io.collectEvidence({ removal: { ...f.options, mergeGroupHead: mergeHead } });
  function incomplete(evidence) {
    expect(evidence.complete).toBe(false); expect(evidence.failureProven).not.toBe(true);
    expect(classifyMqFailureEvidence(evidence)).toBe('unknown');
  }
  const summaryLines = f => f.log.mock.calls.map(([line]) => line).filter(line => line.includes(' evidence head='));
  const summary = ({ head = identity.head, pr = identity.pr, classification = 'real', complete = true,
    claim = 'refused', count = 7, runs = '701:cancelled:7', names = failedNames } = {}) =>
    `mq-failure-recovery: #${pr} evidence head=${head} class=${classification} complete=${complete} failureProven=false claim=${claim} failed=${count} runs=${runs} jobs=${names.map(encodeURIComponent).join(',')}`;
  async function holdSlot(f) {
    await f.ledger.claim({ repo: f.options.repo, pr: f.options.pr, head: f.options.head, kind: 'route' });
    return vi.spyOn(f.ledger, 'claim');
  }

  it('jobs_endpoint_requests_filter_all', async () => {
    // Run 47462793123's latest attempt contains all 33 jobs, including 26 non-cancelled rows.
    const rows = [...failedNames.map((name, i) => job(1200 + i, name, 'cancelled', 2)),
      ...Array.from({ length: 25 }, (_, i) => job(1300 + i, `passing ${i}`, 'success', 2)),
      job(1400, 'skipped', 'skipped', 2)];
    const f = attempts({ runs: [{ id: 47462793123, conclusion: 'cancelled' }], jobs: () => rows });
    const evidence = await read(f);
    expect(rows).toHaveLength(33);
    expect(rows.filter(row => row.conclusion === 'cancelled')).toHaveLength(7);
    expect(evidence).toEqual({ failedJobs: [], testFiles: [], assertions: [], complete: false });
    incomplete(evidence);
    const calls = f.exec.mock.calls.filter(([, args]) => args.some(arg => /\/actions\/runs\/47462793123\/jobs\?/.test(arg)));
    expect(calls).toHaveLength(1);
    expect(calls[0][0]).toBe('gh');
    expect(calls[0][1]).toEqual(['api', `repos/${identity.repo}/actions/runs/47462793123/jobs?filter=all&per_page=100&page=1`]);
  });
  it('timed_out_job_keeps_page_incomplete', async () => {
    const f = fixture('timed out sibling'); incomplete(await read(f));
    expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: false }); expect(f.writes()).toEqual([]);
  });
  it.each([undefined, null, 42])('conclusion_not_string_is_invalid (%s)', async conclusion => {
    const f = attempts({ runs: [{ id: 701, conclusion: 'failure' }, { id: 702, conclusion }] });
    const evidence = await read(f);
    expect(evidence).toEqual({ failedJobs: [], testFiles: [], assertions: [], complete: false });
    incomplete(evidence);
    expect(f.exec.mock.calls.some(([, args]) => args.some(arg => /\/jobs\?/.test(arg)))).toBe(false);
  });
  it('duplicate_job_id_across_attempts_refused', async () => {
    const rows = [...Array.from({ length: 100 }, (_, i) => job(1000 + i, `pass ${i}`, 'success')),
      job(1000, 'duplicate identity', 'failure', 2)];
    const f = attempts({ runs: [{ id: 701, conclusion: 'failure' }], jobs: () => rows });
    incomplete(await read(f));
    expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: false }); expect(f.writes()).toEqual([]);
    expect(f.exec.mock.calls.some(([, args]) => args.some(arg => /\/actions\/jobs\/\d+\/logs$/.test(arg)))).toBe(false);
  });
  it('route_slot_claimed_nothing_published', async () => {
    const f = attempts(), active = f.options.io.forRoute();
    // This regression tests the existing route contract with already-collected T2 evidence.
    active.collectEvidence = vi.fn(async () => ({ complete: true, failedJobs: failedNames,
      testFiles: ['tests/widget.test.mjs'], assertions: failureLog.split('\n') }));
    const claim = await holdSlot(f);
    expect(await routeMqFailureOnHold({ ...f.options, io: { ...active, forRoute: undefined } }))
      .toMatchObject({ routed: false, reason: 'Already routed this head' });
    expect(classifyMqFailureEvidence(await active.collectEvidence())).toBe('real');
    expect(claim).toHaveBeenCalledTimes(1);
    expect(claim).toHaveBeenCalledWith(expect.objectContaining({ ...identity, kind: 'route' }));
    expect(f.writes()).toEqual([]);
  });
  it.each([true, false])('adapter_through_collector_cancelled_latest (filter-aware=%s)', async filterAware => {
    const rows = [job(901, 'attempt one'), job(902, 'cancelled rerun', 'cancelled', 2)];
    const f = attempts({ jobs: (_id, query) => !filterAware || query.get('filter') !== 'all' ? rows.slice(1) : rows });
    const evidence = await read(f);
    if (filterAware) {
      expect(evidence).toMatchObject({ complete: true, failedJobs: ['attempt one'], testFiles: ['tests/widget.test.mjs'],
        assertions: failureLog.split('\n') });
      expect(classifyMqFailureEvidence(evidence)).toBe('real');
    } else {
      expect(evidence).toEqual({ failedJobs: [], testFiles: [], assertions: [], complete: false }); incomplete(evidence);
    }
  });
  it.each([false, true])('adapter_through_collector_page_two_failure (missing=%s)', async missing => {
    const rows = [...Array.from({ length: 100 }, (_, i) => job(1000 + i, `non-failure ${i}`, i % 2 ? 'cancelled' : 'success')),
      job(901, 'page two failed', 'failure', 2)];
    const f = attempts({ runs: [{ id: 701, conclusion: 'failure' }], jobs: () => rows,
      pageOverride: query => missing && query.get('page') === '2' ? { jobs: [] } : {} });
    const evidence = await read(f);
    if (missing) {
      incomplete(evidence);
      expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: false }); expect(f.writes()).toEqual([]);
    } else {
      expect(evidence).toMatchObject({ complete: true, failedJobs: ['page two failed'], testFiles: ['tests/widget.test.mjs'] });
      expect(classifyMqFailureEvidence(evidence)).toBe('real');
    }
    expect(f.exec.mock.calls.filter(([, args]) => args.some(arg => /\/jobs\?/.test(arg))).slice(0, 2)
      .map(([, args]) => new URLSearchParams(args[1].split('?')[1]).get('page'))).toEqual(['1', '2']);
  });
  it('stale_attempt_failure_not_counted', async () => {
    const a = job(901, 'A'), b = job(903, 'B', 'failure', 2), passedA = job(902, 'A', 'success', 2);
    const f = attempts({ runs: [{ id: 701, conclusion: 'failure' }],
      jobs: (_id, query) => query.get('filter') === 'all' ? [a, passedA, b] : [passedA, b] });
    const evidence = await read(f);
    expect(evidence).toMatchObject({ complete: true, failedJobs: ['B'], testFiles: ['tests/widget.test.mjs'], assertions: failureLog.split('\n') });
    expect(classifyMqFailureEvidence(evidence)).toBe('real');
    expect(f.exec.mock.calls.filter(([, args]) => args.some(arg => /\/actions\/jobs\/\d+\/logs$/.test(arg)))
      .map(([, args]) => args.find(arg => /\/logs$/.test(arg)))).toEqual([
        `repos/${identity.repo}/actions/jobs/903/logs`]);
  });

  function assertionThenInfra() {
    // T25: the latest success-or-failure row decides; attempt 2 replaces the assertion failure.
    const assertion = job(901, 'A'), infra = job(902, 'A', 'failure', 2);
    return attempts({ runs: [{ id: 701, conclusion: 'failure' }],
      jobs: (_id, query) => query.get('filter') === 'all' ? [assertion, infra] : [infra],
      log: id => id === 901 ? failureLog : 'The runner has lost communication with the server.' });
  }
  it('assertion_then_infra_failure_gives_infra', async () => {
    const f = assertionThenInfra();
    const evidence = await read(f);
    expect(evidence).toEqual({ failedJobs: ['A'], testFiles: [], assertions: ['The runner has lost communication with the server.'], complete: true });
    expect(classifyMqFailureEvidence(evidence)).toBe('infra');
    expect(f.exec.mock.calls.filter(([, args]) => args.some(arg => /\/actions\/jobs\/\d+\/logs$/.test(arg)))
      .map(([, args]) => args.find(arg => /\/logs$/.test(arg)))).toEqual([
        `repos/${identity.repo}/actions/jobs/902/logs`]);
    expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: false });
    expect(f.writes()).toEqual([]);
  });

  it('evidence_summary_log_line (infra)', async () => {
    const f = assertionThenInfra();
    expect(await routeMqFailureOnHold(f.options)).toMatchObject({ routed: false });
    expect(summaryLines(f)).toEqual([expect.stringContaining('class=infra complete=true')]);
    expect(f.writes()).toEqual([]);
  });

  it.each(['refused', 'won', 'none', 'unreadable'])('evidence_summary_log_line (claim=%s)', async claimState => {
    const f = attempts(claimState === 'none' ? { jobs: () => [job(1200, 'cancelled', 'cancelled', 2)] } : {});
    if (claimState === 'refused') await holdSlot(f);
    if (claimState === 'unreadable') vi.spyOn(f.ledger, 'claim').mockImplementation(() => { throw Error('ledger unavailable'); });
    const result = await routeMqFailureOnHold(f.options);
    expect(result.routed).toBe(claimState === 'won');
    expect(summaryLines(f)).toEqual([claimState === 'none'
      ? summary({ classification: 'unknown', complete: false, claim: 'none', count: 0, runs: '701:cancelled:0', names: [] })
      : summary({ claim: claimState })]);
    if (claimState === 'refused') expect(f.log).toHaveBeenCalledWith(
      'mq-failure-recovery: #42 route slot held by an earlier exit; real evidence not routed');
    expect(f.writes()).toHaveLength(claimState === 'won' ? 2 : 0);
  });
  it.each([false, true])('evidence_summary_log_line (cancelled sibling first=%s)', async siblingFirst => {
    const main = { id: 701, conclusion: 'cancelled' }, sibling = { id: 702, conclusion: 'cancelled' };
    const rows = failedNames.map((name, i) => job(901 + i, name));
    const f = attempts({ runs: siblingFirst ? [sibling, main] : [main, sibling],
      jobs: id => id === 701 ? rows : [job(1300, 'sibling', 'cancelled')] });
    await holdSlot(f); await routeMqFailureOnHold(f.options);
    const expectedRuns = siblingFirst ? '702:cancelled:0,701:cancelled:7' : '701:cancelled:7,702:cancelled:0';
    expect(summaryLines(f)).toEqual([summary({ runs: expectedRuns })]); expect(f.writes()).toEqual([]);
  });
  it('evidence_summary_log_line (two pages one run)', async () => {
    const rows = [...Array.from({ length: 100 }, (_, i) => job(1000 + i, `passing ${i}`, 'success')),
      ...failedNames.map((name, i) => job(901 + i, name))];
    const f = attempts({ jobs: () => rows }); await holdSlot(f); await routeMqFailureOnHold(f.options);
    expect(summaryLines(f)).toEqual([summary()]);
  });
  it.each(['head', 'pr'])('evidence_summary_log_line (isolated consecutive %s)', async change => {
    // Reuse one adapter factory and one ledger, exercising forRoute rather than two unrelated adapters.
    const subjects = [identity, { ...identity, ...(change === 'head' ? { head: 'd'.repeat(40) } : { pr: 43 }) }];
    const first = attempts(), second = attempts({ identity: subjects[1], runs: [{ id: 702, conclusion: 'cancelled' }] });
    let current = first;
    const exec = vi.fn((...args) => current.exec(...args));
    const io = createDrainMqFailureRecoveryIo({ exec, ledger: first.ledger });
    await routeMqFailureOnHold({ ...first.options, io });
    current = second;
    await first.ledger.claim({ ...subjects[1], kind: 'route' });
    await routeMqFailureOnHold({ ...second.options, io });
    expect(summaryLines(first)).toEqual([summary({ claim: 'won' })]);
    expect(summaryLines(second)).toEqual([summary({ ...subjects[1], runs: '702:cancelled:7' })]);
    expect(first.writes()).toHaveLength(2); expect(second.writes()).toEqual([]);
  });
  it('evidence_summary_log_line (fake io without trace)', async () => {
    const f = fixture(), active = f.options.io.forRoute();
    delete active.evidenceTrace;
    await holdSlot(f);
    expect(await routeMqFailureOnHold({ ...f.options, io: { ...active, forRoute: undefined } })).toMatchObject({ routed: false });
    expect(summaryLines(f)).toEqual([summary({ count: 1, runs: '', names: ['unit'] })]);
  });
  it('evidence_summary_log_line (unread evidence has no summary)', async () => {
    const f = fixture(), active = f.options.io.forRoute();
    active.collectEvidence = async () => { throw Error('unreadable'); };
    await routeMqFailureOnHold({ ...f.options, io: { ...active, forRoute: undefined } });
    expect(summaryLines(f)).toEqual([]); expect(f.writes()).toEqual([]);
  });
  it('evidence_summary_log_bounded', async () => {
    const names = ['x'.repeat(500), 'control\u0001\nname', ' runs=1:failure:9 class=real',
      `${'a'.repeat(79)}😀tail`, 'lone\ud800surrogate', ...Array.from({ length: 25 }, (_, i) => `job ${i}`)];
    const f = attempts({ jobs: () => names.map((name, i) => job(901 + i, name)),
      log: () => `${failureLog}\nLOG_TEXT_MUST_NOT_APPEAR` });
    await holdSlot(f); await routeMqFailureOnHold(f.options);
    const lines = summaryLines(f);
    expect(lines).toHaveLength(1);
    const line = lines[0], expectedNames = ['x'.repeat(80), 'control\nname', ' runs=1:failure:9 class=real',
      `${'a'.repeat(79)}😀`, 'lone\ufffdsurrogate', ...Array.from({ length: 5 }, (_, i) => `job ${i}`)];
    expect(line).toMatch(new RegExp(`^mq-failure-recovery: #42 evidence head=${identity.head} class=real complete=true failureProven=false claim=refused failed=30 runs=701:cancelled:30 jobs=`));
    // Pin every displayed token and the omission count, without prescribing the separator before +N more.
    const jobs = line.split(' jobs=')[1];
    expect(jobs.startsWith(expectedNames.map(encodeURIComponent).join(','))).toBe(true);
    expect(jobs.slice(expectedNames.map(encodeURIComponent).join(',').length)).toMatch(/^[, ]*\+20 more$/);
    expect(line).not.toMatch(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/);
    expect(line).not.toContain('LOG_TEXT_MUST_NOT_APPEAR');
    expect(line).not.toContain(' runs=1:failure:9 class=real');
    expect(line).not.toContain('tail'); expect(line).not.toContain('job%205');
    expect(f.writes()).toEqual([]);
  });
  it('evidence_summary_log_bounded (encoding failure fallback)', async () => {
    const f = attempts(); await holdSlot(f);
    const encoder = vi.spyOn(globalThis, 'encodeURIComponent').mockImplementation(() => { throw Error('encoding failed'); });
    let result;
    try { result = await routeMqFailureOnHold(f.options); }
    finally { encoder.mockRestore(); }
    expect(result).toMatchObject({ routed: false, reason: 'Already routed this head' });
    expect(summaryLines(f)).toEqual([`mq-failure-recovery: #42 evidence head=${identity.head} class=real complete=true failureProven=false claim=refused failed=7 runs=701:cancelled:7 jobs=unavailable`]);
    expect(f.writes()).toEqual([]);
  });
});
