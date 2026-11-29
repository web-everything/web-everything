import { mkdirSync, writeFileSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { withRealRepo, withBareOrigin } from './helpers/real-repo.mjs';
import { refreshOntoMain } from '../../conveyor/ci-red-recovery-watch.mjs';
import { placeBuildDispatchHold } from '../../conveyor/build-dispatch-claim.mjs';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { REARM_COMMENT_MARKER } from '../../conveyor/rearm-review.mjs';
import { CONTROL_OPS, planOperatorControl, buildOperatorActionComment, parseOperatorActions, operatorControlOperation, finishOperatorControl } from '../operator-controls.mjs';
import { createOperatorControlsSinks, createOperatorControlsReader } from '../operator-controls-io.mjs';

const input = { repo: 'web-everything/web-everything', pr: 7, actor: 'chalbert', channel: 'operator-session', reason: 'because <this>\nverbatim', kind: 'fix', n: 1 };
const contexts = {
  hold: { state: 'OPEN', labels: ['ready-to-merge', 'review:accepted'], head: 'a'.repeat(40), inQueue: false, comments: [] },
  unpark: { state: 'OPEN', labels: ['review:human'], head: 'a'.repeat(40), comments: [] },
  'retry-prepare': { holds: [{ meta: { reason: 'prepare-unstamped' } }], failures: [{ num: 7, held: true }] },
  rearm: { state: 'OPEN', labels: ['review:changes'], head: 'h', comments: [] },
  refresh: { state: 'OPEN', head: 'h', headRef: 'lane/a', main: 'm', containsMain: false, crossRepo: false, comments: [] },
  'grant-rounds': { state: 'OPEN', head: 'h', comments: [] },
  'ci-heal-reset': { head: 'a'.repeat(40), awaitVerify: [{ key: 'k', record: { repo: 'web-everything/web-everything', pr: 7, sha: 'a'.repeat(40), resumeFailures: 3, kind: 'fix', previousCi: { ready: { ciFailures: ['test'] } } } }], comments: [] },
  'clear-claim': { claims: [{ owner: 'old', meta: { repo: 'we', pr: 7, kind: 'fix', scope: ['a.js'] }, live: false }], comments: [] },
};
const args = name => name === 'retry-prepare' ? { ...input, pr: 0, item: '7' } : name === 'ci-heal-reset' ? { ...input, head: 'a'.repeat(40) } : input;
const plan = name => planOperatorControl(name, { ...contexts[name], now: '2026-10-13' }, args(name));
describe('operator controls', () => {
  it('round trips escaped durable attribution', () => {
    const record = plan('rearm').record;
    const body = buildOperatorActionComment(record);
    expect(body).toContain('🛠 operator action — rearm');
    expect(body).toContain('> because &lt;this&gt;\n> verbatim');
    expect(body.split('<!--')[1]).not.toContain('<this>');
    expect(parseOperatorActions([{ body, author: { login: 'chalbert' } }])).toEqual([record]);
  });
  for (const name of CONTROL_OPS) {
    it(`${name}: apply and attribution refusals`, () => {
      expect(plan(name)).toMatchObject({ op: name, action: 'apply', steps: expect.any(Array), undo: expect.any(String), record: { actor: 'chalbert', reason: input.reason } });
      for (const bad of [{ actor: 'intruder' }, { reason: ' ' }, { channel: 'a\nb' }]) expect(() => planOperatorControl(name, contexts[name], { ...args(name), ...bad })).toThrow();
      expect(() => planOperatorControl(name, contexts[name], { ...args(name), item: '7', pr: 7, file: 'a.js' })).toThrow();
    });
    it(`${name}: preview has zero effects`, () => {
      const declaration = operatorControlOperation(name, { readContext: () => contexts[name] });
      expect(declaration.steps.find(s => s.name === 'write').step.effects({ input: { preview: true }, verdict: plan(name) })).toEqual([]);
    });
    it(`${name}: wrapped mutation, verification then durable record; changed state and duplicates`, async () => {
      const p = plan(name), events = [];
      const holdIo = name === 'hold' ? holdPorts() : {};
      let state = contexts[name];
      const mutate = vi.fn(async (_name, passed) => { expect(passed).toEqual(p); events.push('mutation'); state = { ...state, verified: true }; });
      const verify = vi.fn(async () => { events.push('verify'); return true; });
      const writeRecord = vi.fn(async record => { events.push('record'); expect(p.records.map(r => r.key)).toContain(record.key); });
      const sink = createOperatorControlsSinks({ ...holdIo, readContext: () => state, mutate, verify, readRecords: () => [], writeRecord })['operator.control'];
      await sink(p);
      expect(events).toEqual(['mutation', 'verify', 'record']);
      state = { ...contexts[name], head: 'changed', holds: [{ meta: { reason: 'changed' } }], claims: [] };
      await expect(sink(p)).rejects.toThrow(/changed/);
      const duplicate = createOperatorControlsSinks({ ...holdIo, readContext: () => contexts[name], mutate, readRecords: () => p.records, writeRecord })['operator.control'];
      expect(await duplicate(p)).toMatchObject({ action: 'noop' });
      expect(mutate).toHaveBeenCalledTimes(1);
    });
    it(`${name}: retry reaches recorded state after the record lands but confirmation fails`, async () => {
      const p = plan(name), records = [];
      let state = structuredClone(contexts[name]);
      const mutate = vi.fn(async () => {
        if (name === 'hold') state.labels = ['hold:operator'];
        else if (name === 'unpark') state.labels = [];
        else if (name === 'retry-prepare') { state.holds = []; state.failures = []; }
        else if (name === 'rearm') state.labels = ['review:pending'];
        else if (name === 'refresh') { state.head = 'new'; state.containsMain = true; }
        else if (name === 'clear-claim') state.claims = [];
        else if (name === 'ci-heal-reset') state.awaitVerify[0].record.resumeFailures = 0;
      });
      const sink = createOperatorControlsSinks({ ...holdPorts(), readContext: () => state,
        mutate, verify: () => true, readRecords: () => records,
        writeRecord: record => { records.push(record); throw Error('record confirmation failed'); },
      })['operator.control'];
      await expect(sink(p)).rejects.toThrow('record confirmation failed');
      expect(await sink(p)).toMatchObject({ action: 'noop', why: 'operator action key already recorded' });
      expect(records).toEqual(p.records);
      expect(mutate).toHaveBeenCalledOnce();
    });
  }
  it('noop rows and specific refusals', () => {
    for (const [name, read] of Object.entries({ unpark: { labels: [] }, 'retry-prepare': { holds: [], failures: [] }, rearm: { labels: ['review:pending'] }, refresh: { state: 'CLOSED' }, 'clear-claim': { claims: [] } })) expect(planOperatorControl(name, read, args(name)).action).toBe('noop');
    expect(() => planOperatorControl('unpark', { holds: [{ meta: { reason: 'prepare-unstamped' } }] }, { ...input, pr: 0, item: '7' })).toThrow(/retry-prepare/);
    expect(() => planOperatorControl('clear-claim', { claims: [{ ...contexts['clear-claim'].claims[0], live: true }] }, input)).toThrow(/LIVE/);
    expect(() => planOperatorControl('refresh', { ...contexts.refresh, crossRepo: true }, input)).toThrow(/cross-repo/);
    expect(() => planOperatorControl('grant-rounds', contexts['grant-rounds'], { ...input, n: 6 })).toThrow();
  });
});

function sinkFixture(name, extra = {}, initial = contexts[name]) {
  let state = structuredClone(initial);
  const calls = [];
  const readContext = () => state;
  const writeRecord = vi.fn(record => { calls.push(['record', record]); });
  const set = value => { state = { ...state, ...value }; };
  const sinks = createOperatorControlsSinks({ readContext, writeRecord, readRecords: () => [], ...extra({ set, calls }) });
  return { sink: sinks['operator.control'], calls, writeRecord };
}
describe('sanctioned wrappers', () => {
  it('unpark PR passes actor, reason and channel to clearance', async () => {
    const f = sinkFixture('unpark', ({ set, calls }) => ({ run: (exe, argv) => { calls.push([exe, argv]); set({ labels: ['review:accepted'] }); return '{"ok":true}'; } }));
    await f.sink(plan('unpark'));
    expect(f.calls[0][1]).toEqual(expect.arrayContaining(['7', '--to=clear-human', `--expect-head=${contexts.unpark.head}`, '--actor=chalbert', '--reason=' + input.reason, '--channel=operator-session']));
  });
  it('rearm wraps the child, never clears human', async () => {
    const f = sinkFixture('rearm', ({ set, calls }) => ({ run: (exe, argv) => { calls.push([exe, argv]); set({ labels: ['review:pending'] }); return '{"ok":true}'; } }));
    await f.sink(plan('rearm'));
    expect(f.calls[0][1][0]).toMatch(/conveyor\/rearm-review.mjs$/);
    expect(f.calls[0][1]).toContain('--actor=chalbert');
  });
  it('refresh passes clone and records verified head under drain key', async () => {
    const f = sinkFixture('refresh', ({ set, calls }) => ({ refresh: async (ref, options) => { calls.push([ref, options]); set({ head: 'new', containsMain: true }); return { ok: true, newCommit: 'new' }; }, refreshStatePath: () => '/tmp/refresh-state', rememberRefresh: (...args) => calls.push(args) }));
    const p = planOperatorControl('refresh', contexts.refresh, { ...input, checkout: '/tmp/clone' });
    await f.sink(p);
    expect(f.calls[0]).toEqual(['lane/a', { root: '/tmp/clone', base: 'm', prNumber: 7, repo: input.repo }]);
    expect(f.calls[1].slice(0, 3)).toEqual(['/tmp/refresh-state', `${input.repo}#7`, 'new']);
  });
  it('refresh retries a lagging PR head read within a bounded budget', async () => {
    let reads = 0; const sleeps = [];
    const f = sinkFixture('refresh', ({ set, calls }) => ({ sleep: async ms => { sleeps.push(ms); if (sleeps.length === 2) set({ head: 'new', containsMain: true }); },
      refresh: async () => ({ ok: true, newCommit: 'new' }), refreshStatePath: () => '/tmp/rs', rememberRefresh: (...a) => calls.push(a) }));
    await f.sink(planOperatorControl('refresh', contexts.refresh, input));
    expect(sleeps.length).toBe(2);
    expect(f.calls[0].slice(0, 3)).toEqual(['/tmp/rs', `${input.repo}#7`, 'new']);
    expect(reads).toBe(0);
  });
  it('refresh fails closed after the budget when the head never matches', async () => {
    const sleeps = [];
    const f = sinkFixture('refresh', ({ set }) => ({ sleep: async ms => { sleeps.push(ms); }, refreshVerifyBudgetMs: 3000,
      refresh: async () => { set({ head: 'other', containsMain: true }); return { ok: true, newCommit: 'new' }; }, rememberRefresh: vi.fn() }));
    await expect(f.sink(planOperatorControl('refresh', contexts.refresh, input))).rejects.toThrow(/could not verify refreshed PR head after 3000ms/);
    expect(sleeps.reduce((a, b) => a + b, 0)).toBe(3000);
    expect(f.writeRecord).not.toHaveBeenCalled();
  });
  it('refresh fails closed when the expected head is read but never contains main', async () => {
    const sleeps = [];
    const f = sinkFixture('refresh', ({ set }) => ({ sleep: async ms => { sleeps.push(ms); }, refreshVerifyBudgetMs: 3000,
      refresh: async () => { set({ head: 'new', containsMain: false }); return { ok: true, newCommit: 'new' }; }, rememberRefresh: vi.fn() }));
    await expect(f.sink(planOperatorControl('refresh', contexts.refresh, input))).rejects.toThrow(/could not verify refreshed PR head after 3000ms \(expected new, read new\)/);
    expect(sleeps.reduce((a, b) => a + b, 0)).toBe(3000);
    expect(f.writeRecord).not.toHaveBeenCalled();
  });
  it('refresh with no reported newCommit still fails closed when the read head does not contain main', async () => {
    const sleeps = [];
    const f = sinkFixture('refresh', ({ set }) => ({ sleep: async ms => { sleeps.push(ms); }, refreshVerifyBudgetMs: 3000,
      refresh: async () => { set({ head: 'h2', containsMain: false }); return { ok: true }; }, rememberRefresh: vi.fn() }));
    await expect(f.sink(planOperatorControl('refresh', contexts.refresh, input))).rejects.toThrow(/could not verify refreshed PR head after 3000ms \(expected a head containing main, read h2\)/);
    expect(sleeps.reduce((a, b) => a + b, 0)).toBe(3000);
    expect(f.writeRecord).not.toHaveBeenCalled();
  });
  it('refresh does not remember the head or write a record when the expected head never contains main', async () => {
    const remember = vi.fn();
    const f = sinkFixture('refresh', ({ set }) => ({ sleep: async () => {}, refreshVerifyBudgetMs: 1000,
      refresh: async () => { set({ head: 'new', containsMain: false }); return { ok: true, newCommit: 'new' }; }, rememberRefresh: remember }));
    await expect(f.sink(planOperatorControl('refresh', contexts.refresh, input))).rejects.toThrow(/expected new, read new/);
    expect(remember).not.toHaveBeenCalled();
    expect(f.writeRecord).not.toHaveBeenCalled();
  });
  it('refresh keeps retrying while the expected head is read without main, then accepts once main is contained', async () => {
    const sleeps = [];
    const f = sinkFixture('refresh', ({ set, calls }) => ({ sleep: async ms => { sleeps.push(ms); if (sleeps.length === 2) set({ head: 'new', containsMain: true }); },
      refresh: async () => { set({ head: 'new', containsMain: false }); return { ok: true, newCommit: 'new' }; }, refreshStatePath: () => '/tmp/rs', rememberRefresh: (...a) => calls.push(a) }));
    await f.sink(planOperatorControl('refresh', contexts.refresh, input));
    expect(sleeps.length).toBe(2);
    expect(f.calls[0].slice(0, 3)).toEqual(['/tmp/rs', `${input.repo}#7`, 'new']);
  });
  it('resume records a refresh whose head already moved onto main without re-running it', async () => {
    const refresh = vi.fn(), calls = [];
    const f = sinkFixture('refresh', ({ set }) => { set({ head: 'moved', containsMain: true }); return { refresh, refreshStatePath: () => '/tmp/rs', rememberRefresh: (...a) => calls.push(a) }; });
    await f.sink(planOperatorControl('refresh', contexts.refresh, input));
    expect(refresh).not.toHaveBeenCalled();
    expect(calls[0].slice(0, 3)).toEqual(['/tmp/rs', `${input.repo}#7`, 'moved']);
    expect(f.writeRecord).toHaveBeenCalledTimes(1);
  });
  it('resume refuses a tampered operator attribution in the stored plan', async () => {
    const f = sinkFixture('refresh', ({ set }) => { set({ head: 'moved', containsMain: true }); return { refresh: vi.fn(), rememberRefresh: vi.fn() }; });
    const p = planOperatorControl('refresh', contexts.refresh, input);
    p.record = { ...p.record, actor: 'intruder' }; p.records = [p.record];
    await expect(f.sink(p)).rejects.toThrow(/operator plan no longer valid/);
    expect(f.writeRecord).not.toHaveBeenCalled();
  });
  it('resume refuses a forged record key', async () => {
    const f = sinkFixture('refresh', ({ set }) => { set({ head: 'moved', containsMain: true }); return { refresh: vi.fn(), rememberRefresh: vi.fn() }; });
    const p = planOperatorControl('refresh', { ...contexts.refresh, now: '2026-11-11' }, input);
    p.record = { ...p.record, key: 'refresh:x:pr:7:forged@2026-11-11' }; p.records = [p.record]; p.body = buildOperatorActionComment(p.record);
    await expect(f.sink(p)).rejects.toThrow(/operator plan no longer valid/);
  });
  it('resume still refuses when the head moved but does not contain main', async () => {
    const f = sinkFixture('refresh', ({ set }) => { set({ head: 'moved', containsMain: false }); return { refresh: vi.fn(), rememberRefresh: vi.fn() }; });
    await expect(f.sink(planOperatorControl('refresh', contexts.refresh, input))).rejects.toThrow(/state changed since operator plan/);
  });
  it('grant-rounds delegates by=n to extension sink', async () => {
    const extensionSink = vi.fn();
    const f = sinkFixture('grant-rounds', () => ({ extensionSink }));
    await f.sink(plan('grant-rounds'));
    expect(extensionSink).toHaveBeenCalledWith(plan('grant-rounds').extension);
    expect(extensionSink.mock.calls[0][0].record.by).toBe(1);
  });
  it('clear-claim releases only the observed owner', async () => {
    const f = sinkFixture('clear-claim', ({ set, calls }) => ({ releaseClaim: args => { calls.push(args); set({ claims: [] }); return { released: true }; } }));
    await f.sink(plan('clear-claim'));
    expect(f.calls[0]).toMatchObject({ repo: 'we', pr: 7, kind: 'fix', owner: 'old' });
  });
  it('failed verification never writes a record', async () => {
    const f = sinkFixture('unpark', () => ({ run: () => '{"ok":true}' }));
    await expect(f.sink(plan('unpark'))).rejects.toThrow(/verify/);
    expect(f.writeRecord).not.toHaveBeenCalled();
  });
  it('item unpark wraps hold and failure clearing, records in item channel', async () => {
    const i = { ...input, pr: 0, item: '7' }, before = { holds: [{ meta: { num: 7, reason: 'gate-red' } }], failures: [{ num: 7, exhausted: true }] };
    let state = before; const releaseHold = vi.fn(() => { state = { ...state, holds: [] }; }), clearFailure = vi.fn(() => { state = { ...state, failures: [] }; }), writeRecord = vi.fn();
    const sink = createOperatorControlsSinks({ coord: '/tmp/coord', readContext: () => state, releaseHold, clearFailure, readRecords: () => [], writeRecord })['operator.control'];
    await sink(planOperatorControl('unpark', before, i));
    expect(releaseHold).toHaveBeenCalledWith({ repo: 'we', num: 7, lockRoot: '/tmp/coord/build-dispatch-holds' });
    expect(clearFailure).toHaveBeenCalledWith(7, { path: '/tmp/coord/build-dispatch-failures.json' });
    expect(writeRecord.mock.calls[0][0].item).toBe('7');
  });
  it('retry-prepare uses atomic ledger path and daemon release helper', async () => {
    const i = args('retry-prepare'); let state = structuredClone(contexts['retry-prepare']);
    const writes = [], releasePrepare = vi.fn(({ nums, holds, release }) => { expect(nums).toEqual([7]); expect(holds[0].reason).toBe('prepare-unstamped'); release({ num: 7 }); });
    const sink = createOperatorControlsSinks({ coord: '/tmp/coord', readContext: () => state, pathExists: () => true,
      readText: () => JSON.stringify({ failures: { a: state.failures[0], other: { num: 8, held: true } } }), makeDir: vi.fn(),
      writeText: (path, text) => { writes.push([path, JSON.parse(text)]); }, chmod: vi.fn(), rename: () => { state = { ...state, failures: [{ num: 7, held: false, retry: true }] }; }, releasePrepare,
      releaseHold: () => { state = { ...state, holds: [] }; }, readRecords: () => [], writeRecord: vi.fn() })['operator.control'];
    await sink(planOperatorControl('retry-prepare', state, i));
    expect(writes[0][1].failures.a).toMatchObject({ held: false, retry: true });
    expect(writes[0][1].failures.other.held).toBe(true);
    expect(releasePrepare).toHaveBeenCalledTimes(1);
  });
});

describe('readers and durable IO', () => {
  it('reads complete comments and probes git ancestry without fetching', () => {
    const runGh = vi.fn(argv => argv[0] === 'api' ? 'main' : JSON.stringify({ state: 'OPEN', labels: [], headRefOid: 'head', headRefName: 'lane/a', isCrossRepository: false }));
    const readComments = vi.fn(() => []), runGit = vi.fn((_root, argv) => argv[0] === 'rev-parse' ? 'main' : '');
    const reader = createOperatorControlsReader({ runGh, readComments, runGit, readCheck: () => null });
    expect(reader('refresh', input)).toMatchObject({ containsMain: true, head: 'head', main: 'main' });
    expect(readComments).toHaveBeenCalledWith(input.repo, 7);
    expect(runGh.mock.calls[0][0].at(-1)).not.toContain('comments');
    expect(runGit.mock.calls.map(c => c[1][0])).toEqual(['cat-file', 'cat-file', 'merge-base']);
  });
  it('file scope finds both kinds and refuses unknown liveness', () => {
    const claims = contexts['clear-claim'].claims;
    const reader = createOperatorControlsReader({ listClaims: () => claims, readAgents: () => ({ agents: [] }), readComments: () => [] });
    expect(reader('clear-claim', { ...input, pr: 0, file: 'a.js' }).claims).toHaveLength(1);
    expect(reader('clear-claim', { ...input, pr: 0, file: 'b.js' }).claims).toHaveLength(0);
    const bad = createOperatorControlsReader({ listClaims: () => claims, readAgents: () => ({ error: 'unavailable' }) });
    expect(() => bad('clear-claim', { ...input, pr: 0, file: 'a.js' })).toThrow(/liveness/);
  });
  it('item durable record is one JSON append, then verified', async () => {
    const i = { ...input, pr: 0, item: '7' };
    const before = { holds: [], failures: [{ num: 7 }] }; let state = before, text = '';
    const append = vi.fn((_path, row) => { text += row; });
    const sink = createOperatorControlsSinks({ coord: '/tmp/coord', readContext: () => state,
      clearFailure: () => { state = { holds: [], failures: [] }; }, pathExists: () => Boolean(text), readText: () => text, makeDir: vi.fn(), append })['operator.control'];
    await sink(planOperatorControl('unpark', before, i));
    expect(append).toHaveBeenCalledTimes(1);
    expect(JSON.parse(text)).toMatchObject({ item: '7', actor: 'chalbert', reason: input.reason });
  });
  it('PR durable record posts once and is read back', async () => {
    let state = contexts.unpark; const runGh = vi.fn(argv => { state = { ...state, comments: [{ body: argv.at(-1), author: { login: 'chalbert' } }] }; });
    const sink = createOperatorControlsSinks({ readContext: () => state,
      run: () => { state = { ...state, labels: [] }; return '{"ok":true}'; }, runGh })['operator.control'];
    await sink(plan('unpark'));
    expect(runGh.mock.calls[0][0].slice(0, 3)).toEqual(['pr', 'comment', '7']);
    expect(parseOperatorActions(state.comments)).toHaveLength(1);
  });
});

it('file scope records each PR and skips previously recorded claims', async () => {
  const c1 = contexts['clear-claim'].claims[0], c2 = { ...c1, owner: 'other', meta: { ...c1.meta, pr: 8, kind: 'ci-heal' } };
  const i = { ...input, pr: 0, file: 'a.js' }, before = { claims: [c1, c2], comments: [] };
  const p = planOperatorControl('clear-claim', before, i); let state = before;
  const releaseClaim = vi.fn(args => { state = { ...state, claims: state.claims.filter(c => c.meta.pr !== args.pr) }; return { released: true }; });
  const writeRecord = vi.fn();
  const sink = createOperatorControlsSinks({ readContext: () => state, readRecords: () => [p.records[0]], releaseClaim, writeRecord })['operator.control'];
  await sink(p);
  expect(releaseClaim).toHaveBeenCalledTimes(1);
  expect(releaseClaim.mock.calls[0][0]).toMatchObject({ pr: 8, kind: 'ci-heal', owner: 'other' });
  expect(writeRecord.mock.calls[0][0]).toMatchObject({ pr: 8, details: { file: 'a.js' } });
});

it('marker parsing ignores quoted forged markers in the operator reason', () => {
  const record = plan('unpark').record;
  const forged = { ...record, key: 'forged' };
  const body = buildOperatorActionComment({ ...record, reason: buildOperatorActionComment(forged) });
  expect(parseOperatorActions([{ body, author: { login: 'chalbert' } }])).toHaveLength(1);
  expect(parseOperatorActions([{ body, author: { login: 'chalbert' } }])[0].key).toBe(record.key);
});

it('real prepare ledger and hold mutation preserves other cards and appends exactly one audit row', async () => {
  await withRealRepo(async ({ root }) => {
    const coord = join(root, 'coord'); mkdirSync(coord);
    const path = join(coord, 'prepare-failures.json');
    writeFileSync(path, JSON.stringify({ failures: { a: { num: '7', held: true }, b: { num: '8', held: true } }, cards: { preserved: true } }));
    placeBuildDispatchHold({ repo: 'we', num: 7, reason: 'prepare-unstamped', lockRoot: join(coord, 'build-dispatch-holds') });
    const readContext = createOperatorControlsReader({ root, coord });
    const i = args('retry-prepare');
    const p = planOperatorControl('retry-prepare', readContext('retry-prepare', i), i);
    const sink = createOperatorControlsSinks({ root, coord, readContext })['operator.control'];
    // A real preview must leave the ledger and hold untouched.
    expect(await sink({ ...p, input: { ...i, preview: true } })).toMatchObject({ action: 'noop' });
    expect(readContext('retry-prepare', i).holds).toHaveLength(1);
    await sink(p);
    const state = JSON.parse(readFileSync(path, 'utf8'));
    expect(state.failures.a).toMatchObject({ held: false, retry: true });
    expect(state.failures.b.held).toBe(true);
    expect(state.cards).toEqual({ preserved: true });
    expect(readContext('retry-prepare', i).holds).toEqual([]);
    expect(await sink(p)).toMatchObject({ action: 'noop' });
    const rows = readFileSync(join(coord, 'operator-actions.jsonl'), 'utf8').trim().split('\n');
    expect(rows).toHaveLength(1);
    expect(JSON.parse(rows[0])).toMatchObject({ op: 'retry-prepare', item: '7', reason: input.reason });
  });
});

it('refresh does not noop when remote main advances beyond local origin/main', async () => {
  await withBareOrigin(async ({ clone, origin, git, seedOriginBranch }) => {
    const localMain = git(['rev-parse', 'origin/main']).trim();
    seedOriginBranch('lane/operator-fixture', { 'feature.txt': 'feature\n' });
    git(['fetch', 'origin', 'lane/operator-fixture']);
    seedOriginBranch('main', { 'main-fix.txt': 'main fix\n' });
    const remoteMain = git(['rev-parse', 'main'], { cwd: origin }).trim();
    expect(git(['rev-parse', 'origin/main']).trim()).toBe(localMain);
    const runGh = argv => argv[0] === 'api' ? remoteMain : JSON.stringify({ state: 'OPEN', labels: [],
      headRefOid: git(['rev-parse', 'lane/operator-fixture'], { cwd: origin }).trim(), headRefName: 'lane/operator-fixture', isCrossRepository: false });
    const i = { ...input, checkout: clone };
    const reader = createOperatorControlsReader({ root: clone, runGh, readComments: () => [], readCheck: () => null });
    // Put the new object in the clone without updating origin/main: knowing the object
    // must not accidentally make the primitive use its stale default base ref.
    git(['fetch', 'origin', remoteMain]);
    const p = planOperatorControl('refresh', reader('refresh', i), i);
    expect(p.action).toBe('apply');
    expect(p.record.details.main).toBe(remoteMain);
    const refresh = vi.fn((ref, options) => refreshOntoMain(ref, { ...options, readIsCrossRepository: () => false }));
    const sink = createOperatorControlsSinks({ readContext: reader, refresh, rememberRefresh: vi.fn(), writeRecord: vi.fn() })['operator.control'];
    expect(await sink(p)).toMatchObject({ action: 'apply' });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(git(['show', 'lane/operator-fixture:main-fix.txt'], { cwd: origin })).toBe('main fix\n');
    expect(git(['show', 'lane/operator-fixture:feature.txt'], { cwd: origin })).toBe('feature\n');
  });
});

describe('rearm of a same-head no-verdict pause (review:pending)', () => {
  const paused = { state: 'OPEN', labels: ['review:pending'], head: 'h', comments: [], sameHeadHold: { kind: 'same-head', head: 'h', noVerdict: { exhausted: false } } };
  const planPaused = read => planOperatorControl('rearm', { ...read, now: '2026-10-13' }, input);
  it('plans a wake comment, not a label change, when the same-head hold applies to the live head', () => {
    const p = planPaused(paused);
    expect(p.action).toBe('apply');
    expect(p.wake).toBe(true);
    expect(p.steps.join(' ')).toMatch(/wake/);
  });
  it('stays a noop with no hold, a different head, or a non same-head hold (a real referral hold is never woken)', () => {
    expect(planPaused({ ...paused, sameHeadHold: null }).action).toBe('noop');
    expect(planPaused({ ...paused, sameHeadHold: { kind: 'same-head', head: 'old' } }).action).toBe('noop');
    expect(planPaused({ ...paused, sameHeadHold: { kind: 'referral', head: 'h' } }).action).toBe('noop');
    expect(planPaused({ ...paused, labels: ['review:pending', 'review:human'] }).action).toBe('noop');
    expect(planPaused({ ...paused, sameHeadHold: { kind: 'same-head', head: 'h' } }).action).toBe('noop');
  });
  it('the sink posts one REARM_COMMENT_MARKER wake comment and never runs the label child', async () => {
    const f = sinkFixture('rearm', ({ set, calls }) => ({
      run: () => { throw new Error('label child must not run'); },
      runGh: args => { calls.push(['gh', args]); const body = args[args.indexOf('--body') + 1]; if (body.startsWith(REARM_COMMENT_MARKER)) set({ comments: [{ body, createdAt: '2026-11-15T12:00:00Z', author: { login: 'chalbert' } }] }); return ''; },
    }), paused);
    await f.sink(planPaused(paused));
    const posts = f.calls.filter(c => c[0] === 'gh' && c[1][0] === 'pr' && c[1][1] === 'comment');
    expect(posts.some(c => c[1][c[1].indexOf('--body') + 1].startsWith(REARM_COMMENT_MARKER))).toBe(true);
  });
  it('refuses to verify a wake posted by an untrusted author', async () => {
    const f = sinkFixture('rearm', ({ set, calls }) => ({
      run: () => { throw new Error('label child must not run'); },
      runGh: args => { calls.push(['gh', args]); const body = args[args.indexOf('--body') + 1]; set({ comments: [{ body, author: { login: 'stranger' } }] }); return ''; },
    }), paused);
    await expect(f.sink(planPaused(paused))).rejects.toThrow(/could not verify/);
  });
});


const holdRoots = [];
afterEach(() => { for (const root of holdRoots.splice(0)) rmSync(root, { recursive: true, force: true }); });
function holdPorts() {
  const root = mkdtempSync(join(tmpdir(), 'operator-hold-'));
  holdRoots.push(root);
  return { root, coord: join(root, 'coord'), now: () => '2026-11-29T18:00:00Z', withHoldLock: async (_input, fn) => fn() };
}
function holdFixture(options = {}) {
  let state = { ...structuredClone(contexts.hold), now: '2026-11-29T18:00:00Z', ...options.initial };
  const calls = [], records = [];
  let locked = false;
  const readContext = vi.fn(() => { options.onRead?.(state, calls); return structuredClone(state); });
  const runGh = vi.fn(argv => {
    expect(locked).toBe(true);
    calls.push(argv);
    options.onCall?.(argv, state);
    if (argv[0] === 'label') { if (options.createFails) throw Error('create failed'); return ''; }
    if (argv[0] === 'pr' && argv[1] === 'edit') {
      if (options.editFails) throw Error('edit failed');
      if (!options.editUnconfirmed) state.labels = [...state.labels.filter(l => options.keepReady || l !== 'ready-to-merge'), 'hold:operator'];
      return '';
    }
    throw Error(`unexpected gh: ${argv}`);
  });
  const dequeue = vi.fn(async () => {
    expect(locked).toBe(true);
    expect(state.labels).toContain('hold:operator');
    if (options.merged) { state.state = 'MERGED'; state.inQueue = false; throw Error('already merged'); }
    if (options.dequeueFails) throw Error('dequeue refused');
    if (!options.dequeueUnconfirmed) state.inQueue = false;
    return { dequeued: true };
  });
  const writeRecord = vi.fn(r => {
    expect(locked).toBe(true);
    if (options.recordFails) throw Error('comment failed');
    records.push(r);
    state.comments.push({ body: buildOperatorActionComment(r), author: { login: 'chalbert' } });
  });
  const ports = holdPorts();
  const sinks = createOperatorControlsSinks({ ...ports, readContext, runGh, dequeue, writeRecord,
    readRecords: (_p, s) => parseOperatorActions(s.comments),
    withHoldLock: async (_input, fn) => { expect(locked).toBe(false); locked = true; try { return await fn(); } finally { locked = false; } },
  });
  return { run: () => sinks['operator.control'](planOperatorControl('hold', state, input)),
    sink: sinks['operator.control'], state, calls, dequeue, writeRecord, readContext, records };
}
describe('sticky operator hold control', () => {
  it('places and verifies the label, removes only ready, and records verbatim attribution once', async () => {
    const f = holdFixture({ initial: { labels: ['ready-to-merge', 'review:accepted', 'review:human', 'other'] } });
    expect(await f.run()).toMatchObject({ ok: true, status: 'held', labelState: 'applied' });
    expect(f.calls[0]).toEqual(expect.arrayContaining(['label', 'create', 'hold:operator', '--force']));
    expect(f.calls[1]).toEqual(['pr', 'edit', '7', '--repo', input.repo, '--add-label', 'hold:operator', '--remove-label', 'ready-to-merge']);
    expect(f.state.labels).toEqual(['review:accepted', 'review:human', 'other', 'hold:operator']);
    expect(f.records).toHaveLength(1);
    expect(f.records[0]).toMatchObject({ op: 'hold', reason: input.reason, actor: input.actor });
    expect(parseOperatorActions(f.state.comments)).toEqual(f.records);
    expect(await f.run()).toMatchObject({ action: 'noop' });
    expect(f.calls).toHaveLength(2);
    expect(f.records).toHaveLength(1);
  });
  it('preview makes zero writes and an unattributed standing hold resumes only its record', async () => {
    const f = holdFixture();
    await f.sink(planOperatorControl('hold', f.state, { ...input, preview: true }));
    expect(f.calls).toEqual([]);
    const held = holdFixture({ initial: { labels: ['hold:operator'] } });
    expect(await held.run()).toMatchObject({ ok: true, status: 'held' });
    expect(held.calls).toEqual([]);
    expect(held.writeRecord).toHaveBeenCalledOnce();
    expect(await held.run()).toMatchObject({ action: 'noop' });
  });
  it('refuses a partial label edit that adds hold but retains ready-to-merge without recording', async () => {
    const f = holdFixture({ keepReady: true });
    expect(await f.run()).toMatchObject({ ok: false, labelState: 'applied', reason: expect.stringMatching(/label edit failed or unconfirmed/) });
    expect(f.state.labels).toEqual(expect.arrayContaining(['hold:operator', 'ready-to-merge']));
    expect(f.writeRecord).not.toHaveBeenCalled();
    expect(f.dequeue).not.toHaveBeenCalled();
  });
  it.each([false, true])('retry after record failure reaches recorded hold without repeating mutations (queued=%s)', async inQueue => {
    const options = { recordFails: true, initial: { inQueue } };
    const f = holdFixture(options);
    expect(await f.run()).toMatchObject({ ok: false, labelState: 'applied', reason: expect.stringMatching(/record.*label stands/) });
    const mutations = f.calls.length, dequeues = f.dequeue.mock.calls.length;
    options.recordFails = false;
    expect(await f.run()).toMatchObject({ ok: true, status: 'held' });
    expect(f.calls).toHaveLength(mutations);
    expect(f.dequeue).toHaveBeenCalledTimes(dequeues);
    expect(f.records).toHaveLength(1);
    expect(parseOperatorActions(f.state.comments)).toEqual(f.records);
    expect(await f.run()).toMatchObject({ action: 'noop' });
  });
  it.each(['untrusted', 'repo', 'pr', 'head', 'actor', 'channel', 'reason', 'op'])('resumes a standing hold when its existing record mismatches %s', async field => {
    const record = structuredClone(plan('hold').record);
    if (field === 'head') record.details.head = 'b'.repeat(40);
    else if (field === 'pr') record.pr = 8;
    else if (field === 'op') record.op = 'rearm';
    else if (field !== 'untrusted') record[field] = 'other';
    const f = holdFixture({ initial: { labels: ['hold:operator'], comments: [
      { body: buildOperatorActionComment(record), author: { login: field === 'untrusted' ? 'stranger' : 'chalbert' } },
    ] } });
    expect(await f.run()).toMatchObject({ ok: true, status: 'held' });
    expect(f.calls).toEqual([]);
    expect(f.records).toHaveLength(1);
    expect(await f.run()).toMatchObject({ action: 'noop' });
  });
  it('record-only recovery rechecks the head and refuses drift before writing', async () => {
    const f = holdFixture({ initial: { labels: ['hold:operator'] }, onRead: state => {
      if (f.readContext.mock.calls.length === 4) state.head = 'b'.repeat(40);
    } });
    expect(await f.run()).toMatchObject({ ok: false, labelState: 'applied', reason: expect.stringMatching(/head changed/) });
    expect(f.writeRecord).not.toHaveBeenCalled();
    expect(f.calls).toEqual([]);
  });
  it('dequeues a queued held PR and confirms before recording', async () => {
    const f = holdFixture({ initial: { inQueue: true } });
    expect(await f.run()).toMatchObject({ ok: true, status: 'held-dequeued', labelState: 'applied' });
    expect(f.dequeue).toHaveBeenCalledOnce();
    expect(f.dequeue).toHaveBeenCalledWith(expect.objectContaining({ repo: input.repo, pr: 7, reason: 'operator hold' }));
    expect(f.state.inQueue).toBe(false);
    expect(f.records).toHaveLength(1);
  });
  it.each(['createFails', 'editFails', 'editUnconfirmed'])('refuses %s without dequeue or record, reporting label state', async key => {
    const f = holdFixture({ [key]: true, initial: { inQueue: true } });
    expect(await f.run()).toMatchObject({ ok: false, labelState: 'absent', reason: expect.stringMatching(/label/) });
    expect(f.dequeue).not.toHaveBeenCalled();
    expect(f.writeRecord).not.toHaveBeenCalled();
  });
  it.each(['dequeueFails', 'dequeueUnconfirmed'])('refuses %s and names the still-queued risk', async key => {
    const f = holdFixture({ [key]: true, initial: { inQueue: true } });
    expect(await f.run()).toMatchObject({ ok: false, labelState: 'applied', reason: expect.stringMatching(/still queued, may merge/) });
    expect(f.writeRecord).not.toHaveBeenCalled();
  });
  it('reports merged-before-hold when a group merged before dequeue', async () => {
    const f = holdFixture({ merged: true, initial: { inQueue: true } });
    expect(await f.run()).toMatchObject({ ok: false, status: 'merged-before-hold', labelState: 'applied' });
    expect(f.records).toHaveLength(1);
  });
  it('reports the applied label when queue state becomes unreadable after labeling', async () => {
    const f = holdFixture({ onCall: (args, state) => { if (args[1] === 'edit') { state.inQueue = null; state.queueError = 'unreadable'; } } });
    expect(await f.run()).toMatchObject({ ok: false, labelState: 'applied', reason: expect.stringMatching(/queue.*unreadable/) });
    expect(f.dequeue).not.toHaveBeenCalled();
    expect(f.records).toHaveLength(0);
  });
  it('a failed action record says the verified hold label stands', async () => {
    const f = holdFixture({ recordFails: true });
    expect(await f.run()).toMatchObject({ ok: false, labelState: 'applied', reason: expect.stringMatching(/record.*label stands/) });
    expect(f.state.labels).toContain('hold:operator');
  });
  it('refuses unknown queue evidence, malformed labels, and non-operator attribution before any write', () => {
    for (const bad of [{ inQueue: undefined }, { queueError: 'timeout' }, { labels: [null] }, { labels: null }, { head: '' }, { head: 17 }, { head: {} }, { head: 'a'.repeat(41) }, { comments: null }]) {
      expect(() => planOperatorControl('hold', { ...contexts.hold, ...bad }, input)).toThrow();
    }
    expect(() => planOperatorControl('hold', contexts.hold, { ...input, actor: 'bot' })).toThrow(/operator/);
  });
  it('fingerprints queue membership and refuses stale plans inside the lock', async () => {
    const f = holdFixture(), p = planOperatorControl('hold', f.state, input);
    f.state.inQueue = true;
    await expect(f.sink(p)).rejects.toThrow(/changed/);
    expect(f.calls).toEqual([]);
  });
  it('rechecks head, labels and comments immediately before label edit and stops on drift', async () => {
    const f = holdFixture({ onCall: (args, state) => { if (args[0] === 'label') state.head = 'b'.repeat(40); } });
    expect(await f.run()).toMatchObject({ ok: false, reason: expect.stringMatching(/changed/), labelState: 'absent' });
    expect(f.calls).toHaveLength(1);
  });
  it('reads hold queue membership through injected gh and retains labels on a queue read failure', () => {
    const ports = holdPorts(), runGh = vi.fn(args => {
      if (args[0] === 'pr') return JSON.stringify({ state: 'OPEN', labels: [{ name: 'hold:operator' }], headRefOid: 'a'.repeat(40) });
      throw Error('queue unavailable');
    });
    const reader = createOperatorControlsReader({ ...ports, runGh, readComments: () => [], runGit: () => { throw Error('unexpected git'); } });
    expect(reader('hold', input)).toMatchObject({ labels: ['hold:operator'], queueError: expect.stringContaining('queue unavailable') });
  });
});


it('hold lock refuses concurrent writers with an inspection fallback, then releases after completion', async () => {
  const { withHoldLock: _injected, ...ports } = holdPorts();
  let release, started;
  const blocked = new Promise(resolve => { release = resolve; });
  const active = new Promise(resolve => { started = resolve; });
  const mutate = vi.fn(async () => { started(); await blocked; });
  const sink = createOperatorControlsSinks({ ...ports, readContext: () => structuredClone(contexts.hold),
    readRecords: () => [], writeRecord: () => {}, mutate, verify: () => true })['operator.control'];
  const p = planOperatorControl('hold', { ...contexts.hold, now: '2026-11-29T18:00:00Z' }, input);
  const first = sink(p);
  await active;
  await expect(sink(p)).rejects.toThrow(/lock busy; inspect/);
  expect(mutate).toHaveBeenCalledOnce();
  release(); await first;
  await sink(p);
  expect(mutate).toHaveBeenCalledTimes(2);
});


it('hold CLI reports the verified effect and exits not-ok on refusal, including JSON output', () => {
  for (const json of [false, true]) {
    const result = { ok: false, status: 'refused', labelState: 'applied', reason: 'record failed; label stands' };
    const finished = finishOperatorControl({ run: { verdict: { op: 'hold' }, effects: [{ type: 'operator.control', status: 'applied', result }] }, code: 0, lines: [], json });
    expect(finished.code).toBe(1);
    expect(JSON.parse(finished.lines.at(-1))).toMatchObject({ result });
  }
});

it('hold CLI emits one JSON document retaining the runner receipt and the verified result', () => {
  const result = { ok: true, status: 'held', labelState: 'applied' };
  const finished = finishOperatorControl({ run: { verdict: { op: 'hold' }, effects: [{ type: 'operator.control', status: 'applied', result }] },
    code: 0, lines: [JSON.stringify({ runId: 'fixture-run', stopped: 'complete' })], json: true });
  expect(JSON.parse(finished.lines.join('\n'))).toMatchObject({ runId: 'fixture-run', result });
});
