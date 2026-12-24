/**
 * @file lane-salvage-failure.test.mjs — a save that cannot fill its patch, or fails half way, and the same content
 * saved twice. Real git in made-up repositories; faults are injected at `execFileSync` and a few `fs` calls.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const fault = vi.hoisted(() => ({ exec: null, fs: {} }));
vi.mock('node:child_process', async (importOriginal) => {
  const real = await importOriginal();
  const execFileSync = (file, args, opts) => (fault.exec ? fault.exec(real.execFileSync, file, args, opts) : real.execFileSync(file, args, opts));
  return { ...real, execFileSync, default: { ...real, execFileSync } };
});
vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal();
  const wrapped = {};
  for (const name of ['fsyncSync', 'appendFileSync', 'copyFileSync', 'rmSync']) {
    wrapped[name] = (...args) => { fault.fs[name]?.(real, ...args); return real[name](...args); };
  }
  return { ...real, ...wrapped, default: { ...real, ...wrapped } };
});

import { execFileSync } from 'node:child_process';
import {
  mkdtempSync, rmSync, writeFileSync, readFileSync, mkdirSync, existsSync, readdirSync, symlinkSync, renameSync,
  lstatSync, appendFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { salvageLane, SALVAGE_REUSE_MAX_AGE_MS } from '../lane-salvage.mjs';

const NOW = new Date('2026-09-27T02:00:00Z');
const STAMP = '20260927-020000';
const later = (s) => new Date(NOW.getTime() + s * 1000);

let root; let origin; let lane; let salvageRoot;
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const save = (now = NOW, extra = {}) => salvageLane({ dir: lane, lane: 5, pool: 'p', branchRef: 'origin/main', salvageRoot, now, ...extra });
const folders = () => (existsSync(join(salvageRoot, 'p')) ? readdirSync(join(salvageRoot, 'p')).sort() : []);
const rows = () => (existsSync(join(salvageRoot, 'index.jsonl'))
  ? readFileSync(join(salvageRoot, 'index.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const events = () => (existsSync(join(root, '.lane-journal.jsonl'))
  ? readFileSync(join(root, '.lane-journal.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.action === 'salvage-failed') : []);
const refs = () => git(lane, 'for-each-ref', '--format=%(refname)', 'refs/salvage').split('\n').filter(Boolean);

/** Fail every git call whose argv holds all of `words`. */
const failGit = (...words) => {
  fault.exec = (real, file, args, opts) => {
    if (file === 'git' && words.every((w) => args.includes(w))) throw Object.assign(new Error(`injected fault: git ${words.join(' ')}`), { status: 128 });
    return real(file, args, opts);
  };
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'lane-salvage-fail-'));
  origin = join(root, 'origin.git');
  lane = join(root, 'lane-5');
  salvageRoot = join(root, 'salvage');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
  execFileSync('git', ['clone', '-q', origin, lane], { stdio: 'ignore' });
  for (const [k, v] of [['user.name', 't'], ['user.email', 't@t'], ['commit.gpgsign', 'false']]) git(lane, 'config', k, v);
  writeFileSync(join(lane, 'a.txt'), 'base\n');
  git(lane, 'add', '.'); git(lane, 'commit', '-qm', 'base'); git(lane, 'push', '-q', 'origin', 'main');
});
afterEach(() => { fault.exec = null; fault.fs = {}; rmSync(root, { recursive: true, force: true }); });

/** One unpushed commit and one dirty file. */
const work = () => {
  writeFileSync(join(lane, 'a.txt'), 'ahead\n'); git(lane, 'commit', '-qam', 'unpushed work');
  writeFileSync(join(lane, 'new.txt'), 'untracked\n'.repeat(5000));
};

describe('a patch larger than the buffer', () => {
  it('is saved whole, applies with git apply and gives the same tree', () => {
    work();
    writeFileSync(join(lane, 'blob.bin'), Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 7919) % 256)));
    writeFileSync(join(lane, 'latin1.txt'), Buffer.from('caf\xe9\n', 'latin1'));
    // The injected limit: a diff read through a pipe overflows at 1000 bytes.
    fault.exec = (real, file, args, opts) => real(file, args, args.includes('--binary') ? { ...opts, maxBuffer: 1000 } : opts);
    const rec = save();
    fault.exec = null;
    const check = join(root, 'check');
    execFileSync('git', ['clone', '-q', origin, check], { stdio: 'ignore' });
    git(check, 'fetch', '-q', rec.bundle, 'refs/salvage/*:refs/salvage/*');
    git(check, 'checkout', '-q', rec.head);
    git(check, 'apply', '--index', rec.patches[0]);
    expect(git(check, 'write-tree')).toBe(git(check, 'rev-parse', `${rec.snapshots[0].wipSha}^{tree}`));
  });
});

describe('a save that fails', () => {
  const neighbour = () => {
    const dir = join(salvageRoot, 'p', '20260101-000000');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'lane-5.bundle'), 'older');
    return () => expect(readFileSync(join(dir, 'lane-5.bundle'), 'utf8')).toBe('older');
  };
  const litter = () => {
    mkdirSync(join(lane, '.claude', 'worktrees'), { recursive: true });
    writeFileSync(join(lane, '.claude', 'worktrees', 'note'), 'litter\n');
  };
  const cases = {
    'the diff': () => failGit('diff', '--binary'),
    'the diff, half written': () => {
      fault.exec = (real, file, args, opts) => {
        if (!args.includes('--binary')) return real(file, args, opts);
        appendFileSync(opts.stdio[1], 'diff --git a/half');
        throw new Error('injected fault: killed');
      };
    },
    'the flush': () => { fault.fs.fsyncSync = () => { throw new Error('injected fault: fsync'); }; },
    'the bundle': () => failGit('bundle', 'create'),
    'the bundle check': () => failGit('bundle', 'verify'),
    'the unpushed list': () => failGit('log', '--oneline'),
    'the ref write': () => failGit('update-ref'),
    'the litter copy': () => { litter(); fault.fs.copyFileSync = () => { throw new Error('injected fault: copy'); }; },
    'the index row': () => {
      fault.fs.appendFileSync = (_real, path) => { if (String(path).endsWith('index.jsonl')) throw new Error('injected fault: index'); };
    },
  };

  it.each(Object.keys(cases))('at %s: throws, leaves no folder and no row, and touches no neighbour', (name) => {
    work();
    const untouched = neighbour();
    cases[name]();
    expect(() => save()).toThrow(/injected fault/);
    expect(folders()).toEqual(['20260101-000000']);
    expect(rows()).toEqual([]);
    untouched();
    expect(git(lane, 'status', '--porcelain')).toMatch(/\?\? new\.txt$/);
  });

  it('throws the FIRST error when the removal fails too', () => {
    work();
    failGit('bundle', 'create');
    fault.fs.rmSync = (_real, path) => { if (String(path) === join(salvageRoot, 'p', STAMP)) throw new Error('second: cannot remove'); };
    expect(() => save()).toThrow(/bundle create/);
    expect(folders()).toEqual([STAMP]);
  });

  it.each(['a link', 'another folder'])('never removes %s that took the place of its own folder', (kind) => {
    work();
    const outDir = join(salvageRoot, 'p', STAMP);
    const other = join(root, 'other');
    mkdirSync(other);
    writeFileSync(join(other, 'keep'), 'keep');
    fault.exec = (real, file, args, opts) => {
      if (!(args.includes('bundle') && args.includes('create'))) return real(file, args, opts);
      renameSync(outDir, join(root, 'moved'));
      if (kind === 'a link') symlinkSync(other, outDir);
      else { mkdirSync(outDir); writeFileSync(join(outDir, 'keep'), 'keep'); }
      throw new Error('injected fault: swapped');
    };
    expect(() => save()).toThrow(/swapped/);
    expect(lstatSync(outDir).isSymbolicLink()).toBe(kind === 'a link');
    expect(readFileSync(join(outDir, 'keep'), 'utf8')).toBe('keep');
  });

  it('is journalled once per content, not once per pass', () => {
    work();
    failGit('diff', '--binary');
    expect(() => save(later(0))).toThrow();
    expect(() => save(later(300))).toThrow();
    expect(() => save(later(600))).toThrow();
    expect(events()).toHaveLength(1);
    expect(events()[0]).toMatchObject({ lane: 5, loud: true, reason: expect.stringContaining('lane not reset') });
    writeFileSync(join(lane, 'new.txt'), 'changed\n');
    expect(() => save(later(900))).toThrow();
    expect(events()).toHaveLength(2);
    failGit('bundle', 'create');
    expect(() => save(later(1200))).toThrow();
    expect(events()).toHaveLength(3);
  });

  it('still throws the first error when the journal cannot be written', () => {
    work();
    failGit('bundle', 'create');
    fault.fs.appendFileSync = () => { throw new Error('disk full'); };
    expect(() => save()).toThrow(/bundle create/);
  });

  it('still throws the first error when telling about it breaks', () => {
    work();
    const first = Object.defineProperty(new Error('injected fault: first'), 'stderr', { get() { throw new Error('telling broke'); } });
    fault.exec = (real, file, args, opts) => {
      if (args.includes('bundle') && args.includes('create')) throw first;
      return real(file, args, opts);
    };
    expect(() => save()).toThrow('injected fault: first');
  });
});

describe('two runs in the same second', () => {
  it('get a folder, a row and refs each; the first stays as it was', () => {
    work();
    const first = save();
    const bundle = readFileSync(first.bundle);
    writeFileSync(join(lane, 'new.txt'), 'changed\n');
    const second = save();
    expect(folders()).toEqual([STAMP, '20260927-020001']);
    expect(second.outDir).not.toBe(first.outDir);
    expect(rows()).toHaveLength(2);
    expect(refs()).toEqual(expect.arrayContaining([...first.refs, ...second.refs]));
    expect(readFileSync(first.bundle).equals(bundle)).toBe(true);
  });

  it('a failing second run removes only its own folder', () => {
    work();
    const first = save();
    writeFileSync(join(lane, 'new.txt'), 'changed\n');
    failGit('bundle', 'create');
    expect(() => save()).toThrow();
    expect(folders()).toEqual([STAMP]);
    expect(existsSync(first.bundle)).toBe(true);
  });
});

describe('content that is already saved', () => {
  const withWorktree = () => {
    work();
    const wt = join(lane, '.claude', 'worktrees', 'fix-1');
    git(lane, 'worktree', 'add', '-q', '--detach', wt, 'origin/main');
    writeFileSync(join(wt, 'wt.txt'), 'wt work\n');
  };

  it('is not saved again: the earlier record is returned', () => {
    withWorktree();
    const first = save(later(0));
    const second = save(later(3600));
    expect(folders()).toEqual([STAMP]);
    expect(rows()).toHaveLength(1);
    expect(second).toMatchObject({ outDir: first.outDir, bundle: first.bundle, patches: first.patches, refs: first.refs });
    expect(second.worktrees.map((w) => w.name)).toEqual(['fix-1']);
    expect(refs().filter((r) => !r.includes(STAMP))).toEqual([]);
  });

  const flipLastPackByte = (path) => {
    const bytes = readFileSync(path);
    bytes[bytes.length - 30] ^= 0xff;
    writeFileSync(path, bytes);
  };
  const changes = {
    'a changed file': () => writeFileSync(join(lane, 'new.txt'), 'changed\n'),
    'a new commit': () => { git(lane, 'commit', '-qm', 'more', '--allow-empty'); },
    'a changed worktree': () => writeFileSync(join(lane, '.claude', 'worktrees', 'fix-1', 'wt.txt'), 'more\n'),
    'a missing patch': (rec) => rmSync(rec.patches[0]),
    'a truncated patch': (rec) => writeFileSync(rec.patches[0], readFileSync(rec.patches[0]).subarray(0, 40)),
    'a missing unpushed list': (rec) => rmSync(rec.patches[0].replace('.uncommitted.patch', '.unpushed.txt')),
    'a missing bundle': (rec) => rmSync(rec.bundle),
    'a damaged bundle': (rec) => flipLastPackByte(rec.bundle),
    'a truncated bundle': (rec) => writeFileSync(rec.bundle, readFileSync(rec.bundle).subarray(0, -40)),
    'new litter': () => writeFileSync(join(lane, '.claude', 'worktrees', 'note'), 'litter\n'),
    'a new nested repository': () => { mkdirSync(join(lane, 'nested')); git(join(lane, 'nested'), 'init', '-q'); writeFileSync(join(lane, 'nested', 'n'), 'n'); },
  };
  it.each(Object.keys(changes))('is saved again after %s', (name) => {
    withWorktree();
    const first = save(later(0));
    changes[name](first);
    const second = save(later(60));
    expect(second.outDir).not.toBe(first.outDir);
    expect(rows()).toHaveLength(2);
  });

  it.each(['litter', 'a nested repository'])('is saved again when only the SAVED side had %s', (kind) => {
    work();
    const path = kind === 'litter' ? join(lane, '.claude', 'worktrees', 'note') : join(lane, 'nested');
    mkdirSync(path, { recursive: true });
    if (kind !== 'litter') git(path, 'init', '-q');
    writeFileSync(join(path, 'n'), 'n');
    const first = save(later(0));
    rmSync(path, { recursive: true });
    expect(save(later(60)).outDir).not.toBe(first.outDir);
  });

  it('is saved again once the earlier save is a week old', () => {
    work();
    const first = save(later(0));
    expect(save(new Date(NOW.getTime() + SALVAGE_REUSE_MAX_AGE_MS)).outDir).not.toBe(first.outDir);
  });

  it('is saved again for another lane or pool, and for a row with no patch hashes', () => {
    work();
    save(later(0));
    save(later(1), { lane: 6 });
    save(later(2), { pool: 'q' });
    expect(rows()).toHaveLength(3);
    writeFileSync(join(salvageRoot, 'index.jsonl'), `${rows().map((r) => JSON.stringify({ ...r, patchSha256: undefined })).join('\n')}\n`);
    save(later(3));
    expect(rows()).toHaveLength(4);
  });

  it('is saved again when a clone about to be deleted has a new local branch commit', () => {
    work();
    const first = save(later(0), { includeLocalBranches: true });
    git(lane, 'checkout', '-q', '--', '.');
    git(lane, 'branch', 'side', 'origin/main');
    const tree = git(lane, 'rev-parse', 'origin/main^{tree}');
    git(lane, 'update-ref', 'refs/heads/side', git(lane, 'commit-tree', tree, '-p', 'origin/main', '-m', 'side only'));
    expect(save(later(60), { includeLocalBranches: true }).outDir).not.toBe(first.outDir);
    expect(save(later(120), { includeLocalBranches: true }).refs.some((r) => r.endsWith('-ref-heads_side'))).toBe(true);
    expect(rows()).toHaveLength(2);
    // The same branch name on another commit is other content.
    git(lane, 'update-ref', 'refs/heads/side', git(lane, 'commit-tree', tree, '-p', 'origin/main', '-m', 'side again'));
    save(later(180), { includeLocalBranches: true });
    expect(rows()).toHaveLength(3);
  });
});
