import { afterEach, describe, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { workTreeElsewhere } from '../lib/lane-git-hardening.mjs';

afterEach(() => vi.restoreAllMocks());

describe('work-tree settings validation', () => {
  const lane = join(tmpdir(), 'worktree-path-contract');
  const listing = (scope, value) => `${scope}\0core.worktree\n${value}\0`;

  it.each(['local', 'worktree'])('passes relative %s paths unchanged to the native filesystem resolver', scope => {
    const value = '../nested/..';
    const native = vi.spyOn(realpathSync, 'native').mockReturnValue(lane);
    expect(workTreeElsewhere(lane, listing(scope, value))).toBe(false);
    expect(native).toHaveBeenCalledWith(`${lane}/.git/${value}`);
    expect(native).toHaveBeenCalledWith(lane);
  });

  it('passes an absolute path unchanged to the native filesystem resolver', () => {
    const value = `${lane}/nested/..`;
    const native = vi.spyOn(realpathSync, 'native').mockReturnValue(lane);
    expect(workTreeElsewhere(lane, listing('local', value))).toBe(false);
    expect(native).toHaveBeenCalledWith(value);
  });

  it('refuses a different filesystem result', () => {
    vi.spyOn(realpathSync, 'native').mockReturnValueOnce(`${lane}-other`).mockReturnValueOnce(lane);
    expect(workTreeElsewhere(lane, listing('local', '..'))).toBe(true);
  });

  it('refuses a path the filesystem cannot resolve', () => {
    vi.spyOn(realpathSync, 'native').mockImplementation(() => { throw new Error('unreadable path'); });
    expect(workTreeElsewhere(lane, listing('worktree', '..'))).toBe(true);
  });

  it.each([null, undefined])('refuses missing settings evidence: %s', value => {
    expect(workTreeElsewhere(lane, value)).toBe(true);
  });

  it('accepts a successful empty settings listing', () => {
    expect(workTreeElsewhere(lane, '')).toBe(false);
  });

  it('ignores settings outside the clone scopes', () => {
    const native = vi.spyOn(realpathSync, 'native');
    expect(workTreeElsewhere(lane, listing('global', '..'))).toBe(false);
    expect(native).not.toHaveBeenCalled();
  });
});

it('verify-lane check reports unreadable settings before inspecting a marker', () => {
  const root = mkdtempSync(join(tmpdir(), 'verify-settings-read-'));
  try {
    // A missing cwd makes the settings read fail without creating or modifying a repository.
    const toolsRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
    const script = join(toolsRoot, 'scripts/verify-lane.mjs');
    const result = spawnSync(process.execPath, [script, 'check', `--repo=${join(root, 'missing')}`], {
      env: { ...process.env, WE_TOOLS_ROOT: toolsRoot },
      encoding: 'utf8', timeout: 30_000, maxBuffer: 1024 * 1024,
    });
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('verify-lane: refused, the settings of this clone cannot be read');
    expect(result.stdout).toBe('');
  } finally { rmSync(root, { recursive: true, force: true }); }
});
