// @vitest-environment node
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import daemonSource from '../../../skills-src/conveyor/reconcile-fix-dispatch-daemon.mjs?raw';
const fixture = await vi.hoisted(async () => {
  const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
  return { root: fs.mkdtempSync(path.join(os.tmpdir(), 'owed-daemon-')), now: Date.parse('2026-12-12T22:00:00Z'),
    head: 'a'.repeat(40), lines: [], calls: [], effects: [], rows: [] };
});
vi.mock('node:os', async original => ({ ...await original(), homedir: () => fixture.root, hostname: () => 'fixture-host' }));
vi.mock('node:fs', async original => {
  const actual = await original(); const sandbox = { ...actual };
  const contract = (await import('../../lib/review-policy.contract.json?raw')).default;
  const routing = (await import('../../lib/dispatch-routing-policy.json?raw')).default;
  const capacity = (await import('../../settings/provider-capacity.json?raw')).default;
  const batch = (await import('../../lib/card-batch-policy.json?raw')).default;
  const swept = (await import('../../lib/swept-repos.json?raw')).default;
  const worker = (await import('../../../schemas/worker-result.v1.json?raw')).default;
  for (const name of ['readFileSync', 'statSync', 'readdirSync', 'existsSync']) sandbox[name] = (file, ...args) => {
    if (name === 'readFileSync' && String(file).endsWith('/review-policy.contract.json')) return contract;
    if (name === 'readFileSync' && String(file).endsWith('/dispatch-routing-policy.json')) return routing;
    if (name === 'readFileSync' && String(file).endsWith('/provider-capacity.json')) return capacity;
    if (name === 'readFileSync' && String(file).endsWith('/card-batch-policy.json')) return batch;
    if (name === 'readFileSync' && String(file).endsWith('/swept-repos.json')) return swept;
    if (name === 'readFileSync' && String(file).endsWith('/worker-result.v1.json')) return worker;
    if (name === 'existsSync' && !String(file).startsWith(fixture.root + '/')) return false;
    // Unexercised dependency digests receive synthetic bytes, never host source.
    if (name === 'readFileSync' && String(file).endsWith('.mjs') && !String(file).startsWith(fixture.root + '/')) return 'fixture dependency source';
    if (!String(file).startsWith(fixture.root + '/')) throw Object.assign(new Error('outside fixture'), { code: 'EACCES' });
    return actual[name](file, ...args);
  };
  return { ...sandbox, default: sandbox };
});
vi.mock('node:child_process', async original => ({ ...await original(), ...Object.fromEntries(
  ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork'].map(name => [name,
    vi.fn(() => { throw new Error(`forbidden subprocess: ${name}`); })])) }));
vi.mock('../../lib/review-timing-settings.mjs', () => ({ resolveTimingPolicy: () => ({ review: {}, fix: {} }) }));
vi.mock('../../lib/renamed-pr-refresh.mjs', async original => ({ ...await original(), resolveRefreshSettings: () => ({}) }));
vi.mock('../owed-fix-recovery.mjs', async original => ({ ...await original(), defaultOwedFixIo: vi.fn(() => { throw new Error('entry IO on import'); }) }));
vi.mock('../../readiness/heavy-admission.mjs', async original => ({ ...await original(), resolveLiveQueueBaseline: () => ({}) }));
vi.mock('../../readiness/heavy-queue-projection.mjs', async original => ({ ...await original(), createQueueBudget: () => ({}) }));
vi.mock('../../lib/fix-executor-chain.mjs', async original => ({ ...await original(), resolveRepairExecutorChains: () => ({ fix: [], 'ci-heal': [] }) }));
vi.mock('../../lib/ai-routing.mjs', async original => ({ ...await original(), resolveAiRouting: () => ({ value: {}, sources: {} }) }));
vi.mock('../../lib/fix-slot-borrow.mjs', async original => ({ ...await original(),
  resolveFixExecutorSetting: () => ({ value: 'claude', source: 'fixture' }), createFixBorrowGate: () => ({}), createRoutedCiHealDispatch: () => () => {} }));
vi.mock('../../operations/ci-heal-pr-dispatch.mjs', async original => ({ ...await original(),
  runReconcileCiHealDispatch: async options => { const plan = options.reconcile({ repo: options.repo });
    fixture.effects.push(['ci-heal', options.repo, plan]); return { dispatched: [], refusals: [] }; } }));
vi.mock('../reconcile-pass.mjs', async original => {
  const actual = await original(); const same = value => value; const setting = value => () => ({ value, source: 'fixture' });
  return { ...actual, defaultReadPrs: () => fixture.rows,
    runReconcilePass: input => {
      const options = { repo: input.repo, now: fixture.now, env: {}, readOnly: false, trace: null,
        stepNow: () => fixture.now, stepLog: line => fixture.lines.push(line),
        readPrs: () => fixture.rows, readAgents: () => [], enrich: same,
        readRequiredChecks: () => ({ checks: ['test'], source: 'fixture' }), readChecks: () => { throw new Error('unexpected checks'); },
        resolveMainSha: () => null, readPriority: () => null, loadLadder: () => ({ humanAt: 3 }), loadFixSettings: () => ({}),
        loadOwedCiRerunSettings: setting({ rerun: false, maxRerunsPerHead: 0 }), loadStaleCiRerunSetting: setting(false),
        loadStandDownHoldsAcrossHeads: setting(true), loadTakeoverBudget: setting(0), loadOperatorRulingRounds: setting(0),
        loadRoundExtensionAnchorSetting: setting('head'), loadReviewSettings: () => ({}), loadPrOwnership: () => ({}),
        loadMechanicalRoundsSetting: setting(true), enrichMainRed: prs => ({ prs, mainRedWindows: [], mainLatestCheckRuns: [] }) };
      for (const name of ['excuseMergeGateHolds', 'annotateMergeGateAdmission', 'enrichAlreadyLanded', 'enrichBaseRef',
        'enrichConflictDisposition', 'enrichSystemFix', 'enrichEscalationBase', 'enrichFixClaims', 'enrichTimeouts',
        'enrichReferralHolds', 'enrichReferralAutoResolve', 'enrichLedgerHolds', 'enrichRulings', 'enrichScopeBloat',
        'enrichCodeQL', 'enrichStandingRulingGrants', 'enrichStandDownAutoProceed', 'enrichMechanicalRound', 'enrichOwedMainRule']) options[name] = same;
      fixture.calls.push({ repo: input.repo, io: input.owedFixIo });
      // Exercise the real pass, with all of its readers replaced by fixture ports.
      return actual.runReconcilePass({ ...input, ...options, readPrs: input.readPrs ?? options.readPrs });
    } };
});
import { defaultOwedFixIo } from '../owed-fix-recovery.mjs';
import { createReconcilePlanCache, setOwedFixIo, runTickAllRepos, resolveFixPassBudgets } from '../../../skills-src/conveyor/reconcile-fix-dispatch-daemon.mjs';
const row = number => ({ number, title: 'fixture', headRefOid: fixture.head, headRefName: 'lane/fixture', baseRefName: 'main',
  labels: [], comments: [], files: [], body: '', isDraft: false, mergeStateStatus: 'CLEAN',
  rowsComplete: true, rowsHead: fixture.head, statusCheckRollup: [{ name: 'test', status: 'COMPLETED', conclusion: 'SUCCESS', headSha: fixture.head }] });
const ioFor = () => ({ clock: () => fixture.now, readSnapshot: vi.fn(() => ({ stale: false, covered: 2, total: 2,
  generatedAt: new Date(fixture.now).toISOString(), prs: Object.fromEntries(['we', 'fui'].map(short => [[short, 7336].join('#'),
    { head: fixture.head, cls: 'unhandled', stage: 'fix', stageSince: new Date(fixture.now - 1800000).toISOString() }])) })),
  liveFixer: vi.fn(() => 'none') });
beforeEach(() => {
  fixture.calls.length = 0; fixture.effects.length = 0; fixture.lines.length = 0; fixture.rows = [row(7336)];
  vi.spyOn(process, 'cwd').mockReturnValue(fixture.root); vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('forbidden network'); }));
});
afterEach(() => { setOwedFixIo(undefined); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
afterAll(() => fs.rmSync(fixture.root, { recursive: true, force: true }));
const shadowLines = () => fixture.lines.filter(line => line.startsWith('owed-fix-shadow:'));
const cache = () => createReconcilePlanCache({ now: () => fixture.now, readFingerprints: () => new Map(), readClaims: () => new Set(), log: () => {} });
it('T19 importing the daemon never constructs default host IO', () => expect(defaultOwedFixIo).not.toHaveBeenCalled());
it('T19 plan-cache default route (876) forwards IO once and preserves the real plan', () => {
  const input = { repo: 'we' }; const baseline = cache().reconcile(input); const io = ioFor();
  setOwedFixIo(io); const observed = cache().reconcile(input);
  expect(observed).toEqual(baseline); expect(io.readSnapshot).toHaveBeenCalledTimes(1);
  expect(shadowLines()).toEqual([expect.stringContaining('we#7336')]);
});
function tickOptions(extra = {}) {
  const tick = () => ({ dispatched: [], refusals: [], actions: [], notes: [], prsByNumber: new Map() });
  return { repos: ['we', 'frontierui'], now: () => fixture.now, readPrs: () => fixture.rows,
    fixSettings: {}, allowStandDownAutoProceed: false, authGateOverride: () => ({ paused: false }),
    passBudgets: resolveFixPassBudgets({ env: {}, file: {} }), budgetRotation: {}, prCursors: {}, orphanSettled: new Map(),
    readPlanFingerprint: () => new Map(), readPlanClaimSet: () => new Set(),
    orphanGuardTick: null, listBouncedPrs: null, awaitVerifyTick: tick, stuckFixerTick: tick, supersedeTick: tick,
    fixTick: tick, ciHealTick: tick, hungCiTick: tick, mainRedRebaseTick: tick, missingRunTick: tick,
    promoteDraftTick: tick, rulingStandDownTick: tick, notesTick: tick, notesDryRun: true, ...extra };
}
it.each(['cache', 'shared', 'ci-heal'])('T19 multi-repo %s tick forwards once per invocation and leaves planner effects equal', async route => {
  const run = async owedFixIo => {
    setOwedFixIo(owedFixIo); fixture.calls.length = 0; fixture.effects.length = 0; fixture.lines.length = 0;
    const drive = options => {
      const plan = options.reconcile({ repo: options.repo }); fixture.effects.push(['promote', options.repo, plan]);
      return { dispatched: [], refusals: [] };
    };
    const options = route === 'cache' ? tickOptions({ reuseReconcilePlan: true, promoteDraftTick: drive })
      : route === 'shared' ? tickOptions({ reuseReconcilePlan: false, promoteDraftTick: drive })
        : tickOptions({ reuseReconcilePlan: false, ciHealTick: undefined });
    const result = await runTickAllRepos(options);
    return { result, effects: structuredClone(fixture.effects), calls: [...fixture.calls], lines: shadowLines() };
  };
  const baseline = await run(undefined); const io = ioFor(); const observed = await run(io);
  expect(observed.result).toEqual(baseline.result); expect(observed.effects).toEqual(baseline.effects);
  expect(baseline.calls.length).toBeGreaterThan(0); expect(baseline.calls.every(call => call.io === undefined)).toBe(true);
  expect(observed.calls.every(call => call.io === io)).toBe(true);
  expect(io.readSnapshot).toHaveBeenCalledTimes(observed.calls.length);
  expect(io.liveFixer).toHaveBeenCalledTimes(observed.calls.length);
  expect(observed.lines).toHaveLength(observed.calls.length);
  observed.lines.forEach((line, index) => {
    const expected = observed.calls[index].repo === 'we' ? 'we' : 'frontierui';
    expect(line).toContain(`${expected}#7336`); expect(line).toContain('detected=1');
  });
});
it('T19 imported source proves every direct call wired and default IO only under existing IS_CLI', () => {
  // The raw import connects this contract to the daemon in Vitest's related-test graph.
  const text = daemonSource; const calls = [...text.matchAll(/runReconcilePass\(([^\n]*)/g)];
  expect(calls).toHaveLength(4); for (const call of calls) expect(call[1]).toContain('owedFixIo');
  expect(text.match(/setOwedFixIo\(defaultOwedFixIo\(\)\)/g)).toHaveLength(1);
  expect(text.slice(text.indexOf('if (IS_CLI) {'))).toContain('setOwedFixIo(defaultOwedFixIo());');
});
