// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { inspectDepsImports } from '../../lib/daemon-rebuild/deps-job.mjs';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const roots = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function snapshot(entry) {
  const root = mkdtempSync(join(tmpdir(), 'needs-git-no-packages-'));
  roots.push(root);
  // Copy only the bounded local startup closure, never node_modules or .git.
  const { visited } = inspectDepsImports(entry, {
    root: repoRoot, syntax: ts, now: () => performance.now(),
    read: path => readFileSync(resolve(repoRoot, path), 'utf8'),
  });
  for (const path of visited) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    copyFileSync(join(repoRoot, path), join(root, path));
  }
  return root;
}

function run(root, args, env = {}) {
  return spawnSync(process.execPath, args, {
    cwd: root, env: { ...process.env, NODE_PATH: '', NODE_OPTIONS: '', ...env },
    encoding: 'utf8', timeout: 10_000, maxBuffer: 1024 * 1024,
  });
}

describe('Git routing without installed packages', () => {
  it('runs the host-paths CI entry without packages and still refuses a new host path', () => {
    const root = snapshot('scripts/lint-host-paths.mjs');
    mkdirSync(join(root, 'bin'));
    // Supply tracked-file evidence without creating or changing any Git repository.
    writeFileSync(join(root, 'bin/git'), '#!/bin/sh\nprintf \'%s\\0\' fixture.md\n', { mode: 0o755 });
    writeFileSync(join(root, 'scripts/lib/host-path-baseline.json'), '{"files":{}}');
    writeFileSync(join(root, 'fixture.md'), 'portable text\n');
    const env = { PATH: `${join(root, 'bin')}${delimiter}${process.env.PATH}` };
    const clean = run(root, ['scripts/lint-host-paths.mjs'], env);
    expect(clean.error).toBeUndefined();
    expect(clean.status, clean.stderr).toBe(0);
    expect(clean.stdout).toContain('host-path lint: clean (0 baselined files)');

    writeFileSync(join(root, 'fixture.md'), '/ho' + 'me/someone/private\n');
    const refused = run(root, ['scripts/lint-host-paths.mjs'], env);
    expect(refused.error).toBeUndefined();
    expect(refused.status, refused.stderr).toBe(1);
    expect(refused.stderr).toContain('fixture.md:1: 1 host-local path occurrence(s)');
  });

  it('keeps scans unproven when the parser is missing while direct Git routing still works', () => {
    const root = snapshot('scripts/readiness/needs-git-route.mjs');
    const result = run(root, ['--input-type=module', '-e', `
      import assert from 'node:assert/strict';
      import { createRequire } from 'node:module';
      import { routeNeedsGit, selectionUnproven } from './scripts/readiness/needs-git-route.mjs';
      const require = createRequire(new URL('./scripts/readiness/needs-git-route.mjs', import.meta.url));
      assert.throws(() => require.resolve('typescript'), { code: 'MODULE_NOT_FOUND' });
      const options = { cwd: process.cwd(), argv: ['vitest', 'run', 'pure.test.mjs'],
        readFile: () => 'export {};', listFiles: () => ['pure.test.mjs'] };
      assert.equal(selectionUnproven(options), true);
      assert.equal(selectionUnproven(options), true);
      assert.deepEqual(routeNeedsGit(options), { local: false });
      assert.deepEqual(routeNeedsGit({ ...options,
        readFile: () => "import {execFileSync} from 'node:child_process'; execFileSync('git', ['status']);"
      }), { local: true, reason: 'needs-git', files: ['pure.test.mjs'] });
    `]);
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr).toBe(0);
  });
});
