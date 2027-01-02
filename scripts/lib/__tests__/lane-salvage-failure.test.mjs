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
  for (const name of ['fsyncSync', 'appendFileSync', 'copyFileSync', 'rmSync', 'rmdirSync']) {
    wrapped[name] = (...args) => { fault.fs[name]?.(real, ...args); return real[name](...args); };
  }
  return { ...real, ...wrapped, default: { ...real, ...wrapped } };
});

import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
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
// Reuse needs current origin evidence, independently of the lane's tracking refs.
const liveShas = () => git(origin, 'for-each-ref', '--format=%(objectname)', 'refs/heads').split('\n').filter(Boolean);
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

describe('worktree artifact names', () => {
  it('saves clean worktrees whose sanitized names collide alongside dirty lane work', () => {
    work();
    for (const name of ['fix+1', 'fix_1']) {
      git(lane, 'worktree', 'add', '-q', '--detach', join(lane, '.claude/worktrees', name), 'origin/main');
    }
    const rec = save();
    expect(rec.patches).toHaveLength(3);
    expect(new Set(rec.patches).size).toBe(3);
    for (const patch of rec.patches.slice(1)) expect(readFileSync(patch, 'utf8')).toBe('');
    expect(save(later(60)).outDir).toBe(rec.outDir);
    expect(rows()).toHaveLength(1);
  });

  it('preserves distinct patches, unpushed lists and bundled refs for punctuation, encoded and nested names', () => {
    const names = [
      'fix+1', 'fix_1', 'fix%2B1', 'group/fix', 'group_fix', 'quote\'!', 'quote__',
      'caf\u00e9', 'caf_', 'tilde~', 'tilde_', 'dots..', `long${'+'.repeat(100)}`,
    ];
    for (const name of names) {
      const wt = join(lane, '.claude/worktrees', name);
      git(lane, 'worktree', 'add', '-q', '--detach', wt, 'origin/main');
      writeFileSync(join(wt, 'a.txt'), `committed ${name}\n`);
      git(wt, 'commit', '-qam', `worktree ${name}`);
      writeFileSync(join(wt, 'a.txt'), `dirty ${name}\n`);
    }
    const rec = save();
    expect(new Set(rec.patches).size).toBe(names.length + 1);
    expect(new Set(rec.refs).size).toBe(names.length * 2);
    const check = join(root, 'check');
    execFileSync('git', ['clone', '-q', origin, check], { stdio: 'ignore' });
    git(check, 'fetch', '-q', rec.bundle, 'refs/salvage/*:refs/salvage/*');
    for (const name of names) {
      const i = rec.snapshots.findIndex((s) => s.worktree === name);
      const s = rec.snapshots[i];
      expect(readFileSync(rec.patches[i].replace('.uncommitted.patch', '.unpushed.txt'), 'utf8')).toContain(`worktree ${name}`);
      expect(git(check, 'show', `${s.wipSha}:a.txt`)).toBe(`dirty ${name}`);
      git(check, 'checkout', '-q', '--detach', s.headSha);
      git(check, 'apply', '--index', rec.patches[i]);
      expect(git(check, 'write-tree')).toBe(git(check, 'rev-parse', `${s.wipSha}^{tree}`));
      git(check, 'apply', '--reverse', '--index', rec.patches[i]);
    }
    expect(save(later(60)).outDir).toBe(rec.outDir);
    expect(rows()).toHaveLength(1);
  });

  it('preserves local branch refs whose sanitized names collide', () => {
    const commits = ['fix+1', 'fix_1'].map((name) => {
      const sha = git(lane, 'commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', name);
      git(lane, 'update-ref', `refs/heads/${name}`, sha);
      return sha;
    });
    const rec = save(NOW, { includeLocalBranches: true });
    expect(new Set(rec.refs).size).toBe(2);
    const check = join(root, 'check');
    execFileSync('git', ['clone', '-q', origin, check], { stdio: 'ignore' });
    git(check, 'fetch', '-q', rec.bundle, 'refs/salvage/*:refs/salvage/*');
    for (const sha of commits) expect(git(check, 'cat-file', '-t', sha)).toBe('commit');
    expect(save(later(60), { includeLocalBranches: true }).outDir).toBe(rec.outDir);
  });
});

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

  it('refuses a save whose bundle is damaged while it is written', () => {
    work();
    const untouched = neighbour();
    fault.exec = (real, file, args, opts) => {
      const out = real(file, args, opts);
      const at = args.indexOf('create');
      if (at > 0 && args[at - 1] === 'bundle') {
        const bytes = readFileSync(args[at + 1]);
        bytes[bytes.length - 30] ^= 0xff; // one byte inside the packed content
        writeFileSync(args[at + 1], bytes);
      }
      return out;
    };
    expect(() => save()).toThrow();
    expect(folders()).toEqual(['20260101-000000']);
    expect(rows()).toEqual([]);
    untouched();
  });

  it('throws the FIRST error when the removal fails too', () => {
    work();
    failGit('bundle', 'create');
    fault.fs.rmdirSync = (_real, path) => { if (String(path) === join(salvageRoot, 'p', STAMP)) throw new Error('second: cannot remove'); };
    expect(() => save()).toThrow(/bundle create/);
    expect(folders()).toEqual([STAMP]);
  });

  // Another writer (`pool-leftovers.mjs` moves an old loose patch into `<stamp>/pool-leftovers`).
  const theirs = Buffer.from([0x6f, 0x6e, 0x6c, 0x79, 0x20, 0x63, 0x6f, 0x70, 0x79, 0x00, 0xff, 0x0a]);
  const intrude = (outDir) => {
    mkdirSync(join(outDir, 'pool-leftovers'));
    writeFileSync(join(outDir, 'pool-leftovers', 'old.patch'), theirs);
    writeFileSync(join(outDir, 'loose.patch'), theirs);
  };
  const onlyTheirsLeft = (outDir) => {
    expect(readdirSync(outDir).sort()).toEqual(['loose.patch', 'pool-leftovers']);
    expect(readFileSync(join(outDir, 'loose.patch')).equals(theirs)).toBe(true);
    expect(readFileSync(join(outDir, 'pool-leftovers', 'old.patch')).equals(theirs)).toBe(true);
    expect(rows()).toEqual([]);
  };

  it("a failed save keeps somebody else's file that is in its folder, and the folder; its own files go", () => {
    work();
    const outDir = join(salvageRoot, 'p', STAMP);
    let there = false;
    fault.exec = (real, file, args, opts) => {
      if (!there && file === 'git' && args[0] === 'bundle' && args[1] === 'create') { there = true; intrude(outDir); }
      if (args.includes('--binary')) throw Object.assign(new Error('injected fault: diff'), { status: 128 });
      return real(file, args, opts);
    };
    expect(() => save()).toThrow(/injected fault/);
    onlyTheirsLeft(outDir);
  });

  it("a failed save keeps somebody else's file put there at the last step of the failing save", () => {
    work();
    const outDir = join(salvageRoot, 'p', STAMP);
    fault.fs.appendFileSync = (_real, path) => {
      if (String(path).endsWith('index.jsonl')) { intrude(outDir); throw new Error('injected fault: index'); }
    };
    expect(() => save()).toThrow(/injected fault/);
    onlyTheirsLeft(outDir);
  });

  it.each(['a link', 'another folder'])('never removes %s that took the place of its own folder', (kind) => {
    work();
    const outDir = join(salvageRoot, 'p', STAMP);
    const other = join(root, 'other');
    mkdirSync(other);
    // Named like this lane's own files, so that only the folder check protects it.
    writeFileSync(join(other, 'lane-5.bundle'), 'keep');
    fault.exec = (real, file, args, opts) => {
      if (!(args.includes('bundle') && args.includes('create'))) return real(file, args, opts);
      renameSync(outDir, join(root, 'moved'));
      if (kind === 'a link') symlinkSync(other, outDir);
      else { mkdirSync(outDir); writeFileSync(join(outDir, 'lane-5.bundle'), 'keep'); }
      throw new Error('injected fault: swapped');
    };
    expect(() => save()).toThrow(/swapped/);
    expect(lstatSync(outDir).isSymbolicLink()).toBe(kind === 'a link');
    expect(readFileSync(join(outDir, 'lane-5.bundle'), 'utf8')).toBe('keep');
  });

  it('removes no refs: those of an earlier save and of the failing one stay', () => {
    work();
    const first = save();
    writeFileSync(join(lane, 'new.txt'), 'changed\n');
    failGit('bundle', 'create');
    expect(() => save(later(60))).toThrow(/bundle create/);
    expect(refs()).toEqual(expect.arrayContaining(first.refs));
    expect(refs().filter((r) => r.includes('20260927-020100'))).toHaveLength(2);
  });

  it('counts litter and the contents of a nested repository in "once per content"', () => {
    work();
    const note = join(lane, '.claude', 'worktrees', 'kept', 'note');
    const inner = join(lane, 'nested', 'inner.txt');
    execFileSync('git', ['init', '-q', join(lane, 'nested')]);
    writeFileSync(inner, 'one\n');
    mkdirSync(join(lane, '.claude', 'worktrees', 'kept'), { recursive: true });
    writeFileSync(note, 'one\n');
    failGit('bundle', 'create');
    let at = 0;
    const told = () => { expect(() => save(later(at += 300))).toThrow(); return events().length; };
    expect(told()).toBe(1);
    expect(told()).toBe(1);
    writeFileSync(join(lane, '.claude', 'worktrees', 'another'), 'new item\n');
    expect(told()).toBe(2);
    writeFileSync(note, 'one and more\n');
    expect(told()).toBe(3);
    writeFileSync(inner, 'one and more\n');
    expect(told()).toBe(4);
    expect(told()).toBe(4);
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

  it.each([
    ['a whole line', ''],
    ['a line cut short inside the address', 'x'.repeat(250)],
  ])('writes no login from an address into the journal: %s', (_name, lead) => {
    work();
    const [user, word] = [`u${randomUUID().replaceAll('-', '')}`, `w${randomUUID().replaceAll('-', '')}`];
    fault.exec = (real, file, args, opts) => {
      if (args.includes('bundle') && args.includes('create')) throw new Error(`${lead} https://${user}:${word}@example.invalid/made/up\nsecond line`);
      return real(file, args, opts);
    };
    expect(() => save()).toThrow();
    const told = JSON.stringify(events());
    expect(events()).toHaveLength(1);
    expect(told).not.toContain(user.slice(0, 12));
    expect(told).not.toContain(word.slice(0, 12));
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

  const HOUR = 3600;
  const rewrite = (change) => writeFileSync(join(salvageRoot, 'index.jsonl'), `${change(rows()).map((r) => JSON.stringify(r)).join('\n')}\n`);
  /** Another clone moves origin's main; the lane only fetches. */
  const moveMain = (...reset) => {
    const other = join(root, `other-${readdirSync(root).length}`);
    execFileSync('git', ['clone', '-q', origin, other], { stdio: 'ignore' });
    for (const [k, v] of [['user.name', 't'], ['user.email', 't@t'], ['commit.gpgsign', 'false']]) git(other, 'config', k, v);
    if (reset.length) git(other, 'reset', '-q', '--hard', ...reset);
    else { writeFileSync(join(other, 'elsewhere.txt'), `${root}\n`); git(other, 'add', '.'); git(other, 'commit', '-qm', 'main moved'); }
    git(other, 'push', '-q', '--force', 'origin', 'HEAD:main');
    git(lane, 'fetch', '-q', 'origin');
  };
  const owner = { meta: { lastHolder: { purpose: 'build-4229', holder: 'h1', session: 's1', item: '4229', pr: 77 }, cards: ['4230'], prs: [78] } };

  it('everything equal, with a holder, card and pull request: two passes give one folder, main moved ahead or not', () => {
    work();
    const first = save(later(0), owner);
    expect(save(later(HOUR), owner).outDir).toBe(first.outDir);
    moveMain();
    const unbundled = [];
    fault.exec = (real, file, args, opts) => { if (args.includes('unbundle')) unbundled.push(args); return real(file, args, opts); };
    expect(save(later(2 * HOUR), owner).outDir).toBe(first.outDir);
    expect(unbundled).toHaveLength(1);
    expect(folders()).toEqual([STAMP]);
    expect(rows()).toHaveLength(1);
  });

  it.each([
    ['its content was changed', (p) => writeFileSync(p, readFileSync(p, 'utf8').replace('unpushed', 'UNPUSHED'))],
    ['it was truncated', (p) => writeFileSync(p, '')],
  ])('point 1: an unpushed list is saved again when %s', (_name, change) => {
    work();
    const first = save(later(0));
    change(first.patches[0].replace('.uncommitted.patch', '.unpushed.txt'));
    expect(save(later(60)).outDir).not.toBe(first.outDir);
  });

  it('point 1: a row with no unpushed-list hash, and a list main has since changed, are saved again', () => {
    work();
    save(later(0));
    rewrite((all) => all.map((r) => ({ ...r, unpushedSha256: undefined })));
    save(later(60));
    expect(rows()).toHaveLength(2);
    // main takes the lane's commit: git would now list nothing.
    git(lane, 'push', '-q', 'origin', 'HEAD:main');
    save(later(120));
    expect(rows()).toHaveLength(3);
  });

  it.each([
    ['landed', (r) => [{ ...r, landed: true }]],
    ['landedAt alone', (r) => [{ ...r, landedAt: '2026-09-27T02:00:30Z' }]],
    ['no landed field', (r) => [{ ...r, landed: undefined }]],
    ['a later row of the same folder says landed', (r) => [r, { pool: r.pool, lane: r.lane, stamp: r.stamp, landed: true }]],
    ['an earlier row of the same folder says landed', (r) => [{ ...r, landed: true }, r]],
  ])('point 2: a save is not reused when %s', (_name, mark) => {
    work();
    const first = save(later(0));
    rewrite(([r]) => mark(r));
    expect(save(later(60)).outDir).not.toBe(first.outDir);
  });

  it('point 3: the row records the branch name; another name or no recorded name saves again', () => {
    work();
    const first = save(later(0));
    expect(first.branchRef).toBe('origin/main');
    git(lane, 'update-ref', 'refs/remotes/origin/other', 'refs/remotes/origin/main');
    expect(save(later(60), { branchRef: 'origin/other' }).outDir).not.toBe(first.outDir);
    rewrite((all) => all.map((r) => ({ ...r, branchRef: undefined })));
    save(later(120));
    expect(rows()).toHaveLength(3);
  });

  it('point 3: a branch that no longer resolves is never a reuse', () => {
    work();
    save(later(0));
    git(lane, 'update-ref', '-d', 'refs/remotes/origin/main');
    expect(() => save(later(60))).toThrow();
    expect(rows()).toHaveLength(1);
  });

  it('point 3: a lane with nothing ahead is not reused either when the branch no longer resolves', () => {
    writeFileSync(join(lane, 'new.txt'), 'untracked\n');
    save(later(0));
    git(lane, 'update-ref', '-d', 'refs/remotes/origin/main');
    expect(() => save(later(60))).toThrow();
    expect(rows()).toHaveLength(1);
  });

  it('point 3: a rewritten main, the old commit still in the lane, saves again', () => {
    work();
    const first = save(later(0));
    git(lane, 'update-ref', 'refs/remotes/origin/main', git(lane, 'commit-tree', 'origin/main^{tree}', '-m', 'rewritten'));
    expect(save(later(60)).outDir).not.toBe(first.outDir);
  });

  it('point 3: main rewound past the prerequisite of a local branch saves again, though nothing else differs', () => {
    work();
    const base = git(lane, 'rev-parse', 'origin/main');
    moveMain();
    const ahead = git(lane, 'rev-parse', 'origin/main');
    git(lane, 'update-ref', 'refs/heads/side', git(lane, 'commit-tree', 'origin/main^{tree}', '-p', ahead, '-m', 'side'));
    const first = save(later(0), { includeLocalBranches: true });
    moveMain(base);
    expect(git(lane, 'rev-parse', 'origin/main')).toBe(base);
    expect(save(later(60), { includeLocalBranches: true }).outDir).not.toBe(first.outDir);
  });

  it('point 4: reused just under a day later, saved again at a day', () => {
    work();
    expect(SALVAGE_REUSE_MAX_AGE_MS).toBe(24 * HOUR * 1000);
    const first = save(later(0));
    expect(save(later(24 * HOUR - 1)).outDir).toBe(first.outDir);
    expect(save(later(24 * HOUR)).outDir).not.toBe(first.outDir);
  });

  const holder = (changes) => ({ meta: { ...owner.meta, lastHolder: { ...owner.meta.lastHolder, ...changes } } });
  it.each([
    ['purpose', holder({ purpose: 'build-9999' })],
    ['holder', holder({ holder: 'h2' })],
    ['missing holder', holder({ holder: undefined })],
    ['session', holder({ session: 's2' })],
    ['holder item', holder({ item: '9999' })],
    ['holder pull request', holder({ pr: 99 })],
    ['card', { meta: { ...owner.meta, cards: ['9999'] } }],
    ['pull request', { meta: { ...owner.meta, prs: [99] } }],
    ['no owner at all', {}],
  ])('point 5: another %s saves again', (_name, other) => {
    work();
    const first = save(later(0), owner);
    expect(save(later(60), other).outDir).not.toBe(first.outDir);
  });

  it.each(['lane-pool-salvage', 'lane-pool-reclaim'])('point 5: our own hold (%s), released into the history, is not a new owner; another branch still is', (purpose) => {
    work();
    const hold = (n) => ({ meta: { lastHolder: { purpose, holder: `${purpose}-${n}`, session: `${purpose}-${n}` } } });
    const first = save(later(0), owner);
    expect(save(later(HOUR), hold(1)).outDir).toBe(first.outDir);
    expect(save(later(2 * HOUR), hold(2)).outDir).toBe(first.outDir);
    expect(folders()).toEqual([STAMP]);
    expect(rows()).toHaveLength(1);
    expect(rows()[0].cards).toContain('4230');
    git(lane, 'checkout', '-q', '-b', 'topic');
    expect(save(later(3 * HOUR), hold(3)).outDir).not.toBe(first.outDir);
  });

  const ourHold = (extra = {}) => ({ meta: { lastHolder: { purpose: 'lane-pool-salvage', session: 'lane-pool-salvage-1' }, ...extra } });

  it.each([['card', { cards: ['4231'] }], ['pull request', { prs: [79] }]])('under our own hold a new %s saves again, once, so that it gets its link', (_name, extra) => {
    work();
    const first = save(later(0), owner);
    const second = save(later(HOUR), ourHold(extra));
    expect(second.outDir).not.toBe(first.outDir);
    expect(save(later(2 * HOUR), ourHold(extra)).outDir).toBe(second.outDir);
  });

  it('under our own hold a worktree switched to a branch naming a card, same commit, saves again', () => {
    work();
    const wt = join(lane, '.claude/worktrees/w');
    git(lane, 'worktree', 'add', '-q', '--detach', wt, 'origin/main');
    writeFileSync(join(wt, 'f'), 'f');
    const first = save(later(0), owner);
    git(wt, 'checkout', '-q', '-b', '4231-fix');
    const second = save(later(HOUR), ourHold());
    expect(second.outDir).not.toBe(first.outDir);
    expect(second.cards).toContain('4231');
  });

  it('under our own hold cards and pull requests the row already names are reused', () => {
    work();
    const first = save(later(0), owner);
    expect(save(later(HOUR), ourHold()).outDir).toBe(first.outDir);
    expect(save(later(2 * HOUR), ourHold({ cards: [4230], prs: ['78'] })).outDir).toBe(first.outDir);
  });

  it('point 5: a holder where there was none saves again', () => {
    work();
    const first = save(later(0));
    expect(save(later(60), { meta: { lastHolder: { holder: 'h1' } } }).outDir).not.toBe(first.outDir);
  });

  it('point 5: another checked-out branch saves again', () => {
    work();
    const first = save(later(0), owner);
    git(lane, 'checkout', '-q', '-b', 'topic');
    expect(save(later(60), owner).outDir).not.toBe(first.outDir);
  });

  const big = (tag) => `${Array.from({ length: 4000 }, (_, i) => `line ${i} ${i % 97 ? 'same' : tag}`).join('\n')}\n`;
  /** Two unpushed commits and one dirty file. */
  const twoCommits = () => {
    writeFileSync(join(lane, 'a.txt'), big('first')); git(lane, 'commit', '-qam', 'first');
    writeFileSync(join(lane, 'a.txt'), big('second')); git(lane, 'commit', '-qam', 'second');
    writeFileSync(join(lane, 'new.txt'), 'dirty\n');
  };
  /** Same header and refs, a valid pack, but without `missing`. */
  const thin = (bundle, missing) => {
    const bytes = readFileSync(bundle);
    const end = bytes.indexOf('\n\n') + 2;
    const heads = git(lane, 'bundle', 'list-heads', bundle).split('\n').map((l) => l.split(' ')[0]);
    const ids = git(lane, 'rev-list', '--objects', ...heads, '--not', 'origin/main').split('\n').map((l) => l.split(' ')[0]);
    expect(ids).toContain(missing);
    const pack = execFileSync('git', ['pack-objects', '--stdout', '-q'], { cwd: lane, input: `${ids.filter((i) => i !== missing).join('\n')}\n`, stdio: ['pipe', 'pipe', 'ignore'] });
    writeFileSync(bundle, Buffer.concat([bytes.subarray(0, end), pack]));
  };
  /** Restore where only main exists; every object reachable from the saved refs must be there. */
  const restore = (bundle) => {
    const clean = join(mkdtempSync(join(root, 'clean-')), 'c');
    execFileSync('git', ['clone', '-q', origin, clean], { stdio: 'ignore' });
    git(clean, 'fetch', '-q', bundle, 'refs/salvage/*:refs/salvage/*');
    git(clean, 'fsck', '--full', '--strict');
    return clean;
  };

  it.each([['a blob of an unpushed commit', 'HEAD~1:a.txt'], ['the tree of an unpushed commit', 'HEAD~1^{tree}'], ['the commit in between', 'HEAD~1']])('a readable bundle without %s is not reused', (_name, spec) => {
    twoCommits();
    const first = save(later(0));
    thin(first.bundle, git(lane, 'rev-parse', spec));
    git(lane, 'bundle', 'verify', first.bundle); // git itself calls it fine here
    expect(() => restore(first.bundle)).toThrow();
    const second = save(later(60));
    expect(second.outDir).not.toBe(first.outDir);
    restore(second.bundle);
  });

  it('our own bundle restores where only main exists: dirty file, local branch, worktree, main moved on', () => {
    twoCommits();
    git(lane, 'update-ref', 'refs/heads/side', git(lane, 'commit-tree', 'HEAD^{tree}', '-p', 'HEAD~1', '-m', 'side'));
    const wt = join(lane, '.claude/worktrees/w');
    git(lane, 'worktree', 'add', '-q', '--detach', wt, 'origin/main');
    writeFileSync(join(wt, 'a.txt'), big('wt'));
    moveMain();
    const rec = save(later(0), { includeLocalBranches: true, liveShas });
    expect(save(later(60), { includeLocalBranches: true, liveShas }).outDir).toBe(rec.outDir);
    const clean = restore(rec.bundle);
    expect(git(clean, 'show', `${rec.snapshots[0].wipSha}:new.txt`)).toBe('dirty');
    expect(git(clean, 'for-each-ref', 'refs/salvage').split('\n')).toHaveLength(4);
  });

  it('writes a restorable save again without live origin evidence for the earlier bundle', () => {
    work();
    const first = save(later(0), { includeLocalBranches: true, liveShas });
    // Only the earlier save's refs now name the committed and dirty work.
    git(lane, 'reset', '-q', '--hard', 'origin/main');
    rmSync(join(lane, 'new.txt'));
    const second = save(later(60), { includeLocalBranches: true });
    expect(second.outDir).not.toBe(first.outDir);
    expect(rows()).toHaveLength(2);
    const clean = restore(second.bundle);
    expect(git(clean, 'show', `${first.snapshots[0].headSha}:a.txt`)).toBe('ahead');
    expect(git(clean, 'show', `${first.snapshots[0].wipSha}:new.txt`)).toBe('untracked\n'.repeat(5000).trim());
  });

  it('a row without the bundle hash is not reused', () => {
    work();
    const first = save(later(0));
    expect(first.bundleSha256).toMatch(/^[0-9a-f]{64}$/);
    rewrite((all) => all.map((r) => ({ ...r, bundleSha256: undefined })));
    expect(save(later(60)).outDir).not.toBe(first.outDir);
  });

  it('is saved again once the earlier save is a day old', () => {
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
    const first = save(later(0), { includeLocalBranches: true, liveShas });
    git(lane, 'checkout', '-q', '--', '.');
    git(lane, 'branch', 'side', 'origin/main');
    const tree = git(lane, 'rev-parse', 'origin/main^{tree}');
    git(lane, 'update-ref', 'refs/heads/side', git(lane, 'commit-tree', tree, '-p', 'origin/main', '-m', 'side only'));
    expect(save(later(60), { includeLocalBranches: true, liveShas }).outDir).not.toBe(first.outDir);
    expect(save(later(120), { includeLocalBranches: true, liveShas }).refs.some((r) => r.endsWith('-ref-heads%2Fside'))).toBe(true);
    expect(rows()).toHaveLength(2);
    // The same branch name on another commit is other content.
    git(lane, 'update-ref', 'refs/heads/side', git(lane, 'commit-tree', tree, '-p', 'origin/main', '-m', 'side again'));
    save(later(180), { includeLocalBranches: true, liveShas });
    expect(rows()).toHaveLength(3);
  });
});
