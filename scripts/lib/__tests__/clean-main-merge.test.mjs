import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import * as clean from '../clean-main-merge.mjs';

const P = 'a'.repeat(40), H = 'b'.repeat(40), M = 'c'.repeat(40), ID = 'd'.repeat(40);
const dirs = [];
afterEach(() => { dirs.splice(0).forEach(d => rmSync(d, { recursive: true, force: true })); });
function fixture() {
  const cwd = mkdtempSync(join(tmpdir(), 's2-git-')); dirs.push(cwd);
  const exec = vi.fn((_file, args) => {
    if (args[0] === 'rev-list') return `${H} ${P} ${M}\n`;
    if (args[0] === 'merge-base' && args[1] !== '--is-ancestor') return M;
    if (args[0] === 'patch-id') return `${ID} ${H}\n`;
    return '';
  });
  return { cwd, exec, env: {}, head: H, mainRef: 'origin/main' };
}
describe('S2 local clean merge proof', () => {
  it('S2 proof accepts exactly two parents on main and an empty remerge-diff', () => {
    const f = fixture();
    expect(clean.cleanMergeSource(f)).toMatchObject({ ok: true, fromSha: P, mainParent: M });
    expect(clean.cleanMergePatchId({ ...f, sha: H })).toBe(ID);
  });
  it.each(['single parent', 'three parents', 'dirty', 'missing', 'off main', 'timeout'])(
    'S2 proof refuses %s', kind => {
      const f = fixture(), original = f.exec.getMockImplementation();
      f.exec.mockImplementation((file, args, options) => {
        if (kind === 'missing' || kind === 'timeout' || kind === 'off main' && args[0] === 'merge-base') throw Error(kind);
        if (args[0] === 'rev-list' && kind === 'single parent') return `${H} ${P}`;
        if (args[0] === 'rev-list' && kind === 'three parents') return `${H} ${P} ${M} ${ID}`;
        if (args[0] === 'show' && kind === 'dirty') return 'diff';
        return original(file, args, options);
      });
      expect(clean.cleanMergeSource(f).ok).toBe(false);
    });
  it.each([undefined, '', null, 42])('S2 H6 invalid cwd %j refuses before exec', cwd => {
    const f = fixture();
    expect(clean.cleanMergeSource({ ...f, cwd }).ok).toBe(false);
    expect(clean.cleanMergePatchId({ ...f, cwd, sha: H })).toBeNull();
    expect(f.exec).not.toHaveBeenCalled();
  });
  it.each(['-x', 'a b', '', null, 42])('S2 H6 invalid mainRef %j refuses before exec', mainRef => {
    const f = fixture();
    expect(clean.cleanMergeSource({ ...f, mainRef }).ok).toBe(false);
    expect(clean.cleanMergePatchId({ ...f, mainRef, sha: H })).toBeNull();
    expect(f.exec).not.toHaveBeenCalled();
  });
  it.each(['origin/main', 'refs/remotes/up/main'])('S2 H6 every call binds checkout and base %s', mainRef => {
    const f = fixture();
    clean.cleanMergeSource({ ...f, mainRef }); clean.cleanMergePatchId({ ...f, mainRef, sha: H });
    for (const [, , options] of f.exec.mock.calls) expect(options.cwd).toBe(f.cwd);
    expect(f.exec.mock.calls.filter(([, a]) => a[0] === 'merge-base').every(([, a]) => a.includes(mainRef))).toBe(true);
  });
  it('S2 H1 H2 H3 H5 hardens every call and cannot raise resource bounds', () => {
    const f = fixture(), env = { PATH: '/fixture/bin', GIT_DIR: '/bad', GIT_OBJECT_DIRECTORY: '/bad',
      GIT_ALTERNATE_OBJECT_DIRECTORIES: '/bad', GIT_CONFIG_PARAMETERS: 'bad', GIT_CONFIG_GLOBAL: '/bad' };
    const reader = clean.gitReader({ ...f, env });
    reader('git', ['diff', M, H], { cwd: '/wrong', maxBuffer: 64 * 1024 * 1024, timeout: 999999 });
    const [, args, options] = f.exec.mock.calls[0];
    expect(args).toEqual(expect.arrayContaining(['--no-textconv', '--no-ext-diff', '--ignore-submodules=none']));
    expect(options).toMatchObject({ cwd: f.cwd, timeout: 10000, maxBuffer: 1024 * 1024 });
    for (const key of ['GIT_DIR', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_CONFIG_PARAMETERS']) expect(options.env[key]).toBeUndefined();
    expect(options.env).toMatchObject({ GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
      GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0', GIT_ATTR_NOSYSTEM: '1' });
    expect(options.env.GIT_CONFIG_KEY_0).toBe('core.attributesFile');
    expect(options.env.GIT_CONFIG_VALUE_0).toBe('/dev/null');
    expect(options.env.GIT_CONFIG_KEY_1).toBe('diff.ignoreSubmodules');
    expect(options.env.GIT_CONFIG_VALUE_1).toBe('none');
  });
  it('S2 H4 missing P refuses fetch and poisons only that reader', () => {
    const f = fixture(); f.exec.mockImplementationOnce(() => { throw Error('missing'); });
    expect(clean.cleanMergePatchId({ ...f, sha: P })).toBeNull();
    expect(f.exec).toHaveBeenCalledTimes(1);
    expect(f.exec.mock.calls.some(([, a]) => a[0] === 'fetch')).toBe(false);
    const reader = clean.gitReader(f);
    expect(() => reader('git', ['fetch', 'origin'])).toThrow();
    expect(() => reader('git', ['cat-file', '-e', P])).toThrow();
  });
  it('S2 H4b candidate failure does not poison the next proof or patch-id', () => {
    const f = fixture(); f.exec.mockImplementationOnce(() => { throw Error('missing'); });
    expect(clean.cleanMergeSource(f).ok).toBe(false);
    expect(clean.cleanMergeSource(f).ok).toBe(true);
    expect(clean.cleanMergePatchId({ ...f, sha: H })).toBe(ID);
  });
  it('S2 H5 over-1 MiB stub output refuses and stops later calls', () => {
    const f = fixture(); f.exec.mockReturnValue('x'.repeat(1024 * 1024 + 1));
    expect(clean.cleanMergeSource(f).ok).toBe(false);
    expect(clean.cleanMergePatchId({ ...f, sha: H })).toBeNull();
    expect(f.exec).toHaveBeenCalledTimes(2);
  });
  it('S2 H1 real textconv attributes cannot hide a dirty remerge-diff or change patch-id; replace refs ignored', () => {
    const f = fixture();
    const env = { PATH: process.env.PATH, HOME: f.cwd, TMPDIR: f.cwd, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0' };
    const git = args => execFileSync('git', args, { cwd: f.cwd, env, encoding: 'utf8', timeout: 10000, maxBuffer: 1024 * 1024 });
    git(['init', '-q', '-b', 'main']); git(['config', 'user.name', 'Fixture']); git(['config', 'user.email', 'fixture@example.invalid']);
    writeFileSync(join(f.cwd, 'data'), 'base\n'); git(['add', '.']); git(['commit', '-qm', 'base']);
    git(['checkout', '-qb', 'work']); writeFileSync(join(f.cwd, 'data'), 'work\n'); git(['commit', '-qam', 'work']);
    const p = git(['rev-parse', 'HEAD']).trim();
    git(['checkout', '-q', 'main']); writeFileSync(join(f.cwd, 'other'), 'main\n'); git(['add', '.']); git(['commit', '-qm', 'main']);
    git(['checkout', '-q', 'work']); git(['merge', '--no-ff', '--no-commit', 'main']);
    writeFileSync(join(f.cwd, 'data'), 'extra resolution\n'); git(['add', '.']); git(['commit', '-qm', 'dirty merge']);
    const head = git(['rev-parse', 'HEAD']).trim(), options = { cwd: f.cwd, exec: execFileSync, env, mainRef: 'main', head };
    const id = clean.cleanMergePatchId({ ...options, sha: p });
    git(['config', 'diff.fixture.textconv', 'true']); git(['config', 'diff.ignoreSubmodules', 'all']);
    writeFileSync(join(f.cwd, '.git', 'info', 'attributes'), '* diff=fixture\n');
    expect(clean.cleanMergePatchId({ ...options, sha: p })).toBe(id);
    expect(clean.cleanMergeSource(options).ok).toBe(false);
    git(['replace', head, p]);
    expect(clean.cleanMergeSource(options).ok).toBe(false);
  });
});

function localRepo() {
  const f = fixture(), env = { PATH: process.env.PATH, HOME: f.cwd, TMPDIR: f.cwd, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0' };
  const git = args => execFileSync('git', args, { cwd: f.cwd, env, encoding: 'utf8', timeout: 10000, maxBuffer: 4 * 1024 * 1024 });
  git(['init', '-q', '-b', 'main']); git(['config', 'user.name', 'Fixture']); git(['config', 'user.email', 'fixture@example.invalid']);
  writeFileSync(join(f.cwd, 'file'), 'base\n'); git(['add', '.']); git(['commit', '-qm', 'base']);
  const base = git(['rev-parse', 'HEAD']).trim();
  return { ...f, env, git, base, exec: execFileSync, mainRef: 'main' };
}
it('S2 H2 diff.ignoreSubmodules=all cannot hide a submodule change', () => {
  const f = localRepo();
  writeFileSync(join(f.cwd, 'file'), 'second\n'); f.git(['commit', '-qam', 'second']);
  const second = f.git(['rev-parse', 'HEAD']).trim();
  f.git(['update-index', '--add', '--cacheinfo', `160000,${f.base},sub`]); f.git(['commit', '-qm', 'gitlink']);
  const before = f.git(['rev-parse', 'HEAD']).trim();
  f.git(['update-index', '--cacheinfo', `160000,${second},sub`]); f.git(['commit', '-qm', 'move gitlink']);
  const after = f.git(['rev-parse', 'HEAD']).trim(); f.git(['config', 'diff.ignoreSubmodules', 'all']);
  const output = clean.gitReader(f)('git', ['diff', before, after]);
  expect(output).toContain(`-Subproject commit ${f.base}`); expect(output).toContain(`+Subproject commit ${second}`);
});
it('S2 H5 a real 2 MiB contribution returns null', () => {
  const f = localRepo(); f.git(['checkout', '-qb', 'work']);
  writeFileSync(join(f.cwd, 'file'), 'x'.repeat(2 * 1024 * 1024) + '\n'); f.git(['commit', '-qam', 'oversized']);
  const sha = f.git(['rev-parse', 'HEAD']).trim();
  expect(clean.cleanMergePatchId({ ...f, sha })).toBeNull();
});
it('S2 proof real clean two-parent merge carries from first parent on configured main', () => {
  const f = localRepo(); f.git(['checkout', '-qb', 'work']);
  writeFileSync(join(f.cwd, 'file'), 'work\n'); f.git(['commit', '-qam', 'work']);
  const p = f.git(['rev-parse', 'HEAD']).trim(); f.git(['checkout', '-q', 'main']);
  writeFileSync(join(f.cwd, 'other'), 'main\n'); f.git(['add', '.']); f.git(['commit', '-qm', 'main']);
  const m = f.git(['rev-parse', 'HEAD']).trim(); f.git(['checkout', '-q', 'work']); f.git(['merge', '--no-ff', '-qm', 'merge', 'main']);
  const head = f.git(['rev-parse', 'HEAD']).trim();
  expect(clean.cleanMergeSource({ ...f, head })).toMatchObject({ ok: true, fromSha: p, mainParent: m });
  expect(clean.cleanMergePatchId({ ...f, sha: p })).toBe(clean.cleanMergePatchId({ ...f, sha: head }));
});
