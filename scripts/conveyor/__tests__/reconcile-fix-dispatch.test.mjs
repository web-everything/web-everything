import { gqlAccount } from '../../lib/__tests__/helpers/our-account-facts.mjs';
import { NO_PROMPT_COMMAND_RULES } from '../../lib/no-prompt-command-rules.mjs';
/**
 * @file scripts/conveyor/__tests__/reconcile-fix-dispatch.test.mjs — #3438: dispatch the fix agent
 *   `reconcile-pass.mjs` decides is owed for a bounced PR nothing live is working.
 *
 * NOTHING HERE SPAWNS A REAL PROCESS OR TOUCHES `gh`/`git`: every IO seam is injected (`spawnAgent`, `readBrief`,
 * `mintSessionId`, `pickFreeLanes`, `loadItems`, `checkStaleness`, `reconcile`), mirroring
 * `we:scripts/operations/__tests__/review-dispatch.test.mjs`'s own style for the sibling operation this file's
 * `dispatchFix` composition was mirrored from.
 */
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { FIX_SETTINGS_DEFAULTS } from '../fix-takeover.mjs';
import { FIX_OVERLAP_PROSE_GLOBS, stripProseScope } from '../fix-scope-policy.mjs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pushHoldBreak, { probeHeldLandAdvanceBatch } from '../soak/breaks/fix-push-hold-repair-starvation.mjs';
import * as ghThrottle from '../../lib/gh-throttle.mjs';
import {
  createFixPassPrReader, fetchPrFilesPaginated, replayFixLaunch, withStaleBase, withPlannedContext, dispatchFix, readLivePushHold, pendingExemptRoute, isSmokeDryRunPr, fetchCardScopeAtRef, fetchPrDiffPaths, isDiffTooLargeError, PermanentScopeReadError, fetchPrDiffScope, fixBriefPath, freeLaneNumbers, isSafeFallbackScopeEntry, planFixesFromReconcile, runReconcileFixDispatch,
  findResumeCandidate, buildResumePrompt, tryResumeFix, tryResumeRoundFix, filterFixesByInFlightScope, dropTerminalFixClaims, routeFixExecutor,
} from '../reconcile-fix-dispatch.mjs';
import { CONFLICT_LABEL } from '../parked-pr-conflict-watch.mjs';
import { resolvePrWorkUnit } from '../pr-work-unit.mjs';
import { DISPATCHED_AGENT_SYSTEM_PROMPT_FILE, defaultSpawnAgent, dispatchSessionCwd } from '../../operations/dispatch-lane-io.mjs';
import { buildAuthorActorMarker } from '../../lib/review-independence.mjs';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, lstatSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as settingsFiles from '../../lib/settings-files.mjs';
import * as policyCascade from '../../lib/policy-cascade.mjs';
import * as conflictWakes from '../../lib/overlay-conflict-wake.mjs';
import * as routingPolicy from '../../lib/dispatch-routing-policy-io.mjs';
import { repoProfile } from '../../lib/repo-profile.mjs';

// Existing resume fixtures have no completion record; never consult the host store.
vi.mock('../../operations/completion-store.mjs', async (importOriginal) => ({
  ...await importOriginal(), tryReadCompletion: () => null,
}));

// A `checkStaleness` stub that never touches git — every test below injects one.
const FRESH = () => ({ fresh: true, behind: 0 });

const REAL_TEMPLATE_STUB = [
  '# fix brief for {{PR_NUM}} (item {{ITEM_NUM}})',
  'acquire: node scripts/lane-pool.mjs acquire --lane={{LANE}} --session={{SESSION_SLUG}} --scope={{SCOPE}} --base={{LANE_REF}}',
  'this brief documents {{LIKE_THIS}} as an example convention, not a real token',
].join('\n');

const item3438 = { num: '3438', slug: 'wire-reconcile-pass', specPath: 'backlog/3438-wire-reconcile-pass.md', scope: ['we:scripts/conveyor/reconcile-fix-dispatch.mjs'] };
// #4295 — a second, scope-DISJOINT item so multi-PR dispatch tests aren't (correctly) serialized by the overlap filter.
const item3439 = { num: '3439', slug: 'other-thing', specPath: 'backlog/3439-other-thing.md', scope: ['we:scripts/other.mjs'] };
const findItemStub = (key, _loadItems) => (key === '3438' ? item3438 : key === '3439' ? item3439 : null);

describe('launchUncertain reports only provably-unlaunched refusals', () => {
  let root;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'launch-proof-'));
    const preferences = join(root, 'preferences.json');
    writeFileSync(preferences, '{}');
    vi.stubEnv('WE_PLATFORM_PREFERENCES_FILE', preferences);
    vi.stubEnv('WE_COORDINATION_ROOT', join(root, 'coordination'));
    vi.stubEnv('LANE_POOL_ROOT', join(root, 'lanes'));
    vi.spyOn(settingsFiles, 'readSettings').mockReturnValue({});
    vi.spyOn(settingsFiles, 'readDeclaredSettings').mockReturnValue({ settings: {}, errors: [], tainted: [], sources: {} });
    vi.useFakeTimers();
    vi.setSystemTime(1000);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });
  const row = fields => ({ kind: 'fix', prNumber: 7, headRefName: 'lane/3438-fixture', ...fields });
  const run = (extra = {}, fields = {}) => runReconcileFixDispatch({
    root, repo: 'we', dryRun: false, checkStaleness: FRESH,
    resolveProfile: () => ({ capabilities: { fix: true, ciHeal: true } }),
    reconcile: () => ({ dispatch: [row(fields)], refusals: [], notes: [] }),
    findItemFn: findItemStub, loadItems: () => [], fetchItemlessDiffPaths: () => [],
    listBuildClaims: () => [], listFixClaims: () => [], readPrView: () => { throw new Error('unexpected PR read'); },
    pickFreeLanes: () => [], dispatch: () => ({ pr: 7 }),
    readPushHold: () => null, tryResume: () => ({ resumed: false }), tryResumeRound: null,
    dispatchThrottle: { tryAdmit: () => ({ admit: true }) }, queueAdmission: null,
    prStack: null, prStackSettings: {}, priorityShadow: null, landingBlockedState: null,
    fixSettings: { ...FIX_SETTINGS_DEFAULTS, strongerModelFromRound: 0 },
    readMainRedPriorityRecord: () => null, now: 1000, clock: () => 1000, stepNow: () => 1000, stepLog: () => {},
    ...extra,
  });
  const attempted = () => ({ resumed: false, resumeAttempt: { attempted: true } });
  const throws = () => { throw new Error('resume interrupted'); };
  const round = { attempts: 1 };
  const conflict = { labels: [CONFLICT_LABEL] };
  const direct = (planned, extra = {}) => dispatchFix(planned, {
    root, repo: 'we', readBrief: () => REAL_TEMPLATE_STUB,
    executorDecision: { executor: 'claude', policyRoute: { model: 'sonnet', effort: 'high' } },
    mintSessionId: () => '11111111-1111-4111-8111-111111111111', claimOwner: 'fixture-owner',
    acquireClaim: () => ({ ok: true }), releaseClaim: () => {}, stampExecutor: () => {},
    readFixClaim: () => null, postNotice: () => {}, wrapFix: false,
    sessionCwdFor: () => join(root, 'session'), ensureSessionCwd: cwd => cwd,
    grantConflictHelper: () => ({ ok: true }), isolateSession: () => ({}), healTrust: () => {},
    resolveSettingsEnv: () => ({}), advisorFor: () => null, recordAdvisor: () => {},
    fixSettings: { ...FIX_SETTINGS_DEFAULTS, strongerModelFromRound: 0 },
    readHistoryInputs: () => null, loadLadder: () => ({}), readPushHold: () => null,
    home: root, checkoutExists: () => true, readPackageJson: () => ({}),
    spawnAgent: () => { throw new Error('unexpected spawn'); }, ...extra,
  });

  it('no-lane with no resume attempt leaves the PR out of launchUncertain', () => {
    expect(run()).toMatchObject({ launchUncertain: [], dispatched: [], refusals: [{ pr: 7, kind: 'no-lane' }] });
  });
  it('no-lane after an attempted round resume lists the PR', () => {
    expect(run({ tryResumeRound: attempted }, round).launchUncertain).toEqual([7]);
  });
  it('no-lane after an attempted conflict resume lists the PR', () => {
    expect(run({ tryResume: attempted }, conflict).launchUncertain).toEqual([7]);
  });
  it('a throwing round resume lists the PR', () => {
    expect(run({ tryResumeRound: throws }, round).launchUncertain).toEqual([7]);
  });
  it('a throwing conflict resume lists the PR', () => {
    expect(run({ tryResume: throws }, conflict).launchUncertain).toEqual([7]);
  });
  it.each([{}, { resumeAttempt: undefined }, { resumeAttempt: null }, { resumeAttempt: { attempted: false } }])(
    'declined resume with resumeAttempt null, or with none, leaves the PR out (%j)', fields => {
      for (const shape of [round, conflict]) {
        expect(run({ tryResume: () => ({ resumed: false, ...fields }), tryResumeRound: () => ({ resumed: false, ...fields }) }, shape)
          .launchUncertain).toEqual([]);
      }
    });
  it.each([null, 'invalid', 1, [], { resumed: 'false' }, { resumed: false, resumeAttempt: {} },
    { resumed: false, resumeAttempt: 'invalid' }, { resumed: false, resumeAttempt: { attempted: false, refused: 'error' } }])(
    'malformed resume result (non-object, attempted missing) lists the PR (%j)', result => {
      for (const shape of [round, conflict]) {
        expect(run({ tryResume: () => result, tryResumeRound: () => result }, shape).launchUncertain).toEqual([7]);
      }
    });
  it('null or undefined conflict-resume evidence refuses a fresh launch even with a free lane', () => {
    for (const attempt of [null, undefined]) {
      const dispatch = vi.fn(() => ({ pr: 7 }));
      const result = run({ pickFreeLanes: () => [9], tryResume: () => attempt, dispatch }, conflict);
      expect(result).toMatchObject({ launchUncertain: [7], dispatched: [],
        refusals: [{ pr: 7, kind: 'dispatch-failed', why: expect.stringContaining('resume') }] });
      expect(dispatch).not.toHaveBeenCalled();
    }
  });
  it('a malformed truthy resume never cold-launches', () => {
    for (const resumed of ['false', 1, {}, []]) {
      for (const shape of [round, conflict]) {
        const dispatch = vi.fn(() => ({ pr: 7 }));
        const resume = () => ({ resumed, resumeAttempt: { attempted: true } });
        const result = run({ pickFreeLanes: () => [9], tryResume: resume, tryResumeRound: resume, dispatch }, shape);
        expect(dispatch).not.toHaveBeenCalled();
        expect(result).toMatchObject({ launchUncertain: [7], dispatched: [],
          refusals: [{ pr: 7, kind: 'dispatch-failed', why: expect.stringContaining('resume') }] });
      }
    }
  });
  it('held after an uncertain resume lists the PR; held with no resume leaves it out', () => {
    const extra = { pickFreeLanes: () => [9], dispatch: () => ({ held: true }) };
    expect(run(extra).launchUncertain).toEqual([]);
    expect(run({ ...extra, tryResumeRound: attempted }, round).launchUncertain).toEqual([7]);
  });
  it('in-loop push-hold after an uncertain resume lists the PR; with no resume leaves it out', () => {
    const probe = resume => {
      let reads = 0;
      return run({ pickFreeLanes: () => [9], ...(resume ? { tryResumeRound: attempted } : {}),
        readPushHold: () => ++reads === (resume ? 3 : 2) ? { code: 'hold-label', reason: 'held' } : null,
        dispatch: () => { throw new Error('must stop at hold'); } }, resume ? round : {});
    };
    expect(probe(false)).toMatchObject({ launchUncertain: [], refusals: [{ kind: 'push-hold' }] });
    expect(probe(true)).toMatchObject({ launchUncertain: [7], refusals: [{ kind: 'push-hold' }] });
  });
  it.each([true, false, undefined])('dispatch refused with notStarted %s requires positive proof', notStarted => {
    expect(run({ pickFreeLanes: () => [9], dispatch: () => ({ refused: true, outcome: 'new-kind', notStarted }) })
      .launchUncertain).toEqual(notStarted === true ? [] : [7]);
  });
  it.each(['ENOENT', 'ETIMEDOUT'])('dispatch throw with launchProvedNotStarted or ETIMEDOUT (%s)', code => {
    expect(run({ pickFreeLanes: () => [9], dispatch: planned => direct(planned, {
      spawnAgent: () => { throw Object.assign(new Error(code), { code }); },
    }) }).launchUncertain).toEqual(code === 'ENOENT' ? [] : [7]);
  });
  it('trust-refusal replacement error stays out (retryable)', () => {
    expect(run({ pickFreeLanes: () => [9], dispatch: planned => direct(planned, {
      spawnAgent: () => { throw Object.assign(new Error('refused'), { stderr: 'Workspace not trusted' }); },
    }) }).launchUncertain).toEqual([]);
  });
  it('trust-refusal stderr cannot erase timeout or kill uncertainty', () => {
    for (const termination of [{ code: 'ETIMEDOUT' }, { signal: 'SIGTERM' }, { killed: true }]) {
      const healTrust = vi.fn();
      const result = run({ pickFreeLanes: () => [9], dispatch: planned => direct(planned, {
        healTrust,
        spawnAgent: () => { throw Object.assign(new Error('launch interrupted'), {
          status: 1, stderr: 'Workspace not trusted', ...termination,
        }); },
      }) });
      expect(result).toMatchObject({ launchUncertain: [7], dispatched: [], refusals: [{ kind: 'dispatch-failed' }] });
      expect(healTrust).not.toHaveBeenCalled();
    }
  });
  it.each([
    { code: 'ETIMEDOUT', signal: 'SIGTERM' },
    { code: 'ETIMEDOUT' }, { signal: 'SIGTERM' }, { killed: true },
  ])('the real spawner preserves interrupted trust launch evidence (%j)', termination => {
    const first = Object.assign(new Error('launch interrupted'), {
      status: 1, stderr: 'Workspace not trusted', ...termination,
    });
    const exec = vi.fn()
      .mockImplementationOnce(() => { throw first; })
      .mockImplementation(() => { throw Object.assign(new Error('trust retry refused'), {
        status: 1, stderr: 'Workspace not trusted',
      }); });
    const grantTrust = vi.fn();
    const result = run({ pickFreeLanes: () => [9], dispatch: planned => direct(planned, {
      spawnAgent: (argv, opts) => defaultSpawnAgent(argv, opts, { exec, grantTrust }),
    }) });
    expect(result).toMatchObject({ launchUncertain: [7], dispatched: [], refusals: [{ kind: 'dispatch-failed' }] });
    expect(exec).toHaveBeenCalledTimes(1);
    expect(grantTrust).not.toHaveBeenCalled();
    expect(first.launchNotStarted).toBe(false);
  });
  it.each(['success', 'refusal', 'timeout'])('a clean trust refusal still permits one retry ending in %s', outcome => {
    const exec = vi.fn()
      .mockImplementationOnce(() => { throw Object.assign(new Error('trust refused'), {
        status: 1, stderr: 'Workspace not trusted',
      }); })
      .mockImplementation(() => {
        if (outcome === 'success') return 'Backgrounded agent: fixture';
        throw Object.assign(new Error('retry failed'), {
          status: 1, stderr: 'Workspace not trusted', ...(outcome === 'timeout' ? { code: 'ETIMEDOUT' } : {}),
        });
      });
    const grantTrust = vi.fn();
    const result = run({ pickFreeLanes: () => [9], dispatch: planned => direct(planned, {
      spawnAgent: (argv, opts) => defaultSpawnAgent(argv, opts, { exec, grantTrust }),
    }) });
    expect(result.launchUncertain).toEqual(outcome === 'timeout' ? [7] : []);
    expect(result.dispatched).toHaveLength(outcome === 'success' ? 1 : 0);
    expect(exec).toHaveBeenCalledTimes(2);
    expect(grantTrust).toHaveBeenCalledTimes(1);
  });
  it('dispatchFix push-hold before launch leaves the PR out', () => {
    const result = run({ pickFreeLanes: () => [9], dispatch: planned => direct(planned, {
      readPushHold: () => ({ code: 'hold-label', reason: 'review:human' }),
    }) });
    expect(result).toMatchObject({ launchUncertain: [], refusals: [{ kind: 'push-hold' }] });
  });
  it('postNotice throw before launch stays retryable', () => {
    expect(run({ pickFreeLanes: () => [9], dispatch: planned => direct(planned, { postNotice: throws }) })
      .launchUncertain).toEqual([]);
  });
  it('read-deferred and unsupported-repo returns carry an empty array', () => {
    expect(run({ reconcile: () => ({ deferred: true, reason: 'unreadable' }) }).launchUncertain).toEqual([]);
    expect(run({ resolveProfile: () => ({ capabilities: { fix: false } }), readUnsupported: () => [], recordUnsupported: () => {} })
      .launchUncertain).toEqual([]);
  });
});

describe('UNHANDLED-PR-DISPATCH-S1 — typed fix decision', () => {
  let root;
  let externalCalls;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'fix-decision-'));
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-29T12:00:00Z'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(settingsFiles, 'readSettings').mockReturnValue({});
    vi.spyOn(settingsFiles, 'readDeclaredSettings').mockReturnValue({ settings: {} });
    vi.spyOn(policyCascade, 'cascadePolicy').mockImplementation((_policy, tool, options) => ({
      ...policyCascade.resolveCascade({ ...options, tool, platform: {}, operatorOverride: {}, log: () => {} }),
      layered: {},
    }));
    vi.spyOn(conflictWakes, 'readOverlayConflictWakes').mockReturnValue(new Map());
    externalCalls = [
      vi.spyOn(ghThrottle, 'execFileSyncThrottled').mockImplementation(() => { throw Error('unexpected external call'); }),
      vi.spyOn(ghThrottle, 'runGhSync').mockImplementation(() => { throw Error('unexpected gh call'); }),
    ];
  });
  afterEach(() => {
    try { for (const call of externalCalls) expect(call).not.toHaveBeenCalled(); }
    finally {
      vi.restoreAllMocks();
      vi.useRealTimers();
      rmSync(root, { recursive: true, force: true });
    }
  });
  const expected = (launched = [], complete = true, reason = null) => ({ v: 1, complete, reason, launched });
  const confirmed = pr => ({ pr, sessionId: `session-${pr}`, agentId: `agent-${pr}` });
  const run = (rows = [confirmed(1)], options = {}) => {
    let index = 0;
    return runReconcileFixDispatch({
      root, repo: 'web-everything/web-everything', dryRun: false,
      reconcile: () => ({ dispatch: rows.map((_, i) => ({ kind: 'fix', prNumber: i + 1,
        headRefName: `fixture-${i}`, files: [`scripts/fixture-${i}.mjs`] })), refusals: [] }),
      checkStaleness: FRESH, findItemFn: () => null, loadItems: () => [],
      pickFreeLanes: () => [2, 3, 4, 5],
      resolveProfile: () => ({ capabilities: { fix: true, ciHeal: true }, lanePoolRepo: root }),
      dispatch: () => rows[index++], tryResume: () => ({ resumed: false }), tryResumeRound: null,
      readPushHold: () => null, readPrView: () => { throw Error('unexpected PR read'); },
      fetchItemlessDiffPaths: () => { throw Error('unexpected diff read'); },
      resolveFallbackScope: () => [], resolveCardScopeAtRef: () => [],
      netScope: null, prStack: null, prStackSettings: {}, writeStacks: null,
      priorityShadow: null, listBuildClaims: () => [], listFixClaims: () => [],
      fixSettings: { conflictFixesPerPass: 0, conflictFixExemptPerPass: 0 }, loadLadder: () => ({}),
      readMainRedPriorityRecord: () => null, landingBlockedState: null, notesDryRun: true,
      readPrComments: () => [], postQueueCapComment: () => ({ ok: true }), notifyQueueCapOperator: () => ({ ok: true }),
      now: 0, clock: () => 0, stepNow: () => 0, stepLog: () => {},
      ...options,
    });
  };
  const cases = [
    ['confirm:fix', { ...confirmed(1), lane: 2, unknownTokens: [] }, {}, [1]],
    ['confirm:wrapped', { ...confirmed(1), wrapped: true, executor: 'codex' }, {}, [1]],
    ['confirm:detached-pid', { pr: 1, sessionId: null, agentId: ' pid:123 ' }, {}, [1]],
    ['confirm:resume', { pr: 1, resumed: true, sessionId: ' session-1 ', agentId: null }, {}, [1]],
    ['confirm:round-resume', { pr: 1, resumed: true, roundResume: true, sessionId: 'session-1' }, {}, [1]],
    ['confirm:borrowed', { ...confirmed(1), borrowed: { executor: 'codex' }, reason: 'borrowed-builder-slot' }, {}, [1]],
    ...['held', 'refused', 'failed', 'error', 'ok', 'claim', 'status', 'outcome', 'launched', 'kind'].flatMap(key =>
      [null, false, true, undefined].map(value => [`reject:${key}:${String(value)}`, { ...confirmed(1), [key]: value }, {}, []])),
    ['reject:requested+failed-outcome', { ...confirmed(1), requested: true, outcome: 'failed' }, {}, []],
    ['reject:agent-equals-session', { pr: 1, agentId: ' same ', sessionId: 'same' }, {}, []],
    ['reject:padded-refused-handle', { ...confirmed(1), agentId: ' refused:launch ' }, {}, []],
    ['reject:blank-resume-session', { pr: 1, resumed: true, sessionId: '  ' }, {}, []],
    ['reject:refused-resume-session', { pr: 1, resumed: true, sessionId: ' refused:resume ' }, {}, []],
    ...[0, -1, 1.5, '1'].map(pr => [`reject:pr:${typeof pr === 'string' ? "'1'" : pr}`, confirmed(pr), {}, []]),
    ['reject:in-refusals', confirmed(1), { netScope: plan => ({ ...plan,
      dispatch: [...plan.dispatch, { kind: 'fix', prNumber: 1, headRefName: 'empty', files: [] }] }) }, []],
    ['reject:in-reconcileRefusalDetails', confirmed(1), { reconcile: () => ({
      dispatch: [{ kind: 'fix', prNumber: 1, headRefName: 'fixture', files: ['scripts/fixture.mjs'] }],
      refusals: [{ prNumber: 1, kind: 'live-process' }],
    }) }, []],
    ['confirm:inherited-flags', Object.assign(Object.create({ failed: true }), confirmed(1)), {}, [1]],
    ['reject:missing-handles', { pr: 1 }, {}, []],
    ['reject:unconfirmed-session', { pr: 1, sessionId: 'session-1', resumed: false }, {}, []],
  ];
  it.each(cases)('launched-predicate %s', (_name, row, options, launched) => {
    expect(run([row], options).decision).toEqual(expected(launched));
  });

  it('deferred-fix-decision', () => {
    expect(run([], { reconcile: () => ({ deferred: true, message: 'read throttled' }) }).decision)
      .toEqual(expected([], false, 'deferred fix read'));
  });
  it('unsupported-repo-complete', () => {
    expect(run([], { resolveProfile: () => ({ capabilities: { fix: false, ciHeal: false } }),
      unsupportedPath: join(root, 'unsupported.json') }).decision).toEqual(expected());
  });
  it('adoption-yield-incomplete', () => {
    // Yield at the second row; the second row's PR is also explicitly deferred.
    expect(run([{}, {}], { shouldYield: () => true }).decision)
      .toEqual(expected([], false, 'yielded fix for adoption; deferred fix prs: 2'));
  });
  const timed = (yielding = false) => {
    let time = 0;
    return run([confirmed(1), {}, {}], {
      reconcile: () => ({ dispatch: [1, 7, 3].map(prNumber => ({ kind: 'fix', prNumber,
        headRefName: `fixture-${prNumber}`, files: [`scripts/fixture-${prNumber}.mjs`] })), refusals: [] }),
      deadlineAt: 1, clock: () => time, shouldYield: () => yielding,
      dispatch: () => { time = 2; return confirmed(1); },
    });
  };
  it('deadline-deferral-incomplete', () => {
    expect(timed().decision).toEqual(expected([1], false, 'deferred fix prs: 3,7'));
  });
  it('both-incomplete', () => {
    expect(run([{}, {}], { shouldYield: () => true, reconcile: () => ({
      dispatch: [1, 3].map(prNumber => ({ kind: 'fix', prNumber, headRefName: `fixture-${prNumber}`,
        files: [`scripts/fixture-${prNumber}.mjs`] })), refusals: [],
    }) }).decision).toEqual(expected([], false, 'yielded fix for adoption; deferred fix prs: 3'));
  });
  it('launched-sorted-unique', () => {
    expect(run([confirmed(9), confirmed(2), confirmed(9)]).decision).toEqual(expected([2, 9]));
  });
  it('incomplete-keeps-launches', () => {
    expect(timed(true).decision).toEqual(expected([1], false, 'yielded fix for adoption; deferred fix prs: 3,7'));
  });
  it('decision-frozen', () => {
    const decision = run().decision;
    expect(Object.isFrozen(decision)).toBe(true);
    expect(Object.isFrozen(decision.launched)).toBe(true);
    expect(() => { decision.complete = false; }).toThrow(TypeError);
    expect(() => { decision.launched.push(2); }).toThrow(TypeError);
  });
});

describe('BLD-8102 — operator holds at every fixer launch', () => {
  // All mutable evidence belongs to this temporary fixture. Policy readers are injected too:
  // these regressions must not depend on checkout settings, operator preferences or live claims.
  const fixture = (test) => {
    const root = mkdtempSync(join(tmpdir(), 'bld-8102-'));
    const cwd = join(root, 'session');
    mkdirSync(cwd);
    const killFile = join(root, 'fix-dispatch.kill');
    const head = 'a'.repeat(40);
    const session = '33333333-3333-4333-8333-333333333333';
    const planned = { pr: 1764, itemNum: '3438', lane: 4, laneRef: 'lane/3438-fixture',
      headRefOid: head, baseRefName: 'main', labels: ['review:changes'], scope: ['we:src/fixture.mjs'] };
    const state = { labels: ['review:changes'], claimed: false };
    const spies = [
      vi.spyOn(settingsFiles, 'readSettings').mockReturnValue({}),
      vi.spyOn(settingsFiles, 'readDeclaredSettings').mockReturnValue({ settings: {} }),
      vi.spyOn(policyCascade, 'platformPreference').mockReturnValue({}),
      vi.spyOn(policyCascade, 'readPlatformPreferences').mockReturnValue({ prefs: {} }),
      vi.spyOn(policyCascade, 'cascadePolicy').mockImplementation((_policy, tool, options) => ({
        ...policyCascade.resolveCascade({ ...options, tool, platform: {}, operatorOverride: {}, log: () => {} }),
        layered: {},
      })),
      vi.spyOn(conflictWakes, 'readOverlayConflictWakes').mockReturnValue(new Map()),
      vi.spyOn(routingPolicy, 'resolvePolicyModel').mockImplementation((_provider, model) => model),
      vi.spyOn(ghThrottle, 'execFileSyncThrottled').mockImplementation(() => { throw Error('unexpected external call'); }),
      vi.spyOn(ghThrottle, 'runGhSync').mockImplementation(() => { throw Error('unexpected gh call'); }),
    ];
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-26T12:00:00Z'));
    const runGh = vi.fn(() => JSON.stringify({ state: 'OPEN', headRefOid: head,
      baseRefName: 'main', mergeable: 'MERGEABLE', labels: state.labels.map(name => ({ name })) }));
    const readPushHoldOptions = { hermetic: false, env: {}, run: runGh, killFile, stat: lstatSync };
    const acquireClaim = vi.fn(() => {
      expect(state.claimed).toBe(false);
      state.claimed = true;
      return { ok: true };
    });
    const releaseClaim = vi.fn(() => {
      expect(state.claimed).toBe(true);
      state.claimed = false;
      return { released: true };
    });
    const spawnAgent = vi.fn(() => {
      expect(state.claimed).toBe(true);
      return `Backgrounded agent: ${session}`;
    });
    const fixSettings = { roundHistory: 'off', strongerModelFromRound: 0,
      conflictFixesPerPass: 2, conflictFixExemptPerPass: 0, resumeAcrossRounds: 'on' };
    const options = { root, home: root, checkoutExists: () => true, readPackageJson: () => ({}),
      claimOwner: 'fixture-owner', claimRoot: join(root, 'claims'), acquireClaim, releaseClaim,
      readFixClaim: () => null, readCompletion: () => null, readBrief: () => REAL_TEMPLATE_STUB, readHistoryInputs: () => null,
      readTakeoverDiff: () => null, postNotice: () => {}, grantConflictHelper: () => ({ ok: true }),
      mintSessionId: () => session, sessionCwdFor: () => cwd, ensureSessionCwd: () => cwd,
      isolateSession: () => ({ worktreeSettings: {} }), resolveSettingsEnv: () => null,
      advisorFor: () => ({ enabled: false }), recordAdvisor: () => {}, stampExecutor: () => {},
      executorDecision: { executor: 'claude', mode: 'direct', source: 'fixture', reason: 'fixture' },
      spawnAgent, wrapFix: false, fixSettings, loadLadder: () => [], readPushHoldOptions };
    const run = (extra = {}) => runReconcileFixDispatch({
      root, repo: 'we', dryRun: false, checkStaleness: FRESH,
      reconcile: () => ({ dispatch: [{ ...planned, kind: 'fix', prNumber: planned.pr,
        headRefName: planned.laneRef }], refusals: [] }),
      findItemFn: () => ({ num: '3438', scope: planned.scope }), loadItems: () => [],
      pickFreeLanes: () => [planned.lane], fetchItemlessDiffPaths: () => ['src/fixture.mjs'],
      resolveProfile: key => ({ ...repoProfile(key, { home: root }), checkoutPath: root, lanePoolRepo: root }),
      priorityShadow: null, listBuildClaims: () => [], listFixClaims: () => [],
      prStack: null, prStackSettings: {}, netScope: null, tryResumeRound: null,
      tryResume: () => ({ resumed: false }), readMainRedPriorityRecord: () => null,
      landingBlockedState: { read: () => new Map(), write: () => {} },
      now: Date.now(), clock: Date.now, stepNow: Date.now, stepLog: () => {}, fixSettings,
      readPushHoldOptions, dispatch: (p, o) => dispatchFix(p, { ...options, ...o }), ...extra,
    });
    const hold = () => readLivePushHold({ repo: 'we', pr: planned.pr, repair: planned }, readPushHoldOptions);
    try { test({ root, cwd, killFile, head, session, planned, state, options, run, hold,
      runGh, readPushHoldOptions, spawnAgent, acquireClaim, releaseClaim }); }
    finally {
      vi.useRealTimers();
      for (const spy of spies.reverse()) spy.mockRestore();
      rmSync(root, { recursive: true, force: true });
    }
  };

  it('preserves the soak fixPresent invariant in the exported production functions', () => fixture(f => {
    // Materialize imported code in the fixture: the probe never reads the real checkout or ambient cwd.
    const repoRoot = f.root;
    const source = join(repoRoot, 'scripts/conveyor/reconcile-fix-dispatch.mjs');
    mkdirSync(dirname(source), { recursive: true });
    writeFileSync(source, [readLivePushHold, runReconcileFixDispatch, dispatchFix].map(String).join('\n'));
    expect(pushHoldBreak.fixPresent(repoRoot)).toBe(true);
  }));

  it.each(['hold-label', 'unreadable'].flatMap(hold => [
    ['confirmed', { released: true }], ['unreleased', { released: false }],
    ['missing', undefined], ['null', null], ['malformed', { released: 'true' }],
  ].map(([release, evidence]) => [hold, release, evidence])))(
    'push-hold refusal never launches or falls through (%s, claim release %s)', (hold, _release, evidence) => fixture(f => {
      if (hold === 'hold-label') f.state.labels.push('hold:fix');
      else f.runGh.mockImplementation(() => { throw Object.assign(Error('fixture gh timeout'), { code: 'ETIMEDOUT' }); });
      const releaseClaim = vi.fn(args => evidence?.released === true ? f.releaseClaim(args) : evidence);
      const healTrust = vi.fn(), spawnBorrowed = vi.fn(), launchWrapped = vi.fn();
      const result = dispatchFix(f.planned, { ...f.options, repo: 'we', releaseClaim,
        healTrust, spawnBorrowed, launchWrapped });
      const holdReason = hold === 'hold-label' ? 'hold:fix'
        : 'Cannot read live labels/push authority; restore evidence before retrying';
      const suffix = evidence?.released === true ? ''
        : '; claim-release-unconfirmed: inspect the reservation before retrying';
      expect(result).toEqual({ refused: true, outcome: 'push-hold', hold: { code: hold, reason: holdReason },
        reason: `push-hold: PR #${f.planned.pr} not launched: ${hold} (${holdReason})${suffix}`,
        pr: f.planned.pr, itemNum: f.planned.itemNum, lane: f.planned.lane, notStarted: true });
      expect(f.acquireClaim).toHaveBeenCalledTimes(1);
      expect(releaseClaim).toHaveBeenCalledTimes(1);
      expect(releaseClaim).toHaveBeenCalledWith({ repo: 'we', pr: f.planned.pr,
        kind: 'fix', owner: f.options.claimOwner, lockRoot: f.options.claimRoot });
      expect(f.state.claimed).toBe(evidence?.released !== true);
      for (const launch of [f.spawnAgent, spawnBorrowed, launchWrapped, healTrust]) expect(launch).not.toHaveBeenCalled();
    }));

  it('review changes dispatch refuses hold label and kill sentinel independently', () => fixture(f => {
    f.state.labels.push('hold:fix');
    const labelHeld = f.run();
    expect(labelHeld.dispatched).toEqual([]);
    expect(labelHeld.refusals).toContainEqual(expect.objectContaining({ kind: 'push-hold', why: expect.stringContaining('hold:fix') }));
    expect(f.spawnAgent).not.toHaveBeenCalled();
    f.state.labels = ['review:changes'];
    writeFileSync(f.killFile, 'operator stop');
    const killed = f.run();
    expect(killed.dispatched).toEqual([]);
    expect(killed.refusals).toContainEqual(expect.objectContaining({ kind: 'push-hold', why: expect.stringContaining('fix-dispatch-killed') }));
    expect(f.spawnAgent).not.toHaveBeenCalled();
    rmSync(f.killFile);
    expect(f.run().dispatched).toHaveLength(1);
    expect(f.spawnAgent).toHaveBeenCalledTimes(1);
  }));

  it.each(['label', 'kill'])('hold added while capacity occupied blocks launch (%s)', kind => fixture(f => {
    const tryAdmit = vi.fn(() => {
      if (kind === 'label') f.state.labels.push('hold:fix');
      else writeFileSync(f.killFile, 'stop during capacity wait');
      return { admit: true };
    });
    const result = f.run({ dispatchThrottle: { tryAdmit } });
    expect(tryAdmit).toHaveBeenCalledTimes(1);
    expect(result.dispatched).toEqual([]);
    expect(result.refusals).toContainEqual(expect.objectContaining({ kind: 'push-hold',
      why: expect.stringContaining(kind === 'label' ? 'hold:fix' : 'fix-dispatch-killed') }));
    expect(f.spawnAgent).not.toHaveBeenCalled();
    expect(f.state.claimed).toBe(false);
  }));

  it.each(['EACCES', 'EIO', 'ETIMEDOUT', 'ENOTDIR'])('kill read error fails closed (%s)', code => fixture(f => {
    f.readPushHoldOptions.stat = () => { throw Object.assign(Error('unreadable sentinel'), { code }); };
    const result = dispatchFix(f.planned, f.options);
    expect(result).toMatchObject({ refused: true, outcome: 'push-hold', hold: { code: 'kill-unreadable' } });
    expect(result.reason).toContain('restore');
    expect(f.spawnAgent).not.toHaveBeenCalled();
    expect(f.releaseClaim).toHaveBeenCalledTimes(1);
    expect(f.state.claimed).toBe(false);
  }));

  it('a kill created during the live label read blocks launch', () => fixture(f => {
    f.runGh.mockImplementation(() => {
      writeFileSync(f.killFile, 'stop while gh is occupied');
      return JSON.stringify({ state: 'OPEN', labels: [] });
    });
    expect(dispatchFix(f.planned, f.options)).toMatchObject({ refused: true, hold: { code: 'fix-dispatch-killed' } });
    expect(f.spawnAgent).not.toHaveBeenCalled();
    expect(f.releaseClaim).toHaveBeenCalledTimes(1);
  }));

  it('label read failure refuses dispatch and releases reservation', () => fixture(f => {
    f.runGh.mockImplementation(() => {
      expect(f.state.claimed).toBe(true);
      throw Error('label read timed out');
    });
    const result = dispatchFix(f.planned, f.options);
    expect(result).toMatchObject({ refused: true, outcome: 'push-hold', hold: { code: 'unreadable' } });
    expect(result.reason).toContain('labels');
    expect(result.reason).toContain('restore');
    expect(f.acquireClaim).toHaveBeenCalledTimes(1);
    expect(f.releaseClaim).toHaveBeenCalledTimes(1);
    expect(f.spawnAgent).not.toHaveBeenCalled();
    expect(f.state.claimed).toBe(false);
  }));

  it.each(['not json', '{}', '{"state":"OPEN","labels":null}', '{"state":"OPEN","labels":[{}]}'])(
    'malformed labels refuse without a fallback (%s)', evidence => fixture(f => {
      f.runGh.mockReturnValue(evidence);
      expect(dispatchFix(f.planned, f.options)).toMatchObject({ refused: true, hold: { code: 'unreadable', reason: expect.stringContaining('labels') } });
      expect(f.spawnAgent).not.toHaveBeenCalled();
      expect(f.state.claimed).toBe(false);
    }));

  it('hold release preserves other gates', () => fixture(f => {
    f.state.labels = ['review:changes', 'hold:fix', 'review:held-mechanical'];
    expect(f.run().dispatched).toEqual([]);
    f.state.labels = ['review:changes', 'review:held-mechanical'];
    expect(f.run().dispatched).toEqual([]);
    f.state.labels = ['review:changes'];
    const result = f.run({ dispatchThrottle: { tryAdmit: () => ({ admit: false, kind: 'host-load', why: 'fixture capacity occupied' }) } });
    expect(result.refusals).toContainEqual(expect.objectContaining({ kind: 'host-load' }));
    expect(f.spawnAgent).not.toHaveBeenCalled();
    expect(f.run().dispatched).toHaveLength(1);
  }));

  it.each(['ordinary', 'review-changes', 'conflict-resume', 'round-resume'].flatMap(route =>
    ['label', 'kill'].map(kind => [route, kind])))(
    'held attempt releases reservation (%s, %s)', (route, kind) => fixture(f => {
      const addHold = () => {
        expect(f.state.claimed).toBe(true);
        if (kind === 'label') f.state.labels.push('hold:fix');
        else writeFileSync(f.killFile, 'late stop');
        return f.cwd;
      };
      let result;
      if (route.endsWith('resume')) {
        const resumeOptions = { ...f.options, ensureSessionCwd: addHold,
          listAgentsAll: () => [{ sessionId: f.session, name: 'fix-1764', state: 'done', cwd: f.cwd }],
          resolveHead: () => f.head, stop: vi.fn(), wait: vi.fn() };
        result = route === 'conflict-resume'
          ? tryResumeFix({ ...f.planned, isConflict: true, body: buildAuthorActorMarker(f.session) }, resumeOptions)
          : tryResumeRoundFix({ ...f.planned, attempts: 1 }, { ...resumeOptions,
            scratchRoot: f.root, realpath: p => p, isolateSession: () => ({ hooks: { ok: true } }),
            readInputs: () => ({ prior: { sessionId: f.session, name: 'fix-1764', state: 'done', cwd: f.cwd },
              job: { template: 'bg', respawnFlags: ['--model', 'sonnet'] }, transcript: true,
              lane: { lane: 4, path: join(f.root, 'lane-4'), held: 'free', head: f.head, sessionHead: f.head }, base: { rebased: false } }),
            resumeOptions,
          });
      } else {
        if (route === 'ordinary') f.state.labels = [];
        result = dispatchFix(f.planned, { ...f.options, grantConflictHelper: () => { addHold(); return { ok: true }; } });
      }
      expect(result).toMatchObject({ refused: true, outcome: 'push-hold' });
      expect(f.acquireClaim).toHaveBeenCalledTimes(1);
      expect(f.releaseClaim).toHaveBeenCalledTimes(1);
      expect(f.spawnAgent).not.toHaveBeenCalled();
      expect(f.state.claimed).toBe(false);
    }));

  it.each([
    [true, undefined, []], [false, undefined, []],
    [true, { attempted: false, refused: 'push-hold' }, []],
    [false, { attempted: false, refused: 'push-hold' }, []],
    [true, { attempted: true }, [1764]], [false, { attempted: true }, [1764]],
  ])('a refused resume never cold-launches and preserves launch accounting (conflict=%s, attempt=%j)',
    (isConflict, resumeAttempt, uncertain) => fixture(f => {
    const dispatch = vi.fn();
    const refuse = (_p, o) => {
      // A real resume can observe a hold after the pass's last read and return it.
      expect(o.readPushHold).toBe(readLivePushHold);
      expect(o.readPushHoldOptions).toBe(f.readPushHoldOptions);
      return { resumed: false, refused: true, outcome: 'push-hold', reason: 'hold:fix during resume', resumeAttempt };
    };
    const result = f.run({
      reconcile: () => ({ dispatch: [{ kind: 'fix', prNumber: f.planned.pr, headRefName: f.planned.laneRef,
        headRefOid: f.head, labels: ['review:changes'], attempts: 1,
        ...(isConflict ? { labels: ['review:changes', CONFLICT_LABEL] } : {}) }], refusals: [] }),
      tryResume: refuse, tryResumeRound: refuse, dispatch,
    });
    expect(result.dispatched).toEqual([]);
    expect(result.launchUncertain).toEqual(uncertain);
    expect(result.refusals).toContainEqual(expect.objectContaining({ kind: 'push-hold', why: 'hold:fix during resume' }));
    expect(dispatch).not.toHaveBeenCalled();
  }));
});

describe('planFixesFromReconcile', () => {
  it('narrows to `kind:\'fix\'` entries and plans one per dispatchable PR', () => {
    const entries = [
      { kind: 'review', prNumber: 1, headRefName: 'lane/1-x' },
      { kind: 'fix', prNumber: 1764, headRefName: 'lane/3438-wire-reconcile-pass' },
    ];
    const { planned, refusals } = planFixesFromReconcile(entries, findItemStub, () => []);
    expect(refusals).toEqual([]);
    expect(planned).toEqual([{
      overlapScope: [], itemNum: '3438', pr: 1764, laneRef: 'lane/3438-wire-reconcile-pass', scope: item3438.scope, scopeSource: 'item',
      isConflict: false, body: null, headRefOid: null,
    }]);
  });

  it('#xu2krte — a `fix` entry still carrying the conflict-watch label plans `isConflict: true` and threads `body`/`headRefOid`', () => {
    const entries = [{
      kind: 'fix', prNumber: 1764, headRefName: 'lane/3438-wire-reconcile-pass',
      labels: [CONFLICT_LABEL, 'review:pending'], body: 'a PR body', headRefOid: 'deadbeef'.repeat(5),
    }];
    const { planned } = planFixesFromReconcile(entries, findItemStub, () => []);
    expect(planned).toEqual([{
      overlapScope: [], itemNum: '3438', pr: 1764, laneRef: 'lane/3438-wire-reconcile-pass', scope: item3438.scope, scopeSource: 'item',
      isConflict: true, body: 'a PR body', headRefOid: 'deadbeef'.repeat(5),
    }]);
  });

  // #xmtbdgs multi-repo slice 6 — `no-item-num` is GONE: a PR whose head ref carries no conveyor item number is
  // now attributed to the PR itself (ratified `#conveyor-multi-repo-model` clause 3), scoped by its own diff.
  it('a PR whose head ref carries no conveyor item number is attributed to the PR itself, scoped by its own diff (no longer refused)', () => {
    const entries = [{ kind: 'fix', prNumber: 42, headRefName: 'some-hand-opened-branch' }];
    const diffCalls = [];
    const fetchItemlessDiffPaths = (pr) => { diffCalls.push(pr); return ['src/x.ts', 'src/y.ts']; };
    const { planned, refusals } = planFixesFromReconcile(entries, findItemStub, () => [], () => [], 'we', fetchItemlessDiffPaths);
    expect(diffCalls).toEqual([42]);
    expect(refusals).toEqual([]);
    expect(planned).toEqual([{
      overlapScope: ['we:src/x.ts', 'we:src/y.ts'], itemNum: null, pr: 42, laneRef: 'some-hand-opened-branch',
      scope: ['we:src/x.ts', 'we:src/y.ts'], scopeSource: 'pr-diff',
      isConflict: false, body: null, headRefOid: null,
    }]);
  });

  it('an item-less PR whose own diff is ALSO empty still refuses `no-scope` — no fence at all is undispatchable', () => {
    const entries = [{ kind: 'fix', prNumber: 42, headRefName: 'some-hand-opened-branch' }];
    const { planned, refusals } = planFixesFromReconcile(entries, findItemStub, () => [], () => [], 'we', () => []);
    expect(planned).toEqual([]);
    expect(refusals).toEqual([{ pr: 42, kind: 'no-scope', why: expect.stringContaining('names no backlog item') }]);
  });

  it('an item-less PR never calls `findItemFn` at all — the resolver\'s own `laneRefItemNum` re-check finds nothing to look up', () => {
    const findCalls = [];
    const findItemSpy = (key) => { findCalls.push(key); return null; };
    const entries = [{ kind: 'fix', prNumber: 42, headRefName: 'some-hand-opened-branch' }];
    planFixesFromReconcile(entries, findItemSpy, () => [], () => [], 'we', () => ['src/x.ts']);
    expect(findCalls).toEqual([]);
  });

  it('refuses `no-scope` for an item the loader cannot resolve, or one with an empty scope, when the fallback ALSO finds nothing', () => {
    const entries = [{ kind: 'fix', prNumber: 99, headRefName: 'lane/9999-ghost' }];
    const { planned, refusals } = planFixesFromReconcile(entries, () => null, () => [], () => []);
    expect(planned).toEqual([]);
    expect(refusals).toEqual([{ pr: 99, kind: 'no-scope', why: expect.stringContaining('no declared scope') }]);
  });

  it('ignores non-`fix` entries entirely (a `review` entry is someone else\'s job)', () => {
    const { planned, refusals } = planFixesFromReconcile([{ kind: 'review', prNumber: 1, headRefName: 'lane/1-x' }], findItemStub, () => []);
    expect(planned).toEqual([]);
    expect(refusals).toEqual([]);
  });

  // #3634 — real root-cause fixtures: two PRs (#2210, #2220 on `lane/mechanical-dispatcher`) reported as
  // silently refused by reconcile-fix-dispatch despite clearly needing a fix. Both were independently
  // re-verified live on 2026-09-14 (see the function's own docblock for the full evidence) and turned out to be
  // TWO GENUINELY DIFFERENT shapes, not one shared regex bug:
  describe('#3634 — PR #2220-shaped: item number resolves to an epic with no scope of its own', () => {
    const epic3383 = { num: '3383', slug: 'a-background-mechanical-dispatcher-replaces-the-interactive', specPath: 'backlog/3383-x.md', scope: [] };
    const findEpicStub = (key) => (key === '3383' ? epic3383 : null);

    it('falls back to the PR\'s own changed files (we:-prefixed) instead of refusing `no-scope`', () => {
      const entries = [{ kind: 'fix', prNumber: 2220, headRefName: 'lane/3383-host-process-granularity', labels: ['review:changes', 'checking', 'merge-status:conflicting'] }];
      const calls = [];
      const resolveFallbackScope = (pr, itemNum) => {
        calls.push({ pr, itemNum });
        return ['we:scripts/operations/host-process-sample.mjs', 'we:scripts/operations/telemetry.mjs'];
      };
      const { planned, refusals } = planFixesFromReconcile(entries, findEpicStub, () => [], resolveFallbackScope);
      expect(refusals).toEqual([]);
      expect(calls).toEqual([{ pr: 2220, itemNum: '3383' }]);
      expect(planned).toEqual([{
        overlapScope: [], itemNum: '3383', pr: 2220, laneRef: 'lane/3383-host-process-granularity',
        scope: ['we:scripts/operations/host-process-sample.mjs', 'we:scripts/operations/telemetry.mjs'],
        scopeSource: 'pr-diff', isConflict: true, body: null, headRefOid: null,
      }]);
    });

    it('still refuses `no-scope` when the epic has no scope AND the PR-diff fallback also comes back empty', () => {
      const entries = [{ kind: 'fix', prNumber: 2220, headRefName: 'lane/3383-host-process-granularity' }];
      const { planned, refusals } = planFixesFromReconcile(entries, findEpicStub, () => [], () => []);
      expect(planned).toEqual([]);
      expect(refusals).toEqual([{ pr: 2220, kind: 'no-scope', why: expect.stringContaining('changed-file fallback found nothing') }]);
    });

    it('never even calls the fallback when the item already carries a real scope (no wasted IO)', () => {
      const calls = [];
      const entries = [{ kind: 'fix', prNumber: 1764, headRefName: 'lane/3438-wire-reconcile-pass' }];
      planFixesFromReconcile(entries, findItemStub, () => [], () => { calls.push(1); return ['we:should/not/be/used.mjs']; });
      expect(calls).toEqual([]);
    });

    it('isolates a THROWING fallback to a `scope-read-failed` refusal (retried next pass), not a crash of the whole pass', () => {
      // #x9fbg1x-live-incident — a throwing (or `null`-returning) fallback is UNAMBIGUOUS evidence the read
      // failed, never that the PR genuinely touched nothing; this refusal kind is now distinct from `no-scope`
      // so a reader (and the next tick's fresh read) can tell a transient `gh` failure apart from a durable one.
      const entries = [{ kind: 'fix', prNumber: 2220, headRefName: 'lane/3383-host-process-granularity' }];
      const { planned, refusals } = planFixesFromReconcile(entries, findEpicStub, () => [], () => { throw new Error('gh unreachable'); });
      expect(planned).toEqual([]);
      expect(refusals).toEqual([{ pr: 2220, kind: 'scope-read-failed', why: expect.stringContaining('read failed') }]);
    });
  });

  describe('#3634 review — fallback is gated on a RESOLVED item and filters hostile filenames', () => {
    const epic3383 = { num: '3383', slug: 's', specPath: 'backlog/3383-x.md', scope: [] };
    const findEpicStub = (key) => (key === '3383' ? epic3383 : null);

    it('refuses `no-scope` for an UNRESOLVABLE item even when the fallback has files, and never calls the fallback', () => {
      const calls = [];
      const entries = [{ kind: 'fix', prNumber: 99, headRefName: 'lane/9999-ghost' }];
      const { planned, refusals } = planFixesFromReconcile(entries, () => null, () => [], () => { calls.push(1); return ['we:some/file.mjs']; });
      expect(calls).toEqual([]);
      expect(planned).toEqual([]);
      expect(refusals).toEqual([{ pr: 99, kind: 'no-scope', why: expect.stringContaining('no declared scope') }]);
    });

    it('drops hostile PR-diff filenames from the fence instead of passing them into the brief', () => {
      const entries = [{ kind: 'fix', prNumber: 2220, headRefName: 'lane/3383-host-process-granularity' }];
      const fallback = () => ['we:ok/file.mjs', 'we:x,we:scripts', 'we:a b.md', 'we:../escape.mjs', 'we:dir/*.mjs', 'we:bad\nname.md', 'we:/abs.mjs'];
      const { planned, refusals } = planFixesFromReconcile(entries, findEpicStub, () => [], fallback);
      expect(refusals).toEqual([]);
      expect(planned[0].scope).toEqual(['we:ok/file.mjs']);
      expect(planned[0].scopeSource).toBe('pr-diff');
    });

    it('refuses `no-scope` when EVERY fallback filename is hostile', () => {
      const entries = [{ kind: 'fix', prNumber: 2220, headRefName: 'lane/3383-host-process-granularity' }];
      const { planned, refusals } = planFixesFromReconcile(entries, findEpicStub, () => [], () => ['we:x,we:scripts']);
      expect(planned).toEqual([]);
      expect(refusals).toEqual([{ pr: 2220, kind: 'no-scope', why: expect.stringContaining('changed-file fallback found nothing') }]);
    });

    it('isSafeFallbackScopeEntry accepts ordinary repo paths and rejects comma/space/control/`..`/glob/leading-slash', () => {
      for (const ok of ['we:scripts/conveyor/a-b_c.mjs', 'we:docs/x.v2.md', 'we:.github/workflows/ci.yml']) expect(isSafeFallbackScopeEntry(ok)).toBe(true);
      for (const bad of ['we:x,we:scripts', 'we:a b', 'we:a\tb', 'we:a\u0000b', 'we:a/../b', 'we:a/*.js', 'we:a/{b,c}', 'we:a/[b]', 'we:/abs', 'we:', '', null]) expect(isSafeFallbackScopeEntry(bad)).toBe(false);
    });
  });

  describe('#3634 — PR #2210-shaped: a `lane/file-<PR-reviewed>-...` branch — CONFIRMED NOT the same bug as #2220', () => {
    // #xmtbdgs multi-repo slice 6 — `no-item-num` is gone, so this shape is no longer hard-refused either; it
    // is item-less (2206 is never extracted as an item number — `lane/file-...` doesn't match the lane-ref
    // grammar at all) and now goes through the SAME PR-attribution path as any other item-less PR. The
    // #3634 lesson survives in a stronger form: `findItemFn` is STILL never consulted with "2206" (or anything
    // else) for this shape, so it can never be fooled into stamping the wrong item's number — there is simply
    // no item-number extraction attempted here at all any more.
    it('`lane/file-2206-review-findings` is attributed to the PR itself, never to backlog item #2206 (a real, unrelated card)', () => {
      const entries = [{ kind: 'fix', prNumber: 2210, headRefName: 'lane/file-2206-review-findings', labels: ['review:changes', 'checking', 'merge-status:conflicting'] }];
      const findCalls = [];
      const findItemSpy = (key) => { findCalls.push(key); return null; };
      const { planned, refusals } = planFixesFromReconcile(entries, findItemSpy, () => [], () => ['we:should/not/be/used.mjs'], 'we', () => ['scripts/file-review-findings.mjs']);
      expect(findCalls).toEqual([]); // never looked up "2206" — no item-number extraction is attempted at all
      expect(refusals).toEqual([]);
      expect(planned).toEqual([{
        overlapScope: ['we:scripts/file-review-findings.mjs'], itemNum: null, pr: 2210, laneRef: 'lane/file-2206-review-findings',
        scope: ['we:scripts/file-review-findings.mjs'], scopeSource: 'pr-diff',
        isConflict: true, body: null, headRefOid: null,
      }]);
    });
  });

  // #xcla4iv — the standard file-item-in-PR workflow: the card and the code that delivers it land in the SAME
  // PR, so `findItemFn` (which reads only `main`) misses it, but the PR's own diff carries the card. Live case:
  // `web-everything/web-everything` PR #2553 (branch `lane/xzi292i-stuck-pr-watch`) — the daemon refused it `no-scope`
  // on every tick despite the card's own real `scope:` frontmatter sitting right there in the diff.
  describe('#xcla4iv — an item whose card is filed IN this PR, not yet on `main`', () => {
    it('is dispatched with the card\'s own scope (read at the PR head), never refused `no-scope`', () => {
      const entries = [{ kind: 'fix', prNumber: 2553, headRefName: 'lane/xzi292i-stuck-pr-watch', headRefOid: 'deadbeef'.repeat(5) }];
      const diffCalls = [];
      const cardCalls = [];
      const fetchItemlessDiffPaths = (pr) => {
        diffCalls.push(pr);
        // the real PR #2553's full diff carries both files; this fixture lists both so the containment guard
        // (review findings, web-everything/web-everything#2573) doesn't spuriously drop a real, legitimately-in-diff
        // card-scope entry.
        return ['backlog/xzi292i-stuck-pr-watch-launch-a-diagnosis-only-inspection-agent-when.md', 'scripts/conveyor/stuck-pr-watch-core.mjs', 'scripts/conveyor/stuck-pr-watch.mjs'];
      };
      const resolveCardScopeAtRef = (path, ref) => {
        cardCalls.push({ path, ref });
        return ['we:scripts/conveyor/stuck-pr-watch-core.mjs', 'we:scripts/conveyor/stuck-pr-watch.mjs'];
      };
      const { planned, refusals } = planFixesFromReconcile(
        entries, () => null, () => [], () => [], 'we', fetchItemlessDiffPaths, resolveCardScopeAtRef,
      );
      expect(diffCalls).toEqual([2553]);
      expect(cardCalls).toEqual([{
        path: 'backlog/xzi292i-stuck-pr-watch-launch-a-diagnosis-only-inspection-agent-when.md',
        ref: 'deadbeef'.repeat(5),
      }]);
      expect(refusals).toEqual([]);
      expect(planned).toEqual([{
        overlapScope: ['we:backlog/xzi292i-stuck-pr-watch-launch-a-diagnosis-only-inspection-agent-when.md', 'we:scripts/conveyor/stuck-pr-watch-core.mjs', 'we:scripts/conveyor/stuck-pr-watch.mjs'], itemNum: 'xzi292i', pr: 2553, laneRef: 'lane/xzi292i-stuck-pr-watch',
        scope: ['we:scripts/conveyor/stuck-pr-watch-core.mjs', 'we:scripts/conveyor/stuck-pr-watch.mjs'],
        scopeSource: 'item', isConflict: false, body: null, headRefOid: 'deadbeef'.repeat(5),
      }]);
    });

    it('falls back to the PR\'s own (filtered) diff paths when the card itself declares no `scope:`', () => {
      const entries = [{ kind: 'fix', prNumber: 61, headRefName: 'lane/xabc123-new-thing', headRefOid: 'cafe'.repeat(10) }];
      const fetchItemlessDiffPaths = () => ['backlog/xabc123-new-thing.md', 'src/Thing.tsx', 'we:x,we:scripts'];
      const { planned, refusals } = planFixesFromReconcile(
        entries, () => null, () => [], () => [], 'we', fetchItemlessDiffPaths, () => [],
      );
      expect(refusals).toEqual([]);
      // the raw `we:x,we:scripts`-shaped hostile entry is dropped by `isSafeFallbackScopeEntry` here — the
      // SAME filtering the pre-existing item-with-empty-scope fallback already gets.
      expect(planned).toEqual([{
        overlapScope: ['we:backlog/xabc123-new-thing.md', 'we:src/Thing.tsx', 'we:we:x,we:scripts'], itemNum: 'xabc123', pr: 61, laneRef: 'lane/xabc123-new-thing',
        scope: ['we:backlog/xabc123-new-thing.md', 'we:src/Thing.tsx'],
        scopeSource: 'pr-diff', isConflict: false, body: null, headRefOid: 'cafe'.repeat(10),
      }]);
    });

    // Review findings (correctness + security, web-everything/web-everything#2573, at this file's own
    // `planFixesFromReconcile`:226/229) — the malicious-shaped repro from the security finding: a PR author
    // opens `lane/xevil01-innocuous-thing` and files a card in that SAME PR's diff whose OWN `scope:`
    // frontmatter declares a path-traversal entry. Before the fix, `item.scopeSource === 'card'` skipped
    // `isSafeFallbackScopeEntry` entirely (only `'diff'` was filtered), so both traversal entries reached
    // `planned[0].scope` untouched.
    it('SECURITY: a hostile card-scope entry (path traversal) filed in the PR\'s own diff is filtered, never reaches planned.scope', () => {
      const entries = [{ kind: 'fix', prNumber: 2222, headRefName: 'lane/xevil01-innocuous-thing', headRefOid: 'cafe'.repeat(10) }];
      const fetchItemlessDiffPaths = () => ['backlog/xevil01-innocuous-thing.md', 'scripts/legit.mjs'];
      const resolveCardScopeAtRef = () => ['we:../../.ssh/authorized_keys', 'we:../../../etc/passwd'];
      const { planned, refusals } = planFixesFromReconcile(
        entries, () => null, () => [], () => [], 'we', fetchItemlessDiffPaths, resolveCardScopeAtRef,
      );
      expect(refusals).toEqual([]);
      expect(planned).toHaveLength(1);
      expect(planned[0].scope).not.toContain('we:../../.ssh/authorized_keys');
      expect(planned[0].scope).not.toContain('we:../../../etc/passwd');
      // nothing safe survives the card, so it falls through to the PR's own (already-touched) diff paths —
      // never a looser fence than the PR's own footprint.
      expect(planned[0].scope).toEqual(['we:backlog/xevil01-innocuous-thing.md', 'we:scripts/legit.mjs']);
      expect(planned[0].scopeSource).toBe('pr-diff');
    });

    it('CORRECTNESS: a comma-smuggled card-scope entry is dropped, never widens the fence past what the PR actually touches', () => {
      const entries = [{ kind: 'fix', prNumber: 2223, headRefName: 'lane/xevil02-innocuous-thing', headRefOid: 'cafe'.repeat(10) }];
      const fetchItemlessDiffPaths = () => ['backlog/xevil02-innocuous-thing.md', 'scripts/legit.mjs'];
      const resolveCardScopeAtRef = () => ['we:scripts/legit.mjs', 'we:x,we:evil/anything'];
      const { planned, refusals } = planFixesFromReconcile(
        entries, () => null, () => [], () => [], 'we', fetchItemlessDiffPaths, resolveCardScopeAtRef,
      );
      expect(refusals).toEqual([]);
      expect(planned[0].scope).toEqual(['we:scripts/legit.mjs']);
    });

    it('#x9fbg1x-live-incident — a GENUINE ghost item number, no matching card anywhere in the diff, now fences off the PR\'s OWN real diff (never stamping the unresolvable id) instead of refusing outright', () => {
      // Converged with the item-less/#xcla4iv precedent (web-everything/web-everything#2779): an item number that
      // resolves nowhere AND has no card in the diff is exactly as fence-able as a PR with no item name at all —
      // this used to discard `resolvePrWorkUnit`'s own `attribution:'pr'` scope and refuse `no-scope` outright.
      const entries = [{ kind: 'fix', prNumber: 99, headRefName: 'lane/9999-ghost' }];
      const cardCalls = [];
      const { planned, refusals } = planFixesFromReconcile(
        entries, () => null, () => [], () => [], 'we',
        () => ['scripts/unrelated.mjs'], // some diff, but no `backlog/9999-*.md` in it
        (path, ref) => { cardCalls.push({ path, ref }); return ['we:should/not/be/used.mjs']; },
      );
      expect(cardCalls).toEqual([]); // never even attempted — no candidate card path found
      expect(refusals).toEqual([]);
      expect(planned).toEqual([{
        overlapScope: ['we:scripts/unrelated.mjs'], itemNum: null, pr: 99, laneRef: 'lane/9999-ghost', scope: ['we:scripts/unrelated.mjs'],
        scopeSource: 'pr-diff', isConflict: false, body: null, headRefOid: null,
      }]);
    });

    it('#x9fbg1x-live-incident — a genuine ghost item number whose diff is ALSO empty still refuses `no-scope`', () => {
      const entries = [{ kind: 'fix', prNumber: 100, headRefName: 'lane/10000-ghost' }];
      const { planned, refusals } = planFixesFromReconcile(
        entries, () => null, () => [], () => [], 'we', () => [], () => [],
      );
      expect(planned).toEqual([]);
      expect(refusals).toEqual([{ pr: 100, kind: 'no-scope', why: expect.stringContaining('no declared scope') }]);
    });

    it('#x9fbg1x-live-incident — trusts `entry.files` (the shared PR-list snapshot) over a live diff read, and never calls the live read at all when present', () => {
      const entries = [{ kind: 'fix', prNumber: 2779, headRefName: 'lane/x9fbg1x-bg-isolation-scope', files: ['.claude/settings.json', 'scripts/conveyor/reconcile-core.mjs'] }];
      const diffCalls = [];
      const { planned, refusals } = planFixesFromReconcile(
        entries, () => null, () => [], () => [], 'we',
        () => { diffCalls.push(1); return ['should/not/be/used.mjs']; },
      );
      expect(diffCalls).toEqual([]); // entry.files short-circuits the live read entirely
      expect(refusals).toEqual([]);
      expect(planned[0].scope).toEqual(['we:.claude/settings.json', 'we:scripts/conveyor/reconcile-core.mjs']);
      expect(planned[0].itemNum).toBeNull();
    });

    it('#x9fbg1x-live-incident — a fallback read that FAILS (throws) refuses `scope-read-failed`, never a durable `no-scope`, for the ghost-item path', () => {
      const entries = [{ kind: 'fix', prNumber: 101, headRefName: 'lane/10001-ghost' }];
      const { planned, refusals } = planFixesFromReconcile(
        entries, () => null, () => [], () => [], 'we', () => { throw new Error('rate limited'); }, () => [],
      );
      expect(planned).toEqual([]);
      expect(refusals).toEqual([{ pr: 101, kind: 'scope-read-failed', why: expect.stringContaining('read failed') }]);
    });
  });
});

describe('fetchPrDiffScope — #3634\'s real fallback-scope reader', () => {
  it('reduces `gh pr diff <pr> --name-only` to a `we:`-prefixed path list', () => {
    const calls = [];
    const exec = (file, argv, opts) => {
      calls.push({ file, argv, cwd: opts?.cwd });
      return 'scripts/operations/host-process-sample.mjs\nscripts/operations/telemetry.mjs\n';
    };
    expect(fetchPrDiffScope(2220, { exec, root: '/repo' })).toEqual([
      'we:scripts/operations/host-process-sample.mjs', 'we:scripts/operations/telemetry.mjs',
    ]);
    expect(calls).toEqual([{ file: 'gh', argv: ['pr', 'diff', '2220', '--name-only'], cwd: '/repo' }]);
  });

  it('pins the `gh` call to the given repo with `--repo` (the multi-repo guard requires it)', () => {
    const calls = [];
    const exec = (file, argv) => { calls.push(argv); return 'a.mjs\n'; };
    fetchPrDiffScope(7, { exec, root: '/repo', repo: 'owner/name' });
    expect(calls).toEqual([['pr', 'diff', '7', '--name-only', '--repo', 'owner/name']]);
  });

  it('drops blank lines (a trailing newline must not become an empty `we:` path)', () => {
    const exec = () => 'one/file.mjs\n\n\n';
    expect(fetchPrDiffScope(1, { exec, root: '/repo' })).toEqual(['we:one/file.mjs']);
  });

  it('fails soft to `null` on any `gh` failure — never throws the whole pass over one bad read (#x9fbg1x-live-incident: `null` is distinct from a genuinely empty `[]`, so a caller can tell "the read broke" apart from "this PR truly changed nothing")', () => {
    const exec = () => { throw new Error('gh: PR not found'); };
    expect(fetchPrDiffScope(404, { exec, root: '/repo' })).toBeNull();
  });
});

// #xmtbdgs multi-repo slice 6 — `fetchPrDiffScope` is now a one-line wrapper over this un-prefixed read.
describe('fetchPrDiffPaths — the un-prefixed read `resolvePrWorkUnit`\'s own `fetchDiffPaths` contract wants', () => {
  it('returns raw, un-prefixed paths (no repo tag added)', () => {
    const exec = () => 'src/a.ts\nsrc/b.ts\n';
    expect(fetchPrDiffPaths(49, { exec, root: '/repo' })).toEqual(['src/a.ts', 'src/b.ts']);
  });

  it('fails soft to `null` on any `gh` failure (#x9fbg1x-live-incident — see fetchPrDiffScope\'s own updated test)', () => {
    const exec = () => { throw new Error('gh: PR not found'); };
    expect(fetchPrDiffPaths(404, { exec, root: '/repo' })).toBeNull();
  });
});

// PR #3794 live incident — `gh pr diff` answers HTTP 406 `PullRequest.diff too_large` past 300 files.
describe('fetchPrDiffPaths — 406 too_large falls back to the paginated file-list API (PR #3794)', () => {
  const tooLarge = () => Object.assign(new Error('gh failed'), { stderr: 'could not find pull request diff: HTTP 406: Sorry, the diff exceeded the maximum number of files (300).\nPullRequest.diff too_large' });
  const execFor = (handlers) => (cmd, argv) => {
    const key = argv.slice(0, 2).join(' ');
    const h = handlers[key];
    if (!h) throw new Error(`unexpected ${key}`);
    return typeof h === 'function' ? h(argv) : h;
  };
  // Endpoint-faithful gh: answers with GitHub's real JSON body and applies the caller's own `--jq` through real jq,
  // so a test judges what the endpoint answered, not the argv shape the caller happened to use.
  const jqOut = (body, argv) => {
    const i = argv.indexOf('--jq');
    if (i < 0) return `${JSON.stringify(body)}\n`;
    const r = spawnSync('jq', ['-r', argv[i + 1]], { input: JSON.stringify(body), encoding: 'utf8' });
    if (r.status !== 0) throw Object.assign(new Error('gh: jq failed'), { stderr: r.stderr });
    return r.stdout;
  };
  const entries = (names) => names.map((filename) => ({ filename, status: 'modified' }));
  /** `compare`/`pulls`: an Error (thrown), a filename array (wrapped as GitHub's body), or a raw body (object/array). */
  const runApi = ({ compare, pulls }) => {
    const seen = [];
    const exec = (cmd, argv) => {
      if (argv[0] === 'pr' && argv[1] === 'diff') throw tooLarge();
      if (argv[0] === 'pr' && argv[1] === 'view') return jqOut({ baseRefName: 'main', headRefOid: 'abc123' }, argv);
      const ep = argv.find((a) => a.startsWith('repos/'));
      const isCompare = ep.includes('/compare/');
      seen.push(isCompare ? 'compare' : 'pulls');
      const h = isCompare ? compare : pulls;
      if (h instanceof Error || h === undefined) throw h ?? new Error(`unexpected ${ep}`);
      const names = Array.isArray(h) && h.every((s) => typeof s === 'string');
      const body = names ? (isCompare ? { files: entries(h) } : entries(h)) : h;
      return jqOut(body, argv);
    };
    let result; let err;
    try { result = fetchPrDiffPaths(3881, { exec, root: '/repo' }); } catch (e) { err = e; }
    return { result, err, seen };
  };

  it('classifies the 406 text', () => {
    expect(isDiffTooLargeError(tooLarge())).toBe(true);
    expect(isDiffTooLargeError(new Error('gh: PR not found'))).toBe(false);
  });

  it('reads compare/<base>...<head> (live base) when the diff is too large', () => {
    const seen = [];
    const exec = (cmd, argv) => {
      if (argv[1] === 'diff') throw tooLarge();
      if (argv[1] === 'view') return jqOut({ baseRefName: 'main', headRefOid: 'abc123' }, argv);
      seen.push(argv.find((a) => a.startsWith('repos/')));
      return jqOut({ files: entries(['a.md', 'b.md', 'a.md']) }, argv);
    };
    expect(fetchPrDiffPaths(3794, { exec, root: '/repo' })).toEqual(['a.md', 'b.md']);
    expect(seen).toEqual(['repos/{owner}/{repo}/compare/main...abc123']);
  });

  it('falls back to pulls/<n>/files when compare is unavailable', () => {
    const exec = execFor({
      'pr diff': () => { throw tooLarge(); },
      'pr view': () => { throw new Error('boom'); },
      'api --paginate': (argv) => { expect(argv.find((a) => a.startsWith('repos/'))).toMatch(/pulls\/3794\/files/); return 'x.ts\n'; },
    });
    expect(fetchPrDiffPaths(3794, { exec, root: '/repo' })).toEqual(['x.ts']);
  });

  // PR #3881 review (CONFIRMED correctness, block): GitHub's compare endpoint lists at most 300 changed files, so a
  // 300-path compare answer may be a silently truncated scope. It must fall through to pulls/<n>/files (cap 3000).
  describe('compare file cap (300) and pulls/files cap (3000) — never return a truncated scope', () => {
    const paths = (n, prefix = 'f') => Array.from({ length: n }, (_, i) => `${prefix}${i}.md`);
    const run = runApi;

    it('trusts a compare answer just under the cap (299 files) without calling pulls/files', () => {
      const { result, seen } = run({ compare: paths(299) });
      expect(result).toHaveLength(299);
      expect(seen).toEqual(['compare']);
    });

    it('treats exactly 300 compare files as possibly truncated and reads pulls/files instead', () => {
      const { result, seen } = run({ compare: paths(300), pulls: paths(450, 'p') });
      expect(seen).toEqual(['compare', 'pulls']);
      expect(result).toHaveLength(450);
      expect(result[0]).toBe('p0.md');
    });

    it('treats more than 300 compare files as possibly truncated and reads pulls/files instead', () => {
      const { result, seen } = run({ compare: paths(305), pulls: paths(320, 'p') });
      expect(seen).toEqual(['compare', 'pulls']);
      expect(result).toHaveLength(320);
    });

    // The operator ruling's own regression shape (PR #3881): a 301-file PR whose compare answer is GitHub's 300-path
    // cap and whose pulls/files answer is complete — the scope must be all 301 paths, never the capped 300.
    it('falls back when compare reaches its 300-file cap (301-file PR → all 301 paths)', () => {
      const all = Array.from({ length: 301 }, (_, i) => `f${i}.md`);
      const { result, seen } = run({ compare: all.slice(0, 300), pulls: all });
      expect(seen).toEqual(['compare', 'pulls']);
      expect(result).toEqual(all);
    });

    it('refuses permanently (never a partial 300-file scope) when compare is capped and pulls/files fails', () => {
      const { result, err, seen } = run({ compare: paths(300), pulls: new Error('boom') });
      expect(seen).toEqual(['compare', 'pulls']);
      expect(result).toBeUndefined();
      expect(err).toBeInstanceOf(PermanentScopeReadError);
    });

    it('accepts pulls/files just under its 3000 cap (2999 files)', () => {
      const { result } = run({ compare: paths(300), pulls: paths(2999, 'p') });
      expect(result).toHaveLength(2999);
    });

    it('refuses permanently when pulls/files itself reaches the 3000 cap (possibly truncated)', () => {
      const { result, err } = run({ compare: paths(300), pulls: paths(3000, 'p') });
      expect(result).toBeUndefined();
      expect(err).toBeInstanceOf(PermanentScopeReadError);
    });

    it('refuses permanently when pulls/files returns more than the cap', () => {
      const { err } = run({ compare: paths(300), pulls: paths(3200, 'p') });
      expect(err).toBeInstanceOf(PermanentScopeReadError);
    });

    it('refuses permanently when compare is unavailable and pulls/files is capped', () => {
      const { err, seen } = run({ compare: new Error('404'), pulls: paths(3000, 'p') });
      expect(seen).toEqual(['compare', 'pulls']);
      expect(err).toBeInstanceOf(PermanentScopeReadError);
    });
  });

  // PR #3881 operator ruling (block, rung 2): the compare branch returned before pulls/files on ANY answer under 300
  // paths — including one that is not a complete file list at all (no `files` array, a nameless entry, or a capped
  // list that de-duplicated under 300). Only a provably complete compare answer may return before pulls/files.
  describe('compare answer completeness — only a provably complete compare list returns before pulls/files', () => {
    const run = runApi;

    it('returns a complete compare list (under the cap) without calling pulls/files', () => {
      const { result, seen } = run({ compare: { ahead_by: 2, files: entries(['a.md', 'b.md']) } });
      expect(result).toEqual(['a.md', 'b.md']);
      expect(seen).toEqual(['compare']);
    });

    it('falls through to pulls/files when the compare answer carries no `files` array (never an empty "complete" scope)', () => {
      const { result, seen } = run({ compare: { ahead_by: 400, behind_by: 0 }, pulls: entries(['a.md', 'b.md']) });
      expect(seen).toEqual(['compare', 'pulls']);
      expect(result).toEqual(['a.md', 'b.md']);
    });

    it('falls through to pulls/files when the compare `files` field is null', () => {
      const { result, seen } = run({ compare: { ahead_by: 400, files: null }, pulls: entries(['a.md']) });
      expect(seen).toEqual(['compare', 'pulls']);
      expect(result).toEqual(['a.md']);
    });

    it('falls through to pulls/files when a compare entry has no filename (a malformed list is not a complete one)', () => {
      const { result, seen } = run({ compare: { files: [{ filename: 'a.md' }, { status: 'modified' }] }, pulls: entries(['a.md', 'b.md']) });
      expect(seen).toEqual(['compare', 'pulls']);
      expect(result).toEqual(['a.md', 'b.md']);
    });

    it('judges the 300 cap on the RAW entry count, not on the de-duplicated path count', () => {
      const raw = [...Array.from({ length: 299 }, (_, i) => `f${i}.md`), 'f0.md'];
      const all = Array.from({ length: 320 }, (_, i) => `f${i}.md`);
      const { result, seen } = run({ compare: { files: entries(raw) }, pulls: entries(all) });
      expect(seen).toEqual(['compare', 'pulls']);
      expect(result).toEqual(all);
    });

    it('refuses permanently when the compare answer has no `files` array and pulls/files fails', () => {
      const { result, err } = run({ compare: { ahead_by: 400 }, pulls: new Error('gh: HTTP 502') });
      expect(result).toBeUndefined();
      expect(err).toBeInstanceOf(PermanentScopeReadError);
    });
  });

  it('throws a PERMANENT error (never plain null/transient) when every endpoint fails', () => {
    const exec = () => { throw tooLarge(); };
    let err;
    try { fetchPrDiffPaths(3794, { exec, root: '/repo' }); } catch (e) { err = e; }
    expect(err).toBeInstanceOf(PermanentScopeReadError);
    expect(err.permanent).toBe(true);
  });

  it('planFixesFromReconcile refuses a permanent read `scope-too-large`, not `scope-read-failed`', () => {
    const entry = { kind: 'fix', prNumber: 3794, headRefName: 'lane/prepare-main-protection', labels: [] };
    const { planned, refusals } = planFixesFromReconcile([entry], () => null, () => [], () => [], 'we', () => { throw new PermanentScopeReadError('too big'); });
    expect(planned).toEqual([]);
    expect(refusals).toEqual([{ pr: 3794, kind: 'scope-too-large', why: expect.stringContaining('not retried as transient') }]);
  });
});

// #xcla4iv — reads one backlog card's own committed `scope:` frontmatter at a specific ref (a PR's head),
// for the "card filed IN this PR" population `resolvePrWorkUnit`'s own docblock describes.
describe('fetchCardScopeAtRef — #xcla4iv\'s real card-scope reader', () => {
  const toBase64 = (s) => Buffer.from(s, 'utf8').toString('base64');

  it('decodes the `gh api .../contents` response and reads the card\'s `scope:` frontmatter', () => {
    const calls = [];
    const exec = (file, argv, opts) => {
      calls.push({ file, argv, cwd: opts?.cwd });
      return toBase64('---\nscope: ["we:a.mjs", "we:b.mjs"]\n---\nbody text');
    };
    const scope = fetchCardScopeAtRef('backlog/xzi292i-x.md', 'deadbeef'.repeat(5), { exec, root: '/repo' });
    expect(scope).toEqual(['we:a.mjs', 'we:b.mjs']);
    expect(calls).toEqual([{
      file: 'gh',
      argv: ['api', '--method', 'GET', `repos/{owner}/{repo}/contents/backlog/xzi292i-x.md?ref=${'deadbeef'.repeat(5)}`, '--jq', '.content'],
      cwd: '/repo',
    }]);
  });

  it('embeds an explicit `owner/name` repo slug directly (no `--repo` flag exists for `gh api`)', () => {
    const calls = [];
    const exec = (file, argv) => { calls.push(argv); return toBase64('---\nscope: ["plateau:x.tsx"]\n---\n'); };
    fetchCardScopeAtRef('backlog/xabc-x.md', 'sha1', { exec, root: '/repo', repo: 'plateauapp/plateau-app' });
    expect(calls).toEqual([['api', '--method', 'GET', 'repos/plateauapp/plateau-app/contents/backlog/xabc-x.md?ref=sha1', '--jq', '.content']]);
  });

  it('returns `[]` when the card declares no `scope:` at all (falls back to the diff, one level up)', () => {
    const exec = () => toBase64('---\nkind: story\n---\nno scope here');
    expect(fetchCardScopeAtRef('backlog/x.md', 'sha', { exec, root: '/repo' })).toEqual([]);
  });

  it('fails soft to `[]` on any `gh` failure — never throws the whole pass over one bad read', () => {
    const exec = () => { throw new Error('gh: not found'); };
    expect(fetchCardScopeAtRef('backlog/x.md', 'sha', { exec, root: '/repo' })).toEqual([]);
  });

  it('fails soft to `[]` on malformed base64/frontmatter rather than throwing', () => {
    const exec = () => 'not-valid-base64!!!';
    expect(fetchCardScopeAtRef('backlog/x.md', 'sha', { exec, root: '/repo' })).toEqual([]);
  });
});

describe('freeLaneNumbers', () => {
  it('parses lane ids out of `lane-pool.mjs list --acquirable --json` path output', () => {
    const calls = [];
    const exec = (file, argv) => {
      calls.push({ file, argv });
      return JSON.stringify(['/lanes/web-everything/lane-9', '/lanes/web-everything/lane-2', '/lanes/web-everything/lane-14']);
    };
    expect(freeLaneNumbers({ exec, root: '/repo' })).toEqual([2, 9, 14]);
    expect(calls).toHaveLength(1);
    expect(calls[0].file).toBe('node');
    expect(calls[0].argv).toEqual(['/repo/scripts/lane-pool.mjs', 'list', '--acquirable', '--json']);
  });

  it('fails soft to an empty list rather than throwing (a `gh`/pool hiccup must not crash the whole pass)', () => {
    const exec = () => { throw new Error('pool unreachable'); };
    expect(freeLaneNumbers({ exec, root: '/repo' })).toEqual([]);
  });

  // #x33jgwt multi-repo slice 5 — a sibling repo's fix dispatch must pop lanes from ITS OWN pool, never WE's.
  it('passes `--repo=<lanePoolRepo>` through to lane-pool.mjs when given a sibling repo\'s lane pool', () => {
    const calls = [];
    const exec = (file, argv) => { calls.push({ file, argv }); return JSON.stringify(['/lanes/plateau-app/lane-3']); };
    expect(freeLaneNumbers({ exec, root: '/repo', lanePoolRepo: '/home/test/workspace/plateau-app' })).toEqual([3]);
    expect(calls[0].argv).toEqual([
      '/repo/scripts/lane-pool.mjs', 'list', '--acquirable', '--json', '--repo=/home/test/workspace/plateau-app',
    ]);
  });
});

describe('dispatchFix — permission preparation never blocks a dispatch (PR #3990 review)', () => {
  it('still spawns exactly once when grantConflictHelper THROWS (a failing settings write must not abort the fix)', () => {
    const calls = [];
    const grantConflictHelper = vi.fn(() => { throw new Error('EACCES: settings.local.json is read-only'); });
    const result = dispatchFix(
      { itemNum: '3438', pr: 1764, laneRef: 'lane/3438-wire-reconcile-pass', scope: ['we:scripts/conveyor/reconcile-fix-dispatch.mjs'], lane: 9 },
      {
        root: '/repo',
        grantConflictHelper,
        readBrief: () => REAL_TEMPLATE_STUB,
        mintSessionId: () => '22222222-2222-4222-8222-222222222222',
        spawnAgent: (argv, opts) => { calls.push({ argv, opts }); return ''; },
      },
    );
    expect(grantConflictHelper).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(1);
    expect(calls[0].opts.cwd).toBe(dispatchSessionCwd('22222222-2222-4222-8222-222222222222', { root: '/repo' }));
    expect(result.sessionId).toBe('22222222-2222-4222-8222-222222222222');
  });
});

describe('dispatchFix — the DEFAULT repair-helper grants really land on disk', () => {
  // Every other dispatchFix test injects a mock `grantConflictHelper`, so dropping the default grant — or letting
  // the later default `isolateSession` write clobber it — would leave them all green while every fixer hit the
  // permission wall. This one runs the real defaults against a real tmpdir and reads the file back.
  const dispatchIntoTmp = async (seed, wrapFix = false) => {
    const { mkdtempSync, mkdirSync, readFileSync, writeFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const scratch = mkdtempSync(join(tmpdir(), 'fix-helper-grant-'));
    const sessionId = '33333333-3333-4333-8333-333333333333';
    const cwd = join(scratch, sessionId);
    if (seed) { mkdirSync(join(cwd, '.claude'), { recursive: true }); writeFileSync(join(cwd, '.claude', 'settings.local.json'), seed); }
    const calls = [];
    const captureLaunch = (argv, opts) => {
      const settings = JSON.parse(readFileSync(join(cwd, '.claude', 'settings.local.json'), 'utf8'));
      calls.push({ argv, opts, settings });
      return '';
    };
    dispatchFix(
      { itemNum: '3438', pr: 1764, laneRef: 'lane/3438-wire-reconcile-pass', scope: ['we:scripts/conveyor/reconcile-fix-dispatch.mjs'], lane: 9 },
      {
        root: '/repo',
        readBrief: () => REAL_TEMPLATE_STUB,
        mintSessionId: () => sessionId,
        sessionCwdFor: () => cwd,
        // The default would grant trust in the operator's real `~/.claude.json`; only the mkdir is wanted here.
        ensureSessionCwd: (d) => { mkdirSync(d, { recursive: true }); return d; },
        resolveSettingsEnv: () => null,
        wrapFix,
        spawnAgent: captureLaunch,
        launchWrapped: ({ bgArgv, cwd }) => { captureLaunch(bgArgv, { cwd }); return { handle: 'pid:123' }; },
        // `grantConflictHelper` and `isolateSession` are deliberately NOT injected: the real defaults run.
      },
    );
    return { scratch, cwd, calls };
  };

  it.each([false, true])('grants both helpers before launch and preserves them through isolation (wrapped=%s)', async (wrapFix) => {
    const { rmSync, readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { scratch, cwd, calls } = await dispatchIntoTmp(undefined, wrapFix);
    try {
      const settings = JSON.parse(readFileSync(join(cwd, '.claude', 'settings.local.json'), 'utf8'));
      expect(settings.permissions.allow).toEqual(expect.arrayContaining([
        'Bash(node /repo/scripts/conveyor/resolve-conflict.mjs:*)',
        'Bash(node "/repo/scripts/conveyor/resolve-conflict.mjs":*)',
        'Bash(node /repo/scripts/conveyor/rearm-review.mjs:*)',
        'Bash(node "/repo/scripts/conveyor/rearm-review.mjs":*)',
      ]));
      expect(settings.worktree).toEqual({ bgIsolation: 'none' });
      expect(calls).toHaveLength(1);
      expect(calls[0].opts.cwd).toBe(cwd);
      expect(calls[0].settings).toEqual(settings);
      expect(settings.permissions.allow).not.toContain('Bash(node:*)');
      expect(settings.permissions.allow).not.toContain('Bash(*)');
    } finally { rmSync(scratch, { recursive: true, force: true }); }
  });

  it('keeps rules and env already in the file, adding the helper rules exactly once', async () => {
    const { rmSync, readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const seed = JSON.stringify({ permissions: { allow: ['Bash(echo ok:*)', 'Bash(node /repo/scripts/conveyor/rearm-review.mjs:*)'] }, env: { KEEP: '1' } });
    const { scratch, cwd } = await dispatchIntoTmp(seed);
    try {
      const settings = JSON.parse(readFileSync(join(cwd, '.claude', 'settings.local.json'), 'utf8'));
      expect(settings.permissions.allow).toContain('Bash(echo ok:*)');
      expect(settings.permissions.allow.filter((r) => r.includes('resolve-conflict.mjs'))).toHaveLength(2);
      expect(settings.permissions.allow.filter((r) => r.includes('rearm-review.mjs'))).toHaveLength(2);
      expect(settings.env).toEqual({ KEEP: '1' });
    } finally { rmSync(scratch, { recursive: true, force: true }); }
  });
});

describe('tryResumeRoundFix — migrate legacy repair-helper permissions before resuming', () => {
  it('adds the hand-back grant to legacy settings before resume, preserving settings on repeated rounds', async () => {
    const { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const scratch = mkdtempSync(join(tmpdir(), 'fix-round-helper-grant-'));
    const cwd = join(scratch, 'previous-fixer');
    const path = join(cwd, '.claude', 'settings.local.json');
    const sessionId = '33333333-3333-4333-8333-333333333333';
    const head = 'a'.repeat(40);
    const oldAllow = [
      'Bash(echo ok:*)',
      'Bash(node /repo/scripts/conveyor/resolve-conflict.mjs:*)',
      'Bash(node "/repo/scripts/conveyor/resolve-conflict.mjs":*)',
    ];
    mkdirSync(join(cwd, '.claude'), { recursive: true });
    writeFileSync(path, JSON.stringify({
      permissions: { allow: oldAllow, deny: ['Bash(rm:*)'], additionalDirectories: ['/lanes/lane-4'] },
      env: { KEEP: '1' },
    }));
    const resume = vi.fn(() => {
      // Observe the actual file at the launch boundary, after the real isolation/hooks refresh.
      const settings = JSON.parse(readFileSync(path, 'utf8'));
      expect(settings.permissions.allow).toEqual([...oldAllow,
        'Bash(node /repo/scripts/conveyor/rearm-review.mjs:*)',
        'Bash(node "/repo/scripts/conveyor/rearm-review.mjs":*)',
      ]);
      expect(settings.permissions.deny).toEqual(['Bash(rm:*)']);
      expect(settings.permissions.additionalDirectories).toEqual(['/lanes/lane-4']);
      expect(settings.env).toEqual({ KEEP: '1' });
      expect(settings.worktree).toEqual({ bgIsolation: 'none' });
      expect(settings.hooks.PreToolUse.length).toBeGreaterThan(0);
      const bash = settings.hooks.PreToolUse.find((group) => group.matcher === 'Bash');
      expect(bash.hooks[0].command).toContain('node "$launcher" scripts/guard-bash.mjs;');
      return { resumed: true, result: { sessionId } };
    });
    // Seed the committed pinned-launcher shape without depending on host .claude/settings.json.
    const repoRoot = join(scratch, 'repo');
    const repoSettingsPath = join(repoRoot, '.claude', 'settings.json');
    mkdirSync(join(repoRoot, '.claude'), { recursive: true });
    writeFileSync(repoSettingsPath, JSON.stringify({ hooks: { PreToolUse: [{
      matcher: 'Bash',
      hooks: [{ type: 'command', command: "sh -c 'launcher=\"$HOME/workspace/.guard-main/scripts/hooks/run-pinned-guard.mjs\"; [ -f \"$launcher\" ] || { echo \"Pinned guard: dedicated clone launcher missing; run scripts/hooks/sync-guard-clone.mjs\" >&2; exit 2; }; node \"$launcher\" scripts/guard-bash.mjs; code=$?; [ \"$code\" -eq 0 ] || exit 2'" }],
    }] } }));
    const readHooks = vi.fn(readFileSync);
    // Keep the real default isolateSession and permission refresh at the resume boundary.
    const isolation = await import('../../lib/dispatch-bg-isolation.mjs');
    const realIsolate = isolation.isolateDispatchSession;
    const isolate = vi.spyOn(isolation, 'isolateDispatchSession').mockImplementation((cwd) => realIsolate(cwd, {
      ensureHooks: (options) => isolation.ensureDispatchGuardHooks({ ...options, repoRoot, readFile: readHooks }),
    }));
    const planned = { pr: 5931, itemNum: null, attempts: 1, headRefOid: head, baseRefName: 'main', scope: ['we:x'] };
    const options = {
      root: '/repo', scratchRoot: scratch, realpath: (p) => p, wrapFix: false,
      fixSettings: { resumeAcrossRounds: 'on', strongerModelFromRound: 3 },
      readHistoryInputs: () => null, postNotice: () => false, resume,
      readInputs: () => ({
        prior: { sessionId, name: 'fix-5931', state: 'done', cwd },
        job: { template: 'bg', respawnFlags: ['--model', 'sonnet'] }, transcript: true,
        lane: { lane: 4, path: '/lanes/lane-4', held: 'free', head, sessionHead: head },
        base: { rebased: false },
      }),
    };
    try {
      const before = readFileSync(path, 'utf8');
      expect(tryResumeRoundFix(planned, { ...options, dryRun: true }).decision.resume).toBe(true);
      expect(tryResumeRoundFix({ ...planned, attempts: 0 }, options).resumed).toBe(false);
      expect(readFileSync(path, 'utf8')).toBe(before);
      expect(resume).not.toHaveBeenCalled();
      // Do not inject isolateSession: a mock would hide the missing default permission refresh.
      expect(tryResumeRoundFix(planned, options).resumed).toBe(true);
      expect(tryResumeRoundFix(planned, options).resumed).toBe(true);
      expect(resume).toHaveBeenCalledTimes(2);
      expect(readHooks).toHaveBeenCalledWith(repoSettingsPath, 'utf8');
      const shim = await import('../../lib/gh-app-shim.mjs');
      const grant = vi.spyOn(shim, 'ensureSettingsFilePermissions');
      try {
        for (const fails of [
          () => ({ ok: false, reason: 'write-failed' }),
          () => { throw new Error('EACCES'); },
        ]) {
          grant.mockImplementation(fails);
          const beforeFailure = readFileSync(path, 'utf8');
          const result = tryResumeRoundFix(planned, options);
          expect(result.resumed).toBe(false);
          expect(result.resumeAttempt).toMatchObject({ attempted: false, refused: 'guard-hooks-unwritten' });
          expect(readFileSync(path, 'utf8')).toBe(beforeFailure);
          expect(resume).toHaveBeenCalledTimes(2);
        }
      } finally { grant.mockRestore(); }
    } finally { isolate.mockRestore(); rmSync(scratch, { recursive: true, force: true }); }
  });
});

describe('dispatchFix — the composition: plan → fill → mint → spawn', () => {
  it('spawns exactly once, with a freshly minted session id, the assigned lane, and the filled brief as the prompt', () => {
    const calls = [];
    const grantConflictHelper = vi.fn();
    const result = dispatchFix(
      { itemNum: '3438', pr: 1764, laneRef: 'lane/3438-wire-reconcile-pass', scope: ['we:scripts/conveyor/reconcile-fix-dispatch.mjs'], lane: 9 },
      {
        root: '/repo',
        grantConflictHelper,
        readBrief: () => REAL_TEMPLATE_STUB,
        mintSessionId: () => '11111111-1111-4111-8111-111111111111',
        spawnAgent: (argv, opts) => { calls.push({ argv, opts }); return ''; },
      },
    );

    expect(grantConflictHelper).toHaveBeenCalledWith(calls[0].opts.cwd);
    expect(calls).toHaveLength(1);
    // #4174 — cwd is a scratch directory outside `root`, never `root` itself.
    expect(calls[0].opts).toEqual({ cwd: dispatchSessionCwd('11111111-1111-4111-8111-111111111111', { root: '/repo' }) });
    expect(calls[0].argv).toEqual([
      // #3331 — no `--session-id`: `claude --bg` discards it and assigns its own id.
      '--bg',
      '-n', 'fix-1764',
      // xgqz204 — the worker marker always rides `--settings` (a `--bg` session never sees ambient env).
      '--settings', JSON.stringify({ env: { WE_CONVEYOR_WORKER: '1' }, worktree: { bgIsolation: 'none' } }),
      // #3606 — the standing-identity system prompt, without which a correctly-filled brief reads as an
      // unfilled template and the agent self-aborts (live 3/3: fix-2127/fix-2130/fix-2003).
      '--append-system-prompt-file', DISPATCHED_AGENT_SYSTEM_PROMPT_FILE,
      // Direct-exec routing uses configured Sonnet on the final Claude repair rung, even for critical scope.
      '--effort', 'high', '--model', 'sonnet',
      `${NO_PROMPT_COMMAND_RULES}\n\nYou are the repair executor. Apply the changes yourself.\n\n` + '# fix brief for 1764 (item 3438)\n'
      + 'acquire: node scripts/lane-pool.mjs acquire --lane=9 --session=fix-1764 '
      + '--scope=we:scripts/conveyor/reconcile-fix-dispatch.mjs --base=lane/3438-wire-reconcile-pass\n'
      + 'this brief documents {{LIKE_THIS}} as an example convention, not a real token',
    ]);

    expect(result.sessionId).toBe('11111111-1111-4111-8111-111111111111');
    expect(result.sessionSlug).toBe('fix-1764');
    expect(result.pr).toBe(1764);
    expect(result.itemNum).toBe('3438');
    expect(result.lane).toBe(9);
    expect(result.unknownTokens).toEqual(['{{LIKE_THIS}}']);
    expect(result.resumed).toBe(false);
  });

  it('#x8mpubm — resolveSettingsEnv is called once, WITH root, and its result folds into the argv as --settings', () => {
    const calls = [];
    const resolveSettingsEnv = vi.fn(() => ({ PATH: '/shim:/usr/bin' }));
    dispatchFix(
      { itemNum: '3438', pr: 1764, laneRef: 'lane/3438-wire-reconcile-pass', scope: ['we:x'], lane: 9 },
      {
        root: '/repo', readBrief: () => REAL_TEMPLATE_STUB, mintSessionId: () => 'sid',
        spawnAgent: (argv) => { calls.push(argv); return ''; },
        resolveSettingsEnv,
      },
    );
    // #x8mpubm follow-up / #4174 — the session's OWN cwd (a scratch dir, never `root` any more) must reach the
    // resolver so the durable `.claude/settings.local.json` delivery (`gh-app-shim.mjs#ensureSettingsFileEnv`)
    // targets the SAME directory this dispatch actually starts in.
    expect(resolveSettingsEnv).toHaveBeenCalledWith(dispatchSessionCwd('sid', { root: '/repo' }));
    expect(calls[0]).toContain('--settings');
    expect(calls[0][calls[0].indexOf('--settings') + 1]).toBe(JSON.stringify({ env: { PATH: '/shim:/usr/bin', WE_CONVEYOR_WORKER: '1' }, worktree: { bgIsolation: 'none' } }));
  });

  it('#x8mpubm — the REAL default resolveSettingsEnv (unconfigured host) adds nothing beyond the worker marker (xgqz204)', () => {
    const calls = [];
    dispatchFix(
      { itemNum: '3438', pr: 1764, laneRef: 'lane/3438-wire-reconcile-pass', scope: ['we:x'], lane: 9 },
      {
        root: '/repo', readBrief: () => REAL_TEMPLATE_STUB, mintSessionId: () => 'sid',
        spawnAgent: (argv) => { calls.push(argv); return ''; },
        // no `resolveSettingsEnv` override — exercises the REAL `resolveGhShimSettingsEnv` default, which is
        // opt-in gated on WE_GITHUB_APP_* and must stay a safe no-op on this (unconfigured) test host.
      },
    );
    expect(calls[0][calls[0].indexOf('--settings') + 1]).toBe(JSON.stringify({ env: { WE_CONVEYOR_WORKER: '1' }, worktree: { bgIsolation: 'none' } }));
  });

  it('attaches a carried-forward `resumeAttempt` (from a prior tryResumeFix call) to the reported result, without re-attempting anything itself', () => {
    const result = dispatchFix(
      { itemNum: '3438', pr: 1764, laneRef: 'lane/3438-wire-reconcile-pass', scope: ['we:x'], lane: 9 },
      {
        root: '/repo', readBrief: () => REAL_TEMPLATE_STUB, mintSessionId: () => 'sid', spawnAgent: () => '',
        resumeAttempt: { attempted: true, candidate: 'cand', forked: true },
      },
    );
    expect(result.resumeAttempt).toEqual({ attempted: true, candidate: 'cand', forked: true });
    expect(result.resumed).toBe(false);
  });

  it('refuses to dispatch from inside a lane checkout, same guard dispatch-lane-io.mjs uses', () => {
    expect(() => dispatchFix(
      { itemNum: '3438', pr: 1, laneRef: 'lane/3438-x', scope: ['we:x'], lane: 1 },
      { root: '/some/path/.lanes/web-everything/lane-3', readBrief: () => REAL_TEMPLATE_STUB, spawnAgent: () => { throw new Error('must not be called'); } },
    )).toThrow(/lane/i);
  });

  // #xmtbdgs multi-repo slice 6 — an item-less PR (`planned.itemNum: null`) fills `{{ITEM_NUM}}` blank and
  // `{{ATTRIBUTION}}` as `PR #<n>` — never a fabricated number, never a throw for a "missing" required token.
  it('fills an item-less fix\'s `{{ITEM_NUM}}` blank and `{{ATTRIBUTION}}` as `PR #<n>` (no backlog item)', () => {
    const calls = [];
    const template = [
      '# fix brief for {{PR_NUM}} (item [{{ITEM_NUM}}])',
      '{{ATTRIBUTION}}: address review:changes on PR #{{PR_NUM}}',
      'acquire: node scripts/lane-pool.mjs acquire --lane={{LANE}} --session={{SESSION_SLUG}} --scope={{SCOPE}} --base={{LANE_REF}}',
    ].join('\n');
    const result = dispatchFix(
      { itemNum: null, pr: 49, laneRef: 'some-hand-opened-branch', scope: ['we:src/x.ts'], lane: 9 },
      {
        root: '/repo', readBrief: () => template, mintSessionId: () => 'session',
        spawnAgent: (argv) => { calls.push(argv); return ''; },
      },
    );
    const prompt = calls[0][calls[0].length - 1];
    expect(prompt).toContain('item []'); // {{ITEM_NUM}} substituted blank, never "undefined"/"null"
    expect(prompt).toContain('PR #49: address review:changes on PR #49'); // {{ATTRIBUTION}} = `PR #49`
    expect(result.itemNum).toBeNull();
  });
});

describe('tryResumeFix — #xu2krte Fork 1, and #xazl9u3\'s whole reason to exist: this runs with NO lane involved at all', () => {
  it('refreshes legacy conflict-session grants through reconcile before resume, and refuses failed writes', async () => {
    const { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const scratch = mkdtempSync(join(tmpdir(), 'conflict-resume-grant-'));
    const cwd = join(scratch, 'legacy-session');
    const path = join(cwd, '.claude', 'settings.local.json');
    const sessionId = '33333333-3333-4333-8333-333333333333';
    const prior = { permissions: { allow: ['Bash(echo ok:*)'], deny: ['Bash(rm:*)'] }, env: { KEEP: '1' } };
    mkdirSync(join(cwd, '.claude'), { recursive: true });
    writeFileSync(path, JSON.stringify(prior));
    let name = 'fix-1764';
    let head = MATCHING_HEAD;
    const acquireClaim = vi.fn(() => ({ ok: true }));
    const releaseClaim = vi.fn();
    const observed = [];
    const spawnAgent = vi.fn(() => {
      observed.push(JSON.parse(readFileSync(path, 'utf8')));
      return 'backgrounded · candxxxx\n';
    });
    const resumeOptions = {
      root: '/repo', postNotice: () => false, spawnAgent,
      listAgentsAll: () => [{ sessionId, id: 'candxxxx', cwd, name }],
      resolveHead: () => head,
      acquireClaim, releaseClaim,
      sessionCwdFor: () => join(scratch, 'trigger'), ensureSessionCwd: (p) => p,
    };
    const entry = {
      kind: 'fix', prNumber: 1764, headRefName: 'lane/3438-wire-reconcile-pass',
      labels: [CONFLICT_LABEL, 'review:changes'], headRefOid: MATCHING_HEAD,
      body: buildAuthorActorMarker(sessionId),
    };
    const dispatch = vi.fn();
    const run = () => runReconcileFixDispatch({
      root: '/repo', checkStaleness: FRESH, findItemFn: findItemStub, loadItems: () => [],
      fetchItemlessDiffPaths: () => [], listFixClaims: () => [],
      reconcile: () => ({ dispatch: [entry], refusals: [], notes: [] }),
      pickFreeLanes: () => [], dispatch, tryResumeRound: null, fixExecutorRoute: null,
      tryResume: (planned, options) => tryResumeFix(planned, { ...options, ...resumeOptions }),
    });
    try {
      for (const candidateName of ['fix-1764', 'conveyor-3438']) {
        name = candidateName;
        expect(run().dispatched).toHaveLength(1);
        expect(observed.at(-1)).toEqual({ ...prior, permissions: { ...prior.permissions,
          additionalDirectories: [], allow: [...prior.permissions.allow,
            'Bash(node /repo/scripts/conveyor/resolve-conflict.mjs:*)',
            'Bash(node "/repo/scripts/conveyor/resolve-conflict.mjs":*)',
            'Bash(node /repo/scripts/conveyor/rearm-review.mjs:*)',
            'Bash(node "/repo/scripts/conveyor/rearm-review.mjs":*)',
          ],
        } });
      }
      expect(dispatch).not.toHaveBeenCalled();
      const shim = await import('../../lib/gh-app-shim.mjs');
      const grant = vi.spyOn(shim, 'ensureSettingsFilePermissions');
      try {
        head = 'wrong-head';
        expect(run().dispatched).toHaveLength(0);
        head = MATCHING_HEAD;
        name = 'fix-9999';
        expect(run().dispatched).toHaveLength(0);
        expect(grant).not.toHaveBeenCalled();
        name = 'fix-1764';
        acquireClaim.mockReturnValueOnce({ ok: false, reason: 'held' });
        expect(run().dispatched).toHaveLength(0);
        expect(grant).not.toHaveBeenCalled();
        for (const fail of [() => ({ ok: false, reason: 'write-failed' }), () => { throw new Error('EACCES'); }, () => undefined]) {
          grant.mockImplementation(fail);
          const releasedBefore = releaseClaim.mock.calls.length;
          const settingsBefore = readFileSync(path, 'utf8');
          const result = run();
          expect(result.dispatched).toHaveLength(0);
          expect(result.refusals).toEqual([expect.objectContaining({ pr: 1764, kind: 'dispatch-failed' })]);
          expect(releaseClaim).toHaveBeenCalledTimes(releasedBefore + 1);
          expect(readFileSync(path, 'utf8')).toBe(settingsBefore);
          expect(spawnAgent).toHaveBeenCalledTimes(2);
        }
      } finally { grant.mockRestore(); }
    } finally { rmSync(scratch, { recursive: true, force: true }); }
  });

  it('a non-conflict planned entry never consults `claude agents` at all, and reports `resumed: false`/no attempt', () => {
    let listAgentsAllCalls = 0;
    const result = tryResumeFix(
      { itemNum: '3438', pr: 1764, laneRef: 'lane/3438-wire-reconcile-pass', scope: ['we:x'], isConflict: false, body: null },
      { root: '/repo', listAgentsAll: () => { listAgentsAllCalls += 1; return []; } },
    );
    expect(listAgentsAllCalls).toBe(0);
    expect(result).toEqual({ resumed: false, resumeAttempt: null });
  });

  it('a conflict entry with no resume candidate at all reports `resumed: false`/no attempt (straight to a fresh dispatch, per the ratified default)', () => {
    const result = tryResumeFix(
      { itemNum: '3438', pr: 1764, laneRef: 'lane/3438-wire-reconcile-pass', scope: ['we:x'], isConflict: true, body: 'no stamp here', headRefOid: null },
      { root: '/repo', listAgentsAll: () => [] },
    );
    expect(result).toEqual({ resumed: false, resumeAttempt: null });
  });

  const MATCHING_HEAD = 'deadbeef'.repeat(5);

  it('#xu2krte Fork 1 — a conflict-caused entry with a listed, OWNERSHIP-CONFIRMED resume candidate attempts a bare resume first, and returns `resumed: true` with NO lane on success', () => {
    const marker = buildAuthorActorMarker('cand-0000-0000-0000-000000000000');
    const spawnCalls = [];
    const notices = [];
    const result = tryResumeFix(
      {
        itemNum: '3438', pr: 1764, laneRef: 'lane/3438-wire-reconcile-pass', scope: ['we:x'],
        isConflict: true, body: `some PR body\n\n${marker}\n`, headRefOid: MATCHING_HEAD,
        openOperatorSendBacks: [{ id: 'SB1', login: 'chalbert', at: '2026-10-14T20:07:00.000Z',
          head: 'e5ed9cb74', url: 'https://example.invalid/send-back', body: 'MUST FIX the operator’s original guard.' }],
        rulingNotAddressed: { source: 'operator-send-back', matches: [{}] },
      },
      {
        root: '/repo',
        postNotice: notice => notices.push(notice),
        grantConflictHelper: () => ({ ok: true }),
        spawnAgent: (argv) => { spawnCalls.push(argv); return 'backgrounded · candxxxx\n'; },
        listAgentsAll: () => [{ sessionId: 'cand-0000-0000-0000-000000000000', id: 'candxxxx', cwd: '/lanes/lane-4', name: 'conveyor-3438' }],
        resolveHead: (cwd) => (cwd === '/lanes/lane-4' ? MATCHING_HEAD : null),
      },
    );
    expect(spawnCalls).toHaveLength(1);
    expect(spawnCalls[0]).toEqual(['--bg', '--resume', 'cand-0000-0000-0000-000000000000', expect.stringContaining('PR #1764')]);
    expect(spawnCalls[0].at(-1)).toContain('MUST FIX the operator’s original guard.');
    expect(spawnCalls[0].at(-1)).toContain('<!-- addresses-operator-send-back: SB1 -->');
    expect(notices).toEqual([expect.objectContaining({ pr: 1764,
      ruling: { source: 'operator-send-back', matches: [{}] } })]);
    expect(result).toEqual({
      resumed: true,
      result: {
        sessionId: 'cand-0000-0000-0000-000000000000', sessionSlug: null, pr: 1764, itemNum: '3438', lane: null,
        unknownTokens: [], resumed: true,
      },
    });
  });

  it('#xu2krte security hardening — a candidate whose checkout HEAD does NOT match the PR is refused, never resumed', () => {
    const marker = buildAuthorActorMarker('cand-0000-0000-0000-000000000000');
    const spawnCalls = [];
    const result = tryResumeFix(
      {
        itemNum: '3438', pr: 1764, laneRef: 'lane/3438-wire-reconcile-pass', scope: ['we:x'],
        isConflict: true, body: `some PR body\n\n${marker}\n`, headRefOid: MATCHING_HEAD,
      },
      {
        root: '/repo',
        spawnAgent: (argv) => { spawnCalls.push(argv); return 'backgrounded · x\n'; },
        // The candidate IS listed under the stamped id, but its checkout sits on a DIFFERENT commit — an
        // editable PR-body stamp alone is not enough to trust it (the security finding from PR #1966's review).
        listAgentsAll: () => [{ sessionId: 'cand-0000-0000-0000-000000000000', id: 'candxxxx', cwd: '/lanes/lane-4', name: 'conveyor-3438' }],
        resolveHead: () => 'a-totally-different-sha',
      },
    );
    // No resume attempt was ever made — no spawn call at all.
    expect(spawnCalls).toHaveLength(0);
    expect(result.resumed).toBe(false);
    expect(result.resumeAttempt).toEqual({
      attempted: false, candidate: 'cand-0000-0000-0000-000000000000', forked: false,
      refused: 'ownership-unconfirmed', why: expect.stringContaining('head match: false'),
    });
  });

  it('#xu2krte security hardening — a candidate with the RIGHT head but a name that could not legitimately be this pr\'s builder is also refused', () => {
    const marker = buildAuthorActorMarker('cand-0000-0000-0000-000000000000');
    const spawnCalls = [];
    const result = tryResumeFix(
      {
        itemNum: '3438', pr: 1764, laneRef: 'lane/3438-wire-reconcile-pass', scope: ['we:x'],
        isConflict: true, body: `some PR body\n\n${marker}\n`, headRefOid: MATCHING_HEAD,
      },
      {
        root: '/repo',
        spawnAgent: (argv) => { spawnCalls.push(argv); return 'backgrounded · x\n'; },
        // Same HEAD as the pr (a coincidence PR #1966's review named explicitly: two lanes CAN share a commit),
        // but a name that is neither `conveyor-3438` nor `fix-1764` — an unrelated session, not this pr's own.
        listAgentsAll: () => [{ sessionId: 'cand-0000-0000-0000-000000000000', id: 'candxxxx', cwd: '/lanes/lane-4', name: 'conveyor-9999' }],
        resolveHead: () => MATCHING_HEAD,
      },
    );
    expect(spawnCalls).toHaveLength(0);
    expect(result.resumeAttempt).toEqual({
      attempted: false, candidate: 'cand-0000-0000-0000-000000000000', forked: false,
      refused: 'ownership-unconfirmed', why: expect.stringContaining('name match: false'),
    });
  });

  it('#xu2krte Fork 1 — a fork (mismatched id) is stopped and reports `resumed: false`/`attempted: true`, leaving the fresh dispatch to the caller', () => {
    const marker = buildAuthorActorMarker('cand-0000-0000-0000-000000000000');
    const spawnCalls = [];
    const stopCalls = [];
    let listCall = 0;
    const result = tryResumeFix(
      {
        itemNum: '3438', pr: 1764, laneRef: 'lane/3438-wire-reconcile-pass', scope: ['we:x'],
        isConflict: true, body: `some PR body\n\n${marker}\n`, headRefOid: MATCHING_HEAD,
      },
      {
        root: '/repo',
        spawnAgent: (argv) => { spawnCalls.push(argv); return 'backgrounded · forkedid\n'; },
        grantConflictHelper: () => ({ ok: true }),
        // Row 1 (before the resume attempt): the candidate is listed, so a resume is attempted.
        // Every read AFTER: only a DIFFERENT id ("forkedid") is listed — the CLI forked a copy. The retry
        // loop (hardening 2) reads this same wrong answer every time, so it correctly exhausts, not stalls.
        listAgentsAll: () => {
          listCall += 1;
          return listCall === 1
            ? [{ sessionId: 'cand-0000-0000-0000-000000000000', id: 'candxxxx', cwd: '/lanes/lane-4', name: 'conveyor-3438' }]
            : [{ sessionId: 'a-different-session-id', id: 'forkedid', cwd: '/lanes/lane-9' }];
        },
        resolveHead: (cwd) => (cwd === '/lanes/lane-4' ? MATCHING_HEAD : null),
        stop: ({ handle }) => stopCalls.push(handle),
        wait: () => {}, // no real sleeping in a unit test
      },
    );
    expect(stopCalls).toEqual(['forkedid']);
    // Only the one resume-attempt spawn — this function never performs the fresh dispatch itself.
    expect(spawnCalls).toHaveLength(1);
    expect(result.resumed).toBe(false);
    expect(result.resumeAttempt).toEqual({ attempted: true, candidate: 'cand-0000-0000-0000-000000000000', forked: true });
  });

  it('#xu2krte hardening (2) — a listing that lags by ONE read still resolves as a genuine resume, not a fork', () => {
    const marker = buildAuthorActorMarker('cand-0000-0000-0000-000000000000');
    let listCall = 0;
    let waitCalls = 0;
    const result = tryResumeFix(
      {
        itemNum: '3438', pr: 1764, laneRef: 'lane/3438-wire-reconcile-pass', scope: ['we:x'],
        isConflict: true, body: `some PR body\n\n${marker}\n`, headRefOid: MATCHING_HEAD,
      },
      {
        root: '/repo',
        spawnAgent: () => 'backgrounded · candxxxx\n',
        grantConflictHelper: () => ({ ok: true }),
        // Call 1: the pre-spawn candidate lookup. Call 2 (the FIRST post-spawn confirm read): the listing has
        // not caught up yet — no row at all, simulating exactly the propagation lag #3331 documents. Call 3
        // onward: caught up.
        listAgentsAll: () => {
          listCall += 1;
          if (listCall === 2) return [];
          return [{ sessionId: 'cand-0000-0000-0000-000000000000', id: 'candxxxx', cwd: '/lanes/lane-4', name: 'conveyor-3438' }];
        },
        resolveHead: () => MATCHING_HEAD,
        wait: () => { waitCalls += 1; },
      },
    );
    expect(result.resumed).toBe(true);
    expect(waitCalls).toBe(1); // exactly one retry was needed
  });

  it('#3541 — a post-resume row MISSING `id` entirely resolves `resumed:false` (the safe direction) and the anomaly rides onto `resumeAttempt`', () => {
    // Two positive fallbacks for this exact shape were tried and rejected by independent review (see
    // `resumeSucceeded`'s own docblock) — the landed behavior is the pre-#3541 one: an id-match failure means
    // `stop(printedId)` and a fresh dispatch (which the caller performs), never a claimed resume. What's new is
    // visibility: the never-yet-observed missing-`id` shape now names itself on `resumeAttempt.anomaly` instead
    // of being silently indistinguishable from an ordinary fork.
    const marker = buildAuthorActorMarker('cand-0000-0000-0000-000000000000');
    const stopCalls = [];
    const result = tryResumeFix(
      {
        itemNum: '3438', pr: 1764, laneRef: 'lane/3438-wire-reconcile-pass', scope: ['we:x'],
        isConflict: true, body: `some PR body\n\n${marker}\n`, headRefOid: MATCHING_HEAD,
      },
      {
        root: '/repo',
        spawnAgent: () => 'backgrounded · candxxxx\n',
        grantConflictHelper: () => ({ ok: true }),
        // Call 1 (the pre-resume ownership check): the candidate is listed with its `id`, as always. Every
        // call AFTER: the SAME session, still listed by `sessionId` — but this time its `id` is gone, the
        // exact `#x3gdu12` scenario this item was filed to worry about.
        listAgentsAll: () => [{
          sessionId: 'cand-0000-0000-0000-000000000000', cwd: '/lanes/lane-4', name: 'conveyor-3438', kind: 'background',
        }],
        resolveHead: () => MATCHING_HEAD,
        stop: ({ handle }) => stopCalls.push(handle),
        wait: () => {},
      },
    );
    expect(result.resumed).toBe(false);
    expect(stopCalls).toEqual(['candxxxx']);
    expect(result.resumeAttempt).toEqual({
      attempted: true, candidate: 'cand-0000-0000-0000-000000000000', forked: true,
      anomaly: 'requested-session-listed-without-id',
    });
  });

  it('#3541 — a fork whose row has NOT propagated into the listing at all is still safely read as not-resumed, no anomaly reported (it is an ordinary fork, not the missing-`id` shape)', () => {
    // Rounds 1-2 of this item's own build tried to read this shape as a confirmed resume from
    // absence-of-a-new-session, and both were found unsafe by independent review — a live measurement showed
    // listing propagation lag of 26+ seconds, far past any retry budget this call site can afford. The landed
    // function does not attempt it at all: this shape (candidate still listed, its own row DOES carry `id`,
    // nothing new visible yet) resolves via the id-match branch failing to find `forkedid`, exactly like any
    // other unmatched id.
    const marker = buildAuthorActorMarker('cand-0000-0000-0000-000000000000');
    const stopCalls = [];
    const result = tryResumeFix(
      {
        itemNum: '3438', pr: 1764, laneRef: 'lane/3438-wire-reconcile-pass', scope: ['we:x'],
        isConflict: true, body: `some PR body\n\n${marker}\n`, headRefOid: MATCHING_HEAD,
      },
      {
        root: '/repo',
        grantConflictHelper: () => ({ ok: true }),
        // The CLI actually forked a copy under `forkedid`, but that fork's row never shows up within this
        // dispatch's retry budget — every read looks identical (candidate still listed, id present, nothing new).
        spawnAgent: () => 'backgrounded · forkedid\n',
        listAgentsAll: () => [{
          sessionId: 'cand-0000-0000-0000-000000000000', cwd: '/lanes/lane-4', name: 'conveyor-3438', id: 'candxxxx', kind: 'background',
        }],
        resolveHead: (cwd) => (cwd === '/lanes/lane-4' ? MATCHING_HEAD : null),
        stop: ({ handle }) => stopCalls.push(handle),
        wait: () => {},
      },
    );
    expect(result.resumed).toBe(false);
    expect(stopCalls).toEqual(['forkedid']);
    expect(result.resumeAttempt).toEqual({ attempted: true, candidate: 'cand-0000-0000-0000-000000000000', forked: true });
  });

  it('refuses to run from inside a lane checkout, same guard dispatch-lane-io.mjs uses — even for a conflict entry', () => {
    expect(() => tryResumeFix(
      { itemNum: '3438', pr: 1, laneRef: 'lane/3438-x', scope: ['we:x'], isConflict: true, body: null },
      { root: '/some/path/.lanes/web-everything/lane-3', spawnAgent: () => { throw new Error('must not be called'); } },
    )).toThrow(/lane/i);
  });
});

describe('runReconcileFixDispatch — read reconcile-pass, plan, assign a lane, dispatch', () => {
  const reconcileStub = (dispatchEntries) => () => ({ dispatch: dispatchEntries, refusals: [], notes: [], prs: dispatchEntries.length, agents: 0 });

  it.each(['numbers', 'predicate', 'empty'])('passes %s exclusions to reconcile before writes and retains the dispatch guard', mode => {
    const predicate = vi.fn(entry => entry.prNumber === 1764);
    const reconcile = vi.fn(options => {
      expect(options.allowStandDownAutoProceed).toBe(true);
      if (mode === 'empty') expect(options).not.toHaveProperty('skipStandDownPrs');
      else {
        expect(options.skipStandDownPrs({ number: 1764 })).toBe(true);
        expect(options.skipStandDownPrs({ prNumber: 1764 })).toBe(true);
        expect(options.skipStandDownPrs({ number: 1765 })).toBe(false);
        if (mode === 'predicate') expect(predicate.mock.calls.map(([entry]) => entry))
          .toEqual([{ prNumber: 1764 }, { prNumber: 1764 }, { prNumber: 1765 }]);
      }
      return { dispatch: [{ kind: 'fix', prNumber: 1764, headRefName: 'lane/3438-wire-reconcile-pass' }], refusals: [] };
    });
    const result = runReconcileFixDispatch({ root: '/repo', checkStaleness: FRESH,
      excludePrs: mode === 'predicate' ? predicate : mode === 'numbers' ? [1764] : [],
      allowStandDownAutoProceed: true, reconcile, findItemFn: findItemStub, loadItems: () => [],
      pickFreeLanes: () => [], fetchItemlessDiffPaths: () => [],
    });
    expect(reconcile).toHaveBeenCalledTimes(1);
    expect(result.refusals).toContainEqual(expect.objectContaining(mode === 'empty'
      ? { pr: 1764, kind: 'no-lane' } : { prNumber: 1764, kind: 'orphan-guard-deferred' }));
  });

  it('dispatches every dispatchable fix entry and assigns each its own free lane, in order', () => {
    const entries = [
      { kind: 'fix', prNumber: 1764, headRefName: 'lane/3438-wire-reconcile-pass' },
      { kind: 'fix', prNumber: 1765, headRefName: 'lane/3439-other-thing' },
    ];
    const dispatched = [];
    const result = runReconcileFixDispatch({
      root: '/repo',
      reconcile: reconcileStub(entries),
      findItemFn: findItemStub,
      loadItems: () => [],
      pickFreeLanes: () => [2, 9],
      dispatch: (planned) => { dispatched.push(planned); return { sessionId: `s-${planned.pr}`, sessionSlug: `fix-${planned.pr}`, pr: planned.pr, itemNum: planned.itemNum, lane: planned.lane, unknownTokens: [] }; },
      checkStaleness: FRESH,
      fetchItemlessDiffPaths: () => [],
    });
    expect(dispatched).toEqual([
      { overlapScope: [], itemNum: '3438', pr: 1764, laneRef: 'lane/3438-wire-reconcile-pass', scope: item3438.scope, scopeSource: 'item', isConflict: false, body: null, headRefOid: null, lane: 2 },
      { overlapScope: [], itemNum: '3439', pr: 1765, laneRef: 'lane/3439-other-thing', scope: item3439.scope, scopeSource: 'item', isConflict: false, body: null, headRefOid: null, lane: 9 },
    ]);
    expect(result.dispatched).toHaveLength(2);
    expect(result.refusals).toEqual([]);
  });

  it('refuses `no-lane` for a planned fix once the free lanes run out, rather than dispatching two agents onto one lane', () => {
    const entries = [
      { kind: 'fix', prNumber: 1764, headRefName: 'lane/3438-wire-reconcile-pass' },
      { kind: 'fix', prNumber: 1765, headRefName: 'lane/3439-other-thing' },
    ];
    const dispatched = [];
    const result = runReconcileFixDispatch({
      root: '/repo',
      reconcile: reconcileStub(entries),
      findItemFn: findItemStub,
      loadItems: () => [],
      pickFreeLanes: () => [2],
      dispatch: (planned) => { dispatched.push(planned); return { sessionId: 's', sessionSlug: 'fix', pr: planned.pr, itemNum: planned.itemNum, lane: planned.lane, unknownTokens: [] }; },
      checkStaleness: FRESH,
      fetchItemlessDiffPaths: () => [],
    });
    expect(dispatched).toHaveLength(1);
    expect(result.refusals).toEqual([{ pr: 1765, kind: 'no-lane', why: expect.stringContaining('no free lane') }]);
  });

  it('reports a `dispatch-failed` refusal (never throws the whole pass) when one dispatch throws — e.g. a lost lane race', () => {
    const entries = [{ kind: 'fix', prNumber: 1764, headRefName: 'lane/3438-wire-reconcile-pass' }];
    const result = runReconcileFixDispatch({
      root: '/repo',
      reconcile: reconcileStub(entries),
      findItemFn: findItemStub,
      loadItems: () => [],
      pickFreeLanes: () => [2],
      dispatch: () => { throw new Error('lane-9 lost its race to a sibling'); },
      checkStaleness: FRESH,
      fetchItemlessDiffPaths: () => [],
    });
    expect(result.dispatched).toEqual([]);
    expect(result.refusals).toEqual([{ pr: 1764, kind: 'dispatch-failed', why: 'lane-9 lost its race to a sibling' }]);
  });

  it('a failed `claude --bg` spawn is logged with its exit code + redacted stderr, never the argv/settings/brief (live #3794)', () => {
    const entries = [{ kind: 'fix', prNumber: 1764, headRefName: 'lane/3438-wire-reconcile-pass' }];
    // Built at runtime so no token-shaped literal sits in the source (the Forge bundle credential scan, #6759).
    const fixtureToken = ['gh', 's_abcdefghijklmnop1234'].join('');
    const spawnError = Object.assign(
      new Error('Command failed: claude --bg -n fix-1764 --settings {"env":{"GH_TOKEN":"' + fixtureToken + '"}} # brief head\nbrief body\nstderr text'),
      { status: 1, stderr: 'Error: boom ' + fixtureToken + '\n' },
    );
    const result = runReconcileFixDispatch({
      root: '/repo',
      reconcile: reconcileStub(entries),
      findItemFn: findItemStub,
      loadItems: () => [],
      pickFreeLanes: () => [2],
      dispatch: () => { throw spawnError; },
      checkStaleness: FRESH,
      fetchItemlessDiffPaths: () => [],
    });
    expect(result.refusals).toHaveLength(1);
    const why = result.refusals[0].why;
    expect(why).toMatch(/^claude --bg failed \(exit 1\): Error: boom/);
    expect(why).not.toMatch(/--settings|brief|ghs_|GH_TOKEN/);
  });

  it('PR #1972 review finding — a THROWING `tryResume` is isolated to a per-entry `dispatch-failed` refusal, and does not abort the rest of the tick', () => {
    const entries = [
      // Entry 1: conflict-caused; its `tryResume` call throws (e.g. a transient `claude agents --json` read).
      { kind: 'fix', prNumber: 1764, headRefName: 'lane/3438-wire-reconcile-pass', labels: [CONFLICT_LABEL], body: 'stamped', headRefOid: 'sha' },
      // Entry 2: an unrelated ordinary bounce that must still be processed in the SAME tick.
      { kind: 'fix', prNumber: 1765, headRefName: 'lane/3439-other-thing' },
    ];
    const dispatchCalls = [];
    const result = runReconcileFixDispatch({
      root: '/repo',
      reconcile: reconcileStub(entries),
      findItemFn: findItemStub,
      loadItems: () => [],
      pickFreeLanes: () => [2],
      tryResume: (entry) => {
        if (entry.pr === 1764) throw new Error('claude agents --json --all: transient listing failure');
        return { resumed: false, resumeAttempt: null };
      },
      dispatch: (planned) => { dispatchCalls.push(planned.pr); return { sessionId: `s-${planned.pr}`, sessionSlug: `fix-${planned.pr}`, pr: planned.pr, itemNum: planned.itemNum, lane: planned.lane, unknownTokens: [], resumed: false }; },
      checkStaleness: FRESH,
      fetchItemlessDiffPaths: () => [],
    });
    // Entry 1 is refused individually; entry 2 still dispatches — the whole pass did NOT abort.
    expect(dispatchCalls).toEqual([1765]);
    expect(result.dispatched).toEqual([
      { sessionId: 's-1765', sessionSlug: 'fix-1765', pr: 1765, itemNum: '3439', lane: 2, unknownTokens: [], resumed: false },
    ]);
    expect(result.refusals).toEqual([
      { pr: 1764, kind: 'dispatch-failed', why: 'claude agents --json --all: transient listing failure' },
    ]);
  });

  it('#xazl9u3 — a conflict entry whose resume attempt SUCCEEDS never touches the lane pool at all: the free lane it never needed is still there for the very next entry', () => {
    const entries = [
      // Entry 1: conflict-caused, and (per the injected `tryResume` stub below) resumes successfully.
      { kind: 'fix', prNumber: 1764, headRefName: 'lane/3438-wire-reconcile-pass', labels: [CONFLICT_LABEL], body: 'stamped', headRefOid: 'sha' },
      // Entry 2: an ordinary bounce that DOES need a lane.
      { kind: 'fix', prNumber: 1765, headRefName: 'lane/3439-other-thing' },
    ];
    const tryResumeCalls = [];
    const dispatchCalls = [];
    // Only ONE free lane in the whole pool. If entry 1's successful resume consumed it, entry 2 would starve
    // with a `no-lane` refusal — the exact waste #xazl9u3 was filed against.
    const result = runReconcileFixDispatch({
      root: '/repo',
      reconcile: reconcileStub(entries),
      findItemFn: findItemStub,
      loadItems: () => [],
      pickFreeLanes: () => [7],
      tryResume: (entry) => {
        tryResumeCalls.push(entry.pr);
        if (entry.pr === 1764) {
          return { resumed: true, result: { sessionId: 'cand', sessionSlug: null, pr: 1764, itemNum: '3438', lane: null, unknownTokens: [], resumed: true } };
        }
        return { resumed: false, resumeAttempt: null };
      },
      dispatch: (planned) => { dispatchCalls.push(planned); return { sessionId: `s-${planned.pr}`, sessionSlug: `fix-${planned.pr}`, pr: planned.pr, itemNum: planned.itemNum, lane: planned.lane, unknownTokens: [], resumed: false }; },
      checkStaleness: FRESH,
      fetchItemlessDiffPaths: () => [],
    });

    // tryResume was consulted for the conflict entry only (entry 2 carries no CONFLICT_LABEL, so isConflict is
    // false and the loop never even calls tryResume for it).
    expect(tryResumeCalls).toEqual([1764]);
    // The resumed entry never reached `dispatch` at all, and the ONE free lane went to entry 2 — proof the
    // pool was left untouched by the resume.
    expect(dispatchCalls).toEqual([
      expect.objectContaining({ pr: 1765, lane: 7 }),
    ]);
    expect(result.dispatched).toEqual([
      { sessionId: 'cand', sessionSlug: null, pr: 1764, itemNum: '3438', lane: null, unknownTokens: [], resumed: true },
      { sessionId: 's-1765', sessionSlug: 'fix-1765', pr: 1765, itemNum: '3439', lane: 7, unknownTokens: [], resumed: false },
    ]);
    expect(result.refusals).toEqual([]); // no `no-lane` refusal — the pool never actually ran dry
  });

  it('#xazl9u3 — a conflict entry whose resume attempt is REFUSED/forked still falls through to a real lane-consuming dispatch, carrying the resumeAttempt along for reporting', () => {
    const entries = [{ kind: 'fix', prNumber: 1764, headRefName: 'lane/3438-wire-reconcile-pass', labels: [CONFLICT_LABEL], body: 'stamped', headRefOid: 'sha' }];
    const dispatchCalls = [];
    const result = runReconcileFixDispatch({
      root: '/repo',
      reconcile: reconcileStub(entries),
      findItemFn: findItemStub,
      loadItems: () => [],
      pickFreeLanes: () => [7],
      tryResume: () => ({ resumed: false, resumeAttempt: { attempted: true, candidate: 'cand', forked: true } }),
      dispatch: (planned, opts) => { dispatchCalls.push({ planned, resumeAttempt: opts.resumeAttempt }); return { sessionId: 's', sessionSlug: 'fix', pr: planned.pr, itemNum: planned.itemNum, lane: planned.lane, unknownTokens: [], resumed: false }; },
      checkStaleness: FRESH,
      fetchItemlessDiffPaths: () => [],
    });
    expect(dispatchCalls).toEqual([{
      planned: expect.objectContaining({ pr: 1764, lane: 7 }),
      resumeAttempt: { attempted: true, candidate: 'cand', forked: true },
    }]);
    expect(result.dispatched).toHaveLength(1);
  });

  it('refuses to run at all from a stale checkout (#3439), never reading reconcile-pass\'s plan', () => {
    let reconcileCalls = 0;
    expect(() => runReconcileFixDispatch({
      root: '/repo',
      reconcile: () => { reconcileCalls += 1; return { dispatch: [], refusals: [], notes: [] }; },
      checkStaleness: () => ({ action: 'warn', behind: 3 }),
    })).toThrow(/behind origin\/main/);
    expect(reconcileCalls).toBe(0);
  });

  // #x1rr9rh (multi-repo slice 2) — this check used to run ONLY when `repoKey === 'we'`, which was the wrong
  // condition: the fix pass always runs WE's own code from THIS checkout, whatever repo it targets (even when,
  // as for a foreign repo today, all it does with the result is record an `unsupported-repo` refusal). A stale
  // WE checkout must be refused for every repo, not just `we`.
  it('the staleness check now runs for a non-WE repo too (#x1rr9rh) — refuses before even reaching reconcile', () => {
    let reconcileCalls = 0;
    expect(() => runReconcileFixDispatch({
      root: '/repo',
      repo: 'plateauapp/plateau-app',
      reconcile: () => { reconcileCalls += 1; return { dispatch: [], refusals: [], notes: [] }; },
      checkStaleness: () => ({ action: 'warn', behind: 5 }),
    })).toThrow(/behind origin\/main/);
    expect(reconcileCalls).toBe(0);
  });

  it('a FRESH non-WE repo still proceeds past the staleness check into the ordinary plan/dispatch path', async () => {
    const { mkdtempSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const dir = mkdtempSync(join(tmpdir(), 'fix-staleness-fresh-'));
    const unsupportedPath = join(dir, 'rows.json');
    try {
      const result = runReconcileFixDispatch({
        root: '/repo',
        repo: 'frontier-ui/frontierui',
        unsupportedPath,
        reconcile: () => ({ dispatch: [], refusals: [] }),
        checkStaleness: FRESH,
        fetchItemlessDiffPaths: () => [],
        loadItems: () => [], pickFreeLanes: () => [],
        listBuildClaims: () => [], listFixClaims: () => [],
        prStack: null, prStackSettings: {}, priorityShadow: null,
        fixSettings: { ...FIX_SETTINGS_DEFAULTS },
        readMainRedPriorityRecord: () => null,
        now: 1000, clock: () => 1000, stepNow: () => 1000, stepLog: () => {},
      });
      expect(result).toEqual({
        handled: 0, deferred: [], nextCursor: null,
        launchUncertain: [],
        dispatched: [], refusals: [], scopeRanks: [], reconcileRefusals: 0, reconcileRefusalDetails: [],
        decision: { v: 1, complete: true, reason: null, launched: [] },
      });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  // #x0mn6x0 (epic #4075/#3383) — see the identical proof + rationale in
  // `we:scripts/operations/__tests__/ci-heal-pr-dispatch.test.mjs`: `reconcileRefusalDetails` hands up the
  // SAME `reconciled.refusals` array the pre-existing `reconcileRefusals` count was always derived from,
  // additively (the count itself is untouched).
  it('reconcileRefusalDetails carries the real reconcile-layer refusal objects, additively alongside the existing count', () => {
    const result = runReconcileFixDispatch({
      root: '/repo',
      repo: 'web-everything/web-everything',
      reconcile: () => ({
        dispatch: [],
        refusals: [{ prNumber: 2635, kind: 'owed-ci-rerun', why: "main's own CI was red" }],
      }),
      pickFreeLanes: () => [], // never shell the real lane pool — this test's `dispatch` list is empty anyway
      checkStaleness: FRESH,
      fetchItemlessDiffPaths: () => [],
    });
    expect(result.reconcileRefusals).toBe(1);
    expect(result.reconcileRefusalDetails).toEqual([{ prNumber: 2635, kind: 'owed-ci-rerun', why: "main's own CI was red" }]);
  });
});

describe('fixBriefPath', () => {
  it('points at the SAME brief dispatch-lane.mjs\'s own tick-core-driven fix dispatch fills', () => {
    expect(fixBriefPath('/repo')).toBe('/repo/skills-src/conveyor/fix-agent-brief.md');
  });
});

describe('conflict resume permission-blocked completion', () => {
  const sessionId = '11111111-1111-4111-8111-111111111111';
  const body = buildAuthorActorMarker(sessionId);
  const agentsAll = [{ sessionId, name: 'fix-1764' }];
  it.each([
    { status: 'done', outcome: 'blocked-on-permission' },
    { status: 'blocked-on-permission' },
  ])('declines candidate and conflict resume for %j with the recorded reason', (record) => {
    const readCompletion = vi.fn(() => ({ ...record, sessionId }));
    const onDecline = vi.fn();
    expect(findResumeCandidate({ body, agentsAll, readCompletion, onDecline })).toBeNull();
    expect(readCompletion).toHaveBeenCalledWith('fix-1764');
    expect(onDecline).toHaveBeenCalledWith(expect.objectContaining({ reason: 'prior-blocked-on-permission' }));
    const spawnAgent = vi.fn();
    const resolveHead = vi.fn();
    const result = tryResumeFix({ pr: 1764, isConflict: true, body }, {
      root: '/repo', listAgentsAll: () => agentsAll, readCompletion, spawnAgent, resolveHead,
    });
    expect(result).toMatchObject({ resumed: false, resumeAttempt: {
      attempted: false, refused: 'prior-blocked-on-permission', why: expect.stringContaining(sessionId),
    } });
    expect(spawnAgent).not.toHaveBeenCalled();
    expect(resolveHead).not.toHaveBeenCalled();
  });
  it.each([
    null, { status: 'done', outcome: 're-armed' }, { status: 'started' },
    { status: 'done', outcome: 'blocked-on-permission', sessionId: 'another-session' },
  ])('keeps conflict candidate unchanged for %j', (record) => {
    expect(findResumeCandidate({ body, agentsAll, readCompletion: () => record })).toBe(sessionId);
  });
  it('fails open on unreadable completion evidence', () => {
    expect(findResumeCandidate({ body, agentsAll, readCompletion: () => { throw new Error('unreadable'); } })).toBe(sessionId);
  });
});

describe('findResumeCandidate — #xu2krte Fork 1', () => {
  it('returns the stamped session id when it is still listed', () => {
    const marker = buildAuthorActorMarker('11111111-1111-4111-8111-111111111111');
    const id = findResumeCandidate({
      body: `some body\n\n${marker}\n`,
      agentsAll: [{ sessionId: '11111111-1111-4111-8111-111111111111' }],
    });
    expect(id).toBe('11111111-1111-4111-8111-111111111111');
  });

  it('returns null when the body carries no stamp at all', () => {
    expect(findResumeCandidate({ body: 'no stamp here', agentsAll: [{ sessionId: 'x' }] })).toBeNull();
  });

  it('returns null when the stamped session is no longer listed (fully exited and reaped)', () => {
    const marker = buildAuthorActorMarker('11111111-1111-4111-8111-111111111111');
    const id = findResumeCandidate({ body: marker, agentsAll: [{ sessionId: 'some-other-session' }] });
    expect(id).toBeNull();
  });

  it('returns null on a conflicting (ambiguous) stamp — agreement-or-nothing, never a guess', () => {
    const two = `${buildAuthorActorMarker('aaaa')}\n${buildAuthorActorMarker('bbbb')}`;
    expect(findResumeCandidate({ body: two, agentsAll: [{ sessionId: 'aaaa' }, { sessionId: 'bbbb' }] })).toBeNull();
  });
});

describe('buildResumePrompt — #xu2krte Fork 1', () => {
  it('names the PR, the item, and the escalation stand-down command — never a literal undefined', () => {
    const prompt = buildResumePrompt({ pr: 1764, itemNum: '3438', cwd: '/lanes/lane-4' });
    expect(prompt).toContain('PR #1764');
    expect(prompt).toContain('item #3438');
    expect(prompt).toContain('/lanes/lane-4');
    expect(prompt).toContain('stand-down.mjs 1764 --reason=conflict');
    expect(prompt).not.toContain('undefined');
    expect(prompt.trimStart().startsWith('-')).toBe(false);
  });

  it('still renders sensibly with no known cwd', () => {
    const prompt = buildResumePrompt({ pr: 1, itemNum: '1' });
    expect(prompt).not.toContain('undefined');
    expect(prompt).not.toContain('null');
  });

  // #xmtbdgs multi-repo slice 6 — an item-less PR's resume prompt must never print a literal `item #null`.
  it('says "no backlog item" rather than `item #null` when itemNum is null (item-less PR, slice 6)', () => {
    const prompt = buildResumePrompt({ pr: 49, itemNum: null });
    expect(prompt).toContain('no backlog item');
    expect(prompt).not.toContain('null');
    expect(prompt).not.toContain('undefined');
  });
});

// ── #3331 — a fresh fix dispatch reports the id `claude --bg` assigned, not the minted one ────────────────────

describe('#3331 — dispatchFix reads its handle back off stdout', () => {
  /** Verbatim the first line CLI 2.1.269 prints on stdout for a `--bg` spawn. */
  const BANNER = (id) => `backgrounded · ${id} · fix-1764\n  claude agents             list sessions\n`;

  const dispatch = (spawnAgent) => dispatchFix(
    { itemNum: '3438', pr: 1764, laneRef: 'lane/3438-wire-reconcile-pass', scope: ['we:scripts/conveyor/reconcile-fix-dispatch.mjs'], lane: 9 },
    {
      root: '/repo',
      readBrief: () => '# fix brief for {{PR_NUM}} (item {{ITEM_NUM}})\n'
        + 'acquire: node scripts/lane-pool.mjs acquire --lane={{LANE}} --session={{SESSION_SLUG}} '
        + '--scope={{SCOPE}} --base={{LANE_REF}}',
      mintSessionId: () => '11111111-1111-4111-8111-111111111111',
      spawnAgent,
    },
  );

  it('returns `agentId` from the banner — the minted uuid addresses no session', () => {
    // Same defect, same blast radius as the review side: `buildAgentArgv` used to pass `--session-id` and
    // `claude --bg` used to ignore it, so the id this pass printed could never be found by `claude
    // agents`/`logs`/`stop`, and `stampLiveness` read every fix dispatch as gone.
    const result = dispatch(() => BANNER('9356543a'));
    expect(result.agentId).toBe('9356543a');
    expect(result.sessionId).toBe('11111111-1111-4111-8111-111111111111');
  });

  it('and `agentId: null` when the banner cannot be read, rather than a handle that will not be found', () => {
    expect(dispatch(() => '').agentId).toBeNull();
  });
});

// ── #3606 — the fix agent must be TOLD its brief is real, or it self-aborts ───────────────────────────────────

describe('#3606 — dispatchFix always passes the dispatched-agent system prompt', () => {
  it('emits --append-system-prompt-file, ahead of any extraArgs and the prompt', () => {
    // THE DEFECT THIS PINS, live-confirmed 3/3 on 2026-09-11. `fix-agent-brief.md` opens with "**This is a
    // TEMPLATE, not a runnable skill.**" and keeps `{{PLACEHOLDERS}}`/`{{LIKE_THIS}}` in its own explanatory
    // prose (legitimately unsubstituted — `fillBrief` reports them as non-fatal unknown tokens by design), so a
    // CORRECTLY filled brief still reads as an unfilled template. `fix-2127`, `fix-2130` and `fix-2003` each
    // received a fully substituted 16.5 KB brief naming their real PR and each replied "I don't see an actual
    // task or question in your message — just the fix-agent brief template (#2630) itself", doing no work.
    //
    // This was the ONE dispatch path missing the remedy: `createDispatchSinks` has always passed this file, and
    // `review-dispatch.mjs` passes its review-side twin (#xy8di3v), but this function passed nothing.
    const calls = [];
    dispatchFix(
      { itemNum: '3438', pr: 1764, laneRef: 'lane/3438-x', scope: ['we:scripts/conveyor/reconcile-fix-dispatch.mjs'], lane: 9 },
      {
        root: '/repo',
        readBrief: () => '# fix brief for {{PR_NUM}} (item {{ITEM_NUM}}) lane {{LANE}} {{SESSION_SLUG}} {{SCOPE}} {{LANE_REF}}',
        mintSessionId: () => '11111111-1111-4111-8111-111111111111',
        spawnAgent: (argv) => { calls.push(argv); return ''; },
        extraArgs: ['--verbose'],
      },
    );
    const argv = calls[0];
    const at = argv.indexOf('--append-system-prompt-file');
    expect(at).toBeGreaterThan(-1);
    expect(argv[at + 1]).toBe(DISPATCHED_AGENT_SYSTEM_PROMPT_FILE);
    // Order matters the same way it does for every other dispatch: identity, then operator flags, then prompt.
    expect(at).toBeLessThan(argv.indexOf('--verbose'));
    expect(argv[argv.length - 1]).toContain('fix brief for 1764');
  });
});

// #x33jgwt multi-repo slice 5 — `dispatchFix`/`tryResumeFix` no longer gate on repo identity themselves; the
// capability gate moved up to `runReconcileFixDispatch` (see its own docblock). These two primitives are now
// repo-generic, and both pin the ONE thing that must still hold: a sibling repo's dispatch is never confusable
// with WE's for the same PR number.

it('dispatches for a sibling repo, filling the brief from THAT repo\'s own profile (never WE\'s)', () => {
  const calls = [];
  const result = dispatchFix(
    { itemNum: '3438', pr: 49, laneRef: 'lane/3438-x', scope: ['plateau:src/x.ts'], lane: 9 },
    {
      root: '/repo', repo: 'plateau-app', readBrief: () => REAL_TEMPLATE_STUB,
      mintSessionId: () => 'session', spawnAgent: (argv) => { calls.push(argv); return ''; },
      home: '/home/test', checkoutExists: () => true,
      readPackageJson: () => JSON.stringify({ scripts: { test: 'vitest run' } }),
    },
  );
  expect(calls).toHaveLength(1);
  // #x33jgwt — the session slug carries the repo tag (`fix-pa-<pr>`), never bare `fix-<pr>` — see the
  // "distinct sessions" test below for why this is the collision-safety property that matters.
  expect(result.sessionSlug).toBe('fix-pa-49');
  const argv = calls[0];
  expect(argv[argv.indexOf('-n') + 1]).toBe('fix-pa-49');
});

it('same PR number in two different repos mints distinct session slugs — plateau-app PR #49 never collides with WE PR #49', () => {
  const weResult = dispatchFix(
    { itemNum: '3438', pr: 49, laneRef: 'lane/3438-x', scope: ['we:x'], lane: 2 },
    { root: '/repo', readBrief: () => REAL_TEMPLATE_STUB, mintSessionId: () => 'we-session', spawnAgent: () => '' },
  );
  const plateauResult = dispatchFix(
    { itemNum: '3438', pr: 49, laneRef: 'lane/3438-x', scope: ['plateau:x'], lane: 3 },
    {
      root: '/repo', repo: 'plateau-app', readBrief: () => REAL_TEMPLATE_STUB, mintSessionId: () => 'pa-session', spawnAgent: () => '',
      home: '/home/test', checkoutExists: () => true, readPackageJson: () => JSON.stringify({ scripts: { test: 'vitest run' } }),
    },
  );
  expect(weResult.sessionSlug).toBe('fix-49');
  expect(plateauResult.sessionSlug).toBe('fix-pa-49');
  expect(weResult.sessionSlug).not.toBe(plateauResult.sessionSlug);
});

it('tryResumeFix no longer throws for a sibling repo — a non-conflict entry still short-circuits at no IO cost', () => {
  const calls = [];
  const result = tryResumeFix({ pr: 49, isConflict: false }, {
    repo: 'frontierui', root: '/repo',
    listAgentsAll: () => { calls.push('list'); return []; }, spawnAgent: () => calls.push('spawn'),
  });
  expect(result).toEqual({ resumed: false, resumeAttempt: null });
  expect(calls).toEqual([]); // isConflict:false returns before ever touching `claude agents`
});

describe('runReconcileFixDispatch — repo capability gate (#x33jgwt multi-repo slice 5)', () => {
  it('a repo whose profile has `fix:false` still refuses `unsupported-repo`, never touching a lane or dispatch sink', async () => {
    const { mkdtempSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { recordUnsupported, readUnsupported } = await import('../unsupported-repo.mjs');
    const dir = mkdtempSync(join(tmpdir(), 'fix-refusals-'));
    const unsupportedPath = join(dir, 'rows.json');
    const calls = [];
    try {
      recordUnsupported({ repo: 'plateau-app', rows: [{ action: 'review', prNumber: 9 }], path: unsupportedPath });
      const options = {
        root: '/repo', repo: 'plateauapp/plateau-app', unsupportedPath,
        reconcile: () => ({ dispatch: [{ kind: 'fix', prNumber: 49, headRefName: 'lane/3438-wire-reconcile-pass', labels: ['review:changes'] }, { kind: 'ci-heal', prNumber: 50 }], refusals: [] }),
        findItemFn: findItemStub, loadItems: () => [], pickFreeLanes: () => { calls.push('pool'); return [2]; },
        tryResume: () => calls.push('resume'), dispatch: () => calls.push('dispatch'),
        // #x33jgwt — every REAL constellation repo now has `fix:true` (this slice's own point); inject a
        // profile resolver reporting `fix:false` to exercise the refusal branch, which stays capability-shaped
        // for whatever repo the constellation grows next with the capability genuinely off.
        resolveProfile: () => ({ capabilities: { fix: false, ciHeal: false }, lanePoolRepo: '/nonexistent' }),
      };
      const result = runReconcileFixDispatch(options);
      expect(result.dispatched).toEqual([]);
      expect(result.refusals).toEqual(['fix', 'ci-heal'].map((action, i) => ({ kind: 'unsupported-repo', repo: 'plateau-app', prNumber: 49 + i, action, why: expect.any(String) })));
      expect(calls).toEqual([]);
      expect(readUnsupported({ path: unsupportedPath })).toHaveLength(3);
      runReconcileFixDispatch({ ...options, reconcile: () => ({ dispatch: [], refusals: [] }) });
      expect(readUnsupported({ path: unsupportedPath })).toEqual([expect.objectContaining({ action: 'review', prNumber: 9 })]);
      expect(() => runReconcileFixDispatch({ repo: 'unknown/repo' })).toThrow(/not a constellation repo/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('a plateau-app PR with a backlog item is dispatched into a plateau lane (real profile: fix AND ci-heal are both on, #3967)', async () => {
    const { mkdtempSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const dir = mkdtempSync(join(tmpdir(), 'fix-plateau-dispatch-'));
    const unsupportedPath = join(dir, 'rows.json');
    const dispatchCalls = [];
    try {
      // Real `resolveProfile` (the default) — plateau-app's own profile now has `capabilities.fix: true`.
      const result = runReconcileFixDispatch({
        root: '/repo', repo: 'plateauapp/plateau-app', unsupportedPath,
        reconcile: () => ({ dispatch: [{ kind: 'fix', prNumber: 177, headRefName: 'lane/3438-wire-reconcile-pass' }, { kind: 'ci-heal', prNumber: 50 }], refusals: [] }),
        findItemFn: findItemStub, loadItems: () => [],
        pickFreeLanes: () => [4],
        dispatch: (planned, opts) => { dispatchCalls.push({ planned, opts }); return { sessionId: 's', sessionSlug: `fix-pa-${planned.pr}`, pr: planned.pr, itemNum: planned.itemNum, lane: planned.lane, unknownTokens: [] }; },
        checkStaleness: FRESH,
      fetchItemlessDiffPaths: () => [],
      });
      // The fix entry is dispatched — NOT refused `unsupported-repo` — with `repo: 'plateau-app'` threaded to
      // `dispatch`, which is what lets `dispatchFix` resolve the plateau-app lane pool + gate for it.
      expect(dispatchCalls).toEqual([{
        planned: expect.objectContaining({ pr: 177, itemNum: '3438', lane: 4 }),
        opts: expect.objectContaining({ repo: 'plateau-app' }),
      }]);
      expect(result.dispatched).toEqual([{ sessionId: 's', sessionSlug: 'fix-pa-177', pr: 177, itemNum: '3438', lane: 4, unknownTokens: [] }]);
      // ci-heal is a SEPARATE capability, now ALSO on for plateau-app (#3967 multi-repo slice 7) — this file
      // (`runReconcileFixDispatch`) still dispatches no `ci-heal` itself either way (that is
      // `ci-heal-pr-dispatch.mjs#runReconcileCiHealDispatch`'s own job, reading the SAME `reconcile-pass`
      // reading), so the `kind:'ci-heal'` entry is silently absent from BOTH `dispatched` and `refusals` here —
      // no `unsupported-repo` row, because the capability is genuinely on.
      expect(result.refusals).toEqual([]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

it('tryResumeFix no longer throws for a sibling repo\'s conflict-caused entry either — no candidate found falls through cleanly', () => {
  const calls = [];
  const result = tryResumeFix({ pr: 49, isConflict: true, body: null }, {
    repo: 'frontierui', root: '/repo',
    listAgentsAll: () => { calls.push('list'); return []; }, spawnAgent: () => calls.push('spawn'),
  });
  expect(result).toEqual({ resumed: false, resumeAttempt: null });
  expect(calls).toEqual(['list']); // isConflict:true DOES consult the listing; no stamped body → no candidate
});

// #xmtbdgs multi-repo slice 6 — end-to-end: an item-less PR is dispatched with PR attribution and diff scope,
// for WE and for a sibling repo alike.
describe('runReconcileFixDispatch — item-less PRs (#xmtbdgs multi-repo slice 6)', () => {
  it('an item-less WE PR (branch like `lane/dispatcher-daemon-ready`) is dispatched with PR attribution and diff scope', () => {
    const dispatchCalls = [];
    const result = runReconcileFixDispatch({
      root: '/repo',
      reconcile: () => ({ dispatch: [{ kind: 'fix', prNumber: 900, headRefName: 'lane/dispatcher-daemon-ready' }], refusals: [] }),
      findItemFn: findItemStub, loadItems: () => [],
      pickFreeLanes: () => [5],
      fetchItemlessDiffPaths: (pr) => { expect(pr).toBe(900); return ['scripts/conveyor/runner.mjs']; },
      dispatch: (planned, opts) => { dispatchCalls.push({ planned, opts }); return { sessionId: 's', sessionSlug: 'fix-900', pr: planned.pr, itemNum: planned.itemNum, lane: planned.lane, unknownTokens: [] }; },
      checkStaleness: FRESH,
    });
    expect(dispatchCalls).toEqual([{
      planned: expect.objectContaining({ pr: 900, itemNum: null, scope: ['we:scripts/conveyor/runner.mjs'], scopeSource: 'pr-diff', lane: 5 }),
      opts: expect.objectContaining({ repo: 'we' }),
    }]);
    expect(result.dispatched).toEqual([{ sessionId: 's', sessionSlug: 'fix-900', pr: 900, itemNum: null, lane: 5, unknownTokens: [] }]);
    expect(result.refusals).toEqual([]);
  });

  it('an item-less plateau-app PR (branch like `lane/wip-fix`) is dispatched with a `plateau:`-prefixed scope', () => {
    const dispatchCalls = [];
    const result = runReconcileFixDispatch({
      root: '/repo', repo: 'plateauapp/plateau-app',
      reconcile: () => ({ dispatch: [{ kind: 'fix', prNumber: 171, headRefName: 'lane/wip-fix' }], refusals: [] }),
      findItemFn: findItemStub, loadItems: () => [],
      pickFreeLanes: () => [6],
      fetchItemlessDiffPaths: () => ['src/components/Loan.tsx'],
      dispatch: (planned, opts) => { dispatchCalls.push({ planned, opts }); return { sessionId: 's', sessionSlug: 'fix-pa-171', pr: planned.pr, itemNum: planned.itemNum, lane: planned.lane, unknownTokens: [] }; },
      checkStaleness: FRESH,
    });
    expect(dispatchCalls).toEqual([{
      planned: expect.objectContaining({ pr: 171, itemNum: null, scope: ['plateau:src/components/Loan.tsx'], scopeSource: 'pr-diff', lane: 6 }),
      opts: expect.objectContaining({ repo: 'plateau-app' }),
    }]);
    expect(result.dispatched).toEqual([{ sessionId: 's', sessionSlug: 'fix-pa-171', pr: 171, itemNum: null, lane: 6, unknownTokens: [] }]);
    expect(result.refusals).toEqual([]);
  });

  it('an item WITH no scope and an empty diff is still refused `no-scope` (this behaviour is unchanged by slice 6)', () => {
    const entries = [{ kind: 'fix', prNumber: 2220, headRefName: 'lane/3383-host-process-granularity' }];
    const epic3383 = { num: '3383', slug: 's', specPath: 'backlog/3383-x.md', scope: [] };
    const result = runReconcileFixDispatch({
      root: '/repo',
      reconcile: () => ({ dispatch: entries, refusals: [] }),
      findItemFn: (key) => (key === '3383' ? epic3383 : null), loadItems: () => [],
      pickFreeLanes: () => [7],
      resolveFallbackScope: () => [],
      dispatch: () => { throw new Error('must not be called'); },
      checkStaleness: FRESH,
    });
    expect(result.dispatched).toEqual([]);
    expect(result.refusals).toEqual([{ pr: 2220, kind: 'no-scope', why: expect.any(String) }]);
  });
});

describe('filterFixesByInFlightScope (#4295)', () => {
  const fx = (pr, scope, itemNum = null) => ({ pr, itemNum, scope });
  it('strips only prose strings while preserving other entries and missing scopes', () => {
    const object = { repo: 'we', path: 'docs/agent/testing.md' };
    expect(Object.isFrozen(FIX_OVERLAP_PROSE_GLOBS)).toBe(true);
    expect(stripProseScope(['we:docs/agent/testing.md', 'backlog/x.md', 'other:backlog/nested/x.md',
      'we:scripts/x.mjs', 'docs/x.mjs', 'README.md', object, null])).toEqual([
      'we:scripts/x.mjs', 'docs/x.mjs', 'README.md', object, null,
    ]);
    expect(stripProseScope(undefined)).toBeUndefined();
    expect(stripProseScope(['docs/agent/testing.md', 'we:backlog/x.md'])).toEqual([]);
  });
  it.each(['', 'we:'])('accepts PRs sharing only prose (%s prefix), preserving dispatch scopes', (prefix) => {
    const scope = [`${prefix}docs/agent/testing.md`, `${prefix}backlog/x.md`];
    const queue = [fx(1, scope), fx(2, [...scope])];
    const result = filterFixesByInFlightScope(queue);
    expect(result.planned).toEqual(queue);
    expect(result.planned[0]).toBe(queue[0]);
    expect(result.refusals).toEqual([]);
    expect(result.ranks.map(r => r.blocks)).toEqual([0, 0]);
    expect(scope).toEqual([`${prefix}docs/agent/testing.md`, `${prefix}backlog/x.md`]);
  });
  it('ignores prose in overlapScope while preserving the original scopes', () => {
    const queue = [1, 2].map(pr => ({ ...fx(pr, ['we:scripts/shared.mjs']),
      overlapScope: ['we:docs/agent/testing.md', 'we:backlog/x.md'] }));
    const result = filterFixesByInFlightScope(queue);
    expect(result.planned).toEqual(queue);
    expect(result.refusals).toEqual([]);
  });
  it.each(['build', 'fix'])('ignores prose on both sides of a live %s claim', (kind) => {
    for (const [scope, held] of [
      [['we:docs/'], ['we:docs/agent/testing.md']],
      [['we:backlog/x.md'], ['we:backlog/']],
    ]) {
      const claim = { meta: { num: '9', pr: 9, scope: held } };
      const result = filterFixesByInFlightScope([fx(1, scope)],
        kind === 'build' ? [claim] : [], kind === 'fix' ? [claim] : []);
      expect(result.planned.map(p => p.pr)).toEqual([1]);
      expect(result.refusals).toEqual([]);
      expect(claim.meta.scope).toBe(held);
    }
  });
  it('still refuses PRs sharing an mjs file alongside prose', () => {
    const scope = ['we:docs/agent/testing.md', 'we:backlog/x.md', 'we:scripts/shared.mjs'];
    const result = filterFixesByInFlightScope([fx(1, scope), fx(2, scope)]);
    expect(result.planned.map(p => p.pr)).toEqual([1]);
    expect(result.refusals).toEqual([expect.objectContaining({ pr: 2, kind: 'scope-overlap' })]);
    expect(result.refusals[0].why).toContain('we:scripts/shared.mjs');
  });
  it('ranks urgent PRs first and admits them past live scope claims', () => {
    const queue = [fx(1, ['we:a/x']), fx(2, ['we:b/y']), fx(3, ['we:a/x'])];
    const claims = [{ meta: { pr: 9, scope: ['we:a/'] } }];
    const result = filterFixesByInFlightScope(queue, [], claims, { urgentPrs: new Set([3]) });
    expect(result.planned.map((p) => p.pr)).toEqual([3, 2]);
    expect(result.refusals).toEqual([expect.objectContaining({ pr: 1, kind: 'scope-overlap' })]);
    expect(result.ranks[0]).toMatchObject({ pr: 3, rank: 1, urgent: true });
  });
  it('refuses a fix overlapping a live build claim as scope-overlap', () => {
    const r = filterFixesByInFlightScope([fx(1, ['we:scripts/conveyor/x.mjs'])], [{ meta: { num: '9', scope: ['we:scripts/conveyor/'] } }], []);
    expect(r.planned).toEqual([]);
    expect(r.refusals[0]).toMatchObject({ pr: 1, kind: 'scope-overlap' });
    expect(r.refusals[0].why).toMatch(/build #9/);
  });
  it('exempts the same item\'s own build claim', () => {
    const r = filterFixesByInFlightScope([fx(1, ['we:a.mjs'], '9')], [{ meta: { num: '9', scope: ['we:a.mjs'] } }], []);
    expect(r.planned).toHaveLength(1);
  });
  it('refuses the second of two overlapping fixes in one pass', () => {
    const r = filterFixesByInFlightScope([fx(1, ['we:a/x']), fx(2, ['we:a/'])], [], []);
    expect(r.planned.map((p) => p.pr)).toEqual([1]);
    expect(r.refusals[0]).toMatchObject({ pr: 2, kind: 'scope-overlap' });
  });
  it('refuses against a live fix claim on another PR, but not its own PR or a scopeless claim', () => {
    const claims = [{ meta: { pr: 3, scope: ['we:a/x'] } }, { meta: { pr: 4 } }, { meta: { pr: 1, scope: ['we:a/x'] } }];
    expect(filterFixesByInFlightScope([fx(2, ['we:a/x'])], [], claims).refusals).toHaveLength(1);
    expect(filterFixesByInFlightScope([fx(1, ['we:a/x'])], [], [claims[2]]).planned).toHaveLength(1);
    expect(filterFixesByInFlightScope([fx(2, ['we:a/x'])], [], [claims[1]]).planned).toHaveLength(1);
  });
  it('passes disjoint scopes', () => {
    const r = filterFixesByInFlightScope([fx(1, ['we:a/x']), fx(2, ['we:b/y'])], [{ meta: { num: '9', scope: ['we:c/'] } }], []);
    expect(r.planned).toHaveLength(2);
    expect(r.refusals).toEqual([]);
  });
});

describe('fair overlap queue', () => {
  const scope = ['we:scripts/pr-land.mjs'];
  const fx = (pr, hour, reviewHuman = false) => ({ pr, scope, reviewHuman, waitingSince: `2026-09-30T${hour}:00:00Z` });
  it('grants the oldest waiter before a PR returning for round two, independent of input order', () => {
    const queue = [fx(3103, '14'), fx(3090, '13'), fx(3033, '12')];
    expect(filterFixesByInFlightScope(queue).planned.map((p) => p.pr)).toEqual([3033]);
    expect(filterFixesByInFlightScope(queue.slice(0, 2)).planned.map((p) => p.pr)).toEqual([3090]);
  });
  it('prioritizes review:human only on a waiting-time tie', () => {
    expect(filterFixesByInFlightScope([fx(1, '12'), fx(2, '12', true)]).planned[0].pr).toBe(2);
    expect(filterFixesByInFlightScope([fx(1, '11'), fx(2, '12', true)]).planned[0].pr).toBe(1);
  });
  it('reports positions including older blocked waiters and deduplicates two claims for one PR', () => {
    const claims = [{ meta: { pr: 3103, scope } }, { meta: { pr: 3103, scope } }];
    // #3881 — these pin queue ORDER under the bound; the aging override has its own file (scope-overlap-aging).
    const { refusals } = filterFixesByInFlightScope([fx(3090, '13'), fx(3033, '12')], [], claims, { maxWaitMinutes: null });
    expect(refusals[0].why).toContain('waiting 2nd behind #3103 on we:scripts/pr-land.mjs');
    expect(refusals[1]).toMatchObject({ pr: 3090, queuePosition: 3 });
    expect(refusals[1].why).toContain('waiting 3rd behind #3103, #3033');
  });
  it('does not bypass a blocked older waiter through another file', () => {
    const older = { ...fx(1, '12'), scope: ['we:a', 'we:b'] };
    expect(filterFixesByInFlightScope([older, { ...fx(2, '13'), scope: ['we:b'] }], [],
      [{ meta: { pr: 3, scope: ['we:a'] } }], { maxWaitMinutes: null }).planned).toEqual([]);
  });
  it('carries waiting age and human priority through scope planning', () => {
    const { planned } = planFixesFromReconcile([{ kind: 'fix', prNumber: 3033, headRefName: 'feature',
      files: ['scripts/pr-land.mjs'], labels: ['review:human'], waitingSince: '2026-09-30T12:00:00Z' }], () => null, () => []);
    expect(planned[0]).toMatchObject({ waitingSince: '2026-09-30T12:00:00Z', reviewHuman: true });
  });
});

describe('actual PR ownership and unblock ranking (2026-10-01)', () => {
  const testFile = 'scripts/operations/__tests__/review-dispatch.test.mjs';
  const card = 'backlog/4474-prevention.md';
  const now = Date.parse('2026-10-01T12:00:00Z');
  const fix = (pr, scope, waitingSince = '2026-10-01T11:30:00Z') => ({ pr, scope, waitingSince });
  const entries = [
    { kind: 'fix', prNumber: 3336, headRefName: 'lane/4474-prepare-prevention', files: [card] },
    { kind: 'fix', prNumber: 3311, headRefName: 'lane/4475-routing-policy', files: [testFile] },
  ];
  const find = (num) => ({ num, scope: [`we:${testFile}`] });

  it('replays #3311 vs card-only #3336: both can proceed while edit fences remain intact', () => {
    const { planned } = planFixesFromReconcile(entries, find, () => []);
    expect(planned[0].scope).toEqual([`we:${testFile}`]);
    expect(planned[0].overlapScope).toEqual([`we:${card}`]);
    expect(filterFixesByInFlightScope(planned).planned.map((p) => p.pr)).toEqual([3311, 3336]);
    const sameCard = { ...fix(3340, [`we:${card}`]), waitingSince: undefined };
    const sharedCard = filterFixesByInFlightScope([planned[0], sameCard]);
    expect(sharedCard.refusals).toEqual([]);
    expect(sharedCard.planned).toEqual([planned[0], sameCard]);
    expect(sharedCard.planned[0].scope).toEqual([`we:${testFile}`]);
    expect(sharedCard.planned[0].overlapScope).toEqual([`we:${card}`]);
  });

  it.each([true, false])('refreshes an old live claim from actual files (snapshot=%s)', (snapshot) => {
    const reads = [];
    const out = runReconcileFixDispatch({
      root: '/repo', repo: 'we', checkStaleness: FRESH,
      reconcile: () => ({ dispatch: [entries[1]], refusals: [],
        openPrFiles: snapshot ? [{ pr: 3336, files: [card] }] : [] }),
      findItemFn: find, loadItems: () => [], pickFreeLanes: () => [1],
      listBuildClaims: () => [],
      listFixClaims: () => [{ meta: { repo: 'we', pr: 3336, scope: [`we:${testFile}`] } }],
      fetchItemlessDiffPaths: (pr) => { reads.push(pr); return [card]; },
      dispatch: (entry) => ({ pr: entry.pr }), tryResume: () => ({ resumed: false }),
    });
    expect(out.refusals).toEqual([]);
    expect(out.dispatched).toEqual([{ pr: 3311 }]);
    expect(reads).toEqual(snapshot ? [] : [3336]);
    expect(out.scopeRanks).toEqual([{ pr: 3311, rank: 1, blocks: 0, ageHours: 0, score: 0, aged: false }]);
  });

  describe('stood-down PRs release their scope hold (live #3834 blocking #3787)', () => {
    const agents = 'AGENTS.md';
    const standDown = { kind: 'stood-down', prNumber: 3834 };
    const claim3834 = { meta: { repo: 'web-everything/web-everything', pr: 3834, scope: [`we:${agents}`] } };
    const e3787 = { kind: 'fix', prNumber: 3787, headRefName: 'lane/3787-x', files: [agents, 'docs/agent/platform-decisions.md'] };
    const run = (refusals, claims) => runReconcileFixDispatch({
      root: '/repo', repo: 'we', checkStaleness: FRESH,
      reconcile: () => ({ dispatch: [e3787], refusals, openPrFiles: [{ pr: 3834, files: [agents] }, { pr: 3787, files: e3787.files }] }),
      findItemFn: () => null, loadItems: () => [], pickFreeLanes: () => [1],
      listBuildClaims: () => [], listFixClaims: () => claims,
      fetchItemlessDiffPaths: () => e3787.files,
      dispatch: (entry) => ({ pr: entry.pr }), tryResume: () => ({ resumed: false }),
    });

    it('BEFORE the stand-down is answered: #3834 holds no slot, so #3787 is dispatched, not refused scope-overlap', () => {
      const out = run([standDown], [claim3834]);
      expect(out.refusals.filter((r) => r.kind === 'scope-overlap')).toEqual([]);
      expect(out.dispatched).toEqual([{ pr: 3787 }]);
      expect(out.terminalHoldsReleased).toEqual([expect.objectContaining({ pr: 3834 })]);
    });

    it('control: the same live claim WITHOUT a stand-down still serializes #3787 behind #3834', () => {
      const out = run([], [claim3834]);
      expect(out.dispatched).toEqual([]);
      expect(out.refusals[0]).toMatchObject({ pr: 3787, kind: 'scope-overlap' });
      expect(out.refusals[0].why).toContain('behind #3834');
    });

    it('once answered (no stood-down refusal any more) the PR re-enters and holds its slot normally', () => {
      expect(run([], [claim3834]).terminalHoldsReleased).toBeUndefined();
    });

    it('dropTerminalFixClaims only drops stood-down PRs of the same repo, never other refusals', () => {
      const other = { meta: { repo: 'web-everything/web-everything', pr: 3849 } };
      const foreign = { meta: { repo: 'plateauapp/plateau-app', pr: 3834 } };
      const repoOf = (slug) => (slug.startsWith('plateau') ? 'plateau-app' : 'we');
      const out = dropTerminalFixClaims([claim3834, other, foreign],
        [standDown, { kind: 'cap-exhausted', prNumber: 3849 }, { kind: 'draft', prNumber: 3849 }], { repoKey: 'we', repoOf });
      expect(out.claims).toEqual([other, foreign]);
      expect(out.released.map((r) => r.pr)).toEqual([3834]);
    });
  });

  it('refuses a planned fix if its actual diff cannot be observed', () => {
    const { planned, refusals } = planFixesFromReconcile([{ ...entries[1], files: undefined }],
      find, () => [], () => [], 'we', () => null);
    expect(planned).toEqual([]);
    expect(refusals[0].kind).toBe('scope-read-failed');
  });

  it('ranks the 63-file #3311 shape before small older waiters and counts each PR once', () => {
    const scope = Array.from({ length: 63 }, (_, i) => `we:file-${i}`);
    const queue = [fix(3329, [scope[0]], '2026-10-01T11:00:00Z'),
      fix(3311, scope), ...[1, 2, 3, 4].map((n) => fix(3400 + n, [scope[n], scope[n + 5]]))];
    const out = filterFixesByInFlightScope(queue, [], [], { now });
    expect(out.planned.map((p) => p.pr)).toEqual([3311]);
    expect(out.ranks[0]).toEqual({ pr: 3311, blocks: 5, ageHours: 0, score: 5, aged: false, rank: 1 });
    expect(out.refusals.every((r) => r.why.includes('#3311'))).toBe(true);
    expect(filterFixesByInFlightScope([...queue].reverse(), [], [], { now })).toEqual(out);
  });

  it('raises age hourly and guarantees oldest-first service after 24h despite fresh high fan-out', () => {
    const old = fix(1, ['we:a'], '2026-09-30T12:00:00Z');
    const scope = ['we:a', ...Array.from({ length: 30 }, (_, i) => `we:b${i}`)];
    const fresh = [fix(2, scope), ...scope.slice(1).map((file, i) => fix(i + 3, [file]))];
    const out = filterFixesByInFlightScope([old, ...fresh], [], [], { now });
    expect(out.ranks[0]).toMatchObject({ pr: 1, ageHours: 24, aged: true, rank: 1 });
    expect(out.planned[0].pr).toBe(1);
    expect(filterFixesByInFlightScope([old, ...fresh], [], [], { now: now - 3_600_000 }).ranks[0].pr).toBe(2);
  });

  it('a live build or fixer still wins over the highest-ranked waiter', () => {
    const queue = [fix(1, ['we:a', 'we:b']), fix(2, ['we:a']), fix(3, ['we:b'])];
    for (const [builds, fixes] of [[[{ meta: { num: '9', scope: ['we:a'] } }], []],
      [[], [{ meta: { pr: 9, scope: ['we:a'] } }]]]) {
      expect(filterFixesByInFlightScope(queue, builds, fixes, { now }).planned).toEqual([]);
    }
  });
});

it('fetches the full diff when the shared GraphQL snapshot hits its 100-file cap', () => {
  const files = Array.from({ length: 100 }, (_, i) => `file-${i}`);
  const read = vi.fn(() => [...files, 'scripts/last.mjs']);
  const { planned } = planFixesFromReconcile([{ kind: 'fix', prNumber: 3311,
    headRefName: 'lane/3438-routing', files }], findItemStub, () => [], () => [], 'we', read);
  expect(read).toHaveBeenCalledTimes(1);
  expect(planned[0].overlapScope).toEqual([...files, 'scripts/last.mjs'].map((p) => `we:${p}`));
});

it('keeps the live claim conservative on a failed diff read and preserves foreign claims', () => {
  const read = vi.fn(() => null);
  const result = runReconcileFixDispatch({ root: '/repo', checkStaleness: FRESH, repo: 'we',
    reconcile: () => ({ dispatch: [{ kind: 'fix', prNumber: 1, headRefName: 'lane/3438-fix', files: ['x'] }], refusals: [] }),
    findItemFn: findItemStub, loadItems: () => [], listBuildClaims: () => [],
    listFixClaims: () => [{ meta: { repo: 'we', pr: 2, scope: ['we:x'] } },
      { meta: { repo: 'fui', pr: 3, scope: ['fui:x'] } }],
    fetchItemlessDiffPaths: read, pickFreeLanes: () => [1],
    dispatch: () => { throw new Error('must remain held'); },
  });
  expect(read.mock.calls).toEqual([[2]]);
  expect(result.dispatched).toEqual([]);
  expect(result.refusals[0]).toMatchObject({ kind: 'scope-overlap', pr: 1 });
});

// Live 2026-10-09, PR #4624: identify the fix pass and narrow lag to its own code.
describe('fix dispatch staleness contract', () => {
  it('recognizes its runtime closure and fails closed when that closure is unknown', async () => {
    const { isFixCodePath, fixCodeClosure, FIX_STALE_GUARD_OPTS, FIX_DISPATCH_STALE_LABEL } = await import('../reconcile-fix-dispatch.mjs');
    expect(fixCodeClosure().files.has('scripts/conveyor/reconcile-core.mjs')).toBe(true);
    expect(isFixCodePath('scripts/conveyor/reconcile-core.mjs')).toBe(true);
    expect(isFixCodePath('backlog/x.md')).toBe(false);
    const closure = { complete: true, files: new Set(['scripts/conveyor/reconcile-core.mjs']), bareDeps: false, jsonNames: new Set() };
    expect(isFixCodePath('scripts/conveyor/reconcile-core.mjs', { closure })).toBe(true);
    expect(isFixCodePath('scripts/unrelated.mjs', { closure })).toBe(false);
    for (const unknown of [null, { ...closure, complete: false }]) {
      expect(isFixCodePath('scripts/unrelated.mjs', { closure: unknown })).toBe(true);
      expect(isFixCodePath('backlog/x.md', { closure: unknown })).toBe(false);
      expect(isFixCodePath('', { closure: unknown })).toBe(false);
    }
    expect(FIX_DISPATCH_STALE_LABEL).toBe('reconcile-fix-dispatch');
    expect(FIX_STALE_GUARD_OPTS.label).toBe('reconcile-fix-dispatch');
    expect(FIX_STALE_GUARD_OPTS.dispatchPath('scripts/conveyor/reconcile-core.mjs')).toBe(true);
  });

  it('names the fix pass in a stale refusal before reading the plan', () => {
    const previous = process.env.WE_DAEMON_MANAGED_CLONE;
    delete process.env.WE_DAEMON_MANAGED_CLONE;
    const reconcile = vi.fn();
    try {
      expect(() => runReconcileFixDispatch({
        root: '/repo', reconcile, checkStaleness: () => ({ action: 'warn', behind: 3, ahead: 1, dirty: false }),
      })).toThrow(/^reconcile-fix-dispatch:.*STALE code/);
      expect(reconcile).not.toHaveBeenCalled();
    } finally {
      if (previous === undefined) delete process.env.WE_DAEMON_MANAGED_CLONE;
      else process.env.WE_DAEMON_MANAGED_CLONE = previous;
    }
  });
});

describe('routed Codex fallback', () => {
  it('routes repeated unproductive Codex repairs to Claude for this head only', () => {
    const planned = { repo: 'fui', pr: 7, isConflict: true, headRefOid: 'abc' };
    const readRouted = vi.fn(() => ({ 'fui#7': [{ head: 'abc', outcome: 'failed' }, { head: 'abc', outcome: 'no-change' }] }));
    const options = { launcherAvailable: true, readRouted };
    expect(routeFixExecutor(planned, options)).toMatchObject({ executor: 'claude' });
    expect(readRouted).toHaveBeenCalledWith({ repo: 'fui', pr: 7 });
    expect(routeFixExecutor({ ...planned, headRefOid: 'new' }, options)).toMatchObject({ executor: 'codex' });
  });
});


describe('stale-base mechanical fix brief', () => {
  const staleBase = { missing: ['standards', 'new-job'], defaultBranch: 'main' };
  it('leaves ordinary prompts alone and spells out the mechanical-only hand-back', () => {
    expect(withStaleBase('brief', null)).toBe('brief');
    const prompt = withStaleBase('brief', staleBase);
    for (const text of ['base predates required job(s) standards, new-job', 'origin/main', 'no other edit',
      'never touch any review:* label', 'conflict-fix-mark.mjs --base-ref=main', 'completion-cli report', 'fix-end']) {
      expect(prompt).toContain(text);
    }
    expect(withPlannedContext('brief', { staleBase })).toContain(prompt);
  });
  it.each(['lane/3438-wire-reconcile-pass', 'some-hand-opened-branch'])('carries staleBase through planning %s', headRefName => {
    const { planned, refusals } = planFixesFromReconcile([{
      kind: 'fix', prNumber: 1764, headRefName, isConflict: true, mode: 'stale-base-rebase', staleBase,
    }], findItemStub, () => [], () => [], 'we', () => ['src/x.ts']);
    expect(refusals).toEqual([]);
    expect(planned).toMatchObject([{ isConflict: true, staleBase }]);
    expect(withPlannedContext('brief', planned[0])).toContain('base predates required job(s) standards, new-job');
  });
});


it('fills a planned fix brief from a combined item scope entry without throwing', () => {
  const { planned, refusals } = planFixesFromReconcile([
    { kind: 'fix', prNumber: 6193, headRefName: 'lane/7594-fixture' },
  ], () => ({ num: '7594', slug: 'fixture', scope: ['we:a we:b'] }), () => []);
  expect(refusals).toEqual([]);
  expect(planned).toHaveLength(1);
  const spawnAgent = vi.fn(() => '');
  expect(() => dispatchFix({ ...planned[0], lane: 9 }, {
    root: '/repo', grantConflictHelper: vi.fn(), readBrief: () => REAL_TEMPLATE_STUB,
    mintSessionId: () => '11111111-1111-4111-8111-111111111111', spawnAgent,
  })).not.toThrow();
  expect(spawnAgent).toHaveBeenCalledTimes(1);
  expect(spawnAgent.mock.calls[0][0].at(-1)).toContain('--scope=we:a,we:b ');
});

it('returns the card-at-ref scope entries unsplit, so the resolver can judge each authored entry whole', () => {
  const exec = vi.fn(() => Buffer.from('---\nscope: ["we:a b", "we:a"]\n---\n').toString('base64'));
  expect(fetchCardScopeAtRef('backlog/7594-fixture.md', 'sha', { exec, root: '/repo' }))
    .toEqual(['we:a b', 'we:a']);
});

// Red-team break on #6424: splitting an unmerged card's combined entry must not let a safe piece survive
// alone when another piece of the SAME entry is unsafe — that silently narrowed the fix fence to the safe
// piece instead of rejecting the whole entry (and falling back to the PR's full diff) as before the split.
describe('card-at-ref scope: one unsafe piece rejects its whole authored entry', () => {
  const cardScope = (yamlList) => {
    const exec = vi.fn(() => Buffer.from(`---\nscope: ${yamlList}\n---\n`).toString('base64'));
    return (path, ref) => fetchCardScopeAtRef(path, ref, { exec, root: '/repo' });
  };
  const resolveWith = (yamlList) => resolvePrWorkUnit({
    repo: 'we',
    pr: { number: 7594, headRefName: 'lane/7594-fixture', headRefOid: 'cafe'.repeat(10) },
    findItem: () => null,
    fetchDiffPaths: () => ['backlog/7594-fixture.md', 'a.mjs', 'b.mjs', 'c.mjs'],
    fetchCardScopeAtRef: cardScope(yamlList),
  });

  it('mixed comma + whitespace separators fall back to the full diff, keeping a, b and c in scope', () => {
    const unit = resolveWith('["we:a.mjs,we:b.mjs we:c.mjs"]');
    expect(unit.scopeSource).toBe('diff');
    expect(unit.scope).toEqual(['we:backlog/7594-fixture.md', 'we:a.mjs', 'we:b.mjs', 'we:c.mjs']);
  });

  it.each([
    ['a `..` piece', '["we:c.mjs we:../c.mjs"]'],
    ['a leading-slash piece', '["we:c.mjs /c.mjs"]'],
    ['a single glob piece', '["we:c.mjs we:*.mjs"]'],
    ['a control-character piece', '["we:c.mjs we:b\\x01.mjs"]'],
  ])('%s drops the whole entry, never its safe sibling alone', (_label, yamlList) => {
    const unit = resolveWith(yamlList);
    expect(unit.scopeSource).toBe('diff');
    expect(unit.scope).toEqual(['we:backlog/7594-fixture.md', 'we:a.mjs', 'we:b.mjs', 'we:c.mjs']);
  });

  it.each([
    ['a piece outside the diff', '["we:a.mjs we:zz.mjs"]'],
    // the split inherits only the repo prefix, not a folder: `b.mjs` reads as `we:b.mjs`, not `we:x/b.mjs`
    ['a bare piece that loses its sibling folder', '["we:c.mjs x/b.mjs"]'],
  ])('%s drops the whole entry (containment is all-or-nothing too)', (_label, yamlList) => {
    const unit = resolveWith(yamlList);
    expect(unit.scopeSource).toBe('diff');
    expect(unit.scope).toEqual(['we:backlog/7594-fixture.md', 'we:a.mjs', 'we:b.mjs', 'we:c.mjs']);
  });

  it('a bad entry is dropped alone; a separate clean entry still forms the card scope', () => {
    const unit = resolveWith('["we:a.mjs,we:b.mjs we:c.mjs", "we:b.mjs c.mjs"]');
    expect(unit.scopeSource).toBe('card');
    expect(unit.scope).toEqual(['we:b.mjs', 'we:c.mjs']);
  });

  it('a clean combined entry still splits into card scope', () => {
    const unit = resolveWith('["we:a.mjs b.mjs"]');
    expect(unit.scopeSource).toBe('card');
    expect(unit.scope).toEqual(['we:a.mjs', 'we:b.mjs']);
  });
});

describe('runReconcileFixDispatch — PR deadline and cursor', () => {
  it('expires between PRs before claim admission, resume or lane allocation, then resumes with cursor wraparound', () => {
    let time = 10;
    const acquireClaim = vi.fn();
    const dispatch = vi.fn(entry => {
      acquireClaim({ pr: entry.pr, lane: entry.lane });
      time += 1;
      return { pr: entry.pr, lane: entry.lane };
    });
    const tryResume = vi.fn(() => ({ resumed: false, resumeAttempt: null }));
    const tryResumeRound = vi.fn(() => ({ resumed: false, resumeAttempt: null }));
    const tryAdmit = vi.fn(() => ({ admit: true }));
    const options = { root: '/repo', checkStaleness: FRESH, now: () => time, deadlineAt: 10,
      fixSettings: { conflictFixesPerPass: 0, conflictFixExemptPerPass: 0 },
      reconcile: () => ({ dispatch: [
        { kind: 'fix', prNumber: 1764, headRefName: 'fix-branch-1764' },
        { kind: 'fix', prNumber: 1765, headRefName: 'fix-branch-1765', labels: [CONFLICT_LABEL] },
        { kind: 'fix', prNumber: 1766, headRefName: 'fix-branch-1766', attempts: 2 },
      ], refusals: [] }),
      findItemFn: () => null, loadItems: () => [], fetchItemlessDiffPaths: pr => [`src/${pr}.ts`],
      pickFreeLanes: () => [2, 9, 10], listBuildClaims: () => [], listFixClaims: () => [],
      priorityShadow: null, dispatchThrottle: { tryAdmit }, tryResume, tryResumeRound, dispatch,
    };
    const first = runReconcileFixDispatch(options);
    expect(first).toMatchObject({ handled: 1, deferred: [1765, 1766], nextCursor: 1765 });
    expect(tryAdmit).toHaveBeenCalledTimes(1);
    expect(tryResume).not.toHaveBeenCalled();
    expect(tryResumeRound).not.toHaveBeenCalled();
    expect(acquireClaim.mock.calls).toEqual([[{ pr: 1764, lane: 2 }]]);
    expect(dispatch.mock.calls.map(([entry]) => [entry.pr, entry.lane])).toEqual([[1764, 2]]);

    vi.clearAllMocks();
    const second = runReconcileFixDispatch({ ...options, cursor: first.nextCursor, deadlineAt: time });
    expect(second).toMatchObject({ handled: 1, deferred: [1766, 1764], nextCursor: 1766 });
    expect(tryAdmit).toHaveBeenCalledTimes(1);
    expect(tryResume.mock.calls.map(([entry]) => entry.pr)).toEqual([1765]);
    expect(tryResumeRound).not.toHaveBeenCalled();
    expect(acquireClaim.mock.calls).toEqual([[{ pr: 1765, lane: 2 }]]);

    vi.clearAllMocks();
    const third = runReconcileFixDispatch({ ...options, cursor: second.nextCursor, deadlineAt: 100 });
    expect(third).toMatchObject({ handled: 3, deferred: [], nextCursor: null });
    expect(tryAdmit).toHaveBeenCalledTimes(3);
    expect(tryResume.mock.calls.map(([entry]) => entry.pr)).toEqual([1765]);
    expect(tryResumeRound.mock.calls.map(([entry]) => entry.pr)).toEqual([1766]);
    expect(acquireClaim.mock.calls).toEqual([
      [{ pr: 1766, lane: 2 }], [{ pr: 1764, lane: 9 }], [{ pr: 1765, lane: 10 }],
    ]);
    expect(dispatch.mock.calls.map(([entry]) => [entry.pr, entry.lane])).toEqual([[1766, 2], [1764, 9], [1765, 10]]);
  });

  it('yields between dispatches, resumes deferred PRs first, and wraps without starving earlier PRs', () => {
    let time = 10;
    const touched = [];
    const options = { root: '/repo', checkStaleness: FRESH, now: () => time, deadlineAt: 10,
      reconcile: () => ({ dispatch: [1764, 1765, 1766].map(prNumber => ({ kind: 'fix', prNumber,
        headRefName: `fix-branch-${prNumber}` })), refusals: [] }),
      findItemFn: () => null, loadItems: () => [], fetchItemlessDiffPaths: pr => [`src/${pr}.ts`],
      pickFreeLanes: () => [2, 9, 10], listBuildClaims: () => [], listFixClaims: () => [],
      priorityShadow: null, tryResumeRound: null,
      dispatch: entry => { touched.push(entry.pr); time += 1; return { pr: entry.pr }; },
    };
    const first = runReconcileFixDispatch(options);
    expect(touched).toEqual([1764]);
    expect(first).toMatchObject({ handled: 1, deferred: [1765, 1766], nextCursor: 1765 });
    touched.length = 0;
    const second = runReconcileFixDispatch({ ...options, cursor: first.nextCursor, deadlineAt: time });
    expect(touched).toEqual([1765]);
    expect(second).toMatchObject({ handled: 1, deferred: [1766, 1764], nextCursor: 1766 });
    touched.length = 0;
    const third = runReconcileFixDispatch({ ...options, cursor: second.nextCursor, deadlineAt: 100 });
    expect(touched).toEqual([1766, 1764, 1765]);
    expect(third).toMatchObject({ handled: 3, deferred: [], nextCursor: null });
  });
});

describe('runReconcileFixDispatch — progress guarantee', () => {
  it('a reconcile that always overruns the budget still dispatches one PR every pass (no starvation)', () => {
    let time = 0;
    const touched = [];
    const options = { root: '/repo', checkStaleness: FRESH, now: () => time,
      reconcile: () => { time += 1000; return { dispatch: [1764, 1765].map(prNumber => ({ kind: 'fix', prNumber,
        headRefName: `fix-branch-${prNumber}` })), refusals: [] }; },
      findItemFn: () => null, loadItems: () => [], fetchItemlessDiffPaths: pr => [`src/${pr}.ts`],
      pickFreeLanes: () => [2, 9, 10], listBuildClaims: () => [], listFixClaims: () => [],
      priorityShadow: null, tryResumeRound: null,
      dispatch: entry => { touched.push(entry.pr); return { pr: entry.pr }; } };
    let cursor;
    for (let pass = 0; pass < 2; pass += 1) {
      const result = runReconcileFixDispatch({ ...options, deadlineAt: time + 100, cursor });
      expect(result.handled).toBeGreaterThanOrEqual(1);
      cursor = result.nextCursor ?? undefined;
    }
    // The budget bounds dispatch work, not the reconcile read, so an overrunning read no longer defers PRs.
    expect(touched).toEqual([1764, 1765, 1764, 1765]);
  });
});

// S1 interface: shouldYield() is checked only after handled >= 1, before
// throttle/claim/resume/lane pop. Result adds yieldedForAdoption and keeps the cursor.
describe('runReconcileFixDispatch — adoption safe point', () => {
  it('shouldYield with handled=1 defers remaining PRs without taking their claims or lanes', () => {
    let candidateReady = false;
    const claim = vi.fn();
    const tryAdmit = vi.fn(() => ({ admit: true }));
    const tryResume = vi.fn(() => ({ resumed: false }));
    const dispatch = vi.fn(entry => {
      claim({ pr: entry.pr, lane: entry.lane });
      candidateReady = true;
      return { pr: entry.pr, lane: entry.lane };
    });
    const result = runReconcileFixDispatch({
      root: '/repo', checkStaleness: FRESH, now: () => 0, deadlineAt: 100000,
      shouldYield: () => candidateReady,
      reconcile: () => ({ dispatch: [1764, 1765, 1766].map(prNumber => ({ kind: 'fix', prNumber,
        headRefName: `fix-branch-${prNumber}`, labels: [CONFLICT_LABEL] })), refusals: [] }),
      findItemFn: () => null, loadItems: () => [], fetchItemlessDiffPaths: pr => [`src/${pr}.ts`],
      pickFreeLanes: () => [2, 9, 10], listBuildClaims: () => [], listFixClaims: () => [],
      priorityShadow: null, tryResumeRound: null, tryResume, dispatch,
      dispatchThrottle: { tryAdmit }, stepLog: () => {},
    });
    expect(result).toMatchObject({ handled: 1, deferred: [1765, 1766], nextCursor: 1765,
      yieldedForAdoption: true });
    expect(tryAdmit).toHaveBeenCalledTimes(1);
    expect(tryResume.mock.calls.map(([entry]) => entry.pr)).toEqual([1764]);
    expect(dispatch.mock.calls.map(([entry]) => [entry.pr, entry.lane])).toEqual([[1764, 2]]);
    expect(claim.mock.calls).toEqual([[{ pr: 1764, lane: 2 }]]);
    expect(result.refusals).toEqual([]); // deferred is resumable work, not a refusal
  });
});


describe('fix pass PR metadata snapshot', () => {
  it('pins the null-repo dispatch default to canonical WE with one view per PR per pass', () => {
    const exec = vi.spyOn(ghThrottle, 'execFileSyncThrottled').mockImplementation((_cmd, argv) => {
      if (argv[0] === 'pr' && argv[1] === 'diff') throw new Error('HTTP 406: diff too large');
      if (argv[0] === 'pr' && argv[1] === 'view') return JSON.stringify({
        number: 7, baseRefName: 'main', headRefOid: 'head', labels: [],
      });
      if (argv[0] === 'api') return JSON.stringify(['a.mjs']);
      throw new Error(`unexpected command: ${argv.join(' ')}`);
    });
    try {
      for (let pass = 1; pass <= 2; pass++) {
        const result = runReconcileFixDispatch({
          root: '/repo', repo: null, checkStaleness: FRESH,
          reconcile: () => ({ dispatch: [
            { kind: 'fix', prNumber: 7, headRefName: 'manual-branch' },
            { kind: 'fix', prNumber: 7, headRefName: 'manual-branch' },
          ], refusals: [], notes: [] }),
          loadItems: () => [], pickFreeLanes: () => [],
          listBuildClaims: () => [], listFixClaims: () => [],
          priorityShadow: null, stepLog: () => {},
        });
        expect(result.refusals).toEqual([
          expect.objectContaining({ pr: 7, kind: 'scope-overlap' }),
          expect.objectContaining({ pr: 7, kind: 'no-lane' }),
        ]);
        const views = exec.mock.calls.filter(([, argv]) => argv[0] === 'pr' && argv[1] === 'view');
        expect(views).toHaveLength(pass);
        expect(views.at(-1)[1].slice(0, 5)).toEqual([
          'pr', 'view', '7', '--repo', 'web-everything/web-everything',
        ]);
      }
    } finally { exec.mockRestore(); }
  });

  it('normalizes internal repo keys before executing and shares their canonical cache entry', () => {
    const exec = vi.fn(() => JSON.stringify({ number: 7, body: 'description' }));
    const readPrView = createFixPassPrReader({ exec, repo: 'we' });
    expect(readPrView(7)).toEqual({ number: 7, body: 'description' });
    expect(readPrView(7, 'web-everything/web-everything')).toEqual({ number: 7, body: 'description' });
    expect(exec).toHaveBeenCalledTimes(1);
    expect(exec.mock.calls[0][1].slice(0, 5)).toEqual(['pr', 'view', '7', '--repo', 'web-everything/web-everything']);
    readPrView(8, 'we');
    expect(exec).toHaveBeenCalledTimes(2);
    expect(exec.mock.calls[1][1].slice(0, 5)).toEqual(['pr', 'view', '8', '--repo', 'web-everything/web-everything']);
  });

  it('shares exactly one union pr view across fallback, restack snapshot and replay, refreshing next pass', () => {
    let head = 'first';
    const exec = vi.fn((_cmd, argv) => {
      if (argv[0] === 'pr' && argv[1] === 'view') return JSON.stringify({
        number: Number(argv[2]), headRefName: 'lane/item', headRefOid: head, baseRefName: 'main',
        labels: [], state: 'OPEN', files: [{ path: 'a.mjs' }], body: 'description', isCrossRepository: false,
      });
      if (argv[0] === 'api') return JSON.stringify(['a.mjs']);
      throw new Error(`unexpected command: ${argv.join(' ')}`);
    });
    for (const expectedHead of ['first', 'second']) {
      head = expectedHead;
      const before = exec.mock.calls.filter(([, args]) => args[1] === 'view').length;
      const readPrView = createFixPassPrReader({ exec, repo: 'web-everything/web-everything' });
      expect(fetchPrFilesPaginated(7, { exec, readPrView })).toEqual(['a.mjs']);
      expect(readPrView(7)).toMatchObject({ headRefOid: expectedHead, body: 'description', isCrossRepository: false });
      const replay = replayFixLaunch({ pr: 7, round: 1, readPrView, exec,
        fixSettings: { strongerModelFromRound: 0 }, resumeRound: () => ({ decision: { resume: false, reason: 'test' } }),
      });
      expect(replay).toMatchObject({ head: expectedHead, base: 'main', state: 'OPEN' });
      // Before: three separate pr view sites for fallback, restack and replay.
      expect(exec.mock.calls.filter(([, args]) => args[1] === 'view').length - before).toBe(1);
      readPrView(8);
      readPrView(7, 'another/repo');
      expect(exec.mock.calls.filter(([, args]) => args[1] === 'view').length - before).toBe(3);
    }
    expect(exec.mock.calls[0][1].at(-1).split(',').sort()).toEqual([
      'number', 'headRefName', 'headRefOid', 'baseRefName', 'labels', 'state', 'files', 'body', 'isCrossRepository',
    ].sort());
  });

  it('keeps a failed view to one call while preserving paginated fallback and retrying next pass', () => {
    const exec = vi.fn((_cmd, argv) => {
      if (argv[1] === 'view') throw new Error('unreadable PR');
      if (argv.includes('--paginate')) return 'fallback.mjs\n';
      throw new Error('unexpected command');
    });
    const readPrView = createFixPassPrReader({ exec });
    expect(fetchPrFilesPaginated(7, { exec, readPrView })).toEqual(['fallback.mjs']);
    expect(() => readPrView(7)).toThrow('unreadable PR');
    expect(exec.mock.calls.filter(([, args]) => args[1] === 'view')).toHaveLength(1);
    expect(() => createFixPassPrReader({ exec })(7)).toThrow('unreadable PR');
    expect(exec.mock.calls.filter(([, args]) => args[1] === 'view')).toHaveLength(2);
  });
});


describe('conflict-fix deadline exemption', () => {
  const row = (prNumber, extra = {}) => ({ kind: 'fix', prNumber, headRefName: `fix-${prNumber}`, ...extra });
  const mechanical = pr => row(pr, { isConflict: true, conflictFixMechanical: true, baseRefName: 'main' });
  const run = (rows, extra = {}) => {
    let time = 10;
    return runReconcileFixDispatch({
      root: '/repo', checkStaleness: FRESH, now: () => time, deadlineAt: 10,
      reconcile: () => ({ dispatch: rows, refusals: [] }),
      findItemFn: () => null, loadItems: () => [], fetchItemlessDiffPaths: pr => [`src/${pr}.ts`],
      pickFreeLanes: () => [1, 2, 3, 4, 5, 6], listBuildClaims: () => [], listFixClaims: () => [],
      priorityShadow: null, tryResumeRound: null, tryResume: () => ({ resumed: false }),
      fixSettings: { conflictFixExemptPerPass: 3 },
      dispatch: entry => { time++; return { pr: entry.pr }; }, ...extra,
    });
  };
  const conflicts = () => [1, 2, 3, 4, 5, 6].map(pr => row(pr, { isConflict: true, baseRefName: 'main' }));
  const pass = (cap, extra = {}) => run(conflicts(), {
    now: () => 11, fixSettings: { conflictFixesPerPass: cap, conflictFixExemptPerPass: 0 }, ...extra,
  });
  it('dispatches six conflicts past an already expired deadline when the allowance is six', () => {
    expect(pass(6)).toMatchObject({ dispatched: [1, 2, 3, 4, 5, 6].map(pr => ({ pr })), deferred: [] });
  });
  it('allows six conflicts under the default allowance of sixteen', () => {
    expect(pass(16).dispatched).toHaveLength(6);
  });
  it('still binds conflict launches to the fix cap', () => {
    let admitted = 0;
    const tryAdmit = vi.fn(() => ++admitted <= 3 ? { admit: true } : { admit: false, kind: 'fix-cap', why: 'full' });
    const result = pass(6, { dispatchThrottle: { tryAdmit } });
    expect(result.dispatched).toEqual([1, 2, 3].map(pr => ({ pr })));
    expect(result.refusals.filter(r => r.kind === 'fix-cap')).toHaveLength(3);
    expect(tryAdmit).toHaveBeenCalledTimes(6);
  });
  it('dispatches two conflicts and defers four with an allowance of two', () => {
    expect(pass(2)).toMatchObject({ dispatched: [{ pr: 1 }, { pr: 2 }], deferred: [3, 4, 5, 6] });
  });
  it('zero restores the one-per-pass stop without mechanical exemptions', () => {
    expect(pass(0)).toMatchObject({ dispatched: [{ pr: 1 }], deferred: [2, 3, 4, 5, 6] });
  });
  it.each([[6, 3, 6], [2, 3, 3], [0, 3, 3]])('overlapping budgets %i and %i dispatch at most %i conflicts', (cap, exempt, count) => {
    expect(run([1, 2, 3, 4, 5, 6].map(mechanical), { now: () => 11,
      fixSettings: { conflictFixesPerPass: cap, conflictFixExemptPerPass: exempt } }).dispatched).toHaveLength(count);
  });
  it('bounds mixed mechanical and other conflicts by the larger budget', () => {
    expect(run([...conflicts().slice(0, 2), ...[3, 4, 5, 6].map(mechanical)], { now: () => 11,
      fixSettings: { conflictFixesPerPass: 2, conflictFixExemptPerPass: 3 } }).dispatched).toHaveLength(3);
  });
  it('excludes restacks from the general conflict allowance', () => {
    // Restack metadata is derived from stack evidence after planning, not copied from reconcile rows.
    expect(run([row(1), row(2, { isConflict: true })], { now: () => 11,
      prStack: () => ({ pairs: [{ top: 2, bottom: 1, bottomOpen: true,
        bottomRef: 'lane/bottom', bottomHead: 'bottom-head', inSync: false }] }),
      prStackSettings: { detect: true, bottomFirst: true, restack: true, restackMaxRounds: 3 },
      fixSettings: { conflictFixesPerPass: 6, conflictFixExemptPerPass: 0 },
    })).toMatchObject({ dispatched: [{ pr: 1 }], deferred: [2] });
  });
  it('routes conflicts to Codex by default when routing allows and bypasses Claude resume', () => {
    const route = vi.fn(entry => routeFixExecutor(entry, { launcherAvailable: true, readRouted: () => ({}), criticalFor: () => false }));
    const tryResume = vi.fn(() => { throw Error('Codex must not resume Claude'); });
    const dispatch = vi.fn(entry => ({ pr: entry.pr }));
    expect(pass(6, { fixExecutorRoute: route, tryResume, dispatch }).dispatched).toHaveLength(6);
    expect(route.mock.results.every(r => r.value.executor === 'codex')).toBe(true);
    expect(tryResume).not.toHaveBeenCalled();
  });
  it('dispatches two proven conflicts after the deadline, scanning past a non-exempt PR', () => {
    expect(run([row(1), row(2), mechanical(3), mechanical(4)]))
      .toMatchObject({ handled: 3, dispatched: [{ pr: 1 }, { pr: 3 }, { pr: 4 }], deferred: [2], nextCursor: 2 });
  });
  it('honours cap three even when more proven conflicts are planned', () => {
    expect(run([row(1), ...[2, 3, 4, 5, 6].map(mechanical)]))
      .toMatchObject({ dispatched: [{ pr: 1 }, { pr: 2 }, { pr: 3 }, { pr: 4 }], deferred: [5, 6] });
  });
  it.each([0, undefined, -1, '3', 1.5])('disables exemptions for zero or invalid runtime cap %j', cap => {
    expect(run([row(1), mechanical(2)], { fixSettings: { conflictFixExemptPerPass: cap } }))
      .toMatchObject({ dispatched: [{ pr: 1 }], deferred: [2] });
  });
  it('defers a non-mechanical conflict and refuses a label-only exemption', () => {
    expect(run([row(1), row(2, { isConflict: true }), row(3, { labels: [CONFLICT_LABEL], conflictFixMechanical: true })]))
      .toMatchObject({ dispatched: [{ pr: 1 }], deferred: [2, 3] });
  });
  it('keeps the launch throttle guard on exempt entries after the deadline', () => {
    const tryAdmit = vi.fn().mockReturnValueOnce({ admit: true }).mockReturnValue({ admit: false, kind: 'host-load', why: 'busy' });
    expect(run([row(1), mechanical(2)], { dispatchThrottle: { tryAdmit } }))
      .toMatchObject({ dispatched: [{ pr: 1 }], deferred: [], refusals: [expect.objectContaining({ pr: 2, kind: 'host-load' })] });
    expect(tryAdmit).toHaveBeenCalledTimes(2);
  });
  it('keeps the live dispatch claim refusal on an exempt entry', () => {
    let time = 10;
    const dispatch = vi.fn(entry => {
      time++;
      return entry.pr === 2 ? { held: true, reason: 'claimed', heldBy: 'live-session' } : { pr: entry.pr };
    });
    const result = run([row(1), mechanical(2)], { now: () => time, dispatch });
    expect(dispatch).toHaveBeenCalledTimes(2);
    expect(result.dispatched).toEqual([{ pr: 1 }]);
    expect(result.refusals).toContainEqual(expect.objectContaining({ pr: 2, kind: 'held' }));
  });
});

it('capability-off still observes fixer claims for lifecycle cleanup', async () => {
  const { planFixDispatchClaimStatus } = await import('../reconcile-fix-dispatch.mjs');
  const readClaim = vi.fn(() => ({ state: 'held' }));
  const out = planFixDispatchClaimStatus({ root: '/repo', checkStaleness: FRESH,
    resolveProfile: () => ({ capabilities: { fix: false } }),
    reconcile: () => ({ dispatch: [{ kind: 'fix', prNumber: 49, headRefName: 'lane/3438-wire-reconcile-pass', headRefOid: 'head' }], refusals: [] }),
    findItemFn: findItemStub, loadItems: () => [], resolveFallbackScope: () => [],
    fetchItemlessDiffPaths: () => [], resolveCardScopeAtRef: () => [], readClaim,
  });
  expect(out.entries).toEqual([expect.objectContaining({ pr: 49, claim: { state: 'held' } })]);
  expect(readClaim).toHaveBeenCalledOnce();
});

import sendBack from './fixtures/pr7312-red-team-send-back.json';
import { readFreshFixPr } from '../reconcile-fix-dispatch.mjs';
import { REARM_COMMENT_MARKER as freshRearmMarker } from '../rearm-review.mjs';
import { planReconcile as planFreshBounce } from '../reconcile-core.mjs';

describe('bounced no-findings fresh evidence', () => {
  const head = '0ffddadbcfebba5deed89f65feee20dfdb4a04fd';
  const now = Date.parse('2026-11-21T20:07:50Z');
  const pr = (number = 7312, over = {}) => ({ number, state: 'OPEN', isDraft: false,
    headRefName: 'lane/3438-wire-reconcile-pass', headRefOid: head, baseRefName: 'main',
    labels: [{ name: 'review:changes' }], mergeStateStatus: 'CLEAN',
    statusCheckRollup: [{ name: 'gate', status: 'COMPLETED', conclusion: 'SUCCESS' }],
    rowsComplete: true, rowsHead: head, comments: [], ...over });
  const run = (readFreshPr, prs = [pr()], options = {}) => {
    const dispatch = vi.fn(p => ({ pr: p.pr, lane: p.lane, sessionId: 'fresh-fix', unknownTokens: [] }));
    const reconcile = vi.fn(({ readPrs } = {}) => planFreshBounce({ prs: readPrs ? readPrs() : prs, agents: [], now }));
    const result = runReconcileFixDispatch({ root: '/repo', checkStaleness: FRESH, now,
      clock: () => now, stepLog: () => {}, reconcile, replanFreshPr: reconcile, readFreshPr,
      findItemFn: findItemStub, loadItems: () => [], pickFreeLanes: () => [2],
      fetchItemlessDiffPaths: () => [], dispatch, tryResume: () => null,
      listBuildClaims: () => [], listFixClaims: () => [], priorityShadow: null, ...options });
    return { result, dispatch, reconcile };
  };
  it('bounced PR whose pass-start read has no finding is re-read fresh and dispatched when the fresh thread holds a red-team send-back', () => {
    const reader = vi.fn(number => pr(number, { comments: [sendBack], commentsComplete: true }));
    const { result, dispatch, reconcile } = run(reader);
    expect(reader).toHaveBeenCalledTimes(1);
    expect(reconcile).toHaveBeenCalledTimes(2);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(result.dispatched).toHaveLength(1);
    expect(result.reconcileRefusalDetails).toEqual([]);
  });
  it('a fresh re-read with an unread owner plans as unknown and dispatches nothing', () => {
    const { dispatch, reconcile } = run(number => pr(number, { comments: [sendBack], commentsComplete: true }), [pr()],
      { readRowOwner: () => 'unknown' });
    expect(reconcile).toHaveBeenCalledTimes(2);
    expect(reconcile.mock.calls[1][0].readPrs()[0].requestOwner).toBe('unknown');
    expect(dispatch).not.toHaveBeenCalled();
  });
  it('applies the existing net-scope gate to recovered fix entries', () => {
    const netScope = vi.fn(plan => ({ ...plan, dispatch: [] }));
    const { dispatch } = run(number => pr(number, { comments: [sendBack], commentsComplete: true }), [pr()], { netScope });
    expect(netScope).toHaveBeenCalledTimes(1);
    expect(netScope.mock.calls[0][0].dispatch).toMatchObject([{ kind: 'fix', prNumber: 7312 }]);
    expect(dispatch).not.toHaveBeenCalled();
  });
  it('no-findings refusal names head and read time', () => {
    const { result } = run(number => pr(number, { commentsComplete: true }));
    expect(result.reconcileRefusalDetails[0]).toMatchObject({ kind: 'no-findings', head, readAt: new Date(now).toISOString() });
  });
  it('fresh re-read still empty refuses no-findings', () => {
    const reader = vi.fn(number => pr(number, { commentsComplete: true }));
    const { result, dispatch } = run(reader);
    expect(reader).toHaveBeenCalledTimes(1);
    expect(dispatch).not.toHaveBeenCalled();
    expect(result.reconcileRefusalDetails[0].kind).toBe('no-findings');
  });
  it.each([
    { state: 'CLOSED' }, { state: 'MERGED' }, { state: 'UNKNOWN' },
    { state: undefined }, { isDraft: true }, { isDraft: undefined },
  ])('fresh non-open or draft evidence with a red-team send-back keeps refusal and does not dispatch (%j)', over => {
    const reader = vi.fn(number => pr(number, { comments: [sendBack], commentsComplete: true, ...over }));
    const { result, dispatch, reconcile } = run(reader);
    expect(reader).toHaveBeenCalledTimes(1);
    expect(reconcile).toHaveBeenCalledTimes(1);
    expect(dispatch).not.toHaveBeenCalled();
    expect(result.dispatched).toEqual([]);
    expect(result.reconcileRefusalDetails[0]).toMatchObject({
      kind: 'no-findings', head, readAt: new Date(now).toISOString(),
    });
  });
  it('throwing reader refuses with no dispatch', () => {
    const reader = vi.fn(() => { throw Error('read failed'); });
    const { result, dispatch } = run(reader);
    expect(reader).toHaveBeenCalledTimes(1);
    expect(dispatch).not.toHaveBeenCalled();
    expect(result.reconcileRefusalDetails[0].kind).toBe('no-findings');
  });
  it.each([undefined, false])('incomplete fresh reader refuses with no dispatch (%s)', complete => {
    const reader = vi.fn(number => pr(number, { comments: [sendBack], commentsComplete: complete }));
    const { result, dispatch } = run(reader);
    expect(reader).toHaveBeenCalledTimes(1);
    expect(dispatch).not.toHaveBeenCalled();
    expect(result.reconcileRefusalDetails[0].kind).toBe('no-findings');
  });
  it('budget K=4 exhausted refuses reread-budget and retries next pass', () => {
    const reader = vi.fn(number => pr(number, { commentsComplete: true }));
    const { result, dispatch } = run(reader, Array.from({ length: 5 }, (_, i) => pr(7312 + i)));
    expect(reader).toHaveBeenCalledTimes(4);
    expect(dispatch).not.toHaveBeenCalled();
    expect(result.reconcileRefusalDetails[4]).toMatchObject({ kind: 'reread-budget', why: expect.stringMatching(/next pass/i) });
  });
  it('head moved between reads refuses head-moved', () => {
    const reader = vi.fn(number => pr(number, { headRefOid: 'b'.repeat(40), comments: [sendBack], commentsComplete: true }));
    const { result, dispatch } = run(reader);
    expect(dispatch).not.toHaveBeenCalled();
    expect(result.reconcileRefusalDetails[0].kind).toBe('head-moved');
  });
  it('review-owed no-findings is not re-read', () => {
    const reader = vi.fn();
    const { dispatch } = run(reader, [pr(7312, { labels: [{ name: 'review:pending' }] })]);
    expect(reader).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });
  it.each([
    { failed: true }, { discoveryIncomplete: true }, { comments: null },
    { labels: undefined }, { headRefOid: null },
  ])('failed or incomplete fresh evidence keeps refusal (%j)', over => {
    const { result, dispatch } = run(number => pr(number, { comments: [sendBack], commentsComplete: true, ...over }));
    expect(dispatch).not.toHaveBeenCalled();
    expect(result.reconcileRefusalDetails[0].kind).toBe('no-findings');
  });
  it('default fresh reader reads the complete thread before checking the uncached head', () => {
    const calls = [];
    const fresh = readFreshFixPr(7312, { repo: 'we', root: '/repo', clock: () => now,
      readComments: (number, options) => {
        calls.push('comments');
        expect(number).toBe(7312);
        expect(options.repo).toBe('web-everything/web-everything');
        return [sendBack];
      },
      exec: (file, argv, options) => {
        calls.push('head');
        expect(file).toBe('gh');
        expect(argv.slice(0, 3)).toEqual(['pr', 'view', '7312']);
        expect(argv.at(-1).split(',')).toContain('headRefOid');
        expect(options.timeout).toBe(30_000);
        expect(options.maxBuffer).toBe(8 * 1024 * 1024);
        return JSON.stringify(pr(7312, { headRefOid: 'b'.repeat(40) }));
      } });
    expect(calls).toEqual(['comments', 'head']);
    expect(fresh).toMatchObject({ headRefOid: 'b'.repeat(40), comments: [sendBack], commentsComplete: true,
      readAt: new Date(now).toISOString() });
    const { result, dispatch } = run(() => fresh);
    expect(dispatch).not.toHaveBeenCalled();
    expect(result.reconcileRefusalDetails[0].kind).toBe('head-moved');
  });
  it('fresh findings still pass through the planner round cap', () => {
    const reader = vi.fn(number => pr(number, { comments: [sendBack, ...Array.from({ length: 99 }, () => ({ author: sendBack.author, body: freshRearmMarker }))], commentsComplete: true }));
    const { result, dispatch } = run(reader);
    expect(reader).toHaveBeenCalledTimes(1);
    expect(dispatch).not.toHaveBeenCalled();
    expect(result.reconcileRefusalDetails.some(r => r.kind === 'cap-exhausted')).toBe(true);
  });
});

describe('REDTEAM-PENDING-NEVER-STARTED E7', () => {
  const H = 'a'.repeat(40);
  const HELD = { code: 'hold-label', reason: 'red-team:pending' };
  const env = { WE_REVIEW_RED_TEAM: '1', WE_REVIEW_EXTRA_SEATS: '1', WE_DRAIN_WAIT_FOR_RED_TEAM_BEFORE_ENQUEUE: '1' };
  const repair = { mode: 'ruling-not-addressed', headRefOid: H, reviewHuman: true,
    labels: ['review:human', 'red-team:pending'],
    rulingNotAddressed: { matches: [{ finding: { key: 'fixture:block-finding' } }], rung: { id: 'stronger-model', at: 2 } } };
  const labels = ['review:human', 'review-round:5', 'status:sent-back-review', 'red-team:pending'];
  const live = { state: 'OPEN', headRefOid: H, mergeable: 'MERGEABLE', baseRefName: 'main',
    labels: labels.map(name => ({ name })) };
  let root, externalCalls;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'e7-holds-'));
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-30T12:00:00Z'));
    for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
    vi.stubEnv('WE_COORDINATION_ROOT', join(root, 'coordination'));
    vi.stubEnv('LANE_POOL_ROOT', join(root, 'lanes'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(settingsFiles, 'readSettings').mockReturnValue({});
    vi.spyOn(settingsFiles, 'readDeclaredSettings').mockReturnValue({ settings: {}, errors: [], tainted: [], sources: {} });
    vi.spyOn(policyCascade, 'platformPreference').mockReturnValue({});
    vi.spyOn(policyCascade, 'readPlatformPreferences').mockReturnValue({ prefs: {} });
    vi.spyOn(policyCascade, 'cascadePolicy').mockImplementation((_policy, tool, options) => ({
      ...policyCascade.resolveCascade({ ...options, tool, platform: {}, operatorOverride: {}, log: () => {} }), layered: {},
    }));
    vi.spyOn(conflictWakes, 'readOverlayConflictWakes').mockReturnValue(new Map());
    externalCalls = [
      vi.spyOn(ghThrottle, 'execFileSyncThrottled').mockImplementation(() => { throw Error('unexpected external call'); }),
      vi.spyOn(ghThrottle, 'runGhSync').mockImplementation(() => { throw Error('unexpected gh call'); }),
    ];
  });
  afterEach(() => {
    try { for (const call of externalCalls) expect(call).not.toHaveBeenCalled(); }
    finally {
      vi.restoreAllMocks(); vi.useRealTimers(); vi.unstubAllEnvs();
      rmSync(root, { recursive: true, force: true });
    }
  });
  const withLabels = names => ({ ...live, labels: names.map(name => ({ name })) });
  const readOptions = (view = live, overrides = {}) => ({ hermetic: false, env: { ...env, ...overrides },
    killFile: join(root, 'fix-dispatch.kill'),
    stat: () => { throw Object.assign(Error('fixture sentinel absent'), { code: 'ENOENT' }); },
    run: () => JSON.stringify(view) });
  const read = (planned = repair, view = live, overrides = {}) => readLivePushHold(
    { repo: 'we', pr: 7490, repair: planned }, readOptions(view, overrides));
  const row = (extra = {}) => ({ kind: 'fix', prNumber: 7490, headRefName: 'lane/3438-fixture',
    files: ['scripts/fixture.mjs'], ...repair, ...extra });
  const run = (extra = {}, planned = row()) => runReconcileFixDispatch({
    root, repo: 'we', dryRun: false, reconcile: () => ({ dispatch: [planned], refusals: [] }),
    checkStaleness: FRESH, findItemFn: findItemStub, loadItems: () => [], pickFreeLanes: () => [4],
    resolveProfile: () => ({ capabilities: { fix: true, ciHeal: true }, lanePoolRepo: root }),
    fetchItemlessDiffPaths: () => ['scripts/fixture.mjs'], resolveFallbackScope: () => [], resolveCardScopeAtRef: () => [],
    listBuildClaims: () => [], listFixClaims: () => [], netScope: null, prStack: null, prStackSettings: {}, writeStacks: null,
    priorityShadow: null, landingBlockedState: null, notesDryRun: true, readMainRedPriorityRecord: () => null,
    fixSettings: { ...FIX_SETTINGS_DEFAULTS, strongerModelFromRound: 0 }, loadLadder: () => [],
    readPrComments: () => [], postQueueCapComment: () => ({ ok: true }), notifyQueueCapOperator: () => ({ ok: true }),
    dispatchThrottle: { tryAdmit: () => ({ admit: true }) }, queueAdmission: null,
    now: 1000, clock: () => 1000, stepNow: () => 1000, stepLog: () => {},
    tryResume: () => ({ resumed: false }), tryResumeRound: null,
    readPushHold: context => readLivePushHold(context, readOptions()), ...extra,
  });
  const assertHeld = (planned = repair, view = live, expected = HELD, overrides = {}) => {
    expect(pendingExemptRoute(planned, view.labels.map(l => l.name), view, { ...env, ...overrides })).toBe(false);
    expect(read(planned, view, overrides)).toEqual(expected);
    const dispatch = vi.fn(), tryResume = vi.fn(), tryResumeRound = vi.fn();
    const result = run({ dispatch, tryResume, tryResumeRound,
      // Preserve deliberately mixed, already-planned contexts at the admission seam, as in E6.
      readPushHold: context => readLivePushHold({ ...context, repair: { ...context.repair, ...planned } },
        readOptions(view, overrides)) }, row(planned));
    expect(result.dispatched).toEqual([]);
    expect(result.refusals).toEqual([expect.objectContaining({ pr: 7490, kind: 'push-hold',
      why: expect.stringContaining(`${expected.code} (${expected.reason})`) })]);
    for (const launch of [dispatch, tryResume, tryResumeRound]) expect(launch).not.toHaveBeenCalled();
  };

  it('E7 ruling-not-addressed ladder repair on review:human launches through pending (#7490 shape)', () => {
    expect(pendingExemptRoute(repair, labels, live, env)).toBe(true);
    expect(read()).toBeNull();
  });
  it('E7 permits advisory:changes and size:over-cap (#7493 and #7515 shape)', () => {
    const names = [...labels, 'advisory:changes', 'size:over-cap'];
    expect(pendingExemptRoute(repair, names, withLabels(names), env)).toBe(true);
    expect(read(repair, withLabels(names))).toBeNull();
  });
  it('E7 permits an explicitly empty openOperatorSendBacks array', () =>
    expect(read({ ...repair, openOperatorSendBacks: [] })).toBeNull());

  it.each([
    ['null', null, 'review:human'], ['array', []], ['string', 'x'], ['empty object', {}],
    ['operator send-back without rung', { source: 'operator-send-back', items: [{}] }],
  ])('E7 refuses rulingNotAddressed %s', (_name, rulingNotAddressed, reason = 'red-team:pending') =>
    assertHeld({ ...repair, rulingNotAddressed }, live, { code: 'hold-label', reason }));
  it.each([
    ['missing', undefined], ['empty', []], ['not array', {}], ['sparse', new Array(1)],
    ['null entry', [null]], ['array entry', [[]]], ['empty entry', [{}]],
    ['null finding', [{ finding: null }]], ['array finding', [{ finding: [] }]],
    ['empty key', [{ finding: { key: '' } }]], ['blank key', [{ finding: { key: '  ' } }]],
    ['numeric key', [{ finding: { key: 7 } }]],
    ['invalid second match', [repair.rulingNotAddressed.matches[0], {}]],
  ])('E7 refuses matches %s', (_name, matches) =>
    assertHeld({ ...repair, rulingNotAddressed: { ...repair.rulingNotAddressed, matches } }));
  it.each([
    ['missing', undefined], ['null', null], ['array', []], ['empty object', {}],
    ['empty id', { id: '' }], ['blank id', { id: '  ' }], ['numeric id', { id: 2 }],
  ])('E7 refuses rung %s', (_name, rung) =>
    assertHeld({ ...repair, rulingNotAddressed: { ...repair.rulingNotAddressed, rung } }));
  it.each([[ [{}] ], [undefined], ['x']])('E7 refuses openOperatorSendBacks %j', openOperatorSendBacks =>
    assertHeld({ ...repair, openOperatorSendBacks }));
  it.each(['mqFailureRecovery', 'takeover', 'scopeBloat', 'restack', 'operatorSendBack'])(
    'E7 combined with %s is held', flag => assertHeld({ ...repair, [flag]: {} }));
  it('E7 combined with blockRuledReferrals is held', () =>
    assertHeld({ ...repair, blockRuledReferrals: [{ key: 'k' }] }));
  it('E7 combined with isConflict:true stays held without a conflict label', () =>
    assertHeld({ ...repair, isConflict: true }));
  it('E7 combined with isConflict is held even when the conflict label precedes pending', () =>
    assertHeld({ ...repair, isConflict: true }, withLabels(['review:human', 'merge-status:conflicting', 'red-team:pending'])));
  it.each([[{}], [null], [undefined]])('E7 joinedInputs present (%j) is judged only as E5', joinedInputs =>
    assertHeld({ ...repair, joinedInputs }));
  it.each(['takeover', 'block-ruled-referral', 'operator-send-back'])(
    'E7 evidence on mode %s stays held', mode => assertHeld({ ...repair, mode }));
  it.each([
    ['WE_REVIEW_RED_TEAM', '0'], ['WE_REVIEW_EXTRA_SEATS', '0'], ['WE_DRAIN_WAIT_FOR_RED_TEAM_BEFORE_ENQUEUE', 'maybe'],
  ])('E7 disabled or unknown enforcement %s=%s retains pending', (key, value) =>
    assertHeld(repair, live, HELD, { [key]: value }));
  it.each([
    ['invalid drain layer', { settings: { drain: null } }],
    ['invalid drain value', { settings: { drain: { waitForRedTeamBeforeEnqueue: 'maybe' } } }],
    ['unreadable settings', { settings: {}, errors: ['fixture unreadable'] }],
  ])('E7 %s retains pending', (_name, declared) => {
    settingsFiles.readDeclaredSettings.mockReturnValue(declared);
    assertHeld();
  });
  it('E7 without live review:human stays held even with review:changes', () =>
    assertHeld(repair, withLabels(['review:changes', 'red-team:pending'])));
  it.each(['review:accepted', 'advisory:accepted', 'review:pending', 'review:awaiting-advisory', 'merge-status:conflicting'])(
    'E7 live %s retains pending', label => assertHeld(repair, withLabels([...labels, label])));
  it.each([
    [false, false, 'red-team:blocked'], [false, true, 'red-team:pending'],
    [true, false, 'red-team:pending'], [true, true, 'red-team:pending'],
  ])('E7 red-team:blocked retains label-order semantics (carried=%s, pendingFirst=%s)', (carried, pendingFirst, reason) => {
    const names = ['review:human', ...(pendingFirst ? ['red-team:pending', 'red-team:blocked'] : ['red-team:blocked', 'red-team:pending'])];
    assertHeld({ ...repair, labels: carried ? names : repair.labels }, withLabels(names), { code: 'hold-label', reason });
  });
  it.each(['CONFLICTING', 'UNKNOWN', undefined])('E7 mergeable %s stays held', mergeable =>
    assertHeld(repair, { ...live, mergeable }));
  it.each(['other', undefined])('E7 base %s stays held', baseRefName => assertHeld(repair, { ...live, baseRefName }));
  it.each([undefined, null, 'bad', 'A'.repeat(40), 'b'.repeat(40)])('E7 planned head %s stays held', headRefOid =>
    assertHeld({ ...repair, headRefOid }));
  it.each([undefined, 'b'.repeat(40)])('E7 missing or moved live head %s stays held', headRefOid =>
    assertHeld(repair, { ...live, headRefOid }));
  it('E7 permits pending while the independent uncarried mechanical hold still refuses launch', () => {
    const names = [...labels, 'review:held-mechanical'];
    expect(pendingExemptRoute(repair, names, withLabels(names), env)).toBe(true);
    expect(read(repair, withLabels(names))).toEqual({ code: 'hold-label', reason: 'review:held-mechanical' });
  });
  it('E7 staleBase keeps the separate pre-existing pending exception', () => {
    const planned = { ...repair, staleBase: {} };
    expect(pendingExemptRoute(planned, labels, live, env)).toBe(false);
    expect(read(planned)).toBeNull();
  });

  const fresh = (planned, options, extra) => dispatchFix(planned, {
    ...options, root, repo: 'we', home: root, checkoutExists: () => true, readPackageJson: () => ({}),
    readBrief: () => REAL_TEMPLATE_STUB, readFixClaim: () => null,
    executorDecision: { executor: 'claude', policyRoute: { model: 'sonnet', effort: 'high' } }, wrapFix: false,
    mintSessionId: () => '11111111-1111-4111-8111-111111111111',
    claimOwner: 'fixture-owner', claimRoot: join(root, 'claims'), stampExecutor: () => {},
    sessionCwdFor: () => join(root, 'session'), ensureSessionCwd: p => p,
    grantConflictHelper: () => ({ ok: true }), isolateSession: () => ({}), healTrust: () => {},
    resolveSettingsEnv: () => ({}), advisorFor: () => null, recordAdvisor: () => {}, postNotice: () => {},
    fixSettings: { ...FIX_SETTINGS_DEFAULTS, strongerModelFromRound: 0 }, loadLadder: () => [], readHistoryInputs: () => null,
    ...extra,
  });
  it('E7 fresh dispatch launches through pending', () => {
    let claimed = false;
    const acquireClaim = vi.fn(() => { claimed = true; return { ok: true }; });
    const releaseClaim = vi.fn();
    const spawnAgent = vi.fn(() => { expect(claimed).toBe(true); return 'Backgrounded agent: fixture-agent'; });
    const readPushHold = vi.fn(context => {
      expect(context.repair).toMatchObject(repair);
      // Pre-read, admission and post-capacity checks precede the claim.
      expect(claimed).toBe(readPushHold.mock.calls.length > 3);
      return readLivePushHold(context, readOptions());
    });
    const dispatch = vi.fn((planned, options) => fresh(planned, options, { acquireClaim, releaseClaim, spawnAgent }));
    const result = run({ dispatch, readPushHold });
    expect(result.refusals).toEqual([]);
    expect(result.dispatched).toHaveLength(1);
    expect(readPushHold.mock.results.map(r => r.value)).toEqual([null, null, null, null, null]);
    expect(acquireClaim).toHaveBeenCalledTimes(1);
    expect(spawnAgent).toHaveBeenCalledTimes(1);
    expect(releaseClaim).not.toHaveBeenCalled();
  });
  it('E7 resume path carries mode, rulingNotAddressed and headRefOid into the resume hold read', () => {
    const dispatch = vi.fn();
    const tryResumeRound = vi.fn(() => ({ resumed: true, result: { sessionId: 'fixture-session' } }));
    const readPushHold = vi.fn(context => readLivePushHold(context, readOptions()));
    const result = run({ dispatch, tryResumeRound, readPushHold }, row({ attempts: 1 }));
    expect(result.refusals).toEqual([]);
    expect(tryResumeRound).toHaveBeenCalledTimes(1);
    expect(readPushHold).toHaveBeenCalledTimes(3);
    for (const [context] of readPushHold.mock.calls) expect(context.repair).toMatchObject(repair);
    expect(tryResumeRound.mock.calls[0][0]).toMatchObject(repair);
    expect(dispatch).not.toHaveBeenCalled();
  });
  it.each([false, true])('E7 review:accepted appearing between admission and launch refuses at the re-read (resume=%s)', resume => {
    const dispatch = vi.fn(), tryResume = vi.fn(), tryResumeRound = vi.fn();
    const readPushHold = vi.fn(context => readLivePushHold(context,
      // Keep pre-read and admission eligible; add the hold at the launch read.
      readOptions(readPushHold.mock.calls.length <= 2 ? live : withLabels([...labels, 'review:accepted']))));
    const result = run({ dispatch, tryResume, tryResumeRound: resume ? tryResumeRound : null, readPushHold },
      row({ attempts: resume ? 1 : 0 }));
    expect(readPushHold.mock.results.map(r => r.value)).toEqual([null, null, HELD]);
    expect(result.dispatched).toEqual([]);
    expect(result.refusals).toEqual([expect.objectContaining({ kind: 'push-hold', why: expect.stringContaining('hold-label (red-team:pending)') })]);
    for (const launch of [dispatch, tryResume, tryResumeRound]) expect(launch).not.toHaveBeenCalled();
  });
  it('E7 resume refused when the inner re-read adds review:accepted: releases the claim with no spawn or cold start', () => {
    const cwd = join(root, 'previous-fixer');
    mkdirSync(cwd);
    const sessionId = '33333333-3333-4333-8333-333333333333';
    let claimed = false;
    const acquireClaim = vi.fn(() => { expect(claimed).toBe(false); claimed = true; return { ok: true }; });
    const releaseClaim = vi.fn(() => { expect(claimed).toBe(true); claimed = false; return { released: true }; });
    const spawnAgent = vi.fn(), dispatch = vi.fn(), listAgentsAll = vi.fn(() => []);
    const readPushHold = vi.fn(context => {
      // Pre-read, admission and outer resume check precede the claimed inner read.
      const inner = readPushHold.mock.calls.length === 4;
      expect(claimed).toBe(inner);
      expect(context.repair).toMatchObject(repair);
      return readLivePushHold(context, readOptions(inner ? withLabels([...labels, 'review:accepted']) : live));
    });
    const resume = vi.fn((planned, options) => tryResumeRoundFix(planned, {
      ...options, scratchRoot: root, realpath: p => p, wrapFix: false,
      fixSettings: { resumeAcrossRounds: 'on', strongerModelFromRound: 3 },
      loadLadder: () => [], readCompletion: () => null, readHistoryInputs: () => null,
      isolateSession: () => ({ hooks: { ok: true }, write: { ok: true } }), postNotice: () => {}, listAgentsAll,
      readInputs: () => ({ prior: { sessionId, name: 'fix-7490', state: 'done', cwd },
        job: { template: 'bg', respawnFlags: ['--model', 'sonnet'] }, transcript: true,
        lane: { lane: 4, path: join(root, 'lane-4'), held: 'free', head: H, sessionHead: H }, base: { rebased: false } }),
      resumeOptions: { claimOwner: 'fixture-owner', claimRoot: join(root, 'claims'), acquireClaim, releaseClaim,
        spawnAgent, ensureSessionCwd: p => p, stop: vi.fn(), wait: vi.fn() },
    }));
    const result = run({ dispatch, readPushHold, tryResumeRound: resume }, row({ attempts: 1 }));
    expect(resume).toHaveBeenCalledTimes(1);
    expect(readPushHold.mock.results.map(r => r.value)).toEqual([null, null, null, HELD]);
    expect(resume.mock.results[0].value).toMatchObject({ resumed: false, refused: true, outcome: 'push-hold', hold: HELD });
    expect(acquireClaim).toHaveBeenCalledTimes(1);
    expect(releaseClaim).toHaveBeenCalledTimes(1);
    expect(releaseClaim).toHaveBeenCalledWith({ repo: 'we', pr: 7490, kind: 'fix', owner: 'fixture-owner', lockRoot: join(root, 'claims') });
    expect(claimed).toBe(false);
    expect(result.dispatched).toEqual([]);
    expect(result.refusals).toEqual([expect.objectContaining({ kind: 'push-hold' })]);
    for (const launch of [spawnAgent, dispatch, listAgentsAll]) expect(launch).not.toHaveBeenCalled();
  });
  it('E7 fresh refused at the inner re-read runs the cold-dispatch cleanup', () => {
    let claimed = false;
    const acquireClaim = vi.fn(() => { claimed = true; return { ok: true }; });
    const releaseClaim = vi.fn(() => { expect(claimed).toBe(true); claimed = false; return { released: true }; });
    const spawnAgent = vi.fn();
    const readPushHold = vi.fn(context => {
      expect(claimed).toBe(readPushHold.mock.calls.length > 3);
      return readLivePushHold(context, readOptions(readPushHold.mock.calls.length < 5 ? live : withLabels([...labels, 'review:accepted'])));
    });
    const dispatch = vi.fn((planned, options) => fresh(planned, options, { acquireClaim, releaseClaim, spawnAgent }));
    const result = run({ dispatch, readPushHold });
    expect(readPushHold.mock.results.map(r => r.value)).toEqual([null, null, null, null, HELD]);
    expect(dispatch.mock.results[0].value).toMatchObject({ refused: true, outcome: 'push-hold', hold: HELD, notStarted: true });
    expect(acquireClaim).toHaveBeenCalledTimes(1);
    expect(releaseClaim).toHaveBeenCalledTimes(1);
    expect(releaseClaim).toHaveBeenCalledWith({ repo: 'we', pr: 7490, kind: 'fix', owner: 'fixture-owner', lockRoot: join(root, 'claims') });
    expect(claimed).toBe(false);
    expect(spawnAgent).not.toHaveBeenCalled();
    expect(result.dispatched).toEqual([]);
    expect(result.refusals).toEqual([expect.objectContaining({ kind: 'push-hold' })]);
  });
});

describe('PUSH-GATE-S4 — a live hold read right before launch stops a fixer spawn', () => {
  const entry = { kind: 'fix', prNumber: 1764, headRefName: 'lane/3438-wire-reconcile-pass', headRefOid: 'a'.repeat(40) };
  const run = (extra, entries = [entry]) => runReconcileFixDispatch({
    root: '/repo', reconcile: () => ({ dispatch: entries, refusals: [], notes: [], prs: entries.length, agents: 0 }),
    findItemFn: findItemStub, loadItems: () => [], pickFreeLanes: () => [4], checkStaleness: FRESH,
    fetchItemlessDiffPaths: () => [], ...extra,
  });
  const ok = (pr) => ({ sessionId: `s-${pr}`, pr });

  it('spawns when the live read shows no hold (happy path)', () => {
    const dispatch = vi.fn(p => ok(p.pr));
    const readPushHold = vi.fn(() => null);
    const result = run({ dispatch, readPushHold, dryRun: false });
    expect(readPushHold).toHaveBeenCalledWith(expect.objectContaining({ pr: 1764 }), undefined);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(result.dispatched).toHaveLength(1);
  });

  it.each(['review:human', 'red-team:blocked', 'red-team:pending', 'review:held-mechanical'])(
    'a hold (%s) seen at the spawn site is not spawned, even when the plan was made before it', (label) => {
      const dispatch = vi.fn(p => ok(p.pr));
      const result = run({ dispatch, readPushHold: () => ({ code: 'hold-label', reason: label }), dryRun: false });
      expect(dispatch).not.toHaveBeenCalled();
      expect(result.dispatched).toEqual([]);
      expect(result.refusals).toContainEqual(expect.objectContaining({ pr: 1764, kind: 'push-hold' }));
    });

  it('an unreadable hold read fails closed: nothing is spawned', () => {
    const dispatch = vi.fn(p => ok(p.pr));
    const result = run({ dispatch, readPushHold: () => { throw new Error('gh timeout'); }, dryRun: false });
    expect(dispatch).not.toHaveBeenCalled();
    expect(result.refusals).toContainEqual(expect.objectContaining({ pr: 1764, kind: 'push-hold' }));
  });

  it('a misbound mq-failure hint plus a live hold is not spawned (:2099)', () => {
    const dispatch = vi.fn(p => ok(p.pr));
    const bad = { ...entry, mqFailureRecovery: { repo: 'web-everything/web-everything', pr: 9999, head: 'b'.repeat(40), evidence: { complete: true } } };
    const result = run({ dispatch, readPushHold: () => ({ code: 'hold-label', reason: 'review:human' }), dryRun: false }, [bad]);
    expect(dispatch).not.toHaveBeenCalled();
    expect(result.refusals).toContainEqual(expect.objectContaining({ pr: 1764, kind: 'push-hold' }));
  });

  it('a hold added after lane selection returns the lane and spawns nothing (:2152)', () => {
    let reads = 0;
    const dispatch = vi.fn(p => ok(p.pr));
    const readPushHold = vi.fn(({ pr }) => (pr === 1764 && ++reads === 2 ? { code: 'hold-label', reason: 'review:human' } : null));
    const pickFreeLanes = () => [4];
    const second = { kind: 'fix', prNumber: 1765, headRefName: 'lane/3439-other-thing' };
    const result = run({ dispatch, readPushHold, pickFreeLanes, dryRun: false }, [entry, second]);
    expect(dispatch).toHaveBeenCalledTimes(1);
    // The held PR's lane went back to the pool, so the next PR still got lane 4.
    expect(dispatch.mock.calls[0][0]).toEqual(expect.objectContaining({ pr: 1765, lane: 4 }));
    expect(result.refusals).toContainEqual(expect.objectContaining({ pr: 1764, kind: 'push-hold' }));
    expect(reads).toBe(2);
  });

  it.each([{ isConflict: true }, { attempts: 1 }])('a held eligible resume is refused, with a clear positive control (%j)', shape => {
    const tryResume = vi.fn(() => ({ resumed: true, result: { pr: 1764 } }));
    const tryResumeRound = vi.fn(() => ({ resumed: true, result: { pr: 1764 } }));
    const dispatch = vi.fn(p => ok(p.pr));
    const options = { dispatch, tryResume, tryResumeRound, dryRun: false };
    const readPushHold = vi.fn().mockReturnValueOnce(null).mockReturnValue({ code: 'hold-label', reason: 'review:human' });
    const result = run({ ...options, readPushHold }, [{ ...entry, ...shape }]);
    expect(readPushHold).toHaveBeenCalledTimes(2);
    expect(tryResume).not.toHaveBeenCalled();
    expect(tryResumeRound).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
    expect(result.refusals).toContainEqual(expect.objectContaining({ pr: 1764, kind: 'push-hold' }));
    run({ ...options, readPushHold: () => null }, [{ ...entry, ...shape }]);
    expect(shape.isConflict ? tryResume : tryResumeRound).toHaveBeenCalledTimes(1);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('a held first entry consumes no fix-cap, queue demand or pass allowance', () => {
    const dispatch = vi.fn(p => ok(p.pr));
    const tryAdmit = vi.fn(() => ({ admit: tryAdmit.mock.calls.length <= 1, kind: 'fix-cap' }));
    const queue = vi.fn(() => ({ admit: queue.mock.calls.length <= 1 }));
    const result = run({ dispatch, dispatchThrottle: { tryAdmit }, queueAdmission: { tryAdmit: queue },
      readPushHold: ({ pr }) => pr === 1764 ? { code: 'hold-label', reason: 'review:human' } : null,
    }, [entry, { ...entry, prNumber: 1765, headRefName: 'lane/3439-other-thing' }]);
    expect(dispatch.mock.calls.map(([p]) => p.pr)).toEqual([1765]);
    expect(tryAdmit).toHaveBeenCalledTimes(1);
    expect(queue).toHaveBeenCalledTimes(1);
    expect(result.handled).toBe(1);
  });

  it('a correctly bound MQ refresh on a held PR never reaches the push port', () => {
    const refreshMqFailure = vi.fn(() => ({ action: 'refreshed' }));
    const dispatch = vi.fn();
    const held = { ...entry, mqFailureRecovery: { repo: 'web-everything/web-everything', pr: entry.prNumber,
      head: entry.headRefOid, evidence: { complete: true, testFiles: ['tests/failure.test.mjs'], assertions: ['break'] } } };
    const options = { dispatch, refreshMqFailure, readMqRouteLiveState: () => ({ headRefOid: entry.headRefOid, state: 'OPEN', isDraft: false,
      mergeStateStatus: 'CLEAN', baseRefName: 'main', labels: [] }), mqFailureLedger: { readFixFallback: () => false },
      mqFailureIo: { readHead: () => entry.headRefOid }, fetchItemlessDiffPaths: () => ['src/unrelated.mjs'] };
    const result = run({ ...options, readPushHold: () => ({ code: 'hold-label', reason: 'review:human' }) }, [held]);
    expect(refreshMqFailure).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
    expect(result.refusals).toContainEqual(expect.objectContaining({ kind: 'push-hold' }));
    run({ ...options, readPushHold: () => null }, [held]);
    expect(refreshMqFailure).toHaveBeenCalledTimes(1);
  });

  it.each([{ isConflict: true }, { takeover: {} }, { labels: ['review:human', 'review:changes'] }])('MQ refresh never receives repair exemptions (%j)', repair => {
    const refreshMqFailure = vi.fn(() => ({ action: 'refreshed' }));
    const held = { ...entry, labels: ['review:human'], ...repair,
      mqFailureRecovery: { repo: 'web-everything/web-everything', pr: entry.prNumber,
        head: entry.headRefOid, evidence: { complete: true, testFiles: ['tests/failure.test.mjs'], assertions: ['break'] } } };
    const contexts = [];
    const result = run({ refreshMqFailure, readMqRouteLiveState: () => ({ headRefOid: entry.headRefOid, state: 'OPEN', isDraft: false,
      mergeStateStatus: 'CLEAN', baseRefName: 'main', labels: [] }), mqFailureLedger: { readFixFallback: () => false },
      mqFailureIo: { readHead: () => entry.headRefOid }, fetchItemlessDiffPaths: () => ['src/unrelated.mjs'],
      readPushHold: context => { contexts.push(context); return readLivePushHold(context, { hermetic: false,
        run: () => JSON.stringify({ state: 'OPEN', labels: held.labels.map(name => ({ name })) }) }); },
    }, [held]);
    expect(contexts).toHaveLength(1);
    expect(contexts[0]).not.toHaveProperty('repair');
    expect(refreshMqFailure).not.toHaveBeenCalled();
    expect(result.refusals).toContainEqual(expect.objectContaining({ kind: 'push-hold' }));
  });

  it('held reads still obey the pass deadline without spending dispatch allowance', () => {
    let time = 0;
    const readPushHold = vi.fn(() => { time = 2; return { code: 'hold-label', reason: 'review:human' }; });
    const result = run({ now: 0, clock: () => time, deadlineAt: 1, readPushHold },
      [entry, { ...entry, prNumber: 1765, headRefName: 'lane/3439-other-thing' }]);
    expect(readPushHold).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ handled: 0, deferred: [1765] });
  });

  it.each([
    [undefined, ['review:human', 'review:changes'], {}],
    [undefined, ['review:human', 'review:changes', 'red-team:blocked'], {}],
    [undefined, ['review:human', 'review:changes', 'red-team:pending'], {}, false],
    [undefined, ['review:human', 'review:changes', 'review:held-mechanical'], {}],
    ['advisory-fix', ['review:human', 'advisory:changes'], {}],
    ['operator-send-back', ['review:human'], { operatorSendBack: { body: 'repair' } }],
    ['ruling-not-addressed', ['review:human'], { rulingNotAddressed: { matches: [] } }],
    ['block-ruled-referral', ['review:human'], { blockRuledReferrals: [{}] }],
    ['takeover', ['review:human'], { takeover: {} }],
    ['scope-bloat-rebase', ['review:human'], { scopeBloat: {} }],
    ['stale-base-rebase', ['review:human'], { staleBase: {} }],
    ['stale-base-rebase', ['red-team:pending'], { staleBase: {} }],
    [undefined, ['review:changes', 'review:held-mechanical'], {}],
    ['stacked-rebase', ['review:accepted'], { isConflict: true }],
    [undefined, ['review:human', CONFLICT_LABEL], { isConflict: true }],
    [undefined, ['review:changes', 'red-team:blocked'], {}],
    [undefined, ['review:changes'], {}],
    [undefined, ['review:pending', CONFLICT_LABEL], { isConflict: true }],
    ['mq-failure-recovery', ['review:changes'], {}],
    [undefined, ['review:changes', 'red-team:pending'], {}, false],
    ['advisory-fix', ['review:human', 'advisory:changes', 'review:held-mechanical'], {}, false],
  ])('planner repair shape %s with %j obeys the live reader', (mode, labels, fields, allowed = true) => {
    const dispatch = vi.fn(p => ok(p.pr));
    const readPushHold = context => readLivePushHold(context, { hermetic: false,
      run: () => JSON.stringify({ state: 'OPEN', labels: labels.map(name => ({ name })) }) });
    const result = run({ dispatch, readPushHold, tryResume: () => ({ resumed: false }) }, [{ ...entry, mode, labels, ...fields }]);
    if (allowed) {
      expect(result.refusals).toEqual([]);
      expect(dispatch).toHaveBeenCalledTimes(1);
    } else {
      expect(dispatch).not.toHaveBeenCalled();
      expect(result.refusals).toContainEqual(expect.objectContaining({ kind: 'push-hold' }));
    }
  });

  it('both default reader wirings reach gh with hermetic off', () => {
    const gh = vi.fn(() => JSON.stringify({ state: 'OPEN', labels: [{ name: 'review:human' }] }));
    const readPushHoldOptions = { run: gh, hermetic: false };
    const dispatch = vi.fn();
    run({ dispatch, readPushHoldOptions });
    expect(dispatch).not.toHaveBeenCalled();
    expect(gh).toHaveBeenCalledTimes(1);
    const spawnAgent = vi.fn();
    expect(dispatchFix({ itemNum: '3438', pr: 1764, laneRef: entry.headRefName, scope: ['we:x'], lane: 9 },
      { root: '/repo', readBrief: () => REAL_TEMPLATE_STUB, spawnAgent, readPushHoldOptions, grantConflictHelper: vi.fn() }))
      .toMatchObject({ refused: true, outcome: 'push-hold', hold: { code: 'hold-label', reason: 'review:human' } });
    expect(spawnAgent).not.toHaveBeenCalled();
    expect(gh).toHaveBeenCalledTimes(2);
  });

  it.each([
    [['red-team:pending'], { staleBase: {} }, null],
    [['red-team:pending'], {}, { code: 'hold-label', reason: 'red-team:pending' }],
    [['red-team:pending'], { mode: 'stale-base-rebase' }, { code: 'hold-label', reason: 'red-team:pending' }],
    [['review:held-mechanical', 'review:changes'], { labels: ['review:held-mechanical', 'review:changes'] }, null],
    [['review:held-mechanical'], { labels: ['review:held-mechanical', 'review:changes'] },
      { code: 'hold-label', reason: 'review:held-mechanical' }],
    [['review:held-mechanical', 'review:changes'], undefined, { code: 'hold-label', reason: 'review:held-mechanical' }],
  ])('live hold repair authorization (%j, %j)', (labels, repair, expected) => {
    expect(readLivePushHold({ repo: 'we', pr: 1764, repair }, { hermetic: false,
      run: () => JSON.stringify({ state: 'OPEN', labels: labels.map(name => ({ name })) }) })).toEqual(expected);
  });

  describe('SHIP-WM-296 red-team:pending blocks merge, not an eligible fix push', () => {
    const view = (labels, extra = {}) => JSON.stringify({ state: 'OPEN', headRefOid: 'a'.repeat(40), labels: labels.map(name => ({ name })), ...extra });
    const read = (repair, labels, extra) => readLivePushHold({ repo: 'we', pr: 1764, repair },
      { hermetic: false, run: () => view(labels, extra) });
    const HELD = { code: 'hold-label', reason: 'red-team:pending' };
    const H = 'a'.repeat(40);
    const E1 = { mode: 'advisory-fix', labels: ['review:human'], headRefOid: H };
    const E2 = { isConflict: true, labels: ['review:changes'], headRefOid: H };
    const E2L = ['review:changes', 'red-team:pending'];
    const CONF = { mergeable: 'CONFLICTING', baseRefName: 'main' };

    describe('FIX-HOLD-REFERRAL-DEADLOCK E6', () => {
      const repair = { mode: 'block-ruled-referral', blockRuledReferrals: [{ key: 'fixture:block-finding' }],
        labels: ['review:human', 'advisory:changes'], headRefOid: H };
      const labels = ['review:human', 'advisory:changes', 'status:sent-back-review', 'red-team:pending'];
      const live = { state: 'OPEN', headRefOid: H, labels: labels.map(name => ({ name })),
        mergeable: 'MERGEABLE', baseRefName: 'main' };
      let root, externalCalls;
      beforeEach(() => {
        root = mkdtempSync(join(tmpdir(), 'e6-holds-'));
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-11-29T12:00:00Z'));
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.spyOn(settingsFiles, 'readSettings').mockReturnValue({});
        vi.spyOn(settingsFiles, 'readDeclaredSettings').mockReturnValue({ settings: {}, errors: [], tainted: [], sources: {} });
        vi.spyOn(policyCascade, 'platformPreference').mockReturnValue({});
        vi.spyOn(policyCascade, 'readPlatformPreferences').mockReturnValue({ prefs: {} });
        vi.spyOn(policyCascade, 'cascadePolicy').mockImplementation((_policy, tool, options) => ({
          ...policyCascade.resolveCascade({ ...options, tool, platform: {}, operatorOverride: {}, log: () => {} }),
          layered: {},
        }));
        vi.spyOn(conflictWakes, 'readOverlayConflictWakes').mockReturnValue(new Map());
        externalCalls = [
          vi.spyOn(ghThrottle, 'execFileSyncThrottled').mockImplementation(() => { throw Error('unexpected external call'); }),
          vi.spyOn(ghThrottle, 'runGhSync').mockImplementation(() => { throw Error('unexpected gh call'); }),
        ];
      });
      afterEach(() => {
        try { for (const call of externalCalls) expect(call).not.toHaveBeenCalled(); }
        finally {
          vi.restoreAllMocks(); vi.useRealTimers();
          rmSync(root, { recursive: true, force: true });
        }
      });
      const withLabels = names => ({ ...live, labels: names.map(name => ({ name })) });
      const readOptions = (view = live) => ({ hermetic: false, env: {},
        killFile: join(root, 'fix-dispatch.kill'), stat: lstatSync, run: () => JSON.stringify(view) });
      const read = (row = repair, view = live) => readLivePushHold({ repo: 'we', pr: 7493, repair: row }, readOptions(view));
      const row = (extra = {}) => ({ kind: 'fix', prNumber: 7493, headRefName: 'lane/3438-fixture',
        files: ['scripts/fixture.mjs'], ...repair, ...extra });
      const run = (extra = {}, planned = row()) => runReconcileFixDispatch({
        root, repo: 'we', dryRun: false, reconcile: () => ({ dispatch: [planned], refusals: [] }),
        checkStaleness: FRESH, findItemFn: findItemStub, loadItems: () => [], pickFreeLanes: () => [4],
        resolveProfile: () => ({ capabilities: { fix: true, ciHeal: true }, lanePoolRepo: root }),
        fetchItemlessDiffPaths: () => ['scripts/fixture.mjs'], resolveFallbackScope: () => [], resolveCardScopeAtRef: () => [],
        listBuildClaims: () => [], listFixClaims: () => [], netScope: null, prStack: null, prStackSettings: {}, writeStacks: null,
        priorityShadow: null, landingBlockedState: null, notesDryRun: true, readMainRedPriorityRecord: () => null,
        fixSettings: { ...FIX_SETTINGS_DEFAULTS, strongerModelFromRound: 0 }, loadLadder: () => [],
        readPrComments: () => [], postQueueCapComment: () => ({ ok: true }), notifyQueueCapOperator: () => ({ ok: true }),
        now: 1000, clock: () => 1000, stepNow: () => 1000, stepLog: () => {},
        tryResume: () => ({ resumed: false }), tryResumeRound: null,
        readPushHold: context => readLivePushHold(context, readOptions()), ...extra,
      });

      it('E6 block-ruled-referral on review:human launches through pending, at pre-read, admission and launch (#7493 shape)', () => {
        expect(read()).toEqual(null);
        const dispatch = vi.fn(p => ({ sessionId: 'fixture-session', pr: p.pr }));
        const readPushHold = vi.fn(context => readLivePushHold(context, readOptions()));
        const result = run({ dispatch, readPushHold });
        expect(result.refusals).toEqual([]);
        expect(dispatch).toHaveBeenCalledTimes(1);
        expect(readPushHold).toHaveBeenCalledTimes(3);
        expect(readPushHold.mock.calls.every(([context]) => context.repair.mode === repair.mode)).toBe(true);
      });

      const assertHeld = (planned = repair, view = live, expected = HELD, env = {}) => {
        expect(readLivePushHold({ repo: 'we', pr: 7493, repair: planned },
          { ...readOptions(view), env })).toEqual(expected);
        const dispatch = vi.fn(), tryResume = vi.fn(), tryResumeRound = vi.fn();
        const result = run({ dispatch, tryResume, tryResumeRound,
          // This matrix exercises already-planned, deliberately mixed repair contexts. Restack is
          // attached after planning; raw MQ hints are authenticated/removed before planning. Supply
          // those fixture-owned fields at the admission seam, without changing the planner contract.
          readPushHold: context => readLivePushHold({ ...context, repair: { ...context.repair, ...planned } },
            { ...readOptions(view), env }) }, row(planned));
        expect(result.dispatched).toEqual([]);
        expect(result.refusals).toEqual([expect.objectContaining({ pr: 7493, kind: 'push-hold',
          why: expect.stringContaining(`${expected.code} (${expected.reason})`) })]);
        for (const launch of [dispatch, tryResume, tryResumeRound]) expect(launch).not.toHaveBeenCalled();
      };
      const changesLive = withLabels(['review:changes', 'red-team:pending']);

      it('E6 fails closed when head-bound red-team enforcement is disabled or unknown', () => {
        for (const key of ['WE_REVIEW_RED_TEAM', 'WE_REVIEW_EXTRA_SEATS', 'WE_DRAIN_WAIT_FOR_RED_TEAM_BEFORE_ENQUEUE']) {
          for (const value of ['0', 'off', 'false', 'unknown']) {
            assertHeld(repair, changesLive, HELD, { [key]: value });
          }
        }
        for (const drain of [{ waitForRedTeamBeforeEnqueue: false },
          { waitForRedTeamBeforeEnqueue: 'unknown' }, null, [], false]) {
          settingsFiles.readDeclaredSettings.mockReturnValue({ settings: { drain }, errors: [], duplicates: [] });
          assertHeld(repair, changesLive);
        }
        settingsFiles.readDeclaredSettings.mockReturnValue({ settings: {}, errors: ['unreadable'] });
        assertHeld(repair, changesLive);
        settingsFiles.readDeclaredSettings.mockReturnValue({ settings: {}, errors: [], duplicates: [] });
        for (const resume of [false, true]) {
          const dispatch = vi.fn(), tryResume = vi.fn(), tryResumeRound = vi.fn();
          const readPushHold = vi.fn(context => readLivePushHold(context, {
            // Planning and admission stay eligible; enforcement changes at the launch read.
            ...readOptions(changesLive), env: readPushHold.mock.calls.length <= 2 ? {} : { WE_REVIEW_RED_TEAM: '0' },
          }));
          const result = run({ dispatch, tryResume, tryResumeRound: resume ? tryResumeRound : null, readPushHold },
            row({ attempts: resume ? 1 : 0 }));
          expect(readPushHold.mock.results.map(r => r.value)).toEqual([null, null, HELD]);
          expect(result.dispatched).toEqual([]);
          expect(result.refusals).toEqual([expect.objectContaining({ kind: 'push-hold' })]);
          for (const launch of [dispatch, tryResume, tryResumeRound]) expect(launch).not.toHaveBeenCalled();
        }
      });

      it('E6 refuses every referral array that contains an unidentified finding', () => {
        for (const blockRuledReferrals of [[null], [{}], [{ key: '' }], [{ key: ' ' }],
          [{ key: 1 }], [repair.blockRuledReferrals[0], null], new Array(1)]) {
          assertHeld({ ...repair, blockRuledReferrals }, changesLive);
        }
      });

      it('E6 refuses malformed open operator send-back evidence instead of treating it as absent', () => {
        for (const openOperatorSendBacks of [{}, { length: 0 }, null, undefined, false, '', 0]) {
          assertHeld({ ...repair, openOperatorSendBacks }, changesLive);
        }
        expect(read({ ...repair, openOperatorSendBacks: [] }, changesLive)).toEqual(null);
        // Exercise the real planner too: malformed evidence must survive into the hold read.
        const dispatch = vi.fn(), tryResume = vi.fn(), tryResumeRound = vi.fn();
        const result = run({ dispatch, tryResume, tryResumeRound }, row({ openOperatorSendBacks: {} }));
        expect(result.dispatched).toEqual([]);
        expect(result.refusals).toEqual([expect.objectContaining({ kind: 'push-hold' })]);
        for (const launch of [dispatch, tryResume, tryResumeRound]) expect(launch).not.toHaveBeenCalled();
      });

      it('E6 block-ruled-referral on review:changes launches through pending', () => {
        const planned = { ...repair, labels: ['review:changes'] };
        expect(read(planned, changesLive)).toEqual(null);
        const dispatch = vi.fn(() => ({ sessionId: 'fixture-session' }));
        const result = run({ dispatch, readPushHold: context => readLivePushHold(context, readOptions(changesLive)) }, row(planned));
        expect(result.refusals).toEqual([]);
        expect(dispatch).toHaveBeenCalledTimes(1);
      });
      it('E6 resume path carries mode, blockRuledReferrals and headRefOid into the resume hold read', () => {
        const dispatch = vi.fn();
        const tryResumeRound = vi.fn(() => ({ resumed: true, result: { sessionId: 'fixture-session' } }));
        const readPushHold = vi.fn(context => readLivePushHold(context, readOptions()));
        const result = run({ dispatch, tryResumeRound, readPushHold }, row({ attempts: 1 }));
        expect(result.refusals).toEqual([]);
        expect(tryResumeRound).toHaveBeenCalledTimes(1);
        expect(readPushHold).toHaveBeenCalledTimes(3);
        for (const [context] of readPushHold.mock.calls) expect(context.repair).toMatchObject(repair);
        expect(tryResumeRound.mock.calls[0][0]).toMatchObject(repair);
        expect(dispatch).not.toHaveBeenCalled();
      });
      it.each([false, true])(
        'E6 review:accepted appearing between admission and launch refuses at the re-read (resume=%s)', resume => {
          const dispatch = vi.fn(), tryResume = vi.fn(), tryResumeRound = vi.fn();
          const readPushHold = vi.fn(context => readLivePushHold(context,
            readOptions(readPushHold.mock.calls.length <= 2 ? live : withLabels([...labels, 'review:accepted']))));
          const result = run({ dispatch, tryResume, tryResumeRound: resume ? tryResumeRound : null, readPushHold },
            row({ attempts: resume ? 1 : 0 }));
          expect(readPushHold.mock.results.map(r => r.value)).toEqual([null, null, HELD]);
          expect(result.dispatched).toEqual([]);
          expect(result.refusals).toEqual([expect.objectContaining({ kind: 'push-hold',
            why: expect.stringContaining('hold-label (red-team:pending)') })]);
          for (const launch of [dispatch, tryResume, tryResumeRound]) expect(launch).not.toHaveBeenCalled();
        });
      it('E6 resume refused when the inner re-read adds review:accepted: releases the claim with no spawn or cold start', () => {
        const cwd = join(root, 'previous-fixer');
        mkdirSync(cwd);
        const sessionId = '33333333-3333-4333-8333-333333333333';
        let claimed = false;
        const acquireClaim = vi.fn(() => { expect(claimed).toBe(false); claimed = true; return { ok: true }; });
        const releaseClaim = vi.fn(() => { expect(claimed).toBe(true); claimed = false; return { released: true }; });
        const spawnAgent = vi.fn(), dispatch = vi.fn(), listAgentsAll = vi.fn(() => []);
        const readPushHold = vi.fn(context => {
          // Pre-read, admission and outer resume read precede the claim-protected inner read.
          const inner = readPushHold.mock.calls.length === 4;
          expect(claimed).toBe(inner);
          return readLivePushHold(context, readOptions(inner ? withLabels([...labels, 'review:accepted']) : live));
        });
        const resume = vi.fn((planned, options) => tryResumeRoundFix(planned, {
          ...options, scratchRoot: root, realpath: p => p, wrapFix: false,
          fixSettings: { resumeAcrossRounds: 'on', strongerModelFromRound: 3 },
          loadLadder: () => [], readCompletion: () => null, readHistoryInputs: () => null,
          isolateSession: () => ({ hooks: { ok: true }, write: { ok: true } }), postNotice: () => {}, listAgentsAll,
          readInputs: () => ({ prior: { sessionId, name: 'fix-7493', state: 'done', cwd },
            job: { template: 'bg', respawnFlags: ['--model', 'sonnet'] }, transcript: true,
            lane: { lane: 4, path: join(root, 'lane-4'), held: 'free', head: H, sessionHead: H },
            base: { rebased: false } }),
          resumeOptions: { claimOwner: 'fixture-owner', claimRoot: join(root, 'claims'), acquireClaim, releaseClaim,
            spawnAgent, ensureSessionCwd: p => p, stop: vi.fn(), wait: vi.fn() },
        }));
        const result = run({ dispatch, readPushHold, tryResumeRound: resume }, row({ attempts: 1 }));
        expect(resume).toHaveBeenCalledTimes(1);
        expect(readPushHold.mock.results.map(r => r.value)).toEqual([null, null, null, HELD]);
        expect(resume.mock.results[0].value).toMatchObject({ resumed: false, refused: true, outcome: 'push-hold', hold: HELD });
        expect(acquireClaim).toHaveBeenCalledTimes(1);
        expect(releaseClaim).toHaveBeenCalledTimes(1);
        expect(releaseClaim).toHaveBeenCalledWith({ repo: 'we', pr: 7493, kind: 'fix', owner: 'fixture-owner', lockRoot: join(root, 'claims') });
        expect(claimed).toBe(false);
        expect(result.dispatched).toEqual([]);
        expect(result.refusals).toEqual([expect.objectContaining({ kind: 'push-hold',
          why: expect.stringContaining('hold-label (red-team:pending)') })]);
        for (const launch of [spawnAgent, dispatch, listAgentsAll]) expect(launch).not.toHaveBeenCalled();
      });
      it.each(['review:accepted', 'advisory:accepted', 'merge-status:conflicting'])(
        'E6 with live %s is held', label => assertHeld(repair, withLabels([...labels, label])));
      it.each([false, true])('E6 with live red-team:blocked is held (carried=%s)', carried => {
        const names = ['red-team:blocked', ...labels];
        assertHeld({ ...repair, labels: carried ? names : repair.labels }, withLabels(names),
          carried ? HELD : { code: 'hold-label', reason: 'red-team:blocked' });
      });
      it.each(['CONFLICTING', 'UNKNOWN', undefined])('E6 with mergeable %s is held', mergeable =>
        assertHeld(repair, { ...live, mergeable }));
      it.each(['other', undefined])('E6 with base %s is held', baseRefName =>
        assertHeld(repair, { ...live, baseRefName }));
      it.each([undefined, 'b'.repeat(40)])('E6 with missing or moved live head %s is held', headRefOid =>
        assertHeld(repair, { ...live, headRefOid }));
      it.each([null, 'A'.repeat(40)])('E6 with null or uppercase planned head %s is held', headRefOid =>
        assertHeld({ ...repair, headRefOid }));
      it('E6 with neither review:human nor review:changes live is held', () =>
        assertHeld(repair, withLabels(['red-team:pending'])));
      it.each([[], {}, { length: 1 }, null, undefined, false, 'referral'])(
        'E6 with empty or non-array blockRuledReferrals %j is held', blockRuledReferrals =>
          assertHeld({ ...repair, blockRuledReferrals }, changesLive));
      it('E6 with empty referrals and review:human without review:changes retains the human hold', () =>
        assertHeld({ ...repair, blockRuledReferrals: [] }, live, { code: 'hold-label', reason: 'review:human' }));
      it.each([{}, [], null, false, '', undefined])('E6 with joinedInputs present (%j) is held without fallthrough', joinedInputs =>
        assertHeld({ ...repair, joinedInputs }, changesLive));
      it.each(['takeover', 'scopeBloat', 'restack', 'rulingNotAddressed', 'operatorSendBack', 'mqFailureRecovery'])(
        'E6 combined with %s is held', flag => assertHeld({ ...repair, [flag]: {} }, changesLive));
      it('E6 combined with isConflict:true is held', () => assertHeld({ ...repair, isConflict: true }, changesLive));
      it('E6 combined with openOperatorSendBacks:[{}] is held', () =>
        assertHeld({ ...repair, openOperatorSendBacks: [{}] }, changesLive));
      it('E6 with staleBase keeps the independent stale-base exception', () => {
        const planned = { ...repair, staleBase: {} };
        expect(pendingExemptRoute(planned, labels, live)).toBe(false);
        expect(read(planned)).toEqual(null);
      });
      it('directed takeover row with blockRuledReferrals stays held', () =>
        assertHeld({ ...repair, mode: 'takeover', takeover: {} }, changesLive));
      it.each(['advisory-fix', undefined])('blockRuledReferrals on mode %s stays held', mode =>
        assertHeld({ ...repair, mode, labels: ['review:changes', 'review:human'] },
          withLabels(['review:changes', ...labels])));
      it.each([false, true])('E6 preserves the outer held-mechanical exception (carried=%s)', carried => {
        const names = ['review:human', 'review:changes', 'review:held-mechanical', 'red-team:pending'];
        const planned = { ...repair, labels: carried ? names : repair.labels };
        if (carried) expect(read(planned, withLabels(names))).toEqual(null);
        else assertHeld(planned, withLabels(names), { code: 'hold-label', reason: 'review:held-mechanical' });
      });
      it('E6 carried mechanical hold without live review:changes stays held', () =>
        assertHeld({ ...repair, labels: [...repair.labels, 'review:held-mechanical'] },
          withLabels(['review:human', 'review:held-mechanical', 'red-team:pending']),
          { code: 'hold-label', reason: 'review:held-mechanical' }));
      it.each(['label', 'kill'])('E6 retains operator hold authority and permits retry after it is cleared (%s)', kind => {
        const killFile = join(root, 'fix-dispatch.kill');
        const heldLive = kind === 'label' ? withLabels([...labels, 'hold:fix']) : live;
        if (kind === 'kill') writeFileSync(killFile, 'operator stop');
        assertHeld(repair, heldLive, kind === 'label' ? { code: 'hold-label', reason: 'hold:fix' }
          : { code: 'fix-dispatch-killed', reason: 'fix-dispatch.kill is present; operator must clear it before retrying' });
        if (kind === 'kill') rmSync(killFile);
        const dispatch = vi.fn(() => ({ sessionId: 'fixture-session' }));
        const retry = run({ dispatch });
        expect(retry.refusals).toEqual([]);
        expect(retry.dispatched).toHaveLength(1);
        expect(dispatch).toHaveBeenCalledTimes(1);
      });
      it.each([{ labels: null }, { labels: [{}] }, { state: 'UNKNOWN' }])(
        'E6 incomplete live evidence %j fails closed', patch => assertHeld(repair, { ...live, ...patch },
          { code: 'unreadable', reason: 'Incomplete PR labels/state evidence; restore evidence before retrying' }));
      it.each(['timeout', 'malformed JSON'])(
        'E6 %s fails closed at admission without resume or dispatch', kind => {
          const dispatch = vi.fn(), tryResume = vi.fn(), tryResumeRound = vi.fn();
          const result = run({ dispatch, tryResume, tryResumeRound, readPushHold: context => readLivePushHold(context, {
            ...readOptions(), run: () => { if (kind === 'timeout') throw Error('fixture timeout'); return '{'; },
          }) });
          expect(result.dispatched).toEqual([]);
          expect(result.refusals).toEqual([expect.objectContaining({ kind: 'push-hold',
            why: expect.stringContaining('unreadable (Cannot read live labels/push authority; restore evidence before retrying)') })]);
          for (const launch of [dispatch, tryResume, tryResumeRound]) expect(launch).not.toHaveBeenCalled();
        });
    });

    it('E1 advisory-fix launches through pending, at admission and at the launch re-read', () => {
      const labels = ['review:human', 'advisory:changes', 'red-team:pending'];
      expect(read(E1, labels)).toBeNull();
      const dispatch = vi.fn(p => ({ sessionId: 's', pr: p.pr }));
      const readPushHold = context => readLivePushHold(context, { hermetic: false, run: () => view(labels) });
      const result = run({ dispatch, readPushHold, tryResume: () => ({ resumed: false }) }, [{ ...entry, ...E1 }]);
      expect(result.refusals).toEqual([]);
      expect(dispatch).toHaveBeenCalledTimes(1);
    });
    it('E2 conflict bounce on the default base launches through pending', () => {
      expect(read(E2, E2L, CONF)).toBeNull();
    });
    it.each([
      ['takeover row with advisory:changes stays held', { takeover: {}, mode: 'takeover', labels: ['review:human'] }, ['review:human', 'advisory:changes', 'red-team:pending']],
      ['takeover flag without mode stays held', { takeover: {}, mode: 'advisory-fix', labels: ['review:human'] }, ['review:human', 'advisory:changes', 'red-team:pending']],
      ['stacked-rebase stays held', { mode: 'stacked-rebase', isConflict: true, labels: ['review:changes'] }, E2L, CONF],
      ['restack repair stays held', { ...E1, restack: {} }, ['review:human', 'advisory:changes', 'red-team:pending']],
      ['E1 with no planned head stays held', { mode: 'advisory-fix', labels: ['review:human'] }, ['review:human', 'advisory:changes', 'red-team:pending']],
      ['E2 with null planned head stays held', { ...E2, headRefOid: null }, E2L, CONF],
      ['E1 with no live head read stays held', E1, ['review:human', 'advisory:changes', 'red-team:pending'], { headRefOid: undefined }],
      ['repair planned for an older head stays held', { ...E1, headRefOid: 'b'.repeat(40) }, ['review:human', 'advisory:changes', 'red-team:pending'], { headRefOid: 'a'.repeat(40) }],
      ['joinedInputs stays held', { ...E1, joinedInputs: [{}] }, ['review:human', 'advisory:changes', 'red-team:pending']],
      ['E1 with no live advisory:changes is held', E1, ['review:human', 'red-team:pending']],
      ['E1 with no live review:human is held', E1, ['advisory:changes', 'red-team:pending']],
      ['E2 with live mergeable UNKNOWN is held', E2, E2L, { mergeable: 'UNKNOWN', baseRefName: 'main' }],
      ['E2 with no mergeable read is held', E2, E2L, { baseRefName: 'main' }],
      ['E2 base retargeted off the default branch is held', E2, E2L, { mergeable: 'CONFLICTING', baseRefName: 'lane/other' }],
      ['E2 with no live review:changes is held', E2, ['red-team:pending'], CONF],
      ['plain review:changes bounce (not conflict) is held', { labels: ['review:changes'] }, E2L, CONF],
      ['red-team:blocked still holds (E1)', { ...E1, labels: ['review:human'] }, ['review:human', 'advisory:changes', 'red-team:pending', 'red-team:blocked']],
    ])('%s', (_name, repair, labels, extra) => {
      expect(read(repair, labels, extra)).not.toBeNull();
    });
    it('the launch re-read holds when the base is retargeted between admission and launch', () => {
      const dispatch = vi.fn(p => ({ sessionId: 's', pr: p.pr }));
      let reads = 0;
      const readPushHold = context => readLivePushHold(context, { hermetic: false,
        run: () => view(E2L, { mergeable: 'CONFLICTING', baseRefName: ++reads === 1 ? 'main' : 'lane/x' }) });
      const result = run({ dispatch, readPushHold, tryResume: () => ({ resumed: false }) }, [{ ...entry, ...E2 }]);
      expect(dispatch).not.toHaveBeenCalled();
      expect(result.refusals).toContainEqual(expect.objectContaining({ kind: 'push-hold' }));
    });
    const E3 = { labels: ['review:changes', 'review-round:1'], headRefOid: H, isConflict: false };
    const E3L = ['review:changes', 'review-round:1', 'red-team:pending'];
    const OKV = { mergeable: 'MERGEABLE', baseRefName: 'main' };
    it('E3 plain send-back launches through pending at admission and at the launch re-read', () => {
      expect(read(E3, E3L, OKV)).toBeNull();
      const dispatch = vi.fn(p => ({ sessionId: 's', pr: p.pr }));
      const readPushHold = context => readLivePushHold(context, { hermetic: false, run: () => view(E3L, OKV) });
      const result = run({ dispatch, readPushHold, tryResume: () => ({ resumed: false }) }, [{ ...entry, ...E3 }]);
      expect(result.refusals).toEqual([]);
      expect(dispatch).toHaveBeenCalledTimes(1);
    });
    it('E3 resume path passes the same re-read', () => {
      const dispatch = vi.fn(p => ({ sessionId: 's', pr: p.pr }));
      const tryResume = vi.fn(() => ({ resumed: true, sessionId: 's' }));
      const readPushHold = context => readLivePushHold(context, { hermetic: false, run: () => view(E3L, OKV) });
      const result = run({ dispatch, readPushHold, tryResume }, [{ ...entry, ...E3 }]);
      expect(result.refusals).toEqual([]);
    });
    it('the launch re-read holds E3 when the conflict label appears between admission and launch', () => {
      const dispatch = vi.fn(p => ({ sessionId: 's', pr: p.pr }));
      let reads = 0;
      const readPushHold = context => readLivePushHold(context, { hermetic: false,
        run: () => view(++reads === 1 ? E3L : [...E3L, 'merge-status:conflicting'], OKV) });
      const result = run({ dispatch, readPushHold, tryResume: () => ({ resumed: false }) }, [{ ...entry, ...E3 }]);
      expect(dispatch).not.toHaveBeenCalled();
      expect(result.refusals).toContainEqual(expect.objectContaining({ kind: 'push-hold' }));
    });
    it.each([
      ['E3 with live mergeable UNKNOWN is held', E3, E3L, { mergeable: 'UNKNOWN', baseRefName: 'main' }],
      ['E3 with live mergeable CONFLICTING is held', E3, E3L, { mergeable: 'CONFLICTING', baseRefName: 'main' }],
      ['E3 with the conflict label is held', E3, [...E3L, 'merge-status:conflicting'], OKV],
      ['E3 base off main is held', E3, E3L, { mergeable: 'MERGEABLE', baseRefName: 'lane/x' }],
      ['E3 with live review:changes gone is held', E3, ['red-team:pending'], OKV],
      ['E3 planned head differs from live head is held', { ...E3, headRefOid: 'b'.repeat(40) }, E3L, OKV],
      ['E3 with joinedInputs is held', { ...E3, joinedInputs: [{}] }, E3L, OKV],
      ['E3 with open operator send-backs is held', { ...E3, openOperatorSendBacks: [{}] }, E3L, OKV],
      ['E3 with mqFailureRecovery is held', { ...E3, mqFailureRecovery: {} }, E3L, OKV],
      ['E3 with red-team:blocked is held', E3, [...E3L, 'red-team:blocked'], OKV],
      ['E3 without a planned review:changes label is held', { ...E3, labels: [] }, E3L, OKV],
      ['E3 fixture without mergeable or base is held', E3, E3L, {}],
      ['E3 fixture without head is held', { ...E3, headRefOid: undefined }, E3L, OKV],
    ])('%s', (_name, repair, labels, extra) => {
      expect(read(repair, labels, extra)).not.toBeNull();
    });
    it('E3 with review:held-mechanical stays held', () => {
      expect(read(E3, [...E3L, 'review:held-mechanical'], OKV)).toEqual({ code: 'hold-label', reason: 'review:held-mechanical' });
    });
    it('staleBase behaviour is byte-identical: it still bypasses pending and nothing else changes', () => {
      expect(read({ staleBase: {}, labels: ['red-team:pending'] }, ['red-team:pending'])).toBeNull();
      expect(read({ ...E3, staleBase: {} }, E3L, OKV)).toBeNull();
      expect(read({ staleBase: {} }, ['red-team:blocked', 'red-team:pending'])).toEqual({ code: 'hold-label', reason: 'red-team:blocked' });
    });
    it('pending stays a hold for E1 when the pending label is the only exemption absent (no repair)', () => {
      expect(read(undefined, ['red-team:pending'])).toEqual(HELD);
    });

    describe('E4 operator send-back eligible route', () => {
      const E4L = ['review:changes', 'review:human', 'red-team:pending'];
      const E4 = { mode: 'operator-send-back', operatorSendBack: { verdictId: 'SB1', login: 'chalbert', ...gqlAccount('chalbert'), body: 'fix A4' },
        labels: E4L, reviewHuman: true, headRefOid: H, isConflict: false };
      let root;
      beforeEach(() => {
        root = mkdtempSync(join(tmpdir(), 'e4-holds-'));
        const preferences = join(root, 'preferences.json');
        writeFileSync(preferences, '{}');
        vi.stubEnv('WE_PLATFORM_PREFERENCES_FILE', preferences);
        vi.spyOn(settingsFiles, 'readSettings').mockReturnValue({});
        vi.spyOn(settingsFiles, 'readDeclaredSettings').mockReturnValue({ settings: {}, errors: [], tainted: [], sources: {} });
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-11-26T22:17:00Z'));
      });
      afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        vi.unstubAllEnvs();
        rmSync(root, { recursive: true, force: true });
      });
      const e4Run = extra => run({ root, dryRun: false, listBuildClaims: () => [], listFixClaims: () => [],
        prStack: null, prStackSettings: {}, priorityShadow: null, landingBlockedState: null,
        fixSettings: { ...FIX_SETTINGS_DEFAULTS, strongerModelFromRound: 0 },
        readMainRedPriorityRecord: () => null, now: 1000, clock: () => 1000, stepNow: () => 1000, stepLog: () => {},
        tryResume: () => ({ resumed: false }), tryResumeRound: null,
        fetchItemlessDiffPaths: () => ['scripts/fixture.mjs'], ...extra }, [{ ...entry, ...E4, attempts: 2 }]);

      it('E4 passes with the exact live head, review:changes, MERGEABLE and main', () => {
        expect(read(E4, E4L, OKV)).toBeNull();
      });
      it.each(['', '   ', 42])('E4 invalid body %j holds pending without falling through', body => {
        expect(read({ ...E4, operatorSendBack: { ...E4.operatorSendBack, body } }, E4L, OKV)).toEqual(HELD);
      });
      it.each(['', 7, undefined])('E4 invalid verdictId %j holds pending', verdictId => {
        expect(read({ ...E4, operatorSendBack: { ...E4.operatorSendBack, verdictId } }, E4L, OKV)).toEqual(HELD);
      });
      it.each([undefined, 'abc', 'A'.repeat(40)])('E4 invalid planned head %j holds pending', headRefOid => {
        expect(read({ ...E4, headRefOid }, E4L, OKV)).toEqual(HELD);
      });
      it.each([undefined, 'b'.repeat(40)])('E4 missing or moved live head %j holds pending', headRefOid => {
        expect(read(E4, E4L, { ...OKV, headRefOid })).toEqual(HELD);
      });
      it('E4 conflict repair holds pending', () => {
        expect(read({ ...E4, isConflict: true }, E4L, OKV)).toEqual(HELD);
      });
      it('E4 without live review:changes holds pending', () => {
        expect(read(E4, ['review:human', 'red-team:pending'], OKV)).toEqual(HELD);
      });
      it.each([
        ['conflict label', [...E4L, 'merge-status:conflicting'], OKV],
        ['UNKNOWN mergeability', E4L, { ...OKV, mergeable: 'UNKNOWN' }],
        ['CONFLICTING mergeability', E4L, { ...OKV, mergeable: 'CONFLICTING' }],
        ['retargeted base', E4L, { ...OKV, baseRefName: 'lane/x' }],
        ['missing mergeability', E4L, { baseRefName: 'main' }],
        ['missing base', E4L, { mergeable: 'MERGEABLE' }],
        ['missing mergeability and base', E4L, {}],
      ])('E4 %s holds pending', (_name, labels, live) => {
        expect(read(E4, labels, live)).toEqual(HELD);
      });
      it.each([false, true])('E4 live red-team:blocked prevents pending exemption (carried=%s)', carried => {
        const labels = [...E4L, 'red-team:blocked'];
        expect(read({ ...E4, labels: carried ? labels : E4L }, labels, OKV)).toEqual(HELD);
      });
      it.each([false, true])('E4 preserves the outer held-mechanical exception (carried=%s)', carried => {
        const labels = ['review:changes', 'review:human', 'review:held-mechanical', 'red-team:pending'];
        expect(read({ ...E4, labels: carried ? labels : E4L }, labels, OKV))
          .toEqual(carried ? null : { code: 'hold-label', reason: 'review:held-mechanical' });
      });
      it.each(['takeover', 'joinedInputs', 'restack', 'rulingNotAddressed', 'blockRuledReferrals', 'mqFailureRecovery', 'scopeBloat'])(
        'E4 excluded %s flag holds pending', flag => {
          expect(read({ ...E4, [flag]: flag === 'blockRuledReferrals' ? [{}] : {} }, E4L, OKV)).toEqual(HELD);
        });
      it('mixed advisory-fix plus operatorSendBack cannot pass through E1', () => {
        expect(read({ ...E1, operatorSendBack: E4.operatorSendBack },
          ['review:human', 'advisory:changes', 'red-team:pending'], OKV)).toEqual(HELD);
      });
      it('mixed plain send-back plus operatorSendBack cannot pass through E3', () => {
        expect(read({ ...E3, operatorSendBack: E4.operatorSendBack }, E3L, OKV)).toEqual(HELD);
      });
      it('E4 mode without operatorSendBack cannot fall through to E3', () => {
        expect(read({ ...E4, operatorSendBack: undefined }, E4L, OKV)).toEqual(HELD);
      });
      it('E4 retains the independent staleBase pending shortcut', () => {
        expect(read({ ...E4, staleBase: {} }, E4L, OKV)).toBeNull();
      });
      it('E4 incomplete live labels refuse unreadable', () => {
        expect(readLivePushHold({ repo: 'we', pr: 1764, repair: E4 }, { hermetic: false,
          run: () => JSON.stringify({ state: 'OPEN', headRefOid: H, ...OKV }) }))
          .toEqual({ code: 'unreadable', reason: 'Incomplete PR labels/state evidence; restore evidence before retrying' });
      });
      it.each(['throws', 'bad JSON'])('E4 %s live read refuses unreadable before dispatch', fault => {
        const dispatch = vi.fn();
        const result = e4Run({ dispatch, readPushHoldOptions: { hermetic: false,
          run: () => { if (fault === 'throws') throw Error('fixture timeout'); return 'not json'; } } });
        expect(result.refusals).toContainEqual(expect.objectContaining({ kind: 'push-hold', why: expect.stringContaining('unreadable') }));
        expect(dispatch).not.toHaveBeenCalled();
      });
      it.each([false, true])('E4 re-checks the head between admission and launch (moved=%s)', moved => {
        const dispatch = vi.fn(p => ({ sessionId: 'fixture', pr: p.pr }));
        let reads = 0;
        const result = e4Run({ dispatch, readPushHold: context => readLivePushHold(context, { hermetic: false,
          run: () => view(E4L, { ...OKV, headRefOid: ++reads <= 2 || !moved ? H : 'b'.repeat(40) }) }) });
        expect(reads).toBe(3);
        if (moved) {
          expect(result.refusals).toContainEqual(expect.objectContaining({ kind: 'push-hold' }));
          expect(dispatch).not.toHaveBeenCalled();
        } else {
          expect(result.refusals).toEqual([]);
          expect(dispatch).toHaveBeenCalledTimes(1);
        }
      });
      it.each([false, true])('E4 round resume re-checks live blocked evidence (blocked=%s)', blocked => {
        const dispatch = vi.fn();
        const tryResumeRound = vi.fn(() => ({ resumed: true, result: { sessionId: 'fixture-resume' } }));
        let reads = 0;
        const result = e4Run({ dispatch, tryResumeRound, fixExecutorRoute: () => ({ executor: 'claude' }),
          readPushHold: context => readLivePushHold(context, { hermetic: false,
            run: () => view(++reads > 2 && blocked ? [...E4L, 'red-team:blocked'] : E4L, OKV) }) });
        expect(reads).toBe(3);
        expect(dispatch).not.toHaveBeenCalled();
        if (blocked) {
          expect(result.refusals).toContainEqual(expect.objectContaining({ kind: 'push-hold' }));
          expect(tryResumeRound).not.toHaveBeenCalled();
        } else {
          expect(result.refusals).toEqual([]);
          expect(tryResumeRound).toHaveBeenCalledTimes(1);
          expect(result.dispatched).toEqual([{ sessionId: 'fixture-resume' }]);
        }
      });
    });
  });

  it.each([
    [['red-team:pending', 'review:human'], { staleBase: {}, labels: ['red-team:pending'] }],
    [['red-team:pending', 'review:held-mechanical'], { staleBase: {}, labels: ['red-team:pending'] }],
    [['review:held-mechanical', 'review:changes'], { labels: ['review:changes'] }],
    [['review:held-mechanical', 'review:changes', 'red-team:pending'], { labels: ['review:held-mechanical', 'review:changes'] }],
    [['review:human', 'review:changes'], { labels: ['review:changes'] }],
    [['review:human'], { labels: ['review:human', 'review:changes'] }],
    [['review:human'], { mode: 'advisory-fix', labels: ['review:human'] }],
    [['review:human', 'advisory:changes'], { mode: 'advisory-fix', labels: [] }],
    [['red-team:blocked', 'review:changes'], { labels: ['review:changes'] }],
    [['red-team:blocked'], { labels: ['red-team:blocked', 'review:changes'] }],
    [['review:human', 'advisory:changes', 'red-team:pending'], { takeover: {}, mode: 'takeover', labels: ['review:human'] }],
    [['review:human', 'advisory:changes', 'red-team:pending'], { mode: 'stacked-rebase', labels: ['review:human'] }],
    [['review:human', 'advisory:changes', 'red-team:pending', 'red-team:blocked'], { mode: 'advisory-fix', labels: ['review:human'] }],
    [['review:human', 'advisory:changes', 'review:held-mechanical'], { mode: 'advisory-fix', labels: ['review:human'] }],
  ])('repair context cannot bypass a new, unrelated or superseded hold (%j)', (labels, repair) => {
    const dispatch = vi.fn();
    const result = run({ dispatch, readPushHoldOptions: { hermetic: false,
      run: () => JSON.stringify({ state: 'OPEN', labels: labels.map(name => ({ name })) }) } }, [{ ...entry, ...repair }]);
    expect(dispatch).not.toHaveBeenCalled();
    expect(result.refusals).toContainEqual(expect.objectContaining({ kind: 'push-hold' }));
  });

  it.each([true, false].flatMap(itemBacked => [
    { itemBacked, labels: ['review:human', 'review:changes'] },
    { itemBacked, mode: 'advisory-fix', labels: ['review:human', 'advisory:changes'] },
    { itemBacked, mode: 'operator-send-back', labels: ['review:human'], operatorSendBack: { body: 'repair' } },
    { itemBacked, labels: ['review:changes', 'red-team:blocked'] },
  ]))('direct callers retain hold repair context ($mode, item-backed=$itemBacked)', ({ itemBacked, ...context }) => {
    const row = { ...entry, ...(itemBacked ? {} : { headRefName: 'topic' }), ...context };
    const { planned } = planFixesFromReconcile([row], findItemStub, () => [], () => [], 'we', () => ['src/a.mjs']);
    expect(planned[0]).toMatchObject(context);
    expect(readLivePushHold({ repo: 'we', pr: 1764, repair: planned[0] }, { hermetic: false,
      run: () => JSON.stringify({ state: 'OPEN', labels: row.labels.map(name => ({ name })) }) })).toBeNull();
  });

  it.each([true, false])('real planner ordinary bounced repair launches with its existing human hold (item-backed=%s)', itemBacked => {
    const labels = ['review:changes', 'review:human'];
    const pr = { number: entry.prNumber, state: 'OPEN', isDraft: false,
      headRefName: itemBacked ? entry.headRefName : 'topic', headRefOid: entry.headRefOid,
      baseRefName: 'main', labels: labels.map(name => ({ name })), mergeStateStatus: 'CLEAN',
      rowsComplete: true, rowsHead: entry.headRefOid,
      statusCheckRollup: [{ name: 'gate', status: 'COMPLETED', conclusion: 'SUCCESS' }],
      comments: [{ body: '🔁 human review — changes requested\n\nRepair the admitted finding.' }] };
    const plan = planFreshBounce({ prs: [pr], agents: [], now: Date.parse('2026-11-25T00:00:00Z') });
    expect(plan.dispatch).toHaveLength(1);
    expect(plan.dispatch[0]).toMatchObject({ kind: 'fix', phase: 'bounced', findings: 1, labels });
    expect(plan.dispatch[0].mode).toBeUndefined();
    expect(plan.dispatch[0].operatorSendBack).toBeUndefined();
    const dispatch = vi.fn(p => ok(p.pr));
    const liveRead = vi.fn(() => JSON.stringify({ state: 'OPEN', labels: pr.labels }));
    const result = run({ dispatch, tryResume: () => ({ resumed: false }),
      fetchItemlessDiffPaths: () => ['src/a.mjs'],
      readPushHoldOptions: { hermetic: false, run: liveRead } }, plan.dispatch);
    expect(result.refusals).toEqual([]);
    expect(result.dispatched).toHaveLength(1);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(liveRead).toHaveBeenCalledTimes(3);
    // Repair admission is read-only: human review remains owed before landing.
    expect(pr.labels.map(label => label.name)).toEqual(labels);
  });

  it('dispatchFix re-reads the hold after the slow prep and spawns nothing; the claim is released', () => {
    const spawnAgent = vi.fn(() => '');
    const releaseClaim = vi.fn();
    expect(dispatchFix(
      { itemNum: '3438', pr: 1764, laneRef: 'lane/3438-wire-reconcile-pass', scope: ['we:x'], lane: 9 },
      { root: '/repo', readBrief: () => REAL_TEMPLATE_STUB, spawnAgent, releaseClaim, grantConflictHelper: vi.fn(),
        readPushHold: () => ({ code: 'hold-label', reason: 'review:human' }) },
    )).toMatchObject({ refused: true, outcome: 'push-hold', hold: { code: 'hold-label', reason: 'review:human' } });
    expect(spawnAgent).not.toHaveBeenCalled();
    expect(releaseClaim).toHaveBeenCalledTimes(1);
  });

  it.each(['red-team:pending', 'review:held-mechanical', 'unreadable'])(
    'land-advance defers a held first fix (%s), dispatches the second and queues item 7', async hold => {
      const { result, calls, spawned, released, ledger, queued } = await probeHeldLandAdvanceBatch({ hold });
      expect(result.errors).toEqual([]);
      expect(result.deferred).toEqual([{ target: 'we#1', reason: 'push-hold' }]);
      expect(result.dispatched).toHaveLength(1);
      expect(calls).toEqual([1, 2]);
      expect(spawned).toEqual([2]);
      expect(released).toEqual([1]);
      expect(ledger).toEqual(['we#2']);
      expect(queued).toEqual(['7']);
    });

  it('dispatchFix fails closed on a throwing final hold read and releases its claim', () => {
    const spawnAgent = vi.fn();
    const releaseClaim = vi.fn();
    const events = [];
    const result = dispatchFix(
      { itemNum: '3438', pr: 1764, laneRef: entry.headRefName, scope: ['we:x'], lane: 9 },
      { root: '/repo', readBrief: () => { events.push('brief'); return REAL_TEMPLATE_STUB; },
        spawnAgent, releaseClaim, grantConflictHelper: vi.fn(),
        readPushHold: () => { events.push('hold'); throw Error('gh timeout after slow prep'); } });
    expect(result).toMatchObject({ refused: true, outcome: 'push-hold', pr: 1764, hold: { code: 'unreadable' } });
    expect(events).toEqual(['brief', 'hold']);
    expect(spawnAgent).not.toHaveBeenCalled();
    expect(releaseClaim).toHaveBeenCalledTimes(1);
  });

  it('a final hold refusal voids an unlaunched takeover before releasing its claim', () => {
    const events = [];
    const spawnAgent = vi.fn();
    const result = dispatchFix(
      { itemNum: '3438', pr: 1764, laneRef: entry.headRefName, scope: ['we:x'], lane: 9,
        takeover: { n: 1, budget: 1, attempts: 5, cap: 5 } },
      { root: '/repo', readBrief: () => REAL_TEMPLATE_STUB, spawnAgent, grantConflictHelper: vi.fn(),
        postTakeover: () => events.push('mark'), postTakeoverVoidMark: () => events.push('void'),
        releaseClaim: () => events.push('release'), readPushHold: () => ({ code: 'hold-label', reason: 'red-team:pending' }) });
    expect(result).toMatchObject({ refused: true, outcome: 'push-hold' });
    expect(events).toEqual(['mark', 'void', 'release']);
    expect(spawnAgent).not.toHaveBeenCalled();
  });

  it('a final dispatch refusal returns the lane for the next reconcile entry', () => {
    const dispatch = vi.fn(p => p.pr === 1764 ? { refused: true, outcome: 'push-hold', reason: 'late hold' } : ok(p.pr));
    const result = run({ dispatch, readPushHold: () => null },
      [entry, { ...entry, prNumber: 1765, headRefName: 'lane/3439-other-thing' }]);
    expect(dispatch.mock.calls.map(([p]) => [p.pr, p.lane])).toEqual([[1764, 4], [1765, 4]]);
    expect(result.dispatched).toEqual([ok(1765)]);
    expect(result.refusals).toContainEqual({ pr: 1764, kind: 'push-hold', why: 'late hold' });
  });

  it('default reader refuses held PRs outside the test environment through both dispatcher entry points', () => {
    const moduleUrl = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '../reconcile-fix-dispatch.mjs')).href;
    const env = { ...process.env, WE_FIX_SCOPE_OVERLAP_GRANULARITY: 'file' };
    delete env.VITEST;
    delete env.WE_UNDER_TEST;
    const child = `
      import { readLivePushHold, dispatchFix, runReconcileFixDispatch } from ${JSON.stringify(moduleUrl)};
      let reads = 0, spawned = 0, released = 0;
      const run = () => { reads++; return JSON.stringify({ state: 'OPEN', labels: [{ name: 'review:human' }] }); };
      const hold = readLivePushHold({ repo: 'we', pr: 7 }, { run });
      const planned = { pr: 7, itemNum: '3438', laneRef: 'topic', scope: ['we:src/a.mjs'], lane: 4 };
      const direct = dispatchFix(planned, {
        root: '/repo', readBrief: () => '{{PR_NUM}} {{LANE_REF}} {{LANE}} {{SESSION_SLUG}} {{SCOPE}}',
        readFixClaim: () => null, readHistoryInputs: () => null, acquireClaim: () => ({ ok: true }),
        releaseClaim: () => { released++; }, stampExecutor: () => {}, postNotice: () => {}, wrapFix: false,
        sessionCwdFor: () => '/scratch/fix', ensureSessionCwd: p => p, isolateSession: () => ({}),
        advisorFor: () => ({ enabled: false }), recordAdvisor: () => {}, resolveSettingsEnv: () => null,
        grantConflictHelper: () => {}, readPushHoldOptions: { run }, spawnAgent: () => { spawned++; }, readOwner: () => 'ours',
      });
      const pass = runReconcileFixDispatch({
        root: '/repo', repo: 'we', dryRun: false, priorityShadow: null, tryResumeRound: null,
        reconcile: () => ({ dispatch: [{ kind: 'fix', prNumber: 7, headRefName: 'topic' }], refusals: [] }),
        readPushHoldOptions: { run }, checkStaleness: () => ({ fresh: true, behind: 0 }),
        listBuildClaims: () => [], listFixClaims: () => [], loadItems: () => [], findItemFn: () => null,
        fetchItemlessDiffPaths: () => ['src/a.mjs'], pickFreeLanes: () => [4], stepLog: () => {},
        dispatch: () => { spawned++; return { pr: 7 }; },
      });
      process.stdout.write(JSON.stringify({ reads, spawned, released, hold, direct, pass }));
    `;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', child], {
      cwd: process.cwd(), env, encoding: 'utf8', timeout: 30_000, maxBuffer: 1024 * 1024,
    });
    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report).toMatchObject({ reads: 3, spawned: 0, released: 1,
      hold: { code: 'hold-label', reason: 'review:human' },
      direct: { refused: true, outcome: 'push-hold' }, pass: { dispatched: [] } });
    expect(report.pass.refusals).toContainEqual(expect.objectContaining({ pr: 7, kind: 'push-hold' }));
  });

  describe('readLivePushHold parses live evidence (no env bypass when hermetic is off)', () => {
    const view = (v) => vi.fn(() => JSON.stringify(v));
    const read = (run) => readLivePushHold({ repo: 'we', pr: 7 }, { run, hermetic: false });
    it('clear when open with no hold label, and reads without the memo', () => {
      const run = view({ state: 'OPEN', labels: [{ name: 'review:pending' }] });
      expect(read(run)).toBeNull();
      expect(run.mock.calls[0][1].throttle).toEqual({ noMemo: true });
    });
    it.each(['review:human', 'red-team:blocked', 'red-team:pending', 'review:held-mechanical'])('refuses %s', (name) => {
      expect(read(view({ state: 'OPEN', labels: [{ name }] }))).toEqual({ code: 'hold-label', reason: name });
    });
    it.each(['CLOSED', 'MERGED'])('refuses a %s PR', (state) => {
      expect(read(view({ state, labels: [] }))?.code).toBe('pr-not-open');
    });
    it.each([{ state: 'OPEN', labels: 'x' }, { state: 'OPEN', labels: [{}] }, { state: 'WEIRD', labels: [] }, null])(
      'refuses malformed evidence %j', (v) => { expect(read(view(v))?.code).toBe('unreadable'); });
    it('a throw or bad JSON propagates so the caller fails closed', () => {
      expect(() => read(vi.fn(() => { throw new Error('timeout'); }))).toThrow();
      expect(() => read(vi.fn(() => 'not json'))).toThrow();
    });
  });

  it('dryRun never calls the dispatcher or the hold gate (:2114)', () => {
    const dispatch = vi.fn(p => ok(p.pr));
    const readPushHold = vi.fn(() => null);
    const result = run({ dispatch, readPushHold, dryRun: true });
    expect(dispatch).not.toHaveBeenCalled();
    expect(readPushHold).not.toHaveBeenCalled();
    expect(result.dispatched).toEqual([]);
  });
});


describe('candidate-side old smoke read isolation', () => {
  it.each(['', 'reconcile-fix-pass'])('sentinel PR + smoke marker %j skips the live hold read, gh never called', marker => {
    vi.stubEnv('WE_SMOKE_DRYRUN_ONLY', marker);
    const run = vi.fn(() => { throw Error('must not call gh'); });
    try {
      expect(isSmokeDryRunPr(900002)).toBe(true);
      expect(readLivePushHold({ repo: 'we', pr: 900002 }, { run, hermetic: false })).toBeNull();
      expect(run).not.toHaveBeenCalled();
    } finally { vi.unstubAllEnvs(); }
  });
  it('sentinel PR without the marker still reads live and refuses unreadable evidence', () => {
    vi.stubEnv('WE_SMOKE_DRYRUN_ONLY', '');
    delete process.env.WE_SMOKE_DRYRUN_ONLY;
    const run = vi.fn(() => JSON.stringify({}));
    try {
      expect(isSmokeDryRunPr(900002)).toBe(false);
      expect(readLivePushHold({ repo: 'we', pr: 900002 }, { run, hermetic: false }))
        .toMatchObject({ code: 'unreadable' });
      expect(run).toHaveBeenCalledTimes(1);
    } finally { vi.unstubAllEnvs(); }
  });
  it('a smoke marker never exempts a non-sentinel PR or a near-match', () => {
    for (const pr of [1764, 90000, 9000000, '900002x']) expect(isSmokeDryRunPr(pr, { WE_SMOKE_DRYRUN_ONLY: '' })).toBe(false);
    vi.stubEnv('WE_SMOKE_DRYRUN_ONLY', '');
    const run = vi.fn(() => JSON.stringify({ state: 'OPEN', labels: [{ name: 'review:human' }] }));
    try {
      expect(readLivePushHold({ repo: 'we', pr: 1764 }, { run, hermetic: false }))
        .toEqual({ code: 'hold-label', reason: 'review:human' });
      expect(run).toHaveBeenCalledTimes(1);
    } finally { vi.unstubAllEnvs(); }
  });
});

// FIX-HOLD-PENDING-JOINED: all fresh evidence and dispatch IO are fixture-owned.
import { joinedPendingCases } from '../soak/breaks/fix-push-hold-pending-eligible-route.mjs';
import { evaluateRedTeamCheckFact } from '../../lib/red-team-check-run.mjs';
import { REVIEW_PR_CHANNEL } from '../../lib/review-escalation.mjs';
describe('FIX-HOLD-PENDING-JOINED E5', () => {
  const H = 'a'.repeat(40);
  const joinedInputs = { head: H, ciFailures: ['x'], reviewFindings: ['y'] };
  const labels = ['review:changes', 'red-team:pending', 'status:ci-red'];
  const entry = { kind: 'fix', prNumber: 7614, headRefName: 'lane/3438-wire-reconcile-pass',
    headRefOid: H, labels, joinedInputs, files: ['scripts/fixture.mjs'] };
  const live = { state: 'OPEN', headRefOid: H, labels: labels.map(name => ({ name })),
    mergeable: 'MERGEABLE', baseRefName: 'main' };
  const read = (repair, view = live) => readLivePushHold({ repo: 'we', pr: 7614, repair },
    { hermetic: false, env: {}, killFile: join(root, 'fix-dispatch.kill'), run: () => JSON.stringify(view) });
  let root;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'e5-holds-'));
    const preferences = join(root, 'preferences.json');
    writeFileSync(preferences, '{}');
    vi.stubEnv('WE_PLATFORM_PREFERENCES_FILE', preferences);
    vi.spyOn(settingsFiles, 'readSettings').mockReturnValue({});
    vi.spyOn(settingsFiles, 'readDeclaredSettings').mockReturnValue({ settings: {}, errors: [], tainted: [], sources: {} });
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-27T22:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });
  const plan = row => planFixesFromReconcile([row], findItemStub, () => [], () => [], 'we', () => ['scripts/fixture.mjs']);
  const run = (extra = {}, row = entry) => runReconcileFixDispatch({
    root, repo: 'we', dryRun: false, reconcile: () => ({ dispatch: [row], refusals: [], notes: [], prs: 1, agents: 0 }),
    findItemFn: findItemStub, loadItems: () => [], pickFreeLanes: () => [4], checkStaleness: FRESH,
    listBuildClaims: () => [], listFixClaims: () => [], prStack: null, prStackSettings: {}, priorityShadow: null,
    landingBlockedState: null, fixSettings: { ...FIX_SETTINGS_DEFAULTS, strongerModelFromRound: 0 },
    readMainRedPriorityRecord: () => null, now: 1000, clock: () => 1000, stepNow: () => 1000, stepLog: () => {},
    tryResume: () => ({ resumed: false }), tryResumeRound: null,
    fetchItemlessDiffPaths: () => ['scripts/fixture.mjs'], ...extra,
  });
  it.each(joinedPendingCases())('%s', (_name, repair, view, reason) => {
    expect(read(repair, { state: 'OPEN', ...view, labels: view.labels.map(name => ({ name })) }))
      .toEqual(reason === null ? null : { code: 'hold-label', reason });
  });
  it.each([true, false].flatMap(itemBacked => [null, 0, '', false, undefined].map(value => ({ itemBacked, value }))))(
    'plan row keeps explicit $value joinedInputs (itemBacked=$itemBacked)', ({ itemBacked, value }) => {
      const { planned } = plan({ ...entry, headRefName: itemBacked ? entry.headRefName : 'topic', joinedInputs: value });
      expect(planned).toHaveLength(1);
      expect(planned[0]).toHaveProperty('joinedInputs', value);
      expect(read(planned[0])).toEqual({ code: 'hold-label', reason: 'red-team:pending' });
    });
  it.each([true, false])('absent joinedInputs stays absent (itemBacked=%s)', itemBacked => {
    const row = { ...entry, headRefName: itemBacked ? entry.headRefName : 'topic' }; delete row.joinedInputs;
    expect(plan(row).planned[0]).not.toHaveProperty('joinedInputs');
  });
  it('dispatch of a row with joinedInputs:null reports red-team:pending and never spawns', () => {
    const dispatch = vi.fn();
    const result = run({ dispatch, readPushHold: context => read(context.repair) }, { ...entry, joinedInputs: null });
    expect(dispatch).not.toHaveBeenCalled();
    expect(result.refusals).toContainEqual(expect.objectContaining({ kind: 'push-hold', why: expect.stringContaining('red-team:pending') }));
  });
  it('round-2 joined row keeps joinedInputs and headRefOid into the resume hold read', () => {
    const readPushHold = vi.fn(context => read(context.repair));
    const tryResumeRound = vi.fn(() => ({ resumed: true, result: { sessionId: 'fixture-session' } }));
    const dispatch = vi.fn();
    const result = run({ dispatch, readPushHold, tryResumeRound }, { ...entry, attempts: 1 });
    expect(result.refusals).toEqual([]);
    expect(tryResumeRound).toHaveBeenCalledTimes(1);
    expect(readPushHold).toHaveBeenCalledTimes(3);
    for (const [context] of readPushHold.mock.calls) expect(context.repair).toMatchObject({ joinedInputs, headRefOid: H });
    expect(dispatch).not.toHaveBeenCalled();
  });
  it.each(['reader throws', 'malformed JSON'])('%s fails closed at the dispatch boundary', kind => {
    const dispatch = vi.fn();
    const result = run({ dispatch, readPushHold: context => readLivePushHold(context, { hermetic: false,
      env: {}, killFile: join(root, 'fix-dispatch.kill'),
      run: () => { if (kind === 'reader throws') throw Error('fixture read failed'); return '{'; } }) });
    expect(dispatch).not.toHaveBeenCalled();
    expect(result.refusals).toContainEqual(expect.objectContaining({ kind: 'push-hold', why: expect.stringContaining('Cannot read live labels/push authority; restore evidence before retrying') }));
  });
  it.each(['label', 'kill'])('E5 retains operator hold authority and permits retry after it is cleared (%s)', kind => {
    const killFile = join(root, 'fix-dispatch.kill');
    const heldLive = kind === 'label' ? { ...live, labels: [...live.labels, { name: 'hold:fix' }] } : live;
    if (kind === 'kill') writeFileSync(killFile, 'operator stop');
    const dispatch = vi.fn(() => ({ sessionId: 'fixture-session' }));
    const held = run({ dispatch, readPushHold: context => read(context.repair, heldLive) });
    expect(held.refusals).toContainEqual(expect.objectContaining({ kind: 'push-hold',
      why: expect.stringContaining(kind === 'label' ? 'hold:fix' : 'fix-dispatch-killed') }));
    expect(held.dispatched).toEqual([]);
    expect(dispatch).not.toHaveBeenCalled();
    if (kind === 'kill') rmSync(killFile);
    const retry = run({ dispatch, readPushHold: context => read(context.repair) });
    expect(retry.refusals).toEqual([]);
    expect(retry.dispatched).toHaveLength(1);
    expect(dispatch).toHaveBeenCalledTimes(1);
  });
  it.each([{ labels: null }, { labels: [{}] }, { state: 'UNKNOWN' }])('parsed incomplete evidence fails closed: %j', patch => {
    expect(read(entry, { ...live, ...patch })).toMatchObject({ code: 'unreadable' });
  });
  it('live blocked defeats E5 itself, including a carried blocked label', () => {
    expect(pendingExemptRoute({ ...entry, labels: [...labels, 'red-team:blocked'] }, [...labels, 'red-team:blocked'], live)).toBe(false);
    expect(pendingExemptRoute({ ...entry, staleBase: {} }, labels, live)).toBe(false);
  });
  it('E5 launch clearance grants nothing at the landing gate', () => {
    expect(read(entry)).toBeNull();
    const check = { id: 1, name: 'red-team', head_sha: H, app: { id: 123 }, external_id: 'web-everything/web-everything#7614' };
    for (const [checkRuns, reason] of [[[], /no red-team check run/],
      [[{ ...check, status: 'in_progress' }], /in progress/],
      [[{ ...check, status: 'completed', conclusion: 'failure' }], /failed/]]) {
      expect(evaluateRedTeamCheckFact({ repo: 'web-everything/web-everything', pr: 7614, headSha: H, appId: check.app.id, checkRuns }))
        .toMatchObject({ ok: false, reason: expect.stringMatching(reason) });
    }
  });
  it('7614-shaped reconcile snapshot plans one joined row and launches through a fresh hold read', () => {
    const pr = { number: 7614, state: 'OPEN', isDraft: false, headRefName: entry.headRefName, headRefOid: H,
      baseRefName: 'main', labels: live.labels, mergeStateStatus: 'CLEAN', rowsComplete: true, rowsHead: H,
      statusCheckRollup: [{ name: 'gate', status: 'COMPLETED', conclusion: 'FAILURE' }],
      files: [{ path: 'scripts/fixture.mjs' }],
      comments: [{ author: { login: 'web-everything', ...gqlAccount('web-everything') }, createdAt: '2026-11-27T21:59:00Z', body:
        `🔁 review — changes requested\n\nRecorded by juror via ${REVIEW_PR_CHANNEL}.\n\nRepair the unit failure.\n\n---\n\nNet basis: \`0000..${H}\` — 1 net changed file(s) vs current main\n\n_Recorded through ${REVIEW_PR_CHANNEL}._` }] };
    const snapshot = planFreshBounce({ prs: [pr], agents: [], now: Date.parse('2026-11-27T22:00:00Z'), requiredChecks: ['gate'] });
    expect(snapshot.dispatch).toHaveLength(1);
    const { planned } = plan(snapshot.dispatch[0]);
    expect(planned[0]).toMatchObject({ joinedInputs: { head: H, reviewFindings: expect.any(Array) }, headRefOid: H, labels });
    expect(read(planned[0])).toBeNull();
  });
});
