// The run ceiling (--run-ceiling-ms) starts at slot grant, not at wrapper launch: queue wait never counts against it.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { spawn, execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runUnderAdmission as runUnderAdmissionImpl, admittedArgv, heldSlots } from '../heavy-admission.mjs';

const runUnderAdmission = options => runUnderAdmissionImpl({ hostAdmission: () => ({ admitted: true }), ...options });

const T0 = Date.parse('2026-09-03T12:00:00.000Z');
let lockRoot;
beforeEach(() => { lockRoot = mkdtempSync(join(tmpdir(), 'heavy-run-ceiling-')); });
afterEach(() => { rmSync(lockRoot, { recursive: true, force: true }); });

// A SIGKILLed group member stays visible to kill(pid, 0) until its parent (or, once orphaned, init) reaps it - on a CI
// container without a prompt reaper that lags the kill by a moment (main af7b65e8a flaked on exactly this). Poll for
// the process to be gone instead of asserting the instant the wrapper returns; a genuine orphan still fails after 15s.
// A zombie (state Z) is already dead: it only awaits reaping. Hosts whose PID 1 never reaps orphans (a Forge container)
// leave it visible to kill(pid, 0) forever, so a dead-but-unreaped process counts as gone; a live process still fails.
function isDead(pid) {
  if (!(pid > 0)) throw new Error(`isDead needs a real pid, got ${pid}`); // pid 0 would probe our own process group
  try { process.kill(pid, 0); } catch (error) { return error?.code === 'ESRCH'; }
  // Positive evidence only: the process must be reported in state Z (terminated, awaiting a reaper). Any ps failure,
  // empty output or running state keeps it alive, so a live orphan still fails the assertion.
  try { return /^Z/.test(execFileSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' }).trim()); }
  catch { return false; }
}
async function expectGone(pid) {
  for (let i = 0; i < 40; i++) { if (isDead(pid)) return; await new Promise((res) => setTimeout(res, 250)); }
  expect(isDead(pid)).toBe(true);
}

describe('runUnderAdmission — run ceiling counted from slot grant', () => {
  it('applies runCeilingMs as the exec timeout only after the slot is held, and reports 124 on ETIMEDOUT', async () => {
    const seen = [];
    const exec = (_c, o) => { seen.push({ timeout: o.timeout, held: heldSlots({ lockRoot, cap: 1 }).length }); throw Object.assign(new Error('t'), { code: 'ETIMEDOUT' }); };
    const r = await runUnderAdmission({ lockRoot, cap: 1, owner: 'A', command: 'x', runCeilingMs: 4321, exec, log: () => {}, now: () => T0, sleep: async () => {} });
    expect(seen).toEqual([{ timeout: 4321, held: 1 }]);
    expect(r.exitCode).toBe(124);
    expect(heldSlots({ lockRoot, cap: 1 })).toHaveLength(0);
  });
  it('the default exec kills the whole process group at the ceiling (no orphan), and a bypassed run is bounded too', async () => {
    const pidFile = join(lockRoot, 'pid');
    const started = Date.now();
    const r = await runUnderAdmission({ lockRoot, cap: 1, owner: 'G', command: `sleep 30 & echo $! > ${pidFile}; wait`, runCeilingMs: 400, log: () => {}, now: () => T0, sleep: async () => {} });
    expect(r.exitCode).toBe(124);
    expect(Date.now() - started).toBeLessThan(15_000);
    await expectGone(Number(readFileSync(pidFile, 'utf8')));
    const b = await runUnderAdmission({ lockRoot, cap: 1, owner: 'H', command: 'sleep 30', bypass: 'no-pool', runCeilingMs: 300, log: () => {} });
    expect(b.exitCode).toBe(124);
    const ok = await runUnderAdmission({ lockRoot, cap: 1, owner: 'I', command: 'exit 3', runCeilingMs: 5000, log: () => {}, now: () => T0, sleep: async () => {} });
    expect(ok.exitCode).toBe(3);
  });
  it('a files-kind run (inherited fast timeout) still kills descendants, and a SIGKILLed wrapper leaves no orphan', async () => {
    const pidFile = join(lockRoot, 'pid2');
    const r = await runUnderAdmission({ lockRoot, cap: 1, owner: 'F', command: `sleep 30 & echo $! > ${pidFile}; wait`, kind: 'files', env: { WE_HEAVY_ADMISSION_FAST_RUN_TIMEOUT_MS: '1000' }, runCeilingMs: 60_000, log: () => {}, now: () => T0, sleep: async () => {} });
    expect(r.exitCode).toBe(124);
    await expectGone(Number(readFileSync(pidFile, 'utf8')));
    // Wrapper killed with SIGKILL: no handler runs, the watchdog must reap the group.
    const pidFile3 = join(lockRoot, 'pid3');
    const url = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '../heavy-admission.mjs')).href;
    const wrapper = spawn(process.execPath, ['--input-type=module', '-e',
      `import{runUnderAdmission}from${JSON.stringify(url)};await runUnderAdmission({lockRoot:${JSON.stringify(lockRoot)},cap:1,owner:'W',command:${JSON.stringify(`sleep 60 & echo $! > ${pidFile3}; wait`)},runCeilingMs:60000,bypass:'no-pool',log:()=>{}});`], { stdio: ['ignore', 'ignore', 'inherit'] });
    // `echo $! > file` creates the file before it writes the pid: existsSync alone can read '' (Number('') === 0, and
    // kill(0, 0) hits our own group, so the "orphan" is never gone - the red main @ 93c579b93 shard-6 failure). Wait for a
    // real pid, and never let the wrapper be killed before the sleep exists.
    for (let i = 0; i < 300 && !(existsSync(pidFile3) && Number(readFileSync(pidFile3, 'utf8').trim()) > 0); i++) await new Promise((res) => setTimeout(res, 100));
    const orphan = Number(readFileSync(pidFile3, 'utf8').trim());
    expect(orphan).toBeGreaterThan(0);
    expect(isDead(orphan)).toBe(false); // the descendant must be alive now, or "gone" below proves nothing about the watchdog
    expect(wrapper.kill('SIGKILL')).toBe(true);
    await expectGone(orphan);
  }, 60_000);
  it('no runCeilingMs means no exec timeout; admittedArgv carries the flag only when asked', async () => {
    const seen = [];
    await runUnderAdmission({ lockRoot, cap: 1, owner: 'B', command: 'x', exec: (_c, o) => seen.push(o.timeout), now: () => T0, sleep: async () => {} });
    expect(seen).toEqual([undefined]);
    expect(admittedArgv('npx', ['v']).args.join(' ')).not.toContain('run-ceiling');
    expect(admittedArgv('npx', ['v'], { runCeilingMs: 900 }).args.slice(1, 4)).toEqual(['run', '--run-ceiling-ms=900', '--']);
  });
});
