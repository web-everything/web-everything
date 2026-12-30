/** PR #8170: every direct clone in a pool must own its Git directory, regardless of its name. */
import { readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

const REPO_ROOT = resolve(fileURLToPath(import.meta.url), '../../../../..');
const guardSource = (root) => readFileSync(join(root, 'scripts/lane-pool.mjs'), 'utf8')
  .match(/function foreignGitDir\([^]*?\n\}/)?.[0];

export default {
  id: 'pool-clone-foreign-git-dir',
  title: 'pool clones refuse foreign Git directories by position rather than name',
  card: 'we:PR#8170',
  fixedBy: { sha: 'HEAD', where: 'lane/we-lane-followups-2', paths: ['scripts/lane-pool.mjs'] },
  fixPresent: { marker: 'foreignGitDir' },
  async run({ root = REPO_ROOT } = {}) {
    const source = guardSource(root);
    if (!source) throw Error('missing foreignGitDir');
    const poolRoot = resolve('/fixture/pools');
    const violations = [];
    for (const name of ['lane-1', 'frontierui', 'plateau-app', 'future-sibling']) {
      for (const shape of ['own', 'absent', 'commondir', 'symlink', 'gitfile', 'unreadable']) {
        const dir = join(poolRoot, 'web-everything', name);
        const guard = runInNewContext(`(${source})`, {
          dirname, basename, join, POOL_ROOT: poolRoot,
          SIBLING_REPO_NAMES: ['frontierui', 'plateau-app'],
          lstatSync(path) {
            if (path.endsWith('/.git') && shape === 'unreadable') throw Object.assign(Error('denied'), { code: 'EACCES' });
            if (path.endsWith('/.git') && shape !== 'absent') return { isDirectory: () => !['symlink', 'gitfile'].includes(shape) };
            if (path.endsWith('/.git/commondir') && shape === 'commondir') return { isDirectory: () => false };
            throw Object.assign(Error('absent'), { code: 'ENOENT' });
          },
        });
        const expected = !['own', 'absent'].includes(shape);
        if (guard(dir) !== expected) violations.push(`${name}: ${shape} classified incorrectly`);
        // The guard must not treat primary checkouts or nested working folders as pool clones.
        for (const outside of [undefined, join(poolRoot, name), join(dir, 'nested'), resolve('/fixture/primary', name)]) {
          if (guard(outside)) violations.push(`${name}: non-pool position refused`);
        }
      }
    }
    // A daemon's rebuild candidate beside the lanes is a linked worktree by design; only that exact name form is.
    for (const [name, expected] of [['.candidate-abc123', false], ['.candidate-', true], ['candidate-abc123', true], ['lane-1.candidate-x', true]]) {
      const guard = runInNewContext(`(${source})`, {
        dirname, basename, join, POOL_ROOT: poolRoot, lstatSync: () => ({ isDirectory: () => false }),
      });
      if (guard(join(poolRoot, 'web-everything', name)) !== expected) violations.push(`${name}: linked worktree classified incorrectly`);
    }
    return { violations };
  },
  judge(report) { return report.violations; },
};
