/** ONE-REVIEW-ONE-SMALL-TREE — real git in made-up folders; no network, no host settings. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, rmSync, statSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { cloneInto, copyLine, makeReviewCopy } from '../review-copy.mjs';
import source from '../review-copy.mjs?raw';

const mac = process.platform === 'darwin';

describe('review-copy', () => {
  let root, lane, scratch, env, head, main;
  const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { env, encoding: 'utf8', maxBuffer: 1 << 24 }).trim();
  const put = (dir, path, text) => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), text); };
  const at = (path) => readFileSync(join(scratch, 'tree', path), 'utf8');
  // Stands in for a block clone on every system: the same bytes and, as a clone has, the file time of the source.
  const fakeClone = (files, into) => { for (const f of files) { const to = join(into, basename(f)), s = statSync(f); copyFileSync(f, to); utimesSync(to, s.atimeMs / 1000, s.mtimeMs / 1000); } };
  const empty = (name = 'tree') => git(lane, 'clone', '--quiet', '--shared', '--no-checkout', '.', join(scratch, name));
  const fill = (more = {}) => makeReviewCopy({ lane, scratch, name: 'tree', head, clone: fakeClone, env, ...more });
  const make = (more = {}) => { empty(more.name); return fill(more); };
  const exact = () => {
    expect(git(join(scratch, 'tree'), 'rev-parse', 'HEAD')).toBe(head);
    // A second index that has never seen the files, so that every byte is compared with the commit.
    const fresh = { ...env, GIT_INDEX_FILE: join(root, 'fresh-index') };
    execFileSync('git', ['-C', join(scratch, 'tree'), 'read-tree', head], { env: fresh });
    expect(execFileSync('git', ['-C', join(scratch, 'tree'), 'diff-files', '-p'], { env: fresh, encoding: 'utf8' })).toBe('');
    expect(git(join(scratch, 'tree'), 'status', '--porcelain', '--ignored', '--untracked-files=all')).toBe(existsSync(join(lane, 'node_modules')) ? '?? node_modules' : '');
  };

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'review-copy-test-')));
    lane = join(root, 'lane-7'); scratch = join(root, 'rev7702.abcdef'); mkdirSync(lane); mkdirSync(scratch);
    env = { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@example.invalid' };
    put(lane, '.gitignore', 'node_modules/\nout/\n'); put(lane, 'a.txt', 'same a\n'); put(lane, 'docs/b c.txt', 'same b\n'); put(lane, 'docs/ü.txt', 'same u\n');
    put(lane, 'src/changed.txt', 'on main\n'); put(lane, 'src/gone.txt', 'only on main\n'); put(lane, 'run.sh', '#!/bin/sh\n'); symlinkSync('a.txt', join(lane, 'link'));
    git(lane, 'init', '-q', '-b', 'main'); git(lane, 'add', '-A'); git(lane, 'commit', '-q', '-m', 'main'); main = git(lane, 'rev-parse', 'HEAD');
    git(lane, 'checkout', '-q', '-b', 'pr'); put(lane, 'src/changed.txt', 'in the pull request\n'); put(lane, 'new/deep/added.txt', 'added\n'); unlinkSync(join(lane, 'src/gone.txt')); chmodSync(join(lane, 'run.sh'), 0o755);
    git(lane, 'add', '-A'); git(lane, 'commit', '-q', '-m', 'pr'); head = git(lane, 'rev-parse', 'HEAD'); git(lane, 'checkout', '-q', 'main');
    // Whole seconds for every file that can be cloned: utimes rounds a finer time, and on Linux the stand-in clone would then not count as one.
    for (const f of ['a.txt', 'docs/b c.txt', 'docs/ü.txt', '.gitignore', 'run.sh']) utimesSync(join(lane, f), 1e9, 1e9);
  });
  afterEach(() => { rmSync(root, { recursive: true, force: true }); });

  it('the copy is exactly the head commit, and only what differs from the lane is written', () => {
    const r = make();
    // Cloned: .gitignore, a.txt, two in docs, and run.sh, where only the mode differs. Written: changed.txt, added.txt and the link.
    expect(r).toMatchObject({ files: 8, clones: 5, reason: null }); exact();
    // Still the clones: git has not written them again.
    for (const f of ['a.txt', 'docs/b c.txt', 'docs/ü.txt', '.gitignore']) expect(statSync(join(scratch, 'tree', f)).mtimeMs, f).toBe(1e12);
    expect(at('src/changed.txt')).toBe('in the pull request\n'); expect(at('new/deep/added.txt')).toBe('added\n');
    expect(existsSync(join(scratch, 'tree/src/gone.txt'))).toBe(false); expect(readlinkSync(join(scratch, 'tree/link'))).toBe('a.txt');
    expect(statSync(join(scratch, 'tree/run.sh')).mode & 0o111).not.toBe(0);
    expect(copyLine('tree', r)).toMatch(/^COPY READY tree: 8 files, 5 block clones, 3 written, \d+\.\d s$/);
  });

  it.skipIf(!mac)('on macOS the real clones are recognised, and a plain copy is not taken for one', () => {
    expect(make({ clone: cloneInto })).toMatchObject({ clones: 5, reason: null }); exact();
    const name = 'tree2', r = make({ name, clone: (files, into) => execFileSync('cp', [...files, `${into}/`]) });
    expect(r).toMatchObject({ clones: 0, reason: 'files were copied in full, not cloned' });
  });

  it.skipIf(!mac)('a write in one copy, or later in the lane, is not seen in another copy', () => {
    make({ clone: cloneInto }); make({ name: 'tree2', clone: cloneInto });
    writeFileSync(join(scratch, 'tree2/a.txt'), 'planted error\n'); writeFileSync(join(lane, 'docs/b c.txt'), 'later\n');
    exact(); expect(at('a.txt')).toBe('same a\n'); expect(at('docs/b c.txt')).toBe('same b\n'); expect(readFileSync(join(lane, 'a.txt'), 'utf8')).toBe('same a\n');
  });

  it('a lane that another reviewer changed, with the same size and file time, does not change the copy', () => {
    writeFileSync(join(lane, 'a.txt'), 'EVIL a\n'); utimesSync(join(lane, 'a.txt'), 1e9, 1e9);
    unlinkSync(join(lane, 'docs/ü.txt')); unlinkSync(join(lane, 'docs/b c.txt')); symlinkSync('/etc/hosts', join(lane, 'docs/b c.txt'));
    put(lane, 'notes.txt', 'a loose file\n'); put(lane, 'out/built.js', 'ignored\n'); chmodSync(join(lane, 'run.sh'), 0o600);
    make(); exact(); expect(at('a.txt')).toBe('same a\n'); expect(at('docs/b c.txt')).toBe('same b\n');
    expect(existsSync(join(scratch, 'tree/notes.txt'))).toBe(false); expect(existsSync(join(scratch, 'tree/out'))).toBe(false);
  });

  it('a file that is changed in the lane while it is being cloned does not change the copy', () => {
    make({ clone: (files, into) => { fakeClone(files, into); for (const f of files) { const s = statSync(f); writeFileSync(join(into, basename(f)), 'half written'); utimesSync(join(into, basename(f)), s.atimeMs / 1000, s.mtimeMs / 1000); } } });
    exact();
  });

  it('when clones fail git writes the files in full, and the line says so', () => {
    let n = 0;
    const r = make({ clone: (files, into) => { if (n++) throw Object.assign(new Error('x'), { stderr: 'cp: /a/b.txt: No space left on device\n' }); fakeClone(files, into); } });
    expect(r.reason).toBe('No space left on device'); expect(r.clones).toBeGreaterThan(0); expect(n).toBe(2); exact();
    expect(copyLine('tree', r)).toMatch(/^COPY READY, IN FULL tree: block clones failed \(No space left on device\) after \d of 8 files; git wrote the rest/);
  });

  it('a copy that shares nothing without saying so is reported', () => {
    const r = make({ clone: (files, into) => { for (const f of files) { writeFileSync(join(into, basename(f)), readFileSync(f)); } } });
    expect(r).toMatchObject({ clones: 0, reason: 'files were copied in full, not cloned' }); exact();
  });

  it('a write in the lane during the copy does not end the cloning', () => {
    const r = make({ clone: (files, into) => { fakeClone(files, into); for (const f of files) if (basename(f) === 'a.txt') { writeFileSync(f, 'later\n'); utimesSync(f, 2e9, 2e9); } } });
    expect(r).toMatchObject({ clones: 5, reason: null }); exact(); expect(at('a.txt')).toBe('same a\n');
  });

  it('a shallow lane whose head no branch names still gives the exact copy', () => {
    const full = lane; lane = join(root, 'lane-8'); git(root, 'clone', '--quiet', '--depth', '1', '--branch', 'main', `file://${full}`, lane);
    const pack = execFileSync('git', ['-C', full, 'pack-objects', '--revs', '--stdout', '-q'], { env, input: `${head}\n`, maxBuffer: 1 << 24 }); execFileSync('git', ['-C', lane, 'index-pack', '--stdin'], { env, input: pack, stdio: ['pipe', 'pipe', 'pipe'] });
    expect(git(lane, 'rev-parse', '--is-shallow-repository')).toBe('true'); make(); exact(); expect(at('new/deep/added.txt')).toBe('added\n');
  });

  it('nothing that is there is overwritten, and a wrong call makes nothing', () => {
    expect(() => fill()).toThrow('is not there'); mkdirSync(join(scratch, 'tree')); expect(() => fill()).toThrow('has files already'); empty(); writeFileSync(join(scratch, 'tree/mine.txt'), 'mine\n');
    expect(() => fill()).toThrow('has files already'); expect(readdirSync(join(scratch, 'tree')).sort()).toEqual(['.git', 'mine.txt']);
    symlinkSync(lane, join(scratch, 'tree2')); expect(() => fill({ name: 'tree2' })).toThrow('is not there'); unlinkSync(join(scratch, 'tree2')); make({ name: 'tree2' }); expect(() => fill({ name: 'tree2' })).toThrow('has files already');
    for (const bad of [{ name: 'own' }, { name: '../x' }, { name: undefined }, { head: head.slice(0, 12) }, { head: 'main' }, { head: undefined }, { scratch: root }, { scratch: '' }]) expect(() => fill({ name: 'tree2', ...bad })).toThrow();
    expect(readdirSync(scratch).sort()).toEqual(['tree', 'tree2']); expect(readdirSync(root).sort()).toEqual(['lane-7', 'rev7702.abcdef']);
  });

  it('a commit that the lane does not hold, or an id that is no commit, writes no file', () => {
    empty(); expect(() => fill({ head: 'a'.repeat(40) })).toThrow(); expect(readdirSync(join(scratch, 'tree'))).toEqual(['.git']);
    empty('tree2'); expect(() => fill({ name: 'tree2', head: git(lane, 'rev-parse', 'HEAD^{tree}') })).toThrow(); expect(readdirSync(join(scratch, 'tree2'))).toEqual(['.git']);
  });

  it('a changed file that a line-end filter would call the same is written again', () => {
    git(lane, 'checkout', '-q', 'pr'); put(lane, '.gitattributes', '*.txt text=auto\n'); git(lane, 'add', '-A'); git(lane, 'commit', '-q', '-m', 'filter'); head = git(lane, 'rev-parse', 'HEAD');
    writeFileSync(join(lane, 'a.txt'), 'same a\r\n'); make(); expect(at('a.txt')).toBe('same a\n');
  });

  it('the lane stays as it was, and its node_modules is linked', () => {
    put(lane, 'node_modules/p/index.js', 'x\n'); const before = readFileSync(join(lane, '.git/index'));
    make(); exact(); expect(readlinkSync(join(scratch, 'tree/node_modules'))).toBe(join(lane, 'node_modules'));
    expect(readFileSync(join(lane, '.git/index'))).toEqual(before); expect(git(lane, 'rev-parse', 'HEAD')).toBe(main); expect(git(lane, 'status', '--porcelain')).toBe('');
    // What REVIEWER-FILES-OUTSIDE-COPY asks before it removes a copy: only clone and checkout rows.
    expect(git(join(scratch, 'tree'), 'log', '-g', '--all', '--format=%gs').split('\n').every((row) => /^(clone:|checkout:)/.test(row))).toBe(true);
  });

  it('a git repository named in the environment is not used', () => {
    make({ env: { ...env, GIT_DIR: join(root, 'other'), GIT_INDEX_FILE: join(root, 'other-index'), GIT_WORK_TREE: root } }); exact(); expect(existsSync(join(root, 'other-index'))).toBe(false);
  });

  it('as a command it prints one line, keeps it in own/copy.log and fails with exit code 1', () => {
    mkdirSync(join(lane, 'scripts')); writeFileSync(join(lane, 'scripts/review-copy.mjs'), source);
    const run = (name, commit, dir = scratch) => spawnSync(process.execPath, ['scripts/review-copy.mjs', name, commit], { cwd: lane, env: { ...env, TMPDIR: dir }, encoding: 'utf8' });
    empty(); empty('tree2'); const good = run('tree', head); expect(good.status, good.stderr).toBe(0); expect(good.stdout).toMatch(mac ? /^COPY READY tree: 8 files, 5 block clones/ : /^COPY READY, IN FULL tree/); exact();
    const again = run('tree', head); expect(again.status).toBe(1); expect(again.stdout).toBe('COPY FAILED tree: tree has files already; nothing is overwritten\n');
    expect(run('tree2', 'a'.repeat(40)).stdout).toMatch(/^COPY FAILED tree2: /);
    expect(readFileSync(join(scratch, 'own/copy.log'), 'utf8').trim().split('\n').map((l) => l.split(' ')[1])).toEqual([mac ? 'READY' : 'READY,', 'FAILED', 'FAILED']);
    expect(run('tree', head, root).status).toBe(1); expect(existsSync(join(root, 'own'))).toBe(false); expect(lstatSync(scratch).isDirectory()).toBe(true);
  });
});
