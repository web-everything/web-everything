/**
 * @file lane-salvage-lost-work.test.mjs — a save never loses work through a failed commit count or a lost index
 * row. Real git in made-up repositories; faults are injected at `execFileSync`.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const fault = vi.hoisted(() => ({ exec: null, lockTimeoutMs: null, lockWaits: [] }));
vi.mock('node:child_process', async (importOriginal) => {
  const real = await importOriginal();
  const execFileSync = (file, args, opts) => (fault.exec ? fault.exec(real.execFileSync, file, args, opts) : real.execFileSync(file, args, opts));
  return { ...real, execFileSync, default: { ...real, execFileSync } };
});
// Records the wait the save asks for, and shortens it so a held lock does not stall the test.
vi.mock('../atomic-json-file.mjs', async (importOriginal) => {
  const real = await importOriginal();
  const withFileLock = (path, fn, options = {}) => {
    fault.lockWaits.push(options.timeoutMs);
    return real.withFileLock(path, fn, fault.lockTimeoutMs === null ? options : { ...options, timeoutMs: fault.lockTimeoutMs });
  };
  return { ...real, withFileLock };
});

import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { salvageLane, appendSalvageIndex } from '../lane-salvage.mjs';
import { updateSalvageIndex } from '../salvage-index.mjs';
import { sweepPoolLeftovers } from '../pool-leftovers.mjs';

const NOW = new Date('2026-09-27T02:00:00Z');
const DAY_MS = 24 * 60 * 60 * 1000;

let root; let origin; let pool; let lane; let salvageRoot;
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const save = () => salvageLane({ dir: lane, lane: 5, pool: 'p', branchRef: 'origin/main', salvageRoot, now: NOW });
const indexPath = () => join(salvageRoot, 'index.jsonl');
const indexText = () => (existsSync(indexPath()) ? readFileSync(indexPath(), 'utf8') : '');
const rows = () => indexText().split('\n').filter(Boolean).map((l) => JSON.parse(l));
const folders = () => (existsSync(join(salvageRoot, 'p')) ? readdirSync(join(salvageRoot, 'p')) : []);

/** A made-up clone of the made-up origin, with its own identity. */
const clone = (dir) => {
  execFileSync('git', ['clone', '-q', origin, dir], { stdio: 'ignore' });
  for (const [k, v] of [['user.name', 't'], ['user.email', 't@t'], ['commit.gpgsign', 'false']]) git(dir, 'config', k, v);
};

/** Replace the answer of every `rev-list --count` whose argv passes `match`. */
const onCount = (match, answer) => {
  fault.exec = (real, file, args, opts) => (
    file === 'git' && args.includes('rev-list') && args.includes('--count') && match(args) ? answer() : real(file, args, opts));
};
const aheadOfMain = (args) => args.some((a) => a.startsWith('refs/remotes/origin/main..'));
const notOnRemotes = (args) => args.includes('--not') && args.includes('refs/remotes/origin/main');
const timedOut = () => { throw Object.assign(new Error('spawnSync git ETIMEDOUT'), { code: 'ETIMEDOUT' }); };
const failed = () => { throw Object.assign(new Error('injected fault: git rev-list'), { status: 128 }); };

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'lane-salvage-lost-'));
  origin = join(root, 'origin.git');
  pool = join(root, 'pool');
  lane = join(root, 'lane-5');
  salvageRoot = join(root, 'salvage');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
  clone(lane);
  writeFileSync(join(lane, 'a.txt'), 'base\n');
  git(lane, 'add', '.'); git(lane, 'commit', '-qm', 'base'); git(lane, 'push', '-q', 'origin', 'main');
});
afterEach(() => {
  fault.exec = null; fault.lockTimeoutMs = null; fault.lockWaits = [];
  rmSync(root, { recursive: true, force: true });
});

/** One unpushed commit, clean tree. */
const commitAhead = () => { writeFileSync(join(lane, 'a.txt'), 'ahead\n'); git(lane, 'commit', '-qam', 'unpushed work'); };

/** A stray clone in the pool folder whose only extra commit sits on a local branch. */
const strayClone = () => {
  const dir = join(pool, 'stray');
  clone(dir);
  git(dir, 'checkout', '-q', '-b', 'side');
  writeFileSync(join(dir, 'a.txt'), 'only here\n'); git(dir, 'commit', '-qam', 'only here');
  const sha = git(dir, 'rev-parse', 'HEAD');
  git(dir, 'checkout', '-q', 'main');
  return { dir, sha };
};
const sweep = () => sweepPoolLeftovers({ poolDir: pool, pool: 'p', salvageRoot, nowMs: Date.now() + 8 * DAY_MS });

describe('annotated tags survive deletion byte for byte', () => {
  const tagBytes = (dir, name, message) => Buffer.concat([
    Buffer.from(`object ${git(dir, 'rev-parse', 'HEAD')}\ntype commit\ntag ${name}\ntagger t <t@t> 1700000000 +0000\n\n`),
    message,
  ]);
  const addTag = (dir, name, raw) => {
    const sha = execFileSync('git', ['hash-object', '-w', '-t', 'tag', '--stdin'], { cwd: dir, input: raw, encoding: 'utf8' }).trim();
    git(dir, 'update-ref', `refs/tags/${name}`, sha);
    return sha;
  };

  it.each(['origin/main', 'a local commit'])('the sweep preserves raw tag objects on %s', (on) => {
    const dir = join(pool, 'stray');
    clone(dir);
    if (on !== 'origin/main') {
      writeFileSync(join(dir, 'a.txt'), 'local\n');
      git(dir, 'commit', '-qam', 'local');
    }
    const tags = [
      ['a-latin1', Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a])],
      ['b-binary', Buffer.from([0xff, 0x00, 0xc3, 0x28, 0x0d, 0x0a, 0x0a])],
      ['c-unicode', Buffer.from('café\r\n雪\u2028no final newline')],
    ].map(([name, message]) => {
      const raw = tagBytes(dir, name, message);
      return { name, raw, sha: addTag(dir, name, raw) };
    });
    fault.exec = (real, file, args, opts) => file === 'lsof' ? '' : real(file, args, opts);
    expect(sweep().actions[0]).toMatchObject({ done: true });
    expect(existsSync(dir)).toBe(false);
    const [record] = rows();
    if (on === 'origin/main') expect(record.bundle).toBeNull();
    const saved = readFileSync(record.tagText);
    let offset = 0;
    for (const { name, raw, sha } of tags) {
      const header = Buffer.from(`refs/tags/${name} ${sha}\n`);
      expect(saved.subarray(offset, offset + header.length)).toEqual(header);
      offset += header.length;
      const restored = saved.subarray(offset, offset + raw.length);
      expect(restored).toEqual(raw);
      // Git must assign the recovered bytes the original object ID after the source clone is gone.
      expect(addTag(lane, name, restored)).toBe(sha);
      offset += raw.length;
      expect(saved.subarray(offset, offset + 2)).toEqual(Buffer.from('\n\n'));
      offset += 2;
    }
    expect(offset).toBe(saved.length);
  });

  it.each([['fails', failed], ['times out', timedOut], ['exceeds the buffer', () => {
    throw Object.assign(new Error('spawnSync git ENOBUFS'), { code: 'ENOBUFS' });
  }]])('the sweep keeps the clone when reading a tag %s', (_name, answer) => {
    const dir = join(pool, 'stray');
    clone(dir);
    const sha = addTag(dir, 'note', tagBytes(dir, 'note', Buffer.from([0xe9])));
    fault.exec = (real, file, args, opts) => {
      if (file === 'lsof') return '';
      if (file === 'git' && args[0] === 'cat-file' && (args[1] === '--batch' || args[1] === 'tag')) return answer();
      return real(file, args, opts);
    };
    const [action] = sweep().actions;
    expect(action.error).toBeTruthy();
    expect(action.done).toBeUndefined();
    expect(existsSync(dir)).toBe(true);
    expect(git(dir, 'rev-parse', 'refs/tags/note')).toBe(sha);
    expect(rows()).toEqual([]);
  });
});

describe('a count that cannot be read keeps the lane or clone', () => {
  it('keeps a stray clone when origin/main cannot be resolved', () => {
    const { dir, sha } = strayClone();
    git(dir, 'update-ref', '-d', 'refs/remotes/origin/main');
    expect(() => git(dir, 'rev-parse', '--verify', 'origin/main')).toThrow();
    const [row] = sweep().actions;
    expect(existsSync(dir)).toBe(true);
    expect(git(dir, 'rev-parse', 'side')).toBe(sha);
    expect(git(dir, 'show', `${sha}:a.txt`)).toBe('only here');
    expect(row.error).toBeTruthy();
    expect(row.done).toBeUndefined();
    expect(rows()).toEqual([]);
  });

  it('keeps a stray clone when a remote branch points to a missing object', () => {
    const { dir } = strayClone();
    writeFileSync(join(dir, '.git/refs/remotes/origin/gone'), `${'1'.repeat(40)}\n`);
    const [row] = sweep().actions;
    expect(existsSync(dir)).toBe(true);
    expect(row.error).toBeTruthy();
    expect(row.done).toBeUndefined();
    expect(rows()).toEqual([]);
  });

  it.each([['fails', failed], ['times out', timedOut], ['is empty', () => ''], ['is not a number', () => 'many\n']])(
    'keeps a stray clone when the local branch count %s', (_name, answer) => {
      const { dir } = strayClone();
      onCount(notOnRemotes, answer);
      const [row] = sweep().actions;
      expect(existsSync(dir)).toBe(true);
      expect(row.error).toBeTruthy();
      expect(rows()).toEqual([]);
    });

  it.each([['fails', failed], ['times out', timedOut], ['is empty', () => ''], ['is not a whole number', () => '1.5\n']])(
    'throws for a clean lane when the ahead count %s', (_name, answer) => {
      commitAhead();
      onCount(aheadOfMain, answer);
      expect(save).toThrow();
      expect(rows()).toEqual([]);
      expect(folders()).toEqual([]);
    });

  it.each([
    ['fails', failed], ['times out', timedOut], ['is empty', () => ''],
    ['is only whitespace', () => ' \n'], ['is not a number', () => 'many\n'],
    ['is fractional', () => '1.5\n'], ['is negative', () => '-1\n'],
  ])('keeps a deleted worktree registration and commit when its ahead count %s', (_name, answer) => {
    const wt = join(lane, '.claude', 'worktrees', 'deleted');
    git(lane, 'worktree', 'add', '-q', '--detach', wt, 'origin/main');
    writeFileSync(join(wt, 'a.txt'), 'deleted worktree only\n');
    git(wt, 'commit', '-qam', 'worktree only');
    const sha = git(wt, 'rev-parse', 'HEAD');
    git(lane, 'worktree', 'lock', wt);
    rmSync(wt, { recursive: true });
    const head = git(lane, 'rev-parse', 'HEAD');
    const registration = git(lane, 'worktree', 'list', '--porcelain');
    const injected = vi.fn(answer);
    onCount((args) => args.includes(`refs/remotes/origin/main..${sha}`), injected);
    expect(save).toThrow();
    expect(injected).toHaveBeenCalledTimes(1);
    expect(git(lane, 'rev-parse', 'HEAD')).toBe(head);
    expect(git(lane, 'worktree', 'list', '--porcelain')).toBe(registration);
    expect(git(lane, 'show', `${sha}:a.txt`)).toBe('deleted worktree only');
    expect(rows()).toEqual([]);
    expect(folders()).toEqual([]);
  });

  it('never repeats the count output in the error or the lane journal', () => {
    commitAhead();
    // Made-up values only: quoted with blanks, a lowercase name, over two lines, and one cut short.
    onCount(aheadOfMain, () => 'password="made up secret"\napi_key=madeupline\nsecond made up line\ntoken="madeupcu');
    let message = '';
    try { save(); } catch (e) { message = e.message; }
    expect(message).toMatch(/no whole number/);
    const journal = join(root, '.lane-journal.jsonl');
    const told = `${message}\n${existsSync(journal) ? readFileSync(journal, 'utf8') : ''}`;
    for (const piece of ['made up', 'madeup', 'password', 'api_key', 'token=']) expect(told).not.toContain(piece);
  });

  it('still saves a healthy stray clone, then deletes it', () => {
    const { dir, sha } = strayClone();
    const [row] = sweep().actions;
    expect(row.error).toBeUndefined();
    expect(row.done).toBe(true);
    expect(existsSync(dir)).toBe(false);
    const [saved] = rows();
    expect(git(lane, 'bundle', 'list-heads', saved.bundle)).toContain(sha);
  });
});

describe('the index row is never lost', () => {
  it('appends to an empty index without a leading newline', () => {
    mkdirSync(salvageRoot, { recursive: true });
    writeFileSync(indexPath(), '');
    appendSalvageIndex(salvageRoot, { stamp: 'first' });
    expect(indexText()).toBe('{"stamp":"first"}\n');
  });

  it('keeps both rows when a second process appends during a rewrite', async () => {
    appendSalvageIndex(salvageRoot, { stamp: 'first' });
    const script = join(root, 'append.mjs');
    const ready = join(root, 'ready');
    writeFileSync(script, [
      "import { writeFileSync } from 'node:fs';",
      `import { appendSalvageIndex } from ${JSON.stringify(pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '..', 'lane-salvage.mjs')).href)};`,
      `writeFileSync(${JSON.stringify(ready)}, '');`,
      `appendSalvageIndex(${JSON.stringify(salvageRoot)}, { stamp: 'second' });`,
    ].join('\n'));
    const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
    let exit; let childError = ''; let started = false;
    updateSalvageIndex(salvageRoot, (entries) => {
      const child = spawn(process.execPath, [script], { stdio: ['ignore', 'ignore', 'pipe'] });
      child.stderr.on('data', (chunk) => { childError += chunk; });
      exit = new Promise((done) => child.on('close', done));
      for (let i = 0; i < 1000 && !existsSync(ready); i++) pause(10);
      started = existsSync(ready);
      pause(500); // time for an append that does not wait for the lock to land before the rename
      return entries;
    });
    expect({ code: await exit, childError, started }).toEqual({ code: 0, childError: '', started: true });
    expect(rows().map((r) => r.stamp)).toEqual(['first', 'second']);
  }, 30_000);

  it('writes a readable row after a torn last line', () => {
    appendSalvageIndex(salvageRoot, { stamp: 'first' });
    writeFileSync(indexPath(), `${indexText()}{"stamp":"to`);
    appendSalvageIndex(salvageRoot, { stamp: 'second' });
    const lines = indexText().split('\n');
    expect(JSON.parse(lines.at(-2))).toEqual({ stamp: 'second' });
    expect(lines.at(-3)).toBe('{"stamp":"to');
    expect(lines.at(-1)).toBe('');
  });

  it('throws when the lock is held too long, and leaves the lane untouched', () => {
    commitAhead();
    writeFileSync(join(lane, 'new.txt'), 'untracked\n');
    const head = git(lane, 'rev-parse', 'HEAD');
    const status = git(lane, 'status', '--porcelain');
    appendSalvageIndex(salvageRoot, { stamp: 'first' });
    const before = indexText();
    writeFileSync(`${indexPath()}.lock`, `${process.pid}\n`); // held by a live process
    fault.lockTimeoutMs = 100;
    fault.lockWaits = [];
    expect(save).toThrow(/timed out/);
    expect(fault.lockWaits).toEqual([30_000]);
    expect(git(lane, 'rev-parse', 'HEAD')).toBe(head);
    expect(git(lane, 'status', '--porcelain')).toBe(status);
    expect(readFileSync(join(lane, 'new.txt'), 'utf8')).toBe('untracked\n');
    expect(indexText()).toBe(before);
    expect(folders()).toEqual([]);
  });
});
