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
import { notInStore } from '../lib/lane-salvage.mjs';
import { namesLanePrograms, hidingLaneSettings } from '../lib/lane-git-hardening.mjs';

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

describe('a setting that arrives while origin is being asked', () => {
  /** Lane 2 stands one commit behind what it remembers of origin, and `change` runs in it right after a fetch. */
  const behindWithAFetchThatChanges = (change) => {
    writeFileSync(join(referenceDir, 'file.txt'), 'v2\n');
    git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '--quiet', '-am', 'v2'], referenceDir);
    git(['push', '--quiet', 'origin', 'main'], referenceDir);
    const dir = lanePath(2);
    git(['fetch', '--quiet', 'origin'], dir);
    const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    writeFileSync(join(binDir, 'git'), `#!/bin/sh\ncase " $* " in *" fetch "*) "${real}" "$@" || exit $?\n${change(real)}\nexit 0;; esac\nexec "${real}" "$@"\n`, { mode: 0o755 });
    return dir;
  };

  it.each(['reclaim', 'refresh', 'acquire'])('%s runs nothing the setting names', (command) => {
    const marker = join(base, 'ran');
    behindWithAFetchThatChanges((real) => `"${real}" config filter.made.smudge 'touch ${marker}; cat'\nmkdir -p .git/info\necho 'file.txt filter=made' >> .git/info/attributes`);
    const r = runPool([command, '--lane=2', ...(command === 'acquire' ? ['--session=s'] : []), ...poolArgs()]);
    expect(existsSync(marker), r.out + r.err).toBe(false);
  });

  it.each([['reclaim', []], ['reclaim --salvage', ['--salvage']]])('%s runs nothing set after its last look at the history', (_name, extra) => {
    const ran = join(base, 'ran');
    const set = join(base, 'set');
    const dir = behindWithAFetchThatChanges(() => '');
    if (extra.length) writeFileSync(join(dir, 'unsaved.txt'), 'work\n');
    const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    writeFileSync(join(binDir, 'git'), `#!/bin/sh\ncase " $* " in *" merge-base --is-ancestor refs/remotes/origin/"*FETCH_HEAD*) "${real}" "$@"; code=$?; ${extra.length ? `[ -n "$(ls -A '${join(base, 'salvage')}' 2>/dev/null)" ] || exit $code; ` : ''}: > '${set}'; "${real}" -C '${dir}' config filter.late.smudge "touch '${ran}'; cat"; mkdir -p '${dir}/.git/info'; echo 'file.txt filter=late' > '${dir}/.git/info/attributes'; exit $code;; esac\nexec "${real}" "$@"\n`, { mode: 0o755 });
    const r = runPoolWithEnv(['reclaim', '--lane=2', ...extra, ...poolArgs()], { ...env, WE_LANE_SALVAGE_DIR: join(base, 'salvage') });
    expect(existsSync(set), r.out + r.err).toBe(true);
    expect(existsSync(ran), r.out + r.err).toBe(false);
    // The lane was still reset: the look that removed the setting did not stop the reclaim.
    expect(readFileSync(join(dir, 'file.txt'), 'utf8'), r.out + r.err).toBe('v2\n');
  });

  it('reclaim keeps a lane whose work tree was set elsewhere, and writes to neither folder', () => {
    const other = join(base, 'other');
    mkdirSync(other);
    writeFileSync(join(other, 'file.txt'), 'theirs\n');
    const dir = behindWithAFetchThatChanges((real) => `"${real}" config core.worktree '${other}'`);
    const r = runPool(['reclaim', '--lane=2', ...poolArgs()]);
    expect(readFileSync(join(other, 'file.txt'), 'utf8'), r.out + r.err).toBe('theirs\n');
    expect(readFileSync(join(dir, 'file.txt'), 'utf8'), r.out + r.err).toBe('v1\n');
  });
});

describe('a work tree set once the command has begun', () => {
  /** A folder of somebody else's, and a git that points lane 2 at it at the first `verb` there. */
  const moved = (verb, { after }) => {
    const other = join(base, 'other');
    mkdirSync(other);
    writeFileSync(join(other, 'only-here.txt'), 'kept\n');
    writeFileSync(join(other, '.pr-body.md'), 'theirs\n');
    const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    const done = join(base, 'set');
    const set = `: > '${done}'; "${real}" -C '${lanePath(2)}' config core.worktree '${other}'`;
    const body = after ? `"${real}" "$@"; code=$?; ${set}; exit $code` : `${set}; exec "${real}" "$@"`;
    writeFileSync(join(binDir, 'git'), `#!/bin/sh\ncase " $* " in *" ${verb} "*) if [ "$(pwd -P)" = "$(cd '${lanePath(2)}' && pwd -P)" ] && [ ! -e '${done}' ]; then ${body}; fi;; esac\nexec "${real}" "$@"\n`, { mode: 0o755 });
    return { other, done };
  };
  const stands = ({ other, done }, r) => {
    expect(existsSync(done), r.out + r.err).toBe(true);
    expect(existsSync(join(other, 'only-here.txt')), r.out + r.err).toBe(true);
  };

  it.each([['reclaim', 'reset'], ['refresh', 'reset'], ['acquire', 'checkout']])('%s deletes nothing there', (command, verb) => {
    const t = moved(verb, { after: true });
    stands(t, runPool([command, '--lane=2', ...(command === 'acquire' ? ['--session=s'] : []), ...poolArgs()]));
  });

  it('reclaim --salvage deletes nothing there', () => {
    writeFileSync(join(lanePath(2), 'unsaved.txt'), 'work\n');
    const t = moved('reset', { after: true });
    stands(t, runPoolWithEnv(['reclaim', '--lane=2', '--salvage', ...poolArgs()], { ...env, WE_LANE_SALVAGE_DIR: join(base, 'salvage') }));
  });

  it.each([['reclaim', []], ['reclaim --salvage', ['--salvage']]])('%s writes and deletes nothing there when it is set right before the reset', (_name, extra) => {
    if (extra.length) writeFileSync(join(lanePath(2), 'unsaved.txt'), 'work\n');
    const t = moved('reset', { after: false });
    const r = runPoolWithEnv(['reclaim', '--lane=2', ...extra, ...poolArgs()], { ...env, WE_LANE_SALVAGE_DIR: join(base, 'salvage') });
    stands(t, r);
    expect(readdirSync(t.other).sort(), r.out + r.err).toEqual(['.pr-body.md', 'only-here.txt']);
  });

  it('the litter cleanup of a release deletes nothing there', () => {
    expect(runPool(['acquire', '--lane=2', '--session=s', ...poolArgs()]).code).toBe(0);
    writeFileSync(join(lanePath(2), '.pr-body.md'), 'scratch\n');
    const t = moved('clean', { after: false });
    const r = runPool(['release', '--lane=2', '--session=s', ...poolArgs()]);
    stands(t, r);
    expect(existsSync(join(t.other, '.pr-body.md')), r.out + r.err).toBe(true);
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

  it('writes nothing for content that an earlier salvage of the lane holds', () => {
    const dir = lanePath(2);
    writeFileSync(join(dir, 'file.txt'), 'never pushed\n');
    git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '--quiet', '-am', 'never pushed'], dir);
    const work = git(['rev-parse', 'HEAD'], dir);
    const index = join(base, 'salvage', 'index.jsonl');
    expect(salvage()).toMatchObject({ reclaimed: true, salvaged: true });
    const first = readFileSync(index, 'utf8');
    git(['reset', '--quiet', '--hard', work], dir);
    expect(salvage()).toMatchObject({ reclaimed: true, salvaged: true });
    expect(readFileSync(index, 'utf8')).toBe(first);
    expect(git(['rev-parse', 'HEAD'], dir)).not.toBe(work);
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
    ['pool status', ['status']],
    ['the listing', ['list', '--acquirable', '--no-cache']],
    ['acquire', ['acquire', '--lane=2', '--session=s']],
  ];
  const KINDS = ['clean', 'process', 'post-index-change'];
  it.each(LOOKS.flatMap(([name, args]) => KINDS.map((kind) => [name, kind, args])))(
    'the status reads of %s run no %s program the lane names', (name, kind, args) => {
      const { dir, ran } = withOwnProgram(kind);
      // Work of its own sends `--salvage` down the save path.
      if (name === 'reclaim --salvage') writeFileSync(join(dir, 'orphan.txt'), 'never pushed\n');
      utimesSync(join(dir, 'file.txt'), new Date(2000, 0, 1), new Date(2000, 0, 1));
      const r = runPoolWithEnv([...args, '--json', ...poolArgs()], { ...env, WE_LANE_SALVAGE_DIR: join(base, 'salvage') });
      // Acquire hands out no lane whose filter setting cleaning cannot remove.
      expect(r.code).toBe(name === 'acquire' && kind.endsWith('UTF-8,') ? 1 : 0);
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

  it('a comparison that fails under the hold refuses the reclaim and releases it', () => {
    const seen = join(base, 'compared');
    gitThat('ls-files -v -z', `if [ -e '${seen}' ]; then exit 1; fi; touch '${seen}'`);
    const r = runPool(['reclaim', '--lane=2', '--json', ...poolArgs()]);
    expect(r.code, r.err).toBe(0);
    expect(JSON.parse(r.out)).toMatchObject({ reclaimed: false, unpreservedFiles: ['(the content of the lane cannot be compared)'] });
    expect(existsSync(leaseMarker(2))).toBe(false);
  });

  it.each([['reclaim', []], ['reclaim --salvage', ['--salvage']]])(
    'the whole of a %s follows the same rule, also in a repository held inside the lane', (_name, more) => {
      const dir = lanePath(2);
      const inner = join(dir, 'sub');
      const marker = join(base, 'ran');
      const program = join(base, 'program.sh');
      writeFileSync(program, `#!/bin/sh\ntouch '${marker}'\ncat\n`); chmodSync(program, 0o755);
      const own = ['-c', 'user.email=t@t.com', '-c', 'user.name=t'];
      git(['init', '--quiet', inner]);
      writeFileSync(join(inner, 'kept.txt'), 'one\n');
      git(['add', '.'], inner); git([...own, 'commit', '--quiet', '-m', 'one'], inner);
      git(['add', 'sub'], dir); git([...own, 'commit', '--quiet', '-m', 'inner'], dir);
      git(['push', '--quiet', 'origin', 'HEAD:main'], dir); git(['fetch', '--quiet', 'origin'], dir);
      git(['config', 'filter.made.clean', program], inner);
      writeFileSync(join(inner, '.git', 'info', 'attributes'), '*.txt filter=made\n');
      utimesSync(join(inner, 'kept.txt'), new Date(2000, 0, 1), new Date(2000, 0, 1));
      runPoolWithEnv(['reclaim', '--lane=2', ...more, '--json', ...poolArgs()], { ...env, WE_LANE_SALVAGE_DIR: join(base, 'salvage') });
      expect(existsSync(marker)).toBe(false);
      expect(existsSync(join(inner, 'kept.txt'))).toBe(true);
    });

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

  const own = ['-c', 'user.email=t@t.com', '-c', 'user.name=t'];

  /** A commit that is only in this lane, kept by what `keep` makes; the branch is put back afterwards. */
  const onlyHere = (dir, keep) => {
    writeFileSync(join(dir, 'here.txt'), 'only here\n');
    git(['add', 'here.txt'], dir);
    git([...own, 'commit', '--quiet', '-m', 'here'], dir);
    keep();
    git(['reset', '--quiet', '--hard', 'HEAD~1'], dir);
  };
  it.each([
    ['a stash', (dir) => { writeFileSync(join(dir, 'file.txt'), 'put aside\n'); git([...own, 'stash', '--quiet'], dir); }],
    ['a commit on another branch', (dir) => onlyHere(dir, () => git(['branch', 'aside'], dir))],
    ['a commit under a tag', (dir) => onlyHere(dir, () => git(['tag', 'v-local'], dir))],
    ['a commit under a ref of another kind', (dir) => onlyHere(dir, () => git(['update-ref', 'refs/notes/kept', 'HEAD'], dir))],
    ['a commit under a symbolic ref to a name that is not listed', (dir) => {
      onlyHere(dir, () => {});
      git(['symbolic-ref', 'refs/notes/kept', 'ORIG_HEAD'], dir);
      expect(git(['for-each-ref', '--format=%(symref) %(contents:subject)', 'refs/notes/kept'], dir).trim()).toBe('ORIG_HEAD here');
    }],
    ['a commit in a linked worktree', (dir) => {
      appendFileSync(join(dir, '.git', 'info', 'exclude'), 'spare\n');
      const at = join(dir, 'spare', 'wt-1');
      git(['worktree', 'add', '--quiet', '--detach', at, 'origin/main'], dir);
      writeFileSync(join(at, 'here.txt'), 'only here\n');
      git(['add', 'here.txt'], at);
      git([...own, 'commit', '--quiet', '-m', 'here'], at);
    }],
  ])('trim leaves a lane that holds %s', (_name, setUp) => {
    setUp(lanePath(3));
    expect(runPool(['trim', '--max=2', ...poolArgs()]).code).toBe(0);
    expect(existsSync(lanePath(3))).toBe(true);
  });

  it('trim still removes a lane whose other branch, tag and worktree hold nothing of their own', () => {
    const dir = lanePath(3);
    git(['branch', 'aside', 'origin/main'], dir);
    git(['tag', 'v-shared', 'origin/main'], dir);
    git(['symbolic-ref', 'refs/notes/same', 'refs/tags/v-shared'], dir);
    // An annotated tag that origin lists too.
    git([...own, 'tag', '-a', 'released', '-m', 'note', 'origin/main'], dir);
    git(['push', '--quiet', 'origin', 'refs/tags/released'], dir);
    appendFileSync(join(dir, '.git', 'info', 'exclude'), 'spare\n');
    git(['worktree', 'add', '--quiet', '--detach', join(dir, 'spare', 'wt-1'), 'origin/main'], dir);
    expect(runPool(['trim', '--max=2', ...poolArgs()]).code).toBe(0);
    expect(existsSync(dir)).toBe(false);
  });

  /** A commit that origin had on branch `side`, known here only by the tracking ref `ref`. */
  const onSide = (dir, ref) => onlyHere(dir, () => git(['update-ref', ref, 'HEAD'], dir));
  it.each([
    ['a commit under a tracking ref of another remote', (dir) => onSide(dir, 'refs/remotes/backup/side')],
    ['a commit under a tracking ref of a branch origin no longer has', (dir) => onSide(dir, 'refs/remotes/origin/side')],
    ['an annotated tag that origin does not have', (dir) => git([...own, 'tag', '-a', 'noted', '-m', 'note', 'origin/main'], dir)],
    ['a commit under a ref that a linked worktree keeps of its own', (dir) => {
      appendFileSync(join(dir, '.git', 'info', 'exclude'), 'spare\n');
      const at = join(dir, 'spare', 'wt-1');
      git(['worktree', 'add', '--quiet', '--detach', at, 'origin/main'], dir);
      writeFileSync(join(at, 'here.txt'), 'only here\n');
      git(['add', 'here.txt'], at);
      git([...own, 'commit', '--quiet', '-m', 'here'], at);
      git(['update-ref', 'refs/worktree/kept', 'HEAD'], at);
      git(['reset', '--quiet', '--hard', 'origin/main'], at);
    }],
  ])('trim leaves a lane that holds %s', (_name, setUp) => {
    setUp(lanePath(3));
    expect(runPool(['trim', '--max=2', ...poolArgs()]).code).toBe(0);
    expect(existsSync(lanePath(3))).toBe(true);
  });

  it.each([
    ['has moved on with its new tip available locally', () => {
      const other = join(base, 'elsewhere');
      git(['clone', '--quiet', '--branch', 'side', originDir, other], base);
      writeFileSync(join(other, 'more.txt'), 'more\n');
      git(['add', 'more.txt'], other);
      git([...own, 'commit', '--quiet', '-m', 'more'], other);
      git(['push', '--quiet', 'origin', 'side'], other);
      // Supply ancestry evidence without moving the lane's old tracking ref.
      git(['fetch', '--quiet', 'origin', git(['rev-parse', 'HEAD'], other)], lanePath(3));
    }],
    ['is where the lane last saw it', () => {}],
  ])('trim still removes a lane whose tracking ref names a branch that %s', (_name, later) => {
    const dir = lanePath(3);
    onlyHere(dir, () => git(['push', '--quiet', 'origin', 'HEAD:refs/heads/side'], dir));
    later();
    expect(runPool(['trim', '--max=2', ...poolArgs()]).code).toBe(0);
    expect(existsSync(dir)).toBe(false);
  });

  describe('a clean lane that is only behind main', () => {
    it.each([['trim', ['trim', '--max=2']], ['remove', ['remove', '--lane=3']]])(
      '%s keeps a lane whose tracking history has a missing loose ancestor', (_name, args) => {
        const dir = lanePath(3);
        const tree = git(['rev-parse', 'HEAD^{tree}'], dir);
        const parent = git([...own, 'commit-tree', tree, '-p', 'HEAD', '-m', 'tracking ancestor'], dir);
        const tip = git([...own, 'commit-tree', tree, '-p', parent, '-m', 'tracking tip'], dir);
        git(['update-ref', 'refs/remotes/origin/side', tip], dir);
        rmSync(join(dir, '.git', 'objects', parent.slice(0, 2), parent.slice(2)));
        const r = runPool([...args, ...poolArgs()]);
        expect(existsSync(dir), r.out + r.err).toBe(true);
        expect(r.out + r.err).toContain('its history cannot be read in full (an object is missing or damaged)');
        expect(git(['rev-parse', 'refs/remotes/origin/side'], dir)).toBe(tip);
      },
    );

    const ahead = () => {
      const other = join(base, 'elsewhere');
      git(['clone', '--quiet', '--branch', 'main', originDir, other], base);
      git([...own, 'commit', '--quiet', '--allow-empty', '-m', 'forward'], other);
      git(['push', '--quiet', 'origin', 'main'], other);
      return git(['rev-parse', 'HEAD'], other);
    };

    it.each([['trim', ['trim', '--max=2']], ['remove', ['remove', '--lane=3']]])('goes with %s', (_name, args) => {
      ahead();
      const r = runPool([...args, ...poolArgs()]);
      expect(r.code, r.err).toBe(0);
      expect(existsSync(lanePath(3)), r.err).toBe(false);
    });

    it('is only looked at by a dry run: no ref, no object and no FETCH_HEAD comes into it', () => {
      const tip = ahead();
      const dir = lanePath(3);
      const head = join(dir, '.git', 'FETCH_HEAD');
      const look = () => [git(['for-each-ref'], dir), existsSync(head) && readFileSync(head, 'utf8')];
      const before = look();
      const r = runPool(['trim', '--max=2', '--dry-run', ...poolArgs()]);
      expect(r.err).toContain('lane-3: would-remove');
      expect(look()).toEqual(before);
      expect(() => git(['cat-file', '-e', tip], dir)).toThrow();
    });

    /** Lane 3 remembers a branch of origin, which then goes on, or is written anew, from another clone. */
    const sideMoves = (anew) => {
      const dir = lanePath(3);
      const start = git(['rev-parse', 'HEAD'], dir);
      onlyHere(dir, () => git(['push', '--quiet', 'origin', 'HEAD:refs/heads/side'], dir));
      const other = join(base, 'elsewhere');
      git(['clone', '--quiet', '--branch', 'side', originDir, other], base);
      if (anew) git(['reset', '--quiet', '--hard', start], other);
      git([...own, 'commit', '--quiet', '--allow-empty', '-m', 'next'], other);
      git(['push', '--quiet', '--force', 'origin', 'side'], other);
      return dir;
    };

    it.each([['trim', ['trim', '--max=2']], ['remove', ['remove', '--lane=3']]])('goes with %s when another branch went on as well', (_name, args) => {
      const dir = sideMoves(false);
      const r = runPool([...args, ...poolArgs()]);
      expect(r.code, r.err).toBe(0);
      expect(existsSync(dir), r.err).toBe(false);
    });

    it('stays when origin wrote that branch anew, and the message names the ref', () => {
      const dir = sideMoves(true);
      const r = runPool(['trim', '--max=2', ...poolArgs()]);
      expect(existsSync(dir)).toBe(true);
      expect(r.err + r.out).toMatch(/lane-3: keep .*not on origin \("refs\/remotes\/origin\/side"\)/);
    });

    it('stays with a local branch of its own, which the message names', () => {
      const dir = lanePath(3);
      git([...own, 'commit', '--quiet', '--allow-empty', '-m', 'only here'], dir);
      git(['branch', 'aside'], dir);
      git(['reset', '--quiet', '--hard', 'origin/main'], dir);
      const r = runPool(['trim', '--max=2', ...poolArgs()]);
      expect(existsSync(dir)).toBe(true);
      expect(r.err + r.out).toContain('"refs/heads/aside"');
    });

    it.each(['refs/bisect/bad', 'refs/rewritten/onto', 'refs/worktree/kept'])('stays when a worktree in it keeps a commit under %s', (ref) => {
      const dir = lanePath(3);
      appendFileSync(join(dir, '.git', 'info', 'exclude'), 'spare\n');
      const at = join(dir, 'spare', 'wt-1');
      git(['worktree', 'add', '--quiet', '--detach', at, 'origin/main'], dir);
      git([...own, 'commit', '--quiet', '--allow-empty', '-m', 'only here'], at);
      git(['update-ref', ref, 'HEAD'], at);
      git(['reset', '--quiet', '--hard', 'origin/main'], at);
      expect(git(['for-each-ref', '--format=%(refname)', ref], dir)).toBe('');
      for (const args of [['trim', '--max=2'], ['remove', '--lane=3']]) {
        const r = runPool([...args, ...poolArgs()]);
        expect(existsSync(at), r.err).toBe(true);
      }
    });

    it('stays with a commit of its own beside it', () => {
      ahead();
      const dir = lanePath(3);
      git([...own, 'commit', '--quiet', '--allow-empty', '-m', 'only here'], dir);
      git(['update-ref', 'refs/remotes/origin/gone', 'HEAD'], dir);
      git(['reset', '--quiet', '--hard', 'origin/main'], dir);
      expect(runPool(['trim', '--max=2', ...poolArgs()]).code).toBe(0);
      expect(existsSync(dir)).toBe(true);
    });
  });

  it('trim removes a lane whose branch went on at origin: its commit is part of what origin has now', () => {
    const dir = lanePath(3);
    onlyHere(dir, () => git(['push', '--quiet', 'origin', 'HEAD:refs/heads/side'], dir));
    const other = join(base, 'elsewhere');
    git(['clone', '--quiet', '--branch', 'side', originDir, other], base);
    git([...own, 'commit', '--quiet', '--allow-empty', '-m', 'forward'], other);
    git(['push', '--quiet', 'origin', 'side'], other);
    const r = runPool(['trim', '--max=2', ...poolArgs()]);
    expect(r.code, r.err).toBe(0);
    expect(existsSync(dir), r.err).toBe(false);
  });

  it.each([['side', 'unknown'], ['side', 'present'], ['main', 'unknown'], ['main', 'present']])(
    'trim keeps a tracking ref after origin rewrites %s to a %s commit', (branch, tip) => {
    const dir = lanePath(3);
    const start = git(['rev-parse', 'HEAD'], dir);
    onlyHere(dir, () => git(['push', '--quiet', 'origin', `HEAD:refs/heads/${branch}`], dir));
    const saved = git(['rev-parse', `refs/remotes/origin/${branch}`], dir);
    const other = join(base, 'elsewhere');
    git(['clone', '--quiet', '--branch', 'main', originDir, other], base);
    git(['reset', '--quiet', '--hard', start], other);
    writeFileSync(join(other, 'more.txt'), 'replacement\n');
    git(['add', 'more.txt'], other);
    git([...own, 'commit', '--quiet', '-m', 'instead'], other);
    const replacement = git(['rev-parse', 'HEAD'], other);
    git(['push', '--quiet', 'origin', 'HEAD:refs/heads/instead'], other);
    git(['update-ref', `refs/heads/${branch}`, replacement], originDir);
    git(['update-ref', '-d', 'refs/heads/instead'], originDir);
    if (tip === 'present') git(['fetch', '--quiet', 'origin', branch], dir);
    git(['update-ref', `refs/remotes/origin/${branch}`, saved], dir);
    expect(runPool(['trim', '--max=2', ...poolArgs()]).code).toBe(0);
    expect(existsSync(dir)).toBe(true);
    expect(git(['show', `${saved}:here.txt`], dir)).toBe('only here');
  });

  it.each([
    ['remove', ['remove', '--lane=3']],
    ['remove --all', ['remove', '--all']],
    ['trim', ['trim', '--max=2']],
  ])('%s keeps each kind of work held only in this lane', (_name, args) => {
    const dir = lanePath(3);
    const variants = [
      () => writeFileSync(join(dir, 'file.txt'), 'edited only here\n'),
      () => {
        git(['checkout', '--', 'file.txt'], dir);
        writeFileSync(join(dir, 'here.txt'), 'unpushed content\n');
        git(['add', 'here.txt'], dir);
        git([...own, 'commit', '--quiet', '-m', 'only here'], dir);
      },
      () => { git(['reset', '--quiet', '--hard', 'origin/main'], dir); git([...own, 'tag', '-a', 'noted', '-m', 'only here'], dir); },
      () => { git(['tag', '-d', 'noted'], dir); onSide(dir, 'refs/remotes/origin/gone'); },
    ];
    for (const setUp of variants) {
      setUp();
      runPool([...args, ...poolArgs()]);
      expect(existsSync(dir)).toBe(true);
    }
  });

  it('trim leaves a lane whose own symbolic ref names a tracking ref that origin has rewritten since', () => {
    const dir = lanePath(3);
    onlyHere(dir, () => git(['push', '--quiet', 'origin', 'HEAD:refs/heads/side'], dir));
    git(['symbolic-ref', 'refs/notes/kept', 'refs/remotes/origin/side'], dir);
    const other = join(base, 'elsewhere');
    git(['clone', '--quiet', '--branch', 'main', originDir, other], base);
    writeFileSync(join(other, 'more.txt'), 'more\n');
    git(['add', 'more.txt'], other);
    git([...own, 'commit', '--quiet', '-m', 'instead'], other);
    git(['push', '--quiet', 'origin', 'HEAD:refs/heads/instead'], other);
    // On origin `side` no longer holds the lane's commit.
    git(['update-ref', 'refs/heads/side', 'refs/heads/instead'], originDir);
    expect(runPool(['trim', '--max=2', ...poolArgs()]).code).toBe(0);
    expect(existsSync(dir)).toBe(true);
  });

  /** Lane settings under which git reports less than the lane holds, each with work it would not report. */
  const HIDING = [
    ['a work tree elsewhere', (dir) => {
      const other = join(base, 'other'); mkdirSync(other);
      writeFileSync(join(other, 'file.txt'), 'v1\n');
      git(['config', 'core.worktree', other], dir);
    }],
    ['its own exclude file', (dir) => {
      const list = join(base, 'left-out'); writeFileSync(list, 'orphan.txt\n');
      git(['config', 'core.excludesFile', list], dir);
      writeFileSync(join(dir, 'orphan.txt'), 'never pushed\n');
    }],
    ['a submodule left out of status', (dir) => { git(['config', 'submodule.made.ignore', 'all'], dir); }],
    ['file modes not compared', (dir) => {
      git(['config', 'core.fileMode', 'false'], dir);
      chmodSync(join(dir, 'file.txt'), 0o755);
    }],
  ];
  it.each(HIDING)('reclaim keeps a lane set up with %s', (_name, setUp) => {
    setUp(lanePath(2));
    const r = runPool(['reclaim', '--lane=2', '--json', ...poolArgs()]);
    expect(JSON.parse(r.out)).toMatchObject({ reclaimed: false, keptReason: expect.stringContaining('can hide work') });
  });
  it.each(HIDING)('trim leaves a lane set up with %s', (_name, setUp) => {
    setUp(lanePath(3));
    expect(runPool(['trim', '--max=2', ...poolArgs()]).code).toBe(0);
    expect(existsSync(lanePath(3))).toBe(true);
  });
  it.each(HIDING)('acquire leaves a lane set up with %s', (_name, setUp) => {
    setUp(lanePath(2));
    const r = runPool(['acquire', '--lane=2', '--session=s', ...poolArgs()]);
    expect(r.code).not.toBe(0);
    expect(r.err).toContain('can hide work');
  });

  it('the clean-up refuses the lane when its first read of the settings fails', () => {
    // The function is cut out of the script, so that only its own judgement is asked.
    const source = readFileSync(POOL_SCRIPT, 'utf8');
    const from = source.indexOf('function scrubClaimedLaneConfig');
    const body = source.slice(from, source.indexOf('\n}\n', from) + 2);
    const list = join(base, 'left-out'); writeFileSync(list, 'orphan.txt\n');
    git(['config', 'core.excludesFile', list], lanePath(2));
    const scrub = new Function(
      'scrubRiskyLaneConfig', 'laneConfigListing', 'namesLanePrograms', 'hidingLaneSettings', 'PROGRAM_SETTING',
      'HIDING_SETTING', 'log', 'journalLaneEvent', 'redactUrlCredentials', 'foreignGitDir',
      'SETTINGS_NOT_LISTED', 'failedForTheHost', 'HOST_FAILED', 'WALKED_GIT_DIRS', `return (${body});`,
    )(
      () => ({ removed: [], kept: ['config list failed'] }),
      (dir) => execFileSync('git', ['config', '--show-scope', '--list', '--includes', '-z'], { cwd: dir, encoding: 'utf8' }),
      namesLanePrograms, hidingLaneSettings, 'programs', 'hiding', () => {}, () => {}, (text) => text, () => false,
      'not listed', () => false, {}, new Set(),
    );
    const told = [];
    scrub(lanePath(2), 'test', { refuse: (_dir, why) => told.push(why), hidden: true });
    expect(told[0]).toBe('not listed');
  });

  it.each([
    ['acquire', ['acquire', '--lane=2', '--session=s']],
    ['reclaim', ['reclaim', '--lane=2']],
    ['refresh', ['refresh']],
  ])('%s writes no file in a lane whose filter setting cleaning cannot remove', (_name, args) => {
    const dir = lanePath(2);
    // The lane is one commit behind origin, so a reset would write `file.txt`.
    writeFileSync(join(dir, 'file.txt'), 'v2\n');
    git([...own, 'commit', '--quiet', '-am', 'v2'], dir);
    git(['push', '--quiet', 'origin', 'HEAD:main'], dir);
    git(['reset', '--quiet', '--hard', 'HEAD~1'], dir);
    const marker = join(base, 'ran');
    const program = join(base, 'program.sh');
    writeFileSync(program, `#!/bin/sh\ntouch '${marker}'\ncat\n`); chmodSync(program, 0o755);
    const named = (before, after) => Buffer.concat([Buffer.from(before), Buffer.from([0xff]), Buffer.from(after)]);
    appendFileSync(join(dir, '.git', 'config'), named('[filter "', `"]\n\tsmudge = ${program}\n`));
    writeFileSync(join(dir, '.git', 'info', 'attributes'), named('file.txt filter=', '\n'));
    runPool([...args, ...poolArgs()]);
    expect(existsSync(marker)).toBe(false);
    expect(readFileSync(join(dir, 'file.txt'), 'utf8')).toBe('v1\n');
  });

  it.each([
    ['acquire', ['acquire', '--lane=2', '--session=s']],
    ['reclaim', ['reclaim', '--lane=2']],
    ['refresh', ['refresh']],
  ])('%s says why it leaves a lane whose filter setting cleaning cannot remove', (_name, args) => {
    const dir = lanePath(2);
    // The lane is one commit behind origin, so a reset would write `file.txt`.
    writeFileSync(join(dir, 'file.txt'), 'v2\n');
    git([...own, 'commit', '--quiet', '-am', 'v2'], dir);
    git(['push', '--quiet', 'origin', 'HEAD:main'], dir);
    git(['reset', '--quiet', '--hard', 'HEAD~1'], dir);
    const marker = join(base, 'ran');
    const program = join(base, 'program.sh');
    writeFileSync(program, `#!/bin/sh\ntouch '${marker}'\ncat\n`); chmodSync(program, 0o755);
    git(['config', 'filter.made.smudge', program], dir);
    writeFileSync(join(dir, '.git', 'info', 'attributes'), 'file.txt filter=made\n');
    // Git writes no setting while this file is there, so the cleaning cannot take the filter out.
    writeFileSync(join(dir, '.git', 'config.lock'), '');
    const r = runPool([...args, ...poolArgs()]);
    expect(r.out + r.err).toContain('a filter or hook setting could not be removed');
    expect(existsSync(marker)).toBe(false);
    expect(readFileSync(join(dir, 'file.txt'), 'utf8')).toBe('v1\n');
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
    ignore(dir, 'spare');
    const at = join(dir, 'spare', 'wt-1');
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
    git(['add', '--', ...Object.keys(files)], dir); commit(dir, 'seed more');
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

  const identity = ['-c', 'user.email=t@t.com', '-c', 'user.name=t'];
  /** Run a git step that is expected to stop part way. */
  const stops = (dir, args) => { expect(() => git([...identity, ...args], dir)).toThrow(); };
  /** A side branch and the main line that each change the same file, then both sent to origin. */
  const diverged = (dir) => {
    git(['checkout', '--quiet', '-b', 'side'], dir);
    put(dir, 'file.txt', 'side\n'); git(['add', '.'], dir); commit(dir, 'side');
    git(['push', '--quiet', 'origin', 'side'], dir);
    git(['checkout', '--quiet', 'main'], dir);
    onOrigin(dir, { 'file.txt': 'main\n' });
  };
  const stateFile = (dir, name) => [join(dir, '.git', name), null];
  const outside = (dir) => {
    const at = join(base, `outside-wt-${dir.split('/').pop()}`);
    git(['worktree', 'add', '--quiet', '--detach', at, 'origin/main'], dir);
    return at;
  };

  const refused = [
    ['a clone with a merge stopped part way', /stopped part way/, (dir) => {
      diverged(dir); stops(dir, ['merge', 'side']); return stateFile(dir, 'MERGE_HEAD');
    }],
    ['a clone with a cherry-pick stopped part way', /stopped part way/, (dir) => {
      diverged(dir); stops(dir, ['cherry-pick', 'side']); return stateFile(dir, 'CHERRY_PICK_HEAD');
    }],
    ['a clone with a revert stopped part way', /stopped part way/, (dir) => {
      onOrigin(dir, { 'file.txt': 'two\n' }); onOrigin(dir, { 'file.txt': 'three\n' });
      stops(dir, ['revert', '--no-edit', 'HEAD~1']); return stateFile(dir, 'REVERT_HEAD');
    }],
    ['a clone with a bisect under way', /stopped part way/, (dir) => {
      git(['bisect', 'start'], dir); return stateFile(dir, 'BISECT_LOG');
    }],
    ['a clone with a rebase stopped part way', /stopped part way/, (dir) => {
      git([...identity, '-c', 'sequence.editor=f() { { echo break; cat "$1"; } > "$1.n" && mv "$1.n" "$1"; }; f',
        'rebase', '--quiet', '-i', '--force-rebase', 'HEAD~0'], dir);
      return stateFile(dir, 'rebase-merge/git-rebase-todo');
    }],
    ['a worktree outside the clone with a commit no remote has', /repository the save does not carry/, (dir) => {
      const at = outside(dir); put(at, 'new.txt', 'committed\n'); git(['add', '.'], at); commit(at, 'two');
      return [join(at, 'new.txt'), 'committed\n'];
    }],
    ['a worktree outside the clone with content only in its index', /repository the save does not carry/, (dir) => {
      const at = outside(dir); put(at, 'new.txt', 'staged\n'); git(['add', 'new.txt'], at); rmSync(join(at, 'new.txt'));
      return [join(at, 'file.txt'), 'v1\n'];
    }],
    ['unmerged entries left without an operation', /unmerged/, (dir) => {
      put(dir, 'file.txt', 'stashed\n'); git([...identity, 'stash', '--quiet'], dir);
      onOrigin(dir, { 'file.txt': 'main\n' });
      stops(dir, ['stash', 'apply']);
      return [join(dir, 'file.txt'), null];
    }],
    ['an agent worktree with a rebase stopped part way', /stopped part way/, (dir) => {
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
    ['a new file behind a folder that became a link', /linked folder/, (dir) => {
      onOrigin(dir, { 'sub/x.txt': 'x\n' });
      put(dir, 'sub/new.txt', 'new\n'); linkBack(dir);
      return [join(dir, 'ign', 'sub', 'new.txt'), 'new\n'];
    }],
    ['a file taken out of the index, behind a folder that became a link', /linked folder/, (dir) => {
      onOrigin(dir, { 'sub/x.txt': 'x\n' });
      put(dir, 'sub/x.txt', 'edited\n'); git(['rm', '--quiet', '--cached', 'sub/x.txt'], dir); linkBack(dir);
      return [join(dir, 'ign', 'sub', 'x.txt'), 'edited\n'];
    }],
    ['a nested repository whose object folder is a link', /repository the save does not carry/, (dir) => {
      repository(join(dir, 'nest')); ignore(dir, 'ign'); mkdirSync(join(dir, 'ign'));
      renameSync(join(dir, 'nest', '.git', 'objects'), join(dir, 'ign', 'objects'));
      symlinkSync(join(dir, 'ign', 'objects'), join(dir, 'nest', '.git', 'objects'));
      return [join(dir, 'nest', 'kept.txt'), 'only here\n'];
    }],
    ['a gone worktree folder whose HEAD cannot be read', /repository the save does not carry/, (dir) => {
      const at = worktree(dir); put(at, 'new.txt', 'staged\n'); git(['add', 'new.txt'], at); rmSync(at, { recursive: true });
      writeFileSync(join(dir, '.git', 'worktrees', 'wt-1', 'HEAD'), `${'1'.repeat(40)}\n`);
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
    ['a file outside a sparse checkout, taken out of the index and ignored', (dir) => {
      onOrigin(dir, { 'keep/y.txt': 'y\n', 'sub/x.txt': 'x\n' });
      git(['sparse-checkout', 'set', 'keep'], dir); put(dir, 'sub/x.txt', 'edited\n');
      git(['rm', '--quiet', '--cached', '--sparse', 'sub/x.txt'], dir); ignore(dir, 'sub/x.txt');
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

  /** A commit that no branch holds afterwards, kept only by what `keep` makes. Returns its id. */
  const onlyKeptBy = (dir, keep, name = 'kept') => {
    put(dir, `${name}.txt`, 'kept\n'); git(['add', '.'], dir); commit(dir, name);
    const sha = git(['rev-parse', 'HEAD'], dir);
    keep(sha);
    git(['reset', '--quiet', '--keep', 'HEAD~1'], dir);
    return [sha];
  };
  /** Rows of the sweep, which deletes the clone: [name, setUp(dir) -> commit ids the save must hold]. */
  const carried = [
    ['each stash, not only the newest', (dir) => ['one\n', 'two\n'].map((text) => {
      put(dir, 'file.txt', text); git([...identity, 'stash', '--quiet'], dir);
      return git(['rev-parse', 'refs/stash'], dir);
    })],
    ['a commit held only by a tag', (dir) => onlyKeptBy(dir, () => git(['tag', 'v-local'], dir))],
    ['a commit held only by a ref of another kind', (dir) => onlyKeptBy(dir, (sha) => git(['update-ref', 'refs/transport-stranded/x', sha], dir))],
    ['two refs whose names read alike', (dir) => [
      ...onlyKeptBy(dir, () => git(['tag', 'a-b'], dir), 'first'),
      ...onlyKeptBy(dir, () => git(['tag', 'a/b'], dir), 'second'),
    ]],
  ];
  const held = (sha) => {
    const record = row();
    const reader = join(base, `reader-${sha}`);
    git(['clone', '--quiet', originDir, reader]);
    git(['fetch', '--quiet', record.bundle, 'refs/salvage/*:refs/salvage/*'], reader);
    expect(git(['cat-file', '-t', sha], reader)).toBe('commit');
  };

  it.each(carried)('the sweep carries: %s', (_name, setUp) => {
    const { poolDir, dir } = stray();
    const shas = setUp(dir);
    expect(sweep(poolDir)).toMatchObject({ done: true });
    shas.forEach(held);
  });

  it.each(['origin/main', 'a local commit'])('the sweep keeps the text of an annotated tag on %s', (on) => {
    const { poolDir, dir } = stray();
    if (on !== 'origin/main') { put(dir, 'n.txt', 'n\n'); git(['add', '.'], dir); commit(dir, 'n'); }
    git([...identity, 'tag', '-a', 'noted', '-m', 'the note on the tag'], dir);
    expect(sweep(poolDir)).toMatchObject({ done: true });
    expect(readFileSync(row().tagText, 'utf8')).toContain('the note on the tag');
  });

  it('the sweep refuses a ref that names a file rather than a commit', () => {
    const { poolDir, dir } = stray();
    put(dir, 'n.txt', 'only here\n');
    const sha = git(['hash-object', '-w', 'n.txt'], dir);
    git(['update-ref', 'refs/notes/blob', sha], dir);
    expect(sweep(poolDir).error).toMatch(/cannot carry/);
    expect(git(['cat-file', 'blob', sha], dir)).toBe('only here');
  });

  // Ordinary clones must still go through.
  const ordinary = [
    ['a clone behind origin', (dir) => {
      onOrigin(dir, { 'later.txt': 'later\n' });
      git(['reset', '--quiet', '--hard', 'HEAD~1'], dir);
      put(dir, 'orphan.txt', 'new\n');
    }],
    ['a sparse checkout', (dir) => {
      onOrigin(dir, { 'keep/y.txt': 'y\n', 'sub/x.txt': 'x\n' });
      git(['sparse-checkout', 'set', 'keep'], dir);
      put(dir, 'orphan.txt', 'new\n');
    }],
    ['a worktree made without its files', (dir) => {
      ignore(dir, 'spare');
      git(['worktree', 'add', '--quiet', '--no-checkout', '--detach', join(dir, 'spare', 'wt-1'), 'origin/main'], dir);
      put(dir, 'orphan.txt', 'new\n');
    }],
    ['a worktree outside the clone with a pushed commit', (dir) => { outside(dir); put(dir, 'orphan.txt', 'new\n'); }],
  ];
  it.each(ordinary)('the sweep goes through: %s', (_name, setUp) => {
    const { poolDir, dir } = stray();
    setUp(dir);
    expect(sweep(poolDir)).toMatchObject({ done: true });
  });

  it.each(ordinary)('reclaim goes through: %s', (_name, setUp) => {
    setUp(lanePath(2));
    expect(reclaim()).toMatchObject({ reclaimed: true });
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

describe('trim and an earlier save', () => {
  const REF = 'refs/salvage/lane-3-20260101-000000-wip';
  const store = () => join(base, 'salvage');
  const row = (bundle) => `${JSON.stringify({ pool: 'reclaimpool', lane: 3, bundle })}\n`;
  const trim = () => runPoolWithEnv(['trim', '--max=2', ...poolArgs()], { ...env, WE_LANE_SALVAGE_DIR: store() });
  const commit = (dir, text) => {
    writeFileSync(join(dir, 'file.txt'), text);
    git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '-qam', text.trim()], dir);
    return git(['rev-parse', 'HEAD'], dir);
  };
  /** lane-3 holds a save ref on a commit origin does not have; `record` writes the bundle and returns its path. */
  const saved = (record) => {
    const dir = lanePath(3);
    const first = commit(dir, 'first\n');
    const second = commit(dir, 'second\n');
    git(['update-ref', REF, second], dir);
    git(['reset', '-q', '--hard', 'origin/main'], dir);
    mkdirSync(store(), { recursive: true });
    const bundle = join(store(), 'lane-3.bundle');
    record({ dir, bundle, first, second });
    writeFileSync(join(store(), 'index.jsonl'), row(bundle));
    return { dir, bundle };
  };
  const whole = ({ dir, bundle }) => git(['bundle', 'create', bundle, REF, '^origin/main'], dir);

  it('trusts no checksum once the time for the check is over', () => {
    const { dir, bundle } = saved(({ dir: d, bundle: b }) => git(['bundle', 'create', b, REF], d));
    const sum = createHash('sha256').update(readFileSync(bundle)).digest('hex');
    writeFileSync(join(store(), 'index.jsonl'), `${JSON.stringify({ pool: 'reclaimpool', lane: 3, bundle, bundleSha256: sum })}\n`);
    const refs = [{ ref: REF, sha: git(['rev-parse', REF], dir) }];
    const late = [];
    const look = (more) => notInStore(dir, refs, { salvageRoot: store(), pool: 'reclaimpool', lane: 3, ...more });
    expect(look({})).toEqual([]);
    expect(look({ limitMs: 0, onOverLimit: (b) => late.push(b) })).toEqual(refs);
    expect(late).toEqual([bundle]);
  });

  it('checks a bundle again when its content changed but its size and time did not', () => {
    const { dir, bundle } = saved(whole);
    const when = new Date(2001, 0, 1);
    utimesSync(bundle, when, when);
    const refs = [{ ref: REF, sha: git(['rev-parse', REF], dir) }];
    const look = () => notInStore(dir, refs, { salvageRoot: store(), pool: 'reclaimpool', lane: 3,
      liveShas: () => git(['for-each-ref', '--format=%(objectname)', 'refs/heads'], originDir).split('\n') });
    expect(look()).toEqual([]);
    const bytes = readFileSync(bundle);
    bytes[bytes.length - 1] ^= 0xff;
    writeFileSync(bundle, bytes);
    utimesSync(bundle, when, when);
    expect(look()).toEqual(refs);
  });

  it('frees the lane when the bundle restores and lists the ref at that commit; the row is left as it was', () => {
    const { bundle } = saved(whole);
    const r = trim();
    expect(r.code, r.err).toBe(0);
    expect(existsSync(lanePath(3))).toBe(false);
    expect(readFileSync(join(store(), 'index.jsonl'), 'utf8')).toBe(row(bundle));
  });

  it.each([
    ['the bundle is cut short', (at) => { whole(at); const bytes = readFileSync(at.bundle); writeFileSync(at.bundle, bytes.subarray(0, bytes.length - 40)); }],
    ['the ref has moved to another commit', (at) => { whole(at); git(['update-ref', REF, at.first], at.dir); }],
    ['the bundle does not list the ref', ({ dir, bundle, second }) => {
      git(['update-ref', 'refs/salvage/other', second], dir);
      git(['bundle', 'create', bundle, 'refs/salvage/other', '^origin/main'], dir);
      git(['update-ref', '-d', 'refs/salvage/other'], dir);
    }],
    ['the bundle needs a commit that only the lane has', ({ dir, bundle, first }) => git(['bundle', 'create', bundle, REF, `^${first}`], dir)],
  ])('keeps the lane when %s', (_name, record) => {
    saved(record);
    const r = trim();
    expect(r.code, r.err).toBe(0);
    expect(existsSync(lanePath(3))).toBe(true);
    expect(r.out + r.err).toMatch(/lane-3\b.*holds commits that are not on origin/);
  });

  const sum = (bundle) => writeFileSync(join(store(), 'index.jsonl'),
    `${JSON.stringify({ pool: 'reclaimpool', lane: 3, bundle, bundleSha256: createHash('sha256').update(readFileSync(bundle)).digest('hex') })}\n`);
  const keepsLane3 = () => {
    const r = trim();
    expect(r.code, r.err).toBe(0);
    expect(existsSync(lanePath(3))).toBe(true);
    expect(r.out + r.err).toMatch(/lane-3\b.*holds commits that are not on origin/);
  };

  const rewriteOrigin = (dir) => {
    const root = git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit-tree', 'origin/main^{tree}', '-m', 'rewritten'], dir);
    git(['push', '-q', '--force', 'origin', `${root}:refs/heads/main`], dir);
    git(['fetch', '-q', 'origin'], dir);
  };

  it('a bundle with its checksum frees the lane while origin has what it builds on', () => {
    sum(saved(whole).bundle);
    const r = trim();
    expect(r.code, r.err).toBe(0);
    expect(existsSync(lanePath(3))).toBe(false);
  });

  it('a bundle with its checksum keeps the lane when it builds on a commit that only the lane has', () => {
    sum(saved(({ dir, bundle, first }) => git(['bundle', 'create', bundle, REF, `^${first}`], dir)).bundle);
    keepsLane3();
  });

  it('a bundle with its checksum keeps the lane once origin was rewritten and lost what it builds on', () => {
    const { dir, bundle } = saved(whole);
    sum(bundle);
    rewriteOrigin(dir);
    git(['reset', '-q', '--hard', 'origin/main'], dir);
    keepsLane3();
  });

  it('a bundle that restored before counts no longer in the same run once origin lost what it builds on', () => {
    const { dir } = saved(whole);
    const refs = [{ ref: REF, sha: git(['rev-parse', REF], dir) }];
    const rest = () => notInStore(dir, refs, { salvageRoot: store(), pool: 'reclaimpool', lane: 3,
      liveShas: () => git(['for-each-ref', '--format=%(objectname)', 'refs/heads'], originDir).split('\n') });
    expect(rest()).toEqual([]);
    expect(rest()).toEqual([]);
    rewriteOrigin(dir);
    expect(rest()).toEqual(refs);
  });

  it('keeps every ref, and says so, when the time limit is over before a bundle with its checksum is checked', () => {
    const { dir, bundle } = saved(whole);
    sum(bundle);
    const refs = [{ ref: REF, sha: git(['rev-parse', REF], dir) }];
    const cut = [];
    expect(notInStore(dir, refs, { salvageRoot: store(), pool: 'reclaimpool', lane: 3, limitMs: 0, onOverLimit: (at) => cut.push(at) })).toEqual(refs);
    expect(cut).toEqual([bundle]);
  });

  it('keeps every ref, and says so, when the time limit is over before the bundle is checked', () => {
    const { dir } = saved(whole);
    const refs = [{ ref: REF, sha: git(['rev-parse', REF], dir) }];
    const cut = [];
    const rest = notInStore(dir, refs, { salvageRoot: store(), pool: 'reclaimpool', lane: 3, limitMs: 0, onOverLimit: (bundle) => cut.push(bundle) });
    expect(rest).toEqual(refs);
    expect(cut).toHaveLength(1);
  });
});

describe('what a removal counts as on origin, and what else it keeps', () => {
  const who = ['-c', 'user.email=t@t.com', '-c', 'user.name=t'];
  const store = () => join(base, 'salvage');
  const trimWith = (extra = {}) => runPoolWithEnv(['trim', '--max=2', ...poolArgs()], { ...env, WE_LANE_SALVAGE_DIR: store(), ...extra });
  const commitIn = (dir, text) => {
    writeFileSync(join(dir, 'file.txt'), text);
    git([...who, 'commit', '-qam', text.trim()], dir);
    return git(['rev-parse', 'HEAD'], dir);
  };
  /** A commit that `dir` pushed to a branch which origin has since dropped; the tracking ref is still there. */
  const onDroppedBranch = (dir) => {
    const sha = commitIn(dir, 'on a branch\n');
    git(['push', '--quiet', 'origin', 'HEAD:refs/heads/side'], dir);
    git(['update-ref', 'refs/remotes/origin/side', sha], dir);
    git(['reset', '-q', '--hard', 'origin/main'], dir);
    git(['update-ref', '-d', 'refs/heads/side'], originDir);
    return sha;
  };
  const keeps = (setUp, why, extra) => {
    setUp(lanePath(3));
    const r = trimWith(extra);
    expect(r.code, r.err).toBe(0);
    expect(existsSync(lanePath(3))).toBe(true);
    expect(r.out + r.err).toMatch(why);
  };

  it.each([
    ['a tag on a commit of a branch origin no longer has', (dir) => git(['tag', 'mark', onDroppedBranch(dir)], dir)],
    ['a worktree on a commit of a branch origin no longer has', (dir) => {
      const sha = onDroppedBranch(dir);
      appendFileSync(join(dir, '.git', 'info', 'exclude'), 'spare/\n');
      git(['worktree', 'add', '--quiet', '--detach', join(dir, 'spare', 'wt'), sha], dir);
    }],
    ['a ref to a file', (dir) => {
      writeFileSync(join(dir, '.git', 'note'), 'a note\n');
      git(['update-ref', 'refs/notes/file', git(['hash-object', '-w', '.git/note'], dir)], dir);
    }],
  ])('trim keeps %s', (_name, setUp) => keeps(setUp, /lane-3\b.*holds commits that are not on origin/));

  it('trim keeps an old save whose bundle needs a commit origin no longer has', () => keeps((dir) => {
    const first = onDroppedBranch(dir);
    // The checkout the lane borrows from still holds that commit.
    git(['fetch', '--quiet', dir, 'refs/remotes/origin/side'], referenceDir);
    git(['checkout', '-q', '--detach', first], dir);
    const second = commitIn(dir, 'second\n');
    const ref = 'refs/salvage/lane-3-20260101-000000-wip';
    git(['update-ref', ref, second], dir);
    git(['checkout', '-q', '-'], dir);
    mkdirSync(store(), { recursive: true });
    const bundle = join(store(), 'lane-3.bundle');
    git(['bundle', 'create', bundle, ref, `^${first}`], dir);
    writeFileSync(join(store(), 'index.jsonl'), `${JSON.stringify({ pool: 'reclaimpool', lane: 3, bundle })}\n`);
  }, /lane-3\b.*holds commits that are not on origin/));

  it.each([
    ['an empty ref file', (dir) => writeFileSync(join(dir, '.git', 'refs', 'tags', 'empty'), ''), /lane-3\b.*refs cannot be read cleanly \(refs\/tags\/empty\)/],
    ['an object folder it borrows from that is gone', (dir) => appendFileSync(join(dir, '.git', 'objects', 'info', 'alternates'), `${join(base, 'gone', 'objects')}\n`), /lane-3\b.*refs cannot be read cleanly/],
    ['a ref folder that cannot be opened', (dir) => { mkdirSync(join(dir, '.git', 'refs', 'shut')); chmodSync(join(dir, '.git', 'refs', 'shut'), 0o000); }, /lane-3\b.*refs cannot be read cleanly/],
  ])('trim keeps and names a lane with %s', (_name, setUp, why) => {
    try { keeps(setUp, why); } finally {
      const shut = join(lanePath(3), '.git', 'refs', 'shut');
      if (existsSync(shut)) chmodSync(shut, 0o700);
    }
  });

  it('trim keeps a lane with a rebase stopped part way that set an edit aside', () => keeps((dir) => {
    mkdirSync(join(dir, '.git', 'rebase-merge'));
    writeFileSync(join(dir, '.git', 'rebase-merge', 'autostash'), `${git(['rev-parse', 'HEAD'], dir)}\n`);
  }, /lane-3\b.*stopped part way/));

  it('trim keeps a lane with an edit in a linked worktree that the lane does not list', () => keeps((dir) => {
    appendFileSync(join(dir, '.git', 'info', 'exclude'), 'spare/\n');
    git(['worktree', 'add', '--quiet', '--detach', join(dir, 'spare', 'wt'), 'origin/main'], dir);
    writeFileSync(join(dir, 'spare', 'wt', 'file.txt'), 'an edit\n');
  }, /lane-3\b.*linked worktree holds changes/));

  it('trim keeps a lane with a linked worktree that git lists as untracked: somebody may be at work in it', () => {
    const dir = lanePath(3);
    git(['worktree', 'add', '--quiet', '--detach', join(dir, '.claude', 'worktrees', 'made-up'), 'origin/main'], dir);
    expect(git(['status', '--porcelain'], dir)).toBe('?? .claude/');
    const r = trimWith();
    expect(r.out + r.err).toMatch(/lane-3\b.*uncommitted changes/);
    expect(existsSync(dir)).toBe(true);
  });

  it('trim removes nothing when origin was asked and could not answer', () => {
    // lane-2 holds a commit only a tag names, so the run has to ask; lane-3 is clean.
    const dir = lanePath(2);
    git(['tag', 'mark', commitIn(dir, 'tagged\n')], dir);
    git(['reset', '-q', '--hard', 'origin/main'], dir);
    renameSync(originDir, `${originDir}.away`);
    try {
      const r = trimWith();
      expect(existsSync(lanePath(3))).toBe(true);
      expect(r.out + r.err).toMatch(/origin could not be asked/);
    } finally { renameSync(`${originDir}.away`, originDir); }
  });

  it('trim stops between lanes at the time limit of the run and says how many were not looked at', () => {
    keeps(() => {}, /3 lane\(s\) not looked at/, { LANE_POOL_TRIM_LIMIT_MS: '0' });
  });

  const stray = () => {
    const poolDir = join(base, 'strays');
    const dir = join(poolDir, 'stray');
    mkdirSync(poolDir);
    git(['clone', '--quiet', originDir, dir]);
    return { poolDir, dir };
  };
  const sweep = (poolDir) => sweepPoolLeftovers({ poolDir, pool: 'p', salvageRoot: store(), nowMs: Date.now() + 8 * 86_400_000 })
    .actions.find((a) => a.name === 'stray');

  it('the sweep saves a commit of a branch origin no longer has before it removes the clone', () => {
    const { poolDir, dir } = stray();
    const sha = onDroppedBranch(dir);
    git(['tag', 'mark', sha], dir);
    expect(sweep(poolDir)).toMatchObject({ done: true });
    const { bundle } = JSON.parse(readFileSync(join(store(), 'index.jsonl'), 'utf8').trim().split('\n').at(-1));
    expect(git(['bundle', 'list-heads', bundle], originDir)).toContain(sha);
  });

  it('the sweep keeps a clone with an empty ref file', () => {
    const { poolDir, dir } = stray();
    writeFileSync(join(dir, '.git', 'refs', 'tags', 'empty'), '');
    expect(sweep(poolDir).error).toMatch(/refs cannot be read cleanly/);
    expect(existsSync(dir)).toBe(true);
  });

  it('the sweep keeps a clone whose own settings hide work', () => {
    const { poolDir, dir } = stray();
    const list = join(base, 'left-out'); writeFileSync(list, 'orphan.txt\n');
    git(['config', 'core.excludesFile', list], dir);
    writeFileSync(join(dir, 'orphan.txt'), 'never pushed\n');
    expect(sweep(poolDir).error).toMatch(/can hide work/);
    expect(existsSync(join(dir, 'orphan.txt'))).toBe(true);
  });

  const worktreeSamples =['wt', ...[9, 10, 13, 34].map((n) => `w${String.fromCharCode(n)}t`)].map((name, i) => [i + 1, name]);
  const linked = (dir, path) => {
    appendFileSync(join(dir, '.git', 'info', 'exclude'), 'spare/\n.claude/\n');
    git(['worktree', 'add', '--quiet', '--detach', path, 'origin/main'], dir);
    writeFileSync(join(path, 'file.txt'), 'an edit\n');
  };

  // The look for copies that borrow from a lane may answer first; either way the lane stays.
  const stays = /lane-3\b.*(linked worktree holds changes|not known whether another copy borrows)/;

  it.each(worktreeSamples)('trim keeps an edit in linked worktree sample %i', (_n, name) =>
    keeps((dir) => linked(dir, join(dir, 'spare', name)), stays));

  it.each(worktreeSamples)('trim keeps an edit in session worktree sample %i', (_n, name) =>
    keeps((dir) => linked(dir, join(dir, '.claude', 'worktrees', name)), stays));

  /** A `git` that gives `answer` to any command holding `match`, and is the real one otherwise. */
  const gitThat = (match, answer) => {
    const shim = join(base, 'other-git');
    mkdirSync(shim);
    const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    writeFileSync(join(shim, 'git'), `#!/bin/sh\ncase "$*" in ${match}) ${answer};; esac\nexec "${real}" "$@"\n`, { mode: 0o755 });
    return shim;
  };
  const cleanWorktree = (dir) => {
    appendFileSync(join(dir, '.git', 'info', 'exclude'), 'spare/\n');
    git(['worktree', 'add', '--quiet', '--detach', join(dir, 'spare', 'wt'), 'origin/main'], dir);
  };

  it.each([
    ['git cannot list worktrees field by field', '*"worktree list"*-z*', 'exit 129'],
    ['the worktree list comes back empty', '*"worktree list"*', 'exit 0'],
  ])('trim keeps a lane with a linked worktree when %s', (_what, match, answer) => {
    const shim = gitThat(match, answer);
    keeps(cleanWorktree, /lane-3: keep/, { PATH: `${shim}:${env.PATH}` });
  });

  it.each([['the clone', ['modules']], ['a linked worktree', ['worktrees', 'wt', 'modules']]])(
    'trim keeps a lane with a submodule repository in the git folder of %s', (_what, at) =>
      keeps((dir) => {
        if (at.length > 1) cleanWorktree(dir);
        git(['init', '--quiet', '--bare', join(dir, '.git', ...at, 'sub')]);
      }, /lane-3\b.*submodule repository/));

  it('trim keeps a lane with a repository of its own inside, also in an ignored folder', () =>
    keeps((dir) => {
      appendFileSync(join(dir, '.git', 'info', 'exclude'), 'inner/\n');
      git(['init', '--quiet', join(dir, 'inner')]);
      git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '--quiet', '--allow-empty', '-m', 'only here'], join(dir, 'inner'));
    }, /lane-3\b.*repository inside the lane/));

  it('the sweep keeps a clone with a submodule repository in its git folder', () => {
    const { poolDir, dir } = stray();
    git(['init', '--quiet', '--bare', join(dir, '.git', 'modules', 'sub')]);
    expect(sweep(poolDir).error).toMatch(/git folder, "modules\/sub"/);
    expect(existsSync(dir)).toBe(true);
  });

  it('the sweep keeps a clone when the worktree list comes back empty', () => {
    const { poolDir, dir } = stray();
    const path = process.env.PATH;
    process.env.PATH = `${gitThat('*"worktree list"*', 'exit 0')}:${path}`;
    try { expect(sweep(poolDir).error).toBeTruthy(); } finally { process.env.PATH = path; }
    expect(existsSync(dir)).toBe(true);
  });

  /** Commits of the lane alone, under a branch or tag whose name is the short form of origin's main. */
  const shortNames = [
    ['a checked-out branch', (dir) => {
      git(['checkout', '--quiet', '-b', 'origin/main'], dir);
      return commitIn(dir, 'own\n');
    }],
    ['a side branch', (dir) => {
      git(['checkout', '--quiet', '-b', 'origin/main'], dir);
      const sha = commitIn(dir, 'own\n');
      git(['checkout', '--quiet', 'main'], dir);
      return sha;
    }],
    ['a tag', (dir) => {
      const sha = commitIn(dir, 'own\n');
      git(['tag', 'origin/main', sha], dir);
      git(['reset', '-q', '--hard', 'refs/remotes/origin/main'], dir);
      return sha;
    }],
  ];

  it.each(shortNames)('trim keeps a commit under %s named origin/main', (_what, setUp) => keeps(setUp, /lane-3: keep/));

  it.each(shortNames)('the sweep saves or keeps a commit under %s named origin/main', (_what, setUp) => {
    const { poolDir, dir } = stray();
    const sha = setUp(dir);
    sweep(poolDir);
    if (existsSync(dir)) return;
    const bundles = readFileSync(join(store(), 'index.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line).bundle).filter(Boolean);
    expect(bundles.map((bundle) => git(['bundle', 'list-heads', bundle], originDir)).join('\n')).toContain(sha);
  });

  /** A linked worktree of `dir` at `path` whose folder is then deleted, with what `fill` left in git for it. */
  const goneWorktree = (dir, path, fill) => {
    appendFileSync(join(dir, '.git', 'info', 'exclude'), 'spare/\n');
    git(['worktree', 'add', '--quiet', '--detach', path, 'origin/main'], dir);
    const made = fill(path, join(dir, '.git', 'worktrees', 'gone'));
    rmSync(path, { recursive: true, force: true });
    return made;
  };
  const stagedEdit = (path) => {
    writeFileSync(join(path, 'file.txt'), 'staged\n');
    git(['add', 'file.txt'], path);
  };
  const stoppedRebase = (_path, data) => mkdirSync(join(data, 'rebase-merge'));
  const ownCommit = (path) => commitIn(path, 'own\n');

  it.each([
    ['a staged edit', stagedEdit, (dir) => join(dir, 'spare', 'gone')],
    ['a staged edit, outside the lane', stagedEdit, () => join(base, 'away', 'gone')],
    ['a stopped rebase', stoppedRebase, (dir) => join(dir, 'spare', 'gone')],
    ['a stopped rebase, outside the lane', stoppedRebase, () => join(base, 'away', 'gone')],
  ])('trim keeps %s of a linked worktree whose folder is gone', (_what, fill, at) =>
    keeps((dir) => goneWorktree(dir, at(dir), fill), /lane-3\b.*worktree whose folder is gone.*\bgone\b/));

  const sweepLanes = () => sweepPoolLeftovers({ poolDir: join(poolRoot, 'reclaimpool'), pool: 'reclaimpool', salvageRoot: store(), nowMs: Date.now() });

  it.each([
    ['a staged edit', stagedEdit],
    ['a commit of its own', ownCommit],
  ])('trim still keeps %s of a linked worktree whose folder is gone after a sweep', (_what, fill) => {
    const dir = lanePath(3);
    const sha = goneWorktree(dir, join(dir, 'spare', 'gone'), fill);
    sweepLanes();
    expect(existsSync(join(dir, '.git', 'worktrees', 'gone'))).toBe(true);
    if (sha) expect(git(['rev-parse', 'HEAD'], join(dir, '.git', 'worktrees', 'gone'))).toBe(sha);
    keeps(() => {}, /lane-3\b.*(worktree whose folder is gone|not on origin)/);
  });

  it('the sweep prunes the record of a gone worktree that holds nothing', () => {
    const dir = lanePath(3);
    goneWorktree(dir, join(dir, 'spare', 'gone'), () => {});
    expect(sweepLanes().prunedLanes).toBe(1);
    expect(existsSync(join(dir, '.git', 'worktrees', 'gone'))).toBe(false);
  });

  it.each(worktreeSamples)('the sweep keeps a clone for a staged edit in outside worktree sample %i', (_n, name) => {
    const { poolDir, dir } = stray();
    const path = join(base, 'outside', name);
    linked(dir, path);
    git(['add', 'file.txt'], path);
    // The staged version is now in the index alone.
    writeFileSync(join(path, 'file.txt'), 'another edit\n');
    expect(sweep(poolDir).error).toMatch(/holds work that is not proven saved elsewhere/);
    expect(existsSync(dir)).toBe(true);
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
