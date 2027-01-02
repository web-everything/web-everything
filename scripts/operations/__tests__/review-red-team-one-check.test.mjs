// One check of a red-team record, asked by the merge check, the carry readers, stored rows and the publisher alike.
import { describe, expect, it, vi } from 'vitest';
import { gqlAccount } from '../../lib/__tests__/helpers/our-account-facts.mjs';
import { RED_TEAM_SEAT, createRedTeamIo, renderRedTeamComment, runRedTeam, speculateRedTeam } from '../review-extra-seats.mjs';
import { readRedTeamStatus, recordRedTeamStatus, redTeamStatusDir, spendRedTeamRetry } from '../../lib/drain-red-team-evidence.mjs';
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { planRedTeamRecovery } from '../../lib/review-red-team-on-skip.mjs';
import { pidNamespace } from '../../lib/pid-alive.mjs';
import { breakOnAnotherRow, finishedWholeRedTeamSeat, publishableEvidence } from '../../lib/review-red-team-policy.mjs';
import { redTeamEnqueueHold } from '../../lib/drain-queue-safety.mjs';
import { isPublishableRedTeamResult, parseRedTeamComment } from '../../lib/red-team-gate.mjs';
import { isKnownMachineBody } from '../../lib/accept-carry-forward.mjs';
import { informationalProvenance } from '../../lib/carried-provenance.mjs';
import { REVIEW_SEAT_DISPATCH_KIND } from '../../lib/provider-routing.mjs';
import { createReviewJobIo } from '../review-job.mjs';

vi.mock('../../lib/red-team-status-labels.mjs', () => ({
  syncRedTeamStatusLabels: vi.fn(),
  settleGhFor: () => () => { throw Error('unexpected GitHub call'); },
}));

const PR = 5, REV = 'a'.repeat(40);
const finding = { summary: 'the loop is wrong', category: 'edge-case', file: 'a.ts', line: 1, impactIfUnfixed: 'cosmetic', couldBeSecurity: false,
  confirmedByRecheck: false, recheckOutcome: 'not confirmed', filesRead: ['a.ts'], findingClass: 'live-reproduced', classBasis: 'read',
  failure_scenario: 'x', recheckReason: 'relevant code refutes claim' };
const comment = (over = {}) => renderRedTeamComment({ pr: PR, rev: REV, provider: 'codex', model: 'm', recheckStatus: 'ok', foldedVerdict: 'accept',
  findings: [{ ...finding, ...over }] });
const trusted = { author: { login: 'web-everything[bot]', ...gqlAccount('web-everything[bot]') } };
const publishable = body => isPublishableRedTeamResult(parseRedTeamComment(body));
const hold = body => redTeamEnqueueHold({ comments: [{ ...trusted, body }], pr: PR, head: REV, env: {} });
const row = over => ({ dispatchKind: REVIEW_SEAT_DISPATCH_KIND, seat: RED_TEAM_SEAT.seat, status: 'ok', recheckStatus: 'ok', confirmedMissCount: 0,
  foldedVerdict: 'accept', findingsCount: 1, findings: [{ ...finding, ...over }] });

describe('a whole comment', () => {
  it('is read by the merge check and the carry readers', () => {
    expect(publishable(comment())).toBe(true);
    expect(hold(comment())).toBeNull();
    expect(isKnownMachineBody(comment(), trusted)).toBe(true);
    expect(informationalProvenance(comment(), REV, PR)).toBe(true);
  });
});

describe('a damaged or contradictory comment is no clean reading', () => {
  it.each([
    ['files read that say security beside "Security: none"', comment().replace('Files read: a.ts', 'Files read: scripts/lib/auth.mjs')],
    ['an unknown extra class', comment().replace('   - Security: none', '   - Also class: open-door\n   - Security: none')],
    ['a missing heading', comment().replace(/^### .*\n/m, '')],
    ['a missing closing line', comment().split('\n').slice(0, -2).join('\n')],
  ])('%s', (_name, body) => {
    expect(publishable(body)).toBe(false);
    expect(hold(body)).not.toBeNull();
    expect(isKnownMachineBody(body, trusted)).toBe(false);
    expect(informationalProvenance(body, REV, PR)).toBe(false);
  });
});

describe('a stored row and a stored result', () => {
  it('are whole with files read that a comment can show', () => {
    expect(finishedWholeRedTeamSeat(row({}))).toBe(true);
    expect(publishableEvidence(row({}))).toBe(true);
  });

  it.each([['the name "none"', 'none'], ['a path too long to post', 'a'.repeat(601)]])('a file read under %s is not', (_name, path) => {
    const r = row({ filesRead: [path] });
    expect(finishedWholeRedTeamSeat(r)).toBe(false);
    expect(publishableEvidence(r)).toBe(false);
  });
});

describe('the one further pass after an unfinished one', () => {
  const REPO = 'web-everything/web-everything';
  const key = { repo: REPO, pr: PR, head: REV };
  const withStatus = fn => {
    const dir = mkdtempSync(join(tmpdir(), 'rt-one-'));
    const env = { WE_SHARED_RUNS_DIR: join(dir, 'runs'), CONVEYOR_STATE_ROOT: join(dir, 'state') };
    try {
      mkdirSync(redTeamStatusDir(env), { recursive: true });
      writeFileSync(join(redTeamStatusDir(env), `${encodeURIComponent(REPO)}-${PR}-${REV}.json`),
        JSON.stringify({ ...key, status: 'finished', result: 'ran' }));
      const done = () => rmSync(dir, { recursive: true, force: true });
      const out = fn(env);
      if (out?.then) return out.finally(done);
      done();
      return out;
    } catch (e) { rmSync(dir, { recursive: true, force: true }); throw e; }
  };

  it('is taken once, and the status then reads it as spent', () => withStatus(env => {
    expect(spendRedTeamRetry({ ...key, env })).toBe(true);
    expect(spendRedTeamRetry({ ...key, env })).toBe(false);
    expect(readRedTeamStatus({ ...key, env }).retryCount).toBe(1);
  }));

  const markPath = env => join(redTeamStatusDir(env), `${encodeURIComponent(REPO)}-${PR}-${REV}.json.retry-1`);
  const statusFile = env => markPath(env).slice(0, -'.retry-1'.length);
  const writeStatus = (env, over) => writeFileSync(statusFile(env), JSON.stringify({ ...key, status: 'finished', result: 'ran', ...over }));
  const stuckRow = { ...row({}), repo: REPO, pr: PR, rev: REV, findings: [], findingsCount: 1, recheckStatus: 'not-needed',
    scoredAt: '2026-01-01T00:00:00.000Z' };
  const admit = env => recordRedTeamStatus({ repo: REPO, pr: PR, loopPayload: { findings: { read: { netBasis: { rev: REV } } } },
    status: 'queued', retryCount: 1 }, { env });
  // A process number far above any a host hands out, so nothing answers to it.
  const GONE = 2 ** 31 - 1;

  it.each(['rollback', 'refund'])('an early take between the queued read and write survives %s', action => withStatus(env => {
    const loopPayload = { findings: { read: { netBasis: { rev: REV } } } };
    recordRedTeamStatus({ ...key, loopPayload, status: 'running' }, { env });
    const writeStatus = vi.fn((input, options) => {
      // The job has captured running status and markers.retry === false. The early pass now takes its retry.
      expect(spendRedTeamRetry({ ...key, env })).toBe(true);
      return recordRedTeamStatus(input, options);
    });
    const job = createReviewJobIo({ env, writeStatus, readEvidence: () => ({}) });
    job.redTeamStatus({ ...key, loopPayload, status: 'queued', speculativePid: process.pid });
    expect(writeStatus).toHaveBeenCalledTimes(1);
    expect(writeStatus.mock.calls[0][0].retryCount).toBeUndefined();
    expect(readRedTeamStatus({ ...key, env })).toMatchObject({ status: 'queued', retryCount: 1 });
    if (action === 'rollback') job.clearRedTeamQueued(key);
    else recordRedTeamStatus({ ...key, loopPayload, status: 'finished', refundRetry: true }, { env });
    expect(existsSync(markPath(env))).toBe(true);
    expect(spendRedTeamRetry({ ...key, env })).toBe(false);
    expect(readRedTeamStatus({ ...key, env }).retryCount).toBe(1);
  }));

  it.each([undefined, false, 1, 'true'])('a queued count without proven ownership (%s) cannot refund a marker', retryOwned => withStatus(env => {
    admit(env);
    writeStatus(env, { ...readRedTeamStatus({ ...key, env }), retryOwned });
    recordRedTeamStatus({ ...key, loopPayload: { findings: { read: { netBasis: { rev: REV } } } },
      status: 'finished', refundRetry: true }, { env });
    expect(existsSync(markPath(env))).toBe(true);
    expect(spendRedTeamRetry({ ...key, env })).toBe(false);
  }));

  it.each([1, 2, '1', null])('is refused for a status that says it was spent (%s), and no marker is made', spent => withStatus(env => {
    writeStatus(env, { retryCount: spent });
    expect(spendRedTeamRetry({ ...key, env })).toBe(false);
    expect(existsSync(markPath(env))).toBe(false);
  }));

  it('is refused for a marker that has no status', () => withStatus(env => {
    writeFileSync(markPath(env), '');
    rmSync(statusFile(env));
    expect(spendRedTeamRetry({ ...key, env })).toBe(false);
  }));

  // The call ran and its row was never written; then its process ended. Nothing stored tells this from a process
  // that ended before the call, so the marker is never freed.
  const takenByAGoneProcess = env => {
    mkdirSync(join(env.CONVEYOR_STATE_ROOT, '.conveyor'), { recursive: true });
    writeFileSync(join(env.CONVEYOR_STATE_ROOT, '.conveyor', 'run-scorecards.json'), JSON.stringify({ version: 1, records: [stuckRow] }));
    expect(spendRedTeamRetry({ ...key, env, pid: GONE, readPidStart: () => 'Mon Jan  1 00:00:00 2001' })).toBe(true);
  };

  it('stays taken after its process is gone, for a review and for the status writer', () => withStatus(env => {
    takenByAGoneProcess(env);
    expect(spendRedTeamRetry({ ...key, env })).toBe(false);
    expect(() => admit(env)).toThrow('retry already admitted');
  }));

  it('stays taken when recovery plans a retry for the dead writer', () => withStatus(env => {
    takenByAGoneProcess(env);
    const read = { netBasis: { rev: REV }, netChangedFiles: ['.github/workflows/ci.yml'], netRenameSources: [] };
    const writer = { ...key, status: 'running', result: null, pid: GONE, host: hostname(), pidNamespace: pidNamespace(),
      loopPayload: { findings: { read } } };
    writeStatus(env, writer);
    const plan = planRedTeamRecovery({ ...key, statusAt: Date.now(), rawWriter: { parsed: writer, sha256: 'a'.repeat(64) },
      seats: [stuckRow], headRows: [stuckRow], newest: { verdict: { verdict: 'accept' }, findings: { read } },
      evidenceSha256: 'b'.repeat(64), markers: { redispatch: null, retry: true } },
    { now: Date.now(), probe: { host: hostname(), namespace: pidNamespace(), isAlive: () => false }, deadlineMs: 60_000, env,
      setting: { value: 'recover', retryCooldownMin: 0 } });
    expect(plan).toMatchObject({ mode: 'fresh', retry: true });
    expect(() => admit(env)).toThrow('retry already admitted');
  }));

  it('is asked for by an early pass too', async () => {
    const asked = vi.fn(async () => ({ report: { lastMessage: JSON.stringify({ lenses: { 'red-team': { verdict: 'accept', findings: [] } } }) } }));
    const spend = vi.fn(() => false);
    const read = { repo: REPO, title: 't', body: '', diffText: 'diff --git a/x b/x\n+x\n', netChangedFiles: ['.github/workflows/ci.yml'],
      netRenameSources: [], netBasis: { rev: REV } };
    await speculateRedTeam({ pr: PR, repo: REPO, lanePath: '/lane', env: {}, read, resume: false }, {
      env: {}, now: () => Date.parse('2026-12-30T12:00:00Z'), log: () => {}, readRecords: () => [stuckRow], listComments: () => [],
      cliAvailable: () => true, reserveCalls: () => ({ callIds: ['c2'], used: 0 }), releaseCalls: () => {}, runSeat: asked,
      spendRedTeamRetry: spend });
    expect(spend).toHaveBeenCalledWith(key);
    expect(asked).not.toHaveBeenCalled();
  });

  const unfinished = { ...row({}), repo: REPO, pr: PR, rev: REV, findings: [], findingsCount: 1, recheckStatus: 'not-needed' };
  const review = async spend => {
    const asked = vi.fn(async () => ({ report: { lastMessage: JSON.stringify({ lenses: { 'red-team': { verdict: 'accept', findings: [] } } }) } }));
    const released = vi.fn();
    const read = { repo: REPO, title: 't', body: '', diffText: 'diff --git a/x b/x\n+x\n', netChangedFiles: ['.github/workflows/ci.yml'],
      netRenameSources: [], netBasis: { rev: REV } };
    const out = await runRedTeam({ pr: PR, repo: REPO, lanePath: '/lane', env: {}, loopPayload: { verdict: { verdict: 'accept' }, findings: { read } } }, {
      env: {}, now: () => Date.parse('2026-12-30T12:00:00Z'), log: () => {}, readRecords: () => [unfinished], append: () => {},
      listComments: () => [], postComment: () => {}, cliAvailable: () => true, reserveCalls: () => ({ callIds: ['c2'], used: 0 }),
      releaseCalls: released, makeScratch: () => '/nowhere/scratch', writeFile: () => {}, removeScratch: () => {}, readHeadMessage: () => '',
      writeRawAnswer: () => '/nowhere/raw', runSeat: asked, logTrial: () => true, ...(spend ? { spendRedTeamRetry: spend } : {}) });
    return { out, asked, released };
  };

  it('admits no retry with an unfinished row and no status file', () => withStatus(async env => {
    rmSync(statusFile(env));
    const spend = vi.fn(input => spendRedTeamRetry({ ...input, env }));
    const first = await review(spend);
    const second = await review(spend);
    expect(spend).toHaveBeenCalledTimes(2);
    expect(first.asked).not.toHaveBeenCalled();
    expect(second.asked).not.toHaveBeenCalled();
    expect(existsSync(markPath(env))).toBe(false);
  }));

  it('a normal review asks for it before its call, and calls when it gets it', async () => {
    const spend = vi.fn(() => true);
    const { out, asked } = await review(spend);
    expect(spend).toHaveBeenCalledWith(key);
    expect(asked).toHaveBeenCalledTimes(1);
    expect(out.status).toBe('ran');
  });

  it.each([
    ['it is taken', () => false],
    ['the answer is undefined', () => undefined],
    ['the answer is not a boolean', () => 'yes'],
    ['asking throws', () => { throw Error('unreadable'); }],
    ['there is nothing to ask', null],
  ])('a normal review makes no call when %s', async (_name, spend) => {
    const { out, asked, released } = await review(spend);
    expect(asked).not.toHaveBeenCalled();
    expect(released).toHaveBeenCalledTimes(1);
    expect(out.status).toBe('error');
  });

  it("makes no call against a taken marker through the io's own take", () => withStatus(async env => {
    const own = createRedTeamIo({ env }).spendRedTeamRetry;
    expect(own(key)).toBe(true);
    const { asked } = await review(own);
    expect(asked).not.toHaveBeenCalled();
  }));
});

describe('an older finished row beside a newer clean one', () => {
  const empty = over => ({ ...row({}), findings: [], findingsCount: 0, recheckStatus: 'not-needed', ...over });
  const clean = empty({});

  it.each([
    ['needs-human with nothing listed', { foldedVerdict: 'needs-human' }],
    ['needs-human with no count', { foldedVerdict: 'needs-human', confirmedMissCount: undefined }],
    ['an unknown verdict', { foldedVerdict: 'maybe' }],
  ])('%s stops it', (_name, over) => {
    const older = empty(over);
    expect(finishedWholeRedTeamSeat(older)).toBe(true);
    expect(breakOnAnotherRow([older, clean], clean)).toBe(true);
  });

  it.each([
    ['a clean one', {}],
    ['one with no count and no verdict', { confirmedMissCount: undefined, foldedVerdict: undefined }],
    ['an unfinished one', { recheckStatus: 'error' }],
  ])('%s does not', (_name, over) => {
    expect(breakOnAnotherRow([empty(over), clean], clean)).toBe(false);
  });
});
