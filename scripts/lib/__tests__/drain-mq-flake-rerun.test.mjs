import { describe, expect, it, vi } from 'vitest';
import { inspectMqReruns, requestMqReruns } from '../drain-mq-flake-rerun.mjs';
import * as deadlineReruns from '../drain-mq-flake-rerun.mjs';

const repo = 'fixture/drain', commit = 'a'.repeat(40);
const check = (id, conclusion = 'failure', start = '2026-11-01T12:00:00Z', end = '2026-11-01T12:01:00Z') => ({
  id: id + 1000, name: 'unit', head_sha: commit, status: 'completed', conclusion,
  started_at: start, completed_at: end,
  details_url: `https://github.com/${repo}/actions/runs/201/job/${id}`,
});
const inspect = checks => inspectMqReruns({ checks, repo, commit, removedAt: Date.parse('2026-11-01T12:02:00Z') });
const later = (id, conclusion) => check(id, conclusion, '2026-11-01T12:03:00Z', '2026-11-01T12:04:00Z');

describe('MQ-RERUN-3 lost rerun deadline', () => {
  const minute = 60_000, requested = Date.parse('2026-11-01T12:03:00Z'), runId = 47462793123;
  const cancelledReason = 'rerun cancelled; failure evidence goes to the recovery route';
  const pendingReason = 'rerun pending or incomplete; operator must inspect failed jobs before retrying';
  const original = (extra = {}) => ({ ...check(21), app: { slug: 'github-actions', id: 15368 },
    details_url: `https://github.com/${repo}/actions/runs/${runId}/job/21`, ...extra });
  const successor = (extra = {}) => ({ ...original(), ...later(41, 'cancelled'),
    details_url: `https://github.com/${repo}/actions/runs/${runId}/job/41`, ...extra });
  const record = (extra = {}) => ({ id: runId, repository: { full_name: repo }, event: 'merge_group',
    head_sha: commit, run_attempt: 2, created_at: '2026-11-01T11:00:00Z',
    run_started_at: new Date(requested).toISOString(), ...extra });
  const run = (checks = [original(), successor()], extra = {}) => inspectMqReruns({ checks, repo, commit,
    removedAt: Date.parse('2026-11-01T12:02:00Z'), now: requested + 61 * minute, rerunRuns: [record()], ...extra });
  const lost = result => {
    expect(result.lost).toBe(true);
    expect(result.reason).toBeNull();
    expect(result.candidates).toEqual([]);
    expect(result.candidateJobs).toEqual([]);
    expect(result.confirmed).toBe(false);
  };

  it.each(['cancelled', 'timed_out', 'queued', 'in_progress'])(
    'F1: lost %s evidence retains the reason that would otherwise hold it', kind => {
      const checks = [original(), successor(['queued', 'in_progress'].includes(kind)
        ? { status: kind, conclusion: null, started_at: null, completed_at: null }
        : { conclusion: kind })];
      const result = run(checks);
      lost(result);
      expect(result.heldReason).toBe(kind === 'cancelled' ? cancelledReason : pendingReason);
      expect(result.heldReason).toBe(run(checks, { now: requested + minute }).reason);
    });

  it.each(['queued', 'in_progress'])(
    'N17: a young null-start %s successor explicitly keeps the pending hold', status => {
      const checks = [original(), successor({ status, conclusion: null, started_at: null, completed_at: null })];
      const young = run(checks, { now: requested + minute });
      expect(young.pendingNullStart).toBe(true);
      expect(young.reason).toBe(pendingReason);
      expect(young.lost).not.toBe(true);
      const expired = run(checks);
      lost(expired);
      expect(expired).not.toHaveProperty('pendingNullStart');
    });

  it.each([
    ['N18', '2026-11-01T12:01:30Z', '2026-11-01T12:02:30Z', false],
    ['N18b', '2026-11-01T12:02:30Z', '2026-11-01T12:04:00Z', false],
    ['N18c', '2026-11-01T12:03:30Z', '2026-11-01T12:04:00Z', true],
  ])('%s: only a successor started and completed after the rerun request can be lost',
    (_name, started_at, completed_at, isLost) => {
      const result = run([original(), successor({ started_at, completed_at })]);
      if (isLost) lost(result);
      else {
        expect(result.lost).not.toBe(true);
        expect(result.reason).toBe(cancelledReason);
      }
    });

  it('N1/N11: cancelled at 60 min is lost; 1 ms below the deadline keeps RC', () => {
    expect(deadlineReruns.MQ_RERUN_DEADLINE_MS).toBe(3_600_000);
    lost(run());
    lost(run(undefined, { now: requested + 60 * minute }));
    const young = run(undefined, { now: requested + 60 * minute - 1 });
    expect(young.lost).not.toBe(true);
    expect(young.reason).toBe(cancelledReason);
  });

  it('N2/N2b: young cancelled and started in-progress reruns keep their exact reasons', () => {
    expect(run(undefined, { now: requested + 59 * minute }).reason).toBe(cancelledReason);
    expect(run([original(), successor({ status: 'in_progress', conclusion: null, completed_at: null })],
      { now: requested + 59 * minute }).reason).toBe(pendingReason);
  });

  it.each(['cancelled', 'queued', 'in_progress'])('N3/N6c/N9: unclocked %s histories deep-equal the legacy result', kind => {
    const checks = [original(), successor(kind === 'cancelled' ? {} :
      { status: kind, conclusion: null, started_at: null, completed_at: null })];
    const baseline = inspect(checks);
    for (const now of [undefined, NaN, Infinity, null]) {
      expect(run(checks, { now, rerunRuns: undefined })).toEqual(baseline);
      expect(run(checks, { now })).toEqual(baseline);
    }
    expect(run(checks, { rerunRuns: undefined })).toEqual(baseline);
  });

  it.each(['timed_out', 'skipped', 'neutral', 'stale', 'action_required'])(
    'N5: %s is lost only past the deadline with a valid completion', conclusion => {
      const checks = [original(), successor({ conclusion })];
      lost(run(checks));
      expect(run(checks, { now: requested + 59 * minute }).reason).toBe(pendingReason);
      for (const completed_at of [undefined, null, 'bad'])
        expect(run([original(), successor({ conclusion, completed_at })]).lost).not.toBe(true);
    });

  it.each(['queued', 'in_progress'])('N6: null-start %s reruns are pending when young and lost at the deadline', status => {
    const checks = [original(), successor({ status, conclusion: null, started_at: null, completed_at: null })];
    lost(run(checks));
    const young = run(checks, { now: requested + 30 * minute });
    expect(young.reason).toBe(pendingReason);
    expect(young.candidates).toEqual([]);
    expect(young.checks).toEqual([checks[0]]);
    expect(young.lost).not.toBe(true);
    expect(run([checks[0], { ...checks[1], id: checks[0].id - 1 }]).lost).not.toBe(true);
  });

  it.each([{ slug: 'other', id: 15368 }, { slug: 'github-actions', id: 1 }, undefined])(
    'N7: wrong Actions identity cannot establish lost evidence: %j', app => {
      expect(run([original(), successor({ app })]).lost).not.toBe(true);
      expect(run([original({ app }), successor()]).lost).not.toBe(true);
    });

  it('N8/N15: every unconfirmed group must have exactly one lost successor; failure always wins', () => {
    const second = [original({ name: 'second' }), successor({ name: 'second', conclusion: 'success' })];
    lost(run([original(), successor(), ...second]));
    const young = record({ id: 800, run_started_at: new Date(requested + 40 * minute).toISOString() });
    const another = [original({ name: 'second', details_url: `https://github.com/${repo}/actions/runs/800/job/22` }),
      successor({ name: 'second', status: 'in_progress', conclusion: null, completed_at: null,
        details_url: `https://github.com/${repo}/actions/runs/800/job/42` })];
    expect(run([original(), successor(), ...another], { rerunRuns: [record(), young] }).lost).not.toBe(true);
    expect(run([original(), successor(), successor({ id: 1061,
      details_url: `https://github.com/${repo}/actions/runs/${runId}/job/61` })]).lost).not.toBe(true);
    for (const checks of [[original(), successor({ conclusion: 'failure' })],
      [original(), successor(), second[0], { ...second[1], conclusion: 'failure' }]]) {
      const result = run(checks, { now: requested + 5 * 60 * minute });
      expect(result.reason).toMatch(/^rerun failed;/);
      expect(result.lost).not.toBe(true);
    }
  });

  it('N10/N14: cancelled head-only reviews and successful histories give no lost evidence', () => {
    const reviews = Array.from({ length: 6 }, (_, i) => successor({ id: 2000 + i, name: 'review-gate', head_sha: 'f'.repeat(40) }));
    expect(run(reviews).lost).not.toBe(true);
    lost(run([...reviews, original(), successor()]));
    for (const checks of [[successor({ conclusion: 'success' })], [original(), successor({ conclusion: 'success' })]])
      expect(run(checks)).toEqual(inspect(checks));
  });

  it.each([
    ['no record', null], ['missing request time', { run_started_at: undefined }],
    ['null request time', { run_started_at: null }], ['bad request time', { run_started_at: 'bad' }],
    ['future request', { run_started_at: '2027-01-01T00:00:00Z' }],
    ['request at original completion', { run_started_at: '2026-11-01T12:01:00Z' }],
    ['request before original completion', { run_started_at: '2026-11-01T12:00:00Z' }],
    ['wrong run', { id: runId + 1 }], ['wrong repository', { repository: { full_name: 'other/repo' } }],
    ['wrong commit', { head_sha: 'b'.repeat(40) }], ['wrong event', { event: 'push' }],
    ['attempt 1', { run_attempt: 1 }], ['attempt 3', { run_attempt: 3 }],
  ])('N12/N13: %s cannot start the lost clock', (_name, extra) => {
    const result = run(undefined, { rerunRuns: extra ? [record(extra)] : [] });
    expect(result.lost).not.toBe(true);
    expect(result.reason).toBe(cancelledReason);
  });

  it('ambiguous duplicate records and a successor from another commit never establish lost evidence', () => {
    expect(run(undefined, { rerunRuns: [record(), record()] }).lost).not.toBe(true);
    expect(run([original(), successor({ head_sha: 'b'.repeat(40) })]).lost).not.toBe(true);
    expect(run(undefined, { maxFailures: 3 }).lost).not.toBe(true);
  });

  const discover = checks => deadlineReruns.mqRerunRunIds(checks);
  it.each([
    { status: 'queued', conclusion: null, started_at: null, completed_at: null },
    { conclusion: 'cancelled' }, { conclusion: 'timed_out' },
  ])('N16: discovers unsettled run IDs without any timestamps: %j', extra => {
    const checks = [original(), successor(extra)];
    expect(discover(checks)).toEqual([runId]);
    expect(discover(checks.map(c => ({ ...c, started_at: undefined, completed_at: undefined })))).toEqual([runId]);
    expect(discover(checks.map(c => ({ ...c, started_at: 'bad', completed_at: '2020-01-01' })).reverse())).toEqual([runId]);
  });

  it.each([
    { conclusion: 'failure' }, { conclusion: 'success' }, { app: { slug: 'other', id: 15368 } },
    { app: { slug: 'github-actions', id: 1 } }, { id: 1 }, { details_url: 'bad' },
    { details_url: `https://evil.example/${repo}/actions/runs/${runId}/job/41` },
    { details_url: `https://github.com/other/repo/actions/runs/${runId}/job/41` },
  ])('N16: refuses an ineligible successor: %j', extra => {
    expect(discover([original(), successor(extra)])).toEqual([]);
  });

  it('N16: distinct discovery is ordered by original check ID, caps at two, and never hides a failure', () => {
    const group = (id, n) => [original({ id, name: `unit-${n}`, details_url: `https://github.com/${repo}/actions/runs/${n}/job/21` }),
      successor({ id: id + 100, name: `unit-${n}`, details_url: `https://github.com/${repo}/actions/runs/${n}/job/41` })];
    const first = group(10, 900), second = group(20, 800);
    expect(discover([...second, ...first].reverse())).toEqual([900, 800]);
    expect(discover([...first, ...group(30, 900).map(c => ({ ...c, name: 'second job on the same run' }))])).toEqual([900]);
    expect(discover([...first, ...second, ...group(30, 700)])).toEqual([]);
    expect(discover([original()])).toEqual([]);
    expect(discover([original(), successor(), successor({ id: 1061, conclusion: 'failure',
      details_url: `https://github.com/${repo}/actions/runs/${runId}/job/61` })])).toEqual([]);
  });
});

describe('one-shot MQ rerun requests', () => {
  it('confirms a later completed successful rerun on the same commit without another POST', () => {
    const attempts = inspect([later(41, 'success'), check(21)]);
    expect(attempts.confirmed).toBe(true);
    expect(attempts.candidates).toEqual([]);
    expect(attempts.reason).toBeNull();
    const exec = vi.fn();
    requestMqReruns({ attempts, repo, exec, eligible: true });
    expect(exec).not.toHaveBeenCalled();
  });

  it.each([
    ['wrong-commit successor', { head_sha: 'b'.repeat(40) }],
    ['missing-commit successor', { head_sha: undefined }],
    ['in-progress successful successor', { status: 'in_progress' }],
    ['queued successful successor', { status: 'queued' }],
    ['missing-status successor', { status: undefined }],
    ['missing-completion successor', { completed_at: undefined }],
    ['invalid-completion successor', { completed_at: 'not-a-date' }],
    ['null-completion successor', { completed_at: null }],
    ['missing-start successor', { started_at: undefined }],
    ['invalid-start successor', { started_at: 'not-a-date' }],
    ['successor completing before its start', { completed_at: '2026-11-01T12:02:30Z' }],
    ['successor starting before original completion', { started_at: '2026-11-01T12:00:30Z' }],
    ['successor starting at original completion', { started_at: '2026-11-01T12:01:00Z' }],
    ['failed successor', { conclusion: 'failure' }],
    ['neutral successor', { conclusion: 'neutral' }],
    ['skipped successor', { conclusion: 'skipped' }],
    ['cancelled successor', { conclusion: 'cancelled' }],
    ['timed-out successor', { conclusion: 'timed_out' }],
    ['missing-conclusion successor', { conclusion: undefined }],
    ['null-conclusion successor', { conclusion: null }],
    ['wrong-name successor', { name: 'different-unit' }],
    ['wrong-workflow-run successor', { details_url: `https://github.com/${repo}/actions/runs/202/job/41` }],
    ['same-Actions-job successor', { details_url: `https://github.com/${repo}/actions/runs/201/job/21` }],
  ])('rejects %s as rerun confirmation', (_name, overrides) => {
    expect(inspect([check(21), { ...later(41, 'success'), ...overrides }]).confirmed).toBe(false);
  });

  it('rejects ambiguous history with two successful successors', () => {
    expect(inspect([check(21), later(41, 'success'), later(61, 'success')]).confirmed).toBe(false);
  });

  it.each([
    ['mismatched original head_sha', { head_sha: 'b'.repeat(40) }],
    ['missing original head_sha', { head_sha: undefined }],
    ['in-progress original check', { status: 'in_progress' }],
    ['queued original check', { status: 'queued' }],
    ['missing original status', { status: undefined }],
    ['missing original start timestamp', { started_at: undefined }],
    ['null original start timestamp', { started_at: null }],
    ['numeric original start timestamp', { started_at: 1793534400000 }],
    ['invalid original start timestamp', { started_at: 'not-a-date' }],
    ['missing original completion timestamp', { completed_at: undefined }],
    ['null original completion timestamp', { completed_at: null }],
    ['numeric original completion timestamp', { completed_at: 1793534460000 }],
    ['invalid original completion timestamp', { completed_at: 'not-a-date' }],
    ['original completion before its start', { completed_at: '2026-11-01T11:59:00Z' }],
    ['original completion at removal time', { completed_at: '2026-11-01T12:02:00Z' }],
    ['original completion after removal time', { completed_at: '2026-11-01T12:03:00Z' }],
  ])('rejects %s without authorizing or POSTing a rerun', (_name, overrides) => {
    const attempts = inspect([{ ...check(21), ...overrides }]);
    expect(attempts.confirmed).toBe(false);
    expect(attempts.candidates).toEqual([]);
    const exec = vi.fn();
    requestMqReruns({ attempts, repo, exec, eligible: true });
    expect(exec).not.toHaveBeenCalled();
  });

  it('does not POST again while repeated sightings still contain only the original failed job', () => {
    const exec = vi.fn(), scope = () => {};
    for (let sighting = 0; sighting < 3; sighting++)
      requestMqReruns({ attempts: inspect([check(21)]), repo, exec, scope, eligible: true });
    expect(exec).toHaveBeenCalledTimes(1);
    expect(exec.mock.calls[0][1]).toEqual(['api', '-X', 'POST', `repos/${repo}/actions/runs/201/rerun-failed-jobs`]);
  });

  it('does not repeat an ambiguous POST failure through a replacement live reader', () => {
    const scope = () => {}, first = vi.fn(() => { throw new Error('connection lost'); }), second = vi.fn();
    const attempts = inspect([check(21)]);
    expect(requestMqReruns({ attempts, repo, exec: first, scope, eligible: true }).reason).toMatch(/operator must inspect/);
    requestMqReruns({ attempts, repo, exec: second, scope, eligible: true });
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
  });

  it('a failed second attempt remains failure evidence even after a third attempt succeeds', () => {
    const attempts = inspect([check(21), later(41, 'failure'), later(61, 'success')]);
    expect(attempts.confirmed).toBe(false);
    expect(attempts.candidates).toEqual([]);
    expect(attempts.reason).toMatch(/rerun failed.*operator must inspect/);
    const exec = vi.fn();
    requestMqReruns({ attempts, repo, exec, eligible: true });
    expect(exec).not.toHaveBeenCalled();
  });

  describe('maxFailures chain (up to 3 failed attempts of one job)', () => {
    const app = { slug: 'github-actions', id: 15368 };
    const at = (min) => `2026-11-01T12:${String(min).padStart(2, '0')}:00Z`;
    // Each attempt id N starts and ends strictly after the previous one; the original (id 21) ends at 12:01.
    const att = (id, conclusion, n) => ({ ...check(id, conclusion, at(3 + 2 * n), at(4 + 2 * n)), app });
    const orig = () => ({ ...check(21), app });
    const run = (checks, maxFailures = 3, extra = {}) => inspectMqReruns({ checks, repo, commit,
      removedAt: Date.parse('2026-11-01T12:02:00Z'), maxFailures, ...extra });

    it('maxFailures 3: two failures then a success on the same run and check confirms', () => {
      const a = run([orig(), att(41, 'failure', 0), att(61, 'success', 1)]);
      expect(a.confirmed).toBe(true);
      expect(a.candidates).toEqual([]);
      expect(a.reason).toBeNull();
      expect(a.failures).toBe(2);
      expect(a.checks.map(c => c.id)).toEqual([1021]);
    });
    it('one failure then a success confirms', () => {
      expect(run([orig(), att(41, 'success', 0)]).confirmed).toBe(true);
    });
    it('a lone original failure makes the original the candidate; F,F makes the second the candidate', () => {
      expect(run([orig()]).candidates).toEqual([21]);
      const a = run([orig(), att(41, 'failure', 0)]);
      expect(a.candidates).toEqual([41]);
      expect(a.confirmed).toBe(false);
      expect(a.reason).toBeNull();
    });
    it('F,F,queued is pending with no candidate', () => {
      const queued = { ...att(61, 'failure', 1), status: 'queued', conclusion: null, completed_at: null };
      const a = run([orig(), att(41, 'failure', 0), queued]);
      expect(a.confirmed).toBe(false);
      expect(a.candidates).toEqual([]);
    });
    it('F,F,F holds at 3/3 and a later green never clears it', () => {
      const three = [orig(), att(41, 'failure', 0), att(61, 'failure', 1)];
      for (const checks of [three, [...three, att(81, 'success', 2)]]) {
        const a = run(checks);
        expect(a.confirmed).toBe(false);
        expect(a.candidates).toEqual([]);
        expect(a.reason).toBe('rerun failed 3/3; operator must inspect failed jobs and enqueue manually');
      }
    });
    it('F,S,F,S is unavailable', () => {
      const a = run([orig(), att(41, 'success', 0), att(61, 'failure', 1), att(81, 'success', 2)]);
      expect(a.confirmed).toBe(false);
      expect(a.candidates).toEqual([]);
    });
    it.each([
      ['unbindable same-name details_url', { details_url: 'https://github.com/other/repo/actions/runs/201/job/41' }],
      ['non-github host', { details_url: `https://example.com/${repo}/actions/runs/201/job/41` }],
      ['bogus url', { details_url: 'not a url' }],
      ['different run id', { details_url: `https://github.com/${repo}/actions/runs/202/job/41` }],
      ['duplicate job id', { details_url: `https://github.com/${repo}/actions/runs/201/job/21` }],
      ['other app slug', { app: { slug: 'evil', id: 15368 } }],
      ['other app id', { app: { slug: 'github-actions', id: 1 } }],
      ['missing app', { app: undefined }],
      ['missing start', { started_at: undefined }],
      ['equal start and previous completion', { started_at: at(1) }],
    ])('refuses a chain with a %s member', (_name, overrides) => {
      const a = run([orig(), { ...att(41, 'success', 0), ...overrides }]);
      expect(a.confirmed).toBe(false);
      expect(a.candidates).toEqual([]);
    });
    it('refuses when a descending job id has ascending times (id order disagrees with time order)', () => {
      // id 11 is a success starting after the failure (id 21) completed: id order says success first.
      const a = run([orig(), { ...att(11, 'success', 0) }]);
      expect(a.confirmed).toBe(false);
      expect(a.candidates).toEqual([]);
    });
    it.each([0, 4, '3', NaN, 1.5, null])('maxFailures %s is unavailable', value => {
      const a = run([orig(), att(41, 'success', 0)], value);
      expect(a.confirmed).toBe(false);
      expect(a.candidates).toEqual([]);
    });
    it('maxFailures 1 keeps the historical reason for F,F,S', () => {
      const a = inspect([check(21), later(41, 'failure'), later(61, 'success')]);
      expect(a.reason).toBe('rerun failed; operator must inspect failed jobs and enqueue manually');
    });
    it('F,F at 3 requests the run for the second candidate, once across repeated sightings', () => {
      const exec = vi.fn(), scope = () => {};
      for (let i = 0; i < 3; i++)
        requestMqReruns({ attempts: run([orig(), att(41, 'failure', 0)]), repo, exec, scope, eligible: true });
      expect(exec).toHaveBeenCalledTimes(1);
      expect(exec.mock.calls[0][1]).toEqual(['api', '-X', 'POST', `repos/${repo}/actions/runs/201/rerun-failed-jobs`]);
      const dry = vi.fn();
      requestMqReruns({ attempts: run([orig(), att(41, 'failure', 0)]), repo, exec: dry, scope: () => {}, eligible: true, dryRun: true });
      expect(dry).not.toHaveBeenCalled();
    });
  });

  it('rejects oversized candidate lists before any POST and names operator inspection', () => {
    const exec = vi.fn();
    const result = requestMqReruns({ attempts: { confirmed: false, candidates: Array.from({ length: 11 }, (_, i) => i + 1) },
      repo, exec, eligible: true });
    expect(result.reason).toMatch(/10-job limit.*operator must inspect/);
    expect(exec).not.toHaveBeenCalled();
  });
});

const actionsCheck = (id, overrides = {}) => ({ ...check(id), app: { slug: 'github-actions', id: 15368 }, ...overrides });
const runUrl = (run, id) => `https://github.com/${repo}/actions/runs/${run}/job/${id}`;
const requested = 'rerun requested; wait for successful rerun evidence before enqueueing';
const refused = 'rerun request refused or unreadable; operator must inspect Actions before retrying';
const budgetExhausted = 'rerun evidence budget exhausted; operator must inspect failed jobs and enqueue manually';
const missingRun = 'rerun run evidence missing; operator must inspect failed jobs and enqueue manually';
const failedReason = 'rerun failed; operator must inspect failed jobs and enqueue manually';
const chainRefusal = 'rerun chain evidence invalid or ambiguous; operator must inspect failed jobs and enqueue manually';
const post = run => ['api', '-X', 'POST', `repos/${repo}/actions/runs/${run}/rerun-failed-jobs`];
const mapped = candidateJobs => ({ confirmed: false, candidates: candidateJobs.map(job => job.id), candidateJobs });

describe('MQ-RERUN-1: per-job claims with one request per unclaimed run', () => {
  it('refused run R {a,b}: a later {a} sighting makes no POST or budget spend', () => {
    const scope = {}, exec = vi.fn(() => { throw new Error('422 refused'); });
    const jobs = [{ id: 1, run: '201' }, { id: 2, run: '201' }];
    expect(requestMqReruns({ attempts: mapped(jobs), repo, exec, scope, eligible: true }).reason).toBe(refused);
    expect(exec.mock.calls.map(call => call[1])).toEqual([post('201')]);
    const replacement = vi.fn(() => ''), spend = vi.fn();
    expect(requestMqReruns({ attempts: mapped([jobs[0]]), repo, exec: replacement, scope, spend, eligible: true }).reason).toBe(requested);
    expect(replacement).not.toHaveBeenCalled();
    expect(spend).not.toHaveBeenCalled();
  });

  it('requested run R {a,b}: a later {a,c} sighting makes no POST or budget spend and leaves c unclaimed', () => {
    const scope = {}, exec = vi.fn(() => ''), spend = vi.fn();
    const a = { id: 1, run: '201' }, b = { id: 2, run: '201' }, c = { id: 3, run: '201' };
    expect(requestMqReruns({ attempts: mapped([a, b]), repo, exec, scope, spend, eligible: true }).reason).toBe(requested);
    expect(exec.mock.calls.map(call => call[1])).toEqual([post('201')]);
    exec.mockClear(); spend.mockClear();
    expect(requestMqReruns({ attempts: mapped([a, c]), repo, exec, scope, spend, eligible: true }).reason).toBe(requested);
    expect(exec).not.toHaveBeenCalled();
    expect(spend).not.toHaveBeenCalled();
    requestMqReruns({ attempts: mapped([c]), repo, exec, scope, spend, eligible: true });
    expect(exec.mock.calls.map(call => call[1])).toEqual([post('201')]);
    expect(spend).toHaveBeenCalledTimes(1);
  });

  it('claims every job by repository and id even when its next mapping names another run', () => {
    const scope = {}, exec = vi.fn(() => ''), spend = vi.fn();
    requestMqReruns({ attempts: mapped([{ id: 1, run: '201' }, { id: 2, run: '201' }]), repo, exec, scope, eligible: true });
    exec.mockClear();
    requestMqReruns({ attempts: mapped([{ id: 2, run: '202' }]), repo, exec, scope, spend, eligible: true });
    expect(exec).not.toHaveBeenCalled();
    expect(spend).not.toHaveBeenCalled();
    requestMqReruns({ attempts: mapped([{ id: 2, run: '202' }]), repo: 'fixture/other', exec, scope, spend, eligible: true });
    expect(exec.mock.calls.map(call => call[1])).toEqual([['api', '-X', 'POST', 'repos/fixture/other/actions/runs/202/rerun-failed-jobs']]);
    expect(spend).toHaveBeenCalledTimes(1);
  });

  it.each([9999, 9998])('claim ceiling counts jobs: %s spent plus two new jobs in one run', count => {
    const scope = {}, exec = vi.fn(() => ''), spend = vi.fn();
    const request = jobs => requestMqReruns({ attempts: mapped(jobs), repo, exec, scope, spend, eligible: true });
    for (let id = 1; id <= count; id++) request([{ id, run: '201' }]);
    exec.mockClear(); spend.mockClear();
    const jobs = [{ id: count + 1, run: '202' }, { id: count + 2, run: '202' }];
    expect(request(jobs).reason).toBe(count === 9999
      ? 'rerun claim limit reached; operator must inspect Actions and enqueue manually' : requested);
    expect(exec.mock.calls.map(call => call[1])).toEqual(count === 9999 ? [] : [post('202')]);
    expect(spend).toHaveBeenCalledTimes(count === 9999 ? 0 : 1);
    if (count === 9999) {
      expect(request([jobs[0]]).reason).toBe(requested);
      expect(exec.mock.calls.map(call => call[1])).toEqual([post('202')]);
      expect(spend).toHaveBeenCalledTimes(1);
    } else {
      exec.mockClear(); spend.mockClear();
      expect(request([jobs[1]]).reason).toBe(requested);
      expect(exec).not.toHaveBeenCalled();
      expect(spend).not.toHaveBeenCalled();
    }
  });

  it('reordered overlapping candidates skip only the claimed run, preserving ascending POST order', () => {
    const jobs = [{ id: 1, run: '100' }, { id: 2, run: '9' }, { id: 10, run: '100' }];
    for (const order of [jobs, [...jobs].reverse(), [jobs[1], jobs[0], jobs[2]]]) {
      const scope = {}, exec = vi.fn(() => ''), spend = vi.fn();
      requestMqReruns({ attempts: mapped(order), repo, exec, scope, eligible: true });
      expect(exec.mock.calls.map(call => call[1])).toEqual([post('9'), post('100')]);
      exec.mockClear();
      const overlap = [{ id: 1, run: '100' }, { id: 11, run: '100' }, { id: 3, run: '8' }, { id: 4, run: '200' }];
      requestMqReruns({ attempts: mapped(overlap), repo, exec, scope, spend, eligible: true });
      expect(exec.mock.calls.map(call => call[1])).toEqual([post('8'), post('200')]);
      expect(spend).toHaveBeenCalledTimes(2);
    }
  });

  it('aggregator-first failure: two failed checks in one run, aggregator id highest, send ONE rerun-failed-jobs POST and no per-job POST', () => {
    const attempts = inspect([actionsCheck(99, { name: 'daemon-soak' }), actionsCheck(21, { name: 'soak-shard (5)' })]);
    expect(attempts.candidateJobs).toEqual([{ id: 99, run: '201' }, { id: 21, run: '201' }]);
    const exec = vi.fn(() => '');
    expect(requestMqReruns({ attempts, repo, exec, eligible: true }).reason).toBe(requested);
    expect(exec.mock.calls.map(call => call[1])).toEqual([post('201')]);
  });

  it('one call per run: three candidates in run A and one in run B, ascending run id with bounded options', () => {
    const exec = vi.fn(() => '');
    const attempts = mapped([{ id: 4, run: '100' }, { id: 3, run: '9' }, { id: 2, run: '9' }, { id: 1, run: '9' }]);
    expect(requestMqReruns({ attempts, repo, exec, eligible: true }).reason).toBe(requested);
    expect(exec.mock.calls).toEqual(['9', '100'].map(run => ['gh', post(run), {
      encoding: 'utf8', timeout: 60_000, maxBuffer: 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'], throttle: { maxAttempts: 1 },
    }]));
  });

  it.each([403, 404, 422])('refused POST for run A (%s) still sends run B and returns the mixed reason; both claims stay spent', status => {
    const attempts = mapped([{ id: 1, run: '9' }, { id: 2, run: '100' }]), scope = {};
    const exec = vi.fn((_command, args) => { if (args.at(-1) === post('9').at(-1)) throw new Error(String(status)); return ''; });
    expect(requestMqReruns({ attempts, repo, exec, scope, eligible: true }).reason)
      .toBe('rerun requested for some runs and refused for others; operator must inspect Actions before retrying');
    expect(exec.mock.calls.map(call => call[1])).toEqual([post('9'), post('100')]);
    const replacement = vi.fn(() => ''), spend = vi.fn();
    expect(requestMqReruns({ attempts, repo, exec: replacement, scope, spend, eligible: true }).reason).toBe(requested);
    expect(replacement).not.toHaveBeenCalled();
    expect(spend).not.toHaveBeenCalled();
  });

  it('all runs refused returns today\'s refused reason and keeps every claim', () => {
    const attempts = mapped([{ id: 1, run: '9' }, { id: 2, run: '100' }]), scope = {};
    const exec = vi.fn(() => { throw new Error('unreadable'); });
    expect(requestMqReruns({ attempts, repo, exec, scope, eligible: true }).reason).toBe(refused);
    expect(exec.mock.calls.map(call => call[1])).toEqual([post('9'), post('100')]);
    requestMqReruns({ attempts, repo, exec, scope, eligible: true });
    expect(exec).toHaveBeenCalledTimes(2);
  });

  it.each([1, 2])('spend() throwing before run %s stops requests, leaves that claim unspent and keeps earlier claims', failingSpend => {
    const attempts = mapped([{ id: 1, run: '9' }, { id: 2, run: '100' }, { id: 3, run: '200' }]), scope = {};
    const exec = vi.fn(() => '');
    let count = 0;
    const spend = vi.fn(() => { if (++count === failingSpend) throw new Error('budget exhausted'); });
    expect(requestMqReruns({ attempts, repo, exec, scope, spend, eligible: true }).reason).toBe(budgetExhausted);
    expect(exec.mock.calls.map(call => call[1])).toEqual(failingSpend === 1 ? [] : [post('9')]);
    expect(spend).toHaveBeenCalledTimes(failingSpend);
    const replacement = vi.fn(() => '');
    requestMqReruns({ attempts, repo, exec: replacement, scope, eligible: true });
    expect(replacement.mock.calls.map(call => call[1])).toEqual((failingSpend === 1 ? ['9', '100', '200'] : ['100', '200']).map(post));
  });

  it('a new tail candidate at maxFailures 3 earns another request in the same run, then suppresses the unchanged sighting', () => {
    const scope = {}, exec = vi.fn(() => '');
    const history = [actionsCheck(21)];
    const run = () => inspectMqReruns({ checks: history, repo, commit, maxFailures: 3, removedAt: Date.parse('2026-11-01T12:02:00Z') });
    requestMqReruns({ attempts: run(), repo, exec, scope, eligible: true });
    history.push(actionsCheck(41, later(41, 'failure')));
    expect(run().candidateJobs).toEqual([{ id: 41, run: '201' }]);
    requestMqReruns({ attempts: run(), repo, exec, scope, eligible: true });
    requestMqReruns({ attempts: run(), repo, exec, scope, eligible: true });
    expect(exec.mock.calls.map(call => call[1])).toEqual([post('201'), post('201')]);
  });

  it.each([
    ['extra id', [{ id: 1, run: '9' }, { id: 2, run: '100' }, { id: 3, run: '200' }]],
    ['missing id', [{ id: 1, run: '9' }]],
    ['duplicate id', [{ id: 1, run: '9' }, { id: 2, run: '100' }, { id: 2, run: '100' }]],
    ['one id with two runs', [{ id: 1, run: '9' }, { id: 2, run: '100' }, { id: 2, run: '200' }]],
    ...['0', '01', 'abc', '', 9, null, '9\n'].map(run => [`malformed run ${JSON.stringify(run)}`, [{ id: 1, run: '9' }, { id: 2, run }]]),
    ['candidate without a run', [{ id: 1, run: '9' }, { id: 2 }]],
    ['missing array', undefined], ['null array', null], ['non-array', {}], ['null mapping', [{ id: 1, run: '9' }, null]],
  ])('refuses %s before spending budget or any claim', (_name, candidateJobs) => {
    const valid = mapped([{ id: 1, run: '9' }, { id: 2, run: '100' }]), scope = {}, exec = vi.fn(() => ''), spend = vi.fn();
    expect(requestMqReruns({ attempts: { ...valid, candidateJobs }, repo, exec, scope, spend, eligible: true }).reason).toBe(missingRun);
    expect(exec).not.toHaveBeenCalled();
    expect(spend).not.toHaveBeenCalled();
    requestMqReruns({ attempts: valid, repo, exec, scope, spend, eligible: true });
    expect(exec.mock.calls.map(call => call[1])).toEqual([post('9'), post('100')]);
    expect(spend).toHaveBeenCalledTimes(2);
  });

  it('reordered candidates give the same claims and ascending POST order for ascending, descending and shuffled sets', () => {
    const jobs = [{ id: 1, run: '100' }, { id: 2, run: '9' }, { id: 10, run: '100' }];
    const orders = [jobs, [...jobs].reverse(), [jobs[1], jobs[0], jobs[2]]];
    for (const first of orders) {
      const exec = vi.fn(() => ''), scope = {};
      for (const order of [first, ...orders])
        requestMqReruns({ attempts: mapped(order), repo, exec, scope, eligible: true });
      expect(exec.mock.calls.map(call => call[1])).toEqual([post('9'), post('100')]);
    }
  });

  it('allows exactly 10000 claim keys, refuses an oversized batch before any POST, then refuses the 10001st key', () => {
    const exec = vi.fn(() => ''), scope = {};
    const request = jobs => requestMqReruns({ attempts: mapped(jobs), repo, exec, scope, eligible: true });
    for (let id = 1; id <= 9999; id++) request([{ id, run: '201' }]);
    exec.mockClear();
    const limit = 'rerun claim limit reached; operator must inspect Actions and enqueue manually';
    expect(request([{ id: 10000, run: '201' }, { id: 10001, run: '202' }]).reason).toBe(limit);
    expect(exec).not.toHaveBeenCalled();
    expect(request([{ id: 10000, run: '201' }]).reason).toBe(requested);
    expect(exec).toHaveBeenCalledTimes(1);
    exec.mockClear();
    expect(request([{ id: 10001, run: '202' }]).reason).toBe(limit);
    expect(exec).not.toHaveBeenCalled();
    expect(request([{ id: 10000, run: '201' }]).reason).toBe(requested);
    expect(exec).not.toHaveBeenCalled();
  });

  it.each([10, 11])('%s candidate jobs obey the ten-job bound before any POST', count => {
    const exec = vi.fn(() => ''), spend = vi.fn();
    const attempts = mapped(Array.from({ length: count }, (_, i) => ({ id: i + 1, run: '201' })));
    const result = requestMqReruns({ attempts, repo, exec, spend, eligible: true });
    expect(result.reason).toBe(count === 10 ? requested : 'failed jobs exceed 10-job limit; operator must inspect failed jobs and enqueue manually');
    expect(exec).toHaveBeenCalledTimes(count === 10 ? 1 : 0);
    expect(spend).toHaveBeenCalledTimes(count === 10 ? 1 : 0);
  });

  it('a failed shard beside a cancelled job requests the run once, also rerunning cancelled jobs', () => {
    const attempts = inspect([actionsCheck(21), actionsCheck(22, { name: 'other', conclusion: 'cancelled' })]);
    expect(attempts.candidateJobs).toEqual([{ id: 21, run: '201' }]);
    const exec = vi.fn(() => '');
    requestMqReruns({ attempts, repo, exec, eligible: true });
    expect(exec.mock.calls.map(call => call[1])).toEqual([post('201')]);
  });
});

describe('MQ-RERUN-2: preserve ambiguous failure identities', () => {
  const run = (checks, maxFailures = 1) => inspectMqReruns({ checks, repo, commit, maxFailures,
    removedAt: Date.parse('2026-11-01T12:02:00Z') });

  it.each([1, 2, 3])('parallel failures with identical timestamps cannot confirm a partial rerun, threshold %s', threshold => {
    const first = actionsCheck(21), parallel = actionsCheck(22), carried = actionsCheck(42);
    const success = actionsCheck(41, later(41, 'success'));
    const checks = [first, parallel, success, carried];
    const a = run(checks, threshold);
    expect(a.confirmed).toBe(false);
    expect(a.ignored).toEqual([]);
    expect(a.checks).toContain(parallel);
    expect(a.checks).toContain(carried);
    expect(a.candidates).toEqual([]);
    expect(a.reason).toMatch(/operator must inspect/);
    const exec = vi.fn();
    requestMqReruns({ attempts: a, repo, exec, eligible: true });
    expect(exec).not.toHaveBeenCalled();
  });

  it.each([1, 2, 3])('two same-name parallel jobs remain ambiguous without a carried record, threshold %s', threshold => {
    const first = actionsCheck(21), parallel = actionsCheck(22, {
      started_at: '2026-11-01T07:00:00-05:00', completed_at: '2026-11-01T07:01:00-05:00',
    });
    const success = actionsCheck(41, later(41, 'success'));
    for (const checks of [[first, parallel, success], [success, parallel, first], [parallel, first, success]]) {
      checks.forEach(Object.freeze);
      Object.freeze(checks);
      const a = run(checks, threshold);
      expect(a.ignored).toEqual([]);
      expect(a.checks).toContain(first);
      expect(a.checks).toContain(parallel);
      expect(a.confirmed).toBe(false);
      expect(a.candidates).toEqual([]);
      expect(a.reason).toMatch(/operator must inspect/);
    }
  });

  it.each(['ascending', 'descending', 'shuffled'])('three equal-timestamp failures: %s input preserves every job identity and holds', order => {
    const x = actionsCheck(21), y = actionsCheck(41), z = actionsCheck(61);
    const checks = order === 'ascending' ? [x, y, z] : order === 'descending' ? [z, y, x] : [y, x, z];
    checks.forEach(Object.freeze);
    Object.freeze(checks);
    const a = run(checks);
    expect(a.ignored).toEqual([]);
    expect(a.candidates).toEqual([]);
    expect(a.candidateJobs).toEqual([]);
    expect(a.checks).toEqual(checks);
    expect(a.reason).toBe(failedReason);
    expect(a.confirmed).toBe(false);
  });

  it('equal timestamp instants with different timezone spellings do not establish copies', () => {
    const checks = [actionsCheck(21), actionsCheck(41, {
      started_at: '2026-11-01T07:00:00-05:00', completed_at: '2026-11-01T07:01:00-05:00',
    })];
    const a = run(checks);
    expect(a.ignored).toEqual([]);
    expect(a.checks).toEqual(checks);
    expect(a.reason).toBe(failedReason);
  });

  const malformed = [
    ['wrong head', { head_sha: 'b'.repeat(40) }], ['missing head', { head_sha: undefined }],
    ['missing start', { started_at: undefined }], ['malformed start', { started_at: 'bad' }],
    ['malformed end', { completed_at: 'bad' }], ['missing end', { completed_at: undefined }],
    ['reversed timestamps', { started_at: '2026-11-01T12:01:30Z' }],
    ['incomplete status', { status: 'in_progress' }],
    ['bad Actions URL', { details_url: 'not-a-url' }],
    ['wrong repo', { details_url: 'https://github.com/other/repo/actions/runs/201/job/41' }],
    ['empty name', { name: '' }],
  ];
  for (const threshold of [1, 3]) for (const side of ['original', 'copy']) {
    it.each(malformed)(`does not exclude a %s on the ${side}, threshold ${threshold}: holds unavailable`, (_name, overrides) => {
      const original = actionsCheck(21), copy = actionsCheck(41);
      Object.assign(side === 'original' ? original : copy, overrides);
      const checks = [original, copy], a = run(checks, threshold);
      expect(a.ignored).toEqual([]);
      expect(a.checks).toEqual(checks);
      expect(a.candidates).toEqual([]);
      expect(a.confirmed).toBe(false);
      expect(a.reason).toBe(threshold === 1 ? undefined : chainRefusal);
      const exec = vi.fn();
      requestMqReruns({ attempts: a, repo, exec, eligible: true });
      expect(exec).not.toHaveBeenCalled();
    });
  }

  for (const side of ['original', 'copy']) it.each([
    ['bad slug', { slug: 'other', id: 15368 }], ['bad app id', { slug: 'github-actions', id: 1 }], ['missing app', undefined],
  ])(`does not exclude %s on the ${side}: default counts the failure, extended chain refuses`, (_name, app) => {
    const original = actionsCheck(21), copy = actionsCheck(41);
    (side === 'original' ? original : copy).app = app;
    for (const threshold of [1, 3]) {
      const a = run([original, copy], threshold);
      expect(a.ignored).toEqual([]);
      expect(a.checks).toEqual([original, copy]);
      expect(a.candidates).toEqual([]);
      expect(a.reason).toBe(threshold === 1 ? failedReason : chainRefusal);
    }
  });

  it.each(['original', 'copy'])('a non-failure %s is neither E nor a copy and stays in checks', side => {
    const original = actionsCheck(21), copy = actionsCheck(41);
    (side === 'original' ? original : copy).conclusion = 'success';
    const a = run([original, copy]);
    expect(a.ignored).toEqual([]);
    expect(a.checks).toEqual([original, copy]);
    expect(a.candidates).toEqual([side === 'original' ? 41 : 21]);
    expect(a.reason).toBeNull();
  });

  it.each([
    ['different name', { name: 'other' }, [21, 41], null],
    ['different run', { details_url: runUrl('202', 41) }, [21, 41], null],
    ['equal start but different end', { completed_at: '2026-11-01T12:01:30Z' }, [], failedReason],
    ['duplicate job id', { details_url: runUrl('201', 21) }, [], failedReason],
  ])('%s is not a copy and is counted normally', (_name, overrides, candidates, reason) => {
    const a = run([actionsCheck(21), actionsCheck(41, overrides)]);
    expect(a.ignored).toEqual([]);
    expect(a.candidates).toEqual(candidates);
    expect(a.reason).toBe(reason);
  });

  it('a duplicate job id makes the entire three-record bucket ambiguous', () => {
    const a = run([actionsCheck(21), actionsCheck(41), actionsCheck(61, { details_url: runUrl('201', 41) })]);
    expect(a.ignored).toEqual([]);
    expect(a.checks).toHaveLength(3);
    expect(a.reason).toBe(failedReason);
  });

  it('a copy sharing its Actions job id with a later success keeps contradictory evidence and refuses without IO', () => {
    const original = Object.freeze(actionsCheck(21));
    const copy = Object.freeze(actionsCheck(41));
    const success = Object.freeze(actionsCheck(41, { ...later(41, 'success'), id: 2041 }));
    const orders = [[original, copy, success], [success, copy, original], [copy, original, success]];
    for (const threshold of [1, 2, 3]) for (const checks of orders) {
      Object.freeze(checks);
      const a = run(checks, threshold);
      expect(a.ignored).toEqual([]);
      expect(a.checks).toContain(original);
      expect(a.checks).toContain(copy);
      if (threshold > 1) expect(a.checks).toEqual(checks);
      expect(a.confirmed).toBe(false);
      expect(a.candidates).toEqual([]);
      expect(a.candidateJobs).toEqual([]);
      expect(a.reason).toBe(threshold === 1 ? failedReason : chainRefusal);
      const exec = vi.fn(), spend = vi.fn();
      requestMqReruns({ attempts: a, repo, exec, spend, eligible: true });
      expect(exec).not.toHaveBeenCalled();
      expect(spend).not.toHaveBeenCalled();
    }
  });

  it.each([21, 41])('malformed job %s and equal-timestamp valid jobs all stay counted', id => {
    const checks = [21, 41, 61].map(n => actionsCheck(n, n === id ? { app: { slug: 'bad', id: 15368 } } : {}));
    const a = run(checks);
    expect(a.ignored).toEqual([]);
    expect(a.checks).toEqual(checks);
    expect(a.candidates).toEqual([]);
    expect(a.reason).toBe(failedReason);
  });

  it('a real second shard failure after a copy still holds', () => {
    const a = run([actionsCheck(21), actionsCheck(41), actionsCheck(61, later(61, 'failure'))]);
    expect(a.ignored).toEqual([]);
    expect(a.candidates).toEqual([]);
    expect(a.reason).toBe(failedReason);
  });

  it.each(['failure', 'success'])('maxFailures 3 refuses a chain containing ambiguous equal-timestamp failures (tail %s)', conclusion => {
    const original = actionsCheck(21), copy = actionsCheck(31), tail = actionsCheck(41, later(41, conclusion));
    const clean = run([original, tail], 3), withCopy = run([original, copy, tail], 3);
    expect(clean.failures).toBe(conclusion === 'failure' ? 2 : 1);
    expect(clean.confirmed).toBe(conclusion === 'success');
    expect(clean.candidates).toEqual(conclusion === 'failure' ? [41] : []);
    expect(withCopy.checks).toEqual([original, copy, tail]);
    expect(withCopy.ignored).toEqual([]);
    expect(withCopy.reason).toBe(chainRefusal);
    expect(withCopy.confirmed).toBe(false);
    expect(withCopy.candidates).toEqual([]);
    const exec = vi.fn();
    requestMqReruns({ attempts: withCopy, repo, exec, eligible: true });
    expect(exec).not.toHaveBeenCalled();
  });

  const realHistory = () => {
    const c = (id, name, start, end, conclusion = 'failure') => actionsCheck(id, {
      name, details_url: runUrl('46803873744', id), conclusion,
      started_at: `2026-12-02T${start}Z`, completed_at: `2026-12-02T${end}Z`,
    });
    return [
      c(143197006579, 'soak-shard (5)', '03:37:25', '03:56:13'),
      c(143208283440, 'soak-shard (5)', '03:37:25', '03:56:13'),
      c(143205777868, 'daemon-soak', '03:58:51', '03:58:55'),
      c(143208282505, 'daemon-soak', '04:05:00', '04:05:03'),
      c(143196866092, 'daemon-soak-scope', '03:30:00', '03:30:05', 'success'),
      c(143208281924, 'daemon-soak-scope', '03:30:00', '03:30:05', 'success'),
    ];
  };
  const realRun = checks => inspectMqReruns({ checks, repo, commit, removedAt: Date.parse('2026-12-02T04:01:19Z') });

  it('#7754 shape: ambiguous shard identities stay visible and the aggregator failure still holds', () => {
    const a = realRun(realHistory());
    expect(a.ignored).toEqual([]);
    expect(a.checks.filter(c => c.name === 'soak-shard (5)')).toHaveLength(2);
    expect(a.candidates).toEqual([]);
    expect(a.candidateJobs).toEqual([]);
    expect(a.reason).toBe(failedReason);
    const exec = vi.fn();
    requestMqReruns({ attempts: a, repo, exec, eligible: true });
    expect(exec).not.toHaveBeenCalled();
  });

  it('suspected copy-only history holds until job identity is established by the operator', () => {
    const history = realHistory().filter(c => !c.details_url.endsWith('/143208282505'));
    const a = realRun(history);
    expect(a.ignored).toEqual([]);
    expect(a.checks).toEqual(history);
    expect(a.candidates).toEqual([]);
    expect(a.reason).toBe(failedReason);
    const exec = vi.fn(() => '');
    requestMqReruns({ attempts: a, repo, exec, eligible: true });
    expect(exec).not.toHaveBeenCalled();
  });
});
