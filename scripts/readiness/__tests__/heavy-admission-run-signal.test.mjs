import { readHostMemoryReading, readHostLoad, hostLoadAdmission } from '../../lib/host-load.mjs';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import * as childProcess from 'node:child_process';
import * as os from 'node:os';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { constants } from 'node:os';
import { describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest';
import { runUnderAdmission } from '../heavy-admission.mjs';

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

const killed = signal => () => { throw Object.assign(new Error('killed'), { status: null, signal }); };
const base = () => ({ lockRoot: mkdtempSync(join(tmpdir(), 'ha-sig-')), cap: 1, owner: 'sig-test', command: 'x', log: () => {}, env: {} });

describe('runUnderAdmission: a signal-killed child is an infrastructure exit, never plain 1', () => {
  it('SIGKILL under admission exits 128+9', async () => {
    const r = await runUnderAdmission({ ...base(), hostAdmission: () => ({ admitted: true }), exec: killed('SIGKILL') });
    expect(r.exitCode).toBe(128 + constants.signals.SIGKILL);
  });
  it('SIGTERM on the bypass path exits 128+15', async () => {
    const r = await runUnderAdmission({ ...base(), bypass: 'held', exec: killed('SIGTERM') });
    expect(r.exitCode).toBe(128 + constants.signals.SIGTERM);
  });
  it('an ordinary nonzero status and a status-less non-signal error are unchanged', async () => {
    expect((await runUnderAdmission({ ...base(), hostAdmission: () => ({ admitted: true }), exec: () => { throw Object.assign(new Error('r'), { status: 3 }); } })).exitCode).toBe(3);
    expect((await runUnderAdmission({ ...base(), hostAdmission: () => ({ admitted: true }), exec: () => { throw new Error('spawn'); } })).exitCode).toBe(1);
  });
});

it('the guard records a live os.freemem read', () => enforcingGuard(() => {
  expect(readHostMemoryReading({ env: {}, platform: 'linux' })).toEqual({ mb: null, source: 'unknown' });
  clearControlViolations([{ probe: 'os.freemem', args: [] }]);
}));
it('the guard records a live sysctl pressure probe', () => enforcingGuard(() => {
  expect(() => readHostMemoryReading({ env: {}, platform: 'darwin' })).toThrow('hermetic test reached a host probe: vm_stat');
  clearControlViolations([
    { probe: 'sysctl', args: ['-n', 'kern.memorystatus_vm_pressure_level'] },
    { probe: 'vm_stat', args: [] },
  ]);
}));
it('the guard records a live top probe', () => enforcingGuard(() => {
  const args = ['-l', '2', '-n', '0', '-s', '1'];
  expect(() => childProcess.execFileSync('top', args)).toThrow('hermetic test reached a host probe: top');
  clearControlViolations([{ probe: 'top', args }]);
}));
it('the guard records a live memory_pressure probe', () => enforcingGuard(() => {
  expect(() => childProcess.execFileSync('memory_pressure', [])).toThrow('hermetic test reached a host probe: memory_pressure');
  clearControlViolations([{ probe: 'memory_pressure', args: [] }]);
}));
it('the guard records a live os.loadavg read', () => enforcingGuard(() => {
  expect(() => readHostLoad({ env: {} })).toThrow('hermetic test reached a host probe: os.loadavg');
  clearControlViolations([{ probe: 'os.loadavg', args: [] }]);
}));
it('a caught probe error still fails the guard', () => enforcingGuard(() => {
  const FIXED_POLICY = {
    settings: { host: { capacitySignal: 'load', maxLoadPerCore: 2, minMemoryHeadroomMb: 2048 } },
    sources: { 'host.maxLoadPerCore': 'test-fixed', 'host.capacitySignal': 'test-fixed' },
  };
  const result = hostLoadAdmission({ policy: FIXED_POLICY, interactive: false,
    load: () => [0, 0, 0], cores: () => 4, env: {} });
  if (process.platform === 'darwin') {
    expect(result).toEqual({ admitted: false, reason: 'host memory unknown: hermetic test reached a host probe: vm_stat' });
    clearControlViolations([
      { probe: 'sysctl', args: ['-n', 'kern.memorystatus_vm_pressure_level'] },
      { probe: 'vm_stat', args: [] },
    ]);
  } else {
    expect(result.admitted).toBe(false);
    expect(result.reason).toMatch(/^host memory/);
    clearControlViolations([{ probe: 'os.freemem', args: [] }]);
  }
}));
