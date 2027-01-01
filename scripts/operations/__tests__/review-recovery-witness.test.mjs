// @vitest-environment node
import { gqlAccount } from '../../lib/__tests__/helpers/our-account-facts.mjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, statSync, utimesSync, renameSync } from 'node:fs';
import * as trustedFs from 'node:fs';
import { join } from 'node:path';
import { tmpdir, hostname } from 'node:os';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { pidAlive, pidIdentity, pidNamespace, pidStartTime } from '../../lib/pid-alive.mjs';
import * as trustedPids from '../../lib/pid-alive.mjs';
import { redTeamOwedFor } from '../../lib/review-red-team-policy.mjs';
import * as trustedGate from '../../lib/red-team-gate.mjs';
import { DEFAULT_ROUTING_POLICY } from '../../lib/dispatch-routing-policy.mjs';
import { withFileLock } from '../../lib/atomic-json-file.mjs';
import * as evidence from '../../lib/drain-red-team-evidence.mjs';
import * as recovery from '../../lib/review-red-team-on-skip.mjs';
import { createReviewJobIo, dispatchReviewJob, runReviewJob, runReviewJobCli } from '../review-job.mjs';
import { newRunRecord, resolveRunsDir } from '../run-store.mjs';
import { redTeamMarker } from '../../lib/red-team-gate.mjs';
import { runRedTeam, runExtraSeatsCli } from '../review-extra-seats.mjs';
import { settleRedTeamSkip } from '../../lib/red-team-skip-outcome.mjs';
import { resumeRedTeamCarry } from '../../lib/red-team-carry-machine.mjs';

const interruption = vi.hoisted(() => ({ boundary: null }));
const trustedHost = vi.hoisted(() => ({ active: false }));
vi.mock('node:os', async original => {
  const os = await original();
  return { ...os, hostname: () => trustedHost.active ? 'fixture-host' : os.hostname() };
});
// Keep process metadata deterministic even where the OS sandbox prohibits ps.
// Numeric PID liveness and all claim/status filesystem operations remain real.
vi.mock('../../lib/pid-alive.mjs', async importOriginal => {
  const pid = await importOriginal();
  return { ...pid, pidStartTime: owner => owner === process.pid ? 'fixture-current-start' : pid.pidStartTime(owner) };
});
vi.mock('node:fs', async importOriginal => {
  const fs = await importOriginal();
  return { ...fs, openSync: (...args) => {
    const fd = fs.openSync(...args);
    if (String(args[0]).endsWith('.stale-redispatch-1') && interruption.boundary === 'after marker') {
      fs.closeSync(fd);
      throw Error('interrupted after marker creation');
    }
    return fd;
  } };
});
vi.mock('../../lib/atomic-json-file.mjs', async importOriginal => {
  const atomic = await importOriginal();
  return { ...atomic, writeJsonAtomic: (path, data, options) => {
    const kind = path.endsWith('.stale-redispatch-1') ? 'marker' : data?.staleAbandoned ? 'writer' : null;
    atomic.writeJsonAtomic(path, data, { ...options, renameSyncFn: (temporary, target) => {
      if (kind && interruption.boundary === `before ${kind}`) throw Error(`interrupted before ${kind} rename`);
      renameSync(temporary, target);
    } });
    if (kind && interruption.boundary === `after ${kind}`) throw Error(`interrupted after ${kind}`);
  } };
});

vi.mock('../../lib/red-team-status-labels.mjs', () => ({ syncRedTeamStatusLabels: vi.fn() }));
const dirs = [];
afterEach(() => { interruption.boundary = null; dirs.splice(0).forEach(dir => rmSync(dir, { recursive: true, force: true })); });
const repo = 'web-everything/web-everything', pr = 7537, head = 'a'.repeat(40);
const payload = () => ({ verdict: { verdict: 'accept' }, findings: { read: { repo, pr, netBasis: { rev: head }, diffText: '+code', netChangedFiles: ['scripts/example.mjs'] } } });
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
// The lookup orders review runs by their read-step start and fails closed (run-start-missing) when
// several runs for one PR lack it, so synthetic runs carry an explicit start like real ones do.
const readStartedAt = startedAt => ({ stepTimings: [{ step: 'read', stepIndex: 0, startedAt }] });
function fixture({ status = 'running', foreign = false, seats = [], ageMs } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'we-7537-')); dirs.push(dir);
  const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs'), WE_RED_TEAM_STALE_RUN_MS: '1000' };
  const key = { repo, pr, head, env }, path = join(evidence.redTeamStatusDir(env), `${encodeURIComponent(repo)}-${pr}-${head}.json`);
  mkdirSync(env.WE_SHARED_RUNS_DIR, { recursive: true }); mkdirSync(evidence.redTeamStatusDir(env), { recursive: true });
  writeFileSync(path, JSON.stringify({ repo, pr, head, status, result: null, pid: 99999999,
    host: foreign ? 'foreign' : hostname(), pidNamespace: pidNamespace(), pidStart: ageMs ? new Date(Date.now() - ageMs).toISOString() : '2020-01-01T00:00:00Z', loopPayload: { findings: {} } }));
  const run = join(env.WE_SHARED_RUNS_DIR, 'review-pr-7537.json');
  writeFileSync(run, JSON.stringify({ ...newRunRecord({ id: 'review-pr-7537', op: 'review-pr', input: { repo, pr } }), ...readStartedAt('2026-01-01T00:00:00.000Z'), ...payload() }));
  const probe = { host: hostname(), namespace: pidNamespace(), isAlive: () => false, readPidStart: () => '2020-01-01T00:00:00Z' };
  const readWitness = () => evidence.readRecoveryWitness({ ...key, runsDir: env.WE_SHARED_RUNS_DIR, readScorecards: () => seats });
  const decide = () => recovery.planRedTeamRecovery(readWitness(), { now: Date.now(), probe, deadlineMs: 1000 });
  const abandon = () => recovery.abandonStaleRedTeamRun(key, { readWitness, probe, deadlineMs: 1000 });
  const io = createReviewJobIo({ env, root: dir, readWitness, recoveryProbe: probe });
  const admit = () => io.redTeamStatus({ repo, pr, loopPayload: readWitness().newest, status: 'queued', redTeamMode: seats.some(seat => seat.status === 'ok') ? 'resume' : 'fresh' });
  return { dir, env, key, path, run, seats, probe, readWitness, decide, abandon, io, admit };
}

describe('trusted accept production admission', () => {
  beforeEach(() => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-30T12:00:00Z'));
    vi.spyOn(trustedPids, 'pidNamespace').mockReturnValue('fixture-namespace');
    vi.spyOn(trustedPids, 'pidStartTime').mockReturnValue('fixture-start');
    trustedHost.active = true;
    vi.spyOn(trustedGate, 'readRedTeamProbes').mockReturnValue({ value: { skipCardOnly: false, recheckReadsRepo: false } });
    const read = trustedFs.readFileSync;
    vi.spyOn(trustedFs, 'readFileSync').mockImplementation((path, ...args) => {
      if (String(path).endsWith('/scripts/settings/review-red-team-on-skip.json')) return '{}';
      return read(path, ...args);
    });
  });
  afterEach(() => { trustedHost.active = false; vi.restoreAllMocks(); vi.useRealTimers(); });
  function fresh() {
    const f = fixture(); rmSync(f.path);
    vi.spyOn(process, 'cwd').mockReturnValue(f.dir);
    f.env.HOME = f.dir;
    f.env.WE_PLATFORM_PREFERENCES_FILE = join(f.dir, 'policy.json'); writeFileSync(f.env.WE_PLATFORM_PREFERENCES_FILE, '{}');
    const review = { ...JSON.parse(readFileSync(f.run, 'utf8')), verdict: { verdict: 'changes' } };
    writeFileSync(f.run, JSON.stringify(review));
    const scorecards = join(f.dir, 'scorecards.json'); writeFileSync(scorecards, '[]');
    f.readWitness = () => evidence.readRecoveryWitness({ ...f.key, now: Date.now(),
      scanSettings: { env: f.env, file: {}, platform: {} }, readScorecards: () => JSON.parse(readFileSync(scorecards, 'utf8')) });
    const provider = vi.fn(), runner = vi.fn(), log = vi.fn();
    const makeIo = writeStatus => createReviewJobIo({ root: f.dir, env: f.env, readWitness: f.readWitness,
      recoveryProbe: { host: 'fixture-host', namespace: 'fixture-namespace', isAlive: () => false },
      readFile: () => '{}', readEvidence: () => ({ inFlight: false, recorded: false, seatRecorded: false }),
      now: () => Date.now(), exec: () => { throw Error('host calls forbidden'); }, log, ...(writeStatus ? { writeStatus } : {}) });
    const input = () => ({ repo, pr, loopPayload: { ...f.readWitness().newest, trustedAcceptHead: head }, status: 'queued', redTeamMode: 'fresh' });
    const job = (statusIo, overrides = {}) => runReviewJob({ repo, pr, expectedHead: head, redTeamOnly: true, redTeamMode: 'fresh' }, {
      root: f.dir, now: () => Date.now(), newActorId: () => 'fixture-actor', liveHead: () => head,
      readPrevCompletion: () => null, readRequestOwner: () => 'ours', claim: () => ({ ok: true }), updateRecord:() => {}, unclaim: () => {},
      acquireLane: () => ({ lanePath: join(f.dir, 'lane-7') }), releaseLane: () => {}, log, report: () => {},
      prepareLane: () => ({ head }), fetchRedTeamHead: () => ({ head }),
      readRedTeamOnlyPayload: () => ({ head, loopPayload: f.readWitness().newest }),
      readSourceRedTeamStatus: () => null,
      readRedTeamAcceptEvidence: () => ({ headSha: head, labels: ['review:accepted', 'red-team:pending'], reviews: [],
        comments: [{ body: `✅ review — accepted\n<!-- reviewed-sha: ${head} -->`, author: { login: 'chalbert', ...gqlAccount('chalbert') }, createdAt: '2026-11-30T11:30:00Z' }] }),
      redTeamStatus: statusIo.redTeamStatus, clearRedTeamQueued: () => {}, runRedTeam: runner,
      ...overrides,
    });
    return { ...f, scorecards, provider, runner, makeIo, input, job, admit: () => makeIo().redTeamStatus(input()),
      decide: () => recovery.planRedTeamRecovery(f.readWitness(), { now: Date.now(), probe: f.probe }),
      newRun: join(f.env.WE_SHARED_RUNS_DIR, 'review-pr-7537-newer.json') };
  }
  const snapshot = f => Object.fromEntries([f.path, `${f.path}.retry-1`, `${f.path}.stale-redispatch-1`, f.scorecards, f.run, f.newRun]
    .map(path => [path, existsSync(path) ? readFileSync(path, 'utf8') : null]));
  function plant(f, kind) {
    if (kind === 'seat') writeFileSync(f.scorecards, JSON.stringify([{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: head, status: 'unparseable' }]));
    else if (kind === 'retry') writeFileSync(`${f.path}.retry-1`, 'spent');
    else if (kind === 'redispatch') writeFileSync(`${f.path}.stale-redispatch-1`, JSON.stringify({ writer: 'other', evidence: 'other' }));
    else if (kind === 'new review') writeFileSync(f.newRun, JSON.stringify({ ...JSON.parse(readFileSync(f.run, 'utf8')),
      id: 'review-pr-7537-newer', stepTimings: readStartedAt('2026-11-30T11:00:00Z').stepTimings }));
    else writeFileSync(f.path, JSON.stringify({ repo, pr, head, status: kind === 'placeholder' ? 'queued' : 'finished',
      result: kind === 'placeholder' ? null : 'failed', pid: 99999999, host: 'fixture-host', pidNamespace: 'fixture-namespace' }));
  }
  it('admits a flagged changes payload through production status IO without rewriting the review', () => {
    const f = fresh(), review = readFileSync(f.run, 'utf8');
    expect(f.admit().redTeamAdmission.queued).toMatchObject({ status: 'queued', loopPayload: { trustedAcceptHead: head, verdict: { verdict: 'changes' } } });
    expect(readFileSync(f.run, 'utf8')).toBe(review);
  });
  it('refuses a trusted accept with no timestamp without writes or runner calls', () => {
    const f = fresh(), before = snapshot(f);
    expect(f.job(f.makeIo(), {
      readRedTeamAcceptEvidence: () => ({ headSha: head, labels: ['review:accepted', 'red-team:pending'], reviews: [],
        comments: [{ body: `✅ review — accepted\n<!-- reviewed-sha: ${head} -->`, author: { login: 'chalbert', ...gqlAccount('chalbert') } }] }),
    }).outcome).toBe('red-team-not-owed');
    expect(snapshot(f)).toEqual(before);
    expect(f.runner).not.toHaveBeenCalled();
  });
  it.each(['unflagged', 'other head', 'carried'])('refuses %s changes at production admission', kind => {
    const f = fresh(), input = f.input(), before = snapshot(f);
    if (kind === 'unflagged') delete input.loopPayload.trustedAcceptHead;
    if (kind === 'other head') input.loopPayload.trustedAcceptHead = 'b'.repeat(40);
    if (kind === 'carried') input.loopPayload.carriedFrom = 'b'.repeat(40);
    expect(() => f.makeIo().redTeamStatus(input)).toThrow('newest review does not owe a pass');
    expect(snapshot(f)).toEqual(before);
  });
  it.each(['failed', 'placeholder', 'seat', 'retry', 'redispatch'])('refuses %s present before witness capture without writes or calls', kind => {
    const f = fresh(), input = f.input(); plant(f, kind); const before = snapshot(f);
    expect(() => { const admitted = f.makeIo().redTeamStatus(input); f.runner(admitted); f.provider(); })
      .toThrow('trusted-accept pass needs a head with no red-team state');
    expect(snapshot(f)).toEqual(before); expect(f.runner).not.toHaveBeenCalled(); expect(f.provider).not.toHaveBeenCalled();
    expect(f.job(f.makeIo()).outcome).toBe('blocked-on-infra');
    expect(snapshot(f)).toEqual(before); expect(f.runner).not.toHaveBeenCalled();
  });
  it.each(['seat', 'retry', 'redispatch', 'new review', 'failed'])('refuses %s appearing between witness capture and the status claim', kind => {
    const f = fresh(), input = f.input(); let planted;
    const io = f.makeIo((value, options) => { plant(f, kind); planted = snapshot(f); return evidence.recordRedTeamStatus(value, options); });
    expect(() => { const admitted = io.redTeamStatus(input); f.runner(admitted); f.provider(); })
      .toThrow(kind === 'failed' ? 'raw recovery writer changed' : 'trusted-accept pass needs a head with no red-team state');
    expect(planted).toBeDefined(); expect(snapshot(f)).toEqual(planted);
    expect(existsSync(`${f.path}.unpublished`)).toBe(false);
    expect(existsSync(`${f.path}.retry-1`)).toBe(kind === 'retry');
    expect(f.runner).not.toHaveBeenCalled(); expect(f.provider).not.toHaveBeenCalled();
    expect(f.job(io).outcome).toBe('blocked-on-infra');
    expect(snapshot(f)).toEqual(planted); expect(f.runner).not.toHaveBeenCalled();
  });
  it('admits through the same write wrapper when no evidence appears', () => {
    const f = fresh(), write = vi.fn(evidence.recordRedTeamStatus);
    expect(f.makeIo(write).redTeamStatus(f.input()).redTeamAdmission.queued.status).toBe('queued');
    expect(write).toHaveBeenCalledOnce();
  });
  function failedPass(result = 'failed') {
    const f = fresh();
    f.admit();
    evidence.recordRedTeamStatus({ ...f.key, loopPayload: f.input().loopPayload, status: 'finished', result }, { env: f.env });
    writeFileSync(f.scorecards, JSON.stringify([{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: head, status: 'unparseable' }]));
    return f;
  }
  it.each(['failed', { status: 'failed' }, 'ran', { status: 'ran' }])(
    'planner, raw recovery and job retry a failed trusted-accept pass exactly once: %j', result => {
      const f = failedPass(result), review = readFileSync(f.run, 'utf8');
      const readStatus = () => evidence.readRedTeamStatus(f.key);
      const readEvidence = () => evidence.readDrainRedTeamEvidence({ ...f.key,
        runsDir: f.env.WE_SHARED_RUNS_DIR,
        scanSettings: { env: f.env, file: {}, platform: {} },
        readScorecards: () => JSON.parse(readFileSync(f.scorecards, 'utf8')) });
      const plan = () => recovery.planRedTeamOnSkip({ repo, env: f.env, now: Date.now(),
        refusals: [{ kind: 'already-reviewed-head', prNumber: pr, headSha: head }],
        rawPrs: [{ number: pr, headRefOid: head, labels: ['review:accepted', 'red-team:pending'], reviews: [],
          comments: [{ body: `✅ review — accepted\n<!-- reviewed-sha: ${head} -->`, author: { login: 'chalbert', ...gqlAccount('chalbert') }, createdAt: '2026-11-30T11:30:00Z' }] }],
        readEvidence, readStatus, setting: { enabled: true, retryCooldownMin: 0 }, lastDispatch: new Map(),
      })[0];
      expect(plan()).toMatchObject({ action: 'dispatch', mode: 'fresh' });
      expect(f.decide()).toMatchObject({ mode: 'fresh', retry: true, payload: { trustedAcceptHead: head } });
      f.runner.mockImplementation(input => {
        expect(readStatus()).toMatchObject({ status: 'queued', retryCount: 1 });
        expect(existsSync(`${f.path}.retry-1`)).toBe(true);
        expect(input.loopPayload.trustedAcceptHead).toBe(head);
        return { status: 'failed', reason: 'provider unavailable' };
      });
      expect(f.job(f.makeIo(), { readSourceRedTeamStatus: readStatus }).outcome).toBe('red-team-only');
      expect(f.runner).toHaveBeenCalledOnce();
      expect(readStatus()).toMatchObject({ status: 'finished', result: 'failed', retryCount: 1 });
      expect(f.decide().mode).toBe('skip');
      expect(plan().action).toBe('skip');
      expect(f.job(f.makeIo(), { readSourceRedTeamStatus: readStatus }).outcome).toBe('red-team-not-owed');
      expect(f.runner).toHaveBeenCalledOnce();
      expect(readFileSync(f.run, 'utf8')).toBe(review);
    });
  it.each(['completed seat', 'retry', 'redispatch', 'new review', 'failed'])(
    'failed trusted-accept retry refuses a concurrent %s under the status claim', kind => {
      const f = failedPass(); let planted;
      const io = f.makeIo((value, options) => {
        if (kind === 'completed seat') writeFileSync(f.scorecards, JSON.stringify([
          { dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: head, status: 'ok' }]));
        else plant(f, kind);
        planted = snapshot(f); return evidence.recordRedTeamStatus(value, options);
      });
      expect(() => io.redTeamStatus(f.input())).toThrow();
      expect(planted).toBeDefined(); expect(snapshot(f)).toEqual(planted);
      expect(f.runner).not.toHaveBeenCalled();
    });
  it.each(['no seat', 'two seats', 'completed seat', 'spent retry', 'wrong head', 'changed review', 'carry', 'missing flag'])(
    'failed trusted-accept recovery holds without writes for %s', kind => {
      const f = failedPass(), status = evidence.readRedTeamStatus(f.key);
      if (kind === 'no seat') writeFileSync(f.scorecards, '[]');
      if (kind === 'two seats') {
        const seats = JSON.parse(readFileSync(f.scorecards, 'utf8')); writeFileSync(f.scorecards, JSON.stringify([...seats, ...seats]));
      }
      if (kind === 'completed seat') writeFileSync(f.scorecards, JSON.stringify([
        { dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: head, status: 'ok' }]));
      if (kind === 'spent retry') status.retryCount = 1;
      if (kind === 'wrong head') status.loopPayload.trustedAcceptHead = 'b'.repeat(40);
      if (kind === 'carry') status.loopPayload.carriedFrom = 'b'.repeat(40);
      if (kind === 'missing flag') delete status.loopPayload.trustedAcceptHead;
      if (kind === 'changed review') {
        const review = JSON.parse(readFileSync(f.run, 'utf8')); review.findings.read.diffText += '\n+different';
        writeFileSync(f.run, JSON.stringify(review));
      }
      writeFileSync(f.path, JSON.stringify(status));
      const before = snapshot(f);
      expect(f.decide().mode).toBe('skip');
      expect(() => f.admit()).toThrow();
      expect(snapshot(f)).toEqual(before);
    });
  it('dead flagged queued passes remain held by the unflagged newest review', () => {
    const f = fresh(), input = f.input();
    writeFileSync(f.path, JSON.stringify({ repo, pr, head, status: 'queued', loopPayload: input.loopPayload,
      pid: 99999999, host: 'fixture-host', pidNamespace: 'fixture-namespace' }));
    expect(recovery.planRedTeamRecovery(f.readWitness(), { now: Date.now(), probe: f.probe })).toMatchObject({ mode: 'skip', why: 'newest review does not owe a pass' });
  });
  it('atomic admission refuses unreadable and ambiguous fresh witnesses', () => {
    const f = fresh(), captured = f.readWitness();
    for (const fresh of [undefined, null, {}, { ok: false, reason: 'unreadable' }, { ...captured, rawWriter: null }, { ...captured, seats: null }, { ...captured, markers: {} }]) {
      expect(() => recovery.assertTrustedAcceptAdmission(fresh, captured)).toThrow('trusted-accept pass needs a head with no red-team state');
    }
  });
  it.each(['unflagged', 'admitted', 'mismatch'])('runner JSON boundary: %s changes payload', async kind => {
    const f = fresh(), input = f.input(), loop = join(f.dir, 'runner-loop.json'), admissionPath = join(f.dir, 'admission.json');
    if (kind === 'unflagged') delete input.loopPayload.trustedAcceptHead;
    else {
      const admitted = f.makeIo().redTeamStatus(input).redTeamAdmission;
      writeFileSync(admissionPath, JSON.stringify(admitted));
      if (kind === 'mismatch') writeFileSync(f.path, JSON.stringify({ ...admitted.queued, admissionId: 'another-job' }));
    }
    writeFileSync(loop, JSON.stringify(input.loopPayload));
    const comments = [], rows = [];
    const provider = vi.fn(async () => ({ report: { exitCode: 0,
      lastMessage: JSON.stringify({ lenses: { 'red-team': { verdict: 'accept', findings: [] } } }) } }));
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const runnerIo = {
      now: () => Date.now(), log: () => {}, readRecords: () => rows,
      readRedTeamStatus: () => evidence.readRedTeamStatus(f.key), readRecoveryComments: () => comments,
      readRoutingPolicy: () => structuredClone(DEFAULT_ROUTING_POLICY), readSeatSettings: () => ({ tool: {}, platform: {} }),
      readAiRouting: () => ({ value: { 'red-team': { coordinator: {}, executors: 'inherit' } } }),
      cliAvailable: p => p === 'codex', reserveCalls: () => ({ used: 0, callIds: ['fixture-call'] }),
      makeScratch: () => f.dir, removeScratch: () => {}, writeFile: () => {}, readHeadMessage: () => '',
      runSeat: provider, runRecheck: () => { throw Error('empty findings need no recheck'); },
      append: row => rows.push(row), logTrial: () => {}, listComments: () => comments,
      postComment: ({ body }) => comments.push({ body, author: { login: 'web-everything', ...gqlAccount('web-everything') } }),
      redTeamStatus: value => evidence.recordRedTeamStatus(value, { env: f.env }),
    };
    try {
      await runExtraSeatsCli(['red-team', `--pr=${pr}`, `--repo=${repo}`, `--lane=${f.dir}`, `--loop-json=${loop}`,
        '--red-team-mode=fresh', ...(kind === 'unflagged' ? [] : [`--red-team-admission=${admissionPath}`])], { redTeamIo: runnerIo });
      const result = JSON.parse(stdout.mock.calls.at(-1)[0]);
      if (kind === 'unflagged') expect(result).toEqual({ status: 'not-owed', reason: 'review verdict is changes, not accept' });
      else if (kind === 'mismatch') expect(result).toEqual({ status: 'not-owed', deferredByGuard: true, invalidAdmission: true,
        reason: 'queued admission mismatch; inspect stored evidence before retrying — no call launched' });
      else {
        expect(result.status).toBe('ran');
        const stored = evidence.readRedTeamStatus(f.key);
        expect(stored).toMatchObject({ status: 'finished', result: 'ran', loopPayload: { trustedAcceptHead: head } });
        expect(redTeamOwedFor(stored.loopPayload)).toBe(true);
      }
      expect(provider).toHaveBeenCalledTimes(kind === 'admitted' ? 1 : 0);
    } finally { stdout.mockRestore(); stderr.mockRestore(); }
  });
});

describe('recovery probe process state', () => {
  function processProbe(f, exec) {
    const alive = vi.fn(() => true);
    Object.assign(f.probe, recovery.recoveryProbe({ alive,
      identity: pid => pidIdentity(pid, { exec }) }), { readPidStart: () => '2020-01-01T00:00:00Z' });
    return alive;
  }

  it.each(['running', 'queued'])('zombie %s writer is dead despite kill-zero success and recovery proceeds', status => {
    const f = fixture({ status });
    const exec = vi.fn(() => 'Z Mon Jan  1 00:00:00 2020 [writer] <defunct>');
    const alive = processProbe(f, exec);
    expect(f.probe.isAlive(99999999)).toBe(false);
    expect(f.decide()).toMatchObject({ mode: 'fresh', abandon: true, deathReason: 'zombie' });
    expect(alive).toHaveBeenCalledWith(99999999);
    expect(exec).toHaveBeenCalledWith('ps', ['-p', '99999999', '-o', 'stat=,lstart=,command='], expect.objectContaining({ timeout: 5000 }));
    expect(f.abandon().ok).toBe(true);
    expect(f.admit()).toHaveProperty('redTeamAdmission.queued.status', 'queued');
  });

  it('alive-and-slow writer (stat S) stays owner live beyond the age deadline', () => {
    const f = fixture();
    processProbe(f, () => 'S Mon Jan  1 00:00:00 2020 node writer.mjs');
    expect(f.probe.isAlive(99999999)).toBe(true);
    expect(f.decide()).toMatchObject({ mode: 'skip', why: 'owner live' });
    expect(f.abandon().ok).toBe(false);
  });

  it('unreadable ps falls back to the existing pid and retains its writer', () => {
    const f = fixture();
    processProbe(f, () => { throw Object.assign(Error('ps unreadable'), { status: 1, stderr: 'permission denied' }); });
    expect(f.probe.isAlive(99999999)).toBe(true);
    expect(f.decide()).toMatchObject({ mode: 'skip', why: 'owner live' });
    expect(f.abandon().ok).toBe(false);
  });

  it('gone ps identity overrides a successful existence probe', () => {
    const f = fixture();
    processProbe(f, () => '');
    expect(f.probe.isAlive(99999999)).toBe(false);
    expect(f.decide()).toMatchObject({ mode: 'fresh', abandon: true, deathReason: 'gone' });
  });

  it('absent pid needs no identity probe', () => {
    const identity = vi.fn();
    const probe = recovery.recoveryProbe({ alive: () => false, identity });
    expect(probe.isAlive(99999999)).toBe(false);
    expect(probe.deathReason(99999999)).toBe('gone');
    expect(identity).not.toHaveBeenCalled();
  });

  it.each(['zombie', 'gone', 'start-mismatch', 'age'])('job logs the %s reason when recovery requires abandonment', reason => {
    const f = fixture();
    if (reason === 'zombie' || reason === 'gone') processProbe(f,
      () => reason === 'zombie' ? 'Z Mon Jan  1 00:00:00 2020 [writer] <defunct>' : '');
    else if (reason === 'start-mismatch') Object.assign(f.probe, { isAlive: () => true, readPidStart: () => 'different-start' });
    else f.probe.isAlive = () => { throw Error('owner unprobeable'); };
    const log = vi.fn();
    const io = createReviewJobIo({ env: f.env, root: f.dir, readWitness: f.readWitness, recoveryProbe: f.probe, log });
    // Admission still requires the existing abandonment guard to be satisfied first.
    expect(() => io.redTeamStatus({ repo, pr, loopPayload: f.readWitness().newest, status: 'queued', redTeamMode: 'fresh' }))
      .toThrow('recovery evidence changed');
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(`red-team run dead (infra): pid=99999999 head=${head} reason=${reason}; requeued once`);
  });
});

it.each([null, undefined].flatMap(result => [undefined, 0].map(retryCount => ({ result, retryCount }))))(
  'dead queued writer with one failed seat cannot infer a retry (result=$result, retryCount=$retryCount)', ({ result, retryCount }) => {
    const f = fixture({ status: 'queued', seats: [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: head, status: 'unparseable' }] });
    writeFileSync(f.path, JSON.stringify({ ...f.readWitness().rawWriter.parsed, result, retryCount }));
    const before = readFileSync(f.path, 'utf8');
    expect(f.decide()).toMatchObject({ mode: 'skip', why: 'prior pass cannot restart' });
    expect(f.abandon().ok).toBe(false);
    expect(() => f.admit()).toThrow('prior pass cannot restart');
    expect(readFileSync(f.path, 'utf8')).toBe(before);
    expect(f.readWitness().markers).toEqual({ redispatch: null, retry: false });
  },
);

it.each([null, undefined].flatMap(result => [undefined, 0].map(retryCount => ({ result, retryCount }))))(
  'dead running writer with one failed seat recovers its one retry (result=$result, retryCount=$retryCount)', ({ result, retryCount }) => {
    const f = fixture({ seats: [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: head, status: 'unparseable' }] });
    const raw = { ...f.readWitness().rawWriter.parsed, result, retryCount };
    writeFileSync(f.path, JSON.stringify(raw));
    expect(f.decide()).toMatchObject({ mode: 'fresh', retry: true, abandon: true,
      executionPrior: { status: 'finished', result: 'failed' } });
    expect(f.readWitness().rawWriter.parsed.status).toBe('running');
    expect(f.abandon().ok).toBe(true);
    expect(f.admit().redTeamAdmission).toMatchObject({ prior: { status: 'finished', result: 'failed' },
      queued: { status: 'queued', retryCount: 1 } });
    expect(f.decide().mode).toBe('skip');
  },
);

it.each([
  { name: 'retry spent', retryCount: 1, failedSeatCount: 1, result: null },
  { name: 'two failed seats', failedSeatCount: 2, result: null },
  { name: 'comment posted', failedSeatCount: 1, result: { status: 'failed', comment: { status: 'posted' } } },
])('dead running writer still refuses with $name', ({ retryCount, failedSeatCount, result }) => {
  const f = fixture({ seats: Array.from({ length: failedSeatCount }, () =>
    ({ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: head, status: 'unparseable' })) });
  writeFileSync(f.path, JSON.stringify({ ...f.readWitness().rawWriter.parsed, retryCount, result }));
  expect(f.decide()).toMatchObject({ mode: 'skip', why: 'prior pass cannot restart' });
  expect(f.abandon().ok).toBe(false);
});

it('dead running writer with no seat keeps fresh recovery without a retry', () => {
  const f = fixture();
  expect(f.decide()).toMatchObject({ mode: 'fresh', retry: false, executionPrior: null, abandon: true });
});

it('default recovery witness reads the writer run store when OPERATION_RUNS_DIR overrides the shared store', () => {
  const f = fixture({ status: 'queued' });
  const canonical = join(f.dir, 'canonical', 'runs');
  mkdirSync(canonical, { recursive: true });
  f.env.OPERATION_RUNS_DIR = canonical;
  vi.stubEnv('OPERATION_RUNS_DIR', canonical);
  vi.stubEnv('WE_SHARED_RUNS_DIR', f.env.WE_SHARED_RUNS_DIR);
  try {
    const id = 'review-pr-7537-canonical';
    writeFileSync(join(resolveRunsDir(), `${id}.json`), JSON.stringify({
      ...newRunRecord({ id, op: 'review-pr', input: { repo, pr } }), ...payload(),
    }));
    rmSync(f.run);
    const readWitness = () => evidence.readRecoveryWitness({ ...f.key, readScorecards: () => [] });
    expect(readWitness().newest).toMatchObject({ id, verdict: { verdict: 'accept' } });
    expect(evidence.readRecoveryWitness({ repo, pr, head, readScorecards: () => [] }).newest).toMatchObject({ id });
    expect(recovery.planRedTeamRecovery(readWitness(), { probe: f.probe, deadlineMs: 1000 }))
      .toMatchObject({ mode: 'fresh', abandon: true });
    expect(recovery.abandonStaleRedTeamRun(f.key, { readWitness, probe: f.probe, deadlineMs: 1000 }).ok).toBe(true);
    const io = createReviewJobIo({ env: f.env, root: f.dir, readWitness, recoveryProbe: f.probe });
    expect(io.redTeamStatus({ repo, pr, loopPayload: readWitness().newest, status: 'queued', redTeamMode: 'fresh' }))
      .toHaveProperty('redTeamAdmission.queued.status', 'queued');
    expect(evidence.readRecoveryWitness({ ...f.key, runsDir: f.env.WE_SHARED_RUNS_DIR, readScorecards: () => [] }).newest).toBeNull();
  } finally { vi.unstubAllEnvs(); }
});

it.each([undefined, '', ' \t '])('recovery falls back to the shared store for an inactive OPERATION_RUNS_DIR (%j)', override => {
  const f = fixture();
  const env = { ...f.env, OPERATION_RUNS_DIR: override };
  expect(evidence.readRecoveryWitness({ ...f.key, env, readScorecards: () => [] }).newest)
    .toMatchObject({ id: 'review-pr-7537' });
});

it('recovery trims the operation run directory override', () => {
  const f = fixture();
  const env = { ...f.env, OPERATION_RUNS_DIR: ` \t${f.env.WE_SHARED_RUNS_DIR} \t`, WE_SHARED_RUNS_DIR: join(f.dir, 'empty') };
  expect(evidence.readRecoveryWitness({ ...f.key, env, readScorecards: () => [] }).newest)
    .toMatchObject({ id: 'review-pr-7537' });
});

it.each([[1, true], [2, true], [4, false], [5, false], [8, false], [9, false]])('matrix %s: raw dead writer is abandoned then admitted (foreign=%s)', (row, foreign) => {
  const f = fixture({ foreign, ageMs: foreign ? 2000 : undefined, status: row === 9 ? 'queued' : 'running' });
  const w = f.readWitness();
  expect(w.rawWriter.sha256).toBe(hash(readFileSync(f.path)));
  expect(f.decide()).toMatchObject({ mode: 'fresh', abandon: true, executionPrior: null });
  expect(f.decide()).not.toHaveProperty('status');
  expect(f.abandon().ok).toBe(true);
  if (row === 5) { const sameSecond = new Date(Math.floor(Date.now() / 1000) * 1000); utimesSync(f.path, sameSecond, sameSecond); utimesSync(`${f.path}.stale-redispatch-1`, sameSecond, sameSecond); }
  const admission = f.admit().redTeamAdmission;
  expect(admission).toMatchObject({ schema: 1, prior: null });
  expect(evidence.decodeRecoveryAdmission(JSON.stringify(admission))).toEqual(admission);
  expect(f.abandon().ok).toBe(false); // one re-dispatch, including a same-second replacement
});
it.each([10, 12, 'status rewritten', 'marker removed', 'seat appended'])('B / matrix %s: choke-point mutation refuses without a write or provider', mutation => {
  const f = fixture(); expect(f.abandon().ok).toBe(true);
  if (mutation === 10) {
    const original = readFileSync(f.run, 'utf8'), at = statSync(f.run).mtimeMs;
    const older = join(f.env.WE_SHARED_RUNS_DIR, 'review-pr-7537-older-accept.json');
    const newer = join(f.env.WE_SHARED_RUNS_DIR, 'review-pr-7537-newer-reject.json');
    writeFileSync(older, JSON.stringify({ ...newRunRecord({ id: 'review-pr-7537-older-accept', op: 'review-pr', input: { repo, pr } }), ...readStartedAt('2025-12-31T00:00:00.000Z'), ...payload() }));
    utimesSync(older, new Date(at - 2000), new Date(at - 2000));
    writeFileSync(newer, JSON.stringify({ ...newRunRecord({ id: 'review-pr-7537-newer-reject', op: 'review-pr', input: { repo, pr } }), ...readStartedAt('2026-01-02T00:00:00.000Z'), ...payload(), verdict: { verdict: 'reject' } }));
    utimesSync(newer, new Date(at + 2000), new Date(at + 2000));
    expect(readFileSync(f.run, 'utf8')).toBe(original);
    expect(f.readWitness().newest).toMatchObject({ id: 'review-pr-7537-newer-reject', verdict: { verdict: 'reject' } });
  }
  if (mutation === 12) f.probe.isAlive = () => true;
  if (mutation === 'status rewritten') writeFileSync(f.path, readFileSync(f.path, 'utf8') + ' ');
  if (mutation === 'marker removed') rmSync(`${f.path}.stale-redispatch-1`);
  if (mutation === 'seat appended') f.seats.push({ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: head });
  const before = readFileSync(f.path, 'utf8'), provider = vi.fn();
  expect(() => { const admission = f.admit(); provider(admission); }).toThrow();
  expect(readFileSync(f.path, 'utf8')).toBe(before); expect(provider).not.toHaveBeenCalled();
  expect(f.decide().mode).toBe('skip');
  expect(recovery.planRedTeamOnSkip({ repo, refusals: [{ kind: 'already-reviewed-head', prNumber: pr, headSha: head }],
    rawPrs: [{ number: pr, headRefOid: head, comments: [] }], readWitness: f.readWitness, readEvidence: () => { throw Error('unexpected legacy reader'); },
    setting: { enabled: true, retryCooldownMin: 0 }, lastDispatch: new Map(),
    recoveryOptions: { now: Date.now(), probe: f.probe, deadlineMs: 1000 } })[0].action).toBe('skip');
});
it('matrix 14: live local owner is in flight even past deadline', () => {
  const f = fixture(); f.probe.isAlive = () => true; f.probe.readPidStart = () => '2020-01-01T00:00:00Z';
  expect(f.decide().mode).toBe('skip');
});
it('CAS refuses a changed raw digest without changing either file', () => {
  const f = fixture(), w = f.readWitness(); writeFileSync(f.path, readFileSync(f.path, 'utf8') + ' ');
  const before = readFileSync(f.path, 'utf8');
  expect(() => evidence.recordRedTeamStatus({ repo, pr, loopPayload: payload(), status: 'queued' }, { env: f.env, expectedSha256: w.rawWriter.sha256 })).toThrow();
  expect(readFileSync(f.path, 'utf8')).toBe(before);
});
it.each(['none', 'high'])('A1 / matrix 11: --pr --repo --prefer-lane --red-team-only --review-model round-trip (care=%s); removed --red-team-plan refuses', careLevel => {
  const f = fixture(), spawnJob = vi.fn(() => 123);
  dispatchReviewJob({ expectedHead: head, io: { liveHead: () => head }, pr, repo, root: f.dir, dir: join(f.dir, 'jobs'), redTeamOnly: true, redTeamMode: 'fresh', preferLane: 7, careLevel,
    spawnJob, checkStaleness: () => ({ stale: false }), readCompletion: () => null, resolveSettingsEnv: () => ({}), checkoutExists: () => true });
  const argv = spawnJob.mock.calls[0][0].argv.slice(1), runJob = vi.fn(() => ({}));
  expect(argv.includes('--review-model=opus')).toBe(careLevel === 'high');
  expect(argv.some(a => a.startsWith('--red-team-plan'))).toBe(false);
  runReviewJobCli(argv, { runJob });
  expect(runJob).toHaveBeenCalledWith({ pr: String(pr), repo, preferLane: 7, redTeamOnly: true, redTeamMode: 'fresh', expectedHead: head,
    ...(careLevel === 'high' ? { reviewModel: 'opus' } : {}) });
  runJob.mockClear(); runReviewJobCli([...argv, '--red-team-plan={}'], { runJob });
  expect(runJob).not.toHaveBeenCalled(); process.exitCode = 0;
});
it('A1b: --review-model refuses unsupported models before running the job', () => {
  const runJob = vi.fn();
  const previousExit = process.exitCode;
  try {
    runReviewJobCli(['run', `--pr=${pr}`, `--repo=${repo}`, `--expected-head=${head}`, '--review-model=unknown'], { runJob });
    expect(process.exitCode).toBe(1);
    expect(runJob).not.toHaveBeenCalled();
  } finally { process.exitCode = previousExit; }
});
it.each([undefined, 'b'.repeat(64)])('A1c: --ruled-rerun round-trips only when supplied (%s)', ruledRerun => {
  const f = fixture(), spawnJob = vi.fn(() => 123), runJob = vi.fn(() => ({}));
  const previousExit = process.exitCode;
  try {
    dispatchReviewJob({ expectedHead: head, io: { liveHead: () => head }, pr, repo,
      root: f.dir, dir: join(f.dir, 'jobs'), redTeamOnly: true, redTeamMode: 'fresh',
      ...(ruledRerun === undefined ? {} : { ruledRerun }),
      spawnJob, checkStaleness: () => ({ stale: false }), readCompletion: () => null,
      resolveSettingsEnv: () => ({}), checkoutExists: () => true });
    expect(spawnJob).toHaveBeenCalledTimes(1);
    const argv = spawnJob.mock.calls[0][0].argv.slice(1);
    expect(argv.filter(arg => arg.startsWith('--ruled-rerun=')))
      .toEqual(ruledRerun === undefined ? [] : [`--ruled-rerun=${ruledRerun}`]);
    runReviewJobCli(argv, { runJob });
    expect(process.exitCode).toBe(0);
    expect(runJob).toHaveBeenCalledTimes(1);
    expect(runJob.mock.calls[0][0]).toMatchObject({ pr: String(pr), repo, expectedHead: head,
      redTeamOnly: true, redTeamMode: 'fresh' });
    if (ruledRerun === undefined) expect(runJob.mock.calls[0][0]).not.toHaveProperty('ruledRerun');
    else expect(runJob.mock.calls[0][0]).toHaveProperty('ruledRerun', ruledRerun);
  } finally { process.exitCode = previousExit; }
});
// Drive daemon -> job -> queued CAS -> runner -> finished status across two ticks.
it.each([1, 2, 3, 4, 5, 6, 7, 8, 9])('A3 / matrix %s: persisted dead job settles by tick two', row => {
  const seats = [6, 7].includes(row) ? [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: head, status: 'ok', findings: [],
    findingsCount: 0, confirmedMissCount: 0, foldedVerdict: 'accept' }] : [];
  const f = fixture({ status: row === 9 ? 'queued' : 'running', foreign: [1, 2, 3].includes(row), ageMs: [1, 2, 3].includes(row) ? 2000 : undefined, seats });
  if (row === 6) expect(f.decide()).toMatchObject({ mode: 'resume', executionPrior: { status: 'finished', result: 'ran' } });
  const comments = [], paid = vi.fn(); let attempt = 0;
  const runner = vi.fn(input => {
    attempt++;
    if (row === 3 && attempt === 1) return { status: 'skipped', deferredByCap: true };
    if (row === 7) return { status: 'not-owed', deferredByGuard: true };
    if (input.redTeamMode === 'fresh') paid();
    comments.push({ body: redTeamMarker(pr, head), author: { login: 'web-everything', ...gqlAccount('web-everything') } });
    return { status: input.redTeamMode === 'resume' ? 'resumed' : 'ran', findings: [], comment: { status: 'posted' } };
  });
  const io = { root: f.dir, liveHead: () => head, now: Date.now, newActorId: () => 'fixture', readPrevCompletion: () => null,
    readRequestOwner: () => 'ours', claim: () => ({ ok: true }), updateRecord:vi.fn(), unclaim: vi.fn(), acquireLane: () => ({ lanePath: f.dir }),
    releaseLane: vi.fn(), report: vi.fn(), log: vi.fn(), prepareLane: () => ({ head }), fetchRedTeamHead: () => ({ head }),
    readRedTeamOnlyPayload: f.io.readRedTeamOnlyPayload, redTeamStatus: f.io.redTeamStatus,
    clearRedTeamQueued: f.io.clearRedTeamQueued, runRedTeam: runner };
  const tick = () => recovery.runRedTeamOnSkip({ repo, env: f.env,
    plan: { refusals: [{ kind: 'already-reviewed-head', prNumber: pr, headSha: head }] },
    rawPrs: [{ number: pr, headRefOid: head, comments, labels: [] }], readWitness: f.readWitness,
    readEvidence: () => ({ loopPayload: f.readWitness().newest, recorded: comments.length > 0, inFlight: false, completedRecorded: seats.length > 0 }),
    readStatus: () => evidence.readRedTeamStatus(f.key), abandon: f.abandon,
    setting: { enabled: true, retryCooldownMin: 0 }, lastDispatch: new Map(), capacity: { lanes: 1 },
    dispatch: options => { runReviewJob(options, io); return { jobPid: 123 }; } });
  expect(tick().dispatched).toHaveLength(1);
  if (row === 3) {
    expect(f.readWitness().rawWriter.parsed.staleAbandoned).toBeTruthy();
    expect(tick().dispatched).toHaveLength(1);
  } else if (row !== 7) expect(tick().dispatched).toHaveLength(0);
  const stored = f.readWitness().rawWriter.parsed;
  expect(stored.status).toBe('finished');
  expect(stored.result).toBe([6, 7].includes(row) ? row === 6 ? 'resumed' : 'ran' : 'ran');
  expect(paid).toHaveBeenCalledTimes([6, 7].includes(row) ? 0 : 1);
  if (row === 7) expect(stored.result).toBe('ran');
  if (row !== 7) expect(comments).toHaveLength(1);
});
it('A4: every job CLI flag is named', () => {
  const source = readFileSync(new URL('../review-job.mjs', import.meta.url), 'utf8');
  const tests = readFileSync(new URL('./review-recovery-witness.test.mjs', import.meta.url), 'utf8');
  for (const [, flag] of source.matchAll(/flag\('([^']+)'\)/g)) expect(tests).toContain(`--${flag}`);
});

it('A4b: --expected-head is forwarded to the spawned job and parsed back as a flag', () => {
  const source = readFileSync(new URL('../review-job.mjs', import.meta.url), 'utf8');
  expect(source).toContain('`--expected-head=${expectedHead}`');
  expect(source).toContain("flag('expected-head')");
});

it.each([false, true])('C: production payload preserves carry conflict unless an exact-head panel exists (exact=%s)', exact => {
  const f = fixture();
  expect(() => resumeRedTeamCarry({ repo, pr, head, loopPayload: { ...payload(), carriedFrom: 'b'.repeat(40) } }, {
    env: f.env, eligible: () => true, intentRecorded: () => false,
    labelApplied: () => false,
    applyLabel: () => { throw Error('stop after durable intent'); },
  })).toThrow('stop after durable intent');
  if (!exact) {
    const run = JSON.parse(readFileSync(f.run, 'utf8'));
    run.findings.read.netBasis.rev = 'c'.repeat(40);
    writeFileSync(f.run, JSON.stringify(run));
  }
  const io = createReviewJobIo({ env: f.env, root: f.dir, readSeatRecords: () => [] });
  const stored = io.readRedTeamOnlyPayload({ repo, pr, head });
  if (exact) {
    expect(stored.carryConflict).toBeUndefined();
    expect(stored.loopPayload).toMatchObject({ id: 'review-pr-7537', findings: { read: { netBasis: { rev: head } } } });
  } else expect(stored).toMatchObject({ carryConflict: true, head });
});

it.each(['queued', 'running'].flatMap(status => [false, true].flatMap(completed =>
  ['before marker', 'after marker', 'before writer', 'after writer'].map(boundary => ({ status, completed, boundary })))))(
  'abandonment recovers after interruption at $boundary persistence boundary ($status, completed=$completed)', ({ status, completed, boundary }) => {
    const f = fixture({ status, seats: completed ? [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: head, status: 'ok' }] : [] });
    interruption.boundary = boundary;
    expect(f.abandon().ok).toBe(false);
    interruption.boundary = null;
    expect(f.abandon().ok).toBe(true);
    const provider = vi.fn();
    provider(f.admit());
    expect(f.abandon().ok).toBe(false);
    expect(() => f.admit()).toThrow();
    expect(provider).toHaveBeenCalledTimes(1);
  });

it('completed legacy abandonment bindings remain admissible', () => {
  const f = fixture();
  expect(f.abandon().ok).toBe(true);
  const { writer, evidence: boundEvidence } = f.readWitness().markers.redispatch;
  writeFileSync(`${f.path}.stale-redispatch-1`, JSON.stringify({ writer, evidence: boundEvidence }));
  expect(f.admit().redTeamAdmission.queued.status).toBe('queued');
});

it.each(['writer', 'evidence', 'marker writer', 'marker prior', 'marker abandonedAt', 'marker abandonedAt non-string'])('interrupted abandonment refuses changed %s', change => {
  const f = fixture();
  interruption.boundary = 'after marker';
  expect(f.abandon().ok).toBe(false);
  interruption.boundary = null;
  if (change === 'writer') writeFileSync(f.path, readFileSync(f.path, 'utf8') + ' ');
  if (change === 'evidence') f.seats.push({ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: head, status: 'ok' });
  if (change.startsWith('marker')) {
    const markerPath = `${f.path}.stale-redispatch-1`, marker = JSON.parse(readFileSync(markerPath, 'utf8'));
    if (change === 'marker writer') marker.writer = 'changed';
    if (change === 'marker prior') marker.priorWriter = 'changed';
    if (change === 'marker abandonedAt') marker.abandonedAt = '2001-01-01T00:00:00.000Z';
    if (change === 'marker abandonedAt non-string') {
      marker.abandonedAt = 42;
      // Keep the digest consistent so only the timestamp type guard can refuse this intent.
      const next = { ...f.readWitness().rawWriter.parsed, staleAbandoned: { at: marker.abandonedAt } };
      marker.writer = hash(`${JSON.stringify(next, null, 2)}\n`);
    }
    writeFileSync(markerPath, JSON.stringify(marker));
  }
  const before = readFileSync(f.path, 'utf8');
  expect(f.abandon().ok).toBe(false);
  expect(() => f.admit()).toThrow();
  expect(readFileSync(f.path, 'utf8')).toBe(before);
});

it.each([
  ['pid mismatch', a => { a.queued.pid++; }],
  ['zero pid', a => { a.pid = a.queued.pid = 0; }],
  ['fractional pid', a => { a.pid = a.queued.pid = 1.5; }],
  ['string pid', a => { a.pid = a.queued.pid = '42'; }],
  ['zero pr', a => { a.queued.pr = 0; }],
  ['fractional pr', a => { a.queued.pr = 1.5; }],
  ['unsafe pr', a => { a.queued.pr = Number.MAX_SAFE_INTEGER + 1; }],
  ['short head', a => { a.queued.head = 'a'.repeat(39); }],
  ['nonhex head', a => { a.queued.head = 'g'.repeat(40); }],
  ['missing head', a => { delete a.queued.head; }],
  ['invalid repo', a => { a.queued.repo = 1; }],
  ['nonqueued writer', a => { a.queued.status = 'running'; }],
  ['missing prior', a => { delete a.prior; }],
])('admission codec isolates %s', (_name, invalidate) => {
  const admission = { schema: 1, pid: 42, prior: null, queued: { repo, pr, head, pid: 42, status: 'queued' } };
  expect(evidence.decodeRecoveryAdmission(JSON.stringify(admission))).toEqual(admission);
  invalidate(admission);
  expect(() => evidence.decodeRecoveryAdmission(JSON.stringify(admission))).toThrow('invalid recovery admission schema');
});

it.each([undefined, null, '', 42])('rollback refuses missing or invalid admission identity (%j) without writes', admissionId => {
  const f = fixture(), witness = f.readWitness(), before = readFileSync(f.path, 'utf8');
  expect(() => evidence.restoreRecoveryWriter(f.key, witness, admissionId)).toThrow('missing rollback admission identity');
  expect(readFileSync(f.path, 'utf8')).toBe(before);
});

it.each(['missing', 'corrupt', 'schema', 'mismatch', 'legacy', 'incomplete', 'null'])('A2: %s admission file refuses without write or provider call', async kind => {
  const f = fixture(), path = join(f.dir, 'admission.json');
  const queued = { repo, pr, head, status: 'queued', pid: 42, result: null };
  if (kind !== 'missing') writeFileSync(path, kind === 'corrupt' ? '{' : kind === 'null' ? 'null' : JSON.stringify({ schema: kind === 'legacy' ? undefined : kind === 'schema' ? 2 : 1, pid: 42, prior: null, queued: kind === 'incomplete' ? undefined : queued }));
  const provider = vi.fn(), write = vi.fn(), output = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  const before = readFileSync(f.path, 'utf8');
  try {
    await runExtraSeatsCli(['red-team', `--pr=${pr}`, `--repo=${repo}`, `--lane=${f.dir}`, `--loop-json=${f.run}`,
      '--red-team-mode=fresh', `--red-team-admission=${path}`], { redTeamIo: {
      readRecords: () => [], readRedTeamStatus: () => kind === 'mismatch' ? { ...queued, pid: 43 } : queued, cliAvailable: provider, redTeamStatus: write,
    } });
    const result = JSON.parse(output.mock.calls.at(-1)[0]);
    expect(result).toMatchObject({ status: 'not-owed', invalidAdmission: true });
    expect(readFileSync(f.path, 'utf8')).toBe(before); expect(provider).not.toHaveBeenCalled(); expect(write).not.toHaveBeenCalled();
  } finally { output.mockRestore(); }
});

it('matrix 13: newer review forbids restarting a completed adversarial pass', () => {
  const f = fixture({ seats: [{ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: head, status: 'ok' }] });
  evidence.recordRedTeamStatus({ repo, pr, loopPayload: payload(), status: 'finished', result: { status: 'ran', comment: 'posted' } }, { env: f.env });
  writeFileSync(f.run, JSON.stringify({ ...newRunRecord({ id: 'review-pr-7537', op: 'review-pr', input: { repo, pr } }), ...payload() }));
  const before = readFileSync(f.path, 'utf8'), provider = vi.fn();
  expect(f.decide().mode).toBe('skip');
  expect(() => { provider(f.admit()); }).toThrow();
  expect(provider).not.toHaveBeenCalled(); expect(readFileSync(f.path, 'utf8')).toBe(before);
});
it.each(['null', '{'])('corrupt raw writer %s refuses, without repair writes', raw => {
  const f = fixture(); writeFileSync(f.path, raw);
  expect(() => f.admit()).toThrow(); expect(readFileSync(f.path, 'utf8')).toBe(raw);
});

it('an exclusive claim loser cannot trigger ordinary-job rollback over the winner', () => {
  const f = fixture(), before = readFileSync(f.path, 'utf8');
  writeFileSync(`${f.path}.retry-claim`, 'winner');
  expect(() => evidence.recordRedTeamStatus({ repo, pr, loopPayload: payload(), status: 'queued' }, { env: f.env }))
    .toThrow(expect.objectContaining({ code: 'RED_TEAM_RETRY_ADMITTED' }));
  expect(readFileSync(f.path, 'utf8')).toBe(before);
  expect(readFileSync(`${f.path}.retry-claim`, 'utf8')).toBe('winner');
});

it.each(['99999999\n', '', 'legacy-claim'])('recovers a dead or incomplete stale status-write claim (%j)', owner => {
  const f = fixture(), claim = `${f.path}.retry-claim`;
  writeFileSync(claim, owner);
  const old = new Date(Date.now() - 60_000); utimesSync(claim, old, old);
  expect(f.abandon().ok).toBe(true);
  expect(f.admit().redTeamAdmission.queued.status).toBe('queued');
});

it.each(['recovery', 'queued', 'running', 'finished'])('reclaims a stale %s claim after its pid is reused', status => {
  const f = fixture(), claim = `${f.path}.retry-claim`;
  // The pid really exists; its birth time proves this claim belongs to an earlier process.
  writeFileSync(claim, `${process.pid}\n${JSON.stringify({ pid: process.pid, pidStart: 'an-earlier-process',
    host: hostname(), pidNamespace: pidNamespace() })}\n`);
  const old = new Date(Date.now() - 86_400_000); utimesSync(claim, old, old);
  if (status === 'recovery') {
    expect(f.abandon().ok).toBe(true);
    expect(f.admit().redTeamAdmission.queued.status).toBe('queued');
  } else {
    evidence.recordRedTeamStatus({ repo, pr, loopPayload: payload(), status }, { env: f.env });
    expect(evidence.readRedTeamStatus(f.key).status).toBe(status);
  }
});

it('a status claim persists the actual holder process identity before entering the write', () => {
  const f = fixture(), claim = `${f.path}.retry-claim`;
  evidence.withRedTeamStatusClaim(f.path, () => {
    const [pid, identity] = readFileSync(claim, 'utf8').trim().split('\n');
    expect(Number(pid)).toBe(process.pid);
    expect(JSON.parse(identity)).toEqual({ pid: process.pid, pidStart: pidStartTime(process.pid),
      host: hostname(), pidNamespace: pidNamespace() });
    expect(JSON.parse(identity).pidStart).toEqual(expect.any(String));
  });
  expect(() => statSync(claim)).toThrow(expect.objectContaining({ code: 'ENOENT' }));
});

it.each(['matching', 'normalized', 'unreadable', 'throws', 'foreign-host', 'foreign-namespace', 'missing-start', 'mismatched-pid', 'partial'])
('preserves an aged status claim when its owner identity is %s', kind => {
  const f = fixture(), claim = `${f.path}.retry-claim`;
  const identity = { pid: process.pid, pidStart: 'original start', host: hostname(), pidNamespace: pidNamespace() };
  if (kind === 'foreign-host') identity.host = 'another-host';
  if (kind === 'foreign-namespace') identity.pidNamespace = 'another-namespace';
  if (kind === 'missing-start') delete identity.pidStart;
  if (kind === 'mismatched-pid') identity.pid++;
  const bytes = `${process.pid}\n${kind === 'partial' ? '{' : JSON.stringify(identity)}\n`;
  writeFileSync(claim, bytes);
  const old = new Date(Date.now() - 86_400_000); utimesSync(claim, old, old);
  const write = vi.fn(), before = readFileSync(f.path, 'utf8');
  const readPidStart = () => {
    if (kind === 'throws') throw Error('identity unavailable');
    return kind === 'unreadable' ? null : kind === 'matching' ? 'original start'
      : kind === 'normalized' ? ' original   start ' : 'replacement start';
  };
  // Let our own stamp be read normally; the injected failures apply only to the holder probe.
  let reads = 0;
  expect(() => evidence.withRedTeamStatusClaim(f.path, write, {
    readPidStart: () => ++reads === 1 ? pidStartTime(process.pid) : readPidStart(),
  })).toThrow(expect.objectContaining({ code: 'RED_TEAM_RETRY_ADMITTED' }));
  expect(write).not.toHaveBeenCalled();
  expect(readFileSync(claim, 'utf8')).toBe(bytes);
  expect(readFileSync(f.path, 'utf8')).toBe(before);
});

it('a fresh status claim with a reused pid retains the initialization grace', () => {
  const f = fixture(), claim = `${f.path}.retry-claim`, write = vi.fn();
  const bytes = `${process.pid}\n${JSON.stringify({ pid: process.pid, pidStart: 'an-earlier-process',
    host: hostname(), pidNamespace: pidNamespace() })}\n`;
  writeFileSync(claim, bytes);
  expect(() => evidence.withRedTeamStatusClaim(f.path, write))
    .toThrow(expect.objectContaining({ code: 'RED_TEAM_RETRY_ADMITTED' }));
  expect(write).not.toHaveBeenCalled(); expect(readFileSync(claim, 'utf8')).toBe(bytes);
});

it('rollback reclaims a status claim whose owner pid was reused', () => {
  const f = fixture({ status: 'finished' }), witness = f.readWitness();
  evidence.recordRedTeamStatus({ repo, pr, loopPayload: payload(), status: 'queued', admissionId: 'ours' }, { env: f.env });
  const claim = `${f.path}.retry-claim`;
  writeFileSync(claim, `${process.pid}\n${JSON.stringify({ pid: process.pid, pidStart: 'an-earlier-process',
    host: hostname(), pidNamespace: pidNamespace() })}\n`);
  const old = new Date(Date.now() - 86_400_000); utimesSync(claim, old, old);
  evidence.restoreRecoveryWriter(f.key, witness, 'ours');
  expect(f.readWitness().rawWriter.parsed).toEqual(witness.rawWriter.parsed);
});

it('the shared lock probes the actual moved claim before completing identity-based takeover', () => {
  const f = fixture(), claim = `${f.path}.retry-claim`, write = vi.fn();
  writeFileSync(claim, 'dead-identity');
  const old = new Date(Date.now() - 60_000); utimesSync(claim, old, old);
  // The competing holder is aged too: only the post-move identity check protects it.
  expect(() => withFileLock(claim, write, { timeoutMs: 20, pollMs: 1,
    holderText: 'our-identity',
    probeHolderLiveness: path => readFileSync(path, 'utf8') === 'dead-identity' ? 'dead' : 'alive',
    onBeforeStaleTakeover: () => { writeFileSync(claim, 'live-identity'); utimesSync(claim, old, old); },
  })).toThrow(/timed out/);
  expect(write).not.toHaveBeenCalled(); expect(readFileSync(claim, 'utf8')).toBe('live-identity');
});

it('a stale claim held by a live writer is preserved', () => {
  const f = fixture(), claim = `${f.path}.retry-claim`, before = readFileSync(f.path, 'utf8');
  writeFileSync(claim, `${process.pid}\n`);
  const old = new Date(Date.now() - 60_000); utimesSync(claim, old, old);
  expect(f.abandon().ok).toBe(false);
  expect(readFileSync(f.path, 'utf8')).toBe(before);
  expect(readFileSync(claim, 'utf8')).toBe(`${process.pid}\n`);
});

it.each(['queued', 'running', 'finished'])('an ordinary %s write reclaims a dead status-write claim', status => {
  const f = fixture(), claim = `${f.path}.retry-claim`;
  writeFileSync(claim, '99999999\n');
  const old = new Date(Date.now() - 60_000); utimesSync(claim, old, old);
  evidence.recordRedTeamStatus({ repo, pr, loopPayload: payload(), status }, { env: f.env });
  expect(evidence.readRedTeamStatus(f.key).status).toBe(status);
});

it.each(['queued', 'running', 'finished'])('an ordinary %s writer waits for a concurrent live status writer', async status => {
  const f = fixture(), claim = `${f.path}.retry-claim`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', `
    import { writeFileSync, rmSync } from 'node:fs';
    writeFileSync(process.argv[1], String(process.pid));
    process.stdout.write('ready');
    setTimeout(() => rmSync(process.argv[1]), 100);
  `, claim], { stdio: ['ignore', 'pipe', 'pipe'] });
  const exited = new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', code => code === 0 ? resolve() : reject(Error(`holder exited ${code}`))); });
  try {
    await new Promise((resolve, reject) => { child.stdout.once('data', resolve); child.once('error', reject); });
    evidence.recordRedTeamStatus({ repo, pr, loopPayload: payload(), status }, { env: f.env });
    expect(evidence.readRedTeamStatus(f.key).status).toBe(status);
  } finally { await exited; }
});

it('rollback refunds only a newly introduced retry spend', () => {
  const f = fixture({ status: 'finished' }), witness = f.readWitness();
  evidence.recordRedTeamStatus({ repo, pr, loopPayload: payload(), status: 'queued', admissionId: 'ours', retryCount: 1 }, { env: f.env });
  evidence.restoreRecoveryWriter(f.key, witness, 'ours');
  expect(f.readWitness().markers.retry).toBe(false);
  expect(f.readWitness().rawWriter.parsed).toEqual(witness.rawWriter.parsed);
});

it.each([true, false, undefined, 'throws'].flatMap(alive => ['same', 'different', null, 'throws'].flatMap(start =>
  ['fresh', 'aged', 'unparseable'].map(stamp => ({ alive, start, stamp })))))('liveness matrix: alive=$alive start=$start stamp=$stamp', ({ alive, start, stamp }) => {
  const f = fixture(), raw = f.readWitness().rawWriter.parsed;
  raw.pidStart = stamp === 'unparseable' ? 'unknown-start' : new Date(Date.now() - (stamp === 'aged' ? 2000 : 0)).toISOString();
  writeFileSync(f.path, JSON.stringify(raw));
  f.probe.isAlive = () => { if (alive === 'throws') throw Error('probe unavailable'); return alive; };
  f.probe.readPidStart = () => { if (start === 'throws') throw Error('ps unavailable'); return start === 'same' ? raw.pidStart : start === 'different' ? 'another-start' : null; };
  const dead = alive === false || (alive === true ? start === 'different' : stamp === 'aged');
  expect(f.decide().mode).toBe(dead ? 'fresh' : 'skip');
});

it.each([['an empty entry', rows => [...rows, null]], ['an entry that is no record', rows => [...rows, 'x']], ['a list as an entry', rows => [...rows, []]], ['no list', () => null]])(
  'readRecoveryWitness builds on no stored records with %s', (_name, damage) => {
    const seat = { dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: head, status: 'ok' };
    const f = fixture({ seats: [seat] });
    const read = rows => evidence.readRecoveryWitness({ ...f.key, runsDir: f.env.WE_SHARED_RUNS_DIR, env: f.env, now: Date.now(), readScorecards: () => rows });
    expect(read([seat]).seats).toEqual([seat]);
    expect(() => read(damage([seat]))).toThrow('stored review records unreadable');
  });

it('readRecoveryWitness excludes unrelated repo, PR and head evidence', () => {
  const seat = { dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: head, status: 'ok' };
  const f = fixture({ seats: [seat] });
  const own = f.readWitness().newest;
  for (const [i, identity] of [{ repo: 'other/repo' }, { pr: pr + 1 }, { rev: 'b'.repeat(40) }].entries()) {
    f.seats.push({ ...seat, ...identity });
    const id = `review-pr-unrelated-${i}`, run = { ...own, id, input: { repo, pr, ...identity },
      findings: { read: { ...own.findings.read, netBasis: { rev: identity.rev ?? head } } } };
    const path = join(f.env.WE_SHARED_RUNS_DIR, `${id}.json`);
    writeFileSync(path, JSON.stringify(run));
    const future = new Date(Date.now() + 10_000 + i); utimesSync(path, future, future);
  }
  expect(f.readWitness().seats).toEqual([seat]);
  expect(f.readWitness().newest).toEqual(own);
});

it('rollback preserves a superseding admission', () => {
  const f = fixture(), witness = f.readWitness();
  evidence.recordRedTeamStatus({ repo, pr, loopPayload: payload(), status: 'queued', admissionId: 'earlier' }, { env: f.env });
  evidence.recordRedTeamStatus({ repo, pr, loopPayload: payload(), status: 'queued', admissionId: 'winner' }, { env: f.env });
  const winner = readFileSync(f.path, 'utf8');
  evidence.restoreRecoveryWriter(f.key, witness, 'earlier');
  expect(readFileSync(f.path, 'utf8')).toBe(winner);
});

it.each(['restoreRedTeamAdmission', 'clearRedTeamQueued'])('job %s preserves a superseding admission', cleanup => {
  const f = fixture(); expect(f.abandon().ok).toBe(true); f.admit();
  evidence.recordRedTeamStatus({ repo, pr, loopPayload: payload(), status: 'queued', admissionId: 'winner' }, { env: f.env });
  const winner = readFileSync(f.path, 'utf8');
  f.io[cleanup]({ repo, pr, head });
  expect(readFileSync(f.path, 'utf8')).toBe(winner);
});

it('rollback preserves a runner that has started and its retry spend', () => {
  const f = fixture(), witness = f.readWitness();
  evidence.recordRedTeamStatus({ repo, pr, loopPayload: payload(), status: 'queued', admissionId: 'ours', retryCount: 1 }, { env: f.env });
  evidence.recordRedTeamStatus({ repo, pr, loopPayload: payload(), status: 'running', admissionId: 'ours' }, { env: f.env });
  const running = readFileSync(f.path, 'utf8');
  evidence.restoreRecoveryWriter(f.key, witness, 'ours');
  expect(readFileSync(f.path, 'utf8')).toBe(running);
  expect(f.readWitness().markers.retry).toBe(true);
});

it.each(['stale-recovery', 'failed-seat-retry'].flatMap(kind => [false, true].map(superseded => ({ kind, superseded }))))(
  'invalid runner admission restores queued evidence and skips finished write and gate ($kind, superseded=$superseded)', ({ kind, superseded }) => {
  const f = fixture();
  if (kind === 'stale-recovery') expect(f.abandon().ok).toBe(true);
  else {
    f.seats.push({ dispatchKind: 'review-seat', seat: 'red-team', repo, pr, rev: head, status: 'unparseable' });
    evidence.recordRedTeamStatus({ repo, pr, loopPayload: payload(), status: 'finished', result: 'failed' }, { env: f.env });
  }
  const before = readFileSync(f.path, 'utf8'), gate = vi.fn(), settle = vi.fn();
  let winner;
  const status = vi.fn(f.io.redTeamStatus);
  const io = { root: f.dir, liveHead: () => head, now: Date.now, newActorId: () => 'fixture', readPrevCompletion: () => null,
    readRequestOwner: () => 'ours', claim: () => ({ ok: true }), updateRecord:vi.fn(), unclaim: vi.fn(), acquireLane: () => ({ lanePath: f.dir }),
    releaseLane: vi.fn(), report: vi.fn(), log: vi.fn(), prepareLane: () => ({ head }), fetchRedTeamHead: () => ({ head }),
    readRedTeamOnlyPayload: f.io.readRedTeamOnlyPayload, redTeamStatus: status,
    restoreRedTeamAdmission: f.io.restoreRedTeamAdmission, runRedTeamGate: gate, settleRedTeamSkip: settle,
    runRedTeam: () => {
      if (superseded) {
        evidence.recordRedTeamStatus({ repo, pr, loopPayload: payload(), status: 'queued', admissionId: 'winner' }, { env: f.env });
        winner = readFileSync(f.path, 'utf8');
      }
      return { status: 'not-owed', invalidAdmission: true };
    } };
  expect(runReviewJob({ repo, pr, redTeamOnly: true, redTeamMode: 'fresh' }, io).redTeam.invalidAdmission).toBe(true);
  expect(gate).not.toHaveBeenCalled(); expect(settle).not.toHaveBeenCalled();
  expect(status.mock.calls.map(([input]) => input.status)).toEqual(['queued']);
  expect(readFileSync(f.path, 'utf8')).toBe(superseded ? winner : before);
  expect(f.decide().mode).toBe(superseded ? 'skip' : 'fresh');
  const next = recovery.planRedTeamOnSkip({ repo, refusals: [{ kind: 'already-reviewed-head', prNumber: pr, headSha: head }],
    rawPrs: [{ number: pr, headRefOid: head, comments: [] }], readWitness: f.readWitness,
    readStatus: () => evidence.readRedTeamStatus(f.key), readEvidence: () => ({ loopPayload: f.readWitness().newest,
      inFlight: false, queued: false, recorded: f.seats.length > 0, seatRecorded: f.seats.length > 0,
      completedRecorded: false, failedSeatCount: f.seats.length }),
    // Pin the historical cooldown: a freshly superseding writer has not earned a refill.
    setting: { enabled: true, retryCooldownMin: 30 }, lastDispatch: new Map(),
    recoveryOptions: { now: Date.now(), probe: f.probe, deadlineMs: 1000 } });
  expect(next[0].action).toBe(superseded ? 'skip' : 'dispatch');
  if (!superseded) expect(f.admit().redTeamAdmission.queued.status).toBe('queued');
});

// A host rename after a crash leaves a record no local pid probe can settle. Recovery applies the same stale-record rule the
// evidence reader uses; before this it returned 'owner live or age unknown' forever for a record with no birth time.
describe('stale record owned by a foreign host name', () => {
  const stale = (f, { ageMs = 3 * 3_600_000, ...patch } = {}) => {
    writeFileSync(f.path, JSON.stringify({ ...f.readWitness().rawWriter.parsed, pidNamespace: null, pidStart: null, ...patch }));
    const at = new Date(Date.now() - ageMs);
    utimesSync(f.path, at, at);
    return recovery.planRedTeamRecovery(f.readWitness(), { now: Date.now(), probe: f.probe, deadlineMs: 7_200_000, env: f.env });
  };
  it('recovers a stale foreign-host record with no birth time once its pid is gone', () => {
    const f = fixture({ foreign: true });
    expect(stale(f)).toMatchObject({ mode: 'fresh', abandon: true });
    expect(recovery.abandonStaleRedTeamRun(f.key, { readWitness: f.readWitness, probe: f.probe, deadlineMs: 7_200_000 }).ok).toBe(true);
  });
  it('keeps a stale foreign-host record recoverable after its own abandonment rewrote the file (mtime reset)', () => {
    const f = fixture({ foreign: true });
    expect(stale(f)).toMatchObject({ mode: 'fresh', abandon: true });
    expect(recovery.abandonStaleRedTeamRun(f.key, { readWitness: f.readWitness, probe: f.probe, deadlineMs: 7_200_000 }).ok).toBe(true);
    expect(Date.now() - statSync(f.path).mtimeMs).toBeLessThan(60_000);
    expect(recovery.planRedTeamRecovery(f.readWitness(), { now: Date.now(), probe: f.probe, deadlineMs: 7_200_000, env: f.env }))
      .toMatchObject({ mode: 'fresh', abandon: false });
  });
  // After the abandonment the file is freshly rewritten, so the stale-age rule cannot kill it: only the marker-binding shortcut
  // can. Each clause of that shortcut (writer, evidence) is therefore defended by its own test that tampers with ONLY that field.
  const abandoned = () => {
    const f = fixture({ foreign: true });
    stale(f);
    expect(recovery.abandonStaleRedTeamRun(f.key, { readWitness: f.readWitness, probe: f.probe, deadlineMs: 7_200_000 }).ok).toBe(true);
    const markerPath = `${f.path}.stale-redispatch-1`, marker = JSON.parse(readFileSync(markerPath, 'utf8'));
    const plan = () => recovery.planRedTeamRecovery(f.readWitness(), { now: Date.now(), probe: f.probe, deadlineMs: 7_200_000, env: f.env });
    expect(marker.writer).toBe(f.readWitness().rawWriter.sha256);
    expect(marker.evidence).toBe(f.readWitness().evidenceSha256);
    expect(plan()).toMatchObject({ mode: 'fresh', abandon: false });
    return { f, markerPath, marker, plan };
  };
  it('does not treat an abandonment whose marker names a different writer as proof of death', () => {
    const { markerPath, marker, plan } = abandoned();
    writeFileSync(markerPath, JSON.stringify({ ...marker, writer: 'x'.repeat(64) }));
    expect(plan()).toMatchObject({ mode: 'skip', why: 'owner live or age unknown' });
  });
  it('does not treat an abandonment whose marker names different evidence as proof of death', () => {
    const { markerPath, marker, plan } = abandoned();
    writeFileSync(markerPath, JSON.stringify({ ...marker, evidence: 'y'.repeat(64) }));
    expect(plan()).toMatchObject({ mode: 'skip', why: 'owner live or age unknown' });
  });
  it('does not treat an abandonment with no marker as proof of death', () => {
    const { f, markerPath, plan } = abandoned();
    rmSync(markerPath);
    expect(plan()).toMatchObject({ mode: 'skip', why: 'owner live or age unknown' });
    expect(f.readWitness().markers.redispatch).toBeNull();
  });
  // Rewrite the abandoned writer (new bytes) and rebind the marker to them, so only the probe clauses decide.
  const rebound = (patch, { expectFresh = true } = {}) => {
    const a = abandoned(), { f, markerPath, marker } = a;
    writeFileSync(f.path, JSON.stringify({ ...f.readWitness().rawWriter.parsed, ...patch }));
    writeFileSync(markerPath, JSON.stringify({ ...marker, writer: f.readWitness().rawWriter.sha256 }));
    if (expectFresh) expect(a.plan()).toMatchObject({ mode: 'fresh' });
    return a;
  };
  it('does not treat a bound abandonment as proof of death while its pid is alive here with the recorded birth time', () => {
    const { f, plan } = rebound({ pidStart: 'birth-a' });
    f.probe.isAlive = () => true; f.probe.readPidStart = () => 'birth-a';
    expect(plan()).toMatchObject({ mode: 'skip', why: 'owner live or age unknown' });
    f.probe.readPidStart = () => 'birth-b';
    expect(plan()).toMatchObject({ mode: 'fresh' });
  });
  it('holds a bound abandonment whose pid is alive here with no recorded birth time', () => {
    const { f, plan } = rebound({});
    f.probe.isAlive = () => true;
    expect(plan()).toMatchObject({ mode: 'skip', why: 'owner live or age unknown' });
  });
  it('holds a bound abandonment whose birth time is unreadable or whose probe throws', () => {
    const { f, plan } = rebound({ pidStart: 'birth-a' });
    f.probe.isAlive = () => true; f.probe.readPidStart = () => null;
    expect(plan()).toMatchObject({ mode: 'skip', why: 'owner live or age unknown' });
    f.probe.readPidStart = () => { throw Error('ps failed'); };
    expect(plan()).toMatchObject({ mode: 'skip', why: 'owner live or age unknown' });
  });
  // The shortcut is for FOREIGN hosts only. A same-host record with no usable pid reaches the shortcut's clauses; the control
  // (same record, foreign host) is recovered, so the host clause alone is what holds the same-host one.
  it('does not apply the foreign-host abandonment shortcut to a same-host record', () => {
    expect(rebound({ pid: null }).plan()).toMatchObject({ mode: 'fresh' });
    const { plan } = rebound({ pid: null, host: hostname() }, { expectFresh: false });
    expect(plan()).toMatchObject({ mode: 'skip', why: 'owner live or age unknown' });
  });
  // A record with no host name cannot be shown to belong to another host; the shortcut must hold it (the foreign control is fresh).
  it('does not apply the foreign-host abandonment shortcut to a record with no host', () => {
    for (const host of [undefined, '']) {
      const { plan } = rebound({ pid: null, host }, { expectFresh: false });
      expect(plan()).toMatchObject({ mode: 'skip', why: 'owner live or age unknown' });
    }
  });
  it('the production recovery probe supplies host, namespace and identity-aware pid liveness', () => {
    const probe = recovery.recoveryProbe();
    expect(probe).toMatchObject({ host: hostname(), namespace: pidNamespace(), readPidStart: pidStartTime });
    expect(probe.isAlive(0)).toBe(false);
    expect(probe.isAlive(process.pid)).toBe(true);
  });
  it('does not treat a bound abandonment from another pid namespace as proof of death', () => {
    // Same rewrite with the namespace unset is recovered (the control), so the namespace is what holds it.
    expect(rebound({ pidNamespace: null }).plan()).toMatchObject({ mode: 'fresh' });
    const { plan } = rebound({ pidNamespace: 'pid:[other-namespace]' }, { expectFresh: false });
    expect(plan()).toMatchObject({ mode: 'skip', why: 'owner live or age unknown' });
  });

  // The planner-side "pid alive here" rule for a stale foreign-host record that DOES carry a birth time: a matching birth time
  // holds, a verified mismatch (pid reuse) recovers, and an unreadable birth time (null or a throwing probe) holds.
  describe('with a recorded birth time and the pid alive here', () => {
    const recent = () => new Date(Date.now() - 60_000).toISOString();
    const withBirth = (readPidStart) => {
      const f = fixture({ foreign: true });
      f.probe.isAlive = () => true; f.probe.readPidStart = readPidStart;
      return stale(f, { pidStart: recent() });
    };
    it('holds on a matching birth time', () => {
      let birth; const f = fixture({ foreign: true });
      birth = recent(); f.probe.isAlive = () => true; f.probe.readPidStart = () => birth;
      expect(stale(f, { pidStart: birth })).toMatchObject({ mode: 'skip', why: 'owner live or age unknown' });
    });
    it('recovers on a verified birth-time mismatch (pid reuse)', () => {
      expect(withBirth(() => 'a different birth time')).toMatchObject({ mode: 'fresh', abandon: true });
    });
    it('holds when the birth time is unreadable', () => {
      expect(withBirth(() => null)).toMatchObject({ mode: 'skip', why: 'owner live or age unknown' });
    });
    it('holds when the birth-time probe throws', () => {
      expect(withBirth(() => { throw Error('ps failed'); })).toMatchObject({ mode: 'skip', why: 'owner live or age unknown' });
    });
  });
  it('holds a stale foreign-host record whose status mtime is unreadable', () => {
    const f = fixture({ foreign: true });
    stale(f);
    // 0 is what the evidence reader defaults to; undefined and NaN are what a failed stat yields.
    for (const statusAt of [undefined, null, 0, NaN]) {
      expect(recovery.planRedTeamRecovery({ ...f.readWitness(), statusAt }, { now: Date.now(), probe: f.probe, deadlineMs: 7_200_000, env: f.env }))
        .toMatchObject({ mode: 'skip', why: 'owner live or age unknown' });
    }
  });
  it('holds a fresh foreign-host record', () => {
    expect(stale(fixture({ foreign: true }), { ageMs: 60_000 })).toMatchObject({ mode: 'skip', why: 'owner live or age unknown' });
  });
  it('holds a stale foreign-host record whose pid is alive here', () => {
    const f = fixture({ foreign: true });
    f.probe.isAlive = () => true;
    expect(stale(f)).toMatchObject({ mode: 'skip' });
  });
  // Same stale age and no usable pid, but the record names THIS host: only the planner's host argument keeps it out of the stale rule.
  it('holds a stale record that names this host', () => {
    const f = fixture({ foreign: true });
    expect(stale(f, { host: hostname(), pid: null })).toMatchObject({ mode: 'skip', why: 'owner live or age unknown' });
    expect(stale(fixture({ foreign: true }), { pid: null })).toMatchObject({ mode: 'fresh', abandon: true });
  });
  it('holds a stale foreign-host record from a different pid namespace', () => {
    const f = fixture({ foreign: true });
    expect(stale(f, { pidNamespace: 'pid:[other-namespace]' })).toMatchObject({ mode: 'skip', why: 'owner live or age unknown' });
  });
  it('holds a stale foreign-host record when the pid probe throws', () => {
    const f = fixture({ foreign: true });
    f.probe.isAlive = () => { throw Error('probe failed'); };
    expect(stale(f)).toMatchObject({ mode: 'skip' });
  });
});

// The stale window setting reaches recovery only through `env` at each planner call site (review-job admission, the abandon
// step and the red-team-on-skip dispatcher). A record 12 minutes old is inside the 30 minute default but past a 10 minute
// setting, so each entry point must honour the setting (and hold the record when it is absent). Dropping `env` at any one
// site makes that site fall back to the default and these tests redden.
describe('foreign-host stale window setting reaches every recovery entry point', () => {
  const windowed = (set) => {
    const f = fixture({ foreign: true });
    if (set) f.env.WE_RED_TEAM_FOREIGN_HOST_STALE_MS = '600000';
    writeFileSync(f.path, JSON.stringify({ ...f.readWitness().rawWriter.parsed, pidNamespace: null, pidStart: null }));
    const at = new Date(Date.now() - 12 * 60_000);
    utimesSync(f.path, at, at);
    return f;
  };
  const skipRun = (f, dispatch) => recovery.runRedTeamOnSkip({ repo, env: f.env, plan: { refusals: [{ kind: 'already-reviewed-head', prNumber: pr, headSha: head }] },
    rawPrs: [{ number: pr, headRefOid: head, comments: [] }], readWitness: f.readWitness,
    readEvidence: () => ({ loopPayload: f.readWitness().newest, inFlight: false, queued: false, recorded: false, seatRecorded: false }),
    abandon: () => ({ ok: true }), setting: { enabled: true, retryCooldownMin: 0 }, lastDispatch: new Map(), now: Date.now,
    capacity: { lanes: 1 }, dispatch });

  // Admission refuses a plan that still owes an abandonment (`abandon: true`) with 'recovery evidence changed'; a plan held as
  // alive refuses with 'owner live or age unknown'. So the two messages tell apart "the setting was read" from "it was dropped".
  it('review-job admission honours the setting', () => {
    const f = windowed(true);
    const before = readFileSync(f.path, 'utf8');
    expect(() => f.admit()).toThrow('recovery evidence changed');
    expect(readFileSync(f.path, 'utf8')).toBe(before);
  });
  it('review-job admission holds the record inside the default window', () => {
    const f = windowed(false);
    const before = readFileSync(f.path, 'utf8');
    expect(() => f.admit()).toThrow('owner live or age unknown');
    expect(readFileSync(f.path, 'utf8')).toBe(before);
  });
  it('the abandon step honours the setting', () => {
    const f = windowed(true);
    expect(recovery.abandonStaleRedTeamRun(f.key, { readWitness: f.readWitness, probe: f.probe, deadlineMs: 7_200_000 }).ok).toBe(true);
  });
  it('the abandon step holds the record inside the default window', () => {
    const f = windowed(false);
    expect(recovery.abandonStaleRedTeamRun(f.key, { readWitness: f.readWitness, probe: f.probe, deadlineMs: 7_200_000 }).ok).toBe(false);
  });
  it('the red-team-on-skip dispatcher honours the setting', () => {
    const dispatch = vi.fn(() => ({ jobPid: 42 }));
    expect(skipRun(windowed(true), dispatch).dispatched).toMatchObject([{ prNumber: pr, jobPid: 42, mode: 'fresh' }]);
    expect(dispatch).toHaveBeenCalledTimes(1);
  });
  it('the red-team-on-skip dispatcher holds the record inside the default window', () => {
    const dispatch = vi.fn(() => ({ jobPid: 42 }));
    const result = skipRun(windowed(false), dispatch);
    expect(result.dispatched).toEqual([]);
    expect(result.rows[0]).toMatchObject({ action: 'skip', why: 'owner live or age unknown' });
    expect(dispatch).not.toHaveBeenCalled();
  });
});

// R754: an old marker represents one abandonment; refills retain that history.
function spentRecovery() {
  const f = fixture();
  expect(f.abandon().ok).toBe(true);
  f.admit();
  const now = Date.now(), abandonedAt = new Date(now - 31 * 60_000).toISOString();
  const markerPath = `${f.path}.stale-redispatch-1`;
  const { abandonments: _history, ...legacy } = JSON.parse(readFileSync(markerPath, 'utf8'));
  const marker = { ...legacy, abandonedAt };
  writeFileSync(markerPath, JSON.stringify(marker));
  const options = { now, probe: f.probe, deadlineMs: 1000,
    setting: { retryCooldownMin: 30, staleRedispatchDailyCap: 3 } };
  return { ...f, now, marker, markerPath, options,
    plan: () => recovery.planRedTeamRecovery(f.readWitness(), options) };
}

it('R754 refills a stale no-result writer past cooldown and appends legacy history', () => {
  const f = spentRecovery();
  expect(f.plan()).toMatchObject({ mode: 'fresh', abandon: true, refill: true });
  expect(recovery.abandonStaleRedTeamRun(f.key, { readWitness: f.readWitness, now: () => f.now,
    probe: f.probe, deadlineMs: 1000, setting: f.options.setting }).ok).toBe(true);
  expect(JSON.parse(readFileSync(f.markerPath, 'utf8')).abandonments)
    .toEqual([f.marker.abandonedAt, new Date(f.now).toISOString()]);
  expect(f.admit().redTeamAdmission.queued.status).toBe('queued');
});

it('R754 holds a spent stale writer within cooldown', () => {
  const f = spentRecovery(); f.options.now -= 2 * 60_000;
  expect(f.plan()).toMatchObject({ mode: 'skip', why: 'stale re-dispatch cooldown active' });
});

it.each(['writer findings', 'seat findings', 'completed seat', 'result'])('R754 never refills with %s', kind => {
  const f = spentRecovery();
  if (kind === 'seat findings' || kind === 'completed seat') f.seats.push({ dispatchKind: 'review-seat', seat: 'red-team',
    repo, pr, rev: head, status: kind === 'completed seat' ? 'ok' : 'unparseable',
    ...(kind === 'seat findings' ? { findings: [{ text: 'found' }] } : {}) });
  else writeFileSync(f.path, JSON.stringify({ ...f.readWitness().rawWriter.parsed,
    ...(kind === 'result' ? { result: 'failed' } : { findings: [{ text: 'found' }] }) }));
  expect(f.plan()).toMatchObject({ mode: 'skip', why: 'stale re-dispatch already spent' });
});

it('R754 daily cap escalates through the existing mechanism once per head across ticks', () => {
  const f = spentRecovery(), publishNeedsYou = vi.fn();
  writeFileSync(f.markerPath, JSON.stringify({ ...f.marker,
    abandonments: [f.marker.abandonedAt, f.marker.abandonedAt, f.marker.abandonedAt] }));
  for (let tick = 0; tick < 2; tick++) {
    const [row] = recovery.planRedTeamOnSkip({ repo,
      refusals: [{ kind: 'already-reviewed-head', prNumber: pr, headSha: head }],
      rawPrs: [{ number: pr, headRefOid: head, comments: [] }], readWitness: f.readWitness,
      setting: { enabled: true, ...f.options.setting }, lastDispatch: new Map(), recoveryOptions: f.options });
    expect(row).toMatchObject({ action: 'skip', why: 'stale re-dispatch daily cap reached',
      escalate: true, escalationContext: expect.any(String) });
    settleRedTeamSkip({ repo, pr, head, redTeam: { status: 'skipped', reason: row.why },
      io: { env: f.env, publishNeedsYou } });
  }
  expect(publishNeedsYou).toHaveBeenCalledTimes(1);
});

it.each(['timestamp', 'history timestamp', 'shape', 'missing now', 'run unreadable', 'marker unreadable'])(
  'R754 holds on %s', kind => {
    const f = spentRecovery();
    if (kind === 'timestamp') writeFileSync(f.markerPath, JSON.stringify({ ...f.marker, abandonedAt: 'invalid' }));
    if (kind === 'history timestamp') writeFileSync(f.markerPath, JSON.stringify({ ...f.marker, abandonments: ['invalid', f.marker.abandonedAt] }));
    if (kind === 'shape') writeFileSync(f.markerPath, JSON.stringify({ abandonedAt: f.marker.abandonedAt }));
    if (kind === 'missing now') delete f.options.now;
    if (kind === 'run unreadable') writeFileSync(f.run, '{');
    if (kind === 'marker unreadable') writeFileSync(f.markerPath, '{');
    expect(recovery.planRedTeamOnSkip({ repo, refusals: [{ kind: 'already-reviewed-head', prNumber: pr, headSha: head }],
      rawPrs: [{ number: pr, headRefOid: head, comments: [] }], readWitness: f.readWitness,
      setting: { enabled: true, ...f.options.setting }, lastDispatch: new Map(), recoveryOptions: f.options })[0].action).toBe('skip');
    expect(recovery.abandonStaleRedTeamRun(f.key, { readWitness: f.readWitness, now: () => f.options.now,
      probe: f.probe, deadlineMs: 1000, setting: f.options.setting }).ok).toBe(false);
  });

it('R754 allows refill at the exact cooldown boundary', () => {
  const f = spentRecovery(); f.options.now = Date.parse(f.marker.abandonedAt) + 30 * 60_000;
  expect(f.plan()).toMatchObject({ mode: 'fresh', refill: true });
});

it('R754 expires abandonments at the 24-hour boundary', () => {
  const f = spentRecovery();
  const old = new Date(f.now - 86_400_000).toISOString();
  writeFileSync(f.markerPath, JSON.stringify({ ...f.marker, abandonments: [old, old, f.marker.abandonedAt] }));
  expect(f.plan()).toMatchObject({ mode: 'fresh', refill: true });
});

it.each(['before marker', 'after marker', 'before writer', 'after writer'])(
  'R754 refill preserves one spend across interruption %s', boundary => {
    const f = spentRecovery();
    const abandon = () => recovery.abandonStaleRedTeamRun(f.key, { readWitness: f.readWitness,
      now: () => f.now, probe: f.probe, deadlineMs: 1000, setting: f.options.setting });
    interruption.boundary = boundary;
    expect(abandon().ok).toBe(false);
    interruption.boundary = null;
    expect(abandon().ok).toBe(true);
    expect(JSON.parse(readFileSync(f.markerPath, 'utf8')).abandonments)
      .toEqual([f.marker.abandonedAt, new Date(f.now).toISOString()]);
    expect(f.admit().redTeamAdmission.queued.status).toBe('queued');
  });

it.each(['after marker', 'after writer'])('R754 holds an interrupted refill whose history is unreadable (%s)', boundary => {
  const f = spentRecovery();
  const abandon = () => recovery.abandonStaleRedTeamRun(f.key, { readWitness: f.readWitness,
    now: () => f.now, probe: f.probe, deadlineMs: 1000, setting: f.options.setting });
  interruption.boundary = boundary;
  expect(abandon().ok).toBe(false);
  interruption.boundary = null;
  const marker = JSON.parse(readFileSync(f.markerPath, 'utf8'));
  writeFileSync(f.markerPath, JSON.stringify({ ...marker, abandonments: ['unreadable'] }));
  expect(f.plan()).toMatchObject({ mode: 'skip', why: 'stale re-dispatch evidence unreadable; inspect stored evidence' });
  expect(abandon().ok).toBe(false);
});
