import { daemonAppEnv } from './fixtures/daemon-app-env.mjs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  resolveRequiredCheck, classifyPr, isRequiredCheckGreen, isRequiredCheckFailed,
  planLabelDrain, revalidateForMerge,
} from '../merge-ai-prs.mjs';
import { aiPr } from './fixtures/merge-ai-prs-fixtures.mjs';
import { completeCommentReadFixture } from './fixtures/complete-comment-read-fixture.mjs';
import { openPrPageFixture } from './fixtures/open-pr-page-fixture.mjs';

const repo = 'web-everything/web-everything';
const sha = '07a3f88b3754b6d514d839a671ca102d770b92d0';
const reviews = (n) => Array.from({ length: n }, () => ({ __typename: 'CheckRun', name: 'review-gate', conclusion: 'SUCCESS' }));
const pr = (statusCheckRollup = reviews(100)) => aiPr({
  number: 3432, headRefOid: sha, headRefName: 'lane/3432', baseRefName: 'main',
  labels: [{ name: 'ready-to-merge' }], statusCheckRollup,
});
const run = (extra = {}) => ({ id: 110975231933, head_sha: sha, name: 'test', status: 'completed', conclusion: 'success', ...extra });
const response = (...pages) => ({ stdout: JSON.stringify(pages.map((check_runs) => ({ check_runs }))) });

describe('required checks beyond the gh listing context cap (#3432)', () => {
  it('makes a PR with exactly 100 contexts and no test merge-eligible from its head check', async () => {
    const listed = pr();
    expect(classifyPr(listed, { defaultBranch: 'main' }).reason).toBe('required check "test" is not green');
    const exec = vi.fn().mockResolvedValue(response([run()]));
    const resolved = await resolveRequiredCheck(listed, { repo, exec });
    expect(classifyPr(resolved, { defaultBranch: 'main' }).decision).toBe('merge');
    expect(exec).toHaveBeenCalledWith('gh', ['api',
      `repos/${repo}/commits/${sha}/check-runs?check_name=test&filter=latest&per_page=100`, '--paginate', '--slurp'],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    expect(listed.statusCheckRollup).toHaveLength(100);
  });

  it.each([0, 99, 101, 112])('resolves a missing check with %i listed contexts', async (count) => {
    const resolved = await resolveRequiredCheck(pr(reviews(count)), { repo, exec: async () => response([run()]) });
    expect(isRequiredCheckGreen(resolved)).toBe(true);
  });

  it('replaces a visible stale green at the cap with the newest failed REST run across pages', async () => {
    const listed = pr([...reviews(99), { name: 'test', conclusion: 'SUCCESS' }]);
    const resolved = await resolveRequiredCheck(listed, { repo,
      exec: async () => response([run({ id: 200, conclusion: 'failure' })], [run({ id: 100 })]),
    });
    expect(isRequiredCheckFailed(resolved)).toBe(true);
    expect(classifyPr(resolved, { defaultBranch: 'main' }).decision).toBe('skip');
  });

  it('uses later pages and never substitutes a branch or another repository', async () => {
    const exec = vi.fn().mockResolvedValue(response([], [run({ name: 'unit / test' })]));
    const resolved = await resolveRequiredCheck(pr([]), { repo: 'owner/other', requiredCheck: 'unit / test', exec });
    expect(isRequiredCheckGreen(resolved, 'unit / test')).toBe(true);
    expect(exec.mock.calls[0][1][1]).toBe(`repos/owner/other/commits/${sha}/check-runs?check_name=unit%20%2F%20test&filter=latest&per_page=100`);
  });

  describe('required commit-status (StatusContext) evidence survives the direct read', () => {
    const status = (state) => ({ __typename: 'StatusContext', context: 'test', state });

    it.each([
      ['SUCCESS', isRequiredCheckGreen, isRequiredCheckFailed],
      ['FAILURE', isRequiredCheckFailed, isRequiredCheckGreen],
    ])('keeps a listed %s status when the head has no check-run of that name', async (state, expected, other) => {
      const resolved = await resolveRequiredCheck(pr([...reviews(99), status(state)]), { repo, exec: async () => response([]) });
      expect(resolved.requiredCheckReadError).toBeUndefined();
      expect(expected(resolved)).toBe(true);
      expect(other(resolved)).toBe(false);
    });

    it('still lets a REST check-run outrank a listed status of the same name', async () => {
      const resolved = await resolveRequiredCheck(pr([...reviews(99), status('SUCCESS')]), {
        repo, exec: async () => response([run({ conclusion: 'failure' })]),
      });
      expect(isRequiredCheckFailed(resolved)).toBe(true);
    });

    it('does not carry a listed check-run of that name over the REST read', async () => {
      const resolved = await resolveRequiredCheck(pr([...reviews(98), status('SUCCESS'), { __typename: 'CheckRun', name: 'test', conclusion: 'SUCCESS' }]), {
        repo, exec: async () => response([run({ conclusion: 'failure' })]),
      });
      expect(isRequiredCheckFailed(resolved)).toBe(true);
    });
  });

  it('does not read directly when the required check is present below the cap', async () => {
    const exec = vi.fn();
    const listed = pr([{ name: 'test', conclusion: 'FAILURE' }]);
    expect(await resolveRequiredCheck(listed, { exec })).toBe(listed);
    expect(exec).not.toHaveBeenCalled();
  });

  it('treats a successful empty read as absent, never green or failed', async () => {
    const resolved = await resolveRequiredCheck(pr(), { exec: async () => response([]) });
    expect(resolved.requiredCheckReadError).toBeUndefined();
    expect(isRequiredCheckGreen(resolved)).toBe(false);
    expect(isRequiredCheckFailed(resolved)).toBe(false);
  });

  it.each(['SUCCESS', 'FAILURE'])('defers a failed direct read without trusting listed %s or marking CI red', async (conclusion) => {
    const onDeferred = vi.fn();
    const resolved = await resolveRequiredCheck(pr([...reviews(99), { name: 'test', conclusion }]), {
      repo, exec: async () => { throw new Error('HTTP 503'); }, onDeferred,
    });
    expect(isRequiredCheckGreen(resolved)).toBe(false);
    expect(isRequiredCheckFailed(resolved)).toBe(false);
    const verdict = classifyPr(resolved, { defaultBranch: 'main' });
    expect(verdict).toMatchObject({ decision: 'skip', reason: expect.stringContaining('deferred this pass: HTTP 503') });
    expect(onDeferred).toHaveBeenCalledWith(verdict.reason);
    expect(planLabelDrain([verdict])).toMatchObject({ ready: [], deferred: [{ num: 3432, waitOn: ['required-check-read'], reason: verdict.reason }] });
    expect(revalidateForMerge(resolved, { defaultBranch: 'main', expectedHeadSha: sha }).decision).toBe('skip');
    const retried = await resolveRequiredCheck(resolved, { repo, exec: async () => response([run()]) });
    expect(classifyPr(retried, { defaultBranch: 'main' }).decision).toBe('merge');
  });

  it.each([
    'not json', '{}', '[]', '[{}]', '{"outcome":"deferred-low-budget"}',
    JSON.stringify([{ check_runs: [run({ head_sha: 'other-head' })] }]),
  ])('defers unusable direct evidence: %s', async (stdout) => {
    const resolved = await resolveRequiredCheck(pr(), { exec: async () => ({ stdout }) });
    expect(resolved.requiredCheckReadError).toContain('direct read failed');
    expect(isRequiredCheckFailed(resolved)).toBe(false);
  });
});

describe('drain CLI required-check fallback wiring', () => {
  let root;
  let noOriginRoot;
  let bin;
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-29T12:00:00Z'));
    root = mkdtempSync(join(tmpdir(), 'drain-check-read-'));
    execFileSync('git', ['init', root], { stdio: 'ignore', timeout: 10_000 });
    const origin = join(root, 'remote', `${repo}.git`);
    execFileSync('git', ['init', '--bare', origin], { stdio: 'ignore', timeout: 10_000 });
    execFileSync('git', ['-C', root, 'remote', 'add', 'origin', origin], { timeout: 10_000 });
    noOriginRoot = mkdtempSync(join(tmpdir(), 'drain-check-read-no-origin-'));
    execFileSync('git', ['init', noOriginRoot], { stdio: 'ignore', timeout: 10_000 });
    bin = join(root, 'bin');
    mkdirSync(bin);
    mkdirSync(join(root, 'backlog'));
    mkdirSync(join(noOriginRoot, 'backlog'));
    writeFileSync(join(root, 'clock.cjs'), `const RealDate = Date;
globalThis.Date = class extends RealDate {
  constructor(...args) { super(...(args.length ? args : [${Date.now()}])); }
  static now() { return ${Date.now()}; }
};
`);
    for (const command of ['pgrep', 'ps', 'launchctl']) {
      writeFileSync(join(bin, command), '#!/usr/bin/env node\nprocess.exit(1);\n', { mode: 0o755 });
    }
    writeFileSync(join(bin, 'gh'), `#!/usr/bin/env node
const fs = require('node:fs');
const a = process.argv.slice(2);
fs.appendFileSync(process.env.CHECK_GH_ARGV, JSON.stringify(a) + '\\n');
const pr = JSON.parse(process.env.CHECK_PR);
const query = a.find(arg => arg.startsWith('query=')) || '';
const commentRead = (${completeCommentReadFixture.toString()})([pr], a);
if (commentRead !== undefined) {
  fs.writeSync(1, typeof commentRead === 'string' ? commentRead : JSON.stringify(commentRead));
  process.exit(0);
}
let out = [];
if (a[0] === 'repo') out = 'main';
else if (a[0] === 'pr' && a[1] === 'list') {
  if (a[a.indexOf('--json') + 1].split(',').includes('mergeable')) {
    fs.writeFileSync(process.env.CHECK_LIST_ARGV, JSON.stringify(a));
  }
  out = [pr];
}
else if (a[0] === 'pr' && a[1] === 'view') {
  const fields = a[a.indexOf('--json') + 1].split(',');
  // Paged listings request body/files in a separate hydration read.
  if (fields.includes('body') && !fs.existsSync(process.env.CHECK_LIST_ARGV)) {
    fs.writeFileSync(process.env.CHECK_LIST_ARGV, JSON.stringify(a));
  }
  out = Object.fromEntries(fields.map(field => [field, pr[field]]));
}
else if (a[0] === 'api' && a[1] === 'graphql' && query.includes('pullRequests(')) {
  out = (${openPrPageFixture.toString()})([pr], query);
}
else if (a[0] === 'api' && a[1] === 'graphql' && query.includes('commits(first:100')) {
  out = [{ data: { repository: { pullRequest: {
    headRefOid: pr.headRefOid, baseRefOid: pr.baseRefOid,
    commits: { totalCount: pr.commits.length, pageInfo: { hasNextPage: false, endCursor: null },
      nodes: pr.commits.map(commit => ({ commit: { ...commit, authors: { nodes: commit.authors } } })),
    },
  } } } }];
}
else if (a[0] === 'api' && a[1].includes('/check-runs?')) {
  if (process.env.CHECK_FAIL) { fs.writeSync(2, 'HTTP 503'); process.exit(1); }
  out = [{ check_runs: JSON.parse(process.env.CHECK_RUNS) }];
}
fs.writeSync(1, typeof out === 'string' ? out : JSON.stringify(out));
`, { mode: 0o755 });
  });
  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
    rmSync(noOriginRoot, { recursive: true, force: true });
    vi.useRealTimers();
  });

  const cli = (fail = false, workflowEditHuman = 'on', fixtureRoot = root) => {
    writeFileSync(join(fixtureRoot, 'gh-argv.jsonl'), '');
    rmSync(join(fixtureRoot, 'list-argv.json'), { force: true });
    const result = spawnSync(process.execPath, [
      join(dirname(fileURLToPath(import.meta.url)), '..', 'merge-ai-prs.mjs'),
      '--this-repo', '--label=ready-to-merge', '--no-reconcile-labels', '--dry-run', '--json',
      '--no-drain-lease', '--no-red-main-freeze', '--no-rebase-drop', '--no-heal-collision', '--no-review-escalation', '--no-overlap-yield',
    ], { cwd: fixtureRoot, encoding: 'utf8', timeout: 30_000, maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, ...daemonAppEnv(fixtureRoot), PATH: `${bin}:${process.env.PATH}`,
        NODE_OPTIONS: `${process.env.NODE_OPTIONS || ''} --require ${JSON.stringify(join(root, 'clock.cjs'))}`,
        LANE_POOL_ROOT: fixtureRoot, CHECK_PR: JSON.stringify({ ...pr(),
          // The identified repo uses paged listing/authorship; no-origin retains the legacy listing fixture.
          ...(fixtureRoot === root ? { baseRefOid: 'a'.repeat(40),
            commits: pr().commits.map((commit, index) => ({ ...commit, oid: index === 0 ? 'b'.repeat(40) : sha })),
          } : {}),
          comments: [], files: [{ path: 'README.md', changeType: 'MODIFIED' }],
        }),
        CHECK_RUNS: JSON.stringify([run()]), CHECK_FAIL: fail ? '1' : '',
        CHECK_LIST_ARGV: join(fixtureRoot, 'list-argv.json'), CHECK_GH_ARGV: join(fixtureRoot, 'gh-argv.jsonl'),
        WE_DRAIN_WORKFLOW_EDIT_HUMAN: workflowEditHuman,
        GIT_ALLOW_PROTOCOL: 'file',
      },
    });
    if (result.status !== 0) process.stderr.write(result.stdout);
    return result;
  };

  it('uses a local bare origin ending in the repository slug', () => {
    const origin = execFileSync('git', ['-C', root, 'remote', 'get-url', 'origin'], {
      encoding: 'utf8', timeout: 10_000,
    }).trim();
    expect(origin).toBe(join(root, 'remote', `${repo}.git`));
    expect(execFileSync('git', ['-C', origin, 'rev-parse', '--is-bare-repository'], {
      encoding: 'utf8', timeout: 10_000,
    }).trim()).toBe('true');
  });

  it('admits the exactly-100-context listing through the real CLI', () => {
    const result = cli();
    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report.toMerge, JSON.stringify(report.skipped)).toEqual([expect.objectContaining({ num: 3432, repo })]);
    expect(report.skipped).toEqual([]);
    const calls = readFileSync(join(root, 'gh-argv.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
    expect({
      headReads: calls.filter(a => a[0] === 'pr' && a[1] === 'view' && a[a.indexOf('--json') + 1] === 'headRefOid').length,
      commentCounts: calls.filter(a => a[0] === 'api' && a[1] === 'graphql' && a.some(arg => arg.startsWith('query=') && arg.includes('comments{totalCount}'))).length,
    }).toEqual({ headReads: 1, commentCounts: 1 });
  });

  it('defers the CLI without an origin because review acceptance verification is unreadable', () => {
    const result = cli(false, 'on', noOriginRoot);
    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report.toMerge).toEqual([]);
    expect(report.skipped).toEqual([expect.objectContaining({
      num: 3432, reason: expect.stringContaining('review acceptance verification unreadable'),
    })]);
    expect(report.skipped[0].reason).toContain('comment count requires an explicit valid owner/repo repository');
  });

  it('logs and defers a failed direct read, with no lifecycle reconciliation or merge', () => {
    const result = cli(true);
    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report.toMerge).toEqual([]);
    expect(report.deferred).toEqual([expect.objectContaining({ num: 3432, waitOn: ['required-check-read'] })]);
    expect(report.reconciledLabels).toEqual([]);
    expect(result.stderr).toContain('direct read failed; deferred this pass');
  });

  it.each(['on', 'off'])('requests listing files only with the workflow-edit gate on (%s)', (setting) => {
    const result = cli(false, setting);
    expect(result.status, result.stderr).toBe(0);
    const argv = JSON.parse(readFileSync(join(root, 'list-argv.json'), 'utf8'));
    expect(argv[argv.indexOf('--json') + 1].split(',').includes('files')).toBe(setting === 'on');
  });
});
