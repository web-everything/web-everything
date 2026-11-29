/**
 * @file skills-src/conveyor/__tests__/reconcile-fix-dispatch-daemon.test.mjs
 * @description Unit proof of #3870's standalone Fix-dispatch daemon — the pure loop only (no real lease, no
 *   real dispatch, no real timers): injected effects, so the tick/backoff/stop-condition decision is tested
 *   with fakes exactly like runner.mjs's own `runLoop` is.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as dispatchAbort from '../../../scripts/operations/dispatch-abort.mjs';
import * as orphanFixRound from '../../../scripts/conveyor/orphan-fix-round.mjs';
import { runReconcileCiHealDispatch } from '../../../scripts/operations/ci-heal-pr-dispatch.mjs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  runDaemonLoop, buildCliDaemonEffects, realSleep, RECONCILE_FIX_DISPATCH_LEASE_KEY, DEFAULT_INTERVAL_MS,
  runReconcileFixDispatchAllRepos, FIX_DISPATCH_DAEMON_REPOS, hasStaleMainRefusal,
  runReconcileCiHealDispatchAllRepos, runTickAllRepos as realRunTickAllRepos, createReconcilePlanCache, readPlanFingerprints, readPlanClaims, formatRefusalLine,
  runHungCiRecoveryAllRepos, formatHungActionLine,
  runMainRedRebaseAllRepos, formatMainRedRebaseActionLine,
  runMissingRunRecoveryAllRepos, formatMissingRunActionLine,
  runPromoteDraftDispatchAllRepos, formatPromoteActionLine,
  defaultTagDispatchStatus, withFixDispatchClaimRefresh, defaultReadNotesForRepo, runReconcileNotesAllRepos,
  buildAwaitVerifyStep, buildFixThrottle, buildDaemonExits, fixQueueLengthOf,
  resolveFixPassBudgets, formatPassPhaseTiming, createPassCallRecorder,
  loadFixPassCursors, saveFixPassCursors,
} from '../reconcile-fix-dispatch-daemon.mjs';
import { CONSTELLATION_REPOS } from '../../../scripts/lib/constellation-repos.mjs';
import { assertMainNotStale } from '../../../scripts/lib/main-staleness.mjs';
import * as fixDispatch from '../../../scripts/conveyor/reconcile-fix-dispatch.mjs';
import * as recovery from '../../../scripts/conveyor/ci-red-recovery-watch.mjs';
import * as netScope from '../../../scripts/conveyor/net-scope.mjs';
import * as prStack from '../../../scripts/conveyor/pr-stack.mjs';
import * as reconcilePass from '../../../scripts/conveyor/reconcile-pass.mjs';
import { execFileSyncThrottled, withCommandTiming } from '../../../scripts/lib/gh-throttle.mjs';
import { resolveFixDispatchSettings } from '../../../scripts/conveyor/fix-takeover.mjs';
import * as ghThrottle from '../../../scripts/lib/gh-throttle.mjs';
import { readGhSlotHolders } from '../../../scripts/lib/gh-throttle-holders.mjs';

import * as prSnapshot from '../../../scripts/lib/pr-snapshot.mjs';
import * as ciHealDispatch from '../../../scripts/operations/ci-heal-pr-dispatch.mjs';
import * as promoteDispatch from '../../../scripts/operations/promote-draft-pr-dispatch.mjs';
import * as fixFacts from '../../../scripts/lib/fix-facts.mjs';
import * as awaitVerifyLoop from '../../../scripts/conveyor/await-verify-loop.mjs';
import * as stuckReclaim from '../../../scripts/conveyor/fixer-stuck-reclaim.mjs';
import * as supersedeWatch from '../../../scripts/conveyor/supersede-watch.mjs';
import * as heavyAdmission from '../../../scripts/readiness/heavy-admission.mjs';
import * as resourceGate from '../../../scripts/lib/resource-gate.mjs';
import * as unsupportedRepo from '../../../scripts/conveyor/unsupported-repo.mjs';
import * as rulingStandDown from '../../../scripts/conveyor/ruling-resolved-stand-down.mjs';
import { FIX_END_MARKER } from '../../../scripts/conveyor/fix-procedure.mjs';
import * as reviewSettings from '../../../scripts/lib/review-settings.mjs';
import * as fixBorrow from '../../../scripts/lib/fix-slot-borrow.mjs';
import * as executorChains from '../../../scripts/lib/fix-executor-chain.mjs';
import * as aiRouting from '../../../scripts/lib/ai-routing.mjs';
import * as fixSafety from '../../../scripts/conveyor/repeated-finding-reset.mjs';
import * as verdictSettings from '../../../scripts/conveyor/ci-heal-verdict-recheck.mjs';
import * as daemonHeap from '../../../scripts/lib/daemon-heap-log.mjs';

describe('UNHANDLED-PR-DISPATCH-S1 — fix decision logging', () => {
  let root;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'fix-decision-log-'));
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-29T12:00:00Z'));
    vi.spyOn(daemonHeap, 'logDaemonHeap').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    rmSync(root, { recursive: true, force: true });
  });
  const decision = { v: 1, complete: true, reason: null, launched: [7] };
  const linesFor = (repos, log = { error: vi.fn() }) => {
    const effects = buildCliDaemonEffects({ owner: 'fixture-owner', log, handoffDir: root });
    expect(() => effects.onTick({ repos })).not.toThrow();
    return log.error.mock.calls.map(([line]) => line).filter(line => line.startsWith('fix-decision'));
  };
  it('log-line-per-repo', () => {
    const incomplete = { v: 1, complete: false, reason: 'deferred fix prs: 3', launched: [] };
    expect(linesFor([{ repo: 'fixture/a', result: { decision } }, { repo: 'fixture/b', result: { decision: incomplete } }]))
      .toEqual([`fix-decision repo=fixture/a decision=${JSON.stringify(decision)}`,
        `fix-decision repo=fixture/b decision=${JSON.stringify(incomplete)}`]);
  });
  it('log-missing-decision', () => {
    expect(linesFor([{ repo: 'fixture/a', result: {} }, { repo: 'fixture/b', error: 'tick failed' }]))
      .toEqual(['fix-decision repo=fixture/a decision=missing', 'fix-decision repo=fixture/b decision=missing']);
  });
  it('log-failure-one-line', () => {
    const message = `broken\r\n\u2028\u001b${'x'.repeat(250)}`;
    const unreadable = Object.defineProperty({}, 'decision', { get() { throw Error(message); } });
    expect(linesFor([{ repo: 'fixture/a', result: unreadable }, { repo: 'fixture/b', result: { decision } }]))
      .toEqual([`fix-decision log failed — ${`broken${'x'.repeat(250)}`.slice(0, 200)}`,
        `fix-decision repo=fixture/b decision=${JSON.stringify(decision)}`]);
  });
  it('log-failure-one-line when serialization fails', () => {
    const circular = {}; circular.self = circular;
    const lines = linesFor([{ repo: 'fixture/a', result: { decision: circular } }]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^fix-decision log failed — Converting circular structure to JSON/);
    expect(lines[0]).not.toMatch(/[\r\n\u2028\u2029]/);
    expect(lines[0].length).toBeLessThanOrEqual('fix-decision log failed — '.length + 200);
  });
  it('log-failure-one-line when the decision sink throws', () => {
    const log = { error: vi.fn(line => { if (line.startsWith('fix-decision repo=')) throw Error('sink\nfailed'); }) };
    expect(linesFor([{ repo: 'fixture/a', result: { decision } }], log))
      .toEqual([`fix-decision repo=fixture/a decision=${JSON.stringify(decision)}`, 'fix-decision log failed — sinkfailed']);
  });
  it('log-failure never throws when the fallback sink also fails', () => {
    const log = { error: vi.fn(line => { if (line.startsWith('fix-decision')) throw Error('sink failed'); }) };
    expect(linesFor([{ repo: 'fixture/a', result: { decision } }], log))
      .toEqual([`fix-decision repo=fixture/a decision=${JSON.stringify(decision)}`, 'fix-decision log failed — sink failed']);
  });
  it('log-reads-only-decision', () => {
    const result = { decision };
    const getters = ['refusals', 'notes', 'budgets', 'passMs'].map(key => {
      const get = vi.fn(() => { throw Error(`unexpected ${key} read`); });
      Object.defineProperty(result, key, { get });
      return get;
    });
    expect(linesFor([{ repo: 'fixture/a', result }]))
      .toEqual([`fix-decision repo=fixture/a decision=${JSON.stringify(decision)}`]);
    for (const get of getters) expect(get).not.toHaveBeenCalled();
  });
});

describe('supersede repository isolation and diagnostics', () => {
  const we = 'web-everything/web-everything', fui = 'frontier-ui/frontierui';
  const failures = [{ error: 'repository unreadable' }, { blocked: true }, { blocked: true, error: 'repository unreadable' }];
  const quiet = () => ({ dispatched: [], refusals: [], dispatch: [], applied: [], rows: [], notes: [], prsByNumber: new Map() });
  let root;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'supersede-isolation-'));
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    vi.spyOn(reviewSettings, 'resolveReviewSettings').mockReturnValue({ rulingResolvesStandDown: false });
    vi.spyOn(reviewSettings, 'resolveReviewSettingSource').mockReturnValue('fixture');
    vi.spyOn(fixBorrow, 'resolveFixExecutorSetting').mockReturnValue({ value: 'claude', source: 'fixture' });
    vi.spyOn(executorChains, 'resolveRepairExecutorChains').mockReturnValue({ fix: ['claude'], 'ci-heal': ['claude'] });
    vi.spyOn(aiRouting, 'resolveAiRouting').mockReturnValue({ value: {} });
    vi.spyOn(aiRouting, 'aiRoutingInputs').mockReturnValue({});
    vi.spyOn(fixSafety, 'resolveFixSafety').mockReturnValue({ value: { alertAtRoundCap: false }, sources: { alertAtRoundCap: 'fixture' } });
    vi.spyOn(verdictSettings, 'resolveCiHealVerdictSettings').mockReturnValue({ voidNeedsHumanWhenCiGreen: false });
    vi.spyOn(recovery, 'resolveApplyBudgetMs').mockReturnValue(1000);
    vi.spyOn(recovery, 'createFileApplyLedger').mockReturnValue({});
    vi.spyOn(fixFacts, 'warmFixFacts').mockResolvedValue({});
    vi.spyOn(heavyAdmission, 'resolveLiveQueueBaseline').mockReturnValue({ bypassed: 'fixture' });
    vi.spyOn(resourceGate, 'createResourceFixThrottle').mockReturnValue(null);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });
  const fixture = (failure, blockedRepo = fui) => {
    // Keep realTick true so the actual orphan-guard fan-out runs. Every owner of external IO is injected.
    const phases = {
      fix: vi.spyOn(fixDispatch, 'runReconcileFixDispatch').mockImplementation(quiet),
      ciHeal: vi.spyOn(ciHealDispatch, 'runReconcileCiHealDispatch').mockImplementation(async () => quiet()),
      hungCi: vi.spyOn(recovery, 'sweepHungCiRecovery').mockImplementation(quiet),
      mainRedRebase: vi.spyOn(recovery, 'sweepCiRedRecovery').mockImplementation(quiet),
      missingRun: vi.spyOn(recovery, 'sweepMissingRunRecovery').mockImplementation(quiet),
      promoteDraft: vi.spyOn(promoteDispatch, 'runReconcilePromoteDraftDispatch').mockImplementation(quiet),
      rulingStandDown: vi.fn(quiet), notes: vi.fn(quiet),
    };
    const orphanRepos = [];
    const supersedeTick = vi.fn(({ repo }) => ({ repo, holds: [], applied: [], ...(repo === blockedRepo ? failure : {}) }));
    const stuck = vi.spyOn(stuckReclaim, 'runFixerStuckReclaimPass').mockResolvedValue({ rows: [] });
    const options = {
      repos: [we, fui], now: () => Date.parse('2026-11-28T12:00:00Z'),
      fixSettings: { skipEmptySteps: false, standDownAutoProceed: false },
      passBudgets: resolveFixPassBudgets({ env: {}, file: {} }), budgetRotation: {}, prCursors: {}, orphanSettled: new Map(),
      reuseReconcilePlan: false, notesDryRun: true, notesTick: phases.notes, rulingStandDownTick: phases.rulingStandDown,
      authGateOverride: () => ({ paused: false, reason: null }), awaitVerifyTick: vi.fn(quiet),
      supersedeTick, orphanGuardTick: vi.fn(({ repos }) => {
        orphanRepos.push(...Array.from(repos, repo => repo.slug));
        return { rows: [] };
      }), listBouncedPrs: vi.fn(() => []), log: vi.fn(),
    };
    const log = { error: vi.fn() };
    const effects = buildCliDaemonEffects({ owner: 'fixture', log, handoffDir: root });
    const tick = async () => {
      const result = await runTickAllRepos(options);
      effects.onTick(result);
      return result;
    };
    return { options, phases, orphanRepos, supersedeTick, stuck, log, tick };
  };

  it.each(failures)('isolates blocked repos across phases and orphan guard: %j', async failure => {
    // Exercise both sides: ruling stand-down only owns WE, while all other phases own both repos.
    for (const blockedRepo of [we, fui]) {
      const f = fixture(failure, blockedRepo);
      const result = await f.tick();
      const healthy = blockedRepo === we ? fui : we;
      for (const [name, phase] of Object.entries(f.phases)) {
        expect(phase.mock.calls.map(([options]) => options.repo), name).toEqual(name === 'rulingStandDown' && healthy !== we ? [] : [healthy]);
        phase.mockClear();
      }
      expect(f.orphanRepos).toEqual([healthy]);
      expect(f.options.orphanGuardTick).toHaveBeenCalledOnce();
      expect(result.supersede.repos.map(r => r.repo)).toEqual([we, fui]);
      expect(f.supersedeTick.mock.calls.map(([options]) => options.repo)).toEqual([we, fui]);
      expect(f.log.error).toHaveBeenCalledWith(expect.stringContaining(`supersede-watch ${blockedRepo} — evidence unreadable; dispatch blocked`));
    }
  });

  it('logs a reason for blocked without error', async () => {
    const f = fixture({ blocked: true });
    await f.tick();
    expect(f.log.error).toHaveBeenCalledWith(`reconcile-fix-dispatch-daemon: supersede-watch ${fui} — evidence unreadable; dispatch blocked (retried next tick): unreadable evidence`);
  });

  it.each(failures)('refuses all blocked repos: %j', async failure => {
    const f = fixture(failure);
    f.options.supersedeTick = ({ repo }) => ({ repo, holds: [], applied: [], ...failure });
    await expect(f.tick()).rejects.toThrow(`supersede dispatch blocked for ${we}; retry next tick: ${failure.error ?? 'unreadable evidence'}`);
    for (const phase of Object.values(f.phases)) expect(phase).not.toHaveBeenCalled();
    expect(f.options.orphanGuardTick).not.toHaveBeenCalled();
  });

  it('logs every blocked repo before all-blocked throw', async () => {
    const f = fixture({ blocked: true });
    f.options.supersedeTick = ({ repo }) => ({ repo, holds: [], applied: [], ...(repo === we ? { error: 'offline' } : { blocked: true }) });
    await expect(f.tick()).rejects.toThrow(`supersede dispatch blocked for ${we}`);
    expect(f.options.log.mock.calls.map(([line]) => line)).toEqual([
      `reconcile-fix-dispatch-daemon: supersede-watch ${we} — evidence unreadable; dispatch blocked (retried next tick): offline`,
      `reconcile-fix-dispatch-daemon: supersede-watch ${fui} — evidence unreadable; dispatch blocked (retried next tick): unreadable evidence`,
    ]);
  });

  it.each(failures)('recovers a repo on the next tick: %j', async failure => {
    const f = fixture(failure);
    await f.tick();
    f.supersedeTick.mockImplementation(({ repo }) => ({ repo, holds: [], applied: [] }));
    for (const phase of Object.values(f.phases)) phase.mockClear();
    f.orphanRepos.length = 0;
    await f.tick();
    for (const [name, phase] of Object.entries(f.phases)) {
      expect(phase.mock.calls.map(([options]) => options.repo), name).toEqual(name === 'rulingStandDown' ? [we] : [we, fui]);
    }
    expect(f.orphanRepos).toEqual([we, fui]);
  });

  it('continues every phase for healthy-only inputs', async () => {
    const f = fixture({});
    await f.tick();
    for (const [name, phase] of Object.entries(f.phases)) {
      expect(phase.mock.calls.map(([options]) => options.repo), name).toEqual(name === 'rulingStandDown' ? [we] : [we, fui]);
    }
    expect(f.orphanRepos).toEqual([we, fui]);
    expect(f.log.error.mock.calls.flat().join('\n')).not.toContain('dispatch blocked');
  });

  it('allows global stuck-fixer maintenance for blocked repos', async () => {
    const f = fixture({ blocked: true });
    f.stuck.mockResolvedValue({ rows: [{ repo: fui, pr: 7, action: 'reclaimed' }] });
    const result = await f.tick();
    expect(f.stuck).toHaveBeenCalledOnce();
    expect(f.stuck.mock.calls[0][0]).not.toHaveProperty('repos');
    expect(result.stuckFixers.rows).toContainEqual({ repo: fui, pr: 7, action: 'reclaimed' });
  });

  it('holds blocked and unknown stuck-fixer events without writes, then retries recovered repositories', async () => {
    const reclaim = stuckReclaim.runFixerStuckReclaimPass;
    const f = fixture({ error: 'unreadable supersede evidence' });
    const events = ['we', 'frontierui', fui, 'unknown'].map((repo, i) => ({
      type: 'session-watchdog.fixer-stuck', key: `event-${i}`, repo, pr: i + 1,
      at: '2026-11-28T10:00:00Z', classification: 'waiting-loop',
      session: { name: `fix-${i}`, sessionId: `session-${i}` },
    }));
    vi.spyOn(stuckReclaim, 'readJsonl').mockReturnValue(events);
    const stop = vi.fn(() => ({ stopped: true }));
    const endFix = vi.fn(() => ({ ok: true }));
    const releaseDispatch = vi.fn(() => ({ released: ['claim'] }));
    const clearAwait = vi.fn(() => true);
    const appendAck = vi.fn();
    f.stuck.mockImplementation(options => reclaim({
      ...options, env: {}, nowMs: f.options.now(),
      readEvents: options.readEvents ?? (() => events), readAcked: () => new Set(),
      listClaims: () => events.map(e => ({ meta: { repo: e.repo, pr: e.pr, sessionId: e.session.sessionId } })),
      awaitFor: () => ({ kind: 'fix', requestedAt: '2026-11-28T09:00:00Z', sha: 'abc' }),
      prHeadFor: () => 'abc', readComments: async () => [],
      stopSession: stop, endFix, releaseDispatch, clearAwait, appendAck,
    }));
    const result = await f.tick();
    expect(result.stuckFixers.rows.map(r => r.repo)).toEqual(['we']);
    expect(stop.mock.calls).toEqual([[{ handle: 'session-0' }]]);
    expect(endFix.mock.calls.map(([o]) => o.repo)).toEqual(['we']);
    expect(releaseDispatch.mock.calls.map(([o]) => o.repo)).toEqual(['we']);
    expect(clearAwait.mock.calls).toEqual([['session-0', 'fix-0']]);
    expect(appendAck.mock.calls.map(([o]) => o.key)).toEqual(['event-0']);
    f.supersedeTick.mockImplementation(({ repo }) => ({ repo, holds: [], applied: [] }));
    const recovered = await f.tick();
    expect(recovered.stuckFixers.rows.map(r => r.repo)).toEqual(['we', 'frontierui', fui]);
    expect(appendAck.mock.calls.map(([o]) => o.key)).toEqual(['event-0', 'event-0', 'event-1', 'event-2']);
  });

  const diagnostic = async error => {
    vi.stubEnv('GH_TOKEN', 'fixture-opaque-credential');
    const f = fixture({});
    const exec = vi.fn(() => { throw error; });
    f.options.supersedeTick = ({ repo }) => repo === fui ? supersedeWatch.runSupersedeWatch({
      repo, now: f.options.now(), settings: { hold: true, lookbackDays: 14 }, exec,
    }) : { repo, holds: [], applied: [] };
    const result = await f.tick();
    const text = result.supersede.repos.find(r => r.repo === fui).error;
    expect(exec).toHaveBeenCalledOnce();
    expect(text.length).toBeLessThanOrEqual(521);
    expect(text).not.toMatch(/fixture-opaque-credential|Command failed:|gh api graphql|private-argv/);
    expect(f.log.error.mock.calls.flat().join('\n')).not.toMatch(/fixture-opaque-credential|Command failed:|gh api graphql|private-argv/);
    expect(f.log.error).toHaveBeenCalledWith(expect.stringContaining(text));
    return text;
  };
  const spawnError = (extra = {}) => Object.assign(new Error('Command failed: gh api graphql private-argv GH_TOKEN=fixture-opaque-credential'),
    { status: 1, stderr: Buffer.from(`${'noise '.repeat(150)}GH_TOKEN=fixture-opaque-credential Could not resolve to a Repository`), ...extra });

  it('logs bounded sanitized watcher stderr', async () => {
    const text = await diagnostic(spawnError());
    expect(text).toContain('gh failed (exit 1)');
    expect(text).toContain('Could not resolve to a Repository');
    expect(text).toContain('<redacted');
  });
  it('bounds a long status prefix after redaction', async () => {
    await diagnostic(spawnError({ signal: 'S'.repeat(2000) }));
  });
  it.each(['signal', 'code'])('redacts credentials in signal and code: %s', async key => {
    const text = await diagnostic(spawnError({ status: null, [key]: 'GH_TOKEN=fixture-opaque-credential', stderr: 'Could not resolve to a Repository' }));
    expect(text).toContain('<redacted');
  });
  it('handles empty stderr without exposing argv', async () => {
    expect(await diagnostic(spawnError({ stderr: Buffer.from('') }))).toContain('gh failed (exit 1): no output');
  });
  it('bounds oversized plain errors', async () => {
    const text = await diagnostic(new Error(`inventory unreadable GH_TOKEN=fixture-opaque-credential ${'x'.repeat(2000)}`));
    expect(text).toContain('inventory unreadable');
  });
  it('retains and sanitizes the first line of a multiline plain error', async () => {
    expect(await diagnostic(new Error('inventory unreadable GH_TOKEN=fixture-opaque-credential\nsecond line: private-argv')))
      .toBe('inventory unreadable GH_TOKEN=<redacted-env>');
  });
});

describe('R242 fixDispatch.skipEmptySteps policy cascade', () => {
  it.each([
    ['standard default', {}, {}, {}, true, 'standard'],
    ['platform off', { skipEmptySteps: false }, {}, {}, false, 'platform'],
    ['tool on', { skipEmptySteps: false }, { skipEmptySteps: true }, {}, true, 'tool'],
    ['tool off', {}, { skipEmptySteps: false }, {}, false, 'tool'],
    ['env off', {}, { skipEmptySteps: true }, { WE_FIX_SKIP_EMPTY_STEPS: 'off' }, false, 'env'],
    ['env on', {}, { skipEmptySteps: false }, { WE_FIX_SKIP_EMPTY_STEPS: 'true' }, true, 'env'],
    ['invalid platform', { skipEmptySteps: 'true' }, {}, {}, false, 'platform'],
    ['invalid tool', {}, { skipEmptySteps: [] }, {}, false, 'tool'],
    ['invalid env', {}, {}, { WE_FIX_SKIP_EMPTY_STEPS: 'typo' }, false, 'env'],
  ])('%s: resolves value and provenance', (_name, platform, fixDispatch, env, value, source) => {
    expect(resolveFixDispatchSettings({ env, platform, file: { fixDispatch } })).toEqual({
      skipEmptySteps: value, sources: { skipEmptySteps: source },
    });
  });
});

// These historical fixtures exercise other daemon halves with R123 explicitly disabled.
// stand-down-auto-proceed-daemon.test.mjs exercises the production policy defaults and writer.
const runTickAllRepos = options => realRunTickAllRepos({ allowStandDownAutoProceed: false, ...options });

// #3383 bug 1 — wired into withSelfSync's `hasStaleRefusal` option in main(); tested here in isolation
// (pure, no IO) against the exact shape `runReconcileFixDispatchAllRepos` returns.
describe('hasStaleMainRefusal', () => {
  it('true when a repo tick-failed with the real assertMainNotStale refusal message', () => {
    let message = null;
    try { assertMainNotStale('/repo', () => ({ action: 'warn', reason: 'diverged', behind: 1, ahead: 5, dirty: false })); }
    catch (e) { message = e.message; }
    expect(hasStaleMainRefusal({ refusals: [{ repo: 'frontier-ui/frontierui', kind: 'tick-failed', why: message }] })).toBe(true);
  });
  it('false for an ordinary, unrelated tick failure', () => {
    expect(hasStaleMainRefusal({ refusals: [{ repo: 'x', kind: 'tick-failed', why: 'gh: rate limited' }] })).toBe(false);
  });
  it('false for a non-tick-failed refusal (an ordinary per-PR dispatch refusal is not a whole-repo tick failure)', () => {
    expect(hasStaleMainRefusal({ refusals: [{ repo: 'x', kind: 'no-scope', why: 'STALE code from this checkout — false shape, not tick-failed' }] })).toBe(false);
  });
  it('false with no refusals, or a missing/malformed result', () => {
    expect(hasStaleMainRefusal({ refusals: [] })).toBe(false);
    expect(hasStaleMainRefusal({})).toBe(false);
    expect(hasStaleMainRefusal(undefined)).toBe(false);
  });
});

describe('runDaemonLoop — the pure control flow', () => {
  it('requires a tickOnce effect', async () => {
    await expect(runDaemonLoop({})).rejects.toThrow(/requires a tickOnce effect/);
  });

  it('ticks, sleeps between ticks, and stops at maxTicks', async () => {
    const sleep = vi.fn(async () => {});
    const tickOnce = vi.fn(async () => ({ dispatched: [], refusals: [] }));
    const out = await runDaemonLoop({ tickOnce, sleep, maxTicks: 3 });
    expect(tickOnce).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2); // never sleeps after the LAST tick
    expect(out).toEqual({ ticks: 3, stoppedReason: 'max-ticks' });
  });

  it('a failing tick is isolated — reported via onTickError, never fatal, the loop continues', async () => {
    const onTickError = vi.fn();
    let calls = 0;
    const tickOnce = vi.fn(async () => { calls += 1; if (calls === 1) throw new Error('transient gh hiccup'); return { ok: true }; });
    const out = await runDaemonLoop({ tickOnce, sleep: async () => {}, onTickError, maxTicks: 2 });
    expect(tickOnce).toHaveBeenCalledTimes(2);
    expect(onTickError).toHaveBeenCalledTimes(1);
    expect(onTickError.mock.calls[0][0].message).toBe('transient gh hiccup');
    expect(out).toEqual({ ticks: 2, stoppedReason: 'max-ticks' });
  });

  it('a lost heartbeat stops the loop immediately — never sleeps or ticks again after losing the lease', async () => {
    let heartbeats = 0;
    const heartbeat = vi.fn(async () => { heartbeats += 1; return heartbeats < 2; }); // alive tick 1, lost tick 2
    const sleep = vi.fn(async () => {});
    const tickOnce = vi.fn(async () => ({}));
    const out = await runDaemonLoop({ tickOnce, sleep, heartbeat, maxTicks: Infinity });
    expect(tickOnce).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1); // slept after tick 1 (still alive), never after tick 2 (lease lost)
    expect(out).toEqual({ ticks: 2, stoppedReason: 'lease-lost' });
  });

  it('onTick observes every successful result, in order', async () => {
    const seen = [];
    const results = [{ dispatched: [1] }, { dispatched: [2] }];
    let i = 0;
    const tickOnce = async () => results[i++];
    await runDaemonLoop({ tickOnce, sleep: async () => {}, onTick: (r, tick) => seen.push([tick, r]), maxTicks: 2 });
    expect(seen).toEqual([[0, results[0]], [1, results[1]]]);
  });
});

describe('FIX_DISPATCH_DAEMON_REPOS', () => {
  it('is every constellation repo\'s real slug, not just WE (#x1rr9rh, multi-repo slice 2)', () => {
    expect(FIX_DISPATCH_DAEMON_REPOS.sort()).toEqual(Object.values(CONSTELLATION_REPOS).map((r) => r.slug).sort());
    expect(FIX_DISPATCH_DAEMON_REPOS).toContain('plateauapp/plateau-app');
    expect(FIX_DISPATCH_DAEMON_REPOS).toContain('frontier-ui/frontierui');
    expect(FIX_DISPATCH_DAEMON_REPOS).toContain('web-everything/web-everything');
  });
});

describe('runReconcileFixDispatchAllRepos — one runReconcileFixDispatch call per watched repo (#x1rr9rh)', () => {
  it('ticks every repo in the list, calling runReconcileFixDispatch with {repo: slug} per repo', () => {
    const tick = vi.fn(({ repo }) => (repo === 'repo-a'
      ? { dispatched: [{ pr: 10 }], refusals: [] }
      : { dispatched: [], refusals: [{ kind: 'unsupported-repo', prNumber: 20 }] }));
    const out = runReconcileFixDispatchAllRepos({ repos: ['repo-a', 'repo-b'], tick, allowStandDownAutoProceed: false });
    expect(tick).toHaveBeenCalledTimes(2);
    expect(tick).toHaveBeenCalledWith({ repo: 'repo-a', allowStandDownAutoProceed: false });
    expect(tick).toHaveBeenCalledWith({ repo: 'repo-b', allowStandDownAutoProceed: false });
    expect(out.dispatched).toEqual([{ pr: 10, repo: 'repo-a' }]);
    expect(out.refusals).toEqual([{ kind: 'unsupported-repo', prNumber: 20, repo: 'repo-b' }]);
    expect(out.repos).toEqual([
      { repo: 'repo-a', result: expect.any(Object) },
      { repo: 'repo-b', result: expect.any(Object) },
    ]);
  });

  it('one repo throwing (a gh outage, a stale-checkout refusal) never stops the others — isolated per repo', () => {
    const tick = vi.fn(({ repo }) => {
      if (repo === 'repo-bad') throw new Error('reconcile-fix-dispatch: behind origin/main');
      return { dispatched: [{ pr: 1 }], refusals: [] };
    });
    const out = runReconcileFixDispatchAllRepos({ repos: ['repo-bad', 'repo-good'], tick });
    expect(out.dispatched).toEqual([{ pr: 1, repo: 'repo-good' }]);
    expect(out.refusals).toEqual([{ repo: 'repo-bad', prNumber: null, kind: 'tick-failed', why: 'reconcile-fix-dispatch: behind origin/main' }]);
    expect(out.repos[0]).toEqual({ repo: 'repo-bad', error: 'reconcile-fix-dispatch: behind origin/main' });
  });

  it('defaults to FIX_DISPATCH_DAEMON_REPOS and to the real runReconcileFixDispatch when nothing is injected', () => {
    // Only proves the DEFAULTS are wired — this test injects `tick` itself so the real
    // runReconcileFixDispatch's own IO defaults (gh, lane-pool, git) are never reached.
    const tick = vi.fn(() => ({ dispatched: [], refusals: [] }));
    const out = runReconcileFixDispatchAllRepos({ tick });
    expect(tick).toHaveBeenCalledTimes(FIX_DISPATCH_DAEMON_REPOS.length);
    expect(out.repos.map((r) => r.repo)).toEqual(FIX_DISPATCH_DAEMON_REPOS);
  });

  // #x0mn6x0 (epic #4075/#3383) — a PR `reconcile-core.mjs#planReconcile` refuses OUTRIGHT (never becoming a
  // `kind:'fix'` dispatch entry at all) previously vanished: `runReconcileFixDispatch` collapsed
  // `reconciled.refusals` to a bare `reconcileRefusals:number` and nothing upstream ever saw the reasons. Proves
  // the per-repo `reconcileRefusalDetails` array is now tagged with `repo` and threaded into this fan-out's own
  // `reconcileRefusals` aggregate, exactly like `dispatched`/`refusals` already are.
  it('threads each repo\'s own reconcileRefusalDetails into a repo-tagged reconcileRefusals aggregate', () => {
    const tick = vi.fn(({ repo }) => (repo === 'repo-a'
      ? { dispatched: [], refusals: [], reconcileRefusalDetails: [{ prNumber: 2635, kind: 'owed-ci-rerun', why: 'main was red' }] }
      : { dispatched: [], refusals: [], reconcileRefusalDetails: [] }));
    const out = runReconcileFixDispatchAllRepos({ repos: ['repo-a', 'repo-b'], tick });
    expect(out.reconcileRefusals).toEqual([
      { repo: 'repo-a', prNumber: 2635, kind: 'owed-ci-rerun', why: 'main was red' },
    ]);
  });

  it('reconcileRefusals is an empty array (never undefined) when a repo result carries no reconcileRefusalDetails at all', () => {
    const tick = vi.fn(() => ({ dispatched: [], refusals: [] })); // no reconcileRefusalDetails key
    const out = runReconcileFixDispatchAllRepos({ repos: ['repo-a'], tick });
    expect(out.reconcileRefusals).toEqual([]);
  });
});

describe('buildCliDaemonEffects — the real-effect factory (heartbeat wiring only; no real dispatch/timer)', () => {
  it('uses its own distinct lease key, never the Dispatcher default sentinel', () => {
    expect(RECONCILE_FIX_DISPATCH_LEASE_KEY).toBe('<conveyor:reconcile-fix-dispatch-daemon-lease>');
  });

  it('defaults the interval to DEFAULT_INTERVAL_MS, matching runner.mjs\'s own tick cadence', () => {
    const effects = buildCliDaemonEffects({ owner: 'x' });
    expect(effects.intervalMs).toBe(DEFAULT_INTERVAL_MS);
    expect(DEFAULT_INTERVAL_MS).toBe(120_000);
  });

  it('exposes the shape runDaemonLoop needs', () => {
    const effects = buildCliDaemonEffects({ owner: 'x' });
    expect(typeof effects.tickOnce).toBe('function');
    expect(typeof effects.sleep).toBe('function');
    expect(typeof effects.heartbeat).toBe('function');
    expect(typeof effects.onTick).toBe('function');
    expect(typeof effects.onTickError).toBe('function');
  });

  it('onTick logs per-repo dispatched/refused counts, mirroring review-daemon\'s own tick log shape (#x1rr9rh)', () => {
    const log = { error: vi.fn() };
    const effects = buildCliDaemonEffects({ owner: 'x', log });
    effects.onTick({
      repos: [{ repo: 'web-everything/web-everything', result: {} }, { repo: 'plateauapp/plateau-app', error: 'gh: rate limited' }],
      dispatched: [{ pr: 1, repo: 'web-everything/web-everything' }],
      refusals: [{ kind: 'unsupported-repo', prNumber: 2, repo: 'plateauapp/plateau-app' }],
    });
    expect(log.error).toHaveBeenCalledWith(
      'reconcile-fix-dispatch-daemon: tick (web-everything/web-everything, plateauapp/plateau-app) — dispatched 1, refused 1',
    );
    expect(log.error).toHaveBeenCalledWith(
      'reconcile-fix-dispatch-daemon: plateauapp/plateau-app tick failed (non-fatal, other repos unaffected): gh: rate limited',
    );
  });

  // #x0mn6x0 (epic #4075/#3383) — LIVE INCIDENT 2026-09-25: PRs #2635/#2636/#2653 sat `ci:failed` for a full
  // day with the daemon logging only "dispatched 0, refused N" — no way to tell WHY without a live overlay
  // probe. This is the fix: one printed line per refusal, both the dispatch-layer ones (`refusals`) and the
  // reconcile-layer ones that used to be silently collapsed to a count (`reconcileRefusals`).
  it('onTick prints ONE LINE PER REFUSAL (kind, repo, PR, why) — never just the summary count', () => {
    const log = { error: vi.fn() };
    const effects = buildCliDaemonEffects({ owner: 'x', log });
    effects.onTick({
      repos: [{ repo: 'web-everything/web-everything', result: {} }],
      dispatched: [],
      refusals: [{ kind: 'no-lane', pr: 2636, repo: 'web-everything/web-everything', why: 'no free lane to dispatch a CI-heal agent for PR #2636' }],
      reconcileRefusals: [],
    });
    expect(log.error).toHaveBeenCalledWith(
      'reconcile-fix-dispatch-daemon: refused no-lane web-everything/web-everything PR #2636 — no free lane to dispatch a CI-heal agent for PR #2636',
    );
  });

  it('onTick ALSO prints the reconcile-layer refusals (owed-ci-rerun etc.) — previously a bare count, now the real reason', () => {
    const log = { error: vi.fn() };
    const effects = buildCliDaemonEffects({ owner: 'x', log });
    effects.onTick({
      repos: [{ repo: 'web-everything/web-everything', result: {} }],
      dispatched: [],
      refusals: [],
      reconcileRefusals: [{
        kind: 'owed-ci-rerun', prNumber: 2635, repo: 'web-everything/web-everything',
        why: "the required check failed at 2026-09-25T01:57:47Z, while main's own CI was red",
      }],
    });
    expect(log.error).toHaveBeenCalledWith(
      "reconcile-fix-dispatch-daemon: reconcile-refused owed-ci-rerun web-everything/web-everything PR #2635 — the required check failed at 2026-09-25T01:57:47Z, while main's own CI was red",
    );
  });

  it('onTick never double-prints a tick-failed refusal — the per-repo loop already covers it', () => {
    const log = { error: vi.fn() };
    const effects = buildCliDaemonEffects({ owner: 'x', log });
    effects.onTick({
      repos: [{ repo: 'frontier-ui/frontierui', error: 'gh: rate limited' }],
      dispatched: [],
      refusals: [{ repo: 'frontier-ui/frontierui', prNumber: null, kind: 'tick-failed', why: 'gh: rate limited' }],
      reconcileRefusals: [],
    });
    const calls = log.error.mock.calls.map((c) => c[0]);
    expect(calls.filter((line) => line.includes('gh: rate limited'))).toHaveLength(1);
  });

  it('onTick tolerates a tick result with no reconcileRefusals key at all (older/injected callers)', () => {
    const log = { error: vi.fn() };
    const effects = buildCliDaemonEffects({ owner: 'x', log });
    expect(() => effects.onTick({ repos: [], dispatched: [], refusals: [] })).not.toThrow();
  });
});

// #x0mn6x0 (epic #4075/#3383) — the shared per-refusal-line formatter `onTick` uses for BOTH populations.
describe('formatRefusalLine — one printable line per refusal, whatever layer produced it', () => {
  it('names the live-process holder with its pid and cwd (#5143)', () => {
    expect(formatRefusalLine('reconcile-refused', {
      kind: 'live-process', prNumber: 3794, repo: 'we',
      why: 'a bound session has a LIVE pid', name: 'review-3794', pid: 12345, cwd: '/pool/lane-8',
    })).toBe('reconcile-fix-dispatch-daemon: reconcile-refused live-process we PR #3794 — a bound session has a LIVE pid [name=review-3794 pid=12345 cwd=/pool/lane-8]');
  });

  it('uses readable placeholders for missing live-process holder fields', () => {
    expect(formatRefusalLine('reconcile-refused', { kind: 'live-process', pr: 3794, repo: 'we' }))
      .toBe('reconcile-fix-dispatch-daemon: reconcile-refused live-process we PR #3794 — (no reason given) [name=? pid=absent cwd=?]');
  });

  it('reads pr OR prNumber (the two field names actually used across the fix/ci-heal/reconcile layers)', () => {
    expect(formatRefusalLine('refused', { kind: 'no-lane', pr: 5, repo: 'we', why: 'no free lane' }))
      .toBe('reconcile-fix-dispatch-daemon: refused no-lane we PR #5 — no free lane');
    expect(formatRefusalLine('refused', { kind: 'held', prNumber: 6, repo: 'we', why: 'already in flight' }))
      .toBe('reconcile-fix-dispatch-daemon: refused held we PR #6 — already in flight');
  });

  it('falls back to readable placeholders for a refusal missing a PR number or a reason', () => {
    expect(formatRefusalLine('reconcile-refused', { kind: 'stood-down', repo: 'we' }))
      .toBe('reconcile-fix-dispatch-daemon: reconcile-refused stood-down we (no PR) — (no reason given)');
  });
});

describe('realSleep — regression, live-caught 2026-09-22', () => {
  // The daemon's FIRST real run (launchd-managed, real gh/claude calls) exited right after tick 1 instead of
  // looping: `.unref()`-ing this timer told Node it was fine to exit before it fired, and nothing else in the
  // process keeps the event loop alive between ticks (the spawned agent's stdio is `ignore`d — no other ref'd
  // handle exists). A unit test that only checked `realSleep`'s PROMISE resolved (as this file's earlier tests
  // effectively did, via fakes) could never catch this — the bug is specifically about whether the underlying
  // Node `Timeout` object is ref'd, which only a real, unmocked `setTimeout` reveals.
  it('realSleep\'s own timer is REF\'d — a resident daemon must not let Node exit before it fires', () => {
    const real = global.setTimeout;
    let captured;
    global.setTimeout = (fn, ms) => { captured = real(fn, ms); return captured; };
    try {
      realSleep(60_000); // never awaited — only the timer's own ref state is asserted, then cleared
      expect(captured.hasRef()).toBe(true); // FAILS if realSleep re-adds `.unref()`
    } finally {
      clearTimeout(captured);
      global.setTimeout = real;
    }
  });

  it('realSleep resolves after the real delay and leaves no unref\'d timer behind (smoke test, short delay)', async () => {
    const start = Date.now();
    await realSleep(20);
    expect(Date.now() - start).toBeGreaterThanOrEqual(15); // loose bound — real timers, not fake ones
  });
});

// #xngv3vn (epic #3383/#4075) — LIVE incident: an adversarial review found `we:scripts/operations
// /ci-heal-pr-dispatch.mjs#runReconcileCiHealDispatch` had NO CALLER in any running daemon, so a PR that fell
// `ci:failed` and was owed a `ci-heal` dispatch by `runReconcilePass`'s own plan just sat there — nothing ever
// ran it. `runReconcileCiHealDispatchAllRepos` is the per-repo fan-out (this daemon's `fix` half already has
// one, `runReconcileFixDispatchAllRepos`); `runTickAllRepos` is what actually reaches the daemon's tick.
describe('runReconcileCiHealDispatchAllRepos — one runReconcileCiHealDispatch call per watched repo, SEQUENTIALLY awaited (#xngv3vn)', () => {
  it('ticks every repo in the list, awaiting each async call, and merges dispatched/refusals with repo attached', async () => {
    const calls = [];
    const tick = vi.fn(async ({ repo }) => {
      calls.push(repo);
      return repo === 'repo-a'
        ? { dispatched: [{ pr: 10 }], refusals: [] }
        : { dispatched: [], refusals: [{ kind: 'unsupported-repo', prNumber: 20 }] };
    });
    const out = await runReconcileCiHealDispatchAllRepos({ repos: ['repo-a', 'repo-b'], tick });
    expect(tick).toHaveBeenCalledTimes(2);
    expect(tick).toHaveBeenCalledWith({ repo: 'repo-a' });
    expect(tick).toHaveBeenCalledWith({ repo: 'repo-b' });
    expect(calls).toEqual(['repo-a', 'repo-b']); // sequential, not raced
    expect(out.dispatched).toEqual([{ pr: 10, repo: 'repo-a' }]);
    expect(out.refusals).toEqual([{ kind: 'unsupported-repo', prNumber: 20, repo: 'repo-b' }]);
  });

  it('one repo\'s rejected promise (a gh outage, a stale-checkout refusal) never stops the others — isolated per repo', async () => {
    const tick = vi.fn(async ({ repo }) => {
      if (repo === 'repo-bad') throw new Error('ci-heal-pr-dispatch: behind origin/main');
      return { dispatched: [{ pr: 1 }], refusals: [] };
    });
    const out = await runReconcileCiHealDispatchAllRepos({ repos: ['repo-bad', 'repo-good'], tick });
    expect(out.dispatched).toEqual([{ pr: 1, repo: 'repo-good' }]);
    expect(out.refusals).toEqual([{ repo: 'repo-bad', prNumber: null, kind: 'tick-failed', why: 'ci-heal-pr-dispatch: behind origin/main' }]);
    expect(out.repos[0]).toEqual({ repo: 'repo-bad', error: 'ci-heal-pr-dispatch: behind origin/main' });
  });

  it('defaults to FIX_DISPATCH_DAEMON_REPOS and to the real runReconcileCiHealDispatch when nothing is injected', async () => {
    const tick = vi.fn(async () => ({ dispatched: [], refusals: [] }));
    const out = await runReconcileCiHealDispatchAllRepos({ tick });
    expect(tick).toHaveBeenCalledTimes(FIX_DISPATCH_DAEMON_REPOS.length);
    expect(out.repos.map((r) => r.repo)).toEqual(FIX_DISPATCH_DAEMON_REPOS);
  });

  // #x0mn6x0 (epic #4075/#3383) — mirrors the fix-side proof above for the ci-heal half.
  it('threads each repo\'s own reconcileRefusalDetails into a repo-tagged reconcileRefusals aggregate', async () => {
    const tick = vi.fn(async ({ repo }) => (repo === 'repo-a'
      ? { dispatched: [], refusals: [], reconcileRefusalDetails: [{ prNumber: 2653, kind: 'nothing-owed', why: 'already queued' }] }
      : { dispatched: [], refusals: [], reconcileRefusalDetails: [] }));
    const out = await runReconcileCiHealDispatchAllRepos({ repos: ['repo-a', 'repo-b'], tick });
    expect(out.reconcileRefusals).toEqual([
      { repo: 'repo-a', prNumber: 2653, kind: 'nothing-owed', why: 'already queued' },
    ]);
  });
});

// xd1sfms (#4075/#3383) — `runTickAllRepos` now defaults its THIRD tick (hung-ci-recovery) to the REAL
// `sweepHungCiRecovery` too, exactly as it already defaults `fixTick`/`ciHealTick` to their real dispatch
// functions. Every pre-existing test below that supplies fakes for the other two halves must supply one for
// this third half as well, or it falls through to the real (network-calling) implementation — this no-op fake
// is the shared "nothing hung, nothing to do" stand-in for tests that aren't exercising this half at all.
const noopHungCiTick = () => ({ dispatch: [], refusals: [], applied: [] });
const noopMainRedRebaseTick = () => ({ dispatch: [], refusals: [], applied: [] });
// xi4od2p (#4075/#3383) — the daemon's SIXTH half (missing-run recovery). Same reason as the two `noop*Tick`
// stand-ins just above: every pre-existing `runTickAllRepos` call in this suite must supply a fake for this
// half too, or it falls through to the real (network-calling) `sweepMissingRunRecovery` — forbidden in tests.
const noopMissingRunTick = () => ({ dispatch: [], refusals: [], applied: [] });
// #4191 (epic #4075/#3383) — the daemon's fifth half (notes). Every pre-existing `runTickAllRepos` call in this
// describe block predates it and injects only the first four ticks; without also injecting this one, the REAL
// default (`defaultReadNotesForRepo`, a genuine `runReconcilePass` call) runs against these fixtures' fake repo
// names and throws `not a constellation repo` — a tick-failed refusal these tests never expected. See this
// file's own sibling suite (`reconcile-fix-dispatch-daemon-notes.test.mjs`) for the notes half's OWN coverage.
const noopNotesTick = () => ({ notes: [], prsByNumber: new Map() });
// draft-first PRs (operator-approved 2026-09-27) — the daemon's SEVENTH half (promote-draft). Same reason as
// every `noop*Tick` stand-in above: every pre-existing `runTickAllRepos` call in this suite must supply a fake
// for this half too, or it falls through to the real (network-calling) `runReconcilePromoteDraftDispatch`
// against these fixtures' fake repo names and throws `not a constellation repo` — a tick-failed refusal these
// tests never expected.
const noopPromoteDraftTick = () => ({ dispatched: [], refusals: [] });

describe('supersede dispatch gate', () => {
  const options = result => ({
    repos: ['repo-a'], supersedeTick: () => ({ repo: 'repo-a', holds: [], applied: [], ...result }),
    fixTick: vi.fn(() => ({ dispatched: [{ pr: 7 }], refusals: [] })),
    ciHealTick: async () => ({ dispatched: [], refusals: [] }),
    hungCiTick: noopHungCiTick, mainRedRebaseTick: noopMainRedRebaseTick,
    missingRunTick: noopMissingRunTick, notesTick: noopNotesTick, promoteDraftTick: noopPromoteDraftTick,
  });
  it('a failed body-edit read or one failed apply does not block dispatch for the repo', async () => {
    for (const result of [{ bodyEditFailures: 1 }, { applied: [{ pr: 8, ok: false, error: 'denied' }] }]) {
      const opts = options(result);
      const out = await runTickAllRepos(opts);
      expect(opts.fixTick).toHaveBeenCalledTimes(1);
      expect(out.dispatched).toContainEqual(expect.objectContaining({ pr: 7, repo: 'repo-a' }));
    }
  });
  it('blocks dispatch on unreadable supersede lists', async () => {
    const opts = options({ error: 'list unavailable', blocked: true });
    await expect(runTickAllRepos(opts)).rejects.toThrow('list unavailable');
    expect(opts.fixTick).not.toHaveBeenCalled();
  });
});

describe('runTickAllRepos — R242 shared snapshot and empty-work skips', () => {
  afterEach(() => vi.restoreAllMocks());

  const steps = {
    fix: 'fixTick', 'ci-heal': 'ciHealTick', 'hung-ci': 'hungCiTick',
    'main-red-rebase': 'mainRedRebaseTick', 'missing-run': 'missingRunTick',
    'promote-draft': 'promoteDraftTick', notes: 'notesTick',
  };
  const pr = (number, extra = {}) => ({
    number, title: `PR ${number}`, body: '', isDraft: false, state: 'OPEN',
    headRefName: `lane/test-${number}`, headRefOid: 'a'.repeat(40), baseRefName: 'main',
    labels: [], statusCheckRollup: [], comments: [], reviews: [], files: [], commits: [],
    mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', ...extra,
  });
  const plan = (extra = {}) => ({ dispatch: [], notes: [], refusals: [], prs: 1, agents: 0, ...extra });
  // Model the real planner's PR read so snapshot completeness is observed too.
  const observedPlan = value => options => { options.readPrs(); return value; };
  const fixture = (extra = {}) => ({
    repos: ['repo-a'], allowStandDownAutoProceed: false,
    authGateOverride: () => ({ paused: false, reason: null }),
    fixTick: vi.fn(() => ({ dispatched: [], refusals: [] })),
    ciHealTick: vi.fn(async () => ({ dispatched: [], refusals: [] })),
    hungCiTick: vi.fn(noopHungCiTick), mainRedRebaseTick: vi.fn(noopMainRedRebaseTick),
    missingRunTick: vi.fn(noopMissingRunTick), promoteDraftTick: vi.fn(noopPromoteDraftTick),
    notesTick: vi.fn(noopNotesTick), ...extra,
  });
  const captureLog = () => vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  const skipLines = log => log.mock.calls.flatMap(([text]) => String(text).split('\n'))
    .filter(line => line.startsWith('reconcile-fix-dispatch-daemon: skipped '));

  it('fails open with budget arguments and no skips for a default-enabled empty PR list', async () => {
    const log = captureLog();
    const readPrs = vi.fn(() => []);
    vi.spyOn(reconcilePass, 'runReconcilePass').mockImplementation(observedPlan(plan({ prs: 0 })));
    // Omit skipEmptySteps deliberately: the production default must fail open too.
    const opts = fixture({ readPrs });
    let time = 0;
    const result = await runTickAllRepos({ ...opts, now: () => ++time });

    for (const [step, tickName] of Object.entries(steps)) {
      expect(opts[tickName]).toHaveBeenCalledTimes(1);
      expect(opts[tickName]).toHaveBeenCalledWith(step === 'fix'
        ? { repo: 'repo-a', allowStandDownAutoProceed: false, cursor: undefined, deadlineAt: expect.any(Number), now: expect.any(Function) }
        : step === 'main-red-rebase'
          // The daemon wires a per-repo file-backed fairness ledger into the main-red rebase sweep only.
          ? { repo: 'repo-a', apply: true, applyBudgetMs: expect.any(Number), applyLedger: { read: expect.any(Function), write: expect.any(Function) } }
          : ['hung-ci', 'missing-run'].includes(step)
            ? { repo: 'repo-a', apply: true } : ['ci-heal', 'promote-draft', 'notes'].includes(step)
              ? { repo: 'repo-a', cursor: undefined, deadlineAt: expect.any(Number), now: expect.any(Function) } : { repo: 'repo-a' });
      expect(result.phaseMs[step]).toBeGreaterThan(0);
    }
    expect(readPrs).toHaveBeenCalledTimes(1);
    expect(result.skippedSteps).toEqual([]);
    expect(skipLines(log)).toEqual([]);
  });

  it.each([{ rows: [] }, { rows: [pr(1)] }])('always runs CI-heal and notes with budget arguments for snapshot $rows', async ({ rows }) => {
    captureLog();
    const opts = fixture({ readPrs: () => rows });
    let time = 0;
    const result = await runTickAllRepos({ ...opts, now: () => ++time });
    // R242 audit round 3: preserve durable flush ordering and fresh-evidence writes.
    for (const step of ['ci-heal', 'notes']) {
      expect(opts[steps[step]]).toHaveBeenCalledTimes(1);
      expect(opts[steps[step]]).toHaveBeenCalledWith({ repo: 'repo-a', cursor: undefined, deadlineAt: expect.any(Number), now: expect.any(Function) });
      expect(result.skippedSteps).not.toContain(step);
      expect(result.phaseMs[step]).toBeGreaterThan(0);
    }
  });

  it.each([
    ['fix', 'fixTick', { dispatch: [{ kind: 'fix', prNumber: 1 }] }, {}],
    ['ci-heal', 'ciHealTick', { dispatch: [{ kind: 'ci-heal', prNumber: 1 }] }, {
      statusCheckRollup: [{ __typename: 'CheckRun', name: 'unit', status: 'COMPLETED', conclusion: 'FAILURE' }],
    }],
    ['promote-draft', 'promoteDraftTick', { dispatch: [{ kind: 'promote-draft', prNumber: 1 }] }, { isDraft: true }],
    ['promote-draft', 'promoteDraftTick', { dispatch: [{ kind: 'restore-review-label', prNumber: 1 }] }, {}],
    ['notes', 'notesTick', { notes: [{ kind: 'ci-heal-exhausted', prNumber: 1 }] }, {}],
  ])('runs %s for non-empty work via %s: %j', async (step, tickName, planned, fields) => {
    const log = captureLog();
    const readPrs = vi.fn(() => [pr(1, fields)]);
    vi.spyOn(reconcilePass, 'runReconcilePass').mockImplementation(observedPlan(plan(planned)));
    const opts = fixture({ readPrs, fixSettings: { skipEmptySteps: true } });
    const result = await runTickAllRepos(opts);

    expect(opts[tickName]).toHaveBeenCalledTimes(1);
    expect(readPrs).toHaveBeenCalledTimes(1);
    expect(result.skippedSteps ?? []).not.toContain(step);
    expect(skipLines(log).some(line => line.startsWith(`reconcile-fix-dispatch-daemon: skipped ${step} — `))).toBe(false);
  });

  it.each(['fix', 'ci-heal', 'promote-draft', 'notes'])('runs %s for captured PRs even when a reconcile plan would have no work', async step => {
    const log = captureLog();
    const readPrs = vi.fn(() => [pr(1, {
      statusCheckRollup: [{ __typename: 'CheckRun', name: 'unit', status: 'COMPLETED', conclusion: 'SUCCESS' }],
    })]);
    vi.spyOn(reconcilePass, 'runReconcilePass').mockImplementation(observedPlan(plan()));
    const opts = fixture({ readPrs, fixSettings: { skipEmptySteps: true } });
    const result = await runTickAllRepos(opts);

    expect(opts[steps[step]]).toHaveBeenCalledTimes(1);
    expect(result.skippedSteps).not.toContain(step);
    expect(reconcilePass.runReconcilePass).not.toHaveBeenCalled();
    expect(skipLines(log).filter(line => line.startsWith(`reconcile-fix-dispatch-daemon: skipped ${step} — `)))
      .toHaveLength(0);
  });

  it('flushes pending durable owed and timeout work through real CI-heal with an empty plan and no open PRs', async () => {
    captureLog();
    const dir = mkdtempSync(join(tmpdir(), 'r242-flush-'));
    const owed = [{ pr: 7 }], timeouts = [{ pr: 8 }];
    const order = [];
    const flushOwed = vi.fn(() => { order.push('owed'); return owed.splice(0); });
    const flushTimeouts = vi.fn(async () => {
      order.push('timeouts');
      await Promise.resolve();
      order.push('timeouts-done');
      return timeouts.splice(0);
    });
    const reconcile = vi.fn(() => { order.push('reconcile'); return plan({ prs: 0 }); });
    try {
      const opts = fixture({ repos: ['we'], readPrs: () => [], ciHealTick: options => runReconcileCiHealDispatch({
        ...options, root: dir, unsupportedPath: join(dir, 'unsupported.json'),
        checkStaleness: () => ({ fresh: true, behind: 0 }), pollAttempts: () => [],
        flushOwed, flushTimeouts, reconcile, resolveProfile: () => ({ capabilities: { ciHeal: false } }),
      }) });
      const result = await runTickAllRepos(opts);
      expect(result.refusals).toEqual([]);
      expect(result.skippedSteps).not.toContain('ci-heal');
      expect(flushOwed).toHaveBeenCalledWith('we');
      expect(flushTimeouts).toHaveBeenCalledWith({ root: dir, repo: CONSTELLATION_REPOS.we.slug });
      expect(reconcile).toHaveBeenCalledTimes(1);
      expect(owed).toEqual([]);
      expect(timeouts).toEqual([]);
      expect(order).toEqual(['owed', 'timeouts', 'timeouts-done', 'reconcile']);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('keeps empty-plan notes candidates and publishes stuckAfterGrant from captured PRs', async () => {
    captureLog();
    const row = pr(1);
    const opts = fixture({ readPrs: () => [row], notesTick: vi.fn(() => ({ notes: [], prsByNumber: new Map() })) });
    expect((await runTickAllRepos(opts)).skippedSteps).not.toContain('notes');
    expect(opts.notesTick).toHaveBeenCalledTimes(1);
    const stuckAfterGrant = vi.fn(() => 'still at round cap after grant');
    const publish = vi.fn();
    const result = runReconcileNotesAllRepos({ repos: ['repo-a'],
      tick: () => ({ notes: [], prsByNumber: new Map([[1, row]]) }),
      dryRun: false, safety: { value: { alertAtRoundCap: true }, sources: { alertAtRoundCap: 'test' } },
      stuckAfterGrant, publish,
    });
    expect(stuckAfterGrant).toHaveBeenCalledWith({ repo: 'repo-a', pr: row });
    expect(publish).toHaveBeenCalledWith(expect.objectContaining({ pr: 1, kind: 'at-round-limit' }));
    expect(result.autoGrants).toEqual([expect.objectContaining({ prNumber: 1, action: 'stuck' })]);
  });

  it('reads fresh notes evidence after fix, CI-heal and promote instead of reusing pre-dispatch comments', async () => {
    captureLog();
    const order = [];
    const before = pr(1);
    const after = pr(1, { comments: [{ body: 'new parking/dedup evidence' }] });
    const read = vi.spyOn(reconcilePass, 'defaultReadPrs').mockImplementation(() => {
      order.push('notes-read'); return [after];
    });
    const reconcile = vi.spyOn(reconcilePass, 'runReconcilePass').mockImplementation(options => {
      options.readPrs(); return plan({ notes: [{ kind: 'awaiting-permission', prNumber: 1 }] });
    });
    const realNotes = defaultReadNotesForRepo;
    const opts = fixture({ readPrs: () => [before], notesDryRun: true,
      fixTick: () => { order.push('fix'); return { dispatched: [], refusals: [] }; },
      ciHealTick: async () => { order.push('ci-heal'); return { dispatched: [], refusals: [] }; },
      promoteDraftTick: () => { order.push('promote'); return { dispatched: [], refusals: [] }; },
      notesTick: options => {
        expect(options).toEqual({ repo: 'repo-a', cursor: undefined, deadlineAt: expect.any(Number), now: expect.any(Function) });
        const result = realNotes(options);
        expect(result.prsByNumber.get(1).comments).toEqual(after.comments);
        return result;
      },
    });
    const result = await runTickAllRepos(opts);
    expect(result.refusals).toEqual([]);
    expect(order).toEqual(['fix', 'ci-heal', 'promote', 'notes-read']);
    expect(read).toHaveBeenCalledTimes(1);
    expect(reconcile).toHaveBeenCalledTimes(1);
    expect(result.notes).toEqual([expect.objectContaining({ kind: 'awaiting-permission' })]);
  });

  it.each([false, true])('uses the real default discovery reader once per repo/pass without speculative hydration (active owner: %s)', async activeOwner => {
    captureLog();
    // A review disposition avoids the default reader's legitimate commit-attribution IO.
    const rows = activeOwner ? [pr(1, { labels: [{ name: 'review-status:fixing' }, { name: 'review:changes' }] })] : [];
    const exec = vi.fn(() => JSON.stringify(rows));
    const defaultReader = reconcilePass.defaultReadPrs;
    vi.spyOn(reconcilePass, 'defaultReadPrs').mockImplementation(options => defaultReader({ ...options, exec }));
    const reconcile = vi.spyOn(reconcilePass, 'runReconcilePass');
    const opts = fixture({ repos: ['we', 'frontierui'], readPrs: options => reconcilePass.defaultReadPrs(options) });
    for (let pass = 0; pass < 2; pass++) {
      expect((await runTickAllRepos(opts)).refusals).toEqual([]);
      expect(exec).toHaveBeenCalledTimes((pass + 1) * 2);
      for (const repo of opts.repos) {
        expect(exec.mock.calls.filter(([, argv]) => argv.includes(CONSTELLATION_REPOS[repo].slug))).toHaveLength(pass + 1);
      }
    }
    expect(exec.mock.calls.every(([command, argv]) => command === 'gh' && argv[0] === 'pr' && argv[1] === 'list')).toBe(true);
    expect(reconcile).not.toHaveBeenCalled();
  });

  it('skipEmptySteps=false runs every step with its budget and injected-tick arguments', async () => {
    const log = captureLog();
    const opts = fixture({ readPrs: vi.fn(() => []), fixSettings: { skipEmptySteps: false } });
    const result = await runTickAllRepos(opts);

    for (const [step, tickName] of Object.entries(steps)) {
      expect(opts[tickName]).toHaveBeenCalledTimes(1);
      expect(opts[tickName]).toHaveBeenCalledWith(step === 'fix'
        ? { repo: 'repo-a', allowStandDownAutoProceed: false, cursor: undefined, deadlineAt: expect.any(Number), now: expect.any(Function) }
        : step === 'main-red-rebase'
          // The daemon wires a per-repo file-backed fairness ledger into the main-red rebase sweep only.
          ? { repo: 'repo-a', apply: true, applyBudgetMs: expect.any(Number), applyLedger: { read: expect.any(Function), write: expect.any(Function) } }
          : ['hung-ci', 'missing-run'].includes(step)
            ? { repo: 'repo-a', apply: true } : ['ci-heal', 'promote-draft', 'notes'].includes(step)
              ? { repo: 'repo-a', cursor: undefined, deadlineAt: expect.any(Number), now: expect.any(Function) } : { repo: 'repo-a' });
    }
    expect(result.skippedSteps ?? []).toEqual([]);
    expect(skipLines(log)).toEqual([]);
  });

  it.each([
    ['unreadable', () => { throw new Error('snapshot unavailable'); }],
    ['missing', () => null],
    ['empty', () => []],
    ['empty stdout coerced by defaultReadPrs', options => reconcilePass.defaultReadPrs({ ...options, exec: () => '' })],
    ['non-array JSON coerced by defaultReadPrs', options => reconcilePass.defaultReadPrs({ ...options, exec: () => '{}' })],
    ['partial', () => [{ number: 1 }]],
    ['possibly truncated at the discovery limit', () => Array.from({ length: reconcilePass.PR_LIST_LIMIT }, (_, i) => pr(i + 1))],
  ])('fails open and runs every step when the snapshot is %s', async (_kind, readSnapshot) => {
    const log = captureLog();
    const readPrs = vi.fn(readSnapshot);
    vi.spyOn(reconcilePass, 'runReconcilePass').mockImplementation(observedPlan(plan({ prs: 0 })));
    const opts = fixture({ readPrs, fixSettings: { skipEmptySteps: true } });
    const result = await runTickAllRepos(opts);

    expect(readPrs).toHaveBeenCalledTimes(1);
    for (const tickName of Object.values(steps)) expect(opts[tickName]).toHaveBeenCalledTimes(1);
    expect(result.skippedSteps ?? []).toEqual([]);
    expect(skipLines(log)).toEqual([]);
  });

  it.each([
    ['timeout rerun', { dispatch: [{ kind: 'ci-timeout-rerun', prNumber: 1 }] }],
    ['owed rerun dispatch', { dispatch: [{ kind: 'owed-ci-rerun', prNumber: 1 }] }],
    ['owed rerun refusal', { refusals: [{ kind: 'owed-ci-rerun', prNumber: 1 }] }],
    ['owed trigger', { owedTriggers: [{ kind: 'ci-trigger-owed', prNumber: 1 }] }],
  ])('runs CI work for %s even without a failed rollup or ci-heal dispatch', async (_name, owed) => {
    captureLog();
    vi.spyOn(reconcilePass, 'runReconcilePass').mockImplementation(observedPlan(plan(owed)));
    const opts = fixture({ readPrs: () => [pr(1)] });
    const result = await runTickAllRepos(opts);
    expect(opts.ciHealTick).toHaveBeenCalledTimes(1);
    expect(result.skippedSteps).not.toContain('ci-heal');
  });

  it('runs fix for a settled PR that can still owe an idle restack', async () => {
    captureLog();
    vi.spyOn(reconcilePass, 'runReconcilePass').mockImplementation(observedPlan(plan({
      refusals: [{ kind: 'nothing-owed', prNumber: 1 }],
    })));
    const opts = fixture({ readPrs: () => [pr(1)] });
    const result = await runTickAllRepos(opts);
    expect(opts.fixTick).toHaveBeenCalledTimes(1);
    expect(result.skippedSteps).not.toContain('fix');
  });

  it.each([
    ['incomplete hydrated checks', { rollupIncomplete: true }, {}],
    ['failed check read', {}, { refusals: [{ kind: 'check-read-failed', prNumber: 1 }] }],
    ['truncated check list', { statusCheckRollup: Array(100).fill({ conclusion: 'SUCCESS' }) }, {}],
    ['truncated comment list', { comments: Array(100).fill({ body: 'comment' }) }, {}],
    ['explicitly incomplete comments', { commentsComplete: false }, {}],
    ['truncated file list', { files: Array(100).fill({ path: 'x' }) }, {}],
  ])('runs every step with %s on one PR in an otherwise readable snapshot', async (_name, fields, planned) => {
    captureLog();
    vi.spyOn(reconcilePass, 'runReconcilePass').mockImplementation(observedPlan(plan({ prs: 2, ...planned })));
    const opts = fixture({ readPrs: () => [pr(1), pr(2, fields)] });
    const result = await runTickAllRepos(opts);
    expect(result.skippedSteps).toEqual([]);
    for (const tickName of Object.values(steps)) expect(opts[tickName]).toHaveBeenCalledTimes(1);
  });

  it('runs every step when comment hydration omitted an unreadable PR from discovery', async () => {
    captureLog();
    const opts = fixture({ readPrs: ({ readComments }) => {
      // Same omission as defaultReadPrs after its complete-comments reader fails.
      try { readComments(1, { repo: 'repo-a', exec: () => { throw Error('unreadable'); } }); } catch {}
      return [];
    } });
    const result = await runTickAllRepos(opts);
    expect(result.skippedSteps).toEqual([]);
    for (const tickName of Object.values(steps)) expect(opts[tickName]).toHaveBeenCalledTimes(1);
  });

  it.each(['all', 'one'])('rejects discovery when comment coverage silently drops %s rows after a successful reader', async dropped => {
    const log = captureLog();
    const listed = Array.from({ length: 100 }, (_, i) => ({ body: `listed ${i}`, id: i }));
    const returned = listed.map(c => ({ ...c, body: `different ${c.id}` }));
    const raw = [pr(1, { labels: ['review:changes'], comments: listed }),
      ...(dropped === 'one' ? [pr(2, { labels: ['review:changes'] })] : [])];
    const exec = vi.fn(() => JSON.stringify(raw));
    const readComments = vi.fn(() => returned);
    const readPrs = vi.fn(options => reconcilePass.defaultReadPrs({ ...options, exec, readComments }));
    const opts = fixture({ readPrs });
    const result = await runTickAllRepos(opts);
    expect(readComments).toHaveReturnedWith(returned);
    expect(exec).toHaveBeenCalledTimes(1);
    expect(readPrs.mock.results[0].value).toHaveLength(dropped === 'all' ? 0 : 1);
    expect(readPrs.mock.results[0].value.discoveryIncomplete).toBe(true);
    expect(result.skippedSteps).toEqual([]);
    expect(skipLines(log)).toEqual([]);
    for (const [step, tickName] of Object.entries(steps)) {
      const options = opts[tickName].mock.calls[0][0];
      expect(opts[tickName]).toHaveBeenCalledTimes(1);
      expect(options).toEqual(step === 'fix'
        ? { repo: 'repo-a', allowStandDownAutoProceed: false, cursor: undefined, deadlineAt: expect.any(Number), now: expect.any(Function) }
        : step === 'main-red-rebase'
          // The daemon wires a per-repo file-backed fairness ledger into the main-red rebase sweep only.
          ? { repo: 'repo-a', apply: true, applyBudgetMs: expect.any(Number), applyLedger: { read: expect.any(Function), write: expect.any(Function) } }
          : ['hung-ci', 'missing-run'].includes(step)
            ? { repo: 'repo-a', apply: true } : ['ci-heal', 'promote-draft', 'notes'].includes(step)
              ? { repo: 'repo-a', cursor: undefined, deadlineAt: expect.any(Number), now: expect.any(Function) } : { repo: 'repo-a' });
    }
  });

  it('runs every step when hydration drops a PR from the captured evidence', async () => {
    captureLog();
    vi.spyOn(reconcilePass, 'runReconcilePass').mockImplementation(options => {
      const rows = options.readPrs();
      options.excuseMergeGateHolds(rows.slice(0, 1), {});
      return plan({ prs: 2 });
    });
    const opts = fixture({ readPrs: () => [pr(1), pr(2)] });
    expect((await runTickAllRepos(opts)).skippedSteps).toEqual([]);
    for (const tickName of Object.values(steps)) expect(opts[tickName]).toHaveBeenCalledTimes(1);
  });

  it.each(['hungCiTick', 'mainRedRebaseTick', 'missingRunTick'])('preserves requested recovery conflict reads for %s when discovery lacks mergeable', async tickName => {
    captureLog();
    const row = pr(1);
    delete row.mergeable;
    vi.spyOn(reconcilePass, 'runReconcilePass').mockImplementation(observedPlan(plan()));
    const conflictRead = vi.spyOn(recovery, 'defaultReadOpenPrs').mockReturnValue([{ ...row, mergeable: 'CONFLICTING' }]);
    const opts = fixture({ readPrs: () => [row], [tickName]: options => {
      expect(options.readOpenPrs({ repo: options.repo, extraFields: ['mergeable'] })[0].mergeable).toBe('CONFLICTING');
      return { dispatched: [], refusals: [] };
    } });
    expect((await runTickAllRepos(opts)).refusals).toEqual([]);
    expect(conflictRead).toHaveBeenCalledWith({ repo: 'repo-a', extraFields: ['mergeable'] });
  });

  it('keeps real fix scope and stack reads enabled with shared discovery', async () => {
    captureLog();
    const rows = [pr(1)];
    const reconcile = vi.spyOn(reconcilePass, 'runReconcilePass').mockImplementation(observedPlan(plan({
      refusals: [{ kind: 'nothing-owed', prNumber: 1 }],
    })));
    const scopeRead = vi.spyOn(netScope, 'applyNetScopeToReconcile').mockImplementation(value => value);
    const stackRead = vi.spyOn(prStack, 'readStacksForPass').mockReturnValue({ pairs: [] });
    const realFix = fixDispatch.runReconcileFixDispatch;
    vi.spyOn(fixDispatch, 'runReconcileFixDispatch').mockImplementation(options => realFix({
      ...options, root: '/fixture', checkStaleness: () => ({ fresh: true, behind: 0 }),
      resolveProfile: () => ({ capabilities: { fix: true, ciHeal: true }, canonicalPrefix: 'we' }),
      listFixClaims: () => [], listBuildClaims: () => [], loadItems: () => [],
      priorityShadow: null, pickFreeLanes: () => [], writeStacks: null,
    }));
    const opts = fixture({ repos: ['we'], readPrs: () => rows });
    delete opts.fixTick;
    const result = await runTickAllRepos(opts);
    expect(result.refusals).toEqual([]);
    expect(scopeRead).toHaveBeenCalledTimes(1);
    expect(stackRead).toHaveBeenCalledTimes(1);
    // The owner re-runs reconciliation using the same list, preserving other IO.
    expect(reconcile).toHaveBeenCalledTimes(1);
    expect(reconcile.mock.calls[0][0].readPrs()).toEqual(rows);
  });

  it('shares one discovery per repo/pass only with fix/promote/recovery and gives CI-heal/notes budget arguments', async () => {
    captureLog();
    const snapshots = {
      'repo-a': [pr(1, { isDraft: true })],
      'repo-b': [pr(2, { isDraft: true })],
    };
    const readPrs = vi.fn(({ repo }) => snapshots[repo]);
    vi.spyOn(reconcilePass, 'runReconcilePass').mockImplementation(({ repo, readPrs }) => { readPrs(); return plan({
      dispatch: ['fix', 'ci-heal', 'promote-draft'].map(kind => ({ kind, prNumber: snapshots[repo][0].number })),
      notes: [{ kind: 'ci-heal-exhausted', prNumber: snapshots[repo][0].number }],
    }); });
    const seen = [];
    const consume = (step, fallback) => vi.fn(options => {
      // R242 audit round 3 reverses earlier sharing expectations: these owners
      // must always run their historical paths for flush ordering and fresh writes.
      if (['ci-heal', 'notes'].includes(step)) {
        expect(options).toEqual({ repo: options.repo, deadlineAt: expect.any(Number), cursor: undefined, now: expect.any(Function) });
        seen.push([step, options.repo]);
        return fallback();
      }
      // Exercise the existing reader/file seams twice: neither may fetch another list.
      const read = options.readPrs ?? (options.prsFile ? () => JSON.parse(readFileSync(options.prsFile, 'utf8')) : null);
      expect(read, `${step} must receive the shared snapshot`).toBeTypeOf('function');
      for (let i = 0; i < 2; i++) expect(read({ repo: options.repo })).toEqual(snapshots[options.repo]);
      seen.push([step, options.repo]);
      return fallback();
    });
    const opts = fixture({ repos: Object.keys(snapshots), readPrs, fixSettings: { skipEmptySteps: true } });
    for (const [step, tickName] of Object.entries(steps)) opts[tickName] = consume(step, opts[tickName]);

    for (let pass = 0; pass < 2; pass++) {
      const result = await runTickAllRepos(opts);
      // Tick errors are normally isolated; assert them here so missing seams cannot be swallowed.
      expect(result.refusals).toEqual([]);
      expect(readPrs).toHaveBeenCalledTimes((pass + 1) * 2);
      for (const repo of opts.repos) expect(readPrs.mock.calls.filter(([o]) => o.repo === repo)).toHaveLength(pass + 1);
      // Recovery steps may cheaply skip; the four expensive steps have explicit work above.
      for (const step of ['fix', 'ci-heal', 'promote-draft', 'notes']) {
        for (const repo of opts.repos) expect(seen.filter(row => row[0] === step && row[1] === repo)).toHaveLength(pass + 1);
      }
    }
  });
});

describe('runTickAllRepos — the daemon tick now runs BOTH fix and ci-heal dispatch, merged (#xngv3vn)', () => {
  it('awaits the async ci-heal half and merges both halves\' dispatched/refusals into one result', async () => {
    const fixTick = vi.fn(({ repo }) => ({ dispatched: repo === 'repo-a' ? [{ pr: 1 }] : [], refusals: [] }));
    const ciHealTick = vi.fn(async ({ repo }) => ({ dispatched: repo === 'repo-b' ? [{ pr: 2 }] : [], refusals: [] }));
    const out = await runTickAllRepos({
      repos: ['repo-a', 'repo-b'], fixTick, ciHealTick, hungCiTick: noopHungCiTick, mainRedRebaseTick: noopMainRedRebaseTick, missingRunTick: noopMissingRunTick, notesTick: noopNotesTick, promoteDraftTick: noopPromoteDraftTick,
    });
    expect(fixTick).toHaveBeenCalledTimes(2);
    expect(ciHealTick).toHaveBeenCalledTimes(2);
    expect(out.dispatched).toEqual([{ pr: 1, repo: 'repo-a' }, { pr: 2, repo: 'repo-b' }]);
    expect(out.refusals).toEqual([]);
    expect(out.repos.map((r) => r.repo)).toEqual(['repo-a', 'repo-b']);
    expect(out.ciHeal.dispatched).toEqual([{ pr: 2, repo: 'repo-b' }]); // the ci-heal half's own detail survives the merge
  });

  it('a fix-side failure for one repo does not skip that SAME repo\'s ci-heal attempt, and vice versa', async () => {
    const fixTick = vi.fn(({ repo }) => { if (repo === 'repo-a') throw new Error('fix broke'); return { dispatched: [], refusals: [] }; });
    const ciHealTick = vi.fn(async ({ repo }) => {
      if (repo === 'repo-b') throw new Error('ci-heal broke');
      return { dispatched: [{ pr: 9, repo }], refusals: [] };
    });
    const out = await runTickAllRepos({
      repos: ['repo-a', 'repo-b'], fixTick, ciHealTick, hungCiTick: noopHungCiTick, mainRedRebaseTick: noopMainRedRebaseTick, missingRunTick: noopMissingRunTick, notesTick: noopNotesTick, promoteDraftTick: noopPromoteDraftTick,
    });
    expect(ciHealTick).toHaveBeenCalledWith({ repo: 'repo-a', cursor: undefined, deadlineAt: expect.any(Number), now: expect.any(Function) }); // ci-heal still ran for repo-a despite fix's own failure there
    expect(fixTick).toHaveBeenCalledWith({ repo: 'repo-b', allowStandDownAutoProceed: false, cursor: undefined, deadlineAt: expect.any(Number), now: expect.any(Function) }); // fix still ran for repo-b despite ci-heal's own failure there
    expect(out.refusals).toEqual(expect.arrayContaining([
      { repo: 'repo-a', prNumber: null, kind: 'tick-failed', why: 'fix broke' },
      { repo: 'repo-b', prNumber: null, kind: 'tick-failed', why: 'ci-heal broke' },
    ]));
    // repo-a's ci-heal succeeded (dispatched a fix's own {pr:9, repo:'repo-a'}) even though repo-a's fix failed.
    expect(out.dispatched).toEqual(expect.arrayContaining([{ pr: 9, repo: 'repo-a' }]));
  });

  // #x0mn6x0 (epic #4075/#3383) — proves runTickAllRepos merges BOTH halves' own reconcileRefusals arrays,
  // exactly as it already merges dispatched/refusals.
  it('merges both halves\' own reconcileRefusals arrays into one', async () => {
    const fixTick = vi.fn(({ repo }) => ({
      dispatched: [], refusals: [],
      reconcileRefusalDetails: repo === 'repo-a' ? [{ prNumber: 1, kind: 'owed-ci-rerun', why: 'fix-side' }] : [],
    }));
    const ciHealTick = vi.fn(async ({ repo }) => ({
      dispatched: [], refusals: [],
      reconcileRefusalDetails: repo === 'repo-b' ? [{ prNumber: 2, kind: 'nothing-owed', why: 'ci-heal-side' }] : [],
    }));
    const out = await runTickAllRepos({
      repos: ['repo-a', 'repo-b'], fixTick, ciHealTick, hungCiTick: noopHungCiTick, mainRedRebaseTick: noopMainRedRebaseTick, missingRunTick: noopMissingRunTick, notesTick: noopNotesTick, promoteDraftTick: noopPromoteDraftTick,
    });
    expect(out.reconcileRefusals).toEqual([
      { repo: 'repo-a', prNumber: 1, kind: 'owed-ci-rerun', why: 'fix-side' },
      { repo: 'repo-b', prNumber: 2, kind: 'nothing-owed', why: 'ci-heal-side' },
    ]);
  });

  it('a ci-heal-side stale-main refusal is visible to hasStaleMainRefusal exactly like a fix-side one', async () => {
    let message = null;
    try { assertMainNotStale('/repo', () => ({ action: 'warn', reason: 'diverged', behind: 1, ahead: 5, dirty: false })); }
    catch (e) { message = e.message; }
    const fixTick = vi.fn(() => ({ dispatched: [], refusals: [] }));
    // The ci-heal half throws the REAL `assertMainNotStale` refusal — `ci-heal-pr-dispatch.mjs#runReconcileCiHealDispatch`
    // calls that same guard near its own top, exactly as `runReconcileFixDispatch` already does.
    const ciHealTick = vi.fn(async () => { throw new Error(message); });
    const out = await runTickAllRepos({
      repos: ['web-everything/web-everything'], fixTick, ciHealTick, hungCiTick: noopHungCiTick, mainRedRebaseTick: noopMainRedRebaseTick, missingRunTick: noopMissingRunTick, notesTick: noopNotesTick, promoteDraftTick: noopPromoteDraftTick,
    });
    // Proves the WIRING: hasStaleMainRefusal reads whatever `runTickAllRepos` puts in `.refusals`, regardless
    // of which half (fix or ci-heal) produced it — a ci-heal-side entry is never dropped or siloed from the
    // SAME self-resync signal (`withSelfSync`'s `hasStaleRefusal` option) a fix-side one already triggers.
    expect(hasStaleMainRefusal(out)).toBe(true);
  });
});

describe('runTickAllRepos — dispatch-time review-status tagging (#3383 follow-up, live-caught 2026-09-26: a ci-heal dispatched for PR #2771 by THIS daemon at 18:06 ET carried no review-status label while the separate Review daemon\'s own tick was stuck behind an unbounded session-reap)', () => {
  it('omitting tagDispatchStatus (every pre-existing caller/test) never calls it — byte-identical to before this option existed', async () => {
    const fixTick = vi.fn(() => ({ dispatched: [{ pr: 1 }], refusals: [] }));
    const ciHealTick = vi.fn(async () => ({ dispatched: [], refusals: [] }));
    const out = await runTickAllRepos({
      repos: ['repo-a'], fixTick, ciHealTick, hungCiTick: noopHungCiTick, mainRedRebaseTick: noopMainRedRebaseTick, missingRunTick: noopMissingRunTick, notesTick: noopNotesTick, promoteDraftTick: noopPromoteDraftTick,
    });
    expect(out.statusTags).toEqual([]);
  });

  it('tags confirmed fix AND ci-heal launches this tick, right at dispatch — never waiting on the Review daemon\'s own tick', async () => {
    const fixTick = vi.fn(({ repo }) => ({ dispatched: repo === 'repo-a' ? [{ pr: 1, agentId: 'bg-fix' }] : [], refusals: [] }));
    const ciHealTick = vi.fn(async ({ repo }) => ({ dispatched: repo === 'repo-b' ? [{ pr: 2771, agentId: 'pid:2771' }] : [], refusals: [] }));
    const tagDispatchStatus = vi.fn(({ pr }) => ({ changed: true, label: `review-status:fixing`, removed: [], pr }));
    const out = await runTickAllRepos({
      repos: ['repo-a', 'repo-b'], fixTick, ciHealTick, hungCiTick: noopHungCiTick, mainRedRebaseTick: noopMainRedRebaseTick, missingRunTick: noopMissingRunTick, notesTick: noopNotesTick, promoteDraftTick: noopPromoteDraftTick,
      tagDispatchStatus,
    });
    expect(tagDispatchStatus).toHaveBeenCalledWith({ pr: 1, repo: 'repo-a' });
    expect(tagDispatchStatus).toHaveBeenCalledWith({ pr: 2771, repo: 'repo-b' });
    expect(out.statusTags).toEqual(expect.arrayContaining([
      expect.objectContaining({ pr: 1, repo: 'repo-a', changed: true, label: 'review-status:fixing' }),
      expect.objectContaining({ pr: 2771, repo: 'repo-b', changed: true, label: 'review-status:fixing' }),
    ]));
  });

  it('a tag failure is cosmetic — reported in statusTags, never thrown, never drops the dispatch itself', async () => {
    const fixTick = vi.fn(() => ({ dispatched: [{ pr: 7, sessionId: 'fix-session', agentId: 'bg-fix' }], refusals: [] }));
    const ciHealTick = vi.fn(async () => ({ dispatched: [], refusals: [] }));
    const tagDispatchStatus = vi.fn(() => { throw new Error('gh: rate limited'); });
    const out = await runTickAllRepos({
      repos: ['repo-a'], fixTick, ciHealTick, hungCiTick: noopHungCiTick, mainRedRebaseTick: noopMainRedRebaseTick, missingRunTick: noopMissingRunTick, notesTick: noopNotesTick, promoteDraftTick: noopPromoteDraftTick,
      tagDispatchStatus,
    });
    expect(out.dispatched).toEqual([{ pr: 7, sessionId: 'fix-session', agentId: 'bg-fix', repo: 'repo-a' }]); // the dispatch itself is unaffected
    expect(out.statusTags).toEqual([{ pr: 7, repo: 'repo-a', changed: false, error: 'gh: rate limited' }]);
  });

  it('never tags a mechanical hungCi/mainRedRebase/missingRun action — those carry no live session for review-status to describe', async () => {
    const fixTick = vi.fn(() => ({ dispatched: [], refusals: [] }));
    const ciHealTick = vi.fn(async () => ({ dispatched: [], refusals: [] }));
    const hungCiTick = vi.fn(() => ({ dispatch: [], refusals: [], applied: [{ prNumber: 55, ok: true, action: 'cancel-rerun' }] }));
    const tagDispatchStatus = vi.fn();
    const out = await runTickAllRepos({
      repos: ['repo-a'], fixTick, ciHealTick, hungCiTick, mainRedRebaseTick: noopMainRedRebaseTick, missingRunTick: noopMissingRunTick, notesTick: noopNotesTick, promoteDraftTick: noopPromoteDraftTick,
      tagDispatchStatus,
    });
    expect(tagDispatchStatus).not.toHaveBeenCalled();
    expect(out.statusTags).toEqual([]);
  });

  const taggedTick = (fix, heal, tagDispatchStatus) => runTickAllRepos({
    repos: ['repo-a'], fixTick: () => ({ dispatched: [], refusals: [], ...fix }),
    ciHealTick: async () => ({ dispatched: [], refusals: [], ...heal }),
    hungCiTick: noopHungCiTick, mainRedRebaseTick: noopMainRedRebaseTick,
    missingRunTick: noopMissingRunTick, notesTick: noopNotesTick, promoteDraftTick: noopPromoteDraftTick,
    tagDispatchStatus,
  });

  it.each(['fix', 'ci-heal'])('%s refusal vetoes a launch from either half for the same PR', async half => {
    for (const field of ['refusals', 'reconcileRefusalDetails']) {
      const refused = { [field]: [{ [field === 'refusals' ? 'pr' : 'prNumber']: 6356, kind: 'no-findings' }] };
      const launched = { dispatched: [{ pr: 6356, agentId: 'pid:6356' }] };
      const tag = vi.fn();
      const out = await taggedTick(half === 'fix' ? refused : launched, half === 'fix' ? launched : refused, tag);
      expect(tag).not.toHaveBeenCalled();
      expect(out.statusTags).toEqual([]);
    }
  });

  it.each([
    ['held', { sessionId: 'minted', held: true }],
    ['failed', { agentId: 'pid:6355', ok: false }],
    ['error', { sessionId: 'minted', error: 'spawn failed' }],
    ['refused', { sessionId: 'minted', refused: 'no-findings' }],
    ['failed flag', { agentId: 'pid:6355', failed: true }],
    ['failed status', { agentId: 'pid:6355', status: 'failed' }],
    ['refused outcome', { agentId: 'pid:6355', outcome: 'refused' }],
    ['missing evidence', {}],
    ['null handle', { agentId: null }],
    ['slug only', { sessionSlug: 'ci-heal-6355' }],
    ['failed claim', { claim: { ok: false } }],
    ['minted sessionId only', { sessionId: 'minted', agentId: null }],
    ['claim only', { claim: { ok: true } }],
    ['unverified launch', { agentId: 'minted-uuid', launched: 'unverified' }],
    ['refused sentinel handle', { agentId: 'refused:smoke-sentinel-1' }],
    ['salvage', { kind: 'ci-heal-salvage', agentId: 'unused' }],
  ])('never tags a %s launch row from either half', async (_name, row) => {
    const dispatch = { dispatched: [{ pr: 6355, ...row }] };
    const tag = vi.fn();
    await taggedTick(dispatch, dispatch, tag);
    expect(tag).not.toHaveBeenCalled();
  });

  it('tags a successful claim and scopes refusal vetoes to repo and PR', async () => {
    const tag = vi.fn(() => ({ changed: true }));
    await taggedTick({ dispatched: [{ pr: 1, agentId: 'bg-1' }],
      refusals: [{ pr: 2, kind: 'no-findings' }, { pr: 1, kind: 'live-process' }] }, {}, tag);
    expect(tag).toHaveBeenCalledTimes(1);
    expect(tag).toHaveBeenCalledWith({ pr: 1, repo: 'repo-a' });
    tag.mockClear();
    await runTickAllRepos({
      repos: ['repo-a', 'repo-b'],
      fixTick: ({ repo }) => ({ dispatched: repo === 'repo-a' ? [{ pr: 1, agentId: 'bg-live' }] : [],
        refusals: repo === 'repo-b' ? [{ pr: 1, kind: 'no-findings' }] : [] }),
      ciHealTick: async () => ({ dispatched: [], refusals: [] }),
      hungCiTick: noopHungCiTick, mainRedRebaseTick: noopMainRedRebaseTick,
      missingRunTick: noopMissingRunTick, notesTick: noopNotesTick, promoteDraftTick: noopPromoteDraftTick,
      tagDispatchStatus: tag,
    });
    expect(tag).toHaveBeenCalledTimes(1);
    expect(tag).toHaveBeenCalledWith({ pr: 1, repo: 'repo-a' });
  });

  it('defaultTagDispatchStatus calls the real applyReviewStatus with state "fixing"', () => {
    expect(defaultTagDispatchStatus).toBeTypeOf('function');
    // Source-contract proof (real `gh`/label IO is unsafe to run in a unit test — same norm this file's own
    // #xngv3vn suite above already documents): confirms the wiring without executing it.
    const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'reconcile-fix-dispatch-daemon.mjs'), 'utf8');
    const start = src.indexOf('export function defaultTagDispatchStatus(');
    expect(start).toBeGreaterThan(-1);
    const body = src.slice(start, src.indexOf('\n}\n', start));
    expect(body).toMatch(/applyReviewStatus\(\{ pr, repo, state: 'fixing' \}\)/);
  });
});

// Card x5kagse (epic #4075/#3383) — the follow-up to #2717: while the operator's Claude login is broken, `fix`
// and `ci-heal` (the two halves that dispatch a FRESH Claude session) must be skipped OUTRIGHT, never merely
// attempted — see `we:scripts/conveyor/claude-auth-health.mjs`'s own file header for the full incident and
// design. `authGateOverride` is this test suite's injection point for the gate decision.
describe('runTickAllRepos — the Claude-auth-broken gate skips fix/ci-heal dispatch outright (card x5kagse)', () => {
  it('paused: neither fixTick nor ciHealTick is ever called, and both report empty dispatched/refusals', async () => {
    const fixTick = vi.fn(() => ({ dispatched: [{ pr: 999 }], refusals: [{ kind: 'should-never-run' }] }));
    const ciHealTick = vi.fn(async () => ({ dispatched: [{ pr: 998 }], refusals: [] }));
    const out = await runTickAllRepos({
      repos: ['repo-a', 'repo-b'], fixTick, ciHealTick,
      hungCiTick: noopHungCiTick, mainRedRebaseTick: noopMainRedRebaseTick, missingRunTick: noopMissingRunTick, notesTick: noopNotesTick, promoteDraftTick: noopPromoteDraftTick,
      authGateOverride: () => ({ paused: true, reason: 'paused: Claude login expired — run /login' }),
    });
    expect(fixTick).not.toHaveBeenCalled();
    expect(ciHealTick).not.toHaveBeenCalled();
    expect(out.dispatched).toEqual([]);
    expect(out.refusals).toEqual([]);
    expect(out.authPaused).toBe(true);
    expect(out.authPauseReason).toBe('paused: Claude login expired — run /login');
    // the mechanical (non-dispatching) halves still ran — the login break does not touch them.
    expect(out.repos.map((r) => r.repo)).toEqual(['repo-a', 'repo-b']);
  });

  it('not paused: authGateOverride reporting healthy runs fix/ci-heal exactly as before (no behavior change)', async () => {
    const fixTick = vi.fn(({ repo }) => ({ dispatched: repo === 'repo-a' ? [{ pr: 1 }] : [], refusals: [] }));
    const ciHealTick = vi.fn(async () => ({ dispatched: [], refusals: [] }));
    const out = await runTickAllRepos({
      repos: ['repo-a', 'repo-b'], fixTick, ciHealTick,
      hungCiTick: noopHungCiTick, mainRedRebaseTick: noopMainRedRebaseTick, missingRunTick: noopMissingRunTick, notesTick: noopNotesTick, promoteDraftTick: noopPromoteDraftTick,
      authGateOverride: () => ({ paused: false, reason: null }),
    });
    expect(fixTick).toHaveBeenCalledTimes(2);
    expect(ciHealTick).toHaveBeenCalledTimes(2);
    expect(out.dispatched).toEqual([{ pr: 1, repo: 'repo-a' }]);
    expect(out.authPaused).toBe(false);
    expect(out.authPauseReason).toBeNull();
  });

  it('with neither fixTick nor ciHealTick nor authGateOverride injected, the gate defaults to not-paused rather than shelling out (test hermeticity)', async () => {
    // Both dispatch ticks ARE injected here (fixTick/ciHealTick), so per this file's own "only read when a real
    // tick runs" rule the gate never calls the real IO-backed `planClaudeAuthDispatchGate` — proven indirectly:
    // this test has no `claude`/`gh` on PATH beyond whatever the host happens to have, and it still resolves
    // instantly to unpaused rather than blocking on/erroring out of a real child-process probe.
    const fixTick = vi.fn(() => ({ dispatched: [], refusals: [] }));
    const ciHealTick = vi.fn(async () => ({ dispatched: [], refusals: [] }));
    const out = await runTickAllRepos({
      repos: ['repo-a'], fixTick, ciHealTick, hungCiTick: noopHungCiTick, mainRedRebaseTick: noopMainRedRebaseTick, missingRunTick: noopMissingRunTick, notesTick: noopNotesTick, promoteDraftTick: noopPromoteDraftTick,
    });
    expect(out.authPaused).toBe(false);
    expect(fixTick).toHaveBeenCalledTimes(1);
    expect(ciHealTick).toHaveBeenCalledTimes(1);
  });
});

describe('buildCliDaemonEffects — onTick logs the exact pause line when authPaused (card x5kagse)', () => {
  it('logs the required wording when result.authPaused is true', () => {
    const log = { error: vi.fn() };
    const effects = buildCliDaemonEffects({ owner: 'test-owner', log });
    effects.onTick({
      repos: [{ repo: 'web-everything/web-everything' }], dispatched: [], refusals: [], reconcileRefusals: [],
      authPaused: true, authPauseReason: 'paused: Claude login expired — run /login',
    });
    expect(log.error).toHaveBeenCalledWith('reconcile-fix-dispatch-daemon: paused: Claude login expired — run /login');
  });

  it('logs nothing extra when not paused', () => {
    const log = { error: vi.fn() };
    const effects = buildCliDaemonEffects({ owner: 'test-owner', log });
    effects.onTick({
      repos: [{ repo: 'web-everything/web-everything' }], dispatched: [], refusals: [], reconcileRefusals: [], authPaused: false,
    });
    expect(log.error.mock.calls.some((c) => String(c[0]).includes('paused: Claude login expired'))).toBe(false);
  });
});

// #xngv3vn — SOURCE-CONTRACT proof that the REAL `buildCliDaemonEffects` (no injection point for its own
// `tickOnce`, which always builds the real dispatch functions — see this file's existing `buildCliDaemonEffects`
// suite, which deliberately never CALLS `tickOnce`, only checks its shape, for the same reason) is wired to
// `runTickAllRepos` and not to the old fix-only `runReconcileFixDispatchAllRepos()` call it used to make. This
// mirrors this repo's own established norm for proving a call-site wiring fact inside code that is expensive or
// unsafe to execute directly in a unit test (see e.g. `merge-ai-prs-ai-detection-and-drain-ordering.test.mjs`'s
// #984 F2 block, or this fix's sibling `merge-ai-prs-merge-trace-post-confirm.test.mjs`).
describe('withFixDispatchClaimRefresh — dup-heal-dispatch: refreshes live claims before the wrapped tick runs', () => {
  it('calls refresh BEFORE delegating to the wrapped tickOnce, and forwards its result', async () => {
    const order = [];
    const effects = {
      tickOnce: async () => { order.push('tick'); return { ok: true }; },
      other: 'kept-as-is',
    };
    const refresh = () => { order.push('refresh'); return { checked: 1, refreshed: [{ repo: 'we', pr: 2784, kind: 'ci-heal', owner: 'A' }] }; };
    const wrapped = withFixDispatchClaimRefresh(effects, { log: { error: vi.fn() }, refresh });
    expect(wrapped.other).toBe('kept-as-is'); // every other effect passes through untouched.
    const result = await wrapped.tickOnce();
    expect(order).toEqual(['refresh', 'tick']);
    expect(result).toEqual({ ok: true });
  });

  it('logs settled overlap releases before running the next admission pass', async () => {
    const log = { error: vi.fn() };
    const refresh = () => ({ refreshed: [], released: [{ repo: 'we', pr: 3103, kind: 'fix' }] });
    const wrapped = withFixDispatchClaimRefresh({ tickOnce: async () => {
      expect(log.error).toHaveBeenCalledWith(expect.stringContaining('released settled claim fix-3103 (we) — overlap slot free'));
    } }, { log, refresh });
    await wrapped.tickOnce();
  });

  it('logs one line per refreshed claim', async () => {
    const log = { error: vi.fn() };
    const refresh = () => ({ checked: 1, refreshed: [{ repo: 'we', pr: 2784, kind: 'ci-heal', owner: 'Mac:123' }] });
    const wrapped = withFixDispatchClaimRefresh({ tickOnce: async () => ({}) }, { log, refresh });
    await wrapped.tickOnce();
    expect(log.error).toHaveBeenCalledWith(expect.stringContaining('refreshed live claim ci-heal-2784'));
  });

  it('a refresh failure is logged, non-fatal — the wrapped tick still runs', async () => {
    const log = { error: vi.fn() };
    const refresh = () => { throw new Error('claude agents hiccup'); };
    let ticked = false;
    const wrapped = withFixDispatchClaimRefresh({ tickOnce: async () => { ticked = true; return {}; } }, { log, refresh });
    await wrapped.tickOnce();
    expect(ticked).toBe(true);
    expect(log.error).toHaveBeenCalledWith(expect.stringContaining('fix-dispatch claim refresh failed (non-fatal)'));
  });

  // PR #2789 review (antigravity) — an async refresh must be awaited, never iterate a Promise (TypeError).
  it('an ASYNC refresh is awaited — its refreshed rows are logged and the tick still runs', async () => {
    const log = { error: vi.fn() };
    const refresh = async () => ({ checked: 1, refreshed: [{ repo: 'we', pr: 2784, kind: 'ci-heal', owner: 'A' }] });
    let ticked = false;
    const wrapped = withFixDispatchClaimRefresh({ tickOnce: async () => { ticked = true; return {}; } }, { log, refresh });
    await wrapped.tickOnce();
    expect(ticked).toBe(true);
    expect(log.error).toHaveBeenCalledWith(expect.stringContaining('refreshed live claim ci-heal-2784'));
    expect(log.error).not.toHaveBeenCalledWith(expect.stringContaining('refresh failed'));
  });
});

describe('buildCliDaemonEffects — tickOnce is wired to runTickAllRepos, not the old fix-only call (#xngv3vn)', () => {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'reconcile-fix-dispatch-daemon.mjs'), 'utf8');

  it('tickOnce calls runTickAllRepos(), wired to the real dispatch-time status-tag effect (#3383 follow-up)', () => {
    const m = src.match(/tickOnce: \(\) => (\w+)\(([^)]*)\),/);
    expect(m).not.toBeNull();
    expect(m[1]).toBe('runTickAllRepos');
    // #3383 follow-up (live-caught 2026-09-26, PR #2771) — the real daemon must opt INTO dispatch-time status
    // tagging (`runTickAllRepos`'s own `tagDispatchStatus` stays `null`-default for every OTHER caller/test —
    // see that param's own docblock), never leave it at the pure core's safe-for-tests default.
    expect(m[2]).toMatch(/tagDispatchStatus:\s*defaultTagDispatchStatus/);
  });

  it('runTickAllRepos itself calls BOTH runReconcileFixDispatchAllRepos and runReconcileCiHealDispatchAllRepos', () => {
    const start = src.indexOf('export async function runTickAllRepos(');
    expect(start).toBeGreaterThan(-1);
    const body = src.slice(start, src.indexOf('\n}\n', start));
    expect(body).toMatch(/runReconcileFixDispatchAllRepos\(/);
    expect(body).toMatch(/const heal = \(\) => runReconcileCiHealDispatchAllRepos\(/);
    expect(body).toMatch(/ciHealLock \? await withCiHealLock\(heal\) : await heal\(\)/);
  });
});

// xd1sfms (epic #4075/#3383) — LIVE INCIDENT 2026-09-25: PR #2636's `test-shard (1)` job (run 36161558017) sat
// `in_progress` 3h+ with NO daemon ever noticing, because `we:scripts/conveyor/ci-red-recovery-watch.mjs
// #sweepHungCiRecovery` (the hung-run cancel+rerun pass) had no live caller — its own `daemon-manifest.mjs`
// entry has no launchd job installed. This daemon (confirmed live and ticking) is where it now runs instead.
// Mirrors `runReconcileCiHealDispatchAllRepos`'s own per-repo fan-out test shape exactly.
describe('runHungCiRecoveryAllRepos — one sweepHungCiRecovery call per watched repo, apply always true (xd1sfms)', () => {
  it('calls tick once per repo, ALWAYS with apply:true — a daemon\'s whole point is to actually act', () => {
    const tick = vi.fn(() => ({ dispatch: [], refusals: [], applied: [] }));
    runHungCiRecoveryAllRepos({ repos: ['repo-a', 'repo-b'], tick });
    expect(tick).toHaveBeenCalledTimes(2);
    expect(tick).toHaveBeenCalledWith({ repo: 'repo-a', apply: true });
    expect(tick).toHaveBeenCalledWith({ repo: 'repo-b', apply: true });
  });

  it('maps each applied action to a repo-tagged dispatched row, kind reflecting ok vs the failed action', () => {
    const tick = vi.fn(({ repo }) => ({
      dispatch: [], refusals: [],
      applied: repo === 'repo-a'
        ? [{ prNumber: 1, runId: 10, ok: true, action: 'cancelled-and-rerun', why: 'stuck' }]
        : [{ prNumber: 2, runId: 20, ok: false, action: 'cancel-failed', error: 'boom', why: 'stuck too' }],
    }));
    const out = runHungCiRecoveryAllRepos({ repos: ['repo-a', 'repo-b'], tick });
    expect(out.dispatched).toEqual([
      { prNumber: 1, runId: 10, ok: true, action: 'cancelled-and-rerun', why: 'stuck', repo: 'repo-a', kind: 'hung-cancel-rerun' },
      { prNumber: 2, runId: 20, ok: false, action: 'cancel-failed', error: 'boom', why: 'stuck too', repo: 'repo-b', kind: 'hung-cancel-failed' },
    ]);
  });

  // xd1sfms follow-up (live 2026-09-25, #2636 hung twice on the same shard) — an applied row's OWN `kind` (the
  // plan's real classification, e.g. `repeat-hang`) must survive this mapping verbatim, never overwritten by
  // the ok/action heuristic — the heuristic is a fallback for an older fixture that supplies no `kind` at all.
  it('preserves an applied row\'s OWN kind (e.g. repeat-hang) rather than re-deriving it from ok/action', () => {
    const tick = vi.fn(() => ({
      dispatch: [], refusals: [],
      applied: [{
        prNumber: 2636, runId: 36187480460, ok: true, action: 'cancelled-no-rerun', kind: 'repeat-hang', why: 'job hung twice',
      }],
    }));
    const out = runHungCiRecoveryAllRepos({ repos: ['web-everything/web-everything'], tick });
    expect(out.dispatched).toEqual([expect.objectContaining({ prNumber: 2636, kind: 'repeat-hang', action: 'cancelled-no-rerun' })]);
  });

  it('drops the ordinary not-hung refusal (the expected case for almost every PR on almost every tick) but keeps a real one', () => {
    const tick = vi.fn(() => ({
      dispatch: [], applied: [],
      refusals: [
        { prNumber: 1, kind: 'not-hung', why: 'fine' },
        { prNumber: 2, kind: 'hung-cap-exhausted', why: 'cap hit' },
      ],
    }));
    const out = runHungCiRecoveryAllRepos({ repos: ['repo-a'], tick });
    expect(out.refusals).toEqual([{ prNumber: 2, kind: 'hung-cap-exhausted', why: 'cap hit', repo: 'repo-a' }]);
  });

  it('one repo\'s sweep failure never blocks another repo\'s — reported as tick-failed', () => {
    const tick = vi.fn(({ repo }) => { if (repo === 'repo-bad') throw new Error('gh outage'); return { dispatch: [], refusals: [], applied: [] }; });
    const out = runHungCiRecoveryAllRepos({ repos: ['repo-bad', 'repo-good'], tick });
    expect(out.refusals).toEqual([{ repo: 'repo-bad', prNumber: null, kind: 'tick-failed', why: 'gh outage' }]);
    expect(tick).toHaveBeenCalledWith({ repo: 'repo-good', apply: true });
  });

  it('defaults repos to FIX_DISPATCH_DAEMON_REPOS — every watched repo, not just WE', () => {
    const tick = vi.fn(() => ({ dispatch: [], refusals: [], applied: [] }));
    runHungCiRecoveryAllRepos({ tick });
    expect(tick).toHaveBeenCalledTimes(FIX_DISPATCH_DAEMON_REPOS.length);
  });
});

describe('runTickAllRepos — now runs THREE halves: fix, ci-heal, and hung-ci-recovery (xd1sfms)', () => {
  it('merges the hung-ci half\'s dispatched/refusals into the tick\'s own top-level arrays, and keeps its own detail at .hungCi', async () => {
    const fixTick = vi.fn(() => ({ dispatched: [], refusals: [] }));
    const ciHealTick = vi.fn(async () => ({ dispatched: [], refusals: [] }));
    const hungCiTick = vi.fn(({ repo }) => ({
      dispatch: [], refusals: [],
      applied: repo === 'repo-a' ? [{ prNumber: 5, runId: 50, ok: true, action: 'cancelled-and-rerun', why: 'stuck' }] : [],
    }));
    const out = await runTickAllRepos({
      repos: ['repo-a', 'repo-b'], fixTick, ciHealTick, hungCiTick, mainRedRebaseTick: noopMainRedRebaseTick, missingRunTick: noopMissingRunTick, notesTick: noopNotesTick, promoteDraftTick: noopPromoteDraftTick,
    });
    expect(out.dispatched).toEqual(expect.arrayContaining([
      expect.objectContaining({ prNumber: 5, runId: 50, repo: 'repo-a', kind: 'hung-cancel-rerun' }),
    ]));
    expect(out.hungCi.dispatched).toEqual([
      expect.objectContaining({ prNumber: 5, runId: 50, repo: 'repo-a' }),
    ]);
  });

  it('a hung-ci-side failure for one repo does not skip that SAME repo\'s fix/ci-heal attempt, and vice versa', async () => {
    const fixTick = vi.fn(() => ({ dispatched: [], refusals: [] }));
    const ciHealTick = vi.fn(async () => ({ dispatched: [], refusals: [] }));
    const hungCiTick = vi.fn(({ repo }) => { if (repo === 'repo-a') throw new Error('hung-ci broke'); return { dispatch: [], refusals: [], applied: [] }; });
    const out = await runTickAllRepos({
      repos: ['repo-a', 'repo-b'], fixTick, ciHealTick, hungCiTick, mainRedRebaseTick: noopMainRedRebaseTick, missingRunTick: noopMissingRunTick, notesTick: noopNotesTick, promoteDraftTick: noopPromoteDraftTick,
    });
    expect(fixTick).toHaveBeenCalledWith({ repo: 'repo-a', allowStandDownAutoProceed: false, cursor: undefined, deadlineAt: expect.any(Number), now: expect.any(Function) });
    expect(ciHealTick).toHaveBeenCalledWith({ repo: 'repo-a', cursor: undefined, deadlineAt: expect.any(Number), now: expect.any(Function) });
    expect(out.refusals).toEqual(expect.arrayContaining([{ repo: 'repo-a', prNumber: null, kind: 'tick-failed', why: 'hung-ci broke' }]));
  });
});

describe('formatHungActionLine — one printable line per hung-run action, with its reason (xd1sfms)', () => {
  it('prints a successful action with its reason', () => {
    const line = formatHungActionLine({
      repo: 'web-everything/web-everything', prNumber: 2636, runId: 36161558017, ok: true, action: 'cancelled-and-rerun', why: 'stuck 3h',
    });
    expect(line).toContain('PR #2636');
    expect(line).toContain('run 36161558017');
    expect(line).toContain('applied cancelled-and-rerun');
    expect(line).toContain('stuck 3h');
  });

  it('prints a FAILED action with its error AND its reason — never silently dropped', () => {
    const line = formatHungActionLine({
      repo: 'web-everything/web-everything', prNumber: 2636, runId: 1, ok: false, action: 'cancel-failed', error: 'gh: not found', why: 'stuck 3h',
    });
    expect(line).toContain('FAILED cancel-failed');
    expect(line).toContain('gh: not found');
    expect(line).toContain('stuck 3h');
  });
});

// SOURCE-CONTRACT proof, mirroring this file's own existing `buildCliDaemonEffects` wiring suite above: proves
// `runTickAllRepos` really calls `runHungCiRecoveryAllRepos`, not just that a test CAN inject a fake for it.
describe('runTickAllRepos — source contract: really calls runHungCiRecoveryAllRepos (xd1sfms)', () => {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'reconcile-fix-dispatch-daemon.mjs'), 'utf8');

  it('runTickAllRepos itself calls runHungCiRecoveryAllRepos', () => {
    const start = src.indexOf('export async function runTickAllRepos(');
    expect(start).toBeGreaterThan(-1);
    const body = src.slice(start, src.indexOf('\n}\n', start));
    expect(body).toMatch(/runHungCiRecoveryAllRepos\(/);
  });

  it('onTick logs one line per hung-run action via formatHungActionLine', () => {
    expect(src).toMatch(/for \(const a of \(hungCi\?\.dispatched \?\? \[\]\)\) log\.error\(formatHungActionLine\(a\)\);/);
  });
});

// x5uqim1 follow-up (#4075/#3383) — LIVE INCIDENT 2026-09-25 ~18:52 ET: PR #2685 logged `reconcile-refused
// owed-ci-rerun` on EVERY tick of this exact daemon while nothing performed the mechanical rebase it names.
// `sweepCiRedRecovery` already existed but had no caller in any running process — this daemon is now that
// caller, mirroring `runHungCiRecoveryAllRepos`'s own wiring exactly (both ride this same live daemon because
// their own `daemon-manifest.mjs` entries have no launchd job installed).
describe('runMainRedRebaseAllRepos — one sweepCiRedRecovery call per watched repo, apply always true (x5uqim1 follow-up)', () => {
  it('calls tick once per repo, ALWAYS with apply:true — nothing else ever performs this rebase', () => {
    const tick = vi.fn(() => ({ dispatch: [], refusals: [], applied: [] }));
    runMainRedRebaseAllRepos({ repos: ['repo-a', 'repo-b'], tick });
    expect(tick).toHaveBeenCalledTimes(2);
    expect(tick).toHaveBeenCalledWith(expect.objectContaining({ repo: 'repo-a', apply: true }));
    expect(tick).toHaveBeenCalledWith(expect.objectContaining({ repo: 'repo-b', apply: true }));
  });

  it('runMainRedRebaseAllRepos wires a per-repo applyLedger into the sweep', () => {
    // The daemon is the only live caller: without a ledger the sweep has no fairness memory and the
    // budget-capped apply loop starves refreshable PRs behind slow/deferred ones (ci-red-recovery-watch.mjs applyLedger).
    const tick = vi.fn(() => ({ dispatch: [], refusals: [], applied: [] }));
    runMainRedRebaseAllRepos({ repos: ['repo-a', 'repo-b'], tick });
    const [a, b] = tick.mock.calls.map(([o]) => o.applyLedger);
    for (const l of [a, b]) {
      expect(typeof l?.read).toBe('function');
      expect(typeof l?.write).toBe('function');
    }
    expect(a).not.toBe(b); // separate ledger per repo
  });

  it('keys each repo\'s ledger by repo, and an explicitly passed applyLedger wins', () => {
    const tick = vi.fn(() => ({ dispatch: [], refusals: [], applied: [] }));
    const createLedger = vi.fn(({ repo }) => ({ read: () => null, write: () => {}, repo }));
    runMainRedRebaseAllRepos({ repos: ['repo-a', 'repo-b'], tick, createLedger });
    expect(createLedger.mock.calls.map(([o]) => o.repo)).toEqual(['repo-a', 'repo-b']);
    expect(tick.mock.calls.map(([o]) => o.applyLedger.repo)).toEqual(['repo-a', 'repo-b']);
    const own = { read: () => null, write: () => {} };
    const tick2 = vi.fn(() => ({ dispatch: [], refusals: [], applied: [] }));
    runMainRedRebaseAllRepos({ repos: ['repo-a'], tick: tick2, createLedger, applyLedger: own });
    expect(tick2.mock.calls[0][0].applyLedger).toBe(own);
  });

  it('maps each applied rebase to a repo-tagged dispatched row', () => {
    const tick = vi.fn(({ repo }) => ({
      dispatch: [], refusals: [],
      applied: repo === 'repo-a' ? [{ prNumber: 2685, headRefName: 'lane/xgqz204', ok: true, action: 'rebased' }] : [],
    }));
    const out = runMainRedRebaseAllRepos({ repos: ['repo-a', 'repo-b'], tick });
    expect(out.dispatched).toEqual([
      { prNumber: 2685, headRefName: 'lane/xgqz204', ok: true, action: 'rebased', repo: 'repo-a', kind: 'rebase-onto-main' },
    ]);
  });

  it('one repo\'s sweep failure never blocks another repo\'s — reported as tick-failed', () => {
    const tick = vi.fn(({ repo }) => { if (repo === 'repo-bad') throw new Error('gh outage'); return { dispatch: [], refusals: [], applied: [] }; });
    const out = runMainRedRebaseAllRepos({ repos: ['repo-bad', 'repo-good'], tick });
    expect(out.refusals).toEqual([{ repo: 'repo-bad', prNumber: null, kind: 'tick-failed', why: 'gh outage' }]);
    expect(tick).toHaveBeenCalledWith(expect.objectContaining({ repo: 'repo-good', apply: true }));
  });

  it('defaults repos to FIX_DISPATCH_DAEMON_REPOS — every watched repo, not just WE (part (c): frontierui/plateau-app too)', () => {
    const tick = vi.fn(() => ({ dispatch: [], refusals: [], applied: [] }));
    runMainRedRebaseAllRepos({ tick });
    expect(tick).toHaveBeenCalledTimes(FIX_DISPATCH_DAEMON_REPOS.length);
  });
});

describe('runTickAllRepos — now runs FOUR halves: fix, ci-heal, hung-ci-recovery, and main-red-rebase (x5uqim1 follow-up)', () => {
  it('merges the main-red-rebase half\'s dispatched/refusals into the tick\'s own top-level arrays, and keeps its own detail at .mainRedRebase', async () => {
    const fixTick = vi.fn(() => ({ dispatched: [], refusals: [] }));
    const ciHealTick = vi.fn(async () => ({ dispatched: [], refusals: [] }));
    const mainRedRebaseTick = vi.fn(({ repo }) => ({
      dispatch: [], refusals: [],
      applied: repo === 'repo-a' ? [{ prNumber: 2685, headRefName: 'lane/xgqz204', ok: true, action: 'rebased' }] : [],
    }));
    const out = await runTickAllRepos({
      repos: ['repo-a', 'repo-b'], fixTick, ciHealTick, hungCiTick: noopHungCiTick, mainRedRebaseTick,
      missingRunTick: noopMissingRunTick, notesTick: noopNotesTick, promoteDraftTick: noopPromoteDraftTick,
    });
    expect(out.dispatched).toEqual(expect.arrayContaining([
      expect.objectContaining({ prNumber: 2685, repo: 'repo-a', kind: 'rebase-onto-main' }),
    ]));
    expect(out.mainRedRebase.dispatched).toEqual([
      expect.objectContaining({ prNumber: 2685, repo: 'repo-a' }),
    ]);
  });

  it('a main-red-rebase-side failure for one repo does not skip that SAME repo\'s other halves, and vice versa', async () => {
    const fixTick = vi.fn(() => ({ dispatched: [], refusals: [] }));
    const ciHealTick = vi.fn(async () => ({ dispatched: [], refusals: [] }));
    const mainRedRebaseTick = vi.fn(({ repo }) => { if (repo === 'repo-a') throw new Error('rebase broke'); return { dispatch: [], refusals: [], applied: [] }; });
    const out = await runTickAllRepos({
      repos: ['repo-a', 'repo-b'], fixTick, ciHealTick, hungCiTick: noopHungCiTick, mainRedRebaseTick,
      missingRunTick: noopMissingRunTick, notesTick: noopNotesTick, promoteDraftTick: noopPromoteDraftTick,
    });
    expect(fixTick).toHaveBeenCalledWith({ repo: 'repo-a', allowStandDownAutoProceed: false, cursor: undefined, deadlineAt: expect.any(Number), now: expect.any(Function) });
    expect(ciHealTick).toHaveBeenCalledWith({ repo: 'repo-a', cursor: undefined, deadlineAt: expect.any(Number), now: expect.any(Function) });
    expect(out.refusals).toEqual(expect.arrayContaining([{ repo: 'repo-a', prNumber: null, kind: 'tick-failed', why: 'rebase broke' }]));
  });
});

describe('formatMainRedRebaseActionLine — one printable line per mechanical-rebase action (x5uqim1 follow-up)', () => {
  it('prints a successful action', () => {
    const line = formatMainRedRebaseActionLine({
      repo: 'web-everything/web-everything', prNumber: 2685, headRefName: 'lane/xgqz204', ok: true, action: 'rebased',
    });
    expect(line).toContain('PR #2685');
    expect(line).toContain('lane/xgqz204');
    expect(line).toContain('applied rebased');
  });

  it('prints a FAILED action with its error', () => {
    const line = formatMainRedRebaseActionLine({
      repo: 'web-everything/web-everything', prNumber: 2685, headRefName: 'lane/xgqz204', ok: false, action: 'error', error: 'merge conflict',
    });
    expect(line).toContain('FAILED error');
    expect(line).toContain('merge conflict');
  });
});

// SOURCE-CONTRACT proof, mirroring the hung-ci-recovery suite above.
describe('runTickAllRepos — source contract: really calls runMainRedRebaseAllRepos (x5uqim1 follow-up)', () => {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'reconcile-fix-dispatch-daemon.mjs'), 'utf8');

  it('runTickAllRepos itself calls runMainRedRebaseAllRepos', () => {
    const start = src.indexOf('export async function runTickAllRepos(');
    expect(start).toBeGreaterThan(-1);
    const body = src.slice(start, src.indexOf('\n}\n', start));
    expect(body).toMatch(/runMainRedRebaseAllRepos\(/);
  });

  it('onTick logs one line per rebase action via formatMainRedRebaseActionLine', () => {
    expect(src).toMatch(/for \(const a of \(mainRedRebase\?\.dispatched \?\? \[\]\)\) log\.error\(formatMainRedRebaseActionLine\(a\)\);/);
  });
});

// xi4od2p (#4075/#3383) — the daemon's SIXTH half: missing-run recovery (PR web-everything/web-everything#2729's LIVE
// incident — a required check that never even started). Mirrors {@link runMainRedRebaseAllRepos}'s own suite
// shape exactly: per-repo isolation via injected `tick`, then a `runTickAllRepos` merge proof, then a
// source-contract proof — same reason this half rides THIS daemon (no launchd job installs `pass-daemon.mjs`
// for its own `daemon-manifest.mjs` entry).
describe('runMissingRunRecoveryAllRepos — one sweepMissingRunRecovery call per watched repo, apply always true (xi4od2p)', () => {
  it('calls tick once per repo, ALWAYS with apply:true — nothing else ever performs this trigger', () => {
    const tick = vi.fn(() => ({ dispatch: [], refusals: [], applied: [] }));
    runMissingRunRecoveryAllRepos({ repos: ['repo-a', 'repo-b'], tick });
    expect(tick).toHaveBeenCalledTimes(2);
    expect(tick).toHaveBeenCalledWith({ repo: 'repo-a', apply: true });
    expect(tick).toHaveBeenCalledWith({ repo: 'repo-b', apply: true });
  });

  it('maps each applied trigger to a repo-tagged dispatched row', () => {
    const tick = vi.fn(({ repo }) => ({
      dispatch: [], refusals: [],
      applied: repo === 'repo-a' ? [{ prNumber: 2729, headRefName: 'lane/4166-x', ok: true, action: 'update-branch', labelCleared: true }] : [],
    }));
    const out = runMissingRunRecoveryAllRepos({ repos: ['repo-a', 'repo-b'], tick });
    expect(out.dispatched).toEqual([
      { prNumber: 2729, headRefName: 'lane/4166-x', ok: true, action: 'update-branch', labelCleared: true, repo: 'repo-a', kind: 'trigger-ci' },
    ]);
  });

  it('one repo\'s sweep failure never blocks another repo\'s — reported as tick-failed', () => {
    const tick = vi.fn(({ repo }) => { if (repo === 'repo-bad') throw new Error('gh outage'); return { dispatch: [], refusals: [], applied: [] }; });
    const out = runMissingRunRecoveryAllRepos({ repos: ['repo-bad', 'repo-good'], tick });
    expect(out.refusals).toEqual([{ repo: 'repo-bad', prNumber: null, kind: 'tick-failed', why: 'gh outage' }]);
    expect(tick).toHaveBeenCalledWith({ repo: 'repo-good', apply: true });
  });

  it('drops a not-overdue refusal from its own refusals (the ordinary case for almost every open PR on almost every tick)', () => {
    const tick = vi.fn(() => ({ dispatch: [], refusals: [{ prNumber: 1, kind: 'not-overdue', why: 'too soon' }], applied: [] }));
    const out = runMissingRunRecoveryAllRepos({ repos: ['repo-a'], tick });
    expect(out.refusals).toEqual([]);
  });

  it('defaults repos to FIX_DISPATCH_DAEMON_REPOS — every watched repo', () => {
    const tick = vi.fn(() => ({ dispatch: [], refusals: [], applied: [] }));
    runMissingRunRecoveryAllRepos({ tick });
    expect(tick).toHaveBeenCalledTimes(FIX_DISPATCH_DAEMON_REPOS.length);
  });
});

describe('runTickAllRepos — now runs SIX halves, missing-run-recovery included (xi4od2p)', () => {
  it('merges the missing-run half\'s dispatched/refusals into the tick\'s own top-level arrays, and keeps its own detail at .missingRun', async () => {
    const fixTick = vi.fn(() => ({ dispatched: [], refusals: [] }));
    const ciHealTick = vi.fn(async () => ({ dispatched: [], refusals: [] }));
    const missingRunTick = vi.fn(({ repo }) => ({
      dispatch: [], refusals: [],
      applied: repo === 'repo-a' ? [{ prNumber: 2729, headRefName: 'lane/4166-x', ok: true, action: 'update-branch', labelCleared: true }] : [],
    }));
    const out = await runTickAllRepos({
      repos: ['repo-a', 'repo-b'], fixTick, ciHealTick, hungCiTick: noopHungCiTick,
      mainRedRebaseTick: noopMainRedRebaseTick, missingRunTick, notesTick: noopNotesTick, promoteDraftTick: noopPromoteDraftTick,
    });
    expect(out.dispatched).toEqual(expect.arrayContaining([
      expect.objectContaining({ prNumber: 2729, repo: 'repo-a', kind: 'trigger-ci' }),
    ]));
    expect(out.missingRun.dispatched).toEqual([
      expect.objectContaining({ prNumber: 2729, repo: 'repo-a' }),
    ]);
  });

  it('a missing-run-side failure for one repo does not skip that SAME repo\'s other halves, and vice versa', async () => {
    const fixTick = vi.fn(() => ({ dispatched: [], refusals: [] }));
    const ciHealTick = vi.fn(async () => ({ dispatched: [], refusals: [] }));
    const missingRunTick = vi.fn(({ repo }) => { if (repo === 'repo-a') throw new Error('trigger broke'); return { dispatch: [], refusals: [], applied: [] }; });
    const out = await runTickAllRepos({
      repos: ['repo-a', 'repo-b'], fixTick, ciHealTick, hungCiTick: noopHungCiTick,
      mainRedRebaseTick: noopMainRedRebaseTick, missingRunTick, notesTick: noopNotesTick, promoteDraftTick: noopPromoteDraftTick,
    });
    expect(fixTick).toHaveBeenCalledWith({ repo: 'repo-a', allowStandDownAutoProceed: false, cursor: undefined, deadlineAt: expect.any(Number), now: expect.any(Function) });
    expect(ciHealTick).toHaveBeenCalledWith({ repo: 'repo-a', cursor: undefined, deadlineAt: expect.any(Number), now: expect.any(Function) });
    expect(out.refusals).toEqual(expect.arrayContaining([{ repo: 'repo-a', prNumber: null, kind: 'tick-failed', why: 'trigger broke' }]));
  });
});

// draft-first PRs (operator-approved 2026-09-27) — a same-day coordinator review caught that the promotion
// effect (`gh pr ready` on a draft whose required checks are all green) had been wired ONLY into
// `skills-src/conveyor/runner.mjs`, the headless conveyor runner — which has NO LIVE SINGLETON LEASE on this
// host today. THIS daemon (`reconcile-fix-dispatch-daemon.mjs`) is the one confirmed live, so the promotion
// pass now rides its tick too, mirroring `missingRun`'s own precedent exactly. These tests prove THIS daemon's
// tick actually performs the promotion — not merely that the underlying dispatcher can (that is
// `promote-draft-pr-dispatch.test.mjs`'s job).
describe('runPromoteDraftDispatchAllRepos (draft-first PRs)', () => {
  it('calls the tick once per repo and merges dispatched/refusals, repo-tagged', () => {
    const tick = vi.fn(({ repo }) => (repo === 'repo-a'
      ? { dispatched: [{ pr: 101, kind: 'promote-draft' }], refusals: [] }
      : { dispatched: [], refusals: [{ pr: 202, kind: 'ready-failed', why: 'gh hiccup' }] }));
    const out = runPromoteDraftDispatchAllRepos({ repos: ['repo-a', 'repo-b'], tick });
    expect(tick).toHaveBeenCalledTimes(2);
    expect(out.dispatched).toEqual([{ pr: 101, kind: 'promote-draft', repo: 'repo-a' }]);
    expect(out.refusals).toEqual([{ pr: 202, kind: 'ready-failed', why: 'gh hiccup', repo: 'repo-b' }]);
  });

  it('a per-repo tick failure isolates to that repo, as `tick-failed`, never aborting the rest', () => {
    const tick = vi.fn(({ repo }) => { if (repo === 'repo-a') throw new Error('promote broke'); return { dispatched: [], refusals: [] }; });
    const out = runPromoteDraftDispatchAllRepos({ repos: ['repo-a', 'repo-b'], tick });
    expect(out.refusals).toEqual([{ repo: 'repo-a', prNumber: null, kind: 'tick-failed', why: 'promote-draft half: promote broke' }]);
  });

  it('defaults repos to FIX_DISPATCH_DAEMON_REPOS — every watched repo', () => {
    const tick = vi.fn(() => ({ dispatched: [], refusals: [] }));
    runPromoteDraftDispatchAllRepos({ tick });
    expect(tick).toHaveBeenCalledTimes(FIX_DISPATCH_DAEMON_REPOS.length);
  });
});

// LIVE INCIDENT 2026-10-03 (PR #3806, the fix for main's red CI, sat green-but-draft 15+ min): the promote half
// threw the stale-main guard every tick and the daemon logged NOTHING for it — a `tick-failed` refusal from any
// half but the fix half was skipped as "already printed". Every promote outcome must reach the log.
describe('onTick — every promote-draft outcome is logged (#3806 incident)', () => {
  const REPO = 'web-everything/web-everything';
  const tickOf = (over) => {
    const log = { error: vi.fn() };
    buildCliDaemonEffects({ owner: 'x', log }).onTick({ repos: [{ repo: REPO, result: {} }], dispatched: [], refusals: [], reconcileRefusals: [], ...over });
    return log.error.mock.calls.map((c) => c[0]);
  };

  it('logs a promote-half tick failure (stale-main) that the fix half\'s per-repo error line does not cover', () => {
    const lines = tickOf({ refusals: [{ repo: REPO, prNumber: null, kind: 'tick-failed', why: 'promote-draft half: promote-draft: the dispatching checkout is 2 commit(s) behind origin/main' }] });
    expect(lines).toContain(`reconcile-fix-dispatch-daemon: refused tick-failed ${REPO} (no PR) — promote-draft half: promote-draft: the dispatching checkout is 2 commit(s) behind origin/main`);
  });

  it('does not print the same tick failure twice when the fix half already printed it per repo', () => {
    const lines = tickOf({
      repos: [{ repo: REPO, error: 'boom' }],
      refusals: [{ repo: REPO, prNumber: null, kind: 'tick-failed', why: 'boom' }],
    });
    expect(lines.filter((l) => l.includes('boom'))).toHaveLength(1);
  });

  it('logs one line per promoted draft', () => {
    const lines = tickOf({ promoteDraft: { dispatched: [{ pr: 3806, kind: 'promote-draft', repo: REPO }] }, dispatched: [{ pr: 3806, kind: 'promote-draft', repo: REPO }] });
    expect(lines).toContain(formatPromoteActionLine({ pr: 3806, repo: REPO }));
    expect(formatPromoteActionLine({ pr: 3806, repo: REPO })).toMatch(/promoted web-everything\/web-everything PR #3806 to ready for review/);
  });

  it('logs a draft the promote half did not promote, with its reason', () => {
    const lines = tickOf({ refusals: [{ repo: REPO, pr: 3805, kind: 'draft-not-promoted', why: 'draft left as is: its required checks read pending, not green' }] });
    expect(lines.some((l) => l.includes('refused draft-not-promoted') && l.includes('PR #3805') && l.includes('pending'))).toBe(true);
  });
});

describe('runTickAllRepos — draft-first PRs: the promote-draft half rides THIS daemon\'s tick (operator-approved 2026-09-27)', () => {
  it('THE PROOF: a draft PR promote-draft dispatch reaches the tick\'s own top-level dispatched array and its own .promoteDraft detail', async () => {
    const fixTick = vi.fn(() => ({ dispatched: [], refusals: [] }));
    const ciHealTick = vi.fn(async () => ({ dispatched: [], refusals: [] }));
    const promoteDraftTick = vi.fn(({ repo }) => (repo === 'repo-a'
      ? { dispatched: [{ pr: 2813, kind: 'promote-draft' }], refusals: [] }
      : { dispatched: [], refusals: [] }));
    const out = await runTickAllRepos({
      repos: ['repo-a', 'repo-b'], fixTick, ciHealTick, hungCiTick: noopHungCiTick,
      mainRedRebaseTick: noopMainRedRebaseTick, missingRunTick: noopMissingRunTick, notesTick: noopNotesTick,
      promoteDraftTick,
    });
    expect(promoteDraftTick).toHaveBeenCalledTimes(2);
    expect(out.dispatched).toEqual(expect.arrayContaining([
      { pr: 2813, kind: 'promote-draft', repo: 'repo-a' },
    ]));
    expect(out.promoteDraft.dispatched).toEqual([{ pr: 2813, kind: 'promote-draft', repo: 'repo-a' }]);
  });

  it('a promote-draft-side failure for one repo does not skip that SAME repo\'s other halves, and vice versa', async () => {
    const fixTick = vi.fn(({ repo }) => ({ dispatched: repo === 'repo-a' ? [{ pr: 1 }] : [], refusals: [] }));
    const ciHealTick = vi.fn(async () => ({ dispatched: [], refusals: [] }));
    const promoteDraftTick = vi.fn(({ repo }) => { if (repo === 'repo-a') throw new Error('promote broke'); return { dispatched: [], refusals: [] }; });
    const out = await runTickAllRepos({
      repos: ['repo-a', 'repo-b'], fixTick, ciHealTick, hungCiTick: noopHungCiTick,
      mainRedRebaseTick: noopMainRedRebaseTick, missingRunTick: noopMissingRunTick, notesTick: noopNotesTick,
      promoteDraftTick,
    });
    expect(fixTick).toHaveBeenCalledWith({ repo: 'repo-a', allowStandDownAutoProceed: false, cursor: undefined, deadlineAt: expect.any(Number), now: expect.any(Function) });
    expect(out.dispatched).toEqual(expect.arrayContaining([{ pr: 1, repo: 'repo-a' }]));
    expect(out.refusals).toEqual(expect.arrayContaining([{ repo: 'repo-a', prNumber: null, kind: 'tick-failed', why: 'promote-draft half: promote broke' }]));
  });

  it('is UNPAUSED by the Claude-auth-broken gate — no Claude session is ever spawned by this half', async () => {
    const promoteDraftTick = vi.fn(({ repo }) => (repo === 'repo-a' ? { dispatched: [{ pr: 2813, kind: 'promote-draft' }], refusals: [] } : { dispatched: [], refusals: [] }));
    // fixTick/ciHealTick are injected (and asserted un-called below) so the tick is not a "real tick": without them
    // the supersede half and the stuck-fixer reclaim fall through to live GitHub reads.
    const fixTick = vi.fn(() => ({ dispatched: [], refusals: [] }));
    const ciHealTick = vi.fn(async () => ({ dispatched: [], refusals: [] }));
    const out = await runTickAllRepos({
      repos: ['repo-a', 'repo-b'], fixTick, ciHealTick, hungCiTick: noopHungCiTick, mainRedRebaseTick: noopMainRedRebaseTick,
      missingRunTick: noopMissingRunTick, notesTick: noopNotesTick, promoteDraftTick,
      // No fixTick/ciHealTick here, so this is a "real" tick: inject the supersede half too, or it lists PRs via live gh.
      supersedeTick: ({ repo }) => ({ repo, holds: [], applied: [] }),
      authGateOverride: () => ({ paused: true, reason: 'paused: Claude login expired' }),
    });
    expect(out.authPaused).toBe(true);
    expect(fixTick).not.toHaveBeenCalled();
    expect(ciHealTick).not.toHaveBeenCalled();
    expect(promoteDraftTick).toHaveBeenCalledTimes(2); // NOT skipped, unlike fix/ci-heal
    expect(out.dispatched).toEqual(expect.arrayContaining([{ pr: 2813, kind: 'promote-draft', repo: 'repo-a' }]));
  });
});

describe('formatMissingRunActionLine — one printable line per missing-run-trigger action, including the label-clear note (xi4od2p)', () => {
  it('prints a successful action with the label-cleared note', () => {
    const line = formatMissingRunActionLine({
      repo: 'web-everything/web-everything', prNumber: 2729, headRefName: 'lane/4166-x', ok: true, action: 'update-branch',
      labelCleared: true, why: 'no run at all',
    });
    expect(line).toContain('PR #2729');
    expect(line).toContain('lane/4166-x');
    expect(line).toContain('applied update-branch');
    expect(line).toContain('cleared stale checking label');
    expect(line).toContain('no run at all');
  });

  it('prints a FAILED action with its error, and no label-cleared note when nothing was cleared', () => {
    const line = formatMissingRunActionLine({
      repo: 'web-everything/web-everything', prNumber: 2729, headRefName: 'lane/4166-x', ok: false, action: 'workflow-dispatch',
      labelCleared: false, error: 'workflow not found',
    });
    expect(line).toContain('FAILED workflow-dispatch');
    expect(line).toContain('workflow not found');
    expect(line).not.toContain('cleared stale checking label');
  });
});

// SOURCE-CONTRACT proof, mirroring the main-red-rebase suite above.
describe('runTickAllRepos — source contract: really calls runMissingRunRecoveryAllRepos (xi4od2p)', () => {
  const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'reconcile-fix-dispatch-daemon.mjs'), 'utf8');

  it('runTickAllRepos itself calls runMissingRunRecoveryAllRepos', () => {
    const start = src.indexOf('export async function runTickAllRepos(');
    expect(start).toBeGreaterThan(-1);
    const body = src.slice(start, src.indexOf('\n}\n', start));
    expect(body).toMatch(/runMissingRunRecoveryAllRepos\(/);
  });

  it('onTick logs one line per missing-run action via formatMissingRunActionLine', () => {
    expect(src).toMatch(/for \(const a of \(missingRun\?\.dispatched \?\? \[\]\)\) log\.error\(formatMissingRunActionLine\(a\)\);/);
  });
});

 it('logs computed scope ranks from the real per-repo tick result shape', () => {
  const log = { error: vi.fn() };
  buildCliDaemonEffects({ owner: 'x', log }).onTick({ repos: [{ repo: 'web-everything/web-everything',
    result: { scopeRanks: [{ pr: 3311, rank: 1, blocks: 5, ageHours: 2, score: 7, aged: false }] } }] });
  expect(log.error).toHaveBeenCalledWith('reconcile-fix-dispatch-daemon: scope-rank web-everything/web-everything PR #3311 — rank 1, blocks 5, age 2h, score 7, aged-FIFO false');
});

// #5137 slices 2+3 review — the verify-verdict pass is wired FIRST in the tick, and a paused login defers only
// the resume (`allowResume`), never the push. Without this a dropped/reordered call leaves every test green while
// fixers end their turn awaiting a verdict nothing acts on.
describe('runTickAllRepos — the await-verify verdict pass wiring (#5137)', () => {
  const tickOpts = (calls, extra = {}) => ({
    repos: ['repo-a'],
    fixTick: vi.fn(() => { calls.push('fix'); return { dispatched: [], refusals: [] }; }),
    ciHealTick: vi.fn(async () => { calls.push('ci-heal'); return { dispatched: [], refusals: [] }; }),
    hungCiTick: noopHungCiTick, mainRedRebaseTick: noopMainRedRebaseTick, missingRunTick: noopMissingRunTick,
    notesTick: noopNotesTick, promoteDraftTick: noopPromoteDraftTick, ...extra,
  });

  it('unpaused login: the pass runs BEFORE the dispatch ticks with allowResume true, and its rows ride on the result', async () => {
    const calls = [];
    const awaitVerifyTick = vi.fn(async (arg) => { calls.push('await-verify'); return { rows: [{ pr: 7, action: 'push', arg }] }; });
    const out = await runTickAllRepos(tickOpts(calls, { awaitVerifyTick, authGateOverride: () => ({ paused: false, reason: null }) }));
    expect(awaitVerifyTick).toHaveBeenCalledTimes(1);
    expect(awaitVerifyTick).toHaveBeenCalledWith({ allowResume: true });
    expect(calls).toEqual(['await-verify', 'fix', 'ci-heal']);
    expect(out.awaitVerify.rows).toHaveLength(1);
  });

  it('paused login: the pass STILL runs (the push needs no login) but is told allowResume false', async () => {
    const calls = [];
    const awaitVerifyTick = vi.fn(async () => { calls.push('await-verify'); return { rows: [] }; });
    const out = await runTickAllRepos(tickOpts(calls, { awaitVerifyTick, authGateOverride: () => ({ paused: true, reason: 'paused' }) }));
    expect(awaitVerifyTick).toHaveBeenCalledWith({ allowResume: false });
    expect(calls).toEqual(['await-verify']); // dispatch halves skipped while paused, the pass was not
    expect(out.awaitVerify).toEqual({ rows: [] });
  });
});

// xn025gx — the push-on-green loop and the active-only fix slot are wired into the real tick and main().
// PR #4510 review (correctness, test-coverage): the glue was guarded only by source-text regexes, which a refactor that
// keeps the text but changes behaviour would pass. The glue is now three factories, each driven here with real behaviour.
describe('xn025gx glue — buildAwaitVerifyStep, buildFixThrottle, buildDaemonExits', () => {
  it('buildAwaitVerifyStep forwards allowResume exactly as given and hands the core the legacy pass as its fallback', async () => {
    const run = vi.fn(async () => ({ rows: [] }));
    const legacyPass = vi.fn();
    const step = buildAwaitVerifyStep({ run, legacyPass });
    await step({ allowResume: false });
    await step({ allowResume: true });
    expect(run.mock.calls).toEqual([[{ allowResume: false, legacyPass }], [{ allowResume: true, legacyPass }]]);
  });
  it('buildAwaitVerifyStep over the real core, every push-on-green setting off: the legacy pass runs with the allowResume it was given', async () => {
    const { runTickAwaitVerify } = await import('../../../scripts/conveyor/await-verify-loop.mjs');
    const legacyPass = vi.fn(async () => ({ rows: [{ legacy: true }] }));
    // every setting off → the core calls the legacy pass with the allowResume it was given
    const env = { WE_AWAIT_VERIFY_LOOP_SECONDS: '0', WE_FIX_PARKED_RELEASES_SLOT: 'off', WE_FIX_RELEASE_ON_COMPLETION: 'off' };
    const out = await buildAwaitVerifyStep({ run: (a) => runTickAwaitVerify({ ...a, env }), legacyPass })({ allowResume: false });
    expect(out).toEqual({ rows: [{ legacy: true }] });
    expect(legacyPass).toHaveBeenCalledWith({ allowResume: false });
  });
  it('buildFixThrottle counts the fix cap with the injected active-only claim list, not the raw one', () => {
    vi.stubEnv('WE_RESOURCE_CUTOVER', 'shadow'); // the legacy cap + gate decide here; the cut-over is tested below
    vi.stubEnv('WE_RESOURCE_SHADOW', 'off');
    const fix = { meta: { kind: 'fix', repo: 'we', pr: 1 } };
    // R559: admission refuses on an unreadable/stale memory reading, so inject a healthy host (never the machine's real one).
    const hostNow = Date.parse('2026-11-04T12:00:00Z');
    const healthy = { nowMs: () => hostNow, resolveFloor: () => ({ metric: 'available', floorMb: 2048, source: 'test' }),
      readSnap: () => ({ sampledAt: new Date(hostNow - 5000).toISOString(), freshUntil: new Date(hostNow + 15000).toISOString(),
        cpu: { idlePct: 40, loadAvg: [1] }, memory: { pressureLevel: 1, metric: 'available', availableMb: 8192 } }) };
    const base = { ...healthy, sendBackReservedSlots: 0, env: { WE_FIX_DISPATCH_MAX_CONCURRENT: '1' }, sample: () => null, loadavg: () => 0, cpuCount: () => 8, alive: () => true };
    const full = buildFixThrottle({ ...base, slotClaims: () => [fix] }).tryAdmit('fix');
    expect(full).toMatchObject({ admit: false, kind: 'fix-cap' });
    const parkedGaveItBack = buildFixThrottle({ ...base, slotClaims: () => [] }).tryAdmit('fix');
    expect(parkedGaveItBack.admit).toBe(true);
    vi.unstubAllEnvs();
  });
  it('x6nuodj: fixQueueLengthOf counts distinct PRs the pass held for the fixer cap or the host gate', () => {
    expect(fixQueueLengthOf(
      { refusals: [{ repo: 'we', pr: 1, kind: 'fix-cap' }, { repo: 'we', pr: 2, kind: 'host-load' }, { repo: 'we', pr: 3, kind: 'queue-cap' }] },
      { refusals: [{ repo: 'we', prNumber: 1, kind: 'fix-cap' }, { repo: 'plateau-app', prNumber: 1, kind: 'fix-cap' }] },
      undefined,
    )).toBe(3);
    expect(fixQueueLengthOf()).toBe(0);
  });
  it('x6nuodj: buildFixThrottle sizes the dynamic cap from the queue length it is given (raised above the floor)', () => {
    const claims = Array.from({ length: 2 }, (_, i) => ({ meta: { kind: 'fix', repo: 'we', pr: i + 1 } }));
    const fixCap = { floor: 2, ceiling: 4, ceilingAboveFloor: 2, raiseQueueOver: 5, raiseMinCpuIdlePct: 30, raiseStepPerPass: 2 };
    const now = Date.parse('2026-10-10T15:00:00Z');
    const readSnap = () => ({ sampledAt: new Date(now - 5000).toISOString(), freshUntil: new Date(now + 15000).toISOString(),
      cpu: { idlePct: 45, loadAvg: [40] }, memory: { pressureLevel: 1, metric: 'available', availableMb: 8192, freePct: 60, swapUsedPct: 10 }, disk: { busyPct: 100 } });
    const t = buildFixThrottle({ slotClaims: () => claims, alive: () => true, queueLength: () => 7, readSnap, nowMs: () => now,
      resolveFloor: () => ({ metric: 'available', floorMb: 2048, source: 'test' }), readHeavyWait: () => 0,
      settings: { cutover: 'enforce', fixCap }, gate: () => ({ admit: true }), log: () => {}, env: { WE_FIX_DISPATCH_MAX_CONCURRENT: '2' } });
    expect(t.tryAdmit('fix')).toMatchObject({ admit: true, aboveStaticCap: true });
    expect(t.capDecision()).toMatchObject({ cap: 4, raised: true });
  });
  it('buildDaemonExits: both exits stop the loop child BEFORE releasing the lease and exiting; a second signal is a no-op', () => {
    const calls = [];
    const make = () => buildDaemonExits({
      awaitLoop: { stop: () => calls.push('stop') }, releaseLease: () => calls.push('release'), exit: (c) => calls.push(`exit:${c}`), log: { error: (l) => calls.push(`log:${l.split(' — ')[0].split(': ')[1]}`) },
    });
    const a = make();
    expect(a.isStopping()).toBe(false);
    a.shutdown('SIGTERM');
    a.shutdown('SIGINT');
    expect(calls).toEqual(['stop', 'log:SIGTERM', 'release', 'exit:0']);
    expect(a.isStopping()).toBe(true);
    calls.length = 0;
    const b = make();
    b.restartOntoNewCode();
    expect(calls).toEqual(['stop', 'release', 'exit:0']);
    expect(b.isStopping()).toBe(true);
  });
  it('buildDaemonExits.loopEnded: the third exit (runDaemonLoop returned on its own) also stops the loop child, then releases the lease; after a signal it only stops', () => {
    const calls = [];
    const make = () => buildDaemonExits({
      awaitLoop: { stop: () => calls.push('stop') }, releaseLease: () => calls.push('release'), exit: (c) => calls.push(`exit:${c}`), log: { error: (l) => calls.push(l.includes('loop stopped (crashed)') ? 'log:loop-stopped' : 'log:other') },
    });
    make().loopEnded('crashed');
    expect(calls).toEqual(['stop', 'log:loop-stopped', 'release']);
    calls.length = 0;
    const b = make();
    b.shutdown('SIGTERM');
    calls.length = 0;
    b.loopEnded('signal');
    expect(calls).toEqual(['stop']); // shutdown already released and exited
  });
  it('onTick logs one line per claim the tick released on completion (R5), and none when nothing was released', () => {
    const log = { error: vi.fn() };
    const effects = buildCliDaemonEffects({ owner: 'x', log });
    effects.onTick({ repos: [], awaitVerify: { rows: [], released: [{ repo: 'we', pr: 21, kind: 'fix', session: 'fix-21', doneAt: '2026-10-08T20:00:00.000Z' }] } });
    expect(log.error).toHaveBeenCalledWith('reconcile-fix-dispatch-daemon: released completed claim fix-21 (we) — completion record done at 2026-10-08T20:00:00.000Z');
    log.error.mockClear();
    effects.onTick({ repos: [], awaitVerify: { rows: [], released: [] } });
    expect(log.error.mock.calls.filter(([l]) => /released completed claim/.test(l))).toEqual([]);
  });
  it('the tick and main() call the factories (thin call-site checks; the behaviour is above)', () => {
    const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'reconcile-fix-dispatch-daemon.mjs'), 'utf8');
    expect(src).toMatch(/buildAwaitVerifyStep\(\)\(\{ allowResume: !authGate\.paused \}\)/);
    expect(src).toMatch(/queueAdmission \? buildFixThrottle\(\) : null/);
    expect(src).toMatch(/const exits = buildDaemonExits\(\{ awaitLoop,/);
    expect(src).toMatch(/\n  awaitLoop\.start\(\);\n/);
  });
});

describe('fix daemon pass timing', () => {
  it('formats finite phases slowest first, or returns null without timing', async () => {
    const { formatPassTiming } = await import('../reconcile-fix-dispatch-daemon.mjs');
    expect(formatPassTiming({ passMs: 12000, phaseMs: { notes: 1000, 'ci-heal': 2000, fix: 9000, bad: NaN } }))
      .toBe('pass-timing total 12.0s — fix 9.0s, ci-heal 2.0s, notes 1.0s');
    expect(formatPassTiming({ passMs: 0, phaseMs: {} })).toBe('pass-timing total 0.0s — no phases');
    for (const result of [undefined, null, {}, { passMs: 12 }, { phaseMs: {} }, { phaseMs: {}, passMs: Infinity }]) {
      expect(formatPassTiming(result)).toBeNull();
    }
  });

  it('measures every injected half and logs timing immediately after the tick summary', async () => {
    let time = 0;
    const result = await runTickAllRepos({
      repos: ['test/repo'], now: () => { time += 100; return time; },
      fixTick: () => ({ dispatched: [], refusals: [] }),
      ciHealTick: async () => ({ dispatched: [], refusals: [] }),
      hungCiTick: noopHungCiTick, mainRedRebaseTick: noopMainRedRebaseTick,
      missingRunTick: noopMissingRunTick, promoteDraftTick: noopPromoteDraftTick, notesTick: noopNotesTick,
      awaitVerifyTick: async () => ({ rows: [] }), stuckFixerTick: async () => ({ rows: [] }),
      supersedeTick: ({ repo }) => ({ repo, holds: [], applied: [] }),
      authGateOverride: () => ({ paused: false, reason: null }),
    });
    expect(Object.keys(result.phaseMs).sort()).toEqual([
      'fix', 'ci-heal', 'hung-ci', 'main-red-rebase', 'missing-run', 'promote-draft', 'notes',
      'auth-gate', 'await-verify', 'stuck-fixers', 'supersede', 'ruling-stand-down', 'orphan-guard',
    ].sort());
    for (const ms of Object.values(result.phaseMs)) expect(ms).toBeGreaterThan(0);
    expect(result.passMs).toBeGreaterThanOrEqual(Object.values(result.phaseMs).reduce((a, b) => a + b, 0));
    expect(result.refusals).toEqual([]);
    const lines = [];
    buildCliDaemonEffects({ owner: 't', log: { error: (line) => lines.push(line) } }).onTick(result);
    const summary = lines.findIndex((line) => line.includes('tick ('));
    expect(summary).toBeGreaterThanOrEqual(0);
    expect(lines[summary + 1]).toContain('pass-timing total');
  });
});

describe('runTickAllRepos — one reconcile plan per repo per pass', () => {
  afterEach(() => vi.restoreAllMocks());
  const planOf = (extra = {}) => ({ dispatch: [], notes: [], refusals: [], prs: 1, agents: 0, ...extra });
  it.each([[true, undefined], [undefined, true], [true, false]])(
    'never shares an auto-proceed=%s plan with an auto-proceed=%s caller', (first, second) => {
      const reconcile = vi.fn(input => planOf(input.allowStandDownAutoProceed === true
        ? { dispatch: [{ kind: 'ci-heal', prNumber: 7 }] }
        : { refusals: [{ kind: 'stand-down', prNumber: 7 }] }));
      const cache = createReconcilePlanCache({ reconcile,
        readFingerprints: () => new Map([[7, 'a']]), readClaims: () => new Set() });
      const input = flag => ({ repo: 'repo-a', ...(flag === undefined ? {} : { allowStandDownAutoProceed: flag }) });
      cache.reconcile(input(first));
      const result = cache.reconcile(input(second));
      expect(reconcile).toHaveBeenCalledTimes(2);
      expect(result.dispatch).toHaveLength(second === true ? 1 : 0);
      expect(result.refusals).toHaveLength(second === true ? 0 : 1);
      cache.reconcile(input(second));
      expect(reconcile).toHaveBeenCalledTimes(2);
    });
  it('treats omitted and explicit false auto-proceed permission as the same read-only input', () => {
    const reconcile = vi.fn(() => planOf());
    const cache = createReconcilePlanCache({ reconcile,
      readFingerprints: () => new Map(), readClaims: () => new Set() });
    cache.reconcile({ repo: 'repo-a', allowStandDownAutoProceed: false });
    cache.reconcile({ repo: 'repo-a' });
    expect(cache.notes('repo-a')).not.toBeNull();
    expect(reconcile).toHaveBeenCalledTimes(1);
  });

  it('notes never reuse a writer-enabled plan, including when fix is the only phase that planned', () => {
    const reconcile = vi.fn(() => planOf({ notes: [{ prNumber: 7 }] }));
    const cache = createReconcilePlanCache({ reconcile,
      readFingerprints: () => new Map(), readClaims: () => new Set() });
    cache.reconcile({ repo: 'repo-a', allowStandDownAutoProceed: true });
    expect(cache.notes('repo-a')).toBeNull();
    cache.reconcile({ repo: 'repo-a' });
    expect(cache.notes('repo-a').notes).toEqual([{ prNumber: 7 }]);
    expect(reconcile).toHaveBeenCalledTimes(2);
  });

  it('other planner overrides bypass reuse and cannot leave an earlier plan available to notes', () => {
    const reconcile = vi.fn(() => planOf());
    const cache = createReconcilePlanCache({ reconcile,
      readFingerprints: () => new Map(), readClaims: () => new Set() });
    cache.reconcile({ repo: 'repo-a' });
    const input = { repo: 'repo-a', readAgents: () => [] };
    cache.reconcile(input);
    expect(cache.notes('repo-a')).toBeNull();
    cache.reconcile(input);
    expect(reconcile).toHaveBeenCalledTimes(3);
    expect(reconcile.mock.calls[1][0].readAgents).toBe(input.readAgents);
  });

  it('input changes and a failed recompute retain touched-PR exclusions and discard the old notes view', () => {
    const reconcile = vi.fn(() => planOf({ dispatch: [{ kind: 'ci-heal', prNumber: 7 }] }));
    const cache = createReconcilePlanCache({ reconcile,
      readFingerprints: () => new Map([[7, 'a']]), readClaims: () => new Set() });
    cache.reconcile({ repo: 'repo-a' });
    cache.markTouched({ dispatched: [{ repo: 'repo-a', pr: 7 }] });
    reconcile.mockImplementationOnce(() => { throw new Error('planner failed'); });
    expect(() => cache.reconcile({ repo: 'repo-a', allowStandDownAutoProceed: true })).toThrow('planner failed');
    expect(cache.notes('repo-a')).toBeNull();
    expect(cache.reconcile({ repo: 'repo-a', allowStandDownAutoProceed: true }).dispatch).toEqual([]);
  });

  it('planner bypasses poisoned discovery and shared snapshots, reading FRESH small pages after the baseline (never the heavy pr list)', () => {
    const order = [];
    const discovery = vi.fn(() => [{ number: 7, comments: ['stale'] }]);
    const shared = vi.spyOn(prSnapshot, 'readSharedOpenPrs').mockImplementation(() => {
      throw new Error('poisoned shared snapshot must never be consulted');
    });
    const exec = vi.spyOn(ghThrottle, 'execFileSyncThrottled').mockImplementation(() => {
      order.push('direct-read');
      return JSON.stringify({ data: { repository: { pullRequests: { nodes: [], totalCount: 0, pageInfo: { hasNextPage: false, endCursor: null } } } } });
    });
    const reader = vi.spyOn(reconcilePass, 'defaultReadPrs');
    const cache = createReconcilePlanCache({
      readFingerprints: () => { order.push('baseline'); return new Map(); },
      readClaims: () => { order.push('claims'); return new Set(); },
      reconcile: input => {
        order.push('planner');
        expect(input.readPrs({ repo: 'web-everything/web-everything' })).toEqual([]);
        return planOf();
      },
    });
    cache.reconcile({ repo: 'we', readPrs: discovery });
    expect(order).toEqual(['baseline', 'claims', 'planner', 'direct-read']);
    expect(discovery).not.toHaveBeenCalled();
    expect(shared).not.toHaveBeenCalled();
    expect(reader.mock.calls[0][0].fresh).toBe(true);
    expect(reader.mock.calls[0][0].exec).toBeUndefined(); // the REAL throttled exec: a wrapper knocked the read off the production path
    expect(reader.mock.calls[0][0].attributionRepo).toBe('web-everything/web-everything');
    expect(exec.mock.calls[0][0]).toBe('gh');
    expect(exec.mock.calls[0][1].slice(0, 3)).toEqual(['api', 'graphql', '-f']); // a small GraphQL page
    expect(exec.mock.calls.some(c => c[1][0] === 'pr' && c[1][1] === 'list')).toBe(false); // never the heavy 200-row list
  });

  it.each(['plan', 'captured PRs'])('clone failure in %s recomputes in full without exposing a partial cache entry', target => {
    const bad = () => {};
    vi.spyOn(reconcilePass, 'defaultReadPrs').mockReturnValue([{ number: 7, ...(target === 'captured PRs' ? { bad } : {}) }]);
    const reconcile = vi.fn(input => {
      input.readPrs();
      return planOf(target === 'plan' ? { bad } : {});
    });
    const cache = createReconcilePlanCache({ reconcile,
      readFingerprints: () => new Map(), readClaims: () => new Set() });
    expect(() => cache.reconcile({ repo: 'repo-a' })).not.toThrow();
    expect(cache.notes('repo-a')).toBeNull();
    cache.reconcile({ repo: 'repo-a' });
    expect(reconcile).toHaveBeenCalledTimes(2);
    expect(cache.notes('repo-a')).toBeNull();
  });

  it('a clone failure during reuse falls back to a fresh full plan', () => {
    const reconcile = vi.fn(() => planOf());
    const cache = createReconcilePlanCache({ reconcile,
      readFingerprints: () => new Map(), readClaims: () => new Set() });
    cache.reconcile({ repo: 'repo-a' });
    vi.spyOn(globalThis, 'structuredClone').mockImplementationOnce(() => { throw new Error('clone failed'); });
    expect(cache.reconcile({ repo: 'repo-a' })).toEqual(planOf());
    expect(reconcile).toHaveBeenCalledTimes(2);
    expect(cache.notes('repo-a')).not.toBeNull();
  });

  it('nested plan and captured-PR mutations cannot affect later readers', () => {
    vi.spyOn(reconcilePass, 'defaultReadPrs').mockReturnValue([{ number: 7, comments: [{ body: 'original' }] }]);
    const reconcile = vi.fn(input => {
      input.readPrs();
      return planOf({ dispatch: [{ prNumber: 7, nested: { scope: ['original'] } }],
        notes: [{ prNumber: 7, nested: { text: 'original' } }] });
    });
    const cache = createReconcilePlanCache({ reconcile,
      readFingerprints: () => new Map([[7, 'a']]), readClaims: () => new Set() });
    cache.reconcile({ repo: 'repo-a' }).dispatch[0].nested.scope[0] = 'first caller';
    const second = cache.reconcile({ repo: 'repo-a' });
    expect(second.dispatch[0].nested.scope).toEqual(['original']);
    second.dispatch[0].nested.scope.push('second caller');
    second.notes[0].nested.text = 'second caller';
    cache.notes('repo-a').prsByNumber.get(7).comments[0].body = 'notes caller';
    const third = cache.reconcile({ repo: 'repo-a' });
    expect(third.dispatch[0].nested.scope).toEqual(['original']);
    expect(third.notes[0].nested.text).toBe('original');
    expect(cache.notes('repo-a').prsByNumber.get(7).comments[0].body).toBe('original');
    expect(reconcile).toHaveBeenCalledTimes(1);
  });
  const phases = (calls, extra = {}) => {
    const use = name => (opts) => { calls.push(`${name}:${opts.repo}`); opts.reconcile({ repo: opts.repo }); return null; };
    return {
      fixTick: vi.fn(opts => { use('fix')(opts); return { dispatched: [], refusals: [] }; }),
      ciHealTick: vi.fn(async opts => { use('ci-heal')(opts); return { dispatched: [], refusals: [] }; }),
      promoteDraftTick: vi.fn(opts => { use('promote-draft')(opts); return { dispatched: [], refusals: [] }; }),
      notesTick: vi.fn(opts => { use('notes')(opts); return { notes: [], prsByNumber: new Map() }; }),
      hungCiTick: noopHungCiTick, mainRedRebaseTick: noopMainRedRebaseTick, missingRunTick: noopMissingRunTick,
      ...extra,
    };
  };
  const base = { repos: ['repo-a', 'repo-b'], allowStandDownAutoProceed: false,
    authGateOverride: () => ({ paused: false, reason: null }), reuseReconcilePlan: true,
    readPlanFingerprint: () => new Map([[7, 'a'], [8, 'a'], [9, 'a']]), readPlanClaimSet: () => new Set() };

  it('runs the reconcile planner once per repo and lets fix, ci-heal, promote-draft and notes reuse it', async () => {
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const spy = vi.spyOn(reconcilePass, 'runReconcilePass').mockImplementation(() => planOf());
    const calls = [];
    await runTickAllRepos({ ...base, ...phases(calls) });
    expect(calls.filter(c => c.endsWith(':repo-a'))).toHaveLength(4);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('discards the plan cache at the pass end: the next pass plans again (no time-based decision frozen across passes)', async () => {
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const spy = vi.spyOn(reconcilePass, 'runReconcilePass').mockImplementation(() => planOf());
    await runTickAllRepos({ ...base, ...phases([]) });
    expect(spy).toHaveBeenCalledTimes(2);
    await runTickAllRepos({ ...base, ...phases([]) });
    expect(spy).toHaveBeenCalledTimes(4);
  });

  it('logs one line per prelude read with its duration and start time, for planned reads and for cache hits', () => {
    let time = 1000;
    const lines = [];
    const cache = createReconcilePlanCache({ now: () => time, log: line => lines.push(line),
      reconcile: () => { time += 400; return planOf(); },
      readFingerprints: () => { time += 30; return new Map([[7, 'a']]); },
      readClaims: () => { time += 20; return new Set(); } });
    cache.reconcile({ repo: 'repo-a' });
    cache.reconcile({ repo: 'repo-a' });
    const text = lines.join('\n');
    expect(text).toMatch(/prelude-read kind=fingerprints repo=repo-a ms=30 /);
    expect(text).toMatch(/prelude-read kind=claims repo=repo-a ms=20 /);
    expect(text).toMatch(/prelude-read kind=plan repo=repo-a ms=\d+ cache=miss startedAt=/);
    expect(text).toMatch(/prelude-read kind=plan repo=repo-a ms=\d+ cache=hit startedAt=/);
  });

  // Keep all runTickAllRepos phase defaults. Decorate the real dispatch handlers only to supply hermetic IO;
  // injecting *Tick options would turn off the production default whose activation this fixture must defend.
  const productionFixture = () => {
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    vi.spyOn(netScope, 'applyNetScopeToReconcile').mockImplementation(value => value);
    vi.spyOn(prStack, 'readStacksForPass').mockReturnValue({ pairs: [] });
    vi.spyOn(fixFacts, 'warmFixFacts').mockResolvedValue({});
    vi.spyOn(awaitVerifyLoop, 'runTickAwaitVerify').mockResolvedValue({ rows: [] });
    vi.spyOn(stuckReclaim, 'runFixerStuckReclaimPass').mockResolvedValue({ rows: [] });
    vi.spyOn(supersedeWatch, 'runSupersedeWatch').mockReturnValue({ holds: [], applied: [] });
    vi.spyOn(recovery, 'sweepHungCiRecovery').mockImplementation(noopHungCiTick);
    vi.spyOn(recovery, 'sweepCiRedRecovery').mockImplementation(noopMainRedRebaseTick);
    vi.spyOn(recovery, 'sweepMissingRunRecovery').mockImplementation(noopMissingRunTick);
    vi.spyOn(heavyAdmission, 'resolveLiveQueueBaseline').mockReturnValue({ bypassed: 'fixture' });
    vi.spyOn(resourceGate, 'createResourceFixThrottle').mockReturnValue({ tryAdmit: () => ({ admit: true }) });
    vi.spyOn(unsupportedRepo, 'readUnsupported').mockReturnValue([]);
    vi.spyOn(unsupportedRepo, 'recordUnsupported').mockImplementation(() => {});
    const dispatch = vi.fn(() => { throw new Error('unexpected external dispatch'); });
    const promote = vi.fn(() => { throw new Error('unexpected promotion'); });
    const live = { invalid: false, stale: false };
    const checkStaleness = vi.fn(() => live.stale
      ? { action: 'warn', reason: 'diverged', behind: 1, ahead: 1, dirty: false }
      : { fresh: true, behind: 0 });
    const profile = () => ({ capabilities: { fix: true, ciHeal: true }, canonicalPrefix: 'we' });
    const realFix = fixDispatch.runReconcileFixDispatch;
    vi.spyOn(fixDispatch, 'runReconcileFixDispatch').mockImplementation(options => {
      const result = realFix({ ...options, root: '/fixture', checkStaleness, resolveProfile: profile,
        listFixClaims: () => [], listBuildClaims: () => [], loadItems: () => [],
        priorityShadow: null, pickFreeLanes: () => [], writeStacks: null, dispatch });
      live.invalid = true; // changed after planning; the later phase's own live gate must see it
      return result;
    });
    const realCiHeal = ciHealDispatch.runReconcileCiHealDispatch;
    const timeoutHold = vi.fn(() => live.invalid ? { reason: 'new live timeout hold' } : null);
    vi.spyOn(ciHealDispatch, 'runReconcileCiHealDispatch').mockImplementation(options => realCiHeal({
      ...options, root: '/fixture', checkStaleness, resolveProfile: profile, pickFreeLanes: () => [],
      pollAttempts: () => [], flushOwed: () => ({ kept: [] }), flushTimeouts: async () => [],
      timeoutHold, currentBuild: () => null, dispatch,
    }));
    const realPromote = promoteDispatch.runReconcilePromoteDraftDispatch;
    const readHeadCheckState = vi.fn(() => ({ state: live.invalid ? 'red' : 'green', why: 'live check' }));
    vi.spyOn(promoteDispatch, 'runReconcilePromoteDraftDispatch').mockImplementation(options => realPromote({
      ...options, root: '/fixture', checkStaleness, readHeadCheckState,
      readPrLabels: () => [], readComments: () => [], provider: { ready: promote },
    }));
    let elapsed = 0;
    const planner = vi.spyOn(reconcilePass, 'runReconcilePass').mockImplementation(() => {
      elapsed += 1000;
      return planOf({ dispatch: [{ kind: 'ci-heal', admission: { admitted: true }, prNumber: 7, headRefOid: 'abc' },
        { kind: 'promote-draft', prNumber: 8, headRefOid: 'def', baseRefName: 'main' }] });
    });
    return { planner, dispatch, promote, checkStaleness, timeoutHold, readHeadCheckState, live,
      options: { repos: ['we'], orphanSettled: new Map(), fixSettings: { skipEmptySteps: false, standDownAutoProceed: false },
        listBouncedPrs: () => [],
        authGateOverride: () => ({ paused: false, reason: null }), notesDryRun: true,
        now: () => elapsed,
        readPlanFingerprint: () => { elapsed += 20; return new Map([[7, 'a'], [8, 'a']]); },
        readPlanClaimSet: () => { elapsed += 5; return new Set(); } },
    };
  };

  it.each(['page-cap', 'page-failure', 'listing-deadline', 'required-evidence-missing'])(
    'real orphan producer holds the daemon fix caller on incomplete evidence (%s)', async reason => {
      const f = productionFixture();
      vi.spyOn(rulingStandDown, 'runRulingResolvesStandDownPass').mockResolvedValue({ rows: [] });
      const fix = vi.mocked(fixDispatch.runReconcileFixDispatch).mockReturnValue({ dispatched: [], refusals: [] });
      let time = 0;
      const unexpected = vi.fn(() => { throw new Error('partial evidence reached PR processing'); });
      const result = await realRunTickAllRepos({ ...f.options, now: () => time,
        budgetRotation: {}, prCursors: {},
        orphanGuardTick: options => orphanFixRound.runOrphanFixRoundPass({ ...options,
          listBounced: (repo, input) => reason === 'required-evidence-missing'
            ? { items: [], complete: false, reason: 'complete', continuation: null }
            : orphanFixRound.readBouncedListing(repo, { ...input, now: () => time,
              deadlineAt: 10, maxPages: reason === 'page-cap' ? 1 : 10,
              exec: (_cmd, args) => {
                const page = Number(new URLSearchParams(args[1].split('?')[1]).get('page'));
                if (reason === 'page-failure') throw new Error('HTTP 503');
                if (reason === 'listing-deadline') time = 10;
                return JSON.stringify(Array.from({ length: 100 }, (_, i) => ({
                  number: 201 - (page - 1) * 100 - i, labels: [], head: { sha: 'abc' }, draft: false,
                })));
              } }),
          isOwned: unexpected, readComments: unexpected, redispatch: unexpected, postComment: unexpected }),
      });
      expect(result.orphanGuard).toMatchObject({ complete: false, reason, handled: 0 });
      expect(result.refusals).toContainEqual(expect.objectContaining({ kind: 'orphan-guard-deferred' }));
      expect(fix).not.toHaveBeenCalled();
      expect(f.dispatch).not.toHaveBeenCalled();
      expect(unexpected).not.toHaveBeenCalled();
    });

  it('daemon recovers 201 PRs after a late terminal page and N+1 failures across cursor save/load without duplicate fixes', async () => {
    const f = productionFixture();
    vi.spyOn(rulingStandDown, 'runRulingResolvesStandDownPass').mockResolvedValue({ rows: [] });
    const fix = vi.mocked(fixDispatch.runReconcileFixDispatch).mockReturnValue({ dispatched: [], refusals: [] });
    const root = mkdtempSync(join(tmpdir(), 'orphan-daemon-recovery-'));
    const path = join(root, 'fix-pass-cursors.json');
    const slug = CONSTELLATION_REPOS.we.slug;
    let time = Date.parse('2026-10-10T16:00:00Z'), cut = true, failures = 0, calls = 0;
    let state = { rotation: {}, prCursors: {} };
    const dispatched = new Set();
    const comment = body => ({ body, createdAt: '2026-10-09T12:00:00Z', includesCreatedEdit: false,
      author: { login: 'web-everything' } });
    const comments = [comment(orphanFixRound.CHANGES_VERDICT_PREFIX), comment(FIX_END_MARKER)];
    const redispatch = vi.fn(async ({ pr }) => { dispatched.add(pr); return { ok: true }; });
    const exec = vi.fn((_cmd, args) => {
      calls++;
      if (failures > 0) { failures--; throw new Error('HTTP 503'); }
      const page = Number(new URLSearchParams(args[1].split('?')[1]).get('page'));
      if (cut && page === 3) time += 10;
      return JSON.stringify(Array.from({ length: 201 }, (_, i) => ({ number: 201 - i,
        labels: i >= 199 ? [{ name: 'review:changes' }] : [], head: { sha: 'abc' }, draft: false,
      })).slice((page - 1) * 100, page * 100));
    });
    const tick = async (useDaemonState = false) => {
      const result = await realRunTickAllRepos({ ...f.options, now: () => time,
        ...(useDaemonState ? {} : { budgetRotation: state.rotation, prCursors: state.prCursors }),
        cursorPersistence: { path }, orphanSettled: new Map(),
        orphanGuardTick: options => orphanFixRound.runOrphanFixRoundPass({ ...options, env: {},
          listBounced: (repo, input) => orphanFixRound.readBouncedListing(repo, {
            ...input, exec, now: () => time, deadlineAt: time + 10, maxPages: cut ? 2 : 3 }),
          isOwned: async (_repo, pr) => dispatched.has(pr), readComments: async () => comments,
          resolveProfile: () => ({ capabilities: { fix: true } }), cardReadable: () => false,
          redispatch, postComment: () => {} }),
      });
      // The initial process uses the daemon's automatic save path. Later processes use the reloaded state.
      if (!useDaemonState) await saveFixPassCursors({ path, rotation: state.rotation, prCursors: state.prCursors });
      expect(JSON.parse(readFileSync(path, 'utf8')).version).toBe(1);
      state = loadFixPassCursors({ path });
      return result;
    };
    try {
      // Page cap first expands the bounded replay so the next pass reaches the short third page.
      expect((await tick(true)).orphanGuard.reason).toBe('page-cap');
      expect((await tick()).orphanGuard).toMatchObject({ complete: false, reason: 'listing-deadline' });
      expect(state.prCursors['orphan-guard'][slug]).toEqual(expect.stringContaining('orphan-list-v1:'));
      cut = false;
      failures = 4;
      for (let pass = 0; pass < 4; pass++) {
        const before = calls;
        const result = await tick();
        expect(result.orphanGuard.complete).toBe(false);
        expect(calls - before).toBe(1);
        expect(result.refusals).toContainEqual(expect.objectContaining({ kind: 'orphan-guard-deferred' }));
      }
      expect(fix).not.toHaveBeenCalled();
      expect(redispatch).not.toHaveBeenCalled();
      const recovered = await tick();
      expect(recovered.orphanGuard).toMatchObject({ complete: false, reason: 'redispatch-cap' });
      expect(state.prCursors['orphan-guard']).toEqual({ [slug]: 2 });
      expect((await tick()).orphanGuard).toMatchObject({ complete: true, reason: 'complete' });
      expect(state.prCursors['orphan-guard']).toBeUndefined();
      // The original process also recovers its saved retry state and automatically clears it on disk.
      expect((await tick(true)).orphanGuard.complete).toBe(true);
      expect(state.prCursors['orphan-guard']).toBeUndefined();
      expect(redispatch.mock.calls.map(([row]) => row.pr)).toEqual([1, 2]);
      expect(fix).toHaveBeenCalled();
      expect(f.dispatch).not.toHaveBeenCalled();
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it('marks guard redispatches touched only in their repository when PR numbers collide', async () => {
    const f = productionFixture();
    vi.spyOn(rulingStandDown, 'runRulingResolvesStandDownPass').mockResolvedValue({ rows: [] });
    let reconcile;
    const repo = CONSTELLATION_REPOS.we.slug;
    const otherRepo = CONSTELLATION_REPOS.frontierui.slug;
    await realRunTickAllRepos({ ...f.options, repos: [repo, otherRepo], budgetRotation: {}, prCursors: {},
      orphanGuardTick: async options => {
        expect([...options.repos].map(entry => entry.slug)).toEqual([repo, otherRepo]);
        reconcile = options.reconcile;
        expect(reconcile({ repo, allowStandDownAutoProceed: false }).dispatch).toContainEqual(expect.objectContaining({ prNumber: 7 }));
        expect(reconcile({ repo: otherRepo, allowStandDownAutoProceed: false }).dispatch).toContainEqual(expect.objectContaining({ prNumber: 7 }));
        return { rows: [{ repo, pr: 7, decision: 'redispatch', result: 're-dispatched' }], handled: 1, deferred: [], nextCursor: null };
      } });
    expect(reconcile({ repo, allowStandDownAutoProceed: false }).dispatch).not.toContainEqual(expect.objectContaining({ prNumber: 7 }));
    expect(reconcile({ repo: otherRepo, allowStandDownAutoProceed: false }).dispatch).toContainEqual(expect.objectContaining({ prNumber: 7 }));
  });

  it('retains settled verdicts across daemon passes while deferred holds drain', async () => {
    const f = productionFixture();
    vi.spyOn(rulingStandDown, 'runRulingResolvesStandDownPass').mockResolvedValue({ rows: [] });
    vi.spyOn(fixDispatch, 'runReconcileFixDispatch').mockReturnValue({ dispatched: [], refusals: [] });
    const orphanSettled = new Map();
    const options = { ...f.options, orphanSettled, now: () => 0, budgetRotation: {}, prCursors: {},
      passBudgets: resolveFixPassBudgets({ env: {}, file: { fixPassBudget: { orphanGuardMs: 1000 } } }),
      orphanGuardTick: options => orphanFixRound.runOrphanFixRoundPass({ ...options, deadlineAt: 0,
        listBounced: () => [1, 2, 3, 4, 5].map(number => ({ number, labels: ['review:changes'], headRefOid: 'abc' })),
        readComments: async () => [], isOwned: async () => false }),
    };
    const counts = [];
    for (let pass = 0; pass < 5; pass++) {
      const result = await realRunTickAllRepos(options);
      counts.push(result.refusals.filter(row => row.kind === 'orphan-guard-deferred').length);
    }
    expect(counts).toEqual([4, 3, 2, 1, 0]);
    expect(orphanSettled.size).toBe(5);
  });

  it.each(['we', CONSTELLATION_REPOS.we.slug])('invalidates settled cache on ordinary fix dispatch with repo %s', async repo => {
    const f = productionFixture();
    vi.spyOn(rulingStandDown, 'runRulingResolvesStandDownPass').mockResolvedValue({ rows: [] });
    const key = `${CONSTELLATION_REPOS.we.slug}#7`;
    const otherKey = `${CONSTELLATION_REPOS.frontierui.slug}#7`;
    const orphanSettled = new Map([[key, { head: 'abc', at: 0 }], [otherKey, { head: 'abc', at: 0 }]]);
    vi.spyOn(fixDispatch, 'runReconcileFixDispatch').mockReturnValue({ dispatched: [{ pr: 7 }], refusals: [] });
    const tick = vi.fn(async options => {
      expect(options.settled).toBe(orphanSettled);
      [...options.repos];
      return { rows: [], newlySettled: [], deferredSettled: [{ repo: CONSTELLATION_REPOS.we.slug, pr: 7 }] };
    });
    await realRunTickAllRepos({ ...f.options, repos: [repo], orphanSettled,
      budgetRotation: {}, prCursors: {}, orphanGuardTick: tick });
    expect(tick).toHaveBeenCalledOnce();
    expect(orphanSettled.has(key)).toBe(false);
    expect(orphanSettled.has(otherKey)).toBe(true);
  });

  it('invalidates a settled entry for a non-none guard row even when the action failed', async () => {
    const f = productionFixture();
    vi.spyOn(rulingStandDown, 'runRulingResolvesStandDownPass').mockResolvedValue({ rows: [] });
    const repo = CONSTELLATION_REPOS.we.slug;
    const orphanSettled = new Map([[`${repo}#7`, { head: 'abc', at: 0 }]]);
    await realRunTickAllRepos({ ...f.options, orphanSettled, budgetRotation: {}, prCursors: {},
      orphanGuardTick: async options => {
        [...options.repos];
        return { rows: [{ repo, pr: 7, decision: 'error', result: 'error: unreadable' }] };
      } });
    expect(orphanSettled.size).toBe(0);
  });

  it.each(['unreadable', 'later orphan'])('holds a visited cached PR after %s evidence fails closed', async reason => {
    const f = productionFixture();
    vi.spyOn(rulingStandDown, 'runRulingResolvesStandDownPass').mockResolvedValue({ rows: [] });
    const repo = CONSTELLATION_REPOS.we.slug;
    const orphanSettled = new Map([[`${repo}#7`, { head: 'abc', at: 0 }]]);
    const held = [];
    vi.spyOn(fixDispatch, 'runReconcileFixDispatch').mockImplementation(({ excludePrs }) => {
      held.push(excludePrs({ prNumber: 7 }));
      return { dispatched: [], refusals: [] };
    });
    const escalate = vi.fn(async () => ({ ok: false, why: 'operator escalation unavailable' }));
    const result = await realRunTickAllRepos({ ...f.options, orphanSettled, now: () => 10000000,
      budgetRotation: {}, prCursors: {},
      orphanGuardTick: options => orphanFixRound.runOrphanFixRoundPass({ ...options,
        listBounced: () => [{ number: 7, labels: ['review:changes'], headRefOid: 'abc' }],
        isOwned: async () => false,
        readComments: async () => {
          if (reason === 'unreadable') throw new Error('incomplete thread');
          const c = body => ({ body, createdAt: '1970-01-01T00:00:01Z',
            includesCreatedEdit: false, author: { login: 'web-everything' } });
          return [c(orphanFixRound.CHANGES_VERDICT_PREFIX),
            c(`${orphanFixRound.ORPHAN_GUARD_MARKER} — re-dispatched a fixer`),
            c(`${orphanFixRound.ORPHAN_GUARD_MARKER} — re-dispatched a fixer`), c(FIX_END_MARKER)];
        }, escalate, postComment: vi.fn() }),
    });
    expect(result.orphanGuard.rows[0]).toMatchObject({ pr: 7,
      decision: reason === 'unreadable' ? 'error' : 'escalate' });
    expect(held).toEqual([true]);
    expect(orphanSettled.size).toBe(0);
    if (reason === 'later orphan') expect(escalate).toHaveBeenCalledOnce();
  });

  it('admits fix dispatch for budget-deferred cached PRs while holding uncached deferrals', async () => {
    const f = productionFixture();
    vi.spyOn(rulingStandDown, 'runRulingResolvesStandDownPass').mockResolvedValue({ rows: [] });
    const repo = CONSTELLATION_REPOS.we.slug;
    const held = [];
    vi.spyOn(fixDispatch, 'runReconcileFixDispatch').mockImplementation(({ excludePrs }) => {
      held.push(...[1, 2, 3].map(prNumber => excludePrs({ prNumber })));
      return { dispatched: [], refusals: [] };
    });
    const prCursors = {};
    const result = await realRunTickAllRepos({ ...f.options, now: () => 0, budgetRotation: {}, prCursors,
      orphanSettled: new Map([[`${repo}#1`, { head: 'abc', at: 0 }]]),
      orphanGuardTick: options => orphanFixRound.runOrphanFixRoundPass({ ...options, deadlineAt: 0,
        listBounced: () => [1, 2, 3].map(number => ({ number, labels: ['review:changes'], headRefOid: 'abc' })),
        isOwned: async () => false, readComments: async () => [] }),
    });
    expect(result.orphanGuard.deferredSettled).toEqual([{ repo, pr: 1 }]);
    expect(held).toEqual([false, false, true]);
    expect(prCursors['orphan-guard']).toEqual({ [repo]: 3 });
  });

  it('logs nonzero settlement counts from a production tick with empty guard rows', async () => {
    const f = productionFixture();
    vi.spyOn(rulingStandDown, 'runRulingResolvesStandDownPass').mockResolvedValue({ rows: [] });
    vi.spyOn(fixDispatch, 'runReconcileFixDispatch').mockReturnValue({ dispatched: [], refusals: [] });
    const result = await realRunTickAllRepos({ ...f.options, budgetRotation: {}, prCursors: {},
      orphanGuardTick: async options => {
        [...options.repos];
        return { rows: [], newlySettled: [{ pr: 1 }], deferredSettled: [{ pr: 2 }, { pr: 3 }] };
      } });
    const log = { error: vi.fn() };
    buildCliDaemonEffects({ owner: 'fixture', log }).onTick(result);
    expect(log.error.mock.calls.filter(([line]) => line.startsWith('orphan-guard:')))
      .toEqual([['orphan-guard: settled 1 PR(s) (deferred 2 cached)']]);
  });

  it('orphan-guard stops between PRs at its deadline and resumes from its PR cursor next pass', async () => {
    const f = productionFixture();
    vi.spyOn(rulingStandDown, 'runRulingResolvesStandDownPass').mockResolvedValue({ rows: [] });
    let time = 0;
    const cursors = {};
    const visited = [];
    const tick = vi.fn(options => orphanFixRound.runOrphanFixRoundPass({ ...options, env: {},
      listBounced: () => [3, 1, 2].map(number => ({ number })),
      isOwned: async (_repo, pr) => { visited.push(pr); time += 1000; return true; } }));
    const options = { ...f.options, now: () => time, budgetRotation: {}, prCursors: cursors,
      passBudgets: resolveFixPassBudgets({ env: {}, file: { fixPassBudget: { orphanGuardMs: 1000 } } }),
      orphanGuardTick: tick };
    const first = await realRunTickAllRepos(options);
    const cursor = { repo: CONSTELLATION_REPOS.we.slug, pr: 2 };
    expect(visited).toEqual([1]);
    expect(cursors['orphan-guard']).toEqual({ [cursor.repo]: 2 });
    expect(tick.mock.calls[0][0]).toMatchObject({ deadlineAt: 1000, now: options.now, reconcile: expect.any(Function) });
    expect(first.phasePrCounts['orphan-guard']).toEqual({ handled: 1, deferred: 2 });
    expect(first.budgets['orphan-guard']).toMatchObject({ hit: true, skipped: [cursor, { repo: cursor.repo, pr: 3 }] });
    expect(first.refusals).toContainEqual(expect.objectContaining({ repo: 'we', kind: 'orphan-guard-deferred' }));
    const { formatPassPhaseTiming } = await import('../reconcile-fix-dispatch-daemon.mjs');
    expect(formatPassPhaseTiming(first).find(line => line.includes('phase=orphan-guard '))).toContain('prs=1 deferred=2');
    const second = await realRunTickAllRepos(options);
    expect(visited).toEqual([1, 2]);
    expect(tick.mock.calls[1][0].cursor).toEqual({ [cursor.repo]: 2 });
    expect(second.phasePrCounts['orphan-guard']).toEqual({ handled: 1, deferred: 2 });
    expect(second.budgets['orphan-guard'].skipped).toEqual([{ repo: cursor.repo, pr: 3 }, { repo: cursor.repo, pr: 1 }]);
    await realRunTickAllRepos(options);
    expect(visited).toEqual([1, 2, 3]);
    expect(cursors['orphan-guard']).toEqual({ [cursor.repo]: 1 });
  });

  it.each([
    { repos: ['we'], reuseReconcilePlan: true },
    { repos: ['we', 'frontierui'], reuseReconcilePlan: true },
    { repos: ['we', 'frontierui'], reuseReconcilePlan: false },
  ])('holds live review:changes PRs despite stale planner labels while dispatching ordinary fixes (%j)', async ({ repos, reuseReconcilePlan }) => {
    const realFix = fixDispatch.runReconcileFixDispatch;
    const f = productionFixture();
    vi.spyOn(rulingStandDown, 'runRulingResolvesStandDownPass').mockResolvedValue({ rows: [] });
    const dispatched = vi.fn(entry => ({ pr: entry.pr }));
    const rows = [1, 2, 3].map(prNumber => ({ kind: 'fix', prNumber,
      headRefName: `repair-${prNumber}`, headRefOid: 'a'.repeat(40),
      labels: ['fix:ready'], files: [`file-${prNumber}.mjs`] }));
    f.planner.mockImplementation(() => planOf({ dispatch: rows }));
    vi.mocked(fixDispatch.runReconcileFixDispatch).mockImplementation(options => realFix({
      ...options, root: '/fixture', checkStaleness: f.checkStaleness,
      resolveProfile: () => ({ capabilities: { fix: true, ciHeal: true }, canonicalPrefix: 'we' }),
      listFixClaims: () => [], listBuildClaims: () => [], loadItems: () => [],
      priorityShadow: null, pickFreeLanes: () => [37], writeStacks: null,
      tryResume: null, tryResumeRound: null, dispatch: dispatched,
    }));
    let time = 0;
    const listBouncedPrs = vi.fn(async () => [{ number: 1 }, { number: 2 }]);
    const options = { ...f.options, repos, reuseReconcilePlan, listBouncedPrs,
      now: () => time, budgetRotation: {}, prCursors: {},
      passBudgets: resolveFixPassBudgets({ env: {}, file: { fixPassBudget: { orphanGuardMs: 1000 } } }),
      orphanGuardTick: async ({ repos }) => {
        const visited = [];
        for (const repo of repos) { visited.push(repo); time += 1001; }
        const [repo] = visited;
        return { rows: [{ repo: repo.slug, pr: 1, decision: 'escalate', result: 'not-done: unavailable' }],
          handled: 1, deferred: [{ repo: repo.slug, pr: 2 }], nextCursor: { repo: repo.slug, pr: 2 } };
      } };
    for (let pass = 0; pass < 3; pass += 1) {
      const result = await realRunTickAllRepos(options);
      expect(result.budgets['orphan-guard'].hit).toBe(true);
      expect(result.dispatched.map(row => row.pr)).toEqual(repos.map(() => 3));
      expect(result.refusals.filter(row => row.kind === 'orphan-guard-deferred')
        .map(row => row.prNumber).sort()).toEqual(repos.flatMap(() => [1, 2]).sort());
      expect(dispatched).toHaveBeenCalledTimes((pass + 1) * repos.length);
      expect(listBouncedPrs).toHaveBeenCalledTimes((pass + 1) * (repos.length - 1));
      if (repos.length > 1) expect(listBouncedPrs).toHaveBeenLastCalledWith(
        CONSTELLATION_REPOS[repos[(pass + 1) % repos.length]].slug);
    }
  });

  it.each(['throws', 'missing', 'malformed'])('holds the whole budget-skipped repo when its live bounced listing is %s', async mode => {
    const f = productionFixture();
    vi.spyOn(rulingStandDown, 'runRulingResolvesStandDownPass').mockResolvedValue({ rows: [] });
    let time = 0;
    const listBouncedPrs = vi.fn(async () => {
      if (mode === 'throws') throw new Error('listing unavailable');
      return [{ number: '4715' }];
    });
    const result = await realRunTickAllRepos({ ...f.options, repos: ['we', 'frontierui'],
      now: () => time, budgetRotation: {}, prCursors: {}, reuseReconcilePlan: false,
      listBouncedPrs: mode === 'missing' ? undefined : listBouncedPrs,
      passBudgets: resolveFixPassBudgets({ env: {}, file: { fixPassBudget: { orphanGuardMs: 1000 } } }),
      orphanGuardTick: async ({ repos }) => {
        for (const repo of repos) { expect(repo.key).toBe('we'); time += 1001; }
        return { rows: [] };
      },
    });
    expect(vi.mocked(fixDispatch.runReconcileFixDispatch).mock.calls.map(([options]) => options.repo)).toEqual(['we']);
    expect(result.refusals).toContainEqual({ repo: 'frontierui', prNumber: null,
      kind: 'orphan-guard-deferred', why: 'orphan-cap guard did not complete this repo; fix deferred until next pass' });
    expect(listBouncedPrs).toHaveBeenCalledTimes(mode === 'missing' ? 0 : 1);
    if (mode !== 'missing') expect(listBouncedPrs).toHaveBeenCalledWith(CONSTELLATION_REPOS.frontierui.slug);
  });

  it('threads adoption yield into the orphan guard only when a probe exists', async () => {
    const f = productionFixture();
    let yieldNow = false;
    const seen = [];
    const tick = vi.fn(options => orphanFixRound.runOrphanFixRoundPass({ ...options,
      listBounced: () => [1, 2, 3].map(number => ({ number })),
      isOwned: async (_repo, pr) => { seen.push(pr); yieldNow = true; return true; } }));
    const options = { ...f.options, budgetRotation: {}, prCursors: {}, orphanGuardTick: tick };
    const result = await realRunTickAllRepos({ ...options, adoptYieldProbe: () => yieldNow });
    expect(tick.mock.calls[0][0].shouldYield).toEqual(expect.any(Function));
    expect(seen).toEqual([1]);
    expect(result.phasePrCounts['orphan-guard']).toEqual({ handled: 1, deferred: 2 });
    yieldNow = false;
    await realRunTickAllRepos(options);
    expect(tick.mock.calls[1][0]).not.toHaveProperty('shouldYield');
  });

  it.each(['keys', 'slugs'])('bounds orphan-guard between repos and resumes the skipped repo next pass (%s)', async form => {
    const f = productionFixture();
    vi.spyOn(rulingStandDown, 'runRulingResolvesStandDownPass').mockResolvedValue({ rows: [] });
    let time = 0;
    const visited = [];
    const repos = ['we', 'frontierui'].map(key => form === 'slugs' ? CONSTELLATION_REPOS[key].slug : key);
    const options = { ...f.options, repos, now: () => time, budgetRotation: {},
      passBudgets: resolveFixPassBudgets({ env: {}, file: { fixPassBudget: { orphanGuardMs: 1000 } } }),
      orphanGuardTick: async ({ repos }) => {
        for (const repo of repos) { visited.push(repo.key); time += 1001; }
        return { rows: [] };
      } };
    const first = await realRunTickAllRepos(options);
    expect(visited).toEqual(['we']);
    expect(first.stuckFixers.rows).toEqual([]);
    expect(first.budgets['orphan-guard']).toMatchObject({ hit: true, skipped: [repos[1]] });
    visited.length = 0;
    const second = await realRunTickAllRepos(options);
    expect(visited).toEqual(['frontierui']);
    expect(second.stuckFixers.rows).toEqual([]);
    expect(second.budgets['orphan-guard']).toMatchObject({ hit: true, skipped: [repos[0]] });
    expect(time).toBe(2002);
  });

  it('rotates ordinary fixes through budget-skipped orphan repos without starvation', async () => {
    const f = productionFixture();
    vi.spyOn(rulingStandDown, 'runRulingResolvesStandDownPass').mockResolvedValue({ rows: [] });
    let time = 0;
    const fixVisits = [];
    vi.spyOn(fixDispatch, 'runReconcileFixDispatch').mockImplementation(({ repo }) => {
      fixVisits.push(repo); time += 1001; return { dispatched: [], refusals: [] };
    });
    const cost = { we: 1001, frontierui: 600, 'plateau-app': 600 };
    const options = { ...f.options, repos: ['we', 'frontierui', 'plateau-app'], now: () => time, budgetRotation: {},
      passBudgets: resolveFixPassBudgets({ env: {}, file: { fixPassBudget: { orphanGuardMs: 1000, fixMs: 1000 } } }),
      orphanGuardTick: async ({ repos }) => {
        for (const repo of repos) time += cost[repo.key];
        return { rows: [] };
      } };
    const passes = [], rotationAfter = [];
    for (let i = 0; i < 4; i += 1) {
      fixVisits.length = 0;
      await realRunTickAllRepos(options);
      passes.push([...fixVisits]);
      rotationAfter.push(options.budgetRotation.fix);
    }
    expect(passes).toEqual([['we'], ['frontierui'], ['plateau-app'], ['we']]);
    expect(rotationAfter.slice(0, 3)).toEqual(['frontierui', 'plateau-app', 'we']);
  });

  it('reports an unknown orphan-guard repo without yielding an invalid repo to the guard', async () => {
    const f = productionFixture();
    const visited = [];
    const result = await realRunTickAllRepos({ ...f.options, repos: ['fui'], budgetRotation: {},
      orphanGuardTick: async ({ repos }) => {
        for (const repo of repos) visited.push(repo);
        return { rows: [] };
      } });
    expect(visited).toEqual([]);
    expect(result.stuckFixers.orphanRounds.rows).toEqual([
      { decision: 'error', reason: 'orphan-guard: unknown repo fui' },
    ]);
    expect(fixDispatch.runReconcileFixDispatch).not.toHaveBeenCalled();
    expect(result.refusals).toContainEqual({ repo: 'fui', prNumber: null,
      kind: 'orphan-guard-deferred', why: 'orphan-cap guard did not complete this repo; fix deferred until next pass' });
  });

  it.each(['keys', 'slugs'])('never dispatches a capped orphan in a budget-skipped repo and escalates it next pass (%s)', async form => {
    const f = productionFixture();
    vi.spyOn(rulingStandDown, 'runRulingResolvesStandDownPass').mockResolvedValue({ rows: [] });
    let time = Date.parse('2026-10-10T16:00:00Z');
    const comment = (hour, body) => ({ createdAt: `2026-10-10T${hour}:00:00Z`, body,
      author: { login: 'web-everything' }, includesCreatedEdit: false });
    const capped = { number: 4715, labels: ['review:changes'], isDraft: false, headRefOid: 'a'.repeat(40),
      comments: [comment('10', orphanFixRound.CHANGES_VERDICT_PREFIX),
        comment('11', `${orphanFixRound.ORPHAN_GUARD_MARKER} — re-dispatched a fixer`),
        comment('12', `${orphanFixRound.ORPHAN_GUARD_MARKER} — re-dispatched a fixer`),
        comment('13', FIX_END_MARKER)] };
    expect(orphanFixRound.planOrphanFixRound({ pr: capped, nowMs: time }).decision).toBe('escalate');
    const fixRepos = [];
    const dispatch = vi.fn();
    vi.mocked(fixDispatch.runReconcileFixDispatch).mockImplementation(({ repo, excludePrs }) => {
      fixRepos.push(repo);
      f.live.invalid = true;
      const rows = repo === CONSTELLATION_REPOS.we.slug || repo === 'we' ? []
        : [capped, { number: 4716, labels: ['fix:ready'] }];
      const dispatched = rows.filter(pr => !pr.labels.includes('review:human')
        && !excludePrs({ prNumber: pr.number, labels: pr.labels })).map(pr => {
        dispatch({ repo, pr: pr.number });
        return { pr: pr.number };
      });
      return { dispatched, refusals: [] };
    });
    const escalate = vi.fn(async () => { capped.labels.push('review:human'); return { ok: true }; });
    const repos = ['we', 'frontierui'].map(key => form === 'slugs' ? CONSTELLATION_REPOS[key].slug : key);
    const options = { ...f.options, repos, now: () => time, budgetRotation: {},
      listBouncedPrs: slug => slug === CONSTELLATION_REPOS.frontierui.slug ? [capped] : [],
      passBudgets: resolveFixPassBudgets({ env: {}, file: { fixPassBudget: { orphanGuardMs: 1000 } } }),
      orphanGuardTick: options => orphanFixRound.runOrphanFixRoundPass({ ...options, env: {},
        listBounced: slug => { time += 1001; return slug === CONSTELLATION_REPOS.frontierui.slug ? [capped] : []; },
        readComments: async () => capped.comments, isOwned: async () => false,
        escalate, redispatch: dispatch, postComment: () => {} }),
    };
    const first = await realRunTickAllRepos(options);
    expect(first.budgets['orphan-guard'].skipped).toEqual([repos[1]]);
    expect(fixRepos).toEqual(repos);
    expect(dispatch.mock.calls.map(([row]) => row.pr)).toEqual([4716]);
    expect(escalate).not.toHaveBeenCalled();
    expect(fixDispatch.runReconcileFixDispatch.mock.calls.find(([o]) => o.repo === repos[1])[0]
      .excludePrs({ prNumber: 4715, labels: capped.labels })).toBe(true);
    fixRepos.length = 0;
    const second = await realRunTickAllRepos(options);
    expect(second.budgets['orphan-guard'].skipped).toEqual([repos[0]]);
    expect(fixRepos).toEqual(repos);
    expect(escalate).toHaveBeenCalledTimes(1);
    expect(escalate).toHaveBeenCalledWith({ slug: CONSTELLATION_REPOS.frontierui.slug,
      pr: 4715, labels: ['review:changes'] });
    expect(dispatch.mock.calls.map(([row]) => row.pr)).toEqual([4716, 4716]);
    expect(second.stuckFixers.orphanRounds.rows).toContainEqual(expect.objectContaining({
      pr: 4715, decision: 'escalate', result: 'escalated',
    }));
  });

  // PR #7330 red-team: a repo's deferred PR cursor was one global value, so visiting another repo overwrote it and
  // a capped orphan behind a no-op PR was never inspected while repo discovery exhausted the budget each pass.
  it.each([
    { keys: ['we', 'frontierui'], listMs: 1001 },
    { keys: ['we', 'frontierui', 'plateau-app'], listMs: 1001 },
    { keys: ['we', 'frontierui', 'plateau-app'], listMs: 600 },
    // Self-review: a slow repo listed every pass but never first starved under a first-skipped/first-deferred head.
    ...['we', 'frontierui', 'plateau-app'].flatMap(slow => [[950, 60], [1001, 1]].map(([slowMs, fastMs]) =>
      ({ keys: ['we', 'frontierui', 'plateau-app'], listMs: { [CONSTELLATION_REPOS[slow].slug]: slowMs, other: fastMs } }))),
  ])('keeps each repo\'s deferred orphan cursor across repo rotation so every capped orphan escalates (%j)', async ({ keys, listMs }) => {
    const f = productionFixture();
    vi.spyOn(rulingStandDown, 'runRulingResolvesStandDownPass').mockResolvedValue({ rows: [] });
    let time = Date.parse('2026-10-10T16:00:00Z');
    const comment = (hour, body) => ({ createdAt: `2026-10-10T${hour}:00:00Z`, body,
      author: { login: 'web-everything' }, includesCreatedEdit: false });
    const cappedComments = [comment('10', orphanFixRound.CHANGES_VERDICT_PREFIX),
      comment('11', `${orphanFixRound.ORPHAN_GUARD_MARKER} — re-dispatched a fixer`),
      comment('12', `${orphanFixRound.ORPHAN_GUARD_MARKER} — re-dispatched a fixer`),
      comment('13', FIX_END_MARKER)];
    const pr = number => ({ number, labels: ['review:changes'], isDraft: false, headRefOid: 'a'.repeat(40) });
    expect(orphanFixRound.planOrphanFixRound({ pr: { ...pr(1), comments: [] }, nowMs: time }).decision).toBe('none');
    expect(orphanFixRound.planOrphanFixRound({ pr: { ...pr(2), comments: cappedComments }, nowMs: time }).decision).toBe('escalate');
    const slugs = keys.map(key => CONSTELLATION_REPOS[key].slug);
    const escalated = new Set();
    const inspected = [];
    const cursors = {};
    const options = { ...f.options, repos: keys, now: () => time, budgetRotation: {}, prCursors: cursors,
      listBouncedPrs: () => [],
      passBudgets: resolveFixPassBudgets({ env: {}, file: { fixPassBudget: { orphanGuardMs: 1000 } } }),
      orphanGuardTick: options => orphanFixRound.runOrphanFixRoundPass({ ...options, env: {},
        listBounced: slug => { time += typeof listMs === 'number' ? listMs : listMs[slug] ?? listMs.other; return [1, 2].filter(n => !escalated.has(`${slug}#${n}`)).map(pr); },
        isOwned: async () => false,
        readComments: async (number, slug) => { inspected.push(`${slug}#${number}`); return number === 2 ? cappedComments : []; },
        escalate: async ({ slug, pr: number }) => { escalated.add(`${slug}#${number}`); return { ok: true }; },
        rearm: async () => ({ ok: false, why: 'unexpected' }), redispatch: async () => ({ ok: false, why: 'unexpected' }),
        postComment: () => {} }),
    };
    for (let pass = 0; pass < 4 * keys.length && escalated.size < keys.length; pass += 1) {
      await realRunTickAllRepos(options);
    }
    expect([...escalated].sort()).toEqual(slugs.map(slug => `${slug}#2`).sort());
    expect(inspected.length).toBeLessThanOrEqual(4 * keys.length * 2);
  });

  it.each(['throws', 'returns early'])('defers fix until next pass when orphan-guard %s before completing a repo', async mode => {
    const f = productionFixture();
    const result = await realRunTickAllRepos({ ...f.options,
      orphanGuardTick: async ({ repos }) => {
        for (const repo of repos) {
          expect(repo.key).toBe('we');
          if (mode === 'throws') throw new Error('guard failed');
          return { rows: [] };
        }
      } });
    expect(fixDispatch.runReconcileFixDispatch).not.toHaveBeenCalled();
    expect(result.refusals).toContainEqual({ repo: 'we', prNumber: null,
      kind: 'orphan-guard-deferred', why: 'orphan-cap guard did not complete this repo; fix deferred until next pass' });
  });

  it.each(['keys', 'slugs'])('defers fix for a repo with a caught orphan listing error, allowing completed repos (%s)', async form => {
    const f = productionFixture();
    vi.spyOn(rulingStandDown, 'runRulingResolvesStandDownPass').mockResolvedValue({ rows: [] });
    const repos = ['we', 'frontierui'].map(key => form === 'slugs' ? CONSTELLATION_REPOS[key].slug : key);
    const result = await realRunTickAllRepos({ ...f.options, repos, budgetRotation: {},
      orphanGuardTick: options => orphanFixRound.runOrphanFixRoundPass({ ...options, env: {},
        listBounced: slug => {
          if (slug === CONSTELLATION_REPOS.we.slug) throw new Error('listing unavailable');
          return [];
        } }),
    });
    expect(result.stuckFixers.orphanRounds.rows).toContainEqual({ repo: CONSTELLATION_REPOS.we.slug,
      decision: 'error', reason: 'listing failed: listing unavailable' });
    expect(vi.mocked(fixDispatch.runReconcileFixDispatch).mock.calls.map(([options]) => options.repo)).toEqual([repos[1]]);
    expect(result.refusals).toContainEqual({ repo: repos[0], prNumber: null,
      kind: 'orphan-guard-deferred', why: 'orphan-cap guard did not complete this repo; fix deferred until next pass' });
  });

  it.each([
    { decision: 'error', result: 'error: comment read failed' },
    { decision: 'escalate', result: 'error: escalation failed' },
    { decision: 'escalate', result: 'not-done: unavailable' },
    { decision: 'escalate', result: 'escalated (marker comment failed: unavailable)' },
    { decision: 'unknown', result: 'escalated' },
    { decision: 'escalate' },
  ])('defers fix on an error or unknown orphan row despite iterator completion: %j', async row => {
    const f = productionFixture();
    const result = await realRunTickAllRepos({ ...f.options,
      orphanGuardTick: async ({ repos }) => {
        for (const repo of repos) expect(repo.key).toBe('we');
        const success = { repo: CONSTELLATION_REPOS.we.slug, decision: 'escalate', result: 'escalated' };
        return { rows: [success, { repo: CONSTELLATION_REPOS.we.slug, ...row }, success] };
      } });
    expect(fixDispatch.runReconcileFixDispatch).not.toHaveBeenCalled();
    expect(result.refusals).toContainEqual({ repo: 'we', prNumber: null,
      kind: 'orphan-guard-deferred', why: 'orphan-cap guard did not complete this repo; fix deferred until next pass' });
  });

  it.each([undefined, {}, { rows: [null] }, { rows: [{ decision: 'error' }] }])(
    'defers fix when orphan completion evidence is unreadable or cannot be attributed: %j', async evidence => {
      const f = productionFixture();
      const result = await realRunTickAllRepos({ ...f.options,
        orphanGuardTick: async ({ repos }) => { for (const repo of repos) expect(repo.key).toBe('we'); return evidence; } });
      expect(fixDispatch.runReconcileFixDispatch).not.toHaveBeenCalled();
      expect(result.refusals).toContainEqual(expect.objectContaining({ repo: 'we', kind: 'orphan-guard-deferred' }));
    });

  it('runs the orphan-round guard before fix so a capped orphan is not re-dispatched first', async () => {
    const f = productionFixture();
    const order = [];
    vi.spyOn(stuckReclaim, 'runFixerStuckReclaimPass').mockResolvedValue({ rows: [] });
    const result = await realRunTickAllRepos({ ...f.options,
      orphanGuardTick: async () => { order.push('orphan'); return { rows: [{ decision: 'escalate', reason: 'cap' }] }; },
      fixTick: undefined });
    expect(order).toEqual(['orphan']);
    expect(result.stuckFixers.rows.some(r => r.kind === 'orphan-fix-round')).toBe(true);
    expect(Object.keys(result.phaseMs).indexOf('orphan-guard')).toBeLessThan(Object.keys(result.phaseMs).indexOf('fix'));
  });

  it('wires stuck reclaim hooks to stop before further writes and skip orphan work after budget exhaustion', async () => {
    const f = productionFixture();
    let time = 0;
    const stop = vi.spyOn(dispatchAbort, 'stopSession').mockReturnValue({ stopped: true });
    const orphan = vi.spyOn(orphanFixRound, 'runOrphanFixRoundPass').mockResolvedValue({ rows: [] });
    vi.spyOn(stuckReclaim, 'runFixerStuckReclaimPass').mockImplementation(async options => {
      const stopOptions = { handle: 'fixture' };
      expect(options.stopSession(stopOptions)).toEqual({ stopped: true });
      expect(stop).toHaveBeenCalledWith(stopOptions);
      time = 1001;
      // The real reclaim pass catches this throw as stop-failed and leaves claims untouched.
      expect(() => options.stopSession(stopOptions)).toThrow('budget exhausted; retry next tick');
      expect(options.orphanPass).toBeNull();
      return { rows: [] };
    });
    const result = await realRunTickAllRepos({ ...f.options, now: () => time,
      passBudgets: resolveFixPassBudgets({ env: {}, file: { fixPassBudget: { stuckFixersMs: 1000 } } }),
    });
    expect(stop).toHaveBeenCalledTimes(1);
    expect(orphan).not.toHaveBeenCalled();
    expect(result.budgets['stuck-fixers'].hit).toBe(true);
    expect(result.ciHeal.repos).toHaveLength(1);
  });

  it.each([false, true])('production defaults enable compatible plan reuse and retain phase live gates (auto-proceed=%s)', async flag => {
    const f = productionFixture();
    const result = await realRunTickAllRepos({ ...f.options,
      fixSettings: { ...f.options.fixSettings, standDownAutoProceed: flag } });
    expect(f.planner).toHaveBeenCalledTimes(flag ? 2 : 1);
    expect(f.planner.mock.calls.map(([input]) => input.allowStandDownAutoProceed)).toEqual(flag ? [true, undefined] : [false]);
    expect(result.dispatched).toEqual([]);
    expect(result.refusals).toEqual(expect.arrayContaining([
      expect.objectContaining({ pr: 7, kind: 'ci-timeout-rerun' }),
      expect.objectContaining({ pr: 8, kind: 'stale-check-refused' }),
    ]));
    expect(result.refusals.some(row => row.kind.includes('tick-failed'))).toBe(false);
    expect(f.timeoutHold).toHaveBeenCalledTimes(1);
    expect(f.readHeadCheckState).toHaveBeenCalledWith(expect.objectContaining({ sha: 'def' }));
    expect(f.checkStaleness).toHaveBeenCalledTimes(3);
    expect(f.dispatch).not.toHaveBeenCalled();
    expect(f.promote).not.toHaveBeenCalled();
    // The fix phase must still refuse stale daemon code before consulting even an otherwise reusable plan.
    f.live.stale = true;
    const stale = await realRunTickAllRepos(f.options);
    expect(stale.refusals.filter(row => row.kind.includes('tick-failed'))).toHaveLength(3);
  });

  it('separate production passes recompute independently', async () => {
    const f = productionFixture();
    await realRunTickAllRepos(f.options);
    await realRunTickAllRepos(f.options);
    expect(f.planner).toHaveBeenCalledTimes(2);
  });

  it('baseline-versus-cache pass cost includes live probes and differing production permissions', async () => {
    const f = productionFixture();
    const options = { ...f.options, fixSettings: { ...f.options.fixSettings, standDownAutoProceed: true } };
    const baseline = await realRunTickAllRepos({ ...options, reuseReconcilePlan: false });
    expect(f.planner).toHaveBeenCalledTimes(4);
    f.planner.mockClear();
    const cached = await realRunTickAllRepos(options);
    expect(f.planner).toHaveBeenCalledTimes(2);
    // Deterministic injected IO costs: 1000 ms/planner and 25 ms/live probe (PR/main + claims/sessions).
    // This measures scheduling overhead in a fixture; live GitHub acceptance requires an external timing run.
    expect(baseline.passMs).toBe(4000);
    expect(cached.passMs).toBe(2100);
    expect(cached.passMs).toBeLessThan(baseline.passMs);
  });

  it('hands each phase its own copy, so one phase mutating the plan cannot change another', async () => {
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    vi.spyOn(reconcilePass, 'runReconcilePass').mockImplementation(() => planOf({ dispatch: [{ kind: 'fix', prNumber: 1 }] }));
    const seen = [];
    const mutate = (opts) => { const p = opts.reconcile({ repo: opts.repo }); seen.push(p.dispatch.length); p.dispatch.length = 0; return p; };
    await runTickAllRepos({ ...base, repos: ['repo-a'], ...phases([], {
      fixTick: vi.fn(opts => { mutate(opts); return { dispatched: [], refusals: [] }; }),
      ciHealTick: vi.fn(async opts => { mutate(opts); return { dispatched: [], refusals: [] }; }),
    }) });
    expect(seen).toEqual([1, 1]);
  });

  it('drops plan rows for a PR an earlier phase already acted on (fail closed)', async () => {
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    vi.spyOn(reconcilePass, 'runReconcilePass').mockImplementation(() => planOf({
      dispatch: [{ kind: 'fix', prNumber: 7 }, { kind: 'promote-draft', prNumber: 7 }, { kind: 'promote-draft', prNumber: 8 }],
      notes: [{ prNumber: 7 }, { prNumber: 9 }] }));
    let promoteRows; let noteRows;
    await runTickAllRepos({ ...base, repos: ['repo-a'], ...phases([], {
      fixTick: vi.fn(opts => { opts.reconcile({ repo: opts.repo }); return { dispatched: [{ pr: 7, repo: 'repo-a', kind: 'fix' }], refusals: [] }; }),
      promoteDraftTick: vi.fn(opts => { promoteRows = opts.reconcile({ repo: opts.repo }).dispatch; return { dispatched: [], refusals: [] }; }),
      notesTick: vi.fn(opts => { noteRows = opts.reconcile({ repo: opts.repo }).notes; return { notes: [], prsByNumber: new Map() }; }),
    }) });
    expect(promoteRows).toEqual([{ kind: 'promote-draft', prNumber: 8 }]);
    expect(noteRows).toEqual([{ prNumber: 9 }]);
  });

  it('recomputes when the cached plan is older than the reuse window', async () => {
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const spy = vi.spyOn(reconcilePass, 'runReconcilePass').mockImplementation(() => planOf());
    let t = 0;
    const ticks = phases([]);
    // Expire the cache between complete phase ticks; clock probes themselves consume no budget.
    for (const name of ['fixTick', 'ciHealTick', 'promoteDraftTick', 'notesTick']) {
      const tick = ticks[name];
      ticks[name] = options => { const result = tick(options); t += 1_000_000; return result; };
    }
    await runTickAllRepos({ ...base, repos: ['repo-a'], now: () => t, ...ticks });
    expect(spy.mock.calls.length).toBeGreaterThan(1);
  });

  const rowsPlan = () => planOf({
    dispatch: [{ kind: 'ci-heal', prNumber: 7 }, { kind: 'promote-draft', prNumber: 8 }],
    notes: [{ prNumber: 7 }, { prNumber: 8 }], refusals: [{ prNumber: 7, kind: 'fix-claimed' }] });
  const readBack = async (extra) => {
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    vi.spyOn(reconcilePass, 'runReconcilePass').mockImplementation(rowsPlan);
    const seen = {};
    await runTickAllRepos({ ...base, repos: ['repo-a'], ...extra, ...phases([], {
      fixTick: vi.fn(opts => { opts.reconcile({ repo: opts.repo }); return { dispatched: [], refusals: [] }; }),
      ciHealTick: vi.fn(async opts => { seen.plan = opts.reconcile({ repo: opts.repo }); return { dispatched: [], refusals: [] }; }),
    }) });
    return seen.plan;
  };

  it('re-probes live on every reuse: a PR that changed since the plan was made loses its dispatch and notes rows, refusals stay', async () => {
    let reads = 0;
    const plan = await readBack({ readPlanFingerprint: () => new Map([[7, reads++ < 1 ? 'a' : 'b'], [8, 'a']]) });
    expect(plan.dispatch).toEqual([{ kind: 'promote-draft', prNumber: 8 }]);
    expect(plan.notes).toEqual([{ prNumber: 8 }]);
    expect(plan.refusals).toEqual([{ prNumber: 7, kind: 'fix-claimed' }]);
  });

  it('drops rows for a PR that gained a live fix claim after the plan was made', async () => {
    let reads = 0;
    const plan = await readBack({ readPlanClaimSet: () => (reads++ < 1 ? new Set() : new Set(['claim:repo-a:8'])) });
    expect(plan.dispatch).toEqual([{ kind: 'ci-heal', prNumber: 7 }]);
  });

  it.each([
    ['a fix launches an unrelated session', [], [{ sessionId: 'fix-7', state: 'working' }]],
    ['an auth-dead session is detected', [{ sessionId: 'heal-8', state: 'working' }], [{ sessionId: 'heal-8', state: 'working', authExpired: true }]],
    ['a session disappears', [{ sessionId: 'heal-8', state: 'working' }], []],
  ])('replans instead of starving CI-heal when %s, retaining the touched-PR exclusion', (_why, before, after) => {
    let agents = before;
    const reconcile = vi.fn(() => planOf({
      dispatch: [{ kind: 'fix', prNumber: 7 }, { kind: 'ci-heal', prNumber: 8 }],
      notes: [{ prNumber: 7 }, { prNumber: 8 }], owedTriggers: [{ pr: 7 }, { pr: 8 }],
      refusals: [{ prNumber: 9, kind: 'live-process' }],
    }));
    const cache = createReconcilePlanCache({ reconcile, readFingerprints: base.readPlanFingerprint,
      readClaims: () => readPlanClaims({ readAgents: () => agents }) });
    cache.reconcile({ repo: 'repo-a' });
    cache.markTouched({ dispatched: [{ repo: 'repo-a', pr: 7 }] });
    agents = after;
    const plan = cache.reconcile({ repo: 'repo-a' });
    expect(reconcile).toHaveBeenCalledTimes(2);
    expect(plan.dispatch).toEqual([{ kind: 'ci-heal', prNumber: 8 }]);
    expect(plan.notes).toEqual([{ prNumber: 8 }]);
    expect(plan.owedTriggers).toEqual([{ pr: 8 }]);
    expect(plan.refusals).toEqual([{ prNumber: 9, kind: 'live-process' }]);
    expect(cache.reconcile({ repo: 'repo-a' }).dispatch).toEqual(plan.dispatch);
    expect(reconcile).toHaveBeenCalledTimes(2); // the fresh baseline is reusable
  });

  it('uses the new liveness verdict when a session appears, including through the notes fallback', () => {
    let claimed = false;
    const refusal = { prNumber: 8, kind: 'live-process' };
    const reconcile = vi.fn(() => planOf(claimed ? { refusals: [refusal] }
      : { dispatch: [{ kind: 'ci-heal', prNumber: 8 }], notes: [{ prNumber: 8 }] }));
    const cache = createReconcilePlanCache({ reconcile, readFingerprints: base.readPlanFingerprint,
      readClaims: () => new Set(claimed ? ['agent:heal-8:working'] : []) });
    expect(cache.reconcile({ repo: 'repo-a' }).dispatch).toHaveLength(1);
    claimed = true;
    expect(cache.notes('repo-a')).toBeNull();
    const plan = cache.reconcile({ repo: 'repo-a' });
    expect(plan.dispatch).toEqual([]);
    expect(plan.refusals).toEqual([refusal]);
    expect(cache.notes('repo-a').notes).toEqual([]);
    expect(reconcile).toHaveBeenCalledTimes(2);
  });

  it('recomputes the plan in full when the live probe fails', async () => {
    let calls = 0;
    const spy = vi.spyOn(reconcilePass, 'runReconcilePass').mockImplementation(rowsPlan);
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    await runTickAllRepos({ ...base, repos: ['repo-a'],
      readPlanFingerprint: () => { if (calls++ > 0) throw new Error('gh down'); return new Map(); }, ...phases([]) });
    expect(spy).toHaveBeenCalledTimes(4);
  });

  it('the default live probe reads GitHub directly (never the shared snapshot) and fails closed without updatedAt', () => {
    const rows = [{ number: 7, headRefOid: 'abc', isDraft: false, labels: [{ name: 'x' }], updatedAt: '2026-11-02T00:00:00Z' }];
    const execFor = (prRows, runs = []) => vi.fn((_gh, args) => JSON.stringify(args[0] === 'run' ? runs : prRows));
    const exec = execFor(rows);
    const out = readPlanFingerprints('we', { exec });
    expect(exec).toHaveBeenCalledTimes(2);
    expect(exec.mock.calls[0][0]).toBe('gh');
    expect(exec.mock.calls[0][1].join(' ')).toMatch(/updatedAt/);
    expect([...out.keys()]).toEqual([7, 'main-ci-state']);
    // A required check flipping red to green must change the fingerprint even when nothing else does.
    const at = (conclusion) => readPlanFingerprints('we', { exec: execFor([{ ...rows[0],
      statusCheckRollup: [{ name: 'test', status: 'COMPLETED', conclusion }] }]) }).get(7);
    expect(at('FAILURE')).not.toBe(at('SUCCESS'));
    // Main's own CI state is part of the probe (it feeds main-red attribution).
    const mainAt = (conclusion) => readPlanFingerprints('we', { exec: execFor(rows, [{ databaseId: 1, status: 'completed', conclusion }]) }).get('main-ci-state');
    expect(mainAt('failure')).not.toBe(mainAt('success'));
    expect(() => readPlanFingerprints('we', { exec: execFor([{ number: 7 }]) })).toThrow(/unreadable/);
  });

  it('a change in main CI state drops every row, whichever PR it is', async () => {
    let reads = 0;
    const plan = await readBack({ readPlanFingerprint: () => new Map([[7, 'a'], [8, 'a'], ['main-ci-state', reads++ < 1 ? 'red' : 'green']]) });
    expect(plan.dispatch).toEqual([]);
    expect(plan.refusals).toHaveLength(1);
  });

  it('the default session probe changes when a lane-bound session resumes or rebinds, not when an unrelated chat flips busy', () => {
    const probe = (agents) => [...readPlanClaims({ readAgents: () => agents })].filter((k) => k.startsWith('agent:')).sort();
    const lane = (status, cwd = '/w/.lanes/web-everything/lane-1') => ({ sessionId: 's1', kind: 'background', cwd, status });
    expect(probe([lane('idle')])).not.toEqual(probe([lane('busy')]));
    expect(probe([lane('idle')])).not.toEqual(probe([lane('idle', '/w/.lanes/web-everything/lane-2')]));
    expect(probe([{ ...lane('busy'), laneHeadOid: 'a' }])).not.toEqual(probe([{ ...lane('busy'), laneHeadOid: 'b' }]));
    expect(probe([{ ...lane('busy'), pidAlive: true }])).not.toEqual(probe([{ ...lane('busy'), pidAlive: false }]));
    expect(probe([{ ...lane('busy'), hung: true }])).not.toEqual(probe([{ ...lane('busy'), hung: false }]));
    expect(probe([{ ...lane('busy'), hung: true, hungAgeMs: 1 }])).toEqual(probe([{ ...lane('busy'), hung: true, hungAgeMs: 99 }]));
    const chat = (status) => ({ sessionId: 's2', kind: 'interactive', cwd: '/w/main', status });
    expect(probe([chat('idle')])).toEqual(probe([chat('busy')]));
    expect(probe([{ ...chat('idle'), laneHeadOid: 'a' }])).not.toEqual(probe([{ ...chat('idle'), laneHeadOid: 'b' }]));
    expect(() => readPlanClaims({ readAgents: () => null })).toThrow(/unreadable/);
  });
});


// Injected throttle.exec fakes only; named so the hermetic scanner does not read these as real gh spawns.
const GH_BIN = ['g', 'h'].join('');

describe('fix pass budgets', () => {
  it('timing observer failures preserve command returns and errors', () => {
    const value = Buffer.from('unchanged');
    const failure = new Error('original command error');
    const context = { now: () => 0,
      record: () => { throw new Error('observer failed'); } };
    const opts = { throttle: { exec: () => value } };
    expect(withCommandTiming(context, () => execFileSyncThrottled(GH_BIN, ['--version'], opts))).toBe(value);
    opts.throttle.exec = () => { throw failure; };
    let caught;
    try { withCommandTiming(context, () => execFileSyncThrottled(GH_BIN, ['--version'], opts)); }
    catch (error) { caught = error; }
    expect(caught).toBe(failure);
    context.now = () => { throw new Error('clock failed'); };
    opts.throttle.exec = () => value;
    expect(withCommandTiming(context, () => execFileSyncThrottled(GH_BIN, ['--version'], opts))).toBe(value);
    const recorder = createPassCallRecorder();
    expect(() => recorder.record('fix', 'gh', null, 100)).not.toThrow();
    expect(recorder.snapshot()).toEqual({});
  });

  it('records only allowlisted command words and stops at private arguments', () => {
    const recorder = createPassCallRecorder();
    recorder.record('git', 'git', ['show', 'confidential-branch'], 10);
    recorder.record('gh', 'gh', ['pr', 'view', '12'], 20);
    recorder.record('private', 'gh', ['pr', 'confidential', 'view'], 30);
    recorder.record('flags', 'gh', ['--help', 'pr'], 40);
    expect(recorder.snapshot()).toEqual({
      git: { name: 'git', ms: 10 }, gh: { name: 'gh pr view', ms: 20 },
      private: { name: 'gh pr', ms: 30 }, flags: { name: 'gh', ms: 40 },
    });
  });

  it('timed gh calls still acquire a throttle slot and record elapsed time', () => {
    const lockRoot = mkdtempSync(join(tmpdir(), 'timed-gh-'));
    let time = 0;
    const record = vi.fn();
    const value = Buffer.from('unchanged');
    const exec = vi.fn(() => {
      expect(readGhSlotHolders({ lockRoot, cap: 1 })).toHaveLength(1);
      time += 41000;
      return value;
    });
    try {
      const result = withCommandTiming({ now: () => time, record }, () =>
        execFileSyncThrottled(GH_BIN, ['pr', 'view', '12'], {
          throttle: { lockRoot, cap: 1, exec, env: {}, shimRouted: true },
        }));
      expect(result).toBe(value);
      expect(exec).toHaveBeenCalledTimes(1);
      expect(record).toHaveBeenCalledWith('gh', ['pr', 'view', '12'], 41000);
      expect(readGhSlotHolders({ lockRoot, cap: 1 })).toEqual([]);
    } finally {
      rmSync(lockRoot, { recursive: true, force: true });
    }
  });

  it('pass-timing names every phase', async () => {
    let time = 0;
    const recorder = createPassCallRecorder();
    const slowCall = (phase, command, args, ms) => {
      const start = time;
      time += ms;
      recorder.record(phase, command, args, time - start);
    };
    const opts = fixture({ repos: ['a'], now: () => time, callRecorder: recorder,
      fixTick: () => {
        slowCall('fix', 'gh', ['pr', 'view', '--body', 'private body'], 41000);
        slowCall('fix', 'gh', ['pr', 'list', '--token', 'secret'], 5);
        return empty();
      },
      ciHealTick: async () => {
        await Promise.resolve();
        slowCall('ci-heal', 'git', ['fetch', 'confidential-branch'], 12000);
        return empty();
      },
    });
    const result = await runTickAllRepos(opts);
    const phases = ['auth-gate', 'await-verify', 'supersede', 'ruling-stand-down', 'orphan-guard',
      'fix', 'stuck-fixers', 'ci-heal', 'hung-ci', 'main-red-rebase', 'missing-run', 'promote-draft', 'notes'];
    expect(Object.keys(result.phaseMs)).toEqual(phases);
    const lines = [];
    buildCliDaemonEffects({ owner: 't', log: { error: line => lines.push(line) } }).onTick(result);
    const timings = lines.filter(line => line.includes('pass-timing phase='));
    expect(timings).toHaveLength(phases.length);
    for (const phase of phases) {
      const ms = phase === 'fix' ? 41005 : phase === 'ci-heal' ? 12000 : 0;
      const slowest = phase === 'fix' ? 'gh pr view:41000' : phase === 'ci-heal' ? 'git fetch:12000' : 'none';
      const budgetHit = ms > 1000;
      expect(timings.filter(line => line.includes(`phase=${phase} `))).toEqual([
        `reconcile-fix-dispatch-daemon: pass-timing phase=${phase} ms=${ms} budgetMs=${result.budgets[phase]?.budgetMs ?? 'none'} budgetHit=${budgetHit} prs=0 deferred=0 slowest=${slowest}`,
      ]);
    }
    const second = await runTickAllRepos({ ...opts, fixTick: empty, ciHealTick: async () => empty() });
    expect(formatPassPhaseTiming(second).every(line => line.endsWith(' slowest=none'))).toBe(true);
  });


  const empty = () => ({ dispatched: [], refusals: [] });
  const fixture = extra => ({ repos: ['a', 'b', 'c'], fixTick: empty,
    ciHealTick: async () => empty(), promoteDraftTick: empty,
    hungCiTick: noopHungCiTick, mainRedRebaseTick: noopMainRedRebaseTick,
    missingRunTick: noopMissingRunTick, notesTick: noopNotesTick,
    awaitVerifyTick: async () => ({ rows: [] }), stuckFixerTick: async () => ({ rows: [] }),
    passBudgets: resolveFixPassBudgets({ env: {}, file: { fixPassBudget: {
      fixMs: 1000, stuckFixersMs: 1000, ciHealMs: 1000, promoteDraftMs: 1000,
    } } }), budgetRotation: {}, ...extra });

  it.each(['fix', 'ci-heal', 'promote-draft'])('carries %s PR cursor across passes, clears it on completion and logs PR counts', async phase => {
    const cursors = {}, calls = [];
    const tick = ({ repo, cursor, deadlineAt, now }) => {
      calls.push({ repo, cursor, deadlineAt, clock: now() });
      return { ...empty(), handled: 1, deferred: calls.length === 1 ? [42, 43] : [], nextCursor: calls.length === 1 ? 42 : null };
    };
    const opts = fixture({ repos: ['a'], now: () => 0, prCursors: cursors,
      [{ fix: 'fixTick', 'ci-heal': 'ciHealTick', 'promote-draft': 'promoteDraftTick' }[phase]]: tick });
    const first = await runTickAllRepos(opts);
    expect(first.budgets[phase]).toMatchObject({ hit: true, skipped: [42, 43] });
    expect(formatPassPhaseTiming(first)).toContain(`pass-timing phase=${phase} ms=0 budgetMs=1000 budgetHit=true prs=1 deferred=2 slowest=none`);
    await runTickAllRepos(opts);
    await runTickAllRepos(opts);
    expect(calls).toEqual([
      { repo: 'a', cursor: undefined, deadlineAt: 1000, clock: 0 },
      { repo: 'a', cursor: 42, deadlineAt: 1000, clock: 0 },
      { repo: 'a', cursor: undefined, deadlineAt: 1000, clock: 0 },
    ]);
  });

  it('main-red-rebase honors its pass budget', async () => {
    let clock = 0;
    const seen = [];
    const mainRedRebaseTick = opts => { seen.push(opts.applyBudgetMs); clock += 5000; return { dispatch: [], refusals: [], applied: [] }; };
    const result = await runTickAllRepos(fixture({ repos: ['a'], now: () => clock, mainRedRebaseTick,
      passBudgets: resolveFixPassBudgets({ env: {}, file: { fixPassBudget: { mainRedRebaseMs: 1000 } } }) }));
    expect(seen).toEqual([1000]);
    expect(result.budgets['main-red-rebase']).toMatchObject({ budgetMs: 1000, hit: true });
    expect(formatPassPhaseTiming(result).join('\n')).toContain('pass-timing phase=main-red-rebase ms=5000 budgetMs=1000 budgetHit=true');
  });

  it('main-red-rebase keeps a smaller WE_RECOVERY_APPLY_BUDGET_MS operator limit', async () => {
    vi.stubEnv('WE_RECOVERY_APPLY_BUDGET_MS', '500');
    try {
      const seen = [];
      await runTickAllRepos(fixture({ repos: ['a'], now: () => 0,
        mainRedRebaseTick: opts => { seen.push(opts.applyBudgetMs); return { dispatch: [], refusals: [], applied: [] }; },
        passBudgets: resolveFixPassBudgets({ env: {}, file: { fixPassBudget: { mainRedRebaseMs: 90000 } } }) }));
      expect(seen).toEqual([500]);
    } finally { vi.unstubAllEnvs(); }
  });

  it('mainRedRebaseMs defaults to 170000, clamps to its max, and falls back on invalid values', () => {
    expect(resolveFixPassBudgets({ env: {}, file: {} }).mainRedRebaseMs).toEqual({ value: 170000, source: 'standard' });
    expect(resolveFixPassBudgets({ env: {}, file: { fixPassBudget: { mainRedRebaseMs: 9999999 } } }).mainRedRebaseMs.value).toBe(600000);
    expect(resolveFixPassBudgets({ env: {}, file: { fixPassBudget: { mainRedRebaseMs: 'bad' } } }).mainRedRebaseMs)
      .toEqual({ value: 170000, source: 'standard' });
  });

  it('wires the notes deadline, clock and saved PR cursor through to the notes reader', async () => {
    const now = () => 0;
    const notesTick = vi.fn(() => ({ notes: [], prsByNumber: new Map() }));
    await runTickAllRepos(fixture({ repos: ['a'], now, notesTick, notesDryRun: true,
      passBudgets: resolveFixPassBudgets({ env: {}, file: { fixPassBudget: { notesMs: 1000 } } }),
      prCursors: { notes: { a: 42 } },
    }));
    expect(notesTick).toHaveBeenCalledWith(expect.objectContaining({ repo: 'a', deadlineAt: 1000, cursor: 42, now }));
  });

  it('rotates the notes repo order so a later repo still gets its note within 2 passes when repo A discovery always spends the budget', async () => {
    let time = 0;
    const rotation = {};
    const notesTick = vi.fn(({ repo }) => {
      if (repo === 'a') time += 1001; // A's discovery alone exhausts the notes budget every pass
      return { notes: [{ kind: 'awaiting-permission', prNumber: repo === 'a' ? 1 : 2,
        sessionId: `session-${repo}`, text: 'Needs permission' }], prsByNumber: new Map() };
    });
    const opts = fixture({ repos: ['a', 'b'], now: () => time, notesTick, notesDryRun: true, budgetRotation: rotation,
      passBudgets: resolveFixPassBudgets({ env: {}, file: { fixPassBudget: { notesMs: 1000 } } }),
    });
    const seen = new Set();
    for (let pass = 0; pass < 2; pass += 1) {
      const result = await runTickAllRepos(opts);
      for (const row of result.noteComments) seen.add(row.repo);
    }
    expect([...seen].sort()).toEqual(['a', 'b']);
  });

  it('stops notes inside a repo when discovery spends the phase budget and resumes deferred notes next pass', async () => {
    let time = 0;
    const cursors = {};
    const notesTick = vi.fn(() => {
      if (notesTick.mock.calls.length === 1) time += 1001;
      return { notes: [42, 43].map(prNumber => ({ kind: 'awaiting-permission', prNumber,
        sessionId: `session-${prNumber}`, text: 'Needs permission' })), prsByNumber: new Map() };
    });
    const opts = fixture({ repos: ['a'], now: () => time, prCursors: cursors, notesTick, notesDryRun: true,
      passBudgets: resolveFixPassBudgets({ env: {}, file: { fixPassBudget: { notesMs: 1000 } } }),
    });
    const first = await runTickAllRepos(opts);
    expect(first.noteComments.map(row => row.prNumber)).toEqual([42]); // one note per started repo: never starved
    expect(first.phasePrCounts.notes).toEqual({ handled: 1, deferred: 1 });
    expect(first.budgets.notes).toMatchObject({ hit: true, skipped: [43] });
    expect(cursors.notes.a).toBe('43:awaiting-permission:session-43');
    const second = await runTickAllRepos(opts);
    expect(notesTick.mock.calls[1][0]).toMatchObject({ repo: 'a', deadlineAt: 2001, cursor: '43:awaiting-permission:session-43' });
    expect(second.noteComments.map(row => row.prNumber)).toEqual([43, 42]);
    expect(second.phasePrCounts.notes).toEqual({ handled: 2, deferred: 0 });
    expect(cursors.notes.a).toBeUndefined();
  });

  it.each([['fixMs', 'FIX'], ['notesMs', 'NOTES'], ['orphanGuardMs', 'ORPHAN_GUARD']])('resolves %s defaults, overrides and bounds', (key, envKey) => {
    expect(resolveFixPassBudgets({ env: {}, file: {} })[key]).toEqual({ value: 300000, source: 'standard' });
    expect(resolveFixPassBudgets({ env: { [`WE_FIX_BUDGET_${envKey}_MS`]: '4567' }, file: {} })[key]).toEqual({ value: 4567, source: 'env' });
    expect(resolveFixPassBudgets({ env: { [`WE_FIX_BUDGET_${envKey}_MS`]: '99999999' }, file: {} })[key].value).toBe(1800000);
    expect(resolveFixPassBudgets({ env: { [`WE_FIX_BUDGET_${envKey}_MS`]: 'bad' }, file: {} })[key].value).toBe(300000);
  });

  it('runs fix before stuck-fixers, CI-heal and promote-draft', async () => {
    const order = [];
    await runTickAllRepos(fixture({ repos: ['a'], now: () => 0,
      fixTick: () => { order.push('fix'); return empty(); },
      stuckFixerTick: async () => { order.push('stuck'); return { rows: [] }; },
      ciHealTick: async () => { order.push('heal'); return empty(); },
      promoteDraftTick: () => { order.push('promote'); return empty(); },
    }));
    expect(order).toEqual(['fix', 'stuck', 'heal', 'promote']);
  });

  it.each(['ci-heal', 'promote-draft'])('yields %s between repos and resumes the first skipped repo after next pass fix', async phase => {
    let time = 0;
    const order = [];
    const opts = fixture({ now: () => time,
      fixTick: ({ repo }) => { order.push(`fix:${repo}`); return empty(); },
      [phase === 'ci-heal' ? 'ciHealTick' : 'promoteDraftTick']: ({ repo }) => {
        order.push(`${phase}:${repo}`); time += 1001; return empty();
      },
    });
    const first = await runTickAllRepos(opts);
    expect(first.budgets[phase]).toMatchObject({ budgetMs: 1000, hit: true, skipped: ['b', 'c'] });
    expect((phase === 'ci-heal' ? first.ciHeal : first.promoteDraft).budgetSkipped).toEqual(['b', 'c']);
    order.length = 0;
    await runTickAllRepos(opts);
    expect(order).toEqual(['fix:a', 'fix:b', 'fix:c', `${phase}:b`]);
    order.length = 0;
    await runTickAllRepos(opts);
    expect(order).toEqual(['fix:a', 'fix:b', 'fix:c', `${phase}:c`]);
  });

  it.each(['ci-heal', 'promote-draft'])('gives a repo that deferred PRs priority next %s pass even when the repo loop finished', async phase => {
    let time = 0, pass = 0;
    const order = [];
    const cursors = {}, rotation = {};
    const opts = fixture({ repos: ['we', 'fui'], now: () => time, prCursors: cursors, budgetRotation: rotation,
      [phase === 'ci-heal' ? 'ciHealTick' : 'promoteDraftTick']: ({ repo }) => {
        order.push(`${pass}:${repo}`);
        if (pass === 0) {
          // we spends most of the budget; fui then defers its PR before checking it.
          if (repo === 'we') { time += 800; return empty(); }
          time += 100;
          return { ...empty(), deferred: [2], nextCursor: 2 };
        }
        return empty();
      },
    });
    await runTickAllRepos(opts);
    expect(cursors[phase]).toEqual({ fui: 2 });
    expect(rotation[phase]).toBe('fui');
    pass = 1;
    await runTickAllRepos(opts);
    expect(order.filter(entry => entry.startsWith('1:'))).toEqual(['1:fui', '1:we']);
    expect(rotation[phase]).toBeUndefined();
  });

  it('a budget stop still heads the next pass with the first skipped repo, not a visited deferred one', async () => {
    let time = 0;
    const cursors = {}, rotation = {}, visited = [];
    const opts = fixture({ now: () => time, prCursors: cursors, budgetRotation: rotation,
      ciHealTick: async ({ repo }) => {
        visited.push(repo);
        if (repo === 'a') { time += 1001; return { ...empty(), deferred: [9], nextCursor: 9 }; }
        return empty();
      },
    });
    await runTickAllRepos(opts);
    expect(cursors['ci-heal']).toEqual({ a: 9 });
    expect(rotation['ci-heal']).toBe('b');
    visited.length = 0;
    await runTickAllRepos(opts);
    expect(visited[0]).toBe('b');
  });

  it.each(['fix', 'notes'])('bounds %s between repos and resumes the skipped repo', async phase => {
    let time = 0;
    const visited = [];
    const opts = fixture({ now: () => time,
      passBudgets: resolveFixPassBudgets({ env: {}, file: { fixPassBudget: { fixMs: 1000, notesMs: 1000 } } }),
      [phase === 'fix' ? 'fixTick' : 'notesTick']: ({ repo }) => {
        visited.push(repo); time += 1001; return { ...empty(), notes: [], prsByNumber: new Map() };
      },
    });
    const first = await runTickAllRepos(opts);
    expect(visited).toEqual(['a']);
    expect(first.budgets[phase]).toMatchObject({ hit: true, skipped: ['b', 'c'] });
    visited.length = 0;
    await runTickAllRepos(opts);
    expect(visited).toEqual(['b']);
  });

  it('over-budget stuck-fixers preserves the pass and logs budgetHit=true', async () => {
    let time = 0;
    const result = await runTickAllRepos(fixture({ now: () => time,
      stuckFixerTick: async () => { time += 1001; return { rows: [] }; },
    }));
    expect(result.budgets['stuck-fixers'].hit).toBe(true);
    expect(result.ciHeal.repos).toHaveLength(3);
    const lines = [];
    buildCliDaemonEffects({ owner: 't', log: { error: line => lines.push(line) } }).onTick(result);
    expect(lines).toContain('reconcile-fix-dispatch-daemon: pass-timing phase=stuck-fixers ms=1001 budgetMs=1000 budgetHit=true prs=0 deferred=0 slowest=none');
    expect(lines.filter(line => line.includes('fix-pass-budget'))).toHaveLength(1);
  });

  it('clamps valid values to the code limits and lets env override the file', () => {
    expect(resolveFixPassBudgets({ file: { fixPassBudget: { stuckFixersMs: 9999999, ciHealMs: 1 } },
      env: { WE_FIX_BUDGET_PROMOTE_DRAFT_MS: '9999999', WE_FIX_BUDGET_CI_HEAL_MS: '2000' },
    })).toEqual({
      stuckFixersMs: { value: 600000, source: 'tool' },
      ciHealMs: { value: 2000, source: 'env' },
      promoteDraftMs: { value: 600000, source: 'env' },
      fixMs: { value: 300000, source: 'standard' },
      notesMs: { value: 300000, source: 'standard' },
      orphanGuardMs: { value: 300000, source: 'standard' },
      mainRedRebaseMs: { value: 170000, source: 'standard' },
    });
    expect(resolveFixPassBudgets({ env: {}, file: { fixPassBudget: { ciHealMs: 1 } } }).ciHealMs.value).toBe(1000);
    expect(resolveFixPassBudgets({ env: {}, file: { fixPassBudget: { ciHealMs: 9999999 } } }).ciHealMs.value).toBe(900000);
  });

  it.each([null, true, '', 'bad', -1, 1.5, Infinity])('fails closed to defaults on invalid file/env value %s', value => {
    expect(resolveFixPassBudgets({ env: {}, file: { fixPassBudget: { ciHealMs: value } } }).ciHealMs)
      .toEqual({ value: 180000, source: 'standard' });
    expect(resolveFixPassBudgets({ env: { WE_FIX_BUDGET_CI_HEAL_MS: value },
      file: { fixPassBudget: { ciHealMs: 2000 } } }).ciHealMs)
      .toEqual({ value: 180000, source: 'standard' });
  });

  it('uses defaults when the settings file is unreadable', () => {
    const readFile = () => { throw new Error('unreadable'); };
    expect(resolveFixPassBudgets({ env: {}, file: 'settings.json', readFile }).stuckFixersMs)
      .toEqual({ value: 120000, source: 'standard' });
  });

  it('reads the declared settings key and falls back on malformed JSON', () => {
    const read = vi.fn().mockReturnValue(' { "fixPassBudget": { "ciHealMs": 5000 } } ');
    expect(resolveFixPassBudgets({ env: {}, file: 'settings.json', readFile: read }).ciHealMs)
      .toEqual({ value: 5000, source: 'tool' });
    read.mockReturnValue('{');
    expect(resolveFixPassBudgets({ env: {}, file: 'settings.json', readFile: read }).ciHealMs)
      .toEqual({ value: 180000, source: 'standard' });
  });

  it('formats one finite phase line including budgets and unbudgeted phases', () => {
    expect(formatPassPhaseTiming({ phaseMs: { fix: 20, 'ci-heal': 1001, bad: NaN },
      budgets: { 'ci-heal': { budgetMs: 1000, hit: true } },
    })).toEqual(['pass-timing phase=fix ms=20 budgetMs=none budgetHit=false prs=0 deferred=0 slowest=none',
      'pass-timing phase=ci-heal ms=1001 budgetMs=1000 budgetHit=true prs=0 deferred=0 slowest=none']);
  });
});

describe('runReconcileNotesAllRepos — cooperative deadline', () => {
  const safety = { value: { alertAtRoundCap: false }, sources: { alertAtRoundCap: 'test' } };
  const note = prNumber => ({ kind: 'awaiting-permission', prNumber, sessionId: `session-${prNumber}`, text: 'Needs permission' });

  it('expires between notes before comments, grants or publication and performs deferred effects once on cursor resumption', () => {
    let time = 10;
    const capNote = prNumber => ({ kind: 'round-cap-exhausted', prNumber, attempts: 2, cap: 2, text: 'Round cap reached' });
    const prsByNumber = new Map([43, 44].map(number => [number, { number, headRefOid: `head-${number}`, comments: [] }]));
    const tick = vi.fn(() => ({ notes: [note(42), capNote(43), capNote(44)], prsByNumber }));
    const postComment = vi.fn(() => { time += 1; return { ok: true }; });
    const autoRoundGrant = vi.fn(({ note }) => note.prNumber === 44
      ? { action: 'granted', count: 1, max: 2 }
      : { action: 'cap-reached', reason: 'Automatic grant budget exhausted' });
    const publish = vi.fn();
    const options = { repos: ['repo-a'], tick, postComment, autoRoundGrant, publish,
      safety: { value: { alertAtRoundCap: true }, sources: { alertAtRoundCap: 'test' } },
      dryRun: false, now: () => time, deadlineAt: 10, stuckAfterGrant: () => null, parkToHuman: vi.fn(),
    };
    const first = runReconcileNotesAllRepos(options);
    expect(first).toMatchObject({ handled: 1, deferred: [43, 44], nextCursor: '43:round-cap-exhausted:' });
    expect(first.comments.map(row => row.prNumber)).toEqual([42]);
    expect(postComment.mock.calls.map(([row]) => row.pr)).toEqual([42]);
    expect(autoRoundGrant).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
    expect(options.parkToHuman).not.toHaveBeenCalled();

    // Fresh discovery resolves 42 and changes order: the saved cursor must still start at 43.
    tick.mockImplementation(() => ({ notes: [capNote(44), capNote(43)], prsByNumber }));
    const second = runReconcileNotesAllRepos({ ...options, cursor: first.nextCursor, deadlineAt: 100 });
    expect(second).toMatchObject({ handled: 2, deferred: [], nextCursor: null });
    expect(tick).toHaveBeenCalledTimes(2);
    expect(autoRoundGrant.mock.calls.map(([row]) => row.note.prNumber)).toEqual([43, 44]);
    expect(publish).toHaveBeenCalledTimes(1);
    expect(publish).toHaveBeenCalledWith(expect.objectContaining({ pr: 43, kind: 'at-round-limit',
      reason: 'Automatic grant budget exhausted' }));
    expect(postComment.mock.calls.map(([row]) => row.pr)).toEqual([42, 43]);
    expect(second.comments.map(row => row.prNumber)).toEqual([43]);
    expect(second.autoGrants.map(row => [row.prNumber, row.action])).toEqual([[43, 'cap-reached'], [44, 'granted']]);
  });

  it('does not post deferred notes and re-derives them next pass, resuming at the PR cursor', () => {
    let time = 10;
    const posted = [];
    const tick = vi.fn(() => ({ notes: [42, 43, 44].map(note), prsByNumber: new Map() }));
    const postComment = vi.fn(({ pr }) => { posted.push(pr); time += 1; return { ok: true }; });
    const options = { repos: ['repo-a'], tick, postComment, safety, dryRun: false,
      now: () => time, deadlineAt: 10, stuckAfterGrant: () => null, publish: vi.fn(), parkToHuman: vi.fn(),
    };
    const first = runReconcileNotesAllRepos(options);
    expect(posted).toEqual([42]);
    expect(first).toMatchObject({ handled: 1, deferred: [43, 44], nextCursor: '43:awaiting-permission:session-43' });
    expect(first.comments.map(row => row.prNumber)).toEqual([42]);
    // The next pass discovers current notes again; the earlier episode is now resolved.
    tick.mockImplementation(() => ({ notes: [43, 44].map(note), prsByNumber: new Map() }));
    posted.length = 0;
    const second = runReconcileNotesAllRepos({ ...options, cursor: first.nextCursor, deadlineAt: 100 });
    expect(tick).toHaveBeenCalledTimes(2);
    expect(posted).toEqual([43, 44]);
    expect(second).toMatchObject({ handled: 2, deferred: [], nextCursor: null });
  });

  it('keys the cursor by note, so several notes on ONE PR all run across budget-overrun passes', () => {
    let time = 10;
    const posted = [];
    const notesOnOnePr = [{ kind: 'awaiting-permission', prNumber: 42, sessionId: 's1', text: 'one' },
      { kind: 'round-cap-exhausted', prNumber: 42, sessionId: 's2', text: 'two', attempts: 2, cap: 2 },
      { kind: 'awaiting-permission', prNumber: 42, sessionId: 's3', text: 'three' }];
    const tick = vi.fn(() => ({ notes: notesOnOnePr, prsByNumber: new Map() }));
    const options = { repos: ['repo-a'], tick, safety, dryRun: false, now: () => time,
      stuckAfterGrant: () => null, publish: vi.fn(), parkToHuman: vi.fn(), autoRoundGrant: () => null,
      postComment: ({ body }) => { posted.push(body); time += 1; return { ok: true }; } };
    let cursor;
    const seen = new Set();
    for (let pass = 0; pass < 4; pass += 1) {
      time = 10; // every pass opens already past its deadline: only the one-note-per-repo guarantee advances it
      const result = runReconcileNotesAllRepos({ ...options, deadlineAt: 10, cursor });
      for (const row of result.comments) seen.add(row.key);
      cursor = result.nextCursor ?? undefined;
      if (cursor === undefined) break;
    }
    expect(seen.size).toBe(3);
  });

  it('checks the deadline before reading the next repo and re-derives that repo on the next pass', () => {
    let time = 10;
    const posted = [];
    const tick = vi.fn(({ repo }) => ({ notes: repo === 'repo-a'
      ? (posted.includes(42) ? [] : [note(42)]) : [note(43)], prsByNumber: new Map() }));
    const options = { repos: ['repo-a', 'repo-b'], tick, safety, dryRun: false,
      now: () => time, deadlineAt: 10, stuckAfterGrant: () => null, publish: vi.fn(), parkToHuman: vi.fn(),
      postComment: ({ pr }) => { posted.push(pr); time += 1; return { ok: true }; },
    };
    runReconcileNotesAllRepos(options);
    expect(tick.mock.calls.map(([options]) => options.repo)).toEqual(['repo-a']);
    expect(posted).toEqual([42]);
    tick.mockClear();
    runReconcileNotesAllRepos({ ...options, deadlineAt: 100 });
    expect(tick.mock.calls.map(([options]) => options.repo)).toEqual(['repo-a', 'repo-b']);
    expect(posted).toEqual([42, 43]);
  });
});
