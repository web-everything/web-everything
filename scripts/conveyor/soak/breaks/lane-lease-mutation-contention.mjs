import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { leasePool } from './lease-keeps-while-renewed.mjs';
import { readGit } from '../../../lib/proc-read.mjs';

export default {
  id: 'lane-lease-mutation-contention',
  title: 'lane acquisition skips a busy marker mutex and release/trim keep its lease',
  card: 'PR-7705',
  fixedBy: { sha: 'lane-lease-mutation-contention', where: 'working-tree', paths: ['scripts/lane-pool.mjs', 'scripts/lib/lane-lease.mjs', 'scripts/lib/lane-lease-io.mjs'] },
  fixPresent: root => readFileSync(join(root, 'scripts/lane-pool.mjs'), 'utf8').includes("e.code === 'ENOENT' || e.code === 'ELEASEMUTATIONLOCKED'"),
  run() {
    const pool = leasePool();
    const env = { ...pool.env, GIT_ALLOW_PROTOCOL: 'file', WE_TELEMETRY: '0' };
    const next = join(dirname(pool.dir), 'lane-2');
    try {
      readGit(['clone', '-q', pool.origin, next], { cwd: pool.base, env, timeout: 10_000, maxBuffer: 1024 * 1024 });
      mkdirSync(join(dirname(pool.dir), '.lane-1.lease-mutation-lock'));
      const run = (command, args) => {
        const r = spawnSync(process.execPath, [pool.script, command, ...pool.args, `--repo=${pool.reference}`, ...args], {
          cwd: pool.reference, env, encoding: 'utf8', timeout: 30_000, maxBuffer: 1024 * 1024,
        });
        return { status: r.status, signal: r.signal, stdout: r.stdout, stderr: r.stderr, error: r.error?.message };
      };
      const acquire = run('acquire', ['--session=taker', '--no-reset', '--no-reap', '--no-free-list', '--wait-ms=0']);
      const live = JSON.stringify({ session: 'holder', holder: 'holder', acquiredAt: new Date().toISOString(), ttlMinutes: 240 });
      writeFileSync(pool.marker, live);
      const release = run('release', ['--lane=1', '--session=holder']);
      const releasePreserved = readFileSync(pool.marker, 'utf8') === live;
      const stale = JSON.stringify({ session: 'holder', holder: 'holder', acquiredAt: '2020-01-01T00:00:00Z', ttlMinutes: 240 });
      writeFileSync(pool.marker, stale);
      const trim = run('trim', ['--max=0', '--json']);
      return { acquire, release, trim, next, releasePreserved,
        trimPreserved: existsSync(pool.marker) && readFileSync(pool.marker, 'utf8') === stale };
    } finally { pool.close(); }
  },
  judge(r) {
    const issues = [];
    if (r.acquire?.status !== 0 || r.acquire?.stdout?.trim() !== r.next) issues.push('auto-pick failed to acquire the next lane');
    if (r.release?.status !== 1 || !r.releasePreserved) issues.push('release failed to refuse contention with the marker intact');
    if (r.trim?.status !== 0 || !r.trimPreserved) issues.push('trim failed to keep the contended lane');
    for (const result of [r.acquire, r.release, r.trim]) {
      if (!result || result.signal !== null || result.error || /ELEASEMUTATIONLOCKED|at lockLaneLeaseMutation/.test(result.stderr)) issues.push('command crashed on contention');
    }
    return issues;
  },
};
