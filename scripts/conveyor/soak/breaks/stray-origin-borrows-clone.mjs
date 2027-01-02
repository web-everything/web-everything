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
    // Each Git call is written out, so scripts/push-gate-allowlist.json can pin its command.
    const encoding = 'utf8', stdio = ['ignore', 'pipe', 'pipe'], timeout = 20_000, maxBuffer = 1024 * 1024;
    for (const shape of ['shared', 'linked objects', 'parent discovery', 'shallow', 'partial', 'missing blob', 'linked refs']) {
      const fixture = mkdtempSync(join(tmpdir(), 'stray-origin-soak-'));
      try {
        const clone = join(fixture, 'stray');
        execFileSync('git', ['init', '-q', '-b', 'main', clone], { cwd: fixture, encoding, stdio, timeout, maxBuffer });
        writeFileSync(join(clone, 'work.txt'), 'remembered main, held only by the stray\n');
        execFileSync('git', ['-C', clone, 'add', '.'], { cwd: fixture, encoding, stdio, timeout, maxBuffer });
        execFileSync('git', ['-C', clone, '-c', 'user.name=fixture', '-c', 'user.email=fixture@example.com', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'remembered main'], { cwd: fixture, encoding, stdio, timeout, maxBuffer });
        const oldBlob = execFileSync('git', ['-C', clone, 'rev-parse', 'HEAD:work.txt'], { cwd: fixture, encoding, stdio, timeout, maxBuffer }).trim();
        writeFileSync(join(clone, 'work.txt'), 'second version\n');
        execFileSync('git', ['-C', clone, '-c', 'user.name=fixture', '-c', 'user.email=fixture@example.com', '-c', 'commit.gpgsign=false', 'commit', '-qam', 'second version'], { cwd: fixture, encoding, stdio, timeout, maxBuffer });
        const sha = execFileSync('git', ['-C', clone, 'rev-parse', 'HEAD'], { cwd: fixture, encoding, stdio, timeout, maxBuffer }).trim();
        execFileSync('git', ['-C', clone, 'update-ref', 'refs/remotes/origin/main', sha], { cwd: fixture, encoding, stdio, timeout, maxBuffer });
        let address = join(fixture, 'copy.git');
        if (shape === 'shared') {
          execFileSync('git', ['clone', '-q', '--bare', '--shared', '--', clone, address], { cwd: fixture, encoding, stdio, timeout, maxBuffer });
        } else if (shape === 'linked objects') {
          execFileSync('git', ['clone', '-q', '--bare', '--no-local', '--', clone, address], { cwd: fixture, encoding, stdio, timeout, maxBuffer });
          renameSync(join(address, 'objects'), join(fixture, 'unused-objects'));
          symlinkSync(join(clone, '.git', 'objects'), join(address, 'objects'));
        } else if (shape === 'parent discovery') {
          const parent = join(fixture, 'parent');
          execFileSync('git', ['init', '-q', parent], { cwd: fixture, encoding, stdio, timeout, maxBuffer });
          address = join(parent, 'plain');
          mkdirSync(address);
          symlinkSync(clone, `${address}.git`);
        } else if (shape === 'shallow' || shape === 'partial') {
          if (shape === 'partial') execFileSync('git', ['-C', clone, 'config', 'uploadpack.allowFilter', 'true'], { cwd: fixture, encoding, stdio, timeout, maxBuffer });
          if (shape === 'shallow') execFileSync('git', ['clone', '-q', '--bare', '--depth=1', '--', pathToFileURL(clone).href, address], { cwd: fixture, encoding, stdio, timeout, maxBuffer });
          else execFileSync('git', ['clone', '-q', '--bare', '--filter=blob:none', '--', pathToFileURL(clone).href, address], { cwd: fixture, encoding, stdio, timeout, maxBuffer });
        } else {
          execFileSync('git', ['clone', '-q', '--bare', '--no-hardlinks', '--', clone, address], { cwd: fixture, encoding, stdio, timeout, maxBuffer });
          if (shape === 'missing blob') {
            renameSync(join(address, 'objects', oldBlob.slice(0, 2), oldBlob.slice(2)), join(fixture, 'missing-blob'));
          } else {
            renameSync(join(address, 'refs'), join(fixture, 'unused-refs'));
            symlinkSync(join(clone, '.git', 'refs'), join(address, 'refs'));
          }
        }
        execFileSync('git', ['-C', clone, 'config', 'remote.origin.url', address], { cwd: fixture, encoding, stdio, timeout, maxBuffer });
        let refused = false;
        try { trackedBranchOnOrigin(clone, 'main'); }
        catch (error) { refused = /independently of this clone/.test(error.message); }
        if (!refused) violations.push(`${shape}: origin was accepted as independent`);
        if (!existsSync(clone) || execFileSync('git', ['-C', clone, 'cat-file', '-t', sha], { cwd: fixture, encoding, stdio, timeout, maxBuffer }).trim() !== 'commit') {
          violations.push(`${shape}: remembered commit did not stay`);
        }
      } finally { rmSync(fixture, { recursive: true, force: true }); }
    }
    return { violations };
  },
  judge(report) { return report.violations; },
};
