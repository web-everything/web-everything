// @vitest-environment node
import { expect, it } from 'vitest';
import { chmodSync, existsSync, mkdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { withRealRepo } from './helpers/real-repo.mjs';
import { createMqLiveReader } from '../mq-requeue-timed-out-io.mjs';

it('real Git reads observe dirty files without invoking fsmonitor or following GIT_* overrides', async () => {
  await withRealRepo(async ({ root, git, head }) => {
    const hook = join(root, '.git', 'fsmonitor-hook');
    const marker = join(root, '.git', 'fsmonitor-invoked');
    writeFileSync(hook, '#!/bin/sh\nprintf invoked > .git/fsmonitor-invoked\nprintf "token\\0"\n');
    chmodSync(hook, 0o755);
    git(['config', 'core.fsmonitor', hook]);
    git(['status', '--porcelain']);
    expect(existsSync(marker)).toBe(true);
    rmSync(marker);
    writeFileSync(join(root, 'README.md'), '# changed fixture\n');

    const read = createMqLiveReader();
    const opts = { cwd: root, env: { ...process.env,
      GIT_DIR: join(root, 'missing.git'), GIT_WORK_TREE: join(root, 'missing-worktree') } };
    expect(String(read('git', ['rev-parse', 'HEAD'], opts)).trim()).toBe(head());
    expect(String(read('git', ['status', '--porcelain', '--untracked-files=all'], opts)))
      .toBe(' M README.md\n');
    expect(existsSync(marker)).toBe(false);
  });
});

it('E4 a checkout-configured hook does not run, and a clone with a risky local config is refused', async () => {
  await withRealRepo(async ({ root, git }) => {
    const hooks = join(root, '.git', 'evil-hooks'), marker = join(root, '.git', 'hook-ran');
    mkdirSync(hooks);
    writeFileSync(join(hooks, 'reference-transaction'), '#!/bin/sh\nprintf ran > .git/hook-ran\n');
    chmodSync(join(hooks, 'reference-transaction'), 0o755);
    git(['config', 'core.hooksPath', hooks]);
    git(['update-ref', 'refs/tmp/control', 'HEAD']);
    expect(existsSync(marker)).toBe(true);
    rmSync(marker);
    const read = createMqLiveReader();
    read('git', ['update-ref', 'refs/tmp/probe', 'HEAD'], { cwd: root });
    expect(existsSync(marker)).toBe(false);
  });
  for (const [key, value] of [['remote.origin.uploadpack', 'sh -c evil'], ['filter.x.clean', 'cat']]) {
    await withRealRepo(async ({ root, git }) => {
      git(['config', key, value]);
      expect(() => createMqLiveReader()('git', ['rev-parse', 'HEAD'], { cwd: root })).toThrow(/risky local git config/);
    });
  }
});

it('E8 a checkout-local grafts file cannot forge ancestry for the history reads', async () => {
  await withRealRepo(async ({ root, git }) => {
    git(['commit', '--allow-empty', '-m', 'second']);
    const tip = String(git(['rev-parse', 'HEAD'])).trim();
    mkdirSync(join(root, '.git', 'info'), { recursive: true });
    writeFileSync(join(root, '.git', 'info', 'grafts'), `${tip}\n`);
    expect(String(git(['rev-list', 'HEAD'])).trim().split('\n')).toHaveLength(1); // control: grafts hide the parent
    const listed = String(createMqLiveReader()('git', ['rev-list', 'HEAD'], { cwd: root })).trim().split('\n');
    expect(listed).toHaveLength(2);
  });
});

it('E5 checkout-controlled stat trust cannot hide a same-size edit with a restored mtime', async () => {
  await withRealRepo(async ({ root, git }) => {
    git(['config', 'core.checkStat', 'minimal']); git(['config', 'core.trustctime', 'false']);
    const file = join(root, 'README.md'), past = new Date(Date.now() - 100_000);
    utimesSync(file, past, past); // older than the index, so the entry is not racily clean
    git(['status', '--porcelain']);
    const before = statSync(file);
    await new Promise(resolve => setTimeout(resolve, 1100)); // git compares ctime in whole seconds
    writeFileSync(file, `${'X'.repeat(before.size - 1)}\n`);
    utimesSync(file, before.atime, before.mtime);
    expect(String(git(['status', '--porcelain']))).toBe(''); // control: the checkout's own config hides the edit
    const dirty = String(createMqLiveReader()('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: root }));
    expect(dirty).toBe(' M README.md\n');
  });
});
