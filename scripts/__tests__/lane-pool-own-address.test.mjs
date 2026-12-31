/**
 * @file lane-pool-own-address.test.mjs — a relative pool address means one folder to the pool, and `remove` deletes
 * only a lane whose worktrees are its own. Real git in made-up repositories.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync, execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { withGhStub } from './fixtures/shared-git-fixture.mjs';

const POOL_SCRIPT = resolve(process.cwd(), 'scripts/lane-pool.mjs');
const git = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const who = ['-c', 'user.email=t@t', '-c', 'user.name=t'];

let base; let originDir; let referenceDir; let env; let two;
const run = (args, origin = originDir) => {
  const r = spawnSync('node', [POOL_SCRIPT, ...args, `--origin=${origin}`, `--reference=${referenceDir}`, '--name=ownpool', '--branch=main', '--no-install'],
    { encoding: 'utf8', cwd: referenceDir, env, timeout: 30_000, killSignal: 'SIGKILL' });
  return { code: r.status ?? 1, text: `${r.stdout || ''}${r.stderr || ''}` };
};
const commit = (dir, name) => {
  writeFileSync(join(dir, name), `${name}\n`);
  git(['add', name], dir);
  git([...who, 'commit', '--quiet', '-m', name], dir);
  return git(['rev-parse', 'HEAD'], dir);
};
const at = (dir) => git(['--git-dir', join(dir, '.git'), 'rev-parse', 'HEAD'], base);
const address = (dir) => git(['config', '--file', join(dir, '.git', 'config'), '--get-all', 'remote.origin.url'], base);
const moveOrigin = () => {
  const next = commit(referenceDir, 'next.txt');
  git(['push', '--quiet', 'origin', 'main'], referenceDir);
  return next;
};

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'lane-pool-own-address-')));
  originDir = join(base, 'origin.git');
  referenceDir = join(base, 'reference');
  git(['init', '--quiet', '--bare', '--initial-branch=main', originDir]);
  git(['clone', '--quiet', originDir, referenceDir]);
  commit(referenceDir, 'file.txt');
  git(['push', '--quiet', 'origin', 'main'], referenceDir);
  mkdirSync(join(base, 'bin'));
  writeFileSync(join(base, 'bin', 'claude'), '#!/bin/sh\necho "[]"\n', { mode: 0o755 });
  writeFileSync(join(base, 'bin', 'lsof'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  env = withGhStub({ ...process.env, LANE_POOL_ROOT: join(base, 'pool'), HOME: base, PATH: `${join(base, 'bin')}:${process.env.PATH}` });
  expect(run(['provision', '--count=2']).code).toBe(0);
  two = join(base, 'pool', 'ownpool', 'lane-2');
});
afterEach(() => { rmSync(base, { recursive: true, force: true }); });

/** Another repository with a commit of its own on main, at `path`. */
const decoy = (path) => {
  git(['clone', '--quiet', '--bare', originDir, path]);
  const work = join(base, 'decoy-work');
  git(['clone', '--quiet', path, work]);
  const tip = commit(work, 'decoy.txt');
  git(['push', '--quiet', 'origin', 'main'], work);
  return tip;
};

describe('a pool address that a rewrite makes relative', () => {
  /** `pool:` stands for `../origin.git`: the pool's from the caller's folder, another repository from a lane's. */
  beforeEach(() => {
    env.GIT_CONFIG_GLOBAL = join(base, '.gitconfig');
    writeFileSync(env.GIT_CONFIG_GLOBAL, '[url "../origin.git"]\n\tinsteadOf = pool:\n');
  });

  it.each(['../origin.git', 'pool:'])('is read from the caller\'s folder for a lane that holds %s', (held) => {
    const other = decoy(join(base, 'pool', 'ownpool', 'origin.git'));
    git(['config', 'remote.origin.url', held], two);
    const next = moveOrigin();
    const r = run(['refresh', '--lane=2'], 'pool:');
    expect(at(two), r.text).not.toBe(other);
    expect(at(two), r.text).toBe(next);
    expect(address(two)).toBe(originDir);
  });

  it('gives a new lane the repository its clone read', () => {
    decoy(join(base, 'pool', 'ownpool', 'origin.git'));
    const next = moveOrigin();
    const r = run(['provision', '--count=3'], 'pool:');
    const three = join(base, 'pool', 'ownpool', 'lane-3');
    expect(at(three), r.text).toBe(next);
    expect(address(three)).toBe(originDir);
  });

  it('refuses a lane it cannot write the full address into', () => {
    decoy(join(base, 'pool', 'ownpool', 'origin.git'));
    git(['config', 'remote.origin.url', 'pool:'], two);
    writeFileSync(join(two, '.git', 'config.lock'), '');
    const before = at(two);
    moveOrigin();
    const r = run(['refresh', '--lane=2'], 'pool:');
    expect(at(two), r.text).toBe(before);
    expect(r.text).toMatch(/cannot be written into the lane/);
  });
});

describe('an address in a lane that passes a link', () => {
  it('is read as git reads it', () => {
    // Read as text, the address ends at the pool's origin; followed on disk, at another repository.
    const deep = join(base, 'x', 'a', 'b', 'c', 'd');
    mkdirSync(deep, { recursive: true });
    const other = decoy(join(base, 'x', 'origin.git'));
    symlinkSync(deep, join(two, 'link'));
    appendFileSync(join(two, '.git', 'info', 'exclude'), 'link\n');
    git(['config', 'remote.origin.url', 'link/../../../../origin.git'], two);
    const next = moveOrigin();
    const r = run(['refresh', '--lane=2']);
    expect(at(two), r.text).not.toBe(other);
    expect(at(two), r.text).toBe(next);
  });
});

describe('remove and a folder whose .git is a file', () => {
  const outside = () => {
    const other = join(base, 'other');
    git(['init', '--quiet', '--initial-branch=main', other]);
    commit(other, 'file.txt');
    return other;
  };
  const own = () => {
    const tree = join(two, '.claude', 'worktrees', 'made-up');
    git(['worktree', 'add', '--quiet', '--detach', tree], two);
    return tree;
  };

  it.each([
    ['a worktree of another repository', (loose) => { git(['worktree', 'add', '--quiet', '--detach', loose], outside()); }],
    ['a repository with its git folder elsewhere', (loose) => { git(['init', '--quiet', `--separate-git-dir=${join(base, 'kept-apart')}`, loose]); }],
    ['a copy of the pointer of a worktree of the lane', (loose) => {
      const tree = own();
      mkdirSync(loose);
      writeFileSync(join(loose, '.git'), readFileSync(join(tree, '.git')));
    }],
    ['a pointer to an entry that is not there', (loose) => {
      mkdirSync(loose);
      writeFileSync(join(loose, '.git'), `gitdir: ${join(two, '.git', 'worktrees', 'none')}\n`);
    }],
    ['a pointer that cannot be read', (loose) => {
      mkdirSync(loose);
      writeFileSync(join(loose, '.git'), 'not a pointer\n');
    }],
  ])('keeps a lane that holds %s, with any switch', (_name, make) => {
    const loose = join(two, 'loose');
    make(loose);
    writeFileSync(join(loose, 'only-here.txt'), 'work\n');
    for (const args of [['remove', '--lane=2'], ['remove', '--lane=2', '--force'], ['remove', '--all']]) {
      const r = run(args);
      expect(r.text).toMatch(/lane-2: kept — it holds another repository \(loose\)/);
      expect(existsSync(join(loose, 'only-here.txt')), r.text).toBe(true);
    }
  });

  it('deletes a lane that holds only worktrees of its own', () => {
    own();
    git(['worktree', 'add', '--quiet', '--detach', join(two, 'beside')], two);
    const r = run(['remove', '--lane=2']);
    expect(r.code, r.text).toBe(0);
    expect(existsSync(two), r.text).toBe(false);
  });
});
