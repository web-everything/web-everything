/** @file lane-pool-looked-at.test.mjs — what a lane holds is looked at before it is reset or removed. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { withGhStub } from './fixtures/shared-git-fixture.mjs';

const SCRIPT = resolve('scripts/lane-pool.mjs');
const git = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const commit = (cwd, message) => git(['-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '--quiet', '-m', message], cwd);
let base, originDir, referenceDir, poolRoot;

function runPool(args, extraEnv = {}) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args, `--origin=${originDir}`,
    `--reference=${referenceDir}`, '--name=looked-at', '--branch=main', '--no-install'], {
    encoding: 'utf8', timeout: 60_000,
    env: withGhStub({ ...process.env, LANE_POOL_ROOT: poolRoot, LANE_SESSION: 'looked-at-test', WE_LANE_SALVAGE_DIR: join(base, 'store'), ...extraEnv }),
  });
  return { code: r.status ?? 1, out: r.stdout || '', err: r.stderr || '' };
}
const lane = (n) => join(poolRoot, 'looked-at', `lane-${n}`);
const file = (n) => readFileSync(join(lane(n), 'file.txt'), 'utf8');

function advanceOrigin() {
  writeFileSync(join(originDir, 'file.txt'), 'next\n');
  git(['add', 'file.txt'], originDir);
  commit(originDir, 'next');
  return git(['rev-parse', 'HEAD'], originDir);
}

/** A git that fails one kind of listing, as when the lane's content cannot be read. */
function failingGit(words) {
  const bin = join(base, 'bin');
  mkdirSync(bin);
  const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
  writeFileSync(join(bin, 'git'), `#!/bin/sh\ncase "$*" in *"${words}"*) echo 'fatal: cannot read' >&2; exit 128;; esac\nexec "${real}" "$@"\n`, { mode: 0o755 });
  return { PATH: `${bin}:${process.env.PATH}` };
}

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'lane-looked-at-')));
  originDir = join(base, 'origin');
  referenceDir = join(base, 'reference');
  poolRoot = join(base, 'pool');
  git(['init', '--quiet', '--initial-branch=main', originDir]);
  writeFileSync(join(originDir, 'file.txt'), 'initial\n');
  git(['add', 'file.txt'], originDir);
  commit(originDir, 'initial');
  git(['clone', '--quiet', originDir, referenceDir]);
  const r = runPool(['provision', '--count=2']);
  expect(r.code, r.err).toBe(0);
});
afterEach(() => { rmSync(base, { recursive: true, force: true }); });

describe('reclaim --override', () => {
  it('still resets a lane whose unsaved work was listed', () => {
    writeFileSync(join(lane(1), 'file.txt'), 'unsaved\n');
    const r = runPool(['reclaim', '--lane=1', '--override']);
    expect(r.err).toContain('OVERRIDE');
    expect(file(1)).toBe('initial\n');
  });

  it('keeps a lane whose content cannot be compared', () => {
    writeFileSync(join(lane(1), 'file.txt'), 'unsaved\n');
    const r = runPool(['reclaim', '--lane=1', '--override'], failingGit('ls-files -v -z'));
    expect(r.err).toContain('NOT reclaimed');
    expect(r.err).toContain('cannot be compared');
    expect(file(1)).toBe('unsaved\n');
  });
});

describe('refresh', () => {
  it('leaves a lane with an edit in a file marked to be skipped', () => {
    git(['update-index', '--assume-unchanged', 'file.txt'], lane(1));
    writeFileSync(join(lane(1), 'file.txt'), 'hidden edit\n');
    const next = advanceOrigin();
    const r = runPool(['refresh']);
    expect(r.err).toContain('lane-1: SKIPPED');
    expect(file(1)).toBe('hidden edit\n');
    expect(git(['rev-parse', 'HEAD'], lane(2))).toBe(next);
  });

  it('leaves a lane with a merge stopped part way', () => {
    const state = join(lane(1), '.git', 'MERGE_HEAD');
    writeFileSync(state, `${git(['rev-parse', 'HEAD'], lane(1))}\n`);
    advanceOrigin();
    const r = runPool(['refresh']);
    expect(r.err).toContain('lane-1: SKIPPED');
    expect(existsSync(state)).toBe(true);
  });
});

describe('trim', () => {
  it.each([
    ['advanced', false, true], ['rewritten', false, true], ['deleted', false, true],
    ['advanced', true, false], ['rewritten', true, true],
  ])('checks tracking ref ancestry when origin has %s its branch (tip present: %s)', (kind, present, kept) => {
    const dir = lane(1);
    git(['checkout', '--quiet', '-b', 'topic'], originDir);
    writeFileSync(join(originDir, 'topic.txt'), 'only on the old topic\n');
    git(['add', 'topic.txt'], originDir);
    commit(originDir, 'old topic');
    git(['fetch', '--quiet', 'origin'], dir);
    const held = git(['rev-parse', 'refs/remotes/origin/topic'], dir);
    if (kind === 'advanced') {
      writeFileSync(join(originDir, 'topic.txt'), 'new topic\n');
      git(['add', 'topic.txt'], originDir);
      commit(originDir, 'advance topic');
    } else {
      git(['checkout', '--quiet', 'main'], originDir);
      git(['branch', '-D', 'topic'], originDir);
      if (kind === 'rewritten') {
        git(['checkout', '--quiet', '-b', 'topic'], originDir);
        writeFileSync(join(originDir, 'replacement.txt'), 'replacement\n');
        git(['add', 'replacement.txt'], originDir);
        commit(originDir, 'rewritten topic');
      }
    }
    if (present) {
      // Import only the new tip's objects, leaving the old tracking ref unchanged.
      git(['fetch', '--quiet', '--refmap=', 'origin', 'refs/heads/topic'], dir);
      expect(git(['rev-parse', 'refs/remotes/origin/topic'], dir)).toBe(held);
    }
    const r = runPool(['trim', '--max=0']);
    expect(existsSync(dir), `${r.out}${r.err}`).toBe(kept);
    if (kept) expect(git(['rev-parse', 'refs/remotes/origin/topic'], dir)).toBe(held);
  });

  it('keeps a lane with a repository made in the folder of a registered worktree', () => {
    for (const n of [1, 2]) {
      writeFileSync(join(lane(n), '.git', 'info', 'exclude'), 'side/\n', { flag: 'a' });
      git(['worktree', 'add', '--quiet', '--detach', 'side'], lane(n));
    }
    // Lane 2 keeps a plain registered worktree; in lane 1 a repository of its own takes its place.
    rmSync(join(lane(1), 'side', '.git'));
    git(['init', '--quiet'], join(lane(1), 'side'));
    git(['add', '-A'], join(lane(1), 'side'));
    commit(join(lane(1), 'side'), 'work only here');
    const r = runPool(['trim', '--max=0']);
    expect(r.code, r.err).toBe(0);
    expect(existsSync(join(lane(1), 'side', '.git'))).toBe(true);
    expect(existsSync(lane(2))).toBe(false);
  });
});

describe('remove without --discard', () => {
  it.each(['edit', 'untracked file', 'commit', 'annotated tag'])('keeps a lane with an unsaved %s', (kind) => {
    const dir = lane(1);
    const head = git(['rev-parse', 'HEAD'], dir);
    if (kind === 'edit') writeFileSync(join(dir, 'file.txt'), 'only here\n');
    if (kind === 'untracked file') writeFileSync(join(dir, 'only-here.txt'), 'only here\n');
    if (kind === 'commit') {
      writeFileSync(join(dir, 'file.txt'), 'only here\n');
      git(['add', 'file.txt'], dir);
      commit(dir, 'only here');
    }
    if (kind === 'annotated tag') git(['-c', 'user.name=test', '-c', 'user.email=test@example.com', 'tag', '-a', 'only-here', '-m', 'only here', head], dir);
    const held = git(['rev-parse', 'HEAD'], dir);
    const r = runPool(['remove', '--lane=1']);
    expect(existsSync(dir), `${r.out}${r.err}`).toBe(true);
    expect(git(['rev-parse', 'HEAD'], dir)).toBe(held);
    if (kind === 'edit' || kind === 'commit') expect(file(1)).toBe('only here\n');
    if (kind === 'untracked file') expect(readFileSync(join(dir, 'only-here.txt'), 'utf8')).toBe('only here\n');
    if (kind === 'annotated tag') expect(git(['tag', '--list'], dir)).toBe('only-here');
  });

  it('reports unsaved work as kept in a dry-run', () => {
    writeFileSync(join(lane(1), 'file.txt'), 'only here\n');
    const r = runPool(['remove', '--lane=1', '--dry-run']);
    expect(r.err).toContain('kept');
    expect(r.err).not.toContain('would remove');
    expect(file(1)).toBe('only here\n');
  });

  it('still honors an explicit --discard for unsaved edits', () => {
    writeFileSync(join(lane(1), 'file.txt'), 'only here\n');
    const r = runPool(['remove', '--lane=1', '--discard']);
    expect(r.code, r.err).toBe(0);
    expect(existsSync(lane(1))).toBe(false);
  });

  it('keeps an edit that appears after removal evaluated the lane', async () => {
    const barrier = join(base, 'barrier');
    const child = spawn(process.execPath, [SCRIPT, 'remove', '--lane=1', `--origin=${originDir}`,
      `--reference=${referenceDir}`, '--name=looked-at', '--branch=main', '--no-install'], {
      env: withGhStub({ ...process.env, LANE_POOL_ROOT: poolRoot, WE_LANE_SALVAGE_DIR: join(base, 'store'), LANE_POOL_TRIM_TEST_BARRIER: barrier }),
      stdio: 'ignore',
    });
    const done = new Promise(settle => child.on('close', settle));
    try {
      await vi.waitFor(() => expect(existsSync(`${barrier}.ready`)).toBe(true), { timeout: 25_000, interval: 50 });
      writeFileSync(join(lane(1), 'file.txt'), 'late edit\n');
    } finally { writeFileSync(`${barrier}.go`, ''); await done; }
    expect(file(1)).toBe('late edit\n');
  }, 60_000);
});
