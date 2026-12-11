// @vitest-environment node
import { expect, it } from 'vitest';
import { chmodSync, existsSync, rmSync, writeFileSync } from 'node:fs';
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
