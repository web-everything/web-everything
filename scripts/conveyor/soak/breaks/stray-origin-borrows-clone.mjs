/** PR #8372: a local origin must survive independently of the stray clone whose removal it proves. */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../../../..');

export default {
  id: 'stray-origin-borrows-clone',
  title: 'stray origin proof refuses borrowed or incomplete stores and parent repository discovery',
  card: 'we:PR#8372',
  fixedBy: { sha: 'HEAD', where: 'lane/we-lane-list-2-p2br1', paths: ['scripts/lib/origin-proof.mjs'] },
  fixPresent: { marker: 'standaloneObjects' },
  async run({ root = ROOT } = {}) {
    const { trackedBranchOnOrigin } = await import(pathToFileURL(join(root, 'scripts/lib/origin-proof.mjs')).href);
    const violations = [];
    for (const shape of ['shared', 'linked objects', 'parent discovery', 'shallow', 'partial', 'missing blob', 'linked refs']) {
      const fixture = mkdtempSync(join(tmpdir(), 'stray-origin-soak-'));
      const git = (...args) => execFileSync('git', args, { cwd: fixture, encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'], timeout: 20_000, maxBuffer: 2 * 1024 * 1024 }).trim();
      try {
        const clone = join(fixture, 'stray');
        git('init', '-q', '-b', 'main', clone);
        writeFileSync(join(clone, 'work.txt'), 'remembered main, held only by the stray\n');
        git('-C', clone, 'add', '.');
        git('-C', clone, '-c', 'user.name=fixture', '-c', 'user.email=fixture@example.com',
          '-c', 'commit.gpgsign=false', 'commit', '-qm', 'remembered main');
        const oldBlob = git('-C', clone, 'rev-parse', 'HEAD:work.txt');
        writeFileSync(join(clone, 'work.txt'), 'second version\n');
        git('-C', clone, '-c', 'user.name=fixture', '-c', 'user.email=fixture@example.com',
          '-c', 'commit.gpgsign=false', 'commit', '-qam', 'second version');
        const sha = git('-C', clone, 'rev-parse', 'HEAD');
        git('-C', clone, 'update-ref', 'refs/remotes/origin/main', sha);
        let address = join(fixture, 'copy.git');
        if (shape === 'shared') {
          git('clone', '-q', '--bare', '--shared', '--', clone, address);
        } else if (shape === 'linked objects') {
          git('clone', '-q', '--bare', '--no-local', '--', clone, address);
          renameSync(join(address, 'objects'), join(fixture, 'unused-objects'));
          symlinkSync(join(clone, '.git', 'objects'), join(address, 'objects'));
        } else if (shape === 'parent discovery') {
          const parent = join(fixture, 'parent');
          git('init', '-q', parent);
          address = join(parent, 'plain');
          mkdirSync(address);
          symlinkSync(clone, `${address}.git`);
        } else if (shape === 'shallow' || shape === 'partial') {
          if (shape === 'partial') git('-C', clone, 'config', 'uploadpack.allowFilter', 'true');
          git('clone', '-q', '--bare', shape === 'shallow' ? '--depth=1' : '--filter=blob:none',
            '--', pathToFileURL(clone).href, address);
        } else {
          git('clone', '-q', '--bare', '--no-hardlinks', '--', clone, address);
          if (shape === 'missing blob') {
            renameSync(join(address, 'objects', oldBlob.slice(0, 2), oldBlob.slice(2)), join(fixture, 'missing-blob'));
          } else {
            renameSync(join(address, 'refs'), join(fixture, 'unused-refs'));
            symlinkSync(join(clone, '.git', 'refs'), join(address, 'refs'));
          }
        }
        git('-C', clone, 'config', 'remote.origin.url', address);
        let refused = false;
        try { trackedBranchOnOrigin(clone, 'main'); }
        catch (error) { refused = /independently of this clone/.test(error.message); }
        if (!refused) violations.push(`${shape}: origin was accepted as independent`);
        if (!existsSync(clone) || git('-C', clone, 'cat-file', '-t', sha) !== 'commit') {
          violations.push(`${shape}: remembered commit did not stay`);
        }
      } finally { rmSync(fixture, { recursive: true, force: true }); }
    }
    return { violations };
  },
  judge(report) { return report.violations; },
};
