// @vitest-environment node
// The diff text, the paths and `revSha` come from one commit, whatever a parallel fetch does to the ref meanwhile.
import { describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ghPrView, readPr } from '../review-pr-io.mjs';

// Only `gh` is faked (it answers with the arguments it was given); git runs for real.
vi.mock('node:child_process', async original => {
  const actual = await original();
  return { ...actual, execFileSync: (cmd, args, options) => (cmd === 'gh' ? JSON.stringify(args) : actual.execFileSync(cmd, args, options)) };
});

/** A lane ref at `first` (one harmless file); `second` adds another file. `moveOn` moves the ref after a matching git call. */
function read({ moveOn = () => false, viewHead = first => first } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'pinned-head-'));
  const git = (...args) => String(execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })).trim();
  try {
    git('init', '-q'); git('config', 'user.email', 'fixture@example.test'); git('config', 'user.name', 'Fixture');
    writeFileSync(join(root, 'file.txt'), 'base\n'); git('add', '.'); git('commit', '-qm', 'base');
    git('update-ref', 'refs/remotes/origin/main', git('rev-parse', 'HEAD'));
    writeFileSync(join(root, 'file.txt'), 'base\nharmless\n'); git('commit', '-qam', 'first');
    const first = git('rev-parse', 'HEAD'); git('update-ref', 'refs/remotes/origin/lane/test', first);
    writeFileSync(join(root, 'worker.js'), 'export default 1;\n'); git('add', '.'); git('commit', '-qm', 'second');
    const second = git('rev-parse', 'HEAD');
    let moved = false;
    const out = readPr({ pr: 7, repo: 'o/n', cwd: root, originRepo: () => 'o/n', env: {},
      exec: (file, args, options) => {
        if (args.includes('fetch')) return '';
        const answer = execFileSync(file, args, { ...options, cwd: root });
        if (!moved && moveOn(args)) { moved = true; git('update-ref', 'refs/remotes/origin/lane/test', second); }
        return answer;
      },
      readView: () => ({ number: 7, state: 'OPEN', title: 't', body: '', headRefName: 'lane/test', labels: [], files: [], comments: [],
        ...(viewHead(first) ? { headRefOid: viewHead(first) } : {}) }) });
    return { out, first, second, moved };
  } finally { rmSync(root, { recursive: true, force: true }); }
}

describe('the head is resolved once and everything is read from that commit', () => {
  it.each([
    ['the head was resolved, before the text diff', args => args.includes('rev-parse') && args.some(a => String(a).includes('origin/lane/test'))],
    ['the text diff', args => args.includes('diff') && !args.includes('--numstat') && !args.includes('--name-only')],
    ['the path list', args => args.includes('--name-only')],
  ])('the ref moving right after %s changes nothing that was read', (_name, moveOn) => {
    const { out, first, moved } = read({ moveOn });
    expect(moved).toBe(true);
    expect(out.net.revSha).toBe(first);
    expect(out.net.paths).toEqual(['file.txt']);
    expect(out.diff.text).not.toContain('worker.js');
    expect(out.net.rev).toBe('origin/lane/test');
    expect(out.headMismatch).toBeUndefined();
  });

  it('a commit that is not the head GitHub named is said so; a view without the field says nothing', () => {
    expect(read({ viewHead: () => 'c'.repeat(40) }).out.headMismatch).toBe(true);
    expect(read({ viewHead: first => first.toUpperCase() }).out.headMismatch).toBeUndefined();
    expect(read({ viewHead: () => null }).out.headMismatch).toBeUndefined();
  });

  it('the gh view asks for the head in the same call', () => {
    const args = ghPrView({ pr: 7, repo: 'o/n' });
    expect(args[args.indexOf('--json') + 1].split(',')).toContain('headRefOid');
  });
});
