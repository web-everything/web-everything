import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import { keepAliveScript } from '../../../scripts/lib/test-keepalive.mjs';
import {
  adoptInFlight, isDispatchedRun, killInFlight, reconcileInFlight, writeInFlightHandoff,
} from '../verify-daemon.mjs';

// The pre-fix adopter ignores identify. Even the red run must never inspect host argv.
const processReads = vi.hoisted(() => ({ unexpected: [] }));
vi.mock('node:child_process', async importOriginal => {
  const actual = await importOriginal();
  return { ...actual, execFileSync: (file) => {
    if (file !== 'ps') processReads.unexpected.push(file);
    throw Object.assign(new Error(`fixture refuses ${file}`), { status: 2 });
  } };
});

const NOW = 10_000;
const daemonUrl = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '..', 'verify-daemon.mjs')).href;
let root, path, record, sequence;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'verify-adopt-unknown-'));
  path = join(root, 'inflight.json');
  record = {
    pool: 'fixture-pool', lane: 7, dir: join(root, 'lane-7'), runId: 'run-fixture-123',
    pid: process.pid, sha: 'abcdef123456', suites: 'fixture', treeHash: 'fixture-tree',
    local: false, requestStartedAt: null, startedMs: 1_000, logPath: null,
  };
  sequence = 0;
  processReads.unexpected.length = 0;
  vi.spyOn(process, 'cwd').mockReturnValue(root);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
  expect(processReads.unexpected).toEqual([]);
});

function handoff(value = record, target = path) {
  const [written] = writeInFlightHandoff(new Map([[value.dir, value]]), target);
  return written;
}

function adopt(options = {}) {
  const inFlight = new Map();
  const log = vi.fn();
  const identify = vi.fn(() => 'unknown');
  const pidExists = vi.fn(() => true);
  const groupAlive = vi.fn(() => false);
  const adopted = adoptInFlight(inFlight, { path, log, identify, pidExists, groupAlive, ...options });
  return { inFlight, log, identify, pidExists, groupAlive, adopted };
}

function killGroup(child) {
  if (!child?.pid) return;
  try { process.kill(-child.pid, 'SIGKILL'); }
  catch (error) { if (error.code !== 'ESRCH') throw error; }
}

function childEnvironment(ps) {
  const bin = join(root, `bin-${sequence++}`);
  mkdirSync(bin);
  writeFileSync(join(bin, 'ps'), `#!/bin/sh\n${ps}\n`, { mode: 0o755 });
  for (const command of ['gh', 'git', 'pgrep', 'launchctl']) {
    writeFileSync(join(bin, command), '#!/bin/sh\nexit 99\n', { mode: 0o755 });
  }
  return {
    PATH: bin, HOME: root, TMPDIR: root, LANE_POOL_ROOT: join(root, 'pool'),
    WE_DAEMON_STATE_DIR: join(root, 'state'), WE_TELEMETRY: '0', CONVEYOR_NO_LEGACY_QUEUE: '1',
  };
}

function collect(child) {
  return new Promise((resolve, reject) => {
    let stdout = '', stderr = '';
    const append = (stream) => chunk => {
      if (stream === 'stdout') stdout += chunk;
      else stderr += chunk;
      if (stdout.length + stderr.length > 64 * 1024) {
        killGroup(child);
        reject(new Error('fixture child output exceeded 64 KiB'));
      }
    };
    child.stdout.on('data', append('stdout'));
    child.stderr.on('data', append('stderr'));
    child.once('error', reject);
    child.once('close', (code, signal) => {
      if (code === 0) resolve(stdout.trim());
      else reject(new Error(`fixture child failed: code=${code} signal=${signal}: ${stderr}`));
    });
  });
}

async function runNode(source, env) {
  const script = join(root, `child-${sequence++}.mjs`);
  writeFileSync(script, source);
  const child = spawn(process.execPath, [script], {
    env, cwd: root, detached: true, stdio: ['ignore', 'pipe', 'pipe'], timeout: 15_000, killSignal: 'SIGKILL',
  });
  try { return await collect(child); }
  finally { killGroup(child); }
}

describe('adopting a gate when process identity cannot be read', () => {
  it('a ps that cannot answer keeps a live gate adopted', () => {
    const written = handoff();
    const f = adopt();
    expect(f.adopted).toEqual([written]);
    expect(f.inFlight.get(record.dir)).toEqual({ ...written, adopted: true });
    expect(f.identify).toHaveBeenCalledWith(record.pid, record.runId);
    expect(f.pidExists).toHaveBeenCalledWith(record.pid);
    expect(f.groupAlive).not.toHaveBeenCalled();
    expect(f.log.mock.calls).toEqual([[`verify-daemon: ⚠ HEALTH run run-fixt for fixture-pool/lane-7 (pid ${record.pid}) could not be confirmed: the process list could not be read — adopted and held; nothing is signalled until ps can prove it`]]);
    expect(existsSync(path)).toBe(false);
  });

  it('a pidExists that throws is treated as existing', () => {
    const written = handoff();
    const f = adopt({ pidExists: () => { throw new Error('signal-0 denied'); } });
    expect(f.adopted).toEqual([written]);
    expect(f.inFlight.get(record.dir)).toEqual({ ...written, adopted: true });
    expect(f.log).toHaveBeenCalledTimes(1);
    expect(f.log.mock.calls[0][0]).toContain('⚠ HEALTH');
  });

  it.each([true, false])('unknown with the leader gone falls back to the orphan rule (group alive: %s)', alive => {
    const written = handoff();
    const f = adopt({ pidExists: () => false, groupAlive: () => alive });
    expect(f.adopted).toEqual(alive ? [written] : []);
    expect(f.inFlight.get(record.dir)).toEqual(alive ? { ...written, adopted: true, leaderSettled: true } : undefined);
    expect(f.log.mock.calls.flat().join('\n')).not.toContain('⚠ HEALTH');
  });

  it.each(['ours', 'other', 'gone'])('ours, other and gone are unchanged (%s)', who => {
    const written = handoff();
    const f = adopt({ identify: () => who });
    expect(f.adopted).toEqual(who === 'ours' ? [written] : []);
    expect(f.inFlight.get(record.dir)).toEqual(who === 'ours' ? { ...written, adopted: true } : undefined);
    expect(f.log.mock.calls).toEqual(who === 'ours'
      ? [[`verify-daemon: adopted in-flight run run-fixt for fixture-pool/lane-7 @ abcdef12 (pid ${record.pid})`]] : []);
  });

  it.each([0, 1, '1234', 12.5])('invalid pid %j is never adopted or probed', pid => {
    const invalid = { ...record, pid };
    writeFileSync(path, JSON.stringify({ records: [invalid] }));
    expect(JSON.parse(readFileSync(path, 'utf8')).records).toEqual([invalid]);
    const f = adopt();
    expect(f.adopted).toEqual([]);
    expect(f.inFlight.size).toBe(0);
    expect(f.identify).not.toHaveBeenCalled();
    expect(f.pidExists).not.toHaveBeenCalled();
    expect(f.groupAlive).not.toHaveBeenCalled();
    expect(f.log).not.toHaveBeenCalled();
  });

  it.each([true, false])('a leader-settled record never asks identify (pid exists: %s)', exists => {
    const written = handoff({ ...record, leaderSettled: true });
    const f = adopt({ pidExists: () => exists, groupAlive: () => true });
    expect(f.identify).not.toHaveBeenCalled();
    expect(f.adopted).toEqual(exists ? [] : [written]);
    expect(f.inFlight.get(record.dir)).toEqual(exists ? undefined : { ...written, adopted: true, leaderSettled: true });
    expect(f.log.mock.calls.flat().join('\n')).not.toContain('⚠ HEALTH');
  });

  it('a held record survives the next restart', () => {
    const written = handoff();
    const first = adopt();
    const next = join(root, 'next.json');
    writeInFlightHandoff(first.inFlight, next);
    const second = adopt({ path: next });
    expect(second.adopted).toEqual([written]);
    expect(second.inFlight.get(record.dir)).toEqual({ ...written, adopted: true });
    expect(existsSync(next)).toBe(false);
  });

  it('a held record is never signalled while ps cannot answer, and is released once ps says other', () => {
    const written = handoff();
    const { inFlight } = adopt();
    const killGroup = vi.fn(), kill = vi.fn(), settleKilled = vi.fn();
    const options = { identify: () => 'unknown', isAlive: () => true, groupAlive: () => true,
      nowMs: NOW, killGroup, settleKilled, log: vi.fn() };
    expect(reconcileInFlight(inFlight, options).orphaned).toEqual([]);
    expect(inFlight.get(record.dir)).toEqual({ ...written, adopted: true });
    killInFlight(inFlight, kill, { identify: () => 'unknown' });
    expect(kill).not.toHaveBeenCalled();
    reconcileInFlight(inFlight, { ...options, identify: () => 'other' });
    expect(inFlight.size).toBe(0);
    expect(killGroup).not.toHaveBeenCalled();
    expect(settleKilled).not.toHaveBeenCalled();
  });

  it('unknown adoption becomes ours and obeys the adopted ceiling', () => {
    const written = handoff();
    const { inFlight } = adopt();
    const killGroup = vi.fn(), settleKilled = vi.fn();
    const options = { isAlive: () => true, groupAlive: () => true, nowMs: NOW, adoptedCeilingMs: 100,
      killGroup, settleKilled, log: vi.fn() };
    reconcileInFlight(inFlight, { ...options, identify: () => 'unknown' });
    expect(inFlight.get(record.dir)).toEqual({ ...written, adopted: true });
    expect(killGroup).not.toHaveBeenCalled();
    expect(settleKilled).not.toHaveBeenCalled();
    expect(reconcileInFlight(inFlight, { ...options, identify: () => 'ours' }).orphaned)
      .toEqual([expect.objectContaining({ reason: 'adopted-ceiling', pid: record.pid })]);
    expect(killGroup).toHaveBeenCalledTimes(1);
    expect(killGroup).toHaveBeenCalledWith(-record.pid);
    expect(settleKilled).toHaveBeenCalledTimes(1);
    expect(settleKilled).toHaveBeenCalledWith(inFlight.get(record.dir), 100);
  });
});

describe('isDispatchedRun uses the shared identity reader', () => {
  it('isDispatchedRun is the shared reader', () => {
    expect(isDispatchedRun(record.pid, record.runId, () => { throw Object.assign(new Error('ps failed'), { status: 2 }); })).toBe(false);
    expect(isDispatchedRun(record.pid, record.runId, () => `node verify-lane.mjs --run-id=${record.runId}`)).toBe(true);
    expect(isDispatchedRun(record.pid, record.runId, () => 'node unrelated.mjs')).toBe(false);
  });

  it.each([0, 1, '1234', 12.5])('isDispatchedRun never reads invalid pid %j', pid => {
    const readCommand = vi.fn(() => `verify-lane.mjs --run-id=${record.runId}`);
    expect(isDispatchedRun(pid, record.runId, readCommand)).toBe(false);
    expect(readCommand).not.toHaveBeenCalled();
  });

  it("isDispatchedRun's default reader asks ps -ww", async () => {
    const argsPath = join(root, 'ps-args.json');
    const fakePs = join(root, 'fake-ps.mjs');
    writeFileSync(fakePs, `import { writeFileSync } from 'node:fs';
      writeFileSync(${JSON.stringify(argsPath)}, JSON.stringify(process.argv.slice(2)));
      console.log('node verify-lane.mjs --run-id=${record.runId}');`);
    const env = childEnvironment(`exec "${process.execPath}" "${fakePs}" "$@"`);
    const result = await runNode(`import { isDispatchedRun } from ${JSON.stringify(daemonUrl)};
      console.log(JSON.stringify(isDispatchedRun(1234, ${JSON.stringify(record.runId)})));`, env);
    expect(result).toBe('true');
    expect(JSON.parse(readFileSync(argsPath, 'utf8'))).toEqual(['-ww', '-o', 'command=', '-p', '1234']);
  });

  it('a real failing ps keeps a real gate', async () => {
    const env = childEnvironment('exit 2');
    const script = join(root, 'verify-lane.mjs');
    writeFileSync(script, keepAliveScript({ anchorPid: process.pid, maxLifetimeMs: 20_000 }));
    const gate = spawn(process.execPath, [script, '--run-id=r'], {
      env, cwd: root, detached: true, stdio: 'ignore', timeout: 20_000, killSignal: 'SIGKILL',
    });
    const started = new Promise((resolve, reject) => { gate.once('spawn', resolve); gate.once('error', reject); });
    const closed = new Promise(resolve => gate.once('close', resolve));
    try {
      await started;
      handoff({ ...record, pid: gate.pid, runId: 'r' });
      const result = await runNode(`import { adoptInFlight } from ${JSON.stringify(daemonUrl)};
        const adopted = adoptInFlight(new Map(), { path: ${JSON.stringify(path)}, log: () => {} });
        console.log(JSON.stringify(adopted.map(record => record.runId)));`, env);
      expect(JSON.parse(result)).toEqual(['r']);
      expect(existsSync(path)).toBe(false);
    } finally { killGroup(gate); await closed; }
  }, 20_000);
});
