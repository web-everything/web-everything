/**
 * @file lane-salvage-lost-work.test.mjs — a save never loses work through a failed commit count or a lost index
 * row. Real git in made-up repositories; faults are injected at `execFileSync`.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const fault = vi.hoisted(() => ({ exec: null, openDir: null, lockTimeoutMs: null, lockWaits: [] }));
vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal();
  const opendirSync = (path) => fault.openDir ? fault.openDir(real.opendirSync, path) : real.opendirSync(path);
  return { ...real, opendirSync, default: { ...real, opendirSync } };
});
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
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, existsSync, readdirSync, renameSync, symlinkSync, chmodSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { salvageLane, appendSalvageIndex, notInStore } from '../lane-salvage.mjs';
import { updateSalvageIndex, salvageHintLine } from '../salvage-index.mjs';
import { sweepPoolLeftovers } from '../pool-leftovers.mjs';
import { fetchOriginBranches } from '../origin-proof.mjs';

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
  fault.exec = null; fault.openDir = null; fault.lockTimeoutMs = null; fault.lockWaits = [];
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

describe('what a save of a whole clone takes from, and leaves to, earlier saves', () => {
  const HOUR_MS = 60 * 60 * 1000;
  const whole = (after, more = {}) => salvageLane({
    dir: lane, lane: 5, pool: 'p', branchRef: 'origin/main', salvageRoot, includeLocalBranches: true,
    liveShas: () => git(origin, 'for-each-ref', '--format=%(objectname)', 'refs/heads').split('\n'),
    now: new Date(NOW.getTime() + after), ...more,
  });
  /** One save, after which only the save's own ref in the clone still names the unpushed commit. */
  const savedOnce = () => {
    commitAhead();
    const sha = git(lane, 'rev-parse', 'HEAD');
    const first = save();
    git(lane, 'reset', '-q', '--hard', 'origin/main');
    return { sha, first };
  };
  const listed = (record) => (record.bundle ? git(lane, 'bundle', 'list-heads', record.bundle) : '');

  it('leaves a ref to a save made a short while ago', () => {
    const { sha } = savedOnce();
    expect(listed(whole(HOUR_MS))).not.toContain(sha);
  });

  it('carries a ref again when its older save is close to expiry', () => {
    const { sha } = savedOnce();
    expect(listed(whole(14 * DAY_MS - HOUR_MS))).toContain(sha);
  });

  it('narrows an older save it relies on', () => {
    const { first } = savedOnce();
    chmodSync(first.outDir, 0o755);
    chmodSync(first.bundle, 0o644);
    whole(HOUR_MS);
    expect(statSync(first.outDir).mode & 0o777).toBe(0o700);
    expect(statSync(first.bundle).mode & 0o777).toBe(0o600);
  });

  const tagOnTag = () => {
    git(lane, 'tag', '-a', 'inner', '-m', 'inner text', 'HEAD');
    git(lane, 'tag', '-a', 'outer', '-m', 'outer text', git(lane, 'rev-parse', 'refs/tags/inner'));
    git(lane, 'tag', '-d', 'inner');
  };

  it('keeps every tag in a chain of tags', () => {
    tagOnTag();
    const kept = readFileSync(whole(0).tagText, 'utf8');
    expect(kept).toContain('inner text');
    expect(kept).toContain('outer text');
  });

  it('refuses a save with more tag text than it takes', () => {
    tagOnTag();
    expect(() => whole(0, { tagTextLimit: 10 })).toThrow(/more tag text than a save takes/);
    expect(rows()).toEqual([]);
    expect(folders()).toEqual([]);
  });

  /** The `<ref> <object>` line of each entry in a saved tag file. */
  const tagLines = (record) => readFileSync(record.tagText, 'utf8').split('\n').filter((line) => line.startsWith('refs/'));
  const at = (name) => git(lane, 'rev-parse', `refs/tags/${name}`);

  it('lists each tag ref with its own object when one tag points to another', () => {
    git(lane, 'tag', '-a', 'v1', '-m', 'inner text', 'HEAD');
    git(lane, 'tag', '-a', 'a-outer', '-m', 'outer text', at('v1'));
    expect(tagLines(whole(0))).toEqual([`refs/tags/a-outer ${at('a-outer')}`, `refs/tags/v1 ${at('v1')}`]);
  });

  it('lists both names of two refs on one tag', () => {
    git(lane, 'tag', '-a', 'one', '-m', 'text', 'HEAD');
    git(lane, 'update-ref', 'refs/tags/two', at('one'));
    expect(tagLines(whole(0))).toEqual([`refs/tags/one ${at('one')}`, `refs/tags/two ${at('one')}`]);
  });

  it('labels a tag that no ref names apart from the refs', () => {
    git(lane, 'tag', '-a', 'inner', '-m', 'inner text', 'HEAD');
    const inner = at('inner');
    git(lane, 'tag', '-a', 'outer', '-m', 'outer text', inner);
    git(lane, 'tag', '-d', 'inner');
    expect(tagLines(whole(0))).toEqual([`refs/tags/outer ${at('outer')}`, `refs/tags/outer^{tag} ${inner}`]);
  });
});

describe('when an earlier save is not relied on', () => {
  const HOUR_MS = 60 * 60 * 1000;
  const mode = (path) => statSync(path).mode & 0o777;
  /** One save; after it only the save's own ref in the clone names the unpushed commit. */
  const savedOnce = () => {
    // The lane borrows objects, as a pool lane does: a save with no checksum is restored from what is borrowed.
    writeFileSync(join(lane, '.git', 'objects', 'info', 'alternates'), `${join(origin, 'objects')}\n`);
    commitAhead();
    const first = save();
    git(lane, 'reset', '-q', '--hard', 'origin/main');
    return first;
  };
  const saveRefs = () => git(lane, 'for-each-ref', '--format=%(objectname) %(refname)', 'refs/salvage').split('\n').filter(Boolean)
    .map((line) => { const [sha, ref] = line.split(' '); return { sha, ref, type: 'commit' }; });
  /** The refs a new save would still have to carry, `after` ms from the first one. */
  const stillWanted = (after = HOUR_MS) => notInStore(lane, saveRefs(), {
    salvageRoot, pool: 'p', lane: 5, now: new Date(NOW.getTime() + after),
    liveShas: () => git(origin, 'for-each-ref', '--format=%(objectname)', 'refs/heads').split('\n'),
  });
  const editRows = (edit) => writeFileSync(indexPath(), rows().map((row) => `${JSON.stringify(edit(row))}\n`).join(''));
  const unsummed = ({ bundleSha256: _sum, ...row }) => row;

  it('relies on it within a day of its date', () => {
    savedOnce();
    expect(stillWanted()).toEqual([]);
  });

  it('keeps a save whose prerequisite is only on a stale integration tracking ref', () => {
    savedOnce();
    const stale = git(lane, 'rev-parse', 'origin/main');
    const replacement = git(lane, 'commit-tree', 'origin/main^{tree}', '-m', 'rewritten');
    git(lane, 'push', '-q', '--force', 'origin', `${replacement}:refs/heads/main`);
    git(lane, 'update-ref', 'refs/remotes/origin/main', stale);
    expect(stillWanted()).toEqual(saveRefs());
  });

  it.each([['before its date', -2 * 24 * HOUR_MS], ['more than a day after it', 25 * HOUR_MS]])('does not when the time now is %s', (_name, after) => {
    savedOnce();
    expect(stillWanted(after)).toHaveLength(1);
  });

  it('does not when its date cannot be read and it has a stamp', () => {
    savedOnce();
    editRows((row) => ({ ...row, ts: 'soon' }));
    expect(stillWanted()).toHaveLength(1);
  });

  it('narrows a save that has no checksum before relying on it', () => {
    const first = savedOnce();
    editRows(unsummed);
    chmodSync(first.outDir, 0o755);
    chmodSync(first.bundle, 0o644);
    expect(stillWanted()).toEqual([]);
    expect([mode(first.outDir), mode(first.bundle)]).toEqual([0o700, 0o600]);
  });

  it.each([['with a checksum', (row) => row], ['without one', unsummed]])('does not when a link stands for one of its files (%s)', (_name, edit) => {
    const first = savedOnce();
    const target = join(root, 'elsewhere.patch');
    writeFileSync(target, 'x');
    chmodSync(target, 0o644);
    rmSync(first.patches[0]);
    symlinkSync(target, first.patches[0]);
    editRows(edit);
    expect(stillWanted()).toHaveLength(1);
    expect(mode(target)).toBe(0o644);
  });

  it('does not when its bundle lies outside the store', () => {
    const first = savedOnce();
    const away = join(root, 'away.bundle');
    renameSync(first.bundle, away);
    chmodSync(away, 0o644);
    editRows((row) => ({ ...row, bundle: away }));
    expect(stillWanted()).toHaveLength(1);
    expect(mode(away)).toBe(0o644);
  });

  /** A folder outside the store, open to others. */
  const openFolder = () => { const away = join(root, 'away'); mkdirSync(away); chmodSync(away, 0o755); return away; };
  const sums = [['with a checksum', (row) => row], ['without one', unsummed]];

  it.each(sums)('does not, and changes nothing, when its stamp climbs out of the store (%s)', (_name, edit) => {
    const first = savedOnce();
    const away = openFolder();
    chmodSync(first.bundle, 0o644);
    editRows((row) => edit({ ...row, stamp: '../../away', outDir: away }));
    expect(stillWanted()).toHaveLength(1);
    expect([mode(away), mode(first.bundle)]).toEqual([0o755, 0o644]);
  });

  it.each(sums)('does not, and changes nothing, when a folder on the way to its bundle is a link (%s)', (_name, edit) => {
    const first = savedOnce();
    const away = openFolder();
    const moved = join(away, 'moved.bundle');
    renameSync(first.bundle, moved);
    chmodSync(moved, 0o644);
    symlinkSync(away, join(first.outDir, 'linked'));
    editRows((row) => edit({ ...row, bundle: join(first.outDir, 'linked', 'moved.bundle') }));
    expect(stillWanted()).toHaveLength(1);
    expect([mode(away), mode(moved)]).toEqual([0o755, 0o644]);
  });

  it.each(sums)('does not, and changes nothing, when its own folder is a link (%s)', (_name, edit) => {
    const first = savedOnce();
    const away = join(root, 'away');
    renameSync(first.outDir, away);
    chmodSync(away, 0o755);
    chmodSync(join(away, basename(first.bundle)), 0o644);
    symlinkSync(away, first.outDir);
    editRows(edit);
    expect(stillWanted()).toHaveLength(1);
    expect([mode(away), mode(join(away, basename(first.bundle)))]).toEqual([0o755, 0o644]);
  });
});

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

/** A submodule `sub` of the made-up origin, committed and pushed by the lane. */
const addSubmodule = () => {
  const source = join(root, 'sub-source');
  execFileSync('git', ['init', '-q', '-b', 'main', source]);
  git(source, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'sub base', '--allow-empty');
  git(lane, '-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'add', source, 'sub');
  git(lane, 'commit', '-qm', 'add sub'); git(lane, 'push', '-q', 'origin', 'main');
};
const commitInSubmodule = () => git(join(lane, 'sub'), '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'only here', '--allow-empty');

describe('a repository kept in the clone\'s git folder', () => {
  it.each([
    ['its folder is emptied', () => git(lane, 'submodule', '--quiet', 'deinit', '-f', 'sub')],
    ['the index no longer names it', () => { git(lane, 'rm', '-qf', 'sub'); git(lane, 'commit', '-qm', 'drop sub'); git(lane, 'push', '-q', 'origin', 'main'); }],
  ])('refuses when a submodule\'s commits are only in the clone\'s git folder (%s)', (_what, change) => {
    addSubmodule();
    commitInSubmodule();
    change();
    expect(save).toThrow(/git folder, "modules\/sub"/);
    expect(rows()).toEqual([]);
    expect(folders()).toEqual([]);
  });

  it('saves as before when a submodule was never fetched', () => {
    addSubmodule();
    rmSync(lane, { recursive: true, force: true });
    clone(lane);
    commitAhead();
    expect(save).not.toThrow();
    expect(rows()).toHaveLength(1);
  });
});

describe('what only a worktree\'s own git folder holds', () => {
  /** A worktree under the clone whose record keeps something of its own; its folder is then removed or left. */
  const worktreeWith = (keep, gone) => {
    const wt = join(lane, '.claude', 'worktrees', 'kept');
    git(lane, 'worktree', 'add', '-q', '--detach', wt, 'origin/main');
    keep(wt, join(lane, '.git', 'worktrees', 'kept'));
    if (gone) rmSync(wt, { recursive: true });
    commitAhead();
    return join(lane, '.git', 'worktrees', 'kept');
  };
  const ownRef = (wt) => {
    git(wt, 'commit', '-qm', 'only here', '--allow-empty');
    git(wt, 'update-ref', 'refs/worktree/kept', 'HEAD');
    git(wt, 'reset', '-q', '--hard', 'origin/main');
  };
  const setAside = (wt, data) => writeFileSync(join(data, 'MERGE_AUTOSTASH'), `${git(wt, 'rev-parse', 'HEAD')}\n`);

  it.each([
    ['a ref of its own, the folder gone', ownRef, true],
    ['a ref of its own, the folder there', ownRef, false],
    ['what a merge set aside, the folder gone', setAside, true],
  ])('refuses the save: %s', (_name, keep, gone) => {
    const data = worktreeWith(keep, gone);
    expect(save).toThrow(/a repository the save does not carry/);
    expect(existsSync(data)).toBe(true);
    expect(rows()).toEqual([]);
  });

  it('saves as before when the record of a removed worktree keeps nothing', () => {
    worktreeWith(() => {}, true);
    expect(save).not.toThrow();
  });
});

describe('the sweep before it removes a stray clone', () => {
  const nestedIn = (dir) => {
    const nested = join(dir, 'nested');
    execFileSync('git', ['init', '-q', '-b', 'main', nested]);
    writeFileSync(join(nested, 'n.txt'), 'nested only\n');
    git(nested, 'add', '.');
    git(nested, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'nested');
    git(nested, 'repack', '-adq');
    return nested;
  };

  it.each(['objects', join('objects', 'pack')])('keeps one whose nested store is linked elsewhere in it (%s)', (part) => {
    const { dir } = strayClone();
    const nested = nestedIn(dir);
    const held = join(dir, '.git', 'held');
    renameSync(join(nested, '.git', part), held);
    symlinkSync(held, join(nested, '.git', part));
    const [row] = sweep().actions;
    expect(row.error).toBeTruthy();
    expect(existsSync(held)).toBe(true);
  });

  it('keeps or saves the commit of a removed worktree with an unusual folder name', () => {
    const { dir } = strayClone();
    const path = join(root, `w${String.fromCharCode(10)}t`);
    git(dir, 'worktree', 'add', '-q', '--detach', path, 'origin/main');
    git(path, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'here', '--allow-empty');
    const sha = git(path, 'rev-parse', 'HEAD');
    rmSync(path, { recursive: true });
    const [row] = sweep().actions;
    if (row.done) expect(git(lane, 'bundle', 'list-heads', rows().at(-1).bundle)).toContain(sha);
    else expect(git(dir, 'cat-file', '-t', sha)).toBe('commit');
  });
});

describe('what a repository\'s own files may do to a save', () => {
  const record = () => {
    git(lane, 'worktree', 'add', '-q', '--detach', join(lane, '.claude', 'worktrees', 'wt'), 'origin/main');
    return join(lane, '.git', 'worktrees', 'wt', 'gitdir');
  };

  it('refuses an oversized worktree pointer', () => {
    const pointer = record();
    writeFileSync(pointer, `${readFileSync(pointer, 'utf8').trim()}${'\n'.repeat(100_000)}`);
    expect(save).toThrow(/not a small regular file/);
  });

  it('refuses a worktree pointer that is a pipe', () => {
    const pointer = record();
    rmSync(pointer);
    execFileSync('mkfifo', [pointer]);
    expect(save).toThrow();
  });

  it('warns again when only the staged version changes', () => {
    fault.exec = (real, file, args, opts) => {
      if (file === 'git' && args.includes('bundle') && args.includes('create')) return failed();
      return real(file, args, opts);
    };
    const journal = join(root, '.lane-journal.jsonl');
    const told = () => (existsSync(journal) ? readFileSync(journal, 'utf8').split('\n').filter(Boolean).length : 0);
    const stage = (version) => {
      writeFileSync(join(lane, 'a.txt'), `${version}\n`); git(lane, 'add', 'a.txt');
      writeFileSync(join(lane, 'a.txt'), 'on disk\n');
      expect(save).toThrow();
    };
    stage('first');
    stage('first');
    const before = told();
    stage('second');
    expect(told()).toBe(before + 1);
  });

  it('tells where staged content is in a save', () => {
    expect(salvageHintLine([{ bundle: 'made.bundle', stagedContent: true }])).toMatch(/second parent of the -wip commit/);
    expect(salvageHintLine([{ bundle: 'made.bundle' }])).not.toMatch(/second parent/);
  });
});

it('the sweep preserves a commit held only by a remote-tracking ref', () => {
  const dir = join(pool, 'stray');
  clone(dir);
  writeFileSync(join(dir, 'a.txt'), 'tracking only\n');
  git(dir, 'commit', '-qam', 'tracking only');
  const sha = git(dir, 'rev-parse', 'HEAD');
  git(dir, 'update-ref', 'refs/remotes/origin/gone', sha);
  git(dir, 'reset', '-q', '--hard', 'origin/main');
  fault.exec = (real, file, args, opts) => file === 'lsof' ? '' : real(file, args, opts);
  expect(sweep().actions[0]).toMatchObject({ done: true });
  expect(existsSync(dir)).toBe(false);
  const [record] = rows();
  const restored = join(root, 'restored');
  clone(restored);
  git(restored, 'bundle', 'unbundle', record.bundle);
  expect(git(restored, 'show', `${sha}:a.txt`)).toBe('tracking only');
});

describe('a copied nested repository with a linked store', () => {
  it.each(['absolute inside', 'relative inside', 'relative sibling', 'relative via absolute'])(
    'refuses an object link whose copied topology is unproven (%s)', (shape) => {
      const nested = join(lane, 'nested');
      execFileSync('git', ['init', '-q', '-b', 'main', nested]);
      writeFileSync(join(nested, 'n.txt'), 'nested only\n');
      git(nested, 'add', '.');
      git(nested, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'nested');
      const sha = git(nested, 'rev-parse', 'HEAD');
      const object = join(nested, '.git', 'objects', sha.slice(0, 2), sha.slice(2));
      const held = shape === 'relative sibling' ? join(lane, 'sibling', 'held') : join(nested, '.git', 'held');
      mkdirSync(dirname(held), { recursive: true });
      renameSync(object, held);
      if (shape === 'relative via absolute') {
        symlinkSync(held, join(nested, '.git', 'held-link'));
        symlinkSync('../../held-link', object);
      } else {
        symlinkSync(shape === 'absolute inside' ? held : shape === 'relative inside' ? '../../held' : '../../../../sibling/held', object);
      }
      expect(save).toThrow(/"nested"/);
      expect(rows()).toEqual([]);
    });

  it('copies an ordinary nested repository independently of the source', () => {
    const nested = join(lane, 'nested');
    execFileSync('git', ['init', '-q', '-b', 'main', nested]);
    writeFileSync(join(nested, 'n.txt'), 'nested only\n');
    git(nested, 'add', '.');
    git(nested, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'nested');
    const sha = git(nested, 'rev-parse', 'HEAD');
    const record = save();
    rmSync(lane, { recursive: true });
    expect(git(record.nestedRepos[0].dest, 'show', `${sha}:n.txt`)).toBe('nested only');
  });

  it('refuses a linked nested worktree whose common store has a loose-object link', () => {
    const parent = join(lane, '.git', 'parent');
    execFileSync('git', ['init', '-q', '-b', 'main', parent]);
    writeFileSync(join(parent, 'n.txt'), 'common store only\n');
    git(parent, 'add', '.');
    git(parent, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'nested');
    git(parent, 'worktree', 'add', '-q', '--detach', join(lane, 'nested'));
    const sha = git(parent, 'rev-parse', 'HEAD');
    const object = join(parent, '.git', 'objects', sha.slice(0, 2), sha.slice(2));
    const held = join(lane, '.git', 'uncopied');
    renameSync(object, held);
    symlinkSync(held, object);
    expect(save).toThrow(/nested/);
    expect(rows()).toEqual([]);
  });

  it.each(['objects', join('objects', 'pack'), 'loose object', 'loose folder', 'pack file'])(
    'refuses a copied nested repository whose objects are linked to a place outside the copy (%s)', (part) => {
      const nested = join(lane, 'nested');
      execFileSync('git', ['init', '-q', '-b', 'main', nested]);
      writeFileSync(join(nested, 'n.txt'), 'nested only\n');
      git(nested, 'add', '.');
      git(nested, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'nested');
      let linkedPart = part;
      if (part.startsWith('loose')) {
        const sha = git(nested, 'rev-parse', 'HEAD');
        linkedPart = join('objects', sha.slice(0, 2), ...(part === 'loose object' ? [sha.slice(2)] : []));
      } else {
        git(nested, 'repack', '-adq');
        if (part === 'pack file') linkedPart = join('objects', 'pack', readdirSync(join(nested, '.git', 'objects', 'pack')).find((name) => name.endsWith('.pack')));
      }
      const held = join(lane, '.git', 'held');
      renameSync(join(nested, '.git', linkedPart), held);
      symlinkSync(held, join(nested, '.git', linkedPart));
      expect(save).toThrow(/"nested"/);
      expect(rows()).toEqual([]);
    });
});

describe('the sweep asks origin itself before a clone goes', () => {
  beforeEach(() => {
    // These made-up clones have no borrowers; do not inspect the host's process table.
    fault.exec = (real, file, args, opts) => file === 'lsof' ? '' : real(file, args, opts);
  });

  it('fetchOriginBranches leaves the borrowed repository unchanged', () => {
    const borrowed = join(root, 'borrowed');
    git(root, 'clone', '-q', '--no-hardlinks', origin, borrowed);
    writeFileSync(join(lane, 'a.txt'), 'new objects needed by the proof\n');
    git(lane, 'commit', '-qam', 'forward');
    git(lane, 'push', '-q', 'origin', 'main');
    const tip = git(lane, 'rev-parse', 'HEAD');
    expect(() => git(borrowed, 'cat-file', '-e', tip)).toThrow();
    // Include every file, including refs, logs, config, index and loose/packed objects.
    const snapshot = (dir) => readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
      .map((entry) => {
        const path = join(dir, entry.name);
        const stat = statSync(path);
        return [entry.name, stat.mode, stat.mtimeMs, entry.isDirectory() ? snapshot(path) : readFileSync(path)];
      });
    const before = snapshot(borrowed);
    const folder = join(root, 'proof');
    mkdirSync(folder);
    fetchOriginBranches(folder, { originUrl: origin, objects: join(borrowed, '.git', 'objects'), branches: ['main'] });
    expect(snapshot(borrowed)).toEqual(before);
    expect(git(folder, 'rev-parse', 'refs/heads/main')).toBe(tip);
    expect(git(folder, 'show', `${tip}:a.txt`)).toBe('new objects needed by the proof');
    expect(() => git(borrowed, 'cat-file', '-e', tip)).toThrow();
  });

  it('keeps a stray clone with a leading-dash origin and passes it after the option separator', () => {
    const { dir } = strayClone();
    const address = '--not-a-git-option:unused';
    git(dir, 'config', 'remote.origin.url', address);
    const fetches = [];
    fault.exec = (real, file, args, opts) => {
      if (file === 'lsof') return '';
      if (args.includes('fetch')) {
        fetches.push(args);
        // Refuse this inert address without invoking any transport.
        throw new Error('test transport unavailable');
      }
      return real(file, args, opts);
    };
    const [row] = sweep().actions;
    expect(fetches).toHaveLength(1);
    const args = fetches[0];
    expect(args[args.indexOf(address) - 1]).toBe('--');
    expect(row.error).toMatch(/origin could not be asked/);
    expect(row.done).toBeUndefined();
    expect(existsSync(dir)).toBe(true);
    expect(rows()).toEqual([]);
  });

  it.each([
    ['.', () => '.'],
    ['a relative path back to itself', () => '../stray'],
    ['its absolute path', (dir) => dir],
    ['its Git directory', (dir) => join(dir, '.git')],
    ['a file URL', (dir) => pathToFileURL(dir).href],
    ['a symlink outside the clone', (dir) => {
      const alias = join(root, 'origin-alias');
      symlinkSync(dir, alias);
      return alias;
    }],
    ['a percent-encoded file URL through a symlink', (dir) => {
      const alias = join(root, 'origin alias');
      symlinkSync(dir, alias);
      return pathToFileURL(alias).href;
    }],
    ['a file URL with a literal fragment', (dir) => {
      const alias = `${origin}#self`;
      symlinkSync(dir, alias);
      return `file://${alias}`;
    }],
    ['a file URL with a literal query', (dir) => {
      const alias = `${origin}?self`;
      symlinkSync(dir, alias);
      return `file://${alias}`;
    }],
    ['a file URL with a literal trailing space', (dir) => {
      const alias = `${origin} `;
      symlinkSync(dir, alias);
      return `file://${alias}`;
    }],
    ['a file URL with a symlink before dot-dot', (dir) => {
      const child = join(dir, 'child');
      mkdirSync(child);
      symlinkSync(child, join(root, 'url-parent'));
      symlinkSync(dir, join(dir, 'origin.git'));
      return `file://${root}/url-parent/../origin.git`;
    }],
    ['a repository inside the clone', (dir) => {
      const nested = join(dir, 'nested.git');
      git(root, 'clone', '-q', '--bare', dir, nested);
      return nested;
    }],
    ['a bare shared copy outside the clone', (dir) => {
      const copy = join(root, 'shared.git');
      git(root, 'clone', '-q', '--bare', '--shared', dir, copy);
      return copy;
    }],
    ['an indirect relative alternates chain', (dir) => {
      const first = join(root, 'first.git');
      const second = join(root, 'second.git');
      git(root, 'clone', '-q', '--bare', '--shared', dir, first);
      git(root, 'clone', '-q', '--bare', '--shared', first, second);
      writeFileSync(join(second, 'objects', 'info', 'alternates'), '../../first.git/objects\n');
      return second;
    }],
    ['a linked objects folder outside the clone', (dir) => {
      const copy = join(root, 'linked-objects.git');
      git(root, 'clone', '-q', '--bare', '--no-local', dir, copy);
      renameSync(join(copy, 'objects'), join(root, 'unused-objects'));
      symlinkSync(join(dir, '.git', 'objects'), join(copy, 'objects'));
      return copy;
    }],
    ['a plain folder beside a .git link to the clone', (dir) => {
      const parent = join(root, 'parent');
      git(root, 'init', '-q', parent);
      const plain = join(parent, 'foo');
      mkdirSync(plain);
      symlinkSync(dir, `${plain}.git`);
      return plain;
    }],
    ...['pack folder', 'loose folder', 'loose object', 'pack file'].map((part) => [
      `a linked ${part} outside the clone`, (dir) => {
        const copy = join(root, 'linked-part.git');
        if (part.startsWith('pack')) git(dir, 'repack', '-adq');
        git(root, 'clone', '-q', '--bare', '--no-hardlinks', dir, copy);
        let partPath;
        if (part.startsWith('loose')) {
          const sha = git(dir, 'rev-parse', 'HEAD');
          partPath = join('objects', sha.slice(0, 2), ...(part === 'loose object' ? [sha.slice(2)] : []));
        } else {
          const pack = readdirSync(join(dir, '.git', 'objects', 'pack')).find((name) => name.endsWith('.pack'));
          partPath = join('objects', 'pack', ...(part === 'pack file' ? [pack] : []));
        }
        renameSync(join(copy, partPath), join(root, 'unused-part'));
        symlinkSync(join(dir, '.git', partPath), join(copy, partPath));
        return copy;
      },
    ]),
    ['a linked worktree outside the clone', (dir) => {
      const worktree = join(root, 'linked');
      git(dir, 'worktree', 'add', '-q', '--detach', worktree, 'main');
      return worktree;
    }],
  ])('keeps a stray clone whose origin is itself via %s', (_name, address) => {
    const dir = join(pool, 'stray');
    clone(dir);
    writeFileSync(join(dir, 'a.txt'), 'once on main\n');
    git(dir, 'commit', '-qam', 'once on main');
    git(dir, 'push', '-q', 'origin', 'main');
    const sha = git(dir, 'rev-parse', 'HEAD');
    git(lane, 'commit', '-q', '--allow-empty', '-m', 'instead');
    git(lane, 'push', '-q', '--force', 'origin', 'main');
    git(dir, 'config', 'remote.origin.url', address(dir));

    const [row] = sweep().actions;
    expect(row.done).toBeUndefined();
    expect(row.error).toMatch(/origin could not be asked.*independently of this clone/);
    expect(existsSync(dir)).toBe(true);
    expect(git(dir, 'cat-file', '-t', sha)).toBe('commit');
    expect(rows()).toEqual([]);
  });

  it.each(['shallow', 'partial', 'promisor setting', 'partial-clone setting', 'promisor pack', 'missing blob', 'linked refs', 'linked heads', 'grafted history'])(
    'keeps a stray clone when its local origin is an incomplete %s copy', (kind) => {
      const dir = join(pool, 'stray');
      clone(dir);
      const oldBlob = git(dir, 'rev-parse', 'HEAD:a.txt');
      writeFileSync(join(dir, 'a.txt'), 'new contents\n');
      git(dir, 'commit', '-qam', 'second version');
      const tracked = git(dir, 'rev-parse', 'HEAD');
      git(dir, 'update-ref', 'refs/remotes/origin/main', tracked);
      const copy = join(root, 'incomplete.git');
      if (kind === 'partial') git(dir, 'config', 'uploadpack.allowFilter', 'true');
      const flags = kind === 'shallow' ? ['--depth=1'] : kind === 'partial' ? ['--filter=blob:none'] : [];
      git(root, 'clone', '-q', '--bare', '--no-hardlinks', ...flags,
        ...(flags.length ? [pathToFileURL(dir).href] : [dir]), copy);
      if (kind === 'shallow') expect(existsSync(join(copy, 'shallow'))).toBe(true);
      if (kind === 'partial') expect(git(copy, 'config', 'remote.origin.promisor')).toBe('true');
      if (kind === 'promisor setting') git(copy, 'config', 'remote.origin.promisor', 'true');
      if (kind === 'partial-clone setting') git(copy, 'config', 'extensions.partialClone', 'origin');
      if (kind === 'promisor pack') writeFileSync(join(copy, 'objects', 'pack', 'orphan.promisor'), '');
      if (kind === 'grafted history') writeFileSync(join(copy, 'info', 'grafts'), `${tracked}\n`);
      if (kind === 'missing blob') {
        renameSync(join(copy, 'objects', oldBlob.slice(0, 2), oldBlob.slice(2)), join(root, 'missing-blob'));
      }
      if (kind.startsWith('linked')) {
        const refs = kind === 'linked refs' ? 'refs' : 'refs/heads';
        renameSync(join(copy, refs), join(root, 'unused-refs'));
        symlinkSync(join(dir, '.git', refs), join(copy, refs));
      }
      git(dir, 'config', 'remote.origin.url', copy);

      const [row] = sweep().actions;
      expect(row.done).toBeUndefined();
      expect(row.error).toMatch(/origin could not be asked.*independently of this clone/);
      expect(existsSync(dir)).toBe(true);
      expect(git(dir, 'cat-file', '-p', oldBlob)).toBe('base');
      expect(rows()).toEqual([]);
    });

  it.each([
    ['an empty file', () => ''],
    ['a damaged file', () => 'not an object'],
  ])('keeps a stray clone when its local origin holds an old version only as %s', (_name, contents) => {
    const dir = join(pool, 'stray');
    clone(dir);
    const oldBlob = git(dir, 'rev-parse', 'HEAD:a.txt');
    writeFileSync(join(dir, 'a.txt'), 'new contents\n');
    git(dir, 'commit', '-qam', 'second version');
    git(dir, 'update-ref', 'refs/remotes/origin/main', git(dir, 'rev-parse', 'HEAD'));
    const copy = join(root, 'damaged.git');
    git(root, 'clone', '-q', '--bare', '--no-hardlinks', dir, copy);
    const object = join(copy, 'objects', oldBlob.slice(0, 2), oldBlob.slice(2));
    renameSync(object, join(root, 'good-object'));
    writeFileSync(object, contents());
    git(dir, 'config', 'remote.origin.url', copy);

    const [row] = sweep().actions;
    expect(row.done).toBeUndefined();
    expect(row.error).toMatch(/origin could not be asked/);
    expect(existsSync(dir)).toBe(true);
    expect(git(dir, 'cat-file', '-p', oldBlob)).toBe('base');
    expect(rows()).toEqual([]);
  });

  it.each(['config failure', 'config empty', 'walk failure', 'walk empty', 'walk timeout', 'walk oversized'])(
    'keeps the clone when independent origin completeness has a %s', (mode) => {
      const { dir } = strayClone();
      let checked = false;
      fault.exec = (real, file, args, opts) => {
        if (file === 'lsof') return '';
        if (file === 'git' && args.includes('--git-dir') &&
          (mode.startsWith('config') ? args.includes('--list') : args.includes('--missing=error'))) {
          checked = true;
          if (mode.endsWith('empty')) return '';
          if (mode.endsWith('timeout')) return timedOut();
          if (mode.endsWith('oversized')) throw Object.assign(new Error('output too large'), { code: 'ENOBUFS' });
          return failed();
        }
        return real(file, args, opts);
      };
      const [row] = sweep().actions;
      expect(checked).toBe(true);
      expect(row.done).toBeUndefined();
      expect(row.error).toMatch(/independently of this clone/);
      expect(existsSync(dir)).toBe(true);
      expect(rows()).toEqual([]);
    });

  it.each(['unreadable', 'too many entries', 'too many folders'])(
    'keeps the clone when local origin refs inspection is %s', (mode) => {
      const { dir } = strayClone();
      let closed = false;
      fault.openDir = (real, path) => {
        if (path !== join(origin, 'refs')) return real(path);
        if (mode === 'unreadable') throw new Error('refs unreadable');
        let count = 0;
        return {
          readSync: () => ({ name: String(count++), isSymbolicLink: () => false,
            isDirectory: () => mode === 'too many folders', isFile: () => true }),
          closeSync: () => { closed = true; },
        };
      };
      const [row] = sweep().actions;
      expect(row.done).toBeUndefined();
      expect(row.error).toMatch(/independently of this clone/);
      expect(existsSync(dir)).toBe(true);
      if (mode !== 'unreadable') expect(closed).toBe(true);
    });

  it.each(['empty', 'failed'])('keeps a clone when the local origin Git common directory read is %s', (answer) => {
    const { dir } = strayClone();
    fault.exec = (real, file, args, opts) => {
      if (file === 'lsof') return '';
      if (file === 'git' && args.includes('--git-common-dir')) {
        if (answer === 'failed') throw new Error('unreadable Git common directory');
        return '';
      }
      return real(file, args, opts);
    };
    const [row] = sweep().actions;
    expect(row.error).toMatch(/origin could not be asked.*independently of this clone/);
    expect(row.done).toBeUndefined();
    expect(existsSync(dir)).toBe(true);
    expect(rows()).toEqual([]);
  });

  it('keeps a stray linked worktree whose origin is its outside common repository', () => {
    const dir = join(pool, 'stray');
    mkdirSync(pool);
    git(lane, 'worktree', 'add', '-q', '--detach', dir, 'main');
    git(lane, 'config', 'remote.origin.url', lane);
    const [row] = sweep().actions;
    expect(row.done).toBeUndefined();
    expect(row.error).toMatch(/independently of this clone/);
    expect(existsSync(dir)).toBe(true);
    expect(rows()).toEqual([]);
  });

  it.each(['unreadable', 'too many entries', 'too many folders'])(
    'keeps the clone when its local origin object inspection is %s', (mode) => {
      const { dir } = strayClone();
      let closed = false;
      fault.openDir = (real, path) => {
        if (path !== join(origin, 'objects')) return real(path);
        if (mode === 'unreadable') throw new Error('objects unreadable');
        let count = 0;
        return {
          readSync: () => ({ name: String(count++), isSymbolicLink: () => false,
            isDirectory: () => mode === 'too many folders', isFile: () => true }),
          closeSync: () => { closed = true; },
        };
      };
      const [row] = sweep().actions;
      expect(row.done).toBeUndefined();
      expect(row.error).toMatch(/independently of this clone/);
      expect(existsSync(dir)).toBe(true);
      expect(rows()).toEqual([]);
      if (mode !== 'unreadable') expect(closed).toBe(true);
    });

  it.each(['bare', 'working tree'])('removes a clone proved by a full independent %s copy and fetches the verified Git directory', (kind) => {
    const { dir, sha } = strayClone();
    const copy = join(root, 'full-copy.git');
    git(root, 'clone', '-q', ...(kind === 'bare' ? ['--bare'] : []), '--no-local', dir, copy);
    git(dir, 'config', 'remote.origin.url', copy);
    const fetched = [];
    const walked = [];
    fault.exec = (real, file, args, opts) => {
      if (file === 'lsof') return '';
      if (args.includes('fetch')) fetched.push(args[args.indexOf('--', args.indexOf('fetch')) + 1]);
      if (args.includes('--missing=error')) {
        walked.push(args[args.indexOf('--git-dir') + 1]);
        expect(opts.env).toMatchObject({ GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1', GIT_ALLOW_PROTOCOL: '' });
        expect(opts.env.GIT_ALTERNATE_OBJECT_DIRECTORIES).toBeUndefined();
        expect(opts.env.GIT_OBJECT_DIRECTORY).toBeUndefined();
      }
      return real(file, args, opts);
    };
    expect(sweep().actions[0]).toMatchObject({ done: true });
    expect(fetched).toEqual([kind === 'bare' ? copy : join(copy, '.git')]);
    expect(walked).toEqual(fetched);
    expect(existsSync(dir)).toBe(false);
    expect(git(copy, 'cat-file', '-t', sha)).toBe('commit');
  });

  it('keeps a clone that remembers a main origin has written anew since', () => {
    const dir = join(pool, 'stray');
    clone(dir);
    writeFileSync(join(dir, 'a.txt'), 'once on main\n'); git(dir, 'commit', '-qam', 'once on main'); git(dir, 'push', '-q', 'origin', 'main');
    const sha = git(dir, 'rev-parse', 'HEAD');
    git(dir, 'reset', '-q', '--hard', 'HEAD~1');
    git(lane, 'commit', '-q', '--allow-empty', '-m', 'instead'); git(lane, 'push', '-q', '--force', 'origin', 'main');
    const [row] = sweep().actions;
    expect(row.error).toMatch(/no longer holds/);
    expect(row.done).toBeUndefined();
    expect(git(dir, 'cat-file', '-t', sha)).toBe('commit');
    expect(rows()).toEqual([]);
  });

  it('keeps a clone when origin cannot be asked', () => {
    const { dir } = strayClone();
    renameSync(origin, `${origin}.away`);
    const [row] = sweep().actions;
    expect(row.error).toMatch(/could not be asked/);
    expect(existsSync(dir)).toBe(true);
    expect(rows()).toEqual([]);
  });

  it.each(['a local path', 'a file URL', 'a symlink to origin'])('removes a clone that is only behind %s, and leaves no folder of its own behind', (address) => {
    const { dir, sha } = strayClone();
    if (address === 'a file URL') git(dir, 'config', 'remote.origin.url', pathToFileURL(origin).href);
    if (address === 'a symlink to origin') {
      const alias = join(root, 'origin-alias');
      symlinkSync(origin, alias);
      git(dir, 'config', 'remote.origin.url', alias);
    }
    git(lane, 'commit', '-q', '--allow-empty', '-m', 'forward'); git(lane, 'push', '-q', 'origin', 'main');
    const proofs = () => readdirSync(tmpdir()).filter((name) => name.startsWith('lane-origin-proof-'));
    const before = proofs();
    expect(sweep().actions[0]).toMatchObject({ done: true });
    expect(existsSync(dir)).toBe(false);
    expect(git(lane, 'bundle', 'list-heads', rows()[0].bundle)).toContain(sha);
    expect(proofs().filter((name) => !before.includes(name))).toEqual([]);
  });

  it('writes no second save when an earlier sweep stopped between the save and the removal', () => {
    const { dir } = strayClone();
    salvageLane({ dir, lane: 'stray', pool: 'p', branchRef: 'origin/main', salvageRoot, now: new Date(Date.now() + 8 * DAY_MS - 60_000), reason: 'stopped', includeLocalBranches: true });
    git(dir, 'reset', '-q', '--hard');
    expect(rows()).toHaveLength(1);
    expect(sweep().actions[0]).toMatchObject({ done: true });
    expect(rows().filter((r) => r.bundle)).toHaveLength(1);
  });
});
