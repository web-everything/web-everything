import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const faults = { denied: new Set() };
vi.mock('../../lib/settings-files.mjs', async original => ({ ...await original(),
  readSettings: () => ({}), readDeclaredSettings: () => ({ settings: {}, sources: {} }),
}));
vi.mock('../telemetry-store.mjs', () => ({ recorderFor: () => null, setActiveRecorder: () => {} }));
vi.mock('../../lib/review-timing-settings.mjs', async () => {
  const { REVIEW_TIMING_DEFAULTS, FIX_TIMING_DEFAULTS } = await import('../../lib/review-timing.mjs');
  return { resolveTimingPolicy: () => ({ review: REVIEW_TIMING_DEFAULTS, fix: FIX_TIMING_DEFAULTS }) };
});

import { ESCALATED_MODEL, ESCALATION_ENV, escalationEnabled, isOpusFamily, seatTimeoutEscalation } from '../review-seat-timeout-escalation.mjs';
import { classifyReviewLoopOutcome, dispatchReviewJob, runReviewJob } from '../review-job.mjs';
import { diagnosticPath, readJobRecord, writeJobRecord } from '../review-job-store.mjs';
import { ACTOR_ENV } from '../../lib/review-independence.mjs';

const HEAD = 'a'.repeat(40), OLD_HEAD = '1e99f181'.padEnd(40, '0');
const NOW = Date.parse('2026-12-14T14:00:00Z');
const timeout = (over = {}) => ({ reason: 'juror-timeout', provider: 'claude', model: 'sonnet', reviewModel: null,
  runId: 'review-pr-pr7855-b86c53aa-fixture', lens: 'correctness', head: OLD_HEAD, timeoutMs: 1200000, wallMs: 1200014, ...over });
let root;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'seat-timeout-'));
  vi.spyOn(process, 'cwd').mockReturnValue(root);
  vi.useFakeTimers(); vi.setSystemTime(NOW);
});
afterEach(() => { faults.denied.clear(); vi.restoreAllMocks(); vi.useRealTimers(); rmSync(root, { recursive: true, force: true }); });

function fixture({ disk = false, ended = timeout(), consumed = null, ...over } = {}) {
  const events = [], spawns = [], logs = [], writes = [];
  const dir = join(root, 'jobs');
  let stored = consumed;
  const opts = {
    pr: 7855, repo: 'web-everything/web-everything', root, dir, home: root, now: NOW, env: { [ACTOR_ENV]: 'author' },
    expectedHead: HEAD, io: { liveHead: () => HEAD, readPrThread: () => [], log: line => { events.push('log'); logs.push(line); } },
    checkoutExists: () => true, checkStaleness: () => ({ fresh: true, behind: 0 }),
    ciGate: () => ({ allowed: true, headSha: HEAD }), isAlive: () => false, leaseHeld: () => true,
    readCompletion: () => null, resolveSettingsEnv: () => ({}),
    diagnosticIo: { closeSync, fstatSync, readSync, openSync: (path, ...args) => {
      if (faults.denied.has(path)) throw Object.assign(Error('fixture permission denied'), { code: 'EACCES' });
      return openSync(path, ...args);
    } },
    ...(!disk ? {
      readEnded: () => ended, readEscalation: () => stored ? { state: 'ok', record: stored } : { state: 'absent' },
      writeEscalation: (_slug, record) => { events.push('write'); writes.push(record); stored = record; },
    } : {}),
    spawnJob: input => { events.push('spawn'); spawns.push(input); return 4242; }, ...over,
  };
  const dispatch = extra => dispatchReviewJob({ ...opts, ...extra });
  return { opts, dispatch, dir, events, spawns, logs, writes, consumed: () => stored };
}
const flags = f => f.spawns.at(-1).argv.slice(1);
const today = ['run', '--pr=7855', '--repo=web-everything/web-everything', `--expected-head=${HEAD}`];
const decide = (...args) => seatTimeoutEscalation({ ended: args.length ? args[0] : timeout(), consumed: null, tier: 'sonnet', env: {}, ...args[1] });

describe('seatTimeoutEscalation: the pure first-match rules', () => {
  it('T1 an unconsumed sonnet juror-timeout escalates the next dispatch to opus', () => {
    expect(ESCALATED_MODEL).toBe('opus'); expect(ESCALATION_ENV).toBe('WE_REVIEW_SEAT_TIMEOUT_ESCALATION');
    expect(decide()).toEqual({ result: 'escalated', model: 'opus', runKey: timeout().runId,
      fromRunId: timeout().runId, fromHead: OLD_HEAD, lens: 'correctness', fromModel: 'sonnet', timeoutMs: 1200000 });
  });
  it.each([{ reviewModel: 'opus' }, { model: 'claude-opus-5-5' }, { model: 'Opus' }])('T2 effective opus is exhausted: %j', over => {
    expect(decide(timeout(over))).toMatchObject({ result: 'exhausted' });
    expect(decide(timeout(over))).not.toHaveProperty('model');
    expect(isOpusFamily(over.reviewModel ?? over.model)).toBe(true);
  });
  it('T3 consumed exact run key refuses; T4 a different older key can escalate', () => {
    expect(decide(timeout(), { consumed: { runKey: timeout().runId } })).toBeNull();
    expect(decide(timeout(), { consumed: { runKey: 'older' } })).toHaveProperty('model', 'opus');
  });
  it.each(['', 'a/b', 'a\n', 'x'.repeat(201)])('invalid consumed key %j refuses in the pure decider', runKey => {
    expect(decide(timeout(), { consumed: { runKey } })).toBeNull();
  });
  it.each(['codex', 'agy', undefined])('T5 provider %s cannot escalate', provider => expect(decide(timeout({ provider }))).toBeNull());
  it.each([null, undefined, false, 7, [], 'timeout', {}, { reason: 'crash' }, timeout({ model: null }), timeout({ lens: {} })])(
    'T6 malformed evidence never throws or escalates: %j', ended => expect(decide(ended)).toBeNull());
  it.each([undefined, '', 'a/b', 'a\n', 'x'.repeat(201)])('T7 invalid raw run id refuses: %j', runId => {
    expect(decide(timeout({ runId }))).toBeNull();
  });
  it.each(['0', ' 0 ', 'off', 'OFF', 'false'])('T8 switch %j disables and still consumes', value => {
    expect(escalationEnabled({ [ESCALATION_ENV]: value })).toBe(false);
    const f = fixture({ env: { [ESCALATION_ENV]: value } });
    expect(f.dispatch().escalation.result).toBe('disabled');
    expect(f.consumed().runKey).toBe(timeout().runId); expect(flags(f)).toEqual(today);
  });
  it.each([undefined, '1'])('T8 enabled %j', value => expect(decide(timeout(), { env: { [ESCALATION_ENV]: value } }).model).toBe('opus'));
  it('T9 redacts credentials, removes controls, and bounds display fields without cutting the raw key', () => {
    const token = `ghp_${'a'.repeat(40)}`, runId = 'r'.repeat(120);
    const result = decide(timeout({ runId, lens: `${token}\u001b\n${'x'.repeat(100)}`, head: 'b'.repeat(100) }));
    expect(result.lens).not.toContain(token); expect(result.lens).not.toMatch(/[\x00-\x1f\x7f-\x9f]/);
    expect(result.lens.length).toBeLessThanOrEqual(80); expect(result.fromHead).toHaveLength(40);
    expect(result.fromRunId).toHaveLength(80); expect(result.runKey).toBe(runId);
  });
  it.each([
    ['disabled', 'opus', 'sonnet', 'off'], ['disabled', 'sonnet', 'Opus', 'false'],
    ['alreadyOpus', 'opus', 'claude-opus-5-5', '1'],
  ])('T23 precedence %s (%s, %s, %s) consumes with the existing tier flag only', (result, tier, model, value) => {
    expect(decide(timeout({ model }), { tier, env: { [ESCALATION_ENV]: value } }).result).toBe(result);
    const f = fixture({ ended: timeout({ model }), careLevel: tier === 'opus' ? 'high' : 'none', env: { [ESCALATION_ENV]: value } });
    expect(f.dispatch().escalation.result).toBe(result); expect(f.consumed().result).toBe(result);
    expect(flags(f).filter(x => x === '--review-model=opus')).toHaveLength(tier === 'opus' ? 1 : 0);
  });
});

describe('dispatch: durable once-only consumption and independent fresh jobs', () => {
  it('carry-only after a timeout leaves escalation available for the next full review', () => {
    const readEnded = vi.fn(() => timeout()), readEscalation = vi.fn(() => ({ state: 'absent' }));
    const f = fixture();
    expect(f.dispatch({ carryOnly: true, readEnded, readEscalation }).escalation).toBeNull();
    expect(flags(f)).toEqual([...today.slice(0, -1), '--carry-only', today.at(-1)]);
    expect(readEnded).not.toHaveBeenCalled(); expect(readEscalation).not.toHaveBeenCalled();
    expect(f.writes).toEqual([]); expect(f.logs).toEqual([]);
    expect(f.dispatch().escalation.result).toBe('escalated');
    expect(flags(f).filter(flag => flag === '--review-model=opus')).toHaveLength(1);
  });
  it('T10 consumes before spawn, logs after pid, pins the head and drops the author actor', () => {
    const f = fixture(); const out = f.dispatch();
    expect(out.escalation.fromRunId).toBe(timeout().runId);
    expect(f.events[0]).toBe('write'); expect(f.events.indexOf('spawn')).toBeLessThan(f.events.indexOf('log'));
    expect(flags(f).filter(x => x === '--review-model=opus')).toHaveLength(1);
    expect(flags(f)).toContain(`--expected-head=${HEAD}`);
    expect(flags(f).some(x => /^--(?:resume|answer)/.test(x))).toBe(false);
    expect(f.spawns[0].env).not.toHaveProperty(ACTOR_ENV);
    expect(f.logs.join('\n')).toContain(OLD_HEAD); expect(f.logs.join('\n')).toContain(`pinned head ${HEAD}`);
    expect(f.writes[0]).toMatchObject({ jobPid: null, runKey: timeout().runId, pinnedHead: HEAD, at: new Date(NOW).toISOString() });
    expect(f.writes.at(-1).jobPid).toBe(4242);
  });
  it('T11 a null-run loop kill and then lane deferral cannot revive the old timeout', () => {
    const f = fixture(); expect(f.dispatch().escalation.result).toBe('escalated');
    for (const outcome of ['blocked-on-infra', 'deferred-no-lane']) {
      expect(f.dispatch({ readCompletion: () => ({ status: 'done', outcome, runId: null }) }).escalation).toBeNull();
      expect(flags(f)).toEqual(today);
    }
  });
  it('T12 the real ended write attributes an opus timeout, then exhaustion is consumed once', () => {
    const f = fixture(); f.dispatch();
    const payload = { ...timeout({ runId: 'next-run' }), stopped: 'juror-timeout' };
    let ended;
    const io = { root, now: () => NOW, newActorId: () => 'new-review-actor', readPrevCompletion: () => null,
      report: () => {}, readRequestOwner: () => 'ours', claim:() => ({ ok: true }), updateRecord: () => {}, unclaim: () => {},
      prepareLane: () => ({ head: HEAD }), acquireLane: () => ({ lanePath: join(root, 'fixture-lane') }),
      runLoop: vi.fn(() => ({ status: 1, stdout: JSON.stringify(payload), stderr: '' })), releaseLane: () => {},
      log: () => {}, liveHead: () => HEAD, writeEnded: (_key, record) => { ended = record; } };
    const out = runReviewJob({ pr: 7855, repo: f.opts.repo, expectedHead: HEAD, pid: 4444, reviewModel: 'opus', loopTimeoutMs: 2700000 }, io);
    expect(out.outcome).toBe('blocked-on-infra'); expect(ended.reviewModel).toBe('opus');
    expect(io.runLoop).toHaveBeenCalledWith(expect.objectContaining({ reviewModel: 'opus' }));
    expect(f.dispatch({ readEnded: () => ended }).escalation.result).toBe('exhausted'); expect(flags(f)).toEqual(today);
    expect(f.logs.join('\n')).toContain('seat-timeout escalation exhausted');
    expect(f.dispatch({ readEnded: () => ended }).escalation).toBeNull(); expect(flags(f)).toEqual(today);
  });
  it('T13 without ended evidence argv is byte-identical and nothing is consumed', () => {
    const f = fixture({ ended: null }); expect(f.dispatch().escalation).toBeNull();
    expect(flags(f)).toEqual(today); expect(f.writes).toEqual([]);
  });
  it('T14 an unwritable consumption record refuses escalation and logs the operator fallback', () => {
    const f = fixture({ writeEscalation: () => { throw Error('fixture write failure'); } });
    expect(f.dispatch().escalation).toBeNull(); expect(flags(f)).toEqual(today);
    expect(f.logs.join('\n')).toContain('seat-timeout escalation skipped: consumption record unwritable');
  });
  it('T15 red-team-only never reads or consumes timeout evidence', () => {
    const readEnded = vi.fn(), readEscalation = vi.fn(); const f = fixture({ redTeamOnly: true, readEnded, readEscalation });
    f.dispatch(); expect(readEnded).not.toHaveBeenCalled(); expect(readEscalation).not.toHaveBeenCalled();
    expect(f.writes).toEqual([]); expect(flags(f)).toEqual(['run', '--pr=7855', `--repo=${f.opts.repo}`, '--red-team-only=fresh', `--expected-head=${HEAD}`]);
  });
  it.each(['ci', 'cooloff', 'lease', 'live-job', 'head'])('T16 admission %s stops before consuming', state => {
    const readEnded = vi.fn(); const f = fixture({ readEnded });
    const opts = {};
    if (state === 'ci') opts.ciGate = () => ({ allowed: false, reason: 'unreadable-ci' });
    if (state === 'cooloff') opts.readCompletion = () => ({ status: 'done', outcome: 'blocked-on-infra', label: 'lane-deferrals:5', updatedAt: new Date(NOW).toISOString() });
    if (state === 'lease') opts.leaseHeld = () => false;
    if (state === 'head') opts.expectedHead = 'b'.repeat(40);
    if (state === 'live-job') { writeJobRecord({ slug: 'review-7855', pid: 555 }, f.dir); opts.isAlive = () => true; }
    if (state === 'lease') expect(() => f.dispatch(opts)).toThrow('dispatch lease lost'); else f.dispatch(opts);
    expect(f.spawns).toEqual([]); expect(f.writes).toEqual([]); expect(f.logs).toEqual([]); expect(readEnded).not.toHaveBeenCalled();
  });
  it('T17/T22 tier opus consumes as alreadyOpus and never adds a second flag or escalation line', () => {
    const f = fixture({ careLevel: 'high' }); expect(f.dispatch().escalation.result).toBe('alreadyOpus');
    expect(flags(f).filter(x => x === '--review-model=opus')).toHaveLength(1);
    expect(f.logs.some(x => x.includes('seat-timeout escalation —'))).toBe(false);
    expect(f.consumed().result).toBe('alreadyOpus');
  });
  it('T18 replays the #7855 07:42 ET timeout without any host paths', () => expect(decide()).toHaveProperty('model', 'opus'));
  it('T19 a timed-out juror remains blocked-on-infra', () => {
    expect(classifyReviewLoopOutcome({ ...timeout(), stopped: 'juror-timeout' })).toMatchObject({ outcome: 'blocked-on-infra', reason: 'juror-timeout' });
  });
  it('T20 disabled consumption cannot revive after enabling', () => {
    const f = fixture({ env: { [ESCALATION_ENV]: 'off' } }); f.dispatch();
    expect(f.dispatch({ env: { [ESCALATION_ENV]: '1' } }).escalation).toBeNull(); expect(flags(f)).toEqual(today);
  });
  it('T20 consumption is spent even when spawn throws', () => {
    const f = fixture(); expect(() => f.dispatch({ spawnJob: () => { throw Error('spawn failed'); } })).toThrow('spawn failed');
    expect(f.logs.join('\n')).toContain('escalation spent; spawn failed');
    expect(f.dispatch().escalation).toBeNull(); expect(flags(f)).toEqual(today);
  });
  it('T21 a raw 120-character key is consumed exactly once', () => {
    const runId = 'r'.repeat(120), f = fixture({ ended: timeout({ runId }) });
    expect(f.dispatch().escalation.runKey).toBe(runId); expect(f.consumed().runKey).toBe(runId);
    expect(f.dispatch().escalation).toBeNull(); expect(flags(f)).toEqual(today);
  });
  it('records the spawned child before refusing a lost lease so the next dispatch skips the live job', () => {
    let held = true;
    const f = fixture({ leaseHeld: () => held });
    const spawnJob = vi.fn(input => { const pid = f.opts.spawnJob(input); held = false; return pid; });
    expect(() => f.dispatch({ spawnJob })).toThrow('dispatch lease lost');
    expect(spawnJob).toHaveBeenCalledTimes(1);
    expect(flags(f).filter(flag => flag === '--review-model=opus')).toHaveLength(1);
    expect(readJobRecord('review-7855', f.dir)).toMatchObject({ slug: 'review-7855', pid: 4242,
      pr: 7855, repo: f.opts.repo, cwd: root, startedAt: new Date(NOW).toISOString() });
    // Lease loss still refuses diagnostic updates and success logs; the timeout remains spent.
    expect(f.writes).toHaveLength(1); expect(f.consumed()).toMatchObject({ runKey: timeout().runId, jobPid: null });
    expect(f.logs).toEqual([]);
    const nextSpawn = vi.fn(() => 4343), readEnded = vi.fn(() => timeout());
    const isAlive = vi.fn(pid => pid === 4242);
    expect(f.dispatch({ leaseHeld: () => true, isAlive, spawnJob: nextSpawn, readEnded }))
      .toMatchObject({ skipped: 'live-job', jobPid: 4242 });
    expect(isAlive).toHaveBeenCalledWith(4242);
    expect(nextSpawn).not.toHaveBeenCalled(); expect(readEnded).not.toHaveBeenCalled();
  });
});

describe('default persistence in a private fixture directory', () => {
  function diskFixture(ended = timeout()) {
    const f = fixture({ disk: true }); const path = diagnosticPath('review-7855', f.dir, 'ended');
    mkdirSync(join(f.dir, 'diagnostics'), { recursive: true }); writeFileSync(path, JSON.stringify(ended));
    return { ...f, endedPath: path, consumptionPath: diagnosticPath('review-7855', f.dir, 'escalation') };
  }
  it('rejects diagnostic FIFOs without writers using nonblocking opens and preserves the evidence', () => {
    const f = diskFixture();
    const refuseFifo = kind => {
      const path = diagnosticPath('review-7855', f.dir, kind);
      rmSync(path, { force: true });
      execFileSync('mkfifo', [path], { timeout: 5000, maxBuffer: 4096 });
      const openDiagnostic = vi.fn((file, flags, ...args) => {
        // Fail safely on the old code instead of hanging this test inside openSync.
        if (typeof flags !== 'number' || !(flags & constants.O_NONBLOCK)) throw Error('blocking diagnostic open');
        return openSync(file, flags, ...args);
      });
      const readDiagnostic = vi.fn(readSync), closeDiagnostic = vi.fn(closeSync), writeEscalation = vi.fn();
      const out = f.dispatch({ writeEscalation, diagnosticIo: { ...f.opts.diagnosticIo,
        openSync: openDiagnostic, readSync: readDiagnostic, closeSync: closeDiagnostic } });
      expect(out.escalation).toBeNull(); expect(flags(f)).toEqual(today);
      expect(openDiagnostic).toHaveBeenCalledWith(path, expect.any(Number));
      expect(openDiagnostic.mock.calls[0][1] & constants.O_NONBLOCK).toBeTruthy();
      expect(closeDiagnostic).toHaveBeenCalledTimes(1); expect(readDiagnostic).not.toHaveBeenCalled();
      expect(writeEscalation).not.toHaveBeenCalled(); expect(lstatSync(path).isFIFO()).toBe(true);
      if (kind === 'escalation') expect(f.logs.join('\n')).toContain('consumption record unreadable');
      rmSync(path);
    };
    refuseFifo('escalation');
    refuseFifo('ended');
  });
  it('T24a ENOENT escalates, atomically persists the raw key and pid, and appends one history row', () => {
    const f = diskFixture(timeout({ runId: 'r'.repeat(120) }));
    expect(f.dispatch().escalation.result).toBe('escalated');
    const record = JSON.parse(readFileSync(f.consumptionPath, 'utf8'));
    expect(record).toMatchObject({ runKey: 'r'.repeat(120), jobPid: 4242, result: 'escalated' });
    expect(readFileSync(join(f.dir, 'diagnostics', 'seat-timeout-escalations.jsonl'), 'utf8').trim().split('\n').map(JSON.parse)).toEqual([record]);
    expect(f.dispatch().escalation).toBeNull(); expect(flags(f)).toEqual(today);
  });
  it('A -> B -> A replay retains every consumed key across persisted dispatches', () => {
    const f = diskFixture(timeout({ runId: 'run-A' }));
    expect(f.dispatch().escalation).toMatchObject({ result: 'escalated', runKey: 'run-A' });
    writeFileSync(f.endedPath, JSON.stringify(timeout({ runId: 'run-B' })));
    expect(f.dispatch().escalation).toMatchObject({ result: 'escalated', runKey: 'run-B' });
    writeFileSync(f.endedPath, JSON.stringify(timeout({ runId: 'run-A' })));
    expect(f.dispatch().escalation).toBeNull(); expect(flags(f)).toEqual(today);
    expect(f.spawns.filter(spawn => spawn.argv.includes('--review-model=opus'))).toHaveLength(2);
  });
  it('legacy consumption survives migration to a history of consumed keys', () => {
    const f = diskFixture(timeout({ runId: 'run-B' }));
    writeFileSync(f.consumptionPath, JSON.stringify({ runKey: 'run-A' }));
    expect(f.dispatch().escalation.result).toBe('escalated');
    writeFileSync(f.endedPath, JSON.stringify(timeout({ runId: 'run-A' })));
    expect(f.dispatch().escalation).toBeNull(); expect(flags(f)).toEqual(today);
  });
  it.each(['', 'a/b', 'a\n', 'x'.repeat(201)])('invalid consumed key %j dispatches unchanged and preserves bytes', runKey => {
    const f = diskFixture(), raw = JSON.stringify({ runKey });
    writeFileSync(f.consumptionPath, raw);
    const writeEscalation = vi.fn();
    expect(f.dispatch({ writeEscalation }).escalation).toBeNull(); expect(flags(f)).toEqual(today);
    expect(writeEscalation).not.toHaveBeenCalled(); expect(readFileSync(f.consumptionPath, 'utf8')).toBe(raw);
    expect(f.logs.join('\n')).toContain('consumption record unreadable');
  });
  it.each([[], ['run-A', 'bad/key'], ['other'], Array.from({ length: 129 }, (_, i) => `run-${i}`)].map(runKeys => ({ runKeys })))(
    'invalid consumed history %j refuses escalation and preserves bytes', ({ runKeys }) => {
      const f = diskFixture(), raw = JSON.stringify({ runKey: 'run-A', runKeys });
      writeFileSync(f.consumptionPath, raw);
      const writeEscalation = vi.fn();
      expect(f.dispatch({ writeEscalation }).escalation).toBeNull(); expect(flags(f)).toEqual(today);
      expect(writeEscalation).not.toHaveBeenCalled(); expect(readFileSync(f.consumptionPath, 'utf8')).toBe(raw);
      expect(f.logs.join('\n')).toContain('consumption record unreadable');
    });
  it('full consumed history refuses new escalations without evicting old keys', () => {
    const f = diskFixture(), runKeys = Array.from({ length: 128 }, (_, i) => `run-${i}`);
    const raw = JSON.stringify({ runKey: runKeys.at(-1), runKeys });
    writeFileSync(f.consumptionPath, raw);
    const writeEscalation = vi.fn();
    expect(f.dispatch({ writeEscalation }).escalation).toBeNull(); expect(flags(f)).toEqual(today);
    expect(writeEscalation).not.toHaveBeenCalled(); expect(readFileSync(f.consumptionPath, 'utf8')).toBe(raw);
    expect(f.logs.join('\n')).toContain('consumption history full');
  });
  it.each(['EACCES', 'bad-json', 'overflow', 'bad-shape'])('T24b-e %s refuses escalation and preserves file bytes', mode => {
    const f = diskFixture(); const raw = mode === 'bad-json' ? '{' : mode === 'overflow' ? ' '.repeat(65537) : mode === 'bad-shape' ? '{"runKey":7}' : '{"runKey":"older"}';
    writeFileSync(f.consumptionPath, raw); if (mode === 'EACCES') faults.denied.add(f.consumptionPath);
    const writeEscalation = vi.fn(); expect(f.dispatch({ writeEscalation }).escalation).toBeNull();
    expect(flags(f)).toEqual(today); expect(writeEscalation).not.toHaveBeenCalled();
    expect(readFileSync(f.consumptionPath, 'utf8')).toBe(raw);
    expect(f.logs.join('\n')).toContain('seat-timeout escalation skipped: consumption record unreadable');
  });
  it('accepts exactly 64 KiB records, including consumption evidence', () => {
    const f = diskFixture();
    const raw = JSON.stringify(timeout()); writeFileSync(f.endedPath, raw.padEnd(65536, ' '));
    writeFileSync(f.consumptionPath, '{"runKey":"older"}'.padEnd(65536, ' '));
    expect(f.dispatch().escalation.result).toBe('escalated');
  });
  it.each(['missing', 'bad-json', 'overflow', 'EACCES'])('ended %s refuses escalation', mode => {
    const f = diskFixture();
    if (mode === 'missing') rmSync(f.endedPath);
    else if (mode === 'EACCES') faults.denied.add(f.endedPath);
    else writeFileSync(f.endedPath, mode === 'bad-json' ? '{' : ' '.repeat(65537));
    expect(f.dispatch().escalation).toBeNull(); expect(flags(f)).toEqual(today);
  });
  it('an atomic rename failure preserves evidence and dispatches unchanged', () => {
    const f = diskFixture(); mkdirSync(f.consumptionPath);
    const out = f.dispatch({ readEscalation: () => ({ state: 'absent' }) });
    expect(out.escalation).toBeNull(); expect(flags(f)).toEqual(today);
    expect(f.logs.join('\n')).toContain('consumption record unwritable');
  });
  it('spawn failure records a spent attempt with a null pid in history', () => {
    const f = diskFixture(); expect(() => f.dispatch({ spawnJob: () => { throw Error('spawn failure'); } })).toThrow('spawn failure');
    const rows = readFileSync(join(f.dir, 'diagnostics', 'seat-timeout-escalations.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
    expect(rows).toHaveLength(1); expect(rows[0]).toMatchObject({ jobPid: null, result: 'escalated' });
    expect(f.dispatch().escalation).toBeNull();
  });
});
