import { gqlAccount } from '../../lib/__tests__/helpers/our-account-facts.mjs';
import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as reviewMarkSafety from '../repeated-finding-reset.mjs';
import * as reviewMarkSettings from '../../lib/settings-files.mjs';
import * as reviewMarkChain from '../../lib/fix-executor-chain.mjs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
// Legacy launch assertions use shipped policy with capacity scoring switched off.
vi.mock('../../lib/settings-files.mjs', async importOriginal => {
  const actual = await importOriginal();
  return { ...actual, readDeclaredSettings: options => {
    const declared = actual.readDeclaredSettings(options);
    return { ...declared, settings: { ...declared.settings, routing: { ...declared.settings.routing,
      capacity: { ...declared.settings.routing?.capacity, enabled: false } } } };
  } };
});
import { resolveFixExecutorSetting, chooseFixExecutor, formatFixExecutorLog, createRoutedCiHealDispatch } from '../../lib/fix-slot-borrow.mjs';
import { fixDetachedProvider, fixLauncherAvailable } from '../../operations/dispatch-providers/fix.mjs';
import { dispatchFix, launchTableFor, roundEscalationFor, routeFixExecutor } from '../reconcile-fix-dispatch.mjs';
import { launchWrappedClaudeWorker } from '../../operations/worker-wrapper-launch.mjs';

const setting = { value: 'codex-first', source: 'default' };
describe('chain rung selection (explicit chain)', () => {
  const full = ['codex', 'codex-alt', 'argon', 'claude'];
  const choose = (entry = {}, value = full, launcherAvailable = () => true) => chooseFixExecutor({
    chain: { value, source: 'test', mode: 'direct' }, launcherAvailable, ...entry,
  });
  it.each([
    ['ordinary', {}, 'codex-first ordinary repair', 'codex', 'codex'],
    ['critical', { critical: true }, 'codex-first ordinary repair', 'codex', 'codex'],
    ['takeover', { takeover: true }, 'takeover round', 'codex', 'codex-alt'],
    ['ruling-not-addressed', { rulingNotAddressed: true }, 'ruling-not-addressed send-back', 'codex', 'codex-alt'],
    ['stronger-model', { strongerModel: true }, 'stronger-model rung', 'codex', 'codex-alt'],
    ['round three', { round: 3 }, 'stronger-model rung', 'codex', 'codex-alt'],
    ['main-fix', { mainFix: true }, 'main-fix', 'claude', 'claude'],
    ['main-fix takeover', { mainFix: true, takeover: true }, 'takeover round', 'claude', 'claude'],
    ['main-fix round three', { mainFix: true, round: 3 }, 'main-fix', 'claude', 'claude'],
  ])('%s keeps executor, rung, review requirement and reason distinct', (_name, entry, reason, executor, rung) => {
    const decision = choose(entry);
    expect(decision).toMatchObject({ executor, rung, requiresReview: !!entry.critical });
    expect(decision.reason).toContain(reason);
    if (executor !== 'claude') expect(decision.reason).toContain(`chain rung ${rung === 'codex' ? 1 : 2}/4 ${rung}`);
  });
  it.each(['claude', 'provider-routing'])('executor-settings override beats the chain: %s', value => {
    expect(choose({ setting: { value, source: 'repo' } })).toMatchObject({
      executor: 'claude', rung: 'claude', source: 'repo',
      reason: value === 'claude' ? 'fix.executor=claude' : 'existing provider routing',
    });
  });
  it.each([[1, 'codex', 'codex'], [2, 'codex', 'codex-alt'], [3, 'antigravity', 'argon']])(
    'failure history advances the chain at %i unproductive runs', (codexUnproductive, executor, rung) => {
      const decision = choose({ codexUnproductive });
      expect(decision).toMatchObject({ executor, rung });
      expect(decision.reason).toContain(`chain rung ${codexUnproductive === 1 ? 1 : codexUnproductive}/4 ${rung}`);
      if (codexUnproductive >= 2) expect(decision.reason).toContain(`codex unproductive on this head (${codexUnproductive} unproductive runs)`);
    });
  it('unavailable launcher is skipped', () => {
    const decision = choose({}, full, executor => executor !== 'codex');
    expect(decision).toMatchObject({ executor: 'antigravity', rung: 'argon' });
    expect(decision.reason).toContain('codex launcher unavailable, fallback');
    expect(decision.reason).toContain('chain rung 3/4 argon');
  });
  it.each([
    [['codex', 'codex-alt'], () => true],
    [full, executor => executor !== 'claude'],
  ])('held main-fix with chain %j', (value, available) => {
    expect(choose({ mainFix: true }, value, available)).toMatchObject({ executor: null, rung: null, source: 'test',
      reason: expect.stringContaining('main-fix requires Claude; no eligible capacity or launcher') });
  });
  it.each(['claude', 'provider-routing'])('held main-fix does not apply under an override: %s', value => {
    expect(choose({ mainFix: true, setting: { value, source: 'repo' } },
      value === 'claude' ? ['codex', 'codex-alt'] : full, executor => executor !== 'claude')).toMatchObject({
      executor: 'claude', reason: value === 'claude' ? 'fix.executor=claude' : 'existing provider routing',
    });
  });
  it('observed at b95ba8a47c, not a design claim: capacity-filtered chain', () => {
    expect(choose({}, ['codex-alt', 'claude'])).toMatchObject({ executor: 'codex', rung: 'codex-alt',
      reason: expect.stringContaining('chain rung 1/2 codex-alt') });
    expect(choose({ strongerModel: true }, ['codex-alt', 'claude'])).toMatchObject({ executor: 'claude', rung: 'claude',
      reason: expect.stringContaining('stronger-model rung → falls back to Claude (chain exhausted)') });
    for (const entry of [{}, { takeover: true }, { rulingNotAddressed: true }, { strongerModel: true }, { round: 3 }]) {
      expect(choose(entry, ['codex'])).toMatchObject({ executor: 'codex', rung: 'codex',
        reason: expect.stringContaining('chain rung 1/1 codex') });
    }
    expect(choose({ codexUnproductive: 2 }, ['codex'])).toMatchObject({ executor: null,
      reason: expect.stringContaining('unproductive escalation requires Claude; Claude filtered out') });
  });
});

describe('createRoutedCiHealDispatch hands the decision to the sinks', () => {
  const full = ['codex', 'codex-alt', 'argon', 'claude'];
  const fixture = ({ entry = {}, value = full, mode = 'direct', route, staleBaseGate } = {}) => {
    const root = mkdtempSync(join(tmpdir(), 'pin-ci-heal-'));
    const planned = { pr: 42, scope: ['we:docs/x.md'], laneRef: 'lane/pin-fixture', headRefOid: 'a'.repeat(40), ...entry };
    const launchCodex = vi.fn(() => 'pid:123'), stampExecutor = vi.fn();
    const existing = vi.fn(async () => ({ launched: true }));
    const createSinks = vi.fn(({ provider }) => ({ launch: provider ?? existing }));
    const dispatch = vi.fn(async () => ({ dispatched: true }));
    const choose = route ?? vi.fn(req => chooseFixExecutor({ chain: { value, source: 'test', mode }, launcherAvailable: () => true, ...req }));
    const run = createRoutedCiHealDispatch({ dispatch, route: choose, createSinks, launchCodex,
      writePrompt: () => join(root, 'prompt.md'), removePrompt: vi.fn(), stampExecutor,
      profileFor: () => ({ slug: 'fixture/repo' }), staleBaseGate });
    return { planned, root, run: () => run(planned, { root, repo: 'we' }), dispatch, choose, createSinks, launchCodex, stampExecutor, existing,
      cleanup: () => rmSync(root, { recursive: true, force: true }) };
  };
  it.each([false, true])('direct non-Claude seam (strongerModel=%s)', async strongerModel => {
    const f = fixture({ entry: { strongerModel } });
    try {
      await f.run();
      expect(f.createSinks.mock.calls[0][0].provider).toBeTypeOf('function');
      const [planned, options] = f.dispatch.mock.calls[0];
      expect(planned.strongerModel).toBe(false);
      expect(options.routeHeal()).toBeNull();
      await options.sinks.launch({ sessionSlug: 'fixture', prompt: 'P', claimOwner: 'owner' });
      expect(f.launchCodex).toHaveBeenCalledOnce();
      expect(f.launchCodex).toHaveBeenCalledWith(expect.objectContaining({ repairKind: 'ci-heal', cwd: f.root,
        policyRoute: expect.objectContaining(strongerModel ? { provider: 'codex', model: 'gpt-6-astra' } : { provider: 'codex' }) }));
      expect(f.stampExecutor).toHaveBeenCalledWith(expect.objectContaining({ kind: 'ci-heal',
        decision: expect.objectContaining({ rung: strongerModel ? 'codex-alt' : 'codex' }) }));
    } finally { f.cleanup(); }
  });
  it.each([
    ['Claude', ['claude'], {}],
    ['observed at b95ba8a47c, not a design claim: suffix chain', ['codex-alt', 'claude'], { strongerModel: true }],
  ])('%s preserves the existing provider and stamps its sink', async (_name, value, entry) => {
    const f = fixture({ value, entry });
    try {
      await f.run();
      expect(f.createSinks.mock.calls[0][0]).not.toHaveProperty('provider');
      const [planned, options] = f.dispatch.mock.calls[0];
      expect(planned).toBe(f.planned);
      expect(options).not.toHaveProperty('routeHeal');
      await options.sinks.launch({ claimOwner: 'owner' });
      expect(f.existing).toHaveBeenCalledOnce();
      expect(f.stampExecutor).toHaveBeenCalledWith(expect.objectContaining({ decision: expect.objectContaining({ executor: 'claude' }) }));
      expect(f.launchCodex).not.toHaveBeenCalled();
    } finally { f.cleanup(); }
  });
  it('holds a null executor before creating sinks or dispatching', async () => {
    const f = fixture({ route: () => ({ executor: null, reason: 'no capacity' }) });
    try {
      expect(await f.run()).toEqual({ held: true, reason: 'no capacity' });
      expect(f.createSinks).not.toHaveBeenCalled();
      expect(f.dispatch).not.toHaveBeenCalled();
    } finally { f.cleanup(); }
  });
  it('wrapped Codex rung preserves the planned entry', async () => {
    const f = fixture({ mode: 'wrapped', entry: { strongerModel: true } });
    try {
      await f.run();
      expect(f.dispatch.mock.calls[0][0]).toBe(f.planned);
      expect(f.dispatch.mock.calls[0][1]).not.toHaveProperty('routeHeal');
      expect(f.createSinks.mock.calls[0][0]).not.toHaveProperty('provider');
    } finally { f.cleanup(); }
  });
  it('stale-base hold returns before routing', async () => {
    const f = fixture({ staleBaseGate: async () => ({ held: true, reason: 'stale base' }) });
    try {
      expect(await f.run()).toEqual({ held: true, reason: 'stale base' });
      expect(f.choose).not.toHaveBeenCalled();
      expect(f.dispatch).not.toHaveBeenCalled();
    } finally { f.cleanup(); }
  });
});

describe('configured capacity candidates reach the fix launcher', () => {
  const now = Date.parse('2026-11-20T15:00:00Z');
  const custom = { id: 'codex-custom', launcher: 'codex', model: 'gpt-6.1-sol', tier: 3,
    allowedKinds: ['fix', 'ci-heal'], windowModel: 'fixed', windows: [{ name: 'five_hour', lengthHours: 5 }],
    readers: [{ type: 'codex-rollout' }] };
  const options = (providers = [custom]) => ({ env: { WE_CAPACITY_READERS: 'off' }, platform: {}, now,
    // Tier exclusions need an explicit floor; shipped defaults impose no minimum.
    repo: { routing: { builder: 'auto' }, providerCapacity: { providers, minimumTiers: { fix: 3, 'ci-heal': 3 } } }, records: [],
    quota: () => ({ at: now, used_percent: 10, resets_at: (now + 3600000) / 1000 }), record: () => {} });

  it.each(['fix', 'ci-heal'])('launches the configured model for %s through its native launcher', async kind => {
    const { resolveFixExecutorChain } = await import('../../lib/fix-executor-chain.mjs');
    const { effectiveBuilder } = await import('../../lib/routing-settings.mjs');
    const { createRoutedCiHealDispatch } = await import('../../lib/fix-slot-borrow.mjs');
    const input = { ...options(), kind };
    expect(effectiveBuilder(input).decision).toMatchObject({ provider: 'codex-custom', reason: 'capacity-score' });
    const chain = resolveFixExecutorChain(input);
    const route = () => chooseFixExecutor({ setting, chain, launcherAvailable: () => true });
    expect(route()).toMatchObject({ executor: 'codex', policyRoute: { provider: 'codex', model: custom.model } });
    const launch = vi.fn(() => 'pid:123');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const planned = { pr: 42, itemNum: '42', lane: 2, laneRef: 'lane/42-x', scope: ['we:scripts/x.mjs'] };
      if (kind === 'fix') dispatchFix(planned, {
        root: '/repo', readBrief: () => '{{PR_NUM}} {{LANE_REF}} {{LANE}} {{SCOPE}} {{SESSION_SLUG}}',
        readFixClaim: () => null, acquireClaim: () => ({ ok: true }), stampExecutor: vi.fn(), stampRunner: vi.fn(),
        fixExecutorRoute: route, writeBorrowedPrompt: () => '/tmp/fix-42.md', spawnBorrowed: launch,
        spawnAgent: () => { throw new Error('unexpected Claude launch'); },
      });
      else await createRoutedCiHealDispatch({
        dispatch: async (_planned, { sinks }) => sinks.launch({ sessionSlug: 'ci-heal-42', prompt: 'P' }),
        route, launchCodex: launch, createSinks: ({ provider }) => ({ launch: provider }),
        writePrompt: () => '/tmp/ci-heal-42.md', removePrompt: vi.fn(), stampExecutor: vi.fn(),
        profileFor: () => ({ slug: 'o/r' }),
      })(planned);
      expect(launch).toHaveBeenCalledWith(expect.objectContaining({ policyRoute: { provider: 'codex', model: custom.model } }));
    } finally { log.mockRestore(); }
  });

  it.each([
    ['held', { held: true }], ['inactive', { active: false }],
    ['exhausted', { windows: [{ usedPercent: 100, resetsAt: now + 3600000 }] }],
    ['disallowed', { allowedKinds: ['build'] }], ['below tier', { tier: 0 }],
  ])('keeps a %s configured candidate out of the chain', async (_name, restriction) => {
    const { resolveFixExecutorChain } = await import('../../lib/fix-executor-chain.mjs');
    const chain = resolveFixExecutorChain({ ...options(), capacity: [{ ...custom, provider: custom.id,
      known: true, health: 1, windows: [{ usedPercent: 10, resetsAt: now + 3600000 }], ...restriction }] });
    expect(chooseFixExecutor({ setting, chain, launcherAvailable: () => true }).executor).toBeNull();
  });

  it('skips an unavailable configured launcher and retains the eligible Claude suffix', async () => {
    const { resolveFixExecutorChain } = await import('../../lib/fix-executor-chain.mjs');
    const claude = { ...custom, id: 'claude', launcher: 'claude', model: 'sonnet', readers: [] };
    const chain = resolveFixExecutorChain({ ...options([custom, claude]), capacity: [
      { provider: custom.id, known: true, health: 1, windows: [{ usedPercent: 10, resetsAt: now + 3600000 }] },
      { provider: 'claude', known: true, health: 1, windows: [{ usedPercent: 10, resetsAt: now + 120 * 3600000 }] },
    ] });
    expect(chooseFixExecutor({ setting, chain, launcherAvailable: () => true }).executor).toBe('codex');
    expect(chooseFixExecutor({ setting, chain, launcherAvailable: executor => executor === 'claude' }).executor).toBe('claude');
    expect(chooseFixExecutor({ setting, chain, critical: true, takeover: true, launcherAvailable: () => true }).executor).toBe('claude');
  });

  it('maps a Claude alias to the terminal rung and preserves pinned escalation models', async () => {
    const { resolveFixExecutorChain } = await import('../../lib/fix-executor-chain.mjs');
    const provider = { ...custom, id: 'claude-custom', launcher: 'claude', model: 'claude-custom-model' };
    const chain = resolveFixExecutorChain(options([provider]));
    const decision = chooseFixExecutor({ setting, chain, launcherAvailable: () => true });
    expect(chain.value).toEqual(['claude']);
    expect(decision).toMatchObject({ executor: 'claude', policyRoute: { provider: 'claude', model: provider.model } });
    const planned = { scope: ['we:src/css/site.css'] };
    expect(launchTableFor(planned, null, { capacityRoute: decision.policyRoute }).model).toBe(provider.model);
    for (const entry of [{ takeover: true }, { rulingNotAddressed: true }, { mainFix: true }, { strongerModel: true },
      { scope: ['we:scripts/lib/provider-routing.mjs'] }]) {
      expect(launchTableFor({ ...planned, ...entry }, null, { capacityRoute: decision.policyRoute }).model).not.toBe(provider.model);
    }
    expect(chooseFixExecutor({ setting, chain, strongerModel: true, launcherAvailable: () => true }).executor).toBe('claude');
    for (const entry of [{ strongerModel: true }, { round: 3 }, { codexUnproductive: 2 }]) {
      expect(chooseFixExecutor({ setting, chain, ...entry, launcherAvailable: () => true }).policyRoute).toBeUndefined();
    }
  });

  it('projects Antigravity aliases and keeps rung definitions local to the resolved chain', async () => {
    const { resolveFixExecutorChain, FIX_EXECUTOR_RUNGS } = await import('../../lib/fix-executor-chain.mjs');
    const provider = { ...custom, id: 'gemini-custom', launcher: 'antigravity', model: 'gemini-4-argon-high' };
    const chain = resolveFixExecutorChain(options([provider]));
    expect(chooseFixExecutor({ setting, chain, launcherAvailable: () => true })).toMatchObject({
      executor: 'antigravity', policyRoute: { provider: 'antigravity', model: provider.model },
    });
    expect(chooseFixExecutor({ setting, chain, launcherAvailable: () => false }).executor).toBeNull();
    expect(Object.hasOwn(FIX_EXECUTOR_RUNGS, provider.id)).toBe(false);
    const unknown = resolveFixExecutorChain({ ...options(), quota: () => null });
    expect(unknown.rungs).toBeUndefined();
    expect(chooseFixExecutor({ setting, chain: unknown, launcherAvailable: () => true }).executor).toBeNull();
  });
});
describe('CI-heal capacity eligibility reaches the launch boundary', () => {
  it('the daemon selects the independently resolved chain for the planned repair kind', () => {
    // Keep this a filesystem path: Vite rewrites literal new URL(..., import.meta.url) as an asset URL.
    const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../../skills-src/conveyor/reconcile-fix-dispatch-daemon.mjs'), 'utf8');
    expect(source).toContain('const chains = resolveRepairExecutorChains({ aiRouting: resolveFixChainInput() });');
    expect(source).toContain("chain: chains[planned.kind === 'ci-heal' ? 'ci-heal' : 'fix']");
  });
  it.each([
    ['kind restriction', { tier: 3, allowedKinds: ['fix'] }, false, false],
    ['tier restriction', { tier: 1, allowedKinds: ['fix', 'ci-heal'] }, false, false],
    ['both restrictions', { tier: 1, allowedKinds: ['fix'] }, false, false],
    ['unknown usage', { tier: 1, allowedKinds: ['fix'] }, true, false],
    ['no eligible executor', { tier: 1, allowedKinds: ['fix'] }, false, true],
  ])('%s excludes Codex from CI-heal while preserving ordinary fixes', async (_name, restriction, unknown, excludeClaude) => {
    const { resolveRepairExecutorChains } = await import('../../lib/fix-executor-chain.mjs');
    const { PROVIDER_DEFAULTS } = await import('../../lib/provider-capacity.mjs');
    const { createRoutedCiHealDispatch } = await import('../../lib/fix-slot-borrow.mjs');
    const now = Date.parse('2026-11-20T15:00:00Z');
    const providers = PROVIDER_DEFAULTS.providers.map(p => ['codex', 'codex-alt'].includes(p.id)
      ? { ...p, ...restriction } : p.id === 'claude'
        ? { ...p, tier: 3, allowedKinds: excludeClaude ? ['fix'] : ['fix', 'ci-heal'] } : p);
    const capacity = [['codex', 1, 1], ['claude', 80, 120]].map(([provider, usedPercent, hours]) => ({
      provider, health: 1, known: !unknown,
      windows: unknown ? [] : [{ usedPercent, resetsAt: now + hours * 3600000, lengthHours: 168 }],
    }));
    const chains = resolveRepairExecutorChains({ env: {}, platform: {}, now, capacity,
      repo: { routing: { builder: 'auto' }, providerCapacity: { providers, minimumTiers: { fix: 1, 'ci-heal': 3 } } },
      quota: () => ({ at: now, used_percent: 1 }), record: () => {} });
    expect(chains.fix.value[0]).toBe('codex');
    const launchCodex = vi.fn(() => 'pid:1');
    const launchClaude = vi.fn(() => ({ spawned: true }));
    const dispatch = vi.fn(async (_planned, { sinks }) => sinks.launch({ sessionSlug: 'ci-heal-42', prompt: 'P' }));
    const route = planned => routeFixExecutor(planned, {
      setting, chain: chains[planned.kind ?? 'fix'], fixSettings: { strongerModelFromRound: 3 },
      loadLadder: () => null, readRouted: () => ({}), criticalFor: () => false, launcherAvailable: () => true,
    });
    const run = createRoutedCiHealDispatch({ dispatch, route, launchCodex,
      createSinks: ({ provider }) => ({ launch: provider ?? launchClaude }),
      writePrompt: () => '/tmp/ci-heal-capacity.md', removePrompt: vi.fn(), stampExecutor: vi.fn(),
      profileFor: () => ({ slug: 'o/r' }),
    });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const result = await run({ pr: 42, scope: ['we:scripts/example.mjs'] });
      expect(launchCodex).not.toHaveBeenCalled();
      expect(chains['ci-heal'].value).toEqual(excludeClaude ? [] : ['claude']);
      if (excludeClaude) {
        expect(result.held).toBe(true);
        expect(dispatch).not.toHaveBeenCalled();
      } else expect(launchClaude).toHaveBeenCalledOnce();
      expect(route({ pr: 42, kind: 'ci-heal', round: 3 }).executor).toBe(excludeClaude ? null : 'claude');
    } finally { log.mockRestore(); }
  });
});

it('ordinary fix starts on the capacity winner without escalating from Claude back to Codex', async () => {
  const { resolveFixExecutorChain } = await import('../../lib/fix-executor-chain.mjs');
  const now = Date.parse('2026-11-20T15:00:00Z');
  const capacity = [['codex', 70, 120], ['claude', 10, 2]].map(([provider, usedPercent, hours]) => ({
    provider, account: provider === 'claude' ? 'claude-a' : provider, health: 1, known: true,
    windows: [{ usedPercent, resetsAt: now + hours * 3600000, lengthHours: 168 }],
  }));
  const chain = resolveFixExecutorChain({ repo: { routing: { builder: 'auto', capacity: { claudeUsageAccount: 'claude-a' } } },
    platform: {}, env: {}, capacity, now, quota: () => null, record: () => {} });
  expect(chooseFixExecutor({ setting, chain, launcherAvailable: () => true })).toMatchObject({ executor: 'claude' });
  expect(chain.value).toEqual(['claude']);
});

it('main-fix refuses when Claude was filtered from the capacity chain or its launcher is unavailable', () => {
  for (const value of [[], ['codex', 'codex-alt']]) {
    expect(chooseFixExecutor({ setting, chain: { value }, mainFix: true, launcherAvailable: () => true }).executor).toBeNull();
  }
  expect(chooseFixExecutor({ setting, chain: { value: ['claude'] }, mainFix: true,
    launcherAvailable: () => false }).executor).toBeNull();
});

it('ordinary fix starts at argon when the capacity winner is named agy-gemini', async () => {
  const { resolveFixExecutorChain } = await import('../../lib/fix-executor-chain.mjs');
  const { PROVIDER_DEFAULTS } = await import('../../lib/provider-capacity.mjs');
  const now = Date.parse('2026-11-20T15:00:00Z');
  const providers = PROVIDER_DEFAULTS.providers.map(p => p.id === 'agy-gemini' ? { ...p, allowedKinds: ['fix'] } : p);
  const capacity = [['codex', 70, 120], ['agy-gemini', 1, 1]].map(([provider, usedPercent, hours]) => ({
    provider, health: 1, known: true, windows: [{ usedPercent, resetsAt: now + hours * 3600000, lengthHours: 168 }],
  }));
  const chain = resolveFixExecutorChain({ repo: { routing: { builder: 'auto' }, providerCapacity: { providers },
    fixExecutor: { fallbackChain: ['codex', 'argon', 'claude'] } }, platform: {}, env: {}, capacity, now,
    quota: () => null, record: () => {} });
  expect(chain.value).toEqual(['argon']);
  expect(chooseFixExecutor({ setting, chain, launcherAvailable: () => true })).toMatchObject({ executor: 'antigravity', rung: 'argon' });
});
describe('fix.executor cascade', () => {
  it.each([
    [{}, setting],
    [{ platform: { fix: { executor: 'claude' } } }, { value: 'claude', source: 'platform' }],
    [{ platform: { fix: { executor: 'claude' } }, repo: { fix: { executor: 'provider-routing' } } }, { value: 'provider-routing', source: 'repo' }],
    [{ repo: { fix: { executor: 'claude' } }, env: { WE_FIX_EXECUTOR: 'codex-first' } }, { value: 'codex-first', source: 'env' }],
    [{ repo: { fix: { executor: 'claude' } }, env: { WE_FIX_EXECUTOR: 'invalid' } }, { value: 'claude', source: 'repo' }],
    [{ platform: { fix: { executor: 'invalid' } }, repo: { fix: { executor: 'invalid' } } }, setting],
  ])('resolves %j', (inputs, expected) => {
    expect(resolveFixExecutorSetting({ env: {}, platform: {}, repo: {}, ...inputs })).toEqual(expected);
  });
});
describe('fix executor decision', () => {
  it.each([
    [{ round: 1 }, 'codex'], [{ round: 1, kind: 'ci-heal' }, 'codex'],
    [{ takeover: true }, 'claude'], [{ round: 3 }, 'claude'],
    [{ strongerModel: true }, 'claude'], [{ mainFix: true }, 'claude'],
    [{ launcherAvailable: false }, 'claude'],
    [{ setting: { value: 'claude', source: 'env' } }, 'claude'],
    [{ setting: { value: 'provider-routing', source: 'repo' } }, 'claude'],
  ])('routes %j to %s', (input, executor) => {
    expect(chooseFixExecutor({ setting, launcherAvailable: true, ...input }).executor).toBe(executor);
  });
  // Review finding (PR #4897 round 2, reconcile-fix-dispatch.mjs:1364): every source `launchTableFor` can pick a
  // stronger Claude model from must route to Claude. Codex ignores the ladder table, so the rung would be logged but
  // never applied. Walks the real planned-entry shapes through the real `roundEscalationFor` -> `chooseFixExecutor`
  // composition both call sites (`dispatchFix` and the daemon's `fixExecutorRoute`) use.
  describe('every launch-table source routes to Claude', () => {
    const claudeRoute = { provider: 'claude', model: 'opus', effort: 'high' };
    const rung = { id: 'opus-high', at: 1 };
    const fixSettings = { strongerModelFromRound: 3 };
    const loadLadder = () => ({ rungs: [{ id: 'opus-high', from: 3, provider: 'claude', model: 'opus', effort: 'high' }] });
    const routeAsCallSitesDo = (planned) => chooseFixExecutor({
      setting, launcherAvailable: true, ...planned, round: planned.round ?? 1,
      strongerModel: !!roundEscalationFor(planned, { fixSettings, loadLadder }),
    });
    it.each([
      ['ruling-not-addressed send-back with a rung (round 1)', { rulingNotAddressed: { rung, route: claudeRoute, matches: [1] } }],
      ['ruling-not-addressed send-back with a rung (round 2)', { round: 2, rulingNotAddressed: { rung, route: claudeRoute } }],
      ['ruling-not-addressed send-back whose rung routes to codex (dispatch only wires claude)', { rulingNotAddressed: { rung, route: { provider: 'codex' } } }],
      ['ruling-not-addressed send-back with no routed rung', { rulingNotAddressed: { matches: [1], route: null } }],
      ['takeover', { takeover: { rung, route: claudeRoute, attempts: 5, cap: 5 } }],
      ['round-escalation rung (round 3)', { round: 3 }],
    ])('%s', (_name, planned) => {
      expect(routeAsCallSitesDo(planned).executor).toBe('claude');
    });
    it('still sends an ordinary round 1 and round 2 repair to codex', () => {
      expect(routeAsCallSitesDo({ round: 1 }).executor).toBe('codex');
      expect(routeAsCallSitesDo({ round: 2 }).executor).toBe('codex');
    });
    it('dispatchFix launches a ruling-not-addressed send-back on Claude with the ladder model, never the codex launcher', () => {
      const spawnBorrowed = vi.fn(() => 'pid:1');
      const spawnAgent = vi.fn(() => 'backgrounded · 2be0905c · fix-42\n');
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        dispatchFix({ pr: 42, itemNum: '42', lane: 2, laneRef: 'lane/42-x', scope: ['we:scripts/x.mjs'],
          rulingNotAddressed: { rung, route: claudeRoute,
            matches: [{ finding: { file: 'scripts/x.mjs', line: 1, summary: 's' }, ruling: 'block', misses: 1 }] } }, {
          root: '/repo', readBrief: () => '{{PR_NUM}} {{LANE_REF}} {{LANE}} {{SCOPE}} {{SESSION_SLUG}}',
          readFixClaim: () => null, acquireClaim: () => ({ ok: true }), stampExecutor: vi.fn(), stampRunner: vi.fn(),
          postNotice: vi.fn(), fixExecutorRoute: (planned) => chooseFixExecutor({ setting, launcherAvailable: true, ...planned }),
          writeBorrowedPrompt: () => '/tmp/fix-42.md', spawnBorrowed, spawnAgent,
        });
        expect(spawnBorrowed).not.toHaveBeenCalled();
        expect(spawnAgent).toHaveBeenCalledTimes(1);
        expect(spawnAgent.mock.calls[0][0]).toEqual(expect.arrayContaining(['--model']));
        expect(spawnAgent.mock.calls[0][0].join(' ')).toContain('sonnet');
      } finally { log.mockRestore(); }
    });
  });
  it('explains fallback and formats the exact log line', () => {
    expect(chooseFixExecutor({ setting, launcherAvailable: false }).reason).toMatch(/unavailable.*fallback/);
    expect(formatFixExecutorLog({ executor: 'codex', reason: 'ordinary fix', source: 'default' }))
      .toBe('fix executor: codex provider=codex mode=direct modeSource=undefined requiresReview=false (ordinary fix, source default)');
  });
  it('launches a routed fix through the existing non-Claude provider without borrowing', () => {
    const spawnBorrowed = vi.fn(() => 'pid:123');
    const acquireClaim = vi.fn(() => ({ ok: true }));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      dispatchFix({ pr: 42, itemNum: '42', lane: 2, laneRef: 'lane/42-x', scope: ['we:scripts/x.mjs'] }, {
        root: '/repo', readBrief: () => '{{PR_NUM}} {{LANE_REF}} {{LANE}} {{SCOPE}} {{SESSION_SLUG}}',
        readFixClaim: () => null, acquireClaim, stampExecutor: vi.fn(), stampRunner: vi.fn(),
        fixExecutorRoute: () => chooseFixExecutor({ setting, launcherAvailable: true }),
        writeBorrowedPrompt: () => '/tmp/fix-42.md', spawnBorrowed,
        spawnAgent: () => { throw new Error('unexpected Claude launch'); },
      });
      expect(spawnBorrowed).toHaveBeenCalledWith(expect.objectContaining({ policyRoute: { provider: 'codex' } }));
      expect(acquireClaim.mock.calls[0][0].borrowed).toBeUndefined();
      expect(log.mock.calls.filter(([line]) => line.includes('fix executor:'))).toHaveLength(1);
    } finally { log.mockRestore(); }
  });
});

describe('routed CI-heal and claim accounting', () => {
  it.each(['codex-first', 'claude'])('keeps the CI-heal brief and claim with %s', async (value) => {
    const { createRoutedCiHealDispatch } = await import('../../lib/fix-slot-borrow.mjs');
    const { dispatchCiHeal } = await import('../../operations/ci-heal-pr-dispatch.mjs');
    const { DISPATCH_EFFECT } = await import('../../operations/dispatch-lane.mjs');
    const launchCodex = vi.fn(() => 'pid:123');
    const defaultProvider = vi.fn(() => 'claude-session'); // the sink's own provider; a Claude outcome must not replace it
    const stampExecutor = vi.fn();
    const stampRunner = vi.fn();
    const writePrompt = vi.fn(() => '/tmp/ci-heal.md');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const run = createRoutedCiHealDispatch({
      dispatch: dispatchCiHeal,
      route: () => chooseFixExecutor({ setting: { value, source: 'env' }, launcherAvailable: true }),
      createSinks: ({ provider = defaultProvider }) => ({ [DISPATCH_EFFECT]: async (payload) => {
        let runnerPid;
        const handle = await provider({ ...payload, reportWrapped: (pid) => { runnerPid = pid; } });
        return { handle, dispatch: { wrapped: !!runnerPid, runnerPid } };
      } }),
      launchCodex, writePrompt, removePrompt: vi.fn(), stampExecutor,
      profileFor: () => ({ slug: 'web-everything/web-everything', lanePoolRepo: '/repo' }),
    });
    try {
      const result = await run({ pr: 42, itemNum: '42', lane: 2, laneRef: 'lane/42-x', scope: ['we:scripts/x.mjs'] }, {
        root: '/repo', repo: 'we', readBrief: () => 'CI-heal {{PR_NUM}}: {{REASON}} {{LANE_REF}}',
        pollAttempts: () => [], readFixClaim: () => null, acquireClaim: () => ({ ok: true }),
        claimOwner: 'test-owner', stampRunner,
      });
      expect(result.pr).toBe(42);
      if (value === 'codex-first') {
        expect(defaultProvider).not.toHaveBeenCalled();
        expect(launchCodex).toHaveBeenCalledWith(expect.objectContaining({
          policyRoute: { provider: 'codex' }, ref: 'lane/42-x', claimRepo: 'we', promptFile: '/tmp/ci-heal.md',
        }));
        expect(writePrompt).toHaveBeenCalledWith('ci-heal-42', expect.stringContaining('CI-heal 42: red-ci lane/42-x'));
        expect(stampExecutor).toHaveBeenCalledWith(expect.objectContaining({ kind: 'ci-heal', owner: 'test-owner' }));
        expect(stampRunner).toHaveBeenCalledWith(expect.objectContaining({ kind: 'ci-heal', pid: 123 }));
      } else {
        expect(launchCodex).not.toHaveBeenCalled();
        expect(defaultProvider).toHaveBeenCalledTimes(1);
      }
      expect(log.mock.calls.filter(([line]) => line.includes('fix executor:'))).toHaveLength(1);
    } finally { log.mockRestore(); }
  });

  // Review finding (PR #4897, fix-slot-borrow.mjs:96): a Claude decision must keep the sink's default provider
  // (`routeDispatchProvider` → injected `spawnAgent`) AND the heal router (`routeAvailableCiHeal`), exactly like the
  // pre-change path. Real `createDispatchSinks` and real `routeAvailableCiHeal`; only fs/process seams are stubbed.
  describe.each([
    ['fix.executor=claude', { value: 'claude', source: 'env' }, {}],
    ['provider-routing', { value: 'provider-routing', source: 'env' }, {}],
    ['codex launcher unavailable', { value: 'codex-first', source: 'env' }, { launcherAvailable: false }],
    ['takeover round', { value: 'codex-first', source: 'env' }, { takeover: true }],
    ['stronger-model round', { value: 'codex-first', source: 'env' }, { strongerModel: true }],
  ])('a Claude CI-heal decision (%s) keeps default provider and heal routing', (_name, setting, extra) => {
    const NOW = Date.parse('2026-10-11T12:00:00Z');
    const held = (provider) => ({ provider, status: 'quota-exhausted', scoredAt: new Date(NOW - 60_000).toISOString(),
      quotaResetsAt: new Date(NOW + 3_600_000).toISOString() });
    // Codex and the Antigravity seats are held too, so the router has no probation worker to fall back on and the
    // native Claude hold refuses.
    const claudeHold = [held('claude'), held('codex')];
    const agyHold = { quotaResetsAt: new Date(NOW + 3_600_000).toISOString(), fallbackDecision: 'skip-quota-hold' };
    const harness = async ({ scores, agy = null }) => {
      const { createRoutedCiHealDispatch } = await import('../../lib/fix-slot-borrow.mjs');
      const { dispatchCiHeal, routeAvailableCiHeal } = await import('../../operations/ci-heal-pr-dispatch.mjs');
      const { createDispatchSinks } = await import('../../operations/dispatch-lane-io.mjs');
      const spawnAgent = vi.fn(() => 'backgrounded · 2be0905c · ci-heal-42\n');
      const launchCodex = vi.fn(() => 'pid:1');
      const readLivePr = vi.fn(() => ({ open: true }));
      const routeHeal = vi.fn((p) => routeAvailableCiHeal(p, { readHolds: () => agy, readScores: () => scores, now: NOW }));
      const run = createRoutedCiHealDispatch({
        dispatch: dispatchCiHeal,
        route: () => chooseFixExecutor({ setting, launcherAvailable: true, ...extra }),
        createSinks: (o) => createDispatchSinks({ ...o, modes: {}, mintSessionId: () => 'sid', sessionCwdFor: () => '/scratch',
          ensureSessionCwd: (d) => d, grantLanePermission: () => {}, resolveSettingsEnv: () => null,
          ensureWorktreeIsolation: () => {}, reserveLane: () => ({ reserved: false }), spawnAgent, readLivePr }),
        launchCodex, writePrompt: vi.fn(), removePrompt: vi.fn(), stampExecutor: vi.fn(),
        profileFor: () => ({ slug: 'web-everything/web-everything', lanePoolRepo: '/repo' }),
      });
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      // Pin the native-provider fixture independently of live quota/operator readings.
      const previousBuilder = process.env.WE_ROUTING_BUILDER;
      process.env.WE_ROUTING_BUILDER = 'claude';
      const result = await run({ pr: 42, itemNum: '42', lane: 2, laneRef: 'lane/42-x', scope: ['we:scripts/x.mjs'] }, {
        root: '/repo', repo: 'we', readBrief: () => 'CI-heal {{PR_NUM}}', pollAttempts: () => [], readFixClaim: () => null,
        acquireClaim: () => ({ ok: true }), releaseClaim: () => {}, claimOwner: 'test-owner', stampRunner: vi.fn(), routeHeal,
      }).finally(() => { log.mockRestore();
        if (previousBuilder === undefined) delete process.env.WE_ROUTING_BUILDER;
        else process.env.WE_ROUTING_BUILDER = previousBuilder;
      });
      return { result, spawnAgent, launchCodex, readLivePr, routeHeal, log };
    };

    it('still returns the quota-held refusal and spawns nothing', async () => {
      const { result, spawnAgent, launchCodex, readLivePr, routeHeal } = await harness({ scores: claudeHold, agy: agyHold });
      expect(routeHeal).toHaveBeenCalledTimes(1);
      expect(result).toEqual({ held: true, reason: 'native Claude quota held; no eligible CI-heal route' });
      expect(spawnAgent).not.toHaveBeenCalled();
      expect(launchCodex).not.toHaveBeenCalled();
      expect(readLivePr).not.toHaveBeenCalled();
    });

    it('launches through the sink default provider (injected spawnAgent) after consulting the heal router', async () => {
      const { result, spawnAgent, launchCodex, readLivePr, routeHeal } = await harness({ scores: [] });
      expect(routeHeal).toHaveBeenCalledTimes(1);
      expect(readLivePr).toHaveBeenCalledTimes(2); // sink admission, then direct Claude admission
      expect(readLivePr).toHaveBeenCalledWith({ repo: 'web-everything/web-everything', pr: 42 });
      expect(spawnAgent).toHaveBeenCalledTimes(1);
      expect(launchCodex).not.toHaveBeenCalled();
      expect(result.pr).toBe(42);
    });
  });

  it.each([false, true])('stamps requiresReview=%s in executor metadata without borrowing or writing borrow outcomes', async critical => {
    const { mkdtempSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { acquireFixDispatchClaim, readFixDispatchClaim } = await import('../fix-dispatch-claim.mjs');
    const { stampFixExecutor, recordBorrowOutcome } = await import('../../lib/fix-slot-borrow.mjs');
    const dir = mkdtempSync(join(tmpdir(), 'fix-executor-'));
    vi.stubEnv('WE_COORDINATION_ROOT', dir);
    try {
      const id = { repo: 'we', pr: 42, owner: 'routing-test' };
      expect(acquireFixDispatchClaim(id).ok).toBe(true);
      expect(stampFixExecutor({ ...id, decision: chooseFixExecutor({ setting, critical, launcherAvailable: true }) })).toBeTruthy();
      const claim = readFixDispatchClaim(id);
      expect(claim.meta.borrowed).toBeUndefined();
      expect(claim.meta.fixExecutor).toEqual({ executor: 'codex', rung: 'codex', provider: 'codex', mode: 'direct', requiresReview: critical, reason: 'codex-first ordinary repair' });
      const store = { read: vi.fn(() => ({})), write: vi.fn() };
      recordBorrowOutcome({ ...id, outcome: 'no-change', store });
      expect(store.read).not.toHaveBeenCalled();
      expect(store.write).not.toHaveBeenCalled();
    } finally { vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); }
  });
});

it('loads the routing helper in native Node without an import cycle failure', async () => {
  const { spawnSync } = await import('node:child_process');
  const { pathToFileURL } = await import('node:url');
  const { resolve } = await import('node:path');
  const moduleUrl = pathToFileURL(resolve('scripts/lib/fix-slot-borrow.mjs')).href;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e',
    `const m = await import(${JSON.stringify(moduleUrl)}); console.log(m.resolveFixExecutorSetting({env:{},platform:{},repo:{}}).value);`],
  { encoding: 'utf8', timeout: 10000 });
  expect(child.status, child.stderr).toBe(0);
  expect(child.stdout.trim()).toBe('codex-first');
});

it('routes an admitted second round to Codex before attempting a Claude resume', async () => {
  const { runReconcileFixDispatch } = await import('../reconcile-fix-dispatch.mjs');
  const resume = vi.fn(() => { throw new Error('unexpected Claude resume'); });
  const consider = vi.fn();
  const launch = vi.fn(() => 'pid:123');
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const result = runReconcileFixDispatch({
      root: '/repo', repo: 'we', checkStaleness: () => ({ fresh: true, behind: 0 }),
      reconcile: () => ({ dispatch: [{ kind: 'fix', prNumber: 42, headRefName: 'lane/42-x', attempts: 1,
        files: ['scripts/x.mjs'] }], refusals: [], notes: [] }),
      findItemFn: () => ({ num: '42', scope: ['we:scripts/x.mjs'], specPath: 'backlog/42-x.md' }),
      loadItems: () => [], pickFreeLanes: () => [2], listBuildClaims: () => [], listFixClaims: () => [],
      dispatchThrottle: { tryAdmit: () => ({ admit: true }) }, borrowGate: { consider, clear: vi.fn() },
      tryResumeRound: resume,
      fixExecutorRoute: (planned) => chooseFixExecutor({ ...planned, setting, launcherAvailable: true }),
      dispatch: (planned, options) => dispatchFix(planned, { ...options,
        readBrief: () => 'Fix {{PR_NUM}}', readFixClaim: () => null, acquireClaim: () => ({ ok: true }),
        stampExecutor: vi.fn(), stampRunner: vi.fn(), writeBorrowedPrompt: () => '/tmp/fix-42.md',
        spawnBorrowed: launch,
      }),
    });
    expect(result.dispatched).toHaveLength(1);
    expect(result.dispatched[0].borrowed).toBeUndefined();
    expect(consider).not.toHaveBeenCalled();
    expect(resume).not.toHaveBeenCalled();
    expect(launch).toHaveBeenCalledWith(expect.objectContaining({ policyRoute: { provider: 'codex' } }));
  } finally { log.mockRestore(); }
});

// Review self-check (PR #4897 round 2): the borrow gate is a SECOND executor chooser. A table-bearing entry (ruling
// send-back, takeover, round escalation) must never borrow a non-Claude slot, because that launcher ignores the table.
describe('borrowing a builder slot keeps table-bearing entries on Claude', () => {
  const rung = { id: 'opus-high', at: 1 };
  const claudeRoute = { provider: 'claude', model: 'opus', effort: 'high' };
  // A ladder whose `stronger-model` rung is launchable on Claude, so `roundEscalationFor` names a rung from round `fromRound`.
  const ladder = () => ({ policy: { rungs: [{ id: 'stronger-model', action: 'dispatch', taskType: 'fix-strong' }] },
    routes: { 'stronger-model': { provider: 'claude', model: 'opus' } } });
  const run = async (extra, executor, { fixSettings = { strongerModelFromRound: 3 } } = {}) => {
    const { runReconcileFixDispatch } = await import('../reconcile-fix-dispatch.mjs');
    const dispatch = vi.fn(() => ({ pr: 42 }));
    const borrowGate = { consider: vi.fn(() => ({ borrow: true, executor, waitedMinutes: 30 })), clear: vi.fn() };
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const result = runReconcileFixDispatch({
        root: '/repo', repo: 'we', checkStaleness: () => ({ fresh: true, behind: 0 }), fixSettings, loadLadder: ladder,
        reconcile: () => ({ dispatch: [{ kind: 'fix', prNumber: 42, headRefName: 'lane/42-x', attempts: 1, files: ['scripts/x.mjs'], ...extra }],
          refusals: [], notes: [] }),
        findItemFn: () => ({ num: '42', scope: ['we:scripts/x.mjs'], specPath: 'backlog/42-x.md' }),
        loadItems: () => [], pickFreeLanes: () => [2], listBuildClaims: () => [], listFixClaims: () => [],
        dispatchThrottle: { tryAdmit: () => ({ admit: false, kind: 'fix-cap', why: 'fixer cap full' }) },
        borrowGate,
        tryResume: () => ({ resumed: false }), tryResumeRound: () => ({ resumed: false }), dispatch,
      });
      return { result, dispatch, borrowGate };
    } finally { log.mockRestore(); }
  };
  it.each([
    ['ruling-not-addressed send-back', { rulingNotAddressed: { rung, route: claudeRoute, matches: [] } }],
    ['takeover', { takeover: { rung, route: claudeRoute, attempts: 5, cap: 5 } }],
    // Review finding (PR #4897 round 3, codex-correctness): the guard must cover every Claude-only input
    // `chooseFixExecutor` has, so a borrowed slot never bypasses the router.
    ['ordinary round-3 escalation', { attempts: 2 }],
    ['round-3 repair with no stronger-model rung configured', { attempts: 2 }, { fixSettings: { strongerModelFromRound: 0 } }],
    ['round-2 repair on a stronger-model rung (fix.strongerModelFromRound=2)', { attempts: 1 }, { fixSettings: { strongerModelFromRound: 2 } }],
  ])('refuses a codex borrow for a %s and keeps waiting', async (_name, extra, opts) => {
    const { result, dispatch } = await run(extra, 'codex', opts);
    expect(dispatch).not.toHaveBeenCalled();
    expect(result.dispatched).toHaveLength(0);
    expect(result.refusals).toEqual([expect.objectContaining({ pr: 42, kind: 'fix-cap', why: expect.stringContaining("Claude") })]);
  });
  it('dispatches a red-main fix past the full fixer cap by default without borrowing, preserving its Claude route', async () => {
    const previous = process.env.WE_MAIN_FIX_PAST_FIX_CAP;
    delete process.env.WE_MAIN_FIX_PAST_FIX_CAP;
    try {
      const { result, dispatch, borrowGate } = await run({ mainFix: true }, 'codex');
      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(dispatch.mock.calls[0][0]).toEqual(expect.objectContaining({ mainFix: true }));
      expect(result.dispatched).toHaveLength(1);
      expect(result.dispatched[0].borrowed).toBeUndefined();
      expect(borrowGate.consider).not.toHaveBeenCalled();
      expect(result.refusals).toEqual([]);
    } finally {
      if (previous === undefined) delete process.env.WE_MAIN_FIX_PAST_FIX_CAP;
      else process.env.WE_MAIN_FIX_PAST_FIX_CAP = previous;
    }
  });
  it('keeps a red-main fix waiting for Claude under a full fixer cap when passing the cap is off', async () => {
    const previous = process.env.WE_MAIN_FIX_PAST_FIX_CAP;
    process.env.WE_MAIN_FIX_PAST_FIX_CAP = 'off';
    try {
      const { result, dispatch } = await run({ mainFix: true }, 'codex');
      expect(dispatch).not.toHaveBeenCalled();
      expect(result.dispatched).toHaveLength(0);
      expect(result.refusals).toEqual([expect.objectContaining({ pr: 42, kind: 'fix-cap', why: expect.stringContaining("Claude") })]);
    } finally {
      if (previous === undefined) delete process.env.WE_MAIN_FIX_PAST_FIX_CAP;
      else process.env.WE_MAIN_FIX_PAST_FIX_CAP = previous;
    }
  });
  it('still lets a table-bearing entry borrow a Claude-class slot, and an ordinary one borrow codex', async () => {
    const claude = await run({ rulingNotAddressed: { rung, route: claudeRoute, matches: [] } }, 'claude');
    expect(claude.dispatch).toHaveBeenCalledTimes(1);
    const ordinary = await run({}, 'codex');
    expect(ordinary.dispatch).toHaveBeenCalledTimes(1);
  });
});

// Review finding (PR #4897 round 3, correctness): the red-main fix PR must reach the router with `mainFix` set by the
// REAL planner, not a hand-set flag. Runs `planReconcile` -> (`planFixesFromReconcile` for a fix row) -> the SAME
// `routeFixExecutor` the fix-dispatch daemon's `fixExecutorRoute` calls, under the default `codex-first` setting.
describe('a red-main fix PR stays on Claude through the real planner', () => {
  const NOW = Date.parse('2026-09-25T02:00:00Z');
  const priority = (pr) => ({ repo: 'we', pr, firstRedSha: '7c731a95e', setAt: NOW, expiresAt: NOW + 30 * 60_000 });
  const fixPr = (over = {}) => ({
    number: 4522, state: 'OPEN', headRefName: 'lane/fix-red-main', headRefOid: 'aa11bb22cc33dd44ee55ff6677889900aabbccdd',
    labels: [{ name: 'review:changes' }], mergeStateStatus: 'CLEAN', files: ['scripts/x.mjs'],
    statusCheckRollup: [{ name: 'gate', status: 'completed', conclusion: 'success' }],
    comments: [{ body: '🔁 human review — changes requested\n\nfix the thing' }], ...over,
  });
  const route = async (entry) => {
    const { routeFixExecutor } = await import('../reconcile-fix-dispatch.mjs');
    return routeFixExecutor(entry, { setting, fixSettings: { strongerModelFromRound: 3 }, loadLadder: () => null, launcherAvailable: true });
  };
  const plan = async (prs, mainRedPriority) => {
    const { planReconcile } = await import('../reconcile-core.mjs');
    return planReconcile({ requiredChecks: ['gate'], prs, agents: [], now: NOW, ...(mainRedPriority ? { mainRedPriority } : {}) });
  };
  it('a review-changes fix row of the red-main owner routes to Claude; the same PR without the record routes to codex', async () => {
    const { planFixesFromReconcile } = await import('../reconcile-fix-dispatch.mjs');
    const planned = async (rec) => {
      const { dispatch } = await plan([fixPr()], rec);
      expect(dispatch).toEqual([expect.objectContaining({ kind: 'fix', prNumber: 4522 })]);
      const out = planFixesFromReconcile(dispatch, () => null, () => []);
      expect(out.planned).toHaveLength(1);
      return out.planned[0];
    };
    expect(await route(await planned(priority(4522)))).toMatchObject({ executor: 'claude', reason: 'main-fix' });
    expect((await route(await planned(null))).executor).toBe('codex');
  });
  it('a ci-heal row of the red-main owner routes to Claude', async () => {
    const red = fixPr({ labels: [], comments: [], statusCheckRollup: [{ name: 'gate', status: 'completed', conclusion: 'failure' }] });
    const { dispatch } = await plan([red], priority(4522));
    const heal = dispatch.find((d) => d.kind === 'ci-heal' && d.prNumber === 4522);
    expect(heal).toBeTruthy();
    expect(await route(heal)).toMatchObject({ executor: 'claude', reason: 'main-fix' });
  });
});

// Self-review (PR #4897 round 3): an idle restack row is read from `gh pr view`, never from the planner, so the
// dispatcher must stamp `mainFix` on it too; otherwise the red-main fix PR's restack routes codex-first.
describe('an idle restack of the red-main fix PR stays on Claude', () => {
  it('routes the restack through the router with mainFix set from the priority record', async () => {
    const { runReconcileFixDispatch, routeFixExecutor } = await import('../reconcile-fix-dispatch.mjs');
    const { detectStacks, PR_STACK_DEFAULTS } = await import('../pr-stack.mjs');
    const bottom = { pr: 4624, headRefName: 'lane/red-main-contain', headRefOid: 'a'.repeat(40) };
    const top = { pr: 4631, headRefName: 'lane/accept-carry-forward', headRefOid: 'c'.repeat(40) };
    const now = Date.now();
    const stacks = detectStacks([bottom, top], { isAncestor: (x, y) => x === bottom.headRefOid && y === top.headRefOid, now: () => now });
    // Each run moves the bottom to a new head: the dispatcher dedupes a restack per (top, bottom head) in-process.
    const run = (record, bottomHead) => {
      const fixExecutorRoute = vi.fn((planned) => routeFixExecutor(planned,
        { setting, fixSettings: { strongerModelFromRound: 3 }, loadLadder: () => null, launcherAvailable: true }));
      const out = runReconcileFixDispatch({ root: '/repo', repo: 'we', checkStaleness: () => ({ stale: false }),
        reconcile: () => ({ dispatch: [], refusals: [{ kind: 'nothing-owed', prNumber: top.pr }] }),
        prStack: () => ({ pairs: [{ ...stacks.pairs[0], bottomHead, inSync: false }] }), prStackSettings: PR_STACK_DEFAULTS,
        readLaneTips: () => new Map([[top.headRefName, top.headRefOid]]),
        readPrForRestack: () => ({ ...top, prNumber: top.pr, kind: 'fix', labels: [], body: '', isCrossRepository: false }),
        readMainRedPriorityRecord: () => record, fixExecutorRoute,
        findItemFn: () => null, loadItems: () => [], pickFreeLanes: () => [1], dispatch: (p) => p,
        fetchItemlessDiffPaths: () => ['scripts/x.mjs'], resolveFallbackScope: () => ['we:scripts/x.mjs'],
        resolveProfile: () => ({ capabilities: { fix: true, ciHeal: true }, canonicalPrefix: 'we' }),
        listBuildClaims: () => [], listFixClaims: () => [], priorityShadow: null });
      expect(out.dispatched).toEqual([expect.objectContaining({ pr: top.pr, restack: expect.objectContaining({ idle: true }) })]);
      return fixExecutorRoute.mock.results[0].value;
    };
    const record = { repo: 'we', pr: top.pr, firstRedSha: '7c731a95e', setAt: now, expiresAt: now + 30 * 60_000 };
    expect(run(record, 'd'.repeat(40))).toMatchObject({ executor: 'claude', reason: 'main-fix' });
    expect(run(null, 'e'.repeat(40)).executor).toBe('codex');
    expect(run({ ...record, pr: bottom.pr }, 'f'.repeat(40)).executor).toBe('codex');
  });
});

// Converge round 1: the routed-codex fallback reads `<repo>#<pr>`, and a codex launch must carry the merge target.
describe('routed codex wiring: repo and merge target reach the router and the launcher', () => {
  it.each([
    [{ isConflict: true, baseRefName: 'develop' }, 'develop'],
    [{ restack: { onto: 'lane/base' } }, 'lane/base'],
    [{}, null],
  ])('a codex ci-heal routes with options.repo and forwards mergeOnto (%j)', async (extra, mergeOnto) => {
    const { createRoutedCiHealDispatch } = await import('../../lib/fix-slot-borrow.mjs');
    const launchCodex = vi.fn(() => 'pid:1');
    const route = vi.fn(() => ({ executor: 'codex', reason: 'r', source: 's' }));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const run = createRoutedCiHealDispatch({
      dispatch: async (planned, { sinks }) => Object.values(sinks)[0]({ sessionSlug: 'ci-heal-42', prompt: 'P', claimOwner: 'o' }),
      route, createSinks: ({ provider }) => ({ launch: provider }),
      launchCodex, writePrompt: () => '/tmp/p.md', removePrompt: vi.fn(), stampExecutor: vi.fn(),
      profileFor: () => ({ slug: 'web-everything/frontier-ui', lanePoolRepo: '/fui' }),
    });
    try { await run({ pr: 42, laneRef: 'lane/42-x', scope: ['fui:x.ts'], ...extra }, { root: '/repo', repo: 'fui' }); }
    finally { log.mockRestore(); }
    expect(route).toHaveBeenCalledWith(expect.objectContaining({ repo: 'fui', kind: 'ci-heal' }));
    expect(launchCodex).toHaveBeenCalledWith(expect.objectContaining({ mergeOnto, claimRepo: 'fui', repairKind: 'ci-heal' }));
  });

  it('runReconcileFixDispatch hands the router the repo key, so a seeded frontierui ledger falls back to Claude', async () => {
    const { runReconcileFixDispatch, routeFixExecutor } = await import('../reconcile-fix-dispatch.mjs');
    const { detectStacks, PR_STACK_DEFAULTS } = await import('../pr-stack.mjs');
    const bottom = { pr: 11, headRefName: 'lane/b', headRefOid: 'a'.repeat(40) };
    const top = { pr: 12, headRefName: 'lane/t', headRefOid: 'c'.repeat(40) };
    const now = Date.now();
    const stacks = detectStacks([bottom, top], { isAncestor: (x, y) => x === bottom.headRefOid && y === top.headRefOid, now: () => now });
    const readRouted = vi.fn(({ repo, pr }) => (repo === 'frontierui' && pr === top.pr
      ? { 'frontierui#12': [{ head: top.headRefOid, outcome: 'no-change' }, { head: top.headRefOid, outcome: 'failed' }] } : {}));
    const fixExecutorRoute = vi.fn((planned) => routeFixExecutor(planned,
      { setting, fixSettings: { strongerModelFromRound: 3 }, loadLadder: () => null, launcherAvailable: true, readRouted }));
    runReconcileFixDispatch({ root: '/repo', repo: 'frontierui', checkStaleness: () => ({ stale: false }),
      reconcile: () => ({ dispatch: [], refusals: [{ kind: 'nothing-owed', prNumber: top.pr }] }),
      prStack: () => ({ pairs: [{ ...stacks.pairs[0], bottomHead: 'd'.repeat(40), inSync: false }] }), prStackSettings: PR_STACK_DEFAULTS,
      readLaneTips: () => new Map([[top.headRefName, top.headRefOid]]),
      readPrForRestack: () => ({ ...top, prNumber: top.pr, kind: 'fix', labels: [], body: '', isCrossRepository: false }),
      readMainRedPriorityRecord: () => null, fixExecutorRoute,
      findItemFn: () => null, loadItems: () => [], pickFreeLanes: () => [1], dispatch: (p) => p,
      fetchItemlessDiffPaths: () => ['x.ts'], resolveFallbackScope: () => ['fui:x.ts'],
      resolveProfile: () => ({ capabilities: { fix: true, ciHeal: true }, canonicalPrefix: 'fui' }),
      listBuildClaims: () => [], listFixClaims: () => [], priorityShadow: null });
    expect(fixExecutorRoute).toHaveBeenCalledWith(expect.objectContaining({ repo: 'frontierui', pr: top.pr }));
    expect(fixExecutorRoute.mock.results[0].value).toMatchObject({ executor: 'claude', reason: expect.stringContaining('falls back to Claude') });
  });
});

it('forwards ci-heal repair-kind after scope to the detached launcher', () => {
  const spawnDetached = vi.fn(() => ({ pid: 99 }));
  fixDetachedProvider({ pr: 7, sessionSlug: 'ci-heal-7', scope: 'we:a', repairKind: 'ci-heal' },
    { spawnDetached, readDeliveryAgentMarker: () => null, logPathFor: () => '/tmp/log' });
  const argv = spawnDetached.mock.calls[0][0];
  expect(argv[argv.indexOf('--scope=we:a') + 1]).toBe('--repair-kind=ci-heal');
});

// Card 272 part 2 (live #5045, 2026-10-13): the cheap refresh precedes every model rung.
describe('CI-heal stale-base dispatch seam', () => {
  it.each(['held', 'null', 'throw'])('handles a %s gate before routing', async mode => {
    const { createRoutedCiHealDispatch } = await import('../../lib/fix-slot-borrow.mjs');
    const route = vi.fn(() => ({ executor: 'claude' }));
    const dispatch = vi.fn(() => ({ spawned: true }));
    const staleBaseGate = vi.fn(() => {
      if (mode === 'throw') throw new Error('probe failed');
      return mode === 'held' ? { held: true, reason: 'CI re-runs first' } : null;
    });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const planned = { pr: 5045, round: 4 };
      const options = { repo: 'we', root: '/repo' };
      const result = await createRoutedCiHealDispatch({ dispatch, route, createSinks: () => ({}), staleBaseGate })(planned, options);
      expect(staleBaseGate).toHaveBeenCalledWith({ planned, repo: 'we', root: '/repo' });
      if (mode === 'held') {
        expect(result).toEqual({ held: true, reason: 'CI re-runs first' });
        expect(route).not.toHaveBeenCalled(); expect(dispatch).not.toHaveBeenCalled();
      } else {
        expect(result).toEqual({ spawned: true });
        expect(route).toHaveBeenCalledOnce(); expect(dispatch).toHaveBeenCalledWith(planned, { ...options, sinks: {} });
        if (mode === 'throw') expect(log).toHaveBeenCalledWith(expect.stringContaining('stale-base gate failed open: probe failed'));
      }
    } finally { log.mockRestore(); }
  });
});

describe('fallback chain routing', () => {
  const chain = {value:['codex','codex-alt','argon','claude'],source:'repo'};
  it('skips opted-in Argon while its production confinement contract is unavailable', () => {
    expect(chooseFixExecutor({ setting, chain, codexUnproductive: 3, launcherAvailable: fixLauncherAvailable }))
      .toMatchObject({ executor: 'claude', rung: 'claude', reason: expect.stringContaining('argon launcher unavailable') });
  });
  it.each([
    [{ taskKind: 'doc-fix', size: 1, scope: ['we:docs'] }, 'claude'],
    [{ taskKind: 'fix', size: 1, scope: ['we:docs/a.md'] }, 'claude'],
    [{ taskKind: 'test-fix', size: 1, scope: ['we:tests'] }, 'claude'],
    [{ taskKind: 'feature', size: 1, scope: ['we:docs'] }, 'claude'],
    [{ taskKind: 'doc-fix', size: 3, scope: ['we:docs'] }, 'claude'],
    [{ taskKind: 'doc-fix', scope: ['we:docs'] }, 'claude'],
    [{ taskKind: 'doc-fix', size: 1, scope: [] }, 'claude'],
    [{ taskKind: 'doc-fix', size: 1, scope: ['we:../escape'] }, 'claude'],
    [{ taskKind: 'doc-fix', size: 1, scope: ['fui:docs'] }, 'claude'],
  ])('falls back while confinement is unavailable even with derivable repair evidence %j', (item, executor) => {
    const head = 'a'.repeat(40);
    const decision = routeFixExecutor({ repo: 'we', pr: 42, itemNum: '7', headRefOid: head, scope: item.scope }, {
      setting, chain, criticalFor: () => false, launcherAvailable: fixLauncherAvailable,
      loadFixItems: () => [{ num: '7', ...item }],
      readRouted: () => ({ 'we#42': Array.from({ length: 3 }, () => ({ head, outcome: 'failed' })) }),
    });
    expect(decision.executor).toBe(executor);
    expect(decision).not.toHaveProperty('agyAdmission');
  });
  it.each(['docs/agent', 'docs/agent/testing.md', 'scripts/hooks/check.mjs', 'scripts/lib/new-policy.mjs'])
  ('skips Argon when item scope %s widens the launch scope or is critical', path => {
    const head = 'a'.repeat(40);
    for (const scope of [['we:docs/guide.md'], [`we:${path}`]]) {
      expect(routeFixExecutor({ repo: 'we', pr: 42, itemNum: '7', headRefOid: head, scope }, {
        setting, chain, criticalFor: () => false, launcherAvailable: fixLauncherAvailable,
        loadFixItems: () => [{ num: '7', taskKind: 'fix', size: 1, scope: [`we:${path}`] }],
        readRouted: () => ({ 'we#42': Array.from({ length: 3 }, () => ({ head, outcome: 'failed' })) }),
      }).executor).toBe('claude');
    }
  });
  it('skips Argon when the item read fails', () => {
    expect(routeFixExecutor({ pr: 42, itemNum: '7', headRefOid: 'aaa' }, { setting, chain,
      criticalFor: () => false, launcherAvailable: fixLauncherAvailable,
      readRouted: () => ({ 'we#42': Array.from({ length: 3 }, () => ({ head: 'aaa', outcome: 'failed' })) }),
      loadFixItems: () => { throw Error('unreadable'); } }).executor).toBe('claude');
  });
  it.each(['fix', 'ci-heal'])('round 3 %s with two unproductive runs still tries codex-alt', kind => {
    const head = 'a'.repeat(40);
    const decision = routeFixExecutor({ repo: 'we', pr: 42, kind, round: 3, headRefOid: head }, {
      setting, chain, fixSettings: { strongerModelFromRound: 3 }, loadLadder: () => null,
      launcherAvailable: () => true, criticalFor: () => false,
      readRouted: () => ({ 'we#42': [{ head, outcome: 'failed' }, { head, outcome: 'no-change' }] }),
    });
    expect(decision).toMatchObject({ rung: 'codex-alt', executor: 'codex' });
  });
  it('routes triggers through the chain and keeps main-fix on Claude', () => {
    const decision = chooseFixExecutor({setting,chain,strongerModel:true,launcherAvailable:()=>true});
    expect(decision).toMatchObject({rung:'codex-alt',source:'repo',policyRoute:{model:'gpt-6-astra',effort:'high'}});
    expect(formatFixExecutorLog(decision)).toContain('fix executor: codex rung=codex-alt model=gpt-6-astra effort=high');
    expect(chooseFixExecutor({setting,chain,mainFix:true,launcherAvailable:true}).executor).toBe('claude');
  });
  it('routes Argon CI-heal with its policy and suppresses the Claude stronger rung', async () => {
    const {createRoutedCiHealDispatch} = await import('../../lib/fix-slot-borrow.mjs');
    const launchCodex = vi.fn(()=>'pid:1');
    const dispatch = vi.fn(async (p,{sinks,routeHeal}) => { expect(p.strongerModel).toBe(false); expect(routeHeal()).toBe(null); return sinks.launch({sessionSlug:'heal',prompt:'p'}); });
    const run = createRoutedCiHealDispatch({dispatch, route:()=>chooseFixExecutor({setting,chain,codexUnproductive:3,launcherAvailable:()=>true}),
      createSinks:({provider})=>({launch:provider}),launchCodex,writePrompt:()=>'/tmp/p',removePrompt:vi.fn(),stampExecutor:vi.fn(),profileFor:()=>({slug:'o/r'})});
    const log = vi.spyOn(console,'error').mockImplementation(()=>{});
    try { await run({pr:42,scope:['we:x'],strongerModel:true}); } finally {log.mockRestore();}
    expect(launchCodex).toHaveBeenCalledWith(expect.objectContaining({policyRoute:{provider:'antigravity',model:'gemini-4-argon-high'}}));
  });
});

describe('chain dispatch and critical scope', () => {
  const chain = {value:['codex','codex-alt','argon','claude'],source:'repo'};
  const options = {setting,chain,fixSettings:{strongerModelFromRound:3},loadLadder:()=>null,readRouted:()=>({}),launcherAvailable:()=>true};
  it.each([{}, {scope:[]}, {scope:['we:scripts/lib/critical-work.mjs']}])('fails closed for critical scope %j', scope => {
    expect(routeFixExecutor({pr:42,...scope},options)).toMatchObject({executor:'codex',rung:'codex',requiresReview:true});
    for (const trigger of [{takeover:true}, {rulingNotAddressed:true}]) {
      expect(routeFixExecutor({pr:42,...trigger,...scope},options)).toMatchObject({executor:'codex',rung:'codex-alt',mode:'direct',requiresReview:true});
    }
  });
  it.each(['we:.githooks/pre-push', 'we:config/required-status-checks.json', 'we:.github/branch-protection.json',
    'we:scripts/lib/__tests__/agy-review.test.mjs', 'plateau-app:tools/drain-run.mjs', 'frontierui:.github/workflows/ci.yml',
    'WE:SCRIPTS/PR-LAND.MJS', 'we:src/SECRET.txt'])('requires review for merge/security path %s', path => {
    expect(routeFixExecutor({scope:[path]},options)).toMatchObject({executor:'codex',requiresReview:true});
  });
  it.each([{risk:'high'}, {humanRequired:true}, {tags:['security']}])('requires review for explicit fields %j', fields => {
    expect(routeFixExecutor({scope:['we:src/ordinary.ts'],...fields},options)).toMatchObject({executor:'codex',requiresReview:true});
  });
  it('keeps ordinary implementation outside the critical-work path roster', () => {
    expect(routeFixExecutor({scope:['we:blocks/example.ts']},options)).toMatchObject({executor:'codex',requiresReview:false});
  });
  it.each([['scripts/build-docs.mjs','direct'],['scripts/pr-land.mjs','direct'],['scripts/build-docs.mjs','wrapped']])('%s uses the configured %s invocation', (path,mode) => {
    const planned = {pr:42,itemNum:'42',lane:2,laneRef:'lane/42-x',scope:[`we:${path}`],strongerModel:true};
    const decision = routeFixExecutor(planned,{...options,chain:{...chain,mode}}), launch = vi.fn(()=>'pid:1');
    const detached = vi.fn(() => ({ wrapperPid: 2 }));
    const wrapper = options => launchWrappedClaudeWorker({ ...options, launch: detached });
    expect(decision).toMatchObject({executor:'codex',mode,requiresReview:path.includes('pr-land')});
    dispatchFix(planned,{root:'/repo',executorDecision:decision,readBrief:()=>'{{PR_NUM}} {{LANE_REF}}',readFixClaim:()=>null,
      acquireClaim:()=>({ok:true}),releaseClaim:vi.fn(),stampExecutor:vi.fn(),stampRunner:vi.fn(),postNotice:vi.fn(),writeBorrowedPrompt:()=>'/unused',spawnBorrowed:launch,spawnAgent:wrapper,launchWrapped:wrapper,wrapFix:true,
      sessionCwdFor:()=>'/unused',ensureSessionCwd:p=>p,grantConflictHelper:vi.fn(),isolateSession:()=>({}),resolveSettingsEnv:()=>null,advisorFor:()=>({enabled:false}),recordAdvisor:vi.fn()});
    expect(launch).toHaveBeenCalledTimes(mode === 'direct' ? 1 : 0); expect(detached).toHaveBeenCalledTimes(mode === 'wrapped' ? 1 : 0);
    if (mode === 'wrapped') {
      expect(detached.mock.calls[0][0].argv.at(-1)).toContain('codex-direct-task');
      expect(detached.mock.calls[0][0].argv.at(-1)).toContain('Provider=codex, model=gpt-6-astra, effort=high');
      expect(detached.mock.calls[0][0].route).toEqual({ provider: 'claude', fallbackProvider: null,
        reason: 'wrapped codex task: Claude supervisor' });
    }
  });
  it.each(['reset', 'stand-down'])('keeps mechanical repeated-finding %s direct under wrapped mode', async action => {
    const { repeatedFindingPlan } = await import('../repeated-finding-reset.mjs');
    const c = body => ({author:{login:'chalbert', ...gqlAccount('chalbert')},body});
    const finding = c('🔁 review — changes requested\nRecorded by agent\n### Findings (1)\n**correctness/bug** (1)\n- `a.mjs:10` — same bug');
    const comments = [...(action === 'reset' ? [c(`scope-baseline: ${'a'.repeat(40)}`)] : []), finding, c('🔓 conveyor fix-end'), finding];
    expect(repeatedFindingPlan(comments).action).toBe(action);
    const launch = vi.fn(()=>'pid:1'), wrapper = vi.fn(), stampExecutor = vi.fn();
    vi.stubEnv('WE_FIX_EXECUTOR_EXECUTION_MODE','wrapped');
    try {
      dispatchFix({pr:42,itemNum:'42',lane:2,laneRef:'lane/42-x',scope:['we:x.ts']},{root:'/repo',
        readHistoryInputs:()=>({comments}),readBrief:()=>'{{PR_NUM}} {{LANE_REF}}',readFixClaim:()=>null,acquireClaim:()=>({ok:true}),
        stampExecutor,stampRunner:vi.fn(),postNotice:vi.fn(),writeBorrowedPrompt:()=>'/unused',spawnBorrowed:launch,spawnAgent:wrapper,launchWrapped:wrapper});
      expect(launch).toHaveBeenCalledOnce(); expect(wrapper).not.toHaveBeenCalled();
      expect(stampExecutor).toHaveBeenCalledWith(expect.objectContaining({decision:expect.objectContaining({executor:'codex',mode:'direct'})}));
    } finally { vi.unstubAllEnvs(); }
  });
  it('Claude executes the generated brief itself at the configured model', async () => {
    const {readFixBriefTemplate} = await import('../reconcile-fix-dispatch.mjs');
    const launch = vi.fn(()=>({handle:'pid:1'})), stampExecutor = vi.fn();
    dispatchFix({pr:42,itemNum:'42',lane:2,laneRef:'lane/42-x',scope:['we:scripts/pr-land.mjs']},{root:'/repo',readBrief:()=>readFixBriefTemplate(),executorDecision:chooseFixExecutor({setting:{value:'claude'}}),
      readFixClaim:()=>null,acquireClaim:()=>({ok:true}),stampExecutor,postNotice:vi.fn(),launchWrapped:launch,wrapFix:true,
      sessionCwdFor:()=>'/unused',ensureSessionCwd:p=>p,grantConflictHelper:vi.fn(),isolateSession:()=>({}),resolveSettingsEnv:()=>null,advisorFor:()=>({enabled:false}),recordAdvisor:vi.fn()});
    expect(launch.mock.calls[0][0].bgArgv.at(-1)).not.toContain('codex-direct-task');
    expect(stampExecutor).toHaveBeenCalledWith(expect.objectContaining({decision:expect.objectContaining({provider:'claude',mode:'direct'})}));
    expect(launchTableFor({strongerModel:true,scope:['we:scripts/pr-land.mjs']},null,{fixSettings:{claudeEscalationModel:'haiku'}}).model).toContain('haiku');
  });
  it('uses the injected critical verdict and fails closed on errors', () => {
    const planned = {pr:42,takeover:true,scope:['we:x.ts']};
    const criticalFor = vi.fn(()=>false);
    expect(routeFixExecutor(planned,{...options,criticalFor}).rung).toBe('codex-alt');
    expect(criticalFor).toHaveBeenCalledWith(planned);
    expect(routeFixExecutor(planned,{...options,criticalFor:()=>{throw Error('unreadable');}})).toMatchObject({executor:'codex',requiresReview:true});
  });
  it('stamps Argon as routed and forwards the model without a Claude ladder claim', () => {
    const spawnBorrowed = vi.fn(()=>'pid:1'), stampExecutor = vi.fn();
    const log = vi.spyOn(console,'error').mockImplementation(()=>{});
    try {
      dispatchFix({pr:42,itemNum:'42',lane:2,laneRef:'lane/42-x',scope:['we:x.ts'],
        rulingNotAddressed:{rung:{id:'opus-high',at:1},route:{provider:'claude',model:'opus'}}}, {
        root:'/repo',readBrief:()=>'{{PR_NUM}} {{LANE_REF}}',readFixClaim:()=>null,acquireClaim:()=>({ok:true}),
        stampExecutor,stampRunner:vi.fn(),postNotice:vi.fn(),fixExecutorRoute:()=>chooseFixExecutor({setting,chain,codexUnproductive:3,launcherAvailable:()=>true}),
        writeBorrowedPrompt:()=>'/tmp/p',spawnBorrowed,spawnAgent:()=>{throw Error('unexpected Claude');},
      });
      expect(spawnBorrowed).toHaveBeenCalledWith(expect.objectContaining({policyRoute:{provider:'antigravity',model:'gemini-4-argon-high'}}));
      expect(stampExecutor).toHaveBeenCalledWith(expect.objectContaining({decision:expect.objectContaining({executor:'antigravity',rung:'argon'})}));
      expect(log.mock.calls.find(([line])=>line.includes('ruling-not-addressed rung'))[0]).toContain('model=gemini-4-argon-high');
    } finally {log.mockRestore();}
  });
});

it('executor null holds dispatchFix before claims or antigravity fallback', () => {
  const acquireClaim = vi.fn(), spawnBorrowed = vi.fn(), spawnAgent = vi.fn();
  const decision = { executor: null, reason: 'no eligible capacity; wait for quota reset' };
  expect(dispatchFix({ pr: 42, itemNum: '42', lane: 2 }, {
    root: '/repo', readFixClaim: () => null, acquireClaim, spawnBorrowed, spawnAgent,
    fixExecutorRoute: () => decision,
  })).toMatchObject({ held: true, reason: decision.reason });
  expect(acquireClaim).not.toHaveBeenCalled();
  expect(spawnBorrowed).not.toHaveBeenCalled();
  expect(spawnAgent).not.toHaveBeenCalled();
});
it('executor null holds CI heal before sinks or launch', async () => {
  const { createRoutedCiHealDispatch } = await import('../../lib/fix-slot-borrow.mjs');
  const createSinks = vi.fn(), dispatch = vi.fn();
  const out = await createRoutedCiHealDispatch({ route: () => ({ executor: null, reason: 'capacity held' }), createSinks, dispatch })({ pr: 42 });
  expect(out).toEqual({ held: true, reason: 'capacity held' });
  expect(createSinks).not.toHaveBeenCalled();
  expect(dispatch).not.toHaveBeenCalled();
});
it.each([false, true])('executor null holds reconciliation before resume or dispatch (conflict=%s)', async isConflict => {
  const { runReconcileFixDispatch } = await import('../reconcile-fix-dispatch.mjs');
  const dispatch = vi.fn(), resume = vi.fn();
  const out = runReconcileFixDispatch({ root: '/repo', repo: 'we', checkStaleness: () => ({ fresh: true, behind: 0 }),
    reconcile: () => ({ dispatch: [{ kind: 'fix', prNumber: 42, headRefName: 'lane/42-x', attempts: 1, isConflict, ...(isConflict ? { reason: 'merge-status:conflicting' } : {}), files: ['scripts/x.mjs'] }], refusals: [], notes: [] }),
    findItemFn: () => ({ num: '42', scope: ['we:scripts/x.mjs'], specPath: 'backlog/42-x.md' }),
    loadItems: () => [], pickFreeLanes: () => [2], listBuildClaims: () => [], listFixClaims: () => [],
    dispatchThrottle: { tryAdmit: () => ({ admit: true }) }, borrowGate: { consider: vi.fn(), clear: vi.fn() },
    tryResume: resume, tryResumeRound: resume, dispatch,
    fixExecutorRoute: () => ({ executor: null, reason: 'critical escalation requires Claude' }),
  });
  expect(out.refusals).toContainEqual(expect.objectContaining({ pr: 42, kind: 'executor-held', why: 'critical escalation requires Claude' }));
  expect(resume).not.toHaveBeenCalled();
  expect(dispatch).not.toHaveBeenCalled();
});


describe('a requiresReview decision is marked before every launch path and refused on post failure', () => {
  const modPromise = import('../../lib/fix-slot-borrow.mjs').catch(() => ({}));
  let root, post, launch, release, options, planned;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'requires-review-routing-'));
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-27T12:00:00Z'));
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(reviewMarkSettings, 'readSettings').mockReturnValue({});
    vi.spyOn(reviewMarkSettings, 'readDeclaredSettings').mockReturnValue({ settings: {}, sources: {} });
    vi.spyOn(reviewMarkChain, 'resolveFixCriticalGlobs').mockReturnValue(['scripts/critical/**']);
    vi.spyOn(reviewMarkSafety, 'resolveFixSafety').mockReturnValue({ value: { resetOnRepeatedFinding: false } });
    post = vi.fn(); launch = vi.fn(() => 'pid:123'); release = vi.fn();
    planned = { pr: 42, itemNum: '42', lane: 7, laneRef: 'lane/42-fixture', scope: ['we:scripts/ordinary.mjs'] };
    options = { root, repo: 'we', home: root, checkoutExists: () => true, readPackageJson: () => '{}',
      claimRoot: join(root, 'claims'), claimOwner: 'fixture', readFixClaim: () => null,
      acquireClaim: () => ({ ok: true }), releaseClaim: release, stampRunner: vi.fn(),
      readBrief: () => 'Fix {{PR_NUM}} {{LANE_REF}} {{LANE}} {{SCOPE}} {{SESSION_SLUG}}',
      readPushHold: () => null, readHistoryInputs: () => null, fixSettings: {}, loadLadder: () => ({ rungs: [] }),
      postNotice: vi.fn(), wrapFix: false, launchWrapped: vi.fn(), spawnBorrowed: launch, spawnAgent: vi.fn(),
      mintSessionId: () => 'fixture-session', writeBorrowedPrompt: () => {
        const path = join(root, 'prompt.md'); writeFileSync(path, 'fixture prompt'); return path;
      },
    };
  });
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); rmSync(root, { recursive: true, force: true }); });
  const decision = requiresReview => ({ executor: 'codex', mode: 'direct', rung: 'codex', requiresReview });
  const stamp = async () => {
    const mod = await modPromise;
    expect(typeof mod.stampAndMarkFixExecutor).toBe('function');
    return o => mod.stampAndMarkFixExecutor(o, { post });
  };
  const before = (first, second) => expect(first.mock.invocationCallOrder[0]).toBeLessThan(second.mock.invocationCallOrder[0]);

  it.each([true, false])('stamp posts exactly when requiresReview=%s', async flag => {
    const stampExecutor = await stamp();
    stampExecutor({ repo: 'we', pr: 42, kind: 'ci-heal', owner: 'fixture', lockRoot: options.claimRoot, decision: decision(flag) });
    expect(post).toHaveBeenCalledTimes(flag ? 1 : 0);
    if (flag) expect(post).toHaveBeenCalledWith({ repo: 'we', pr: 42, kind: 'ci-heal', rung: 'codex' });
  });
  it('stamp rethrows post errors', async () => {
    const stampExecutor = await stamp(); post.mockImplementation(() => { throw Error('post denied'); });
    expect(() => stampExecutor({ repo: 'we', pr: 42, lockRoot: options.claimRoot, decision: decision(true) })).toThrow('post denied');
  });
  it('cold start marks before spawnBorrowed', async () => {
    dispatchFix(planned, { ...options, executorDecision: decision(true), stampExecutor: await stamp() });
    expect(launch).toHaveBeenCalledTimes(1); before(post, launch);
  });
  it.each(['direct', 'wrapped'])('post failure releases the claim and prevents a %s launch', async mode => {
    const stampExecutor = await stamp(); post.mockImplementation(() => { throw Error('post denied'); });
    expect(() => dispatchFix(planned, { ...options, stampExecutor, executorDecision: { ...decision(true), mode } })).toThrow('post denied');
    expect(launch).not.toHaveBeenCalled(); expect(options.launchWrapped).not.toHaveBeenCalled();
    expect(options.spawnAgent).not.toHaveBeenCalled(); expect(release).toHaveBeenCalledTimes(1);
  });
  it.each(['codex', 'claude'])('ci-heal %s sink refuses a failed post', async executor => {
    const mod = await modPromise; const stampExecutor = await stamp();
    post.mockImplementation(() => { throw Error('post denied'); });
    const sink = vi.fn();
    const run = mod.createRoutedCiHealDispatch({ route: () => ({ ...decision(true), executor }),
      stampExecutor, dispatch: (_p, { sinks }) => sinks.launch({ claimOwner: 'fixture', claimRoot: options.claimRoot }),
      createSinks: ({ provider }) => ({ launch: provider ?? sink }), launchCodex: launch,
      writePrompt: () => join(root, 'ci.md'), removePrompt: vi.fn(), profileFor: () => ({ slug: 'o/r', lanePoolRepo: root }),
    });
    await expect(run(planned, { repo: 'we', root })).rejects.toThrow('post denied');
    expect(launch).not.toHaveBeenCalled(); expect(sink).not.toHaveBeenCalled();
  });

  const reconcile = async (conflict, extra = {}) => {
    const mod = await import('../reconcile-fix-dispatch.mjs').catch(() => ({}));
    expect(typeof mod.runReconcileFixDispatch).toBe('function');
    const resume = vi.fn(() => ({ resumed: true, result: { pr: 42 } }));
    const cold = vi.fn();
    const out = mod.runReconcileFixDispatch({ root, repo: 'we', dryRun: false, now: Date.now(), clock: () => Date.now(),
      stepNow: () => Date.now(), stepLog: vi.fn(), checkStaleness: () => ({ fresh: true, behind: 0 }),
      reconcile: () => ({ dispatch: [{ kind: 'fix', prNumber: 42, headRefName: planned.laneRef, attempts: 1,
        files: ['scripts/ordinary.mjs'], ...(conflict ? { labels: ['merge-status:conflicting'] } : {}) }], refusals: [], notes: [] }),
      findItemFn: () => ({ num: '42', scope: planned.scope, specPath: 'backlog/42-fixture.md' }), loadItems: () => [],
      resolveProfile: () => ({ capabilities: { fix: true, ciHeal: true }, canonicalPrefix: 'we' }),
      unsupportedPath: join(root, 'unsupported.json'), readPrView: vi.fn(), resolveFallbackScope: () => planned.scope,
      fetchItemlessDiffPaths: () => ['scripts/ordinary.mjs'], resolveCardScopeAtRef: () => planned.scope,
      pickFreeLanes: () => [7], listBuildClaims: () => [], listFixClaims: () => [], priorityShadow: null,
      netScope: null, prStack: null, landingBlockedState: null, notesDryRun: true,
      readPushHold: () => null, readMainRedPriorityRecord: () => null, readLaneTips: () => new Map(),
      fixSettings: {}, loadLadder: () => ({ rungs: [] }),
      fixExecutorRoute: () => ({ executor: 'claude', mode: 'direct', rung: 'claude', requiresReview: true }),
      tryResume: resume, tryResumeRound: resume, dispatch: cold, postMark: post, ...extra,
    });
    return { out, resume, cold };
  };
  it.each([true, false])('marks before successful resume (conflict=%s)', async conflict => {
    const { out, resume, cold } = await reconcile(conflict);
    expect(out.dispatched).toHaveLength(1); expect(post).toHaveBeenCalledTimes(1); before(post, resume);
    expect(cold).not.toHaveBeenCalled();
  });
  it.each([true, false])('post failure refuses resume and cold start (conflict=%s)', async conflict => {
    post.mockImplementation(() => { throw Error('post denied'); });
    const { out, resume, cold } = await reconcile(conflict);
    expect(out.refusals).toContainEqual(expect.objectContaining({ kind: 'dispatch-failed', why: expect.stringContaining('requires-review mark not posted: post denied') }));
    expect(resume).not.toHaveBeenCalled(); expect(cold).not.toHaveBeenCalled(); expect(out.dispatched).toEqual([]);
  });
  it('a declined resume marks again before the cold launch, with at most two marks', async () => {
    const stampExecutor = await stamp();
    const resume = vi.fn(() => ({ resumed: false }));
    const { out } = await reconcile(true, { tryResume: resume,
      fixExecutorRoute: () => ({ ...decision(true), mode: 'wrapped' }),
      dispatch: (p, o) => dispatchFix(p, { ...options, ...o, executorDecision: decision(true), stampExecutor }),
    });
    expect(out.dispatched).toHaveLength(1); expect(post).toHaveBeenCalledTimes(2);
    before(post, resume); expect(post.mock.invocationCallOrder[1]).toBeLessThan(launch.mock.invocationCallOrder[0]);
  });
  it('control: no router keeps the existing resume without a mark', async () => {
    const { out, resume } = await reconcile(true, { fixExecutorRoute: null });
    expect(out.dispatched).toHaveLength(1); expect(resume).toHaveBeenCalledOnce(); expect(post).not.toHaveBeenCalled();
  });

  describe('borrowed first-round repairs carry the review floor', () => {
    it.each(['patch', 'reset'].flatMap(action => [
      { action, source: 'borrowed', otherFlag: undefined },
      { action, source: 'borrowed', otherFlag: false },
      { action, source: 'executorDecision', otherFlag: undefined },
      { action, source: 'executorDecision', otherFlag: false },
    ]))('preserves $source requiresReview on ordinary scope ($action, other=$otherFlag)', async ({ action, source, otherFlag }) => {
      reviewMarkSafety.resolveFixSafety.mockReturnValue({ value: { resetOnRepeatedFinding: true } });
      vi.spyOn(reviewMarkSafety, 'repeatedFindingPlan').mockReturnValue({ action });
      const stampExecutor = vi.fn(await stamp());
      const incoming = otherFlag === undefined ? {} : { requiresReview: otherFlag };
      dispatchFix({ ...planned, round: 1 }, { ...options, stampExecutor,
        executorDecision: { executor: 'codex', mode: 'direct', rung: 'codex', ...incoming,
          ...(source === 'executorDecision' ? { requiresReview: true } : {}) },
        borrowed: { executor: 'codex', reason: 'borrowed-build-slot', ...incoming,
          ...(source === 'borrowed' ? { requiresReview: true } : {}) },
      });
      expect(stampExecutor.mock.calls[0][0].decision).toMatchObject({
        executor: 'codex', source: action === 'patch' ? 'borrow' : 'repeated-finding', requiresReview: true,
      });
      expect(post).toHaveBeenCalledOnce();
      expect(launch).toHaveBeenCalledOnce();
      before(post, launch);
    });
    it.each([
      ['critical scope', ['we:scripts/lib/secret-scrub.mjs'], null, true],
      ['incoming flag', ['we:scripts/ordinary.mjs'], decision(true), true],
      ['unreadable critical policy', ['we:scripts/ordinary.mjs'], null, true],
      ['ordinary control', ['we:scripts/ordinary.mjs'], null, false],
    ])('%s stamps the floor and marks before the Codex launch when required', async (name, scope, incoming, flag) => {
      reviewMarkChain.resolveFixCriticalGlobs.mockReturnValue(['scripts/lib/secret-scrub.mjs']);
      if (name === 'unreadable critical policy') reviewMarkChain.resolveFixCriticalGlobs.mockImplementation(() => { throw Error('unreadable policy'); });
      const stampExecutor = vi.fn(await stamp());
      const route = vi.fn(() => { throw Error('borrowed repairs must retain their executor'); });
      dispatchFix({ ...planned, round: 1, scope }, { ...options, stampExecutor, executorDecision: incoming,
        borrowed: { executor: 'codex', reason: 'borrowed-build-slot' }, fixExecutorRoute: route });
      expect(stampExecutor).toHaveBeenCalledOnce();
      expect(stampExecutor.mock.calls[0][0].decision).toMatchObject({ executor: 'codex', source: 'borrow', requiresReview: flag });
      expect(route).not.toHaveBeenCalled();
      expect(launch).toHaveBeenCalledOnce();
      expect(post).toHaveBeenCalledTimes(flag ? 1 : 0);
      if (flag) {
        expect(post).toHaveBeenCalledWith({ repo: 'we', pr: 42, kind: 'fix', rung: 'codex' });
        before(post, launch);
      }
    });
    it('a failed critical mark releases the claim and refuses every launch', async () => {
      reviewMarkChain.resolveFixCriticalGlobs.mockReturnValue(['scripts/lib/secret-scrub.mjs']);
      const stampExecutor = await stamp();
      post.mockImplementation(() => { throw Error('post denied'); });
      expect(() => dispatchFix({ ...planned, round: 1, scope: ['we:scripts/lib/secret-scrub.mjs'] }, {
        ...options, stampExecutor, borrowed: { executor: 'codex', reason: 'borrowed-build-slot' },
      })).toThrow('post denied');
      expect(post).toHaveBeenCalledOnce();
      expect(launch).not.toHaveBeenCalled();
      expect(options.launchWrapped).not.toHaveBeenCalled();
      expect(options.spawnAgent).not.toHaveBeenCalled();
      expect(release).toHaveBeenCalledOnce();
    });
  });

  it.each([
    ['critical scope', ['we:scripts/critical/guard.mjs'], null, true, false],
    ['incoming flag', ['we:scripts/ordinary.mjs'], decision(true), true, false],
    ['critical post failure', ['we:scripts/critical/guard.mjs'], null, true, true],
    ['ordinary control', ['we:scripts/ordinary.mjs'], null, false, false],
    ['unreadable critical classification', ['we:scripts/ordinary.mjs'], null, true, false],
  ])('repeated finding retains requiresReview: %s', async (name, scope, incoming, flag, fails) => {
    const stampExecutor = await stamp();
    vi.spyOn(reviewMarkSafety, 'resolveFixSafety').mockReturnValue({ value: { resetOnRepeatedFinding: true } });
    vi.spyOn(reviewMarkSafety, 'repeatedFindingPlan').mockReturnValue({ action: 'reset' });
    if (name === 'unreadable critical classification') reviewMarkChain.resolveFixCriticalGlobs.mockImplementation(() => { throw Error('unreadable policy'); });
    if (fails) post.mockImplementation(() => { throw Error('post denied'); });
    const stamped = vi.fn(stampExecutor);
    const run = () => dispatchFix({ ...planned, scope }, { ...options, executorDecision: incoming, stampExecutor: stamped });
    if (fails) expect(run).toThrow('post denied'); else run();
    expect(stamped.mock.calls[0][0].decision.requiresReview).toBe(flag);
    expect(post).toHaveBeenCalledTimes(flag ? 1 : 0);
    if (fails) { expect(launch).not.toHaveBeenCalled(); expect(release).toHaveBeenCalledOnce(); }
    else { expect(launch).toHaveBeenCalledOnce(); if (flag) before(post, launch); }
  });
});
