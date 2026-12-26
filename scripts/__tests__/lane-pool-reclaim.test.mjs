/**
 * @file scripts/__tests__/lane-pool-reclaim.test.mjs
 * @description Proof of #3383 gap 2 (auto-reclaim) — the `reclaim` command in `scripts/lane-pool.mjs`, the
 *   MUTATION half of `lane-whois.mjs`'s read-only `finished-reclaimable` verdict. `reclaim --lane=N` resets ONE
 *   unleased lane to `origin/<branch>`, but only after its OWN re-check (never a caller's, possibly stale,
 *   verdict) proves every uncommitted/ahead change is still provably preserved right now. Real throwaway
 *   origin + reference checkout, private `LANE_POOL_ROOT` — same fixture shape as `lane-whois.test.mjs` and
 *   `lane-pool-trim.test.mjs`.
 */
import { describe, it, expect, beforeEach, afterEach, beforeAll, afterAll } from 'vitest';
import { sharedRepos } from './fixtures/shared-git-fixture.mjs';
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, appendFileSync, existsSync, readFileSync, mkdirSync, chmodSync, utimesSync, renameSync, symlinkSync, readdirSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { sweepPoolLeftovers } from '../lib/pool-leftovers.mjs';
import { laneStateSnapshot } from '../lib/lane-history.mjs';

const POOL_SCRIPT = resolve(process.cwd(), 'scripts/lane-pool.mjs');

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

let base, originDir, referenceDir, poolRoot, binDir, env;

function runPool(args) {
  const r = spawnSync('node', [POOL_SCRIPT, ...args], { encoding: 'utf8', cwd: referenceDir, env, timeout: 30_000, killSignal: 'SIGKILL' });
  return { code: r.status ?? 1, out: String(r.stdout || ''), err: String(r.stderr || '') };
}

/** Like {@link runPool}, but with `envOverride` merged over this file's shared `env` — used by the quiet-period
 *  tests below, which need `WE_LANE_SALVAGE_QUIET_MIN` UNSET (the real 30-minute default), never the `'0'`
 *  every other test in this file relies on to skip the wait. */
function runPoolWithEnv(args, envOverride) {
  const r = spawnSync('node', [POOL_SCRIPT, ...args], { encoding: 'utf8', cwd: referenceDir, env: envOverride, timeout: 30_000, killSignal: 'SIGKILL' });
  return { code: r.status ?? 1, out: String(r.stdout || ''), err: String(r.stderr || '') };
}

const poolArgs = () => [`--origin=${originDir}`, `--reference=${referenceDir}`, '--name=reclaimpool', '--branch=main', '--no-install'];
const lanePath = (n) => join(poolRoot, 'reclaimpool', `lane-${n}`);
const leaseMarker = (n) => join(lanePath(n), '.git', '.lane-lease');

// One origin + reference per FILE (built once, restored after every test) instead of one per test — see
// fixtures/shared-git-fixture.mjs. Everything else a test creates still lives in its own fresh `base`.
let fixtureRoot, sharedFixture;
beforeAll(() => {
  fixtureRoot = mkdtempSync(join(tmpdir(), 'lane-pool-reclaim-fixture-'));
  originDir = join(fixtureRoot, 'origin.git');
  referenceDir = join(fixtureRoot, 'reference');

  git(['init', '--quiet', '--bare', '--initial-branch=main', originDir]);
  git(['clone', '--quiet', originDir, referenceDir]);
  writeFileSync(join(referenceDir, 'file.txt'), 'v1\n');
  git(['add', 'file.txt'], referenceDir);
  git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '--quiet', '-m', 'v1'], referenceDir);
  git(['push', '--quiet', 'origin', 'main'], referenceDir);
  sharedFixture = sharedRepos(fixtureRoot, [originDir, referenceDir]);
});

afterAll(() => sharedFixture?.dispose());

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'lane-pool-reclaim-'));
  poolRoot = join(base, 'pool');
  binDir = join(base, 'bin');
  mkdirSync(binDir);
  // #xl5xhmj — `reclaim` now ALSO runs the liveness gate (`claude agents --json` + `lsof`) on its direct-reset
  // path, not just the salvage one. Fake both on PATH so every test here stays hermetic and fast (never a real
  // scan of THIS machine's own live sessions/processes) — same shape `lane-whois.test.mjs` already uses for
  // `claude`. No live agent, no live pid, by default; individual tests below overwrite `claude` to fake one.
  writeFileSync(join(binDir, 'claude'), '#!/bin/sh\necho "[]"\n');
  chmodSync(join(binDir, 'claude'), 0o755);
  writeFileSync(join(binDir, 'lsof'), '#!/bin/sh\nexit 0\n');
  chmodSync(join(binDir, 'lsof'), 0o755);
  env = {
    ...process.env, LANE_POOL_ROOT: poolRoot, HOME: base, PATH: `${binDir}:${process.env.PATH}`,
    // The quiet-period half of the SAME gate defaults to 30 minutes (`lib/lane-salvage.mjs`'s own
    // `DEFAULT_SALVAGE_QUIET_MIN`) — irrelevant to most tests below (none is about recency), so it is zeroed
    // here so a lane written moments ago by this very test reads as quiet immediately. This zeroed env is
    // inherited by every test in this file, INCLUDING the "quiet period elapsed" test just below (`the SAME
    // lane, once its owner is gone...`) — that test is about liveness, not recency, and is not itself
    // end-to-end coverage of the real 30-minute default. That dedicated coverage lives in the `lane-pool
    // reclaim — quiet period at the REAL 30-minute default` describe block further down, which deliberately
    // uses `runPoolWithEnv` with this var UNSET.
    WE_LANE_SALVAGE_QUIET_MIN: '0',
  };

  expect(runPool(['provision', '--count=3', ...poolArgs()]).code).toBe(0);
});

afterEach(() => {
  rmSync(base, { recursive: true, force: true });
  sharedFixture.restore();
});

describe('lane-pool reclaim — BEFORE (the gap)', () => {
  it('a plain `release` frees the LEASE but never resets ahead/dirty content back to origin', () => {
    expect(runPool(['acquire', '--lane=1', '--session=s', ...poolArgs()]).code).toBe(0);
    writeFileSync(join(lanePath(1), 'orphan.txt'), 'never pushed\n');
    expect(runPool(['release', '--lane=1', '--session=s', ...poolArgs()]).code).toBe(0);
    // (documented, not the fix under test — `lane-pool.mjs` had no `reclaim` verb at all before this item; a
    // finished-but-dirty lane just sat there unusable until a human ran `git reset --hard` by hand.)
    expect(existsSync(join(lanePath(1), 'orphan.txt'))).toBe(true);
  });
});

describe('reclaim --salvage and the lane’s own settings', () => {
  const salvage = () => {
    const r = runPoolWithEnv(['reclaim', '--lane=2', '--salvage', '--json', ...poolArgs()], { ...env, WE_LANE_SALVAGE_DIR: join(base, 'salvage') });
    expect(r.code).toBe(0);
    return JSON.parse(r.out);
  };

  it.each([['filter.lfs.clean', 'cat'], ['hook.made.command', 'true']])('cleans %s, then saves and resets the lane', (key, value) => {
    const dir = lanePath(2);
    git(['config', key, value], dir);
    writeFileSync(join(dir, 'orphan.txt'), 'never pushed\n');
    expect(salvage()).toMatchObject({ reclaimed: true, salvaged: true });
    expect(existsSync(join(dir, 'orphan.txt'))).toBe(false);
    expect(spawnSync('git', ['config', '--local', '--get', key], { cwd: dir }).status).toBe(1);
  });

  /** Lane 2 names a program of its own for `file.txt`; `n.crlf` is committed with line-end conversion. */
  const withOwnProgram = (kind) => {
    const dir = lanePath(2);
    const marker = join(base, 'ran');
    const program = join(base, 'program.sh');
    writeFileSync(program, `#!/bin/sh\ntouch '${marker}'\ncat\n`); chmodSync(program, 0o755);
    writeFileSync(join(dir, '.gitattributes'), '*.crlf text eol=crlf\n');
    writeFileSync(join(dir, 'n.crlf'), 'one\r\n');
    git(['add', '.'], dir);
    git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '--quiet', '-m', 'more'], dir);
    git(['push', '--quiet', 'origin', 'HEAD:main'], dir); git(['fetch', '--quiet', 'origin'], dir);
    if (kind === 'post-index-change') {
      git(['config', 'hook.made.command', program], dir);
      git(['config', 'hook.made.event', kind], dir);
    } else {
      git(['config', `filter.made.${kind}`, program], dir);
      writeFileSync(join(dir, '.git', 'info', 'attributes'), 'file.txt filter=made\n');
    }
    return { dir, ran: () => existsSync(marker) };
  };

  it.each(['clean', 'process'])('the look at flagged files runs no %s program the lane names, and still converts line ends', (kind) => {
    const { dir, ran } = withOwnProgram(kind);
    git(['-c', 'filter.made.clean=', '-c', 'filter.made.process=', 'update-index', '--assume-unchanged', 'file.txt', 'n.crlf'], dir);
    const r = runPool(['reclaim', '--lane=2', '--dry-run', '--json', ...poolArgs()]);
    expect(ran()).toBe(false);
    expect(JSON.parse(r.out)).toMatchObject({ wouldReclaim: true, unpreservedFiles: [] });
  });

  const LOOKS = [
    ['reclaim', ['reclaim', '--lane=2', '--dry-run']],
    ['reclaim --salvage', ['reclaim', '--lane=2', '--salvage']],
    ['trim', ['trim', '--max=2', '--dry-run']],
  ];
  const KINDS = ['clean', 'process', 'post-index-change'];
  it.each(LOOKS.flatMap(([name, args]) => KINDS.map((kind) => [name, kind, args])))(
    'the status reads of %s run no %s program the lane names', (name, kind, args) => {
      const { dir, ran } = withOwnProgram(kind);
      // Work of its own sends `--salvage` down the save path.
      if (name === 'reclaim --salvage') writeFileSync(join(dir, 'orphan.txt'), 'never pushed\n');
      utimesSync(join(dir, 'file.txt'), new Date(2000, 0, 1), new Date(2000, 0, 1));
      const r = runPoolWithEnv([...args, '--json', ...poolArgs()], { ...env, WE_LANE_SALVAGE_DIR: join(base, 'salvage') });
      expect(r.code).toBe(0);
      expect(ran()).toBe(false);
    });

  /** A `git` on PATH that does `instead` for the calls matching `words`, and is git for all others. */
  const gitThat = (words, instead) => {
    const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    writeFileSync(join(binDir, 'git'), `#!/bin/sh\ncase "$*" in\n  *'${words}'*) ${instead} ;;\nesac\nexec '${real}' "$@"\n`);
    chmodSync(join(binDir, 'git'), 0o755);
  };
  const look = (more = {}) => {
    const r = runPoolWithEnv(['reclaim', '--lane=2', '--dry-run', '--json', ...poolArgs()], { ...env, ...more });
    expect(r.code).toBe(0);
    return JSON.parse(r.out);
  };
  const STATUS_UNREAD = '(the status of the lane cannot be read)';

  it('keeps a lane whose list of changes is longer than the read limit', () => {
    for (let i = 0; i < 6000; i++) writeFileSync(join(lanePath(2), `${'n'.repeat(190)}${i}`), 'new\n');
    expect(look()).toMatchObject({ preserved: false, unpreservedFiles: [STATUS_UNREAD] });
  });

  it('keeps a lane whose status ends in an error', () => {
    const file = join(lanePath(2), 'orphan.txt');
    writeFileSync(file, 'never pushed\n');
    gitThat('status --porcelain=v1', 'exit 1');
    const r = runPool(['reclaim', '--lane=2', '--json', ...poolArgs()]);
    expect(JSON.parse(r.out)).toMatchObject({ reclaimed: false, unpreservedFiles: [STATUS_UNREAD] });
    expect(existsSync(file)).toBe(true);
  });

  it('keeps a lane whose status runs over its time limit', () => {
    writeFileSync(join(lanePath(2), 'orphan.txt'), 'never pushed\n');
    gitThat('status --porcelain=v1', 'exec sleep 20');
    expect(look({ WE_LANE_WHOIS_GIT_TIMEOUT_MS: '3000' })).toMatchObject({ preserved: false, unpreservedFiles: [STATUS_UNREAD] });
  });

  it('keeps a lane whose own commits cannot be listed', () => {
    const dir = lanePath(2);
    writeFileSync(join(dir, 'file.txt'), 'v2\n');
    git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '--quiet', '-am', 'only here'], dir);
    gitThat('log --reverse', 'exit 1');
    expect(look()).toMatchObject({ preserved: false, unpreservedFiles: ['(the commits of the lane cannot be read)'] });
  });

  it.each([
    ['reclaim', 2, ['reclaim', '--lane=2']],
    ['trim', 3, ['trim', '--max=2']],
    ['acquire', 2, ['acquire', '--lane=2', '--session=s']],
  ])('%s sees a new file when the lane settings leave new files out of status', (_name, n, args) => {
    const file = join(lanePath(n), 'orphan.txt');
    writeFileSync(file, 'never pushed\n');
    git(['config', 'status.showUntrackedFiles', 'no'], lanePath(n));
    runPool([...args, ...poolArgs()]);
    expect(existsSync(file)).toBe(true);
  });

  it('the journal snapshot of a lane runs no filter program the lane names', () => {
    const { dir, ran } = withOwnProgram('clean');
    utimesSync(join(dir, 'file.txt'), new Date(2000, 0, 1), new Date(2000, 0, 1));
    expect(laneStateSnapshot(dir, 'origin/main').dirty).toBeTypeOf('number');
    expect(ran()).toBe(false);
  });

  it('keeps a lane where staged files became a nested repository', () => {
    const dir = lanePath(2);
    const sub = join(dir, 'sub');
    mkdirSync(sub);
    writeFileSync(join(sub, 'first.txt'), 'first\n');
    git(['add', 'sub/first.txt'], dir);
    git(['init', '--quiet', sub], dir);
    git(['add', '.'], sub);
    git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '--quiet', '-m', 'one'], sub);
    expect(salvage()).toMatchObject({ reclaimed: false, salvaged: false, keptReason: expect.stringContaining('gitlink') });
    expect(readFileSync(join(sub, 'first.txt'), 'utf8')).toBe('first\n');
  });

  it('keeps a lane whose nested repository is held as a gitlink, and says so', () => {
    const dir = lanePath(2);
    const sub = join(dir, 'sub');
    git(['init', '--quiet', sub], dir);
    writeFileSync(join(sub, 'kept.txt'), 'one\n');
    git(['add', '.'], sub);
    git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '--quiet', '-m', 'one'], sub);
    git(['add', 'sub'], dir);
    writeFileSync(join(sub, 'unsaved.txt'), 'not in any commit\n');
    expect(salvage()).toMatchObject({ reclaimed: false, salvaged: false, keptReason: expect.stringContaining('gitlink') });
    expect(existsSync(join(sub, 'unsaved.txt'))).toBe(true);
    expect(existsSync(leaseMarker(2))).toBe(false);
  });
});

// Each row puts one kind of content into a clone. The save then either holds it in the store, or refuses and the
// clone keeps it. Both ways into the save are run: `reclaim --salvage` on a lane, and the pool-leftovers sweep.
describe('every changed file is in the store or the save refuses', () => {
  const commit = (dir, message) => git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '--quiet', '-m', message], dir);
  const put = (dir, rel, text) => { mkdirSync(dirname(join(dir, rel)), { recursive: true }); writeFileSync(join(dir, rel), text); };
  const ignore = (dir, name) => appendFileSync(join(dir, '.git', 'info', 'exclude'), `${name}\n`);
  const repository = (at) => {
    git(['init', '--quiet', at]);
    put(at, 'kept.txt', 'only here\n');
    git(['add', '.'], at);
    commit(at, 'one');
  };
  /** A worktree of the clone itself, in an ignored folder. */
  const worktree = (dir) => {
    ignore(dir, 'ops');
    const at = join(dir, 'ops', 'wt-1');
    git(['worktree', 'add', '--quiet', '--detach', at, 'origin/main'], dir);
    return at;
  };
  const flagged = (flag) => (dir) => {
    git(['update-index', flag, 'file.txt'], dir);
    put(dir, 'file.txt', 'hidden edit\n');
    return [join(dir, 'file.txt'), 'hidden edit\n'];
  };

  /** Files committed and sent to origin, so that the clone reads clean afterwards. */
  const onOrigin = (dir, files) => {
    for (const [rel, text] of Object.entries(files)) put(dir, rel, text);
    git(['add', '-A'], dir); commit(dir, 'seed more');
    git(['push', '--quiet', 'origin', 'HEAD:main'], dir);
    git(['fetch', '--quiet', 'origin'], dir);
  };
  const hiddenPair = (name, twin) => (dir) => {
    onOrigin(dir, { [name]: 'same\n', [twin]: 'same\n' });
    git(['update-index', '--assume-unchanged', '--', name], dir);
    put(dir, name, 'hidden edit\n');
    return [join(dir, name), 'hidden edit\n'];
  };
  const stagedThenRemoved = (flag) => (dir) => {
    put(dir, 'file.txt', 'staged only\n'); git(['add', 'file.txt'], dir);
    git(['update-index', flag, 'file.txt'], dir); rmSync(join(dir, 'file.txt'));
    return ['file.txt', 'staged only\n'];
  };
  const stagedOutsideSparse = (rel) => (dir) => {
    onOrigin(dir, { 'keep/y.txt': 'y\n', 'sub/x.txt': 'x\n' });
    put(dir, rel, 'staged only\n'); git(['add', rel], dir);
    git(['sparse-checkout', 'set', 'keep'], dir);
    return [rel, 'staged only\n'];
  };
  const twoCommits = (at) => {
    for (const name of ['one.txt', 'two.txt']) { put(at, name, `${name}\n`); git(['add', '.'], at); commit(at, name); }
  };

  const stoppedRebase = (at) => {
    twoCommits(at);
    git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', '-c', 'sequence.editor=f() { { echo break; cat "$1"; } > "$1.n" && mv "$1.n" "$1"; }; f',
      'rebase', '--quiet', '-i', 'origin/main'], at);
  };
  /** A tracked folder moved into an ignored one and linked back. */
  const linkBack = (dir) => {
    ignore(dir, 'ign'); mkdirSync(join(dir, 'ign'));
    renameSync(join(dir, 'sub'), join(dir, 'ign', 'sub'));
    symlinkSync(join(dir, 'ign', 'sub'), join(dir, 'sub'));
  };

  const refused = [
    ['an agent worktree with a rebase stopped part way', /repository the save does not carry/, (dir) => {
      const at = join(dir, '.claude', 'worktrees', 'a');
      git(['worktree', 'add', '--quiet', '--detach', at, 'origin/main'], dir);
      stoppedRebase(at);
      return [join(dir, '.git', 'worktrees', 'a', 'rebase-merge', 'git-rebase-todo'), null];
    }],
    ['a gone worktree folder with a rebase stopped part way', /repository the save does not carry/, (dir) => {
      const at = worktree(dir); stoppedRebase(at); rmSync(at, { recursive: true });
      return [join(dir, '.git', 'worktrees', 'wt-1', 'rebase-merge', 'git-rebase-todo'), null];
    }],
    ['a gone worktree folder with content only in its index', /repository the save does not carry/, (dir) => {
      const at = worktree(dir); put(at, 'new.txt', 'staged\n'); git(['add', 'new.txt'], at); rmSync(at, { recursive: true });
      return [join(dir, '.git', 'worktrees', 'wt-1', 'index'), null];
    }],
    ['an edit not staged, behind a folder that became a link', /linked folder/, (dir) => {
      onOrigin(dir, { 'sub/x.txt': 'x\n' });
      put(dir, 'sub/x.txt', 'edited\n'); linkBack(dir);
      return [join(dir, 'ign', 'sub', 'x.txt'), 'edited\n'];
    }],
    ['a worktree with a rebase stopped part way', /repository the save does not carry/, (dir) => {
      const at = worktree(dir); twoCommits(at);
      git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', '-c', 'sequence.editor=f() { { echo break; cat "$1"; } > "$1.n" && mv "$1.n" "$1"; }; f',
        'rebase', '--quiet', '-i', 'origin/main'], at);
      return [join(dir, '.git', 'worktrees', 'wt-1', 'rebase-merge', 'git-rebase-todo'), null];
    }],
    ['a worktree whose commit only a second remote has', /repository the save does not carry/, (dir) => {
      const at = worktree(dir); put(at, 'new.txt', 'committed\n'); git(['add', '.'], at); commit(at, 'two');
      git(['init', '--quiet', '--bare', join(base, 'other.git')]);
      git(['remote', 'add', 'other', join(base, 'other.git')], dir);
      git(['push', '--quiet', 'other', 'HEAD:refs/heads/side'], at);
      git(['fetch', '--quiet', 'other'], dir);
      return [join(at, 'new.txt'), 'committed\n'];
    }],
    ['a bare repository that borrows its objects', /repository the save does not carry/, (dir) => {
      git(['clone', '--quiet', '--bare', '--shared', originDir, join(dir, '.claude', 'worktrees', 'b.git')]);
      return [join(dir, '.claude', 'worktrees', 'b.git', 'HEAD'), null];
    }],
    ['a bare repository whose object folder is a link', /repository the save does not carry/, (dir) => {
      ignore(dir, 'ign'); git(['init', '--quiet', '--bare', join(dir, 'ign', 'store.git')]);
      renameSync(join(dir, 'ign', 'store.git', 'objects'), join(base, 'objects-elsewhere'));
      symlinkSync(join(base, 'objects-elsewhere'), join(dir, 'ign', 'store.git', 'objects'));
      return [join(dir, 'ign', 'store.git', 'HEAD'), null];
    }],
    ['an edit hidden on a name in quote marks', /hides/, hiddenPair('"q.txt"', 'q.txt')],
    ['an edit hidden on a name ending in a carriage return', /hides/, hiddenPair('a\r', 'a')],
    ['a repository in an ignored folder', /repository the save does not carry/, (dir) => {
      ignore(dir, 'ign'); repository(join(dir, 'ign'));
      return [join(dir, 'ign', 'kept.txt'), 'only here\n'];
    }],
    ['a bare repository in an ignored folder', /repository the save does not carry/, (dir) => {
      ignore(dir, 'ign'); git(['init', '--quiet', '--bare', join(dir, 'ign', 'store.git')]);
      return [join(dir, 'ign', 'store.git', 'HEAD'), null];
    }],
    ['a worktree with a commit no remote has', /repository the save does not carry/, (dir) => {
      const at = worktree(dir); put(at, 'new.txt', 'committed\n'); git(['add', '.'], at); commit(at, 'two');
      return [join(at, 'new.txt'), 'committed\n'];
    }],
    ['a worktree with a new file', /repository the save does not carry/, (dir) => {
      const at = worktree(dir); put(at, 'new.txt', 'new\n');
      return [join(at, 'new.txt'), 'new\n'];
    }],
    ['a worktree with an ignored file', /repository the save does not carry/, (dir) => {
      const at = worktree(dir); ignore(dir, 'local.cfg'); put(at, 'local.cfg', 'local\n');
      return [join(at, 'local.cfg'), 'local\n'];
    }],
    ['a worktree with content only in its index', /repository the save does not carry/, (dir) => {
      const at = worktree(dir); put(at, 'new.txt', 'staged\n'); git(['add', 'new.txt'], at); rmSync(join(at, 'new.txt'));
      return [join(at, 'file.txt'), 'v1\n'];
    }],
    ['a folder that cannot be read', /cannot be searched/, (dir) => {
      ignore(dir, 'locked'); put(dir, 'locked/x', 'x\n'); chmodSync(join(dir, 'locked'), 0o000);
      return [join(dir, 'locked'), null];
    }],
    ['an edit under assume-unchanged', /hides/, flagged('--assume-unchanged')],
    ['an edit under skip-worktree', /hides/, flagged('--skip-worktree')],
  ];

  /** Returns what a save must hold: [path in the staged commit, text], or null. */
  /** A third entry of '' means the content is in the saved tree itself, not only in the index. */
  const saved = [
    ['a file staged, then moved behind a linked folder', (dir) => {
      onOrigin(dir, { 'sub/x.txt': 'x\n' });
      put(dir, 'sub/x.txt', 'staged only\n'); git(['add', 'sub/x.txt'], dir); linkBack(dir);
      return ['sub/x.txt', 'staged only\n'];
    }],
    ['a changed file outside a sparse checkout', (dir) => {
      onOrigin(dir, { 'keep/y.txt': 'y\n', 'sub/x.txt': 'x\n' });
      git(['sparse-checkout', 'set', 'keep'], dir); put(dir, 'sub/x.txt', 'edited\n');
      return ['sub/x.txt', 'edited\n', ''];
    }],
    ['a new file outside a sparse checkout', (dir) => {
      onOrigin(dir, { 'keep/y.txt': 'y\n', 'sub/x.txt': 'x\n' });
      git(['sparse-checkout', 'set', 'keep'], dir); put(dir, 'sub/new.txt', 'new\n');
      return ['sub/new.txt', 'new\n', ''];
    }],
    ['a new file in a sparse checkout, with no file taken out', (dir) => {
      onOrigin(dir, { 'keep/y.txt': 'y\n', 'sub/x.txt': 'x\n' });
      git(['sparse-checkout', 'set', 'keep'], dir); put(dir, 'orphan.txt', 'new\n');
      return ['orphan.txt', 'new\n', ''];
    }],
    ['a file added by hand below the agent worktrees folder, then removed', (dir) => {
      put(dir, '.claude/worktrees/n.txt', 'staged only\n');
      git(['add', '-f', '.claude/worktrees/n.txt'], dir); rmSync(join(dir, '.claude', 'worktrees', 'n.txt'));
      return ['.claude/worktrees/n.txt', 'staged only\n'];
    }],
    ['a file staged, marked assume-unchanged and removed', stagedThenRemoved('--assume-unchanged')],
    ['a file staged, marked skip-worktree and removed', stagedThenRemoved('--skip-worktree')],
    ['a changed file staged, then left out by a sparse checkout', stagedOutsideSparse('sub/x.txt')],
    ['a new file staged, then left out by a sparse checkout', stagedOutsideSparse('sub/new.txt')],
    ['a file staged, renamed and added with intent only', (dir) => {
      const lines = Array.from({ length: 20 }, (_, i) => `line ${i}\n`).join('');
      onOrigin(dir, { 'long.txt': lines });
      put(dir, 'long.txt', `${lines}staged\n`); git(['add', 'long.txt'], dir);
      renameSync(join(dir, 'long.txt'), join(dir, 'c.txt'));
      appendFileSync(join(dir, 'c.txt'), 'later\n'); git(['add', '-N', 'c.txt'], dir);
      return ['long.txt', `${lines}staged\n`];
    }],
    ['a file staged and then removed', (dir) => {
      put(dir, 'n.txt', 'staged only\n'); git(['add', 'n.txt'], dir); rmSync(join(dir, 'n.txt'));
      return ['n.txt', 'staged only\n'];
    }],
    ['a file staged and then changed again', (dir) => {
      put(dir, 'file.txt', 'staged text\n'); git(['add', 'file.txt'], dir); put(dir, 'file.txt', 'later text\n');
      return ['file.txt', 'staged text\n'];
    }],
    ['a worktree with nothing but deleted files', (dir) => {
      const at = worktree(dir); rmSync(join(at, 'file.txt'));
      put(dir, 'orphan.txt', 'never pushed\n');
      return null;
    }],
    ['a repository under node_modules', (dir) => {
      ignore(dir, 'node_modules'); repository(join(dir, 'node_modules', 'dep'));
      put(dir, 'orphan.txt', 'never pushed\n');
      return null;
    }],
  ];

  const salvageRoot = () => join(base, 'salvage');
  const row = () => JSON.parse(readFileSync(join(salvageRoot(), 'index.jsonl'), 'utf8').trim().split('\n').pop());
  const expectStaged = (held) => {
    if (!held) return;
    const record = row();
    const reader = join(base, 'reader');
    git(['clone', '--quiet', originDir, reader]);
    git(['fetch', '--quiet', record.bundle, 'refs/salvage/*:refs/salvage/*'], reader);
    const wip = record.refs.find((ref) => ref.endsWith('-wip'));
    expect(git(['show', `${wip}${held[2] ?? '^2'}:${held[0]}`], reader)).toBe(held[1].trim());
    if (held[2] === '') expect(git(['diff', '--diff-filter=D', '--name-only', 'origin/main', wip], reader)).toBe('');
  };
  const stillThere = (path, text) => {
    expect(existsSync(path)).toBe(true);
    if (text !== null) expect(readFileSync(path, 'utf8')).toBe(text);
  };
  const unlock = (dir) => { if (existsSync(join(dir, 'locked'))) chmodSync(join(dir, 'locked'), 0o700); };

  const reclaim = () => {
    const r = runPoolWithEnv(['reclaim', '--lane=2', '--salvage', '--json', ...poolArgs()], { ...env, WE_LANE_SALVAGE_DIR: salvageRoot() });
    expect(r.code).toBe(0);
    return JSON.parse(r.out);
  };
  const stray = () => {
    const poolDir = join(base, 'strays');
    const dir = join(poolDir, 'stray');
    mkdirSync(poolDir);
    git(['clone', '--quiet', originDir, dir]);
    return { poolDir, dir };
  };
  const sweep = (poolDir) => sweepPoolLeftovers({ poolDir, pool: 'p', salvageRoot: salvageRoot(), nowMs: Date.now() + 8 * 86_400_000 })
    .actions.find((a) => a.name === 'stray');

  it.each(refused)('reclaim refuses: %s', (_name, why, setUp) => {
    const dir = lanePath(2);
    put(dir, 'orphan.txt', 'never pushed\n');
    const [path, text] = setUp(dir);
    try {
      expect(reclaim()).toMatchObject({ reclaimed: false, salvaged: false, keptReason: expect.stringMatching(why) });
      stillThere(path, text);
      stillThere(join(dir, 'orphan.txt'), 'never pushed\n');
    } finally { unlock(dir); }
  });

  it.each(refused)('the sweep refuses: %s', (_name, why, setUp) => {
    const { poolDir, dir } = stray();
    const [path, text] = setUp(dir);
    try {
      expect(sweep(poolDir).error).toMatch(why);
      stillThere(path, text);
    } finally { unlock(dir); }
  });

  it.each(saved)('reclaim saves: %s', (_name, setUp) => {
    const held = setUp(lanePath(2));
    expect(reclaim()).toMatchObject({ reclaimed: true, salvaged: true });
    expectStaged(held);
  });

  it.each(saved)('the sweep saves: %s', (_name, setUp) => {
    const { poolDir, dir } = stray();
    const held = setUp(dir);
    expect(sweep(poolDir)).toMatchObject({ done: true });
    expectStaged(held);
  });

  // The hidden edit is left as it is there too.
  it.each(refused.filter(([, why]) => why.source === 'hides'))('reclaim of a lane that reads clean keeps %s', (_name, _why, setUp) => {
    const [path, text] = setUp(lanePath(2));
    reclaim();
    stillThere(path, text);
  });

  it('reclaim of a lane whose files are all on origin still saves what is only in the index', () => {
    const dir = lanePath(2);
    // No final line break: the file on disk then matches origin's to the letter.
    onOrigin(dir, { 'plain.txt': 'v1' });
    put(dir, 'plain.txt', 'staged only\n'); git(['add', 'plain.txt'], dir); put(dir, 'plain.txt', 'v1');
    expect(reclaim()).toMatchObject({ reclaimed: true, salvaged: true });
    expectStaged(['plain.txt', 'staged only\n']);
  });

  it.each(refused.filter(([, why]) => why.source === 'hides'))('trim of a lane that reads clean keeps %s', (_name, _why, setUp) => {
    const [path, text] = setUp(lanePath(3));
    const r = runPool(['trim', '--max=2', ...poolArgs()]);
    expect(r.code).toBe(0);
    stillThere(path, text);
  });

  it.each([['--assume-unchanged'], ['--skip-worktree']])('acquire writes over no edit that status does not list (%s)', (flag) => {
    const [path, text] = flagged(flag)(lanePath(2));
    const r = runPool(['acquire', '--lane=2', '--session=s', ...poolArgs()]);
    expect(r.code).not.toBe(0);
    stillThere(path, text);
  });

  it('trim keeps and names a lane whose files cannot be compared, and goes on with the others', () => {
    const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    writeFileSync(join(binDir, 'git'), `#!/bin/sh\ncase "$(pwd):$*" in\n  *lane-3:*'diff-index --cached --raw'*) exit 1 ;;\nesac\nexec '${real}' "$@"\n`);
    chmodSync(join(binDir, 'git'), 0o755);
    const r = runPool(['trim', '--max=1', ...poolArgs()]);
    expect(r.code).toBe(0);
    expect(r.out + r.err).toMatch(/lane-3\b.*cannot be compared with the index/);
    expect(existsSync(lanePath(3))).toBe(true);
    expect(existsSync(lanePath(2))).toBe(false);
  });

  it('a comparison that fails in every lane: acquire says so, parks no lane and makes no new clone', () => {
    const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    writeFileSync(join(binDir, 'git'), `#!/bin/sh\ncase "$(pwd):$*" in\n  *lane-[0-9]*:*'diff-index --cached --raw'*) exit 1 ;;\nesac\nexec '${real}' "$@"\n`);
    chmodSync(join(binDir, 'git'), 0o755);
    const pool = dirname(lanePath(1));
    const r = runPool(['acquire', '--session=s', '--wait-ms=0', ...poolArgs()]);
    expect(r.code).not.toBe(0);
    expect(r.err).toMatch(/was not reset: its files cannot be compared with the index/);
    expect(readdirSync(pool).filter((name) => name.startsWith('.acquire-refused-'))).toEqual([]);
    expect(readdirSync(pool).filter((name) => /^lane-\d+$/.test(name)).sort()).toEqual(['lane-1', 'lane-2', 'lane-3']);
  });

  it('a file found in one lane moves acquire on to the next, and parks that lane', () => {
    const [path, text] = flagged('--assume-unchanged')(lanePath(1));
    const r = runPool(['acquire', '--session=s', '--wait-ms=0', ...poolArgs()]);
    expect(r.code, r.err).toBe(0);
    expect(r.out).toContain(lanePath(2));
    expect(readdirSync(dirname(lanePath(1))).filter((name) => name.startsWith('.acquire-refused-')))
      .toEqual(['.acquire-refused-lane-1.json']);
    stillThere(path, text);
  });

  it.each([['--assume-unchanged'], ['--skip-worktree']])('a flag with no edit behind it (%s) changes nothing', (flag) => {
    const dir = lanePath(2);
    git(['update-index', flag, 'file.txt'], dir);
    put(dir, 'orphan.txt', 'never pushed\n');
    expect(reclaim()).toMatchObject({ reclaimed: true, salvaged: true });
  });
});

describe('lane-pool reclaim — AFTER', () => {
  it('refuses a LIVE-leased lane outright, regardless of content', () => {
    expect(runPool(['acquire', '--lane=1', '--session=s', ...poolArgs()]).code).toBe(0);
    const r = runPool(['reclaim', '--lane=1', '--json', ...poolArgs()]);
    expect(r.code).not.toBe(0);
    expect(r.err).toMatch(/held/i);
    expect(existsSync(leaseMarker(1))).toBe(true); // untouched — never cleared a live hold
  });

  it('a clean, unleased lane (nothing to lose) is reclaimed — a no-op reset, lease marker cleared', () => {
    const r = runPool(['reclaim', '--lane=1', '--json', ...poolArgs()]);
    expect(r.code).toBe(0);
    const report = JSON.parse(r.out);
    expect(report.reclaimed).toBe(true);
    expect(report.preserved).toBe(true);
    expect(existsSync(leaseMarker(1))).toBe(false);
  });

  it('dry-run NEVER writes a claim or resets — reports wouldReclaim with the same preservation proof', () => {
    expect(runPool(['acquire', '--lane=1', '--session=s', ...poolArgs()]).code).toBe(0);
    expect(runPool(['release', '--lane=1', '--session=s', ...poolArgs()]).code).toBe(0);
    const before = readFileSync(join(lanePath(1), 'file.txt'), 'utf8');
    const r = runPool(['reclaim', '--lane=1', '--dry-run', '--json', ...poolArgs()]);
    expect(r.code).toBe(0);
    const report = JSON.parse(r.out);
    expect(report.wouldReclaim).toBe(true);
    expect(report.reclaimed).toBe(false);
    expect(existsSync(leaseMarker(1))).toBe(false); // dry-run never even claims
    expect(readFileSync(join(lanePath(1), 'file.txt'), 'utf8')).toBe(before); // untouched
  });

  it('uncommitted content NOT provably preserved anywhere refuses the reclaim — never destroyed', () => {
    expect(runPool(['acquire', '--lane=1', '--session=s', ...poolArgs()]).code).toBe(0);
    writeFileSync(join(lanePath(1), 'orphan.txt'), 'never pushed anywhere\n');
    expect(runPool(['release', '--lane=1', '--session=s', ...poolArgs()]).code).toBe(0);

    const r = runPool(['reclaim', '--lane=1', '--json', ...poolArgs()]);
    expect(r.code).toBe(0); // a refusal is a normal, successful report — never a crash
    const report = JSON.parse(r.out);
    expect(report.reclaimed).toBe(false);
    expect(report.preserved).toBe(false);
    expect(report.unpreservedFiles).toEqual(['orphan.txt']);
    expect(existsSync(join(lanePath(1), 'orphan.txt'))).toBe(true); // never destroyed
  });

  it('an ahead commit pushed to its own lane/* ref is provably preserved — reclaimed, reset to origin', () => {
    expect(runPool(['acquire', '--lane=1', '--session=s', ...poolArgs()]).code).toBe(0);
    const dir = lanePath(1);
    writeFileSync(join(dir, 'work.txt'), 'landed via PR\n');
    git(['add', 'work.txt'], dir);
    git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '--quiet', '-m', 'land work'], dir);
    git(['push', '--quiet', 'origin', 'HEAD:refs/heads/lane/9000-test'], dir);
    expect(runPool(['release', '--lane=1', '--session=s', ...poolArgs()]).code).toBe(0);

    const r = runPool(['reclaim', '--lane=1', '--json', ...poolArgs()]);
    expect(r.code).toBe(0);
    const report = JSON.parse(r.out);
    expect(report.reclaimed).toBe(true);
    expect(report.preserved).toBe(true);
    expect(existsSync(join(dir, 'work.txt'))).toBe(false); // reset away — its content lives on lane/9000-test
    expect(existsSync(leaseMarker(1))).toBe(false);
    expect(git(['rev-parse', 'HEAD'], dir)).toBe(git(['rev-parse', 'origin/main'], dir));
  });

  // PR #2641 review finding — the DEFINING dead-session shape: the holder acquired, pushed its work, then died
  // WITHOUT ever calling `release`, so its lease marker is still on disk, merely TTL-expired. Every test above
  // `release`s first (which deletes the marker), which is why the bare O_EXCL claim never tripped on this.
  it('a lease present but TTL-expired, never released (a dead session) is reclaimed — the stale marker is taken aside', () => {
    expect(runPool(['acquire', '--lane=1', '--session=dead', ...poolArgs()]).code).toBe(0);
    const dir = lanePath(1);
    writeFileSync(join(dir, 'work.txt'), 'landed via PR\n');
    git(['add', 'work.txt'], dir);
    git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '--quiet', '-m', 'land work'], dir);
    git(['push', '--quiet', 'origin', 'HEAD:refs/heads/lane/9001-test'], dir);
    // Backdate the (never-released) lease well past its TTL — the session died holding it.
    const lease = JSON.parse(readFileSync(leaseMarker(1), 'utf8'));
    lease.acquiredAt = new Date(Date.now() - 10 * 60 * 60 * 1000).toISOString();
    writeFileSync(leaseMarker(1), `${JSON.stringify(lease, null, 2)}\n`);

    const r = runPool(['reclaim', '--lane=1', '--json', ...poolArgs()]);
    expect(r.code).toBe(0);
    const report = JSON.parse(r.out);
    expect(report.reclaimed).toBe(true);
    expect(existsSync(join(dir, 'work.txt'))).toBe(false);
    expect(existsSync(leaseMarker(1))).toBe(false);
    expect(git(['rev-parse', 'HEAD'], dir)).toBe(git(['rev-parse', 'origin/main'], dir));
  });

  it('a stale lease whose lane still holds UNPRESERVED work is refused and the dead lease is left exactly as found', () => {
    expect(runPool(['acquire', '--lane=1', '--session=dead', ...poolArgs()]).code).toBe(0);
    writeFileSync(join(lanePath(1), 'orphan.txt'), 'never pushed anywhere\n');
    const lease = JSON.parse(readFileSync(leaseMarker(1), 'utf8'));
    lease.acquiredAt = new Date(Date.now() - 10 * 60 * 60 * 1000).toISOString();
    const staleBody = `${JSON.stringify(lease, null, 2)}\n`;
    writeFileSync(leaseMarker(1), staleBody);

    const r = runPool(['reclaim', '--lane=1', '--json', ...poolArgs()]);
    expect(r.code).toBe(0);
    expect(JSON.parse(r.out).reclaimed).toBe(false);
    expect(existsSync(join(lanePath(1), 'orphan.txt'))).toBe(true);
    expect(readFileSync(leaseMarker(1), 'utf8')).toBe(staleBody); // never even claimed — untouched
  });

  it('reclaim never scans a whole pool — it always needs an explicit --lane', () => {
    const r = runPool(['reclaim', '--json', ...poolArgs()]);
    expect(r.code).not.toBe(0);
    expect(r.err).toMatch(/--lane/);
  });
});

// #xl5xhmj — `cmdReclaim` only ran its liveness gate (live owner session / live process cwd / quiet period)
// inside `cmdReclaimSalvage`, and only when content was NOT preserved. A lane whose work was ALREADY PUSHED
// (preserved) skipped straight to `git reset --hard` with only the live-LEASE check — so a lane that had just
// lost its lease (see #xbk2is9) was reset the moment its work was pushed, mid-verify or mid-PR. This is the
// Done-when #1 executable proof: same gate now runs on the direct-reset path too.
describe('lane-pool reclaim — liveness gate (#xl5xhmj)', () => {
  it.each(['dead', 'reused-pid', 'old-working'])('reclaims preserved work after release with a %s historical holder', (kind) => {
    const session = kind === 'reused-pid' ? 'Mac:31893' : 'released-session';
    expect(runPool(['acquire', '--lane=1', `--session=${session}`, ...poolArgs()]).code).toBe(0);
    const dir = lanePath(1);
    writeFileSync(join(dir, 'work.txt'), 'preserved work\n');
    git(['add', 'work.txt'], dir);
    git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '--quiet', '-m', 'work'], dir);
    git(['push', '--quiet', 'origin', 'HEAD:refs/heads/lane/preserved'], dir);
    expect(runPool(['release', '--lane=1', `--session=${session}`, ...poolArgs()]).code).toBe(0);
    const agents = kind === 'dead' ? [] : [{ sessionId: session, pid: 31893, processStartTime: '2026-10-03T05:00:00Z', state: 'working', cwd: lanePath(2), lastActivityAt: 1 }];
    writeFileSync(join(binDir, 'claude'), `#!/bin/sh\necho '${JSON.stringify(agents)}'\n`);
    writeFileSync(join(binDir, 'lsof'), `#!/bin/sh\nprintf 'p31893\\nn${lanePath(2)}\\n'\n`);
    const dry = runPool(['reclaim', '--lane=1', '--dry-run', '--json', ...poolArgs()]);
    expect(dry.code, dry.err).toBe(0);
    expect(JSON.parse(dry.out)).toMatchObject({ preserved: true, wouldReclaim: true });
    const real = runPool(['reclaim', '--lane=1', '--json', ...poolArgs()]);
    expect(real.code, real.err).toBe(0);
    expect(JSON.parse(real.out)).toMatchObject({ preserved: true, reclaimed: true });
    expect(existsSync(join(dir, 'work.txt'))).toBe(false);
    expect(git(['rev-parse', 'HEAD'], dir)).toBe(git(['rev-parse', 'origin/main'], dir));
  });

  it('an unleased lane with a pushed-only commit and a LIVE owner session is KEPT, never reset', () => {
    expect(runPool(['acquire', '--lane=1', '--session=s', ...poolArgs()]).code).toBe(0);
    const dir = lanePath(1);
    writeFileSync(join(dir, 'work.txt'), 'landed via PR\n');
    git(['add', 'work.txt'], dir);
    git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '--quiet', '-m', 'land work'], dir);
    git(['push', '--quiet', 'origin', 'HEAD:refs/heads/lane/9010-test'], dir);
    // The lease is dropped (released) — exactly the #xbk2is9 shape — but the worker's OWN process is still
    // live, sitting in the lane's own directory (`claude agents --json` still lists it).
    expect(runPool(['release', '--lane=1', '--session=s', ...poolArgs()]).code).toBe(0);
    writeFileSync(join(binDir, 'claude'), `#!/bin/sh\necho '[{"sessionId":"s","state":"working","cwd":"${dir}"}]'\n`);
    chmodSync(join(binDir, 'claude'), 0o755);

    const r = runPool(['reclaim', '--lane=1', '--json', ...poolArgs()]);
    expect(r.code).toBe(0); // a KEPT verdict is a normal, successful report — never a crash
    const report = JSON.parse(r.out);
    expect(report.reclaimed).toBe(false);
    expect(report.kept).toBe(true);
    expect(report.keptReason).toMatch(/live/i);
    expect(report.preserved).toBe(true); // the content WAS provably preserved — that alone is not enough
    expect(existsSync(join(dir, 'work.txt'))).toBe(true); // never reset out from under the live worker
    expect(git(['rev-parse', 'HEAD'], dir)).not.toBe(git(['rev-parse', 'origin/main'], dir));
    expect(existsSync(leaseMarker(1))).toBe(false); // KEPT never re-claims the lease marker either
  });

  it('the SAME lane, once its owner is gone and the quiet period has elapsed, is reset normally', () => {
    expect(runPool(['acquire', '--lane=1', '--session=s', ...poolArgs()]).code).toBe(0);
    const dir = lanePath(1);
    writeFileSync(join(dir, 'work.txt'), 'landed via PR\n');
    git(['add', 'work.txt'], dir);
    git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '--quiet', '-m', 'land work'], dir);
    git(['push', '--quiet', 'origin', 'HEAD:refs/heads/lane/9011-test'], dir);
    expect(runPool(['release', '--lane=1', '--session=s', ...poolArgs()]).code).toBe(0);
    // No live agent (the default fake `claude` reports none) and the quiet period is already satisfied
    // (WE_LANE_SALVAGE_QUIET_MIN=0 in this file's shared env, NOT the real 30-minute default — see that
    // describe block further down for the default-quiet-period coverage) — the gate is eligible, so this
    // proceeds exactly as the pre-existing "provably preserved" reclaim tests above.
    const r = runPool(['reclaim', '--lane=1', '--json', ...poolArgs()]);
    expect(r.code).toBe(0);
    const report = JSON.parse(r.out);
    expect(report.reclaimed).toBe(true);
    expect(report.kept).toBeUndefined();
    expect(existsSync(join(dir, 'work.txt'))).toBe(false);
    expect(existsSync(leaseMarker(1))).toBe(false);
    expect(git(['rev-parse', 'HEAD'], dir)).toBe(git(['rev-parse', 'origin/main'], dir));
  });

  it('a live PROCESS cwd inside the lane (no matching agent) also keeps it — the lsof half of the gate', () => {
    expect(runPool(['acquire', '--lane=1', '--session=s', ...poolArgs()]).code).toBe(0);
    const dir = lanePath(1);
    writeFileSync(join(dir, 'work.txt'), 'landed via PR\n');
    git(['add', 'work.txt'], dir);
    git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '--quiet', '-m', 'land work'], dir);
    git(['push', '--quiet', 'origin', 'HEAD:refs/heads/lane/9012-test'], dir);
    expect(runPool(['release', '--lane=1', '--session=s', ...poolArgs()]).code).toBe(0);
    // `claude agents` reports nothing, but a live PID's cwd is still inside the lane (a shell parked there).
    writeFileSync(join(binDir, 'lsof'), `#!/bin/sh\nprintf 'p999999\\nfcwd\\nn${dir}\\n'\n`);
    chmodSync(join(binDir, 'lsof'), 0o755);

    const r = runPool(['reclaim', '--lane=1', '--json', ...poolArgs()]);
    expect(r.code).toBe(0);
    const report = JSON.parse(r.out);
    expect(report.reclaimed).toBe(false);
    expect(report.kept).toBe(true);
    expect(report.keptReason).toMatch(/pid/i);
    expect(existsSync(join(dir, 'work.txt'))).toBe(true);
  });

  it('`--override` skips the liveness gate too — the operator has already looked at this lane by eye', () => {
    expect(runPool(['acquire', '--lane=1', '--session=s', ...poolArgs()]).code).toBe(0);
    const dir = lanePath(1);
    writeFileSync(join(dir, 'work.txt'), 'landed via PR\n');
    git(['add', 'work.txt'], dir);
    git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '--quiet', '-m', 'land work'], dir);
    git(['push', '--quiet', 'origin', 'HEAD:refs/heads/lane/9013-test'], dir);
    expect(runPool(['release', '--lane=1', '--session=s', ...poolArgs()]).code).toBe(0);
    writeFileSync(join(binDir, 'claude'), `#!/bin/sh\necho '[{"sessionId":"s","state":"working","cwd":"${dir}"}]'\n`);
    chmodSync(join(binDir, 'claude'), 0o755);

    const r = runPool(['reclaim', '--lane=1', '--override', '--json', ...poolArgs()]);
    expect(r.code).toBe(0);
    const report = JSON.parse(r.out);
    expect(report.reclaimed).toBe(true);
    expect(existsSync(join(dir, 'work.txt'))).toBe(false);
  });
});

describe('automatic card override keeps liveness protection', () => {
  it.each(['owner', 'process', 'quiet', 'under-hold'])(
    'keeps backed-up card content when blocked by %s', kind => {
      const dir = lanePath(1), file = 'backlog/card.md', content = 'card awaiting review\n';
      mkdirSync(join(dir, 'backlog'));
      writeFileSync(join(dir, file), content);
      const manifestPath = join(base, 'backup-manifest.json');
      writeFileSync(manifestPath, JSON.stringify({ version: 1, files: {
        [file]: createHash('sha256').update(content).digest('hex'),
      } }));
      const agents = JSON.stringify([{ sessionId: 'worker', state: 'working', cwd: dir }]);
      if (kind === 'owner') writeFileSync(join(binDir, 'claude'), `#!/bin/sh\necho '${agents}'\n`);
      if (kind === 'process') writeFileSync(join(binDir, 'lsof'), `#!/bin/sh\nprintf 'p999999\\nfcwd\\nn${dir}\\n'\n`);
      const counter = join(base, 'agent-reads');
      if (kind === 'under-hold') {
        writeFileSync(counter, '0');
        writeFileSync(join(binDir, 'claude'), `#!/bin/sh\nn=$(cat "${counter}")\nn=$((n+1))\necho "$n" > "${counter}"\nif [ "$n" -ge 2 ]; then echo '${agents}'; else echo '[]'; fi\n`);
      }
      const r = runPoolWithEnv(['reclaim', '--lane=1', '--override', '--json', ...poolArgs()], {
        ...env, WE_LANE_RECOVERY_BACKUP: manifestPath,
        WE_LANE_SALVAGE_QUIET_MIN: kind === 'quiet' ? '30' : '0',
      });
      expect(r.code, r.err).toBe(0);
      const reason = kind === 'process' ? /live process.*pid/ : kind === 'quiet' ? /quiet period/ : /owning session is still live/;
      expect(JSON.parse(r.out)).toMatchObject({ reclaimed: false, kept: true, keptReason: expect.stringMatching(reason) });
      expect(readFileSync(join(dir, file), 'utf8')).toBe(content);
      expect(existsSync(leaseMarker(1))).toBe(false);
      if (kind === 'under-hold') {
        expect(r.err).toContain('re-checked under the hold');
        expect(Number(readFileSync(counter, 'utf8').trim())).toBeGreaterThanOrEqual(2);
      }
    },
  );
});

// #xl5xhmj — `cmdReclaim` re-checks liveness a SECOND time ("under the hold", right before `git reset --hard`)
// to close the tiny race window between its FIRST gate read and the moment it claims the lease marker: a
// session could start or resume in that window. Every test above (and every existing reclaim test before this
// one) uses a STATIC fake `claude`/`lsof` — live from the start, or never live at all — so the first gate read
// and the second always see identical data and neither one, alone, proves the SECOND read is actually load-
// bearing. Deleting the `relive` block in `cmdReclaim` (or making it a no-op) would leave every one of those
// tests green. This describe block uses a STATEFUL fake `claude` whose answer changes between invocations
// (via a counter file) specifically to make the two reads disagree, so a broken/removed re-check reddens here.
describe('lane-pool reclaim — the under-the-hold re-check race (relive, #xl5xhmj)', () => {
  it('a live session appearing between the first gate read and the claim is caught by the re-check — KEPT, marker released, content untouched', () => {
    expect(runPool(['acquire', '--lane=1', '--session=s', ...poolArgs()]).code).toBe(0);
    const dir = lanePath(1);
    writeFileSync(join(dir, 'work.txt'), 'landed via PR\n');
    git(['add', 'work.txt'], dir);
    git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '--quiet', '-m', 'land work'], dir);
    git(['push', '--quiet', 'origin', 'HEAD:refs/heads/lane/9020-test'], dir);
    expect(runPool(['release', '--lane=1', '--session=s', ...poolArgs()]).code).toBe(0);
    // `claude` reports NO live agent on its first invocation (`cmdReclaim`'s first gate read, before the
    // claim) and a LIVE one on every invocation from the second onward (the re-check under the hold, after the
    // marker claim) — simulating a worker session that starts/resumes exactly in the race window the `relive`
    // block's own comment says it exists to close.
    const counterFile = join(binDir, 'claude-calls');
    writeFileSync(counterFile, '0');
    writeFileSync(
      join(binDir, 'claude'),
      `#!/bin/sh\nn=$(cat "${counterFile}")\nn=$((n+1))\necho "$n" > "${counterFile}"\nif [ "$n" -ge 2 ]; then echo '[{"sessionId":"s","state":"working","cwd":"${dir}"}]'; else echo '[]'; fi\n`,
    );
    chmodSync(join(binDir, 'claude'), 0o755);

    const r = runPool(['reclaim', '--lane=1', '--json', ...poolArgs()]);
    expect(r.code).toBe(0); // a KEPT verdict is a normal, successful report — never a crash
    const report = JSON.parse(r.out);
    expect(report.reclaimed).toBe(false);
    expect(report.kept).toBe(true);
    expect(report.keptReason).toMatch(/live/i);
    expect(existsSync(join(dir, 'work.txt'))).toBe(true); // never reset out from under the re-appeared live worker
    expect(git(['rev-parse', 'HEAD'], dir)).not.toBe(git(['rev-parse', 'origin/main'], dir));
    expect(existsSync(leaseMarker(1))).toBe(false); // the claimed marker is handed back, never left stuck
    // Proves the SECOND gate read is the one that actually tripped, not merely that `claude` was called twice:
    // the FIRST gate read alone catching a live agent would ALSO leave every assertion above true, so only the
    // log-line suffix `cmdReclaim` adds EXCLUSIVELY on the re-check path (never on the initial gate) is unique
    // to `relive` actually firing.
    expect(r.err).toMatch(/re-checked under the hold/);
    // The counter file backs that up structurally: the fake reported LIVE only from call #2 onward, so KEPT
    // could only have come from a call at n>=2 — i.e. the re-check, never the first read (which always saw n=1,
    // "[]"). Belt-and-suspenders alongside the log-line assertion above, not a substitute for it.
    expect(Number(readFileSync(counterFile, 'utf8').trim())).toBeGreaterThanOrEqual(2);
  });
});

// #4139 — the operator override: an explicit, logged escape hatch past the preservation gate for a
// `finished-needs-review` lane a human has looked at, wired from operator-queue.mjs's LANE RECLAIM section.
describe('lane-pool reclaim --override (#4139)', () => {
  it('WITHOUT --override, unpreserved content still refuses exactly as before (no behavior change for the default path)', () => {
    expect(runPool(['acquire', '--lane=1', '--session=s', ...poolArgs()]).code).toBe(0);
    writeFileSync(join(lanePath(1), 'orphan.txt'), 'never pushed anywhere\n');
    expect(runPool(['release', '--lane=1', '--session=s', ...poolArgs()]).code).toBe(0);
    const r = runPool(['reclaim', '--lane=1', '--json', ...poolArgs()]);
    expect(JSON.parse(r.out).reclaimed).toBe(false);
    expect(existsSync(join(lanePath(1), 'orphan.txt'))).toBe(true);
  });

  it('WITH --override, the SAME unpreserved content is force-reclaimed — logged as an override, not silent', () => {
    expect(runPool(['acquire', '--lane=1', '--session=s', ...poolArgs()]).code).toBe(0);
    writeFileSync(join(lanePath(1), 'orphan.txt'), 'never pushed anywhere\n');
    expect(runPool(['release', '--lane=1', '--session=s', ...poolArgs()]).code).toBe(0);

    const r = runPool(['reclaim', '--lane=1', '--override', '--json', ...poolArgs()]);
    expect(r.code).toBe(0);
    const report = JSON.parse(r.out);
    expect(report.reclaimed).toBe(true);
    expect(report.override).toBe(true);
    expect(report.preserved).toBe(false); // the proof genuinely failed — override is what pushed it through
    expect(r.err).toMatch(/OVERRIDE/);
    expect(existsSync(join(lanePath(1), 'orphan.txt'))).toBe(false); // discarded — by explicit operator call
  });

  it('--override --dry-run still NEVER writes or resets — dry-run always wins over override', () => {
    expect(runPool(['acquire', '--lane=1', '--session=s', ...poolArgs()]).code).toBe(0);
    writeFileSync(join(lanePath(1), 'orphan.txt'), 'never pushed anywhere\n');
    expect(runPool(['release', '--lane=1', '--session=s', ...poolArgs()]).code).toBe(0);

    const r = runPool(['reclaim', '--lane=1', '--override', '--dry-run', '--json', ...poolArgs()]);
    expect(r.code).toBe(0);
    const report = JSON.parse(r.out);
    expect(report.wouldReclaim).toBe(true);
    expect(report.reclaimed).toBe(false);
    expect(report.override).toBe(true);
    expect(existsSync(join(lanePath(1), 'orphan.txt'))).toBe(true); // untouched
  });

  it('--override NEVER bypasses the live-lease guard — reuses that existing reclaim guard unchanged', () => {
    expect(runPool(['acquire', '--lane=1', '--session=s', ...poolArgs()]).code).toBe(0);
    const r = runPool(['reclaim', '--lane=1', '--override', '--json', ...poolArgs()]);
    expect(r.code).not.toBe(0);
    expect(r.err).toMatch(/held/i);
    expect(existsSync(leaseMarker(1))).toBe(true); // untouched — override never reaches a live lease
  });
});

// #xl5xhmj — every OTHER test in this file sets `WE_LANE_SALVAGE_QUIET_MIN=0` (see `beforeEach` above) so the
// quiet-period half of `laneLivenessGate` never blocks on the real 30-minute default — that default itself was
// otherwise NEVER exercised end to end through `cmdReclaim` (only via `lane-salvage.mjs`'s own pure-core math
// tests). This describe block runs `reclaim` with that env var deliberately UNSET, so `resolveSalvageQuietMs()`
// falls back to `DEFAULT_SALVAGE_QUIET_MIN` (30 minutes) exactly as the real, un-instrumented CLI does — the
// same path a live pool's periodic health-watch tick and an operator's own `reclaim --lane=N` both run.
describe('lane-pool reclaim — quiet period at the REAL 30-minute default (no env override)', () => {
  it('a lane pushed moments ago is KEPT — the real 30-minute default has not elapsed yet', () => {
    expect(runPool(['acquire', '--lane=1', '--session=s', ...poolArgs()]).code).toBe(0);
    const dir = lanePath(1);
    writeFileSync(join(dir, 'work.txt'), 'landed via PR\n');
    git(['add', 'work.txt'], dir);
    git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '--quiet', '-m', 'land work'], dir);
    git(['push', '--quiet', 'origin', 'HEAD:refs/heads/lane/9030-test'], dir);
    expect(runPool(['release', '--lane=1', '--session=s', ...poolArgs()]).code).toBe(0);

    const quietEnv = { ...env };
    delete quietEnv.WE_LANE_SALVAGE_QUIET_MIN;
    const r = runPoolWithEnv(['reclaim', '--lane=1', '--json', ...poolArgs()], quietEnv);
    expect(r.code).toBe(0);
    const report = JSON.parse(r.out);
    expect(report.reclaimed).toBe(false);
    expect(report.kept).toBe(true);
    expect(report.keptReason).toMatch(/quiet period/);
    expect(existsSync(join(dir, 'work.txt'))).toBe(true); // never reset while still inside the real quiet window
  });

  // NOTE ON METHOD: back-dates ONLY `.git/logs/HEAD`. `newestContentMtimeMs` deliberately never stats
  // `.git/index` at all (see that function's own docblock in `we:scripts/lib/lane-salvage.mjs`) — a plain,
  // read-only `git status` (the exact call `newestContentMtimeMs`'s own `dirtyPaths` makes, and ALSO the call
  // `laneReclaimPreservationProof`'s `gitStatusSummary` already made earlier in this same `cmdReclaim` run) can
  // itself REWRITE `.git/index` on disk — git's own "racy index" cache refresh — bumping its mtime to "now"
  // with no real content change. That race lives in git's own status call, not in any one function's read
  // order, so no reordering trick inside `newestContentMtimeMs` alone could have closed it; live-caught (~2 of
  // 3 runs) as this very test intermittently reading "0 min ago" purely from real elapsed time before the fix.
  it('the SAME lane, once genuinely quiet past the real 30-minute default, is reset normally', () => {
    expect(runPool(['acquire', '--lane=1', '--session=s', ...poolArgs()]).code).toBe(0);
    const dir = lanePath(1);
    writeFileSync(join(dir, 'work.txt'), 'landed via PR\n');
    git(['add', 'work.txt'], dir);
    git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '--quiet', '-m', 'land work'], dir);
    git(['push', '--quiet', 'origin', 'HEAD:refs/heads/lane/9031-test'], dir);
    expect(runPool(['release', '--lane=1', '--session=s', ...poolArgs()]).code).toBe(0);
    // Nothing is uncommitted, so `newestContentMtimeMs` reads only `.git/logs/HEAD` (see that function's own
    // docblock) — back-date it past the real 30-minute default to simulate a lane genuinely quiet that long,
    // without actually waiting 30 real minutes in this test.
    const old = new Date(Date.now() - 40 * 60_000);
    utimesSync(join(dir, '.git', 'logs', 'HEAD'), old, old);

    const quietEnv = { ...env };
    delete quietEnv.WE_LANE_SALVAGE_QUIET_MIN;
    const r = runPoolWithEnv(['reclaim', '--lane=1', '--json', ...poolArgs()], quietEnv);
    expect(r.code).toBe(0);
    const report = JSON.parse(r.out);
    expect(report.reclaimed).toBe(true);
    expect(existsSync(join(dir, 'work.txt'))).toBe(false);
    expect(git(['rev-parse', 'HEAD'], dir)).toBe(git(['rev-parse', 'origin/main'], dir));
  });
});
