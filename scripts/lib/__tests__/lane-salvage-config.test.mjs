/**
 * @file lane-salvage-config.test.mjs — which clones a save accepts, and who can read what it writes. Real git in
 * made-up repositories; every made-up value is made at run time.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  mkdtempSync, rmSync, writeFileSync, readFileSync, mkdirSync, existsSync, readdirSync, lstatSync, symlinkSync, chmodSync, renameSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { salvageLane, laneLivenessGate, nestedGitMeta, appendSalvageIndex, findRepositories } from '../lane-salvage.mjs';
import { updateSalvageIndex, isSalvageLanded } from '../salvage-index.mjs';
import { sweepPoolLeftovers } from '../pool-leftovers.mjs';

const NOW = new Date('2026-09-27T02:00:00Z');
let root; let origin; let lane; let salvageRoot; let marker;

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const identify = (dir) => { for (const [k, v] of [['user.name', 't'], ['user.email', 't@t'], ['commit.gpgsign', 'false']]) git(dir, 'config', k, v); };
const save = () => salvageLane({ dir: lane, lane: 5, pool: 'p', branchRef: 'origin/main', salvageRoot, now: NOW });
const refs = () => git(lane, 'for-each-ref', '--format=%(refname)', 'refs/salvage').split('\n').filter(Boolean);
const folders = () => (existsSync(join(salvageRoot, 'p')) ? readdirSync(join(salvageRoot, 'p')) : []);
const made = () => randomBytes(9).toString('hex');

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'lane-salvage-config-'));
  origin = join(root, 'origin.git');
  lane = join(root, 'lane-5');
  salvageRoot = join(root, 'salvage');
  marker = join(root, 'ran');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
  execFileSync('git', ['clone', '-q', origin, lane], { stdio: 'ignore' });
  identify(lane);
  writeFileSync(join(lane, 'a.txt'), 'base\n');
  git(lane, 'add', '.'); git(lane, 'commit', '-qm', 'base'); git(lane, 'push', '-q', 'origin', 'main');
});
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

/** A program that leaves a mark when something runs it. */
const program = () => {
  const path = join(root, 'program.sh');
  writeFileSync(path, `#!/bin/sh\ntouch '${marker}'\ncat\n`);
  chmodSync(path, 0o755);
  return path;
};
const dirty = (dir = lane) => {
  writeFileSync(join(dir, '.gitattributes'), '*.txt filter=made\n');
  writeFileSync(join(dir, 'a.txt'), 'changed\n');
};
const expectKept = () => {
  expect(existsSync(marker)).toBe(false);
  expect(folders()).toEqual([]);
  expect(existsSync(join(salvageRoot, 'index.jsonl'))).toBe(false);
  expect(refs()).toEqual([]);
  expect(readFileSync(join(lane, 'a.txt'), 'utf8')).toBe('changed\n');
};

describe('a clone whose own settings name a filter program is not saved', () => {
  it.each(['clean', 'smudge', 'process'])('a %s setting: a named refusal, nothing run, nothing written', (kind) => {
    git(lane, 'config', `filter.made.${kind}`, program());
    dirty();
    expect(save).toThrow(/name a filter program/);
    expectKept();
  });

  it('follows an included settings file', () => {
    const extra = join(root, 'extra.cfg');
    execFileSync('git', ['config', '--file', extra, 'filter.made.clean', program()]);
    git(lane, 'config', 'include.path', extra);
    dirty();
    expect(save).toThrow(/name a filter program/);
    expectKept();
  });

  it('reads each worktree’s settings too', () => {
    const wt = join(lane, '.claude', 'worktrees', 'fix-1');
    git(lane, 'worktree', 'add', '-q', '--detach', wt, 'origin/main');
    git(lane, 'config', 'extensions.worktreeConfig', 'true');
    git(wt, 'config', '--worktree', 'filter.made.clean', program());
    dirty(wt);
    writeFileSync(join(lane, 'a.txt'), 'changed\n');
    expect(save).toThrow(/name a filter program/);
    expectKept();
  });

  it('reads the settings of a worktree outside .claude/worktrees too', () => {
    const wt = join(lane, 'ops', 'wt');
    writeFileSync(join(lane, '.git', 'info', 'exclude'), 'ops/\n');
    git(lane, 'worktree', 'add', '-q', '--detach', wt, 'origin/main');
    git(lane, 'config', 'extensions.worktreeConfig', 'true');
    git(wt, 'config', '--worktree', 'filter.made.clean', program());
    dirty(wt);
    writeFileSync(join(lane, 'a.txt'), 'changed\n');
    expect(save).toThrow(/name a filter program/);
    expectKept();
  });

  it('a filter with an empty name is a filter too', () => {
    git(lane, 'config', 'filter..clean', program());
    writeFileSync(join(lane, '.gitattributes'), '*.txt filter=\n');
    writeFileSync(join(lane, 'a.txt'), 'changed\n');
    expect(save).toThrow(/name a filter program/);
    expectKept();
  });

  it.each(['post-index-change', 'reference-transaction'])('a hook named in settings (%s): a named refusal, nothing run', (event) => {
    git(lane, 'config', 'hook.made.command', program());
    git(lane, 'config', 'hook.made.event', event);
    writeFileSync(join(lane, 'a.txt'), 'changed\n');
    rmSync(marker, { force: true });
    expect(save).toThrow(/name a hook program/);
    expectKept();
  });

  it('an inherited GIT_CONFIG does not hide the clone’s settings', () => {
    git(lane, 'config', 'filter.made.clean', program());
    dirty();
    vi.stubEnv('GIT_CONFIG', '/dev/null');
    try { expect(save).toThrow(/name a filter program/); } finally { vi.unstubAllEnvs(); }
    expectKept();
  });

  it('a nested repository that points outside the lane is refused', () => {
    execFileSync('git', ['init', '-q', `--separate-git-dir=${join(root, 'elsewhere')}`, join(lane, 'nested')]);
    expect(save).toThrow(/gitdir is outside the lane/);
    expect(folders()).toEqual([]);
  });

  it('the liveness gate leaves settings to its caller, which may clean them first', () => {
    git(lane, 'config', 'filter.made.clean', program());
    dirty();
    const verdict = laneLivenessGate({ dir: lane, readAgents: () => [], readCwds: () => [], quietMs: 0 });
    expect(verdict.eligible).toBe(true);
  });

  it('the leftovers sweep keeps such a clone and says why', () => {
    git(lane, 'config', 'filter.made.clean', program());
    dirty();
    const pool = join(root, 'pool');
    mkdirSync(pool);
    const stray = join(pool, 'stray');
    execFileSync('git', ['clone', '-q', origin, stray], { stdio: 'ignore' });
    git(stray, 'config', 'filter.made.clean', program());
    dirty(stray);
    const { actions } = sweepPoolLeftovers({ poolDir: pool, pool: 'p', salvageRoot, nowMs: Date.now() + 8 * 86_400_000 });
    expect(actions.find((a) => a.name === 'stray').error).toMatch(/name a filter program/);
    expect(readFileSync(join(stray, 'a.txt'), 'utf8')).toBe('changed\n');
    expect(existsSync(marker)).toBe(false);
  });

  it.each([
    ['a quoted value with blanks', () => `run tool="${made()} ${made()}"`, 2],
    ['a lowercase variable name', () => `tool_value=${made()} run`, 1],
    ['a value over several lines', () => `run "${made()}\n${made()}"`, 2],
    ['a cut value', () => `run "${made()}`, 1],
  ])('the refusal never repeats the setting: %s', (_label, value) => {
    const text = value();
    git(lane, 'config', `filter.n${made()}.clean`, text);
    let message = '';
    try { save(); } catch (e) { message = e.message; }
    expect(message).toMatch(/name a filter program/);
    for (const part of text.match(/[0-9a-f]{18}/g)) expect(message).not.toContain(part);
    expect(message).not.toMatch(/filter\.n/);
  });
});

describe('an ordinary lane is still saved', () => {
  it('with every setting a lane is made with, a linked worktree, and a filter in the account’s own settings', () => {
    const ref = join(root, 'primary');
    execFileSync('git', ['clone', '-q', origin, ref], { stdio: 'ignore' });
    rmSync(lane, { recursive: true, force: true });
    execFileSync('git', ['clone', '-q', '-c', 'gc.auto=0', '--reference', ref, origin, lane], { stdio: 'ignore' });
    identify(lane);
    git(lane, 'config', '--local', 'gc.auto', '0');
    git(lane, 'config', '--local', 'core.hooksPath', '.githooks');
    git(lane, 'worktree', 'add', '-q', '--detach', join(lane, '.claude', 'worktrees', 'fix-1'), 'origin/main');
    writeFileSync(join(lane, 'a.txt'), 'changed\n');
    const global = join(root, 'global.cfg');
    execFileSync('git', ['config', '--file', global, 'filter.other.clean', 'cat']);
    const before = process.env.GIT_CONFIG_GLOBAL;
    process.env.GIT_CONFIG_GLOBAL = global;
    try {
      const rec = save();
      expect(rec.patches).toHaveLength(2);
      expect(readFileSync(rec.patches[0], 'utf8')).toContain('+changed');
    } finally {
      if (before === undefined) delete process.env.GIT_CONFIG_GLOBAL; else process.env.GIT_CONFIG_GLOBAL = before;
    }
  });

  it('saves a lane while a filter of the account is active', () => {
    writeFileSync(join(lane, '.gitattributes'), '*.up filter=upper\n');
    writeFileSync(join(lane, 'word.up'), 'lower\n');
    const global = join(root, 'global.cfg');
    execFileSync('git', ['config', '--file', global, 'filter.upper.clean', 'tr a-z A-Z']);
    const before = process.env.GIT_CONFIG_GLOBAL;
    process.env.GIT_CONFIG_GLOBAL = global;
    try {
      expect(readFileSync(save().patches[0], 'utf8')).toContain('+LOWER');
      expect(readFileSync(join(lane, 'word.up'), 'utf8')).toBe('lower\n');
    } finally {
      if (before === undefined) delete process.env.GIT_CONFIG_GLOBAL; else process.env.GIT_CONFIG_GLOBAL = before;
    }
  });
});

describe('the common dir of a nested checkout', () => {
  const linked = (parent) => {
    execFileSync('git', ['init', '-q', '-b', 'main', parent]);
    identify(parent);
    writeFileSync(join(parent, 'seed.txt'), 'seed\n'); git(parent, 'add', '.'); git(parent, 'commit', '-qm', 'seed');
    const nested = join(lane, 'scratch');
    git(parent, 'worktree', 'add', '-q', '--detach', nested);
    return nested;
  };

  it('outside the lane: refused, nothing copied, the checkout stays', () => {
    const nested = linked(join(root, 'elsewhere'));
    expect(save).toThrow(/commondir is outside the lane/);
    expect(folders()).toEqual([]);
    expect(existsSync(join(nested, 'seed.txt'))).toBe(true);
  });

  it('that is not shaped like a git dir: refused', () => {
    const nested = linked(join(lane, '.git', 'parent'));
    const empty = join(lane, '.git', 'empty');
    mkdirSync(empty);
    writeFileSync(join(lane, '.git', 'parent', '.git', 'worktrees', 'scratch', 'commondir'), `${empty}\n`);
    // Asked directly: git itself no longer reads this folder as a checkout, so a save would not get this far.
    expect(() => nestedGitMeta(nested, { within: lane })).toThrow(/commondir does not look like a git directory/);
  });

  it('named through a link: the copy gets its own file and the linked file stays as it was', () => {
    const parent = join(lane, '.git', 'parent');
    linked(parent);
    const pointer = join(parent, '.git', 'worktrees', 'scratch', 'commondir');
    const target = join(root, 'linked-file');
    const text = `${join(parent, '.git')}\n`;
    writeFileSync(target, text);
    rmSync(pointer);
    symlinkSync(target, pointer);
    const [copy] = save().nestedRepos;
    expect(readFileSync(target, 'utf8')).toBe(text);
    expect(lstatSync(join(copy.gitdir, 'commondir')).isSymbolicLink()).toBe(false);
    expect(readFileSync(join(copy.gitdir, 'commondir'), 'utf8')).toBe(`${copy.commondir}\n`);
  });
});

describe('a nested repository held as a gitlink', () => {
  const sub = () => join(lane, 'sub');
  const nested = (at = sub()) => {
    execFileSync('git', ['init', '-q', at]);
    identify(at);
    writeFileSync(join(at, 'kept.txt'), 'one\n');
    git(at, 'add', '.'); git(at, 'commit', '-qm', 'one');
  };
  const gitlink = () => { nested(); git(lane, 'add', 'sub'); };
  const ownFilter = () => {
    git(sub(), 'config', 'filter.made.clean', program());
    writeFileSync(join(sub(), '.git', 'info', 'attributes'), '*.txt filter=made\n');
    writeFileSync(join(sub(), 'kept.txt'), 'two\n');
    writeFileSync(join(sub(), 'unsaved.txt'), 'not in any commit\n');
  };
  const headOnly = () => { gitlink(); git(lane, 'commit', '-qm', 'gitlink'); git(lane, 'rm', '-q', '--cached', 'sub'); };
  const expectRefused = (why) => {
    expect(save).toThrow(why);
    expect(existsSync(marker)).toBe(false);
    expect(folders()).toEqual([]);
    expect(refs()).toEqual([]);
  };
  const sweptAway = () => {
    const pool = join(root, 'pool');
    mkdirSync(pool);
    const stray = join(pool, 'stray');
    renameSync(lane, stray);
    const { actions } = sweepPoolLeftovers({ poolDir: pool, pool: 'p', salvageRoot, nowMs: Date.now() + 8 * 86_400_000 });
    return { gone: !existsSync(stray), error: actions.find((a) => a.name === 'stray').error };
  };

  it('in HEAD only, in an ignored folder: refused', () => {
    headOnly();
    writeFileSync(join(lane, '.git', 'info', 'exclude'), 'sub\n');
    ownFilter();
    writeFileSync(join(lane, 'a.txt'), 'changed\n');
    expectRefused(/held as a gitlink/);
  });

  it('in HEAD only, not ignored: the folder is copied whole and the save goes on', () => {
    headOnly();
    writeFileSync(join(sub(), 'unsaved.txt'), 'not in any commit\n');
    const [copy] = save().nestedRepos;
    expect(readFileSync(join(copy.dest, 'unsaved.txt'), 'utf8')).toBe('not in any commit\n');
  });

  it('in a folder whose name has non-ASCII letters, a tab and a quote mark: copied whole, the save goes on', () => {
    const at = join(lane, 'sü\tb"é');
    nested(at);
    git(lane, 'add', '.'); git(lane, 'commit', '-qm', 'gitlink'); git(lane, 'rm', '-q', '--cached', 'sü\tb"é');
    const [copy] = save().nestedRepos;
    expect(copy.rel).toBe('sü\tb"é');
    expect(git(copy.dest, 'cat-file', '-t', 'HEAD')).toBe('commit');
  });

  it('in HEAD only, and the copied repository lacks the named commit: refused', () => {
    headOnly();
    rmSync(sub(), { recursive: true, force: true });
    execFileSync('git', ['init', '-q', sub()]);
    identify(sub());
    writeFileSync(join(sub(), 'other.txt'), 'other\n');
    git(sub(), 'add', '.'); git(sub(), 'commit', '-qm', 'other');
    expectRefused(/does not carry/);
  });

  it('staged files that become a nested repository: refused, and the sweep keeps the clone', () => {
    mkdirSync(sub());
    writeFileSync(join(sub(), 'first.txt'), 'first\n');
    git(lane, 'add', 'sub/first.txt');
    nested();
    writeFileSync(join(sub(), 'later.txt'), 'later\n');
    expectRefused(/held as a gitlink/);
    expect(sweptAway()).toMatchObject({ gone: false, error: expect.stringContaining('gitlink') });
  });

  it('removed from the index with its folder: the patch would name a commit, refused', () => {
    gitlink();
    git(lane, 'commit', '-qm', 'gitlink'); git(lane, 'push', '-q', 'origin', 'HEAD:main'); git(lane, 'fetch', '-q');
    git(lane, 'rm', '-q', '--cached', 'sub');
    rmSync(sub(), { recursive: true, force: true });
    expectRefused(/instead of its files/);
  });

  it.each(['inner', '..'])('with the work tree set to another folder (%s): refused', (where) => {
    mkdirSync(join(lane, 'inner'));
    git(lane, 'config', 'core.worktree', join(lane, where));
    expectRefused(/work tree is another folder/);
  });

  it('is never reported saved: a named refusal, its own filter not run', () => {
    gitlink();
    git(sub(), 'config', 'filter.made.clean', program());
    writeFileSync(join(sub(), '.git', 'info', 'attributes'), '*.txt filter=made\n');
    writeFileSync(join(sub(), 'kept.txt'), 'two\n');
    writeFileSync(join(sub(), 'unsaved.txt'), 'not in any commit\n');
    expect(save).toThrow(/held as a gitlink/);
    expect(existsSync(marker)).toBe(false);
    expect(folders()).toEqual([]);
    expect(refs()).toEqual([]);
  });

  const emptied = () => { rmSync(sub(), { recursive: true, force: true }); mkdirSync(sub()); };

  it('already pushed, with an empty folder: the save goes on', () => {
    gitlink();
    git(lane, 'commit', '-qm', 'gitlink'); git(lane, 'push', '-q', 'origin', 'HEAD:main'); git(lane, 'fetch', '-q');
    emptied();
    expect(save).not.toThrow();
  });

  it('in a commit not yet pushed, with an empty folder: refused', () => {
    gitlink();
    git(lane, 'commit', '-qm', 'gitlink');
    emptied();
    expectRefused(/does not carry/);
  });
});

describe('every changed file is in the store', () => {
  it('including an ignored file that was added by hand', () => {
    writeFileSync(join(lane, '.git', 'info', 'exclude'), 'by-hand.txt\n');
    writeFileSync(join(lane, 'by-hand.txt'), 'added by hand\n');
    git(lane, 'add', '-f', 'by-hand.txt');
    expect(readFileSync(save().patches[0], 'utf8')).toContain('+added by hand');
  });

  const ignored = (name) => writeFileSync(join(lane, '.git', 'info', 'exclude'), `${name}\n`);
  const swept = () => {
    const pool = join(root, 'pool');
    mkdirSync(pool);
    const stray = join(pool, 'stray');
    renameSync(lane, stray);
    const { actions } = sweepPoolLeftovers({ poolDir: pool, pool: 'p', salvageRoot, nowMs: Date.now() + 8 * 86_400_000 });
    return { gone: !existsSync(stray), error: actions.find((a) => a.name === 'stray').error };
  };

  it('keeps the clone when a file added by hand now lies in an ignored repository', () => {
    ignored('ign');
    mkdirSync(join(lane, 'ign'));
    writeFileSync(join(lane, 'ign', 'x.txt'), 'by hand\n');
    git(lane, 'add', '-f', 'ign/x.txt');
    execFileSync('git', ['init', '-q', join(lane, 'ign')]);
    expect(swept()).toMatchObject({ gone: false, error: expect.stringContaining('added by hand') });
  });

  it('saves an ignored symbolic link added by hand before the sweep removes the clone', () => {
    ignored('link');
    symlinkSync('a.txt', join(lane, 'link'));
    git(lane, 'add', '-f', 'link');
    expect(swept().gone).toBe(true);
    const saved = readdirSync(salvageRoot, { recursive: true }).find((p) => String(p).endsWith('.uncommitted.patch'));
    expect(readFileSync(join(salvageRoot, String(saved)), 'utf8')).toContain('new file mode 120000');
  });

  it('saves a tracked file whose name was changed only in case', () => {
    git(lane, 'mv', 'a.txt', 'A.txt');
    writeFileSync(join(lane, 'A.txt'), 'changed\n');
    expect(readFileSync(save().patches[0], 'utf8')).toContain('+changed');
  });
});

describe('content that was only in the index', () => {
  const stage = () => { writeFileSync(join(lane, 'n.txt'), 'staged\n'); git(lane, 'add', 'n.txt'); };

  it('is not judged landed by the files on disk', () => {
    stage(); rmSync(join(lane, 'n.txt'));
    writeFileSync(join(lane, 'a.txt'), 'changed\n');
    const record = save();
    expect(record.stagedContent).toBe(true);
    git(lane, 'commit', '-qam', 'same as the work tree'); git(lane, 'push', '-q', 'origin', 'HEAD:main'); git(lane, 'fetch', '-q');
    expect(isSalvageLanded(record, { repoDir: lane })).toBeNull();
  });

  it('is saved although an earlier save has the same files on disk', () => {
    writeFileSync(join(lane, 'a.txt'), 'changed\n');
    const first = save();
    writeFileSync(join(lane, 'a.txt'), 'staged\n'); git(lane, 'add', 'a.txt'); writeFileSync(join(lane, 'a.txt'), 'changed\n');
    const second = save();
    expect(second.outDir).not.toBe(first.outDir);
    expect(git(lane, 'show', `${second.refs.find((r) => r.endsWith('-wip'))}^2:a.txt`)).toBe('staged');
  });

  it('with entries left unmerged: a named refusal', () => {
    git(lane, 'checkout', '-qb', 'side'); writeFileSync(join(lane, 'a.txt'), 'side\n'); git(lane, 'commit', '-qam', 'side');
    git(lane, 'checkout', '-q', 'main'); writeFileSync(join(lane, 'a.txt'), 'main\n'); git(lane, 'commit', '-qam', 'main');
    expect(() => git(lane, 'merge', 'side')).toThrow();
    stage(); rmSync(join(lane, 'n.txt'));
    expect(save).toThrow(/stopped part way/);
  });

  it('with unresolved merge entries and nothing else: the same refusal, and the clone keeps them', () => {
    git(lane, 'checkout', '-qb', 'side'); writeFileSync(join(lane, 'a.txt'), 'side\n'); git(lane, 'commit', '-qam', 'side');
    git(lane, 'checkout', '-q', 'main'); writeFileSync(join(lane, 'a.txt'), 'main\n'); git(lane, 'commit', '-qam', 'main');
    expect(() => git(lane, 'merge', 'side')).toThrow();
    git(lane, 'merge', '--quit'); // the merge is given up, the entries stay unmerged
    expect(save).toThrow(/only in the index cannot be put into the save \(unmerged entries\)/);
    expect(git(lane, 'ls-files', '-u')).not.toBe('');
  });
});

describe('the search for repositories', () => {
  it('refuses a tree with more folders than its limit, and reads one within it', () => {
    const tree = join(root, 'tree');
    mkdirSync(join(tree, 'a', 'b'), { recursive: true });
    expect(() => findRepositories(tree, 2)).toThrow(/more than 2 folders/);
    expect(findRepositories(tree, 3)).toEqual([]);
  });
});

describe('a worktree of the clone whose folder is gone', () => {
  const removed = (commit) => {
    writeFileSync(join(lane, '.git', 'info', 'exclude'), 'spare\n');
    const at = join(lane, 'spare', 'wt-1');
    git(lane, 'worktree', 'add', '-q', '--detach', at, 'origin/main');
    if (commit) { writeFileSync(join(at, 'new.txt'), 'x\n'); git(at, 'add', '.'); git(at, 'commit', '-qm', 'two'); }
    rmSync(at, { recursive: true, force: true });
  };

  it('with a commit no remote has: refused', () => {
    removed(true);
    expect(save).toThrow(/repository the save does not carry/);
  });

  it('with a commit a remote has: the save goes on', () => {
    removed(false);
    expect(save).not.toThrow();
  });
});

describe('who can read a save', () => {
  it('copies stay owner-only and keep the owner’s right to run', () => {
    execFileSync('git', ['init', '-q', join(lane, 'nested')]);
    writeFileSync(join(lane, 'nested', 'run.sh'), 'x\n');
    chmodSync(join(lane, 'nested', 'run.sh'), 0o755);
    const [copy] = save().nestedRepos;
    expect(lstatSync(join(copy.dest, 'run.sh')).mode & 0o777).toBe(0o700);
  });

  /** Everything under `top` that another account could use, or whose owner lost a right it needs. A file the owner
   *  may run keeps that right; git's own hook samples are such files. */
  const openModes = (top) => {
    const open = [];
    const walk = (path) => {
      const st = lstatSync(path);
      if (st.isSymbolicLink()) return;
      const mode = st.mode & 0o777;
      const fine = st.isDirectory() ? mode === 0o700 : mode === 0o600 || mode === 0o700;
      if (!fine) open.push(`${path.slice(top.length)} ${mode.toString(8)}`);
      if (st.isDirectory()) for (const name of readdirSync(path)) walk(join(path, name));
    };
    walk(top);
    return open;
  };

  it('a save that is used again is owner-only', () => {
    writeFileSync(join(lane, 'a.txt'), 'ahead\n'); git(lane, 'commit', '-qam', 'unpushed work');
    writeFileSync(join(lane, 'a.txt'), 'changed\n');
    const first = save();
    expect(first.bundle).toBeTruthy();
    const widen = (path) => {
      const folder = lstatSync(path).isDirectory();
      chmodSync(path, folder ? 0o755 : 0o644);
      if (folder) for (const name of readdirSync(path)) widen(join(path, name));
    };
    widen(salvageRoot);
    expect(openModes(salvageRoot)).not.toEqual([]);
    expect(save().stamp).toBe(first.stamp);
    expect(folders()).toEqual([first.stamp]);
    expect(openModes(salvageRoot)).toEqual([]);
  });

  it('an index that others could read is narrowed by the next row added to it', () => {
    mkdirSync(salvageRoot, { recursive: true });
    const index = join(salvageRoot, 'index.jsonl');
    writeFileSync(index, `${JSON.stringify({ pool: 'p', lane: 1 })}\n`);
    chmodSync(index, 0o644);
    appendSalvageIndex(salvageRoot, { pool: 'p', lane: 2 });
    expect(lstatSync(index).mode & 0o777).toBe(0o600);
  });

  it('a loose patch the sweep takes into the store is for the owner only', () => {
    const pool = join(root, 'pool');
    mkdirSync(pool);
    writeFileSync(join(pool, 'left.patch'), 'x\n', { mode: 0o644 });
    sweepPoolLeftovers({ poolDir: pool, pool: 'p', salvageRoot, nowMs: Date.now() + 8 * 86_400_000 });
    expect(openModes(salvageRoot)).toEqual([]);
  });

  it('every folder is 0700 and every file for its owner only, the index after a rewrite included', () => {
    writeFileSync(join(lane, 'a.txt'), 'ahead\n'); git(lane, 'commit', '-qam', 'unpushed work');
    writeFileSync(join(lane, 'run.sh'), 'x\n'); chmodSync(join(lane, 'run.sh'), 0o755);
    mkdirSync(join(lane, '.claude', 'worktrees', 'litter'), { recursive: true });
    writeFileSync(join(lane, '.claude', 'worktrees', 'litter', 'note'), 'note\n');
    // Its own template, so that a hook sample that may be run is there whatever git ships with.
    const template = join(root, 'template');
    mkdirSync(join(template, 'hooks'), { recursive: true });
    writeFileSync(join(template, 'hooks', 'made.sample'), '#!/bin/sh\n', { mode: 0o755 });
    execFileSync('git', ['init', '-q', `--template=${template}`, join(lane, 'nested')]);
    writeFileSync(join(lane, 'nested', 'notes.txt'), 'n\n');
    mkdirSync(join(salvageRoot, 'p'), { recursive: true });
    chmodSync(salvageRoot, 0o755); chmodSync(join(salvageRoot, 'p'), 0o755);
    const [copy] = save().nestedRepos;
    expect(openModes(salvageRoot)).toEqual([]);
    expect(lstatSync(join(copy.dest, '.git', 'hooks', 'made.sample')).mode & 0o777).toBe(0o700);
    expect(lstatSync(join(copy.dest, 'notes.txt')).mode & 0o777).toBe(0o600);
    updateSalvageIndex(salvageRoot, (rows) => rows.map((r) => ({ ...r, note: 'x' })));
    expect(lstatSync(join(salvageRoot, 'index.jsonl')).mode & 0o777).toBe(0o600);
  });
});
