/** PR #7932: durable queued verify jobs must wait for disk admission during boot and tick recovery. */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL, URL as NodeURL } from 'node:url';

const DAEMON = 'skills-src/conveyor/verify-daemon.mjs';
const ROOT = fileURLToPath(new NodeURL('../../../../', import.meta.url));

export default {
  id: 'verify-recovery-disk-floor',
  title: 'durable verify recovery holds queued and retried jobs until the disk floor clears',
  card: 'PR #7932 red-team send-back item 1',
  fixedBy: { sha: 'pending', where: 'lane/disk-floor-stops-starts.w-1', paths: [DAEMON] },
  fixPresent: { marker: 'reattachVerifyGateJobs' },
  async run({ log, sourceRoot = process.env.SOAK_TREE_ROOT || ROOT } = {}) {
    const load = path => import(pathToFileURL(join(sourceRoot, path)).href);
    const { wireGateJobs, buildCliDaemonEffects } = await load(DAEMON);
    const { createVerifyGateJobs, VERIFY_GATE_JOB_KIND } = await load('scripts/conveyor/verify-gate-job.mjs');
    const { createJobStore, enqueueJob, reattachTick } = await load('scripts/lib/daemon-jobs-runtime.mjs');
    const { markClaimed, markRequeued, markSucceeded } = await load('scripts/lib/daemon-jobs.mjs');
    const { diskFloorAdmission, createDiskFloorMemory } = await load('scripts/lib/disk-floor.mjs');
    const violations = [];
    for (const rollback of [false, true]) {
      const root = mkdtempSync(join(tmpdir(), 'verify-recovery-floor-'));
      try {
        const store = createJobStore(join(root, 'jobs'));
        mkdirSync(store.dir, { recursive: true });
        const queued = enqueueJob({ store, kindDef: VERIFY_GATE_JOB_KIND, codeSha: 'fixture',
          input: { pool: 'fixture', lane: 1, dir: join(root, 'lane-1'), headSha: 'head', runId: 'queued' } });
        const retry = enqueueJob({ store, kindDef: VERIFY_GATE_JOB_KIND, codeSha: 'fixture',
          input: { pool: 'fixture', lane: 2, dir: join(root, 'lane-2'), headSha: 'head', runId: 'retry' } });
        const at = new Date().toISOString();
        store.update(retry.id, r => markRequeued(markClaimed(r, { at, handle: 'fixture:77:start', host: 'fixture', pid: 77, procStart: 'start' }),
          { at, now: Date.now() - 60_000, reason: 'recovered dead supervisor', backoffBaseMs: 0 }));
        const launches = [];
        let free = 1;
        let nowMs = Date.now();
        const memory = createDiskFloorMemory();
        const diskFloor = () => diskFloorAdmission({ env: { WE_DISK_FLOOR_STATE_DIR: root }, memory,
          settings: () => ({ enabled: true, minFreeGib: 60, resumeFreeGib: 65 }), nowMs: (nowMs += 60_000),
          read: () => { if (free === null) throw Error('df unreadable'); return free; }, log: () => {} });
        // Always replace process launch, including on the pre-fix tree where wireGateJobs ignores its third argument.
        const reattach = options => reattachTick({ ...options, probe: () => 'alive',
          launch: options.launch ?? (({ store, id }) => {
            launches.push(id);
            return store.update(id, r => markClaimed(r, { at, handle: 'fixture:88:start', host: 'fixture', pid: 88, procStart: 'start' }));
          }) });
        const { gateJobs, gateAsJob } = wireGateJobs(rollback ? { WE_VERIFY_GATE_AS_JOB: '0' } : {},
          options => createVerifyGateJobs({ ...options, reattach: options.reattach ?? reattach, store, snapshot: {}, evict: () => {}, probe: () => 'alive',
            pidExists: () => false, groupExists: () => false, scanLane: () => [], log: () => {} }),
          { diskFloor, reattach });
        const inFlight = new Map();
        await gateJobs.sync(inFlight); // main()'s boot recovery, before dispatch exists
        if (launches.length) violations.push(`rollback=${rollback}: boot launched jobs below the floor`);
        for (const record of store.list().records) {
          if (record.job.status !== 'queued') violations.push(`rollback=${rollback}: held job ${record.id} lost queued status`);
        }
        const effects = buildCliDaemonEffects({ gateJobs, gateAsJob, isDraining: () => false,
          runVerify: async () => ({ dispatched: [], deferred: [], failures: [] }), log: { error() {} } });
        for (const reading of [null, 62]) {
          free = reading;
          await effects.tickOnce();
          if (launches.length) violations.push(`rollback=${rollback}: recovery launched with free=${reading}`);
        }
        free = 65;
        await effects.tickOnce();
        const expected = rollback ? [] : [queued.id, retry.id];
        if (JSON.stringify([...launches].sort()) !== JSON.stringify(expected.sort())) violations.push(`rollback=${rollback}: cleared floor did not honor job mode`);
        await effects.tickOnce();
        if (launches.length !== expected.length) violations.push(`rollback=${rollback}: live supervisors were relaunched`);
        free = 1;
        await effects.tickOnce();
        if (!rollback && store.list().records.some(r => r.job.status !== 'running')) violations.push('disk pressure stopped live supervisors');
        if (launches.length !== expected.length) violations.push(`rollback=${rollback}: a renewed hold launched jobs`);
        if (!rollback) {
          store.update(queued.id, r => markSucceeded(r, { at }));
          await effects.tickOnce();
          if ([...effects.inFlight.values()].some(entry => entry.jobId === queued.id)) violations.push('disk hold blocked finished-job consumption');
        }
      } finally { rmSync(root, { recursive: true, force: true }); }
    }
    log?.(JSON.stringify({ violations }));
    return { violations };
  },
  judge: report => report.violations,
};
