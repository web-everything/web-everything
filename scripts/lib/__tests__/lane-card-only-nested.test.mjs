/** @file lane-card-only-nested.test.mjs — "only cards changed" is not said of a checkout that holds a nested repository. */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { localDiffIsCardOnly } from '../verify-lane-gate.mjs';

let repo;
const git = (args, cwd = repo) => execFileSync('git', args, { cwd, encoding: 'utf8' });
const commit = (message, cwd = repo) => git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '--quiet', '-m', message], cwd);
const cardOnly = () => localDiffIsCardOnly({ runGit: (args) => git(args) });
const nested = () => {
  const dir = join(repo, 'inner');
  git(['init', '--quiet', dir]);
  writeFileSync(join(dir, 'n.txt'), 'one\n');
  git(['add', 'n.txt'], dir);
  commit('inner', dir);
  git(['add', 'inner']);
  commit('holds inner');
  // A diff now says nothing about what changed inside it.
  git(['config', 'diff.ignoreSubmodules', 'all']);
  return dir;
};
const editCard = () => writeFileSync(join(repo, 'backlog', '1-card.md'), 'edited\n');

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), 'lane-card-only-'));
  git(['init', '--quiet', '--initial-branch=main']);
  mkdirSync(join(repo, 'backlog'));
  writeFileSync(join(repo, 'backlog', '1-card.md'), 'card\n');
  git(['add', 'backlog']);
  commit('card');
});
afterEach(() => { rmSync(repo, { recursive: true, force: true }); });

describe('localDiffIsCardOnly', () => {
  it('says so for an edited card and nothing else', () => {
    git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
    editCard();
    expect(cardOnly()).toBe(true);
  });

  it('does not say so when a file of a nested repository changed too', () => {
    const inner = nested();
    git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
    editCard();
    writeFileSync(join(inner, 'n.txt'), 'two\n');
    expect(cardOnly()).toBe(false);
  });
});
