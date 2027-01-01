/**
 * The launcher's own git calls run without the lane's hooks, and it checks the commit identity itself before
 * each commit it makes (the check the lane's pre-commit hook would have run). Real git, made-up repositories.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, cpSync, utimesSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { LEASE_FILENAME } from '../../lib/lane-lease.mjs';
import { protectedBranchNames } from '../../guard-prototype-tracker.mjs';
import { readRegistry } from '../../lib/poc-branches.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { launcherLaneRefusal } from '../../lib/launcher-lane-check.mjs';
import { withHooksDisabled } from '../../lib/git-hook-surface.mjs';
import { launcherGitEnv } from '../../lib/lane-git-hardening.mjs';
import { commitBuildTurn, commitConvergeRound, convergeScratchDir, decideParkMode, openPr, processGroupDrops, resetConvergeScratchDir,
  sanitizeOwnLocusMentions } from '../deliver-item-wrapper.mjs';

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
  // A lane sits in a pool folder named for its repository.
  const lane = join(root, 'webeverything', 'lane-1');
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
  git('remote', 'add', 'origin', 'https://github.com/web-everything/web-everything.git');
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
    writeFileSync(join(f.lane, '.githooks', 'pre-push'), `#!/bin/sh\necho pre-push >> '${f.mark}'\n`);
    chmodSync(join(f.lane, '.githooks', 'pre-push'), 0o755);
    const run = vi.fn((_cmd, _args, opts = {}) => {
      execFileSync('git', ['push', '-q', origin, 'HEAD:refs/heads/lane/pushed'], { cwd: opts.cwd, env: opts.env ?? process.env, stdio: 'pipe' });
      return JSON.stringify({ findings: { submit: { effects: [{ result: { pr: 1 } }] } } });
    });
    return { ...f, run };
  }
  const open = (f, extra = {}) => openPr({
    item: '1234', attemptTag: '', lane: f.lane, slug: 'x', park: { mode: 'label-on-green' },
    report: { reason: 'x', filesTouched: [] }, ...extra,
  }, { run: f.run });
  const settingNames = (env) => Object.entries(env).filter(([k]) => k.startsWith('GIT_CONFIG_KEY_')).map(([, v]) => v);

  it('pushes without running the lane hooks, under its own settings and with the account\'s credential helper', () => {
    const f = prLane();
    vi.stubEnv('GH_TOKEN', 'made-up-token');
    vi.stubEnv('XDG_CONFIG_HOME', join(root, 'xdg')); // set on some hosts, so it is always set here
    expect(open(f)).toEqual({ pr: 1 });
    expect(existsSync(f.mark)).toBe(false);
    const { env } = f.run.mock.calls[0][2];
    expect(env.GH_TOKEN).toBe('made-up-token');
    expect(settingNames(env)).toEqual(expect.arrayContaining(['core.hooksPath', 'core.fsmonitor', 'core.sshCommand']));
    expect(settingNames(env)).not.toContain('credential.helper');
    expect(settingNames(env)).not.toContain('core.askPass');
    // Only the caller's git settings are left behind.
    expect(Object.keys(process.env).filter((k) => !(k in env))).toEqual(['XDG_CONFIG_HOME']);
  });

  it('keeps the build context beside the hook setting', () => {
    const f = prLane();
    open(f, { runId: 'run-1', effectKey: 'k' });
    const { env } = f.run.mock.calls[0][2];
    expect(env.WE_BUILD_PR_CONTEXT).toContain('run-1');
    expect(settingNames(env)).toContain('core.hooksPath');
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

const settingsFile = (hooks, path = join(root, 'settings')) => { writeFileSync(path, `[core]\n\thooksPath = ${hooks}\n`); return path; };
const CALLER_SETTINGS = [
  ['settings parameters', (hooks) => ({ GIT_CONFIG_PARAMETERS: `'core.hooksPath=${hooks}'` })],
  ['counted pairs', (hooks) => ({ GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.hooksPath', GIT_CONFIG_VALUE_0: hooks })],
  ['a global settings file', (hooks) => ({ GIT_CONFIG_GLOBAL: settingsFile(hooks) })],
  ['a system settings file', (hooks) => ({ GIT_CONFIG_SYSTEM: settingsFile(hooks), GIT_CONFIG_NOSYSTEM: '0' })],
  ['the account settings', (hooks) => {
    mkdirSync(join(root, 'home'), { recursive: true });
    settingsFile(hooks, join(root, 'home', '.gitconfig'));
    return { HOME: join(root, 'home'), GIT_CONFIG_GLOBAL: undefined };
  }],
];
const giveCaller = (env) => {
  for (const [name, value] of Object.entries(env)) {
    vi.stubEnv(name, value ?? '');
    if (value === undefined) delete process.env[name];
  }
};

describe.each(CALLER_SETTINGS.filter(([label]) => label !== 'the account settings'))('a caller with its own hooks folder in %s', (_label, settings) => {
  it.each(COMMITS)('stops the launcher before it commits %s', (_what, commit) => {
    const f = makeLane();
    const before = f.git('rev-parse', 'HEAD');
    giveCaller(settings(join(f.lane, '.githooks')));
    expect(() => commit(f.lane)).toThrow(/cannot be carried on: core\.hookspath/i);
    vi.unstubAllEnvs();
    expect(f.git('rev-parse', 'HEAD')).toBe(before);
    expect(existsSync(f.mark)).toBe(false);
  });

  it('stops the launcher before it publishes', () => {
    const f = makeLane();
    const run = vi.fn();
    giveCaller(settings(join(f.lane, '.githooks')));
    expect(() => openPr({ item: '1234', attemptTag: '', lane: f.lane, slug: 'x', park: { mode: 'label-on-green' },
      report: { reason: 'x', filesTouched: [] } }, { run })).toThrow(/cannot be carried on: core\.hookspath/i);
    expect(run).not.toHaveBeenCalled();
    expect(existsSync(f.mark)).toBe(false);
  });
});

describe.each(CALLER_SETTINGS.filter(([label]) => label === 'the account settings'))('a caller with %s', (_label, settings) => {
  it.each(COMMITS)('does not change how the launcher commits %s', (_what, commit) => {
    const f = makeLane();
    const before = f.git('rev-parse', 'HEAD');
    giveCaller(settings(join(f.lane, '.githooks')));
    commit(f.lane);
    vi.unstubAllEnvs();
    expect(f.git('rev-parse', 'HEAD')).not.toBe(before);
    expect(existsSync(f.mark)).toBe(false);
  });

  it('does not change how the launcher publishes', () => {
    const f = makeLane();
    const origin = join(root, 'origin.git');
    execFileSync('git', ['init', '-q', '--bare', origin]);
    // The receiving side of a local push reads the caller's files too; only the pushing side is under test.
    execFileSync('git', ['-C', origin, 'config', 'core.hooksPath', '/dev/null']);
    writeFileSync(join(f.lane, '.githooks', 'pre-push'), `#!/bin/sh\necho pre-push >> '${f.mark}'\n`, { mode: 0o755 });
    const run = (_cmd, _args, opts) => {
      execFileSync('git', ['push', '-q', origin, 'HEAD:refs/heads/lane/pushed'], { cwd: opts.cwd, env: opts.env, stdio: 'pipe' });
      return JSON.stringify({ findings: { submit: { effects: [{ result: { pr: 1 } }] } } });
    };
    giveCaller(settings(join(f.lane, '.githooks')));
    expect(openPr({ item: '1234', attemptTag: '', lane: f.lane, slug: 'x', park: { mode: 'label-on-green' },
      report: { reason: 'x', filesTouched: [] } }, { run })).toEqual({ pr: 1 });
    expect(existsSync(f.mark)).toBe(false);
  });
});

describe('the checks the launcher runs before a commit', () => {
  const BARE = 'See scripts/guard-git-push.mjs for the rule.\n';
  const write = (lane, path, text) => { mkdirSync(join(lane, path, '..'), { recursive: true }); writeFileSync(join(lane, path), text); };

  it('stops a commit on the locus lint, with its own copy of the lint', () => {
    const f = makeLane();
    write(f.lane, 'scripts/lint-locus-prefix.mjs', 'process.exit(0);\n');
    writeFileSync(join(f.lane, '.git/info/exclude'), '.githooks/\nscripts/\n');
    write(f.lane, 'reports/note.md', BARE);
    // A file with a second name is not rewritten by the launcher, so the lint meets it as written.
    linkSync(join(f.lane, 'reports/note.md'), join(root, 'other-name.md'));
    const before = f.git('rev-parse', 'HEAD');
    expect(() => commitBuildTurn({ lane: f.lane, item: '1234' })).toThrow(/lint-locus-prefix/);
    expect(f.git('rev-parse', 'HEAD')).toBe(before);
  });

  it('cleans a converge round\'s own mentions before its commit', () => {
    const f = makeLane();
    write(f.lane, 'backlog/note.md', BARE);
    expect(commitConvergeRound({ lane: f.lane, item: '1234', round: 1 }).committed).toBe(true);
    expect(f.git('show', 'HEAD:backlog/note.md')).toContain('we:scripts/guard-git-push.mjs');
  });

  it('sets a refused converge edit aside and leaves the lane at its last commit', () => {
    const f = inventoryLane();
    write(f.lane, 'src/_data/projects/second.json', 'not json\n');
    write(f.lane, 'backlog/1235-member.md', 'status: resolved\n');
    const before = f.git('rev-parse', 'HEAD');
    const result = commitConvergeRound({ lane: f.lane, item: '1234', round: 1 });
    expect(result).toMatchObject({ committed: false, refused: expect.stringMatching(/gen-inventory/) });
    expect(f.git('rev-parse', 'HEAD')).toBe(before);
    expect(f.git('status', '--porcelain')).toBe('');
    expect(readFileSync(result.kept, 'utf8')).toContain('second.json');
  });

  const inventoryLane = () => {
    const f = makeLane();
    write(f.lane, 'AGENTS.md', '<!-- AUTO-GENERATED:inventory — run `npm run gen:inventory`; do not edit by hand -->\nold\n<!-- /AUTO-GENERATED:inventory -->\n');
    write(f.lane, 'src/_data/projects/first.json', '{"id":"first"}\n');
    execFileSync('git', ['add', 'AGENTS.md', 'src'], { cwd: f.lane });
    execFileSync('git', ['-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'fixture inventory'], { cwd: f.lane });
    return f;
  };

  it.each(COMMITS.slice(0, 2))('makes the inventory anew in %s', (_what, commit) => {
    const f = inventoryLane();
    write(f.lane, 'src/_data/projects/second.json', '{"id":"second"}\n');
    commit(f.lane);
    expect(f.git('show', 'HEAD:AGENTS.md')).toContain('**Projects** 2: first, second');
    expect(f.git('status', '--porcelain', '--', 'AGENTS.md', 'src')).toBe('');
  });

  it.each([
    ['that the commit did not list', false],
    ['that the commit listed', true],
  ])('does not commit an inventory file %s and that was changed after it was made', (_label, listed) => {
    const f = inventoryLane();
    write(f.lane, 'src/_data/projects/second.json', '{"id":"second"}\n');
    if (listed) write(f.lane, 'AGENTS.md', `${readFileSync(join(f.lane, 'AGENTS.md'), 'utf8')}\nthe build's own line\n`);
    const before = f.git('rev-parse', 'HEAD');
    const run = (cmd, args, options) => {
      const out = execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...options });
      // Somebody else writes to the file right after the inventory was made.
      if (cmd === 'node' && args[0].endsWith('gen-inventory.mjs')) {
        writeFileSync(join(f.lane, 'AGENTS.md'), `${readFileSync(join(f.lane, 'AGENTS.md'), 'utf8')}\nwritten meanwhile\n`);
      }
      return out;
    };
    expect(() => commitBuildTurn({ lane: f.lane, item: '1234' }, { run })).toThrow(/AGENTS\.md was changed/);
    expect(f.git('rev-parse', 'HEAD')).toBe(before);
  });

  it('leaves no changed inventory file behind a refused converge round', () => {
    const f = inventoryLane();
    write(f.lane, 'src/_data/projects/second.json', '{"id":"second"}\n');
    const run = (cmd, args, options) => {
      const out = execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...options });
      if (cmd === 'node' && args[0].endsWith('gen-inventory.mjs')) {
        writeFileSync(join(f.lane, 'AGENTS.md'), `${readFileSync(join(f.lane, 'AGENTS.md'), 'utf8')}\nwritten meanwhile\n`);
      }
      return out;
    };
    const result = commitConvergeRound({ lane: f.lane, item: '1234', round: 1 }, { run });
    expect(result).toMatchObject({ committed: false });
    expect(f.git('status', '--porcelain', '--', 'AGENTS.md')).toBe('');
  });

  it('commits only the card when it drops a group member', () => {
    const f = inventoryLane();
    write(f.lane, 'src/_data/projects/second.json', '{"id":"second"}\n');
    f.git('add', 'src');
    write(f.lane, 'AGENTS.md', `${readFileSync(join(f.lane, 'AGENTS.md'), 'utf8')}\nnot for this commit\n`);
    drop(f.lane);
    expect(f.git('show', '--name-only', '--format=', 'HEAD')).toBe('backlog/1235-member.md');
    expect(f.git('show', 'HEAD:AGENTS.md')).not.toContain('not for this commit');
  });

  it.each([
    ['registry file', 'src/_data/projects/second.json', 'not json\n'],
    ['report', 'reports/note.md', BARE],
  ])('drops a group member while an unrelated invalid %s is staged, and leaves it staged', (_label, path, text) => {
    const f = inventoryLane();
    write(f.lane, path, text);
    f.git('add', path);
    drop(f.lane);
    expect(f.git('show', '--name-only', '--format=', 'HEAD')).toBe('backlog/1235-member.md');
    expect(f.git('diff', '--cached', '--name-only')).toBe(path);
    expect(readFileSync(join(f.lane, path), 'utf8')).toBe(text);
  });

  it('still lints the card that a group drop commits', () => {
    const f = makeLane();
    write(f.lane, 'backlog/1235-member.md', BARE);
    f.git('-c', 'core.hooksPath=/dev/null', 'commit', '-qam', 'card with a bare path');
    f.git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    write(f.lane, 'backlog/1235-member.md', 'status: active\n');
    f.git('-c', 'core.hooksPath=/dev/null', 'commit', '-qam', 'claim');
    const before = f.git('rev-parse', 'HEAD');
    expect(() => drop(f.lane)).toThrow(/lint-locus-prefix/);
    expect(f.git('rev-parse', 'HEAD')).toBe(before);
  });
});

it('asks nothing of a lane reached through a link, and refuses it', () => {
  const f = makeLane({ name: 'test', email: 'test@test.com' });
  const link = join(root, 'work');
  symlinkSync(f.lane, link);
  writeFileSync(join(f.lane, 'note.txt'), 'x\n');
  expect(() => commitBuildTurn({ lane: link, item: '1234' })).toThrow(/lane folder is a link/);
});

const script = (name, body) => { const path = join(root, name); writeFileSync(path, `#!/bin/sh\n${body}\n`, { mode: 0o755 }); return path; };
const PLANTED = [
  ['a filter', (f, mark) => {
    f.git('config', 'filter.x.clean', script('filter', `echo ran >> '${mark}'; cat`));
    writeFileSync(join(f.lane, '.git/info/attributes'), '* filter=x\n');
  }],
  ['a signing program', (f, mark) => {
    f.git('config', 'gpg.program', script('signer', `echo ran >> '${mark}'; exit 1`));
    f.git('config', 'commit.gpgsign', 'true');
  }],
  ['a named hook', (f, mark) => {
    f.git('config', 'hook.x.command', script('named', `echo ran >> '${mark}'`));
    for (const event of ['pre-commit', 'post-checkout', 'reference-transaction', 'pre-push']) f.git('config', '--add', 'hook.x.event', event);
  }],
  ['a program its diffs run', (f, mark) => { f.git('config', 'diff.external', script('differ', `echo ran >> '${mark}'`)); }],
  ['another work tree', (f) => {
    mkdirSync(join(root, 'elsewhere'));
    writeFileSync(join(root, 'elsewhere', 'private.txt'), 'not for publishing\n');
    f.git('config', 'core.worktree', join(root, 'elsewhere'));
  }],
  ['pushes into inner repositories', (f) => { f.git('config', 'push.recurseSubmodules', 'on-demand'); }],
  // Git takes a section with an empty name as well.
  ['another address, in a section without a name', (f) => { f.git('config', 'url..insteadOf', 'https://github.com/'); }],
  ['a program its diffs run, in a section without a name', (f, mark) => { f.git('config', 'diff..textconv', script('differ', `echo ran >> '${mark}'`)); }],
  ['a merge program, in a section without a name', (f, mark) => { f.git('config', 'merge..driver', script('merger', `echo ran >> '${mark}'`)); }],
];

describe.each(PLANTED)('a lane whose own settings name %s', (_label, plant) => {
  it.each(COMMITS)('is refused before the launcher commits %s', (_what, commit) => {
    const f = makeLane();
    const mark = join(root, 'program-ran');
    const before = f.git('rev-parse', 'HEAD');
    plant(f, mark);
    expect(() => commit(f.lane)).toThrow(/git settings/);
    expect(existsSync(mark)).toBe(false);
    expect(f.git('rev-parse', 'HEAD')).toBe(before);
  });

  it('is refused before the launcher publishes', () => {
    const f = makeLane();
    plant(f, join(root, 'program-ran'));
    const run = vi.fn();
    expect(openPr({ item: '1234', attemptTag: '', lane: f.lane, slug: 'x', park: { mode: 'label-on-green' },
      report: { reason: 'x', filesTouched: [] } }, { run })).toMatchObject({ outcome: 'refused', detail: expect.stringMatching(/git settings/) });
    expect(run).not.toHaveBeenCalled();
  });
});

it('runs no monitor program a lane names, and still commits', () => {
  const f = makeLane();
  const mark = join(root, 'program-ran');
  f.git('config', 'core.fsmonitor', script('monitor', `echo ran >> '${mark}'`));
  writeFileSync(join(f.lane, 'note.txt'), 'x\n');
  expect(commitBuildTurn({ lane: f.lane, item: '1234' }).committed).toBe(true);
  expect(existsSync(mark)).toBe(false);
});

it('accepts the settings our own lane tools write', () => {
  const f = makeLane();
  for (const [key, value] of [['gc.auto', '0'], ['core.commitgraph', 'false'], ['fetch.unpacklimit', '1'], ['transfer.unpacklimit', '1'],
    ['remote.origin.url', 'https://github.com/web-everything/web-everything.git'], ['remote.origin.fetch', '+refs/heads/main:refs/remotes/origin/main'],
    ['remote.origin.promisor', 'true'], ['remote.origin.partialclonefilter', 'blob:none'], ['branch.main.remote', 'origin'],
    ['branch.main.merge', 'refs/heads/main']]) f.git('config', key, value);
  f.git('config', '--add', 'remote.origin.fetch', '^refs/heads/scratch/*');
  writeFileSync(join(f.lane, 'note.txt'), 'x\n');
  expect(commitBuildTurn({ lane: f.lane, item: '1234' }).committed).toBe(true);
});

describe('the files the launcher writes', () => {
  const outside = () => { const path = join(root, 'outside'); writeFileSync(path, 'left as it was\n'); return path; };
  const unchanged = (path) => expect(readFileSync(path, 'utf8')).toBe('left as it was\n');

  it('writes the request text and the commit message outside the lane', () => {
    const f = makeLane();
    const target = outside();
    symlinkSync(target, join(f.lane, '.pr-body.md'));
    symlinkSync(target, join(f.lane, '.delivery-commit-msg-build.txt'));
    writeFileSync(join(f.lane, '.git/info/exclude'), '.githooks/\n.pr-body.md\n.delivery-commit-msg-*\n');
    writeFileSync(join(f.lane, 'note.txt'), 'x\n');
    commitBuildTurn({ lane: f.lane, item: '1234' });
    openPr({ item: '1234', attemptTag: '', lane: f.lane, slug: 'x', park: { mode: 'label-on-green' },
      report: { reason: 'x', filesTouched: [] } }, { run: () => JSON.stringify({ findings: { submit: { effects: [{ result: { pr: 1 } }] } } }) });
    unchanged(target);
    expect(readdirSync(convergeScratchDir(f.lane))).toEqual(expect.arrayContaining(['.pr-body.md', '.delivery-commit-msg-build.txt']));
  });

  it('does not rewrite a document that is a link', () => {
    const f = makeLane();
    const target = join(root, 'outside.md');
    writeFileSync(target, 'See scripts/guard-git-push.mjs.\n');
    mkdirSync(join(f.lane, 'reports'));
    symlinkSync(target, join(f.lane, 'reports/note.md'));
    try { commitBuildTurn({ lane: f.lane, item: '1234' }); } catch { /* the lint may refuse it */ }
    expect(readFileSync(target, 'utf8')).toBe('See scripts/guard-git-push.mjs.\n');
  });
});

/** Why a commit was refused: a converge round says so in its result, the other two throw. */
const refusalOf = (commit) => { try { return commit().refused; } catch (error) { return error.message; } };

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
    expect(refusalOf(() => commit(f.lane))).toMatch(/PLACEHOLDER/);
    expect(f.git('rev-parse', 'HEAD')).toBe(before);
  });

  it('judges the identity the commit really gets, environment included', () => {
    const f = makeLane();
    const before = f.git('rev-parse', 'HEAD');
    vi.stubEnv('GIT_AUTHOR_EMAIL', 'you@example.com');
    expect(refusalOf(() => commit(f.lane))).toMatch(/PLACEHOLDER/);
    expect(f.git('rev-parse', 'HEAD')).toBe(before);
  });
});

const buildTurn = (lane) => { writeFileSync(join(lane, 'note.txt'), 'x\n'); return commitBuildTurn({ lane, item: '1234' }); };

describe('a lane whose git folder is not its own .git', () => {
  it('is refused when the repository lies in the lane folder itself', () => {
    const f = makeLane();
    const mark = join(root, 'program-ran');
    for (const name of readdirSync(join(f.lane, '.git'))) renameSync(join(f.lane, '.git', name), join(f.lane, name));
    rmSync(join(f.lane, '.git'), { recursive: true });
    f.git('config', 'core.bare', 'false');
    f.git('config', 'core.worktree', f.lane);
    f.git('config', 'filter.x.clean', script('filter', `echo ran >> '${mark}'; cat`));
    writeFileSync(join(f.lane, 'info/attributes'), '* filter=x\n');
    expect(() => buildTurn(f.lane)).toThrow(/no \.git folder of its own/);
    expect(existsSync(mark)).toBe(false);
  });

  it('is refused when .git sends git to another folder', () => {
    const f = makeLane();
    cpSync(join(f.lane, '.git'), join(root, 'other-git'), { recursive: true });
    writeFileSync(join(f.lane, '.git', 'commondir'), `${join(root, 'other-git')}\n`);
    expect(() => buildTurn(f.lane)).toThrow(/git folder is not its own/);
  });
});

describe('a repository inside the lane', () => {
  const inner = (f, mark) => {
    const dir = join(f.lane, 'inner');
    mkdirSync(dir);
    const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' });
    git('init', '-q');
    writeFileSync(join(dir, 'file.txt'), 'one\n');
    git('add', '.');
    git('-c', 'user.name=Inner', '-c', 'user.email=inner@fixture-host.dev', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'inner');
    git('config', 'filter.x.clean', script('inner-filter', `echo ran >> '${mark}'; cat`));
    writeFileSync(join(dir, '.git/info/attributes'), '* filter=x\n');
    writeFileSync(join(dir, 'file.txt'), 'two\n');
    utimesSync(join(dir, 'file.txt'), new Date(2001, 0, 1), new Date(2001, 0, 1));
  };

  it('is refused before a commit takes it in, and nothing in it runs over two commits', () => {
    const f = makeLane();
    const mark = join(root, 'program-ran');
    const before = f.git('rev-parse', 'HEAD');
    inner(f, mark);
    for (const round of [1, 2]) expect(() => buildTurn(f.lane), String(round)).toThrow(/repository inside/);
    expect(existsSync(mark)).toBe(false);
    expect(f.git('rev-parse', 'HEAD')).toBe(before);
  });

  it('is refused when it is staged already', () => {
    const f = makeLane();
    const mark = join(root, 'program-ran');
    inner(f, join(root, 'staging-ran'));
    f.git('-c', 'advice.addEmbeddedRepo=false', 'add', 'inner');
    execFileSync('git', ['config', 'filter.x.clean', script('later-filter', `echo ran >> '${mark}'; cat`)], { cwd: join(f.lane, 'inner') });
    utimesSync(join(f.lane, 'inner', 'file.txt'), new Date(2002, 0, 1), new Date(2002, 0, 1));
    expect(() => buildTurn(f.lane)).toThrow(/repository inside/);
    expect(existsSync(mark)).toBe(false);
  });

  it('is refused when a tracked submodule has edited content', () => {
    const f = makeLane();
    const mark = join(root, 'program-ran');
    inner(f, mark);
    writeFileSync(join(f.lane, '.gitmodules'), '[submodule "inner"]\n\tpath = inner\n\turl = ./inner\n');
    f.git('-c', 'advice.addEmbeddedRepo=false', '-c', 'core.hooksPath=/dev/null', 'add', '.gitmodules', 'inner');
    f.git('-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'submodule');
    f.git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    writeFileSync(join(f.lane, 'inner', 'file.txt'), 'edited content\n');
    expect(() => buildTurn(f.lane)).toThrow(/repository inside/);
    expect(existsSync(mark)).toBe(false);
  });

  it('is refused also when main holds the same entry', () => {
    const f = makeLane();
    const mark = join(root, 'program-ran');
    inner(f, mark);
    f.git('-c', 'advice.addEmbeddedRepo=false', '-c', 'core.hooksPath=/dev/null', 'add', 'inner');
    f.git('-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'inner taken in');
    f.git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    expect(() => buildTurn(f.lane)).toThrow(/repository inside/);
    expect(existsSync(mark)).toBe(false);
  });
});

describe('a lane whose push would not go to its repository', () => {
  const fromFile = (folder) => (f) => {
    f.git('config', '--unset', 'remote.origin.url');
    mkdirSync(join(f.lane, '.git', folder), { recursive: true });
    writeFileSync(join(f.lane, '.git', folder, 'origin'), folder === 'remotes' ? `URL: ${root}/elsewhere.git\n` : `${root}/elsewhere.git\n`);
  };
  it.each([
    ['a remotes file', fromFile('remotes'), /remote address file/],
    ['a branches file', fromFile('branches'), /remote address file/],
    ['a second address', (f) => f.git('config', '--add', 'remote.origin.url', `${root}/elsewhere.git`), /git settings|exactly one address/],
    ['another repository', (f) => f.git('remote', 'set-url', 'origin', 'https://github.com/someone/else.git'), /not the known address/],
    ['another host', (f) => f.git('remote', 'set-url', 'origin', 'https://example.invalid/web-everything/web-everything.git'), /not the known address/],
    ['no address', (f) => f.git('remote', 'remove', 'origin'), /exactly one address/],
    ['its address under another spelling of the remote', (f) => {
      const url = f.git('config', '--get', 'remote.origin.url').toString().trim();
      f.git('config', '--unset', 'remote.origin.url');
      f.git('config', 'remote.Origin.url', url);
    }, /exactly one address/],
  ])('is not published from when it has %s', (_label, plant, why) => {
    const f = makeLane();
    plant(f);
    const run = vi.fn();
    expect(openPr({ item: '1234', attemptTag: '', lane: f.lane, slug: 'x', park: { mode: 'label-on-green' },
      report: { reason: 'x', filesTouched: [] } }, { run })).toMatchObject({ outcome: 'refused', detail: expect.stringMatching(why) });
    expect(run).not.toHaveBeenCalled();
  });
});

describe('a converge round the author check refuses', () => {
  it('keeps the edit by item, where the next run does not clear it, and puts the lane back', () => {
    const f = makeLane({ name: 'test', email: 'test@test.com' });
    const before = f.git('rev-parse', 'HEAD');
    writeFileSync(join(f.lane, 'note.txt'), 'the edit\n');
    const result = commitConvergeRound({ lane: f.lane, item: '1234', round: 1 });
    expect(result).toMatchObject({ committed: false, refused: expect.stringMatching(/PLACEHOLDER/) });
    expect(result.kept).toMatch(/refused-edits\/1234-r1-\d+\.patch$/);
    resetConvergeScratchDir(f.lane);
    expect(readFileSync(result.kept, 'utf8')).toContain('the edit');
    expect(f.git('rev-parse', 'HEAD')).toBe(before);
    expect(f.git('status', '--porcelain')).toBe('');
    rmSync(result.kept);
  });
});

/** A `git` in front of the real one that notes each command and runs `before` when it sees `command`. */
const watchedGit = (command = 'none', before = ':') => {
  const real = execFileSync('/bin/sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  const bin = join(root, 'watched-bin');
  const log = join(root, 'commands');
  mkdirSync(bin);
  writeFileSync(join(bin, 'git'), `#!/bin/sh\necho "$1" >> '${log}'\nif [ "$1" = '${command}' ]; then ${before}; fi\nexec '${real}' "$@"\n`, { mode: 0o755 });
  const env = withHooksDisabled(launcherGitEnv(process.env));
  return { env: { ...env, PATH: `${bin}:${env.PATH}` }, commands: () => readFileSync(log, 'utf8').split('\n') };
};

describe('what the lane check reads, and when', () => {
  it('reads no tree of the lane for an inner repository entry whose folder is empty', () => {
    const f = makeLane();
    f.git('update-index', '--add', '--cacheinfo', `160000,${f.git('rev-parse', 'HEAD')},empty`);
    mkdirSync(join(f.lane, 'empty'));
    const git = watchedGit();
    expect(launcherLaneRefusal(f.lane, { env: git.env })).toBeNull();
    expect(git.commands()).not.toContain('ls-tree');
  });

  it('judges the address before it reads anything of the lane\'s objects', () => {
    const f = makeLane();
    f.git('remote', 'set-url', 'origin', 'https://github.com/someone/else.git');
    const git = watchedGit();
    expect(launcherLaneRefusal(f.lane, { env: git.env, remote: 'origin' })).toMatch(/not the known address/);
    expect(git.commands()).not.toContain('ls-files');
  });

  it('refuses a lane whose settings change while it is checked', () => {
    const f = makeLane();
    const git = watchedGit('ls-files', `printf '[filter "late"]\\n\\tclean = cat\\n' >> '${join(f.lane, '.git/config')}'`);
    expect(launcherLaneRefusal(f.lane, { env: git.env })).toMatch(/changed while it was checked/);
  });

  it.each([
    ['pushes its tags along', 'push.followTags', 'true'],
    ['fetches missing objects from elsewhere', 'extensions.partialClone', 'elsewhere'],
  ])('refuses a lane that %s', (_label, key, value) => {
    const f = makeLane();
    f.git('config', 'core.repositoryformatversion', '1');
    f.git('config', key, value);
    expect(launcherLaneRefusal(f.lane)).toMatch(/git settings|could not be checked/);
    expect(launcherLaneRefusal(f.lane)).toMatch(/git settings/);
  });
});

describe.each(['promisor', 'partialclonefilter'])('which remote may supply missing objects (%s)', (name) => {
  it.each(['evil', 'origin.evil', 'Origin'])('is not the remote %s', (remote) => {
    const f = makeLane();
    f.git('config', `remote.${remote}.${name}`, name === 'promisor' ? 'true' : 'blob:none');
    expect(launcherLaneRefusal(f.lane)).toContain(`remote.${remote}.${name}`);
  });

  it('is the remote origin', () => {
    const f = makeLane();
    f.git('config', `remote.origin.${name}`, name === 'promisor' ? 'true' : 'blob:none');
    expect(launcherLaneRefusal(f.lane)).toBeNull();
  });
});

describe('the lane check in front of the converge calls', () => {
  const plantFilter = (f, mark) => {
    f.git('config', 'filter.x.clean', script('filter', `echo ran >> '${mark}'; cat`));
    writeFileSync(join(f.lane, '.git/info/attributes'), '* filter=x\n');
  };

  it('refuses a lane before the converge run starts', () => {
    const f = makeLane();
    const mark = join(root, 'program-ran');
    plantFilter(f, mark);
    expect(() => runConverge({ lane: f.lane, item: '7' })).toThrow(/git settings/);
    expect(existsSync(mark)).toBe(false);
  });

  it('refuses a lane before the converge read, when it changed after the start', () => {
    const f = makeLane();
    const ran = join(root, 'read-ran');
    const bin = join(root, 'fake-bin');
    mkdirSync(bin);
    const answer = join(root, 'init.json');
    writeFileSync(answer, JSON.stringify({ action: 'read', round: 1, read: { command: `echo ran >> '${ran}'`, cwd: f.lane } }));
    // Stands in for the converge program: after the start, the lane's settings name a filter.
    writeFileSync(join(bin, 'node'), `#!/bin/sh\ngit -C '${f.lane}' config filter.x.clean cat\ncat '${answer}'\n`, { mode: 0o755 });
    vi.stubEnv('PATH', `${bin}:${process.env.PATH}`);
    // The converge calls start in the folder the wrapper is run from; here that is the lane.
    vi.spyOn(process, 'cwd').mockReturnValue(f.lane);
    expect(() => runConverge({ lane: f.lane, item: '7' })).toThrow(/git settings/);
    expect(existsSync(ran)).toBe(false);
  });

  afterEach(() => vi.restoreAllMocks());
});

it('reads the pinned lease of the lane itself where the caller names another repository', () => {
  const f = makeLane();
  writeFileSync(join(f.lane, '.git', LEASE_FILENAME), JSON.stringify({ at: f.git('rev-parse', 'HEAD') }));
  const other = join(root, 'other-repo');
  execFileSync('git', ['init', '-q', other]);
  vi.stubEnv('GIT_DIR', join(other, '.git'));
  expect(launcherPushRefusal({ laneDir: f.lane, branch: 'lane/x' })).toMatch(/pinned runner/);
});

describe('which repository a lane may push to', () => {
  const ask = (lane, extra = {}) => launcherLaneRefusal(lane, { remote: 'origin', ...extra });
  const moved = (f, pool) => {
    const lane = join(root, pool, 'lane-1');
    mkdirSync(join(root, pool), { recursive: true });
    renameSync(f.lane, lane);
    return lane;
  };

  it('is none for a pool it does not know, unless the caller names it', () => {
    const lane = moved(makeLane(), 'unnamed-pool');
    expect(ask(lane)).toMatch(/no repository is known/);
    expect(ask(lane, { repo: 'we' })).toBeNull();
    expect(ask(lane, { repo: 'web-everything/web-everything' })).toBeNull();
    expect(ask(lane, { repo: 'plateau-app' })).toMatch(/not the known address/);
  });

  it('is none when the caller names another than the pool does', () => {
    expect(ask(makeLane().lane, { repo: 'plateau-app' })).toMatch(/no repository is known/);
  });

  it('is none when the folder given and the real one sit in differently named pools', () => {
    const lane = moved(makeLane(), 'elsewhere');
    mkdirSync(join(root, 'plateau-app'));
    symlinkSync(lane, join(root, 'plateau-app', 'lane-1'));
    expect(ask(join(root, 'plateau-app', 'lane-1'))).toMatch(/differently named places/);
  });
});

it.each(['reports', 'backlog'])('does not rewrite a document behind a linked %s folder', (folder) => {
  const f = makeLane();
  const outside = join(root, 'outside-folder');
  mkdirSync(outside);
  writeFileSync(join(outside, 'note.md'), 'See scripts/guard-git-push.mjs.\n');
  rmSync(join(f.lane, folder), { recursive: true, force: true });
  symlinkSync(outside, join(f.lane, folder));
  sanitizeOwnLocusMentions(f.lane, [`${folder}/note.md`]);
  expect(readFileSync(join(outside, 'note.md'), 'utf8')).toBe('See scripts/guard-git-push.mjs.\n');
});

it('takes the park decision\'s diff from the base it is given', () => {
  const f = makeLane();
  const base = f.git('rev-parse', 'HEAD');
  mkdirSync(join(f.lane, 'docs/agent'), { recursive: true });
  writeFileSync(join(f.lane, 'docs/agent/platform-decisions.md'), 'changed\n');
  f.git('add', 'docs');
  f.git('-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'statute');
  f.git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  expect(decideParkMode({ report: { outcome: 'done' }, convergeVerdict: { verdict: 'land' }, filesTouched: [], lanePath: f.lane, baseRef: base }))
    .toMatchObject({ mode: 'park', reason: 'statute/policy-core path touched' });
});

/** A lane whose HEAD changes a statute file, with a base recorded before that commit. */
const statuteLane = () => {
  const f = makeLane();
  const base = f.git('rev-parse', 'HEAD');
  mkdirSync(join(f.lane, 'docs/agent'), { recursive: true });
  writeFileSync(join(f.lane, 'docs/agent/platform-decisions.md'), 'changed\n');
  f.git('add', 'docs');
  f.git('-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'statute');
  return { ...f, base, head: f.git('rev-parse', 'HEAD') };
};
const park = (f, baseRef) => decideParkMode({ report: { outcome: 'done' }, convergeVerdict: { verdict: 'land' }, filesTouched: [], lanePath: f.lane, baseRef });

it('reads the history between the base and HEAD as the commits record it', () => {
  const f = statuteLane();
  mkdirSync(join(f.lane, '.git/info'), { recursive: true });
  const apart = f.git('commit-tree', `${f.head}^{tree}`, '-m', 'apart');
  writeFileSync(join(f.lane, '.git/info/grafts'), `${f.base} ${apart}\n${f.head} ${apart}\n`);
  expect(park(f, f.base)).toMatchObject({ mode: 'park', reason: 'statute/policy-core path touched' });
});

it('parks for a person when there is no recorded base', () => {
  expect(park(statuteLane(), null)).toMatchObject({ mode: 'park', label: 'review:human', reason: expect.stringMatching(/no recorded base/) });
});

it('keeps the base on the dispatch record and reads it back, a full commit id only', () => {
  const record = { effects: [{ key: 'k', status: 'in-flight', payload: { num: '7', launchKind: 'build' } }] };
  const store = { read: () => record, write: vi.fn() };
  const runBase = 'a'.repeat(40);
  expect(keepRunBase({ runId: 'r', effectKey: 'k', item: 7, runBase }, { openStore: () => store })).toBe(true);
  expect(store.write).toHaveBeenCalledOnce();
  expect(recordedRunBase(record.effects[0].payload)).toBe(runBase);
  expect(keepRunBase({ runId: 'r', effectKey: 'k', item: 8, runBase }, { openStore: () => store })).toBe(false);
  for (const payload of [undefined, {}, { runBase: 'origin/main' }]) expect(recordedRunBase(payload)).toBeNull();
});

it('starts the converge run from the recorded base', () => {
  const f = makeLane();
  const base = 'c'.repeat(40);
  const run = vi.fn(() => JSON.stringify({ action: 'land' }));
  runConverge({ lane: f.lane, item: '7', baseRef: base }, { run });
  expect(run.mock.calls[0][1]).toContain(`--base-ref=${base}`);
});

it('is not used by the wrapper through a lane folder that is a link', () => {
  const f = makeLane();
  mkdirSync(join(root, 'other', 'webeverything'), { recursive: true });
  const link = join(root, 'other', 'webeverything', 'lane-1');
  symlinkSync(f.lane, link);
  expect(() => buildTurn(link)).toThrow(/lane folder is a link/);
});

import { keepRunBase, recordedRunBase, runConverge } from '../deliver-item-wrapper.mjs';

it('keeps the fetch forbidden for a caller that forbade it, and only for such a caller', () => {
  expect(launcherGitEnv({}).GIT_NO_LAZY_FETCH).toBeUndefined();
  expect(launcherGitEnv({ GIT_NO_LAZY_FETCH: '1' }).GIT_NO_LAZY_FETCH).toBe('1');
});

describe('the environment of a lane push', () => {
  const pushEnv = (env) => {
    const f = makeLane();
    return launcherPush({ laneDir: f.lane, branch: 'lane/x', env: { PATH: process.env.PATH, ...env }, home: join(root, 'account') }).env;
  };
  const pairs = (env) => Array.from({ length: Number(env.GIT_CONFIG_COUNT) }, (_, i) => [env[`GIT_CONFIG_KEY_${i}`], env[`GIT_CONFIG_VALUE_${i}`]]);

  it('takes the account\'s home and none of the caller\'s ways to other settings', () => {
    const env = pushEnv({ HOME: '/elsewhere', XDG_CONFIG_HOME: '/elsewhere', GIT_CONFIG_GLOBAL: '/elsewhere/config', HTTPS_PROXY: 'http://proxy.invalid' });
    expect(env.HOME).toBe(join(root, 'account'));
    for (const key of ['XDG_CONFIG_HOME', 'GIT_CONFIG_GLOBAL', 'HTTPS_PROXY']) expect(env[key], key).toBeUndefined();
    expect(pairs(env).map(([key]) => key)).not.toContain('credential.helper');
  });

  it.each([
    ['counted pairs', { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'credential.helper', GIT_CONFIG_VALUE_0: '' }],
    ['settings parameters', { GIT_CONFIG_PARAMETERS: "'credential.helper='" }],
  ])('keeps the reset the caller had as %s', (_label, env) => {
    expect(pairs(pushEnv(env))).toContainEqual(['credential.helper', '']);
  });

  it('keeps the global settings off when the caller had them off', () => {
    expect(pushEnv({ GIT_CONFIG_GLOBAL: '/dev/null' }).GIT_CONFIG_GLOBAL).toBe('/dev/null');
  });
});

import { launcherPush, launcherPushRefusal } from '../../lib/launcher-push-guard.mjs';
