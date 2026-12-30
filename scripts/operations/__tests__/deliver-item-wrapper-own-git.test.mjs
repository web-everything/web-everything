/**
 * The launcher's own git calls run without the lane's hooks, and it checks the commit identity itself before
 * each commit it makes (the check the lane's pre-commit hook would have run). Real git, made-up repositories.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { LEASE_FILENAME } from '../../lib/lane-lease.mjs';
import { protectedBranchNames } from '../../guard-prototype-tracker.mjs';
import { readRegistry } from '../../lib/poc-branches.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { commitBuildTurn, commitConvergeRound, openPr, processGroupDrops } from '../deliver-item-wrapper.mjs';

const HOOKS = ['pre-commit', 'commit-msg', 'prepare-commit-msg', 'post-commit', 'post-checkout',
  'post-index-change', 'reference-transaction'];
const IDENTITY_ENV = ['GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL'];
let root;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'own-git-'));
  vi.stubEnv('GIT_CONFIG_GLOBAL', '/dev/null');
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
  // Stubbed first so `unstubAllEnvs` restores whatever the runner had.
  for (const name of IDENTITY_ENV) { vi.stubEnv(name, ''); delete process.env[name]; }
});
afterEach(() => { vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true }); });

function makeLane({ name = 'Fixture Person', email = 'fixture@fixture-host.dev' } = {}) {
  const lane = join(root, 'lane-1');
  const mark = join(root, 'hook-ran');
  mkdirSync(join(lane, 'backlog'), { recursive: true });
  const git = (...args) => execFileSync('git', args, { cwd: lane, encoding: 'utf8' }).trim();
  git('init', '-q');
  git('config', 'user.name', name);
  git('config', 'user.email', email);
  git('config', 'commit.gpgsign', 'false');
  writeFileSync(join(lane, 'backlog/1235-member.md'), 'status: queued\n');
  git('add', '.');
  git('commit', '-qm', 'fixture main');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  writeFileSync(join(lane, 'backlog/1235-member.md'), 'status: active\n');
  git('commit', '-qam', 'fixture claim');
  mkdirSync(join(lane, '.githooks'));
  for (const hook of HOOKS) {
    const file = join(lane, '.githooks', hook);
    writeFileSync(file, `#!/bin/sh\necho ${hook} >> '${mark}'\n`);
    chmodSync(file, 0o755);
  }
  writeFileSync(join(lane, '.git/info/exclude'), '.githooks/\n');
  git('config', 'core.hooksPath', '.githooks');
  return { lane, mark, git };
}

const drop = (lane) => {
  writeFileSync(join(lane, '.delivery-group-drop'), '1235: cannot deliver\n');
  return processGroupDrops({ lanePath: lane, groupMembers: ['1235'] }, { loadItems: () => [{ num: '1235', slug: 'member' }] });
};
const COMMITS = [
  ['the build turn', (lane) => { writeFileSync(join(lane, 'note.txt'), 'x\n'); return commitBuildTurn({ lane, item: '1234' }); }],
  ['a converge round', (lane) => { writeFileSync(join(lane, 'note.txt'), 'x\n'); return commitConvergeRound({ lane, item: '1234', round: 1 }); }],
  ['a group drop', drop],
];

describe('the launcher starting open-pr', () => {
  /** The lane with a bare origin and a planted pre-push hook; `run` stands in for open-pr and pushes for real. */
  function prLane() {
    const f = makeLane();
    const origin = join(root, 'origin.git');
    execFileSync('git', ['init', '-q', '--bare', origin]);
    f.git('remote', 'add', 'origin', origin);
    writeFileSync(join(f.lane, '.githooks', 'pre-push'), `#!/bin/sh\necho pre-push >> '${f.mark}'\n`);
    chmodSync(join(f.lane, '.githooks', 'pre-push'), 0o755);
    const run = vi.fn((_cmd, _args, opts = {}) => {
      execFileSync('git', ['push', '-q', 'origin', 'HEAD:refs/heads/lane/pushed'], { cwd: opts.cwd, env: opts.env ?? process.env, stdio: 'pipe' });
      return JSON.stringify({ findings: { submit: { effects: [{ result: { pr: 1 } }] } } });
    });
    return { ...f, run };
  }
  const open = (f, extra = {}) => openPr({
    item: '1234', attemptTag: '', lane: f.lane, slug: 'x', park: { mode: 'label-on-green' },
    report: { reason: 'x', filesTouched: [] }, ...extra,
  }, { run: f.run });
  const added = (env) => Object.fromEntries(Object.entries(env).filter(([k, v]) => process.env[k] !== v));

  it('pushes without running the lane hooks, and changes nothing else in the environment', () => {
    const f = prLane();
    vi.stubEnv('GH_TOKEN', 'made-up-token');
    expect(open(f)).toEqual({ pr: 1 });
    expect(existsSync(f.mark)).toBe(false);
    const { env } = f.run.mock.calls[0][2];
    expect(added(env)).toEqual({ GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.hooksPath', GIT_CONFIG_VALUE_0: '/dev/null' });
    expect(Object.keys(process.env).filter((k) => !(k in env))).toEqual([]);
  });

  it('keeps the build context beside the hook setting', () => {
    const f = prLane();
    open(f, { runId: 'run-1', effectKey: 'k' });
    expect(Object.keys(added(f.run.mock.calls[0][2].env)).sort())
      .toEqual(['GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_VALUE_0', 'WE_BUILD_PR_CONTEXT']);
  });

  it('refuses a pinned runner before starting anything', () => {
    const f = prLane();
    writeFileSync(join(f.lane, '.git', LEASE_FILENAME), JSON.stringify({ at: f.git('rev-parse', 'HEAD') }));
    expect(open(f)).toEqual({ outcome: 'refused', reason: 'push-refused', detail: expect.stringMatching(/pinned runner/), pr: null });
    expect(f.run).not.toHaveBeenCalled();
  });

  it('refuses a declared POC branch before starting anything', () => {
    const f = prLane();
    const [, item, slug] = /^lane\/([^-]+)-(.+)$/.exec(protectedBranchNames(readRegistry())[0]);
    expect(open(f, { item, slug })).toMatchObject({ outcome: 'refused', detail: expect.stringMatching(/POC branch/) });
    expect(f.run).not.toHaveBeenCalled();
  });
});

it('asks for the identity when the lane is reached through a link', () => {
  const f = makeLane({ name: 'test', email: 'test@test.com' });
  const link = join(root, 'work');
  symlinkSync(f.lane, link);
  writeFileSync(join(f.lane, 'note.txt'), 'x\n');
  expect(() => commitBuildTurn({ lane: link, item: '1234' })).toThrow(/PLACEHOLDER/);
});

describe.each(COMMITS)('the launcher committing %s', (_label, commit) => {
  it('commits without running the lane hooks', () => {
    const f = makeLane();
    const before = f.git('rev-parse', 'HEAD');
    expect(f.git('var', 'GIT_AUTHOR_IDENT')).toMatch(/^Fixture Person <fixture@fixture-host\.dev> /);
    commit(f.lane);
    expect(f.git('rev-parse', 'HEAD')).not.toBe(before);
    expect(existsSync(f.mark)).toBe(false);
  });

  it('refuses a placeholder author', () => {
    const f = makeLane({ name: 'test', email: 'test@test.com' });
    const before = f.git('rev-parse', 'HEAD');
    expect(() => commit(f.lane)).toThrow(/PLACEHOLDER/);
    expect(f.git('rev-parse', 'HEAD')).toBe(before);
  });

  it('judges the identity the commit really gets, environment included', () => {
    const f = makeLane();
    const before = f.git('rev-parse', 'HEAD');
    vi.stubEnv('GIT_AUTHOR_EMAIL', 'you@example.com');
    expect(() => commit(f.lane)).toThrow(/PLACEHOLDER/);
    expect(f.git('rev-parse', 'HEAD')).toBe(before);
  });
});
