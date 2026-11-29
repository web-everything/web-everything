import { afterEach, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFakeGithub, listCommits } from './helpers/fake-gh.mjs';

const roots = [];
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'head-commit-fidelity-'));
  roots.push(root);
  const config = join(root, 'gitconfig');
  writeFileSync(config, '');
  vi.stubEnv('GIT_CONFIG_GLOBAL', config);
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-28T12:00:00Z'));
  return root;
}

it('literal owner/repo placeholders reach the real shim and select the injected cwd repository', () => {
  const root = fixture();
  const cwd = join(root, 'checkout');
  mkdirSync(cwd);
  const head = 'a'.repeat(40);
  const date = '2026-11-27T09:00:00Z';
  const fake = createFakeGithub({ root: join(root, 'fake'), repos: [
    { slug: 'fixture/other', originPath: cwd, headCommitDates: { [head]: '2020-01-01T00:00:00Z' } },
    { slug: 'fixture/selected', originPath: cwd, headCommitDates: { [head]: date } },
  ] });
  const log = join(root, 'remote-call.json');
  const preload = join(root, 'preload.mjs');
  writeFileSync(preload, `
    import cp from 'node:child_process';
    import { writeFileSync } from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    Date.now = () => ${Date.parse('2026-11-28T12:00:00Z')};
    cp.execFileSync = (file, args, opts) => {
      if (file !== 'git' || JSON.stringify(args) !== JSON.stringify(['remote', 'get-url', 'origin'])
        || opts.cwd !== ${JSON.stringify(cwd)}) throw Error('unexpected external call');
      writeFileSync(${JSON.stringify(log)}, JSON.stringify({ file, args, cwd: opts.cwd }));
      return 'https://github.com/fixture/selected.git\\n';
    };
    syncBuiltinESMExports();
  `);
  const argv = ['api', `repos/{owner}/{repo}/git/commits/${head}`];
  const result = spawnSync(process.execPath, ['--import', preload,
    join(dirname(fileURLToPath(import.meta.url)), 'helpers/fake-gh-shim.mjs'), ...argv], {
    cwd, env: { ...process.env, ...fake.env }, encoding: 'utf8', timeout: 10_000, maxBuffer: 4 * 1024 * 1024,
  });
  expect(result.status, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout)).toEqual({ sha: head, committer: { date } });
  expect(JSON.parse(readFileSync(log, 'utf8'))).toEqual({ file: 'git', args: ['remote', 'get-url', 'origin'], cwd });
  expect(fake.calls().map(call => call.argv)).toEqual([argv]);
  expect(fake.calls().every(call => !call.argv.includes(''))).toBe(true);
});

it('uncapped and capped fake commit lists both use GitHub oldest-first order', () => {
  const root = fixture();
  const git = (args, input) => {
    const result = spawnSync('git', args, { cwd: root, env: process.env, input,
      encoding: 'utf8', timeout: 10_000, maxBuffer: 4 * 1024 * 1024 });
    expect(result.status, result.stderr).toBe(0);
    return result.stdout.trim();
  };
  git(['init', '-b', 'main']);
  const data = Array.from({ length: 4 }, (_, i) =>
    `commit refs/heads/${i === 0 ? 'main' : 'fixture'}\nmark :${i + 1}\nauthor Fixture <fixture@example.test> ${1700000000 + i} +0000\ncommitter Fixture <fixture@example.test> ${1700000000 + i} +0000\ndata 1\nx\n${i ? `from :${i}\n` : ''}\n`).join('') + 'done\n';
  git(['fast-import', '--quiet'], data);
  const expected = git(['rev-list', '--reverse', 'main..fixture']).split('\n');
  const uncapped = listCommits(root, 'main', 'fixture');
  const capped = listCommits(root, 'main', 'fixture', { commitsLimit: 2 });
  expect(uncapped.map(commit => commit.oid)).toEqual(expected);
  expect(capped).toEqual(uncapped.slice(0, 2));
  expect(uncapped.map(commit => commit.committedDate)).toEqual([...uncapped.map(commit => commit.committedDate)].sort());
});
