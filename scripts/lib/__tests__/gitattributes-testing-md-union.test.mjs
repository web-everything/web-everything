// @vitest-environment node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const candidateAttributes = fileURLToPath(new URL('../../../.gitattributes', import.meta.url));
const target = 'docs/agent/testing.md';
const unspecified = `${target}: merge: unspecified\n`;
const temporaryDirs = [];

afterEach(() => {
  for (const dir of temporaryDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function fixture({ candidate = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gattr-'));
  temporaryDirs.push(dir);
  const root = path.join(dir, 'repo');
  fs.mkdirSync(root);
  const emptyConfig = path.join(dir, 'empty.gitconfig');
  const emptyAttributes = path.join(dir, 'empty.attributes');
  fs.writeFileSync(emptyConfig, '');
  fs.writeFileSync(emptyAttributes, '');
  const env = {
    PATH: process.env.PATH,
    TMPDIR: dir,
    HOME: dir,
    XDG_CONFIG_HOME: dir,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_ATTR_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: emptyConfig,
    GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z',
    GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
  };
  function git(args, { isolateAttributes = true } = {}) {
    const result = spawnSync('git', [
      ...(isolateAttributes ? ['-c', `core.attributesFile=${emptyAttributes}`] : []),
      '-c', 'user.name=Fixture', '-c', `user.email=${['t', 'example.invalid'].join('@')}`,
      ...args,
    ], { cwd: root, env, encoding: 'utf8', timeout: 10000, maxBuffer: 1024 * 1024 });
    if (result.error) throw result.error;
    return result;
  }
  function ok(args) {
    const result = git(args);
    expect(result.status, `${args.join(' ')}: ${result.stderr}`).toBe(0);
    return result.stdout;
  }
  function write(file, content) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  }
  ok(['init', '--initial-branch=base']);
  const help = git(['merge-tree', '-h']);
  expect(`${help.stdout}${help.stderr}`, 'Git must support merge-tree --write-tree').toContain('--write-tree');
  write('.gitattributes', candidate ? fs.readFileSync(candidateAttributes, 'utf8') : '');
  return { dir, env, git, ok, write };
}

function history(f, base, a, b) {
  f.write(target, base);
  f.ok(['add', '.']);
  f.ok(['commit', '-m', 'base']);
  for (const [branch, content] of [['a', a], ['b', b]]) {
    f.ok(['checkout', '-b', branch, 'base']);
    f.write(target, content);
    f.ok(['commit', '-am', branch]);
  }
  return f.git(['merge-tree', '--write-tree', 'a', 'b']);
}

const base = '# Testing\nline two\nline three\nline four\n';

describe('.gitattributes', () => {
  it('does not select a merge driver for docs/agent/testing.md', () => {
    const f = fixture();
    expect(f.ok(['check-attr', 'merge', '--', target])).toBe(unspecified);
  });

  it('conflicting same-line testing edits remain conflicted', () => {
    const f = fixture();
    const result = history(f, base, base.replace('line three', 'side a'), base.replace('line three', 'side b'));
    expect(result.status, result.stderr).toBe(1);
    expect(result.stdout).toContain(`CONFLICT (content): Merge conflict in ${target}`);
  });

  it('independent-line edits still merge', () => {
    const f = fixture();
    const result = history(f, base, base.replace('# Testing', '# Changed'), base.replace('line three', 'side b'));
    expect(result.status, result.stderr).toBe(0);
    const tree = result.stdout.trim();
    expect(f.ok(['cat-file', '-p', `${tree}:${target}`])).toBe('# Changed\nline two\nside b\nline four\n');
  });

  it('two sections inserted after the title conflict', () => {
    const f = fixture();
    const result = history(f, base,
      base.replace('# Testing\n', '# Testing\n\n## Section A\nalpha\n'),
      base.replace('# Testing\n', '# Testing\n\n## Section B\nbeta\n'));
    expect(result.status, result.stderr).toBe(1);
    expect(result.stdout).toContain(`CONFLICT (content): Merge conflict in ${target}`);
  });

  it('isolation self-check', () => {
    const f = fixture({ candidate: false });
    const poisonAttributes = path.join(f.dir, 'poison.attributes');
    const poisonConfig = path.join(f.dir, 'poison.gitconfig');
    fs.writeFileSync(poisonAttributes, `${target} merge=union\n`);
    fs.writeFileSync(poisonConfig, `[core]\nattributesFile = ${JSON.stringify(poisonAttributes)}\n`);
    f.env.GIT_CONFIG_GLOBAL = poisonConfig;
    const reachable = f.git(['check-attr', 'merge', '--', target], { isolateAttributes: false });
    expect(reachable.status, reachable.stderr).toBe(0);
    expect(reachable.stdout).toBe(`${target}: merge: union\n`);
    expect(f.ok(['check-attr', 'merge', '--', target])).toBe(unspecified);
  });
});
