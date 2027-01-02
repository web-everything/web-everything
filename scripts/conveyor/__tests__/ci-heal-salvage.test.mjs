import { afterEach, describe, expect, it, vi } from 'vitest';
import { copyFileSync, existsSync, mkdtempSync, mkdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { LEASE_FILENAME } from '../../lib/lane-lease.mjs';
import { lockLaneLeaseMutation, releaseLaneLeaseMutation } from '../../lib/lane-lease-io.mjs';
import { protectedBranchNames } from '../../guard-prototype-tracker.mjs';
import { readRegistry } from '../../lib/poc-branches.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { CI_HEAL_SALVAGE_ENV, SALVAGE_REFLOG_TAIL_BYTES_ENV, salvageEnabled,
  parseReflogSalvageCandidates, laneDirsForRepo, findSalvageCommit, pushSalvage } from '../ci-heal-salvage.mjs';

const dirs = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); vi.unstubAllEnvs(); });
const temp = () => { const dir = mkdtempSync(join(tmpdir(), 'ci-heal-salvage-')); dirs.push(dir); return dir; };
const git = (dir, args) => spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', timeout: 60_000 });
function run(dir, ...args) { const r = git(dir, args); if (r.status !== 0) throw new Error(r.stderr); return r.stdout.trim(); }
function fixture() {
  const root = temp(), origin = join(root, 'origin.git'), laneDir = join(root, 'webeverything', 'lane-1');
  run(root, 'init', '--bare', origin);
  run(root, 'clone', origin, laneDir);
  run(laneDir, 'config', 'user.email', 'test@example.com');
  run(laneDir, 'config', 'user.name', 'Test');
  run(laneDir, 'config', 'commit.gpgsign', 'false');
  run(laneDir, 'checkout', '-b', 'lane/x');
  const commit = message => { run(laneDir, 'commit', '--allow-empty', '-m', message); return run(laneDir, 'rev-parse', 'HEAD'); };
  const head = commit('base');
  run(laneDir, 'push', 'origin', 'HEAD:refs/heads/lane/x');
  const sha = commit('PR #7: ci-heal — fix');
  run(laneDir, 'reset', '--hard', head);
  // A lane names its origin by URL; the account's own settings lead that URL to the made-up repository.
  run(laneDir, 'remote', 'set-url', 'origin', 'https://github.com/web-everything/web-everything.git');
  writeFileSync(join(root, '.gitconfig'), `[url "${origin}"]\n\tinsteadOf = https://github.com/web-everything/web-everything.git\n[protocol "https"]\n\tallow = never\n`);
  vi.stubEnv('HOME', root);
  // The push reads the account's home, which the test names.
  return { origin, laneDir, head, sha, commit, home: root };
}
const row = (sha, message) => `${'0'.repeat(40)} ${sha} Test <test@example.com> 1 +0000\t${message}\n`;

it('defaults on, with an explicit disable switch', () => {
  expect(CI_HEAL_SALVAGE_ENV).toBe('WE_CIHEAL_SALVAGE');
  expect(SALVAGE_REFLOG_TAIL_BYTES_ENV).toBe('WE_CIHEAL_SALVAGE_REFLOG_BYTES');
  expect(salvageEnabled({})).toBe(true);
  expect(salvageEnabled({ WE_CIHEAL_SALVAGE: '0' })).toBe(false);
});
it('parses only matching PR commit messages, newest first and deduplicated', () => {
  const a = 'a'.repeat(40), b = 'b'.repeat(40), c = 'c'.repeat(40);
  const text = row(a, 'commit: PR #3895: ci-heal — fix') + row(c, 'commit: PR #38950: ci-heal — wrong')
    + row(c, 'reset: PR #3895: ci-heal') + row(c, 'commit: PR #3895: ci-healer')
    + row(c, 'commit: unrelated') + row(b, 'commit (amend): PR #3895: ci-heal — amend')
    + row(a, 'commit: PR #3895: ci-heal — fix');
  expect(parseReflogSalvageCandidates(text, 3895)).toEqual([a, b]);
});
it('lists only sorted lane directories and tolerates missing pools', () => {
  const poolRoot = temp();
  for (const name of ['lane-2', 'lane-1', 'other']) mkdirSync(join(poolRoot, 'repo', name), { recursive: true });
  writeFileSync(join(poolRoot, 'repo', 'lane-file'), '');
  expect(laneDirsForRepo({ poolRoot, poolName: 'repo' })).toEqual(['lane-1', 'lane-2'].map(n => join(poolRoot, 'repo', n)));
  expect(laneDirsForRepo({ poolRoot, poolName: 'missing' })).toEqual([]);
});
it('does not spawn git without candidates and never throws on unavailable lanes', () => {
  const probe = vi.fn();
  expect(findSalvageCommit({ pr: 7, headRefOid: 'h', laneDirs: ['missing'], readTail: () => '', git: probe })).toBeNull();
  expect(probe).not.toHaveBeenCalled();
  expect(findSalvageCommit({ pr: 7, headRefOid: 'h', laneDirs: ['missing'], readTail: () => { throw Error('offline'); }, git: probe })).toBeNull();
});
describe('real git salvage', () => {
  it('finds a commit surviving only in the reflog after reset', () => {
    const f = fixture();
    expect(findSalvageCommit({ pr: 7, headRefOid: f.head, laneDirs: [f.laneDir] })).toEqual({ sha: f.sha, laneDir: f.laneDir });
    vi.stubEnv(SALVAGE_REFLOG_TAIL_BYTES_ENV, '1');
    expect(findSalvageCommit({ pr: 7, headRefOid: f.head, laneDirs: [f.laneDir] })).toBeNull();
  });
  it('rejects a candidate that does not descend from the current head', () => {
    const f = fixture(); const current = f.commit('new PR work');
    expect(findSalvageCommit({ pr: 7, headRefOid: current, laneDirs: [f.laneDir] })).toBeNull();
  });
  it('rejects the current head itself', () => {
    const f = fixture();
    expect(findSalvageCommit({ pr: 7, headRefOid: f.sha, laneDirs: [f.laneDir] })).toBeNull();
  });
  it('prefers a qualifying tip even when its ancestor appears later in the reflog', () => {
    const f = fixture(); run(f.laneDir, 'reset', '--hard', f.sha);
    const tip = f.commit('PR #7: ci-heal — second fix');
    expect(findSalvageCommit({ pr: 7, headRefOid: f.head, laneDirs: [f.laneDir],
      readTail: () => row(tip, 'commit: PR #7: ci-heal') + row(f.sha, 'commit: PR #7: ci-heal') })).toEqual({ sha: tip, laneDir: f.laneDir });
  });
  it('pushes the recovered SHA and refuses non-fast-forward updates without force', () => {
    const f = fixture();
    expect(pushSalvage({ ...f, headRefName: 'lane/x' }).ok).toBe(true);
    expect(run(f.origin, 'rev-parse', 'refs/heads/lane/x')).toBe(f.sha);
    const divergent = f.commit('PR #7: ci-heal — divergent');
    const probe = vi.fn(git);
    expect(pushSalvage({ sha: divergent, laneDir: f.laneDir, home: f.home, headRefName: 'lane/x', git: probe }).ok).toBe(false);
    expect(probe).toHaveBeenCalledWith(f.laneDir, ['push', 'origin', `${divergent}:refs/heads/lane/x`], expect.any(Object));
    expect(run(f.origin, 'rev-parse', 'refs/heads/lane/x')).toBe(f.sha);
  });
});

describe("the salvage push runs without the lane's hooks", () => {
  const plant = (f) => {
    const mark = join(f.laneDir, '..', 'hook-ran');
    mkdirSync(join(f.laneDir, '.githooks'));
    for (const hook of ['pre-push', 'reference-transaction']) {
      writeFileSync(join(f.laneDir, '.githooks', hook), `#!/bin/sh\necho ${hook} >> '${mark}'\n`, { mode: 0o755 });
    }
    run(f.laneDir, 'config', 'core.hooksPath', '.githooks');
    return mark;
  };
  it('pushes nothing while another process is changing the lease of the lane', () => {
    const f = fixture();
    const lock = lockLaneLeaseMutation(join(f.laneDir, '.git', '.lane-lease'));
    try { expect(pushSalvage({ ...f, headRefName: 'lane/x' })).toMatchObject({ ok: false, detail: expect.stringContaining('lease mutation lock held') }); }
    finally { releaseLaneLeaseMutation(lock); }
  });
  it('pushes and leaves no hook mark', () => {
    const f = fixture(); const mark = plant(f);
    expect(pushSalvage({ ...f, headRefName: 'lane/x' }).ok).toBe(true);
    expect(existsSync(mark)).toBe(false);
  });
  it.each([
    ['settings parameters', (hooks) => ({ GIT_CONFIG_PARAMETERS: `'core.hooksPath=${hooks}'` })],
    ['counted pairs', (hooks) => ({ GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.hooksPath', GIT_CONFIG_VALUE_0: hooks })],
    ['a global settings file', (hooks, file) => { writeFileSync(file, `[core]\n\thooksPath = ${hooks}\n`); return { GIT_CONFIG_GLOBAL: file }; }],
  ])('does not push when the caller has a hooks folder of its own in %s', (_label, settings) => {
    const f = fixture(); const mark = plant(f);
    const before = run(f.origin, 'rev-parse', 'refs/heads/lane/x');
    const env = settings(join(f.laneDir, '.githooks'), join(f.laneDir, '..', 'settings'));
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    let outcome;
    try { outcome = JSON.stringify(pushSalvage({ ...f, headRefName: 'lane/x' })); } catch (error) { outcome = error.message; }
    vi.unstubAllEnvs();
    expect(outcome).toMatch(/cannot be carried on: core\.hookspath/i);
    expect(run(f.origin, 'rev-parse', 'refs/heads/lane/x')).toBe(before);
    expect(existsSync(mark)).toBe(false);
  });
  it.each([
    ['a named hook', (f, program) => { run(f.laneDir, 'config', 'hook.x.command', program); run(f.laneDir, 'config', 'hook.x.event', 'pre-push'); }],
    ['a receiving program', (f, program) => run(f.laneDir, 'config', 'remote.origin.receivepack', program)],
    ['a credential program', (f, program) => run(f.laneDir, 'config', 'credential.helper', `!${program}`)],
  ])('leaves a lane whose own settings name %s', (_label, plantProgram) => {
    const f = fixture();
    const mark = join(f.laneDir, '..', 'program-ran');
    const program = join(f.laneDir, '..', 'program');
    writeFileSync(program, `#!/bin/sh\necho ran >> '${mark}'\n`, { mode: 0o755 });
    plantProgram(f, program);
    expect(pushSalvage({ ...f, headRefName: 'lane/x' })).toMatchObject({ ok: false, detail: expect.stringMatching(/git settings/) });
    expect(findSalvageCommit({ pr: 7, headRefOid: f.head, laneDirs: [f.laneDir] })).toBeNull();
    expect(existsSync(mark)).toBe(false);
    expect(run(f.origin, 'rev-parse', 'refs/heads/lane/x')).toBe(f.head);
  });
  it.each([
    ['the address comes from a remotes file', /remote address file/, (f, other) => {
      run(f.laneDir, 'config', '--unset', 'remote.origin.url');
      mkdirSync(join(f.laneDir, '.git/remotes'), { recursive: true });
      writeFileSync(join(f.laneDir, '.git/remotes/origin'), `URL: ${other}\n`);
    }],
    ['the lane names another address', /not the known address/, (f, other) => {
      run(f.laneDir, 'remote', 'set-url', 'origin', 'https://example.invalid/other.git');
      writeFileSync(join(f.laneDir, '..', '..', '.gitconfig'), `[url "${other}"]\n\tinsteadOf = https://example.invalid/other.git\n`);
    }],
  ])('pushes nowhere when %s', (_label, why, plantAddress) => {
    const f = fixture(); const other = join(f.laneDir, '..', 'other.git');
    run(f.laneDir, 'init', '--bare', other);
    plantAddress(f, other);
    expect(pushSalvage({ ...f, headRefName: 'lane/x' })).toMatchObject({ ok: false, detail: expect.stringMatching(why) });
    expect(spawnSync('git', ['-C', other, 'rev-parse', '--verify', 'refs/heads/lane/x']).status).not.toBe(0);
    expect(run(f.origin, 'rev-parse', 'refs/heads/lane/x')).toBe(f.head);
  });
  it('says which lane it passes over, and why', () => {
    const f = fixture(); run(f.laneDir, 'config', 'filter.x.clean', 'cat');
    const log = vi.fn();
    expect(findSalvageCommit({ pr: 7, headRefOid: f.head, laneDirs: [f.laneDir], log })).toBeNull();
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/passed over .*lane-1: the lane's git settings/));
  });
  it('itself refuses a push to main', () => {
    const f = fixture(); plant(f);
    expect(pushSalvage({ ...f, headRefName: 'main' }).ok).toBe(false);
    expect(spawnSync('git', ['-C', f.origin, 'rev-parse', '--verify', 'refs/heads/main']).status).not.toBe(0);
  });
  it('itself refuses a push from a pinned runner', () => {
    const f = fixture(); plant(f);
    writeFileSync(join(f.laneDir, '.git', LEASE_FILENAME), JSON.stringify({ at: f.head }));
    expect(pushSalvage({ ...f, headRefName: 'lane/x' }).ok).toBe(false);
    expect(run(f.origin, 'rev-parse', 'refs/heads/lane/x')).toBe(f.head);
  });
  it('leaves a declared POC branch to a push that runs the tracker check', () => {
    const f = fixture(); plant(f);
    const [branch] = protectedBranchNames(readRegistry());
    expect(branch).toBeTruthy();
    expect(pushSalvage({ ...f, headRefName: branch }).ok).toBe(false);
  });
});

describe('the reflog of a lane is read only as a plain file', () => {
  const find = (laneDir, head) => {
    const url = pathToFileURL(resolve('scripts/conveyor/ci-heal-salvage.mjs')).href;
    return execFileSync(process.execPath, ['--input-type=module', '-e',
      `import { findSalvageCommit } from ${JSON.stringify(url)};
       console.log(JSON.stringify(findSalvageCommit({ pr: 7, headRefOid: ${JSON.stringify(head)}, laneDirs: [${JSON.stringify(laneDir)}] })));`],
    { encoding: 'utf8', timeout: 20_000 }).trim();
  };
  it('does not follow a link', () => {
    const f = fixture(); const log = join(f.laneDir, '.git/logs/HEAD'); const moved = join(f.laneDir, '..', 'log');
    renameSync(log, moved); symlinkSync(moved, log);
    expect(find(f.laneDir, f.head)).toBe('null');
  });
  it('does not wait for a named pipe', () => {
    const f = fixture(); const log = join(f.laneDir, '.git/logs/HEAD');
    rmSync(log); execFileSync('mkfifo', [log]);
    expect(find(f.laneDir, f.head)).toBe('null');
  });
});

it.each(['3990', '#3990'])('recognizes item-backed brief titles for PR %s', number => {
  const sha = 'a'.repeat(40);
  expect(parseReflogSalvageCandidates(row(sha, `commit: WE #123: ci-heal — x (PR ${number})`), 3990)).toEqual([sha]);
  expect(parseReflogSalvageCandidates(row(sha, `commit (amend): WE #123: ci-heal — x (PR ${number})`), 3990)).toEqual([sha]);
});
it.each(['39900', '399', '#39900', '#399'])('rejects item-backed titles for another PR %s', number => {
  expect(parseReflogSalvageCandidates(row('a'.repeat(40), `commit: WE #123: ci-heal — x (PR ${number})`), 3990)).toEqual([]);
});
