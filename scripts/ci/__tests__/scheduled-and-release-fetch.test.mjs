// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import yaml from 'js-yaml';

// With `fetch-depth: 0` the checkout of this repository takes about 20 minutes. The scheduled live suite was
// cancelled in it at the job's limit from 2026-11-30 on, and a cancelled job skips the step that reports.
const dir = new URL('../../../.github/workflows/', import.meta.url);
const job = (file, name) => yaml.load(readFileSync(new URL(file, dir), 'utf8')).jobs[name];
const report = job('live-tests.yml', 'live').steps.at(-1);
const roots = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

describe('live-tests.yml', () => {
  it('checks out only the commit under test', () => {
    const [checkout] = job('live-tests.yml', 'live').steps;
    expect(checkout.uses).toBe('actions/checkout@11d5960a326750d5838078e36cf38b85af677262');
    expect(checkout.with).toBeUndefined(); // the default is one commit
  });

  it('gives every step a limit of its own, together below the limit of the job', () => {
    const { steps, 'timeout-minutes': limit } = job('live-tests.yml', 'live');
    const own = steps.map((s) => s['timeout-minutes']);
    expect(own).toEqual([3, 1, 2, 2, 8, 2]);
    expect(own.reduce((a, b) => a + b)).toBeLessThan(limit);
  });

  it('reports a failure of the suite and of every step before it', () => {
    expect(report.if).toBe("failure() || steps.live.outcome == 'failure'");
  });

  it("goes on after a failed suite, and the step ends with the suite's own exit code", () => {
    const live = job('live-tests.yml', 'live').steps.find((s) => s.id === 'live');
    expect(live['continue-on-error']).toBe(true);
    expect(live.run.trim().endsWith('exit ${PIPESTATUS[0]}')).toBe(true);
  });

  const runReport = (log) => {
    const root = mkdtempSync(join(tmpdir(), 'live-report-'));
    roots.push(root);
    const calls = join(root, 'calls.txt');
    writeFileSync(join(root, 'gh'), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${calls}"\n`);
    chmodSync(join(root, 'gh'), 0o755);
    if (log) writeFileSync(join(root, 'live-tests.log'), log);
    const r = spawnSync('bash', ['-e', '-c', report.run], {
      cwd: root, encoding: 'utf8', env: { PATH: `${root}:/usr/bin:/bin`, GITHUB_REPOSITORY: 'o/r', RUN_URL: 'https://example.test/run/1' },
    });
    return { status: r.status, calls: existsSync(calls) ? readFileSync(calls, 'utf8') : '' };
  };

  it('opens the issue without a log too, and says that the suite never ran', () => {
    const { status, calls } = runReport();
    expect(status).toBe(0);
    expect(calls).toContain('issue create --repo o/r --title health-smell: scheduled live test suite failing');
    expect(calls).toContain('https://example.test/run/1');
    expect(calls).toContain('No test output: a step before the suite failed or reached its time limit.');
  });

  it('shows the end of the log when there is one', () => {
    const { status, calls } = runReport('a red test\n');
    expect(status).toBe(0);
    expect(calls).toContain('a red test');
    expect(calls).not.toContain('No test output');
  });
});

const OWN_HISTORY = "Fetch this commit's own history (blobless)";
const fetchMain = fileURLToPath(new URL('../fetch-main-history.sh', import.meta.url));

describe('publish-contracts.yml on a release branch', () => {
  it("finds where a branch with more than 50 commits of its own left main", () => {
    const root = mkdtempSync(join(tmpdir(), 'release-branch-'));
    roots.push(root);
    const env = {
      PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.test', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.test',
    };
    const [seed, origin, runner] = ['seed', 'origin.git', 'runner'].map((name) => join(root, name));
    const run = (cwd, cmd, args, more) => spawnSync(cmd, args, { cwd, encoding: 'utf8', env: { ...env, ...more } });
    const git = (cwd, ...args) => {
      const r = run(cwd, 'git', args);
      expect(r.status, `git ${args.join(' ')}: ${r.stderr}`).toBe(0);
      return r.stdout.trim();
    };
    const commit = (message) => git(seed, 'commit', '-q', '--allow-empty', '-m', message);

    git(root, 'init', '-q', '-b', 'main', seed);
    commit('fork');
    const fork = git(seed, 'rev-parse', 'HEAD');
    git(seed, 'switch', '-q', '-c', 'release');
    for (let i = 0; i < 60; i += 1) commit(`release ${i}`);
    const sha = git(seed, 'rev-parse', 'HEAD');
    git(seed, 'switch', '-q', 'main');
    commit('main moves on');
    git(root, 'clone', '-q', '--bare', seed, origin);
    git(origin, 'config', 'uploadpack.allowFilter', 'true');
    git(origin, 'config', 'uploadpack.allowAnySHA1InWant', 'true');

    // What actions/checkout does with `fetch-depth: 50`.
    git(root, 'init', '-q', runner);
    git(runner, 'remote', 'add', 'origin', pathToFileURL(origin).href);
    git(runner, 'fetch', '-q', '--no-tags', '--depth=50', 'origin', sha);
    git(runner, 'checkout', '-q', '--detach', sha);

    const main = run(runner, 'sh', [fetchMain]);
    expect(main.status, main.stderr).toBe(0);
    expect(run(runner, 'git', ['merge-base', 'origin/main', 'HEAD']).status).toBe(1);

    const step = job('publish-contracts.yml', 'pack').steps.find((s) => s.name === OWN_HISTORY);
    expect(step, `no step named ${OWN_HISTORY}`).toBeDefined();
    const own = run(runner, 'bash', ['-e', '-c', step.run], { GITHUB_SHA: sha });
    expect(own.status, own.stderr).toBe(0);
    expect(git(runner, 'merge-base', 'origin/main', 'HEAD')).toBe(fork);
  });
});

// publish-contracts.yml may run on a release branch or its tag; release-please.yml runs only on main.
describe.each([['publish-contracts.yml', [OWN_HISTORY]], ['release-please.yml', []]])('the pack and publish jobs of %s', (file, extra) => {
  it("fetches 50 commits and main's history without old files, each with a limit, before anything else", () => {
    const [checkout, history, ...after] = job(file, 'pack').steps;
    expect(checkout).toEqual({ uses: 'actions/checkout@11d5960a326750d5838078e36cf38b85af677262', 'timeout-minutes': 3, with: { 'fetch-depth': 50 } });
    expect(history).toEqual({
      name: 'Fetch main history (blobless)', 'timeout-minutes': 4, run: 'sh scripts/ci/fetch-main-history.sh',
    });
    const own = after.slice(0, extra.length);
    expect(own.map((s) => [s.name, s['timeout-minutes']])).toEqual(extra.map((name) => [name, 4]));
    const rest = after.slice(extra.length);
    // The publish step itself has no limit.
    expect(job(file, 'publish').steps.at(-1).name).toBe('Publish');
    expect(job(file, 'publish').steps.at(-1)['timeout-minutes']).toBeUndefined();
    expect(rest.some((s) => s.run === 'npm run check:standards')).toBe(true);
  });
});
