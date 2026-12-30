import { gqlAccount } from '../../lib/__tests__/helpers/our-account-facts.mjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { planReconcile } from '../reconcile-core.mjs';
import { dispatchFix, planFixesFromReconcile, readLivePushHold, resumeBgSession,
  runReconcileFixDispatch } from '../reconcile-fix-dispatch.mjs';
import { joinedPendingCases } from '../soak/breaks/fix-push-hold-pending-eligible-route.mjs';
import { ADVISORY_NOTE_MARKER } from '../advisory-round-count.mjs';
import { repoProfile } from '../../lib/repo-profile.mjs';
import * as settingsFiles from '../../lib/settings-files.mjs';
import * as policyCascade from '../../lib/policy-cascade.mjs';
import * as conflictWakes from '../../lib/overlay-conflict-wake.mjs';
import * as routingPolicy from '../../lib/dispatch-routing-policy-io.mjs';
import * as ghThrottle from '../../lib/gh-throttle.mjs';

const H = 'a'.repeat(40);
const NOW = Date.parse('2026-11-30T12:00:00Z');
const SESSION = '33333333-3333-4333-8333-333333333333';
const LABELS = ['review:human', 'advisory:changes', 'red-team:pending', 'status:ci-red'];
const ji = { head: H, ciFailures: [{ name: 'test' }], reviewFindings: ['repair the failure'] };
const absent = () => { throw Object.assign(new Error('fixture sentinel absent'), { code: 'ENOENT' }); };
const unexpected = () => { throw new Error('unexpected external IO'); };
const brief = '# Fix {{PR_NUM}} ({{ITEM_NUM}})\nacquire: lane={{LANE}} session={{SESSION_SLUG}} scope={{SCOPE}} base={{LANE_REF}}';
let root;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'joined-advisory-'));
  vi.useFakeTimers(); vi.setSystemTime(NOW);
  vi.stubEnv('HOME', root);
  vi.stubEnv('WE_COORDINATION_ROOT', join(root, 'coordination'));
  vi.stubEnv('LANE_POOL_ROOT', join(root, 'lanes'));
  vi.spyOn(settingsFiles, 'readSettings').mockReturnValue({});
  vi.spyOn(settingsFiles, 'readDeclaredSettings').mockReturnValue({ settings: {}, errors: [], tainted: [], sources: {} });
  vi.spyOn(policyCascade, 'platformPreference').mockReturnValue({});
  vi.spyOn(policyCascade, 'readPlatformPreferences').mockReturnValue({ prefs: {} });
  vi.spyOn(policyCascade, 'cascadePolicy').mockImplementation((_policy, tool, options) => ({
    ...policyCascade.resolveCascade({ ...options, tool, platform: {}, operatorOverride: {}, log: () => {} }), layered: {},
  }));
  vi.spyOn(conflictWakes, 'readOverlayConflictWakes').mockReturnValue(new Map());
  vi.spyOn(routingPolicy, 'resolvePolicyModel').mockImplementation((_provider, model) => model);
  vi.spyOn(ghThrottle, 'execFileSyncThrottled').mockImplementation(unexpected);
  vi.spyOn(ghThrottle, 'runGhSync').mockImplementation(unexpected);
});
afterEach(() => {
  vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

function planner(names = LABELS) {
  const body = [ADVISORY_NOTE_MARKER, '', '**Verdict:** changes', '', 'Repair the unit failure.', '',
    '**Advisory outcome:** `changes` — blocking findings on this head.', '', '---', '',
    `Net basis: \`${'0'.repeat(40)}..${H}\` — 1 net changed file(s) vs current main`].join('\n');
  return planReconcile({ repo: 'we', now: NOW, requiredChecks: ['test'], shadowDeps: { mode: 'off' },
    prs: [{ number: 7, state: 'OPEN', headRefOid: H, rowsHead: H, rowsComplete: true,
      headRefName: 'lane/3438-fixture', labels: names.map(name => ({ name })),
      files: [{ path: 'scripts/fixture.mjs' }],
      comments: [{ author: { login: 'web-everything', ...gqlAccount('web-everything') }, createdAt: new Date(NOW - 60_000).toISOString(), body }],
      statusCheckRollup: [{ name: 'test', status: 'COMPLETED', conclusion: 'FAILURE', head_sha: H,
        completedAt: new Date(NOW - 60_000).toISOString() }] }] });
}

it('planner marks a joined CI+advisory repair on an advisory handoff', () => {
  const { dispatch } = planner();
  expect(dispatch).toHaveLength(1);
  expect(dispatch[0]).toMatchObject({ kind: 'fix', headRefOid: H, joinedInputs: { head: H }, advisoryHandoff: true });
  expect(dispatch[0]).not.toHaveProperty('mode');
});
it.each(['review:changes', 'review:accepted', 'advisory:accepted', 'merge-status:conflicting', 'missing advisory:changes'])(
  'planner does not mark other shapes: %s', label => {
    const { dispatch } = planner(label.startsWith('missing') ? LABELS.filter(n => n !== 'advisory:changes') : [...LABELS, label]);
    for (const row of dispatch) expect(row).not.toHaveProperty('advisoryHandoff');
  });
it.each([true, false])('advisoryHandoff survives both planFixesFromReconcile branches: item-backed=%s', itemBacked => {
  for (const flag of [{ advisoryHandoff: true }, {}, { advisoryHandoff: false }]) {
    const { planned, refusals } = planFixesFromReconcile([{ kind: 'fix', prNumber: 7,
      headRefName: itemBacked ? 'lane/3438-x' : 'lane/no-item', headRefOid: H, labels: LABELS,
      files: ['scripts/fixture.mjs'], joinedInputs: ji, ...flag }],
    () => ({ num: '3438', scope: ['we:scripts/fixture.mjs'] }), () => [], unexpected, 'we', unexpected, unexpected);
    expect(refusals).toEqual([]); expect(planned).toHaveLength(1);
    if (flag.advisoryHandoff === true) expect(planned[0]).toHaveProperty('advisoryHandoff', true);
    else expect(planned[0]).not.toHaveProperty('advisoryHandoff');
  }
});

function fixture() {
  const cwd = join(root, 'session'); mkdirSync(cwd);
  const planned = { pr: 7, itemNum: '3438', lane: 4, laneRef: 'lane/3438-fixture', headRefOid: H,
    baseRefName: 'main', labels: [...LABELS], joinedInputs: ji, advisoryHandoff: true, scope: ['we:scripts/fixture.mjs'] };
  const state = { claimed: false, view: { state: 'OPEN', headRefOid: H, labels: [...LABELS],
    baseRefName: 'main', mergeable: 'MERGEABLE' } };
  const claimedAtRead = [];
  const run = vi.fn(() => {
    claimedAtRead.push(state.claimed);
    return JSON.stringify({ ...state.view, labels: state.view.labels.map(name => ({ name })) });
  });
  const readPushHoldOptions = { hermetic: false, env: {}, run, stat: absent, killFile: join(root, 'fix-dispatch.kill') };
  const read = () => readLivePushHold({ repo: 'we', pr: 7, repair: planned }, readPushHoldOptions);
  const acquireClaim = vi.fn(() => { expect(state.claimed).toBe(false); state.claimed = true; return { ok: true }; });
  const releaseClaim = vi.fn(() => { expect(state.claimed).toBe(true); state.claimed = false; return { released: true }; });
  const spawnAgent = vi.fn((_args, options) => {
    expect(state.claimed).toBe(true); expect(options.cwd).toBe(cwd);
    return `backgrounded · ${SESSION} · fix-7`;
  });
  const fixSettings = { roundHistory: 'off', strongerModelFromRound: 0, conflictFixesPerPass: 2,
    conflictFixExemptPerPass: 0, resumeAcrossRounds: 'on' };
  const options = { root, home: root, checkoutExists: () => true, readPackageJson: () => ({}),
    claimOwner: 'fixture-owner', claimRoot: join(root, 'claims'), acquireClaim, releaseClaim,
    readFixClaim: () => null, readBrief: () => brief, readHistoryInputs: () => null, readTakeoverDiff: () => null,
    postNotice: () => {}, grantConflictHelper: () => ({ ok: true }), mintSessionId: () => SESSION,
    sessionCwdFor: () => cwd, ensureSessionCwd: () => cwd, isolateSession: () => ({ worktreeSettings: {} }),
    resolveSettingsEnv: () => null, advisorFor: () => ({ enabled: false }), recordAdvisor: () => {}, stampExecutor: () => {},
    executorDecision: { executor: 'claude', mode: 'direct', source: 'fixture', reason: 'fixture' },
    spawnAgent, wrapFix: false, fixSettings, loadLadder: () => [], readPushHoldOptions };
  const fresh = (extra = {}) => runReconcileFixDispatch({ root, repo: 'we', dryRun: false,
    checkStaleness: () => ({ fresh: true, behind: 0 }),
    reconcile: () => ({ dispatch: [{ ...planned, kind: 'fix', prNumber: 7, headRefName: planned.laneRef,
      files: ['scripts/fixture.mjs'] }], refusals: [] }),
    findItemFn: () => ({ num: '3438', scope: planned.scope }), loadItems: () => [], pickFreeLanes: () => [4],
    fetchItemlessDiffPaths: unexpected, readPrView: unexpected, resolveFallbackScope: unexpected, resolveCardScopeAtRef: unexpected,
    resolveProfile: key => ({ ...repoProfile(key, { home: root }), checkoutPath: root, lanePoolRepo: root }),
    priorityShadow: null, listBuildClaims: () => [], listFixClaims: () => [], prStack: null, prStackSettings: {},
    netScope: null, tryResumeRound: null, tryResume: () => ({ resumed: false }), readMainRedPriorityRecord: () => null,
    landingBlockedState: { read: () => new Map(), write: () => {} }, now: NOW, clock: () => NOW,
    stepNow: () => NOW, stepLog: () => {}, fixSettings, readPushHoldOptions,
    dispatch: (p, o) => dispatchFix(p, { ...options, ...o }), ...extra });
  const resume = (prepareResume = () => {}) => resumeBgSession(planned, { repo: 'we', candidate: SESSION,
    prompt: 'fixture repair', claimOwner: 'fixture-owner', claimRoot: join(root, 'claims'), acquireClaim, releaseClaim,
    sessionCwdFor: () => cwd, ensureSessionCwd: () => cwd, spawnAgent, prepareResume,
    listAgentsAll: () => [{ id: SESSION, sessionId: SESSION }], stop: unexpected, wait: unexpected,
    readPushHold: readLivePushHold, readPushHoldOptions });
  return { state, run, claimedAtRead, read, planned, readPushHoldOptions, options, spawnAgent, releaseClaim, fresh, resume };
}

it('fresh launch spawns through the real final read', () => {
  const f = fixture(); const result = f.fresh();
  expect(result.refusals).toEqual([]); expect(result.dispatched).toHaveLength(1);
  // Planning pre-read, admission, post-capacity, post-brief, then the provider's spawn boundary.
  expect(f.run).toHaveBeenCalledTimes(5); expect(f.spawnAgent).toHaveBeenCalledTimes(1);
  expect(f.claimedAtRead).toEqual([false, false, false, true, true]);
});
it('resume spawns through the real final read', () => {
  const f = fixture(); expect(f.read()).toBeNull();
  expect(f.resume().resumed).toBe(true);
  expect(f.run).toHaveBeenCalledTimes(2); expect(f.spawnAgent).toHaveBeenCalledTimes(1);
});
describe.each(['fresh', 'resume'])('%s launch rechecks authority inside the claim', path => {
  it.each(['head moves', 'review:accepted appears', 'reader throws', 'malformed JSON', 'missing labels', 'read times out'])(
    '%s before the final read blocks launch', change => {
      const f = fixture();
      const mutate = () => {
        expect(f.state.claimed).toBe(true);
        if (change === 'head moves') f.state.view.headRefOid = 'b'.repeat(40);
        if (change === 'review:accepted appears') f.state.view.labels.push('review:accepted');
        if (change === 'reader throws' || change === 'read times out')
          f.run.mockImplementation(() => { throw Object.assign(Error(change), { code: 'ETIMEDOUT' }); });
        if (change === 'malformed JSON') f.run.mockReturnValue('{');
        if (change === 'missing labels') f.run.mockReturnValue(JSON.stringify({ state: 'OPEN' }));
      };
      let result;
      if (path === 'fresh') {
        // Provider preparation is between the dispatcher's first read and its final spawn read.
        f.options.isolateSession = () => { mutate(); return { worktreeSettings: {} }; };
        result = f.fresh();
        expect(result.refusals).toHaveLength(1); expect(result.refusals[0].kind).toBe('push-hold');
      } else {
        expect(f.read()).toBeNull(); result = f.resume(mutate);
        expect(result.resumeAttempt.refused).toBe('push-hold');
      }
      expect(f.spawnAgent).not.toHaveBeenCalled(); expect(f.releaseClaim).toHaveBeenCalledTimes(1);
      if (['reader throws', 'malformed JSON', 'missing labels', 'read times out'].includes(change))
        expect(path === 'fresh' ? result.refusals[0].why : result.reason).toContain('unreadable');
    });
});
it('a throwing reader propagates directly and blocks the launch', () => {
  const f = fixture(); f.run.mockImplementation(() => { throw Error('fixture read failed'); });
  expect(f.read).toThrow('fixture read failed'); expect(f.spawnAgent).not.toHaveBeenCalled();
});
it.each(['present', 'unreadable'])('kill file %s still holds E5a', condition => {
  const f = fixture(); f.readPushHoldOptions.stat = condition === 'present' ? () => ({})
    : () => { throw Object.assign(Error('fixture denied'), { code: 'EACCES' }); };
  expect(f.read().code).toBe(condition === 'present' ? 'fix-dispatch-killed' : 'kill-unreadable');
  expect(f.run).not.toHaveBeenCalled();
});
it.each(joinedPendingCases().filter(([name]) => name.startsWith('E5a')))('%s', (_name, repair, view, reason) => {
  const hold = readLivePushHold({ repo: 'we', pr: 7, repair }, { hermetic: false, env: {}, stat: absent,
    killFile: join(root, 'fix-dispatch.kill'),
    run: () => JSON.stringify({ state: 'OPEN', ...view, labels: view.labels.map(name => ({ name })) }) });
  expect(hold?.reason ?? null).toBe(reason);
});
