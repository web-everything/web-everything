// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import {
  acquireRead, releaseRead, acquireWrite, releaseWrite, inspectCloneLock, cloneLockDirs,
} from '../../../scripts/lib/daemon-clone-lock.mjs';
import { passDaemonReaderKey } from '../pass-daemon.mjs';

// The eleven processes live at 10:03 ET; configured but absent were the other two advisory sweeps.
const LIVE_PASSES = [
  'advisory-label-sweep-we', 'ci-red-recovery-watch-we', 'load-flake-reverify', 'pr-merge-watch',
  'lane-pool-health-watch-we', 'lane-pool-health-watch-frontierui', 'lane-pool-health-watch-plateau-app',
  'lease-reaper', 'parked-pr-conflict-watch-we', 'parked-pr-conflict-watch-frontierui',
  'parked-pr-conflict-watch-plateau-app',
];
const SHARED_KEY = 'reader:pass-daemon.mjs';
const roots = [];
let savedEnv;
beforeEach(() => {
  savedEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.startsWith('WE_DAEMON_CLONE_LOCK_')));
  for (const key of Object.keys(savedEnv)) delete process.env[key];
});
afterEach(() => {
  for (const key of Object.keys(process.env)) if (key.startsWith('WE_DAEMON_CLONE_LOCK_')) delete process.env[key];
  Object.assign(process.env, savedEnv);
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fixture() {
  const root = mkdtempSync(join(process.env.TMPDIR, 'pass-reader-key-'));
  roots.push(root);
  const clone = join(root, 'clone');
  mkdirSync(clone);
  let time = 1_000_000;
  const dead = new Set();
  const options = {
    lockRoot: join(root, 'locks'), readerPriorityAfter: 3, writerPriorityAfter: 1,
    writerPriorityMaxSkips: 2, writerClaimTtlMs: 60_000, writerWaitPriorityMs: 0,
    leaseMinutes: 10, probe: entry => dead.has(entry?.owner) ? 'dead' : 'alive',
  };
  const advance = ms => { time += ms; };
  const read = (owner, readerKey = owner, pid = 100) => acquireRead(clone, {
    ...options, owner, readerKey, pid, nowMs: time,
  });
  const write = (owner, extra = {}) => acquireWrite(clone, {
    ...options, owner, pid: 200, waitMs: 10_000, pollMs: 1000,
    now: () => time, sleep: async ms => advance(ms), ...extra,
  });
  return {
    clone, options, dead, read, write, advance, now: () => time,
    releaseRead: owner => releaseRead(clone, { ...options, owner }),
    releaseWrite: owner => releaseWrite(clone, { ...options, owner }),
    inspect: () => inspectCloneLock(clone, { ...options, nowMs: time }),
    // This ledger is a fixture sidecar, never a repository scan or a host lock.
    skips: () => JSON.parse(readFileSync(join(cloneLockDirs(clone, options.lockRoot).starvedRoot,
      '..', 'writer-priority-skips.json'), 'utf8')),
  };
}

describe('pass-daemon reader keys with the real clone lock', () => {
  it('eleven passes sharing pass-daemon.mjs: one refusal each does not make the draining writer yield', async () => {
    const drain = async keyFor => {
      const f = fixture();
      expect(f.read('in-flight').ok).toBe(true);
      let ticks = 0;
      const result = await f.write('job', { sleep: async ms => {
        f.advance(ms);
        ticks += 1;
        expect(ticks).toBe(1);
        for (const name of LIVE_PASSES) {
          expect(f.read(name, keyFor(name))).toMatchObject({ ok: false, reason: 'writer-active' });
        }
        f.releaseRead('in-flight');
      } });
      if (result.ok) f.releaseWrite('job');
      return result;
    };
    expect(await drain(() => SHARED_KEY)).toMatchObject({ ok: false, reason: 'reader-priority', starved: 11 });
    expect(await drain(passDaemonReaderKey)).toEqual({ ok: true });
  });

  it('a stuck writer still yields to one pass refused three times in a row', async () => {
    const f = fixture();
    const name = LIVE_PASSES[0], key = passDaemonReaderKey(name);
    expect(f.read('in-flight').ok).toBe(true);
    const result = await f.write('job', { sleep: async ms => {
      f.advance(ms);
      expect(f.read(name, key)).toMatchObject({ ok: false, reason: 'writer-active' });
    } });
    expect(result).toMatchObject({ ok: false, reason: 'reader-priority', heldBy: name, starved: 3 });
    expect(f.inspect().readers.map(entry => entry.owner)).toEqual(['in-flight']);
    expect(f.read(name, key)).toEqual({ ok: true });
  });

  it('no pass reads while the writer holds the clone, even after its skip budget is spent', async () => {
    const f = fixture();
    expect(await f.write('job')).toEqual({ ok: true });
    for (let attempt = 0; attempt < 4; attempt += 1) {
      for (const name of LIVE_PASSES) {
        const result = f.read(name, passDaemonReaderKey(name));
        expect(result.ok).toBe(false);
        expect(['writer-active', 'writer-priority']).toContain(result.reason);
      }
    }
    expect(f.inspect()).toMatchObject({ writerLive: true, readers: [] });
    f.releaseWrite('job');
  });

  it('each pass has its own two writer-priority skips; these do not count as reader refusals', async () => {
    const f = fixture();
    expect(f.read('in-flight').ok).toBe(true);
    expect(await f.write('job', { waitMs: 0 })).toMatchObject({ ok: false, reason: 'tick-in-progress' });
    f.releaseRead('in-flight');
    const [a, b] = LIVE_PASSES;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      expect(f.read(a, passDaemonReaderKey(a))).toMatchObject({ ok: false, reason: 'writer-priority' });
    }
    expect(f.read(b, passDaemonReaderKey(b))).toMatchObject({ ok: false, reason: 'writer-priority' });
    expect(f.inspect().starved).toEqual([]);
    expect(f.skips()).toEqual({ [passDaemonReaderKey(a)]: 2, [passDaemonReaderKey(b)]: 1 });
    expect(f.read(a, passDaemonReaderKey(a))).toEqual({ ok: true });
    expect(f.skips()).toEqual({ [passDaemonReaderKey(b)]: 1 });
  });

  it('a successful read resets only that pass\'s counts', async () => {
    const f = fixture();
    const [a, b] = LIVE_PASSES;
    expect(await f.write('job')).toEqual({ ok: true });
    for (const name of [a, b]) {
      for (let count = 1; count <= 2; count += 1) {
        expect(f.read(name, passDaemonReaderKey(name))).toMatchObject({ reason: 'writer-active', starved: count });
      }
    }
    f.releaseWrite('job');
    expect(f.read(a, passDaemonReaderKey(a))).toEqual({ ok: true });
    expect(f.inspect().starved).toEqual([expect.objectContaining({ readerKey: passDaemonReaderKey(b), count: 2 })]);
    expect(f.skips()).toEqual({ [passDaemonReaderKey(b)]: 2 });
  });

  it('a restart under a new pid keeps the pass\'s count', async () => {
    const f = fixture();
    const key = passDaemonReaderKey(LIVE_PASSES[0]);
    expect(f.read('in-flight').ok).toBe(true);
    let attempts = 0;
    const result = await f.write('job', { sleep: async ms => {
      f.advance(ms);
      attempts += 1;
      if (attempts === 3) f.dead.add('fixture:1');
      const pid = attempts < 3 ? 1 : 2;
      expect(f.read(`fixture:${pid}`, key, pid)).toMatchObject({ reason: 'writer-active', starved: attempts });
    } });
    expect(result).toMatchObject({ reason: 'reader-priority', heldBy: 'fixture:2', starved: 3 });
    expect(f.inspect().starved).toEqual([expect.objectContaining({ readerKey: key, owner: 'fixture:2', pid: 2, count: 3 })]);
  });

  it('mixed old and new keys, and stale records are reclaimed', async () => {
    const f = fixture();
    const key = passDaemonReaderKey(LIVE_PASSES[0]);
    expect(await f.write('seed')).toEqual({ ok: true });
    for (let count = 1; count <= 3; count += 1) {
      expect(f.read('old-pid', SHARED_KEY)).toMatchObject({ reason: 'writer-active', starved: count });
    }
    for (let count = 1; count <= 2; count += 1) {
      expect(f.read('new-pid', key)).toMatchObject({ reason: 'writer-active', starved: count });
    }
    f.releaseWrite('seed');
    expect(await f.write('job-1')).toMatchObject({ reason: 'reader-priority', heldBy: 'old-pid' });
    f.dead.add('old-pid');
    expect(await f.write('job-2')).toEqual({ ok: true });
    expect(f.inspect().starved).toEqual([expect.objectContaining({ readerKey: key, count: 2 })]);
    // The still-live new process can accumulate its own priority record under the new key.
    expect(f.read('new-pid', key)).toMatchObject({ reason: 'writer-active', starved: 3 });
    f.releaseWrite('job-2');
    expect(await f.write('job-3')).toMatchObject({ reason: 'reader-priority', heldBy: 'new-pid' });
    f.dead.add('new-pid');
    expect(await f.write('job-4')).toEqual({ ok: true });
    expect(f.inspect().starved).toEqual([]);
    f.releaseWrite('job-4');
  });

  it('expired per-pass refusal records do not hold a later writer', async () => {
    const f = fixture();
    expect(await f.write('seed')).toEqual({ ok: true });
    for (let count = 1; count <= 3; count += 1) {
      expect(f.read('pass', passDaemonReaderKey(LIVE_PASSES[0]))).toMatchObject({ starved: count });
    }
    f.releaseWrite('seed');
    f.advance(10 * 60_000 + 1);
    expect(await f.write('later-job')).toEqual({ ok: true });
    expect(f.inspect().starved).toEqual([]);
    f.releaseWrite('later-job');
  });

  it('repeated adoption with recurring readers and a fresh writer per job', async () => {
    const simulate = async keyFor => {
      const f = fixture();
      const start = f.now();
      const due = LIVE_PASSES.map((_, i) => start + i * 1000);
      const results = [];
      const owners = [];
      const elapsed = [];
      const refusals = [];
      let active = {};
      const tick = () => {
        LIVE_PASSES.forEach((name, i) => {
          if (f.now() < due[i]) return;
          due[i] += 30_000;
          const result = f.read(name, keyFor(name), 100 + i);
          if (result.ok) f.releaseRead(name);
          else {
            expect(['writer-active', 'writer-priority']).toContain(result.reason);
            if (result.reason === 'writer-active') active[name] = (active[name] ?? 0) + 1;
          }
        });
      };
      for (let job = 0; job < 3; job += 1) {
        const owner = `detached-job:${200 + job}`;
        owners.push(owner);
        const drainStart = f.now();
        expect(f.read('in-flight').ok).toBe(true);
        // An earlier bounded attempt leaves an own claim. It expires during the 120s drain.
        expect(await f.write(owner, { pid: 200 + job, waitMs: 0 })).toMatchObject({ reason: 'tick-in-progress' });
        active = {};
        const result = await f.write(owner, {
          pid: 200 + job, waitMs: 600_000, pollMs: 1000, onBlocked: tick,
          sleep: async ms => {
            expect(ms).toBe(1000);
            f.advance(ms);
            if (f.now() - drainStart >= 120_000) f.releaseRead('in-flight');
            else tick();
          },
        });
        results.push(result);
        elapsed.push(f.now() - drainStart);
        refusals.push({ ...active });
        if (!result.ok) break; // Shared-key control reproduces the refusal; no simulated adoption follows it.
        f.releaseWrite(owner);
        // Normal scheduled ticks between jobs clear each pass's own records and skip budget.
        for (let ms = 0; ms < 30_000; ms += 1000) { tick(); f.advance(1000); }
        expect(f.inspect().starved).toEqual([]);
      }
      return { results, owners, elapsed, refusals };
    };
    const control = await simulate(() => SHARED_KEY);
    expect(control.results.some(result => result.reason === 'reader-priority')).toBe(true);
    const perPass = await simulate(passDaemonReaderKey);
    expect(perPass.results).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    expect(new Set(perPass.owners).size).toBe(3);
    expect(perPass.elapsed).toEqual([120_000, 120_000, 120_000]);
    for (const counts of perPass.refusals) {
      expect(Object.keys(counts)).toHaveLength(11);
      for (const count of Object.values(counts)) expect(count).toBeLessThanOrEqual(2);
    }
  });

  it('an effective own writer claim suppresses reader priority even with three pass refusals', async () => {
    const f = fixture();
    const name = LIVE_PASSES[0], key = passDaemonReaderKey(name);
    expect(f.read('in-flight').ok).toBe(true);
    const yielded = await f.write('job', { sleep: async ms => {
      f.advance(ms);
      expect(f.read(name, key)).toMatchObject({ reason: 'writer-active' });
    } });
    expect(yielded).toMatchObject({ reason: 'reader-priority', starved: 3 });
    expect(f.inspect().writerClaim).toMatchObject({ owner: 'job', count: 1 });
    expect(await f.write('job', { waitMs: 0 })).toMatchObject({ ok: false, reason: 'tick-in-progress' });
    expect(f.inspect().starved[0]).toMatchObject({ readerKey: key, count: 3 });
    f.releaseRead('in-flight');
    expect(await f.write('job')).toEqual({ ok: true });
    f.releaseWrite('job');
  });
});
