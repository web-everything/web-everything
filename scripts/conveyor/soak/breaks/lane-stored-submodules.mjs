/** PR #8170: removal retains repositories stored after their submodule work trees are emptied. */
import { readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

const REPO_ROOT = resolve(fileURLToPath(import.meta.url), '../../../../..');

export default {
  id: 'lane-stored-submodules',
  title: 'lane removal preserves stored submodule repositories and unreadable module stores',
  card: 'we:PR#8170',
  fixedBy: { sha: 'HEAD', where: 'lane/we-lane-followups-2', paths: ['scripts/lane-pool.mjs'] },
  fixPresent: { marker: 'heldRepositoryReason' },
  async run({ root = REPO_ROOT } = {}) {
    const tool = readFileSync(join(root, 'scripts/lane-pool.mjs'), 'utf8');
    const source = tool.match(/function heldRepositoryReason\([^]*?\n\}/)?.[0];
    if (!source) throw new Error('missing heldRepositoryReason');
    const violations = [];
    const lane = resolve('/fixture/lane');
    for (const reserved of [false, true]) {
      for (const shape of ['absent', 'empty', 'populated', 'symlink', 'file', 'stat-error', 'open-error', 'read-error', 'close-error']) {
        let closed = false;
        let reads = 0;
        const guard = runInNewContext(`(${source})`, {
          join, relative, LANE_GIT_ENV: {},
          lstatSync(path) {
            if (path !== join(lane, '.git', 'modules')) throw new Error('unexpected stat path');
            if (shape === 'absent' || shape === 'stat-error') throw Object.assign(new Error(shape), { code: shape === 'absent' ? 'ENOENT' : 'EACCES' });
            return { isDirectory: () => !['symlink', 'file'].includes(shape) };
          },
          opendirSync(path) {
            if (path !== join(lane, '.git', 'modules')) throw new Error('unexpected directory path');
            if (shape === 'open-error') throw new Error('unreadable directory');
            return {
              readSync() {
                reads += 1;
                if (shape === 'read-error') throw new Error('unreadable entry');
                return shape === 'populated' ? { name: 'sub' } : null;
              },
              closeSync() { closed = true; if (shape === 'close-error') throw new Error('close failed'); },
            };
          },
          nestedRepositoryState: () => null, nestedRepositoryReason: () => null,
          existsSync: () => false, isReservedLease: () => reserved,
          realpathSync: path => path, findRepositories: () => [], leadsToOwnRecord: () => false,
        });
        const reason = guard(lane, reserved ? { reserved: true } : null);
        const keep = !['absent', 'empty'].includes(shape);
        if (Boolean(reason) !== keep) violations.push(`${shape}, reserved=${reserved}: incorrect retention`);
        if (keep && !String(reason).includes('submodule')) violations.push(`${shape}: missing retention explanation`);
        if (reads > 1) violations.push(`${shape}: directory read was not bounded`);
        if (reads && !closed) violations.push(`${shape}: directory handle not closed`);
      }
    }
    return { violations };
  },
  judge(report) { return report.violations; },
};
