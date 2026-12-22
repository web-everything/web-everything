// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import * as mq from '../drain-queue-safety.mjs';
import { mqSameHeadGuard } from '../drain-queue-safety.mjs';
import { evaluateTimedOutHistory } from '../mq-timed-out-history.mjs';
import { enqueuePr } from '../merge-queue-enqueue.mjs';
import * as daemonEvents from '../daemon-events.mjs';
vi.mock('../marker-authorship.mjs', async original => ({
  ...await original(), OPERATOR_LOGINS: ['chalbert', 'another-operator'],
}));
vi.mock('../policy-cascade.mjs', async original => {
  const actual = await original();
  return { ...actual, cascadePolicy: (_name, tool, options) => ({
    ...actual.resolveCascade({ ...options, tool, platform: {}, operatorOverride: {}, envValues: {} }), layered: {},
  }), platformPreference: () => undefined };
});
vi.mock('../settings-files.mjs', async original => ({
  ...await original(), readSettings: () => ({}), readDeclaredSettings: () => ({}),
}));

// Copied fixture and gh stub from same-head-retry; never import another test file.
const head = '6499b61098f2' + '0'.repeat(28);
const prior = 'a'.repeat(40);
const mergeCommit = 'b'.repeat(40);
const pr = 6499, repo = 'fixture/drain';
const NOW = 1_800_000_000_000;
const FILE = 'scripts/lib/__tests__/flaky.test.mjs';
const NAME = 'suite > case';
const AGG = '##[error]Unit shards did not succeed.\n##[error]Process completed with exit code 1.\n';

const removed = () => ({
  __typename: 'RemovedFromMergeQueueEvent', reason: 'failed_checks', createdAt: '2026-11-07T22:21:51Z',
  beforeCommit: { oid: mergeCommit, parents: { nodes: [{ oid: prior }, { oid: head }] } },
});
const added = { __typename: 'AddedToMergeQueueEvent', createdAt: '2026-11-07T23:00:00Z' };
const entry = (test, extra = {}) => ({ test, brokenSha: prior, owner: 'o', reason: 'r', addedAt: NOW - 1000, expiresAt: NOW + 3_600_000, ...extra });
const logOf = (...failures) => `${failures.map(([file, name]) => ` FAIL  ${file} > ${name}`).join('\n')}\n Test Files  ${new Set(failures.map(([file]) => file)).size} failed | 160 passed (161)\n      Tests  ${failures.length} failed | 7000 passed (7001)\n##[error]Process completed with exit code 1.\n`;

function fixture(test) {
  const f = {
    events: [removed()], live: { headRefOid: head, mergeStateStatus: 'CLEAN' },
    list: { ok: true, list: { version: 1, entries: [entry(`${FILE}::${NAME}`)], mode: 'quarantine' } },
    checks: [
      { id: 31, name: 'test-shard (5)', status: 'completed', conclusion: 'failure', output: { title: '', summary: '' } },
      { id: 32, name: 'test', status: 'completed', conclusion: 'failure', output: { title: '', summary: '' } },
      { id: 33, name: 'coverage-merge', status: 'completed', conclusion: 'failure', output: { title: '', summary: '' } },
      { id: 34, name: 'test-shard (1)', status: 'completed', conclusion: 'success', output: { title: '', summary: '' } },
    ],
    logs: { 31: logOf([FILE, NAME]), 32: AGG, 33: AGG }, log: vi.fn(),
  };
  f.exec = vi.fn((command, args) => {
    if (command !== 'gh') throw new Error('unexpected non-GitHub IO');
    if (args.some(arg => arg.includes('isInMergeQueue')))
      return JSON.stringify({ data: { repository: { pullRequest: { isInMergeQueue: false, headRefOid: head } } } });
    if (args.some(arg => arg.includes('timelineItems')))
      return JSON.stringify({ data: { repository: { pullRequest: { timelineItems: { nodes: f.events, pageInfo: { hasPreviousPage: false } } } } } });
    if (args.includes('mergeStateStatus,headRefOid')) return JSON.stringify(f.live);
    const endpoint = args.find(arg => arg.startsWith(`repos/${repo}/`)) ?? '';
    if (endpoint.includes('/check-runs')) return JSON.stringify({ total_count: f.checks.length, check_runs: f.checks });
    const meta = /\/actions\/jobs\/(\d+)$/.exec(endpoint);
    if (meta) {
      const check = f.checks.find(c => String(c.id) === meta[1]);
      return JSON.stringify({ name: f.jobName?.[meta[1]] ?? check?.name, head_sha: f.jobSha ?? mergeCommit });
    }
    const job = /\/actions\/jobs\/(\d+)\/logs/.exec(endpoint);
    if (job) {
      if (f.logs[job[1]] === undefined) throw new Error('log unavailable');
      return f.logs[job[1]];
    }
    // The main-CI history must not be needed for quarantine-covered failures.
    throw new Error(`unexpected GitHub read: ${args.join(' ')}`);
  });
  f.guard = () => mqSameHeadGuard({ repo, pr, head, exec: f.exec, log: f.log,
    quarantine: { readList: () => f.list, now: () => NOW } });
  test(f);
}


const timeoutEntry = '9a49e1231d49a7e990e66c2244eb94d72a09ac93';
const secondEntry = 'd'.repeat(40);
const mainSha = 'e'.repeat(40);
const timeline = (...nodes) => ({ nodes, hasPreviousPage: false });
const removal = (reason = 'checks_timed_out', bound = head, oid = timeoutEntry) => ({
  ...removed(), reason, beforeCommit: { oid, parents: { nodes: [{ oid: prior }, ...(bound ? [{ oid: bound }] : [])] } },
});
const add = () => ({ ...added });
const row = (oid = timeoutEntry, extra = {}) => ({ id: 51, head_sha: oid,
  event: 'merge_group', head_branch: `gh-readonly-queue/main/pr-${pr}-${head}`,
  status: 'completed', conclusion: 'success', ...extra });
const mainRun = (extra = {}) => ({ id: 102, path: '.github/workflows/ci.yml', event: 'push',
  head_branch: 'main', head_sha: mainSha, status: 'completed', conclusion: 'success',
  created_at: new Date(NOW - 60_000).toISOString(), updated_at: new Date(NOW - 30_000).toISOString(), ...extra });
const page = rows => ({ total_count: rows.length, workflow_runs: rows });
const checkPage = rows => ({ total_count: rows.length, check_runs: rows });
const checkRow = (extra = {}) => ({ id: 71, head_sha: timeoutEntry, status: 'completed', conclusion: 'success', ...extra });
const emptyStatus = () => ({ state: 'pending', total_count: 0, statuses: [] });
const unboundText = 'no commit binding for merge-queue removal; operator must inspect history and enqueue manually';
const unknownText = reason => `unknown removal reason "${reason}"; held until classified (event mq-removal-reason-unknown)`;
const releaseHeldText = 'checks_timed_out retry gates passed; release not yet authorized';
const holdLine = text => `mq-same-head-failed: #${pr} head ${head} — ${text}`;

// Extend the copied stub with explicit timeout/main transports. Unknown IO still throws.
function timedFixture(over = {}) {
  let f;
  fixture(value => { f = value; });
  Object.assign(f, { events: [removal()], runs: { [timeoutEntry]: page([]), [secondEntry]: page([]) },
    statuses: { [timeoutEntry]: emptyStatus(), [secondEntry]: emptyStatus() },
    checkRuns: { [timeoutEntry]: checkPage([]), [secondEntry]: checkPage([]),
      [mergeCommit]: checkPage(over.checks ?? f.checks) },
    main: page([mainRun()]), mainHead: mainSha, rest: {}, appendEvent: vi.fn(() => true), eventSeen: new Set(), ...over });
  const baseExec = f.exec;
  f.exec = vi.fn((command, args, opts) => {
    if (command !== 'gh') throw new Error('unexpected non-GitHub IO');
    const endpoint = args.find(a => a.startsWith('repos/')) ?? '';
    let value;
    const run = /\/actions\/runs\?head_sha=([0-9a-f]{40})/.exec(endpoint);
    const status = /\/commits\/([0-9a-f]{40})\/status(?:\?|$)/.exec(endpoint);
    const checkRun = /\/commits\/([0-9a-f]{40})\/check-runs(?:\?|$)/.exec(endpoint);
    const rest = /\/git\/commits\/([0-9a-f]{40})$/.exec(endpoint);
    if (run) value = f.runs[run[1]];
    else if (status) value = f.statuses[status[1]];
    else if (checkRun) value = f.checkRuns[checkRun[1]];
    else if (endpoint.includes('/actions/workflows/ci.yml/runs?')) value = f.main;
    else if (endpoint.endsWith('/git/ref/heads/main')) value = { object: { sha: f.mainHead } };
    else if (rest) value = f.rest[rest[1]];
    else return baseExec(command, args, opts);
    if (value instanceof Error) throw value;
    if (value === undefined) throw new Error('fixture evidence missing');
    return typeof value === 'string' ? value : JSON.stringify(value);
  });
  f.guard = (options = {}) => mqSameHeadGuard({ repo: f.repo ?? repo, pr, head: f.head ?? head,
    exec: f.exec, log: f.log, bindingLog: f.log, now: NOW,
    quarantine: { readList: null }, readFreeze: () => ({ frozen: false }),
    appendEvent: f.appendEvent, eventSeen: f.eventSeen, ...options });
  f.toCalls = () => f.exec.mock.calls.filter(([, args]) => args.includes('mergeStateStatus,headRefOid')
    || args.some(a => /\/actions\/runs\?head_sha=|\/commits\/[^/]+\/(?:status|check-runs)|\/actions\/workflows\/ci.yml\/runs|\/git\/ref\/heads\/main/.test(a)));
  f.mergeReads = () => f.exec.mock.calls.filter(([, args]) => args.includes('mergeStateStatus,headRefOid'));
  return f;
}
function held(f, code) {
  const result = f.guard();
  expect(result.hold).toBe(true);
  expect(result.code).toBe(code);
  return result;
}
function releaseHeld(f) {
  const result = held(f, 'timed-out-release-held');
  expect(result.line).toBe(holdLine(releaseHeldText));
  return result;
}
const twoEntries = () => [removal(), add(), removal('checks_timed_out', head, secondEntry)];
const staleRun = () => mainRun({ created_at: new Date(NOW - 4 * 3600_000).toISOString(), updated_at: new Date(NOW - 3 * 3600_000).toISOString() });
const budgetFixture = () => timedFixture({ events: twoEntries(), main: page([staleRun()]) });

beforeEach(() => { vi.stubEnv('WE_UNDER_TEST', '1'); vi.useFakeTimers(); vi.setSystemTime(NOW); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe('same-head checks_timed_out hold-only retry gates', () => {
  it('TO-1 holds the CLEAN #7526 shape with zero runs and empty pending status', () => {
    releaseHeld(timedFixture());
  });
  it.each(['failure', 'timed_out', 'cancelled', 'in_progress'])('TO-2 refuses entry outcome %s', outcome => {
    const r = row(timeoutEntry, outcome === 'in_progress' ? { status: outcome, conclusion: null } : { conclusion: outcome });
    held(timedFixture({ runs: { [timeoutEntry]: page([r]) } }), 'timed-out-run-evidence');
  });
  it('TO-3 counts two manual adds after the first timeout toward the cap', () => {
    const f = timedFixture({ events: [removal(), add(), add(), removal()] });
    expect(held(f, 'timed-out-history').line).toContain('cap reached: 2/2');
    expect(f.toCalls()).toHaveLength(0);
  });
  it('TO-4 mixed failed_checks holds at history without invoking the failed_checks reader', () => {
    const f = timedFixture({ events: [removal(), removal('failed_checks')] });
    held(f, 'timed-out-history');
    expect(f.exec.mock.calls.filter(([, args]) => args.some(a => /check-runs|actions\/jobs/.test(a)))).toHaveLength(0);
    expect(f.toCalls()).toHaveLength(0);
  });
  it.each(['BLOCKED', 'UNSTABLE', 'moved'])('TO-5 [MP-5] refuses PR state %s', state => {
    const f = timedFixture({ live: { headRefOid: state === 'moved' ? prior : head, mergeStateStatus: state === 'moved' ? 'CLEAN' : state } });
    held(f, 'timed-out-not-clean');
    expect(f.toCalls().some(([, args]) => args.some(a => a.includes('/actions/workflows/')))).toBe(false);
  });
  it.each([
    ['red', page([mainRun({ conclusion: 'failure' })]), mainSha],
    ['timed_out', page([mainRun({ conclusion: 'timed_out' })]), mainSha],
    ['read throws', new Error('main unreadable'), mainSha],
    ['stale', page([staleRun()]), prior],
    ['no deciding run', page([mainRun({ conclusion: 'cancelled' })]), mainSha],
    ['missing main page', null, mainSha],
  ])('TO-6 [MP-2] [MP-7] holds when main is %s', (_name, main, mainHead) => {
    held(timedFixture({ main, mainHead }), 'timed-out-main-not-green');
  });

  it('TO-7 emits one unknown-reason event per repo/pr/head/reason', async () => {
    const appendEvent = vi.fn(() => true), eventSeen = new Set();
    const f = timedFixture({ events: [removal('ci_setup_dead')], appendEvent, eventSeen });
    expect(held(f, 'removal-reason-unknown').line).toBe(holdLine(unknownText('ci_setup_dead')));
    f.guard(); await Promise.resolve();
    expect(appendEvent.mock.calls).toEqual([[{ kind: 'mq-removal-reason-unknown', repo, pr, daemon: 'drain',
      detail: { head, reason: 'ci_setup_dead', entry: timeoutEntry } }]]);
    // Queue stub remains bound to the requested live head for each independent key.
    for (const change of [{ repo: 'other/drain' }, { head: prior }, { reason: 'new_reason' }]) {
      const g = timedFixture({ events: [removal(change.reason ?? 'ci_setup_dead', change.head ?? head)], appendEvent, eventSeen });
      const base = g.exec;
      if (change.head) g.exec = vi.fn((cmd, args, opts) => args.some(a => a.includes('isInMergeQueue'))
        ? JSON.stringify({ data: { repository: { pullRequest: { isInMergeQueue: false, headRefOid: prior } } } }) : base(cmd, args, opts));
      g.repo = change.repo; g.head = change.head;
      g.guard(); g.guard();
    }
    await Promise.resolve(); expect(appendEvent).toHaveBeenCalledTimes(4);
  });
  it('TO-7 cleans control characters and cuts the reason to forty in line and event', async () => {
    const reason = 'ci_\u0000' + 'x'.repeat(60), safe = ('ci_ ' + 'x'.repeat(60)).slice(0, 40);
    const f = timedFixture({ events: [removal(reason)] });
    expect(held(f, 'removal-reason-unknown').line).toBe(holdLine(unknownText(safe)));
    await Promise.resolve();
    expect(f.appendEvent).toHaveBeenCalledWith(expect.objectContaining({ detail: { head, reason: safe, entry: timeoutEntry } }));
  });
  it.each(['reject', 'false'])('TO-7 [MP-8] append %s still holds without throwing', async mode => {
    const appendEvent = vi.fn(() => mode === 'reject' ? Promise.reject(new Error('sink refused')) : false);
    const f = timedFixture({ events: [removal('ci_setup_dead')], appendEvent });
    expect(held(f, 'removal-reason-unknown').line).toBe(holdLine(unknownText('ci_setup_dead')));
    await Promise.resolve(); await Promise.resolve();
    expect(appendEvent).toHaveBeenCalledTimes(1);
    expect(f.guard().hold).toBe(true);
  });
  it.each(['false', 'reject', 'throw'])('TO-7c [MP-8] append %s retries next pass, then true suppresses later calls', async mode => {
    const appendEvent = vi.fn().mockImplementationOnce(() => {
      if (mode === 'reject') return Promise.reject(new Error('sink refused'));
      if (mode === 'throw') throw new Error('sink threw');
      return false;
    }).mockReturnValue(true);
    const f = timedFixture({ events: [removal('ci_setup_dead')], appendEvent, eventSeen: new Set() });
    held(f, 'removal-reason-unknown');
    await Promise.resolve(); await Promise.resolve();
    expect(appendEvent).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 6; i++) await Promise.resolve();
    held(f, 'removal-reason-unknown');
    await Promise.resolve(); await Promise.resolve();
    expect(appendEvent).toHaveBeenCalledTimes(2);
    held(f, 'removal-reason-unknown');
    await Promise.resolve(); await Promise.resolve();
    expect(appendEvent).toHaveBeenCalledTimes(2);
  });
  it('TO-7c [MP-8] same-tick passes with a pending append make one call', async () => {
    let resolveAppend;
    const appendEvent = vi.fn(() => new Promise(resolve => { resolveAppend = resolve; }));
    const f = timedFixture({ events: [removal('ci_setup_dead')], appendEvent, eventSeen: new Set() });
    held(f, 'removal-reason-unknown');
    held(f, 'removal-reason-unknown');
    expect(appendEvent).toHaveBeenCalledTimes(1);
    resolveAppend(true);
    await Promise.resolve(); await Promise.resolve();
    held(f, 'removal-reason-unknown');
    expect(appendEvent).toHaveBeenCalledTimes(1);
  });
  it('TO-7 default writer is hermetic under test', async () => {
    const spy = vi.spyOn(daemonEvents, 'appendDaemonEvent').mockResolvedValue(true);
    const f = timedFixture({ events: [removal('ci_setup_dead')], appendEvent: undefined });
    expect(held(f, 'removal-reason-unknown').line).toBe(holdLine(unknownText('ci_setup_dead')));
    await Promise.resolve(); expect(spy).not.toHaveBeenCalled();
  });
  it('TO-8 every new hold line decodes to exactly its named code', () => {
    expect(mq.MQ_SAME_HEAD_HOLD_CODES).toContain('timed-out-release-held');
    expect(mq.mqSameHeadHoldCode(holdLine(releaseHeldText))).toBe('timed-out-release-held');
    for (const [code, f] of [
      ['timed-out-history', timedFixture({ events: [removal(), add()] })],
      ['timed-out-run-evidence', timedFixture({ runs: {} })],
      ['timed-out-not-clean', timedFixture({ live: { headRefOid: head, mergeStateStatus: 'BLOCKED' } })],
      ['timed-out-main-not-green', timedFixture({ main: page([]) })],
      ['timed-out-release-held', timedFixture()],
      ['removal-reason-unknown', timedFixture({ events: [removal('new')] })],
    ]) {
      const result = held(f, code);
      expect(mq.mqSameHeadHoldCode(result.line)).toBe(code);
    }
  });
  it.each(['timeline', 'REST'])('TO-9a [MP-5] older-head %s binding preserves the exact release with no TO read or event', binding => {
    const event = removal('checks_timed_out', binding === 'timeline' ? prior : null);
    const f = timedFixture({ events: [event], rest: { [timeoutEntry]: { sha: timeoutEntry, parents: [{ sha: mergeCommit }, { sha: prior }] } } });
    expect(mq.decideMqSameHead({ pr, head, timeline: timeline(removal('checks_timed_out', prior)) })).toEqual({ hold: false, line: null });
    expect(f.guard()).toEqual({ hold: false, line: null });
    expect(f.toCalls()).toHaveLength(0); expect(f.appendEvent).not.toHaveBeenCalled();
  });
  it.each(['bindingError', 'inconclusive REST'])('TO-9b [MP-6] %s remains unbound and holds without TO reads or event', binding => {
    const event = binding === 'bindingError' ? { ...removal(), beforeCommit: null, bindingError: true } : removal('checks_timed_out', null);
    const f = timedFixture({ events: [event] });
    expect(held(f, 'removal-unbound').line).toBe(holdLine(unboundText));
    expect(f.toCalls()).toHaveLength(0); expect(f.appendEvent).not.toHaveBeenCalled();
  });
  it.each([['timeout', timedFixture], ['failed_checks infra', infraFixture]])('TO-10 %s: timeout is held without enqueue; infra preserves enqueue arguments and expectedHeadOid', (_name, makeFixture) => {
    const source = readFileSync(new URL('../../merge-ai-prs.mjs', import.meta.url), 'utf8');
    const start = source.indexOf('  function enqueueWithSameHeadGuard(');
    const end = source.indexOf('  // xym8nt4', start);
    expect(start).toBeGreaterThan(0); expect(end).toBeGreaterThan(start);
    const enqueueCalls = [], mutationCalls = [];
    const f = makeFixture();
    {
      const strategy = { enqueue: vi.fn((candidate, sha, options) => {
        enqueueCalls.push([candidate, sha, { ...options, sameHeadAdmission: undefined }]);
        let queued = false;
        const mutationExec = vi.fn((command, args) => {
          if (command === 'git' && args.includes('ls-remote')) return `${prior}\trefs/heads/main\n`;
          if (command !== 'gh') throw new Error('unexpected enqueue IO');
          if (args.includes('id,headRefOid,baseRefName')) return JSON.stringify({ id: 'PR_fixture', headRefOid: head, baseRefName: 'main' });
          if (args.some(a => a.includes('enqueuePullRequest'))) {
            mutationCalls.push([command, args]); queued = true;
            return JSON.stringify({ data: { enqueuePullRequest: { mergeQueueEntry: { id: 'MQ_fixture' } } } });
          }
          if (args.some(a => a.includes('isInMergeQueue'))) return JSON.stringify({ data: { repository: { pullRequest: { isInMergeQueue: queued, headRefOid: head } } } });
          throw new Error('unexpected enqueue read');
        });
        const result = enqueuePr({ repo: candidate.repo, num: candidate.num, headSha: sha, cwd: '/tmp/fixture-checkout', exec: mutationExec,
          preparedSurface: { headSha: sha, base: 'main', baseSha: prior, files: ['backlog/123-fixture.md'] },
          sameHeadAdmission: options.sameHeadAdmission });
        return { enqueued: result.ok === true };
      }) };
      const deps = { drainClearanceAtWrite: () => ({ action: 'merge' }), assertCapability: () => null, localSlug: repo, DRY_RUN: false,
        createMqSameHeadRefreshOptions: () => undefined, mqSameHeadRefreshStore: {},
        mqSameHeadGuard: vi.fn(options => f.guard(options)), mergeStrategy: strategy,
        process: { stderr: { write: vi.fn() } } };
      const enqueue = new Function(...Object.keys(deps), source.slice(start, end) + '\nreturn enqueueWithSameHeadGuard;')(...Object.values(deps));
      const result = enqueue({ repo, num: pr }, head, {}, () => null);
      if (f.events[0].reason === 'checks_timed_out') {
        expect(deps.mqSameHeadGuard.mock.results[0].value.hold).toBe(true);
        expect(deps.mqSameHeadGuard.mock.results[0].value.code).toBe('timed-out-release-held');
        expect(result).toEqual({ enqueued: false, kind: 'mq-same-head-failed',
          reason: holdLine(releaseHeldText), cause: 'unknown' });
        expect(strategy.enqueue).not.toHaveBeenCalled();
        expect(enqueueCalls).toHaveLength(0); expect(mutationCalls).toHaveLength(0);
        return;
      } else {
        expect(result).toEqual({ enqueued: true });
        expect(strategy.enqueue).toHaveBeenCalledTimes(1);
      }
    }
    expect(enqueueCalls).toEqual([[{ repo, num: pr }, head, { sameHeadAdmission: undefined }]]);
    expect(mutationCalls).toHaveLength(1);
    const args = mutationCalls[0][1];
    expect(args).toContain(`sha=${head}`);
    expect(args.join(' ')).toContain('expectedHeadOid:$sha');
    expect(args.join(' ')).not.toMatch(/mergePullRequest|--admin|jump:true/);
  });

  it.each([
    ['TO-11', 'pending status', { state: 'pending', total_count: 1, statuses: [{ state: 'pending' }] }],
    ['TO-11a', 'failure', { state: 'failure', total_count: 0, statuses: [] }],
    ['TO-11b', 'error', { state: 'error', total_count: 0, statuses: [] }],
    ['TO-11c [MP-7]', 'throw', new Error('status refused')],
    ...['not json', '[]', 'null'].map(v => ['TO-11d [MP-7]', v, v]),
    ...[undefined, 'queued'].map(state => ['TO-11e [MP-2] [MP-7]', String(state), { state, total_count: 0, statuses: [] }]),
    ...[undefined, -1, 1.5, '0', 101].map(total_count => ['TO-11f [MP-7]', String(total_count), { state: 'pending', total_count, statuses: [] }]),
    ['TO-11g [MP-7]', 'length mismatch', { state: 'success', total_count: 1, statuses: [] }],
    ['TO-11g [MP-2] [MP-7]', 'missing statuses', { state: 'success', total_count: 0 }],
  ])('%s refuses combined status %s', (_id, _name, status) => {
    held(timedFixture({ statuses: { [timeoutEntry]: status } }), 'timed-out-run-evidence');
  });
  it('TO-11 empty pending/0 is absence of statuses and still holds after gates pass', () => { releaseHeld(timedFixture()); });
  it('TO-11h success with one status still holds after gates pass', () => {
    releaseHeld(timedFixture({ statuses: { [timeoutEntry]: { state: 'success', total_count: 1, statuses: [{ state: 'success' }] } } }));
  });

  it.each([
    ['TO-CR-1', 'completed/failure', checkPage([checkRow({ conclusion: 'failure' })])],
    ['TO-CR-2', 'in_progress', checkPage([checkRow({ status: 'in_progress', conclusion: null })])],
    ...['cancelled', 'timed_out', 'action_required', 'stale'].map(conclusion =>
      ['TO-CR-3', conclusion, checkPage([checkRow({ conclusion })])]),
    ['TO-CR-4', 'length mismatch', { total_count: 1, check_runs: [] }],
    ...[101, '0', undefined].map(total_count => ['TO-CR-4', `count ${total_count}`, { total_count, check_runs: [] }]),
    ['TO-CR-5', 'another head', checkPage([checkRow({ head_sha: prior })])],
    ['TO-CR-5', 'duplicate ids', checkPage([checkRow(), checkRow()])],
    ['TO-CR-6', 'read throws', new Error('check runs refused')],
    ...['not json', '[]', 'null'].map(value => ['TO-CR-6', value, value]),
  ])('%s refuses check runs: %s before PR state or main', (_id, _name, checks) => {
    const f = timedFixture({ checkRuns: { [timeoutEntry]: checks } });
    const result = f.guard();
    expect(f.mergeReads()).toHaveLength(0);
    expect(f.toCalls().some(([, args]) => args.some(a => /workflows|git\/ref/.test(a)))).toBe(false);
    expect(result.hold).toBe(true);
    expect(result.code).toBe('timed-out-run-evidence');
  });
  it('TO-CR-7 refuses a failing check run only on the second entry before PR state or main', () => {
    const f = timedFixture({ events: twoEntries(), checkRuns: { [timeoutEntry]: checkPage([]),
      [secondEntry]: checkPage([checkRow({ head_sha: secondEntry, conclusion: 'failure' })]) } });
    const result = f.guard();
    expect(f.mergeReads()).toHaveLength(0);
    expect(f.toCalls().some(([, args]) => args.some(a => /workflows|git\/ref/.test(a)))).toBe(false);
    expect(result.hold).toBe(true);
    expect(result.code).toBe('timed-out-run-evidence');
  });
  it('TO-CR-8 completed success and neutral check runs still hold after gates pass', () => {
    const f = timedFixture({ checkRuns: { [timeoutEntry]: checkPage([checkRow(), checkRow({ id: 72, conclusion: 'neutral' })]) } });
    releaseHeld(f);
    expect(f.toCalls().filter(([, args]) => args.includes(`repos/${repo}/commits/${timeoutEntry}/check-runs?filter=all&per_page=100`))).toHaveLength(1);
  });

  it('TO-RB two entries and stale-but-HEAD main use exactly nine TO reads', () => {
    const f = budgetFixture(); releaseHeld(f);
    expect(f.toCalls()).toHaveLength(9);
    expect(f.exec.mock.calls).toHaveLength(11); // queue state + timeline, no REST binding
    expect(f.toCalls().filter(([, a]) => a.some(v => v.includes('/actions/runs?head_sha=')))).toHaveLength(2);
    expect(f.toCalls().filter(([, a]) => a.some(v => v.includes('/status?')))).toHaveLength(2);
    expect(f.toCalls().filter(([, a]) => a.some(v => v.includes('/check-runs?filter=all&per_page=100')))).toHaveLength(2);
    expect(f.mergeReads()).toHaveLength(1);
    expect(f.toCalls().filter(([, a]) => a.some(v => v.includes('/actions/workflows/')))).toHaveLength(1);
    expect(f.toCalls().filter(([, a]) => a.some(v => v.endsWith('/git/ref/heads/main')))).toHaveLength(1);
  });
  it('TO-RB stops at TO3 without reading PR state or main', () => {
    const f = timedFixture({ runs: { [timeoutEntry]: page([row(timeoutEntry, { conclusion: 'failure' })]) } });
    held(f, 'timed-out-run-evidence');
    expect(f.mergeReads()).toHaveLength(0);
    expect(f.toCalls().some(([, args]) => args.some(a => /workflows|git\/ref/.test(a)))).toBe(false);
  });
  it('TO-RB-c conflict plus timeout reads merge state exactly once', () => {
    const f = timedFixture({ events: [removal('merge_conflict'), removal()] });
    releaseHeld(f); expect(f.mergeReads()).toHaveLength(1);
  });
  it('TO-RB-d conflict plus timeout with failed run never reads merge state', () => {
    const f = timedFixture({ events: [removal('merge_conflict'), removal()], runs: { [timeoutEntry]: page([row(timeoutEntry, { conclusion: 'failure' })]) } });
    held(f, 'timed-out-run-evidence'); expect(f.mergeReads()).toHaveLength(0);
  });
  it('TO-RB-e [MP-7] lower-only budget refuses the ninth read before exec', () => {
    const f = budgetFixture();
    const result = f.guard({ timedOutReadMax: 8 });
    expect(result.hold).toBe(true); expect(result.code).toBe('timed-out-main-not-green');
    expect(f.toCalls()).toHaveLength(8);
    expect(f.exec.mock.calls.some(([, a]) => a.some(v => v.endsWith('/git/ref/heads/main')))).toBe(false);
  });
  it('TO-RB-e out-of-range budget cannot raise the nine-read cap', () => {
    const f = budgetFixture();
    const result = f.guard({ timedOutReadMax: 99 });
    expect(result.hold).toBe(true); expect(result.code).toBe('timed-out-release-held');
    expect(result.line).toBe(holdLine(releaseHeldText));
    expect(f.toCalls()).toHaveLength(9);
  });
  it('TO-12 three conflicts take precedence with the exact existing cap hold', () => {
    const f = timedFixture({ events: [...Array.from({ length: 3 }, () => removal('merge_conflict')), removal()] });
    const result = held(f, 'merge-conflict-repeated');
    expect(result.line).toBe(holdLine('repeated merge_conflict ejection (3 times); operator must inspect history and enqueue manually'));
    expect(f.toCalls()).toHaveLength(0);
  });
  it('TO-12b two conflicts plus timeout still hold after gates pass', () => {
    releaseHeld(timedFixture({ events: [removal('merge_conflict'), removal('merge_conflict'), removal()] }));
  });
  it.each([
    ['zero runs', () => [removal()], []],
    ['successful run', () => [removal()], [{ status: 'completed', conclusion: 'success' }]],
    ['neutral run', () => [removal()], [{ status: 'completed', conclusion: 'neutral' }]],
    ['skipped run', () => [removal()], [{ status: 'completed', conclusion: 'skipped' }]],
    ['two entries', twoEntries, []],
    ['one conflict', () => [removal('merge_conflict'), removal()], []],
    ['two conflicts', () => [removal('merge_conflict'), removal('merge_conflict'), removal()], []],
  ])('NEGATIVE merge-path: no release on any TO gate pass (%s)', (_name, events, rows) => {
    const nodes = events(), history = evaluateTimedOutHistory({ timeline: timeline(...nodes), head });
    expect(history.ok).toBe(true);
    const result = mq.decideMqSameHead({ pr, head, timeline: timeline(...nodes),
      retryEvidence: { timedOut: { history,
        runs: Object.fromEntries(history.entries.map(oid => [oid, { state: 'read', rows }])),
        mergeState: 'CLEAN', mainGreen: true } } });
    expect(result.hold).toBe(true);
    expect(result.code).toBe('timed-out-release-held');
    expect(result.line).toBe(holdLine(releaseHeldText));
  });
  it('TO-C1 existing failed_checks infra retry is unchanged', () => {
    const result = infraFixture().guard();
    expect(result.hold).toBe(false);
    expect(result.line).toBe(`mq-same-head-retry: #${pr} head ${head} — failed_checks infra retry 1/2 (main green, PR CLEAN, infra); main run 102; failed check(s): build-linux`);
  });
  it.each(['same', 'older', 'unbound'])('TO-C2 checks_timed_out %s never writes an unknown-reason event', binding => {
    const f = timedFixture({ events: [removal('checks_timed_out', binding === 'older' ? prior : binding === 'unbound' ? null : head)] });
    if (binding === 'same') releaseHeld(f);
    else expect(f.guard().hold).toBe(binding === 'unbound');
    expect(f.appendEvent).not.toHaveBeenCalled();
  });
  it('TO-1 [MP-14] release hold is stateless across independent passes with identical GitHub evidence', () => {
    const a = timedFixture(), b = timedFixture();
    const first = releaseHeld(a), second = releaseHeld(b);
    expect(second).toEqual(first); expect(a.events).toEqual(b.events);
    expect(a.appendEvent).not.toHaveBeenCalled(); expect(b.appendEvent).not.toHaveBeenCalled();
  });
});

function infraFixture(main = page([mainRun()]), mainHead = mainSha) {
  // T6's infra=true fixture: one build-linux timed_out check, copied locally.
  const f = timedFixture({ events: [removal('failed_checks', head, mergeCommit)], main, mainHead,
    checks: [{ id: 21, name: 'build-linux', status: 'completed', conclusion: 'timed_out', output: { title: '', summary: '' } }] });
  return f;
}

describe('entry-run transport fails closed', () => {
  it.each([
    ['TR-1', 'count mismatch', { total_count: 1, workflow_runs: [] }],
    ['TR-2', 'duplicate ids', page([row(), row()])],
    ['TR-3', 'truncated 101', { total_count: 101, workflow_runs: [] }],
    ['TR-4', 'wrong head_sha', page([row(prior)])],
    ['TR-5', 'push event', page([row(timeoutEntry, { event: 'push' })])],
    ['TR-5', 'another PR branch', page([row(timeoutEntry, { head_branch: `gh-readonly-queue/main/pr-${pr + 1}-${head}` })])],
    ['TR-6 [MP-2]', 'missing entry', undefined],
    ['TR-6 [MP-2]', 'missing page', {}],
    ['TR-6', 'read throws', new Error('runs refused')],
    ['TR-6', 'malformed page', 'not json'],
  ])('%s [MP-7] refuses %s', (_id, _name, value) => {
    held(timedFixture({ runs: { [timeoutEntry]: value } }), 'timed-out-run-evidence');
  });
  it('TR-7 [MP-7] checks every entry including a failure only on the second', () => {
    const f = timedFixture({ events: twoEntries(), runs: { [timeoutEntry]: page([]),
      [secondEntry]: page([row(secondEntry, { conclusion: 'failure' })]) } });
    held(f, 'timed-out-run-evidence');
  });
  it('TR-8 [MP-7] a success summary containing a non-success individual status holds', () => {
    const f = timedFixture({ statuses: { [timeoutEntry]: { state: 'success', total_count: 1, statuses: [{ state: 'failure' }] } } });
    held(f, 'timed-out-run-evidence');
  });
  it('TR-9 [MP-7] a failed later read discards earlier evidence for the same entry', () => {
    const f = timedFixture({ events: twoEntries(), runs: { [timeoutEntry]: page([]), [secondEntry]: new Error('read failed') } });
    held(f, 'timed-out-run-evidence');
    const g = timedFixture({ events: twoEntries(), statuses: { [timeoutEntry]: emptyStatus(), [secondEntry]: new Error('status failed') } });
    held(g, 'timed-out-run-evidence');
  });
});

it('TM-EQ main-green verdict equals the existing failed_checks reader on six shared fixtures', async () => {
  const { readMqMainGreen } = await import('../drain-queue-safety.mjs');
  expect(readMqMainGreen).toBeTypeOf('function');
  const fixtures = [
    ['green', page([mainRun()]), mainSha, true],
    ['red', page([mainRun({ conclusion: 'failure' })]), mainSha, false],
    ['timed_out', page([mainRun({ conclusion: 'timed_out' })]), mainSha, false],
    ['cancelled-newest', page([mainRun({ id: 103, conclusion: 'cancelled' }), mainRun({ created_at: new Date(NOW - 120_000).toISOString() })]), mainSha, true],
    ['stale', page([staleRun()]), prior, false],
    ['stale-but-HEAD', page([staleRun()]), mainSha, true],
  ];
  for (const [name, main, mainHead, green] of fixtures) {
    const a = infraFixture(main, mainHead), b = timedFixture({ main, mainHead });
    const old = a.guard(), next = b.guard();
    expect(old.line.includes('failed_checks infra retry'), name).toBe(green);
    expect(next.hold, name).toBe(true);
    expect(next.code, name).toBe(green ? 'timed-out-release-held' : 'timed-out-main-not-green');
    if (green) expect(next.line, name).toBe(holdLine(releaseHeldText));
    if (!green) {
      expect(old.reason, name).toContain('main CI is not green');
      expect(next.code, name).toBe('timed-out-main-not-green');
    }
    expect(readMqMainGreen({ repo, exec: b.exec, now: NOW }), name).toBe(green);
  }
});

it('TO-EQ shared history matches the operator and run evidence reaches its drain guard gate', async () => {
  const lib = await import('../mq-timed-out-history.mjs');
  const op = await import('../../operations/mq-requeue-timed-out.mjs');
  // Local equivalents of the operator test fixtures; its test file is never imported.
  const head = '65bc0560' + 'a'.repeat(32), entry = '9a49e123' + 'b'.repeat(32);
  const otherEntry = 'd'.repeat(40), otherHead = 'c'.repeat(40), thirdEntry = 'e'.repeat(40);
  const removal = (reason = 'checks_timed_out', bound = head, oid = entry) => ({
    __typename: 'RemovedFromMergeQueueEvent', reason, createdAt: '2026-12-09T20:00:00Z',
    beforeCommit: { oid, parents: { nodes: [{ oid: 'f'.repeat(40) }, { oid: bound }] } },
  });
  const add = () => ({ __typename: 'AddedToMergeQueueEvent', createdAt: '2026-12-09T20:01:00Z' });
  const timeline = (...nodes) => ({ nodes, hasPreviousPage: false });
  const read = (over = {}) => ({ repo: 'o/r', number: 7526, head,
    pr: { state: 'OPEN', isDraft: false, baseRefName: 'main', mergeable: 'MERGEABLE', mergeStateStatus: 'UNSTABLE' },
    operatorLogin: 'chalbert', credentialError: null, inMergeQueue: false, queueError: null,
    surface: { hold: false, humanOnly: false, paths: [] }, labelPresent: true, labels: ['ready-to-merge'],
    gateRows: [{ id: 'candidate-label', status: 'pass', reason: 'ok' }, { id: 'mergeable', status: 'queue', reason: 'queue-owned' }, { id: 'pass-cap', status: 'enqueue', reason: 'enqueue-owned' }], gateRowsError: null,
    requiredChecks: { names: ['merge-gate', 'test'], allowed: true, affected: [] },
    timeline: timeline(removal()), runs: { [entry]: { state: 'read', rows: [] } },
    redTeam: { checkOk: true, publicationHold: null, holdReason: null }, cardGroup: { unreadable: false, hold: null },
    bornAs: { ok: true }, planToken: 'process-local-token', ...over });
  for (const t of [timeline(removal()), timeline(removal(), add(), removal('checks_timed_out', head, otherEntry)),
    timeline(removal(), add(), add(), removal()), timeline(removal(), removal('failed_checks')),
    timeline(removal(), removal('merge_conflict', null)), timeline(removal('checks_timed_out', otherHead)),
    timeline(removal(), add()), timeline(removal(), removal('checks_timed_out', head, otherEntry), removal('checks_timed_out', head, thirdEntry))]) {
    expect(lib.evaluateTimedOutHistory({ timeline: t, head })).toEqual(op.evaluateTimedOutHistory({ timeline: t, head }));
  }
  const evidence = rows => ({ state: 'read', rows });
  const completed = conclusion => ({ status: 'completed', conclusion });
  const cases = [
    [timeline(removal()), { [entry]: evidence([]) }, true],
    [timeline(removal()), { [entry]: evidence(['success', 'skipped', 'neutral'].map(completed)) }, true],
    ...['failure', 'cancelled', 'timed_out', undefined, 'unknown'].map(c => [timeline(removal()), { [entry]: evidence([completed(c)]) }, false]),
    [timeline(removal()), { [entry]: evidence([{ status: 'in_progress', conclusion: null }]) }, false],
    [timeline(removal()), { [entry]: evidence([{ status: 'in_progress', conclusion: 'success' }]) }, false],
    [timeline(removal()), { [entry]: { state: 'unreadable' } }, false], [timeline(removal()), {}, false],
    [timeline(removal(), add(), removal('checks_timed_out', head, otherEntry)), { [entry]: evidence([]), [otherEntry]: evidence([completed('failure')]) }, false],
  ];
  for (const [t, runs, ok] of cases) {
    const h = lib.evaluateTimedOutHistory({ timeline: t, head });
    const result = lib.evaluateTimedOutRunEvidence(h.entries, runs);
    expect(h.ok).toBe(true);
    expect(result.ok).toBe(ok);
    // S3 delegates run evidence to the drain. Even passing evidence must retain
    // the drain's release hold; only the explicit operator route accepts it.
    const sameHead = mq.decideMqSameHead({ pr: 7526, head, timeline: t,
      retryEvidence: { timedOut: { history: h, runs, mergeState: 'CLEAN', mainGreen: true } } });
    expect(sameHead.hold).toBe(true);
    expect(sameHead.code).toBe(ok ? 'timed-out-release-held' : 'timed-out-run-evidence');
    expect(sameHead.line).toBe(`mq-same-head-failed: #7526 head ${head} — ${ok ? releaseHeldText : `checks_timed_out run evidence: ${result.detail}`}`);
    expect(op.evaluateRequeueGates(read({ timeline: t, runs, sameHead })).find(g => g.id === 'drain-same-head-guard'))
      .toEqual({ id: 'drain-same-head-guard', ok, detail: sameHead.line });
  }
});
