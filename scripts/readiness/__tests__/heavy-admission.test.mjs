import { createRequire, syncBuiltinESMExports } from 'node:module';
import * as childProcess from 'node:child_process';
import * as os from 'node:os';
/**
 * @file scripts/readiness/__tests__/heavy-admission.test.mjs
 * @description Unit proof of the #3461 heavy-command admission-queue semaphore: slot acquisition/release built
 *   on `file-locks.mjs`'s existing atomic primitives, the observable waiting-intent markers, and the blocking
 *   wait primitive's fail-open timeout. Against a real temp lock root (mirrors `file-locks.test.mjs`'s own
 *   discipline of proving the atomic fs layer for real, not just its pure decision logic).
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest';
import { mkdtempSync, rmSync, mkdirSync, realpathSync, symlinkSync, writeFileSync, readFileSync, existsSync, readdirSync, renameSync } from 'node:fs';
import { execFileSync, execSync, spawn, spawnSync } from 'node:child_process';
import { tmpdir, userInfo } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  classifyCommandKind, DEFAULT_FAST_MAX_FILES,
  DEFAULT_ADMISSION_CAP, DEFAULT_TIMEOUT_MS, DEFAULT_ADMISSION_CEILING_MS, ADMISSION_SWITCH_ENV,
  ADMISSION_LEASE_MINUTES, resolveCap, resolveTimeoutMs, resolveCeilingMs, isAdmissionOff, slotPath,
  tryAcquireSlot, releaseOwnedSlot, heldSlots, probeSlotHolderLiveness,
  markWaiting, clearWaiting, listWaiting,
  acquireSlotBlocking, admissionStatus, isOldestLiveWaiter, isDeadOwnerWaiter,
  runUnderAdmission, runWithRemoteDecision, decideRemote, shellQuoteWord,
  WAITING_TTL_MINUTES, ADMISSION_HELD_ENV, classifyWaiter, reapStaleWaiters, reapHistory, waiterRepo,
  admissionLockRoot, admissionBypassReason, poolRootOf, admittedArgv, admittedShellCommand, HEAVY_ADMISSION_CLI,
  DEFAULT_LOAD_ADMISSION_BACKSTOP_PER_CORE, LOAD_ADMISSION_BACKSTOP_PER_CORE_ENV, LOAD_ADMISSION_SWITCH_ENV,
  DEFAULT_LOAD_ADMISSION_MIN_IDLE_PCT, LOAD_ADMISSION_MIN_IDLE_PCT_ENV,
  DEFAULT_LOAD_ADMISSION_WINDOW, LOAD_ADMISSION_WINDOW_ENV,
  DEFAULT_LOAD_ADMISSION_MIN_PRESSURE_LEVEL, LOAD_ADMISSION_MIN_PRESSURE_LEVEL_ENV,
  resolveLoadAdmissionBackstopPerCore, resolveLoadAdmissionMinIdlePct, resolveLoadAdmissionWindow,
  resolveLoadAdmissionMinPressureLevel,
  isLoadAdmissionOff, loadAdmissionDecision, readLatestLoad, resolveLoadAdmission,
} from '../heavy-admission.mjs';
import {
  ADMISSION_DEFERRED_EXIT, ADMISSION_POLICY_STANDARD, resolveAdmissionPolicy, formatAdmissionPolicy,
  resolveEffectiveFastSlots, resolveFastSlots, resolveSlotSpan, loadAdmissionPolicy, privateAdmissionPool,
  classifyWaiterPriority, slotOrderFor, recordHoldDuration, readHoldDurations, validRepairPatterns, DEFAULT_REPAIR_PATTERNS,
  isValidRunWaitMs, MAX_RUN_WAIT_MS, RUN_WAIT_PROGRESS_MS, RUN_WAIT_HOST_POLL_MS,
} from '../heavy-admission.mjs';
import { utcDayKey } from '../../operations/telemetry-summary-io.mjs';
import { acquireLockDir, makeLockEntry, readLockEntry } from '../file-locks.mjs';
import { keepAliveScript } from '../../lib/test-keepalive.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'heavy-admission.mjs');

// This worker must never sample the host. Child-process admission probes are a separate slice.
const HOST_PROBE_INVENTORY = { exec: ['sysctl', 'vm_stat', 'memory_pressure', 'top'], os: ['freemem', 'loadavg'] };
const require = createRequire(import.meta.url);
const hostChildProcess = require('node:child_process');
const hostOs = require('node:os');
const hostOriginals = { execFileSync: hostChildProcess.execFileSync, freemem: hostOs.freemem, loadavg: hostOs.loadavg };
const violations = [];
let guardMode;
let faultSkipRestore = false;
function restoreHostProbes() {
  hostChildProcess.execFileSync = hostOriginals.execFileSync;
  for (const name of HOST_PROBE_INVENTORY.os) hostOs[name] = hostOriginals[name];
  syncBuiltinESMExports();
}
function recordHostProbe(probe, args, delegate) {
  violations.push({ probe, args });
  if (guardMode === 'delegate') return delegate();
  throw Error(`hermetic test reached a host probe: ${probe}`);
}
beforeEach(() => {
  guardMode = globalThis.__hermeticCharacterization ? 'delegate' : 'enforce';
  faultSkipRestore = false;
  hostChildProcess.execFileSync = (command, args, ...rest) => {
    if (!HOST_PROBE_INVENTORY.exec.includes(command)) return hostOriginals.execFileSync(command, args, ...rest);
    return recordHostProbe(command, args, () => hostOriginals.execFileSync(command, args, ...rest));
  };
  for (const name of HOST_PROBE_INVENTORY.os) {
    hostOs[name] = (...args) => recordHostProbe(`os.${name}`, args, () => hostOriginals[name](...args));
  }
  syncBuiltinESMExports();
});
afterEach(() => {
  let thisTestViolations;
  try {
    thisTestViolations = violations.splice(0);
  } finally {
    if (!faultSkipRestore) restoreHostProbes();
    expect(hostChildProcess.execFileSync, 'guard restoration failed: child_process.execFileSync was not restored').toBe(hostOriginals.execFileSync);
    expect(childProcess.execFileSync, 'guard restoration failed: ESM child_process.execFileSync was not restored').toBe(hostOriginals.execFileSync);
    for (const name of HOST_PROBE_INVENTORY.os) {
      expect(hostOs[name], `guard restoration failed: os.${name} was not restored`).toBe(hostOriginals[name]);
      expect(os[name], `guard restoration failed: ESM os.${name} was not restored`).toBe(hostOriginals[name]);
    }
  }
  const fullName = expect.getState().currentTestName.split(' > ').slice(1).join(' ');
  expect(thisTestViolations, `host probe violations in ${fullName}: ${JSON.stringify(thisTestViolations)}`).toEqual([]);
});
afterAll(() => { try { /* Also clean up deliberately broken restoration in the negative run. */ } finally { restoreHostProbes(); } });
function enforcingGuard(control) {
  const previous = guardMode;
  guardMode = 'enforce';
  try { return control(); } finally { guardMode = previous; }
}
function clearControlViolations(expected) {
  expect(violations).toEqual(expected);
  violations.splice(0, expected.length);
}
it('guard control A: a live probe in the first test is recorded', () => enforcingGuard(() => {
  expect(() => os.loadavg()).toThrow('hermetic test reached a host probe: os.loadavg');
  clearControlViolations([{ probe: 'os.loadavg', args: [] }]);
}));
it('guard control B: the second test is guarded too', () => enforcingGuard(() => {
  expect(() => os.loadavg()).toThrow('hermetic test reached a host probe: os.loadavg');
  clearControlViolations([{ probe: 'os.loadavg', args: [] }]);
}));
it.skipIf(process.env.HERMETIC_GUARD_NEG !== 'restore')('guard restoration negative run', () => {
  faultSkipRestore = true;
});
it.skipIf(process.env.HERMETIC_GUARD_NEG !== '1')('guard negative run: leaves a swallowed probe violation uncleared', () => enforcingGuard(() => {
  try { os.loadavg(); } catch { /* The teardown must detect even a swallowed probe error. */ }
}));

// In-process fixtures use a no-op; subprocess fixtures inherit the explicit off switch.
vi.mock('../../lib/resource-admission.mjs', () => ({ shadowAdmission: vi.fn(), admit: vi.fn(), decideAdmission: vi.fn(), readSnapshot: vi.fn() }));
// x6nuodj — the legacy telemetry rule's tests run with the shared decision observing only (`shadow`); the cut-over
// (admit() deciding) has its own describe below with an explicit `mode`.
beforeEach(() => { vi.stubEnv('WE_RESOURCE_SHADOW', 'off'); vi.stubEnv('WE_RESOURCE_CUTOVER', 'shadow'); vi.stubEnv('WE_TEST_HOST_LOAD1', '0'); });
// admission-no-fail-open — hermetic: the admission policy's platform layer never reads the operator's real file.
beforeEach(() => { vi.stubEnv('WE_PLATFORM_PREFERENCES', join(tmpdir(), 'heavy-admission-test-no-such-platform-preferences.json')); });
afterEach(() => vi.unstubAllEnvs());

describe('load admission shadow observation', () => {
  it.each([63, 3])('preserves the complete decision at load %s', (load1) => {
    const now = new Date('2026-10-09T12:00:00Z');
    writeFileSync(join(lockRoot, `${utcDayKey(now)}.jsonl`),
      metricLine('host.cpu.load1', load1, now.toISOString()) + metricLine('host.cpu.count', 12, now.toISOString()));
    const options = { env: {}, root: lockRoot, now };
    const baseline = resolveLoadAdmission({ ...options, shadow: () => {} });
    expect(baseline.held).toBe(load1 === 63);
    for (const kind of [undefined, 'review']) {
      const shadow = vi.fn(() => ({ verdict: baseline.held ? 'admit' : 'hold' }));
      expect(JSON.stringify(resolveLoadAdmission({ ...options, kind, shadow }))).toBe(JSON.stringify(baseline));
      expect(shadow).toHaveBeenCalledTimes(1);
      expect(shadow).toHaveBeenCalledWith({
        gate: 'heavy-admission.load-status', kind: kind ?? 'build',
        oldVerdict: baseline.held ? 'hold' : 'admit',
        oldReason: baseline.reason ?? `admitted (idle ${baseline.idlePct}%, load1 ${baseline.load1})`, env: options.env,
      });
    }
    expect(resolveLoadAdmission({ ...options, shadow: () => { throw Error('observer failed'); } })).toEqual(baseline);
  });

  it.each([{ [LOAD_ADMISSION_SWITCH_ENV]: 'off' }, { CI: 'true' }])('does not observe bypassed admission: %j', (env) => {
    const shadow = vi.fn();
    resolveLoadAdmission({ env, shadow });
    expect(shadow).not.toHaveBeenCalled();
  });

  it.each([undefined, 'review'])('keeps CLI JSON clean and sends kind %s only to the shadow log', (kind) => {
    const args = [CLI, 'load-status', '--json', `--load-root=${lockRoot}`];
    if (kind) args.push(`--kind=${kind}`);
    const env = { ...process.env, CI: '', [LOAD_ADMISSION_SWITCH_ENV]: 'on', WE_COORDINATION_ROOT: lockRoot };
    const baseline = spawnSync(process.execPath, args, { encoding: 'utf8', env });
    const observed = spawnSync(process.execPath, args, { encoding: 'utf8', env: { ...env, WE_RESOURCE_SHADOW: 'on' } });
    expect(observed.status).toBe(0);
    expect(observed.stdout).toBe(baseline.stdout);
    expect(JSON.parse(observed.stdout).held).toBe(false);
    expect(observed.stderr).toContain(`resource-shadow gate=heavy-admission.load-status kind=${kind ?? 'build'}`);
    expect(existsSync(join(lockRoot, 'resource', 'shadow.jsonl'))).toBe(false);
  });
});

describe('x6nuodj — load admission decided by admit() (enforce)', () => {
  const at = new Date('2026-10-09T12:00:00Z');
  const seed = (load1) => writeFileSync(join(lockRoot, `${utcDayKey(at)}.jsonl`),
    metricLine('host.cpu.load1', load1, at.toISOString()) + metricLine('host.cpu.count', 12, at.toISOString()));
  it('a high load average the legacy rule holds is admitted when admit() admits (CPU idle healthy)', () => {
    seed(63);
    const admitFn = vi.fn(() => ({ verdict: 'admit', reason: 'cpu idle 40% ≥ 15%', snapshotAge: 4, unknown: false }));
    const d = resolveLoadAdmission({ env: {}, root: lockRoot, now: at, shadow: () => undefined, admitFn, mode: 'enforce' });
    expect(admitFn).toHaveBeenCalledWith(expect.objectContaining({ kind: 'build' }));
    expect(d).toMatchObject({ held: false, load1: 63, resourceAdmission: { verdict: 'admit', decidedBy: 'admit', legacyHeld: true, snapshotAge: 4 } });
    expect(d.reason).toBeUndefined();
  });
  it('a quiet legacy reading is held when admit() holds (stale snapshot = hold a heavy kind)', () => {
    seed(3);
    const admitFn = () => ({ verdict: 'hold', reason: 'snapshot-stale (age 300s)', snapshotAge: 300, unknown: true });
    const d = resolveLoadAdmission({ env: {}, root: lockRoot, now: at, kind: 'review', shadow: () => undefined, admitFn, mode: 'enforce' });
    expect(d).toMatchObject({ held: true, reason: 'resource-admission: hold — snapshot-stale (age 300s)', resourceAdmission: { unknown: true, legacyHeld: false } });
  });
  it('the shadow decision itself is used when the observer returns one (one admit() call per tick)', () => {
    seed(63);
    const admitFn = vi.fn();
    const shadow = vi.fn(() => ({ verdict: 'wait', reason: 'cpu idle 9% < 15%', snapshotAge: 2, unknown: false }));
    expect(resolveLoadAdmission({ env: {}, root: lockRoot, now: at, shadow, admitFn, mode: 'enforce' }).held).toBe(true);
    expect(admitFn).not.toHaveBeenCalled();
  });
  it('R559 gate-error: shadow and admit() both unavailable in enforce mode HOLD (no-sample must not admit)', () => {
    const boom = () => { throw Error('shared decision unavailable'); };
    const nonexistent = join(lockRoot, 'nonexistent-red-team-6401');
    const d = resolveLoadAdmission({ env: {}, root: nonexistent, now: at, shadow: boom, admitFn: boom, mode: 'enforce' });
    expect(d).toMatchObject({ held: true, reason: 'resource-admission: gate-error: shared decision unavailable',
      resourceAdmission: { verdict: 'hold', decidedBy: 'legacy' } });
    // shadow mode keeps the telemetry rule deciding (no gate-error refusal there)
    expect(resolveLoadAdmission({ env: {}, root: nonexistent, now: at, shadow: boom, admitFn: boom, mode: 'shadow' }).held).toBe(false);
  });
  it('the off / CI bypasses stay bypasses', () => {
    const admitFn = vi.fn();
    expect(resolveLoadAdmission({ env: { [LOAD_ADMISSION_SWITCH_ENV]: 'off' }, admitFn, mode: 'enforce' })).toMatchObject({ held: false, bypassed: 'off' });
    expect(admitFn).not.toHaveBeenCalled();
  });
});

const T0 = Date.parse('2026-09-03T12:00:00.000Z');
const iso = (ms) => new Date(ms).toISOString();

let lockRoot;
beforeEach(() => { lockRoot = mkdtempSync(join(tmpdir(), 'heavy-admission-test-')); });
afterEach(() => { rmSync(lockRoot, { recursive: true, force: true }); });

describe('daemon scratch pool resolution (GUARD)', () => {
  it('a temp-dir repo resolves the own-checkout pool', () => {
    const ownCheckout = join(lockRoot, 'workspace', '.lanes', 'web-everything', 'lane-1');
    const pool = join(lockRoot, 'workspace', '.lanes');
    const exists = vi.fn(path => path === pool);
    expect(admissionLockRoot(join(lockRoot, 'scratch', 'repo'), {}, { ownCheckout, exists }))
      .toBe(join(pool, '.admission', 'heavy'));
    expect(exists.mock.calls.map(([path]) => path)).toEqual([join(lockRoot, 'scratch', '.lanes'), pool]);
  });

  it('does not use the own-checkout pool under test or over an explicit pool', () => {
    const ownCheckout = join(lockRoot, 'workspace', '.lanes', 'web-everything', 'lane-1');
    const repo = join(lockRoot, 'scratch', 'repo'), exists = vi.fn(() => true);
    expect(admissionLockRoot(repo, { VITEST: 'true' }, { ownCheckout, exists }))
      .toBe(join(lockRoot, 'scratch', '.lanes', '.admission', 'heavy'));
    expect(admissionLockRoot(repo, { LANE_POOL_ROOT: join(lockRoot, 'private-pool') }, { ownCheckout, exists }))
      .toBe(join(lockRoot, 'private-pool', '.admission', 'heavy'));
    expect(exists).not.toHaveBeenCalled();
  });
});

describe('CLI relative --repo', () => {
  it('resolves the repo before deriving the shared admission root and owner', () => {
    const repo = join(lockRoot, '.lanes', 'test-pool', 'lane-1');
    mkdirSync(repo, { recursive: true });
    const env = { ...process.env };
    delete env.LANE_POOL_ROOT;
    execFileSync(process.execPath, [
      CLI,
      'acquire', '--repo=.', '--cap=1', '--json',
    ], { cwd: repo, env, encoding: 'utf8' });
    const held = heldSlots({ lockRoot: join(lockRoot, '.lanes', '.admission', 'heavy'), cap: 1 });
    expect(held).toHaveLength(1);
    expect(held[0].owner).toBe(realpathSync(repo));
  });
});

describe('resolveCap — env override (private pools only), clamped sane', () => {
  // Hermetic (live 2026-10-21): without this the platform layer is the host's real ~/.claude/platform-preferences.json,
  // so an operator setting `heavyAdmission.cap` turned every verify on that host red. A missing file = no platform layer.
  const NO_PREFS = { WE_PLATFORM_PREFERENCES: join(tmpdir(), `we-no-platform-prefs-${process.pid}.json`) };
  const priv = (cap) => ({ ...NO_PREFS, LANE_POOL_ROOT: '/tmp/private-pool', WE_HEAVY_ADMISSION_CAP: cap });
  it('defaults when unset', () => expect(resolveCap({ ...NO_PREFS })).toBe(DEFAULT_ADMISSION_CAP));
  it('reads WE_HEAVY_ADMISSION_CAP for a private pool', () => expect(resolveCap(priv('5'))).toBe(5));
  it('ignores WE_HEAVY_ADMISSION_CAP on the shared host pool', () => expect(resolveCap({ ...NO_PREFS, WE_HEAVY_ADMISSION_CAP: '5' })).toBe(DEFAULT_ADMISSION_CAP));
  it('falls back on a non-finite or sub-1 value', () => {
    expect(resolveCap(priv('nope'))).toBe(DEFAULT_ADMISSION_CAP);
    expect(resolveCap(priv('0'))).toBe(DEFAULT_ADMISSION_CAP);
  });
});

describe('resolveTimeoutMs — env override, clamped sane (the doc/impl mismatch this fix closes)', () => {
  it('defaults when unset', () => expect(resolveTimeoutMs({})).toBe(DEFAULT_TIMEOUT_MS));
  it('reads WE_HEAVY_ADMISSION_TIMEOUT_MS', () => expect(resolveTimeoutMs({ WE_HEAVY_ADMISSION_TIMEOUT_MS: '5000' })).toBe(5000));
  it('falls back on a non-finite or sub-1000ms value', () => {
    expect(resolveTimeoutMs({ WE_HEAVY_ADMISSION_TIMEOUT_MS: 'nope' })).toBe(DEFAULT_TIMEOUT_MS);
    expect(resolveTimeoutMs({ WE_HEAVY_ADMISSION_TIMEOUT_MS: '0' })).toBe(DEFAULT_TIMEOUT_MS);
  });
});

describe('resolveCeilingMs — the xhlriy2 hard give-up ceiling, env override, clamped sane', () => {
  it('defaults to 120 minutes when unset', () => {
    expect(resolveCeilingMs({})).toBe(DEFAULT_ADMISSION_CEILING_MS);
    expect(DEFAULT_ADMISSION_CEILING_MS).toBe(120 * 60_000);
  });
  it('reads WE_HEAVY_ADMISSION_CEILING_MS', () => expect(resolveCeilingMs({ WE_HEAVY_ADMISSION_CEILING_MS: '9000' })).toBe(9000));
  it('falls back on a non-finite or sub-1000ms value', () => {
    expect(resolveCeilingMs({ WE_HEAVY_ADMISSION_CEILING_MS: 'nope' })).toBe(DEFAULT_ADMISSION_CEILING_MS);
    expect(resolveCeilingMs({ WE_HEAVY_ADMISSION_CEILING_MS: '0' })).toBe(DEFAULT_ADMISSION_CEILING_MS);
  });
});

describe('isAdmissionOff — the WE_HEAVY_ADMISSION=off escape hatch', () => {
  it('is off for off/0/false/no, case-insensitively', () => {
    for (const v of ['off', 'OFF', '0', 'false', 'FALSE', 'no', 'No']) {
      expect(isAdmissionOff({ [ADMISSION_SWITCH_ENV]: v })).toBe(true);
    }
  });
  it('is on (not off) when unset or set to anything else', () => {
    expect(isAdmissionOff({})).toBe(false);
    expect(isAdmissionOff({ [ADMISSION_SWITCH_ENV]: 'on' })).toBe(false);
    expect(isAdmissionOff({ [ADMISSION_SWITCH_ENV]: '1' })).toBe(false);
  });
});

describe('tryAcquireSlot / releaseOwnedSlot / heldSlots — cap independent slots, each an ordinary file-lock', () => {
  it('admits up to cap concurrent owners, then refuses a (cap+1)th', () => {
    const cap = 2;
    const a = tryAcquireSlot({ lockRoot, cap, owner: 'A', nowMs: T0, nowIso: iso(T0) });
    const b = tryAcquireSlot({ lockRoot, cap, owner: 'B', nowMs: T0, nowIso: iso(T0) });
    const c = tryAcquireSlot({ lockRoot, cap, owner: 'C', nowMs: T0, nowIso: iso(T0) });
    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    expect(new Set([a.slot, b.slot]).size).toBe(2); // distinct slots
    expect(c.ok).toBe(false);
    expect(heldSlots({ lockRoot, cap })).toHaveLength(2);
  });

  it('release frees the slot for a new owner', () => {
    const cap = 1;
    const a = tryAcquireSlot({ lockRoot, cap, owner: 'A', nowMs: T0, nowIso: iso(T0) });
    expect(a.ok).toBe(true);
    expect(tryAcquireSlot({ lockRoot, cap, owner: 'B', nowMs: T0, nowIso: iso(T0) }).ok).toBe(false);
    releaseOwnedSlot({ lockRoot, cap, owner: 'A' });
    expect(heldSlots({ lockRoot, cap })).toHaveLength(0);
    expect(tryAcquireSlot({ lockRoot, cap, owner: 'B', nowMs: T0, nowIso: iso(T0) }).ok).toBe(true);
  });

  it('releaseOwnedSlot with no fastSlots still scans the CALLER\'s whole cap, even one larger than the policy span (gh-throttle\'s cap-6 pool)', () => {
    const cap = 8; // well above the default policy span (cap 2 + 1 fast slot)
    const owners = Array.from({ length: cap }, (_, i) => `O${i}`);
    const got = owners.map((owner) => tryAcquireSlot({ lockRoot, cap, owner, nowMs: T0, nowIso: iso(T0), pid: process.pid }));
    expect(got.every((g) => g.ok)).toBe(true);
    // The owner that won the LAST slot is released by a caller that passes no fastSlots.
    const last = got[cap - 1];
    expect(last.slot).toBe(cap - 1);
    expect(releaseOwnedSlot({ lockRoot, cap, owner: owners[cap - 1] })).toEqual({ released: true, slot: cap - 1 });
    expect(heldSlots({ lockRoot, cap })).toHaveLength(cap - 1);
  });

  it('re-acquiring your own held slot is a no-op success (heartbeat refresh), not a second slot', () => {
    const cap = 1;
    tryAcquireSlot({ lockRoot, cap, owner: 'A', nowMs: T0, nowIso: iso(T0) });
    const again = tryAcquireSlot({ lockRoot, cap, owner: 'A', nowMs: T0 + 1000, nowIso: iso(T0 + 1000) });
    expect(again.ok).toBe(true);
    expect(heldSlots({ lockRoot, cap })).toHaveLength(1);
  });

  it('reclaims a slot whose lease has expired (stale-owner TTL floor, inherited from file-locks.mjs)', () => {
    const cap = 1;
    tryAcquireSlot({ lockRoot, cap, owner: 'A', nowMs: T0, nowIso: iso(T0) });
    const wayLater = T0 + (ADMISSION_LEASE_MINUTES + 5) * 60_000; // comfortably past the admission-specific lease
    const r = tryAcquireSlot({ lockRoot, cap, owner: 'B', nowMs: wayLater, nowIso: iso(wayLater) });
    expect(r.ok).toBe(true);
    expect(heldSlots({ lockRoot, cap })[0].owner).toBe('B');
  });

  it('does NOT reclaim a still-alive holder before its (deliberately long) lease expires — the fix for a false reclaim mid-gate', () => {
    const cap = 1;
    tryAcquireSlot({ lockRoot, cap, owner: 'A', nowMs: T0, nowIso: iso(T0) });
    // Past file-locks.mjs's general-purpose 15-minute default, but well inside ADMISSION_LEASE_MINUTES (60) —
    // a real test:unit + check:standards run can legitimately exceed 15 minutes; it must not be reclaimed.
    const midGate = T0 + 20 * 60_000;
    const r = tryAcquireSlot({ lockRoot, cap, owner: 'B', nowMs: midGate, nowIso: iso(midGate) });
    expect(r.ok).toBe(false);
    expect(heldSlots({ lockRoot, cap })[0].owner).toBe('A');
  });

  it('reclaims a provably-dead same-machine holder immediately via the PID fast path, ignoring the long TTL', () => {
    const cap = 1;
    // A pid that cannot exist (kill(pid,0) throws ESRCH) — simulates a crashed holder.
    const deadPid = 999999;
    tryAcquireSlot({ lockRoot, cap, owner: 'A', nowMs: T0, nowIso: iso(T0), pid: deadPid });
    const soonAfter = T0 + 1000; // well within the 60-minute lease — only the PID fast path can reclaim this
    const r = tryAcquireSlot({ lockRoot, cap, owner: 'B', nowMs: soonAfter, nowIso: iso(soonAfter) });
    expect(r.ok).toBe(true);
    expect(heldSlots({ lockRoot, cap })[0].owner).toBe('B');
  });

  it('does NOT fast-path-reclaim a slot held by a live pid, even well before the TTL', () => {
    const cap = 1;
    // process.ppid (this test's parent process) is a real, distinct, verifiably-alive pid — probing it must
    // report 'alive', not 'dead', and must NOT skip via the self-pid guard the way process.pid would.
    tryAcquireSlot({ lockRoot, cap, owner: 'A', nowMs: T0, nowIso: iso(T0), pid: process.ppid });
    const soonAfter = T0 + 1000;
    const r = tryAcquireSlot({ lockRoot, cap, owner: 'B', nowMs: soonAfter, nowIso: iso(soonAfter) });
    expect(r.ok).toBe(false);
  });

  it('forwards its own computed selfPid — not the raw omitted pid parameter — into the stored lock entry (#3679)', () => {
    const cap = 1;
    tryAcquireSlot({ lockRoot, cap, owner: 'A', nowMs: T0, nowIso: iso(T0) }); // pid intentionally omitted
    const entry = readLockEntry(lockRoot, slotPath(0));
    expect(entry.pid).toBe(process.pid); // BUG forwarded the raw (defaulted-null) `pid` param, so entry.pid was `null`
  });

  it('release is idempotent for an owner holding nothing', () => {
    expect(releaseOwnedSlot({ lockRoot, cap: 2, owner: 'nobody' })).toEqual({ released: false, slot: null });
  });

  it('slotPath is stable and distinct per index', () => {
    expect(slotPath(0)).toBe('slot-0');
    expect(slotPath(1)).not.toBe(slotPath(0));
  });
});

describe('admission reclaim remains within the granted pool', () => {
  it.each(['heavy', 'remote', 'gh'])('tryAcquireSlot reclaim under parent-denied rename: %s', pool => {
    const root = join(lockRoot, '.admission', pool);
    const owner = join(lockRoot, 'lane', 'new');
    // Matching injected PIDs skip host liveness IO; the expired lease decides reclamation.
    expect(acquireLockDir(root, slotPath(0), makeLockEntry('old', slotPath(0), iso(T0), 71))).toBe(true);
    const now = T0 + (ADMISSION_LEASE_MINUTES + 1) * 60_000;
    const rename = vi.fn((source, destination) => {
      if (dirname(destination) !== join(root, '.gone')) throw Object.assign(new Error('parent denied'), { code: 'EPERM' });
      renameSync(source, destination);
    });
    expect(tryAcquireSlot({ lockRoot: root, cap: 1, owner, nowMs: now, nowIso: iso(now), pid: 71, fsDeps: { rename } }))
      .toMatchObject({ ok: true, slot: 0 });
    expect(rename).toHaveBeenCalledTimes(1);
    expect(readLockEntry(root, slotPath(0)).owner).toBe(owner);
    expect(readdirSync(join(lockRoot, '.admission'))).toEqual([pool]);
    expect(readdirSync(join(root, '.gone'))).toEqual([]);
  });

  it('tryAcquireSlot forces tombDir over caller fsDeps', () => {
    const root = join(lockRoot, 'heavy');
    const callerTombDir = join(lockRoot, 'caller-tombs');
    expect(acquireLockDir(root, slotPath(0), makeLockEntry('old', slotPath(0), iso(T0), 71))).toBe(true);
    const now = T0 + (ADMISSION_LEASE_MINUTES + 1) * 60_000;
    const rename = vi.fn((source, destination) => {
      expect(dirname(destination)).toBe(join(root, '.gone'));
      renameSync(source, destination);
    });
    expect(tryAcquireSlot({ lockRoot: root, cap: 1, owner: 'new', nowMs: now, nowIso: iso(now), pid: 71,
      fsDeps: { tombDir: callerTombDir, rename } })).toMatchObject({ ok: true });
    expect(rename).toHaveBeenCalledTimes(1);
    expect(existsSync(callerTombDir)).toBe(false);
    expect(readdirSync(lockRoot)).toEqual(['heavy']);
    expect(readdirSync(join(root, '.gone'))).toEqual([]);
    expect(readLockEntry(root, slotPath(0)).owner).toBe('new');
  });
});

describe('#3383 live incident — slot reentrancy is keyed by REAL PROCESS IDENTITY, not the owner string alone', () => {
  // `owner` here is a LANE PATH (matches verify-lane.mjs's real call site: `owner: REPO`) — deliberately the
  // SAME string for two genuinely different real processes verifying the same lane back-to-back (a conveyor
  // auto-verify racing a manual re-verify, the confirmed live incident). `process.ppid` stands in for the
  // second process's pid — a real, distinct, verifiably-alive pid (the same trick this file's own
  // `probeSlotHolderLiveness` tests already use), so the liveness probe genuinely reports 'alive', not
  // 'dead' — proving this is NOT just the already-covered dead-pid-reclaim path.
  const SAME_LANE_PATH = '/Users/x/workspace/.lanes/web-everything/lane-34';

  it('omitting pid records the real process identity, including on same-owner re-acquisition', () => {
    const cap = 2;
    const first = tryAcquireSlot({ lockRoot, cap, owner: SAME_LANE_PATH, nowMs: T0, nowIso: iso(T0) });
    expect(first.ok).toBe(true);
    expect(heldSlots({ lockRoot, cap })[0].pid).toBe(process.pid);
    const again = tryAcquireSlot({ lockRoot, cap, owner: SAME_LANE_PATH, nowMs: T0 + 1000, nowIso: iso(T0 + 1000) });
    expect(again.ok).toBe(true);
    expect(again.slot).toBe(first.slot); // both omitted-pid calls belong to THIS real process
    const held = heldSlots({ lockRoot, cap });
    expect(held).toHaveLength(1);
    expect(held[0].pid).toBe(process.pid);
  });

  it('BEFORE this fix, two different alive processes under the same owner string would have shared one slot — now the second genuinely different process takes a real SECOND slot', () => {
    const cap = 2;
    const a = tryAcquireSlot({ lockRoot, cap, owner: SAME_LANE_PATH, nowMs: T0, nowIso: iso(T0), pid: process.pid });
    const b = tryAcquireSlot({ lockRoot, cap, owner: SAME_LANE_PATH, nowMs: T0 + 1000, nowIso: iso(T0 + 1000), pid: process.ppid });
    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    expect(b.slot).not.toBe(a.slot); // a REAL second slot, never the "already mine" fast path
    expect(heldSlots({ lockRoot, cap })).toHaveLength(2); // status now correctly counts BOTH real holders
  });

  it('a genuinely different, still-alive process under the same owner string is BLOCKED (not reclaimed) once the cap is exhausted', () => {
    const cap = 1;
    tryAcquireSlot({ lockRoot, cap, owner: SAME_LANE_PATH, nowMs: T0, nowIso: iso(T0), pid: process.pid });
    const soonAfter = T0 + 1000; // well within the lease — must be BLOCKED, not fast-pathed or reclaimed
    const r = tryAcquireSlot({ lockRoot, cap, owner: SAME_LANE_PATH, nowMs: soonAfter, nowIso: iso(soonAfter), pid: process.ppid });
    expect(r.ok).toBe(false);
    expect(heldSlots({ lockRoot, cap })).toHaveLength(1);
  });

  it('the SAME process re-acquiring its own already-held slot under this owner string still fast-paths as "own" (heartbeat refresh) — the legitimate case this fix must not break', () => {
    const cap = 1;
    const first = tryAcquireSlot({ lockRoot, cap, owner: SAME_LANE_PATH, nowMs: T0, nowIso: iso(T0), pid: process.pid });
    const again = tryAcquireSlot({ lockRoot, cap, owner: SAME_LANE_PATH, nowMs: T0 + 1000, nowIso: iso(T0 + 1000), pid: process.pid });
    expect(again.ok).toBe(true);
    expect(again.slot).toBe(first.slot);
    expect(heldSlots({ lockRoot, cap })).toHaveLength(1); // still just one real holder
  });

  it('a same-owner-string holder that is provably DEAD is still reclaimed immediately (the PID fast path survives this fix)', () => {
    const cap = 1;
    const deadPid = 999999; // kill(pid,0) throws ESRCH — cannot exist
    tryAcquireSlot({ lockRoot, cap, owner: SAME_LANE_PATH, nowMs: T0, nowIso: iso(T0), pid: deadPid });
    const soonAfter = T0 + 1000;
    const r = tryAcquireSlot({ lockRoot, cap, owner: SAME_LANE_PATH, nowMs: soonAfter, nowIso: iso(soonAfter), pid: process.pid });
    expect(r.ok).toBe(true);
    expect(heldSlots({ lockRoot, cap })[0].pid).toBe(process.pid);
  });

  it('releaseOwnedSlot releases the CALLING process\'s own slot, never a sibling process\'s slot held under the same owner string', () => {
    const cap = 2;
    const a = tryAcquireSlot({ lockRoot, cap, owner: SAME_LANE_PATH, nowMs: T0, nowIso: iso(T0), pid: process.pid });
    const b = tryAcquireSlot({ lockRoot, cap, owner: SAME_LANE_PATH, nowMs: T0 + 1000, nowIso: iso(T0 + 1000), pid: process.ppid });
    // Process A releases (as itself) — must free ITS OWN slot, not B's.
    const rel = releaseOwnedSlot({ lockRoot, cap, owner: SAME_LANE_PATH, pid: process.pid });
    expect(rel).toEqual({ released: true, slot: a.slot });
    const held = heldSlots({ lockRoot, cap });
    expect(held).toHaveLength(1);
    expect(held[0].pid).toBe(process.ppid); // B's slot is untouched
    void b;
  });

  it('releaseOwnedSlot never grabs a DIFFERENT real pid\'s slot as a fallback — a pid that matches nothing releases nothing', () => {
    const cap = 1;
    tryAcquireSlot({ lockRoot, cap, owner: SAME_LANE_PATH, nowMs: T0, nowIso: iso(T0), pid: process.ppid }); // B's real slot
    // A THIRD, different real pid (our own) tries to release "its" slot — it holds none; must be a no-op,
    // never mistakenly free B's still-live slot.
    const rel = releaseOwnedSlot({ lockRoot, cap, owner: SAME_LANE_PATH, pid: process.pid });
    expect(rel).toEqual({ released: false, slot: null });
    expect(heldSlots({ lockRoot, cap })).toHaveLength(1); // B's slot is untouched
  });

  it('releaseOwnedSlot with pid:null (the CLI\'s manual/operator escape hatch) keeps the old owner-only match — releases the FIRST owner-matching slot regardless of pid', () => {
    const cap = 2;
    tryAcquireSlot({ lockRoot, cap, owner: SAME_LANE_PATH, nowMs: T0, nowIso: iso(T0), pid: process.pid });
    tryAcquireSlot({ lockRoot, cap, owner: SAME_LANE_PATH, nowMs: T0 + 1000, nowIso: iso(T0 + 1000), pid: process.ppid });
    const rel = releaseOwnedSlot({ lockRoot, cap, owner: SAME_LANE_PATH, pid: null });
    expect(rel.released).toBe(true); // some owner-matching slot was freed — the deliberate loose fallback
    expect(heldSlots({ lockRoot, cap })).toHaveLength(1);
  });
});

describe('probeSlotHolderLiveness — the PID fast path in isolation', () => {
  it.each([['Z', 'dead'], ['X', 'dead'], ['S', 'alive']])('reads state %s after a comm containing parentheses as %s', (state, verdict) => {
    const readStat = vi.fn(() => `123 (holder (with) spaces)) ${state} 1 2 3`);
    expect(probeSlotHolderLiveness(process.ppid, process.pid, readStat)).toBe(verdict);
    expect(readStat).toHaveBeenCalledWith(process.ppid);
  });
  it('keeps a holder alive when its stat file is unreadable', () => {
    expect(probeSlotHolderLiveness(process.ppid, process.pid, () => { throw new Error('unreadable'); })).toBe('alive');
  });
  it('reports ESRCH as dead without reading stat', () => {
    const kill = vi.spyOn(process, 'kill').mockImplementation(() => { throw Object.assign(new Error('gone'), {code:'ESRCH'}); });
    const readStat = vi.fn();
    try {
      expect(probeSlotHolderLiveness(process.ppid, process.pid, readStat)).toBe('dead');
      expect(readStat).not.toHaveBeenCalled();
    } finally { kill.mockRestore(); }
  });
  it.skipIf(process.platform !== 'linux')('reports a real unreaped zombie as dead despite successful kill-0', async () => {
    const childSource = "require('node:fs').writeSync(1, String(process.pid));";
    const holder = spawn(process.execPath, ['-e', `
      require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(childSource)}], {stdio:['ignore',1,'ignore']});
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2000);
    `], {stdio:['ignore','pipe','pipe']});
    const exited = new Promise(resolve => holder.once('close', resolve));
    try {
      const pid = await new Promise((resolve, reject) => {
        holder.once('error', reject);
        holder.stdout.once('data', chunk => resolve(Number(chunk.toString())));
      });
      await new Promise(resolve => setTimeout(resolve, 250));
      expect(readFileSync(`/proc/${pid}/stat`, 'utf8')).toMatch(/\) Z /);
      expect(() => process.kill(pid, 0)).not.toThrow();
      expect(probeSlotHolderLiveness(pid, process.pid)).toBe('dead');
    } finally { await exited; }
  });
  it('reports dead for a pid that cannot exist', () => {
    expect(probeSlotHolderLiveness(999999, process.pid)).toBe('dead');
  });
  it('reports alive for a real, distinct, live pid', () => {
    expect(probeSlotHolderLiveness(process.ppid, process.pid)).toBe('alive');
  });
  it('reports unknown (never accelerates) for a null pid, a non-positive pid, or the caller\'s own pid', () => {
    expect(probeSlotHolderLiveness(null, process.pid)).toBe('unknown');
    expect(probeSlotHolderLiveness(0, process.pid)).toBe('unknown');
    expect(probeSlotHolderLiveness(-1, process.pid)).toBe('unknown');
    expect(probeSlotHolderLiveness(process.pid, process.pid)).toBe('unknown');
  });
});

describe('waiting-intent markers — the observable queue', () => {
  it('markWaiting then listWaiting round-trips; clearWaiting removes it', () => {
    markWaiting({ lockRoot, owner: 'A', lane: '4', num: 99, nowIso: iso(T0) });
    const w = listWaiting(lockRoot);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ owner: 'A', lane: '4', num: 99 });
    clearWaiting({ lockRoot, owner: 'A' });
    expect(listWaiting(lockRoot)).toHaveLength(0);
  });

  it('listWaiting returns empty (never throws) when the waiting dir does not exist yet', () => {
    expect(listWaiting(join(lockRoot, 'never-created'))).toEqual([]);
  });

  it('an owner string with path-unsafe characters (a lane clone path) still yields a legible, safe marker', () => {
    markWaiting({ lockRoot, owner: '/Users/x/workspace/.lanes/web-everything/lane-27', lane: '27', nowIso: iso(T0) });
    const w = listWaiting(lockRoot);
    expect(w).toHaveLength(1);
    expect(w[0].owner).toContain('lane-27');
  });
});

describe('acquireSlotBlocking — polls until free, marks/clears waiting, FAILS OPEN only at the hard ceiling (xhlriy2)', () => {
  it('acquires immediately with zero wait when a slot is free', async () => {
    const r = await acquireSlotBlocking({ lockRoot, cap: 1, owner: 'A', now: () => T0, sleep: async () => {} });
    expect(r).toEqual({ ok: true, slot: 0, timedOut: false, waitedMs: 0 });
    expect(listWaiting(lockRoot)).toHaveLength(0); // never marked waiting — it never needed to
  });

  it('marks waiting while blocked, clears it once a slot frees, and returns the wait duration', async () => {
    tryAcquireSlot({ lockRoot, cap: 1, owner: 'HOLDER', nowMs: T0, nowIso: iso(T0) });
    let clock = T0;
    const now = () => clock;
    let polls = 0;
    const sleep = async (ms) => {
      clock += ms;
      polls += 1;
      if (polls === 2) releaseOwnedSlot({ lockRoot, cap: 1, owner: 'HOLDER' }); // free it on the 2nd poll
    };
    const r = await acquireSlotBlocking({ lockRoot, cap: 1, owner: 'B', lane: '9', pollMs: 1000, now, sleep });
    expect(r.ok).toBe(true);
    expect(r.waitedMs).toBeGreaterThan(0);
    expect(listWaiting(lockRoot)).toHaveLength(0); // cleared on success
  });

  it('keeps polling PAST the old 20-minute DEFAULT_TIMEOUT_MS mark while the holder is still alive — the exact xhlriy2 fix', async () => {
    // 'HOLDER' is recorded under THIS test process's own pid (tryAcquireSlot's pid default), so the waiter's
    // liveness probe against it reports 'unknown' (never provably dead) — it must never be reclaimed by time
    // alone, and the old code's 20-minute elapsed-time give-up must no longer fire here.
    tryAcquireSlot({ lockRoot, cap: 1, owner: 'HOLDER', nowMs: T0, nowIso: iso(T0) });
    let clock = T0;
    const r = await acquireSlotBlocking({
      lockRoot, cap: 1, owner: 'B', pollMs: 60_000, ceilingMs: 40 * 60_000, canDefer: true, // ceiling well past the old timeout
      now: () => clock, sleep: async (ms) => { clock += ms; },
    });
    // Never acquires (the holder never frees or dies) — but must have polled well past DEFAULT_TIMEOUT_MS
    // (20 min) before finally giving up at the 40-minute ceiling, proving it did NOT give up early.
    expect(r).toMatchObject({ ok: false, slot: null, timedOut: true, ceilingHit: true });
    expect(r.waitedMs).toBeGreaterThanOrEqual(40 * 60_000);
    expect(r.waitedMs).toBeGreaterThan(DEFAULT_TIMEOUT_MS);
    expect(listWaiting(lockRoot)).toHaveLength(0); // marker cleared even on give-up (the `finally`)
  });

  it('with onTimeout=run, gives up and reports timedOut/ceilingHit only once the hard ceiling elapses — fails OPEN, never throws, with a loud warning', async () => {
    tryAcquireSlot({ lockRoot, cap: 1, owner: 'HOLDER', nowMs: T0, nowIso: iso(T0) });
    let clock = T0;
    const logs = [];
    const r = await acquireSlotBlocking({
      lockRoot, cap: 1, owner: 'B', pollMs: 1000, ceilingMs: 3000, log: (m) => logs.push(m), canDefer: true, policy: { settings: { ...ADMISSION_POLICY_STANDARD, onTimeout: 'run' }, sources: { onTimeout: 'tool' }, invalid: [], ignored: [] }, 
      now: () => clock, sleep: async (ms) => { clock += ms; },
    });
    expect(r).toMatchObject({ ok: false, slot: null, timedOut: true, ceilingHit: true });
    expect(listWaiting(lockRoot)).toHaveLength(0); // marker cleared even on give-up (the `finally`)
    expect(logs.some((m) => /HARD CEILING/.test(m) && /proceeding unslotted/.test(m))).toBe(true);
  });

  it('logs a periodic "still waiting" line at stillWaitingLogMs cadence while blocked, well before the ceiling', async () => {
    tryAcquireSlot({ lockRoot, cap: 1, owner: 'HOLDER', nowMs: T0, nowIso: iso(T0) });
    let clock = T0;
    let polls = 0;
    const sleep = async (ms) => { clock += ms; polls += 1; if (polls === 5) releaseOwnedSlot({ lockRoot, cap: 1, owner: 'HOLDER' }); };
    const logs = [];
    const r = await acquireSlotBlocking({
      lockRoot, cap: 1, owner: 'B', pollMs: 1000, stillWaitingLogMs: 3000, ceilingMs: 60_000,
      log: (m) => logs.push(m), now: () => clock, sleep,
    });
    expect(r.ok).toBe(true);
    expect(logs.some((m) => /still waiting/.test(m))).toBe(true);
    expect(logs.some((m) => /HARD CEILING/.test(m))).toBe(false); // never hit the ceiling
  });

  it('a provably-dead holder is reclaimed immediately (a REAL slot, not "proceeding unslotted") — the mechanism the ceiling never needs to engage for a dead holder', async () => {
    const deadPid = 999999; // kill(pid,0) throws ESRCH — cannot exist
    tryAcquireSlot({ lockRoot, cap: 1, owner: 'HOLDER', nowMs: T0, nowIso: iso(T0), pid: deadPid });
    let clock = T0;
    const r = await acquireSlotBlocking({
      lockRoot, cap: 1, owner: 'B', pollMs: 1000, ceilingMs: 60_000,
      now: () => clock, sleep: async (ms) => { clock += ms; },
    });
    expect(r).toMatchObject({ ok: true }); // a REAL slot, reclaimed — never "unslotted"
    expect(heldSlots({ lockRoot, cap: 1 })[0].owner).toBe('B');
  });

  it('WE_HEAVY_ADMISSION=off is a pure pass-through — returns unslotted immediately, never touches the lock root or a waiting marker', async () => {
    tryAcquireSlot({ lockRoot, cap: 1, owner: 'HOLDER', nowMs: T0, nowIso: iso(T0) });
    const sleep = async () => { throw new Error('must never poll/sleep when disabled'); };
    const r = await acquireSlotBlocking({
      lockRoot, cap: 1, owner: 'B', now: () => T0, sleep, env: { [ADMISSION_SWITCH_ENV]: 'off' },
    });
    expect(r).toEqual({ ok: false, slot: null, timedOut: false, disabled: true, waitedMs: 0 });
    expect(listWaiting(lockRoot)).toHaveLength(0); // never marked waiting
  });
});

describe('isOldestLiveWaiter — the #3383 (card xb0iuxq) FCFS ranking, ignoring stale/dead waiters', () => {
  it('a solo caller with no other live marker is always "oldest"', () => {
    expect(isOldestLiveWaiter({ lockRoot, owner: 'A', nowMs: T0 })).toBe(true);
  });

  it('the earliest requestedAt among LIVE markers wins, regardless of listing order', () => {
    markWaiting({ lockRoot, owner: 'LATE', nowIso: iso(T0 + 20_000) });
    markWaiting({ lockRoot, owner: 'EARLY', nowIso: iso(T0) });
    expect(isOldestLiveWaiter({ lockRoot, owner: 'EARLY', nowMs: T0 + 20_000 })).toBe(true);
    expect(isOldestLiveWaiter({ lockRoot, owner: 'LATE', nowMs: T0 + 20_000 })).toBe(false);
  });

  it('a STALE/DEAD marker is ignored for ranking — a live newer waiter still counts as oldest', () => {
    const deadPid = 999999; // kill(pid,0) → ESRCH, provably dead
    // A marker older than the TTL, on this host, with a provably-dead pid — classifyWaiter would reap it.
    markWaiting({ lockRoot, owner: 'GHOST', nowIso: iso(T0), pid: deadPid });
    markWaiting({ lockRoot, owner: 'REAL', nowIso: iso(T0 + 10_000) });
    const nowMs = T0 + (WAITING_TTL_MINUTES + 5) * 60_000; // well past the TTL
    expect(isOldestLiveWaiter({ lockRoot, owner: 'GHOST', nowMs })).toBe(false); // dead debris never wins
    expect(isOldestLiveWaiter({ lockRoot, owner: 'REAL', nowMs })).toBe(true); // the only genuinely live waiter
  });

  // PR #2692 review finding: classifyWaiter's "fresh ⇒ never reap" shortcut skips the pid probe while the
  // marker is younger than the TTL, so a waiter that crashed moments after marking would otherwise block
  // every live waiter from a FREE slot for up to WAITING_TTL_MINUTES.
  it('a FRESH marker whose own pid is provably dead is ignored for ranking (no 30-minute freeze)', () => {
    markWaiting({ lockRoot, owner: 'CRASHED', nowIso: iso(T0), pid: 4141 });
    markWaiting({ lockRoot, owner: 'REAL', nowIso: iso(T0 + 10_000), pid: 4242 });
    const nowMs = T0 + 5 * 60_000; // well INSIDE the TTL window
    const seams = { pidLiveness: (pid) => (pid === 4141 ? 'dead' : 'alive') };
    expect(isOldestLiveWaiter({ lockRoot, owner: 'CRASHED', nowMs, ...seams })).toBe(false);
    expect(isOldestLiveWaiter({ lockRoot, owner: 'REAL', nowMs, ...seams })).toBe(true);
  });

  it('a FRESH marker whose pid is alive, unknown, or on another host still ranks first (FCFS kept)', () => {
    markWaiting({ lockRoot, owner: 'ALIVE', nowIso: iso(T0), pid: 4242 });
    markWaiting({ lockRoot, owner: 'REAL', nowIso: iso(T0 + 10_000) });
    const nowMs = T0 + 5 * 60_000;
    for (const live of ['alive', 'unknown']) {
      const seams = { pidLiveness: () => live };
      expect(isOldestLiveWaiter({ lockRoot, owner: 'REAL', nowMs, ...seams })).toBe(false);
      expect(isOldestLiveWaiter({ lockRoot, owner: 'ALIVE', nowMs, ...seams })).toBe(true);
    }
    // A dead verdict for a pid recorded on a DIFFERENT host proves nothing about that host's process.
    const other = { pidLiveness: () => 'dead', host: 'not-the-marker-host' };
    expect(isOldestLiveWaiter({ lockRoot, owner: 'ALIVE', nowMs, ...other })).toBe(true);
  });

  it('acquireSlotBlocking: a fresh crashed waiter never stops a live caller from winning a FREE slot', async () => {
    // A real child that has already exited and been reaped — a pid provably dead on any platform.
    const deadPid = spawnSync(process.execPath, ['-e', '']).pid;
    markWaiting({ lockRoot, owner: 'CRASHED', nowIso: iso(T0), pid: deadPid });
    let t = T0 + 60_000;
    const r = await acquireSlotBlocking({ hostAdmission: () => ({ admitted: true }),
      lockRoot, cap: 1, owner: 'REAL', pollMs: 2_000, ceilingMs: 10 * 60_000,
      now: () => t, sleep: async (ms) => { t += ms; }, log: () => {}, env: {},
    });
    expect(r).toMatchObject({ ok: true, slot: 0, waitedMs: 0 });
  });

  it('ties on identical requestedAt break deterministically on owner name', () => {
    markWaiting({ lockRoot, owner: 'B', nowIso: iso(T0) });
    markWaiting({ lockRoot, owner: 'A', nowIso: iso(T0) });
    expect(isOldestLiveWaiter({ lockRoot, owner: 'A', nowMs: T0 })).toBe(true);
    expect(isOldestLiveWaiter({ lockRoot, owner: 'B', nowMs: T0 })).toBe(false);
  });
});

describe('admissionStatus — the shape tick-core.mjs reads', () => {
  it('reports cap, held/free counts, and live waiting entries', () => {
    tryAcquireSlot({ lockRoot, cap: 2, owner: 'A', nowMs: T0, nowIso: iso(T0) });
    markWaiting({ lockRoot, owner: 'B', lane: '5', nowIso: iso(T0) });
    const s = admissionStatus({ lockRoot, cap: 2 });
    expect(s).toMatchObject({ cap: 2, heldCount: 1, freeCount: 1 });
    expect(s.held).toHaveLength(1);
    expect(s.waiting).toHaveLength(1);
    expect(s.waiting[0]).toMatchObject({ owner: 'B', lane: '5' });
  });
});

describe('shellQuoteWord — round-trips an already-split argv word through /bin/sh -c', () => {
  it('leaves a plain word untouched', () => expect(shellQuoteWord('check:standards')).toBe('check:standards'));
  it('single-quotes a word containing whitespace', () => expect(shellQuoteWord('a b')).toBe(`'a b'`));
  it('escapes an embedded single quote the POSIX way', () => expect(shellQuoteWord(`it's`)).toBe(`'it'\\''s'`));
});

describe('runUnderAdmission — acquire → exec → release, the #3621 container-hook seam', () => {
  it('acquires a slot, runs the injected exec, releases on success', async () => {
    const calls = [];
    const exec = (cmd, o) => calls.push({ cmd, cwd: o.cwd });
    const r = await runUnderAdmission({ lockRoot, cap: 2, owner: 'A', command: 'echo hi', cwd: '/repo', exec, now: () => T0, sleep: async () => {} });
    expect(r.exitCode).toBe(0);
    expect(r.admission.ok).toBe(true);
    expect(calls).toEqual([{ cmd: 'echo hi', cwd: '/repo' }]);
    expect(heldSlots({ lockRoot, cap: 2 })).toHaveLength(0); // released
  });

  it('maps a thrown exec error status to the returned exitCode, and still releases the slot', async () => {
    const exec = () => { const e = new Error('boom'); e.status = 7; throw e; };
    const r = await runUnderAdmission({ lockRoot, cap: 1, owner: 'A', command: 'false', exec, now: () => T0, sleep: async () => {} });
    expect(r.exitCode).toBe(7);
    expect(heldSlots({ lockRoot, cap: 1 })).toHaveLength(0);
  });

  it('defaults a thrown error with no numeric status to exitCode 1', async () => {
    const exec = () => { throw new Error('no status field'); };
    const r = await runUnderAdmission({ lockRoot, cap: 1, owner: 'A', command: 'false', exec, now: () => T0, sleep: async () => {} });
    expect(r.exitCode).toBe(1);
  });

  it('the exec seam is swappable — the #3621 container POC injects container-exec.mjs#execContainerized here instead of execSync, unchanged acquire/release sequencing either way', async () => {
    const seen = [];
    const fakeContainerExec = (cmd, o) => seen.push(`container:${cmd}`);
    const r = await runUnderAdmission({ lockRoot, cap: 1, owner: 'A', command: 'node scripts/check-standards.mjs', exec: fakeContainerExec, now: () => T0, sleep: async () => {} });
    expect(r.exitCode).toBe(0);
    expect(seen).toEqual(['container:node scripts/check-standards.mjs']);
  });

  it('with onTimeout=run, still fails open on a queuing timeout — runs unslotted rather than refusing', async () => {
    tryAcquireSlot({ lockRoot, cap: 1, owner: 'HOLDER', nowMs: T0, nowIso: iso(T0) });
    let clock = T0;
    const calls = [];
    const r = await runUnderAdmission({
      lockRoot, cap: 1, owner: 'B', command: 'echo hi', ceilingMs: 3000, policy: { settings: { ...ADMISSION_POLICY_STANDARD, onTimeout: 'run' }, sources: { onTimeout: 'tool' }, invalid: [], ignored: [] }, 
      exec: (cmd) => calls.push(cmd), now: () => clock, sleep: async (ms) => { clock += ms; },
    });
    expect(r.admission.timedOut).toBe(true);
    expect(calls).toEqual(['echo hi']); // ran anyway
  });
});

// ── xaipsbs: every heavy command through the pool ─────────────────────────────────────────────────────────

/** A clean env for a real CLI child: no CI / off switch / held flag leaking in from the runner's own env. */
function cliEnv(poolRoot, extra = {}) {
  const env = { ...process.env, LANE_POOL_ROOT: poolRoot, ...extra };
  delete env.CI; delete env.WE_HEAVY_ADMISSION; delete env[ADMISSION_HELD_ENV];
  return env;
}

describe('admissionBypassReason — when the wrapper is a pass-through', () => {
  it('queues by default', () => expect(admissionBypassReason({ env: {}, poolExists: true })).toBeNull());
  it('passes through when an outer wrapper holds the slot', () => expect(admissionBypassReason({ env: { [ADMISSION_HELD_ENV]: '1' } })).toBe('held'));
  it('passes through in CI', () => {
    expect(admissionBypassReason({ env: { CI: 'true' } })).toBe('ci');
    expect(admissionBypassReason({ env: { CI: '1' } })).toBe('ci');
    expect(admissionBypassReason({ env: { CI: 'false' }, poolExists: true })).toBeNull();
  });
  it('passes through with WE_HEAVY_ADMISSION=off', () => expect(admissionBypassReason({ env: { WE_HEAVY_ADMISSION: 'off' } })).toBe('off'));
  it('passes through when there is no pool directory', () => expect(admissionBypassReason({ env: {}, poolExists: false })).toBe('no-pool'));
  it('poolRootOf strips .admission/heavy', () => expect(poolRootOf('/w/.lanes/.admission/heavy')).toBe('/w/.lanes'));
});

describe('runUnderAdmission — re-entrancy flag and bypass', () => {
  it('runs the child with WE_HEAVY_ADMISSION_HELD=1 so a nested wrapper passes through', async () => {
    const seen = [];
    await runUnderAdmission({ hostAdmission: () => ({ admitted: true }), lockRoot, cap: 1, owner: 'A', command: 'x', env: { FOO: 'bar' }, exec: (c, o) => seen.push(o.env), now: () => T0, sleep: async () => {} });
    expect(seen[0]).toMatchObject({ FOO: 'bar', [ADMISSION_HELD_ENV]: '1' });
  });
  it('a bypassed run takes no slot, creates no lock root, and keeps the exit code', async () => {
    const root = join(lockRoot, 'never');
    const r = await runUnderAdmission({ lockRoot: root, cap: 1, owner: 'A', command: 'x', bypass: 'no-pool', exec: () => { throw Object.assign(new Error('x'), { status: 4 }); } });
    expect(r.exitCode).toBe(4);
    expect(r.admission.bypassed).toBe('no-pool');
    expect(existsSync(root)).toBe(false);
  });
});

describe('the run wrapper as a real process (xaipsbs)', () => {
  it('a NESTED wrapper neither deadlocks nor takes a second slot (cap 1)', () => {
    const pool = join(lockRoot, '.lanes');
    mkdirSync(pool, { recursive: true });
    // outer run → inner run → status. With cap 1, a second acquire would wait on the outer's slot forever
    // (well, until the timeout, which is set far past the test's own limit).
    const out = execFileSync(process.execPath, [CLI, 'run', '--cap=1', '--', process.execPath, CLI, 'run', '--cap=1', '--', process.execPath, CLI, 'status', '--cap=1'], {
      cwd: lockRoot, env: cliEnv(pool, { WE_HEAVY_ADMISSION_TIMEOUT_MS: '600000' }), encoding: 'utf8', timeout: 30_000,
    });
    const status = JSON.parse(out.trim().split('\n').pop());
    expect(status.heldCount).toBe(1);             // only the OUTER wrapper holds a slot
    expect(status.held[0].owner).toMatch(/#\d+$/); // a per-process owner
    expect(heldSlots({ lockRoot: join(pool, '.admission', 'heavy'), cap: 1 })).toHaveLength(0); // released after
  });

  it('two wrappers from the SAME checkout are two owners: with cap 1 the second waits for the first', async () => {
    const pool = join(lockRoot, '.lanes');
    mkdirSync(pool, { recursive: true });
    const log = join(lockRoot, 'log.txt');
    writeFileSync(log, '');
    const body = `const fs=require('fs');fs.appendFileSync(${JSON.stringify(log)},'start '+Date.now()+'\\n');setTimeout(()=>fs.appendFileSync(${JSON.stringify(log)},'end '+Date.now()+'\\n'),1500)`;
    const runOne = () => new Promise((res) => {
      const c = spawn(process.execPath, [CLI, 'run', '--cap=1', '--', process.execPath, '-e', body], { cwd: lockRoot, env: cliEnv(pool), stdio: 'ignore' });
      c.on('exit', (code) => res(code));
    });
    const codes = await Promise.all([runOne(), runOne()]);
    expect(codes).toEqual([0, 0]);
    const ev = readFileSync(log, 'utf8').trim().split('\n').map((l) => l.split(' '));
    // never two `start`s without an `end` between them — the runs did not overlap
    expect(ev.map((e) => e[0])).toEqual(['start', 'end', 'start', 'end']);
  }, 30_000);

  it('CI=true: a pass-through that creates nothing', () => {
    const pool = join(lockRoot, 'no-such-pool');
    const out = execFileSync(process.execPath, [CLI, 'run', '--', 'echo', 'ran'], { cwd: lockRoot, env: { ...cliEnv(pool), CI: 'true' }, encoding: 'utf8' });
    expect(out.trim()).toBe('ran');
    expect(existsSync(pool)).toBe(false);
  });

  it('admittedArgv keeps the wrapped command\'s stdout and exit code (what the sync callers rely on)', () => {
    const pool = join(lockRoot, '.lanes');
    mkdirSync(pool, { recursive: true });
    const ok = admittedArgv(process.execPath, ['-e', 'process.stdout.write("hello")']);
    expect(ok.args.slice(0, 3)).toEqual([HEAVY_ADMISSION_CLI, 'run', '--']);
    expect(execFileSync(ok.file, ok.args, { cwd: lockRoot, env: cliEnv(pool), encoding: 'utf8' })).toBe('hello');
    const bad = admittedArgv(process.execPath, ['-e', 'process.exit(5)']);
    let status = null;
    try { execFileSync(bad.file, bad.args, { cwd: lockRoot, env: cliEnv(pool), stdio: 'ignore' }); } catch (e) { status = e.status; }
    expect(status).toBe(5);
  });

  it('admittedShellCommand keeps && semantics inside one slot', () => {
    const pool = join(lockRoot, '.lanes');
    mkdirSync(pool, { recursive: true });
    const out = execSync(admittedShellCommand('echo a && echo b'), { cwd: lockRoot, env: cliEnv(pool), encoding: 'utf8' });
    expect(out.trim().split('\n')).toEqual(['a', 'b']);
  });
});

describe('stale-waiter reap (xaipsbs)', () => {
  const TTL = WAITING_TTL_MINUTES * 60_000;
  const old = iso(T0 - TTL - 60_000);
  const opts = (over = {}) => ({ nowMs: T0, host: 'h', pidLiveness: () => 'unknown', readLease: () => null, ...over });

  it('never reaps a marker younger than the TTL, whatever the evidence', () => {
    expect(classifyWaiter({ owner: '/p/lane-1', requestedAt: iso(T0 - 1000), pid: 1, host: 'h' }, opts({ pidLiveness: () => 'dead' }))).toEqual({ reap: false, reason: 'fresh' });
  });
  it('reaps an old marker whose pid on this host is dead; keeps one whose pid is alive', () => {
    expect(classifyWaiter({ owner: 'x', requestedAt: old, pid: 7, host: 'h' }, opts({ pidLiveness: () => 'dead' })).reason).toBe('pid-dead');
    expect(classifyWaiter({ owner: 'x', requestedAt: old, pid: 7, host: 'h' }, opts({ pidLiveness: () => 'alive' })).reap).toBe(false);
  });
  it('ignores a pid recorded on another host and falls back to the lane lease', () => {
    expect(classifyWaiter({ owner: '/p/lane-2', requestedAt: old, pid: 7, host: 'other' }, opts({ pidLiveness: () => 'alive' })).reason).toBe('no-lease');
  });
  it('a legacy lane marker (no pid): no lease → reap; a lease taken after the wait began → reap; an older live lease → keep', () => {
    const m = { owner: '/p/lane-27', requestedAt: old };
    expect(classifyWaiter(m, opts()).reason).toBe('no-lease');
    expect(classifyWaiter(m, opts({ readLease: () => ({ acquiredAt: iso(T0 - 1000), ttlMinutes: 240 }) })).reason).toBe('lease-newer');
    expect(classifyWaiter(m, opts({ readLease: () => ({ acquiredAt: iso(T0 - TTL - 120_000), ttlMinutes: 240 }) }))).toEqual({ reap: false, reason: 'lease-live' });
    expect(classifyWaiter(m, opts({ readLease: () => ({ acquiredAt: iso(T0 - 10 * 3600_000), ttlMinutes: 240 }) })).reason).toBe('no-lease'); // stale lease
  });
  it('keeps an old non-lane marker with no pid — nothing proves its owner is gone', () => {
    expect(classifyWaiter({ owner: '/Users/x/webeverything', requestedAt: old }, opts())).toEqual({ reap: false, reason: 'owner-unknown' });
  });
  it('waiterRepo strips the per-process #pid suffix', () => {
    expect(waiterRepo({ owner: '/p/lane-3#123' })).toBe('/p/lane-3');
    expect(waiterRepo({ owner: 'x', repo: '/r' })).toBe('/r');
  });

  it('reapStaleWaiters previews without touching, --apply removes and logs, status reports both counts', () => {
    markWaiting({ lockRoot, owner: '/gone/lane-9', lane: '9', nowIso: old });
    markWaiting({ lockRoot, owner: 'fresh', nowIso: iso(T0) });
    const preview = reapStaleWaiters({ lockRoot, nowMs: T0, readLease: () => null });
    expect(preview.reaped.map((r) => r.owner)).toEqual(['/gone/lane-9']);
    expect(listWaiting(lockRoot)).toHaveLength(2);
    expect(admissionStatus({ lockRoot, cap: 1, nowMs: T0, readLease: () => null })).toMatchObject({ staleWaiting: 1, reaped: { count: 0 } });
    reapStaleWaiters({ lockRoot, nowMs: T0, readLease: () => null, apply: true });
    expect(listWaiting(lockRoot).map((w) => w.owner)).toEqual(['fresh']);
    expect(reapHistory(lockRoot)).toMatchObject({ count: 1, last: { owner: '/gone/lane-9', reason: 'no-lease' } });
    expect(admissionStatus({ lockRoot, cap: 1, nowMs: T0 })).toMatchObject({ staleWaiting: 0, reaped: { count: 1 } });
  });

  it('reaps a ten-second-old dead owner immediately and omits it from status waiting', () => {
    markWaiting({ lockRoot, owner: 'CRASHED', pid: 4141, nowIso: iso(T0 - 10_000) });
    const seams = { pidLiveness: () => 'dead' };
    expect(reapStaleWaiters({ lockRoot, nowMs: T0, ...seams })).toMatchObject({
      reaped: [{ owner: 'CRASHED', reason: 'pid-dead' }], kept: [],
    });
    expect(admissionStatus({ lockRoot, cap: 1, nowMs: T0, ...seams })).toMatchObject({
      waiting: [], staleWaiting: 1,
    });
    expect(listWaiting(lockRoot)).toHaveLength(1); // preview remains read-only
    reapStaleWaiters({ lockRoot, nowMs: T0, apply: true, ...seams });
    expect(listWaiting(lockRoot)).toEqual([]);
    expect(reapHistory(lockRoot)).toMatchObject({ count: 1, last: { owner: 'CRASHED', reason: 'pid-dead' } });
  });

  it.each(['alive', 'unknown'])('keeps a fresh owner whose pid is %s', (liveness) => {
    markWaiting({ lockRoot, owner: '/p/lane-1', pid: 4141, nowIso: iso(T0 - 10_000) });
    const seams = { pidLiveness: () => liveness, readLease: () => null };
    expect(reapStaleWaiters({ lockRoot, nowMs: T0, apply: true, ...seams })).toMatchObject({
      reaped: [], kept: [{ owner: '/p/lane-1', reason: 'fresh' }],
    });
    expect(listWaiting(lockRoot)).toHaveLength(1);
    expect(admissionStatus({ lockRoot, cap: 1, nowMs: T0, ...seams }).waiting).toHaveLength(1);
  });

  it('requires an integer pid on this host or a legacy marker with no host to prove death', () => {
    const seams = { host: 'here', pidLiveness: () => 'dead' };
    expect(isDeadOwnerWaiter({ pid: 4141, host: 'here' }, seams)).toBe(true);
    expect(isDeadOwnerWaiter({ pid: 4141 }, seams)).toBe(true);
    for (const marker of [null, {}, { pid: '4141' }, { pid: 1.5 }, { pid: 4141, host: 'elsewhere' }]) {
      expect(isDeadOwnerWaiter(marker, seams)).toBe(false);
    }
    for (const liveness of ['alive', 'unknown']) {
      expect(isDeadOwnerWaiter({ pid: 4141 }, { pidLiveness: () => liveness })).toBe(false);
    }
  });

  it('a blocked poll reaps a dead marker that appears mid-wait while preserving live waiters', async () => {
    tryAcquireSlot({ lockRoot, cap: 1, owner: 'HOLDER', nowMs: T0, nowIso: iso(T0) });
    let clock = T0;
    let polls = 0;
    const result = await acquireSlotBlocking({ hostAdmission: () => ({ admitted: true }),
      lockRoot, cap: 1, owner: 'REAL', pollMs: 1000, ceilingMs: 5000, env: {},
      now: () => clock, pidLiveness: (pid) => pid === 4141 ? 'dead' : 'alive',
      sleep: async (ms) => {
        clock += ms;
        polls += 1;
        if (polls === 1) {
          markWaiting({ lockRoot, owner: 'CRASHED', pid: 4141, nowIso: iso(clock) });
          expect(listWaiting(lockRoot).map((m) => m.owner)).toContain('CRASHED');
        } else {
          expect(listWaiting(lockRoot).map((m) => m.owner)).toEqual(['REAL']);
          expect(reapHistory(lockRoot)).toMatchObject({ count: 1, last: { owner: 'CRASHED', reason: 'pid-dead' } });
          releaseOwnedSlot({ lockRoot, cap: 1, owner: 'HOLDER' });
        }
      },
    });
    expect(polls).toBe(2);
    expect(result).toMatchObject({ ok: true, waitedMs: 2000 });
    expect(listWaiting(lockRoot)).toEqual([]);
  });

  it('the next admission attempt reaps (real lease read: a lane path with no lease marker)', async () => {
    markWaiting({ lockRoot, owner: join(lockRoot, 'pool', 'lane-5'), lane: '5', nowIso: old });
    const r = await acquireSlotBlocking({ lockRoot, cap: 1, owner: 'B', now: () => T0, sleep: async () => {} });
    expect(r.ok).toBe(true);
    expect(listWaiting(lockRoot)).toHaveLength(0);
    expect(reapHistory(lockRoot).count).toBe(1);
  });

  it('a new waiting marker records pid, host and repo — the evidence the reap reads', async () => {
    tryAcquireSlot({ lockRoot, cap: 1, owner: 'HOLDER', nowMs: T0, nowIso: iso(T0) });
    let seen = null;
    await acquireSlotBlocking({ lockRoot, cap: 1, owner: 'W', repo: '/r', pollMs: 1000, ceilingMs: 2000, now: (() => { let c = T0; return () => (c += 500); })(), sleep: async () => { seen = listWaiting(lockRoot)[0]; } });
    expect(seen).toMatchObject({ owner: 'W', repo: '/r', pid: process.pid });
    expect(typeof seen.host).toBe('string');
  });

  it('the reap CLI previews by default and removes with --apply', () => {
    const pool = join(lockRoot, '.lanes');
    const root = join(pool, '.admission', 'heavy');
    mkdirSync(root, { recursive: true });
    markWaiting({ lockRoot: root, owner: join(pool, 'wp', 'lane-8'), lane: '8', nowIso: '2026-09-04T15:04:58.681Z' });
    const preview = execFileSync(process.execPath, [CLI, 'reap'], { cwd: lockRoot, env: cliEnv(pool), encoding: 'utf8' });
    expect(preview).toMatch(/would reap: .*lane-8/);
    expect(listWaiting(root)).toHaveLength(1);
    execFileSync(process.execPath, [CLI, 'reap', '--apply'], { cwd: lockRoot, env: cliEnv(pool), encoding: 'utf8' });
    expect(listWaiting(root)).toHaveLength(0);
    const status = JSON.parse(execFileSync(process.execPath, [CLI, 'status'], { cwd: lockRoot, env: cliEnv(pool), encoding: 'utf8' }));
    expect(status.reaped.count).toBe(1);
  });
});

// ── #4343 (was #4076): the load-admission gate — idle%/mem-pressure PRIMARY, load1/cores a runaway backstop ──
// #4076's original single-sample `load1/cores` ratio is what #4343 replaces: our OWN fork-storm daemons
// (cards 4344/4345/4346) inflate `load1` independent of real host capacity (macOS counts runnable THREADS, and
// a burst of sub-second child processes counts for the whole burst). The cases below are exactly #4343's own
// "Test plan (each fails before the fix)" bullets.

describe('loadAdmissionDecision (pure)', () => {
  it('admits sticky warn with 45% free and flat swap, exposing all decision inputs', () => {
    expect(loadAdmissionDecision({ idlePctSamples: [81], pressureLevel: 2, freePct: 45, swapGrowthMb: 0 }))
      .toMatchObject({ held: false, freePct: 45, swapGrowthMb: 0, warnMinFreePct: 20, warnSwapGrowthMb: 256 });
  });

  it('holds warn with low free memory and logs both corroborators', () => {
    const d = loadAdmissionDecision({ idlePctSamples: [81], pressureLevel: 2, freePct: 10, swapGrowthMb: 0 });
    expect(d.held).toBe(true);
    expect(d.reason).toBe('mem pressure 2 (>=2) corroborated: free 10% (<20%), swap +0MB (<=256MB)');
  });

  it('holds warn with swap growth above the threshold despite plenty of free memory', () => {
    const d = loadAdmissionDecision({ pressureLevel: 2, freePct: 45, swapGrowthMb: 512 });
    expect(d.held).toBe(true);
    expect(d.reason).toContain('swap +512MB (>256MB)');
  });

  it('critical always holds even with 45% free and flat swap', () => {
    expect(loadAdmissionDecision({ pressureLevel: 4, freePct: 45, swapGrowthMb: 0 })).toMatchObject({ held: true });
  });

  it.each([{}, { freePct: NaN, swapGrowthMb: NaN }, { freePct: 101 }, { freePct: -1 }])
    ('warn fails closed when both corroborators are unreadable: %j', (inputs) => {
      const d = loadAdmissionDecision({ pressureLevel: 2, ...inputs });
      expect(d.held).toBe(true);
      expect(d.reason).toContain('warn corroboration unavailable: free ?% (?20%), swap ?MB (?256MB)');
    });

  it.each([{ freePct: 45 }, { freePct: 45, swapGrowthMb: NaN }, { freePct: 20, swapGrowthMb: 256 }, { freePct: 45, swapGrowthMb: -512 }])
    ('readable clean free memory suffices, including unknown swap, exact thresholds and shrinking swap: %j', (inputs) => {
      expect(loadAdmissionDecision({ pressureLevel: 2, ...inputs }).held).toBe(false);
    });
  it.each([undefined, null, NaN, -1, 101])('warn holds unreadable free percent %s despite clean swap', freePct => {
    expect(loadAdmissionDecision({ pressureLevel: 2, freePct, swapGrowthMb: 0 }).held).toBe(true);
  });
  it.each([3, 4, 5, 2.5])('non-warn pressure %s holds despite clean free memory and swap', pressureLevel => {
    expect(loadAdmissionDecision({ pressureLevel, freePct: 45, swapGrowthMb: 0 }).held).toBe(true);
  });
  it('warn holds unrounded 19.96% free at a 20% threshold', () => {
    expect(loadAdmissionDecision({ pressureLevel: 2, freePct: 19.96, swapGrowthMb: 0 }).held).toBe(true);
  });

  it('uncorroborated warn continues to the load backstop and CPU checks', () => {
    const inputs = { pressureLevel: 2, freePct: 45, swapGrowthMb: 0 };
    expect(loadAdmissionDecision({ ...inputs, load1: 60, cores: 12 }).reason).toContain('backstop');
    expect(loadAdmissionDecision({ ...inputs, idlePctSamples: [5] }).reason).toContain('cpu idle');
  });

  it('respects pure threshold overrides', () => {
    expect(loadAdmissionDecision({ pressureLevel: 2, freePct: 10, swapGrowthMb: 512,
      warnMinFreePct: 5, warnSwapGrowthMb: 1024 })).toMatchObject({ held: false, warnMinFreePct: 5, warnSwapGrowthMb: 1024 });
  });

  it.each([
    [[null, undefined, 40], { held: false, idlePct: 40 }],
    [[null, undefined], { held: false, idlePct: null, reason: 'no-sample' }],
    [[0], { held: true, idlePct: 0 }],
    [['40', '60'], { held: false, idlePct: 50 }],
  ])('omits nullish idle entries but preserves zero and numeric strings: %j', (idlePctSamples, expected) => {
    expect(loadAdmissionDecision({ idlePctSamples })).toMatchObject(expected);
  });

  it('admits when idle stays comfortably above the floor, pressure is normal, and load1/cores sits under the backstop (#4343 test-plan case 1)', () => {
    const d = loadAdmissionDecision({ idlePctSamples: [29.6, 31, 35, 40], pressureLevel: 1, load1: 27.7, cores: 12 });
    expect(d.held).toBe(false);
    expect(d.idlePct).toBeCloseTo(33, 5); // median of [29.6,31,35,40] sorted [29.6,31,35,40] -> (31+35)/2
    expect(d.perCore).toBeCloseTo(2.3083, 3); // well under the default backstop (4) — the whole point of raising it
  });

  it('holds once the idle MEDIAN drops below the floor — the reason names idle% (#4343 test-plan case 2)', () => {
    const d = loadAdmissionDecision({ idlePctSamples: [10, 12, 14, 30] });
    expect(d.held).toBe(true);
    expect(d.idlePct).toBe(13); // median of [10,12,14,30] sorted -> (12+14)/2
    expect(d.reason).toMatch(/idle/i);
  });

  it('holds warn without corroboration data, even with comfortable idle (fail-safe)', () => {
    const d = loadAdmissionDecision({ idlePctSamples: [50], pressureLevel: 2 });
    expect(d.held).toBe(true);
    expect(d.reason).toMatch(/pressure/i);
  });

  it('the load1/cores BACKSTOP still holds a genuine runaway even with no idle/pressure data (#4343 test-plan case 4)', () => {
    const d = loadAdmissionDecision({ load1: 60, cores: 12 });
    expect(d.perCore).toBe(5);
    expect(d.held).toBe(true);
    expect(d.reason).toMatch(/backstop/i);
  });

  it('fails OPEN (admits) with reason no-sample when NONE of idle/pressure/load1-cores has any data (#4343 test-plan case 5, "no busy_pct samples")', () => {
    expect(loadAdmissionDecision({})).toMatchObject({ held: false, idlePct: null, pressureLevel: null, load1: null, cores: null, perCore: null, reason: 'no-sample' });
    expect(loadAdmissionDecision({ idlePctSamples: [], pressureLevel: null, load1: null, cores: null })).toMatchObject({ held: false, reason: 'no-sample' });
  });

  it('the #xupukxa incident ratio (34.95/12 ≈ 2.91) sits UNDER the new, higher backstop on its own — a HYPOTHETICAL low-idle reading alongside it demonstrates idle% would independently catch a similar saturation (no idle%-telemetry exists from that actual 2026-09-07 day to replay, so this is illustrative, not a historical replay)', () => {
    const backstopOnly = loadAdmissionDecision({ load1: 34.95, cores: 12 });
    expect(backstopOnly.backstopPerCore).toBe(DEFAULT_LOAD_ADMISSION_BACKSTOP_PER_CORE);
    expect(backstopOnly.held).toBe(false); // 2.91 < 4 — the backstop alone does NOT catch this incident
    // A HYPOTHETICAL low idle% alongside the SAME load1/cores reading — illustrating that idle% is a second,
    // independent detector for this class of saturation, NOT a replay of the actual (untracked) idle% that day.
    const withIdle = loadAdmissionDecision({ load1: 34.95, cores: 12, idlePctSamples: [8, 9, 10, 11] });
    expect(withIdle.held).toBe(true);
    expect(withIdle.reason).toMatch(/idle/i);
  });

  it('idle exactly AT the floor is NOT held; one hundredth below it IS — "held above, admitted at/above" contract', () => {
    expect(loadAdmissionDecision({ idlePctSamples: [15, 15, 15, 15] }).held).toBe(false);
    expect(loadAdmissionDecision({ idlePctSamples: [14.99, 14.99, 14.99, 14.99] }).held).toBe(true);
  });

  it('perCore exactly AT the backstop is NOT held; strictly over IS', () => {
    expect(loadAdmissionDecision({ load1: 48, cores: 12 }).held).toBe(false); // 48/12 = 4, not over
    expect(loadAdmissionDecision({ load1: 48.01, cores: 12 }).held).toBe(true);
  });

  it('a genuinely missing `null` load1/cores reading is never coerced to a false zero (Number(null) === 0 trap)', () => {
    // regression: an earlier draft coerced `load1`/`cores` through a bare `Number(...)`, which turns `null` into
    // `0` (a FINITE number) rather than "absent" — this would have reported `load1: 0` for "no data" and, worse,
    // could fabricate a 0/0 backstop reading instead of leaving `perCore` honestly `null`.
    const d = loadAdmissionDecision({ load1: null, cores: null });
    expect(d.load1).toBeNull();
    expect(d.cores).toBeNull();
    expect(d.perCore).toBeNull();
  });

  it('cores <= 0 is treated as no cores reading, never a divide-by-zero', () => {
    expect(loadAdmissionDecision({ load1: 20, cores: 0 }).perCore).toBeNull();
    expect(loadAdmissionDecision({ load1: 20, cores: 0 }).cores).toBeNull();
  });
});

describe('resolveLoadAdmissionMinIdlePct / resolveLoadAdmissionWindow / resolveLoadAdmissionBackstopPerCore / isLoadAdmissionOff (env resolution)', () => {
  it('resolveLoadAdmissionMinIdlePct defaults to 15 and clamps a non-positive/>100/garbage override back to the default', () => {
    expect(resolveLoadAdmissionMinIdlePct({})).toBe(DEFAULT_LOAD_ADMISSION_MIN_IDLE_PCT);
    expect(DEFAULT_LOAD_ADMISSION_MIN_IDLE_PCT).toBe(15);
    expect(resolveLoadAdmissionMinIdlePct({ [LOAD_ADMISSION_MIN_IDLE_PCT_ENV]: '0' })).toBe(DEFAULT_LOAD_ADMISSION_MIN_IDLE_PCT);
    expect(resolveLoadAdmissionMinIdlePct({ [LOAD_ADMISSION_MIN_IDLE_PCT_ENV]: '-5' })).toBe(DEFAULT_LOAD_ADMISSION_MIN_IDLE_PCT);
    expect(resolveLoadAdmissionMinIdlePct({ [LOAD_ADMISSION_MIN_IDLE_PCT_ENV]: '150' })).toBe(DEFAULT_LOAD_ADMISSION_MIN_IDLE_PCT);
    expect(resolveLoadAdmissionMinIdlePct({ [LOAD_ADMISSION_MIN_IDLE_PCT_ENV]: 'nope' })).toBe(DEFAULT_LOAD_ADMISSION_MIN_IDLE_PCT);
    expect(resolveLoadAdmissionMinIdlePct({ [LOAD_ADMISSION_MIN_IDLE_PCT_ENV]: '25' })).toBe(25);
  });

  it('resolveLoadAdmissionWindow defaults to 4 and clamps a non-integer/sub-1 override back to the default', () => {
    expect(resolveLoadAdmissionWindow({})).toBe(DEFAULT_LOAD_ADMISSION_WINDOW);
    expect(DEFAULT_LOAD_ADMISSION_WINDOW).toBe(4);
    expect(resolveLoadAdmissionWindow({ [LOAD_ADMISSION_WINDOW_ENV]: '0' })).toBe(DEFAULT_LOAD_ADMISSION_WINDOW);
    expect(resolveLoadAdmissionWindow({ [LOAD_ADMISSION_WINDOW_ENV]: '2.5' })).toBe(DEFAULT_LOAD_ADMISSION_WINDOW);
    expect(resolveLoadAdmissionWindow({ [LOAD_ADMISSION_WINDOW_ENV]: 'nope' })).toBe(DEFAULT_LOAD_ADMISSION_WINDOW);
    expect(resolveLoadAdmissionWindow({ [LOAD_ADMISSION_WINDOW_ENV]: '8' })).toBe(8);
  });

  it('resolveLoadAdmissionBackstopPerCore (the backstop ratio) defaults to 4 — #4343 raised it from the old primary threshold (1.5) — and clamps a non-positive/garbage override', () => {
    expect(resolveLoadAdmissionBackstopPerCore({})).toBe(DEFAULT_LOAD_ADMISSION_BACKSTOP_PER_CORE);
    expect(DEFAULT_LOAD_ADMISSION_BACKSTOP_PER_CORE).toBe(4);
    expect(resolveLoadAdmissionBackstopPerCore({ [LOAD_ADMISSION_BACKSTOP_PER_CORE_ENV]: '0' })).toBe(DEFAULT_LOAD_ADMISSION_BACKSTOP_PER_CORE);
    expect(resolveLoadAdmissionBackstopPerCore({ [LOAD_ADMISSION_BACKSTOP_PER_CORE_ENV]: '-1' })).toBe(DEFAULT_LOAD_ADMISSION_BACKSTOP_PER_CORE);
    expect(resolveLoadAdmissionBackstopPerCore({ [LOAD_ADMISSION_BACKSTOP_PER_CORE_ENV]: 'nope' })).toBe(DEFAULT_LOAD_ADMISSION_BACKSTOP_PER_CORE);
    expect(resolveLoadAdmissionBackstopPerCore({ [LOAD_ADMISSION_BACKSTOP_PER_CORE_ENV]: '6' })).toBe(6);
  });

  it('resolveLoadAdmissionMinPressureLevel defaults to 2 and clamps a sub-2/garbage override back to the default', () => {
    expect(resolveLoadAdmissionMinPressureLevel({})).toBe(DEFAULT_LOAD_ADMISSION_MIN_PRESSURE_LEVEL);
    expect(DEFAULT_LOAD_ADMISSION_MIN_PRESSURE_LEVEL).toBe(2);
    expect(resolveLoadAdmissionMinPressureLevel({ [LOAD_ADMISSION_MIN_PRESSURE_LEVEL_ENV]: '1' })).toBe(DEFAULT_LOAD_ADMISSION_MIN_PRESSURE_LEVEL);
    expect(resolveLoadAdmissionMinPressureLevel({ [LOAD_ADMISSION_MIN_PRESSURE_LEVEL_ENV]: '2.5' })).toBe(DEFAULT_LOAD_ADMISSION_MIN_PRESSURE_LEVEL);
    expect(resolveLoadAdmissionMinPressureLevel({ [LOAD_ADMISSION_MIN_PRESSURE_LEVEL_ENV]: 'nope' })).toBe(DEFAULT_LOAD_ADMISSION_MIN_PRESSURE_LEVEL);
    expect(resolveLoadAdmissionMinPressureLevel({ [LOAD_ADMISSION_MIN_PRESSURE_LEVEL_ENV]: '4' })).toBe(4);
  });

  it('isLoadAdmissionOff mirrors isAdmissionOff\'s own switch values, own env var', () => {
    expect(isLoadAdmissionOff({})).toBe(false);
    for (const v of ['off', 'OFF', '0', 'false', 'no']) expect(isLoadAdmissionOff({ [LOAD_ADMISSION_SWITCH_ENV]: v })).toBe(true);
    expect(isLoadAdmissionOff({ [LOAD_ADMISSION_SWITCH_ENV]: 'on' })).toBe(false);
  });
});

describe('loadAdmissionDecision — the mem-pressure floor is configurable, and the held idle% reading is FLOORED not rounded', () => {
  it('a raised minPressureLevel admits a pressure reading the default would have held on', () => {
    const held = loadAdmissionDecision({ idlePctSamples: [50], pressureLevel: 2 });
    expect(held.held).toBe(true);
    const admitted = loadAdmissionDecision({ idlePctSamples: [50], pressureLevel: 2, minPressureLevel: 3 });
    expect(admitted.held).toBe(false);
    expect(admitted.minPressureLevel).toBe(3);
  });

  it('a held idle% reading is FLOORED, never rounded — "cpu idle 15% (<15%)" would read as self-contradictory', () => {
    // regression: an earlier draft used Math.round, so a true 14.99% (held) displayed as "15%" next to "(<15%)",
    // which reads as though 15 were not below 15. Math.floor(x) <= x always, so this can never happen.
    const d = loadAdmissionDecision({ idlePctSamples: [14.99, 14.99, 14.99, 14.99] });
    expect(d.held).toBe(true);
    expect(d.reason).toBe('cpu idle 14% (<15%)'); // floored to 14, never rounded up to a self-contradictory "15%"
  });

  it('PRECEDENCE: when idle-low AND mem-pressure-high are BOTH true, idle wins and the reason never mentions pressure', () => {
    const d = loadAdmissionDecision({ idlePctSamples: [5, 5, 5, 5], pressureLevel: 4 });
    expect(d.held).toBe(true);
    expect(d.reason).toMatch(/idle/i);
    expect(d.reason).not.toMatch(/pressure/i);
  });

  it('PRECEDENCE: when idle-low AND the load1/cores backstop are BOTH true, idle wins and the reason never mentions the backstop', () => {
    const d = loadAdmissionDecision({ idlePctSamples: [5, 5, 5, 5], load1: 60, cores: 12 });
    expect(d.held).toBe(true);
    expect(d.reason).toMatch(/idle/i);
    expect(d.reason).not.toMatch(/backstop/i);
  });

  it('PRECEDENCE: when comfortable idle but mem-pressure-high AND the backstop are BOTH true, pressure wins and the reason never mentions the backstop', () => {
    const d = loadAdmissionDecision({ idlePctSamples: [50, 50, 50, 50], pressureLevel: 4, load1: 60, cores: 12 });
    expect(d.held).toBe(true);
    expect(d.reason).toMatch(/pressure/i);
    expect(d.reason).not.toMatch(/backstop/i);
  });
});

/** Write one host-sampler-shaped metric record — the same `{event:'metric', name, value, timestamp}` shape
 *  `telemetry-summary-io.mjs#readHostToday` filters for. */
function metricLine(name, value, timestamp) {
  return JSON.stringify({ event: 'metric', name, value, timestamp }) + '\n';
}

/** Write one `host.cpu.busy_pct` record carrying `idle_pct` as an ATTRIBUTE of the same sample — the shape
 *  `telemetry.mjs`'s own `METRIC_NAMES` comment documents for this metric (`value` IS busy_pct, `idle_pct`/
 *  `user_pct`/`sys_pct`/... ride as `attributes` of that SAME record, never a separate metric name), and the
 *  same shape the card's own live evidence-day capture (`load-status --json` returning a real `idle_pct`
 *  reading) confirms end to end. The ACTUAL producer (`host-sampler.mjs`) is a host-level daemon outside this
 *  repo, not something a unit test here can invoke — `telemetry.mjs`'s comment is the in-repo contract for its
 *  wire shape, and this fixture mirrors that contract rather than asserting against the daemon directly.
 *  `busyValue` defaults to the arithmetic complement so a fixture with no explicit busy value is still
 *  internally consistent. */
function busyLine(idlePct, timestamp, busyValue = 100 - idlePct) {
  return JSON.stringify({ event: 'metric', name: 'host.cpu.busy_pct', value: busyValue, timestamp, attributes: { idle_pct: idlePct } }) + '\n';
}

describe('readLatestLoad + resolveLoadAdmission (real fixture fs, injectable root — #4343)', () => {
  let telemetryRoot;
  let dayKey;
  const NOW = new Date('2026-09-25T13:00:00.000Z');

  beforeEach(() => {
    telemetryRoot = mkdtempSync(join(tmpdir(), 'load-admission-test-'));
    dayKey = utcDayKey(NOW);
  });
  afterEach(() => { rmSync(telemetryRoot, { recursive: true, force: true }); });

  const seedMemory = ({ available = 45, free = 1, swaps = [0, 100, 100, 100, 100] } = {}) => {
    writeFileSync(join(telemetryRoot, `${dayKey}.jsonl`), [
      busyLine(81, NOW.toISOString()),
      metricLine('host.mem.pressure_level', 2, NOW.toISOString()),
      metricLine('host.mem.total_bytes', 100, NOW.toISOString()),
      ...(available === null ? [] : [metricLine('host.mem.available_bytes', available, NOW.toISOString())]),
      metricLine('host.mem.free_bytes', free, NOW.toISOString()),
      // Deliberately reverse input order to prove oldest/latest are selected by timestamp.
      ...swaps.map((mb, i) => metricLine('host.mem.swap_used_bytes', mb * 1024 * 1024,
        new Date(NOW.getTime() - (swaps.length - i) * 1000).toISOString())).reverse(),
    ].join(''));
  };

  it('reads latest available percent and windowed swap growth, admitting sticky warn', () => {
    seedMemory();
    expect(readLatestLoad({ root: telemetryRoot, now: NOW, window: 4 })).toMatchObject({ freePct: 45, swapGrowthMb: 0 });
    expect(readLatestLoad({ root: telemetryRoot, now: NOW, window: 5 })).toMatchObject({ swapGrowthMb: 100 });
    expect(resolveLoadAdmission({ env: {}, root: telemetryRoot, now: NOW })).toMatchObject({ held: false, freePct: 45, swapGrowthMb: 0 });
  });

  it('falls back to free_bytes and holds low free memory', () => {
    seedMemory({ available: null, free: 10 });
    expect(resolveLoadAdmission({ env: {}, root: telemetryRoot, now: NOW })).toMatchObject({ held: true, freePct: 10 });
  });

  it('holds on windowed swap growth and keeps a single swap sample unknown', () => {
    seedMemory({ swaps: [100, 100, 100, 100, 612] });
    expect(resolveLoadAdmission({ env: {}, root: telemetryRoot, now: NOW })).toMatchObject({ held: true, swapGrowthMb: 512 });
    expect(readLatestLoad({ root: telemetryRoot, now: NOW, window: 1 }).swapGrowthMb).toBeNull();
  });
  it('telemetry warn holds missing free-memory evidence despite flat swap', () => {
    seedMemory({ available: null, free: null });
    expect(resolveLoadAdmission({ env: {}, root: telemetryRoot, now: NOW })).toMatchObject({ held: true, freePct: null, swapGrowthMb: 0 });
  });
  it('telemetry warn admits readable clean free memory with only one swap sample', () => {
    seedMemory({ swaps: [100] });
    expect(resolveLoadAdmission({ env: {}, root: telemetryRoot, now: NOW })).toMatchObject({ held: false, freePct: 45, swapGrowthMb: null });
  });
  it('telemetry preserves the bytes ratio: 19.96% holds at the 20% threshold', () => {
    seedMemory({ available: 19.96 });
    expect(resolveLoadAdmission({ env: {}, root: telemetryRoot, now: NOW })).toMatchObject({ held: true, freePct: 19.96 });
  });

  it('uses the admission settings cascade, environment and validated call overrides', () => {
    seedMemory({ available: 10, swaps: [100, 612] });
    const platform = join(telemetryRoot, 'preferences.json');
    writeFileSync(platform, JSON.stringify({ heavyAdmission: { warnMinFreePct: 5, warnSwapGrowthMb: 1024 } }));
    const env = { WE_PLATFORM_PREFERENCES: platform };
    const options = { env, root: telemetryRoot, now: NOW };
    expect(resolveLoadAdmission(options)).toMatchObject({ held: false, warnMinFreePct: 5, warnSwapGrowthMb: 1024 });
    expect(resolveLoadAdmission({ ...options, env: { ...env, WE_LOAD_ADMISSION_WARN_MIN_FREE_PCT: '15' } })).toMatchObject({ held: true, warnMinFreePct: 15 });
    expect(resolveLoadAdmission({ ...options, warnSwapGrowthMb: 256 })).toMatchObject({ held: true, warnSwapGrowthMb: 256 });
    expect(resolveLoadAdmission({ ...options, warnMinFreePct: NaN, warnSwapGrowthMb: -1 })).toMatchObject({ held: false, warnMinFreePct: 5, warnSwapGrowthMb: 1024 });
    const p = resolveAdmissionPolicy({ platform: { warnMinFreePct: 5, warnSwapGrowthMb: 2048 }, tool: { warnSwapGrowthMb: 1024 }, env: { WE_LOAD_ADMISSION_WARN_MIN_FREE_PCT: '15' } });
    expect(formatAdmissionPolicy(p)).toContain('warnMinFreePct=15 (env WE_LOAD_ADMISSION_WARN_MIN_FREE_PCT)');
    expect(formatAdmissionPolicy(p)).toContain('warnSwapGrowthMb=1024 (tool)');
    expect(resolveAdmissionPolicy({ platform: { warnMinFreePct: 101, warnSwapGrowthMb: -1 } }).invalid).toHaveLength(2);
  });
  it.each([
    [{ warnMinFreePct: 5, warnSwapGrowthMb: 1024 }, 20, 256, 'platform'],
    [{ warnMinFreePct: 25, warnSwapGrowthMb: 128 }, 25, 128, 'tool'],
    [{ warnMinFreePct: 20, warnSwapGrowthMb: 256 }, 20, 256, 'tool'],
    [{ warnMinFreePct: NaN, warnSwapGrowthMb: -1 }, 20, 256, 'platform'],
  ])('checkout-local warn overrides only tighten shared settings: %j', (tool, min, growth, source) => {
    const p = resolveAdmissionPolicy({ platform: { warnMinFreePct: 20, warnSwapGrowthMb: 256 }, tool });
    expect(p.settings).toMatchObject({ warnMinFreePct: min, warnSwapGrowthMb: growth });
    expect(p.sources).toMatchObject({ warnMinFreePct: source, warnSwapGrowthMb: source });
    if (source === 'platform' && Number.isFinite(tool.warnMinFreePct)) {
      expect(p.ignored).toHaveLength(2);
      expect(formatAdmissionPolicy(p)).toContain('may only tighten shared setting');
    }
  });
  it('per-call warn overrides only tighten resolved operator settings and preserve valid env on invalid input', () => {
    seedMemory({ available: 10, swaps: [100, 612] });
    const options = { env: { WE_LOAD_ADMISSION_WARN_MIN_FREE_PCT: '15', WE_LOAD_ADMISSION_WARN_SWAP_GROWTH_MB: '400' }, root: telemetryRoot, now: NOW };
    for (const overrides of [{ warnMinFreePct: 5, warnSwapGrowthMb: 1024 }, { warnMinFreePct: NaN, warnSwapGrowthMb: -1 }]) {
      expect(resolveLoadAdmission({ ...options, ...overrides })).toMatchObject({ held: true, warnMinFreePct: 15, warnSwapGrowthMb: 400 });
    }
    expect(resolveLoadAdmission({ ...options, warnMinFreePct: 25, warnSwapGrowthMb: 128 }))
      .toMatchObject({ held: true, warnMinFreePct: 25, warnSwapGrowthMb: 128 });
  });
  it('environment remains the operator settings layer and may loosen the platform thresholds', () => {
    const p = resolveAdmissionPolicy({ platform: { warnMinFreePct: 20, warnSwapGrowthMb: 256 },
      env: { WE_LOAD_ADMISSION_WARN_MIN_FREE_PCT: '5', WE_LOAD_ADMISSION_WARN_SWAP_GROWTH_MB: '1024' } });
    expect(p.settings).toMatchObject({ warnMinFreePct: 5, warnSwapGrowthMb: 1024 });
    expect(p.sources).toMatchObject({ warnMinFreePct: 'env WE_LOAD_ADMISSION_WARN_MIN_FREE_PCT', warnSwapGrowthMb: 'env WE_LOAD_ADMISSION_WARN_SWAP_GROWTH_MB' });
  });

  it('the real shared admit({kind}) path uses the same settings and corroboration in enforce mode', async () => {
    const { admit } = await vi.importActual('../../lib/resource-admission.mjs');
    seedMemory();
    mkdirSync(join(telemetryRoot, 'resource'));
    const snapshot = { sampledAt: NOW.toISOString(), freshUntil: new Date(NOW.getTime() + 10000).toISOString(),
      cpu: { idlePct: 81, loadAvg: [1] }, memory: { pressureLevel: 2, freePct: 45, swapGrowthMb: 0 } };
    const decide = (env = {}, overrides = {}) => resolveLoadAdmission({ env, ...overrides, root: telemetryRoot, now: NOW, mode: 'enforce', shadow: () => undefined,
      admitFn: (args) => admit({ ...args, root: telemetryRoot }) });
    writeFileSync(join(telemetryRoot, 'resource/snapshot.json'), JSON.stringify(snapshot));
    expect(decide()).toMatchObject({ held: false, resourceAdmission: { decidedBy: 'admit', legacyHeld: false } });
    expect(decide({ WE_LOAD_ADMISSION_WARN_MIN_FREE_PCT: '50' })).toMatchObject({ held: true, resourceAdmission: { legacyHeld: true } });
    expect(decide({}, { warnMinFreePct: 50 })).toMatchObject({ held: true, resourceAdmission: { legacyHeld: true } });
    snapshot.memory = { pressureLevel: 2, freePct: 10, swapGrowthMb: 512 };
    writeFileSync(join(telemetryRoot, 'resource/snapshot.json'), JSON.stringify(snapshot));
    expect(decide({}, { warnMinFreePct: 5, warnSwapGrowthMb: 1024 }))
      .toMatchObject({ held: true, warnMinFreePct: 20, warnSwapGrowthMb: 256, resourceAdmission: { decidedBy: 'admit' } });
    snapshot.memory = { pressureLevel: 3, freePct: 45, swapGrowthMb: 512 };
    writeFileSync(join(telemetryRoot, 'resource/snapshot.json'), JSON.stringify(snapshot));
    expect(decide().reason).toContain('swap +512MB (>256MB)');
    snapshot.memory = { pressureLevel: 2 };
    writeFileSync(join(telemetryRoot, 'resource/snapshot.json'), JSON.stringify(snapshot));
    expect(decide().reason).toContain('warn corroboration unavailable');
  });

  it('reads idle_pct off the busy_pct ATTRIBUTE, truncated to the last `window` samples by timestamp — an older 5th sample outside the window is excluded', () => {
    const file = join(telemetryRoot, `${dayKey}.jsonl`);
    writeFileSync(file, [
      busyLine(5, '2026-09-25T12:58:30.000Z'), // oldest — outside a window of 4
      busyLine(40, '2026-09-25T12:59:00.000Z'),
      busyLine(41, '2026-09-25T12:59:30.000Z'),
      busyLine(42, '2026-09-25T13:00:00.000Z'),
      busyLine(43, '2026-09-25T13:00:30.000Z'),
      metricLine('host.cpu.load1', 20, '2026-09-25T13:00:30.000Z'),
      metricLine('host.cpu.count', 12, '2026-09-25T13:00:00.000Z'),
      metricLine('host.mem.pressure_level', 1, '2026-09-25T13:00:00.000Z'),
    ].join(''));
    const r = readLatestLoad({ root: telemetryRoot, now: NOW, window: 4 });
    expect(r.idlePctSamples.slice().sort((a, b) => a - b)).toEqual([40, 41, 42, 43]); // the 5th (oldest, idle=5) is excluded
    expect(r.load1).toBe(20);
    expect(r.cores).toBe(12);
    expect(r.pressureLevel).toBe(1);
  });

  it('load1 is ALSO the MEDIAN over the window, never a single instantaneous sample — a brief fork-storm spike surrounded by normal readings must not alone cross the backstop (#4343 review finding)', () => {
    const file = join(telemetryRoot, `${dayKey}.jsonl`);
    writeFileSync(file, [
      metricLine('host.cpu.load1', 8, '2026-09-25T12:59:00.000Z'),
      metricLine('host.cpu.load1', 60, '2026-09-25T12:59:30.000Z'), // one brief burst — a fork storm, not a real cascade
      metricLine('host.cpu.load1', 9, '2026-09-25T13:00:00.000Z'),
      metricLine('host.cpu.load1', 10, '2026-09-25T13:00:30.000Z'),
      metricLine('host.cpu.count', 12, '2026-09-25T13:00:30.000Z'),
    ].join(''));
    const r = readLatestLoad({ root: telemetryRoot, now: NOW, window: 4 });
    expect(r.load1).toBe(9.5); // median of [8,60,9,10] sorted [8,9,10,60] -> (9+10)/2
    const d = loadAdmissionDecision({ load1: r.load1, cores: r.cores });
    expect(d.held).toBe(false); // 9.5/12 ≈ 0.79 — well under the backstop; the single 60 spike never surfaces alone
  });

  it('a non-positive/non-integer `window` falls back to the documented default, never reading as "no windowing" (an unbounded whole-day read)', () => {
    const file = join(telemetryRoot, `${dayKey}.jsonl`);
    writeFileSync(file, [
      busyLine(5, '2026-09-25T12:58:30.000Z'), // outside the DEFAULT window (4) — must still be excluded
      busyLine(40, '2026-09-25T12:59:00.000Z'),
      busyLine(41, '2026-09-25T12:59:30.000Z'),
      busyLine(42, '2026-09-25T13:00:00.000Z'),
      busyLine(43, '2026-09-25T13:00:30.000Z'),
    ].join(''));
    for (const badWindow of [0, -1, 2.5, NaN]) {
      const r = readLatestLoad({ root: telemetryRoot, now: NOW, window: badWindow });
      expect(r.idlePctSamples.slice().sort((a, b) => a - b)).toEqual([40, 41, 42, 43]);
    }
  });

  it('falls back to 100 - value when a busy_pct record carries no idle_pct attribute (an older sampler build)', () => {
    const file = join(telemetryRoot, `${dayKey}.jsonl`);
    writeFileSync(file, [metricLine('host.cpu.busy_pct', 63, '2026-09-25T13:00:00.000Z')].join(''));
    expect(readLatestLoad({ root: telemetryRoot, now: NOW }).idlePctSamples).toEqual([37]);
  });

  it('reads `attributes.idle_pct` itself, never just the `100 - value` arithmetic complement — a record whose attribute deliberately DISAGREES with its own value proves the attribute wins', () => {
    // regression: every OTHER fixture in this file sets `busyLine`'s busyValue to its own default (`100 -
    // idlePct`), so the attribute path and the fallback path always agreed and no test could tell which one the
    // code actually used. Here `value` (busy_pct=70, i.e. "30% idle" if you only look at `value`) deliberately
    // disagrees with `attributes.idle_pct` (5) — only reading the ATTRIBUTE, not deriving from `value`, explains
    // the result.
    const file = join(telemetryRoot, `${dayKey}.jsonl`);
    writeFileSync(file, [busyLine(5, '2026-09-25T13:00:00.000Z', /* busyValue */ 70)].join(''));
    expect(readLatestLoad({ root: telemetryRoot, now: NOW }).idlePctSamples).toEqual([5]);
  });

  it.each([
    [null, 63, [37]],
    [null, null, []],
    [undefined, null, []],
    [null, undefined, []],
    [undefined, undefined, []],
    [0, 63, [0]],
    [null, 0, [100]],
    ['40', 63, [40]],
    [null, '63', [37]],
    ['invalid', 63, [37]],
    [null, 'invalid', []],
  ])('handles nullish idle/busy readings through the reader and admission path: idle=%j busy=%j', (idlePct, busy, expected) => {
    // Build directly: busyLine's default argument would replace an explicitly missing busy value.
    writeFileSync(join(telemetryRoot, `${dayKey}.jsonl`), JSON.stringify({
      event: 'metric', name: 'host.cpu.busy_pct', timestamp: NOW.toISOString(),
      value: busy, attributes: { idle_pct: idlePct },
    }) + '\n');
    expect(readLatestLoad({ root: telemetryRoot, now: NOW }).idlePctSamples).toEqual(expected);
    const decision = resolveLoadAdmission({ env: {}, root: telemetryRoot, now: NOW });
    expect(decision).toMatchObject({ idlePct: expected[0] ?? null, held: expected[0] === 0 });
    if (!expected.length) expect(decision.reason).toBe('no-sample');
  });

  it('host.mem.pressure_level reads the LATEST sample only, never a median across the window — unlike idle_pct, an earlier "warn" reading must not linger once a later sample says "normal" again', () => {
    const file = join(telemetryRoot, `${dayKey}.jsonl`);
    writeFileSync(file, [
      metricLine('host.mem.pressure_level', 2, '2026-09-25T12:59:00.000Z'),
      metricLine('host.mem.pressure_level', 2, '2026-09-25T12:59:30.000Z'), // median would still be "warn"
      metricLine('host.mem.pressure_level', 1, '2026-09-25T13:00:00.000Z'), // back to "normal" — this is the latest
    ].join(''));
    expect(readLatestLoad({ root: telemetryRoot, now: NOW }).pressureLevel).toBe(1);
    expect(resolveLoadAdmission({ env: {}, root: telemetryRoot, now: NOW })).toMatchObject({
      pressureLevel: 1, minPressureLevel: 2, held: false,
    });
  });

  it('a missing day file reads as all-null/empty — not a read error', () => {
    expect(readLatestLoad({ root: telemetryRoot, now: NOW })).toEqual({ idlePctSamples: [], pressureLevel: null, load1: null, cores: null, freePct: null, swapGrowthMb: null });
  });

  it('THE LIVE BEFORE/AFTER CONTRACT: the SAME real sampled idle% reading is admitted under one floor and held under a stricter one — proves the gate reacts to the actual numbers, not a canned verdict', () => {
    const file = join(telemetryRoot, `${dayKey}.jsonl`);
    writeFileSync(file, [
      busyLine(31, '2026-09-25T12:59:00.000Z'),
      busyLine(30, '2026-09-25T12:59:30.000Z'),
      busyLine(33, '2026-09-25T13:00:00.000Z'),
      busyLine(32, '2026-09-25T13:00:30.000Z'),
    ].join(''));
    const before = resolveLoadAdmission({ env: {}, root: telemetryRoot, now: NOW }); // default floor (15%)
    expect(before).toMatchObject({ held: false, idlePct: 31.5 }); // median of [30,31,32,33] -> (31+32)/2
    // AFTER: the identical real reading, only the floor config changed (a machine dialing WE_LOAD_ADMISSION_
    // MIN_IDLE_PCT up past today's own real idle%) — now HELD, off the exact same numbers.
    const after = resolveLoadAdmission({ env: { [LOAD_ADMISSION_MIN_IDLE_PCT_ENV]: '40' }, root: telemetryRoot, now: NOW });
    expect(after).toMatchObject({ held: true, idlePct: 31.5, minIdlePct: 40 });
  });

  it('a DIRECT JS-caller param (not just a CLI flag) is ALSO validated through the resolver\'s own clamp — a NaN/out-of-range param falls back to the default instead of bypassing the check', () => {
    const file = join(telemetryRoot, `${dayKey}.jsonl`);
    writeFileSync(file, [busyLine(10, '2026-09-25T13:00:00.000Z')].join(''));
    // regression: an earlier draft's `param ?? resolver(env)` let a caller-supplied NaN (or an out-of-range-but-
    // finite value like `0`) pass straight through unclamped — idle=10 is below the default floor (15), so a
    // correctly-falling-back NaN/0 override must still HOLD; a bypassed one would silently admit instead.
    for (const badMinIdlePct of [NaN, 0, -5, 200]) {
      const r = resolveLoadAdmission({ env: {}, minIdlePct: badMinIdlePct, root: telemetryRoot, now: NOW });
      expect(r).toMatchObject({ held: true, idlePct: 10, minIdlePct: DEFAULT_LOAD_ADMISSION_MIN_IDLE_PCT });
    }
    for (const badBackstop of [NaN, 0, -1]) {
      const r = resolveLoadAdmission({ env: {}, backstopPerCore: badBackstop, root: telemetryRoot, now: NOW });
      expect(r.backstopPerCore).toBe(DEFAULT_LOAD_ADMISSION_BACKSTOP_PER_CORE);
    }
  });

  it('a DIRECT JS-caller minPressureLevel/window param is ALSO validated — the same guarantee proven above for minIdlePct/backstopPerCore, closing the last two knobs', () => {
    const file = join(telemetryRoot, `${dayKey}.jsonl`);
    writeFileSync(file, [metricLine('host.mem.pressure_level', 2, '2026-09-25T13:00:00.000Z')].join(''));
    for (const badMinPressureLevel of [NaN, 1, 0, -1]) {
      const r = resolveLoadAdmission({ env: {}, minPressureLevel: badMinPressureLevel, root: telemetryRoot, now: NOW });
      // pressure=2 held against the DEFAULT floor (2) — a bypassed bad override (e.g. 1) would instead admit.
      expect(r).toMatchObject({ held: true, pressureLevel: 2, minPressureLevel: DEFAULT_LOAD_ADMISSION_MIN_PRESSURE_LEVEL });
    }
    writeFileSync(join(telemetryRoot, `${dayKey}.jsonl`), [
      busyLine(5, '2026-09-25T12:58:30.000Z'), // oldest — outside the DEFAULT window (4); a passthrough NaN/0
      // `window` would read ALL 5 samples instead (via `readLatestLoad`'s own `window > 0` guard, absent the
      // fallback), dragging this outlier back into the median.
      busyLine(40, '2026-09-25T12:59:00.000Z'),
      busyLine(41, '2026-09-25T12:59:30.000Z'),
      busyLine(42, '2026-09-25T13:00:00.000Z'),
      busyLine(43, '2026-09-25T13:00:30.000Z'),
    ].join(''));
    for (const badWindow of [NaN, 0, -1, 2.5]) {
      const r = resolveLoadAdmission({ env: {}, window: badWindow, root: telemetryRoot, now: NOW });
      // Falls back to the DEFAULT window (4) — median of [40,41,42,43], the oldest outlier (5) excluded.
      expect(r.idlePct).toBeCloseTo(41.5, 5);
    }
  });

  it('WE_LOAD_ADMISSION=off bypasses the read entirely (admits, no fixture file needed)', () => {
    const r = resolveLoadAdmission({ env: { [LOAD_ADMISSION_SWITCH_ENV]: 'off' }, root: telemetryRoot, now: NOW });
    expect(r).toEqual({ held: false, idlePct: null, minIdlePct: DEFAULT_LOAD_ADMISSION_MIN_IDLE_PCT, pressureLevel: null, minPressureLevel: DEFAULT_LOAD_ADMISSION_MIN_PRESSURE_LEVEL, load1: null, cores: null, perCore: null, backstopPerCore: DEFAULT_LOAD_ADMISSION_BACKSTOP_PER_CORE, bypassed: 'off', freePct: null, swapGrowthMb: null, warnMinFreePct: 20, warnSwapGrowthMb: 256 });
  });

  it('a knob param can never arm/disarm the off/CI bypass switches — the switches read the REAL env only, ignoring any param passed alongside them', () => {
    const file = join(telemetryRoot, `${dayKey}.jsonl`);
    writeFileSync(file, [busyLine(5, '2026-09-25T13:00:00.000Z')].join('')); // idle=5 — would HOLD if the bypass did not fire
    const offDespiteKnob = resolveLoadAdmission({ env: { [LOAD_ADMISSION_SWITCH_ENV]: 'off' }, minIdlePct: 50, root: telemetryRoot, now: NOW });
    expect(offDespiteKnob).toMatchObject({ held: false, bypassed: 'off' });
    const ciDespiteKnob = resolveLoadAdmission({ env: { CI: 'true' }, minIdlePct: 50, root: telemetryRoot, now: NOW });
    expect(ciDespiteKnob).toMatchObject({ held: false, bypassed: 'ci' });
  });

  it('CI=true bypasses the read entirely (admits — a CI runner is its own machine)', () => {
    const r = resolveLoadAdmission({ env: { CI: 'true' }, root: telemetryRoot, now: NOW });
    expect(r.held).toBe(false);
    expect(r.bypassed).toBe('ci');
  });
});

describe('the `load-status` CLI mode as a real process (#4343)', () => {
  it.each([
    [null, 1, null, 'admitted — mem pressure 1 (threshold 2)'],
    [null, 2, null, 'HELD — mem pressure 2 (>=2) warn corroboration unavailable: free ?% (?20%), swap ?MB (?256MB)'],
    [40, 1, null, 'admitted — cpu idle 40.0% (min 15%)'],
    [null, 1, 4, 'admitted — mem pressure 1 (threshold 2)'],
    [40, 2, 4, 'HELD — mem pressure 2 (>=2) warn corroboration unavailable: free ?% (?20%), swap ?MB (?256MB)'],
    [null, 1, 20, 'HELD — load1 20.00/4 cores (5.00 > backstop 4)'],
  ])('reports pressure and preserves held/idle/backstop precedence: idle=%j pressure=%j load1=%j', (idle, pressure, load1, text) => {
    const telemetryRoot = mkdtempSync(join(tmpdir(), 'load-admission-cli-test-'));
    try {
      const now = new Date();
      const timestamp = now.toISOString();
      const records = [metricLine('host.mem.pressure_level', pressure, timestamp)];
      if (idle != null) records.push(busyLine(idle, timestamp));
      if (load1 != null) records.push(metricLine('host.cpu.load1', load1, timestamp), metricLine('host.cpu.count', 4, timestamp));
      writeFileSync(join(telemetryRoot, `${utcDayKey(now)}.jsonl`), records.join(''));
      const env = { ...process.env };
      for (const key of ['CI', LOAD_ADMISSION_SWITCH_ENV, LOAD_ADMISSION_MIN_IDLE_PCT_ENV,
        LOAD_ADMISSION_MIN_PRESSURE_LEVEL_ENV, LOAD_ADMISSION_BACKSTOP_PER_CORE_ENV, LOAD_ADMISSION_WINDOW_ENV]) delete env[key];
      const args = [CLI, 'load-status', `--load-root=${telemetryRoot}`];
      expect(execFileSync(process.execPath, args, { encoding: 'utf8', env })).toBe(`${text}\n`);
      const decision = JSON.parse(execFileSync(process.execPath, [...args, '--json'], { encoding: 'utf8', env }));
      expect(decision).toMatchObject({
        held: text.startsWith('HELD'), pressureLevel: pressure, minPressureLevel: 2,
        idlePct: idle, perCore: load1 == null ? null : load1 / 4,
      });
    } finally {
      rmSync(telemetryRoot, { recursive: true, force: true });
    }
  });

  it('prints the admitted/held verdict as JSON, driven by --load-root + --min-idle-pct (the idle% path)', () => {
    const telemetryRoot = mkdtempSync(join(tmpdir(), 'load-admission-cli-test-'));
    try {
      const dayKey = utcDayKey(new Date());
      writeFileSync(join(telemetryRoot, `${dayKey}.jsonl`), [busyLine(20, new Date().toISOString())].join(''));
      const env = { ...process.env }; delete env.CI; delete env.WE_LOAD_ADMISSION;
      const admitted = JSON.parse(execFileSync(process.execPath, [CLI, 'load-status', '--json', `--load-root=${telemetryRoot}`, '--min-idle-pct=10'], { encoding: 'utf8', env }));
      expect(admitted).toMatchObject({ held: false, idlePct: 20, minIdlePct: 10 });
      const held = JSON.parse(execFileSync(process.execPath, [CLI, 'load-status', '--json', `--load-root=${telemetryRoot}`, '--min-idle-pct=25'], { encoding: 'utf8', env }));
      expect(held).toMatchObject({ held: true, idlePct: 20, minIdlePct: 25, reason: expect.stringMatching(/idle/i) });
    } finally {
      rmSync(telemetryRoot, { recursive: true, force: true });
    }
  });

  it('--window= round-trips through the real CLI child process with a VALID value — narrowing the window to the single latest sample flips the verdict', () => {
    const telemetryRoot = mkdtempSync(join(tmpdir(), 'load-admission-cli-test-'));
    try {
      const dayKey = utcDayKey(new Date());
      const base = Date.parse('2026-09-25T13:00:00.000Z');
      // Three OLD, low-idle samples followed by one recent, comfortable one.
      writeFileSync(join(telemetryRoot, `${dayKey}.jsonl`), [
        busyLine(8, new Date(base - 90_000).toISOString()),
        busyLine(8, new Date(base - 60_000).toISOString()),
        busyLine(8, new Date(base - 30_000).toISOString()),
        busyLine(50, new Date(base).toISOString()),
      ].join(''));
      const env = { ...process.env }; delete env.CI; delete env.WE_LOAD_ADMISSION;
      // window=4 (the default): median of [8,8,8,50] is 8 — below the default 15% floor — HELD.
      const wide = JSON.parse(execFileSync(process.execPath, [CLI, 'load-status', '--json', `--load-root=${telemetryRoot}`, '--window=4'], { encoding: 'utf8', env }));
      expect(wide).toMatchObject({ held: true, idlePct: 8 });
      // window=1: the flag actually narrowed the read to ONLY the latest sample (50) — now ADMITTED.
      const narrow = JSON.parse(execFileSync(process.execPath, [CLI, 'load-status', '--json', `--load-root=${telemetryRoot}`, '--window=1'], { encoding: 'utf8', env }));
      expect(narrow).toMatchObject({ held: false, idlePct: 50 });
    } finally {
      rmSync(telemetryRoot, { recursive: true, force: true });
    }
  });

  it('the load1/cores BACKSTOP still fires via the CLI when there is no idle/pressure sample at all', () => {
    const telemetryRoot = mkdtempSync(join(tmpdir(), 'load-admission-cli-test-'));
    try {
      const dayKey = utcDayKey(new Date());
      writeFileSync(join(telemetryRoot, `${dayKey}.jsonl`), [
        metricLine('host.cpu.load1', 10, new Date().toISOString()),
        metricLine('host.cpu.count', 4, new Date().toISOString()),
      ].join(''));
      const env = { ...process.env }; delete env.CI; delete env.WE_LOAD_ADMISSION;
      const admitted = JSON.parse(execFileSync(process.execPath, [CLI, 'load-status', '--json', `--load-root=${telemetryRoot}`, '--max-per-core=3'], { encoding: 'utf8', env }));
      expect(admitted).toMatchObject({ held: false, load1: 10, cores: 4, perCore: 2.5, backstopPerCore: 3 });
      const held = JSON.parse(execFileSync(process.execPath, [CLI, 'load-status', '--json', `--load-root=${telemetryRoot}`, '--max-per-core=2'], { encoding: 'utf8', env }));
      expect(held).toMatchObject({ held: true, load1: 10, cores: 4, perCore: 2.5, backstopPerCore: 2, reason: expect.stringMatching(/backstop/i) });
    } finally {
      rmSync(telemetryRoot, { recursive: true, force: true });
    }
  });

  it('a GARBAGE override value falls back to the documented default instead of silently disabling the check (NaN bypass regression)', () => {
    // regression: `Number('garbage')` is `NaN`, which is neither `null` nor `undefined` — a naive `flagValue ??
    // resolver(env)` would pass `NaN` straight through as if it were a real override, and `x < NaN` / `NaN > 0`
    // are always `false`, which silently disables the idle-check / widens the window to the whole day instead
    // of falling back to the default the way an OMITTED flag does.
    const telemetryRoot = mkdtempSync(join(tmpdir(), 'load-admission-cli-test-'));
    try {
      const dayKey = utcDayKey(new Date());
      writeFileSync(join(telemetryRoot, `${dayKey}.jsonl`), [busyLine(10, new Date().toISOString())].join(''));
      const env = { ...process.env }; delete env.CI; delete env.WE_LOAD_ADMISSION;
      const r = JSON.parse(execFileSync(process.execPath, [CLI, 'load-status', '--json', `--load-root=${telemetryRoot}`, '--min-idle-pct=garbage', '--window=garbage', '--max-per-core=garbage'], { encoding: 'utf8', env }));
      // idle=10 is below the DEFAULT floor (15) — a garbage override must fall back to it, not disable the check.
      expect(r).toMatchObject({ held: true, idlePct: 10, minIdlePct: DEFAULT_LOAD_ADMISSION_MIN_IDLE_PCT, backstopPerCore: DEFAULT_LOAD_ADMISSION_BACKSTOP_PER_CORE });
    } finally {
      rmSync(telemetryRoot, { recursive: true, force: true });
    }
  });

  it('an OUT-OF-RANGE-but-finite override (0, or 1 for pressure) also falls back to the default, matching what the resolver itself would reject from an env var', () => {
    // regression: `0`/`1` are FINITE, so a bare `Number.isFinite` guard alone is not enough — each override must
    // be re-checked against the SAME predicate its own resolver applies, or an out-of-range CLI value would
    // silently disable the check (`idlePct < 0` never holds) instead of falling back the way env does.
    const telemetryRoot = mkdtempSync(join(tmpdir(), 'load-admission-cli-test-'));
    try {
      const dayKey = utcDayKey(new Date());
      writeFileSync(join(telemetryRoot, `${dayKey}.jsonl`), [busyLine(10, new Date().toISOString())].join(''));
      const env = { ...process.env }; delete env.CI; delete env.WE_LOAD_ADMISSION;
      const r = JSON.parse(execFileSync(process.execPath, [CLI, 'load-status', '--json', `--load-root=${telemetryRoot}`, '--min-idle-pct=0', '--min-pressure-level=1', '--max-per-core=0'], { encoding: 'utf8', env }));
      expect(r).toMatchObject({ held: true, idlePct: 10, minIdlePct: DEFAULT_LOAD_ADMISSION_MIN_IDLE_PCT, minPressureLevel: DEFAULT_LOAD_ADMISSION_MIN_PRESSURE_LEVEL, backstopPerCore: DEFAULT_LOAD_ADMISSION_BACKSTOP_PER_CORE });
    } finally {
      rmSync(telemetryRoot, { recursive: true, force: true });
    }
  });

  it('the OLD pre-#4343 env var name (WE_LOAD_ADMISSION_MAX_PER_CORE) is INERT for the backstop — proves the rename actually took, never silently reinterpreting an old low-value override as the new, much-higher backstop', () => {
    const telemetryRoot = mkdtempSync(join(tmpdir(), 'load-admission-cli-test-'));
    try {
      const dayKey = utcDayKey(new Date());
      // A comfortably-idle, no-pressure reading with a load1/cores ratio (2.5) that sits BETWEEN the old primary
      // threshold (1.5) and the new backstop default (4) — held under the old semantics, admitted under the new.
      writeFileSync(join(telemetryRoot, `${dayKey}.jsonl`), [
        busyLine(50, new Date().toISOString()),
        metricLine('host.cpu.load1', 10, new Date().toISOString()),
        metricLine('host.cpu.count', 4, new Date().toISOString()),
      ].join(''));
      const env = { ...process.env, WE_LOAD_ADMISSION_MAX_PER_CORE: '1.5' }; // the OLD name, an OLD-style low value
      delete env.CI; delete env.WE_LOAD_ADMISSION;
      const r = JSON.parse(execFileSync(process.execPath, [CLI, 'load-status', '--json', `--load-root=${telemetryRoot}`], { encoding: 'utf8', env }));
      expect(r).toMatchObject({ held: false, backstopPerCore: DEFAULT_LOAD_ADMISSION_BACKSTOP_PER_CORE, perCore: 2.5 }); // NOT held — the old var never reached the backstop
    } finally {
      rmSync(telemetryRoot, { recursive: true, force: true });
    }
  });

  it('the PLAIN-TEXT (non --json) mode reports the real reading, in the idle → backstop → no-sample priority — never a flat "no sample" when a load1/cores reading exists and was merely admitted', () => {
    const telemetryRoot = mkdtempSync(join(tmpdir(), 'load-admission-cli-test-'));
    try {
      const dayKey = utcDayKey(new Date());
      const env = { ...process.env }; delete env.CI; delete env.WE_LOAD_ADMISSION;

      // 1. idle-held: the reason string flows straight through.
      writeFileSync(join(telemetryRoot, `${dayKey}.jsonl`), [busyLine(5, new Date().toISOString())].join(''));
      const idleHeld = execFileSync(process.execPath, [CLI, 'load-status', `--load-root=${telemetryRoot}`], { encoding: 'utf8', env });
      expect(idleHeld).toMatch(/^HELD — cpu idle 5% \(<15%\)/);

      // 2. no idle/pressure sample, but a real load1/cores reading exists and is ADMITTED — must report that
      //    reading, never a flat "no sample" (the #4343 review finding this test locks in).
      writeFileSync(join(telemetryRoot, `${dayKey}.jsonl`), [
        metricLine('host.cpu.load1', 4, new Date().toISOString()),
        metricLine('host.cpu.count', 4, new Date().toISOString()),
      ].join(''));
      const admittedBackstop = execFileSync(process.execPath, [CLI, 'load-status', `--load-root=${telemetryRoot}`], { encoding: 'utf8', env });
      expect(admittedBackstop).toMatch(/^admitted — load1 4\.00\/4 cores \(1\.00, backstop 4\)/);

      // 3. genuinely nothing sampled at all — the true "no sample" case.
      const emptyRoot = join(telemetryRoot, 'empty');
      mkdirSync(emptyRoot);
      const noSample = execFileSync(process.execPath, [CLI, 'load-status', `--load-root=${emptyRoot}`], { encoding: 'utf8', env });
      expect(noSample).toMatch(/^admitted — no sample\n$/);
    } finally {
      rmSync(telemetryRoot, { recursive: true, force: true });
    }
  });
});

// ── admission-no-fail-open: one cap source, a queue timeout DEFERS, a demand-scaled fast lane ───────────────
// Live 2026-10-10 13:30 ET: 6 `node (vitest)` processes against "cap 2 + 1 fast". The verify daemon's plist set
// WE_HEAVY_ADMISSION_CAP=4 / FAST_SLOTS=2 (six slots), every agent session read 2 + 1 (three slots): each side
// scanned a different slot range, so the daemon's slot-3…5 holders were invisible to the rest of the host.

const bigSelectedArgv = ['npx', 'vitest', 'run', ...Array.from({length:DEFAULT_FAST_MAX_FILES + 1}, (_, i) => `selected-${i}.test.mjs`)];
// A size-promoted explicit file list chained with a filterless whole-suite segment: the list must not hide the suite.
const bigSelectedThenSuiteArgv = ['sh', '-c', `${bigSelectedArgv.join(' ')} && npx vitest run`];
const quotedFilterlessArgv = [
  ['npm test-name containing a test filename', ['npm', 'run', 'test:unit', '--', '-t', 'loads a.test.ts']],
  ['Vitest test-name containing a test filename', ['npx', 'vitest', 'run', '-t', 'loads a.test.ts']],
  ['inline test-name containing a test filename', ['npx', 'vitest', 'run', '--testNamePattern=loads a.test.ts']],
  ['single-quoted shell option value', ['sh', '-c', "npx vitest run -t 'loads a.test.ts'"]],
  ['double-quoted shell option value', ['sh', '-c', 'npx vitest run -t "loads a.test.ts"']],
  ['escaped space in shell option value', ['sh', '-c', 'npx vitest run -t loads\\ a.test.ts']],
  ['concatenated shell option value', ['sh', '-c', 'npx vitest run -t loads" a.test.ts"']],
];
const wholeSuiteArgv = [
  ...quotedFilterlessArgv,
  ...['./${TEST_FILTER}', './$TEST_FILTER', './"${TEST_FILTER}"', './$(printf "")', './`printf ""`',
    './${TEST_FILTER}/', '../${TEST_FILTER}', 'prefix${TEST_FILTER}suffix'].map(filter =>
    [`unresolved prefixed filter ${filter}`, ['sh', '-c', `npx vitest run ${filter}`]]),
  ['unresolved prefix alongside a selected file', ['sh', '-c', 'npx vitest run a.test.ts ./${TEST_FILTER}']],
  ['selected file after an unresolved prefix', ['sh', '-c', 'npx vitest run ./${TEST_FILTER} a.test.ts']],
  ['selected file alongside a match-all filter', ['npx', 'vitest', 'run', 'a.test.ts', './']],
  ['npm run test:unit', ['npm', 'run', 'test:unit']],
  ['npm test', ['npm', 'test']],
  ['vitest run', ['npx', 'vitest', 'run']],
  ...['&>out', '&> out', '&>>out', '&>> out', '>out', '>> out', '2>&1 | tee out', '2>err | tee out', '| tee out', '|& tee out', '> "test results.ts"', '{log}>out', '<input'].map(suffix =>
    [`untargeted vitest with shell redirection ${suffix}`, ['bash', '-c', `npx vitest run ${suffix}`]]),
  ...['&&', ';', '||', '\n'].flatMap(separator => [
    [`selected run ${separator} untargeted --run`, ['sh', '-c', `npx vitest run a.test.mjs ${separator} npx vitest --run`]],
    [`untargeted --run ${separator} selected run`, ['sh', '-c', `npx vitest --run ${separator} npx vitest run a.test.mjs`]],
  ]),
  ...['>','> ; echo done','> >out','<<EOF','>(cat)'].map(suffix =>
    [`unreadable redirection fails closed ${suffix}`, ['bash', '-c', `npx vitest run a.test.mjs ${suffix}`]]),
  ['npm run test:coverage', ['npm', 'run', 'test:coverage']],
  ['vitest run --coverage (no files)', ['npx', 'vitest', 'run', '--coverage']],
  ['shell-wrapped coverage', ['sh', '-c', 'npx vitest run --coverage']],
  ['nested shell-wrapped coverage', ['bash', '-lc', "sh -c 'npx vitest run --coverage'"]],
  ['shell-wrapped quoted coverage option', ['sh', '-c', 'npx vitest run "--coverage"']],
  ['shell-wrapped split coverage option', ['sh', '-c', 'npx vitest run --cov"erage"']],
  ['shell-wrapped escaped coverage option', ['sh', '-c', 'npx vitest run --cov\\erage']],
  ['unreadable shell-wrapped coverage', ['sh', '-c', "npx vitest run --coverage '"]],
  ['shell-wrapped coverage value with spaces', ['sh', '-c', "npx vitest run --coverage.include 'src/a b.ts'"]],
  ['shell-wrapped npm coverage', ['sh', '-c', 'npm run test:coverage']],
  ['shell-wrapped npm coverage forwarding', ['sh', '-c', 'npm run test:coverage -- --coverage.include src/foo.ts']],
  ['coverage chain with one whole suite', ['sh', '-c', 'npx vitest run a.test.mjs --coverage && npx vitest run --coverage']],
  ...['true', 'false'].flatMap(value => [
    [`separate boolean --silent ${value}`, ['npx', 'vitest', 'run', '--silent', value]],
    [`equals boolean --silent=${value}`, ['npx', 'vitest', 'run', `--silent=${value}`]],
    [`short boolean -u ${value}`, ['npx', 'vitest', 'run', '-u', value]],
    [`shell-wrapped quoted boolean ${value}`, ['sh', '-c', `npx vitest run --silent '${value}'`]],
    [`forwarded npm boolean ${value}`, ['npm', 'run', 'test:unit', '--', '--silent', value]],
    [`coverage boolean ${value}`, ['npx', 'vitest', 'run', '--coverage', value]],
    [`nested coverage boolean ${value}`, ['npx', 'vitest', 'run', '--coverage.enabled', value]],
  ]),
  ['vitest run --coverage --coverage.thresholds.lines=0', ['npx', 'vitest', 'run', '--coverage', '--coverage.thresholds.lines=0']],
  ['vitest run --coverage.thresholds.lines 0', ['npx', 'vitest', 'run', '--coverage', '--coverage.thresholds.lines', '0']],
  ['vitest run --coverage --coverage.include src/foo.ts', ['npx', 'vitest', 'run', '--coverage', '--coverage.include', 'src/foo.ts']],
  ['vitest run --coverage.include=src/foo.ts', ['npx', 'vitest', 'run', '--coverage.include=src/foo.ts']],
  ['vitest run --coverage.include "src/a b.ts"', ['npx', 'vitest', 'run', '--coverage.include', 'src/a b.ts']],
  ['vitest run --coverage.exclude=\'x y.ts\'', ['npx', 'vitest', 'run', '--coverage', '--coverage.exclude=x y.ts']],
  ['npm run test:coverage -- --coverage.include src/foo.ts', ['npm', 'run', 'test:coverage', '--', '--coverage.include', 'src/foo.ts']],
  // A quoted option value that holds a space is ONE word: its second half is never a positional filter.
  ['vitest run --reporter json --outputFile <spaced>', ['npx', 'vitest', 'run', '--reporter', 'json', '--outputFile', 'test results.json']],
  ['vitest run --outputFile=<spaced>', ['npx', 'vitest', 'run', '--outputFile=test results.json']],
  ['vitest run -t <spaced name>', ['npx', 'vitest', 'run', '-t', 'some test name']],
  ['vitest run --outputFile <spaced, test-file-like>', ['npx', 'vitest', 'run', '--outputFile', 'my.test results.ts']],
  ['npm run test:unit -- --outputFile <spaced>', ['npm', 'run', 'test:unit', '--', '--outputFile', 'test results.json']],
  ['sh -c with a quoted spaced value', ['sh', '-c', "npx vitest run --outputFile 'test results.json'"]],
  ['a separator inside a quoted value', ['npx', 'vitest', 'run', '-t', 'a; b && c | d']],
  ['a lone & inside a quoted value', ['npx', 'vitest', 'run', '--outputFile', 'a & b.json']],
  // Words that are not arguments: a comment, a closing group word.
  ['a trailing comment', ['sh', '-c', 'npx vitest run # only foo']],
  ['a comment after a flag', ['sh', '-c', 'npx vitest run --silent # foo']],
  ['a closing group word', ['sh', '-c', '( npx vitest run )']],
  // A substitution or expansion keeps its own spaced, quoted text inside one word.
  ['a quoted $(…) holding a nested quoted space', ['sh', '-c', 'npx vitest run --outputFile "$(mktemp -p "/tmp/x y")"']],
  ['a quoted $(…) holding a nested echo', ['sh', '-c', 'npx vitest run --outputFile "$(echo "a b")"']],
  ['a quoted backtick span holding a nested quoted space', ['sh', '-c', 'npx vitest run --outputFile "`mktemp "/tmp/a b"`"']],
  ['an unquoted ${…} expansion holding a space', ['sh', '-c', 'npx vitest run --outputFile ${X:-foo bar}']],
  // A command word split by quotes is still `vitest`, though the shared classifier does not see it.
  ['a double-quote-split command word', ['sh', '-c', 'npx vit"est" run']],
  ['a single-quote-split command word', ['sh', '-c', "npx v'itest' run"]],
];
// Coverage options never hide or replace an explicit test target.
const coverageSelectedArgv = [
  ['coverage + file', ['npx', 'vitest', 'run', '--coverage', 'a.test.mjs']],
  ['nested option + file', ['npx', 'vitest', 'run', '--coverage', '--coverage.thresholds.lines=0', 'a.test.mjs']],
  ['value-taking nested option + file', ['npx', 'vitest', 'run', '--coverage', '--coverage.include', 'src/foo.ts', 'a.test.mjs']],
  ['boolean nested option + file', ['npx', 'vitest', 'run', '--coverage.enabled', 'a.test.mjs']],
  ['shell coverage + file', ['sh', '-c', 'npx vitest run --coverage a.test.mjs']],
  ['shell coverage value + file', ['sh', '-c', "npx vitest run --coverage.include 'src/a b.ts' a.test.mjs"]],
  ['coverage boolean value + file', ['npx', 'vitest', 'run', '--coverage.enabled', 'false', 'a.test.mjs']],
  ['npm forwarded coverage + file', ['npm', 'run', 'test:coverage', '--', '--coverage', 'a.test.mjs']],
];
// Any positional filter is targeted: a directory or a name substring, not only a test file (docs/agent/testing.md).
const filterSelectedArgv = [
  ['single targeted run control', ['sh', '-c', 'npx vitest run a.test.mjs']],
  ['targeted --run control', ['sh', '-c', 'npx vitest --run a.test.mjs']],
  ['targeted mixed run chain', ['sh', '-c', 'npx vitest run a.test.mjs && npx vitest --run b.test.mjs']],
  ...['&>out', '2>&1 | tee out', '| tee vitest.log', '> "test results.ts"'].map(suffix =>
    [`targeted run with shell redirection ${suffix}`, ['bash', '-c', `npx vitest run a.test.mjs ${suffix}`]]),
  ['quoted shell operators are a filter', ['sh', '-c', 'npx vitest run "a&>b|c.test.mjs"']],
  ['escaped shell operators are a filter', ['sh', '-c', 'npx vitest run a\\&\\>b\\|c.test.mjs']],
  ['redirection before the filter', ['sh', '-c', 'npx vitest run >out a.test.mjs']],
  ['redirection between an option and its value', ['sh', '-c', 'npx vitest run --reporter >out verbose a.test.mjs']],
  ['quoted descriptor is a filter', ['sh', '-c', 'npx vitest run "2">out']],
  ['number before combined redirection is a filter', ['bash', '-c', 'npx vitest run 2&>out']],
  ['related run in a selected chain', ['sh', '-c', 'npx vitest run a.test.mjs && npx vitest related src/a.mjs --run']],
  ['vitest run <directory>', ['npx', 'vitest', 'run', 'scripts/readiness/']],
  ['vitest run <substring>', ['npx', 'vitest', 'run', 'heavy-admission']],
  ['npm run test:unit -- <directory>', ['npm', 'run', 'test:unit', '--', 'scripts/readiness/']],
  ['npm run test:unit -- <substring>', ['npm', 'run', 'test:unit', '--', 'heavy-admission']],
  ['vitest run --silent <directory>', ['npx', 'vitest', 'run', '--silent', 'scripts/readiness/']],
  ['vitest run --silent false <substring>', ['npx', 'vitest', 'run', '--silent', 'false', 'heavy-admission']],
  ['vitest run --silent true <directory>', ['npx', 'vitest', 'run', '--silent', 'true', 'scripts/readiness/']],
  ['vitest run --silent=false <substring>', ['npx', 'vitest', 'run', '--silent=false', 'heavy-admission']],
  ['vitest run -- false', ['npx', 'vitest', 'run', '--', 'false']],
  ['vitest run -- --silent false', ['npx', 'vitest', 'run', '--', '--silent', 'false']],
  ['vitest run -- --coverage', ['npx', 'vitest', 'run', '--', '--coverage']],
  ['vitest run --coverage <substring>', ['npx', 'vitest', 'run', '--coverage', 'heavy-admission']],
  ['vitest run --reporter verbose <substring>', ['npx', 'vitest', 'run', '--reporter', 'verbose', 'heavy-admission']],
  ['vitest run --no-coverage <directory>', ['npx', 'vitest', 'run', '--no-coverage', 'scripts/readiness/']],
  ['vitest run -- <substring>', ['npx', 'vitest', 'run', '--', 'heavy-admission']],
  // A quoted spaced value is one word, so a real filter after it is still found, and a spaced filter is one filter.
  ['vitest run --outputFile <spaced> <substring>', ['npx', 'vitest', 'run', '--outputFile', 'test results.json', 'heavy-admission']],
  ['vitest run -t <spaced name> <directory>', ['npx', 'vitest', 'run', '-t', 'some test name', 'scripts/readiness/']],
  ['npm test-name plus an explicit file', ['npm', 'run', 'test:unit', '--', '-t', 'loads a.test.ts', 'real.test.ts']],
  ['vitest run <spaced directory>', ['npx', 'vitest', 'run', 'my dir/']],
  ['sh -c with a quoted spaced value and a filter', ['sh', '-c', "npx vitest run --outputFile 'a b.json' heavy-admission"]],
  ['a file followed by a comment', ['sh', '-c', 'npx vitest run a.test.mjs # note']],
  ['a substring inside a group', ['sh', '-c', '( npx vitest run heavy-admission )']],
  ['a nested-quote $(…) value then a filter', ['sh', '-c', 'npx vitest run --outputFile "$(mktemp -p "/tmp/x y")" heavy-admission']],
  ['a # inside a word is not a comment', ['sh', '-c', 'npx vitest run a#b.test.mjs']],
  ['a selected chain naming a file', ['sh', '-c', 'npm run check:standards && npx vitest run a.test.mjs']],
];
// A flag value or a redirection is never a filter: these remain whole suites.
const filterlessWholeSuiteArgv = [
  ['vitest run --reporter verbose', ['npx', 'vitest', 'run', '--reporter', 'verbose']],
  ['vitest run --silent', ['npx', 'vitest', 'run', '--silent']],
  ['vitest run > out.log', ['sh', '-c', 'npx vitest run > out.log']],
  // A filtered `vitest run` never exempts a whole-suite segment chained next to it.
  ['a filtered vitest run && npm run test:unit', ['sh', '-c', 'npx vitest run foo.test.mjs && npm run test:unit']],
  ['npm run test:unit; a filtered vitest run', ['sh', '-c', 'npm run test:unit; npx vitest run heavy-admission']],
  // A word that matches (nearly) every test, or expands to something unknown, is not a targeted filter.
  ['vitest run .', ['npx', 'vitest', 'run', '.']],
  ['vitest run ./', ['npx', 'vitest', 'run', './']],
  ['vitest run *', ['npx', 'vitest', 'run', '*']],
  ['vitest run $UNSET', ['sh', '-c', 'npx vitest run $UNSET']],
];
const wholeSuiteRefusal = "whole suite is CI's job (R913); run selected/related tests";

describe('heavyAdmission.wholeSuite policy cascade', () => {
  it('defaults to allow and logs its standard source', () => {
    const p = resolveAdmissionPolicy({env:{}});
    expect.soft(ADMISSION_POLICY_STANDARD.wholeSuite).toBe('allow');
    expect.soft(p.settings.wholeSuite).toBe('allow');
    expect.soft(p.sources.wholeSuite).toBe('standard');
    expect(formatAdmissionPolicy(p)).toContain('wholeSuite=allow (standard)');
  });

  it.each([
    ['platform', {platform:{wholeSuite:'refuse'}}],
    ['tool', {platform:{wholeSuite:'allow'}, tool:{wholeSuite:'refuse'}}],
    ['env WE_HEAVY_ADMISSION_WHOLE_SUITE', {platform:{wholeSuite:'allow'}, tool:{wholeSuite:'allow'}, env:{WE_HEAVY_ADMISSION_WHOLE_SUITE:'refuse'}}],
  ])('resolves refuse from %s on the shared pool and logs its source', (source, options) => {
    const p = resolveAdmissionPolicy({env:{}, ...options});
    expect.soft(p.settings.wholeSuite).toBe('refuse');
    expect.soft(p.sources.wholeSuite).toBe(source);
    expect.soft(p.ignored).toEqual([]);
    expect(formatAdmissionPolicy(p)).toContain(`wholeSuite=refuse (${source})`);
  });

  it.each([
    ['platform.wholeSuite', {platform:{wholeSuite:'sometimes'}}],
    ['tool.wholeSuite', {tool:{wholeSuite:'sometimes'}}],
    ['env WE_HEAVY_ADMISSION_WHOLE_SUITE', {env:{WE_HEAVY_ADMISSION_WHOLE_SUITE:'sometimes'}}],
  ])('invalid %s falls back to allow and logs the invalid value and default source', (source, options) => {
    const p = resolveAdmissionPolicy({env:{}, ...options});
    expect.soft(p.settings.wholeSuite).toBe('allow');
    expect.soft(p.sources.wholeSuite).toBe('standard');
    expect.soft(p.invalid.join(' ')).toContain(source);
    const line = formatAdmissionPolicy(p);
    expect.soft(line).toContain('wholeSuite=allow (standard)');
    expect(line).toMatch(/invalid:.*sometimes/);
  });

  it('loads wholeSuite from the heavyAdmission preferences block', () => {
    const prefs = join(lockRoot, 'whole-suite-preferences.json');
    writeFileSync(prefs, JSON.stringify({heavyAdmission:{wholeSuite:'refuse'}}));
    const p = loadAdmissionPolicy({env:{WE_PLATFORM_PREFERENCES:prefs}, checkoutRoot:lockRoot});
    expect.soft(p.settings.wholeSuite).toBe('refuse');
    expect.soft(p.sources.wholeSuite).toBe('platform');
    expect(formatAdmissionPolicy(p)).toContain('wholeSuite=refuse (platform)');
  });
});

describe('wholeSuite local admission and CLI entry', () => {
  it.each(filterSelectedArgv)('wholeSuite guard passes targeted %s independently of host capacity', async (_label, argv) => {
    const policy = resolveAdmissionPolicy({platform:{wholeSuite:'refuse', remote:{enabled:false}}, env:{}});
    const log = vi.fn();
    expect(await runWithRemoteDecision({ hostOverloaded: () => false, loadPerCore: () => 0,argv, policy, cwd:lockRoot, lockRoot, env:{}, log})).toEqual({handled:false});
    expect(log.mock.calls.flat().join('')).not.toContain(wholeSuiteRefusal);
  });

  it.each([
    ['shell-wrapped coverage', ['sh', '-c', 'npx vitest run --coverage']],
    ['separate boolean value', ['npx', 'vitest', 'run', '--silent', 'false']],
  ])('refuses %s even when remote execution is disabled', async (_label, argv) => {
    const remoteExec = vi.fn();
    const policy = resolveAdmissionPolicy({platform:{wholeSuite:'refuse', remote:{enabled:false}}, env:{}});
    const root = join(lockRoot, 'remote-disabled');
    const result = await runWithRemoteDecision({ hostOverloaded: () => false, loadPerCore: () => 0,argv, policy, env:{}, cwd:lockRoot, lockRoot:root, remoteExec, log:vi.fn()});
    expect(result).toEqual({handled:true, exitCode:125});
    expect(remoteExec).not.toHaveBeenCalled();
    expect(existsSync(root)).toBe(false);
  });

  it.each(wholeSuiteArgv)('refuse blocks %s before a local slot is acquired or a child runs', async (_label, argv) => {
    const root = join(lockRoot, 'not-yet-acquired');
    const exec = vi.fn(); const log = vi.fn();
    const policy = resolveAdmissionPolicy({platform:{wholeSuite:'refuse'}, env:{}});
    const result = await runUnderAdmission({lockRoot:root, cap:2, owner:'WHOLE', command:argv.map(shellQuoteWord).join(' '),
      cwd:lockRoot, policy, env:{}, exec, log, now:() => T0, sleep:async () => { throw Error('must not wait'); }});
    expect.soft(exec).not.toHaveBeenCalled();
    expect.soft(existsSync(root)).toBe(false);
    expect.soft(log.mock.calls.flat().join('')).toContain(wholeSuiteRefusal);
    expect.soft(log.mock.calls.flat().join('')).toContain('wholeSuite=refuse (platform)');
    expect(result.exitCode).toBe(125);
  });

  it.each(filterSelectedArgv)('refuse admits the targeted %s to run locally', async (_label, argv) => {
    const exec = vi.fn(); const log = vi.fn();
    const policy = resolveAdmissionPolicy({platform:{wholeSuite:'refuse'}, env:{}});
    const result = await runUnderAdmission({ hostAdmission: () => ({ admitted: true }),lockRoot:join(lockRoot, 'filter-admitted'), cap:2, owner:'FILTER', command:argv.map(shellQuoteWord).join(' '),
      cwd:lockRoot, policy, env:{}, exec, log, now:() => T0, sleep:async () => {}});
    expect.soft(log.mock.calls.flat().join('')).not.toContain(wholeSuiteRefusal);
    expect.soft(exec).toHaveBeenCalledTimes(1);
    expect(result.exitCode).toBe(0);
  });

  it.each(filterlessWholeSuiteArgv)('refuse still blocks %s: a flag value or redirection is not a filter', async (_label, argv) => {
    const exec = vi.fn(); const log = vi.fn();
    const policy = resolveAdmissionPolicy({platform:{wholeSuite:'refuse'}, env:{}});
    const result = await runUnderAdmission({lockRoot:join(lockRoot, 'filterless-refused'), cap:2, owner:'FILTERLESS', command:argv.map(shellQuoteWord).join(' '),
      cwd:lockRoot, policy, env:{}, exec, log, now:() => T0, sleep:async () => { throw Error('must not wait'); }});
    expect.soft(exec).not.toHaveBeenCalled();
    expect.soft(log.mock.calls.flat().join('')).toContain(wholeSuiteRefusal);
    expect(result.exitCode).toBe(125);
  });

  it.each([
    ['npm whole suite', ['npm', 'run', 'test:unit']],
    ['combined Bash redirection', ['bash', '-c', 'npx vitest run &>out']],
    ['spaced combined Bash redirection', ['bash', '-c', 'npx vitest run &> out']],
    ['descriptor duplication and pipe', ['bash', '-c', 'npx vitest run 2>&1 | tee out']],
    ['selected run chained with untargeted --run', ['sh', '-c', 'npx vitest run a.test.mjs && npx vitest --run']],
    ['shell-wrapped coverage', ['sh', '-c', 'npx vitest run --coverage']],
    ['separate boolean value', ['npx', 'vitest', 'run', '--silent', 'false']],
  ])('CLI run refuses %s before executing the child or taking a local slot', (_label, argv) => {
    const pool = join(lockRoot, '.lanes');
    const root = join(pool, '.admission', 'heavy');
    mkdirSync(root, {recursive:true});
    const bin = join(lockRoot, 'bin'); mkdirSync(bin);
    const ran = join(lockRoot, 'child-ran');
    // If admission regresses, this harmless stand-in records execution instead of launching a suite.
    writeFileSync(join(bin, 'npm'), '#!/bin/sh\n: > "$WHOLE_SUITE_CHILD_MARKER"\n', {mode:0o755});
    writeFileSync(join(bin, 'npx'), '#!/bin/sh\n: > "$WHOLE_SUITE_CHILD_MARKER"\n', {mode:0o755});
    const prefs = join(lockRoot, 'cli-whole-suite.json');
    writeFileSync(prefs, JSON.stringify({heavyAdmission:{wholeSuite:'refuse', remote:{enabled:false}}}));
    const r = spawnSync(process.execPath, [CLI, 'run', '--local', '--wait-ms=0', '--', ...argv], {
      cwd:lockRoot, env:cliEnv(pool, {PATH:bin + ':' + process.env.PATH, WHOLE_SUITE_CHILD_MARKER:ran,
        WE_PLATFORM_PREFERENCES:prefs, VITEST:'true', WE_HEAVY_ADMISSION_WHOLE_SUITE:'refuse'}),
      encoding:'utf8', timeout:10000, maxBuffer:1024*1024,
    });
    expect.soft(r.error).toBeUndefined();
    expect.soft(existsSync(ran)).toBe(false);
    expect.soft(readdirSync(root)).toEqual([]);
    expect.soft(r.stderr).toContain(wholeSuiteRefusal);
    expect.soft(r.stderr).toContain('wholeSuite=refuse (env WE_HEAVY_ADMISSION_WHOLE_SUITE)');
    expect(r.status).toBe(125);
  });
});

describe('resolveAdmissionPolicy — the one cascade every process reads (standard → platform → tool → env)', () => {
  it('the standard: cap 2, 1 fast slot, a queue timeout DEFERS, no fast-lane scaling', () => {
    const p = resolveAdmissionPolicy({});
    expect(p.settings).toMatchObject({ cap: 2, fastSlots: 1, onTimeout: 'defer',
      fastScale: { maxSlots: null, minShortWaiters: 3, minShortShare: 0.6, minCpuIdlePct: 30, maxMemPressureLevel: 1 } });
    expect(p.settings).toEqual(ADMISSION_POLICY_STANDARD);
    expect(p.sources).toMatchObject({ cap: 'standard', fastSlots: 'standard', onTimeout: 'standard' });
  });

  it('layers platform under tool (private pool), and names each leaf\'s source', () => {
    const p = resolveAdmissionPolicy({ platform: { cap: 3, onTimeout: 'run' }, tool: { cap: 4, fastScale: { maxSlots: 3 } }, env: { LANE_POOL_ROOT: '/tmp/private-pool' } });
    expect(p.settings).toMatchObject({ cap: 4, fastSlots: 1, onTimeout: 'run', fastScale: { maxSlots: 3 } });
    expect(p.sources).toMatchObject({ cap: 'tool', onTimeout: 'platform', 'fastScale.maxSlots': 'tool', fastSlots: 'standard' });
  });

  it('IGNORES a per-process cap / fast-slot env on the shared host pool and names the divergence', () => {
    const p = resolveAdmissionPolicy({ env: { WE_HEAVY_ADMISSION_CAP: '4', WE_HEAVY_ADMISSION_FAST_SLOTS: '2' } });
    expect(p.settings).toMatchObject({ cap: 2, fastSlots: 1 });
    expect(p.ignored.join('\n')).toMatch(/WE_HEAVY_ADMISSION_CAP=4/);
    expect(p.ignored.join('\n')).toMatch(/WE_HEAVY_ADMISSION_FAST_SLOTS=2/);
  });

  it('honours the cap env for a PRIVATE pool (LANE_POOL_ROOT set: a test or soak sandbox no other process shares)', () => {
    const p = resolveAdmissionPolicy({ env: { LANE_POOL_ROOT: '/tmp/private-pool', WE_HEAVY_ADMISSION_CAP: '5', WE_HEAVY_ADMISSION_FAST_SLOTS: '0' } });
    expect(p.settings).toMatchObject({ cap: 5, fastSlots: 0 });
    expect(p.sources.cap).toBe('env WE_HEAVY_ADMISSION_CAP');
    expect(p.ignored).toEqual([]);
  });

  it('onTimeout is per-caller behaviour, so its env is honoured anywhere; an invalid value never overrides', () => {
    expect(resolveAdmissionPolicy({ env: { WE_HEAVY_ADMISSION_ON_TIMEOUT: 'run' } }).settings.onTimeout).toBe('run');
    const bad = resolveAdmissionPolicy({ env: { WE_HEAVY_ADMISSION_ON_TIMEOUT: 'maybe' }, platform: { cap: 0 } });
    expect(bad.settings).toMatchObject({ onTimeout: 'defer', cap: 2 });
    expect(bad.invalid.join('\n')).toMatch(/WE_HEAVY_ADMISSION_ON_TIMEOUT/);
    expect(bad.invalid.join('\n')).toMatch(/platform\.cap/);
  });

  it.each([
    ['busyBackoffMs', 999, false], ['busyBackoffMs', 1000, true], ['busyBackoffMs', 'x', false],
    ['busyWaitMs', 0, true], ['busyWaitMs', -1, false], ['busyWaitMs', 24 * 60 * 60_000, true], ['busyWaitMs', 24 * 60 * 60_000 + 1, false],
  ])('forge-busy wait setting remote.%s=%s is %s', (key, value, ok) => {
    const p = resolveAdmissionPolicy({ platform: { remote: { [key]: value } } });
    const dflt = { busyWaitMs: 600000, busyBackoffMs: 45000 }[key];
    expect(p.settings.remote[key]).toBe(ok ? value : dflt); // an invalid value never overrides the default
    expect(p.invalid.join('\n').includes(key)).toBe(!ok);
  });

  it('formatAdmissionPolicy names logged values with their sources', () => {
    const line = formatAdmissionPolicy(resolveAdmissionPolicy({ env: { WE_HEAVY_ADMISSION_CAP: '4' } }));
    expect(line).toMatch(/cap=2 \(standard\)/);
    expect(line).toMatch(/onTimeout=defer \(standard\)/);
    expect(line).toMatch(/ignored: .*WE_HEAVY_ADMISSION_CAP=4/);
  });

  it('omits standard warn defaults but logs explicit default-valued overrides with their sources', () => {
    const baseline = resolveAdmissionPolicy({ env: {} });
    expect(formatAdmissionPolicy(baseline)).not.toContain('warnMinFreePct=');
    expect(formatAdmissionPolicy(baseline)).not.toContain('warnSwapGrowthMb=');
    const explicit = resolveAdmissionPolicy({ platform: { warnMinFreePct: 20, warnSwapGrowthMb: 256 }, env: {} });
    expect(formatAdmissionPolicy(explicit)).toContain('warnMinFreePct=20 (platform)');
    expect(formatAdmissionPolicy(explicit)).toContain('warnSwapGrowthMb=256 (platform)');
  });
});

describe('resolveCap / resolveFastSlots — every process on the host pool agrees (the live divergence)', () => {
  let prefs;
  beforeEach(() => { prefs = join(lockRoot, 'platform-preferences.json'); });
  const daemonEnv = () => ({ WE_PLATFORM_PREFERENCES: prefs, WE_HEAVY_ADMISSION_CAP: '4', WE_HEAVY_ADMISSION_FAST_SLOTS: '2' });
  const sessionEnv = () => ({ WE_PLATFORM_PREFERENCES: prefs, WE_HEAVY_ADMISSION_CAP: '2' });

  it('a daemon with the plist env and an agent session resolve the SAME cap and fast slots', () => {
    expect(resolveCap(daemonEnv())).toBe(resolveCap(sessionEnv()));
    expect(resolveFastSlots(daemonEnv())).toBe(resolveFastSlots(sessionEnv()));
    expect(resolveCap(daemonEnv())).toBe(DEFAULT_ADMISSION_CAP);
  });

  it('the host-wide platform preference moves every process together', () => {
    writeFileSync(prefs, JSON.stringify({ heavyAdmission: { cap: 3, fastSlots: 2 } }));
    expect([resolveCap(daemonEnv()), resolveCap(sessionEnv())]).toEqual([3, 3]);
    expect([resolveFastSlots(daemonEnv()), resolveFastSlots(sessionEnv())]).toEqual([2, 2]);
  });

  it('a private pool keeps its own env cap (tests and soak sandboxes)', () => {
    expect(resolveCap({ WE_PLATFORM_PREFERENCES: prefs, LANE_POOL_ROOT: lockRoot, WE_HEAVY_ADMISSION_CAP: '5' })).toBe(5);
  });
});

describe('shared-pool capacity — naming the host pool explicitly, or a checkout-local settings file, never makes a caller private', () => {
  const CAPS = { WE_HEAVY_ADMISSION_CAP: '4', WE_HEAVY_ADMISSION_FAST_SLOTS: '2' };
  const caps = (p) => [p.settings.cap, p.settings.fastSlots];

  it.each([
    ['the exact host pool path', '/workspace/.lanes'],
    ['a trailing slash', '/workspace/.lanes/'],
    ['a dot segment', '/workspace/./.lanes'],
    ['a .. segment', '/workspace/other/../.lanes'],
  ])('LANE_POOL_ROOT naming the host pool (%s) resolves the same cap / fast slots as no override', (_why, pool) => {
    const checkoutRoot = '/workspace/web-everything';
    const plain = resolveAdmissionPolicy({ env: {}, checkoutRoot });
    const named = resolveAdmissionPolicy({ env: { LANE_POOL_ROOT: pool, ...CAPS }, checkoutRoot });
    expect(caps(named)).toEqual(caps(plain));
    expect(caps(named)).toEqual([2, 1]);
    expect(named.ignored.join('\n')).toMatch(/WE_HEAVY_ADMISSION_CAP=4/);
  });

  it('a lane clone of the same workspace sees the same host pool', () => {
    const p = resolveAdmissionPolicy({ env: { LANE_POOL_ROOT: '/workspace/.lanes', ...CAPS }, checkoutRoot: '/workspace/.lanes/web-everything/lane-2' });
    expect(caps(p)).toEqual([2, 1]);
  });

  it('a pool that is genuinely elsewhere stays private and honours the env', () => {
    const p = resolveAdmissionPolicy({ env: { LANE_POOL_ROOT: '/tmp/sandbox-pool', ...CAPS }, checkoutRoot: '/workspace/web-everything' });
    expect(caps(p)).toEqual([4, 2]);
  });

  it('the tool layer (checkout-local settings) is ignored for shared capacity but still applies on a private pool', () => {
    const tool = { cap: 4, fastSlots: 2, fastScale: { maxSlots: 5 }, onTimeout: 'run' };
    const shared = resolveAdmissionPolicy({ platform: { cap: 2, fastSlots: 1 }, tool, env: {}, checkoutRoot: '/workspace/.lanes/web-everything/lane-2' });
    expect(caps(shared)).toEqual([2, 1]);
    expect(shared.settings.fastScale.maxSlots).toBeNull();
    expect(shared.settings.onTimeout).toBe('run');
    expect(shared.ignored.join('\n')).toMatch(/tool\.cap=4/);
    const priv = resolveAdmissionPolicy({ platform: { cap: 2, fastSlots: 1 }, tool, env: { LANE_POOL_ROOT: '/tmp/sandbox-pool' }, checkoutRoot: '/workspace/.lanes/web-everything/lane-2' });
    expect(caps(priv)).toEqual([4, 2]);
    expect(priv.settings.fastScale.maxSlots).toBe(5);
  });

  it('a pinned snapshot outside the workspace (no checkout hint) still treats the real host pool as shared', () => {
    const hostPool = join(userInfo().homedir, 'workspace', '.lanes');
    expect(resolveCap({ LANE_POOL_ROOT: hostPool, ...CAPS })).toBe(resolveCap({}));
    expect(resolveFastSlots({ LANE_POOL_ROOT: `${hostPool}/`, ...CAPS })).toBe(resolveFastSlots({}));
    expect(resolveCap({ LANE_POOL_ROOT: hostPool, ...CAPS }, join(lockRoot, 'elsewhere', 'web-everything'))).toBe(resolveCap({}));
  });

  it('a symlink to the host pool, and a not-yet-created host pool spelled through a symlinked ancestor, are both shared', () => {
    const ws = join(lockRoot, 'ws'); mkdirSync(join(ws, '.lanes'), { recursive: true });
    const link = join(lockRoot, 'link'); symlinkSync(join(ws, '.lanes'), link);
    const checkout = join(ws, 'web-everything');
    expect(privateAdmissionPool({ LANE_POOL_ROOT: link }, checkout)).toBe(false);
    const priority = { mode: 'off', repairPatterns: [] };
    const aliased = resolveAdmissionPolicy({ platform: { priority }, checkoutRoot: checkout,
      tool: { priority: { mode: 'enforce' } },
      env: { LANE_POOL_ROOT: link, WE_HEAVY_ADMISSION_PRIORITY: 'enforce' } });
    expect(aliased.settings.priority).toEqual(priority);
    expect(aliased.sources['priority.mode']).toBe('platform');
    expect(privateAdmissionPool({ LANE_POOL_ROOT: join(realpathSync(lockRoot), 'ws2', '.lanes') }, join(lockRoot, 'ws2', 'web-everything'))).toBe(false);
    expect(privateAdmissionPool({ LANE_POOL_ROOT: join(lockRoot, 'elsewhere') }, checkout)).toBe(true);
  });

  it('a caller $HOME never selects a different platform file for the shared pool', () => {
    const fakeHome = join(lockRoot, 'home'); mkdirSync(join(fakeHome, '.claude'), { recursive: true });
    writeFileSync(join(fakeHome, '.claude', 'platform-preferences.json'), JSON.stringify({ heavyAdmission: { cap: 7 } }));
    expect(loadAdmissionPolicy({ env: { HOME: fakeHome } }).settings.cap).toBe(loadAdmissionPolicy({ env: {} }).settings.cap);
    expect(loadAdmissionPolicy({ env: { HOME: fakeHome } }).settings.cap).not.toBe(7);
  });

  it('a torn platform-preferences write keeps the last good value and is not cached', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const prefs = join(lockRoot, 'torn.json'); const env = { WE_PLATFORM_PREFERENCES: prefs };
      const home = join(lockRoot, 'host');
      mkdirSync(join(home, '.claude'), { recursive: true });
      writeFileSync(join(home, '.claude', 'platform-preferences.json'), '{}');
      writeFileSync(prefs, JSON.stringify({ heavyAdmission: { cap: 3, priority: { mode: 'off', repairPatterns: [] } } }));
      const initial = loadAdmissionPolicy({ env, home });
      expect(initial.settings.cap).toBe(3);
      expect(initial.settings.priority).toEqual({ mode: 'off', repairPatterns: [] });
      expect(loadAdmissionPolicy({ env, home })).toBe(initial);
      vi.setSystemTime(Date.now() + 11_000);
      // built so the Forge bundle key scan's brace window closes (see bundle-scan-tracked-sources-clean)
      writeFileSync(prefs, '{' + '"heavyAdmission": {"cap"');
      const torn = loadAdmissionPolicy({ env, home });
      expect(torn.settings.cap).toBe(3);
      expect(torn.settings.priority).toEqual(initial.settings.priority);
      expect(torn.sources['priority.mode']).toBe('platform');
      expect(torn.invalid.join('\n')).toMatch(/platform:/);
      writeFileSync(prefs, JSON.stringify({ heavyAdmission: { cap: 5, priority: { mode: 'enforce', repairPatterns: ['^revert-red-42$'] } } }));
      const replacement = loadAdmissionPolicy({ env, home });
      expect(replacement.settings.cap).toBe(5);
      expect(replacement.settings.priority).toEqual({ mode: 'enforce', repairPatterns: ['^revert-red-42$'] });
      expect(replacement.sources['priority.repairPatterns']).toBe('platform');
    } finally { vi.useRealTimers(); }
  });

  it('a runaway slot count is invalid, not a billion-entry scan', () => {
    const p = resolveAdmissionPolicy({ platform: { cap: 1e9, fastSlots: 5000, fastScale: { maxSlots: 1e6 } } });
    expect(p.settings).toMatchObject({ cap: 2, fastSlots: 1 });
    expect(p.settings.fastScale.maxSlots).toBeNull();
    expect(p.invalid.length).toBe(3);
  });

  it('two checkout loaders with conflicting local/env preferences share platform capacity and priority', () => {
    const home = join(lockRoot, 'home');
    const prefs = join(lockRoot, 'prefs.json');
    const priority = { mode: 'off', repairPatterns: ['^revert-red-42$'] };
    writeFileSync(prefs, JSON.stringify({ heavyAdmission: { cap: 2, fastSlots: 1, priority } }));
    const mk = (n, heavyAdmission) => {
      const root = join(lockRoot, 'workspace', '.lanes', 'web-everything', `lane-${n}`);
      mkdirSync(join(root, 'scripts', 'settings'), { recursive: true });
      if (heavyAdmission) writeFileSync(join(root, 'scripts', 'settings', 'heavy-admission.json'), JSON.stringify({ heavyAdmission }));
      return root;
    };
    const env = { WE_PLATFORM_PREFERENCES: prefs };
    const one = loadAdmissionPolicy({ env: { ...env, WE_HEAVY_ADMISSION_PRIORITY: 'enforce', WE_HEAVY_ADMISSION_REPAIR_PATTERNS: '[]' },
      repoRoot: mk(1, { priority: { mode: 'enforce', repairPatterns: [] } }), home });
    const two = loadAdmissionPolicy({ env: { ...env, WE_HEAVY_ADMISSION_PRIORITY: 'off', WE_HEAVY_ADMISSION_REPAIR_PATTERNS: '["^main-fix-abcdef0$"]' },
      repoRoot: mk(2, { cap: 4, fastSlots: 2, priority: { mode: 'off', repairPatterns: ['^main-fix-abcdef0$'] } }), home });
    expect(one.settings.priority).toEqual(priority);
    expect(two.settings.priority).toEqual(priority);
    expect(one.sources).toEqual(two.sources);
    expect(one.sources['priority.repairPatterns']).toBe('platform');
    expect(one.ignored.join(' ')).toContain('tool.priority.mode');
    expect(two.ignored.join(' ')).toContain('env WE_HEAVY_ADMISSION_REPAIR_PATTERNS');
    expect(caps(two)).toEqual(caps(one));
    expect(caps(two)).toEqual([2, 1]);
  });
});

describe('resolveEffectiveFastSlots — the fast lane scales with short-kind demand when the resource service allows', () => {
  const NOW = T0;
  const fresh = (idlePct, pressureLevel = 1) => ({ sampledAt: iso(NOW - 5_000), freshUntil: iso(NOW + 25_000), cpu: { idlePct }, memory: { pressureLevel } });
  const waiters = (files, full) => [...Array(files).fill({ kind: 'files' }), ...Array(full).fill({ kind: 'full' })];
  const scaled = (over = {}) => ({ ...ADMISSION_POLICY_STANDARD, fastScale: { ...ADMISSION_POLICY_STANDARD.fastScale, maxSlots: 3, ...over } });

  it('no scaling by default (maxSlots null): the configured fast slots', () => {
    expect(resolveEffectiveFastSlots({ policy: ADMISSION_POLICY_STANDARD, waiting: waiters(10, 0), snapshot: fresh(90), nowMs: NOW })).toBe(1);
  });
  it('scales up to maxSlots when short waiters dominate and CPU / memory allow', () => {
    expect(resolveEffectiveFastSlots({ policy: scaled(), waiting: waiters(4, 1), snapshot: fresh(50), nowMs: NOW })).toBe(3);
  });
  it.each([
    ['CPU too busy', waiters(4, 1), fresh(10)],
    ['memory pressure', waiters(4, 1), fresh(50, 2)],
    ['short waiters do not dominate', waiters(2, 3), fresh(50)],
    ['too few short waiters', waiters(2, 0), fresh(50)],
    ['no resource snapshot', waiters(4, 1), null],
    ['a stale resource snapshot', waiters(4, 1), { ...fresh(50), freshUntil: iso(NOW - 1) }],
  ])('stays at the configured fast slots: %s', (_why, waiting, snapshot) => {
    expect(resolveEffectiveFastSlots({ policy: scaled(), waiting, snapshot, nowMs: NOW })).toBe(1);
  });
  it('resolveSlotSpan covers every slot a scaled fast lane may hand out (what status / release must scan)', () => {
    expect(resolveSlotSpan(ADMISSION_POLICY_STANDARD)).toBe(3);
    expect(resolveSlotSpan(scaled())).toBe(5);
  });
});

describe('acquireSlotBlocking — a queue timeout DEFERS, never runs unslotted (admission-no-fail-open)', () => {
  const holdLive = () => tryAcquireSlot({ lockRoot, cap: 1, owner: 'HOLDER', nowMs: T0, nowIso: iso(T0) });
  const policy = (onTimeout) => ({ settings: { ...ADMISSION_POLICY_STANDARD, onTimeout }, sources: { onTimeout: 'tool' }, invalid: [], ignored: [] });

  it('a caller that can defer gets {deferred:true} at the ceiling, with a logged reason and no "proceeding unslotted"', async () => {
    holdLive();
    let clock = T0; const logs = [];
    const r = await acquireSlotBlocking({ lockRoot, cap: 1, owner: 'B', pollMs: 1000, ceilingMs: 3000, canDefer: true, policy: policy('defer'),
      log: (m) => logs.push(m), now: () => clock, sleep: async (ms) => { clock += ms; } });
    expect(r).toMatchObject({ ok: false, slot: null, timedOut: true, ceilingHit: true, deferred: true });
    expect(logs.join('')).toMatch(/admission-deferred/);
    expect(logs.join('')).toMatch(/onTimeout=defer \(tool\)/);
    expect(logs.join('')).not.toMatch(/proceeding unslotted/);
    expect(listWaiting(lockRoot)).toHaveLength(0);
  });

  it('a caller that cannot defer (no deferred handling yet) keeps WAITING past the ceiling and then gets a real slot', async () => {
    holdLive();
    let clock = T0; let polls = 0; const logs = [];
    const sleep = async (ms) => { clock += ms; polls += 1; if (polls === 8) releaseOwnedSlot({ lockRoot, cap: 1, owner: 'HOLDER' }); };
    const r = await acquireSlotBlocking({ lockRoot, cap: 1, owner: 'B', pollMs: 1000, ceilingMs: 3000, policy: policy('defer'),
      log: (m) => logs.push(m), now: () => clock, sleep });
    expect(r).toMatchObject({ ok: true, slot: 0 });
    expect(r.waitedMs).toBeGreaterThan(3000);
    expect(logs.join('')).not.toMatch(/proceeding unslotted/);
    expect(logs.join('')).toMatch(/still queued past the .* ceiling/);
  });

  it('onTimeout=run keeps the old fail-open, naming the setting\'s source', async () => {
    holdLive();
    let clock = T0; const logs = [];
    const r = await acquireSlotBlocking({ lockRoot, cap: 1, owner: 'B', pollMs: 1000, ceilingMs: 3000, canDefer: true, policy: policy('run'),
      log: (m) => logs.push(m), now: () => clock, sleep: async (ms) => { clock += ms; } });
    expect(r).toMatchObject({ ok: false, timedOut: true, ceilingHit: true });
    expect(r.deferred).toBeUndefined();
    expect(logs.join('')).toMatch(/proceeding unslotted.*onTimeout=run \(tool\)/s);
  });

  it('a provably dead holder at the ceiling is RECLAIMED — a real slot, not a deferral', async () => {
    tryAcquireSlot({ lockRoot, cap: 1, owner: 'HOLDER', nowMs: T0, nowIso: iso(T0), pid: 999999 });
    let clock = T0 + 10_000;
    const r = await acquireSlotBlocking({ lockRoot, cap: 1, owner: 'B', pollMs: 1000, ceilingMs: 0, canDefer: true, policy: policy('defer'),
      now: () => clock, sleep: async (ms) => { clock += ms; } });
    expect(r).toMatchObject({ ok: true, slot: 0 });
  });

  it('takes a demand-scaled fast slot when the resource service allows it, and release finds it', async () => {
    tryAcquireSlot({ lockRoot, cap: 1, owner: 'H0', nowMs: T0, nowIso: iso(T0), slots: [0] });
    tryAcquireSlot({ lockRoot, cap: 1, owner: 'H1', nowMs: T0, nowIso: iso(T0), slots: [1] });
    const scaledPolicy = { settings: { ...ADMISSION_POLICY_STANDARD, cap: 1, fastSlots: 1,
      fastScale: { ...ADMISSION_POLICY_STANDARD.fastScale, maxSlots: 2, minShortWaiters: 1, minShortShare: 0.5 } }, sources: {}, invalid: [], ignored: [] };
    const snapshot = { sampledAt: iso(T0), freshUntil: iso(T0 + 30_000), cpu: { idlePct: 80 }, memory: { pressureLevel: 1 } };
    const r = await acquireSlotBlocking({ lockRoot, cap: 1, owner: 'B', kind: 'files', pollMs: 1000, ceilingMs: 60_000, canDefer: true,
      policy: scaledPolicy, readResourceSnapshot: () => snapshot, now: () => T0, sleep: async () => { throw new Error('must not wait'); } });
    expect(r).toMatchObject({ ok: true, slot: 2 });
    expect(releaseOwnedSlot({ lockRoot, cap: 1, owner: 'B', fastSlots: resolveSlotSpan(scaledPolicy.settings) - 1 })).toMatchObject({ released: true, slot: 2 });
  });
});

describe('runUnderAdmission + the CLI — a deferred admission does NOT run the command', () => {
  it('runUnderAdmission returns ADMISSION_DEFERRED_EXIT and never execs on a deferral', async () => {
    tryAcquireSlot({ lockRoot, cap: 1, owner: 'HOLDER', nowMs: T0, nowIso: iso(T0) });
    let clock = T0; const calls = []; const logs = [];
    const r = await runUnderAdmission({ lockRoot, cap: 1, owner: 'B', command: 'echo hi', ceilingMs: 3000,
      policy: { settings: { ...ADMISSION_POLICY_STANDARD }, sources: { onTimeout: 'standard' }, invalid: [], ignored: [] },
      exec: (cmd) => calls.push(cmd), log: (m) => logs.push(m), now: () => clock, sleep: async (ms) => { clock += ms; } });
    expect(ADMISSION_DEFERRED_EXIT).toBe(75);
    expect(r.exitCode).toBe(ADMISSION_DEFERRED_EXIT);
    expect(r.admission.deferred).toBe(true);
    expect(calls).toEqual([]);
    expect(logs.join('')).not.toMatch(/proceeding unslotted/);
  });

  it('the `run` CLI exits 75 without running the command when the queue times out behind a live holder', () => {
    const pool = join(lockRoot, '.lanes');
    const root = join(pool, '.admission', 'heavy');
    mkdirSync(root, { recursive: true });
    tryAcquireSlot({ lockRoot: root, cap: 1, owner: 'HOLDER', nowMs: Date.now(), nowIso: new Date().toISOString() }); // this live test process
    const r = spawnSync(process.execPath, [CLI, 'run', '--cap=1', '--ceiling-ms=1500', '--', process.execPath, '-e', 'process.stdout.write("ran")'],
      { cwd: lockRoot, env: cliEnv(pool, { WE_HEAVY_ADMISSION_FAST_SLOTS: '0' }), encoding: 'utf8', timeout: 30_000 });
    expect(r.status).toBe(75);
    expect(r.stdout).not.toMatch(/ran/);
    expect(r.stderr).toMatch(/admission-deferred/);
    expect(r.stderr).not.toMatch(/proceeding unslotted/);
  }, 30_000);

  it('the `acquire` CLI exits 75 on a deferral (it no longer reports success-to-proceed)', () => {
    const pool = join(lockRoot, '.lanes');
    const root = join(pool, '.admission', 'heavy');
    mkdirSync(root, { recursive: true });
    tryAcquireSlot({ lockRoot: root, cap: 1, owner: 'HOLDER', nowMs: Date.now(), nowIso: new Date().toISOString() });
    const r = spawnSync(process.execPath, [CLI, 'acquire', '--cap=1', '--ceiling-ms=1500', '--owner=B', '--json'],
      { cwd: lockRoot, env: cliEnv(pool, { WE_HEAVY_ADMISSION_FAST_SLOTS: '0' }), encoding: 'utf8', timeout: 30_000 });
    expect(r.status).toBe(75);
    expect(JSON.parse(r.stdout.trim())).toMatchObject({ ok: false, deferred: true });
  }, 30_000);
});

// ── main-fix-queue-priority: a red-main repair waiter is admitted ahead of every other waiter ──────────────────
// Live 2026-10-10 19:08Z: main was red (record-referral-ruling.test.mjs), the drain's red-main hold had stopped every
// merge, and the main-fix job's gate (lane 7, `main-fix-2cb94418d`, kind files) sat 4.6 min in the heavy queue
// behind ordinary conveyor-fix waiters. While main is red nothing lands, so the repair is the most valuable job on
// the host. The class reuses the delivery-priority scale (P0 = owns the fix for an open main-red episode).
describe('main-fix queue priority — red-main repair waiters are class P0 (delivery-priority scale)', () => {
  const policyWith = (priority) => ({ settings: { ...ADMISSION_POLICY_STANDARD, priority: { ...ADMISSION_POLICY_STANDARD.priority, ...priority } },
    sources: { 'priority.mode': 'tool' }, invalid: [], ignored: [] });
  const lease = (purpose, holder, session = 'Mac:1') => ({ purpose, holder, session, acquiredAt: iso(T0 - 60 * 60_000), ttlMinutes: 240, host: 'Mac' });

  it('the standard: priority enforced, repair patterns match main-fix-<sha>, main-fix-combine-<pr> and revert-red-<sha|pr>', () => {
    expect(ADMISSION_POLICY_STANDARD.priority.mode).toBe('enforce');
    const p = ADMISSION_POLICY_STANDARD.priority;
    const cls = (purpose, holder = null) => classifyWaiterPriority({ purpose, holder }, p).class;
    expect(cls('main-fix-2cb94418d')).toBe('P0');
    expect(cls(null, 'main-fix-2cb94418d-lane-7-ba602393')).toBe('P0');
    expect(cls('main-fix-combine-4512')).toBe('P0');
    expect(cls('revert-red-4979')).toBe('P0');
    // Ordinary work stays P3 — including a lane whose purpose merely STARTS with main-fix- (this very card's lane).
    expect(cls('conveyor-fix', 'conveyor-fix-lane-1-be67c548')).toBe('P3');
    expect(cls('main-fix-queue-priority', 'main-fix-queue-priority-lane-3-3abb1db8')).toBe('P3');
    expect(cls('revert-red-check')).toBe('P3');
    expect(cls(null)).toBe('P3');
  });

  it('classifyWaiterPriority names the matched field, value and pattern, and the delivery-priority reason', () => {
    const r = classifyWaiterPriority({ purpose: 'main-fix-2cb94418d' }, ADMISSION_POLICY_STANDARD.priority);
    expect(r).toMatchObject({ class: 'P0', matched: { field: 'purpose', value: 'main-fix-2cb94418d' } });
    expect(r.reason).toMatch(/main-red/);
    expect(classifyWaiterPriority({ purpose: 'main-fix-2cb94418d' }, { ...ADMISSION_POLICY_STANDARD.priority, mode: 'off' }).class).toBe('P3');
  });

  // Resource bounds: an operator-set repair pattern is matched on the admission path BEFORE the queue / ceiling checks,
  // so one catastrophic pattern must never be able to stall a caller (reproduced: ^(main-fix-)?([a-z]+)+$ on 60 a's).
  const probe = (patterns, value) => {
    const script = `
      import { acquireSlotBlocking, ADMISSION_POLICY_STANDARD, classifyWaiterPriority } from ${JSON.stringify(pathToFileURL(CLI).href)};
      const priority = { mode: 'enforce', repairPatterns: ${JSON.stringify(patterns)} };
      const t0 = Date.now(); const logs = []; let clock = ${T0};
      const cls = classifyWaiterPriority({ purpose: ${JSON.stringify(value)} }, priority);
      // Exercise the real admission path against only this fixture's lease, files and clock.
      // Host load must not turn a free-slot pattern probe into a deferred admission.
      const r = await acquireSlotBlocking({ lockRoot: ${JSON.stringify(lockRoot)}, repo: ${JSON.stringify(lockRoot)}, cap: 1, owner: 'MF', holder: 'pattern-probe', kind: 'files', pollMs: 10, ceilingMs: 1000, canDefer: true,
        hostAdmission: () => ({ admitted: true }), readResourceSnapshot: () => null,
        now: () => clock, sleep: async (ms) => { clock += ms; }, pidLiveness: () => 'alive',
        policy: { settings: { ...ADMISSION_POLICY_STANDARD, priority }, sources: {}, invalid: [], ignored: [] },
        readLease: () => ({ purpose: ${JSON.stringify(value)}, holder: null, session: null }), log: (m) => logs.push(m), env: {} });
      console.log(JSON.stringify({ cls: cls.class, ok: r.ok, promoted: logs.some((m) => m.includes('class P0')), ms: Date.now() - t0 }));`;
    const res = spawnSync(process.execPath, ['--input-type=module', '-e', script],
      { encoding: 'utf8', timeout: 8000, env: { ...process.env, WE_RESOURCE_SHADOW: 'off', WE_RESOURCE_CUTOVER: 'shadow' } });
    return { timedOut: res.error?.code === 'ETIMEDOUT', out: res.stdout.trim() ? JSON.parse(res.stdout.trim().split('\n').pop()) : null, stderr: res.stderr };
  };

  it('validRepairPatterns rejects a nested quantifier, a backreference, and an over-long pattern; accepts the standard patterns', () => {
    for (const bad of ['^(main-fix-)?([a-z]+)+$', '^(a+)+$', '^(a*)*$', '^((ab)+)+x$', '^(a|b+)+$', '^(?:a{1,5}){2,}$', '^(a+){2}$', '^([a-z]+)\\1$', '^(?<n>a)\\k<n>$', `^${'a'.repeat(300)}$`]) {
      expect(validRepairPatterns([bad]), bad).toBe(false);
    }
    for (const ok of [...DEFAULT_REPAIR_PATTERNS, '^main-fix-abcdef0$', '^revert-red-42$']) {
      expect(validRepairPatterns([ok]), ok).toBe(true);
    }
  });

  it('a catastrophic pattern in the policy is reported invalid and the standard patterns still decide', () => {
    const p = resolveAdmissionPolicy({ platform: { priority: { repairPatterns: ['^(main-fix-)?([a-z]+)+$'] } } });
    expect(p.invalid.join('\n')).toMatch(/platform\.priority\.repairPatterns/);
    expect(p.settings.priority.repairPatterns).toEqual([...DEFAULT_REPAIR_PATTERNS]);
  });

  it('classifyWaiterPriority never stalls: an unsafe pattern handed straight to it is bounded and falls to P3', () => {
    const r = probe(['^(main-fix-)?([a-z]+)+$'], 'a'.repeat(60) + '-1');
    expect(r.timedOut, r.stderr).toBe(false);
    expect(r.out, r.stderr).toMatchObject({ cls: 'P3', ok: true, promoted: false });
    expect(r.out.ms).toBeLessThan(4000);
  });

  it('unsupported alternation cannot promote ordinary work through admission', () => {
    const r = probe(['^(a|aa)+$', '^a+b$'], 'a'.repeat(70) + 'b');
    expect(r.timedOut, r.stderr).toBe(false);
    expect(r.out, r.stderr).toMatchObject({ cls: 'P3', ok: true, promoted: false });
  });

  it('shared callers agree on platform priority despite conflicting tool/env selections', () => {
    const platform = { priority: { mode: 'off', repairPatterns: ['^revert-red-42$'] } };
    for (const pool of [undefined, '/workspace/.lanes', '/workspace/./.lanes']) {
      for (const mode of ['enforce', 'off']) {
        const p = resolveAdmissionPolicy({ platform, checkoutRoot: '/workspace/web-everything',
          tool: { priority: { mode, repairPatterns: [] }, onTimeout: 'run' },
          env: { LANE_POOL_ROOT: pool, WE_HEAVY_ADMISSION_PRIORITY: mode,
            WE_HEAVY_ADMISSION_REPAIR_PATTERNS: '["^main-fix-abcdef0$"]' } });
        expect(p.settings.priority).toEqual(platform.priority);
        expect(p.settings.onTimeout).toBe('run');
        expect(p.sources).toMatchObject({ 'priority.mode': 'platform', 'priority.repairPatterns': 'platform' });
        expect(p.ignored).toHaveLength(4);
        const line = formatAdmissionPolicy(p);
        expect(line).toContain('priority.mode=off (platform)');
        expect(line).toContain('tool.priority.repairPatterns=[]');
        expect(line).toContain('env WE_HEAVY_ADMISSION_PRIORITY=' + mode);
        expect(line).toContain('env WE_HEAVY_ADMISSION_REPAIR_PATTERNS=');
      }
    }
  });

  it('private priority overrides remain isolated and invalid layers preserve the previous valid selection', () => {
    const platform = { priority: { mode: 'off', repairPatterns: ['^revert-red-42$'] } };
    const tool = { priority: { mode: 'enforce', repairPatterns: ['^main-fix-abcdef0$'] } };
    const env = { LANE_POOL_ROOT: lockRoot, WE_HEAVY_ADMISSION_REPAIR_PATTERNS: '[".*"]' };
    const p = resolveAdmissionPolicy({ platform, tool, env });
    expect(p.settings.priority).toEqual(tool.priority);
    expect(p.sources).toMatchObject({ 'priority.mode': 'tool', 'priority.repairPatterns': 'tool' });
    expect(p.invalid).toEqual(['env WE_HEAVY_ADMISSION_REPAIR_PATTERNS=' + JSON.stringify(env.WE_HEAVY_ADMISSION_REPAIR_PATTERNS)]);
    expect(p.ignored).toEqual([]);
    const validEnv = resolveAdmissionPolicy({ platform, tool, env: { ...env,
      WE_HEAVY_ADMISSION_PRIORITY: 'off', WE_HEAVY_ADMISSION_REPAIR_PATTERNS: '[]' } });
    expect(validEnv.settings.priority).toEqual({ mode: 'off', repairPatterns: [] });
    expect(validEnv.sources['priority.repairPatterns']).toBe('env WE_HEAVY_ADMISSION_REPAIR_PATTERNS');
    const badTool = resolveAdmissionPolicy({ platform, tool: { priority: { repairPatterns: ['.*'] } }, env: { LANE_POOL_ROOT: lockRoot } });
    expect(badTool.settings.priority).toEqual(platform.priority);
    expect(badTool.invalid.join('')).toContain('tool.priority.repairPatterns');
  });

  it('invalid platform mode preserves standard and invalid private env mode preserves platform', () => {
    const badPlatform = resolveAdmissionPolicy({ platform: { priority: { mode: 'sometimes' } } });
    expect(badPlatform.settings.priority.mode).toBe('enforce');
    expect(badPlatform.invalid).toContain('platform.priority.mode="sometimes"');
    const badEnv = resolveAdmissionPolicy({ platform: { priority: { mode: 'off' } },
      env: { LANE_POOL_ROOT: lockRoot, WE_HEAVY_ADMISSION_PRIORITY: 'sometimes' } });
    expect(badEnv.settings.priority.mode).toBe('off');
    expect(badEnv.sources['priority.mode']).toBe('platform');
    expect(badEnv.invalid).toContain('env WE_HEAVY_ADMISSION_PRIORITY="sometimes"');
  });

  it.each(['.*', '^main-fix-.*$', '^revert-red-42$|ordinary', '(unclosed', '.*\nFORGED' + 'x'.repeat(300)])(
    'invalid platform pattern %j is diagnosed, and ordinary work remains P3', (pattern) => {
      const p = resolveAdmissionPolicy({ platform: { priority: { repairPatterns: ['^revert-red-42$', pattern] } } });
      expect(p.settings.priority.repairPatterns).toEqual([...DEFAULT_REPAIR_PATTERNS]);
      expect(p.sources['priority.repairPatterns']).toBe('standard');
      expect(p.invalid).toHaveLength(1);
      expect(p.invalid[0]).toContain('platform.priority.repairPatterns=');
      expect(p.invalid[0].length).toBeLessThanOrEqual(113);
      const line = formatAdmissionPolicy(p);
      expect(line).toContain('invalid: platform.priority.repairPatterns=');
      expect(line).not.toContain('\n');
      expect(classifyWaiterPriority({ purpose: 'ordinary' }, p.settings.priority).class).toBe('P3');
    });

  it.each(['source', 'docs', 'config', 'data'])('a %s job yields once to a live repair waiter and then resumes', async (payload) => {
    markWaiting({ lockRoot, owner: 'REPAIR', kind: 'FULL', priority: 'P0', nowIso: iso(T0) });
    let clock = T0; let polls = 0; const logs = [];
    const r = await acquireSlotBlocking({ hostAdmission: () => ({ admitted: true }), lockRoot, cap: 1, owner: 'ORDINARY', kind: 'files',
      command: 'check ' + payload, policy: policyWith({}), env: {}, readLease: () => null,
      pollMs: 1000, ceilingMs: 10_000, canDefer: true, now: () => clock, log: (m) => logs.push(m),
      sleep: async (ms) => {
        clock += ms; polls += 1;
        expect(heldSlots({ lockRoot, cap: 1, fastSlots: 1 })).toEqual([]);
        expect(listWaiting(lockRoot).find((m) => m.owner === 'ORDINARY').priority).not.toBe('P0');
        if (polls === 3) clearWaiting({ lockRoot, owner: 'REPAIR' });
      } });
    expect(r).toMatchObject({ ok: true, waitedMs: 3000 });
    expect(logs.filter((m) => m.includes('yielding to red-main repair waiter'))).toHaveLength(1);
  });

  it('slotOrderFor: a P0 job may take ANY free slot, heavy or fast; other jobs keep their lane rule', () => {
    expect(slotOrderFor('FULL', 2, 1)).toEqual([0, 1]);
    expect(slotOrderFor('FULL', 2, 1, 'P0')).toEqual([0, 1, 2]);
    expect(slotOrderFor('files', 2, 1, 'P0')).toEqual([2, 0, 1]);
  });

  it('isOldestLiveWaiter: a P0 marker ranks ahead of every older P3 waiter in BOTH lanes; FCFS holds within each class', () => {
    markWaiting({ lockRoot, owner: 'FIX-OLD', kind: 'files', nowIso: iso(T0) });
    markWaiting({ lockRoot, owner: 'FULL-OLD', kind: 'FULL', nowIso: iso(T0 + 1000) });
    markWaiting({ lockRoot, owner: 'REPAIR-2', kind: 'files', priority: 'P0', nowIso: iso(T0 + 3000) });
    markWaiting({ lockRoot, owner: 'REPAIR-1', kind: 'FULL', priority: 'P0', nowIso: iso(T0 + 2000) });
    const at = (owner, kind) => isOldestLiveWaiter({ lockRoot, owner, kind, nowMs: T0 + 5000 });
    expect(at('REPAIR-1', 'FULL')).toBe(true);   // oldest P0, across lanes
    expect(at('REPAIR-2', 'files')).toBe(false); // second P0 waits its turn (FCFS within the class)
    expect(at('FIX-OLD', 'files')).toBe(false);  // the oldest P3 yields while a P0 waits
    expect(at('FULL-OLD', 'FULL')).toBe(false);
    // Priority off at the ranker: today's FCFS, markers' class ignored.
    expect(isOldestLiveWaiter({ lockRoot, owner: 'FIX-OLD', kind: 'files', nowMs: T0 + 5000, priorityMode: 'off' })).toBe(true);
  });

  it('a P0 waiter never preempts a running holder: with every slot held it waits, then takes the next free slot', async () => {
    tryAcquireSlot({ lockRoot, cap: 1, owner: 'HOLDER', nowMs: T0, nowIso: iso(T0), slots: [0] });
    tryAcquireSlot({ lockRoot, cap: 1, owner: 'HOLDER-FAST', nowMs: T0, nowIso: iso(T0), slots: [1] });
    const repo = join(lockRoot, 'web-everything', 'lane-7');
    mkdirSync(join(repo, '.git'), { recursive: true });
    let clock = T0; let polls = 0; const logs = [];
    const sleep = async (ms) => {
      clock += ms; polls += 1;
      if (polls === 1) {
        expect(heldSlots({ lockRoot, cap: 1, fastSlots: 1 }).map((h) => h.owner).sort()).toEqual(['HOLDER', 'HOLDER-FAST']);
        expect(listWaiting(lockRoot)[0]).toMatchObject({ priority: 'P0' });
      }
      if (polls === 3) releaseOwnedSlot({ lockRoot, cap: 1, owner: 'HOLDER', fastSlots: 1 });
    };
    const r = await acquireSlotBlocking({ hostAdmission: () => ({ admitted: true }), lockRoot, cap: 1, owner: `${repo}#1`, repo, kind: 'files', pollMs: 1000, ceilingMs: 60_000,
      policy: policyWith({}), readLease: () => lease('main-fix-2cb94418d', 'main-fix-2cb94418d-lane-7-ba602393'),
      log: (m) => logs.push(m), now: () => clock, sleep, env: {} });
    expect(r).toMatchObject({ ok: true, slot: 0 }); // the HEAVY slot, though it is a files job: next free slot wins
    expect(logs.join('')).toMatch(/P0/);
    expect(logs.join('')).toMatch(/purpose=main-fix-2cb94418d/);
    expect(logs.join('')).toMatch(/priority\.mode=enforce \(tool\)/);
    expect(readLockEntry(lockRoot, slotPath(0))?.meta).toMatchObject({ priority: 'P0' });
  });

  it('REPLAY 2026-10-10 19:08Z: the main-fix waiter is admitted first, ahead of the older conveyor-fix waiters', async () => {
    // The live pool at 19:08Z: cap 2 heavy + 1 fast, every slot held by conveyor-fix gates; the main-fix gate
    // (lane 7, kind files) queued behind conveyor-fix `files` waiters that arrived before it.
    const Z = Date.parse('2026-10-10T19:08:00.000Z');
    const pool = join(lockRoot, 'web-everything');
    const leases = {
      'lane-9': lease('conveyor-fix', 'conveyor-fix-lane-9-4a4b7813', 'fix-4790'),
      'lane-8': lease('conveyor-fix', 'conveyor-fix-lane-8-e007b4ac', 'fix-4788'),
      'lane-1': lease('conveyor-fix', 'conveyor-fix-lane-1-be67c548', 'fix-4763'),
      'lane-7': lease('main-fix-2cb94418d', 'main-fix-2cb94418d-lane-7-ba602393', 'Mac:14962'),
    };
    const readLease = (repo) => leases[String(repo).split('/').pop()] ?? null;
    tryAcquireSlot({ lockRoot, cap: 2, owner: join(pool, 'lane-5'), nowMs: Z - 9 * 60_000, nowIso: iso(Z - 9 * 60_000), slots: [0] });
    tryAcquireSlot({ lockRoot, cap: 2, owner: join(pool, 'lane-10'), nowMs: Z - 2 * 60_000, nowIso: iso(Z - 2 * 60_000), slots: [1] });
    tryAcquireSlot({ lockRoot, cap: 2, owner: join(pool, 'lane-2'), nowMs: Z - 3 * 60_000, nowIso: iso(Z - 3 * 60_000), slots: [2] });
    markWaiting({ lockRoot, owner: join(pool, 'lane-9'), lane: '9', kind: 'files', nowIso: iso(Z - 5 * 60_000) });
    markWaiting({ lockRoot, owner: join(pool, 'lane-8'), lane: '8', kind: 'files', nowIso: iso(Z - 3.5 * 60_000) });
    markWaiting({ lockRoot, owner: join(pool, 'lane-1'), lane: '1', kind: 'files', nowIso: iso(Z - 2 * 60_000) });
    const policy = policyWith({});
    // BEFORE (priority off — today's FCFS): lane 9's conveyor-fix is next, the main-fix is fourth in line.
    const mainFix = join(pool, 'lane-7');
    markWaiting({ lockRoot, owner: mainFix, lane: '7', kind: 'files', nowIso: iso(Z - 60_000) });
    const next = (priorityMode) => ['lane-9', 'lane-8', 'lane-1', 'lane-7']
      .find((l) => isOldestLiveWaiter({ lockRoot, owner: join(pool, l), kind: 'files', nowMs: Z, priorityMode, readLease }));
    expect(next('off')).toBe('lane-9');
    clearWaiting({ lockRoot, owner: mainFix });
    // AFTER: the main-fix waiter marks itself P0 (from its lane lease) and takes the first slot that frees.
    let clock = Z; let polls = 0; const logs = [];
    const sleep = async (ms) => {
      clock += ms; polls += 1;
      if (polls === 1) expect(next('enforce')).toBe('lane-7'); // every conveyor-fix waiter yields to it
      if (polls === 2) releaseOwnedSlot({ lockRoot, cap: 2, owner: join(pool, 'lane-2'), fastSlots: 1 });
    };
    const r = await acquireSlotBlocking({ hostAdmission: () => ({ admitted: true }), lockRoot, cap: 2, owner: mainFix, lane: '7', kind: 'files', pollMs: 2000, ceilingMs: 60 * 60_000,
      policy, readLease, log: (m) => logs.push(m), now: () => clock, sleep, env: {} });
    expect(r).toMatchObject({ ok: true, slot: 2 });
    expect(r.waitedMs).toBeLessThanOrEqual(4000); // admitted at the first free slot, not after the 3 older waiters
    expect(logs.join('')).toMatch(/red-main repair.*P0/);
    // The conveyor-fix waiters are still queued, in their own FCFS order.
    expect(next('enforce')).toBe('lane-9');
  });

  it('priority off (any layer): the marker carries no class and FCFS is exactly as before', async () => {
    markWaiting({ lockRoot, owner: 'OLDER', kind: 'files', nowIso: iso(T0 - 1000) });
    tryAcquireSlot({ lockRoot, cap: 1, owner: 'HOLDER', nowMs: T0, nowIso: iso(T0), slots: [0] });
    let clock = T0; let polls = 0;
    const r = await acquireSlotBlocking({ hostAdmission: () => ({ admitted: true }), lockRoot, cap: 1, owner: 'MF', kind: 'files', pollMs: 1000, ceilingMs: 3000, canDefer: true,
      policy: policyWith({ mode: 'off' }), readLease: () => lease('main-fix-2cb94418d', 'main-fix-2cb94418d-lane-7-x'),
      log: () => {}, now: () => clock, env: {},
      sleep: async (ms) => { clock += ms; polls += 1; if (polls === 1) expect(listWaiting(lockRoot).find((m) => m.owner === 'MF').priority).toBeUndefined(); } });
    expect(r).toMatchObject({ ok: false, deferred: true }); // OLDER is ahead; MF never cut in
  });

  it('the hold record keeps the class, so the admission log shows which holds were red-main repairs', () => {
    recordHoldDuration({ lockRoot, kind: 'files', ms: 9748, priority: 'P0' });
    recordHoldDuration({ lockRoot, kind: 'files', ms: 1000 });
    const rows = readHoldDurations(lockRoot);
    expect(rows[0]).toMatchObject({ priority: 'P0' });
    expect(rows[1].priority).toBeUndefined();
  });
});

// ── heavy-run-wait: `run --wait-ms` re-tries admission itself instead of exiting 75 at once ────────────────────
// Live 2026-10-21: subagents cannot use Monitor and guard-bash denies shell retry loops, so every agent that got an
// immediate exit 75 (host over host.maxLoadPerCore, or the queue full) gave up after ~3 tries. A bounded wait budget
// inside the wrapper is the one call that fits under the 600s Bash cap.
describe('heavy-run-wait — a wait budget re-tries the load gate and the slot queue, then defers exactly as before', () => {
  const pol = (extra = {}) => ({ settings: { ...ADMISSION_POLICY_STANDARD, ...extra }, sources: { onTimeout: 'tool' }, invalid: [], ignored: [] });
  const overloaded = { admitted: false, reason: 'host load 40.00/10=4.00; host.maxLoadPerCore=2 (standard)' };

  it('budget 0 (the standard) keeps today\'s behavior: host overload defers at once, no sleep', async () => {
    const r = await acquireSlotBlocking({ lockRoot, cap: 1, owner: 'B', canDefer: true, policy: pol(), now: () => T0,
      hostAdmission: () => overloaded, log: () => {}, sleep: async () => { throw new Error('must not wait'); } });
    expect(r).toMatchObject({ ok: false, deferred: true, waitedMs: 0 });
    expect(ADMISSION_POLICY_STANDARD.runWaitMs).toBe(0);
  });

  it('waits out host load with jittered sleeps, HOLDING its queue marker, then takes a real slot', async () => {
    let clock = T0; const sleeps = []; const logs = []; let checks = 0; const markerSeen = [];
    const r = await acquireSlotBlocking({ lockRoot, cap: 1, owner: 'B', canDefer: true, policy: pol(), waitMs: 540_000, waitSource: 'flag --wait-ms',
      now: () => clock, log: (m) => logs.push(m), random: () => 0.5,
      hostAdmission: () => (++checks <= 30 ? overloaded : { admitted: true }),
      sleep: async (ms) => { sleeps.push(ms); markerSeen.push(listWaiting(lockRoot).some((w) => w.owner === 'B')); clock += ms; } });
    expect(r).toMatchObject({ ok: true, slot: 0 });
    expect(sleeps).toHaveLength(30);
    for (const ms of sleeps) { expect(ms).toBeGreaterThanOrEqual(RUN_WAIT_HOST_POLL_MS); expect(ms).toBeLessThan(2 * RUN_WAIT_HOST_POLL_MS); }
    expect(markerSeen.every(Boolean)).toBe(true); // FCFS position held the whole time
    const progress = logs.filter((m) => /waiting for host load after/.test(m));
    expect(progress.length).toBe(Math.floor((r.waitedMs - 1) / RUN_WAIT_PROGRESS_MS)); // one line per minute, not per poll
    expect(progress[0]).toMatch(/flag --wait-ms/);
    expect(listWaiting(lockRoot)).toHaveLength(0);
  });

  it('host load that never clears defers (exit-75 shape) once the budget elapses — never bypasses the load gate', async () => {
    let clock = T0; const logs = [];
    const r = await acquireSlotBlocking({ lockRoot, cap: 1, owner: 'B', canDefer: true, policy: pol(), waitMs: 120_000,
      now: () => clock, log: (m) => logs.push(m), hostAdmission: () => overloaded, sleep: async (ms) => { clock += ms; } });
    expect(r).toMatchObject({ ok: false, slot: null, deferred: true });
    expect(r.waitedMs).toBe(120_000); // the last sleep is clipped to the budget
    expect(logs.join('')).toMatch(/admission deferred: host load .* gave up after waiting 120s/);
    expect(logs.join('')).not.toMatch(/proceeding despite host load|proceeding unslotted/);
    expect(heldSlots({ lockRoot, cap: 1 })).toHaveLength(0);
    expect(listWaiting(lockRoot)).toHaveLength(0);
  });

  it('a full slot queue defers at the budget even with onTimeout=run and a later ceiling — never unslotted', async () => {
    tryAcquireSlot({ lockRoot, cap: 1, owner: 'HOLDER', nowMs: T0, nowIso: iso(T0) });
    let clock = T0; const logs = [];
    const r = await acquireSlotBlocking({ lockRoot, cap: 1, owner: 'B', canDefer: true, policy: pol({ onTimeout: 'run', fastSlots: 0 }),
      waitMs: 10_000, pollMs: 1000, ceilingMs: 120 * 60_000, now: () => clock, log: (m) => logs.push(m),
      hostAdmission: () => ({ admitted: true }), sleep: async (ms) => { clock += ms; } });
    expect(r).toMatchObject({ ok: false, deferred: true, waitBudgetHit: true });
    expect(r.waitedMs).toBe(10_000);
    expect(logs.join('')).toMatch(/admission-deferred: no slot after waiting 10s/);
    expect(logs.join('')).not.toMatch(/proceeding unslotted/);
  });

  it('a slot freed inside the budget is taken; a budget never cuts in front of an older live waiter', async () => {
    tryAcquireSlot({ lockRoot, cap: 1, owner: 'HOLDER', nowMs: T0, nowIso: iso(T0) });
    let clock = T0; let polls = 0;
    const sleep = async (ms) => { clock += ms; if (++polls === 5) releaseOwnedSlot({ lockRoot, cap: 1, owner: 'HOLDER' }); };
    const r = await acquireSlotBlocking({ lockRoot, cap: 1, owner: 'B', canDefer: true, policy: pol({ fastSlots: 0 }), waitMs: 60_000,
      pollMs: 1000, now: () => clock, log: () => {}, hostAdmission: () => ({ admitted: true }), sleep });
    expect(r).toMatchObject({ ok: true, slot: 0 });
    releaseOwnedSlot({ lockRoot, cap: 1, owner: 'B' });
    // An older live waiter (this process) is ahead: B waits its budget out and defers rather than cutting in.
    markWaiting({ lockRoot, owner: 'OLDER', nowIso: iso(T0 - 60_000), pid: process.pid });
    clock = T0;
    const r2 = await acquireSlotBlocking({ lockRoot, cap: 1, owner: 'B', canDefer: true, policy: pol({ fastSlots: 0 }), waitMs: 5_000,
      pollMs: 1000, now: () => clock, log: () => {}, hostAdmission: () => ({ admitted: true }), sleep: async (ms) => { clock += ms; } });
    expect(r2).toMatchObject({ ok: false, deferred: true, waitBudgetHit: true });
    expect(heldSlots({ lockRoot, cap: 1 })).toHaveLength(0);
  });

  it('a mandatory (non-deferring) caller ignores the budget — its existing host wait is unchanged', async () => {
    let clock = T0; let checks = 0; const sleeps = [];
    const r = await acquireSlotBlocking({ lockRoot, cap: 1, owner: 'B', canDefer: false, policy: pol(), waitMs: 1000, pollMs: 1000,
      now: () => clock, log: () => {}, hostAdmission: () => (++checks <= 3 ? overloaded : { admitted: true }),
      sleep: async (ms) => { sleeps.push(ms); clock += ms; } });
    expect(r).toMatchObject({ ok: true, slot: 0 });
    expect(sleeps).toEqual([1000, 1000, 1000]); // waited out the load at pollMs, no jitter, no early bypass
    expect(r.waitedMs).toBe(3000);
  });

  // Codex audit (2026-10-21) — the three ways a budget could have weakened admission. Each is a regression test.
  it('AUDIT: onTimeout=run with a ceiling BELOW the budget never runs unslotted — the budget is capped at the ceiling and defers', async () => {
    tryAcquireSlot({ lockRoot, cap: 1, owner: 'HOLDER', nowMs: T0, nowIso: iso(T0) });
    let clock = T0; const calls = []; const logs = [];
    const r = await runUnderAdmission({ lockRoot, cap: 1, owner: 'B', command: 'echo hi', ceilingMs: 1000, waitMs: 2000,
      policy: pol({ onTimeout: 'run', fastSlots: 0 }), exec: (cmd) => calls.push(cmd), log: (m) => logs.push(m),
      now: () => clock, sleep: async (ms) => { clock += ms; } });
    expect(r.exitCode).toBe(ADMISSION_DEFERRED_EXIT);
    expect(r.admission).toMatchObject({ ok: false, deferred: true, waitBudgetHit: true, waitedMs: 1000 });
    expect(calls).toEqual([]);
    expect(logs.join('')).not.toMatch(/proceeding unslotted/);
    // Same, with host load blocking until after the ceiling (the audit's exact repro).
    clock = T0; let checks = 0;
    const r2 = await acquireSlotBlocking({ lockRoot, cap: 1, owner: 'C', canDefer: true, policy: pol({ onTimeout: 'run', fastSlots: 0 }),
      ceilingMs: 1000, waitMs: 2000, now: () => clock, log: () => {}, random: () => 0,
      hostAdmission: () => (clock - T0 < 2000 && ++checks ? overloaded : { admitted: true }), sleep: async (ms) => { clock += ms; } });
    expect(r2).toMatchObject({ ok: false, deferred: true });
    expect(r2.waitedMs).toBe(1000); // the ceiling caps the host wait too
  });

  it('AUDIT: a slot that frees only AFTER the budget (timer oversleep) is not taken — expiry is checked before the attempt', async () => {
    tryAcquireSlot({ lockRoot, cap: 1, owner: 'HOLDER', nowMs: T0, nowIso: iso(T0) });
    let clock = T0;
    const r = await acquireSlotBlocking({ lockRoot, cap: 1, owner: 'B', canDefer: true, policy: pol({ fastSlots: 0 }), waitMs: 1000, pollMs: 1000,
      now: () => clock, log: () => {}, hostAdmission: () => ({ admitted: true }),
      sleep: async () => { clock += 1100; releaseOwnedSlot({ lockRoot, cap: 1, owner: 'HOLDER' }); } });
    expect(r).toMatchObject({ ok: false, deferred: true, waitBudgetHit: true, waitedMs: 1100 });
    expect(heldSlots({ lockRoot, cap: 1 })).toHaveLength(0);
  });

  it.each([0, -5, NaN])('AUDIT 2: a non-positive / NaN ceiling (%s) never disables the budget or reopens the unslotted fallback', async (ceilingMs) => {
    tryAcquireSlot({ lockRoot, cap: 1, owner: 'HOLDER', nowMs: T0, nowIso: iso(T0) });
    let clock = T0; const logs = [];
    const r = await acquireSlotBlocking({ lockRoot, cap: 1, owner: 'B', canDefer: true, policy: pol({ onTimeout: 'run', fastSlots: 0 }),
      ceilingMs, waitMs: 5000, pollMs: 1000, now: () => clock, log: (m) => logs.push(m), hostAdmission: () => ({ admitted: true }),
      sleep: async (ms) => { clock += ms; } });
    expect(r).toMatchObject({ ok: false, deferred: true });
    expect(r.waitedMs).toBeLessThanOrEqual(5000);
    expect(logs.join('')).not.toMatch(/proceeding unslotted/);
  });

  it('AUDIT 2: time spent INSIDE the host check counts — a deadline crossed there is not followed by a late admission', async () => {
    let clock = T0;
    const r = await acquireSlotBlocking({ lockRoot, cap: 1, owner: 'B', canDefer: true, policy: pol({ fastSlots: 0 }), waitMs: 1000, pollMs: 1000,
      now: () => clock, log: () => {}, hostAdmission: () => { clock += 1500; return { admitted: true }; }, // a slow (subprocess) host check
      sleep: async () => { throw new Error('must not sleep'); } });
    expect(r).toMatchObject({ ok: false, deferred: true, waitBudgetHit: true, waitedMs: 1500 });
    expect(heldSlots({ lockRoot, cap: 1 })).toHaveLength(0);
  });

  it('AUDIT 3: a slow REJECTED host check counts too — no extra sleep past the budget, and waitedMs is the real wait', async () => {
    let clock = T0; const sleeps = [];
    const r = await acquireSlotBlocking({ lockRoot, cap: 1, owner: 'B', canDefer: true, policy: pol(), waitMs: 1000,
      now: () => clock, log: () => {}, hostAdmission: () => { clock += 1500; return overloaded; },
      sleep: async (ms) => { sleeps.push(ms); clock += ms; } });
    expect(r).toMatchObject({ ok: false, deferred: true, waitedMs: 1500 });
    expect(sleeps).toEqual([]);
  });

  it('AUDIT: the waiting marker keeps its ORIGINAL requestedAt through the host wait (the FCFS position, not just presence)', async () => {
    let clock = T0; const stamps = []; let checks = 0;
    await acquireSlotBlocking({ lockRoot, cap: 1, owner: 'B', canDefer: true, policy: pol(), waitMs: 60_000, now: () => clock, log: () => {},
      hostAdmission: () => (++checks <= 5 ? overloaded : { admitted: true }),
      sleep: async (ms) => { stamps.push(listWaiting(lockRoot).find((w) => w.owner === 'B')?.requestedAt); clock += ms; } });
    expect(stamps).toHaveLength(5);
    expect(new Set(stamps)).toEqual(new Set([iso(T0)]));
  });

  it('heavyAdmission.runWaitMs resolves through the cascade as a per-caller leaf (tool and env honoured on the shared pool)', () => {
    expect(isValidRunWaitMs(0)).toBe(true);
    expect(isValidRunWaitMs(540_000)).toBe(true);
    for (const bad of [-1, 1.5, MAX_RUN_WAIT_MS + 1, '540000', NaN]) expect(isValidRunWaitMs(bad)).toBe(false);
    const fromTool = resolveAdmissionPolicy({ platform: { runWaitMs: 1000 }, tool: { runWaitMs: 2000 }, env: {} });
    expect(fromTool.settings.runWaitMs).toBe(2000);
    expect(fromTool.sources.runWaitMs).toBe('tool');
    expect(fromTool.ignored).toEqual([]);
    const fromEnv = resolveAdmissionPolicy({ platform: { runWaitMs: 1000 }, env: { WE_HEAVY_ADMISSION_RUN_WAIT_MS: '3000' } });
    expect(fromEnv.settings.runWaitMs).toBe(3000);
    expect(fromEnv.sources.runWaitMs).toBe('env WE_HEAVY_ADMISSION_RUN_WAIT_MS');
    const invalid = resolveAdmissionPolicy({ platform: { runWaitMs: -5 }, env: {} });
    expect(invalid.settings.runWaitMs).toBe(0);
    expect(invalid.invalid.join(' ')).toMatch(/platform\.runWaitMs/);
  });

  it('the `run` CLI: --wait-ms is logged with its source, re-tries host load, and still exits 75 without running', () => {
    const pool = join(lockRoot, '.lanes');
    mkdirSync(join(pool, '.admission', 'heavy'), { recursive: true });
    const t0 = Date.now();
    const r = spawnSync(process.execPath, [CLI, 'run', '--wait-ms=1500', '--', process.execPath, '-e', 'process.stdout.write("ran")'],
      { cwd: lockRoot, env: cliEnv(pool, { VITEST: 'true', WE_TEST_HOST_LOAD1: '9999' }), encoding: 'utf8', timeout: 30_000 });
    expect(r.status).toBe(75);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(1400);
    expect(r.stdout).not.toMatch(/ran/);
    expect(r.stderr).toMatch(/wait budget 1500ms from flag --wait-ms/);
    expect(r.stderr).toMatch(/gave up after waiting/);
  }, 30_000);

  it('the `run` CLI: the budget comes from WE_HEAVY_ADMISSION_RUN_WAIT_MS when no flag is given; a bad flag is a usage error', () => {
    const pool = join(lockRoot, '.lanes');
    mkdirSync(join(pool, '.admission', 'heavy'), { recursive: true });
    const r = spawnSync(process.execPath, [CLI, 'run', '--', process.execPath, '-e', '0'],
      { cwd: lockRoot, env: cliEnv(pool, { VITEST: 'true', WE_TEST_HOST_LOAD1: '9999', WE_HEAVY_ADMISSION_RUN_WAIT_MS: '1000' }), encoding: 'utf8', timeout: 30_000 });
    expect(r.status).toBe(75);
    expect(r.stderr).toMatch(/wait budget 1000ms from heavyAdmission\.runWaitMs \(env WE_HEAVY_ADMISSION_RUN_WAIT_MS\)/);
    const bad = spawnSync(process.execPath, [CLI, 'run', '--wait-ms=soon', '--', process.execPath, '-e', '0'],
      { cwd: lockRoot, env: cliEnv(pool), encoding: 'utf8', timeout: 30_000 });
    expect(bad.status).toBe(3);
    expect(bad.stderr).toMatch(/--wait-ms=soon must be a whole number/);
    for (const flag of ['--wait-ms', '--wait-ms=', '--wait-ms=1.5', '--wait-ms=-1']) {
      const b = spawnSync(process.execPath, [CLI, 'run', flag, '--', process.execPath, '-e', '0'],
        { cwd: lockRoot, env: cliEnv(pool), encoding: 'utf8', timeout: 30_000 });
      expect(b.status).toBe(3);
    }
  }, 30_000);

  it('the `run` CLI: a slot freed by a holder that exits mid-wait is taken and the command runs', () => {
    const pool = join(lockRoot, '.lanes');
    const root = join(pool, '.admission', 'heavy');
    mkdirSync(root, { recursive: true });
    // A detached grandchild, so its exit is reaped by init (a direct child would linger as a zombie, still "alive",
    // while this test process sits blocked in spawnSync).
    const pid = Number(execFileSync(process.execPath, ['-e',
      `const c = require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(keepAliveScript({ maxLifetimeMs: 1500 }))}], { detached: true, stdio: 'ignore' }); c.unref(); process.stdout.write(String(c.pid));`],
    { encoding: 'utf8' }));
    tryAcquireSlot({ lockRoot: root, cap: 2, owner: 'H0', nowMs: Date.now(), nowIso: new Date().toISOString(), pid, slots: [0] });
    tryAcquireSlot({ lockRoot: root, cap: 2, owner: 'H1', nowMs: Date.now(), nowIso: new Date().toISOString(), pid, slots: [1] });
    // The wrapped command reads the pool's status itself: it runs while holding exactly one slot.
    const r = spawnSync(process.execPath, [CLI, 'run', '--wait-ms=20000', '--', process.execPath, CLI, 'status'],
      { cwd: lockRoot, env: cliEnv(pool, { WE_HEAVY_ADMISSION_FAST_SLOTS: '0' }), encoding: 'utf8', timeout: 30_000 });
    expect(r.status).toBe(0);
    const status = JSON.parse(r.stdout.trim());
    // (the dead holder's OTHER slot is not reclaimed until someone needs it, so it may still be listed)
    const mine = status.held.filter((h) => h.owner !== 'H0' && h.owner !== 'H1');
    expect(mine).toHaveLength(1);
    expect(mine[0].owner).toMatch(/#\d+$/); // the run wrapper's own per-process owner
    expect(r.stderr).toMatch(/acquired slot-\d after waiting/);
  }, 30_000);
});

// forge-busy wait-retry: a Forge `forge-busy` rejection waits and retries Forge (bounded) before any local run.
describe('forge-busy wait-retry (runWithRemoteDecision)', () => {
  const NOW = Date.parse('2026-10-29T21:40:00-04:00');
  const roots = [];
  afterEach(() => { for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true }); });
  const busy = { mode: 'not-started', terminated: true, reason: 'forge-busy' };
  async function fixture(remote) {
    const { runWithRemoteDecision, resolveAdmissionPolicy } = await import('../heavy-admission.mjs');
    const runner = await import('../forge-exec-run.mjs');
    const cwd = mkdtempSync(join(tmpdir(), 'forge-busy-wait-')); roots.push(cwd);
    const state = { time: NOW, sleeps: [] };
    const sample = () => ({ sampledAtET: runner.easternTimestamp(state.time), cores: 8, loadPerCore: 0.12, memFreePct: 96, activeRuns: 3,
      recent: [{ runId: 'r-' + 'a'.repeat(32), startedAtET: runner.easternTimestamp(state.time - 41000), stageMs: { install: 1000, run: 40000 }, code: 0 }] });
    const f = { argv: ['npx', 'vitest', 'run', 'a.test.mjs'], cwd, env: {}, lockRoot: join(cwd, 'heavy'), state, run: runWithRemoteDecision,
      policy: resolveAdmissionPolicy({ platform: { remote: { enabled: true, mode: 'always', ...remote } } }),
      clock: () => state.time, readTelemetry: vi.fn(async () => sample()), remoteExec: vi.fn(async () => ({ mode: 'remote', code: 0 })), log: vi.fn(),
      sleep: async (ms) => { state.sleeps.push(ms); state.time += ms; } };
    return f;
  }
  const go = (f, extra = {}) => f.run({ hostOverloaded: f.hostOverloaded ?? (() => false), loadPerCore: f.loadPerCore ?? (() => 0), host:'forge', targetExec:async()=>({code:0}), argv: f.argv, policy: f.policy, cwd: f.cwd, env: f.env, lockRoot: f.lockRoot, clock: f.clock, readTelemetry: f.readTelemetry, remoteExec: f.remoteExec, log: f.log, sleep: f.sleep, ...extra });
  it('go(f) preserves a per-case hostOverloaded override', async () => {
    const f = await fixture({});
    f.hostOverloaded = () => true;
    f.run = vi.fn(({ hostOverloaded }) => hostOverloaded());
    expect(await go(f)).toBe(true);
    expect(f.run).toHaveBeenCalledTimes(1);
  });
  it('go(f) preserves a per-case loadPerCore override', async () => {
    const f = await fixture({});
    f.loadPerCore = () => 7;
    f.run = vi.fn(({ loadPerCore }) => loadPerCore());
    expect(await go(f)).toBe(7);
    expect(f.run).toHaveBeenCalledTimes(1);
  });
  const health = (f) => JSON.parse(readFileSync(join(f.cwd, 'remote', 'health-g2.json'), 'utf8'));
  const remoteMarkers = (f) => readdirSync(join(f.cwd, 'remote')).filter((n) => n.endsWith('.unconfirmed'));
  // Anything a local heavy slot would leave behind under the admission lock root.
  const localEntries = (f) => (existsSync(f.lockRoot) ? readdirSync(f.lockRoot) : []).filter((n) => /slot/.test(n));

  const fullCommandCases = [['whole suite', ['npx', 'vitest', 'run']], ['big selected list chained with a whole suite', bigSelectedThenSuiteArgv], ...quotedFilterlessArgv];
  const fullCases = reasons => reasons.flatMap(reason => fullCommandCases.map(([label, argv]) => [reason, label, argv]));
  const refusalReasons = ['sibling-inventory-failed', 'bundle-credential-hit', 'bundle-credential-scan-too-large', 'git-head-unavailable'];
  const retryableReasons = ['sibling-inventory-failed', 'git-head-unavailable'];
  const fallbackRows = (f) => readFileSync(join(f.lockRoot, 'remote-fallbacks.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);

  it('big selected fixture is FULL only because its explicit file count exceeds the fast cap', () => {
    const command = bigSelectedArgv.map(shellQuoteWord).join(' ');
    expect(classifyCommandKind(command, {})).toBe('FULL');
    expect(classifyCommandKind(command, {WE_HEAVY_ADMISSION_FAST_MAX_FILES:String(bigSelectedArgv.length)})).toBe('files');
  });

  it.each(wholeSuiteArgv.flatMap(([label, argv]) => [
    [label, 'platform', argv, {platform:{wholeSuite:'refuse'}}],
    [label, 'env WE_HEAVY_ADMISSION_WHOLE_SUITE', argv, {env:{WE_HEAVY_ADMISSION_WHOLE_SUITE:'refuse'}}],
  ]))('wholeSuite refuse blocks %s from %s before any remote dispatch or local slot', async (_label, source, argv, options) => {
    const f = await fixture({});
    f.argv = argv;
    f.policy = resolveAdmissionPolicy({platform:{...options.platform, remote:{enabled:true, mode:'always'}}, env:options.env ?? {}});
    const result = await go(f);
    expect.soft(f.remoteExec).not.toHaveBeenCalled();
    expect.soft(localEntries(f)).toEqual([]);
    expect.soft(f.state.sleeps).toEqual([]);
    const logs = f.log.mock.calls.flat().join('');
    expect.soft(logs).toContain(wholeSuiteRefusal);
    expect.soft(logs).toContain(`wholeSuite=refuse (${source})`);
    expect(result).toEqual({handled:true, exitCode:125});
  });

  it.each([
    ['selected', ['npx', 'vitest', 'run', 'a.test.mjs']],
    ['big selected', bigSelectedArgv],
    ['npm selected', ['npm', 'run', 'test:unit', '--', 'a.test.mjs']],
    ['related', ['npx', 'vitest', 'related', 'src/a.mjs', '--run']],
    ...coverageSelectedArgv,
    ...filterSelectedArgv,
  ])('wholeSuite refuse permits %s files to dispatch', async (_label, argv) => {
    const f = await fixture({}); f.argv = argv;
    f.policy = resolveAdmissionPolicy({platform:{wholeSuite:'refuse', remote:{enabled:true, mode:'always'}}, env:{}});
    expect(await go(f)).toMatchObject({handled:true, exitCode:0});
    expect(f.remoteExec).toHaveBeenCalledTimes(1);
    expect(f.log.mock.calls.flat().join('')).not.toContain(wholeSuiteRefusal);
  });

  it.each(wholeSuiteArgv)('wholeSuite allow preserves remote dispatch for %s', async (_label, argv) => {
    const f = await fixture({}); f.argv = argv;
    // Broad selections may need Git; use the transport that can provide it instead of rsync's Git-less snapshot.
    f.policy = resolveAdmissionPolicy({platform:{wholeSuite:'allow', remote:{enabled:true, mode:'always', transport:'git-bundle'}}, env:{}});
    expect(await go(f)).toMatchObject({handled:true, exitCode:0});
    expect(f.remoteExec).toHaveBeenCalledTimes(1);
    expect(f.log.mock.calls.flat().join('')).not.toContain(wholeSuiteRefusal);
  });

  it('wholeSuite allow preserves the rsync needs-git refusal for a selected file alongside a match-all filter', async () => {
    const f = await fixture({});
    f.argv = ['npx', 'vitest', 'run', 'a.test.ts', './'];
    f.policy = resolveAdmissionPolicy({platform:{wholeSuite:'allow', remote:{enabled:true, mode:'always', transport:'rsync'}}, env:{}});
    expect(await go(f)).toEqual({handled:false});
    expect(f.remoteExec).not.toHaveBeenCalled();
    expect(fallbackRows(f)).toEqual([expect.objectContaining({reason:'needs-git', kind:'FULL'})]);
    expect(localEntries(f)).toEqual([]);
    expect(f.state.sleeps).toEqual([]);
    expect(f.log.mock.calls.flat().join('')).not.toContain(wholeSuiteRefusal);
  });

  it.each(fullCases(refusalReasons))('FULL kind refuses local fallback on %s (%s)', async (reason, _label, fullArgv) => {
    // Credential refusals must ignore even a positive retry budget.
    const credential = reason.startsWith('bundle-credential-');
    const f = await fixture({busyWaitMs:credential ? 60000 : 0, busyBackoffMs:30000});
    f.argv = [...fullArgv];
    f.remoteExec.mockResolvedValue({mode:'not-started', terminated:true, reason, detail:'unavailable'});
    const result = await go(f);
    expect.soft(f.remoteExec).toHaveBeenCalledTimes(1);
    expect.soft(f.state.sleeps).toEqual([]);
    expect.soft(localEntries(f)).toEqual([]);
    expect.soft(remoteMarkers(f)).toEqual([]);
    expect.soft(fallbackRows(f)).toEqual([expect.objectContaining({reason, detail:'unavailable', kind:'FULL'})]);
    expect.soft(f.log).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`refusing local fallback.*${reason}|${reason}.*refusing local fallback`)));
    expect(result).toEqual({handled:true, exitCode:125});
  });

  it.each(fullCases(retryableReasons))('FULL kind retries %s within the busy wait bound and accepts a second successful dispatch (%s)', async (reason, _label, fullArgv) => {
    const f = await fixture({busyWaitMs:60000, busyBackoffMs:30000});
    f.argv = [...fullArgv];
    const during = [];
    f.sleep = async ms => {
      during.push({markers:remoteMarkers(f), local:localEntries(f)});
      f.state.sleeps.push(ms); f.state.time += ms;
    };
    f.remoteExec.mockResolvedValueOnce({mode:'not-started', terminated:true, reason})
      .mockResolvedValueOnce({mode:'remote', code:0});
    const result = await go(f);
    expect.soft(f.remoteExec).toHaveBeenCalledTimes(2);
    expect.soft(f.state.sleeps).toEqual([30000]);
    expect.soft(during).toEqual([{markers:[expect.stringMatching(/\.unconfirmed$/)], local:[]}]);
    expect.soft(remoteMarkers(f)).toEqual([]);
    expect.soft(localEntries(f)).toEqual([]);
    expect(result).toMatchObject({handled:true, exitCode:0});
  });

  it.each(fullCases(retryableReasons))('FULL kind refuses local fallback on %s after the busy wait bound expires (%s)', async (reason, _label, fullArgv) => {
    // A non-multiple budget proves that another whole backoff cannot overshoot the bound.
    const f = await fixture({busyWaitMs:75000, busyBackoffMs:30000});
    f.argv = [...fullArgv];
    f.remoteExec.mockResolvedValue({mode:'not-started', terminated:true, reason});
    const result = await go(f);
    expect.soft(f.remoteExec).toHaveBeenCalledTimes(3);
    expect.soft(f.state.sleeps).toEqual([30000, 30000]);
    expect.soft(f.state.time - NOW).toBeLessThanOrEqual(75000);
    expect.soft(localEntries(f)).toEqual([]);
    expect.soft(remoteMarkers(f)).toEqual([]);
    expect.soft(fallbackRows(f)).toEqual([expect.objectContaining({reason, kind:'FULL'})]);
    expect.soft(f.log).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`refusing local fallback.*${reason}|${reason}.*refusing local fallback`)));
    expect(result).toEqual({handled:true, exitCode:125});
  });

  // Unfiltered coverage commands retain the same whole-suite refusal and retry policy.
  const coverageCommandCases = [
    ['bare --coverage', ['npx', 'vitest', 'run', '--coverage']],
    ['test:coverage script', ['npm', 'run', 'test:coverage']],
  ];
  const coverageCases = reasons => reasons.flatMap(reason => coverageCommandCases.map(([label, argv]) => [reason, label, argv]));

  it.each(coverageCommandCases)('coverage fixture %s classifies as the coverage kind', (_label, argv) => {
    expect(classifyCommandKind(argv.map(shellQuoteWord).join(' '), {})).toBe('coverage');
  });

  it.each(coverageCases(refusalReasons))('coverage kind refuses local fallback on %s (%s)', async (reason, _label, argv) => {
    const credential = reason.startsWith('bundle-credential-');
    const f = await fixture({busyWaitMs:credential ? 60000 : 0, busyBackoffMs:30000});
    f.argv = [...argv];
    f.remoteExec.mockResolvedValue({mode:'not-started', terminated:true, reason, detail:'unavailable'});
    const result = await go(f);
    expect.soft(f.remoteExec).toHaveBeenCalledTimes(1);
    expect.soft(f.state.sleeps).toEqual([]);
    expect.soft(localEntries(f)).toEqual([]);
    expect.soft(remoteMarkers(f)).toEqual([]);
    expect.soft(fallbackRows(f)).toEqual([expect.objectContaining({reason, detail:'unavailable', kind:'coverage'})]);
    expect.soft(f.log).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`refusing local fallback.*${reason}|${reason}.*refusing local fallback`)));
    expect(result).toEqual({handled:true, exitCode:125});
  });

  it.each(coverageCases(retryableReasons))('coverage kind retries %s within the busy wait bound and accepts a second successful dispatch (%s)', async (reason, _label, argv) => {
    const f = await fixture({busyWaitMs:60000, busyBackoffMs:30000});
    f.argv = [...argv];
    f.remoteExec.mockResolvedValueOnce({mode:'not-started', terminated:true, reason})
      .mockResolvedValueOnce({mode:'remote', code:0});
    const result = await go(f);
    expect.soft(f.remoteExec).toHaveBeenCalledTimes(2);
    expect.soft(f.state.sleeps).toEqual([30000]);
    expect.soft(remoteMarkers(f)).toEqual([]);
    expect.soft(localEntries(f)).toEqual([]);
    expect(result).toMatchObject({handled:true, exitCode:0});
  });

  it.each(coverageCases(retryableReasons))('coverage kind refuses local fallback on %s after the busy wait bound expires (%s)', async (reason, _label, argv) => {
    const f = await fixture({busyWaitMs:75000, busyBackoffMs:30000});
    f.argv = [...argv];
    f.remoteExec.mockResolvedValue({mode:'not-started', terminated:true, reason});
    const result = await go(f);
    expect.soft(f.remoteExec).toHaveBeenCalledTimes(3);
    expect.soft(f.state.sleeps).toEqual([30000, 30000]);
    expect.soft(f.state.time - NOW).toBeLessThanOrEqual(75000);
    expect.soft(localEntries(f)).toEqual([]);
    expect.soft(fallbackRows(f)).toEqual([expect.objectContaining({reason, kind:'coverage'})]);
    expect.soft(f.log).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`refusing local fallback.*${reason}|${reason}.*refusing local fallback`)));
    expect(result).toEqual({handled:true, exitCode:125});
  });

  it('coverage kind keeps local fallback on an unrelated forge-busy-after-wait', async () => {
    const f = await fixture({busyWaitMs:60000, busyBackoffMs:30000});
    f.argv = ['npx', 'vitest', 'run', '--coverage'];
    f.remoteExec.mockResolvedValue(busy);
    expect(await go(f)).toEqual({handled:false});
    expect(fallbackRows(f)).toEqual([expect.objectContaining({reason:'forge-busy-after-wait', kind:'coverage'})]);
  });

  it.each(refusalReasons.flatMap(reason => [
    [reason, 'selected file', ['npx', 'vitest', 'run', 'a.test.mjs'], 'files'],
    [reason, 'quoted option and selected file', ['npm', 'run', 'test:unit', '--', '-t', 'loads a.test.ts', 'real.test.ts'], 'files'],
    [reason, 'size-promoted explicit file list', bigSelectedArgv, 'FULL'],
    [reason, 'coverage naming a test file', ['npx', 'vitest', 'run', '--coverage', 'a.test.mjs'], 'coverage'],
  ]))('targeted command keeps local admission fallback on %s without retry (%s)', async (reason, _label, argv, kind) => {
    const f = await fixture({busyWaitMs:60000, busyBackoffMs:30000});
    f.argv = argv;
    f.remoteExec.mockResolvedValue({mode:'not-started', terminated:true, reason});
    expect(await go(f)).toEqual({handled:false});
    expect(f.remoteExec).toHaveBeenCalledTimes(1);
    expect(f.state.sleeps).toEqual([]);
    expect(fallbackRows(f)).toEqual([expect.objectContaining({reason, kind})]);
    expect(f.remoteExec.mock.calls[0][0].argv).toEqual(argv);
    expect(remoteMarkers(f)).toEqual([]);
    expect(f.log).not.toHaveBeenCalledWith(expect.stringContaining('refusing local fallback'));
    expect(f.log).toHaveBeenCalledWith(expect.stringContaining('falling back to local admission'));
  });

  it.each(refusalReasons)('size-promoted fallback queues every selected file unchanged after remote refusal on %s', async (reason) => {
    const f = await fixture({busyWaitMs:60000, busyBackoffMs:30000});
    f.argv = bigSelectedArgv;
    f.remoteExec.mockResolvedValue({mode:'not-started', terminated:true, reason});
    expect(await go(f)).toEqual({handled:false});
    // The CLI hands the same argv to local admission; the queued child must receive the whole list, in order.
    const command = bigSelectedArgv.map(shellQuoteWord).join(' ');
    const exec = vi.fn();
    const r = await runUnderAdmission({ hostAdmission: () => ({ admitted: true }),lockRoot:f.lockRoot, cap:2, owner:'handoff', command, cwd:f.cwd, exec, log:vi.fn(), env:{},
      now:() => NOW, sleep:async () => {}});
    expect(r.exitCode).toBe(0);
    expect(exec).toHaveBeenCalledTimes(1);
    const ran = exec.mock.calls[0][0];
    expect(ran).toBe(command);
    for (const file of bigSelectedArgv.slice(3)) expect(ran).toContain(file);
    expect(ran.split(' ').slice(3)).toEqual(bigSelectedArgv.slice(3));
  });

  it('FULL kind keeps local fallback on unrelated forge-busy-after-wait after exhausting the busy budget', async () => {
    const f = await fixture({busyWaitMs:60000, busyBackoffMs:30000});
    f.argv = ['npx', 'vitest', 'run'];
    f.remoteExec.mockResolvedValue(busy);
    expect(await go(f)).toEqual({handled:false});
    expect(f.remoteExec).toHaveBeenCalledTimes(3);
    expect(f.state.sleeps).toEqual([30000, 30000]);
    expect(fallbackRows(f)).toEqual([expect.objectContaining({reason:'forge-busy-after-wait', kind:'FULL'})]);
  });

  it('FULL kind keeps local fallback on remote timeout with confirmed cancellation', async () => {
    const f = await fixture({busyWaitMs:60000});
    f.env = {WE_HEAVY_REMOTE_RECORD_MARGIN_MS:'0', WE_HEAVY_TIMEOUT_CANCEL_WAIT_MS:'0'};
    f.argv = ['npx', 'vitest', 'run'];
    f.remoteExec.mockImplementation(({signal}) => new Promise(resolve => {
      signal.addEventListener('abort', () => resolve({mode:'cancelled', terminated:true}), {once:true});
    }));
    expect(await go(f, {timeoutMs:10})).toEqual({handled:false});
    expect(f.remoteExec).toHaveBeenCalledTimes(1);
    expect(f.state.sleeps).toEqual([]);
    expect(fallbackRows(f)).toEqual([expect.objectContaining({reason:'remote-timeout', kind:'FULL'})]);
  });

  it('retries Forge after forge-busy and returns the remote result with no local run', async () => {
    const f = await fixture({ busyWaitMs: 600000, busyBackoffMs: 30000 });
    f.remoteExec.mockResolvedValueOnce(busy).mockResolvedValueOnce(busy).mockResolvedValueOnce({ mode: 'remote', code: 0 });
    expect(await go(f)).toMatchObject({ handled: true, exitCode: 0 });
    expect(f.remoteExec).toHaveBeenCalledTimes(3);
    expect(f.state.sleeps).toEqual([30000, 30000]); // the configured busyBackoffMs, exactly
    expect(f.log).toHaveBeenCalledWith(expect.stringContaining('forge-busy; waiting'));
    expect(health(f).failures).toBe(0);
  });
  it('holds only the remote marker (no local heavy slot) during the busy wait and clears it afterwards', async () => {
    const f = await fixture({ busyWaitMs: 600000, busyBackoffMs: 30000 });
    const during = [];
    f.sleep = async (ms) => { during.push({ markers: remoteMarkers(f), local: localEntries(f) }); f.state.sleeps.push(ms); f.state.time += ms; };
    f.remoteExec.mockResolvedValueOnce(busy).mockResolvedValueOnce({ mode: 'remote', code: 0 });
    expect(await go(f)).toMatchObject({ handled: true, exitCode: 0 });
    expect(during).toHaveLength(1);
    expect(during[0].markers).toHaveLength(1);
    expect(during[0].local).toEqual([]);
    expect(remoteMarkers(f)).toEqual([]);
  });
  it('uses the default busy budget and backoff when the settings are omitted, and busyWaitMs:0 keeps the old no-wait path', async () => {
    const f = await fixture({});
    expect(f.policy.settings.remote).toMatchObject({ busyWaitMs: 600000, busyBackoffMs: 45000 });
    f.remoteExec.mockResolvedValueOnce(busy).mockResolvedValueOnce({ mode: 'remote', code: 0 });
    expect(await go(f)).toMatchObject({ handled: true, exitCode: 0 });
    expect(f.state.sleeps).toEqual([45000]);
    const off = await fixture({ busyWaitMs: 0 });
    off.remoteExec.mockResolvedValue(busy);
    expect(await go(off)).toEqual({ handled: false });
    expect(off.remoteExec).toHaveBeenCalledTimes(1);
    expect(off.state.sleeps).toEqual([]);
    expect(health(off).failures).toBe(1); // with the wait off a busy Forge still counts as a failure (old behaviour)
  });
  it.each([
    ['unconfirmed mode', { mode: 'unconfirmed', terminated: true, reason: 'forge-busy' }],
    ['terminated absent', { mode: 'not-started', reason: 'forge-busy' }],
    ['terminated false', { mode: 'not-started', terminated: false, reason: 'forge-busy' }],
  ])('never retries a forge-busy answer that does not prove a confirmed non-start (%s)', async (_name, answer) => {
    const f = await fixture({ busyWaitMs: 600000, busyBackoffMs: 30000 });
    f.remoteExec.mockResolvedValue(answer);
    expect(await go(f)).toEqual({ handled: true, exitCode: 124 });
    expect(f.remoteExec).toHaveBeenCalledTimes(1);
    expect(f.state.sleeps).toEqual([]);
    // Such an answer is a real Forge failure: it is still recorded (the busy exemption covers confirmed non-starts only).
    expect(health(f).failures).toBe(1);
  });
  it('the busy exemption is busy-only: another confirmed non-start reason still counts as a failure with the wait enabled', async () => {
    const f = await fixture({ busyWaitMs: 600000, busyBackoffMs: 30000 });
    f.remoteExec.mockResolvedValue({ mode: 'not-started', terminated: true, reason: 'copy-failed' });
    expect(await go(f)).toEqual({ handled: false });
    expect(health(f).failures).toBe(1);
  });
  it('the run timeout ends the busy wait: a timeout shorter than the busy budget falls back locally, never exit 124', async () => {
    const f = await fixture({ busyWaitMs: 600000, busyBackoffMs: 30000 });
    f.env = {WE_HEAVY_REMOTE_RECORD_MARGIN_MS:'0', WE_HEAVY_TIMEOUT_CANCEL_WAIT_MS:'0'};
    f.remoteExec.mockResolvedValue(busy);
    f.sleep = () => new Promise((resolve) => setTimeout(resolve, 150)); // outlives the 40ms run timeout below
    expect(await go(f, { timeoutMs: 40 })).toEqual({ handled: false });
    expect(f.remoteExec).toHaveBeenCalledTimes(1); // no dispatch with an already-aborted signal
    expect(f.log).toHaveBeenCalledWith(expect.stringContaining('forge-busy-after-wait'));
    expect(f.log).not.toHaveBeenCalledWith(expect.stringContaining('exit 124'));
    expect(remoteMarkers(f)).toEqual([]);
    expect(health(f).failures).toBe(0);
  });
  it('falls back locally with forge-busy-after-wait once the budget is spent', async () => {
    const f = await fixture({ busyWaitMs: 90000, busyBackoffMs: 30000 });
    f.remoteExec.mockResolvedValue(busy);
    expect(await go(f)).toEqual({ handled: false });
    expect(f.remoteExec.mock.calls.length).toBeGreaterThan(1);
    expect(f.remoteExec.mock.calls.length).toBeLessThanOrEqual(4);
    expect(f.log).toHaveBeenCalledWith(expect.stringContaining('forge-busy-after-wait'));
  });
  it('a busy Forge never arms the failure backoff: later runs still try Forge instead of going straight to the Mac', async () => {
    const f = await fixture({ busyWaitMs: 60000, busyBackoffMs: 30000 });
    f.remoteExec.mockResolvedValue(busy);
    for (let i = 0; i < 4; i++) expect(await go(f)).toEqual({ handled: false });
    const before = f.remoteExec.mock.calls.length;
    f.remoteExec.mockResolvedValue({ mode: 'remote', code: 0 });
    expect(await go(f)).toMatchObject({ handled: true, exitCode: 0 });
    expect(f.remoteExec.mock.calls.length).toBe(before + 1);
    expect(f.log).not.toHaveBeenCalledWith(expect.stringContaining('backoff-forge-busy'));
  });
  it('a client signal during the forge-busy wait ends it at once with the signal exit code and no further Forge try', async () => {
    const f = await fixture({ busyWaitMs: 600000, busyBackoffMs: 30000 });
    f.remoteExec.mockResolvedValue(busy);
    f.sleep = () => { setImmediate(() => process.emit('SIGTERM', 'SIGTERM')); return new Promise(() => {}); };
    expect(await go(f)).toMatchObject({ handled: true, exitCode: 143 });
    expect(f.remoteExec).toHaveBeenCalledTimes(1);
    // The interrupted wait is not a Forge health failure, and it leaves no marker or local slot behind.
    expect(health(f).failures).toBe(0);
    expect(health(f).backoffUntil).toBe(0);
    expect(remoteMarkers(f)).toEqual([]);
    expect(localEntries(f)).toEqual([]);
  });
  it('repeated interrupted busy waits never arm backoff-forge-busy', async () => {
    const f = await fixture({ busyWaitMs: 600000, busyBackoffMs: 30000 });
    f.remoteExec.mockResolvedValue(busy);
    f.sleep = () => { setImmediate(() => process.emit('SIGTERM', 'SIGTERM')); return new Promise(() => {}); };
    for (let i = 0; i < 4; i++) expect(await go(f)).toMatchObject({ handled: true, exitCode: 143 });
    expect(health(f)).toMatchObject({ failures: 0, backoffUntil: 0, trigger: '' });
  });
  it('keeps today\'s behaviour for other not-started reasons (no wait)', async () => {
    const f = await fixture({ busyWaitMs: 600000 });
    f.remoteExec.mockResolvedValue({ mode: 'not-started', terminated: true, reason: 'copy-failed' });
    expect(await go(f)).toEqual({ handled: false });
    expect(f.remoteExec).toHaveBeenCalledTimes(1);
    expect(f.state.sleeps).toHaveLength(0);
  });
});


describe('canonical host manifest policy', () => {
  function preferences(home, remote) {
    const path = join(home, '.claude', 'platform-preferences.json');
    mkdirSync(join(home, '.claude'), { recursive: true });
    writeFileSync(path, JSON.stringify({ heavyAdmission: { remote } }));
    return path;
  }

  it.each(['shared', 'private'])('redirected legacy cannot downgrade canonical tracked in a %s pool', pool => {
    const home = join(lockRoot, 'host');
    preferences(home, { manifest: 'tracked' });
    const redirected = preferences(join(lockRoot, 'redirected'), { manifest: 'legacy', enabled: true, mode: 'always' });
    const policy = loadAdmissionPolicy({ home, repoRoot: lockRoot, env: {
      WE_PLATFORM_PREFERENCES: redirected,
      ...(pool === 'private' ? { LANE_POOL_ROOT: join(lockRoot, 'private') } : {}),
    } });
    expect(policy.settings.remote).toMatchObject({ manifest: 'tracked', enabled: true, mode: 'always' });
    expect(policy.sources['remote.manifest']).toBe('platform');
    expect(policy.ignored).toContainEqual(expect.stringContaining('platform.remote.manifest="legacy"'));
    expect(formatAdmissionPolicy(policy)).toContain('remote.manifest=tracked (platform)');
  });

  it('keeps the canonical manifest path in the policy cache identity', () => {
    const redirect = preferences(join(lockRoot, 'redirected'), { manifest: 'legacy' });
    const trackedHome = join(lockRoot, 'tracked'), legacyHome = join(lockRoot, 'legacy');
    preferences(trackedHome, { manifest: 'tracked' });
    preferences(legacyHome, { manifest: 'legacy' });
    const options = { repoRoot: lockRoot, env: { WE_PLATFORM_PREFERENCES: redirect } };
    expect(loadAdmissionPolicy({ ...options, home: trackedHome }).settings.remote.manifest).toBe('tracked');
    expect(loadAdmissionPolicy({ ...options, home: legacyHome }).settings.remote.manifest).toBe('legacy');
  });

  it.each(['direct', 'redirected'].flatMap(mode =>
    ['missing', 'malformed', 'oversized', 'unreadable', 'invalid root', 'invalid admission', 'invalid remote']
      .map(fault => [mode, fault])))('requires local execution when %s canonical evidence is %s', async (mode, fault) => {
    const home = join(lockRoot, 'host');
    const host = preferences(home, { manifest: 'tracked' });
    // Prime last-good host evidence: neither caller may use it after a failed read.
    loadAdmissionPolicy({ home, repoRoot: lockRoot, env: {} });
    rmSync(host);
    if (fault === 'malformed') writeFileSync(host, '{');
    if (fault === 'oversized') writeFileSync(host, JSON.stringify({ padding: 'x'.repeat(4 * 1024 * 1024 + 1) }));
    if (fault === 'unreadable') mkdirSync(host);
    if (fault === 'invalid root') writeFileSync(host, 'null');
    if (fault === 'invalid admission') writeFileSync(host, JSON.stringify({ heavyAdmission: [] }));
    if (fault === 'invalid remote') writeFileSync(host, JSON.stringify({ heavyAdmission: { remote: false } }));
    const redirect = preferences(join(lockRoot, 'redirected'), { manifest: 'tracked', enabled: true, mode: 'always' });
    const env = { ...(mode === 'redirected' ? { WE_PLATFORM_PREFERENCES: redirect } : {}),
      LANE_POOL_ROOT: join(lockRoot, 'private'), WE_HEAVY_ADMISSION_REMOTE_ENABLED: 'true' };
    const policy = loadAdmissionPolicy({ home, repoRoot: lockRoot, env });
    expect(policy.manifestFailClosed).toBe(true);
    expect(policy.settings.remote).toMatchObject({ manifest: 'legacy', enabled: false });
    expect(policy.sources['remote.manifest']).toBe('standard');
    expect(policy.invalid).toContainEqual(expect.stringContaining('canonical platform manifest:'));
    if (fault === 'oversized') expect(policy.invalid).toContainEqual(expect.stringContaining('file larger than 4194304 bytes'));
    expect(policy.sources['remote.enabled']).toBe('platform (canonical remote.manifest unavailable; local execution required)');
    const remoteExec = vi.fn(), log = vi.fn();
    expect(await runWithRemoteDecision({ hostOverloaded: () => false, argv: ['npx', 'vitest', 'run', 'fixture.test.mjs'],
      cwd: lockRoot, lockRoot, env, policy, remoteExec, log, loadPerCore: () => 0 })).toEqual({ handled: false });
    expect(remoteExec).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('local (remote.enabled=false (platform (canonical remote.manifest unavailable; local execution required)))'));
    // Failed canonical reads must not pin local execution after the host file is repaired.
    rmSync(host, { recursive: true, force: true });
    preferences(home, { manifest: 'tracked', enabled: true });
    expect(loadAdmissionPolicy({ home, repoRoot: lockRoot, env }).settings.remote).toMatchObject({ enabled: true, manifest: 'tracked' });
  });

  it('deleting a previously tracked canonical policy fails closed after cache expiry and retries after repair', () => {
    const home = join(lockRoot, 'host');
    const host = preferences(home, { manifest: 'tracked', enabled: true, mode: 'always' });
    const options = { home, repoRoot: lockRoot, env: {} };
    const clock = vi.spyOn(Date, 'now').mockReturnValue(T0);
    try {
      const initial = loadAdmissionPolicy(options);
      expect(initial.settings.remote).toMatchObject({ manifest: 'tracked', enabled: true });
      rmSync(host);
      expect(loadAdmissionPolicy(options)).toBe(initial);
      clock.mockReturnValue(T0 + 10_001);
      const missing = loadAdmissionPolicy(options);
      expect(missing.manifestFailClosed).toBe(true);
      expect(missing.settings.remote.enabled).toBe(false);
      expect(missing.invalid).toContainEqual(expect.stringContaining('ENOENT'));
      preferences(home, { manifest: 'tracked', enabled: true });
      expect(loadAdmissionPolicy(options).settings.remote).toMatchObject({ manifest: 'tracked', enabled: true });
    } finally { clock.mockRestore(); }
  });

  it.each(['direct', 'redirected'].flatMap(mode =>
    [{}, { heavyAdmission: {} }, { heavyAdmission: { remote: {} } },
      { heavyAdmission: { remote: { enabled: true, mode: 'always' } } }].map(hostSettings => [mode, hostSettings])))('valid %s canonical preferences without a manifest use the standard default (%j)', (mode, hostSettings) => {
    const home = join(lockRoot, 'host');
    const host = preferences(home, {});
    writeFileSync(host, JSON.stringify(hostSettings));
    const redirect = preferences(join(lockRoot, 'redirected'), { manifest: 'tracked', enabled: true });
    const policy = loadAdmissionPolicy({ home, repoRoot: lockRoot, env: mode === 'redirected' ? { WE_PLATFORM_PREFERENCES: redirect } : {} });
    expect(policy.manifestFailClosed).toBeUndefined();
    expect(policy.settings.remote.manifest).toBe('legacy');
    if (mode === 'redirected') expect(policy.settings.remote.enabled).toBe(true);
    if (hostSettings.heavyAdmission?.remote?.enabled) {
      expect(decideRemote({ policy, argv: ['npm', 'run', 'build'], cwd: lockRoot, loadPerCore: 10 }).remote).toBe(true);
    }
    expect(policy.sources['remote.manifest']).toBe('standard');
    expect(policy.invalid).toEqual([]);
  });

  it.each(['direct', 'redirected'].flatMap(mode => ['trackd', null, false, 1, [], {}].map(value => [mode, value])))('invalid canonical remote.manifest disables remote execution for %s preferences (%j)', async (mode, value) => {
    const home = join(lockRoot, 'host');
    preferences(home, { manifest: value, enabled: true, mode: 'always' });
    const redirect = preferences(join(lockRoot, 'redirected'), { manifest: 'legacy', enabled: true, mode: 'always' });
    const env = { LANE_POOL_ROOT: join(lockRoot, 'private'), WE_HEAVY_ADMISSION_REMOTE_ENABLED: 'true',
      ...(mode === 'redirected' ? { WE_PLATFORM_PREFERENCES: redirect } : {}) };
    const policy = loadAdmissionPolicy({ home, repoRoot: lockRoot, env });
    expect(policy.manifestFailClosed).toBe(true);
    expect(policy.settings.remote.enabled).toBe(false);
    expect(policy.invalid).toContain(`platform.remote.manifest=${JSON.stringify(value)}`);
    expect(policy.sources['remote.enabled']).toBe('platform (invalid remote.manifest; local execution required)');
    const remoteExec = vi.fn(), log = vi.fn();
    expect(await runWithRemoteDecision({ hostOverloaded: () => false, argv: ['npx', 'vitest', 'run', 'fixture.test.mjs'],
      cwd: lockRoot, lockRoot, env, policy, remoteExec, log, loadPerCore: () => 0 })).toEqual({ handled: false });
    expect(remoteExec).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('local (remote.enabled=false (platform (invalid remote.manifest; local execution required)))'));
  });

  it('private tool and environment enablement cannot undo an invalid platform manifest', () => {
    const policy = resolveAdmissionPolicy({ platform: { remote: { manifest: 'trackd', enabled: true } },
      tool: { remote: { enabled: true, manifest: 'legacy' } },
      env: { LANE_POOL_ROOT: join(lockRoot, 'private'), WE_HEAVY_ADMISSION_REMOTE_ENABLED: 'true' } });
    expect(policy.settings.remote.enabled).toBe(false);
    expect(formatAdmissionPolicy(policy)).toContain('invalid remote.manifest; local execution required');
  });
});
