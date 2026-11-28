import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFakeGithub, listCommits } from './helpers/fake-gh.mjs';
import { readHeadCommitDate } from '../head-commit-date.mjs';

describe('exact-head fake GitHub fidelity', () => {
  const now = Date.parse('2026-11-27T12:00:00Z');
  let root, origin, git, sha, first, tree, date;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'exact-head-fidelity-'));
    origin = join(root, 'origin.git');
    for (const [key, value] of Object.entries({ HOME: root, TMPDIR: root, GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_SYSTEM: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_COUNT: '0',
      GIT_CONFIG_PARAMETERS: '', GIT_DIR: '', GIT_WORK_TREE: '', GIT_COMMON_DIR: '',
      GIT_OBJECT_DIRECTORY: '', GIT_ALTERNATE_OBJECT_DIRECTORIES: '', NODE_OPTIONS: '' })) vi.stubEnv(key, value);
    // Empty optional Git location variables must be absent, rather than an empty git-dir.
    for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_CONFIG_PARAMETERS']) delete process.env[key];
    vi.spyOn(Date, 'now').mockReturnValue(now);
    git = (args, input) => execFileSync('git', args, { cwd: root, env: process.env, input,
      encoding: 'utf8', timeout: 10_000, maxBuffer: 4 * 1024 * 1024 }).trim();
    git(['init', '--bare', '--initial-branch=main', origin]);
    const stream = Array.from({ length: 4 }, (_, i) => `commit refs/heads/${i ? 'topic' : 'main'}\nmark :${i + 1}\ncommitter Fixture <fixture@example.test> ${1700000000 + i} +0000\ndata 2\nx\n${i ? `from :${i}\n` : ''}\n`).join('');
    git(['--git-dir', origin, 'fast-import', '--quiet'], stream);
    sha = git(['--git-dir', origin, 'rev-parse', 'topic']);
    first = git(['--git-dir', origin, 'rev-parse', 'topic~2']);
    tree = git(['--git-dir', origin, 'rev-parse', 'topic^{tree}']);
    date = git(['--git-dir', origin, 'show', '-s', '--format=%cI', `${sha}^{commit}`]);
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true }); });

  function fixture(over = {}) {
    const fakeRoot = join(root, 'github');
    const fake = createFakeGithub({ root: fakeRoot, repos: [{ slug: 'o/n', originPath: origin, ...over }] });
    const number = fake.openPr({ repo: 'o/n', head: 'topic', title: 'fixture', now });
    const preload = join(root, 'clock.cjs');
    writeFileSync(preload, `Date.now = () => ${now};`);
    const env = { ...process.env, ...fake.env, NODE_OPTIONS: `--require=${preload}` };
    const exec = (_file, args, opts) => execFileSync(join(fakeRoot, 'bin/gh'), args, { ...opts, cwd: root, env });
    const api = oid => spawnSync(join(fakeRoot, 'bin/gh'), ['api', `repos/o/n/git/commits/${oid}`], {
      cwd: root, env, encoding: 'utf8', timeout: 10_000, maxBuffer: 4 * 1024 * 1024,
    });
    return { fake, number, exec, api, stored: () => JSON.parse(readFileSync(join(fakeRoot, 'store.json'), 'utf8')).repos['o/n'] };
  }

  it('no date table uses git-show commit fallback and rejects a non-commit OID with 404', () => {
    const { exec, number, api, stored } = fixture();
    expect(stored()).not.toHaveProperty('commitDates');
    expect(readHeadCommitDate({ repo: 'o/n', number, headRefOid: sha.toUpperCase(), exec, now: () => now })).toBe(date);
    const result = api(tree);
    expect(result.error).toBeUndefined(); expect(result.status).toBe(1); expect(result.stderr).toContain('404');
  });
  it('an explicit empty date table refuses even a real commit without falling back to git', () => {
    const { api } = fixture({ commitDates: {} });
    const result = api(sha);
    expect(result.error).toBeUndefined(); expect(result.status).toBe(1); expect(result.stderr).toContain('404');
  });
  it('an uppercase API request echoes the canonical lowercase SHA', () => {
    const { api } = fixture({ commitDates: { [sha]: date } });
    const result = api(sha.toUpperCase());
    expect(result.error).toBeUndefined(); expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ sha, committer: { date } });
  });
  it('uncapped commit lists remain oldest-first and each PR reads its own live branch head', () => {
    const { fake, number } = fixture({ liveHeadRefOid: 'f'.repeat(40) });
    git(['--git-dir', origin, 'update-ref', 'refs/heads/other', 'topic~1']);
    const other = fake.openPr({ repo: 'o/n', head: 'other', title: 'other', now });
    expect(listCommits(origin, 'main', 'topic', { commitsLimit: 0 }).map(c => c.oid)).toEqual([
      first, git(['--git-dir', origin, 'rev-parse', 'topic~1']), sha,
    ]);
    expect(fake.pr('o/n', number).headRefOid).toBe(sha);
    expect(fake.pr('o/n', other).headRefOid).toBe(git(['--git-dir', origin, 'rev-parse', 'topic~1']));
  });
});
