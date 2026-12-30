import { gqlAccount } from '../../lib/__tests__/helpers/our-account-facts.mjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pendingExemptRoute, readLivePushHold, runReconcileFixDispatch, tryResumeRoundFix } from '../reconcile-fix-dispatch.mjs';
import { FIX_SETTINGS_DEFAULTS } from '../fix-takeover.mjs';
import * as settingsFiles from '../../lib/settings-files.mjs';
import * as policyCascade from '../../lib/policy-cascade.mjs';
import * as conflictWakes from '../../lib/overlay-conflict-wake.mjs';
import * as ghThrottle from '../../lib/gh-throttle.mjs';
import * as routingPolicy from '../../lib/dispatch-routing-policy-io.mjs';
import { planRedTeamFeed } from '../../lib/red-team-feed.mjs';
import { evaluateRedTeamCheckFact, POLICY_CLEAR_TITLE_PREFIX } from '../../lib/red-team-check-run.mjs';
import { redTeamEnqueueHold } from '../../lib/drain-queue-safety.mjs';
import { buildReviewedShaMarker } from '../../lib/review-escalation.mjs';
import { renderRedTeamComment } from '../../operations/review-extra-seats.mjs';

vi.mock('../../operations/completion-store.mjs', async importOriginal => ({
  ...await importOriginal(), tryReadCompletion: () => null,
}));
// Keep the real comment/disposition readers; inject their settings and persisted-seal inputs.
vi.mock('../../lib/red-team-gate.mjs', async importOriginal => {
  const actual = await importOriginal();
  return { ...actual,
    readRedTeamDisposition: options => actual.readRedTeamDisposition({
      ...options, setting: { findingClasses: {} }, operatorRulings: { anyState: false }, sealed: null,
    }),
    readRedTeamProbes: () => ({ value: { skipCardOnly: false } }),
  };
});

const H = 'a'.repeat(40), NEXT = 'b'.repeat(40), PR = 7823;
const ENV = { WE_REVIEW_RED_TEAM: '1', WE_REVIEW_EXTRA_SEATS: '1', WE_DRAIN_WAIT_FOR_RED_TEAM_BEFORE_ENQUEUE: '1' };
const HELD = { code: 'hold-label', reason: 'red-team:pending' };
const LABELS = ['review:changes', 'red-team:pending', 'status:ci-red'];
const ruling = () => ({ head: H, source: 'operator-send-back', rung: { id: 'operator-send-back', at: 1 },
  items: [{ id: 'SB1', body: 'fix X' }], matches: [{ source: 'operator-send-back', finding: { key: 'SB1', file: null, summary: 'fix X' }, ruling: 'fix X' }] });
const repair = (extra = {}) => ({ mode: 'ruling-not-addressed', headRefOid: H,
  labels: ['review:changes', 'red-team:pending'], rulingNotAddressed: ruling(), openOperatorSendBacks: [{ id: 'SB1', body: 'fix X' }], ...extra });
const joined = () => ({ head: H, ciFailures: ['test-shard (8)'], reviewFindings: [] });
const live = (extra = {}) => ({ state: 'OPEN', headRefOid: H, mergeable: 'MERGEABLE', baseRefName: 'main',
  labels: LABELS.map(name => ({ name })), ...extra });
const withLabels = names => live({ labels: names.map(name => ({ name })) });
const row = (extra = {}) => ({ kind: 'fix', prNumber: PR, headRefName: 'lane/fixture', files: ['scripts/fixture.mjs'], ...repair(extra) });

describe('FIXDAEMON-REDTEAM-PENDING-DEADLOCK E8', () => {
  let root, externalCalls;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'e8-sendback-'));
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-15T12:00:00Z'));
    for (const [key, value] of Object.entries(ENV)) vi.stubEnv(key, value);
    vi.stubEnv('WE_COORDINATION_ROOT', join(root, 'coordination'));
    vi.stubEnv('LANE_POOL_ROOT', join(root, 'lanes'));
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(settingsFiles, 'readSettings').mockReturnValue({});
    vi.spyOn(settingsFiles, 'readDeclaredSettings').mockReturnValue({ settings: { drain: { waitForRedTeamBeforeEnqueue: true } }, errors: [], tainted: [], sources: {} });
    vi.spyOn(policyCascade, 'platformPreference').mockReturnValue({});
    vi.spyOn(policyCascade, 'readPlatformPreferences').mockReturnValue({ prefs: {} });
    vi.spyOn(policyCascade, 'cascadePolicy').mockImplementation((_policy, tool, options) => ({
      ...policyCascade.resolveCascade({ ...options, tool, platform: {}, operatorOverride: {}, log: () => {} }), layered: {},
    }));
    vi.spyOn(conflictWakes, 'readOverlayConflictWakes').mockReturnValue(new Map());
    vi.spyOn(routingPolicy, 'resolvePolicyModel').mockImplementation((_provider, model) => model);
    vi.spyOn(routingPolicy, 'resolveOperationRoute').mockReturnValue({ provider: 'claude', model: 'sonnet', effort: 'high' });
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
  const readOptions = (view = live(), env = ENV, extra = {}) => ({ hermetic: false, env,
    killFile: join(root, 'fix-dispatch.kill'),
    stat: () => { throw Object.assign(Error('fixture sentinel absent'), { code: 'ENOENT' }); },
    run: (_args, options) => {
      expect(options).toMatchObject({ timeout: 30_000, maxBuffer: 1024 * 1024, throttle: { noMemo: true } });
      return JSON.stringify(view);
    }, ...extra });
  const read = (planned = repair(), view = live(), env = ENV) => readLivePushHold(
    { repo: 'we', pr: PR, repair: planned }, readOptions(view, env));
  const run = (extra = {}, planned = row()) => runReconcileFixDispatch({
    root, repo: 'we', dryRun: false, reconcile: () => ({ dispatch: [planned], refusals: [] }),
    checkStaleness: () => ({ fresh: true, behind: 0 }), findItemFn: () => null, loadItems: () => [], pickFreeLanes: () => [4],
    resolveProfile: () => ({ capabilities: { fix: true, ciHeal: true }, lanePoolRepo: root }),
    readPrView: () => { throw Error('unexpected PR read'); }, readLiveRunner: () => null, readMqRouteLiveState: () => null,
    fetchItemlessDiffPaths: () => ['scripts/fixture.mjs'], resolveFallbackScope: () => [], resolveCardScopeAtRef: () => [],
    listBuildClaims: () => [], listFixClaims: () => [], netScope: null, prStack: null, prStackSettings: {}, writeStacks: null,
    priorityShadow: null, landingBlockedState: null, notesDryRun: true, readMainRedPriorityRecord: () => null,
    fixSettings: { ...FIX_SETTINGS_DEFAULTS, strongerModelFromRound: 0 }, loadLadder: () => [],
    readPrComments: () => [], postQueueCapComment: () => ({ ok: true }), notifyQueueCapOperator: () => ({ ok: true }),
    dispatchThrottle: { tryAdmit: () => ({ admit: true }) }, queueAdmission: null,
    now: 1000, clock: () => 1000, stepNow: () => 1000, stepLog: () => {}, postMark: () => {},
    tryResume: () => ({ resumed: false }), tryResumeRound: null,
    readPushHold: context => readLivePushHold(context, readOptions()), ...extra,
  });
  const assertHeld = (planned = repair(), view = live(), env = ENV, expected = HELD) => {
    expect(pendingExemptRoute(planned, view.labels.map(l => l.name), view, env)).toBe(false);
    expect(read(planned, view, env)).toEqual(expected);
  };

  it('FR1 unjoined send-back repair on review:changes launches through red-team:pending', () => {
    expect(read()).toBeNull();
  });
  it('FR1j joined send-back repair launches through red-team:pending', () => {
    expect(read(repair({ joinedInputs: joined() }))).toBeNull();
  });
  it('FR1b dispatches the send-back repair once with no push-hold refusal', () => {
    const dispatch = vi.fn(() => ({ pr: PR, sessionId: 'fixture-session' }));
    const result = run({ dispatch });
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch.mock.calls[0][0]).toMatchObject(repair());
    expect(result.dispatched).toHaveLength(1);
    expect(result.refusals).toEqual([]);
  });
  it.each([['absent', undefined], ['empty', []]])('FR1 permits %s open items', (name, items) => {
    const planned = repair();
    if (name === 'absent') delete planned.openOperatorSendBacks;
    else planned.openOperatorSendBacks = items;
    expect(read(planned)).toBeNull();
  });
  it('FR1 permits multiple matched open send-backs and empty joined finding arrays', () => {
    const planned = repair({ joinedInputs: { ...joined(), ciFailures: [] } });
    planned.rulingNotAddressed.matches.push({ source: 'operator-send-back', finding: { key: 'SB2' } });
    planned.openOperatorSendBacks.push({ id: 'SB2' });
    expect(read(planned)).toBeNull();
  });
  it.each([false, true])('FR2 live blocked defeats E8 including carried blocked=%s', carried => {
    const planned = repair({ labels: [...repair().labels, ...(carried ? ['red-team:blocked'] : [])] });
    for (const labels of [['red-team:blocked', ...LABELS], [...LABELS, 'red-team:blocked']]) {
      const view = withLabels(labels);
      expect(pendingExemptRoute(planned, labels, view, ENV)).toBe(false);
      expect(read(planned, view)).toEqual({ code: 'hold-label', reason: carried ? 'red-team:pending' : labels.find(l => l.startsWith('red-team:')) });
    }
  });
  it.each(['review:human', 'review:held-mechanical', 'hold:fix'])('FR3 live %s remains an independent hold', label => {
    expect(read(repair(), withLabels([label, ...LABELS]))).toEqual({ code: 'hold-label', reason: label });
  });
  it.each(['review:human', 'review:held-mechanical'])('FR3 carried %s keeps its pre-existing label exemption', label => {
    expect(read(repair({ labels: [...repair().labels, label] }), withLabels([label, ...LABELS]))?.reason).not.toBe(label);
  });
  it.each(['review:human', 'review:held-mechanical'])('FR1 carried %s launches through pending', label => {
    expect(read(repair({ labels: [...repair().labels, label] }), withLabels([label, ...LABELS]))).toBeNull();
  });
  it('FR3 a present kill file stops the repair before reading GitHub', () => {
    const runGh = vi.fn();
    expect(readLivePushHold({ repo: 'we', pr: PR, repair: repair() },
      readOptions(live(), ENV, { stat: () => ({}), run: runGh }))).toMatchObject({ code: 'fix-dispatch-killed' });
    expect(runGh).not.toHaveBeenCalled();
  });

  const resultComment = head => ({ author: { login: 'web-everything', ...gqlAccount('web-everything') }, createdAt: '2026-12-15T11:00:00Z',
    body: renderRedTeamComment({ pr: PR, rev: head, findings: [], provider: 'codex', model: 'fixture', recheckStatus: 'ok', foldedVerdict: 'accept' }) });
  it('FR4 the new head gets its own red-team nomination; a result on that head stops it', () => {
    const pr = { number: PR, state: 'OPEN', isDraft: false, headRefOid: NEXT, labels: ['red-team:pending'],
      updatedAt: '2026-12-15T11:59:00Z', comments: [resultComment(H), {
        author: { login: 'web-everything', ...gqlAccount('web-everything') }, body: buildReviewedShaMarker(NEXT), createdAt: '2026-12-15T11:59:00Z',
      }] };
    const input = { plan: { dispatch: [], refusals: [] }, rawPrs: [pr], now: Date.now(), hasLiveProcess: () => false };
    expect(planRedTeamFeed(input)).toEqual([{ prNumber: PR, headSha: NEXT, reason: 'a' }]);
    expect(planRedTeamFeed({ ...input, rawPrs: [{ ...pr, comments: [...pr.comments, resultComment(NEXT)] }] })).toEqual([]);
  });
  it.each([false, true])('FR5 an old-head success cannot clear the new head (policy-clear=%s)', policyClear => {
    const checkRun = { id: 1, name: 'red-team', external_id: `web-everything/web-everything#${PR}`, head_sha: H,
      app: { id: 42 }, status: 'completed', conclusion: 'success',
      output: { title: policyClear ? `${POLICY_CLEAR_TITLE_PREFIX}fixture` : 'Red team passed' } };
    const fact = headSha => evaluateRedTeamCheckFact({ repo: 'web-everything/web-everything', pr: PR, headSha, checkRuns: [checkRun], appId: checkRun.app.id });
    expect(fact(H).ok).toBe(true);
    expect(fact(NEXT)).toEqual({ ok: false, reason: 'no red-team check run on head' });
  });
  it('FR5 an old-head publishable result cannot release enqueue on the new head', () => {
    const input = { comments: [resultComment(H)], pr: PR, env: ENV, scheduled: true };
    expect(redTeamEnqueueHold({ ...input, head: H })).toBeNull();
    expect(redTeamEnqueueHold({ ...input, head: NEXT })).toBe('post-accept red team has no recorded result on the live head');
  });
  it('FR6 mixed operatorSendBack context stays held', () => {
    assertHeld(repair({ operatorSendBack: { verdictId: 'SB1', body: 'fix X' } }));
  });

  const badRepairs = [
    ['missing ruling', () => ({ rulingNotAddressed: undefined })],
    ['null ruling', () => ({ rulingNotAddressed: null })],
    ['array ruling', () => ({ rulingNotAddressed: [] })],
    ['missing ruling source', () => ({ rulingNotAddressed: { ...ruling(), source: undefined } })],
    ['ledger ruling source', () => ({ rulingNotAddressed: { ...ruling(), source: 'ledger' } })],
    ['missing rung', () => ({ rulingNotAddressed: { ...ruling(), rung: undefined } })],
    ['array rung', () => ({ rulingNotAddressed: { ...ruling(), rung: [] } })],
    ['stronger-model rung', () => ({ rulingNotAddressed: { ...ruling(), rung: { id: 'stronger-model' } } })],
    ['empty matches', () => ({ rulingNotAddressed: { ...ruling(), matches: [] } })],
    ['non-array matches', () => ({ rulingNotAddressed: { ...ruling(), matches: {} } })],
    ['null match', () => ({ rulingNotAddressed: { ...ruling(), matches: [null] } })],
    ['array match', () => ({ rulingNotAddressed: { ...ruling(), matches: [[]] } })],
    ['sparse matches', () => ({ rulingNotAddressed: { ...ruling(), matches: Array(1) } })],
    ['foreign match source', () => ({ rulingNotAddressed: { ...ruling(), matches: [...ruling().matches, { source: 'ledger', finding: { key: 'SB2' } }] } })],
    ['missing match source', () => ({ rulingNotAddressed: { ...ruling(), matches: [{ finding: { key: 'SB1' } }] } })],
    ['missing finding', () => ({ rulingNotAddressed: { ...ruling(), matches: [{ source: 'operator-send-back' }] } })],
    ['blank key', () => ({ rulingNotAddressed: { ...ruling(), matches: [{ source: 'operator-send-back', finding: { key: '  ' } }] } })],
    ['non-string key', () => ({ rulingNotAddressed: { ...ruling(), matches: [{ source: 'operator-send-back', finding: { key: 1 } }] } })],
    ['extra open id', () => ({ openOperatorSendBacks: [{ id: 'SB1' }, { id: 'SB2' }] })],
    ['non-array open items', () => ({ openOperatorSendBacks: {} })],
    ['null open items', () => ({ openOperatorSendBacks: null })],
    ['undefined present open items', () => ({ openOperatorSendBacks: undefined })],
    ['open item without id', () => ({ openOperatorSendBacks: [{}] })],
    ['null open item', () => ({ openOperatorSendBacks: [null] })],
    ['blank open id', () => ({ openOperatorSendBacks: [{ id: ' ' }] })],
    ['sparse open items', () => ({ openOperatorSendBacks: Array(1) })],
    ['missing planned review:changes', () => ({ labels: ['red-team:pending'] })],
    ['non-array planned labels', () => ({ labels: 'review:changes' })],
    ['advisory handoff', () => ({ advisoryHandoff: true })],
    ['MQ failure recovery', () => ({ mqFailureRecovery: {} })],
    ['conflict repair', () => ({ isConflict: true })],
    ['takeover', () => ({ takeover: {} })],
    ['block-ruled referrals', () => ({ blockRuledReferrals: [{ key: 'k' }] })],
    ['null planned head', () => ({ headRefOid: null })],
    ['moved planned head', () => ({ headRefOid: NEXT })],
  ];
  for (const isJoined of [false, true]) {
    it.each(badRepairs)(`FR7 %s refuses (joined=${isJoined})`, (_name, fields) => {
      assertHeld(repair({ ...(isJoined ? { joinedInputs: joined() } : {}), ...fields() }));
    });
    it.each(['review:accepted', 'advisory:accepted', 'review:pending', 'review:awaiting-advisory', 'merge-status:conflicting'])(
      `FR7 live %s refuses (joined=${isJoined})`, label => {
        assertHeld(repair(isJoined ? { joinedInputs: joined() } : {}), withLabels([...LABELS, label]));
      });
    it.each([
      ['missing live review:changes', { labels: [{ name: 'red-team:pending' }] }],
      ['CONFLICTING', { mergeable: 'CONFLICTING' }], ['UNKNOWN', { mergeable: 'UNKNOWN' }],
      ['missing mergeable', { mergeable: undefined }], ['non-main base', { baseRefName: 'other' }],
      ['missing base', { baseRefName: undefined }], ['moved live head', { headRefOid: NEXT }],
      ['missing live head', { headRefOid: undefined }],
    ])(`FR7 %s refuses (joined=${isJoined})`, (_name, fields) => {
      assertHeld(repair(isJoined ? { joinedInputs: joined() } : {}), live(fields));
    });
  }
  it.each([
    ['different head', () => ({ ...joined(), head: NEXT })],
    ['short head', () => ({ ...joined(), head: 'abc' })],
    ['uppercase head', () => ({ ...joined(), head: 'A'.repeat(40) })],
    ['null', () => null], ['array', () => []], ['empty object', () => ({})], ['undefined present', () => undefined],
    ['non-array ciFailures', () => ({ ...joined(), ciFailures: {} })],
    ['non-array reviewFindings', () => ({ ...joined(), reviewFindings: {} })],
  ])('FR7 malformed joinedInputs: %s stays held', (_name, value) => {
    assertHeld(repair({ joinedInputs: value() }));
  });
  it.each([
    ['red team off', { ...ENV, WE_REVIEW_RED_TEAM: '0' }],
    ['extra seats off', { ...ENV, WE_REVIEW_EXTRA_SEATS: '0' }],
    ['unknown drain override', { ...ENV, WE_DRAIN_WAIT_FOR_RED_TEAM_BEFORE_ENQUEUE: 'maybe' }],
  ])('FR8 enforcement refuses %s', (_name, env) => { assertHeld(repair(), live(), env); });
  it.each(['drain disabled', 'declared errors', 'declared throw', 'platform errors', 'platform throw'])(
    'FR8 enforcement refuses %s with environment overrides unset', problem => {
      for (const key of Object.keys(ENV)) vi.stubEnv(key, undefined);
      if (problem === 'drain disabled') settingsFiles.readDeclaredSettings.mockReturnValue({ settings: { drain: { waitForRedTeamBeforeEnqueue: false } }, errors: [] });
      if (problem === 'declared errors') settingsFiles.readDeclaredSettings.mockReturnValue({ settings: {}, errors: ['fixture unreadable'] });
      if (problem === 'declared throw') settingsFiles.readDeclaredSettings.mockImplementation(() => { throw Error('fixture unreadable'); });
      if (problem === 'platform errors') policyCascade.readPlatformPreferences.mockReturnValue({ prefs: {}, errors: ['fixture unreadable'] });
      if (problem === 'platform throw') policyCascade.readPlatformPreferences.mockImplementation(() => { throw Error('fixture unreadable'); });
      assertHeld(repair(), live(), {});
    });
  it.each(['failed read', 'timed-out read', 'bad JSON', 'missing labels', 'malformed labels', 'missing state'])(
    'FR8 %s stops dispatch without a fallback', problem => {
      const dispatch = vi.fn(), tryResumeRound = vi.fn(), tryResume = vi.fn();
      const result = run({ dispatch, tryResumeRound, tryResume,
        readPushHold: context => readLivePushHold(context, readOptions(live(), ENV, { run: () => {
          if (problem === 'failed read' || problem === 'timed-out read') throw Error(problem);
          if (problem === 'bad JSON') return '{';
          return JSON.stringify(live(problem === 'missing state' ? { state: undefined }
            : { labels: problem === 'missing labels' ? undefined : [null] }));
        } })),
      });
      expect(result.dispatched).toEqual([]);
      expect(result.refusals).toEqual([expect.objectContaining({ kind: 'push-hold', why: expect.stringContaining('unreadable') })]);
      for (const launch of [dispatch, tryResumeRound, tryResume]) expect(launch).not.toHaveBeenCalled();
    });
  it('FR11a ruling head differs from planned and live head stays held', () => {
    assertHeld(repair({ rulingNotAddressed: { ...ruling(), head: NEXT } }));
  });
  it('FR11b ruling head missing stays held', () => {
    for (const head of [undefined, null, '', 123]) {
      const rna = { ...ruling(), head };
      if (head === undefined) delete rna.head;
      assertHeld(repair({ rulingNotAddressed: rna }));
    }
  });
  it('FR11c abbreviated ruling head stays held', () => {
    assertHeld(repair({ rulingNotAddressed: { ...ruling(), head: H.slice(0, 12) } }));
  });
  it('FR11d uppercase ruling head stays held', () => {
    assertHeld(repair({ rulingNotAddressed: { ...ruling(), head: H.toUpperCase() } }));
  });
  it('FR11j joined head cannot stand in for the ruling head', () => {
    assertHeld(repair({ joinedInputs: joined(), rulingNotAddressed: { ...ruling(), head: NEXT } }));
  });
  it('FR11e dispatch refuses a ruling from another head before any launch', () => {
    const dispatch = vi.fn(), tryResumeRound = vi.fn(), tryResume = vi.fn();
    const result = run({ dispatch, tryResumeRound, tryResume }, row({ rulingNotAddressed: { ...ruling(), head: NEXT } }));
    expect(result.dispatched).toEqual([]);
    expect(result.refusals).toEqual([expect.objectContaining({ kind: 'push-hold', why: expect.stringContaining('red-team:pending') })]);
    for (const launch of [dispatch, tryResumeRound, tryResume]) expect(launch).not.toHaveBeenCalled();
  });

  const fallbackLabels = ['review:human', 'red-team:pending'];
  const fallbackCases = ['absent', 'empty'].flatMap(open => ['different', 'missing'].flatMap(head => [
    { open, head, labels: ['review:changes', ...fallbackLabels] },
    { open, head, labels: fallbackLabels },
  ]));
  it.each(fallbackCases)('FR13 $open open items and $head ruling head stay held with $labels', ({ open, head, labels }) => {
    const planned = repair({ labels, rulingNotAddressed: { ...ruling(), head: NEXT } });
    if (open === 'absent') delete planned.openOperatorSendBacks;
    else planned.openOperatorSendBacks = [];
    if (head === 'missing') delete planned.rulingNotAddressed.head;
    assertHeld(planned, withLabels(['review:human', ...LABELS]));
  });
  it.each(['absent', 'empty'])('FR13d dispatch refuses stale operator evidence with %s open items before any launch', open => {
    const labels = ['review:changes', ...fallbackLabels];
    const planned = row({ labels, rulingNotAddressed: { ...ruling(), head: NEXT } });
    if (open === 'absent') delete planned.openOperatorSendBacks;
    else planned.openOperatorSendBacks = [];
    const dispatch = vi.fn(), tryResumeRound = vi.fn(), tryResume = vi.fn();
    const result = run({ dispatch, tryResumeRound, tryResume,
      readPushHold: context => readLivePushHold(context, readOptions(withLabels(labels))),
    }, planned);
    expect(result.dispatched).toEqual([]);
    expect(result.refusals).toEqual([expect.objectContaining({ kind: 'push-hold', why: expect.stringContaining('red-team:pending') })]);
    for (const launch of [dispatch, tryResumeRound, tryResume]) expect(launch).not.toHaveBeenCalled();
  });
  it('FR14a valid-head operator ruling retains its E7 fallback', () => {
    expect(read(repair({ labels: fallbackLabels, openOperatorSendBacks: [] }), withLabels(fallbackLabels))).toBeNull();
  });
  it('FR14b ladder ruling retains its E7 fallback regardless of ruling head', () => {
    const planned = repair({ labels: fallbackLabels,
      rulingNotAddressed: { head: NEXT, rung: { id: 'stronger-model' }, matches: [{ finding: { key: 'F1' } }] },
    });
    delete planned.openOperatorSendBacks;
    expect(read(planned, withLabels(fallbackLabels))).toBeNull();
  });
  it.each([
    ['source', { source: 'operator-send-back' }],
    ['rung', { rung: { id: 'operator-send-back' } }],
    ['match', { matches: [{ source: 'operator-send-back', finding: { key: 'F1' } }] }],
  ])('FR15 a lone %s operator marker prevents stale-head E7 fallback', (_name, marker) => {
    const planned = repair({ labels: fallbackLabels,
      rulingNotAddressed: { head: NEXT, rung: { id: 'stronger-model' }, matches: [{ finding: { key: 'F1' } }], ...marker },
    });
    delete planned.openOperatorSendBacks;
    assertHeld(planned, withLabels(fallbackLabels));
  });

  it('FR9 round-2 inner re-read observes hold:fix, releases its claim and refuses any spawn or cold fallback', () => {
    const cwd = join(root, 'previous-fixer');
    mkdirSync(cwd);
    const sessionId = '33333333-3333-4333-8333-333333333333';
    let claimed = false;
    const acquireClaim = vi.fn(() => { expect(claimed).toBe(false); claimed = true; return { ok: true }; });
    const releaseClaim = vi.fn(() => { expect(claimed).toBe(true); claimed = false; return { released: true }; });
    const spawnAgent = vi.fn(), dispatch = vi.fn(), listAgentsAll = vi.fn(() => []);
    const hold = { code: 'hold-label', reason: 'hold:fix' };
    const readPushHold = vi.fn(context => {
      const inner = readPushHold.mock.calls.length === 4;
      expect(claimed).toBe(inner);
      expect(context.repair).toMatchObject(repair());
      // Clear pre-reads keep this a guard on both base and build; only the claimed inner read adds the holds.
      return readLivePushHold(context, readOptions(withLabels(inner ? ['hold:fix', ...LABELS] : ['review:changes'])));
    });
    const resume = vi.fn((planned, options) => tryResumeRoundFix(planned, {
      ...options, scratchRoot: root, realpath: p => p, wrapFix: false,
      fixSettings: { resumeAcrossRounds: 'on', strongerModelFromRound: 3 },
      loadLadder: () => [], readCompletion: () => null, readHistoryInputs: () => null,
      isolateSession: () => ({ hooks: { ok: true }, write: { ok: true } }), postNotice: () => {}, listAgentsAll,
      readInputs: () => ({ prior: { sessionId, name: `fix-${PR}`, state: 'done', cwd },
        job: { template: 'bg', respawnFlags: ['--model', 'sonnet'] }, transcript: true,
        lane: { lane: 4, path: join(root, 'lane-4'), held: 'free', head: H, sessionHead: H }, base: { rebased: false } }),
      resumeOptions: { claimOwner: 'fixture-owner', claimRoot: join(root, 'claims'), acquireClaim, releaseClaim,
        spawnAgent, ensureSessionCwd: p => p, stop: vi.fn(), wait: vi.fn() },
    }));
    const result = run({ dispatch, readPushHold, tryResumeRound: resume }, row({ attempts: 1 }));
    expect(resume).toHaveBeenCalledTimes(1);
    expect(resume.mock.results[0].value.decision).toEqual(expect.objectContaining({ resume: true }));
    expect(readPushHold.mock.results.map(r => r.value)).toEqual([null, null, null, hold]);
    expect(resume.mock.results[0].value).toMatchObject({ resumed: false, refused: true, outcome: 'push-hold', hold });
    expect(acquireClaim).toHaveBeenCalledTimes(1);
    expect(releaseClaim).toHaveBeenCalledTimes(1);
    expect(releaseClaim).toHaveBeenCalledWith({ repo: 'we', pr: PR, kind: 'fix', owner: 'fixture-owner', lockRoot: join(root, 'claims') });
    expect(claimed).toBe(false);
    expect(result.dispatched).toEqual([]);
    expect(result.refusals).toEqual([expect.objectContaining({ kind: 'push-hold' })]);
    for (const launch of [spawnAgent, dispatch, listAgentsAll]) expect(launch).not.toHaveBeenCalled();
  });
});
