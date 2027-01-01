/** PR #8356: exercise removal and stale tracking refs through the real pool CLI in scratch repositories. */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withGhStub } from '../../../__tests__/fixtures/shared-git-fixture.mjs';

const REPO_ROOT = resolve(fileURLToPath(import.meta.url), '../../../../..');

export default {
  id: 'lane-removal-unsaved-work',
  title: 'remove and trim keep unsaved files, commits, tags and rewritten tracking refs',
  card: 'we:PR#8356',
  fixedBy: { sha: 'HEAD', where: 'lane/we-lane-list-p1c', paths: ['scripts/lane-pool.mjs'] },
  fixPresent: { marker: 'newWorkIn' },
  async run({ root = REPO_ROOT } = {}) {
    const base = realpathSync(mkdtempSync(join(tmpdir(), 'soak-lane-preserve-')));
    const origin = join(base, 'origin');
    const reference = join(base, 'reference');
    const lane = n => join(base, 'pool', 'preserve', `lane-${n}`);
    const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', timeout: 60_000, maxBuffer: 8 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    const commit = dir => git(dir, '-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'work');
    const run = (...args) => {
      const r = spawnSync(process.execPath, [join(root, 'scripts/lane-pool.mjs'), ...args, `--origin=${origin}`, `--reference=${reference}`,
        '--name=preserve', '--branch=main', '--no-install'], {
        cwd: root, encoding: 'utf8', timeout: 60_000,
        env: withGhStub({ ...process.env, LANE_POOL_ROOT: join(base, 'pool'), WE_LANE_SALVAGE_DIR: join(base, 'saves') }),
      });
      if (r.error || r.signal) throw Error(`pool CLI failed: ${r.error?.message || r.signal}`);
      return r;
    };
    const violations = [];
    try {
      git(base, 'init', '-q', '-b', 'main', origin);
      writeFileSync(join(origin, 'file.txt'), 'initial\n');
      git(origin, 'add', '.'); commit(origin);
      git(base, 'clone', '-q', origin, reference);
      const provision = run('provision', '--count=5');
      if (provision.status !== 0) throw Error(provision.stderr);
      writeFileSync(join(lane(1), 'file.txt'), 'unsaved\n');
      writeFileSync(join(lane(2), 'file.txt'), 'unpushed\n');
      git(lane(2), 'add', '.'); commit(lane(2));
      git(lane(3), '-c', 'user.name=test', '-c', 'user.email=test@example.com', 'tag', '-a', 'held', '-m', 'unsaved text');
      run('remove', '--lane=1'); run('remove', '--lane=2'); run('remove', '--lane=3');
      for (const n of [1, 2, 3]) if (!existsSync(lane(n))) violations.push(`remove lost unsaved work in lane-${n}`);
      git(origin, 'checkout', '-qb', 'topic');
      writeFileSync(join(origin, 'topic.txt'), 'old topic\n');
      git(origin, 'add', '.'); commit(origin);
      git(lane(4), 'fetch', '-q', 'origin');
      git(origin, 'checkout', '-q', 'main');
      git(origin, 'branch', '-D', 'topic');
      git(origin, 'checkout', '-qb', 'topic');
      writeFileSync(join(origin, 'replacement.txt'), 'new topic\n');
      git(origin, 'add', '.'); commit(origin);
      run('trim', '--max=0');
      if (!existsSync(lane(4))) violations.push('trim lost the old tracking ref after origin rewrote its branch');
      if (existsSync(lane(5))) violations.push('trim failed to remove the clean control lane');
      return { violations };
    } finally { rmSync(base, { recursive: true, force: true }); }
  },
  judge(report) { return report.violations; },
};
