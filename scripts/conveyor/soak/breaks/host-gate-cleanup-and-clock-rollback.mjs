/** PR #7865: exercise cleanup refusal and rollback through the gate and production ownership source. */
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, statSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runGate } from '../../../operations/daemon-host-gate.mjs';
import { createOwnerCache, OWNER_CACHE_TTL_MS as TTL } from '../../../lib/daemon-host-owner-cache.mjs';
import { createGitHubOwnershipSource, resolveHostRole } from '../../../lib/daemon-host-guard.mjs';

const SELF = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const WALL = 1_800_000_000_000;
const pending = () => new Promise(() => {});
function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}
async function bounded(promise) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('host gate scenario timed out')), 3000);
    })]);
  } finally { clearTimeout(timer); }
}

export default {
  id: 'host-gate-cleanup-and-clock-rollback',
  title: 'cleanup denial cannot crash the gate and wall rollback cannot retain a revoked owner',
  card: 'PR #7865 findings 1 and 2',
  fixedBy: { sha: 'HEAD', where: 'lane/gh-points-relief-code-r2-1',
    paths: ['scripts/operations/daemon-host-gate.mjs', 'scripts/lib/daemon-host-owner-cache.mjs'] },
  // This feature marker requires the scenario to pass on every tree carrying the owner cache.
  fixPresent: { marker: 'createOwnerCache' },
  async run() {
    const home = mkdtempSync(join(tmpdir(), 'host-gate-rollback-'));
    const violations = [], observations = [];
    try {
      const ready = deferred(), child = new EventEmitter(), signals = new EventEmitter();
      child.pid = 900001;
      const markerPath = join(home, 'denied.json');
      const denied = runGate({ cmd: 'fixture', args: [] }, {
        thisHost: SELF, markerPath, maxPolls: 1, processSignals: signals,
        source: { readOwner: async () => ({ host: SELF, version: 'file' }) },
        spawn: () => child, watchSleep: () => { ready.resolve(); return pending(); },
        sleep: pending, log() {},
        killGroup: () => { throw Object.assign(new Error('zombie-group-denied'), { code: 'EPERM' }); },
      });
      await bounded(ready.promise);
      try {
        child.emit('exit', 0, null);
        const code = await bounded(denied);
        observations.push({ cleanupCode: code, markerRetained: existsSync(markerPath) });
        if (code !== 1 || !existsSync(markerPath) || signals.eventNames().length) violations.push('cleanup refusal did not settle closed with its marker retained');
      } catch (error) { violations.push(`child exit handler threw: ${error.message}`); }

      // More gates than the attempt budget must remain active with a healthy API
      // even when a restarted reader encounters evidence an hour in the future.
      {
        let wall = WALL + 3_600_000, mono = 0;
        const opts = { home: join(home, 'healthy-host'), thisHost: SELF, uid: statSync(home).uid,
          wallNow: () => wall, clock: () => mono, sleep: async (ms) => { mono += ms; }, log() {} };
        const makeSource = () => createGitHubOwnershipSource({ cache: createOwnerCache(opts), wallNow: opts.wallNow,
          ghApi: async (path) => ({ ok: true, status: 200, body: path.includes('/git/ref/')
            ? { object: { type: 'commit', sha: 'a'.repeat(40) } }
            : { type: 'file', encoding: 'base64', content: Buffer.from(SELF).toString('base64') } }) });
        await makeSource().readOwner({ deadline: mono + 31_000, clock: opts.clock });
        wall = WALL;
        const sources = Array.from({ length: 18 }, makeSource);
        for (let window = 0; window < 3; window++) {
          let active = 0;
          for (const source of sources) {
            const role = await resolveHostRole({ thisHost: SELF, source, mode: 'cache', clock: opts.clock });
            if (role.role === 'active') active++;
          }
          observations.push({ futureGenerationWindow: window, active, readers: sources.length });
          if (active !== sources.length) violations.push(`future generation refused ${sources.length - active} healthy gates in window ${window}`);
          wall += TTL; mono += TTL;
        }
      }

      for (const offline of [false, true]) {
        let wall = WALL, mono = 0, owner = SELF, unavailable = false, refs = 0;
        const wallNow = () => wall, clock = () => mono;
        const cache = createOwnerCache({ home, thisHost: SELF, wallNow, clock, uid: statSync(home).uid, log() {},
          sleep: async (ms) => { wall += ms; mono += ms; } });
        const source = createGitHubOwnershipSource({ cache, wallNow, ghApi: async (path) => {
          if (unavailable) throw new Error('offline-after-rollback');
          if (path.includes('/git/ref/')) refs++;
          return { ok: true, status: 200, body: path.includes('/git/ref/')
            ? { object: { type: 'commit', sha: (owner === SELF ? 'a' : 'b').repeat(40) } }
            : { type: 'file', encoding: 'base64', content: Buffer.from(owner).toString('base64') } };
        } });
        const read = () => source.readOwner({ deadline: mono + 31_000, clock });
        // Separate windows keep each case's reservations independent.
        if (offline) wall += 10 * TTL;
        const baseline = wall;
        await read();
        const runningChild = new EventEmitter(); runningChild.pid = 900002;
        const scheduled = deferred(), wake = deferred(), rescheduled = deferred();
        let waits = 0, alive = true, revokedAt = null;
        const run = runGate({ cmd: 'fixture', args: [] }, {
          thisHost: SELF, markerPath: join(home, `rollback-${offline}.json`), source,
          clock, wallNow, maxPolls: 1, processSignals: new EventEmitter(), log() {}, sleep: pending,
          spawn: () => runningChild,
          watchSleep: () => {
            if (++waits === 1) { scheduled.resolve(); return wake.promise; }
            rescheduled.resolve(); return pending();
          },
          killGroup: (_pid, sig) => {
            if (!alive) throw Object.assign(new Error('gone'), { code: 'ESRCH' });
            if (sig === 0) return;
            alive = false; revokedAt = mono;
            queueMicrotask(() => runningChild.emit('exit', null, sig));
          },
        });
        await bounded(scheduled.promise);
        owner = OTHER; wall += TTL; mono += TTL;
        await read(); // A newer generation records the revoked owner.
        const flip = mono, before = refs;
        wall = baseline + 1; unavailable = offline;
        mono += TTL; wake.resolve();
        const result = await bounded(Promise.race([run.then((code) => ({ code })), rescheduled.promise.then(() => ({ stillActive: true }))]));
        observations.push({ offline, ...result, liveRefs: refs - before, revokedAfter: revokedAt === null ? null : revokedAt - flip });
        if (result.stillActive || alive || revokedAt - flip > 84_000) violations.push(`rollback kept revoked daemon active (offline=${offline})`);
        if (!offline && refs === before) violations.push('rollback did not revalidate the owner live');
        if (result.stillActive) { runningChild.emit('exit', 1, null); await bounded(run); }
      }
    } catch (error) { violations.push(`scenario failed: ${error.message}`); }
    finally { rmSync(home, { recursive: true, force: true }); }
    return { violations, observations };
  },
  judge: (report) => report.violations,
};
