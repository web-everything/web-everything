/** @repo-scanning-test scope=files — daemon wiring uses a build-time source fixture. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import daemonSource from '../../../skills-src/conveyor/reconcile-fix-dispatch-daemon.mjs?raw';
import { scanScope } from '../../lib/repo-scan-tests.mjs';
import { resolveFixExecutorChain, resolveFixCriticalGlobs } from '../../lib/fix-executor-chain.mjs';
import { criticalWorkVerdict } from '../../lib/critical-work.mjs';
import { stampAndMarkFixExecutor } from '../../lib/fix-slot-borrow.mjs';
import { postRequiresReviewMark } from '../../lib/fix-review-mark.mjs';
import { reviewCareFloor } from '../../lib/fix-review-floor.mjs';
import { fixDispatchResource } from '../fix-claim-store.mjs';
import { acquireLockDir, makeLockEntry, readLockEntry } from '../../readiness/file-locks.mjs';

vi.mock('../../lib/settings-files.mjs', async original => ({ ...(await original()),
  readSettings: () => ({}), readDeclaredSettings: () => ({ settings: {}, sources: {} }),
}));
vi.mock('../../lib/policy-cascade.mjs', async original => ({ ...(await original()),
  readPlatformPreferences: () => ({ prefs: {}, errors: [], source: 'test' }),
}));
vi.mock('../../lib/marker-authorship.mjs', async original => ({ ...(await original()),
  isTrustedMarkerAuthor: c => c?.viewerDidAuthor === true,
}));

const path = '../reconcile-fix-dispatch.mjs';
const mod = await import(path).catch(() => ({}));
const now = Date.parse('2026-12-13T17:00:00Z');
const ordinary = { repo: 'we', pr: 42, scope: ['we:src/components/x.mjs'] };
const verdictEntry = { ...ordinary, scope: ['we:scripts/lib/provider-routing.mjs'] };
const globEntry = { ...ordinary, scope: ['we:scripts/lib/drain-queue-safety.mjs'] };
const flags = [{ risk: 'high' }, { humanRequired: true }, { tags: ['security'] }];
const base = (kind = 'fix', criticalGlobs = ['nothing/**']) => ({
  chain: { ...resolveFixExecutorChain({ env: {}, platform: {}, repo: {}, aiRouting: undefined,
    kind, now, quota: () => null, records: [], record: () => {} }),
  mode: 'direct', modeSource: 'test', criticalGlobs },
  setting: { value: 'codex-first', source: 'test' },
  fixSettings: { strongerModelFromRound: 3 }, loadLadder: () => null,
  readRouted: () => ({}), loadFixItems: () => [], launcherAvailable: () => true,
});
const factory = () => {
  expect(typeof mod.fixExecutorRouteFor).toBe('function');
  return mod.fixExecutorRouteFor;
};

describe('one critical rule decides requiresReview for the daemon and the library', () => {
  let root;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'fix-critical-rule-'));
    vi.useFakeTimers(); vi.setSystemTime(now);
    vi.spyOn(process, 'cwd').mockReturnValue(root);
  });
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); rmSync(root, { recursive: true, force: true }); });
  const stamp = (root, decision, post) => {
    const lockRoot = join(root, 'claims');
    mkdirSync(lockRoot);
    const id = { repo: 'we', pr: 42, kind: 'fix', owner: 'fixture', lockRoot };
    const resource = fixDispatchResource(id);
    expect(acquireLockDir(lockRoot, resource, makeLockEntry(id.owner, resource, new Date(now).toISOString()))).toBe(true);
    expect(stampAndMarkFixExecutor({ ...id, decision }, { post })).toBe(true);
    expect(readLockEntry(lockRoot, resource).meta.fixExecutor.requiresReview).toBe(decision.requiresReview);
  };

  it('T1: the verdict alone is a critical floor despite narrower globs', () => {
    expect(factory()(base())(verdictEntry)).toMatchObject({ executor: 'codex', requiresReview: true });
    expect(mod.routeFixExecutor(verdictEntry, base()).requiresReview).toBe(true);
  });
  it('T2: a glob-only path adds review care', () => {
    const route = factory();
    expect(criticalWorkVerdict({ taskType: 'fix', filesTouched: ['scripts/lib/drain-queue-safety.mjs'] }).critical).toBe(false);
    expect(route(base('fix', ['**/drain-**']))(globEntry)).toMatchObject({ executor: 'codex', requiresReview: true });
  });
  it('T3: the daemon shares the rule and the factory drops a criticalFor override', () => {
    const route = factory();
    const scope = scanScope();
    if (!scope || scope.has('skills-src/conveyor/reconcile-fix-dispatch-daemon.mjs')) {
      expect(daemonSource).toContain('fixExecutorRouteFor(');
      expect(daemonSource).not.toContain('criticalFor:');
    }
    expect(route({ ...base(), criticalFor: () => false })(verdictEntry).requiresReview).toBe(true);
  });
  it('T4: an ordinary path keeps its provider without requiring review', () => {
    const globs = resolveFixCriticalGlobs({ env: {}, platform: {}, repo: {} });
    expect(mod.routeFixExecutor(ordinary, base('fix', globs))).toMatchObject({ executor: 'codex', requiresReview: false });
  });
  it.each(['fix', 'ci-heal'])('T4b: %s passes every critical flag to the verdict', kind => {
    const route = factory();
    expect(criticalWorkVerdict({ taskType: kind, filesTouched: ['src/components/x.mjs'] }).critical).toBe(false);
    for (const flag of flags) expect(route(base(kind))({ ...ordinary, kind, ...flag }))
      .toMatchObject({ executor: 'codex', requiresReview: true });
  });
  it('T5: missing and blank scopes and an unreadable verdict fail closed', () => {
    for (const scope of [undefined, [], ['  ']]) {
      expect(mod.routeFixExecutor({ ...ordinary, scope }, base()).requiresReview).toBe(true);
    }
    expect(mod.routeFixExecutor(ordinary, { ...base(), criticalFor: () => { throw Error('unreadable'); } }).requiresReview).toBe(true);
  });
  it('T5b: mixed valid and invalid scopes fail closed independently of the verdict', () => {
    for (const scope of [[...ordinary.scope, null], [...ordinary.scope, '  ']]) {
      expect(criticalWorkVerdict({ taskType: 'fix', filesTouched: scope }).critical).toBe(false);
      expect(mod.routeFixExecutor({ ...ordinary, scope }, base()).requiresReview).toBe(true);
    }
  });
  it('T9: a newly critical decision stamps its claim and posts exactly one review mark', () => {
    const decision = factory()(base('fix', ['**/drain-**']))(globEntry), post = vi.fn();
    stamp(root, decision, post);
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith({ repo: 'we', pr: 42, kind: 'fix', rung: 'codex' });
  });
  it('T10: an ordinary decision stamps its claim without posting a mark', () => {
    const post = vi.fn();
    stamp(root, mod.routeFixExecutor(ordinary, base()), post);
    expect(post).not.toHaveBeenCalled();
  });
  it('T11: a posted mark selects the elevated review floor; an unmarked thread does not', () => {
    const exec = vi.fn();
    stamp(root, { executor: 'codex', rung: 'codex', mode: 'direct', requiresReview: true },
      payload => postRequiresReviewMark({ ...payload, exec }));
    expect(exec).toHaveBeenCalledOnce();
    const [command, argv] = exec.mock.calls[0];
    expect(command).toBe('gh');
    const readThread = vi.fn(() => [{ viewerDidAuthor: true, body: argv[argv.indexOf('--body') + 1] }]);
    expect(reviewCareFloor(readThread, { repo: 'we', pr: 42 })).toBe(true);
    expect(readThread).toHaveBeenCalledWith({ repo: 'we', pr: 42 });
    expect(reviewCareFloor(() => [], { repo: 'we', pr: 42 })).toBe(false);
  });
  it.each([['T12', 'fix'], ['T13', 'ci-heal']])('%s: %s critical care preserves executor, rung and provider under each eligibility variant', (_id, kind) => {
    const route = factory();
    for (const launcherAvailable of [() => true, e => e !== 'codex', e => e === 'claude']) {
      for (const entry of [verdictEntry, globEntry, ...flags.map(flag => ({ ...ordinary, ...flag }))]) {
        const options = { ...base(kind, ['**/drain-**']), launcherAvailable }, planned = { ...entry, kind };
        const critical = route(options)(planned);
        const control = mod.routeFixExecutor(planned, { ...options, criticalFor: () => false });
        expect(critical).toEqual({ ...control, requiresReview: true });
        expect(control.requiresReview).toBe(false);
        expect(critical.executor).not.toBeNull();
      }
    }
  });
});
