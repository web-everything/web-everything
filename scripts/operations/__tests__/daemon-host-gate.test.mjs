// @vitest-environment node
/** @repo-scanning-test scope=files — scans temporary mirrors of the guard and gate sources. */
import { describe, it, expect, vi } from 'vitest';
import ts from 'typescript';
import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { keepAliveScript } from '../../lib/test-keepalive.mjs';
import { pidIdentity } from '../../lib/pid-alive.mjs';
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import * as nodeFs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getThisHost, createGitHubOwnershipSource } from '../../lib/daemon-host-guard.mjs';
import guardSource from '../../lib/daemon-host-guard.mjs?raw';
import gateSource from '../daemon-host-gate.mjs?raw';
import { scopedScanFiles } from '../../lib/repo-scan-tests.mjs';
import { OWNER_CACHE_TTL_MS as TTL } from '../../lib/daemon-host-owner-cache.mjs';
import {
  parseGateArgs, daemonIdentity, runGate, isEntrypoint, POLL_MS,
} from '../daemon-host-gate.mjs';

const HOST_A = '11111111-1111-4111-8111-111111111111';
const HOST_B = '22222222-2222-4222-8222-222222222222';
// For the groups that start real node processes. A busy CI machine can need many
// seconds to start them, to run the gate, or to report a killed one as gone, so every
// wait is patient and goes on at once when its condition holds. That accepts nothing
// more: the fixtures ignore SIGTERM where the case says so and outlive their test's
// limit, so a descendant the gate leaves behind is still there when the wait ends.
const REAL_WAIT_MS = 20_000;
const REAL_TEST_MS = 90_000;
const REAL_LIFETIME_MS = 120_000;

function probeEvidence(offsets) {
  const A = 1_800_000_000_000, F = A + 88_000;
  const sharedRefAt = offsets.map((offset) => A + offset), sharedRefByWindow = {};
  for (const at of sharedRefAt) {
    const window = Math.floor(at / TTL);
    sharedRefByWindow[window] = (sharedRefByWindow[window] ?? 0) + 1;
  }
  return { A, F, bound: 84_000, sharedRefAt, sharedRefByWindow,
    participants: Array.from({ length: 3 }, (_, i) => ({ identity: `probe-${i}`, marker: `marker-${i}`,
      aliveAtA: true, aliveBeforeF: true, revokedAt: F + 20_000, groupGone: true,
      groupGoneUnaided: true, gateGroupGoneUnaided: true, cleanupFoundLive: false })),
    startup: { ref: 3, contents: 3 }, sentinelAlive: true, allPinned: true, gateGroupsGone: true };
}

function fakeChild() {
  const child = new EventEmitter();
  child.kills = [];
  child.kill = (sig) => { child.kills.push(sig); return true; };
  return child;
}

function harness({ owners, self = HOST_A }) {
  const logs = [];
  const sleeps = [];
  const spawns = [];
  const children = [];
  const procSignals = new EventEmitter();
  let i = 0;
  const files = new Map();
  const directories = new Set();
  const missing = () => Object.assign(new Error('missing'), { code: 'ENOENT' });
  const deps = {
    markerPath: 'state/daemon-cleanup.json',
    markerFs: {
      mkdirSync(path, options) {
        if (!options?.recursive && directories.has(path)) throw Object.assign(new Error('exists'), { code: 'EEXIST' });
        directories.add(path);
      },
      rmdirSync(path) { if (!directories.delete(path)) throw missing(); },
      readFileSync(path) { if (!files.has(path)) throw missing(); return files.get(path); },
      writeFileSync(path, value, options) {
        if (options?.flag === 'wx' && files.has(path)) throw Object.assign(new Error('exists'), { code: 'EEXIST' });
        files.set(path, value);
      },
      unlinkSync(path) { if (!files.delete(path)) throw missing(); },
    },
    thisHost: self,
    log: (line) => logs.push(line),
    sleep: async (ms) => { sleeps.push(ms); },
    source: { readOwner: async () => {
      const value = owners[Math.min(i, owners.length - 1)];
      i += 1;
      if (value instanceof Error) throw value;
      return value;
    } },
    spawn: (cmd, args, opts) => {
      const child = fakeChild();
      child.pid = 1000 + children.length;
      spawns.push({ cmd, args, opts });
      children.push(child);
      return child;
    },
    killGroup: (pid, signal) => {
      if (signal === 0) throw Object.assign(new Error('gone'), { code: 'ESRCH' });
      return children.find((child) => child.pid === pid).kill(signal);
    },
    processSignals: procSignals,
    watchSleep: () => new Promise(() => {}),
    maxPolls: 50,
  };
  return { deps, logs, sleeps, spawns, children, procSignals, files, polls: () => i };
}

describe('parseGateArgs', () => {
  it('takes argv after --', () => {
    expect(parseGateArgs(['--', '/bin/sh', '-c', 'echo hi'])).toEqual({ cmd: '/bin/sh', args: ['-c', 'echo hi'] });
  });
  it('refuses a missing command (fail closed)', () => {
    expect(parseGateArgs([])).toBeNull();
    expect(parseGateArgs(['--'])).toBeNull();
    expect(parseGateArgs(['/bin/sh'])).toBeNull();
  });
});

describe('runGate', () => {
  it('owner=self execs the command with argv passthrough and inherited stdio', async () => {
    const h = harness({ owners: [{ host: HOST_A, version: 'file' }] });
    const run = runGate({ cmd: '/bin/sh', args: ['-c', 'x y'] }, h.deps);
    await new Promise((r) => setTimeout(r, 5));
    expect(h.spawns).toHaveLength(1);
    expect(h.spawns[0].cmd).toBe('/bin/sh');
    expect(h.spawns[0].args).toEqual(['-c', 'x y']);
    expect(h.spawns[0].opts.stdio).toBe('inherit');
    expect(h.spawns[0].opts.detached).toBe(true);
    h.children[0].emit('exit', 0, null);
    expect(await run).toBe(0);
  });

  it('owner=other stays in standby: never spawns across many polls, polls no faster than 60 s', async () => {
    const h = harness({ owners: [{ host: HOST_B, version: 'file' }] });
    h.deps.maxPolls = 20;
    const code = await runGate({ cmd: 'x', args: [] }, h.deps);
    expect(h.spawns).toHaveLength(0);
    expect(code).toBe(75);
    expect(h.sleeps.length).toBeGreaterThan(5);
    expect(h.sleeps.every((ms) => ms >= 60_000)).toBe(true);
    expect(POLL_MS).toBeGreaterThanOrEqual(60_000);
    expect(h.logs[0]).toBe(`host-gate: standby owner=other self=${HOST_A}`);
  });

  it('owner unset stays in standby', async () => {
    const h = harness({ owners: [{ host: '', version: 'unset' }] });
    h.deps.maxPolls = 5;
    await runGate({ cmd: 'x', args: [] }, h.deps);
    expect(h.spawns).toHaveLength(0);
    expect(h.logs[0]).toContain(`standby owner=unset self=${HOST_A}`);
  });

  it('read error, thrown read and garbage results stay in standby (fail closed)', async () => {
    const h = harness({ owners: [
      new Error('rate limited'), new Error('boom'), null, { host: 'bad host!', version: 'file' }, {},
    ] });
    h.deps.maxPolls = 5;
    await runGate({ cmd: 'x', args: [] }, h.deps);
    expect(h.spawns).toHaveLength(0);
    expect(h.logs[0]).toContain(`standby owner=unreadable self=${HOST_A}`);
  });

  it('fails closed when getThisHost returns an empty identity', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'host-gate-no-id-'));
    try {
      const self = getThisHost({ home: dir, create: false });
      expect(self).toBe('');
      const h = harness({ owners: [{ host: HOST_A, version: 'file' }], self });
      h.deps.maxPolls = 3;
      expect(await runGate({ cmd: 'x', args: [] }, h.deps)).toBe(75);
      expect(h.spawns).toHaveLength(0);
      expect(h.polls()).toBe(0);
      expect(h.logs).toEqual(Array(3).fill('host-gate: standby owner=unreadable self='));
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('fails closed when the source throws on every fresh read', async () => {
    const h = harness({ owners: [new Error('unavailable')] });
    h.deps.maxPolls = 3;
    expect(await runGate({ cmd: 'x', args: [] }, h.deps)).toBe(75);
    expect(h.spawns).toHaveLength(0);
    expect(h.polls()).toBe(3);
    expect(h.logs.every((line) => line.includes('owner=unreadable'))).toBe(true);
  });

  it('fails closed when the source times out', async () => {
    vi.useFakeTimers();
    try {
      const h = harness({ owners: [] });
      let reads = 0;
      h.deps.source.readOwner = () => { reads += 1; return new Promise(() => {}); };
      h.deps.maxPolls = 1;
      const run = runGate({ cmd: 'x', args: [] }, h.deps);
      await vi.advanceTimersByTimeAsync(15_000);
      expect(await run).toBe(75);
      expect(reads).toBe(1);
      expect(h.spawns).toHaveLength(0);
      expect(h.logs[0]).toContain('owner=unreadable');
    } finally { vi.useRealTimers(); }
  });

  it('flips to self then execs', async () => {
    const h = harness({ owners: [
      { host: HOST_B, version: 'file' }, { host: HOST_B, version: 'file' }, { host: HOST_A, version: 'file' },
    ] });
    const run = runGate({ cmd: 'd', args: ['--flag'] }, h.deps);
    await new Promise((r) => setTimeout(r, 5));
    expect(h.logs.filter((l) => l.includes('standby'))).toHaveLength(2);
    expect(h.spawns).toHaveLength(1);
    expect(h.spawns[0].args).toEqual(['--flag']);
    h.children[0].emit('exit', 0, null);
    await run;
  });

  it('forwards the exit code', async () => {
    const h = harness({ owners: [{ host: HOST_A, version: 'file' }] });
    const run = runGate({ cmd: 'd', args: [] }, h.deps);
    await new Promise((r) => setTimeout(r, 5));
    h.children[0].emit('exit', 7, null);
    expect(await run).toBe(7);
  });

  it('maps a child killed by signal to 128+n', async () => {
    const h = harness({ owners: [{ host: HOST_A, version: 'file' }] });
    const run = runGate({ cmd: 'd', args: [] }, h.deps);
    await new Promise((r) => setTimeout(r, 5));
    h.children[0].emit('exit', null, 'SIGTERM');
    expect(await run).toBe(143);
  });

  it('forwards SIGTERM/SIGINT/SIGHUP to the child and removes listeners afterwards', async () => {
    const h = harness({ owners: [{ host: HOST_A, version: 'file' }] });
    const run = runGate({ cmd: 'd', args: [] }, h.deps);
    await new Promise((r) => setTimeout(r, 5));
    h.procSignals.emit('SIGTERM');
    h.procSignals.emit('SIGINT');
    h.procSignals.emit('SIGHUP');
    expect(h.children[0].kills).toEqual(['SIGTERM', 'SIGINT', 'SIGHUP']);
    h.children[0].emit('exit', 0, null);
    await run;
    expect(h.procSignals.listenerCount('SIGTERM')).toBe(0);
    expect(h.procSignals.listenerCount('SIGINT')).toBe(0);
    expect(h.procSignals.listenerCount('SIGHUP')).toBe(0);
    expect(h.procSignals.listenerCount('exit')).toBe(0);
  });

  it('spawn failure exits 127 without looping', async () => {
    const h = harness({ owners: [{ host: HOST_A, version: 'file' }] });
    h.deps.spawn = () => {
      const c = fakeChild();
      setImmediate(() => c.emit('error', new Error('ENOENT')));
      return c;
    };
    expect(await runGate({ cmd: 'nope', args: [] }, h.deps)).toBe(127);
  });
});

describe('wrapper shutdown', () => {
  const tick = () => new Promise((resolve) => setImmediate(resolve));
  it.each([HOST_A, HOST_B])('does not spawn or sleep after shutdown during an owner read (%s)', async (owner) => {
    const h = harness({ owners: [] });
    h.deps.source.readOwner = async () => {
      h.procSignals.emit('SIGTERM');
      return { host: owner, version: 'file' };
    };
    expect(await runGate({ cmd: 'd', args: [] }, h.deps)).toBe(143);
    expect(h.spawns).toHaveLength(0);
    expect(h.sleeps).toHaveLength(0);
    expect(h.procSignals.eventNames()).toEqual([]);
  });

  it('interrupts standby sleep on shutdown and removes signal listeners', async () => {
    const h = harness({ owners: [{ host: '', version: 'unset' }] });
    h.deps.sleep = (ms, { signal }) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    const run = runGate({ cmd: 'd', args: [] }, h.deps);
    await tick();
    h.procSignals.emit('SIGINT');
    expect(await run).toBe(130);
    expect(h.spawns).toHaveLength(0);
    expect(h.polls()).toBe(1);
    expect(h.procSignals.eventNames()).toEqual([]);
  });

  async function running() {
    const h = harness({ owners: [{ host: HOST_A, version: 'file' }] });
    const waits = [];
    h.deps.killGraceMs = 123;
    h.deps.sleep = (ms, { signal }) => new Promise((resolve, reject) => {
      waits.push({ ms, signal, resolve });
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    let settled = false;
    const run = runGate({ cmd: 'd', args: [] }, h.deps).then((code) => {
      settled = true;
      return code;
    });
    await tick();
    return { h, waits, run, settled: () => settled };
  }

  it('SIGKILLs a child ignoring SIGTERM after one grace wait and awaits its exit', async () => {
    const { h, waits, run, settled } = await running();
    h.procSignals.emit('SIGTERM');
    expect(h.children[0].kills).toEqual(['SIGTERM']);
    expect(waits).toHaveLength(1);
    expect(waits[0].ms).toBe(123);
    h.procSignals.emit('SIGTERM');
    h.procSignals.emit('SIGHUP');
    expect(waits).toHaveLength(1);
    expect(settled()).toBe(false);
    waits[0].resolve();
    await tick();
    expect(h.children[0].kills).toEqual(['SIGTERM', 'SIGTERM', 'SIGHUP', 'SIGKILL']);
    expect(settled()).toBe(false);
    h.children[0].emit('exit', null, 'SIGKILL');
    expect(await run).toBe(137);
  });

  it('kills remaining group members and cancels the grace timer when the leader exits during grace', async () => {
    const { h, waits, run } = await running();
    h.procSignals.emit('SIGINT');
    expect(waits[0].signal.aborted).toBe(false);
    h.children[0].emit('exit', null, 'SIGINT');
    expect(await run).toBe(130);
    expect(waits[0].signal.aborted).toBe(true);
    expect(h.children[0].kills).toEqual(['SIGINT', 'SIGKILL']);
    h.procSignals.emit('exit', 130);
    expect(h.children[0].kills).toEqual(['SIGINT', 'SIGKILL']);
  });

  it('synchronously SIGKILLs a live child on wrapper exit and still awaits child exit', async () => {
    const { h, waits, run, settled } = await running();
    h.procSignals.emit('exit', 1);
    expect(h.children[0].kills).toEqual(['SIGKILL']);
    expect(waits).toHaveLength(0);
    expect(settled()).toBe(false);
    h.children[0].emit('exit', null, 'SIGKILL');
    expect(await run).toBe(137);
    expect(h.procSignals.listenerCount('exit')).toBe(0);
  });

  it('does not resolve on an error from a live child before its exit', async () => {
    const { h, waits, run, settled } = await running();
    h.children[0].pid = 1234;
    h.procSignals.emit('SIGTERM');
    h.children[0].emit('error', new Error('signal failed'));
    await tick();
    expect(settled()).toBe(false);
    expect(waits[0].signal.aborted).toBe(false);
    waits[0].resolve();
    await tick();
    expect(h.children[0].kills).toEqual(['SIGTERM', 'SIGKILL']);
    h.children[0].emit('exit', null, 'SIGKILL');
    expect(await run).toBe(137);
  });

  it('accepts an already absent process group on leader exit', async () => {
    const h = harness({ owners: [{ host: HOST_A, version: 'file' }] });
    h.deps.killGroup = () => { throw Object.assign(new Error('gone'), { code: 'ESRCH' }); };
    const run = runGate({ cmd: 'd', args: [] }, h.deps);
    await tick();
    h.children[0].emit('exit', 0, null);
    expect(await run).toBe(0);
    expect(h.procSignals.eventNames()).toEqual([]);
  });

  it.each([0, 2])('waits for a zombie group to be reaped after EPERM with %i denied probes', async (deniedProbes) => {
    const h = harness({ owners: [{ host: HOST_A, version: 'file' }] });
    let probes = 0;
    h.deps.killGroup = (_pid, signal) => {
      if (signal === 0 && probes++ >= deniedProbes) {
        throw Object.assign(new Error('reaped'), { code: 'ESRCH' });
      }
      throw Object.assign(new Error('zombie group'), { code: 'EPERM' });
    };
    const run = runGate({ cmd: 'd', args: [] }, h.deps);
    await tick();
    expect(() => h.children[0].emit('exit', 0, null)).not.toThrow();
    expect(await run).toBe(0);
    expect(probes).toBe(deniedProbes + 1);
    expect(h.sleeps.filter((ms) => ms === 100)).toHaveLength(deniedProbes);
    expect(h.files.has(h.deps.markerPath)).toBe(false);
    expect(h.procSignals.eventNames()).toEqual([]);
    expect(h.spawns).toHaveLength(1);
  });

  it.each(['child-exit', 'SIGTERM', 'exit'])('handles denied process-group cleanup without throwing from %s', async (event) => {
    const h = harness({ owners: [{ host: HOST_A, version: 'file' }] });
    h.deps.killGroup = () => {
      throw Object.assign(new Error('not permitted'), { code: 'EPERM' });
    };
    const run = runGate({ cmd: 'd', args: [] }, h.deps);
    await tick();
    expect(() => {
      if (event !== 'child-exit') h.procSignals.emit(event);
      h.children[0].emit('exit', 0, null);
    }).not.toThrow();
    expect(await run).toBe(1);
    expect(h.files.has(h.deps.markerPath)).toBe(true);
    expect(h.logs.join('\n')).toContain('signal SIGKILL failed (EPERM); waiting for group death confirmation');
    expect(h.logs.join('\n')).toContain('death probe failed (EPERM)');
    expect(h.procSignals.eventNames()).toEqual([]);
    expect(h.spawns).toHaveLength(1);
  });
});

describe('completed command is never re-run after a failed ownership read', () => {
  it.each([0, 3])('reports recorded exit code %i when the command ends while the post-run read fails', async (exitCode) => {
    const h = harness({ owners: [{ host: HOST_A, version: 'v' }] });
    const ticks = [];
    h.deps.watchSleep = () => new Promise((r) => ticks.push(r));
    let reads = 0;
    h.deps.source = { readOwner: async () => {
      reads += 1;
      if (reads === 1) return { host: HOST_A, version: 'v' };
      // The command completes while this ownership read is in flight, then the read fails.
      h.children[0].emit('exit', exitCode, null);
      throw new Error('offline');
    } };
    const run = runGate({ cmd: 'd', args: [] }, h.deps);
    await new Promise(setImmediate);
    expect(h.spawns).toHaveLength(1);
    ticks[0]();
    expect(await run).toBe(exitCode);
    expect(h.spawns).toHaveLength(1);
  });
});

describe('cleanup state is keyed by daemon identity', () => {
  it('distinct pass roles both read ownership while their standby locks coexist', async () => {
    const first = harness({ owners: [{ host: HOST_B, version: 'file' }] });
    const second = harness({ owners: [{ host: HOST_B, version: 'file' }] });
    delete first.deps.markerPath;
    delete second.deps.markerPath;
    second.deps.markerFs = first.deps.markerFs;
    first.deps.maxPolls = second.deps.maxPolls = 1;
    let release;
    first.deps.sleep = () => new Promise((resolve) => { release = resolve; });
    const run = runGate(parseGateArgs(['--', 'node', 'pass-daemon.mjs', '--pass=a']), first.deps);
    await new Promise(setImmediate);
    let code;
    try {
      code = await runGate(parseGateArgs(['--', 'node', 'pass-daemon.mjs', '--pass=b']), second.deps);
    } finally { release(); await run; }
    expect(code).toBe(75);
    expect([first.polls(), second.polls()]).toEqual([1, 1]);
    expect(second.logs.join('\n')).not.toContain('cleanup lock');
  });

  it.each([
    ['--import', '/checkout/setup.mjs'], ['-r', '/checkout/setup.cjs'],
    ['--require=/checkout/setup.cjs'], ['--loader', '/checkout/setup.mjs'],
    ['--experimental-loader', '/checkout/setup.mjs'],
  ])('preload %j preserves an unconfirmed-live marker across restart', async (...options) => {
    const owners = [{ host: HOST_A, version: 'file' }];
    const first = harness({ owners });
    delete first.deps.markerPath;
    first.deps.killGroup = () => true;
    const run = runGate({ cmd: 'node', args: ['/checkout/scripts/d.mjs'] }, first.deps);
    await new Promise(setImmediate);
    first.children[0].emit('exit', 0, null);
    expect(await run).toBe(1);
    const saved = [...first.files.entries()];
    const second = harness({ owners });
    delete second.deps.markerPath;
    second.deps.markerFs = first.deps.markerFs;
    second.deps.killGroup = vi.fn(() => true);
    const spawn = second.deps.spawn;
    second.deps.spawn = (...args) => {
      const child = spawn(...args);
      setImmediate(() => child.emit('exit', 0, null));
      return child;
    };
    expect(await runGate({ cmd: 'node', args: [...options, '/checkout/scripts/d.mjs'] }, second.deps)).toBe(1);
    expect(second.spawns).toHaveLength(0);
    expect(second.polls()).toBe(0);
    expect(second.deps.killGroup).toHaveBeenCalledWith(1000, 0);
    expect([...first.files.entries()]).toEqual(saved);
  });

  it('a preload without old evidence starts with the script identity d.mjs', async () => {
    const parsed = parseGateArgs(['--', 'node', '--import', 'setup.mjs', 'd.mjs']);
    const h = harness({ owners: [{ host: HOST_A, version: 'file' }] });
    delete h.deps.markerPath;
    const run = runGate(parsed, h.deps);
    await new Promise(setImmediate);
    h.children[0].emit('exit', 0, null);
    expect(await run).toBe(0);
    expect(h.spawns[0].args).toEqual(parsed.args);
    expect(daemonIdentity(parsed)).toBe('d.mjs');
  });

  it.each([
    [], ['--import'], ['--import', 'setup.mjs'], ['--require', '--no-warnings', 'd.mjs'],
    ['--unknown-option', 'setup.mjs', 'd.mjs'], ['--eval', 'setup.mjs', 'd.mjs'],
    ['--print=setup.mjs', 'd.mjs'], ['--'], ['-'],
  ])('unparseable Node argv %j refuses with exit 1 before ownership or spawn', async (...args) => {
    const h = harness({ owners: [{ host: HOST_A, version: 'file' }] });
    delete h.deps.markerPath;
    const spawn = h.deps.spawn;
    h.deps.spawn = (...values) => {
      const child = spawn(...values);
      setImmediate(() => child.emit('exit', 0, null));
      return child;
    };
    expect(await runGate({ cmd: 'node', args }, h.deps)).toBe(1);
    expect(h.polls()).toBe(0);
    expect(h.spawns).toHaveLength(0);
    expect(h.files.size).toBe(0);
  });

  it('parses Node operands and role arguments without treating later script arguments as Node options', () => {
    expect(daemonIdentity({ cmd: '/usr/bin/node', args: [
      '--no-warnings', '--experimental-default-type', 'module', '--import=setup.mjs',
      '--require', 'setup.cjs', '--stack-trace-limit', '50', '--', 'pass-daemon.mjs', '--pass=a',
    ] })).toBe('pass-daemon.mjs#a');
    expect(daemonIdentity({ cmd: 'node', args: ['d.mjs', '--daemon=worker'] })).toBe('d.mjs#worker');
    expect(daemonIdentity({ cmd: 'node', args: ['d.mjs', '--import', 'app.mjs'] })).toBe('d.mjs');
    expect(daemonIdentity({ cmd: 'node', args: ['worker', 'data.mjs'] })).toBe('worker');
    expect(daemonIdentity({ cmd: 'node', args: ['d.mjs', '--pass=a#b'] }))
      .not.toBe(daemonIdentity({ cmd: 'node', args: ['d.mjs', '--pass=a', '--daemon=b'] }));
    expect(daemonIdentity({ cmd: 'node', args: ['d.mjs', '--pass=a'], daemon: 'explicit' })).toBe('explicit');
  });

  it('derives one identity from the daemon script, not its checkout path or flags', () => {
    expect(daemonIdentity({ cmd: 'node', args: ['/a/checkout/scripts/d.mjs', '--x'] }))
      .toBe(daemonIdentity({ cmd: 'node', args: ['/b/other/scripts/d.mjs', '--y', '1'] }));
    expect(daemonIdentity({ cmd: 'node', args: ['d.mjs'] })).not.toBe(daemonIdentity({ cmd: 'node', args: ['e.mjs'] }));
    expect(daemonIdentity({ cmd: 'node', args: ['d.mjs'], daemon: 'role-x' })).toBe('role-x');
    expect(parseGateArgs(['--daemon=role-x', '--', 'node', 'd.mjs']).daemon).toBe('role-x');
  });

  it('same daemon from a different checkout or flag is blocked by the previous group before any new spawn', async () => {
    const owners = [{ host: HOST_A, version: 'file' }];
    const first = harness({ owners });
    const second = harness({ owners });
    delete first.deps.markerPath;
    delete second.deps.markerPath;
    second.deps.markerFs = first.deps.markerFs;
    const run = runGate({ cmd: 'node', args: ['/a/checkout/scripts/d.mjs', '--x'] }, first.deps);
    await new Promise(setImmediate);
    expect(first.spawns).toHaveLength(1);
    const blocked = await runGate({ cmd: 'node', args: ['/b/other/scripts/d.mjs', '--y'] }, second.deps);
    expect(blocked).toBe(1);
    expect(second.spawns).toHaveLength(0);
    expect(second.logs.join('\n')).toContain('refusing to spawn');
    first.children[0].emit('exit', 0, null);
    expect(await run).toBe(0);
  });
});

describe('persistent cleanup marker', () => {
  it('permits exactly one spawn when wrappers overlap between stale-group probe and marker unlink', async () => {
    const owners = [{ host: HOST_A, version: 'file' }];
    const first = harness({ owners });
    const second = harness({ owners });
    second.deps.markerFs = first.deps.markerFs;
    first.files.set(first.deps.markerPath, '{"pgid":999,"time":1}');
    const parsed = { cmd: 'd', args: [] };
    let competing;
    const killGroup = first.deps.killGroup;
    first.deps.killGroup = (pid, signal) => {
      if (pid === 999 && signal === 0) {
        // Both wrappers would consume the same stale evidence without the lock.
        competing = runGate(parsed, second.deps);
        throw Object.assign(new Error('gone'), { code: 'ESRCH' });
      }
      return killGroup(pid, signal);
    };
    const run = runGate(parsed, first.deps);
    await new Promise(setImmediate);
    expect(await competing).toBe(1);
    expect(second.logs[0]).toContain('cleanup lock');
    expect(second.logs[0]).toContain('refusing to spawn, operator cleanup required');
    expect(first.spawns.length + second.spawns.length).toBe(1);
    expect(JSON.parse(first.files.get(first.deps.markerPath)).pgid).toBe(first.children[0].pid);
    first.children[0].emit('exit', 0, null);
    expect(await run).toBe(0);
    // Normal completion releases the lock for a subsequent wrapper.
    const next = runGate(parsed, second.deps);
    await new Promise(setImmediate);
    expect(second.spawns).toHaveLength(1);
    second.children[0].emit('exit', 0, null);
    expect(await next).toBe(0);
  });

  it.each(['EEXIST', 'EACCES'])('refuses spawning and preserves evidence when cleanup lock acquisition fails with %s', async (code) => {
    const h = harness({ owners: [{ host: HOST_A, version: 'file' }] });
    const saved = '{"pgid":999,"time":1}';
    h.files.set(h.deps.markerPath, saved);
    const mkdir = h.deps.markerFs.mkdirSync;
    h.deps.markerFs.mkdirSync = (path, options) => {
      if (!options?.recursive) throw Object.assign(new Error('lock unavailable'), { code });
      mkdir(path, options);
    };
    const unlink = vi.spyOn(h.deps.markerFs, 'unlinkSync');
    const unlock = vi.spyOn(h.deps.markerFs, 'rmdirSync');
    expect(await runGate({ cmd: 'd', args: [] }, h.deps)).toBe(1);
    expect(h.spawns).toHaveLength(0);
    expect(h.files.get(h.deps.markerPath)).toBe(saved);
    expect(unlink).not.toHaveBeenCalled();
    expect(unlock).not.toHaveBeenCalled();
    expect(h.logs[0]).toContain(`cleanup lock ${h.deps.markerPath}.lock`);
    expect(h.logs[0]).toContain('refusing to spawn, operator cleanup required');
  });

  it.each(['alive', 'EPERM'])('blocks a fresh wrapper after unconfirmed %s death, then clears only on ESRCH', async (state) => {
    const dir = mkdtempSync(join(tmpdir(), 'host-gate-marker-'));
    const markerPath = join(dir, 'cleanup.json');
    const parsed = { cmd: 'd', args: [] };
    const fresh = () => {
      const h = harness({ owners: [{ host: HOST_A, version: 'file' }] });
      Object.assign(h.deps, { markerPath, markerFs: nodeFs });
      return h;
    };
    const probe = (pid, signal) => {
      expect(pid).toBe(1000);
      expect(signal).toBe(0);
      if (state === 'EPERM') throw Object.assign(new Error('denied'), { code: 'EPERM' });
      return true;
    };
    try {
      const first = fresh();
      const killGroup = first.deps.killGroup;
      first.deps.killGroup = (pid, signal) => signal === 0 ? probe(pid, signal) : killGroup(pid, signal);
      const run = runGate(parsed, first.deps);
      await new Promise(setImmediate);
      first.children[0].emit('exit', 0, null);
      expect(await run).toBe(1);
      const saved = readFileSync(markerPath, 'utf8');
      expect(JSON.parse(saved)).toEqual({ pgid: 1000, time: expect.any(Number) });

      const second = fresh();
      second.deps.killGroup = vi.fn(probe);
      expect(await runGate(parsed, second.deps)).toBe(1);
      expect(second.deps.killGroup).toHaveBeenCalledTimes(1);
      expect(second.deps.killGroup).toHaveBeenCalledWith(1000, 0);
      expect(second.spawns).toHaveLength(0);
      expect(second.polls()).toBe(0);
      expect(second.logs[0]).toContain('refusing to spawn, operator cleanup required');
      expect(readFileSync(markerPath, 'utf8')).toBe(saved);

      const third = fresh(); // Default harness probe reports ESRCH.
      const recovered = runGate(parsed, third.deps);
      await new Promise(setImmediate);
      expect(third.spawns).toHaveLength(1);
      third.children[0].emit('exit', 0, null);
      expect(await recovered).toBe(0);
      expect(existsSync(markerPath)).toBe(false);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it.each(['{', '{}', '{"pgid":null,"time":1}', '{"pgid":-1,"time":1}', '{"pgid":1000}', '{"pgid":1000,"time":"yesterday"}'])(
    'refuses malformed or incomplete persisted evidence: %s', async (raw) => {
      const h = harness({ owners: [{ host: HOST_A, version: 'file' }] });
      h.files.set(h.deps.markerPath, raw);
      expect(await runGate({ cmd: 'd', args: [] }, h.deps)).toBe(1);
      expect(h.spawns).toHaveLength(0);
      expect(h.files.get(h.deps.markerPath)).toBe(raw);
      expect(h.logs[0]).toContain('operator cleanup required');
    },
  );

  it.each(['readFileSync', 'writeFileSync', 'unlinkSync'])('refuses spawning when marker %s fails', async (operation) => {
    const h = harness({ owners: [{ host: HOST_A, version: 'file' }] });
    if (operation === 'unlinkSync') h.files.set(h.deps.markerPath, '{"pgid":1000,"time":1}');
    h.deps.markerFs[operation] = () => { throw Object.assign(new Error('denied'), { code: 'EACCES' }); };
    expect(await runGate({ cmd: 'd', args: [] }, h.deps)).toBe(1);
    expect(h.spawns).toHaveLength(0);
    expect(h.logs.at(-1)).toContain('refusing to spawn, operator cleanup required');
  });

  it('retains blocking incomplete evidence if recording the spawned pgid fails and death is unconfirmed', async () => {
    const h = harness({ owners: [{ host: HOST_A, version: 'file' }] });
    const write = h.deps.markerFs.writeFileSync;
    h.deps.markerFs.writeFileSync = (path, value, options) => {
      if (!options) throw new Error('write failed');
      write(path, value, options);
    };
    h.deps.killGroup = () => true;
    expect(await runGate({ cmd: 'd', args: [] }, h.deps)).toBe(1);
    expect(JSON.parse(h.files.get(h.deps.markerPath)).pgid).toBeNull();
    expect(await runGate({ cmd: 'd', args: [] }, h.deps)).toBe(1);
    expect(h.spawns).toHaveLength(1);
  });
});

describe('runGate while the daemon runs', () => {
  const tick = () => new Promise((r) => setTimeout(r, 5));
  function watched(owners) {
    const h = harness({ owners });
    const ticks = [];
    h.deps.watchSleep = () => new Promise((r) => ticks.push(r));
    h.deps.killGraceMs = 10;
    return { h, ticks };
  }
  it.each(['leader-exit', 'revoke', 'shutdown'])('%s waits for ESRCH after SIGKILL before releasing the gate', async (reason) => {
    const { h, ticks } = watched([
      { host: HOST_A, version: 'file' }, { host: HOST_B, version: 'file' },
    ]);
    h.deps.maxPolls = 2;
    let alive = true;
    const probes = [];
    const waits = [];
    const killGroup = h.deps.killGroup;
    h.deps.killGroup = (pid, signal) => {
      if (signal === 0) {
        probes.push(pid);
        if (alive) return true;
      }
      return killGroup(pid, signal);
    };
    h.deps.sleep = (ms) => {
      h.sleeps.push(ms);
      if (ms === 100) return new Promise((resolve) => waits.push(resolve));
      return Promise.resolve();
    };
    let settled = false;
    const run = runGate({ cmd: 'd', args: [] }, h.deps).then((code) => { settled = true; return code; });
    await tick();
    if (reason === 'revoke') { ticks[0](); await tick(); }
    if (reason === 'shutdown') h.procSignals.emit('SIGTERM');
    h.children[0].emit('exit', 0, null);
    await tick();
    expect(h.children[0].kills).toContain('SIGKILL');
    expect(probes).toEqual([h.children[0].pid]);
    expect(settled).toBe(false);
    expect(h.spawns).toHaveLength(1);
    expect(h.polls()).toBe(reason === 'revoke' ? 2 : 1);
    waits[0]();
    await tick();
    expect(probes).toHaveLength(2);
    expect(settled).toBe(false);
    alive = false;
    waits[1]();
    expect(await run).toBe(reason === 'revoke' ? 75 : 0);
    expect(probes).toHaveLength(3);
    expect(h.procSignals.eventNames()).toEqual([]);
  });

  it.each(['alive', 'unreadable'])('exits nonzero without a second spawn when group death is %s after revocation', async (state) => {
    const { h, ticks } = watched([
      { host: HOST_A, version: 'file' }, { host: HOST_B, version: 'file' },
      { host: HOST_A, version: 'file' },
    ]);
    let probes = 0;
    const killGroup = h.deps.killGroup;
    h.deps.killGroup = (pid, signal) => {
      if (signal !== 0) return killGroup(pid, signal);
      probes += 1;
      if (state === 'unreadable') throw Object.assign(new Error('denied'), { code: 'EPERM' });
      return true;
    };
    const run = runGate({ cmd: 'd', args: [] }, h.deps);
    await tick();
    ticks[0]();
    await tick();
    h.children[0].emit('exit', 0, null);
    expect(await run).toBe(1);
    expect(probes).toBe(301);
    expect(h.sleeps.filter((ms) => ms === 100)).toHaveLength(300);
    expect(h.spawns).toHaveLength(1);
    expect(h.polls()).toBe(2);
    expect(h.logs.at(-1)).toContain(state === 'alive' ? 'still alive after 30000 ms' : 'death probe failed (EPERM)');
    expect(h.logs.at(-1)).toContain('exiting 1, operator cleanup required');
    expect(h.procSignals.eventNames()).toEqual([]);
  });

  it.each([['SIGTERM', 143], ['SIGINT', 130], ['SIGHUP', 129]])(
    '%s during revocation returns the child exit code without a second spawn or standby sleep',
    async (signal, code) => {
      const { h, ticks } = watched([
        { host: HOST_A, version: 'file' },
        { host: HOST_B, version: 'file' },
        { host: HOST_A, version: 'file' },
      ]);
      h.deps.sleep = (ms) => {
        h.sleeps.push(ms);
        return new Promise(() => {});
      };
      const spawn = h.deps.spawn;
      h.deps.spawn = (...args) => {
        const child = spawn(...args);
        // Let a faulty respawn finish so the regression fails without timing out.
        if (h.spawns.length > 1) setImmediate(() => child.emit('exit', 0, null));
        return child;
      };
      const run = runGate({ cmd: 'd', args: [] }, h.deps);
      await tick();
      ticks[0]();
      await tick();
      expect(h.children[0].kills).toEqual(['SIGTERM']);
      h.procSignals.emit(signal);
      expect(h.children[0].kills).toEqual(['SIGTERM', signal]);
      h.children[0].emit('exit', null, signal);
      expect(await run).toBe(code);
      expect(h.spawns).toHaveLength(1);
      expect(h.polls()).toBe(2);
      expect(h.sleeps).toEqual([h.deps.killGraceMs, h.deps.killGraceMs]);
      expect(h.procSignals.eventNames()).toEqual([]);
    },
  );

  it.each([
    ['other', { host: HOST_B, version: 'file' }],
    ['unset', { host: '', version: 'unset' }],
    ['unreadable', new Error('rate limited')],
    ['unreadable', null],
    ['unreadable', {}],
    ['unreadable', { host: 'bad host!', version: 'file' }],
  ])('revokes on the first non-active poll and returns to standby: owner=%s (%j)', async (description, owner) => {
    const { h, ticks } = watched([{ host: HOST_A, version: 'file' }, owner]);
    h.deps.maxPolls = 2;
    const run = runGate({ cmd: 'd', args: [] }, h.deps);
    await tick();
    expect(h.spawns).toHaveLength(1);
    ticks[0]();
    await tick();
    expect(h.children[0].kills).toContain('SIGTERM');
    h.children[0].emit('exit', null, 'SIGTERM');
    expect(await run).toBe(75);
    expect(h.logs).toContain(`host-gate: owner=${description} self=${HOST_A}; stopping daemon, back to standby`);
    expect(h.logs.at(-1)).toBe(`host-gate: standby owner=${description} self=${HOST_A}`);
    expect(h.polls()).toBe(3);
    expect(h.spawns).toHaveLength(1);
  });
  it('keeps running on fresh active reads, then revokes on the first unreadable read', async () => {
    const { h, ticks } = watched([
      { host: HOST_A, version: 'file' }, { host: HOST_A, version: 'file' }, new Error('unavailable'),
    ]);
    h.deps.maxPolls = 1;
    const run = runGate({ cmd: 'd', args: [] }, h.deps);
    await tick();
    ticks[0](); await tick();
    expect(h.children[0].kills).toEqual([]);
    ticks[1](); await tick();
    expect(h.polls()).toBe(3);
    expect(h.children[0].kills).toContain('SIGTERM');
    h.children[0].emit('exit', null, 'SIGTERM');
    expect(await run).toBe(75);
  });

  it('SIGKILLs a daemon that ignores SIGTERM after an unreadable read', async () => {
    const { h, ticks } = watched([{ host: HOST_A, version: 'file' }, new Error('unavailable')]);
    h.deps.maxPolls = 2;
    const run = runGate({ cmd: 'd', args: [] }, h.deps);
    await tick();
    ticks[0]();
    await new Promise((r) => setTimeout(r, 40));
    expect(h.children[0].kills).toEqual(['SIGTERM', 'SIGKILL']);
    h.children[0].emit('exit', null, 'SIGKILL');
    await run;
  });
});

describe('A3 ownership is read remotely on every poll; no cache is trusted or written', () => {
  const tick = () => new Promise((r) => setTimeout(r, 5));
  const STALE_ACTIVE = { host: HOST_A, version: 'stale-cache', readAt: 0 };

  /** A harness whose source also offers a stale ACTIVE cache; every property the gate touches on it is recorded. */
  function withCache(owners) {
    const h = harness({ owners });
    const cache = {
      entry: STALE_ACTIVE, reads: 0, writes: 0,
      read() { this.reads += 1; return this.entry; },
      write(value) { this.writes += 1; this.entry = value; },
    };
    const touched = new Set();
    const inner = h.deps.source;
    inner.cache = cache;
    inner.readCache = () => cache.read();
    inner.writeCache = (value) => cache.write(value);
    h.deps.source = new Proxy(inner, {
      get(target, prop, receiver) { touched.add(String(prop)); return Reflect.get(target, prop, receiver); },
      set(target, prop, value, receiver) { touched.add(`set:${String(prop)}`); return Reflect.set(target, prop, value, receiver); },
      defineProperty(target, prop, descriptor) { touched.add(`define:${String(prop)}`); return Reflect.defineProperty(target, prop, descriptor); },
    });
    h.deps.killGraceMs = 10;
    return { h, cache, touched };
  }
  const expectNoCacheUse = ({ cache, touched }) => {
    expect(cache.reads).toBe(0);
    expect(cache.writes).toBe(0);
    expect(cache.entry).toBe(STALE_ACTIVE);
    expect([...touched]).toEqual(['readOwner']);
  };

  it.each([
    ['other', { host: HOST_B, version: 'file' }, 'other'],
    ['unset', { host: '', version: 'unset' }, 'unset'],
    ['thrown read', new Error('rate limited'), 'unreadable'],
    ['malformed read', { host: 'bad host!', version: 'file' }, 'unreadable'],
  ])('A3 a stale active cache is ignored and never written: remote %s keeps standby', async (_label, remote, owner) => {
    const rig = withCache([remote]);
    rig.h.deps.maxPolls = 4;
    expect(await runGate({ cmd: 'd', args: [] }, rig.h.deps)).toBe(75);
    expect(rig.h.spawns).toHaveLength(0);
    expect(rig.h.polls()).toBe(4);
    expect(rig.h.logs).toEqual(Array(4).fill(`host-gate: standby owner=${owner} self=${HOST_A}`));
    expectNoCacheUse(rig);
  });

  it('A3 makes a remote read on each standby poll, even while a cache says active', async () => {
    const rig = withCache([{ host: HOST_B, version: 'file' }]);
    rig.h.deps.maxPolls = 7;
    await runGate({ cmd: 'd', args: [] }, rig.h.deps);
    expect(rig.h.polls()).toBe(7);
    expectNoCacheUse(rig);
  });

  it('A3 makes a remote read on each poll while the daemon runs and revokes on a remote standby, ignoring a stale active cache', async () => {
    const rig = withCache([
      { host: HOST_A, version: 'file' }, { host: HOST_A, version: 'file' },
      { host: HOST_A, version: 'file' }, { host: HOST_B, version: 'file' },
    ]);
    const ticks = [];
    rig.h.deps.watchSleep = () => new Promise((r) => ticks.push(r));
    rig.h.deps.maxPolls = 1;
    const run = runGate({ cmd: 'd', args: [] }, rig.h.deps);
    await tick();
    expect(rig.h.polls()).toBe(1);
    for (let n = 1; n <= 2; n += 1) {
      ticks[n - 1]();
      await tick();
      expect(rig.h.polls()).toBe(1 + n);
      expect(rig.h.children[0].kills).toEqual([]);
    }
    ticks[2]();
    await tick();
    expect(rig.h.polls()).toBe(4);
    expect(rig.h.children[0].kills).toContain('SIGTERM');
    rig.h.children[0].emit('exit', null, 'SIGTERM');
    expect(await run).toBe(75);
    expect(rig.h.spawns).toHaveLength(1);
    expectNoCacheUse(rig);
  });

  it('A3 a remote read error while the daemon runs revokes it despite a stale active cache', async () => {
    const rig = withCache([{ host: HOST_A, version: 'file' }, new Error('unavailable')]);
    const ticks = [];
    rig.h.deps.watchSleep = () => new Promise((r) => ticks.push(r));
    rig.h.deps.maxPolls = 1;
    const run = runGate({ cmd: 'd', args: [] }, rig.h.deps);
    await tick();
    ticks[0]();
    await tick();
    expect(rig.h.children[0].kills).toContain('SIGTERM');
    rig.h.children[0].emit('exit', null, 'SIGTERM');
    expect(await run).toBe(75);
    expect(rig.h.logs).toContain(`host-gate: owner=unreadable self=${HOST_A}; stopping daemon, back to standby`);
    expectNoCacheUse(rig);
  });

  it('A3 the cache spies are live: a source that does consult the cache is observed', async () => {
    const rig = withCache([]);
    rig.h.deps.source.readOwner = async () => rig.cache.read();
    rig.h.deps.maxPolls = 1;
    expect(await runGate({ cmd: 'd', args: [] }, rig.h.deps)).toBe(75);
    expect(rig.cache.reads).toBe(1);
    expect(rig.h.spawns).toHaveLength(0); // the raw cache entry is not a valid owner result either
  });

  it("source mirror: the guard's default resolver source contains no cache and reads no cache env var or flag", async () => {
    // Source text is a module input; all scanner IO is confined to an injected temp root.
    const root = mkdtempSync(join(tmpdir(), 'host-gate-mirror-'));
    const guardPath = 'scripts/lib/daemon-host-guard.mjs';
    const gatePath = 'scripts/operations/daemon-host-gate.mjs';
    const inputs = { [guardPath]: guardSource, [gatePath]: gateSource };
    const statements = (source) => ts.createSourceFile('fixture.mjs', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS).statements;
    const functionSlices = (source) => statements(source).filter(ts.isFunctionDeclaration)
      .map((f) => [f.name.text, f.getText()]);
    try {
      for (const path of Object.keys(inputs)) {
        const file = join(root, path);
        nodeFs.mkdirSync(join(file, '..'), { recursive: true });
        nodeFs.writeFileSync(file, inputs[path]);
      }
      const files = nodeFs.readdirSync(root, { recursive: true }).filter((path) => path.endsWith('.mjs')).sort();
      expect(files).toEqual(Object.keys(inputs).sort());
      for (const path of scopedScanFiles(files)) {
        const file = join(root, path);
        const source = readFileSync(file, 'utf8');
        if (path === guardPath) {
          const resolver = functionSlices(source).find(([name]) => name === 'resolveHostRole')[1];
          expect(resolver).toMatch(/source = createGitHubOwnershipSource\(\)/);
          expect(source).not.toMatch(/process\.env(?:\.[\w$]*cache[\w$]*|\[['"][^'"]*cache[^'"]*['"]\])/i);
          expect(source).not.toMatch(/['"]--[^'"\s]*cache[^'"\s]*['"]/i);
        } else {
          for (const [name, text] of functionSlices(source)) {
            if (!['plannedMode', 'ownershipSchedule', 'main'].includes(name)) expect(text).not.toMatch(/cache/i);
          }
          const mentions = statements(source).filter((statement) => !ts.isFunctionDeclaration(statement) && /cache/i.test(statement.getText()));
          expect(mentions.map((statement) => statement.getText())).toEqual([
            "import { createOwnerCache, OWNER_CACHE_TTL_MS } from '../lib/daemon-host-owner-cache.mjs';",
            'export const WATCH_POLL_MS = OWNER_CACHE_TTL_MS;',
          ]);
        }
      }
      const calls = [];
      const source = createGitHubOwnershipSource({ wallNow: () => 1_800_000_000_000,
        ghApi: async (path, options) => {
          calls.push({ path, ...options });
          return { ok: true, status: 200, body: path.includes('/git/ref/')
            ? { object: { type: 'commit', sha: 'a'.repeat(40) } }
            : { type: 'file', encoding: 'base64', content: Buffer.from(HOST_A).toString('base64') } };
        } });
      expect(await source.plan()).toBe('live');
      for (const mode of ['live', 'cache']) {
        expect(await source.readOwner({ clock: () => 0, deadline: 15_000, mode }))
          .toEqual({ host: HOST_A, version: 'a'.repeat(40) });
      }
      expect(calls).toHaveLength(4);
      expect(calls.map((c) => c.path.includes('/git/ref/'))).toEqual([true, false, true, false]);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it('A3 the ownership poll has no cache or file IO; persistent state is only for cleanup', () => {
    const cli = gateSource;
    const poll = cli.slice(cli.indexOf('async function pollRole'), cli.indexOf('function ownershipSchedule'));
    expect(poll).not.toMatch(/cache/i);
    expect(poll).not.toMatch(/writeFile|appendFile|createWriteStream|renameSync|mkdirSync|readFileSync|openSync|copyFile/i);
    expect(poll).toContain('await resolveHostRole({ thisHost, source, fresh, mode, clock })');
  });
});

describe('isEntrypoint', () => {
  it('matches through a symlinked argv path', () => {
    expect(isEntrypoint('file:///private/tmp/a/g.mjs', '/tmp/a/g.mjs', () => '/private/tmp/a/g.mjs')).toBe(true);
  });
  it('matches a symlinked module URL (--preserve-symlinks-main) against a resolved argv path, and the reverse', () => {
    const real = { '/tmp/a/link.mjs': '/private/tmp/a/g.mjs', '/private/tmp/a/g.mjs': '/private/tmp/a/g.mjs' };
    const realpath = (path) => real[path] ?? path;
    // Module URL keeps the symlink path; argv[1] is already resolved.
    expect(isEntrypoint('file:///tmp/a/link.mjs', '/private/tmp/a/g.mjs', realpath)).toBe(true);
    // Module URL keeps the symlink path; argv[1] is the same symlink.
    expect(isEntrypoint('file:///tmp/a/link.mjs', '/tmp/a/link.mjs', realpath)).toBe(true);
    // Module URL is resolved; argv[1] is the symlink.
    expect(isEntrypoint('file:///private/tmp/a/g.mjs', '/tmp/a/link.mjs', realpath)).toBe(true);
  });
  it('is false for another module or no argv', () => {
    const other = (path) => ({ '/y/h.mjs': '/y/h.mjs', '/x/g.mjs': '/x/g.mjs' })[path] ?? path;
    expect(isEntrypoint('file:///x/g.mjs', '/y/h.mjs', other)).toBe(false);
    expect(isEntrypoint('file:///x/g.mjs', undefined)).toBe(false);
  });
});

describe('production CLI boundary', () => {
  const script = fileURLToPath(new URL('../daemon-host-gate.mjs', import.meta.url));
  it('always uses the default ownership source and contains no local owner bypass', () => {
    const cli = readFileSync(script, 'utf8');
    expect(cli).toContain('const thisHost = getThisHost();');
    expect(cli).toContain('const cache = createOwnerCache({ thisHost });');
    expect(cli).toContain('const source = createGitHubOwnershipSource({ cache });');
    expect(cli).toContain('process.exit(await runGate(parsed, { thisHost, source }));');
    expect(cli).not.toMatch(/WE_DAEMON_HOST_(?:OWNER_FILE|GATE_TEST_ONLY)|makeFileOwnerReader/);
  });

  it('exits 2 with usage when the command is missing', () => {
    const result = spawnSync(process.execPath, [script, '--'], {
      encoding: 'utf8', timeout: 5000, maxBuffer: 64 * 1024,
    });
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('usage: daemon-host-gate.mjs');
  });
});

describe('production process-group signaling', () => {
  it('kills an observed SIGTERM-resistant descendant through the default kernel adapter after revocation', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'host-gate-kernel-'));
    const h = harness({ owners: [] });
    // Omit the fake adapter entirely: this case must exercise process.kill(-pid, signal).
    const { killGroup: fakeKernel, ...deps } = h.deps;
    expect(deps).not.toHaveProperty('killGroup');
    let child, descendant, releaseWatch, owner = HOST_A;
    let run;
    const logs = [];
    const worker = keepAliveScript({ anchorPid: process.pid, maxLifetimeMs: REAL_LIFETIME_MS,
      prelude: 'process.on("SIGTERM", () => process.stdout.write("ignored\\n"));',
      postlude: 'process.stdout.write("ready:" + process.pid + "\\n");',
    });
    const leader = keepAliveScript({ anchorPid: process.pid, maxLifetimeMs: REAL_LIFETIME_MS,
      prelude: 'require("node:child_process").spawn(process.execPath, ["-e", process.argv[1]], {stdio:["ignore", "inherit", "inherit"]});',
    });
    const descendantAlive = () => {
      const identity = pidIdentity(descendant);
      if (identity.alive !== null) return identity.alive;
      // Some sandboxes deny ps; probe only this fixture's advertised PID.
      try { process.kill(descendant, 0); return true; }
      catch (error) { return error.code === 'ESRCH' ? false : null; }
    };
    let output = '';
    try {
      run = runGate({ cmd: process.execPath, args: ['-e', leader, worker], daemon: 'kernel-descendant' }, {
        ...deps, thisHost: HOST_A, clock: () => 0, wallNow: () => 1_800_000_000_000,
        source: { readOwner: async () => ({ host: owner, version: 'file' }) },
        swapEnabled: () => false, maxPolls: 1, killGraceMs: 30,
        log: (line) => logs.push(line),
        sleep: (ms, { signal } = {}) => new Promise((resolve, reject) => {
          const timer = setTimeout(resolve, ms === 100 ? 1 : ms);
          signal?.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
        }),
        watchSleep: () => new Promise((resolve) => { releaseWatch = resolve; }),
        spawn: (cmd, args, options) => {
          child = spawn(cmd, args, { ...options, cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
          child.stdout.on('data', (bytes) => { output += bytes; });
          child.stderr.on('data', (bytes) => { output += bytes; });
          return child;
        },
      });
      await vi.waitFor(() => {
        expect(output).toMatch(/ready:(\d+)/);
        expect(releaseWatch).toBeTypeOf('function');
      }, { timeout: REAL_WAIT_MS, interval: 10 });
      descendant = Number(/ready:(\d+)/.exec(output)[1]);
      expect(descendantAlive()).toBe(true);
      // Observe the actual worker handle TERM and remain alive before testing escalation.
      process.kill(descendant, 'SIGTERM');
      await vi.waitFor(() => expect(output).toContain('ignored'), { timeout: REAL_WAIT_MS, interval: 10 });
      expect(descendantAlive()).toBe(true);
      const streamsClosed = once(child.stdout, 'end');
      owner = HOST_B; releaseWatch();
      const code = await run;
      if (logs.some((line) => /death probe failed|still alive after/.test(line))) expect(code).toBe(1);
      else expect(code).toBe(75);
      await streamsClosed;
      await vi.waitFor(() => expect(descendantAlive()).toBe(false), { timeout: REAL_WAIT_MS, interval: 10 });
      expect(h.procSignals.eventNames()).toEqual([]);
    } finally {
      if (child?.pid) {
        try { process.kill(-child.pid, 'SIGKILL'); } catch { /* isolated group already gone */ }
        try { process.kill(child.pid, 'SIGKILL'); } catch { /* leader already gone */ }
      }
      if (descendant) { try { process.kill(descendant, 'SIGKILL'); } catch { /* worker already gone */ } }
      rmSync(dir, { recursive: true, force: true });
    }
  }, REAL_TEST_MS);
});

describe('real daemon process group', () => {
  function descendantAlive(pid) {
    const identity = pidIdentity(pid);
    if (identity.alive !== null) return identity.alive;
    // Sandboxed macOS may deny ps. A kernel probe still supplies positive
    // existence/death evidence; errors other than ESRCH remain unknown.
    try { process.kill(pid, 0); return true; }
    catch (error) { return error.code === 'ESRCH' ? false : null; }
  }
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  async function waitFor(predicate) {
    const deadline = Date.now() + REAL_WAIT_MS;
    while (!predicate() && Date.now() < deadline) await delay(10);
    expect(predicate()).toBe(true);
  }

  it.each(['revoke', 'SIGTERM', 'SIGINT', 'SIGHUP', 'exit', 'leader-exit', 'shell-revoke', 'resistant-leader'])(
    '%s leaves no live descendant, including a worker that ignores SIGTERM', async (reason) => {
      const dir = mkdtempSync(join(tmpdir(), 'host-gate-group-'));
      const ready = join(dir, 'ready');
      const procSignals = new EventEmitter();
      let child;
      let descendant;
      let releaseWatch;
      let owner = HOST_A;
      let run;
      const logs = [];
      try {
        // The leader does not forward signals. The grandchild advertises readiness
        // only after installing its SIGTERM handler.
        const worker = keepAliveScript({
          anchorPid: process.pid, maxLifetimeMs: REAL_LIFETIME_MS,
          prelude: 'process.on("SIGTERM", () => {});',
          postlude: 'require("node:fs").writeFileSync(process.argv[1], String(process.pid));',
        });
        const leader = keepAliveScript({
          anchorPid: process.pid, maxLifetimeMs: REAL_LIFETIME_MS,
          prelude: (reason === 'resistant-leader' ? 'process.on("SIGTERM", () => {});' : '')
            + 'require("node:child_process").spawn(process.execPath, ["-e", process.argv[1], process.argv[2]], {stdio:"inherit"});',
        });
        const parsed = reason === 'shell-revoke'
          ? { cmd: '/bin/sh', args: ['-c', '"$1" -e "$2" "$3" & wait', 'host-gate-test', process.execPath, worker, ready] }
          : { cmd: process.execPath, args: ['-e', leader, worker, ready] };
        run = runGate(parsed, {
          markerPath: join(dir, 'cleanup.json'),
          clock: () => 0, wallNow: () => 1_800_000_000_000,
          swapEnabled: () => false,
          thisHost: HOST_A, source: { readOwner: async () => ({ host: owner, version: 'file' }) },
          processSignals: procSignals, log: (line) => logs.push(line), maxPolls: 1, killGraceMs: 30,
          // Exercise the full probe budget without a 30-second fixture wait.
          // Linux can retain a dead orphan's group until its subreaper reaps it;
          // that must produce a closed failure, never an unconfirmed release.
          sleep: (ms) => delay(ms === 100 ? 1 : ms),
          watchSleep: () => new Promise((resolve) => { releaseWatch = resolve; }),
          spawn: (cmd, args, options) => { child = spawn(cmd, args, { ...options, cwd: dir }); return child; },
        });
        await waitFor(() => existsSync(ready) && readFileSync(ready, 'utf8') !== '');
        descendant = Number(readFileSync(ready, 'utf8'));
        expect(descendantAlive(descendant)).toBe(true);
        if (['revoke', 'shell-revoke', 'resistant-leader'].includes(reason)) { owner = HOST_B; releaseWatch(); }
        else if (reason === 'leader-exit') child.kill('SIGTERM');
        else procSignals.emit(reason);
        const code = await Promise.race([run, delay(REAL_WAIT_MS).then(() => { throw new Error('gate did not settle'); })]);
        if (logs.some((line) => line.includes('still alive after 30000 ms'))) expect(code).toBe(1);
        // A killed orphan can remain a zombie until Linux's subreaper reaps it.
        // Require positive death evidence; an unreadable probe is not success.
        await waitFor(() => descendantAlive(descendant) === false);
        expect(procSignals.eventNames()).toEqual([]);
      } finally {
        if (child?.pid) {
          try { process.kill(-child.pid, 'SIGKILL'); } catch { /* group absent before fix */ }
          try { process.kill(child.pid, 'SIGKILL'); } catch { /* already exited */ }
        }
        if (!descendant && existsSync(ready)) descendant = Number(readFileSync(ready, 'utf8'));
        if (descendant) { try { process.kill(descendant, 'SIGKILL'); } catch { /* already exited */ } }
        rmSync(dir, { recursive: true, force: true });
      }
    }, REAL_TEST_MS,
  );
});


describe('daemon process group with an injected kernel', () => {
  it.each(['revoke', 'SIGTERM', 'SIGINT', 'SIGHUP', 'exit', 'leader-exit', 'shell-revoke', 'resistant-leader'])(
    '%s leaves no live descendant, including a worker that ignores SIGTERM', async (reason) => {
      const h = harness({ owners: [] });
      const members = new Map([[1000, true], [1001, true]]);
      const signals = [], sleeps = [];
      let owner = HOST_A, releaseWatch, leaderExitQueued = false;
      let ready, signalled;
      const watching = new Promise((resolve) => { ready = resolve; });
      const firstSignal = new Promise((resolve) => { signalled = resolve; });
      const noSuchGroup = () => Object.assign(new Error('gone'), { code: 'ESRCH' });
      const exitLeader = (sig) => {
        members.set(1000, false);
        if (!leaderExitQueued) {
          leaderExitQueued = true;
          queueMicrotask(() => h.children[0].emit('exit', null, sig));
        }
      };
      const killGroup = (pgid, sig) => {
        expect(pgid).toBe(1000);
        // Record attempts even after the last member has exited: the kernel then returns ESRCH.
        if (sig !== 0) signals.push(sig);
        if (![...members.values()].some(Boolean)) throw noSuchGroup();
        if (sig === 0) return;
        // A worker ignores TERM in every case; the resistant leader does too.
        for (const [pid, alive] of members) {
          if (!alive || (sig === 'SIGTERM' && (pid === 1001 || reason === 'resistant-leader'))) continue;
          members.set(pid, false);
          if (pid === 1000) exitLeader(sig);
        }
        signalled();
      };
      Object.assign(h.deps, {
        clock: () => 0, wallNow: () => 1_800_000_000_000,
        source: { readOwner: async () => ({ host: owner, version: 'file' }) },
        swapEnabled: () => false, maxPolls: 1, killGraceMs: 30, killGroup,
        sleep: (ms) => new Promise((resolve) => { sleeps.push({ ms, resolve }); }),
        watchSleep: () => {
          const waiting = new Promise((resolve) => { releaseWatch = resolve; });
          ready(); return waiting;
        },
      });
      const parsed = { cmd: reason === 'shell-revoke' ? '/bin/sh' : 'node',
        args: ['fixture-leader.mjs'], daemon: `group-${reason}` };
      const run = runGate(parsed, h.deps);
      await watching;
      expect(h.spawns).toEqual([{ cmd: parsed.cmd, args: parsed.args,
        opts: { stdio: 'inherit', detached: true } }]);
      expect(members.get(1001)).toBe(true);
      try {
        if (['revoke', 'shell-revoke', 'resistant-leader'].includes(reason)) {
          owner = HOST_B; releaseWatch();
        } else if (reason === 'leader-exit') exitLeader('SIGTERM');
        else h.procSignals.emit(reason);
        if (reason !== 'leader-exit') await firstSignal;
        if (reason === 'resistant-leader') {
          // Both members must survive TERM until the gate's grace sleep expires.
          expect(signals).toEqual(['SIGTERM']);
          expect([...members.values()]).toEqual([true, true]);
          await vi.waitFor(() => expect(sleeps.some((s) => s.ms === 30)).toBe(true));
          sleeps.find((s) => s.ms === 30).resolve();
        }
        const code = await run;
        if (h.logs.some((line) => line.includes('still alive after 30000 ms'))) expect(code).toBe(1);
        expect(members.get(1001)).toBe(false);
        expect([...members.values()]).toEqual([false, false]);
        expect(signals).toContain('SIGKILL');
        expect(() => killGroup(1000, 0)).toThrow(expect.objectContaining({ code: 'ESRCH' }));
        expect(h.files.has(h.deps.markerPath)).toBe(false);
        expect(h.procSignals.eventNames()).toEqual([]);
      } finally {
        if ([...members.values()].some(Boolean)) killGroup(1000, 'SIGKILL');
        await run;
      }
    }, 3000,
  );
});


describe('FLOW-DMN-123/124 gate cache boundaries', () => {
  it('a cached active result never spawns without the gate own live ref and contents read', async () => {
    const h = harness({ owners: [] }); h.deps.clock = () => 0; h.deps.wallNow = () => 1_800_000_000_000; const reads = [];
    h.deps.source.readOwner = async ({ fresh }) => { reads.push(fresh); return { host: fresh ? HOST_B : HOST_A, version: 'file' }; };
    h.deps.maxPolls = 1;
    expect(await runGate({ cmd: 'd', args: [] }, h.deps)).toBe(75);
    expect(reads).toEqual([true]); expect(h.spawns).toHaveLength(0);
  });
  it('watch polls are scheduled start to start', async () => {
    const h = harness({ owners: [] }); let clock = 0; const starts = [], sleeps = [];
    h.deps.clock = () => clock; h.deps.source.plan = async () => 'cache';
    h.deps.source.readOwner = async () => { starts.push(clock); clock += 6000; return { host: HOST_A, version: 'file' }; };
    h.deps.watchSleep = (ms) => { sleeps.push(ms); return new Promise(() => {}); };
    const running = runGate({ cmd: 'd', args: [] }, h.deps); await new Promise((r) => setTimeout(r, 10));
    expect(sleeps).toEqual([16_000]);
    h.children[0].emit('exit', 0, null); expect(await running).toBe(0);
  });
});


describe('FLOW-DMN-124 timing guarantees', () => {
  it.each(['hang', 'throw'])('a plan() that never settles falls back to a live read within PLAN_TIMEOUT_MS and revocation stays within the asserted bound (%s)', async (fault) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const h = harness({ owners: [] });
    const reads = [], waits = [];
    let revokedAt;
    Object.assign(h.deps, {
      clock: () => performance.now(), wallNow: () => 1_800_000_000_000,
      maxPolls: 1, swapEnabled: () => false, sleep: () => new Promise(() => {}),
      source: {
        plan: () => { if (fault === 'throw') throw new Error('stalled stat'); return new Promise(() => {}); },
        readOwner: async (opts) => { reads.push({ at: performance.now(), ...opts }); return { host: opts.fresh ? HOST_A : HOST_B, version: 'file' }; },
      },
      watchSleep: (ms) => { waits.push(ms); return new Promise((resolve) => setTimeout(resolve, ms)); },
    });
    const kill = h.deps.killGroup;
    h.deps.killGroup = (pid, sig) => {
      kill(pid, sig);
      if (sig === 'SIGTERM') { revokedAt = performance.now(); queueMicrotask(() => h.children[0].emit('exit', null, sig)); }
    };
    const run = runGate({ cmd: 'd', args: [] }, h.deps);
    try {
      await vi.advanceTimersByTimeAsync(0);
      if (fault === 'hang') {
        await vi.advanceTimersByTimeAsync(999);
        expect(waits).toEqual([]);
        await vi.advanceTimersByTimeAsync(1);
      }
      expect(waits).toHaveLength(1);
      expect(h.logs).toContain('host-gate: owner cache disabled: plan-timeout; live reads');
      const { PLAN_TIMEOUT_MS } = await import('../daemon-host-gate.mjs');
      expect(PLAN_TIMEOUT_MS).toBe(1000);
      expect(waits[0]).toBe(POLL_MS - (fault === 'hang' ? PLAN_TIMEOUT_MS : 0));
      await vi.advanceTimersByTimeAsync(waits[0]);
      expect(await run).toBe(75);
      expect(reads[1]).toMatchObject({ at: POLL_MS, fresh: false, mode: 'live' });
      expect(revokedAt).toBeLessThan(84_000);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      h.children[0]?.emit('exit', 0, null);
      await run;
      vi.useRealTimers();
    }
  });

  it('constants satisfy every detection case at or under 90 s and 60/τ + 0.1 <= 3/min', async () => {
    const { nextStart, WATCH_POLL_MS } = await import('../daemon-host-gate.mjs');
    const { RESOLVE_TIMEOUT_MS, LIVE_RESOLVE_MS } = await import('../../lib/daemon-host-guard.mjs');
    const tau = WATCH_POLL_MS, r = RESOLVE_TIMEOUT_MS, l = LIVE_RESOLVE_MS;
    const bounds = [tau + Math.max(tau, r) + r, tau + Math.max(tau, l) + r, Math.max(tau, r) + l, Math.max(POLL_MS, l) + l];
    expect(bounds).toEqual([84_000, 75_000, 46_000, 75_000]);
    expect(Math.max(...bounds)).toBeLessThanOrEqual(90_000); expect(60_000 / tau + 0.1).toBeLessThanOrEqual(3);
    expect(nextStart(1000, 7000, 'cache', 'cache')).toBe(23_000);
    expect(nextStart(1000, 32_000, 'cache', 'live')).toBe(32_000);
    expect(nextStart(1000, 16_000, 'live', 'live')).toBe(61_000);
  });
  it('kill switch or unhealthy cache: live reads at POLL_MS cadence; recovery restores WATCH_POLL_MS on the next sleep', async () => {
    const h = harness({ owners: [] }); let now = 0, mode = 'live'; const waits = [], reads = [];
    h.deps.clock = () => now; h.deps.source.plan = async () => mode;
    h.deps.source.readOwner = async (opts) => { reads.push({ at: now, ...opts }); now += 6000; return { host: HOST_A, version: 'file' }; };
    h.deps.watchSleep = (ms) => new Promise((resolve) => { waits.push({ ms, resolve: () => { now += ms; resolve(); } }); });
    const running = runGate({ cmd: 'd', args: [] }, h.deps); await new Promise((r) => setTimeout(r, 5));
    expect(waits[0].ms).toBe(54_000); mode = 'cache'; waits[0].resolve(); await new Promise((r) => setTimeout(r, 5));
    expect(reads[1].mode).toBe('live'); expect(waits[1].ms).toBe(16_000);
    waits[1].resolve(); await new Promise((r) => setTimeout(r, 5)); expect(reads[2].mode).toBe('cache');
    mode = 'live'; waits[2].resolve(); await new Promise((r) => setTimeout(r, 5)); expect(waits[3].ms).toBe(16_000);
    waits[3].resolve(); await new Promise((r) => setTimeout(r, 5)); expect(reads[4].mode).toBe('live'); expect(waits[4].ms).toBe(54_000);
    h.children[0].emit('exit', 0, null); expect(await running).toBe(0);
  });
  it('live probe fixture: three gates get distinct daemon identities and markers; a missing participant fails the probe; startup fresh reads are counted apart from the shared phase', async () => {
    const { assessProbe } = await import('./fixtures/host-gate-live-probe.mjs');
    const data = probeEvidence([21_000, 43_000, 65_000, 87_000]);
    expect(assessProbe(data, 3)).toEqual([]);
    expect(assessProbe({ ...data, participants: data.participants.slice(1) }, 3)).toContain('missing-participant');
    expect(assessProbe({ ...data, startup: { ref: 4, contents: 3 } }, 3)).toContain('startup-reads');
    expect(assessProbe({ ...data, participants: data.participants.map((p) => ({ ...p, identity: 'same' })) }, 3)).toContain('duplicate-identity');
    for (const field of ['groupGoneUnaided', 'gateGroupGoneUnaided', 'cleanupFoundLive']) {
      const participant = { ...data.participants[0] };
      delete participant[field];
      expect(assessProbe({ ...data, participants: [participant, ...data.participants.slice(1)] }, 3)).toContain('revocation-or-group');
    }
    expect(assessProbe({ ...data, participants: data.participants.map((p) => ({ ...p, cleanupFoundLive: true })) }, 3)).toContain('revocation-or-group');
  });
  it.each([
    [[21_000]], [[60_000, 82_000]], [[10_000, 70_000]], [[5_000, 27_000]],
  ])('missing shared polling reads fail the probe (%j)', async (offsets) => {
    const { assessProbe } = await import('./fixtures/host-gate-live-probe.mjs');
    expect(assessProbe(probeEvidence(offsets), 3)).toEqual(['shared-polling-gap']);
  });

  it.each([
    [[21_000, 43_000, 65_000, 87_000]], [[21_000, 65_000]], [[27_000, 49_000, 71_000]],
    [[10_000, 59_000, 81_000]], [[17_000, 39_000]],
  ])('healthy shared polling passes, including one empty window (%j)', async (offsets) => {
    const { assessProbe } = await import('./fixtures/host-gate-live-probe.mjs');
    const data = probeEvidence(offsets);
    expect(assessProbe(data, 3)).toEqual([]);
    expect(assessProbe({ ...data, sharedRefByWindow: { ignored: 99 } }, 3)).toEqual([]);
  });

  it.each([
    [[27_001, 49_001, 71_001], 'shared-polling-gap'],
    [[10_000, 59_001, 81_001], 'shared-polling-gap'],
    [[16_999, 38_999], 'shared-polling-gap'],
    [[5_000, 6_000, 28_000, 50_000, 72_000], 'shared-budget'],
  ])('shared polling limits are exact and the budget still holds (%j)', async (offsets, error) => {
    const { assessProbe } = await import('./fixtures/host-gate-live-probe.mjs');
    const data = probeEvidence(offsets);
    expect(assessProbe(data, 3)).toEqual([error]);
    expect(assessProbe({ ...data, sharedRefByWindow: {} }, 3)).toEqual([error]);
  });

  it.each([
    ['missing', (p) => { delete p.sharedRefAt; }],
    ['empty', (p) => { p.sharedRefAt = []; }],
    ['string', (p) => { p.sharedRefAt = '21000'; }],
    ['NaN', (p) => { p.sharedRefAt[1] = NaN; }],
    ['before A', (p) => { p.sharedRefAt.unshift(p.A - 1); }],
    ['equal to F', (p) => { p.sharedRefAt.push(p.F); }],
    ['fractional read', (p) => { p.sharedRefAt[1] += 0.5; }],
    ['unsafe read', (p) => { p.sharedRefAt[1] = Number.MAX_SAFE_INTEGER + 1; }],
    ['fractional A', (p) => { p.A += 0.5; }],
    ['fractional F', (p) => { p.F += 0.5; }],
    ['unsafe A', (p) => { p.A = Number.MAX_SAFE_INTEGER + 1; }],
    ['unsafe F', (p) => { p.F = Number.MAX_SAFE_INTEGER + 1; }],
  ])('invalid shared read evidence fails closed (%s)', async (_label, invalidate) => {
    const { assessProbe } = await import('./fixtures/host-gate-live-probe.mjs');
    const data = probeEvidence([21_000, 43_000, 65_000, 87_000]);
    invalidate(data);
    expect(assessProbe(data, 3)).toContain('shared-polling-gap');
  });

  it('invalid shared read evidence fails closed: valid reverse order is sorted without mutation', async () => {
    const { assessProbe } = await import('./fixtures/host-gate-live-probe.mjs');
    const data = probeEvidence([87_000, 65_000, 43_000, 21_000]);
    const original = [...data.sharedRefAt];
    expect(assessProbe(data, 3)).toEqual([]);
    expect(data.sharedRefAt).toEqual(original);
  });

  it.each(['child', 'gate', 'both', 'neither', 'single-read'])('a probe group that survives revocation fails the probe even though fixture cleanup later kills it (%s)', async (survivor) => {
    const { runLiveProbe, assessProbe } = await import('./fixtures/host-gate-live-probe.mjs');
    const root = mkdtempSync(join(tmpdir(), 'unaided-probe-'));
    let now = 0, nextPid = 10_000, context, sharedWindow;
    const sharedReads = [], startupReads = [];
    const groups = new Set(), children = new Map(), signals = [];
    const wallNow = () => 1_800_000_000_000 + now;
    const gone = () => Object.assign(new Error('gone'), { code: 'ESRCH' });
    const flipped = () => context && JSON.parse(readFileSync(context.env.PROBE_OWNER, 'utf8')).sha === 'b'.repeat(40);
    const signal = (pid, sig) => {
      signals.push({ pid, sig, at: now });
      if (pid > 0) {
        if (pid !== context?.childPid || flipped()) throw gone();
        return;
      }
      const group = -pid;
      if (sig === 0 && flipped()) {
        if (group === context.childPid && !['child', 'both'].includes(survivor)) groups.delete(group);
        if (group === context.gatePid && !['gate', 'both'].includes(survivor)) {
          groups.delete(group); children.get(group).exitCode = 0;
        }
      }
      if (!groups.has(group)) throw gone();
      if (sig !== 0) {
        groups.delete(group);
        if (children.has(group)) children.get(group).signalCode = sig;
      }
    };
    const spawnProcess = (_cmd, args, options) => {
      const child = new EventEmitter();
      Object.assign(child, { pid: ++nextPid, exitCode: null, signalCode: null, stdout: new EventEmitter(), stderr: new EventEmitter() });
      child.kill = (sig) => { child.signalCode = sig; groups.delete(child.pid); return true; };
      children.set(child.pid, child);
      if (args[0] === '0') { child.exitCode = 0; return child; }
      groups.add(child.pid);
      if (args.includes('--daemon=probe-0')) {
        const childPid = ++nextPid;
        groups.add(childPid);
        const markerDir = join(options.cwd, '.web-everything', 'daemon-host-gate');
        nodeFs.mkdirSync(markerDir, { recursive: true });
        // Marker identity is the same digest the CLI uses.
        const marker = join(markerDir, createHash('sha256').update(JSON.stringify(['probe-0'])).digest('hex') + '.json');
        nodeFs.writeFileSync(marker, JSON.stringify({ pgid: childPid }));
        context = { env: options.env, gatePid: child.pid, childPid };
        startupReads.push(wallNow());
        for (const ref of [true, false]) nodeFs.appendFileSync(options.env.PROBE_CALLS,
          JSON.stringify({ at: wallNow(), ref, host: 'github.com', args: ['api', '--hostname', 'github.com'] }) + '\n');
        now++;
      }
      return child;
    };
    try {
      const probe = await runLiveProbe({ gate: join(root, 'gate.mjs'), gates: 1, tempRoot: root,
        node: join(root, 'node'), sleepCommand: join(root, 'sleep'), wallNow, clock: () => now, spawnProcess, signal,
        pause: async (ms) => {
          now += ms;
          const window = Math.floor(wallNow() / TTL);
          if (context && !flipped() && (sharedWindow === undefined || (survivor !== 'single-read' && window !== sharedWindow))) {
            sharedWindow = window; sharedReads.push(wallNow());
            nodeFs.appendFileSync(context.env.PROBE_CALLS, JSON.stringify({ at: wallNow(), ref: true, host: 'github.com', args: ['api', '--hostname', 'github.com'] }) + '\n');
          }
        } });
      const p = probe.participants[0];
      if (survivor === 'single-read') expect(assessProbe(probe, 1)).toEqual(['shared-polling-gap']);
      expect(probe.F - probe.A).toBeGreaterThanOrEqual(4 * TTL);
      expect(probe.sharedRefAt).toEqual(sharedReads.filter((at) => at >= probe.A && at < probe.F).sort((a, b) => a - b));
      expect(probe.sharedRefAt.every((at) => at >= probe.A && at < probe.F)).toBe(true);
      expect(probe.sharedRefAt.some((at) => startupReads.includes(at))).toBe(false);
      expect(probe.startup).toEqual({ ref: 1, contents: 1 });
      if (['neither', 'single-read'].includes(survivor)) {
        expect(assessProbe(probe, 1)).toEqual(survivor === 'single-read' ? ['shared-polling-gap'] : []);
        expect(p).toMatchObject({ groupGoneUnaided: true, gateGroupGoneUnaided: true, cleanupFoundLive: false });
        expect(p.groupGoneUnaidedAt).toBeGreaterThanOrEqual(p.revokedAt);
        expect(p.gateGroupGoneUnaidedAt).toBeGreaterThanOrEqual(p.revokedAt);
      } else {
        expect(assessProbe(probe, 1)).toContain('revocation-or-group');
        expect(p.cleanupFoundLive).toBe(true);
        expect(p.groupGoneUnaided && p.gateGroupGoneUnaided).toBe(false);
        const cleanup = signals.find((s) => s.sig !== 0 && [-context.childPid, -context.gatePid].includes(s.pid));
        expect(cleanup).toBeDefined();
        expect(1_800_000_000_000 + cleanup.at - p.revokedAt).toBe(60_000);
      }
      // Cleanup can make the final groups disappear but cannot manufacture unaided evidence.
      expect(groups.has(context.childPid)).toBe(false);
      expect(groups.has(context.gatePid)).toBe(false);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it('hermetic probe fixture: three gates share one cache, an owner flip revokes every child within the bound, every probe group ends ESRCH and the sentinel survives', async () => {
    const { assessProbe } = await import('./fixtures/host-gate-live-probe.mjs');
    const { createOwnerCache, OWNER_CACHE_TTL_MS: ttl } = await import('../../lib/daemon-host-owner-cache.mjs');
    const { createGitHubOwnershipSource, runGhApi } = await import('../../lib/daemon-host-guard.mjs');
    const home = mkdtempSync(join(tmpdir(), 'shared-gate-owner-'));
    let now = 0, owner = HOST_A;
    const clock = () => now, wallNow = () => 1_800_000_000_000 + now;
    const calls = [], rigs = [], groups = new Set([9000]); // An unrelated sentinel group.
    const signal = (pgid, sig) => {
      if (!groups.has(pgid)) throw Object.assign(new Error('gone'), { code: 'ESRCH' });
      if (sig === 0) return;
      groups.delete(pgid);
      const rig = rigs.find((r) => r.pid === pgid);
      if (rig) {
        rig.revokedAt = wallNow();
        queueMicrotask(() => rig.h.children[0].emit('exit', null, sig));
      }
    };
    const gone = (pgid) => {
      try { signal(pgid, 0); return false; }
      catch (error) { expect(error.code).toBe('ESRCH'); return true; }
    };
    try {
      for (let i = 0; i < 3; i++) {
        const h = harness({ owners: [] });
        const rig = { h, pid: 1000 + i, identity: `probe-${i}`, revokedAt: null };
        rigs.push(rig);
        let scheduled;
        rig.nextSchedule = () => new Promise((resolve) => { scheduled = resolve; });
        const cache = createOwnerCache({ home, thisHost: HOST_A, clock, wallNow,
          fs: nodeFs.promises, uid: nodeFs.statSync(home).uid, pid: rig.pid,
          token: (() => { let n = 0; return () => `${i}-${++n}`; })(),
          sleep: async (ms) => { now += ms; }, log: (line) => h.logs.push(line) });
        h.deps.source = createGitHubOwnershipSource({ cache, wallNow,
          ghApi: async (path, options) => runGhApi(path, { ...options,
            execFile: (cmd, args, opts) => {
              expect(cmd).toBe('gh');
              expect(args.slice(0, 3)).toEqual(['api', '--hostname', 'github.com']);
              expect(opts.env.GH_HOST).toBe('github.com');
              const ref = path.includes('/git/ref/');
              calls.push({ at: wallNow(), ref });
              return JSON.stringify(ref
                ? { object: { type: 'commit', sha: (owner === HOST_A ? 'a' : 'b').repeat(40) } }
                : { type: 'file', encoding: 'base64', content: Buffer.from(owner).toString('base64') });
            } }) });
        Object.assign(h.deps, { clock, wallNow, maxPolls: 1, swapEnabled: () => false,
          markerPath: `state/${rig.identity}.json`, killGroup: signal,
          sleep: () => new Promise(() => {}),
          watchSleep: (ms) => {
            rig.at = now + ms;
            const waiting = new Promise((resolve) => { rig.wake = resolve; });
            scheduled();
            return waiting;
          } });
        const spawnChild = h.deps.spawn;
        h.deps.spawn = (...args) => {
          const child = spawnChild(...args); child.pid = rig.pid; groups.add(child.pid); return child;
        };
        const ready = rig.nextSchedule();
        rig.run = runGate({ cmd: 'd', args: [], daemon: rig.identity }, h.deps);
        await ready;
        expect(h.spawns).toHaveLength(1);
      }
      now++;
      const A = wallNow();
      for (const rig of rigs) rig.aliveAtA = !gone(rig.pid);
      // Drive four shared windows through independent cache instances over one private directory.
      for (let tick = 0; tick < 4; tick++) {
        now = Math.max(...rigs.map((r) => r.at));
        for (const rig of rigs) {
          const scheduled = rig.nextSchedule(); rig.wake(); await scheduled;
        }
      }
      for (const rig of rigs) rig.aliveBeforeF = !gone(rig.pid);
      owner = HOST_B; now++;
      const F = wallNow();
      now = Math.max(...rigs.map((r) => r.at));
      for (const rig of rigs) { rig.wake(); expect(await rig.run).toBe(75); }
      const startup = { ref: 0, contents: 0 }, sharedRefByWindow = {}, sharedRefAt = [];
      for (const call of calls) {
        if (call.at < A) startup[call.ref ? 'ref' : 'contents']++;
        else if (call.at < F && call.ref) {
          sharedRefAt.push(call.at);
          const window = Math.floor(call.at / ttl);
          sharedRefByWindow[window] = (sharedRefByWindow[window] ?? 0) + 1;
        }
      }
      const probe = { A, F, bound: 84_000, startup, sharedRefByWindow, sharedRefAt,
        participants: rigs.map((r) => ({ identity: r.identity, marker: r.h.deps.markerPath,
          aliveAtA: r.aliveAtA, aliveBeforeF: r.aliveBeforeF, revokedAt: r.revokedAt, groupGone: gone(r.pid), groupGoneUnaided: gone(r.pid), gateGroupGoneUnaided: gone(r.pid), cleanupFoundLive: false })),
        sentinelAlive: !gone(9000), gateGroupsGone: rigs.every((r) => gone(r.pid)),
        allPinned: calls.length > 0 };
      expect(assessProbe(probe, 3)).toEqual([]);
    } finally {
      for (const rig of rigs) {
        if (groups.has(rig.pid)) signal(rig.pid, 'SIGKILL');
        if (rig.run) await rig.run;
      }
      rmSync(home, { recursive: true, force: true });
    }
  });
});


describe('FLOW-DMN-123/124 cached production source', () => {
  it.each([
    ['an owner update visible while a read is in flight is detected within τ + max(P, R) + R', 500, 500],
    ['with the ref and contents calls both slow and the flip between them, detection stays within the asserted bound', 7499, 7499],
  ])('%s', async (_name, refDelay, fileDelay) => {
    const { createOwnerCache } = await import('../../lib/daemon-host-owner-cache.mjs');
    const { createGitHubOwnershipSource } = await import('../../lib/daemon-host-guard.mjs');
    const home = mkdtempSync(join(tmpdir(), 'gate-owner-'));
    const h = harness({ owners: [] }); let now = 0, F = null, remoteSha = 'a'.repeat(40), refs = 0; const waits = [], calls = [];
    h.deps.clock = () => now; h.deps.wallNow = () => 1_800_000_000_000 + now; h.deps.maxPolls = 1;
    const cache = createOwnerCache({ home, thisHost: HOST_A, clock: () => now, wallNow: h.deps.wallNow,
      uid: nodeFs.statSync(home).uid, pid: 77, token: (() => { let i = 0; return () => String(++i); })(), sleep: async (ms) => { now += ms; } });
    h.deps.source = createGitHubOwnershipSource({ cache, wallNow: h.deps.wallNow, ghApi: async (path, options) => {
      calls.push({ path, ...options });
      if (path.includes('/git/ref/')) {
        refs++; const sha = remoteSha; now += refDelay;
        if (refs === 2) { F = now; remoteSha = 'b'.repeat(40); }
        return { ok: true, status: 200, body: { object: { type: 'commit', sha } } };
      }
      now += fileDelay; return { ok: true, status: 200, body: { type: 'file', encoding: 'base64', content: Buffer.from(path.endsWith('a'.repeat(40)) ? HOST_A : HOST_B).toString('base64') } };
    } });
    h.deps.watchSleep = (ms) => new Promise((resolve) => { const at = now + ms; waits.push(() => { now = Math.max(now, at); resolve(); }); });
    let termAt = null; const kill = h.deps.killGroup;
    h.deps.killGroup = (pid, sig) => { kill(pid, sig); if (sig === 'SIGTERM') { termAt = now; queueMicrotask(() => h.children[0].emit('exit', null, sig)); } };
    const running = runGate({ cmd: 'd', args: [] }, h.deps);
    try {
      for (let i = 0; i < 4 && termAt === null; i++) {
        await vi.waitFor(() => expect(waits.length > i || termAt !== null).toBe(true), { timeout: 2000, interval: 5 });
        if (termAt === null) { waits[i](); await new Promise((r) => setTimeout(r, 10)); }
      }
      expect(await running).toBe(75); expect(F).not.toBeNull(); expect(termAt - F).toBeLessThan(84_000);
      expect(calls.filter((c) => c.fresh)).toHaveLength(2);
      expect(calls.filter((c) => c.path.includes('/contents/')).every((c) => /[ab]{40}$/.test(c.path))).toBe(true);
    } finally { if (h.children[0] && termAt === null) h.children[0].emit('exit', 1, null); rmSync(home, { recursive: true, force: true }); }
  });
  it('forged cached contents for the genuine live ref sha never authorize a spawn', async () => {
    const { createOwnerCache } = await import('../../lib/daemon-host-owner-cache.mjs');
    const { createGitHubOwnershipSource } = await import('../../lib/daemon-host-guard.mjs');
    const home = mkdtempSync(join(tmpdir(), 'forged-owner-')), now = 1_800_000_000_000, sha = 'a'.repeat(40), calls = [];
    try {
      const cache = createOwnerCache({ home, thisHost: HOST_A, wallNow: () => now, clock: () => 0, uid: nodeFs.statSync(home).uid, pid: 77 });
      await cache.read({ deadline: 31_000, live: async () => ({ ref: { object: { type: 'commit', sha } }, contents: { type: 'file', encoding: 'base64', content: Buffer.from(HOST_A).toString('base64') }, readAt: now }) });
      const h = harness({ owners: [] }); h.deps.clock = () => 0; h.deps.wallNow = () => now; h.deps.maxPolls = 1;
      h.deps.source = createGitHubOwnershipSource({ cache, wallNow: () => now, ghApi: async (path, opts) => {
        calls.push({ path, ...opts }); return { ok: true, status: 200, body: path.includes('/git/ref/') ? { object: { type: 'commit', sha } } : { type: 'file', encoding: 'base64', content: Buffer.from(HOST_B).toString('base64') } };
      } });
      expect(await runGate({ cmd: 'd', args: [] }, h.deps)).toBe(75); expect(h.spawns).toHaveLength(0);
      expect(calls).toHaveLength(2); expect(calls.every((c) => c.fresh === true)).toBe(true);
    } finally { rmSync(home, { recursive: true, force: true }); }
  });
});
