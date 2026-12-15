// @vitest-environment node
// @repo-scanning-test scope=files
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chmodSync, closeSync, existsSync, fstatSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { scanRoot, scopedScanFiles } from '../../lib/repo-scan-tests.mjs';
import * as admission from '../heavy-admission.mjs';
import { testFilterArgs } from '../needs-git-route.mjs';
import { collectImportClosure } from '../../lib/import-closure.mjs';

const home = await vi.hoisted(async () => {
  const fs = await import('node:fs');
  const os = await vi.importActual('node:os');
  const path = await import('node:path');
  return fs.mkdtempSync(path.join(os.tmpdir(), 'route-policy-home-'));
});
vi.mock('node:os', async original => ({ ...await original(), homedir: () => home, userInfo: () => ({ homedir: home }) }));
vi.mock('node:fs', async original => {
  const fs = await original();
  return { ...fs, lstatSync: vi.fn(fs.lstatSync), readFileSync: vi.fn(fs.readFileSync),
    fstatSync: vi.fn(fs.fstatSync), closeSync: vi.fn(fs.closeSync) };
});

const roots = [];
const realFs = await vi.importActual('node:fs');
const argv = ['npx', 'vitest', 'run', 'a.test.mjs'];
const inRepo = { source: 'in-repo', why: 'under-test' };
const sha = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 12);
const markerSource = marker => `module.exports = { decideRemote: () => ({ remote: false, reason: '${marker}' }) };`;
const mk = () => { const root = mkdtempSync(join(tmpdir(), 'route-policy-')); roots.push(root); return root; };
const policyFor = (remote = {}) => admission.resolveAdmissionPolicy({ platform: { remote: {
  enabled: true, mode: 'above-threshold', loadPerCoreThreshold: 0.6, manifest: 'legacy', ...remote,
} }, env: {}, checkoutRoot: home });
function file(source = markerSource('A'), mode = 0o644) {
  const path = join(mk(), 'policy.cjs');
  writeFileSync(path, source); chmodSync(path, mode);
  return path;
}
const load = (path, extra = {}) => admission.loadRoutePolicy({ path, env: {}, uid: lstatSync(home).uid, ...extra });
function defaultFile(source) {
  const path = join(home, 'workspace/.operations/handoff/delivery/heavy-admission/remote-route-policy.cjs');
  mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, source); chmodSync(path, 0o644);
  for (const key of ['VITEST', 'WE_UNDER_TEST', 'NODE_TEST_CONTEXT', 'CI']) vi.stubEnv(key, '');
  vi.spyOn(process, 'getuid').mockReturnValue(lstatSync(home).uid);
  return path;
}
beforeEach(() => {
  admission.resetRoutePolicyCache?.();
  readFileSync.mockImplementation(realFs.readFileSync); lstatSync.mockImplementation(realFs.lstatSync);
  fstatSync.mockImplementation(realFs.fstatSync); closeSync.mockImplementation(realFs.closeSync);
});
afterEach(() => {
  admission.resetRoutePolicyCache?.(); vi.restoreAllMocks(); vi.unstubAllEnvs();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  rmSync(join(home, 'workspace'), { recursive: true, force: true });
});
afterAll(() => rmSync(home, { recursive: true, force: true }));

describe('route policy loader', () => {
  it('P1 loads an owned regular policy and hashes its bytes', () => {
    const path = file(); const result = load(path);
    expect(result).toMatchObject({ source: 'handoff', sha: sha(readFileSync(path)) });
    expect(result.sha).toMatch(/^[0-9a-f]{12}$/);
    expect(result.decide()).toEqual({ remote: false, reason: 'A' });
  });
  it.each([0o666, 0o620])('rejects writable mode %i', mode => {
    expect(load(file(undefined, mode))).toEqual({ source: 'in-repo', why: 'writable' });
  });
  it('rejects a missing policy', () => expect(load(join(mk(), 'absent'))).toEqual({ source: 'in-repo', why: 'missing' }));
  it('rejects a directory', () => expect(load(mk())).toEqual({ source: 'in-repo', why: 'not-regular' }));
  it('rejects a symlink', () => {
    const path = join(mk(), 'link.cjs'); symlinkSync(file(), path);
    expect(load(path)).toEqual({ source: 'in-repo', why: 'not-regular' });
  });
  it('never executes a symlink replacement after the pathname check', () => {
    const marker = join(mk(), 'unchecked');
    const replacement = file(`require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'executed'); ${markerSource('unchecked')}`);
    const path = file();
    lstatSync.mockImplementation(p => {
      const st = realFs.lstatSync(p);
      if (p === path) { rmSync(path); symlinkSync(replacement, path); }
      return st;
    });
    const result = load(path);
    expect(existsSync(marker)).toBe(false);
    expect(result).toEqual({ source: 'in-repo', why: 'not-regular' });
  });
  it('validates descriptor permissions after a pathname replacement', () => {
    const marker = join(mk(), 'unchecked');
    const replacement = file(`require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'executed'); ${markerSource('unchecked')}`, 0o666);
    const path = file();
    lstatSync.mockImplementation(p => {
      const st = realFs.lstatSync(p);
      if (p === path) renameSync(replacement, path);
      return st;
    });
    const result = load(path);
    expect(existsSync(marker)).toBe(false);
    expect(result).toEqual({ source: 'in-repo', why: 'writable' });
  });
  it('never executes a replacement after capture and rejects changed bytes', () => {
    const marker = join(mk(), 'unchecked');
    const replacement = file(`require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'executed'); ${markerSource('unchecked')}`);
    const path = file(); let replaced = false;
    readFileSync.mockImplementation((p, ...args) => {
      const bytes = realFs.readFileSync(p, ...args);
      if (p === path && !replaced) { replaced = true; renameSync(replacement, path); }
      return bytes;
    });
    const result = load(path);
    expect(existsSync(marker)).toBe(false);
    expect(result).toEqual({ source: 'in-repo', why: 'changed-during-load' });
  });
  it('executes only captured validated bytes after the final pathname read', () => {
    const marker = join(mk(), 'unchecked');
    const replacement = file(`require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'executed'); ${markerSource('unchecked')}`);
    const path = file(); let reads = 0;
    readFileSync.mockImplementation((p, ...args) => {
      const bytes = realFs.readFileSync(p, ...args);
      if (p === path && ++reads === 2) renameSync(replacement, path);
      return bytes;
    });
    const result = load(path);
    expect(existsSync(marker)).toBe(false);
    expect(result).toMatchObject({ source: 'handoff', sha: sha(markerSource('A')) });
    expect(result.decide().reason).toBe('A');
  });
  it('rejects a different owner', () => {
    expect(load(file(), { uid: lstatSync(home).uid + 1 })).toEqual({ source: 'in-repo', why: 'not-owner' });
  });
  it('catches a throwing policy load', () => {
    expect(load(file("throw new Error('no');"))).toEqual({ source: 'in-repo', why: 'load-failed' });
  });
  it.each(['accepted', 'writable', 'fstat-failed', 'compile-failed'])('closes the descriptor after %s', outcome => {
    const path = file(outcome === 'compile-failed' ? "throw Error('no');" : undefined, outcome === 'writable' ? 0o666 : 0o644);
    if (outcome === 'fstat-failed') fstatSync.mockImplementation(() => { throw Error('fstat'); });
    closeSync.mockClear(); const result = load(path);
    expect(result.source).toBe(outcome === 'accepted' ? 'handoff' : 'in-repo');
    expect(closeSync).toHaveBeenCalledTimes(1);
    expect(() => realFs.fstatSync(closeSync.mock.calls[0][0])).toThrow();
  });
  it('never throws a descriptor cleanup error', () => {
    closeSync.mockImplementation(fd => { realFs.closeSync(fd); throw Error('close'); });
    expect(load(file()).source).toBe('handoff');
  });
  it.each(['{ decideRemote: 1 }', '{}', 'null', '1', "'text'"] )('exports %s has no decision function', exports => {
    expect(load(file(`module.exports = ${exports};`))).toEqual({ source: 'in-repo', why: 'no-decide' });
  });
  it('unreadable-file never throws', () => {
    const path = file(undefined, 0o000); const original = realFs.readFileSync;
    // Inject denial so this remains meaningful even for a privileged test runner.
    readFileSync.mockImplementation((p, ...args) => { if (p === path) throw new Error('EACCES'); return original(p, ...args); });
    expect(load(path)).toEqual({ source: 'in-repo', why: 'load-failed' });
  });
  it.each([{ VITEST: 'true' }, { WE_UNDER_TEST: '1' }, { NODE_TEST_CONTEXT: 'child' }, { CI: 'true' }])('skips IO under test or CI: %j', env => {
    const path = file(); lstatSync.mockClear(); readFileSync.mockClear();
    expect(load(path, { env })).toEqual({ source: 'in-repo', why: 'under-test' });
    expect(lstatSync).not.toHaveBeenCalledWith(path);
    expect(readFileSync).not.toHaveBeenCalledWith(path);
  });
  it('caches only calls with no arguments', () => {
    defaultFile(markerSource('A'));
    const first = admission.loadRoutePolicy();
    expect(admission.loadRoutePolicy()).toBe(first);
    expect(load(file(markerSource('B'))).decide().reason).toBe('B');
    expect(admission.loadRoutePolicy()).toBe(first);
  });
  it('reload-after-policy-replacement', () => {
    const path = defaultFile(markerSource('A'));
    expect(admission.loadRoutePolicy().decide().reason).toBe('A');
    writeFileSync(path, markerSource('B')); admission.resetRoutePolicyCache();
    const next = admission.loadRoutePolicy();
    expect(next.decide().reason).toBe('B'); expect(next.sha).toBe(sha(markerSource('B')));
  });
  it('reported-sha-identifies-executed-policy', () => {
    const path = file();
    for (const marker of ['A', 'B']) {
      writeFileSync(path, markerSource(marker)); const result = load(path);
      expect(result.decide().reason).toBe(marker); expect(result.sha).toBe(sha(markerSource(marker)));
    }
  });
  it('rejects changed-during-load with an operator-visible fallback reason', () => {
    const path = file(); const original = realFs.readFileSync; let reads = 0;
    readFileSync.mockImplementation((p, ...args) => {
      if (p === path && ++reads === 2) writeFileSync(path, markerSource('B'));
      return original(p, ...args);
    });
    expect(load(path)).toEqual({ source: 'in-repo', why: 'changed-during-load' });
  });
});

// Frozen outputs captured against the unchanged implementation in the RED run.
const enabled = 'remote.enabled=true (platform)';
const rows = [
  [false, 'above-threshold', 0.9, argv, false, 'remote.enabled=false (platform)'],
  [false, 'always', 0.9, argv, false, 'remote.enabled=false (platform)'],
  [true, 'always', NaN, argv, true, `${enabled}; mode=always`],
  [true, 'always', 0.1, argv, true, `${enabled}; mode=always`],
  ...[argv, ['npm', 'run', 'test:unit']].flatMap(args => [
    [true, 'above-threshold', NaN, args, false, `${enabled}; load-unreadable`],
    [true, 'above-threshold', 0.1, args, false, `${enabled}; loadPerCore=0.1 <= 0.6`],
    [true, 'above-threshold', 0.6, args, false, `${enabled}; loadPerCore=0.6 <= 0.6`],
    [true, 'above-threshold', 0.9, args, true, `${enabled}; loadPerCore=0.9 > 0.6`],
  ]),
];
describe('WE routing guarantees', () => {
  it.each(rows)('P5 parity enabled=%s mode=%s load=%s argv=%j', (on, mode, loadPerCore, args, remote, reason) => {
    expect(admission.decideRemote({ policy: policyFor({ enabled: on, mode }), loadPerCore, argv: args, cwd: mk(), routePolicy: inRepo }))
      .toEqual({ remote, reason });
  });
  it('passes classification and targets to handoff without a finish hook', () => {
    const decide = vi.fn(() => ({ remote: true, reason: 'x' })); const env = {}; const policy = policyFor();
    expect(admission.decideRemote({ policy, loadPerCore: 0.1, argv, cwd: mk(), env,
      routePolicy: { source: 'handoff', sha: 'abcdef012345', decide } })).toEqual({ remote: true, reason: 'x' });
    const input = decide.mock.calls[0][0];
    expect(input).toMatchObject({ policy, loadPerCore: 0.1, argv, env }); expect(input).not.toHaveProperty('finish');
    expect(input.kindOf(['npm', 'run', 'test:unit'])).toBe('FULL');
    const args = [...argv, 'b.test.mjs']; expect(input.targetsOf(args)).toEqual(testFilterArgs(args));
  });
  it('handoff-cannot-override-disabled', () => {
    const decide = vi.fn(() => ({ remote: true, reason: 'x' })); const log = vi.fn();
    expect(admission.decideRemote({ policy: policyFor({ enabled: false }), loadPerCore: 0.9, argv, cwd: mk(), env: {}, log,
      routePolicy: { source: 'handoff', sha: 'abcdef012345', decide } }))
      .toEqual({ remote: false, reason: 'remote.enabled=false (platform)' });
    expect(decide).not.toHaveBeenCalled(); expect(log).not.toHaveBeenCalled();
  });
  it('WE applies needs-git to accepted handoff decisions', () => {
    const cwd = mk(); writeFileSync(join(cwd, 'git.test.mjs'), "import { execFileSync } from 'node:child_process'; execFileSync('git', ['status']);");
    expect(admission.decideRemote({ policy: policyFor(), loadPerCore: 0.1, argv: ['npx', 'vitest', 'run', 'git.test.mjs'], cwd, env: {},
      routePolicy: { source: 'handoff', sha: 'abcdef012345', decide: () => ({ remote: true, reason: 'x' }) } }))
      .toMatchObject({ remote: false, needsGit: true });
  });
  const rejected = [
    ['throw', () => { throw Error('no'); }], ['bad-shape', () => ({ remote: 'yes', reason: 'x' })],
    ['bad-shape', () => null], ['bad-shape', () => ({ remote: true, reason: 1 })],
    ['throw', () => ({ get remote() { throw Error('getter'); }, reason: 'x' })],
    ['throw', () => new Proxy({}, { get() { throw Error('proxy'); } })],
  ];
  it.each(rejected)('falls back with per-call provenance on %s (%#)', (why, decide) => {
    const input = { policy: policyFor(), loadPerCore: 0.1, argv, cwd: mk(), env: {}, log: vi.fn() };
    expect(admission.decideRemote({ ...input, routePolicy: { source: 'handoff', sha: 'abcdef012345', decide } }))
      .toEqual(admission.decideRemote({ ...input, routePolicy: inRepo }));
    expect(input.log).toHaveBeenCalledTimes(1);
    expect(input.log).toHaveBeenCalledWith(`heavy-admission: route-policy=handoff abcdef012345 rejected (${why}); in-repo used`);
  });
  it('suppresses rejection logging under test', () => {
    const log = vi.fn(); admission.decideRemote({ policy: policyFor(), loadPerCore: 0.1, argv, cwd: mk(), env: { WE_UNDER_TEST: '1' }, log,
      routePolicy: { source: 'handoff', sha: 'abcdef012345', decide: () => null } });
    expect(log).not.toHaveBeenCalled();
  });
  it('reads getters once and passes a plain copy through needs-git', () => {
    const remote = vi.fn(() => true); const reason = vi.fn(() => 'x');
    const result = Object.defineProperties({}, { remote: { get: remote }, reason: { get: reason } });
    expect(admission.decideRemote({ policy: policyFor(), loadPerCore: 0.1, argv, cwd: mk(), env: {},
      routePolicy: { source: 'handoff', sha: 'abcdef012345', decide: () => result } })).toEqual({ remote: true, reason: 'x' });
    expect(remote).toHaveBeenCalledTimes(1); expect(reason).toHaveBeenCalledTimes(1);
  });
});

function runFixture(routePolicy) {
  const cwd = mk();
  return { argv, cwd, policy: policyFor(), env: {}, routePolicy, lockRoot: join(cwd, 'heavy'), clock: () => 1000,
    loadPerCore: () => 0.1, hostOverloaded: () => false, remoteExec: vi.fn(), targetExec: vi.fn(), log: vi.fn() };
}
const localHandoff = { source: 'handoff', sha: 'abcdef012345', decide: () => ({ remote: false, reason: `${enabled}; loadPerCore=0.1 <= 0.6` }) };
const policyLines = f => f.log.mock.calls.map(([line]) => line.trim()).filter(line => line.includes('route-policy='));
describe('per-run policy evidence', () => {
  it.each([
    [localHandoff, ['heavy-admission: route-policy=handoff abcdef012345']],
    [{ source: 'in-repo', why: 'missing' }, ['heavy-admission: route-policy=in-repo (missing)']],
    [inRepo, []],
  ])('logs the selected source %j', async (policy, lines) => {
    const f = runFixture(policy); expect(await admission.runWithRemoteDecision(f)).toEqual({ handled: false });
    expect(policyLines(f)).toEqual(lines); expect(f.targetExec).not.toHaveBeenCalled(); expect(f.remoteExec).not.toHaveBeenCalled();
  });
  it('interleaved-runs-preserve-policy-provenance', async () => {
    const a = runFixture(localHandoff); const b = runFixture({ source: 'in-repo', why: 'missing' });
    await Promise.all([admission.runWithRemoteDecision(a), admission.runWithRemoteDecision(b)]);
    expect(policyLines(a)).toEqual(['heavy-admission: route-policy=handoff abcdef012345']);
    expect(policyLines(b)).toEqual(['heavy-admission: route-policy=in-repo (missing)']);
  });
  it('handoff-then-in-repo-without-reset', async () => {
    const a = runFixture(localHandoff); const b = runFixture({ source: 'in-repo', why: 'load-failed' });
    await admission.runWithRemoteDecision(a); await admission.runWithRemoteDecision(b);
    expect(policyLines(b)).toEqual(['heavy-admission: route-policy=in-repo (load-failed)']);
  });
  it('P11 the loader adds no static closure edge', () => {
    // File set captured from the pre-shim parent of 5aeb8ebc8e; no runtime Git/host IO.
    const base = { files: new Set([
      'scripts/lib/atomic-json-file.mjs',
      'scripts/lib/constellation-repos.mjs',
      'scripts/lib/container-exec.mjs',
      'scripts/lib/daemon-clone-layout.mjs',
      'scripts/lib/daemon-events.mjs',
      'scripts/lib/delivery-priority.mjs',
      'scripts/lib/dispatch-throttle.mjs',
      'scripts/lib/forge-share.mjs',
      'scripts/lib/handoff-path.mjs',
      'scripts/lib/handoff-settings.mjs',
      'scripts/lib/host-load.mjs',
      'scripts/lib/host-overload-settings.mjs',
      'scripts/lib/host-sample.mjs',
      'scripts/lib/lane-git-hardening.mjs',
      'scripts/lib/lane-lease.mjs',
      'scripts/lib/lane-pool-paths.mjs',
      'scripts/lib/memory-warn-corroboration.mjs',
      'scripts/lib/operator-override-reader.mjs',
      'scripts/lib/pid-alive.mjs',
      'scripts/lib/policy-cascade.mjs',
      'scripts/lib/repo-names.mjs',
      'scripts/lib/resource-admission.mjs',
      'scripts/lib/resource-gate.mjs',
      'scripts/lib/resource-policy.mjs',
      'scripts/lib/settings-files.mjs',
      'scripts/lib/settings-safe-direction.mjs',
      'scripts/lib/standards-cache.mjs',
      'scripts/lib/standards-sections.mjs',
      'scripts/lib/strict-utc-timestamp.mjs',
      'scripts/lib/telemetry-machine.mjs',
      'scripts/lib/telemetry-summary.mjs',
      'scripts/lib/tools-root-guard.mjs',
      'scripts/lib/tools-root.mjs',
      'scripts/lib/under-test.mjs',
      'scripts/lib/write-all-sync.mjs',
      'scripts/operations/command-redact.mjs',
      'scripts/operations/coordination-root.mjs',
      'scripts/operations/heavy-queue-io.mjs',
      'scripts/operations/heavy-queue.mjs',
      'scripts/operations/registry.mjs',
      'scripts/operations/step-kinds.mjs',
      'scripts/operations/telemetry-summary-io.mjs',
      'scripts/readiness/drain-lock.mjs',
      'scripts/readiness/file-locks.mjs',
      'scripts/readiness/forge-cache-prune.mjs',
      'scripts/readiness/forge-exec-bases.mjs',
      'scripts/readiness/forge-exec-limits.mjs',
      'scripts/readiness/forge-exec-manifest.mjs',
      'scripts/readiness/forge-exec-run.mjs',
      'scripts/readiness/forge-exec-siblings.mjs',
      'scripts/readiness/forge-key-structure.mjs',
      'scripts/readiness/forge-manifest-tracked.mjs',
      'scripts/readiness/forge-remote-health.mjs',
      'scripts/readiness/forge-run-finish.mjs',
      'scripts/readiness/forge-slot-markers.mjs',
      'scripts/readiness/forge-telemetry.mjs',
      'scripts/readiness/heavy-admission.mjs',
      'scripts/readiness/heavy-queue-projection.mjs',
      'scripts/readiness/heavy-repair-priority.mjs',
      'scripts/readiness/host-capacity-render.mjs',
      'scripts/readiness/host-capacity.mjs',
      'scripts/readiness/needs-git-route.mjs',
      'scripts/readiness/pid-liveness.mjs',
      'scripts/readiness/remote-exec.mjs',
      'scripts/readiness/remote-git-bundle.mjs',
      'scripts/readiness/remote-target.mjs',
    ]) };
    const env = process.env;
    if (!scopedScanFiles([...base.files], env).length) return;
    // Keep the repository walk explicit for scanner discovery; the shared collector owns import parsing.
    const walk = root => collectImportClosure({ root, entries: ['scripts/readiness/heavy-admission.mjs'] });
    const current = walk(scanRoot(fileURLToPath(new URL('../../../', import.meta.url)), env));
    expect(current.complete).toBe(true); expect(current.files).toEqual(base.files);
    expect(current.files.has('scripts/readiness/heavy-admission.mjs')).toBe(true);
    expect([...current.files].some(file => file.includes('.operations/handoff/'))).toBe(false);
  });
});
