import { applyRedTeamGate, createRedTeamGateIo } from '../../../scripts/operations/red-team-gate-apply.mjs';
import { repoProfile } from '../../../scripts/lib/repo-profile.mjs';
import * as preventionLanding from '../../../scripts/lib/prevention-landing-job.mjs';
import { it, expect, vi, afterAll, beforeEach } from 'vitest';
// The host operator store (~/.claude/operator-overrides.json) outranks env, so a developer's live
// redTeamQueue override would leak into these fixtures; read a missing store instead (= no overrides).
const operatorFixture = vi.hoisted(() => ({ file: `/nonexistent-operator-store-${process.pid}-${Date.now()}.json` }));
vi.mock('../../../scripts/lib/operator-override-reader.mjs', async importOriginal => {
  const actual = await importOriginal();
  return { ...actual, readOperatorOverrides: options => actual.readOperatorOverrides({ ...options, file: options?.file ?? operatorFixture.file }) };
});
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runRedTeamOnSkip } from '../../../scripts/lib/review-red-team-on-skip.mjs';
import { cliReviewTickOpts, defaultReviewHostAdmission, runReviewTick, sharedHostBudget } from '../review-daemon.mjs';
import * as reviewJob from '../../../scripts/operations/review-job.mjs';
import * as redTeamEvidence from '../../../scripts/lib/drain-red-team-evidence.mjs';
import * as resultLabelSync from '../../../scripts/lib/red-team-result-label-sync.mjs';
import * as gateCatchUp from '../../../scripts/lib/red-team-gate-catchup.mjs';
import * as redTeamRecovery from '../../../scripts/lib/review-red-team-on-skip.mjs';
import * as hostSample from '../../../scripts/lib/host-sample.mjs';
import * as operatorOverrideReader from '../../../scripts/lib/operator-override-reader.mjs';
import { planReconcile } from '../../../scripts/conveyor/reconcile-core.mjs';
import { buildReviewedShaMarker } from '../../../scripts/lib/review-escalation.mjs';

// cliReviewTickOpts keeps a module-level queue bound to the first file it sees, so every test in this
// file shares one temp queue file (never the operator's real one) and the directory is removed at the end.
const QUEUE_DIR = mkdtempSync(join(tmpdir(), 'we-rtq-test-'));
const QUEUE_FILE = join(QUEUE_DIR, 'queue.json');
afterAll(() => rmSync(QUEUE_DIR, { recursive: true, force: true }));
// A developer's exported WE_RED_TEAM_DISPATCH_QUEUE=off must not flip the tests that expect the queue.
beforeEach(() => {
  vi.stubEnv('WE_RED_TEAM_DISPATCH_QUEUE', 'on');
  vi.stubEnv('WE_RED_TEAM_QUEUE_MIN_CONCURRENT', '2');
  vi.stubEnv('WE_RED_TEAM_QUEUE_MIN_CONCURRENT_IDLE_PCT', '10');
  vi.spyOn(hostSample, 'sampleHost').mockReturnValue({ idlePct: 0 });
  // Hermetic: the host's real operator overrides (e.g. redTeamQueue.minConcurrent) must not raise the pinned floor.
  vi.spyOn(operatorOverrideReader, 'readOperatorOverrides').mockReturnValue({ readable: true, values: {} });
});
const readQueueFile = () => existsSync(QUEUE_FILE) ? readFileSync(QUEUE_FILE, 'utf8') : null;

function livePrReader(rawPrs) {
  const heads = new Map(rawPrs.map(({ number, headRefOid }) => [number, headRefOid]));
  // Retire entries left in the shared queue by earlier fixtures.
  return ({ pr }) => heads.has(pr) ? { state: 'OPEN', comments: [], headRefOid: heads.get(pr) } : { state: 'CLOSED' };
}

it('CLI catches up gates after label repair, before capacity recovery, and survives catch-up exceptions', () => {
  const repo = 'web-everything/web-everything', rawPrs = [], repaired = [], refusals = [];
  const order = [];
  vi.spyOn(resultLabelSync, 'syncResultOnHeadLabels').mockImplementation(() => {
    order.push('labels'); return { rawPrs: repaired };
  });
  const catchUp = vi.spyOn(gateCatchUp, 'runGateCatchUp').mockImplementation(() => {
    order.push('gate'); throw Error('catch-up failure');
  });
  vi.spyOn(redTeamRecovery, 'runRedTeamOnSkip').mockImplementation(() => {
    order.push('capacity'); return { dispatched: [] };
  });
  vi.stubEnv('WE_RED_TEAM_DISPATCH_QUEUE', 'off');
  try {
    const production = cliReviewTickOpts({ readLivePr: livePrReader(rawPrs), log: { error: vi.fn() } });
    const input = { repo, rawPrs, plan: { refusals } };
    expect(() => production.redTeamOnSkip(input)).not.toThrow();
    expect(order).toEqual(['labels', 'gate', 'capacity']);
    const history = catchUp.mock.calls[0][0].history;
    expect(catchUp).toHaveBeenCalledWith({ repo, refusals, rawPrs: repaired, history, resolveProfile: undefined, log: expect.any(Function) });
    production.redTeamOnSkip(input);
    expect(catchUp.mock.calls[1][0].history).toBe(history);
  } finally { vi.restoreAllMocks(); vi.unstubAllEnvs(); }
});

/** Mocks evidence for N owed PRs (heads derived per PR) and returns the owed plan/rawPrs. */
function owedPrs(repo, prs) {
  const head = pr => String(pr).padStart(40, '0');
  vi.spyOn(resultLabelSync, 'syncResultOnHeadLabels').mockImplementation(({ rawPrs }) => ({ rawPrs }));
  vi.spyOn(redTeamEvidence, 'readDrainRedTeamEvidence').mockImplementation(({ head: rev }) => ({
    recorded: false, loopPayload: { verdict: { verdict: 'accept' }, findings: { read: { netBasis: { rev } } } },
  }));
  vi.spyOn(redTeamEvidence, 'readRedTeamStatus').mockReturnValue(null);
  vi.spyOn(redTeamEvidence, 'readRecoveryWitness').mockReturnValue({ rawWriter: { parsed: null } });
  return {
    plan: { refusals: prs.map(prNumber => ({ kind: 'already-reviewed-head', prNumber, headSha: head(prNumber) })) },
    rawPrs: prs.map(number => ({ number, headRefOid: head(number), labels: [], comments: [] })),
  };
}

it('CLI routes red-team recovery through the FIFO queue: capacity 1 dispatches only the head of 3 owed PRs', () => {
  const repo = 'web-everything/web-everything';
  const { plan, rawPrs } = owedPrs(repo, [6001, 6002, 6003]);
  const dispatch = vi.spyOn(reviewJob, 'dispatchReviewJob').mockReturnValue({ jobPid: 42 });
  vi.stubEnv('WE_REVIEW_RED_TEAM_ON_SKIP', '1');
  vi.stubEnv('WE_RED_TEAM_QUEUE_FILE', QUEUE_FILE);
  vi.stubEnv('WE_RED_TEAM_DISPATCH_QUEUE', 'on');
  const recovery = vi.spyOn(redTeamRecovery, 'runRedTeamOnSkip');
  try {
    const production = cliReviewTickOpts({ readLivePr: livePrReader(rawPrs), log: { error: vi.fn() } });
    const result = production.redTeamOnSkip({ repo, plan, rawPrs, lastDispatch: new Map(),
      capacity: { lanes: 1, budget: { left: 1 }, remainingStarts: 1, take: vi.fn() }, paused: false });
    expect(recovery.mock.calls[0][0].plan.refusals.map(row => row.prNumber)).toEqual([6001]);
    expect(recovery.mock.calls[0][0].rawPrs.map(pr => pr.number)).toEqual([6001]);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith({ pr: 6001, repo, expectedHead: expect.stringMatching(/^[0-9a-f]{40}$/), redTeamOnly: true, redTeamMode: 'fresh', leaseHeld: expect.any(Function) });
    expect(result.dispatched).toEqual([{ prNumber: 6001, jobPid: 42, mode: 'fresh' }]);
    // The two held-out PRs stay queued, in FIFO order, in the persisted file.
    expect(JSON.parse(readQueueFile()).map(entry => entry.pr)).toEqual([6002, 6003]);
  } finally { vi.restoreAllMocks(); vi.unstubAllEnvs(); }
});

it.each(['off', 'OFF', ' off ', '0', 'false', 'no'])('CLI bypasses the dispatch queue when WE_RED_TEAM_DISPATCH_QUEUE=%j', value => {
  const repo = 'web-everything/web-everything';
  const { plan, rawPrs } = owedPrs(repo, [6011, 6012, 6013]);
  const dispatch = vi.spyOn(reviewJob, 'dispatchReviewJob').mockReturnValue({ jobPid: 42 });
  vi.stubEnv('WE_REVIEW_RED_TEAM_ON_SKIP', '1');
  vi.stubEnv('WE_RED_TEAM_QUEUE_FILE', QUEUE_FILE);
  vi.stubEnv('WE_RED_TEAM_DISPATCH_QUEUE', value);
  const recovery = vi.spyOn(redTeamRecovery, 'runRedTeamOnSkip');
  const lines = [];
  const queueBefore = readQueueFile();
  try {
    const production = cliReviewTickOpts({ readLivePr: livePrReader(rawPrs), log: { error: line => lines.push(line) } });
    production.redTeamOnSkip({ repo, plan, rawPrs, lastDispatch: new Map(),
      capacity: { lanes: 3, budget: { left: 3 }, remainingStarts: 3, take: vi.fn() }, paused: false });
    // Direct runner: the full unfiltered plan and PRs, no queue filtering, no queue file IO.
    expect(recovery).toHaveBeenCalledTimes(1);
    expect(recovery.mock.calls[0][0].plan).toBe(plan);
    expect(recovery.mock.calls[0][0].rawPrs.map(pr => pr.number)).toEqual([6011, 6012, 6013]);
    expect(dispatch.mock.calls.map(call => call[0].pr)).toEqual([6011, 6012, 6013]);
    expect(readQueueFile()).toBe(queueBefore);
    expect(lines.some(line => line.includes('red-team queue') && line.includes('off') && line.includes('WE_RED_TEAM_DISPATCH_QUEUE'))).toBe(true);
  } finally { vi.restoreAllMocks(); vi.unstubAllEnvs(); }
});

it('CLI keeps the queue on and logs when WE_RED_TEAM_DISPATCH_QUEUE is unrecognised', () => {
  const repo = 'web-everything/web-everything';
  const { plan, rawPrs } = owedPrs(repo, [6031, 6032]);
  const dispatch = vi.spyOn(reviewJob, 'dispatchReviewJob').mockReturnValue({ jobPid: 42 });
  vi.stubEnv('WE_REVIEW_RED_TEAM_ON_SKIP', '1');
  vi.stubEnv('WE_RED_TEAM_QUEUE_FILE', QUEUE_FILE);
  vi.stubEnv('WE_RED_TEAM_DISPATCH_QUEUE', 'maybe');
  const lines = [];
  try {
    const production = cliReviewTickOpts({ readLivePr: livePrReader(rawPrs), log: { error: line => lines.push(line) } });
    production.redTeamOnSkip({ repo, plan, rawPrs, lastDispatch: new Map(),
      capacity: { lanes: 1, budget: { left: 1 }, remainingStarts: 1, take: vi.fn() }, paused: false });
    expect(dispatch.mock.calls.map(call => call[0].pr)).toEqual([6031]);
    expect(lines.some(line => line.includes('unrecognised WE_RED_TEAM_DISPATCH_QUEUE'))).toBe(true);
  } finally { vi.restoreAllMocks(); vi.unstubAllEnvs(); }
});

it('CLI exhausted capacity passes every owed PR to the real runner without spending retry state', () => {
  const repo = 'web-everything/web-everything';
  const { plan, rawPrs } = owedPrs(repo, [6021, 6022]);
  const dispatch = vi.spyOn(reviewJob, 'dispatchReviewJob').mockReturnValue({ jobPid: 42 });
  vi.stubEnv('WE_REVIEW_RED_TEAM_ON_SKIP', '1');
  vi.stubEnv('WE_RED_TEAM_QUEUE_FILE', QUEUE_FILE);
  vi.stubEnv('WE_RED_TEAM_DISPATCH_QUEUE', 'on');
  const recovery = vi.spyOn(redTeamRecovery, 'runRedTeamOnSkip');
  const lastDispatch = new Map();
  try {
    const production = cliReviewTickOpts({ readLivePr: livePrReader(rawPrs), log: { error: vi.fn() } });
    const result = production.redTeamOnSkip({ repo, plan, rawPrs, lastDispatch,
      capacity: { lanes: 0, budget: { left: 0 }, remainingStarts: 0, take: vi.fn() }, paused: false });
    expect(recovery.mock.calls[0][0].plan.refusals.map(row => row.prNumber)).toEqual([6021, 6022]);
    expect(dispatch).not.toHaveBeenCalled();
    expect(lastDispatch.size).toBe(0);
    expect(result.dispatched).toEqual([]);
    expect(result.rows.filter(row => row.why === 'no review capacity left').map(row => row.prNumber)).toEqual([6021, 6022]);
    // Queue attempts are untouched too: "no review capacity left" is not a failed attempt.
    expect(JSON.parse(readQueueFile()).map(entry => [entry.pr, entry.attempts])).toEqual([[6021, 0], [6022, 0]]);
  } finally { vi.restoreAllMocks(); vi.unstubAllEnvs(); }
});

it('CLI label repair exception preserves original PRs and still dispatches red-team recovery', () => {
  const repo = 'web-everything/web-everything', head = 'e'.repeat(40), pr = 5762;
  const rawPrs = [{ number: pr, headRefOid: head, labels: [], comments: [] }];
  const plan = { refusals: [{ kind: 'already-reviewed-head', prNumber: pr, headSha: head }] };
  const before = structuredClone(rawPrs);
  const sync = vi.spyOn(resultLabelSync, 'syncResultOnHeadLabels').mockImplementation(() => {
    throw new Error('injected label repair exception');
  });
  const recovery = vi.spyOn(redTeamRecovery, 'runRedTeamOnSkip');
  vi.spyOn(redTeamEvidence, 'readDrainRedTeamEvidence').mockReturnValue({
    recorded: false, loopPayload: {
      verdict: { verdict: 'accept' }, findings: { read: { netBasis: { rev: head } } },
    },
  });
  vi.spyOn(redTeamEvidence, 'readRedTeamStatus').mockReturnValue(null);
  vi.spyOn(redTeamEvidence, 'readRecoveryWitness').mockReturnValue({ rawWriter: { parsed: null } });
  const dispatch = vi.spyOn(reviewJob, 'dispatchReviewJob').mockReturnValue({ jobPid: 42 });
  vi.stubEnv('WE_REVIEW_RED_TEAM_ON_SKIP', '1');
  vi.stubEnv('WE_RED_TEAM_QUEUE_FILE', QUEUE_FILE);
  try {
    const production = cliReviewTickOpts({ readLivePr: livePrReader(rawPrs), log: { error: vi.fn() } });
    const result = production.redTeamOnSkip({ repo, plan, rawPrs, lastDispatch: new Map(),
      capacity: { lanes: 1, budget: { left: 1 }, remainingStarts: 1, take: vi.fn() }, paused: false });

    expect(sync).toHaveBeenCalledTimes(1);
    expect(sync).toHaveBeenCalledWith({ repo, refusals: plan.refusals, rawPrs, log: expect.any(Function) });
    expect(recovery).toHaveBeenCalledTimes(1);
    expect(recovery.mock.calls[0][0].rawPrs).toBe(rawPrs);
    expect(sync.mock.invocationCallOrder[0]).toBeLessThan(recovery.mock.invocationCallOrder[0]);
    expect(rawPrs).toEqual(before);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith({ pr, repo, expectedHead: expect.stringMatching(/^[0-9a-f]{40}$/), redTeamOnly: true, redTeamMode: 'fresh', leaseHeld: expect.any(Function) });
    expect(result.dispatched).toEqual([{ prNumber: pr, jobPid: 42, mode: 'fresh' }]);
  } finally { vi.restoreAllMocks(); vi.unstubAllEnvs(); }
});

it.each(['fresh', 'resume'])('CLI tick options recover an already-reviewed head in %s mode', mode => {
  const repo = 'web-everything/web-everything', head = (mode === 'fresh' ? 'c' : 'd').repeat(40), pr = 5762;
  const readEvidence = vi.spyOn(redTeamEvidence, 'readDrainRedTeamEvidence').mockReturnValue({
    recorded: mode === 'resume', seatRecorded: mode === 'resume', completedRecorded: mode === 'resume', loopPayload: {
      verdict: { verdict: 'accept' }, findings: { read: { netBasis: { rev: head } } },
    },
  });
  const readStatus = vi.spyOn(redTeamEvidence, 'readRedTeamStatus')
    .mockReturnValue(mode === 'resume' ? { status: 'finished', result: 'ran' } : null);
  const witness = vi.spyOn(redTeamEvidence, 'readRecoveryWitness').mockReturnValue({ rawWriter: { parsed: null } });
  const dispatch = vi.spyOn(reviewJob, 'dispatchReviewJob').mockReturnValue({ jobPid: 42 });
  vi.stubEnv('WE_REVIEW_RED_TEAM_ON_SKIP', '1');
  vi.stubEnv('WE_RED_TEAM_QUEUE_FILE', QUEUE_FILE);
  try {
    const production = cliReviewTickOpts({ readLivePr: livePrReader([{ number: pr, headRefOid: head }]), log: { error: vi.fn() } });
    const take = vi.fn();
    const out = runReviewTick({ ...production, repo,
      readPrs: () => [{ number: pr, headRefOid: head, labels: [], comments: [] }],
      // Production wires a separate (unhalved) recovery lane reader; pin both seams so the fixture never reads the real pool.
      readAgents: () => [], holdReconcile: () => [], acquirableLanes: () => 1, recoveryAcquirableLanes: () => 1,
      liveReviewBudget: { left: 1 }, hostAdmission: () => ({ admitted: true, maxPerTick: 1, take }),
      reconcile: () => ({ dispatch: [], refusals: [{ kind: 'already-reviewed-head', prNumber: pr, headSha: head }] }),
      tagRound: vi.fn(), tagStatus: vi.fn(), statusCandidates: () => [],
    });
    expect(out.redTeamOnSkip?.dispatched).toEqual([{ prNumber: pr, jobPid: 42, mode }]);
    expect(readEvidence).toHaveBeenCalledWith({ repo, pr, head });
    expect(readStatus).toHaveBeenCalledWith({ repo, pr, head });
    expect(dispatch).toHaveBeenCalledOnce();
    expect(dispatch).toHaveBeenCalledWith({ pr, repo, expectedHead: head, redTeamOnly: true, redTeamMode: mode, leaseHeld: expect.any(Function) });
    expect(take).toHaveBeenCalledOnce();
  } finally { vi.restoreAllMocks(); vi.unstubAllEnvs(); }
});

it.each(['on', 'off'])('CLI recovery forwards the live lease and refuses a later start after lease loss (queue %s)', queue => {
  const repo = 'web-everything/web-everything';
  const { plan, rawPrs } = owedPrs(repo, [6041, 6042]);
  let held = true;
  const leaseHeld = vi.fn(() => held);
  const dispatch = vi.spyOn(reviewJob, 'dispatchReviewJob').mockImplementation(options => {
    expect(options.leaseHeld).toBe(leaseHeld);
    expect(options.leaseHeld()).toBe(true);
    held = false;
    expect(options.leaseHeld()).toBe(false);
    return { jobPid: 42 };
  });
  vi.stubEnv('WE_REVIEW_RED_TEAM_ON_SKIP', '1');
  vi.stubEnv('WE_RED_TEAM_QUEUE_FILE', QUEUE_FILE);
  vi.stubEnv('WE_RED_TEAM_DISPATCH_QUEUE', queue);
  try {
    const production = cliReviewTickOpts({ leaseHeld, readLivePr: livePrReader(rawPrs), log: { error: vi.fn() } });
    const result = production.redTeamOnSkip({ repo, plan, rawPrs, lastDispatch: new Map(),
      capacity: { lanes: 2, budget: { left: 2 }, remainingStarts: 2, take: vi.fn() }, paused: false });
    expect(dispatch).toHaveBeenCalledOnce();
    expect(result.dispatched).toEqual([{ prNumber: 6041, jobPid: 42, mode: 'fresh' }]);
    expect(result.notStarted).toContainEqual({ prNumber: 6042, reason: expect.stringContaining('dispatch lease lost') });
  } finally { vi.restoreAllMocks(); vi.unstubAllEnvs(); }
});

it.each(['fresh', 'resume'])('real reconcile recovers a queued accepted head in %s mode', mode => {
  const repo = 'web-everything/web-everything', head = 'a'.repeat(40), pr = 5762;
  const rawPr = { number: pr, state: 'OPEN', headRefName: 'lane/accepted', headRefOid: head,
    baseRefName: 'main', mergeStateStatus: 'CLEAN',
    labels: ['review:accepted', 'ready-to-merge', 'red-team:pending'].map(name => ({ name })),
    comments: [{ body: buildReviewedShaMarker(head), author: { login: 'web-everything' } }],
    statusCheckRollup: [{ name: 'gate', status: 'completed', conclusion: 'success' }] };
  const reconcile = options => planReconcile({ repo: 'we', prs: options.readPrs(), agents: [],
    reviewTiming: { startAfter: 'ci-green' }, requiredChecks: ['gate'] });
  expect(reconcile({ readPrs: () => [rawPr] }).refusals).toEqual([
    expect.objectContaining({ kind: 'nothing-owed', phase: 'queued', prNumber: pr }),
  ]);
  const dispatch = vi.fn(() => ({ jobPid: 42 }));
  const readEvidence = vi.fn(() => ({ recorded: mode === 'resume', seatRecorded: mode === 'resume', completedRecorded: mode === 'resume', loopPayload: {
    verdict: { verdict: 'accept' }, findings: { read: { netBasis: { rev: head } } } } }));
  const out = runReviewTick({ repo, readPrs: () => [rawPr], readAgents: () => [], reconcile,
    holdReconcile: () => [], acquirableLanes: () => 1, tagRound: vi.fn(), tagStatus: vi.fn(), statusCandidates: () => [],
    redTeamOnSkip: options => runRedTeamOnSkip({ ...options, dispatch, readEvidence, readReviews: () => [],
      readStatus: () => mode === 'resume' ? { status: 'finished', result: 'ran' } : null,
      setting: { enabled: true, retryCooldownMin: 30 }, lastDispatch: new Map() }),
  });
  expect(readEvidence).toHaveBeenCalledWith({ repo, pr, head });
  expect(out.redTeamOnSkip.dispatched).toEqual([{ prNumber: pr, jobPid: 42, mode }]);
});

it('already-reviewed heads get one recovery hook with remaining capacity; null and paused preserve existing behavior', () => {
  const repo = 'web-everything/web-everything', head = 'a'.repeat(40);
  const rawPrs = [{ number: 5762, headRefOid: head, comments: [], labels: [] }];
  const plan = { dispatch: [], refusals: [{ kind: 'already-reviewed-head', prNumber: 5762, headSha: head }] };
  const liveReviewBudget = { left: 2 };
  const result = { rows: [], dispatched: [{ prNumber: 5762, jobPid: 42 }], notStarted: [] };
  const redTeamOnSkip = vi.fn(() => result);
  const tagStatus = vi.fn();
  const options = { repo, reconcile: () => plan, readPrs: () => rawPrs, readAgents: () => [],
    holdReconcile: () => [], acquirableLanes: () => 3, liveReviewBudget,
    tagRound: vi.fn(), tagStatus, statusCandidates: () => [{ prNumber: 5762 }], redTeamOnSkip };
  const out = runReviewTick(options);
  expect(redTeamOnSkip).toHaveBeenCalledTimes(1);
  expect(redTeamOnSkip).toHaveBeenCalledWith({ repo, plan, rawPrs,
    capacity: { lanes: 3, budget: liveReviewBudget, remainingStarts: Infinity, startsCeiling: Infinity, take: expect.any(Function) }, paused: false, resolveProfile: expect.any(Function) });
  expect(out.redTeamOnSkip).toBe(result);
  expect(tagStatus.mock.calls.at(-1)[0].agents).toBeUndefined();
  expect(runReviewTick({ ...options, redTeamOnSkip: null })).not.toHaveProperty('redTeamOnSkip');
  redTeamOnSkip.mockClear();
  expect(runReviewTick({ ...options, paused: true })).not.toHaveProperty('redTeamOnSkip');
  expect(redTeamOnSkip).not.toHaveBeenCalled();
});

function recoveryTickFixture({ ordinary = false, queued = false } = {}) {
  const repo = 'web-everything/web-everything', head = 'a'.repeat(40);
  const recoveryDispatch = vi.fn(() => ({ jobPid: 42 }));
  return { recoveryDispatch, options: {
    repo, readPrs: () => [5762, 5763].map(number => ({ number, headRefOid: head, comments: [], labels: [] })),
    readAgents: () => [], holdReconcile: () => [], acquirableLanes: () => 5,
    reconcile: () => ({ dispatch: ordinary ? [{ kind: 'review', prNumber: 5764 }] : [],
      refusals: [5762, 5763].map(prNumber => queued
        ? { kind: 'nothing-owed', phase: 'queued', prNumber, headRefOid: head }
        : { kind: 'already-reviewed-head', prNumber, headSha: head }) }),
    dispatch: vi.fn(() => ({ jobPid: 43 })), tagRound: vi.fn(), tagStatus: vi.fn(), statusCandidates: () => [],
    redTeamOnSkip: options => runRedTeamOnSkip({ ...options, dispatch: recoveryDispatch,
      readEvidence: () => ({ recorded: false, loopPayload: {
        verdict: { verdict: 'accept' }, findings: { read: { netBasis: { rev: head } } } } }),
      readStatus: () => null, setting: { enabled: true, retryCooldownMin: 30 }, lastDispatch: new Map() }),
  } };
}

it.each([
  { recorded: true },
  { recorded: true, seatRecorded: true, completedRecorded: false },
])('legacy completion strings cannot resume without a completed seat: %j', evidence => {
  const { options, recoveryDispatch } = recoveryTickFixture();
  for (const result of ['ran', 'resumed']) {
    const out = runReviewTick({ ...options,
      redTeamOnSkip: input => runRedTeamOnSkip({ ...input, dispatch: recoveryDispatch,
        readEvidence: () => ({ ...evidence, loopPayload: { verdict: { verdict: 'accept' },
          findings: { read: { netBasis: { rev: 'a'.repeat(40) } } } } }),
        readStatus: () => ({ status: 'finished', result }),
        setting: { enabled: true, retryCooldownMin: 30 }, lastDispatch: new Map() }),
    });
    expect(out.redTeamOnSkip.rows).toHaveLength(2);
    expect(out.redTeamOnSkip.dispatched).toEqual([]);
  }
  expect(recoveryDispatch).not.toHaveBeenCalled();
});

it.each([false, true].flatMap(ordinary => [false, true].map(queued => ({ ordinary, queued }))))(
  'host denial blocks recovery starts (ordinary: $ordinary, queued: $queued)', ({ ordinary, queued }) => {
  const { options, recoveryDispatch } = recoveryTickFixture({ ordinary, queued });
  const take = vi.fn(), hostAdmission = vi.fn(() => ({ admitted: false, reason: 'host overloaded', take }));
  const out = runReviewTick({ ...options, hostAdmission });
  expect(hostAdmission).toHaveBeenCalledTimes(1);
  expect(options.dispatch).not.toHaveBeenCalled();
  expect(recoveryDispatch).not.toHaveBeenCalled();
  expect(out.redTeamOnSkip.dispatched).toEqual([]);
  expect(take).not.toHaveBeenCalled();
});

it.each([
  { kind: 'nothing-owed', phase: 'open' },
  { kind: 'nothing-owed', phase: 'landed' },
  { kind: 'owed-elsewhere', phase: 'queued' },
  { kind: 'referral-hold', phase: 'queued' },
])('does not adapt $kind/$phase refusals into recovery candidates', refusal => {
  const { options, recoveryDispatch } = recoveryTickFixture();
  options.reconcile = () => ({ dispatch: [], refusals: [{ ...refusal, prNumber: 5762 }] });
  const out = runReviewTick(options);
  expect(out.redTeamOnSkip.rows).toEqual([]);
  expect(recoveryDispatch).not.toHaveBeenCalled();
});

it('a throwing host check blocks recovery-only starts', () => {
  const { options, recoveryDispatch } = recoveryTickFixture();
  runReviewTick({ ...options, hostAdmission: () => { throw Error('host unreadable'); } });
  expect(recoveryDispatch).not.toHaveBeenCalled();
});

it.each([38, 5, 'throws'])('CLI queue uses the shared CPU sample (%s) and preserves lane/budget bounds', idle => {
  vi.stubEnv('WE_RED_TEAM_QUEUE_FILE', QUEUE_FILE);
  vi.spyOn(hostSample, 'sampleHost').mockImplementation(() => {
    if (idle === 'throws') throw new Error('sample unavailable');
    return { idlePct: idle };
  });
  vi.spyOn(resultLabelSync, 'syncResultOnHeadLabels').mockImplementation(o => ({ rawPrs: o.rawPrs }));
  const recovery = vi.spyOn(redTeamRecovery, 'runRedTeamOnSkip')
    .mockReturnValue({ rows: [], dispatched: [], notStarted: [] });
  const capacity = { lanes: 4, startsCeiling: 3, remainingStarts: 1, budget: { left: 3 } };
  const budget = capacity.budget;
  try {
    cliReviewTickOpts({ readLivePr: livePrReader([]), log: { error: vi.fn() } }).redTeamOnSkip({
      repo: 'fixture/cpu-floor', plan: { refusals: [] }, rawPrs: [], capacity,
    });
    expect(hostSample.sampleHost).toHaveBeenCalledOnce();
    expect(recovery.mock.calls[0][0].capacity).toBe(capacity);
    expect(capacity).toEqual({ lanes: 4, startsCeiling: 3, remainingStarts: idle === 38 ? 2 : 1, budget: { left: 3 } });
    expect(capacity.budget).toBe(budget);
  } finally { vi.restoreAllMocks(); vi.unstubAllEnvs(); }
});

it.each([
  ['host denied', false, 2, 0, 0],
  ['maxPerTick 1 exhausted by ordinary review', true, 1, 1, 0],
  ['maxPerTick 2 always reserves ordinary start', true, 2, 1, 1],
  ['maxPerTick 3 with recovery reserve', true, 3, 1, 2],
])('production queue floor at idle 100 respects %s', (_name, admitted, maxPerTick, ordinaryStarts, recoveryStarts) => {
  const { options } = recoveryTickFixture({ ordinary: true });
  const { plan, rawPrs } = owedPrs(options.repo, [6101, 6102, 6103]);
  vi.stubEnv('WE_RED_TEAM_QUEUE_FILE', QUEUE_FILE);
  vi.stubEnv('WE_REVIEW_RED_TEAM_ON_SKIP', '1');
  vi.spyOn(hostSample, 'sampleHost').mockReturnValue({ idlePct: 100 });
  const dispatch = vi.spyOn(reviewJob, 'dispatchReviewJob').mockReturnValue({ jobPid: 42 });
  const take = vi.fn();
  try {
    const production = cliReviewTickOpts({ readLivePr: livePrReader(rawPrs), log: { error: vi.fn() } });
    const out = runReviewTick({ ...options, redTeamOnSkip: production.redTeamOnSkip,
      readPrs: () => rawPrs,
      reconcile: () => ({ ...plan, dispatch: [{ kind: 'review', prNumber: 6104 }] }),
      liveReviewBudget: { left: 5 }, hostAdmission: () => ({ admitted, maxPerTick, take }),
    });
    expect(hostSample.sampleHost).toHaveBeenCalledOnce();
    expect(options.dispatch).toHaveBeenCalledTimes(ordinaryStarts);
    expect(out.dispatched).toHaveLength(ordinaryStarts);
    expect(dispatch).toHaveBeenCalledTimes(recoveryStarts);
    expect(out.redTeamOnSkip.dispatched).toHaveLength(recoveryStarts);
    expect(take.mock.calls).toEqual(Array.from({ length: ordinaryStarts + recoveryStarts }, () => [1]));
  } finally { vi.restoreAllMocks(); vi.unstubAllEnvs(); }
});

it('production queue floor at idle 100 cannot replenish the shared host allowance across repos', () => {
  const { options } = recoveryTickFixture();
  const { plan, rawPrs } = owedPrs(options.repo, [6111, 6112, 6113]);
  vi.stubEnv('WE_RED_TEAM_QUEUE_FILE', QUEUE_FILE);
  vi.stubEnv('WE_REVIEW_RED_TEAM_ON_SKIP', '1');
  vi.spyOn(hostSample, 'sampleHost').mockReturnValue({ idlePct: 100 });
  const dispatch = vi.spyOn(reviewJob, 'dispatchReviewJob').mockReturnValue({ jobPid: 42 });
  const check = vi.fn(() => ({ admitted: true, maxPerTick: 1 }));
  const hostAdmission = sharedHostBudget(check);
  try {
    const production = cliReviewTickOpts({ readLivePr: livePrReader(rawPrs), log: { error: vi.fn() } });
    const tickOptions = { ...options, redTeamOnSkip: production.redTeamOnSkip,
      readPrs: () => rawPrs, reconcile: () => ({ ...plan, dispatch: [] }),
      liveReviewBudget: { left: 5 }, hostAdmission,
    };
    const first = runReviewTick(tickOptions);
    const second = runReviewTick({ ...tickOptions, repo: 'frontier-ui/frontierui' });
    expect(first.redTeamOnSkip.dispatched).toHaveLength(1);
    expect(second.redTeamOnSkip.dispatched).toEqual([]);
    expect(dispatch).toHaveBeenCalledOnce();
    expect(check).toHaveBeenCalledOnce();
    expect(hostAdmission().maxPerTick).toBe(0);
    expect(hostSample.sampleHost).toHaveBeenCalledTimes(2);
  } finally { vi.restoreAllMocks(); vi.unstubAllEnvs(); }
});

it('ordinary and recovery starts share maxPerTick=1', () => {
  const { options, recoveryDispatch } = recoveryTickFixture({ ordinary: true });
  const take = vi.fn();
  const out = runReviewTick({ ...options, hostAdmission: () => ({ admitted: true, maxPerTick: 1, take }) });
  expect(options.dispatch).toHaveBeenCalledTimes(1);
  expect(out.dispatched).toHaveLength(1);
  expect(recoveryDispatch).not.toHaveBeenCalled();
  expect(out.redTeamOnSkip.dispatched).toEqual([]);
  expect(take.mock.calls).toEqual([[1]]);
});

it('recovery-only starts consume the shared host budget across repos', () => {
  const { options, recoveryDispatch } = recoveryTickFixture();
  const check = vi.fn(() => ({ admitted: true, maxPerTick: 1 }));
  const hostAdmission = sharedHostBudget(check);
  const first = runReviewTick({ ...options, hostAdmission });
  const second = runReviewTick({ ...options, repo: 'frontier-ui/frontierui', hostAdmission });
  expect(first.redTeamOnSkip.dispatched).toHaveLength(1);
  expect(second.redTeamOnSkip.dispatched).toEqual([]);
  expect(recoveryDispatch).toHaveBeenCalledTimes(1);
  expect(check).toHaveBeenCalledTimes(1);
  expect(hostAdmission().maxPerTick).toBe(0);
});

it('a confirmed ordinary non-start leaves the host allowance available to recovery', () => {
  const { options, recoveryDispatch } = recoveryTickFixture({ ordinary: true });
  options.dispatch.mockReturnValue({ skipped: 'lane-cooloff' });
  const take = vi.fn();
  const out = runReviewTick({ ...options, hostAdmission: () => ({ admitted: true, maxPerTick: 1, take }) });
  expect(options.dispatch).toHaveBeenCalledTimes(1);
  expect(out.dispatched).toEqual([]);
  expect(recoveryDispatch).toHaveBeenCalledTimes(1);
  expect(out.redTeamOnSkip.dispatched).toHaveLength(1);
  expect(take.mock.calls).toEqual([[1]]);
});


it.each([[10, 2], [9, 1]])('production admission at idle %s starts %s recovery reviews and one ordinary review', (idlePct, recoveryStarts) => {
  const { options } = recoveryTickFixture({ ordinary: true });
  const { plan, rawPrs } = owedPrs(options.repo, [6201, 6202, 6203]);
  vi.stubEnv('WE_RED_TEAM_QUEUE_FILE', QUEUE_FILE);
  vi.stubEnv('WE_REVIEW_RED_TEAM_ON_SKIP', '1');
  vi.stubEnv('WE_RED_TEAM_QUEUE_REVIEW_STARTS_WHILE_IDLE', '3');
  vi.spyOn(hostSample, 'sampleHost').mockReturnValue({ idlePct });
  const dispatch = vi.spyOn(reviewJob, 'dispatchReviewJob').mockReturnValue({ jobPid: 42 });
  try {
    const production = cliReviewTickOpts({ readLivePr: livePrReader(rawPrs), log: { error: vi.fn() } });
    const out = runReviewTick({ ...options, redTeamOnSkip: production.redTeamOnSkip,
      readPrs: () => rawPrs, reconcile: () => ({ ...plan, dispatch: [{ kind: 'review', prNumber: 6204 }] }),
      liveReviewBudget: { left: 5 }, hostAdmission: () => defaultReviewHostAdmission({
        loadPolicy: () => ({ settings: { host: { maxReviewDispatchPerTick: 2 } } }),
        admission: () => ({ admitted: true }), log: vi.fn(),
      }),
    });
    expect(options.dispatch).toHaveBeenCalledOnce();
    expect(out.dispatched).toHaveLength(1);
    expect(dispatch).toHaveBeenCalledTimes(recoveryStarts);
    expect(out.redTeamOnSkip.dispatched).toHaveLength(recoveryStarts);
  } finally { vi.restoreAllMocks(); vi.unstubAllEnvs(); }
});


it.each(['on', 'off'])('capability-disabled tick still enforces overdue send-backs and gates without starting reviews (queue %s)', queue => {
  const repo = 'fixture/capability';
  const { plan, rawPrs } = owedPrs(repo, [9601, 9602]);
  const head = rawPrs[0].headRefOid;
  rawPrs[0].comments = [{
    body: `<!-- we:red-team-advisory pr=9601 rev=${head} -->\n1. [**confirmed**] (edge-case, broken) \`scripts/x.mjs:1\` — confirmed break`,
    createdAt: '2026-11-14T16:00:00Z', author: { login: 'web-everything' },
  }];
  const realCatchUp = gateCatchUp.runGateCatchUp;
  const enforceSendBack = vi.fn(() => ({ status: 'applied' }));
  const catchUp = vi.spyOn(gateCatchUp, 'runGateCatchUp').mockImplementation(options => realCatchUp({
    ...options, now: Date.parse('2026-11-14T16:20:00Z'), history: new Map(),
    setting: { broken: 'send-back', degraded: 'card', unconfirmed: 'advisory' },
    readGrantScope: () => null, runGate: enforceSendBack,
  }));
  const start = vi.spyOn(reviewJob, 'dispatchReviewJob').mockReturnValue({ jobPid: 42 });
  const ordinary = vi.fn();
  vi.stubEnv('WE_REVIEW_RED_TEAM_ON_SKIP', '1');
  vi.stubEnv('WE_RED_TEAM_DISPATCH_QUEUE', queue);
  vi.stubEnv('WE_RED_TEAM_QUEUE_FILE', QUEUE_FILE);
  try {
    const production = cliReviewTickOpts({ readLivePr: livePrReader(rawPrs), log: { error: vi.fn() }, listCommands: () => '' });
    const out = runReviewTick({ repo,
      resolveProfile: () => ({ capabilities: { review: false } }),
      reconcile: () => ({ ...plan, dispatch: [] }),
      readPrs: () => rawPrs, readAgents: () => [],
      dispatch: ordinary, redTeamOnSkip: production.redTeamOnSkip,
      acquirableLanes: () => 2, hostAdmission: () => ({ admitted: true, maxPerTick: 2 }),
      tagRound: () => {}, tagStatus: () => {}, statusCandidates: () => [], holdReconcile: () => [],
    });
    expect(catchUp).toHaveBeenCalledOnce();
    expect(enforceSendBack).toHaveBeenCalledOnce();
    expect(enforceSendBack).toHaveBeenCalledWith({ repo, pr: 9601 });
    expect(out.redTeamOnSkip.dispatched).toEqual([]);
    expect(out.redTeamOnSkip.notStarted).toContainEqual({ prNumber: 9602, reason: expect.stringContaining('capability unavailable') });
    expect(start).not.toHaveBeenCalled();
    expect(ordinary).not.toHaveBeenCalled();
  } finally { vi.restoreAllMocks(); vi.unstubAllEnvs(); }
});

it.each(['on', 'off'].flatMap(queue => [repoProfile('longshore').slug, 'unknown/repo'].map(repo => [queue, repo])))(
  'mixed catch-up sends back before refusing card work (queue %s, repo %s)', async (queue, repo) => {
  const { plan, rawPrs } = owedPrs(repo, [9701]);
  const head = rawPrs[0].headRefOid;
  rawPrs[0].comments = [{
    body: `<!-- we:red-team-advisory pr=9701 rev=${head} -->\n1. [**confirmed**] (edge-case, broken) \`scripts/x.mjs:1\` — confirmed break\n2. [**confirmed**] (edge-case, degraded) \`scripts/y.mjs:1\` — degradation`,
    createdAt: '2026-11-14T16:00:00Z', author: { login: 'web-everything' },
  }];
  const realCatchUp = gateCatchUp.runGateCatchUp;
  const comments = rawPrs[0].comments, history = new Map();
  const sendBack = vi.fn(() => ({ ok: true }));
  const start = vi.spyOn(preventionLanding, 'spawnPreventionLandingJob');
  const fileCard = vi.fn(createRedTeamGateIo().fileCard);
  let applied;
  const runGate = vi.fn(input => {
    applied = applyRedTeamGate(input, {
      readPr: () => ({ headRefOid: head, comments, labels: [] }),
      readSetting: () => ({ value: { broken: 'send-back', degraded: 'card', unconfirmed: 'advisory' } }),
      readRound: () => 1, readHead: () => head, sendBack, fileCard,
      appendSendBackEvent: () => {}, dequeueSentBack: () => {},
      postComment: ({ body }) => comments.push({ body, author: { login: 'web-everything' } }), log: () => {},
    });
    return { status: 'applied' };
  });
  vi.spyOn(gateCatchUp, 'runGateCatchUp').mockImplementation(options => realCatchUp({
    ...options, now: Date.parse('2026-11-14T16:20:00Z'), history,
    setting: { broken: 'send-back', degraded: 'card', unconfirmed: 'advisory' },
    readGrantScope: () => null, runGate,
  }));
  vi.stubEnv('WE_RED_TEAM_DISPATCH_QUEUE', queue);
  const log = vi.fn();
  try {
    const production = cliReviewTickOpts({ log: { error: log }, listCommands: () => '' });
    const input = { repo, plan, rawPrs, resolveProfile: () => ({ capabilities: { review: false } }), paused: true };
    production.redTeamOnSkip(input);
    expect(runGate).toHaveBeenCalledOnce();
    expect(await applied).toMatchObject({ status: 'card-failed', outcome: 'sent-back', error: expect.stringContaining('capability unavailable') });
    expect(sendBack).toHaveBeenCalledOnce();
    expect(fileCard).toHaveBeenCalledOnce();
    expect(start).not.toHaveBeenCalled();
    expect(comments.at(-1).body).toContain('outcome=sent-back');
    production.redTeamOnSkip(input);
    expect(runGate).toHaveBeenCalledOnce();
    expect(sendBack).toHaveBeenCalledOnce();
  } finally { vi.restoreAllMocks(); vi.unstubAllEnvs(); }
});

it('live gate refuses prevention work for an unsupported repo even if the tick snapshot missed its card findings', () => {
  const start = vi.spyOn(preventionLanding, 'spawnPreventionLandingJob');
  try {
    expect(createRedTeamGateIo().fileCard({ repo: 'fixture/capability' }))
      .toEqual({ ok: false, error: expect.stringContaining('capability unavailable') });
    expect(start).not.toHaveBeenCalled();
  } finally { vi.restoreAllMocks(); }
});


// S2 exercises the actual outbox on disk; every external reader/writer is injected.
async function s2Execution(run) {
  const { mkdirSync, writeFileSync } = await import('node:fs');
  const { renderRedTeamComment } = await import('../../../scripts/operations/review-extra-seats.mjs');
  const root = mkdtempSync(join(tmpdir(), 's2-execution-'));
  const repo = 'fixture/repo', pr = 17, P = 'a'.repeat(40), H = 'b'.repeat(40), M = 'c'.repeat(40), ID = 'd'.repeat(40);
  const env = { WE_SHARED_RUNS_DIR: join(root, 'runs') }, source = { author: { login: 'web-everything' },
    body: renderRedTeamComment({ pr, rev: P, findings: [], provider: 'codex', model: 'fixture', recheckStatus: 'ok', foldedVerdict: 'accept' }) };
  const raw = { number: pr, state: 'OPEN', isDraft: false, headRefOid: H, labels: ['review:accepted'], reviews: [], comments: [
    { author: { login: 'web-everything' }, body: `✅ review — accepted\n<!-- reviewed-sha: ${P} -->` }, source] };
  const state = { now: Date.parse('2026-12-01T01:00:00Z'), marker: 'absent', posted: [], visible: true, claim: null };
  const status = { head: P, status: 'finished', result: { status: 'ran', findings: [], comment: 'posted' } };
  const o = { repo, rawPrs: [raw], plan: { refusals: [{ kind: 'already-reviewed-head', prNumber: pr, headSha: H, nominatedBy: 'clean-merge' }] },
    cwd: root, env, recoveryOptions: { probe: { host: 'fixture', namespace: 'fixture', isAlive: () => false, readPidStart: () => null } },
    setting: { enabled: true, cleanMergeCarry: true, retryCooldownMin: 30 }, now: () => state.now, lastDispatch: new Map(),
    readEvidence: ({ head }) => head === P ? { ok: true, inFlight: false, queued: false, scheduled: false, completedRecorded: true, status }
      : { ok: true, inFlight: false, queued: false, scheduled: false, recorded: false, seatRecorded: false, completedRecorded: false, cleanRecorded: false, status: null },
    readStatus: ({ head }) => head === P ? status : null, readWitness: () => ({ ok: true, rawWriter: { parsed: null } }),
    readCarry: () => null, readSeal: () => null, readReviewRuns: () => [], headNeverReviewed: () => false, proveMove: () => ({ ok: false }),
    cleanMergeSource: vi.fn(() => ({ ok: true, fromSha: P, mainParent: M })), cleanMergePatchId: vi.fn(() => ID), readFixClaim: vi.fn(() => state.claim),
    readCarryPost: key => redTeamRecovery.readCleanMergeCarryPost({ ...key, env }),
    readCarryRefusal: key => redTeamRecovery.readCleanMergeCarryRefusal({ ...key, env }),
    readCarriedCheck: () => state.marker !== 'absent', readCarriedCheckState: () => state.marker,
    markCarriedCheck: vi.fn(() => { state.marker = 'owed'; }),
    postCarryComment: vi.fn(({ body }) => { state.posted.push(body); if (state.visible) raw.comments.push({ author: { login: 'web-everything' }, body }); return 'https://example.invalid/comment/1'; }),
    publishCarriedCheck: vi.fn(() => { state.marker = 'absent'; return { ok: true }; }),
    provider: { readPrState: () => raw }, readComments: () => raw.comments, readCompleteReviews: () => [], readReviews: () => [],
    readHeadFiles: () => ({ ok: false }), dispatch: vi.fn(), escalate: vi.fn(), syncLabels: vi.fn(), log: vi.fn() };
  const tick = () => runRedTeamOnSkip(o);
  const paths = () => redTeamRecovery.cleanMergeCarryPaths({ repo, pr, head: H, env });
  try { await run({ o, raw, state, source, tick, paths, root, env, repo, pr, P, H, M, ID, mkdirSync, writeFileSync }); }
  finally { rmSync(root, { recursive: true, force: true }); vi.restoreAllMocks(); vi.unstubAllEnvs(); }
}
it('S2-feed setting off preserves ordinary full-review recovery and keeps owned heads fail closed', () => s2Execution(async f => {
  const { createRedTeamFeed } = await import('../../../scripts/lib/red-team-feed.mjs');
  const feed = createRedTeamFeed({ now: f.o.now, hasLiveProcess: () => false });
  const plan = { refusals: [] };
  f.raw.labels.push('red-team:pending'); f.raw.updatedAt = '2026-12-01T00:00:00Z';
  const nominated = { kind: 'already-reviewed-head', prNumber: f.pr, headSha: f.H, nominatedBy: 'clean-merge' };
  expect(feed({ ...f.o, plan }).refusals).toEqual([nominated]);
  f.o.cleanMergeSource.mockClear(); f.o.setting.cleanMergeCarry = false;
  const fed = feed({ ...f.o, plan });
  expect(fed.refusals).toEqual([{ kind: 'already-reviewed-head', prNumber: f.pr, headSha: f.H }]);
  expect(redTeamRecovery.planRedTeamOnSkip({ ...f.o, refusals: fed.refusals, now: f.state.now })[0])
    .toMatchObject({ action: 'review', why: 'unprovable head move needs a full review' });
  expect(f.o.cleanMergeSource).not.toHaveBeenCalled();
  f.raw.labels = ['review:accepted'];
  for (const record of [{ state: 'posted', bodyDigest: 'a'.repeat(64), at: '2026-12-01T00:00:00Z' }, 'unreadable']) {
    f.o.readCarryPost = () => record;
    const owned = feed({ ...f.o, plan });
    expect(owned.refusals).toEqual([nominated]);
    expect(redTeamRecovery.planRedTeamOnSkip({ ...f.o, refusals: owned.refusals, now: f.state.now })[0])
      .toMatchObject({ action: 'skip', carryStuck: true, why: 'clean-merge carry setting off' });
  }
  expect(f.o.postCarryComment).not.toHaveBeenCalled(); expect(f.o.publishCarriedCheck).not.toHaveBeenCalled();
  expect(f.o.dispatch).not.toHaveBeenCalled();
}));

it('S2-exec fresh revalidation refuses closed, draft and unknown PR eligibility before any carry effect', async () => {
  const ineligible = [{ state: 'CLOSED', isDraft: false }, { state: 'CLOSED', isDraft: true },
    { state: 'MERGED', isDraft: false }, { state: 'OPEN', isDraft: true }, { state: undefined },
    { state: null }, { state: 'open' }, { isDraft: undefined }, { isDraft: null }, { isDraft: 'false' }, { isDraft: 0 }];
  for (const phase of ['first', 'after-post', 'retry']) {
    for (const changed of ineligible) await s2Execution(f => {
      let record;
      if (phase === 'retry') {
        f.o.publishCarriedCheck.mockReturnValueOnce({ ok: false, reason: 'fixture leaves check owed' });
        expect(f.tick().rows[0].action).toBe('carry-merge');
        expect(f.o.postCarryComment).toHaveBeenCalledTimes(1); expect(f.state.marker).toBe('owed');
        record = readFileSync(f.paths().post, 'utf8');
        f.o.lastDispatch = new Map();
      }
      f.o.markCarriedCheck.mockClear(); f.o.postCarryComment.mockClear(); f.o.publishCarriedCheck.mockClear();
      f.o.escalate.mockClear(); f.o.cleanMergeSource.mockClear();
      let reads = 0;
      f.o.provider.readPrState = vi.fn(() => phase === 'after-post' && ++reads === 1 ? { ...f.raw } : { ...f.raw, ...changed });
      expect(f.tick().rows[0]).toMatchObject({ action: 'skip' });
      expect(f.o.provider.readPrState).toHaveBeenCalled();
      expect(f.o.markCarriedCheck).toHaveBeenCalledTimes(phase === 'after-post' ? 1 : 0);
      expect(f.o.postCarryComment).toHaveBeenCalledTimes(phase === 'after-post' ? 1 : 0);
      expect(f.o.publishCarriedCheck).not.toHaveBeenCalled(); expect(f.o.dispatch).not.toHaveBeenCalled();
      expect(f.state.marker).toBe(phase === 'first' ? 'absent' : 'owed');
      expect(existsSync(f.paths().post)).toBe(phase !== 'first');
      if (record) expect(readFileSync(f.paths().post, 'utf8')).toBe(record);
      const mode = phase === 'first' ? 'first' : 'retry';
      expect(redTeamRecovery.validateCleanMergeCarry({ ...f.o, rawPr: { ...f.raw, ...changed }, pr: f.pr, head: f.H, mode }))
        .toMatchObject({ ok: false, why: expect.stringMatching(/^clean-merge PR /) });
    });
  }
});

it('S2-exec first carry records before posting and publishes through a fresh retry validator', () => s2Execution(f => {
  expect(f.tick().rows[0]).toMatchObject({ action: 'carry-merge', validated: 'first' });
  expect(f.state.posted).toHaveLength(1); expect(f.o.publishCarriedCheck).toHaveBeenCalledTimes(1);
  expect(JSON.parse(readFileSync(f.paths().post, 'utf8'))).toMatchObject({ state: 'posted', bodyDigest: expect.any(String) });
  expect(f.state.marker).toBe('absent'); expect(f.o.dispatch).not.toHaveBeenCalled(); expect(f.o.escalate).not.toHaveBeenCalled();
  f.o.lastDispatch = new Map(); expect(f.tick().rows[0]).toMatchObject({ action: 'skip' });
  expect(f.o.postCarryComment).toHaveBeenCalledTimes(1); expect(f.o.publishCarriedCheck).toHaveBeenCalledTimes(1);
}));
it('S2-exec failed re-plan still stamps dispatch and writes no marker or record', () => s2Execution(f => {
  f.o.readFixClaim.mockImplementationOnce(() => null).mockImplementation(() => ({ who: 'fixture' }));
  expect(f.tick().rows[0].action).toBe('skip');
  expect(f.o.lastDispatch.has(`${f.repo}#${f.pr}@${f.H}`)).toBe(true);
  expect(f.o.markCarriedCheck).not.toHaveBeenCalled(); expect(f.o.postCarryComment).not.toHaveBeenCalled(); expect(f.o.publishCarriedCheck).not.toHaveBeenCalled();
  expect(existsSync(f.paths().post)).toBe(false);
}));
it.each(['head', 'digest', 'from'])('S2-exec re-plan %s mismatch refuses without writes', kind => s2Execution(f => {
  if (kind === 'head') f.o.provider.readPrState = () => ({ ...f.raw, headRefOid: f.P });
  if (kind === 'digest') f.o.readComments = () => f.raw.comments.map(c => ({ ...c, body: c.body === f.source.body ? c.body.replace('fixture', 'other-model') : c.body }));
  if (kind === 'from') f.o.cleanMergeSource.mockImplementationOnce(() => ({ ok: true, fromSha: f.P, mainParent: f.M })).mockReturnValue({ ok: true, fromSha: f.M, mainParent: f.P });
  expect(f.tick().rows[0].action).toBe('skip'); expect(f.o.markCarriedCheck).not.toHaveBeenCalled(); expect(f.o.publishCarriedCheck).not.toHaveBeenCalled();
}));
it('S2-pub crash after mark before record recovers with one comment', () => s2Execution(f => {
  f.o.markCarriedCheck.mockImplementationOnce(() => { f.state.marker = 'owed'; throw Error('crash'); }).mockImplementation(() => { f.state.marker = 'owed'; });
  f.tick(); expect(f.state.posted).toHaveLength(0); expect(existsSync(f.paths().post)).toBe(false);
  f.state.now += 31 * 60000; f.o.lastDispatch = new Map(); f.tick(); expect(f.state.posted).toHaveLength(1); expect(f.state.marker).toBe('absent');
}));
it('S2-pub remotely posted timeout never reposts and retry publishes', () => s2Execution(f => {
  const post = f.o.postCarryComment.getMockImplementation();
  f.o.postCarryComment.mockImplementation(input => { post(input); throw Error('timeout'); });
  f.tick(); expect(JSON.parse(readFileSync(f.paths().post, 'utf8')).state).toBe('posting');
  f.o.lastDispatch = new Map(); f.state.now += 31 * 60000; f.tick();
  expect(f.state.posted).toHaveLength(1); expect(f.o.publishCarriedCheck).toHaveBeenCalledTimes(1); expect(f.o.escalate).not.toHaveBeenCalled();
}));
it.each(['invisible', 'body', 'digest', 'unreadable record', 'marker', 'proof', 'claim', 'source findings', 'throwing refusal'])(
  'S2-stuck %s across restarts escalates with one stable reason', kind => s2Execution(f => {
    f.state.visible = false; f.tick();
    if (kind !== 'invisible') f.raw.comments.push({ author: { login: 'web-everything' }, body: f.state.posted[0] });
    if (kind === 'body') f.raw.comments.at(-1).body += 'x';
    if (kind === 'digest') { const p = JSON.parse(readFileSync(f.paths().post, 'utf8')); p.bodyDigest = 'f'.repeat(64); f.writeFileSync(f.paths().post, JSON.stringify(p)); }
    if (kind === 'unreadable record') f.writeFileSync(f.paths().post, '{');
    if (kind === 'marker') f.state.marker = 'unreadable';
    if (kind === 'proof') f.o.cleanMergeSource.mockReturnValue({ ok: false });
    if (kind === 'claim') f.state.claim = { who: 'fixture' };
    if (kind === 'throwing refusal') { f.raw.comments.at(-1).body += 'x'; f.o.readCarryRefusal = () => { throw Error('EACCES'); }; }
    if (kind === 'source findings') f.source.body = f.source.body.replace('no break found', 'break found');
    const reasons = new Set();
    f.o.escalate.mockImplementation(({ why }) => reasons.add(why));
    delete f.o.plan.refusals[0].nominatedBy; // ordinary reconciliation after a restart
    for (const minutes of [0, 61, 90, 240, 241, 242]) {
      f.state.now = Date.parse('2026-12-01T01:00:00Z') + minutes * 60000; f.o.lastDispatch = new Map();
      expect(f.tick().rows[0].action).toBe('skip');
    }
    expect(f.state.posted).toHaveLength(1); expect(f.o.publishCarriedCheck).not.toHaveBeenCalled();
    expect([...reasons]).toEqual([redTeamRecovery.CLEAN_MERGE_STUCK]); expect(f.state.marker).not.toBe('absent');
  }));
it.each(['throws', 'false', 'unavailable'])('S2-pubfail owned %s keeps marker and throttles attempts', kind => s2Execution(f => {
  if (kind === 'throws') f.o.publishCarriedCheck.mockImplementation(() => { throw Error('publisher failed'); });
  if (kind === 'false') f.o.publishCarriedCheck.mockReturnValue({ ok: false });
  if (kind === 'unavailable') f.o.publishCarriedCheck = null;
  expect(f.tick().rows[0]).toMatchObject({ escalate: true, why: redTeamRecovery.CARRIED_CHECK_ESCALATION });
  expect(f.state.marker).toBe('owed'); f.tick(); expect(f.state.posted).toHaveLength(1);
  if (f.o.publishCarriedCheck) expect(f.o.publishCarriedCheck).toHaveBeenCalledTimes(1);
  f.state.now += 31 * 60000;
  expect(f.tick().rows[0]).toMatchObject({ escalate: true, why: redTeamRecovery.CARRIED_CHECK_ESCALATION });
  if (f.o.publishCarriedCheck) expect(f.o.publishCarriedCheck).toHaveBeenCalledTimes(2);
  expect(f.state.posted).toHaveLength(1); expect(f.state.marker).toBe('owed');
  expect(f.o.escalate.mock.calls.every(([row]) => row.why === redTeamRecovery.CARRIED_CHECK_ESCALATION)).toBe(true);
}));
it('S2-crash confirmed publication ignores leftover refusal stamp across three ticks and restart', () => s2Execution(f => {
  f.tick(); const before = readFileSync(f.paths().post, 'utf8');
  f.writeFileSync(f.paths().refused, JSON.stringify({ firstAt: '2026-11-01T00:00:00Z' }));
  for (const minutes of [61, 90, 240]) {
    f.o.lastDispatch = new Map(); f.state.now += minutes * 60000;
    const row = f.tick().rows[0]; expect(row.action).toBe('skip'); expect(row.carryStuck).toBeUndefined();
  }
  expect(f.state.posted).toHaveLength(1); expect(f.o.publishCarriedCheck).toHaveBeenCalledTimes(1); expect(f.o.escalate).not.toHaveBeenCalled();
  expect(readFileSync(f.paths().post, 'utf8')).toBe(before);
}));

it.each(['direct', 'queue'])('S2-route %s ordinary refusal remains owned across restarts', route => s2Execution(async f => {
  const { createRedTeamDispatchQueue, runWithRedTeamQueue } = await import('../../../scripts/lib/red-team-dispatch-queue.mjs');
  const { createRedTeamFeed } = await import('../../../scripts/lib/red-team-feed.mjs');
  f.state.visible = false; f.tick();
  f.raw.comments.push({ author: { login: 'web-everything' }, body: f.state.posted[0] });
  f.source.body = f.source.body.replace('no break found', 'break found');
  delete f.o.plan.refusals[0].nominatedBy;
  const feed = createRedTeamFeed({ now: f.o.now, ...f.o }), reasons = new Set();
  f.o.escalate.mockImplementation(({ why }) => reasons.add(why));
  const queueFile = join(f.root, 'queue.json');
  for (const age of [0, 61, 90, 240, 241, 242]) {
    f.state.now = Date.parse('2026-12-01T01:00:00Z') + age * 60000; f.o.lastDispatch = new Map();
    const fed = feed({ ...f.o, plan: f.o.plan }); expect(fed).toBe(f.o.plan); // reconcile already owns the row
    let out;
    if (route === 'queue') {
      const queue = createRedTeamDispatchQueue({ file: queueFile, env: f.env, now: f.o.now, reprobeDir: null,
        readLivePr: () => f.raw, readStatus: () => null, readCarry: () => null, readCarriedCheck: f.o.readCarriedCheck,
        readCheckFact: () => ({ ok: true }) });
      out = runWithRedTeamQueue({ ...f.o, queue, run: runRedTeamOnSkip, floor: { minConcurrent: 0, maxProbesPerTick: 1 },
        capacity: { lanes: 0 }, readLivePr: () => f.raw, readSkipCardOnly: () => false, readNetFiles: () => ({ ok: false }) });
      expect(queue.entries()).toHaveLength(1);
    } else out = f.tick();
    expect(out.rows[0]).toMatchObject({ action: 'skip', carryStuck: true });
  }
  expect([...reasons]).toEqual([redTeamRecovery.CLEAN_MERGE_STUCK]);
  expect(f.state.posted).toHaveLength(1); expect(f.o.publishCarriedCheck).not.toHaveBeenCalled();
}));
it('S2 H7 shared Git budget: validation <=18, first tick <=62, retry <=44, m(iv) zero', () => s2Execution(async f => {
  const clean = await import('../../../scripts/lib/clean-main-merge.mjs');
  const { planRedTeamFeed } = await import('../../../scripts/lib/red-team-feed.mjs');
  const exec = vi.fn((_file, args) => args[0] === 'rev-list' ? `${f.H} ${f.P} ${f.M}` :
    args[0] === 'rev-parse' && args.includes('--show-toplevel') ? `${f.root}\n` :
    args[0] === 'merge-base' && args[1] !== '--is-ancestor' ? f.M : args[0] === 'patch-id' ? `${f.ID} ${f.H}` : '');
  f.o.cleanMergeSource = key => clean.cleanMergeSource({ ...key, exec, cwd: f.root, env: {}, mainRef: 'origin/main' });
  f.o.cleanMergePatchId = key => clean.cleanMergePatchId({ ...key, exec, cwd: f.root, env: {}, mainRef: 'origin/main' });
  const validation = redTeamRecovery.validateCleanMergeCarry({ ...f.o, mode: 'first', rawPr: f.raw, pr: f.pr, head: f.H });
  expect(validation.validated).toBe('first'); expect(exec.mock.calls.length).toBeLessThanOrEqual(18); exec.mockClear();
  const feedOptions = { ...f.o, now: f.state.now, plan: {} };
  expect(planRedTeamFeed(feedOptions)[0].reason).toBe('m');
  f.o.publishCarriedCheck.mockReturnValue({ ok: false }); f.tick();
  expect(exec.mock.calls.length).toBeLessThanOrEqual(62); exec.mockClear();
  expect(planRedTeamFeed(feedOptions)[0].reason).toBe('m'); expect(exec).not.toHaveBeenCalled();
  f.o.lastDispatch = new Map(); f.tick(); expect(exec.mock.calls.length).toBeLessThanOrEqual(44);
}));

it.each(['locked', 'broken-lock'])('S2-race two processes %s: one exclusive creator, one comment, recovery settles newer mark', scenario => s2Execution(async f => {
  const { spawn } = await import('node:child_process');
  const { writeFileSync, unlinkSync } = await import('node:fs');
  const childFile = join(f.root, 'contender.mjs'), barrierFile = join(f.root, 'barrier.mjs');
  const thread = join(f.root, 'thread.json'), marker = join(f.root, 'marker'), posts = join(f.root, 'posts');
  writeFileSync(thread, JSON.stringify(f.raw.comments));
  const { createServer } = await import('node:net');
  const { pathToFileURL } = await import('node:url');
  const clients = new Map(), released = new Set();
  const server = createServer(socket => {
    socket.once('data', data => {
      const key = String(data); clients.set(key, socket);
      if (released.has(key)) socket.end('go');
    });
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const socketPort = server.address().port;
  writeFileSync(barrierFile, `import {createConnection} from 'node:net';
const socket=createConnection({ port: Number(process.argv[2]), host: '127.0.0.1' });
const timer=setTimeout(()=>{socket.destroy();process.exitCode=1;},8000);
socket.on('connect',()=>socket.write(process.argv[3]));
socket.on('data',()=>{clearTimeout(timer);socket.end();});
socket.on('error',error=>{clearTimeout(timer);console.error(error.message);process.exitCode=1;});`);
  const runtime = pathToFileURL(join(__dirname, '../../../scripts/lib/review-red-team-on-skip.mjs')).href;
  const policyModule = pathToFileURL(join(__dirname, '../../../scripts/conveyor/soak/policy-isolation.mjs')).href;
  const emptyPolicy = join(f.root, 'empty.json'); writeFileSync(emptyPolicy, '{}');
  const preload = join(f.root, 'isolate.mjs');
  writeFileSync(preload, `import fs from 'node:fs'; import {syncBuiltinESMExports} from 'node:module';
import {policyReadKind} from ${JSON.stringify(policyModule)};
const read=fs.readFileSync, root=${JSON.stringify(f.root)}, source=${JSON.stringify(join(__dirname, '../../..'))};
fs.readFileSync=(file,...args)=>{
 const name=String(file);
 if(name.startsWith(root+'/')||name.startsWith(source+'/node_modules/'))return read(file,...args);
 const kind=policyReadKind(file,source);
 if(kind==='configuration')return read(${JSON.stringify(emptyPolicy)},...args);
 if(kind==='source'||/\\.(?:mjs|cjs|js)$/.test(name))return read(file,...args);
 throw Error('undeclared race fixture read: '+name);
}; syncBuiltinESMExports();`);
  const child = `import {runRedTeamOnSkip,readCleanMergeCarryPost,readCleanMergeCarryRefusal} from ${JSON.stringify(runtime)};
import {existsSync,readFileSync,writeFileSync,appendFileSync,unlinkSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const config=${JSON.stringify({ raw: f.raw, repo: f.repo, pr: f.pr, P: f.P, H: f.H, M: f.M, ID: f.ID, env: f.env, now: f.state.now, root: f.root, thread, marker, posts, barrierFile, socketPort })};
const id=process.argv[2], scenario=process.argv[3]; let proofs=0;
const barrier=step=>{process.send({step,id});execFileSync(process.execPath,[config.barrierFile,String(config.socketPort),id+'-'+step],{cwd:config.root,env:process.env,timeout:10000,maxBuffer:1048576});};
const readComments=()=>JSON.parse(readFileSync(config.thread,'utf8'));
const raw={...config.raw};
const status={head:config.P,status:'finished',result:{status:'ran',findings:[],comment:'posted'}};
const options={repo:config.repo,rawPrs:[raw],plan:{refusals:[{kind:'already-reviewed-head',prNumber:config.pr,headSha:config.H,nominatedBy:'clean-merge'}]},
 env:config.env,cwd:config.root,recoveryOptions:{probe:{host:'fixture',namespace:'fixture',isAlive:()=>false,readPidStart:()=>null}},now:()=>config.now,setting:{enabled:true,cleanMergeCarry:true,retryCooldownMin:30},lastDispatch:new Map(),
 readEvidence:({head})=>head===config.P?{ok:true,inFlight:false,queued:false,scheduled:false,completedRecorded:true,status}:{ok:true,inFlight:false,queued:false,scheduled:false,recorded:false,seatRecorded:false,completedRecorded:false,cleanRecorded:false,status:null},
 readStatus:({head})=>head===config.P?status:null,readWitness:()=>({ok:true,rawWriter:{parsed:null}}),
 readCarry:()=>null,readSeal:()=>null,readReviewRuns:()=>[],headNeverReviewed:()=>false,proveMove:()=>({ok:false}),readFixClaim:()=>null,
 cleanMergeSource:()=>{proofs++;if(proofs===1)barrier('planned');if(proofs===2&&scenario==='locked'&&id==='A')barrier('locked');return {ok:true,fromSha:config.P,mainParent:config.M};},cleanMergePatchId:()=>config.ID,
 readCarryPost:key=>readCleanMergeCarryPost({...key,env:config.env}),readCarryRefusal:key=>readCleanMergeCarryRefusal({...key,env:config.env}),
 readCarriedCheck:()=>existsSync(config.marker),readCarriedCheckState:()=>existsSync(config.marker)?'owed':'absent',
 markCarriedCheck:()=>{if(scenario==='broken-lock')barrier('mark');writeFileSync(config.marker,id);process.send({step:'marked',id});},
 postCarryComment:({body})=>{appendFileSync(config.posts,JSON.stringify({id,body})+'\\n');writeFileSync(config.thread,JSON.stringify([...readComments(),{author:{login:'web-everything'},body}]));return 'https://example.invalid/comment/1';},
 publishCarriedCheck:()=>{unlinkSync(config.marker);process.send({step:'published',id});return {ok:true};},
 provider:{readPrState:()=>({...raw,comments:readComments()})},readComments,readCompleteReviews:()=>[],readHeadFiles:()=>({ok:false}),dispatch:()=>{throw Error('dispatch forbidden');},escalate:()=>{throw Error('escalation forbidden');},log:()=>{},
 ...(scenario==='broken-lock'?{carryLock:(_path,fn)=>fn()}:{} )};
const out=runRedTeamOnSkip(options);process.send({step:'done',id,out});process.disconnect();`;
  writeFileSync(childFile, child);
  const children = [], updates = [], waiters = [];
  const observe = message => {
    updates.push(message);
    for (const waiter of [...waiters]) {
      if (message.id === waiter.id && ['error', 'done'].includes(message.step) && !waiter.match(message)) { clearTimeout(waiter.timer); waiters.splice(waiters.indexOf(waiter), 1); waiter.reject(Error(JSON.stringify(message))); }
      else if (waiter.match(message)) { clearTimeout(waiter.timer); waiters.splice(waiters.indexOf(waiter), 1); waiter.resolve(message); }
    }
  };
  const waitFor = (id, step) => {
    const hit = updates.find(m => m.id === id && m.step === step); if (hit) return Promise.resolve(hit);
    return new Promise((resolve, reject) => {
      const waiter = { id, reject, match: m => m.id === id && m.step === step, resolve,
        timer: setTimeout(() => reject(Error('bounded race barrier expired: ' + id + '/' + step)), 12000) };
      waiters.push(waiter);
    });
  };
  const release = (id, step) => { const key = `${id}-${step}`; released.add(key); clients.get(key)?.end('go'); };
  try {
    for (const id of ['A', 'B']) {
      const cp = spawn(process.execPath, ['--import', preload, childFile, id, scenario], { cwd: f.root,
        env: { PATH: process.env.PATH, HOME: f.root, TMPDIR: f.root, WE_UNDER_TEST: '1' }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
      children.push(cp); cp.on('message', observe);
      let stderr = '';
      cp.stderr.on('data', chunk => { stderr += chunk; if (stderr.length > 1048576) cp.kill(); });
      cp.on('error', error => observe({ id, step: 'error', message: error.message }));
      cp.on('exit', code => { if (code !== 0) observe({ id, step: 'error', message: stderr }); });
    }
    await Promise.all(['A', 'B'].map(id => waitFor(id, 'planned')));
    release('A', 'planned');
    if (scenario === 'locked') {
      await waitFor('A', 'locked'); release('B', 'planned');
      const loser = await waitFor('B', 'done'); expect(loser.out.rows[0]).toMatchObject({ action: 'skip', why: 'carry lock busy' });
      release('A', 'locked'); await waitFor('A', 'done');
      expect(updates.filter(m => m.step === 'marked')).toHaveLength(1);
    } else {
      release('B', 'planned'); await Promise.all(['A', 'B'].map(id => waitFor(id, 'mark')));
      release('B', 'mark'); await waitFor('B', 'done'); release('A', 'mark'); await waitFor('A', 'done');
      expect(updates.filter(m => m.step === 'marked')).toHaveLength(2);
      expect(existsSync(marker)).toBe(true); // loser's newer owe survives the earlier confirmed publish
      f.raw.comments = JSON.parse(readFileSync(thread, 'utf8'));
      f.o.readCarriedCheck = () => existsSync(marker); f.o.readCarriedCheckState = () => existsSync(marker) ? 'owed' : 'absent';
      f.o.publishCarriedCheck.mockImplementation(() => { unlinkSync(marker); return { ok: true }; });
      for (const age of [31, 62]) { f.o.lastDispatch = new Map(); f.state.now += age * 60000; f.tick(); }
      expect(existsSync(marker)).toBe(false); expect(f.o.publishCarriedCheck).toHaveBeenCalledTimes(1);
    }
    expect(updates.filter(m => m.step === 'error')).toEqual([]);
    expect(readFileSync(posts, 'utf8').trim().split('\n').map(line => JSON.parse(line))).toHaveLength(1);
    expect(JSON.parse(readFileSync(f.paths().post, 'utf8')).state).toBe('posted');
    expect(f.o.postCarryComment).not.toHaveBeenCalled(); expect(f.o.escalate).not.toHaveBeenCalled();
  } finally { waiters.forEach(w => clearTimeout(w.timer)); children.forEach(cp => { if (cp.exitCode === null) cp.kill(); }); clients.forEach(socket => socket.destroy()); server.close(); }
}), 25000);

it('S2-class daemon options always give the planner a non-null readWitness', () => s2Execution(f => {
  vi.stubEnv('WE_RED_TEAM_DISPATCH_QUEUE', 'off');
  vi.spyOn(resultLabelSync, 'syncResultOnHeadLabels').mockImplementation(({ rawPrs }) => ({ rawPrs }));
  vi.spyOn(gateCatchUp, 'runGateCatchUp').mockReturnValue({});
  const run = vi.spyOn(redTeamRecovery, 'runRedTeamOnSkip').mockReturnValue({ rows: [], dispatched: [] });
  const cli = cliReviewTickOpts({ log: { error: vi.fn() }, readLivePr: () => f.raw });
  const { readWitness, ...input } = f.o;
  cli.redTeamOnSkip({ ...input, rawPrs: [], plan: { refusals: [] } });
  expect(run.mock.calls[0][0].readWitness).toEqual(expect.any(Function));
}));

it('S2-pub invisible for three ticks then visible publishes once without repost or escalation', () => s2Execution(f => {
  f.state.visible = false; f.tick();
  for (const minutes of [10, 20, 30]) {
    f.state.now = Date.parse('2026-12-01T01:00:00Z') + minutes * 60000; f.o.lastDispatch = new Map(); f.tick();
  }
  f.raw.comments.push({ author: { login: 'web-everything' }, body: f.state.posted[0] });
  f.state.now += 10 * 60000; f.o.lastDispatch = new Map(); f.tick();
  expect(f.state.posted).toHaveLength(1); expect(f.o.publishCarriedCheck).toHaveBeenCalledTimes(1); expect(f.o.escalate).not.toHaveBeenCalled();
  expect(f.state.marker).toBe('absent'); expect(existsSync(f.paths().refused)).toBe(false);
}));
