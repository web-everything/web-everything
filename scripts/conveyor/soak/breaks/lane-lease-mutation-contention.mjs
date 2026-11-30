import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { leasePool } from './lease-keeps-while-renewed.mjs';
import { readGit } from '../../../lib/proc-read.mjs';

export default {
  id: 'lane-lease-mutation-contention',
  title: 'lane acquisition skips a busy mutex and retries post-action reaper contention',
  card: 'PR-7705',
  fixedBy: { sha: 'lane-lease-mutation-contention', where: 'working-tree', paths: ['scripts/lane-pool.mjs', 'scripts/lib/lane-lease.mjs', 'scripts/lib/lane-lease-io.mjs'] },
  fixPresent: root => readFileSync(join(root, 'scripts/lane-pool.mjs'), 'utf8').includes("e.code === 'ENOENT' || e.code === 'ELEASEMUTATIONLOCKED'")
    && readFileSync(join(root, 'scripts/lib/lane-lease-io.mjs'), 'utf8').includes('ELEASEMUTATIONRELEASE'),
  run() {
    const pool = leasePool();
    const env = { ...pool.env, GIT_ALLOW_PROTOCOL: 'file', WE_TELEMETRY: '0' };
    const next = join(dirname(pool.dir), 'lane-2');
    try {
      readGit(['clone', '-q', pool.origin, next], { cwd: pool.base, env, timeout: 10_000, maxBuffer: 1024 * 1024 });
      mkdirSync(join(dirname(pool.dir), '.lane-1.lease-mutation-lock'));
      const run = (command, args, preloads = []) => {
        const r = spawnSync(process.execPath, [...preloads, pool.script, command, ...pool.args, `--repo=${pool.reference}`, ...args], {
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
      const trimPreserved = existsSync(pool.marker) && readFileSync(pool.marker, 'utf8') === stale;
      rmSync(join(dirname(pool.dir), '.lane-1.lease-mutation-lock'), { recursive: true });
      rmSync(pool.marker);
      // Inject the delayed owner's check after the real CLI has written its exclusive claim.
      // Clear it on the next attempt, without timers inside the synchronous mutator.
      const observed = join(pool.base, 'post-action-reaper.json');
      const reaperHook = (session, persistent = false) => `import fs from 'node:fs'; import { syncBuiltinESMExports } from 'node:module';
        const mkdir = fs.mkdirSync; let attempts = 0;
        fs.mkdirSync = (path, ...args) => {
          if (String(path).endsWith('/.reaping') && fs.existsSync(${JSON.stringify(pool.marker)})
            && JSON.parse(fs.readFileSync(${JSON.stringify(pool.marker)}, 'utf8')).session === ${JSON.stringify(session)}) {
            if (++attempts === 1) {
              fs.writeFileSync(${JSON.stringify(observed)}, fs.readFileSync(${JSON.stringify(pool.marker)}, 'utf8'));
              mkdir(path);
            } ${persistent ? '' : 'else if (attempts === 2) fs.rmdirSync(path);'}
          }
          return mkdir(path, ...args);
        }; syncBuiltinESMExports();`;
      const postAction = run('acquire', ['--session=post-action', '--no-reset', '--no-reap', '--no-free-list', '--wait-ms=0'],
        [`--import=data:text/javascript,${encodeURIComponent(reaperHook('post-action'))}`]);
      const claimed = existsSync(observed) ? readFileSync(observed, 'utf8') : null;
      const postActionPreserved = claimed !== null && readFileSync(pool.marker, 'utf8') === claimed;
      const postActionUnlocked = !existsSync(join(dirname(pool.dir), '.lane-1.lease-mutation-lock'));
      const subsequentRelease = run('release', ['--lane=1', '--session=post-action']);
      const freeNext = run('release', ['--lane=2', '--session=taker']);
      // Reach the stale-takeover branch too: its first exclusive write legitimately hits EEXIST.
      writeFileSync(pool.marker, stale);
      const persistent = run('acquire', ['--session=persistent', '--no-reset', '--no-reap', '--no-free-list', '--wait-ms=0'],
        [`--import=data:text/javascript,${encodeURIComponent(reaperHook('persistent', true))}`]);
      const persistentPreserved = JSON.parse(readFileSync(pool.marker, 'utf8')).session === 'persistent';
      const nextStillFree = !existsSync(join(next, '.git/.lane-lease'));
      return { acquire, release, trim, next, releasePreserved, trimPreserved, postAction,
        postActionPreserved, postActionUnlocked, subsequentRelease, freeNext, persistent,
        persistentPreserved, nextStillFree, lane: pool.dir };
    } finally { pool.close(); }
  },
  judge(r) {
    const issues = [];
    if (r.acquire?.status !== 0 || r.acquire?.stdout?.trim() !== r.next) issues.push('auto-pick failed to acquire the next lane');
    if (r.release?.status !== 1 || !r.releasePreserved) issues.push('release failed to refuse contention with the marker intact');
    if (r.trim?.status !== 0 || !r.trimPreserved) issues.push('trim failed to keep the contended lane');
    if (r.postAction?.status !== 0 || r.postAction.stdout?.trim() !== r.lane || !r.postActionPreserved
      || !r.postActionUnlocked || r.subsequentRelease?.status !== 0) issues.push('post-action reaper contention orphaned a successful lane claim');
    if (r.freeNext?.status !== 0 || r.persistent?.status !== 1 || !r.persistentPreserved || !r.nextStillFree
      || !/action may already be applied; inspect/.test(r.persistent?.stderr ?? '')) issues.push('persistent release failure was mistaken for pre-action contention');
    for (const result of [r.acquire, r.release, r.trim, r.postAction, r.subsequentRelease, r.freeNext, r.persistent]) {
      if (!result || result.signal !== null || result.error || /ELEASEMUTATIONLOCKED|at lockLaneLeaseMutation/.test(result.stderr)) issues.push('command crashed on contention');
    }
    return issues;
  },
};
