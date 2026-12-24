import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { leasePool } from './lease-keeps-while-renewed.mjs';
import { readGit } from '../../../lib/proc-read.mjs';

export default {
  id: 'lane-removal-release-failure',
  title: 'lane removal finishes deletion and unmapping after a post-rename mutation-lock release fault',
  card: 'PR-7939',
  fixedBy: { sha: 'lane-removal-release-failure', where: 'working-tree', paths: ['scripts/lane-pool.mjs'] },
  fixPresent: { marker: 'moveClaimedLaneToTrash' },
  run() {
    return ['trim', 'remove'].map((command) => {
      const pool = leasePool();
      try {
        const root = dirname(pool.dir);
        const next = join(root, 'lane-2');
        const env = { ...pool.env, HOME: pool.base, TMPDIR: pool.base, WE_UNDER_TEST: '1',
          GIT_ALLOW_PROTOCOL: 'file', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', WE_TELEMETRY: '0' };
        readGit(['clone', '-q', pool.origin, next], { cwd: pool.base, env, timeout: 10_000, maxBuffer: 1024 * 1024 });
        const registry = join(pool.reference, '.claude', 'lane-ports.json');
        mkdirSync(join(pool.reference, '.claude'), { recursive: true });
        const unrelated = { lane: 1, repo: 'other-pool' };
        writeFileSync(registry, JSON.stringify({ first: { lane: 1, repo: 'keep' }, second: { lane: 2, repo: 'keep' }, unrelated }));
        // Fail on the first moved lane, leaving another lane that the batch must still finish.
        const first = command === 'trim' ? 2 : 1;
        const lock = join(root, `.lane-${first}.lease-mutation-lock`);
        const lane = join(root, `lane-${first}`);
        const preload = join(pool.base, 'release-fault.mjs');
        writeFileSync(preload, `import fs from 'node:fs'; import { syncBuiltinESMExports } from 'node:module';
          const rename = fs.renameSync;
          fs.renameSync = (from, to) => {
            if (String(from) === ${JSON.stringify(lock)} && String(to).startsWith(${JSON.stringify(`${lock}.released-`)})
              && !fs.existsSync(${JSON.stringify(lane)})) throw Error('post-rename release fault');
            return rename(from, to);
          }; syncBuiltinESMExports();`);
        const args = command === 'trim' ? ['--max=0', '--json'] : ['--all'];
        const result = spawnSync(process.execPath, ['--import', preload, pool.script, command, ...pool.args, ...args], {
          cwd: pool.reference, env, encoding: 'utf8', timeout: 30_000, maxBuffer: 1024 * 1024,
        });
        let removed = null;
        if (command === 'trim') { try { removed = JSON.parse(result.stdout).removed; } catch { /* an aborted batch emits no report */ } }
        return { command, status: result.status, signal: result.signal, error: result.error?.message,
          lanesRemain: [pool.dir, next].some(existsSync),
          trash: readdirSync(root).filter((name) => /^\.(trash|kept)-/.test(name)),
          mappings: JSON.parse(readFileSync(registry, 'utf8')),
          lockRemains: existsSync(lock), removed,
          faultReported: result.stderr.includes('lease mutation lock release failed') };
      } finally { pool.close(); }
    });
  },
  judge(reports) {
    if (!Array.isArray(reports) || reports.length !== 2
      || reports[0].command !== 'trim' || reports[1].command !== 'remove') return ['incomplete removal command matrix'];
    return reports.flatMap((r) => {
      const issues = [];
      if (r.status !== 1 || r.signal !== null || r.error || !r.faultReported || !r.lockRemains) issues.push(`${r.command}: release failure was not reported with exit 1`);
      if (r.lanesRemain || r.trash.length) issues.push(`${r.command}: release failure interrupted deletion or later removals`);
      if (JSON.stringify(r.mappings) !== JSON.stringify({ unrelated: { lane: 1, repo: 'other-pool' } })) issues.push(`${r.command}: removed lanes remained mapped or unrelated mapping changed`);
      if (r.command === 'trim' && JSON.stringify(r.removed) !== '[1,2]') issues.push('trim: completed JSON report missing');
      return issues;
    });
  },
};
