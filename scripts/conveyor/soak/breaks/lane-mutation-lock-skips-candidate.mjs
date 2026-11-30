import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { readGit } from '../../../lib/proc-read.mjs';
import { leasePool } from './lease-keeps-while-renewed.mjs';

// Real local clones and the production CLI reproduce acquire fan-out meeting a held marker mutex.
export default {
  id: 'lane-mutation-lock-skips-candidate',
  title: 'auto-pick acquire skips a lane whose lease mutation mutex is held',
  card: '7705',
  fixedBy: { sha: 'PR-7705', where: 'lane/lane-pool-renew', paths: ['scripts/lane-pool.mjs', 'scripts/lib/lane-lease.mjs'] },
  fixPresent(root) {
    return readFileSync(join(root, 'scripts/lane-pool.mjs'), 'utf8')
      .includes("if (e.code === 'ELEASEMUTATIONLOCKED')");
  },
  async run() {
    const pool = leasePool();
    try {
      const second = join(dirname(pool.dir), 'lane-2');
      readGit(['clone', '-q', pool.origin, second], { cwd: pool.reference, env: pool.env });
      const lock = join(dirname(pool.dir), '.lane-1.lease-mutation-lock');
      mkdirSync(lock);
      const result = spawnSync(process.execPath, [pool.script, 'acquire', ...pool.args,
        `--repo=${pool.reference}`, '--session=soak-worker', '--no-reset', '--no-reap',
        '--no-free-list', '--hard-max=2', '--wait-ms=0'],
      { cwd: pool.reference, env: pool.env, encoding: 'utf8', timeout: 30_000, maxBuffer: 1024 * 1024 });
      return { code: result.status, signal: result.signal, error: result.error?.message ?? null,
        pickedSecond: result.stdout?.trim() === second, firstUnclaimed: !existsSync(pool.marker),
        lockPreserved: existsSync(lock), stackTrace: /at (?:tryClaimLane|lockLaneLeaseMutation)/.test(result.stderr || '') };
    } finally { pool.close(); }
  },
  judge(report) {
    return report.code === 0 && report.signal === null && report.error === null
      && report.pickedSecond === true && report.firstUnclaimed === true
      && report.lockPreserved === true && report.stackTrace === false
      ? [] : ['acquire failed to skip the lane with a held mutation mutex'];
  },
};
