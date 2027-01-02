/** PR #8170: every direct clone in a pool must own its Git directory, regardless of its name. */
import { readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

const REPO_ROOT = resolve(fileURLToPath(import.meta.url), '../../../../..');
// The guard together with the helper it asks, so both run as they stand in the tool.
const guardSource = (root) => {
  const tool = readFileSync(join(root, 'scripts/lane-pool.mjs'), 'utf8');
  const [guard, helper = ''] = ['foreignGitDir', 'leadsOut'].map((name) => tool.match(new RegExp(`function ${name}\\([^]*?\\n\\}`))?.[0]);
  return guard && `(() => { ${helper}\nreturn ${guard}; })()`;
};

// What the walk of a git folder reads besides the stand-ins of each case.
const walkGlobals = () => ({ sep: '/', flags: {}, WALKED_GIT_DIRS: new Set() });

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
      for (const shape of ['own', 'absent', 'commondir', 'symlink', 'gitfile', 'unreadable', 'linked folder']) {
        const dir = join(poolRoot, 'web-everything', name);
        const guard = runInNewContext(`(${source})`, {
          ...walkGlobals(), dirname, basename, join, POOL_ROOT: poolRoot,
          SIBLING_REPO_NAMES: ['frontierui', 'plateau-app'],
          lstatSync(path) {
            if (path === dir && shape === 'linked folder') return { isDirectory: () => false, isSymbolicLink: () => true };
            if (path.endsWith('/.git') && shape === 'unreadable') throw Object.assign(Error('denied'), { code: 'EACCES' });
            if (path.endsWith('/.git') && shape !== 'absent') return { isDirectory: () => !['symlink', 'gitfile'].includes(shape) };
            if (path.endsWith('/.git/commondir') && shape === 'commondir') return { isDirectory: () => false };
            throw Object.assign(Error('absent'), { code: 'ENOENT' });
          },
          readdirSync: () => [],
        });
        const expected = !['own', 'absent'].includes(shape);
        if (guard(dir) !== expected) violations.push(`${name}: ${shape} classified incorrectly`);
        // The guard must not treat primary checkouts or nested working folders as pool clones.
        for (const outside of [undefined, join(poolRoot, name), join(dir, 'nested'), resolve('/fixture/primary', name)]) {
          if (guard(outside)) violations.push(`${name}: non-pool position refused`);
        }
      }
    }
    // A link inside the clone's own git folder leads elsewhere just as well, and so may a folder that can be
    // entered but not listed. One that cannot be entered leads nowhere.
    const entry = (name, kind) => ({ name, isSymbolicLink: () => kind === 'link', isDirectory: () => kind === 'folder' });
    // Only directory reads: Git's canonical paths must be inspected to full depth even
    // when readdir reports another spelling resolved by the filesystem.
    for (const folder of ['refs', 'logs']) {
      const cases = [folder, folder.toUpperCase(), `filesystem-alias-${folder}`]
        .flatMap(spelling => [false, true].map(unreadable => ({ spelling, unreadable })));
      for (const { spelling, unreadable } of cases) {
        const dir = join(poolRoot, 'web-everything', 'lane-1');
        const own = join(dir, '.git');
        const visited = new Set();
        const canonical = join(own, folder);
        const leaf = join(canonical, 'nested', 'deep', 'leaf');
        const guard = runInNewContext(`(${source})`, {
          ...walkGlobals(), dirname, basename, join, POOL_ROOT: poolRoot, fsConstants: { X_OK: 1 }, accessSync() {},
          lstatSync(path) { if (path === own) return { isDirectory: () => true }; throw Object.assign(Error('absent'), { code: 'ENOENT' }); },
          readdirSync(path) {
            const normalized = path === join(own, spelling) || path.startsWith(`${join(own, spelling)}/`)
              ? canonical + path.slice(join(own, spelling).length) : path;
            visited.add(normalized);
            if (path === own) return [entry(spelling, 'folder')];
            if (normalized === canonical) return [entry('nested', 'folder')];
            if (normalized === join(canonical, 'nested')) return [entry('deep', 'folder')];
            if (normalized === join(canonical, 'nested', 'deep')) return [entry('leaf', 'folder')];
            if (normalized === leaf && unreadable) throw Object.assign(Error('denied'), { code: 'EACCES' });
            return [];
          },
        });
        if (guard(dir) !== unreadable) violations.push(`${spelling}: ${unreadable ? 'unreadable directory accepted' : 'ordinary directories refused'}`);
        if (!visited.has(leaf)) violations.push(`${spelling}: canonical ${folder} path not fully inspected`);
      }
    }
    for (const [at, expected] of [['', true], ['refs', true], ['refs/remotes/origin', true], ['logs/refs/heads', true], ['objects', true], ['modules/a', true], ['unlisted', true], ['shut', false]]) {
      const dir = join(poolRoot, 'web-everything', 'lane-1');
      const guard = runInNewContext(`(${source})`, {
        ...walkGlobals(), dirname, basename, join, POOL_ROOT: poolRoot, fsConstants: { X_OK: 1 },
        accessSync() { if (at === 'shut') throw Object.assign(Error('denied'), { code: 'EACCES' }); },
        lstatSync(path) { if (path.endsWith('/.git')) return { isDirectory: () => true }; throw Object.assign(Error('absent'), { code: 'ENOENT' }); },
        readdirSync(path) {
          const here = path.slice(join(dir, '.git').length + 1);
          if (here === at) { if (['unlisted', 'shut'].includes(at)) throw Object.assign(Error('denied'), { code: 'EACCES' }); return [entry('linked', 'link')]; }
          return at.startsWith(here) ? [entry(at.slice(here && here.length + 1).split('/')[0], 'folder')] : [];
        },
      });
      if (guard(dir) !== expected) violations.push(`link in .git/${at}: classified incorrectly`);
    }
    // A later call of the same command still sees a link that was put in since, as far as two levels and the whole of
    // the refs and their logs.
    for (const at of ['', 'refs/remotes/origin', 'logs/refs/heads', 'objects']) {
      const dir = join(poolRoot, 'web-everything', 'lane-1');
      let planted = false;
      const guard = runInNewContext(`(${source})`, {
        ...walkGlobals(), dirname, basename, join, POOL_ROOT: poolRoot, fsConstants: { X_OK: 1 }, accessSync() {},
        lstatSync(path) { if (path.endsWith('/.git')) return { isDirectory: () => true }; throw Object.assign(Error('absent'), { code: 'ENOENT' }); },
        readdirSync(path) {
          const here = path.slice(join(dir, '.git').length + 1);
          if (!planted) return [];
          if (here === at) return [entry('linked', 'link')];
          return at.startsWith(here) ? [entry(at.slice(here && here.length + 1).split('/')[0], 'folder')] : [];
        },
      });
      if (guard(dir) !== false) violations.push(`.git/${at}: refused before anything was put in`);
      planted = true;
      if (guard(dir) !== true) violations.push(`link in .git/${at}: not seen by a later call`);
    }
    // A daemon's rebuild candidate beside the lanes is a linked worktree by design; only that exact name form is.
    for (const [name, expected] of [['.candidate-abc123', false], ['.candidate-', true], ['candidate-abc123', true], ['lane-1.candidate-x', true]]) {
      const guard = runInNewContext(`(${source})`, {
        ...walkGlobals(), dirname, basename, join, POOL_ROOT: poolRoot, lstatSync: () => ({ isDirectory: () => false }), readdirSync: () => [],
      });
      if (guard(join(poolRoot, 'web-everything', name)) !== expected) violations.push(`${name}: linked worktree classified incorrectly`);
    }
    return { violations };
  },
  judge(report) { return report.violations; },
};
