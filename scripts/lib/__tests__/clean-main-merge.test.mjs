import { afterEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { proveCleanMainMerge, cleanMergePatchId } from '../clean-main-merge.mjs';

const roots = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
function fixture(conflict = false) {
  const cwd = mkdtempSync(join(tmpdir(), 'clean-main-merge-')); roots.push(cwd);
  const env = { PATH: process.env.PATH, HOME: cwd, TMPDIR: cwd, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.test', GIT_COMMITTER_NAME: 'Fixture',
    GIT_COMMITTER_EMAIL: 'fixture@example.test', GIT_AUTHOR_DATE: '2026-11-30T12:00:00Z', GIT_COMMITTER_DATE: '2026-11-30T12:00:00Z' };
  const exec = vi.fn((file, args, options) => execFileSync(file, args, { ...options, env }));
  const git = (...args) => exec('git', args, { cwd, encoding: 'utf8', timeout: 10_000, maxBuffer: 1024 * 1024 }).trim();
  git('init', '-q', '-b', 'main'); git('config', 'core.hooksPath', '/dev/null');
  writeFileSync(join(cwd, 'base'), 'base\n'); git('add', '.'); git('commit', '-qm', 'base');
  git('checkout', '-qb', 'topic'); writeFileSync(join(cwd, conflict ? 'base' : 'topic'), 'topic\n');
  git('add', '.'); git('commit', '-qm', 'topic'); const fromSha = git('rev-parse', 'HEAD');
  git('checkout', '-q', 'main'); writeFileSync(join(cwd, conflict ? 'base' : 'main'), 'main\n');
  git('add', '.'); git('commit', '-qm', 'main'); const mainParent = git('rev-parse', 'HEAD');
  git('checkout', '-q', 'topic');
  try { git('merge', '--no-ff', '--no-edit', 'main'); } catch (error) { if (!conflict) throw error;
    writeFileSync(join(cwd, 'base'), 'resolved\n'); git('add', '.'); git('commit', '-qm', 'resolved'); }
  const head = git('rev-parse', 'HEAD'); exec.mockClear();
  return { cwd, exec, git, fromSha, mainParent, head, mainRef: 'main' };
}
describe('clean main merge proof', () => {
  it('proves a clean two-parent merge of main', () => {
    const f = fixture(); expect(proveCleanMainMerge(f)).toMatchObject({ ok: true, fromSha: f.fromSha, mainParent: f.mainParent });
    expect(f.exec.mock.calls.every(([, , o]) => o.cwd === f.cwd && o.timeout === 10_000 && o.maxBuffer === 1024 * 1024)).toBe(true);
  });
  it.each(['one parent', 'three parents', 'parent 2 not on main', 'first parent not P', 'missing H', 'missing P', 'missing main'])('refuses %s', kind => {
    const f = fixture();
    if (kind === 'one parent') f.head = f.fromSha;
    if (kind === 'three parents') f.head = f.git('commit-tree', f.git('rev-parse', 'HEAD^{tree}'), '-p', f.head, '-p', f.fromSha, '-p', f.mainParent, '-m', 'octopus');
    if (kind === 'parent 2 not on main') f.mainRef = f.fromSha;
    if (kind === 'first parent not P') f.fromSha = f.mainParent;
    if (kind === 'missing H') f.head = 'd'.repeat(40);
    if (kind === 'missing P') f.fromSha = 'd'.repeat(40);
    if (kind === 'missing main') f.mainRef = 'absent-main';
    expect(proveCleanMainMerge(f).ok).toBe(false);
    expect(f.exec.mock.calls.some(([, args]) => args[0] === 'fetch')).toBe(false);
  });
  it('refuses a hand-resolved conflicted merge (non-empty remerge-diff)', () => expect(proveCleanMainMerge(fixture(true)).ok).toBe(false));
  it.each(['git error', 'timeout', 'output over 1 MiB', 'unknown --remerge-diff', 'unknown output'])('refuses %s', kind => {
    const f = fixture(), real = f.exec;
    f.exec = (file, args, options) => {
      if (args.includes('--remerge-diff')) {
        if (kind === 'output over 1 MiB') return 'x'.repeat(1024 * 1024 + 1);
        if (kind === 'unknown output') return undefined;
        throw Object.assign(Error(kind), { code: kind === 'timeout' ? 'ETIMEDOUT' : 129 });
      }
      return real(file, args, options);
    };
    expect(proveCleanMainMerge(f).ok).toBe(false);
  });
  it('patch-id adapter runs git in the proof checkout, not the process cwd, and uses mainRef, not origin/main', () => {
    const f = fixture(); const id = cleanMergePatchId({ ...f, sha: f.head });
    expect(id).toMatch(/^[0-9a-f]{40}$/);
    expect(f.exec.mock.calls.every(([, , o]) => o.cwd === f.cwd && o.timeout === 10_000)).toBe(true);
    expect(f.exec.mock.calls.some(([, args]) => args.includes('origin/main'))).toBe(false);
    expect(f.exec.mock.calls.some(([, args]) => args[0] === 'merge-base' && args[1] === 'main')).toBe(true);
  });
  it('patch-id adapter timeout → null → no carry, with no fetch fallback', () => {
    const exec = vi.fn(() => { throw Object.assign(Error('timeout'), { code: 'ETIMEDOUT' }); });
    expect(cleanMergePatchId({ exec, cwd: roots[0] ?? tmpdir(), mainRef: 'main', sha: 'a'.repeat(40) })).toBeNull();
    expect(exec.mock.calls.some(([, args]) => args[0] === 'fetch')).toBe(false);
  });
});
