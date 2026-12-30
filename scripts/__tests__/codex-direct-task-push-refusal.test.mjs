/**
 * A direct task runs with the repository's hooks off (card 4674). It is only started while the shim that refuses
 * `git push` can run, and its commands get no login shell, which could put other folders before the shim.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** How the checkout's own shim looks to the code under test: `ok` is what is really there. */
const shim = vi.hoisted(() => ({ state: 'ok' }));
vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal();
  const isShim = (path) => String(path).endsWith('/codex-direct-shims/git');
  const fail = (code) => { throw Object.assign(new Error(code), { code }); };
  const lstatSync = (path, ...rest) => {
    if (isShim(path) && shim.state === 'missing') return fail('ENOENT');
    if (isShim(path) && shim.state === 'link') return { isFile: () => false };
    return real.lstatSync(path, ...rest);
  };
  const accessSync = (path, ...rest) => (isShim(path) && shim.state === 'not executable' ? fail('EACCES') : real.accessSync(path, ...rest));
  return { ...real, lstatSync, accessSync, default: { ...real.default, lstatSync, accessSync } };
});

const { buildCodexDirectTaskArgv, codexDirectTask, directPushRefusalFault, runCodexDirectExec } = await import('../codex-direct-task.mjs');

const roots = [];
const made = () => { const root = mkdtempSync(join(tmpdir(), 'made-up-shims-')); roots.push(root); return root; };
afterEach(() => { shim.state = 'ok'; for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

const WAYS = [['build', {}], ['review', { review: true }], ['resume', { resumeThreadId: 'thread-9' }]];
const FAULTS = [
  ['missing', 'it is missing or not executable'],
  ['link', 'it is not a plain file'],
  ['not executable', 'it is missing or not executable'],
];
const refusal = (why) => `codex-direct-task: the \`git push\` refusal cannot run (${why}); Codex was not started`;

describe.each(FAULTS)('the direct task whose shim is %s', (state, why) => {
  it.each(WAYS)('refuses a %s before anything is written or started', async (_way, options) => {
    shim.state = state;
    const root = made();
    // Made-up secrets, in the shapes an error text could leak them: quoted with blanks, lowercase, over lines, cut short.
    const value = randomBytes(24).toString('hex');
    const env = { PATH: '/usr/bin:/bin', HOME: root, made_up_secret: `"${value} and more"\n${value.slice(0, 12)}` };
    const spawnFn = vi.fn();
    const logFile = join(root, 'events.jsonl');
    const error = await runCodexDirectExec({ dir: root, gitDir: root, task: `made-up task ${value}`, logFile,
      stream: false, spawnFn, env, ...options }).then(() => null, (e) => e);
    expect(error?.message).toBe(refusal(why));
    expect(spawnFn).not.toHaveBeenCalled();
    expect(existsSync(logFile)).toBe(false);
  });

  it('refuses the whole task before it makes a clone', async () => {
    shim.state = state;
    const mkTempDir = vi.fn();
    const spawnFn = vi.fn();
    const execFn = vi.fn();
    await expect(codexDirectTask({ task: 'made-up task', repoRoot: made(), mkTempDir, spawnFn, execFn, log: false }))
      .rejects.toThrow(refusal(why));
    expect([mkTempDir.mock.calls, spawnFn.mock.calls, execFn.mock.calls]).toEqual([[], [], []]);
  });
});

describe('the check of the shim, on real files', () => {
  const shims = (mode = 0o755, root = made()) => {
    const dir = join(root, 'codex-direct-shims');
    mkdirSync(dir, { recursive: true });
    if (mode !== null) { writeFileSync(join(dir, 'git'), '#!/bin/sh\nexit 0\n'); chmodSync(join(dir, 'git'), mode); }
    return dir;
  };

  it('passes the shim of this checkout, and a plain executable file in its own folder', () => {
    expect(directPushRefusalFault()).toBe(null);
    expect(directPushRefusalFault(shims())).toBe(null);
  });
  it('a missing shim', () => expect(directPushRefusalFault(shims(null))).toBe('it is missing or not executable'));
  it('a shim that lost its executable bits', () => expect(directPushRefusalFault(shims(0o644))).toBe('it is missing or not executable'));
  it('a folder in its place', () => {
    const dir = shims(null);
    mkdirSync(join(dir, 'git'));
    expect(directPushRefusalFault(dir)).toBe('it is not a plain file');
  });
  it('a link in its place', () => {
    const dir = shims(null);
    symlinkSync(join(shims(), 'git'), join(dir, 'git'));
    expect(directPushRefusalFault(dir)).toBe('it is not a plain file');
  });
  it('a shim folder that leads to another checkout', () => {
    const root = made();
    symlinkSync(shims(), join(root, 'codex-direct-shims'));
    expect(directPushRefusalFault(join(root, 'codex-direct-shims'))).toBe('it is not in its own checkout');
  });
  it('a folder name that would split in PATH', () => {
    expect(directPushRefusalFault(shims(0o755, join(made(), 'made:up')))).toBe('its folder cannot stand in PATH');
  });
});

describe('the model\'s commands in a direct task', () => {
  it.each(WAYS)('get no login shell, on a %s', (_way, options) => {
    const argv = buildCodexDirectTaskArgv({ cwd: '/made-up', env: { PATH: '/usr/bin:/bin' }, ...options });
    expect(argv.filter((arg) => arg.startsWith('allow_login_shell'))).toEqual(['allow_login_shell=false']);
    const at = argv.indexOf('allow_login_shell=false');
    expect(argv[at - 1]).toBe('-c');
    expect(argv.indexOf('resume') === -1 || at < argv.indexOf('resume')).toBe(true);
  });
});
