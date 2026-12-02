import { afterEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUILT_IN_VERIFY_SETTINGS, defaultVerifySettingsPath, validateVerifySettings,
  loadVerifySettingsFile, resolveVerifySettings } from '../verify-settings.mjs';
import { resetCascadeLogForTest } from '../policy-cascade.mjs';
import * as budgetSettings from '../verify-settings.mjs';
import { verifyRelatedMode, verifyTestTimeoutFactor, verifyStandardsPolicy, verifyPhaseAdmissionEnabled,
  verifyFastTargets, resolveDefaultGate, phaseAdmissionKind, buildVerifyPhases, formatVerifyPhases,
  alwaysRunPlan, verifySetting, verifySettingSource } from '../verify-lane-gate.mjs';

const allSources = source => Object.fromEntries(Object.keys(BUILT_IN_VERIFY_SETTINGS).map(key => [key, source]));

describe('PHASE-BUDGET-1', () => {
  const resolveBudget = (countResult, env = {}, extra = {}) => budgetSettings.resolvePhaseBudget({
    ...resolveVerifySettings({ fileConfig: { phaseTimeoutMs: 1800000 }, env }),
    fullFallback: true, countResult, cpus: 30, admissionCap: 2, env, ...extra,
  });
  it.each([
    [1, 1800000, 'flat-floor', 3000, null], [600, 1800000, 'flat-floor', 1800000, null],
    [601, 1803000, 'sized', 1803000, null], [2400, 7200000, 'sized', 7200000, null],
    [2401, 7200000, 'sized-capped', 7203000, 8], [2750, 7200000, 'sized-capped', 8250000, 8],
    [9000, 7200000, 'sized-capped', 27000000, 15],
  ])('full-fallback count sizing: %i', (count, ms, source, needMs, workers) => {
    expect(resolveBudget({ ok: true, count })).toEqual({ ms, source, reason: null,
      testCount: count, needMs, floorMs: 1800000, capMs: 7200000, workers });
  });
  it.each([
    [30, 2, 2, {}, 8], [4, 2, 2, {}, null], [1, 2, 2, {}, null],
    [30, 2, 4, { CI: 'true' }, 8], [30, 2, 1, {}, null], [1024, 1, 100, {}, 256],
  ])('worker plan boundaries: %i CPUs / %i slots / %i caps', (cpus, admissionCap, multiplier, env, expected) => {
    expect(budgetSettings.planWorkers({ needMs: multiplier * 7200000, capMs: 7200000, cpus, admissionCap, env })).toBe(expected);
  });
  it.each(['count-unreadable', 'count-invalid'])('only an unreadable or invalid count falls back: %s', reason => {
    expect(resolveBudget({ ok: false, reason })).toEqual({ ms: 1800000, source: 'flat', reason,
      testCount: null, needMs: null, floorMs: 1800000, capMs: 7200000, workers: null });
  });
  it('sizing-off and non-full shapes keep the floor', () => {
    expect(resolveBudget({ ok: true, count: 2750 }, { WE_VERIFY_PHASE_BUDGET_PER_TEST_MS: '0' }))
      .toMatchObject({ ms: 1800000, source: 'flat', reason: 'sizing-off', workers: null });
    expect(resolveBudget({ ok: true, count: 2750 }, {}, { fullFallback: false }))
      .toMatchObject({ ms: 1800000, source: 'flat', reason: 'not-full-fallback', workers: null });
  });
  it('the cap bounds every layer and explicit env wins over sizing', () => {
    for (const [env, fileConfig, ms, source] of [
      [{}, { phaseTimeoutMs: 21600000 }, 7200000, 'file-capped'],
      [{ WE_VERIFY_PHASE_TIMEOUT_MS: '10800000' }, null, 7200000, 'env-capped'],
      [{ WE_VERIFY_PHASE_BUDGET_CAP_MS: '1000000' }, { phaseTimeoutMs: 1800000 }, 1000000, 'file-capped'],
      [{ WE_VERIFY_PHASE_TIMEOUT_MS: '5400000' }, null, 5400000, 'env'],
    ]) {
      const settings = resolveVerifySettings({ fileConfig, env });
      expect(budgetSettings.phaseBudgetFloor(settings)).toEqual({ ms, source });
      if (source.startsWith('env')) expect(resolveBudget({ ok: true, count: 2750 }, env))
        .toMatchObject({ ms, source, workers: null });
    }
  });
  it('new settings validate and resolve', () => {
    expect(BUILT_IN_VERIFY_SETTINGS).toMatchObject({ phaseBudgetPerTestMs: 3000, phaseBudgetCapMs: 7200000 });
    expect(resolveVerifySettings({ env: { WE_VERIFY_PHASE_BUDGET_PER_TEST_MS: '2000', WE_VERIFY_PHASE_BUDGET_CAP_MS: '3600000' } }))
      .toMatchObject({ values: { phaseBudgetPerTestMs: 2000, phaseBudgetCapMs: 3600000 },
        sources: { phaseBudgetPerTestMs: 'env', phaseBudgetCapMs: 'env' } });
    for (const [key, name, bad] of [
      ['phaseBudgetPerTestMs', 'WE_VERIFY_PHASE_BUDGET_PER_TEST_MS', '60001'],
      ['phaseBudgetCapMs', 'WE_VERIFY_PHASE_BUDGET_CAP_MS', '999'],
      ['phaseBudgetCapMs', 'WE_VERIFY_PHASE_BUDGET_CAP_MS', '21600001'],
      ['phaseBudgetPerTestMs', 'WE_VERIFY_PHASE_BUDGET_PER_TEST_MS', '1.5'],
    ]) expect(resolveVerifySettings({ env: { [name]: bad } }).sources[key]).toBe('default');
  });
  it('the default budget cap equals the admission ceiling', async () => {
    const { DEFAULT_ADMISSION_CEILING_MS } = await import('../../readiness/heavy-admission.mjs');
    expect(BUILT_IN_VERIFY_SETTINGS.phaseBudgetCapMs).toBe(DEFAULT_ADMISSION_CEILING_MS);
  });
  it('every budget round-trips and the two ceilings cannot diverge', () => {
    for (const countResult of [{ ok: false, reason: 'count-unreadable' }, { ok: false, reason: 'count-invalid' },
      ...[1, 600, 601, 2400, 2401, 2750, 9000].map(count => ({ ok: true, count }))]) {
      for (const base of [null, '1000', '5400000', '21600000']) for (const cap of [null, '3600000']) {
        const env = { ...(base ? { WE_VERIFY_PHASE_TIMEOUT_MS: base } : {}), ...(cap ? { WE_VERIFY_PHASE_BUDGET_CAP_MS: cap } : {}) };
        const b = resolveBudget(countResult, env);
        expect(budgetSettings.parseBudgetLine(budgetSettings.formatBudgetLine(b, ' [nonce=fixture]'), ' [nonce=fixture]')).toEqual(b);
        for (const dispatchBase of [1500, 1800000, 7200000]) {
          expect(budgetSettings.gateCeilingFor(b, dispatchBase)).toBe(
            ['sized', 'sized-capped', 'env', 'env-capped'].includes(b.source) ? Math.max(dispatchBase, b.ms + b.floorMs) : dispatchBase);
        }
      }
    }
    const high = resolveBudget({ ok: true, count: 100000 }, { WE_VERIFY_PHASE_BUDGET_CAP_MS: '1000000' }, { cpus: 1024, admissionCap: 1 });
    expect(budgetSettings.parseBudgetLine(budgetSettings.formatBudgetLine(high, ' signed'), ' signed')).toEqual(high);
  });
  it('parseBudgetLine field validation refuses incomplete, unauthenticated and inconsistent evidence', () => {
    const b = resolveBudget({ ok: true, count: 601 });
    const line = budgetSettings.formatBudgetLine(b, ' signed');
    const invalid = [line.replace(' signed', ' wrong'), line.replace(' signed', ''), line.trimEnd(),
      line.replace('tests=601; needMs=1803000', 'needMs=1803000; tests=601'),
      ...['abc', '0', '999', '21600001', '-5', '1e9', '9007199254740993'].map(v => line.replace('1803000ms', `${v}ms`)),
      line.replace('floorMs=1800000', 'floorMs=500'), line.replace('tests=601', 'tests=0'),
      ...[0, 4, 257].map(v => line.replace('workers=-', `workers=${v}`)),
      line.replace('needMs=1803000', 'needMs=6000000001'), line.replace('source=sized', 'source=unknown'),
      line.replace('reason=-', 'reason=unknown'), line.replace('needMs=1803000', 'needMs=1803001'),
      line.replace('source=sized', 'source=sized-capped'), line.replace('source=sized', 'source=flat'),
      line.replace('floorMs=1800000', 'floorMs=8000000')];
    for (const bad of invalid) expect(budgetSettings.parseBudgetLine(bad, ' signed'), bad).toBeNull();
    const flat = resolveBudget({ ok: false, reason: 'count-unreadable' });
    expect(budgetSettings.parseBudgetLine(budgetSettings.formatBudgetLine(flat, ' signed'), ' signed'))
      .toMatchObject({ testCount: null, needMs: null, workers: null });
    expect(budgetSettings.parseBudgetLine(budgetSettings.formatBudgetLine(b, ''), '')).toBeNull();
  });
});
const custom = { sharedGreenReuse: false, shardMinTests: 24, shardSize: 12, shardParallel: 3, relatedMode: 'import-only', testTimeoutFactor: 4, standards: 'ci-only', phaseAdmission: false, fastTargets: 2,
  matchRequestVariants: false, supersede: 'never', restartInFlight: 'kill', runAllPhases: false, isolatedRetry: 'off', retryFailed: 0, relatedMaxTests: 12, relatedDepth: 3, alwaysRunTests: ['a/b.test.mjs'], skipLocalForCardOnly: false,
  revertRed: 'enforce', revertRedSince: '2026-01-01', revertRedMaxFiles: 10, selection: 'pr', phaseTimeoutMs: 600_000, slotHeartbeatMs: 120_000, phaseBudgetPerTestMs: 2000, phaseBudgetCapMs: 3600000 };
const roots = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
function file(contents) {
  const root = mkdtempSync(join(tmpdir(), 'verify-settings-'));
  roots.push(root);
  const path = join(root, 'settings.json');
  if (contents !== undefined) writeFileSync(path, contents);
  return path;
}

describe('verify settings', () => {
  it('resolves the running module settings path and applies the shipped file with an empty env', () => {
    const shippedAlwaysRun = JSON.parse(readFileSync(defaultVerifySettingsPath(), 'utf8')).alwaysRunTests;
    // #99 — the declared always-run guard set is non-empty and every file in it exists in this checkout.
    expect(shippedAlwaysRun.length).toBeGreaterThan(0);
    for (const f of shippedAlwaysRun) expect(existsSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../..', f)), f).toBe(true);
    expect(defaultVerifySettingsPath()).toBe(resolve(dirname(fileURLToPath(import.meta.url)), '../../verify-settings.json'));
    expect(resolveVerifySettings({ fileConfig: loadVerifySettingsFile(defaultVerifySettingsPath()), env: {} }))
      .toEqual({ values: { ...BUILT_IN_VERIFY_SETTINGS, relatedMode: 'import-only', standards: 'auto', relatedMaxTests: 40, relatedDepth: 2, alwaysRunTests: shippedAlwaysRun, skipLocalForCardOnly: true, revertRed: 'warn', revertRedSince: '2026-10-08', revertRedMaxFiles: 40, selection: 'since-last-green' }, sources: { ...allSources('file'), shardMinTests: 'default', shardSize: 'default', shardParallel: 'default', sharedGreenReuse: 'default', phaseBudgetPerTestMs: 'default', phaseBudgetCapMs: 'default' } });
    expect(verifyRelatedMode({})).toBe('import-only');
  });

  it('card-only skipping defaults to disabled without file or environment configuration', () => {
    expect(BUILT_IN_VERIFY_SETTINGS.skipLocalForCardOnly).toBe(false);
    const resolved = resolveVerifySettings({ fileConfig: {}, env: {} });
    expect(resolved.values.skipLocalForCardOnly).toBe(false);
    expect(resolved.sources.skipLocalForCardOnly).toBe('default');
  });

  it('defaults the shipped standards policy to auto with no env, and env always still forces it', () => {
    const fileConfig = loadVerifySettingsFile(defaultVerifySettingsPath());
    expect(resolveVerifySettings({ fileConfig, env: {} }).values.standards).toBe('auto');
    expect(verifyStandardsPolicy({})).toBe('auto');
    const forced = resolveVerifySettings({ fileConfig, env: { WE_VERIFY_STANDARDS: 'always' } });
    expect(forced.values.standards).toBe('always');
    expect(forced.sources.standards).toBe('env');
    expect(verifyStandardsPolicy({ WE_VERIFY_STANDARDS: 'always' })).toBe('always');
  });

  it('lets valid environment values override every key independently', () => {
    const env = { WE_VERIFY_SHARED_GREEN_REUSE: '1', WE_VERIFY_SHARD_MIN_TESTS: '24', WE_VERIFY_SHARD_SIZE: '12', WE_VERIFY_SHARD_PARALLEL: '3', WE_VERIFY_RELATED: 'all', WE_VERIFY_TEST_TIMEOUT_FACTOR: '2.5', WE_VERIFY_STANDARDS: 'auto',
      WE_VERIFY_PHASE_ADMISSION: '1', WE_VERIFY_FAST_TARGETS: '0', WE_VERIFY_MATCH_REQUEST_VARIANTS: '1',
      WE_VERIFY_SUPERSEDE: 'any', WE_VERIFY_RESTART_IN_FLIGHT: 'adopt', WE_VERIFY_RUN_ALL_PHASES: '1',
      WE_VERIFY_ISOLATED_RETRY: 'timeouts', WE_VERIFY_RETRY_FAILED: '2', WE_VERIFY_RELATED_MAX_TESTS: '5', WE_VERIFY_RELATED_DEPTH: '1', WE_VERIFY_ALWAYS_RUN_TESTS: 'x/y.test.mjs, z.test.mjs', WE_VERIFY_SKIP_LOCAL_FOR_CARD_ONLY: '1',
      WE_VERIFY_REVERT_RED: 'warn', WE_VERIFY_REVERT_RED_SINCE: '2026-10-08', WE_VERIFY_REVERT_RED_MAX_FILES: '7', WE_VERIFY_SELECTION: 'since-last-green', WE_VERIFY_PHASE_TIMEOUT_MS: '90000', WE_VERIFY_SLOT_HEARTBEAT_MS: '60000', WE_VERIFY_PHASE_BUDGET_PER_TEST_MS: '4000', WE_VERIFY_PHASE_BUDGET_CAP_MS: '7200000' };
    const values = { sharedGreenReuse: true, shardMinTests: 24, shardSize: 12, shardParallel: 3, relatedMode: 'all', testTimeoutFactor: 2.5, standards: 'auto', phaseAdmission: true, fastTargets: 0,
      matchRequestVariants: true, supersede: 'any', restartInFlight: 'adopt', runAllPhases: true, isolatedRetry: 'timeouts', retryFailed: 2, relatedMaxTests: 5, relatedDepth: 1, alwaysRunTests: ['x/y.test.mjs', 'z.test.mjs'], skipLocalForCardOnly: true,
      revertRed: 'warn', revertRedSince: '2026-10-08', revertRedMaxFiles: 7, selection: 'since-last-green', phaseTimeoutMs: 90_000, slotHeartbeatMs: 60_000, phaseBudgetPerTestMs: 4000, phaseBudgetCapMs: 7200000 };
    expect(resolveVerifySettings({ fileConfig: custom, env })).toEqual({ values, sources: allSources('env') });
    expect(resolveVerifySettings({ fileConfig: custom, env: { WE_VERIFY_RELATED: 'all' } }))
      .toEqual({ values: { ...custom, relatedMode: 'all' }, sources: { ...allSources('file'), relatedMode: 'env' } });
    expect(verifyPhaseAdmissionEnabled({ WE_VERIFY_PHASE_ADMISSION: '0' }, BUILT_IN_VERIFY_SETTINGS)).toBe(false);
  });

  it('75b/75c: ships the tightening defaults (run every phase; isolated retry of untouched files only)', () => {
    expect(BUILT_IN_VERIFY_SETTINGS).toMatchObject({ runAllPhases: true, isolatedRetry: 'untouched' });
    const shipped = resolveVerifySettings({ fileConfig: loadVerifySettingsFile(defaultVerifySettingsPath()), env: {} }).values;
    expect(shipped).toMatchObject({ runAllPhases: true, isolatedRetry: 'untouched' });
    expect(resolveVerifySettings({ fileConfig: null, env: { WE_VERIFY_RUN_ALL_PHASES: '0', WE_VERIFY_ISOLATED_RETRY: 'off' } }).values)
      .toMatchObject({ runAllPhases: false, isolatedRetry: 'off' });
  });

  it('uses built-ins for unreadable files, malformed JSON and invalid top-level shapes', () => {
    for (const contents of [undefined, '{bad', 'null', '[]', 'false', '"settings"']) {
      const loaded = loadVerifySettingsFile(file(contents));
      expect(loaded).toEqual(BUILT_IN_VERIFY_SETTINGS);
      expect(resolveVerifySettings({ fileConfig: loaded, env: {} }))
        .toEqual({ values: BUILT_IN_VERIFY_SETTINGS, sources: allSources('default') });
    }
  });

  it('falls back per invalid file key while preserving valid file values and provenance', () => {
    const loaded = loadVerifySettingsFile(file(JSON.stringify({ ...custom, relatedMode: 'bad', fastTargets: -1 })));
    expect(loaded).toEqual({ ...custom, relatedMode: 'all', fastTargets: 5 });
    expect(resolveVerifySettings({ fileConfig: loaded, env: {} }).sources)
      .toEqual({ ...allSources('file'), relatedMode: 'default', fastTargets: 'default' });
    for (const [key, badValues] of Object.entries({
      relatedMode: ['bad', null, 1], testTimeoutFactor: [0, -1, 0.5, Infinity, NaN, '3', true],
      standards: ['bad', false], phaseAdmission: ['0', 0, null], fastTargets: [-1, 2.5, Infinity, Number.MAX_SAFE_INTEGER + 1, '5'],
      matchRequestVariants: ['1', 1, null], supersede: ['bad', true], restartInFlight: ['bad', false],
      runAllPhases: ['1', 0, null], isolatedRetry: ['all', true, null],
    })) {
      for (const bad of badValues) {
        const config = validateVerifySettings({ ...custom, [key]: bad });
        expect(config[key]).toBe(BUILT_IN_VERIFY_SETTINGS[key]);
        expect(resolveVerifySettings({ fileConfig: config }).sources[key]).toBe('default');
      }
    }
  });

  it('phaseTimeoutMs: a hard per-phase ceiling, 30 min built in, file/env tunable within 1 s..6 h, never off (a short ceiling only fails closed)', () => {
    expect(BUILT_IN_VERIFY_SETTINGS.phaseTimeoutMs).toBe(30 * 60_000);
    expect(resolveVerifySettings({ fileConfig: null, env: { WE_VERIFY_PHASE_TIMEOUT_MS: '120000' } }))
      .toMatchObject({ values: { phaseTimeoutMs: 120_000 }, sources: { phaseTimeoutMs: 'env' } });
    for (const bad of ['0', '999', '-1', 'NaN', String(6 * 60 * 60_000 + 1), '1.5e5x']) {
      expect(resolveVerifySettings({ fileConfig: custom, env: { WE_VERIFY_PHASE_TIMEOUT_MS: bad } }))
        .toMatchObject({ values: { phaseTimeoutMs: 600_000 }, sources: { phaseTimeoutMs: 'file' } });
    }
    for (const bad of [0, null, 'x', 999, 1.5]) expect(validateVerifySettings({ phaseTimeoutMs: bad }).phaseTimeoutMs).toBe(30 * 60_000);
  });

  it('slotHeartbeatMs: 5 min built in, file/env tunable within 1 s..30 min (half the 60-min slot lease)', () => {
    expect(BUILT_IN_VERIFY_SETTINGS.slotHeartbeatMs).toBe(5 * 60_000);
    expect(resolveVerifySettings({ fileConfig: null, env: { WE_VERIFY_SLOT_HEARTBEAT_MS: '1000' } }))
      .toMatchObject({ values: { slotHeartbeatMs: 1_000 }, sources: { slotHeartbeatMs: 'env' } });
    for (const bad of ['0', '999', '-1', 'NaN', String(30 * 60_000 + 1), '1.5e5x']) {
      expect(resolveVerifySettings({ fileConfig: custom, env: { WE_VERIFY_SLOT_HEARTBEAT_MS: bad } }))
        .toMatchObject({ values: { slotHeartbeatMs: 120_000 }, sources: { slotHeartbeatMs: 'file' } });
    }
    for (const bad of [0, null, 'x', 999, 1.5]) expect(validateVerifySettings({ slotHeartbeatMs: bad }).slotHeartbeatMs).toBe(5 * 60_000);
  });

  it('slotHeartbeatMs: the largest accepted interval is at most half the heavy-admission slot lease', async () => {
    const { ADMISSION_LEASE_MINUTES } = await import('../../readiness/heavy-admission.mjs');
    expect(validateVerifySettings({ slotHeartbeatMs: 30 * 60_000 }).slotHeartbeatMs).toBe(30 * 60_000);
    expect(validateVerifySettings({ slotHeartbeatMs: 30 * 60_000 + 1 }).slotHeartbeatMs).toBe(5 * 60_000);
    expect(30 * 60_000).toBeLessThanOrEqual(ADMISSION_LEASE_MINUTES * 60_000 / 2);
  });

  it('ignores invalid env values, falling back to file then built-ins', () => {
    const env = { WE_VERIFY_SHARD_MIN_TESTS: '-1', WE_VERIFY_SHARD_SIZE: '0', WE_VERIFY_SHARD_PARALLEL: '0', WE_VERIFY_RELATED: 'bad', WE_VERIFY_TEST_TIMEOUT_FACTOR: 'Infinity', WE_VERIFY_STANDARDS: '',
      WE_VERIFY_PHASE_ADMISSION: 'false', WE_VERIFY_FAST_TARGETS: '2.5', WE_VERIFY_MATCH_REQUEST_VARIANTS: 'yes',
      WE_VERIFY_SUPERSEDE: 'always', WE_VERIFY_RESTART_IN_FLIGHT: 'drain', WE_VERIFY_RUN_ALL_PHASES: 'yes',
      WE_VERIFY_ISOLATED_RETRY: 'always' };
    expect(resolveVerifySettings({ fileConfig: custom, env })).toEqual({ values: custom, sources: allSources('file') });
    expect(resolveVerifySettings({ fileConfig: null, env })).toEqual({ values: BUILT_IN_VERIFY_SETTINGS, sources: allSources('default') });
    for (const bad of ['', ' ', '-1', 'NaN']) {
      expect(resolveVerifySettings({ fileConfig: custom, env: { WE_VERIFY_FAST_TARGETS: bad, WE_VERIFY_TEST_TIMEOUT_FACTOR: bad } }).values).toEqual(custom);
    }
  });

  it('threads file settings through helpers, admission routing and gate telemetry', () => {
    expect(verifyRelatedMode({}, custom)).toBe('import-only');
    expect(verifyTestTimeoutFactor({}, custom)).toBe(4);
    expect(verifyStandardsPolicy({}, custom)).toBe('ci-only');
    expect(verifyPhaseAdmissionEnabled({}, custom)).toBe(false);
    expect(verifyFastTargets({}, custom)).toBe(2);
    const args = { phase: 'vitest', decision: { targets: ['a', 'b', 'c'] }, env: {}, fileConfig: custom };
    expect(phaseAdmissionKind(args).kind).toBe('other');
    expect(phaseAdmissionKind({ ...args, env: { WE_VERIFY_FAST_TARGETS: '3' } }).kind).toBe('files');
    const runGit = args => args[0] === 'merge-base' ? 'base' : args[0] === 'diff' && !args.includes('--diff-filter=D') ? 'scripts/example.mjs' : '';
    const { decision, command } = resolveDefaultGate({ runGit, env: {}, fileConfig: custom });
    expect(command).toContain('--testTimeout=20000');
    expect(command).not.toContain('check:standards');
    expect(decision.settingsSource).toEqual(allSources('file'));
    const phases = buildVerifyPhases({ decision });
    expect(phases.settingsSource).toEqual(decision.settingsSource);
    expect(formatVerifyPhases(phases)).toContain('settingsSource=');
    const blocked = resolveDefaultGate({ runGit: () => { throw Error('unreadable diff'); }, env: {}, fileConfig: null, saturation: () => ({ saturated: true, known: true }) });
    expect(blocked.decision.mode).toBe('blocked');
    expect(blocked.decision.settingsSource).toEqual(allSources('default'));
  });
});

// #5128 — the bounded graph is opt-in by default, enabled by the host settings file.
describe('#5128 — related selection settings', () => {
  it('defaults to off and depth two, with a shipped limit of forty', () => {
    expect(resolveVerifySettings({ fileConfig: null, env: {} }).values)
      .toMatchObject({ relatedMaxTests: 0, relatedDepth: 2 });
    expect(loadVerifySettingsFile(defaultVerifySettingsPath()))
      .toMatchObject({ relatedMaxTests: 40, relatedDepth: 2 });
  });

  it('accepts file values and environment overrides including a zero limit', () => {
    const fileConfig = { relatedMaxTests: 8, relatedDepth: 4 };
    expect(resolveVerifySettings({ fileConfig, env: {} })).toMatchObject({
      values: fileConfig, sources: { relatedMaxTests: 'file', relatedDepth: 'file' },
    });
    expect(resolveVerifySettings({ fileConfig, env: { WE_VERIFY_RELATED_MAX_TESTS: '0', WE_VERIFY_RELATED_DEPTH: '1' } }))
      .toMatchObject({ values: { relatedMaxTests: 0, relatedDepth: 1 },
        sources: { relatedMaxTests: 'env', relatedDepth: 'env' } });
  });

  it.each([
    ['relatedMaxTests', 'WE_VERIFY_RELATED_MAX_TESTS', 0, [-1, 1.5]],
    ['relatedDepth', 'WE_VERIFY_RELATED_DEPTH', 2, [-1, 0, 1.5]],
  ])('keeps fallbacks for invalid %s values', (key, envKey, fallback, invalid) => {
    for (const value of invalid) {
      expect(validateVerifySettings({ [key]: value })[key]).toBe(fallback);
      expect(resolveVerifySettings({ fileConfig: { [key]: value }, env: {} }))
        .toMatchObject({ values: { [key]: fallback }, sources: { [key]: 'default' } });
      expect(resolveVerifySettings({ fileConfig: { [key]: 9 }, env: { [envKey]: String(value) } }))
        .toMatchObject({ values: { [key]: 9 }, sources: { [key]: 'file' } });
      expect(resolveVerifySettings({ fileConfig: null, env: { [envKey]: String(value) } }))
        .toMatchObject({ values: { [key]: fallback }, sources: { [key]: 'default' } });
    }
  });
});

describe('alwaysRunTests setting (#99)', () => {
  it.each(['', ' ', '\t\r\n '])('loading a blank guard env logs tool provenance (%j)', value => {
    const path = file(JSON.stringify({ alwaysRunTests: ['guard.test.mjs'] }));
    const preferences = file('{}');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    resetCascadeLogForTest();
    try {
      const loaded = loadVerifySettingsFile(path, { env: {
        WE_PLATFORM_PREFERENCES_FILE: preferences, WE_POLICY_CASCADE_LOG: '1',
        WE_VERIFY_ALWAYS_RUN_TESTS: value,
      } });
      expect(loaded.alwaysRunTests).toEqual(['guard.test.mjs']);
      const line = log.mock.calls.map(([line]) => line).find(line => line.startsWith('policy-cascade · verify:'));
      expect(line).toContain('alwaysRunTests=["guard.test.mjs"] (tool)');
      expect(line).not.toContain('alwaysRunTests=' + JSON.stringify(value) + ' (env)');
    } finally {
      log.mockRestore();
      resetCascadeLogForTest();
    }
  });

  it('empty always-run override inherits configured guards', () => {
    const fileConfig = { alwaysRunTests: ['guard.test.mjs'] };
    const absent = resolveVerifySettings({ fileConfig, env: {} });
    const empty = resolveVerifySettings({ fileConfig, env: { WE_VERIFY_ALWAYS_RUN_TESTS: '' } });
    expect(empty.values.alwaysRunTests).toEqual(['guard.test.mjs']);
    expect(empty.sources.alwaysRunTests).toBe('file');
    expect(empty).toEqual(absent);
  });

  it.each([
    ['file', { alwaysRunTests: ['guard.test.mjs'] }, ['guard.test.mjs']],
    ['default', {}, []],
  ])('empty and whitespace overrides inherit both guards and provenance (%s)', (source, fileConfig, guards) => {
    const absent = resolveVerifySettings({ fileConfig, env: {} });
    for (const value of [undefined, '', ' ', '\t\r\n ']) {
      const env = value === undefined ? {} : { WE_VERIFY_ALWAYS_RUN_TESTS: value };
      const resolved = resolveVerifySettings({ fileConfig, env });
      expect(resolved).toEqual(absent);
      expect(resolved.values.alwaysRunTests).toEqual(guards);
      expect(resolved.sources.alwaysRunTests).toBe(source);
    }
  });

  it('empty overrides keep configured guards in the lane always-run selection', () => {
    const path = file(JSON.stringify({ alwaysRunTests: ['guard.test.mjs'] }));
    const root = dirname(path);
    writeFileSync(join(root, 'guard.test.mjs'), '');
    const preferences = join(root, 'platform-preferences.json');
    writeFileSync(preferences, '{}');
    const fileConfig = loadVerifySettingsFile(path, { env: { WE_PLATFORM_PREFERENCES_FILE: preferences } });
    for (const env of [{}, { WE_VERIFY_ALWAYS_RUN_TESTS: '' }, { WE_VERIFY_ALWAYS_RUN_TESTS: ' \t ' }]) {
      const plan = alwaysRunPlan({ declared: verifySetting('alwaysRunTests', env, fileConfig),
        fileExists: name => existsSync(join(root, name)), scanCommands: [], testTimeoutFactor: 1 });
      expect(plan.files).toEqual(['guard.test.mjs']);
      expect(plan.skipped).toEqual([]);
      expect(plan.command).toBe("npx vitest run 'guard.test.mjs'");
      expect(verifySettingSource('alwaysRunTests', env, fileConfig)).toBe('file');
    }
  });

  it('valid nonblank env paths override guards', () => {
    expect(resolveVerifySettings({ fileConfig: { alwaysRunTests: ['guard.test.mjs'] },
      env: { WE_VERIFY_ALWAYS_RUN_TESTS: ' ./a/b.test.ts, c/d.test.cjs ' } }))
      .toMatchObject({ values: { alwaysRunTests: ['./a/b.test.ts', 'c/d.test.cjs'] }, sources: { alwaysRunTests: 'env' } });
  });

  it('documented tool-file alwaysRunTests: [] disables named guards even over platform guards', () => {
    const path = file(JSON.stringify({ alwaysRunTests: [] }));
    const preferences = join(dirname(path), 'platform-preferences.json');
    writeFileSync(preferences, JSON.stringify({ verify: { alwaysRunTests: ['platform-guard.test.mjs'] } }));
    const fileConfig = loadVerifySettingsFile(path, { env: { WE_PLATFORM_PREFERENCES_FILE: preferences } });
    for (const env of [{}, { WE_VERIFY_ALWAYS_RUN_TESTS: '' }, { WE_VERIFY_ALWAYS_RUN_TESTS: ' \t ' }]) {
      expect(resolveVerifySettings({ fileConfig, env }))
        .toMatchObject({ values: { alwaysRunTests: [] }, sources: { alwaysRunTests: 'file' } });
      expect(alwaysRunPlan({ declared: verifySetting('alwaysRunTests', env, fileConfig) }))
        .toEqual({ command: null, declared: [], files: [], skipped: [] });
    }
  });

  it.each([',', ', ,', 'guard.test.mjs,', ',guard.test.mjs', 'guard.test.mjs,,other.test.mjs',
    '--bail', 'guard.test.mjs,--bail', '../guard.test.mjs', 'off', '[]',
    Array.from({ length: 51 }, (_, i) => `guard${i}.test.mjs`).join(',')])(
    'malformed or oversized overrides retain configured guards and provenance (%s)', value => {
      expect(resolveVerifySettings({ fileConfig: { alwaysRunTests: ['configured.test.mjs'] },
        env: { WE_VERIFY_ALWAYS_RUN_TESTS: value } }))
        .toMatchObject({ values: { alwaysRunTests: ['configured.test.mjs'] }, sources: { alwaysRunTests: 'file' } });
    });

  it('rejects unsafe entries per key and an empty-but-set env inherits the explicit policy', () => {
    for (const bad of ['a.test.mjs', ['/abs.test.mjs'], ['../x.test.mjs'], [1], ['a b.test.mjs'],
      // a leading dash is a vitest option, not a path; a non-test file would not be a guard at all
      ['-u'], ['--bail'], ['--passWithNoTests'], ['-u.test.mjs'], ['--config=x.test.mjs'], ['ok.test.mjs', '--bail'], ['package.json'], ['scripts/x.mjs']]) {
      expect(resolveVerifySettings({ fileConfig: { alwaysRunTests: bad }, env: {} }).values.alwaysRunTests).toEqual([]);
    }
    for (const bad of ['-u', '--bail', 'a.test.mjs,--bail', 'package.json']) {
      expect(resolveVerifySettings({ fileConfig: { alwaysRunTests: ['k.test.mjs'] }, env: { WE_VERIFY_ALWAYS_RUN_TESTS: bad } }).values.alwaysRunTests, bad).toEqual(['k.test.mjs']);
    }
    expect(resolveVerifySettings({ fileConfig: {}, env: { WE_VERIFY_ALWAYS_RUN_TESTS: './a/b.test.ts,c/d.test.cjs' } }).values.alwaysRunTests).toEqual(['./a/b.test.ts', 'c/d.test.cjs']);
    const env = { WE_VERIFY_ALWAYS_RUN_TESTS: '' };
    const inherited = resolveVerifySettings({ fileConfig: { alwaysRunTests: ['a.test.mjs'] }, env });
    expect(inherited.values.alwaysRunTests).toEqual(['a.test.mjs']);
    expect(inherited.sources.alwaysRunTests).toBe('file');
    const disabled = resolveVerifySettings({ fileConfig: { alwaysRunTests: [] }, env });
    expect(disabled.values.alwaysRunTests).toEqual([]);
    expect(disabled.sources.alwaysRunTests).toBe('file');
  });
});

// #5466 — the revert-red check mode is a declared setting; off (today's behaviour) is the built-in value.
describe('revert-red settings (#5466)', () => {
  it('is off by built-in and warn in the shipped file, with the warn window start recorded', () => {
    expect(BUILT_IN_VERIFY_SETTINGS).toMatchObject({ revertRed: 'off', revertRedSince: null, revertRedMaxFiles: 40 });
    expect(loadVerifySettingsFile(defaultVerifySettingsPath())).toMatchObject({ revertRed: 'warn', revertRedSince: '2026-10-08' });
  });

  it('an unknown or malformed value falls back to the built-in (off), never to a looser one', () => {
    for (const bad of ['on', 'Warn', true, 1, null]) {
      expect(validateVerifySettings({ revertRed: bad }).revertRed).toBe('off');
      expect(resolveVerifySettings({ fileConfig: { revertRed: 'enforce' }, env: { WE_VERIFY_REVERT_RED: String(bad) } }).values.revertRed).toBe('enforce');
    }
    for (const bad of ['2026-13-40', 'yesterday', 20261008]) expect(validateVerifySettings({ revertRedSince: bad }).revertRedSince).toBe(null);
    for (const bad of [0, -1, 1.5, 201, '9']) expect(validateVerifySettings({ revertRedMaxFiles: bad }).revertRedMaxFiles).toBe(40);
  });
});

 describe('shard settings', () => {
  it('defaults, validates, and resolves file/environment values with provenance', () => {
    expect(BUILT_IN_VERIFY_SETTINGS).toMatchObject({ shardMinTests: 24, shardSize: 12, shardParallel: 3 });
    for (const [key, name, minimum] of [['shardMinTests', 'WE_VERIFY_SHARD_MIN_TESTS', 0], ['shardSize', 'WE_VERIFY_SHARD_SIZE', 1], ['shardParallel', 'WE_VERIFY_SHARD_PARALLEL', 1]]) {
      expect(resolveVerifySettings({ fileConfig: { [key]: 7 }, env: { [name]: '9' } })).toMatchObject({ values: { [key]: 9 }, sources: { [key]: 'env' } });
      expect(resolveVerifySettings({ fileConfig: { [key]: minimum } })).toMatchObject({ values: { [key]: minimum }, sources: { [key]: 'file' } });
      for (const bad of [minimum - 1, 1.5, null, '7', Infinity]) expect(validateVerifySettings({ [key]: bad })[key]).toBe(BUILT_IN_VERIFY_SETTINGS[key]);
    }
  });
 });

 it('retryFailed defaults to one, supports zero and bounded file/env overrides with provenance', () => {
  expect(BUILT_IN_VERIFY_SETTINGS.retryFailed).toBe(1);
  expect(resolveVerifySettings({ fileConfig: { retryFailed: 0 }, env: {} })).toMatchObject({ values: { retryFailed: 0 }, sources: { retryFailed: 'file' } });
  expect(resolveVerifySettings({ fileConfig: { retryFailed: 0 }, env: { WE_VERIFY_RETRY_FAILED: '3' } })).toMatchObject({ values: { retryFailed: 3 }, sources: { retryFailed: 'env' } });
  for (const bad of [-1, 11, 1.5, null, '2']) expect(validateVerifySettings({ retryFailed: bad }).retryFailed).toBe(1);
 });

it('F8 shared reuse defaults off, validates booleans and follows env provenance', () => {
  expect(BUILT_IN_VERIFY_SETTINGS.sharedGreenReuse).toBe(false);
  expect(resolveVerifySettings({ env: {} }).values.sharedGreenReuse).toBe(false);
  expect(resolveVerifySettings({ fileConfig: { sharedGreenReuse: true }, env: { WE_VERIFY_SHARED_GREEN_REUSE: '0' } }))
    .toMatchObject({ values: { sharedGreenReuse: false }, sources: { sharedGreenReuse: 'env' } });
  for (const bad of ['true', 1, null]) expect(validateVerifySettings({ sharedGreenReuse: bad }).sharedGreenReuse).toBe(false);
});
