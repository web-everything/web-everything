import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { laneEnvWithoutOwnFilters, laneGitHardeningEnv, LANE_CONFIG_LIST_ARGS, scrubGitLocationEnv, workTreeElsewhere } from '../lib/lane-git-hardening.mjs';

afterEach(() => vi.restoreAllMocks());

describe('work-tree settings validation', () => {
  const lane = join(tmpdir(), 'worktree-path-contract');
  const listing = (scope, value) => `${scope}\0core.worktree\n${value}\0`;
  let run;
  beforeEach(() => { run = vi.fn(() => `${lane}/.git\n`); });
  const check = value => workTreeElsewhere(lane, value, { run });

  it.each(['local', 'worktree'])('passes relative %s paths unchanged to the native filesystem resolver', scope => {
    const value = '../nested/..';
    const native = vi.spyOn(realpathSync, 'native').mockReturnValue(lane);
    expect(check(listing(scope, value))).toBe(false);
    expect(native).toHaveBeenCalledWith(`${lane}/.git/${value}`);
    expect(native).toHaveBeenCalledWith(lane);
  });

  it.each(['local', 'worktree'])('resolves relative %s work trees against Git\'s actual directory for a pointer-file checkout', scope => {
    const metadata = `${lane}-metadata/worktrees/linked`;
    const value = '../../../checkout';
    run.mockReturnValue(`${metadata}\n`);
    const native = vi.spyOn(realpathSync, 'native').mockImplementation(path => {
      if (path === `${metadata}/${value}` || path === lane) return lane;
      throw new Error('not a directory');
    });
    expect(check(listing(scope, value))).toBe(false);
    expect(run).toHaveBeenCalledWith('git', ['rev-parse', '--absolute-git-dir'], expect.objectContaining({
      cwd: lane, timeout: 30000, maxBuffer: 1024 * 1024,
    }));
    expect(native).toHaveBeenCalledWith(`${metadata}/${value}`);
  });

  it('refuses relative work trees when the Git directory cannot be read', () => {
    run.mockImplementation(() => { throw new Error('Git directory unavailable'); });
    vi.spyOn(realpathSync, 'native').mockReturnValue(lane);
    expect(check(listing('local', '..'))).toBe(true);
  });

  it.each(['', 'relative/path\n'])('refuses an invalid Git-directory response %j', response => {
    run.mockReturnValue(response);
    vi.spyOn(realpathSync, 'native').mockReturnValue(lane);
    expect(check(listing('local', '..'))).toBe(true);
  });

  it('passes an absolute path unchanged to the native filesystem resolver', () => {
    const value = `${lane}/nested/..`;
    const native = vi.spyOn(realpathSync, 'native').mockReturnValue(lane);
    expect(check(listing('local', value))).toBe(false);
    expect(native).toHaveBeenCalledWith(value);
  });

  it('refuses a different filesystem result', () => {
    vi.spyOn(realpathSync, 'native').mockReturnValueOnce(`${lane}-other`).mockReturnValueOnce(lane);
    expect(check(listing('local', '..'))).toBe(true);
  });

  it('refuses a path the filesystem cannot resolve', () => {
    vi.spyOn(realpathSync, 'native').mockImplementation(() => { throw new Error('unreadable path'); });
    expect(check(listing('worktree', '..'))).toBe(true);
  });

  it.each([null, undefined])('refuses missing settings evidence: %s', value => {
    expect(check(value)).toBe(true);
  });

  it('accepts a successful empty settings listing', () => {
    expect(check('')).toBe(false);
  });

  it('ignores settings outside the clone scopes', () => {
    const native = vi.spyOn(realpathSync, 'native');
    expect(check(listing('global', '..'))).toBe(false);
    expect(native).not.toHaveBeenCalled();
  });
});

it.each(['local', 'worktree'])('accepts a real separate-Git-directory checkout with relative %s settings through the content-read guard', scope => {
  const root = mkdtempSync(join(tmpdir(), 'verify-separate-git-dir-'));
  const checkout = join(root, 'checkout');
  const metadata = join(root, 'metadata');
  const env = laneGitHardeningEnv(scrubGitLocationEnv(process.env));
  const git = args => execFileSync('git', args, { cwd: root, env, encoding: 'utf8', timeout: 30000, maxBuffer: 1024 * 1024 });
  try {
    git(['init', '--quiet', '--separate-git-dir', metadata, checkout]);
    if (scope === 'worktree') git(['-C', checkout, 'config', 'extensions.worktreeConfig', 'true']);
    git(['-C', checkout, 'config', `--${scope}`, 'core.worktree', relative(metadata, checkout)]);
    const listing = git(['-C', checkout, ...LANE_CONFIG_LIST_ARGS]);
    expect(realpathSync.native(git(['-C', checkout, 'rev-parse', '--show-toplevel']).trim())).toBe(realpathSync.native(checkout));
    expect(workTreeElsewhere(checkout, listing)).toBe(false);
    expect(laneEnvWithoutOwnFilters(checkout, env).GIT_OPTIONAL_LOCKS).toBe('0');
  } finally { rmSync(root, { recursive: true, force: true }); }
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

it.each([
  ['directory', 'local'], ['directory', 'worktree'],
  ['pointer file', 'local'], ['pointer file', 'worktree'],
])('verify-lane check accepts relative core.worktree with a .git %s (%s scope)', (layout, scope) => {
  const root = mkdtempSync(join(tmpdir(), 'verify-relative-worktree-'));
  const checkout = join(root, 'checkout');
  const metadata = layout === 'pointer file' ? join(root, 'metadata') : join(checkout, '.git');
  const toolsRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
  const env = laneGitHardeningEnv(scrubGitLocationEnv({
    ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
    WE_TOOLS_ROOT: toolsRoot, WE_LAND_UNVERIFIED: '0', WE_REQUIRE_VERIFIED: '1',
  }));
  const git = args => execFileSync('git', args, {
    cwd: root, env, encoding: 'utf8', timeout: 30000, maxBuffer: 1024 * 1024,
  });
  try {
    git(['init', '--quiet', ...(layout === 'pointer file' ? ['--separate-git-dir', metadata] : []), checkout]);
    if (scope === 'worktree') git(['-C', checkout, 'config', 'extensions.worktreeConfig', 'true']);
    git(['-C', checkout, 'config', `--${scope}`, 'core.worktree', relative(metadata, checkout)]);
    git(['-C', checkout, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test',
      '-c', 'commit.gpgSign=false', 'commit', '--quiet', '--allow-empty', '-m', 'fixture']);
    const sha = git(['-C', checkout, 'rev-parse', 'HEAD']).trim();
    expect(realpathSync.native(git(['-C', checkout, 'rev-parse', '--show-toplevel']).trim()))
      .toBe(realpathSync.native(checkout));
    // Seed only this throwaway checkout's marker; check must find it through the actual Git directory.
    writeFileSync(join(metadata, '.lane-verify'), JSON.stringify({ sha, status: 'green', suites: 'fixture' }));
    const result = spawnSync(process.execPath, [join(toolsRoot, 'scripts/verify-lane.mjs'),
      'check', `--repo=${checkout}`, '--json'], {
      cwd: root, env, encoding: 'utf8', timeout: 30000, maxBuffer: 1024 * 1024,
    });
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ sha, ok: true, status: 'green', reason: 'verified' });
  } finally { rmSync(root, { recursive: true, force: true }); }
});
