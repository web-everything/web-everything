// @vitest-environment node
// The guarded tracking-ref repair (LANE-BROKEN-REFS-HEAL), on real Git repositories.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findIncompleteTrackingRefs, healLaneRefs, healTrackingRefs, looksLikeCorruption, looksLikeIncompleteHistory } from '../lane-repair.mjs';
import { realSalvageIo } from '../lane-pool-salvage-push.mjs';
import { withGhStub } from '../../__tests__/fixtures/shared-git-fixture.mjs';

const LANE_POOL = resolve(fileURLToPath(new URL('../../lane-pool.mjs', import.meta.url)));
const DELTA = 'fatal: pack has 1 unresolved delta\nfatal: fetch-pack: invalid index-pack output';
let root, origin, primary, pool, lane, c, log, savedEnv;

// Fixture git: no inherited repository location, no user config.
const cleanEnv = () => {
  const env = Object.fromEntries(Object.entries(savedEnv).filter(([key]) => !key.startsWith('GIT_')));
  return { ...env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
};
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'commit.gpgsign=false', ...args],
  { cwd, env: cleanEnv(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const commit = (cwd, message) => { git(cwd, 'commit', '-q', '--allow-empty', '-m', message); return git(cwd, 'rev-parse', 'HEAD'); };
const objectFile = (repo, sha) => join(repo, '.git', 'objects', sha.slice(0, 2), sha.slice(2));
const dropObject = (repo, sha) => { const file = objectFile(repo, sha); chmodSync(file, 0o644); rmSync(file); };
const refsOf = (repo, prefix = 'refs/') => git(repo, 'for-each-ref', '--format=%(refname) %(objectname)', prefix);
const has = (repo, ref) => refsOf(repo).split('\n').some(line => line.startsWith(`${ref} `));
const tracking = name => `refs/remotes/origin/${name}`;
const heads = () => git(origin, 'for-each-ref', '--format=%(refname:strip=2) %(objectname)', 'refs/heads/').split('\n')
  .map(line => { const [name, sha] = line.split(' '); return { name, sha }; });
const journal = () => { try { return readFileSync(join(pool, '.lane-journal.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line)); } catch { return []; } };
const heal = (options = {}) => healTrackingRefs(lane, { originHeads: heads(), integrationBranch: 'main', log, ...options });
const objectFiles = repo => readdirSync(join(repo, '.git', 'objects'), { recursive: true }).map(String).sort();

// origin: main = m1 - m2; above m1: old - mid - top, with branches `whole` (at old), `holed` (at top), `beside` (from m2).
beforeEach(() => {
  savedEnv = { ...process.env };
  root = mkdtempSync(join(tmpdir(), 'lane-tracking-refs-'));
  origin = join(root, 'origin.git'); primary = join(root, 'primary'); pool = join(root, 'pool'); lane = join(pool, 'lane-7');
  mkdirSync(pool);
  git(root, 'init', '--bare', '-q', '-b', 'main', origin);
  git(root, 'init', '-q', '-b', 'main', primary);
  c = { m1: commit(primary, 'm1') };
  git(primary, 'checkout', '-q', '-b', 'side');
  c.old = commit(primary, 'old'); c.mid = commit(primary, 'mid'); c.top = commit(primary, 'top');
  git(primary, 'checkout', '-q', 'main');
  c.m2 = commit(primary, 'm2');
  git(primary, 'checkout', '-q', '-b', 'beside'); c.beside = commit(primary, 'beside');
  git(primary, 'checkout', '-q', 'main');
  git(primary, 'remote', 'add', 'origin', origin);
  git(primary, 'push', '-q', 'origin', 'main', 'beside', `${c.old}:refs/heads/whole`, `${c.top}:refs/heads/holed`);
  // --no-local plus unpackLimit: the lane owns every object as a loose file, so a test can remove exactly one.
  git(root, 'init', '-q', '-b', 'main', lane);
  git(lane, 'remote', 'add', 'origin', origin);
  git(lane, '-c', 'fetch.unpackLimit=10000', 'fetch', '-q', '--no-tags', 'origin');
  git(lane, 'reset', '-q', '--hard', 'origin/main');
  log = vi.fn();
  process.env.GIT_CONFIG_NOSYSTEM = '1';
});
afterEach(() => {
  for (const key of Object.keys(process.env)) if (!(key in savedEnv)) delete process.env[key];
  Object.assign(process.env, savedEnv);
  rmSync(root, { recursive: true, force: true });
});

/** A salvage IO on the lane whose fetches fail with the given stderr while `failing()` says so; everything else is real. */
function salvage({ failing = () => has(lane, tracking('holed')), stderr = DELTA, listing } = {}) {
  const calls = { fetch: 0, list: 0 };
  const runGit = (file, args, options) => {
    if (args.includes('ls-remote')) { calls.list += 1; if (listing) return listing(); }
    if (args.includes('fetch')) {
      calls.fetch += 1;
      if (failing(calls)) throw Object.assign(new Error('Command failed: git fetch'), { stderr });
    }
    return execFileSync(file, args, options);
  };
  const io = realSalvageIo({ repo: { branch: 'main', originUrl: origin, referencePath: primary, primaryPath: primary },
    backupRoot: join(root, 'backup'), accountHome: root, runGit, log });
  return { io, calls };
}
/** The lane-55 fault with nothing faked: `dir` tracks origin's `lost`, whose older commit and file it no longer has, and
 *  origin has a newer branch. The server sends that file as a delta against the one the lane says it has. */
function realHole(dir) {
  const elsewhere = join(root, 'elsewhere');
  git(root, 'clone', '-q', origin, elsewhere);
  const lines = Array.from({ length: 3000 }, () => randomBytes(20).toString('hex'));
  const save = message => { writeFileSync(join(elsewhere, 'big.txt'), lines.join('\n')); git(elsewhere, 'add', 'big.txt'); return commit(elsewhere, message); };
  const older = save('older');
  lines[10] = 'changed'; const lost = save('lost');
  git(elsewhere, 'push', '-q', 'origin', 'HEAD:refs/heads/lost');
  git(dir, '-c', 'fetch.unpackLimit=10000', 'fetch', '-q', '--no-tags', 'origin', '+refs/heads/lost:refs/remotes/origin/lost');
  dropObject(dir, older); dropObject(dir, git(elsewhere, 'rev-parse', 'HEAD:big.txt'));
  lines[20] = 'changed'; save('newer');
  git(elsewhere, 'push', '-q', 'origin', 'HEAD:refs/heads/newer');
  return { elsewhere, older, lost };
}
const fetches = ['fetchHeads', 'fetchVerifyObjects'];
const messageOf = fn => { try { fn(); return null; } catch (e) { return String(e.stderr || e.message); } };

describe('which fetch errors allow a repair', () => {
  it.each(['fatal: pack has 1 unresolved delta', 'fatal: fetch-pack: invalid index-pack output'])('%s: only the new predicate', message => {
    expect(looksLikeCorruption(message)).toBe(false);
    expect(looksLikeIncompleteHistory(message)).toBe(true);
  });
  it('covers what the old predicate covers, and no network or auth error', () => {
    expect(looksLikeIncompleteHistory('fatal: bad object refs/remotes/origin/x')).toBe(true);
    for (const message of ['Could not resolve host: github.com', 'Permission denied (publickey).', 'Connection timed out', '', undefined]) {
      expect(looksLikeIncompleteHistory(message)).toBe(false);
    }
  });
});

describe('findIncompleteTrackingRefs', () => {
  it('finds nothing in a whole lane', () => {
    expect(findIncompleteTrackingRefs(lane)).toEqual({ incomplete: [], probeFailed: false });
  });
  it('finds a missing tip, and every ref above a commit missing in mid-history, but not the ones beside it', () => {
    dropObject(lane, c.mid); dropObject(lane, c.beside);
    expect(findIncompleteTrackingRefs(lane)).toEqual({ probeFailed: false,
      incomplete: [{ ref: tracking('beside'), sha: c.beside }, { ref: tracking('holed'), sha: c.top }] });
  });
  it('is not fooled by a commit-graph that still lists the missing commit', () => {
    git(lane, 'config', 'core.commitGraph', 'true');
    git(lane, 'commit-graph', 'write', '--reachable');
    dropObject(lane, c.mid);
    expect(findIncompleteTrackingRefs(lane).incomplete.map(r => r.ref)).toEqual([tracking('holed')]);
  });
  it('skips symbolic refs', () => {
    git(lane, 'symbolic-ref', tracking('HEAD'), tracking('holed'));
    dropObject(lane, c.mid);
    expect(findIncompleteTrackingRefs(lane).incomplete.map(r => r.ref)).toEqual([tracking('holed')]);
  });
});

describe('healTrackingRefs', () => {
  it('deletes only refs origin holds at the same commit; local refs, the stash and edits above the same hole stay', () => {
    git(lane, 'branch', 'work', c.top); git(lane, 'tag', 'kept', c.top);
    writeFileSync(join(lane, 'a.txt'), 'one\n'); git(lane, 'add', 'a.txt'); commit(lane, 'local');
    writeFileSync(join(lane, 'a.txt'), 'stashed\n'); git(lane, 'stash', '-q');
    writeFileSync(join(lane, 'a.txt'), 'uncommitted\n'); writeFileSync(join(lane, 'new.txt'), 'untracked\n');
    dropObject(lane, c.mid);
    const before = ['refs/heads/', 'refs/tags/', 'refs/stash'].map(prefix => refsOf(lane, prefix));
    const headBefore = git(lane, 'rev-parse', 'HEAD');
    expect(heal()).toEqual({ deleted: [{ ref: tracking('holed'), sha: c.top }], kept: [], probeFailed: false });
    expect(has(lane, tracking('holed'))).toBe(false);
    for (const name of ['whole', 'beside', 'main']) expect(has(lane, tracking(name)), name).toBe(true);
    expect(['refs/heads/', 'refs/tags/', 'refs/stash'].map(prefix => refsOf(lane, prefix))).toEqual(before);
    expect(git(lane, 'rev-parse', 'HEAD')).toBe(headBefore);
    expect(readFileSync(join(lane, 'a.txt'), 'utf8')).toBe('uncommitted\n');
    expect(existsSync(join(lane, 'new.txt'))).toBe(true);
  });
  it('journals name and full hash, and that line puts the ref back once the object is there', () => {
    const file = objectFile(lane, c.mid), aside = join(root, 'aside');
    renameSync(file, aside);
    heal();
    const line = journal().find(entry => entry.action === 'tracking-ref-repair');
    expect(line).toMatchObject({ lane: 7, ref: tracking('holed'), sha: c.top });
    renameSync(aside, file);
    git(lane, 'update-ref', line.ref, line.sha);
    expect(git(lane, 'rev-parse', tracking('holed'))).toBe(c.top);
    expect(findIncompleteTrackingRefs(lane).incomplete).toEqual([]);
  });
  it('keeps every ref when the journal cannot be written', () => {
    dropObject(lane, c.mid);
    mkdirSync(join(pool, '.lane-journal.jsonl'));
    expect(heal()).toMatchObject({ deleted: [], kept: [{ ref: tracking('holed'), reason: expect.stringContaining('journal') }] });
    expect(has(lane, tracking('holed'))).toBe(true);
  });
  it('keeps and names a ref whose branch is gone from origin, or stands at another commit there', () => {
    git(lane, 'update-ref', tracking('gone'), c.top);
    git(lane, 'update-ref', tracking('beside'), c.top);
    dropObject(lane, c.mid);
    const result = heal();
    expect(result.deleted.map(r => r.ref)).toEqual([tracking('holed')]);
    expect(result.kept.map(r => [r.ref, r.sha])).toEqual([[tracking('beside'), c.top], [tracking('gone'), c.top]]);
    for (const { ref } of result.kept) {
      expect(has(lane, ref)).toBe(true);
      expect(log.mock.calls.flat().some(text => text.includes(ref) && text.includes(c.top))).toBe(true);
    }
  });
  it.each([
    ['missing', undefined], ['not a list', 'x'], ['malformed', [{ name: 'holed', sha: 'abc' }]],
    ['ambiguous', [{ name: 'holed', sha: 'a'.repeat(40) }, { name: 'holed', sha: 'b'.repeat(40) }]],
  ])('deletes nothing when the listing is %s', (_, originHeads) => {
    dropObject(lane, c.mid);
    expect(heal({ originHeads }).deleted).toEqual([]);
    expect(has(lane, tracking('holed'))).toBe(true);
  });
  it.each(['a hole under the integration ref', 'no integration branch'])('deletes nothing with %s, and logs why', kind => {
    dropObject(lane, c.mid);
    if (kind.startsWith('a hole')) dropObject(lane, c.m1);
    const result = heal(kind.startsWith('no') ? { integrationBranch: undefined } : {});
    expect(result.deleted).toEqual([]);
    expect(result.kept.map(r => r.ref)).toContain(tracking('holed'));
    expect(log.mock.calls.flat().join('\n')).toContain('nothing is deleted');
    expect(has(lane, tracking('main'))).toBe(true);
  });
  it('keeps a ref that moved between the probe and the delete', () => {
    git(primary, 'push', '-q', 'origin', `${c.top}:refs/heads/also`);
    git(lane, 'update-ref', tracking('also'), c.top);
    dropObject(lane, c.mid);
    // `also` is deleted first; its log line is the moment another process moves `holed`.
    log.mockImplementation(text => { if (text.includes(`deleted incomplete ${tracking('also')}`)) git(lane, 'update-ref', tracking('holed'), c.m2); });
    const result = heal();
    expect(result.deleted.map(r => r.ref)).toEqual([tracking('also')]);
    expect(result.kept).toMatchObject([{ ref: tracking('holed'), reason: expect.stringContaining('delete refused') }]);
    expect(git(lane, 'rev-parse', tracking('holed'))).toBe(c.m2);
    // The line was written before the delete was tried.
    expect(journal().filter(entry => entry.action === 'tracking-ref-repair').map(entry => entry.ref)).toEqual([tracking('also'), tracking('holed')]);
  });
  // A shim in front of git: `exit 1` is a failed walk, `kill -9 $$` is what a timeout leaves (no exit status), and an
  // empty success is a cut-off one.
  it.each([['fails', 'exit 1'], ['is killed', 'kill -9 $$'], ['is cut off', 'exit 0'], ['prints garbage', 'echo garbage; exit 0']])('deletes nothing when the history walk %s', (_, action) => {
    dropObject(lane, c.mid);
    const real = execFileSync('/usr/bin/which', ['git'], { encoding: 'utf8' }).trim();
    const bin = join(root, 'bin'); mkdirSync(bin);
    writeFileSync(join(bin, 'git'), `#!/bin/sh\ncase " $* " in *" rev-list "*) ${action};; esac\nexec "${real}" "$@"\n`, { mode: 0o755 });
    process.env.PATH = `${bin}:${savedEnv.PATH}`;
    expect(heal()).toEqual({ deleted: [], kept: [], probeFailed: true });
    process.env.PATH = savedEnv.PATH;
    expect(has(lane, tracking('holed'))).toBe(true);
  });
});

describe('isolation: the repair changes only the lane it was given', () => {
  /** A second repository with the same refs and the same hole. */
  const second = () => { const dir = join(root, 'other', 'lane-7'); cpSync(lane, dir, { recursive: true }); return dir; };
  const aimAt = dir => Object.assign(process.env, {
    GIT_DIR: join(dir, '.git'), GIT_COMMON_DIR: join(dir, '.git'), GIT_OBJECT_DIRECTORY: join(dir, '.git', 'objects'),
    GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.worktree', GIT_CONFIG_VALUE_0: dir,
  });
  it.each(['healTrackingRefs', ...fetches])('%s ignores inherited GIT_* aimed at another repository', entry => {
    dropObject(lane, c.mid);
    const other = second();
    const refs = refsOf(other), objects = objectFiles(other);
    const originHeads = heads();
    const { io } = salvage();
    aimAt(other);
    if (entry === 'healTrackingRefs') expect(heal({ originHeads }).deleted).toHaveLength(1);
    else io[entry](lane);
    expect(refsOf(other)).toBe(refs);
    expect(objectFiles(other)).toEqual(objects);
    expect(log.mock.calls.flat().join('\n')).toContain(`deleted incomplete ${tracking('holed')}`);
  });
  it('refuses a folder without its own .git inside another repository, a linked .git, and a commondir redirect', () => {
    dropObject(lane, c.mid);
    const refs = refsOf(lane);
    const inner = join(lane, 'lane-8'); mkdirSync(inner);
    const linked = join(pool, 'lane-9'); mkdirSync(linked); symlinkSync(join(lane, '.git'), join(linked, '.git'));
    const redirected = join(pool, 'lane-10'); git(root, 'init', '-q', redirected);
    writeFileSync(join(redirected, '.git', 'commondir'), `${join(lane, '.git')}\n`);
    for (const dir of [inner, linked, redirected]) {
      expect(healTrackingRefs(dir, { originHeads: heads(), integrationBranch: 'main', log }), dir).toEqual({ deleted: [], kept: [], probeFailed: true });
    }
    expect(refsOf(lane)).toBe(refs);
  });
});

describe.each(fetches)('%s: one repair, one retry', method => {
  it('repairs after an incomplete-history error and fetches exactly twice', () => {
    dropObject(lane, c.mid);
    const { io, calls } = salvage();
    io[method](lane);
    expect(calls).toEqual({ fetch: 2, list: 1 });
    expect(refsOf(lane, 'refs/release-verify/')).toBe('');
    expect(git(lane, 'cat-file', '-t', c.mid)).toBe('commit'); // the retry brought the missing commit back
  });
  it('repairs after the unresolved-delta error of real Git', () => {
    const { older } = realHole(lane);
    const { io, calls } = salvage({ failing: () => false });
    io[method](lane);
    expect(calls).toEqual({ fetch: 2, list: 1 });
    expect(git(lane, 'cat-file', '-t', older)).toBe('commit');
  });
  it('repairs a missing tip', () => {
    dropObject(lane, c.top);
    const { io, calls } = salvage();
    io[method](lane);
    expect(calls).toEqual({ fetch: 2, list: 1 });
    expect(git(lane, 'cat-file', '-t', c.top)).toBe('commit');
  });
  it('fetches once and gives the first error when there is nothing to repair', () => {
    const { io, calls } = salvage({ failing: () => true });
    expect(messageOf(() => io[method](lane))).toBe(DELTA);
    expect(calls.fetch).toBe(1);
  });
  it('keeps a missing-tip ref whose branch origin no longer has, while healLaneRefs still deletes it', () => {
    git(origin, 'update-ref', '-d', 'refs/heads/holed');
    dropObject(lane, c.top);
    const { io, calls } = salvage();
    expect(messageOf(() => io[method](lane))).toBe(DELTA);
    expect(calls.fetch).toBe(1);
    expect(has(lane, tracking('holed'))).toBe(true);
    expect(log.mock.calls.flat().some(text => text.includes(tracking('holed')) && text.includes('origin does not list'))).toBe(true);
    healLaneRefs(lane);
    expect(has(lane, tracking('holed'))).toBe(false);
  });
  it.each(['the listing fails', 'the listing is unreadable', 'the integration ref has a hole'])('gives the first error and deletes nothing when %s', kind => {
    dropObject(lane, c.mid);
    if (kind.includes('hole')) dropObject(lane, c.m1);
    const listing = { 'the listing fails': () => { throw new Error('no route'); }, 'the listing is unreadable': () => 'garbage' }[kind];
    const { io, calls } = salvage({ failing: () => true, listing });
    expect(messageOf(() => io[method](lane))).toBe(DELTA);
    expect(calls.fetch).toBe(1);
    expect(has(lane, tracking('holed'))).toBe(true);
  });
  it.each(['fatal: unable to access: Could not resolve host: github.com', 'git@github.com: Permission denied (publickey).'])('neither repairs nor retries on: %s', stderr => {
    dropObject(lane, c.mid);
    const { io, calls } = salvage({ stderr });
    expect(messageOf(() => io[method](lane))).toBe(stderr);
    expect(calls).toEqual({ fetch: 1, list: 0 });
    expect(has(lane, tracking('holed'))).toBe(true);
  });
  it('neither fetches nor repairs after a refusal of the transport checks, whatever its text says', () => {
    dropObject(lane, c.mid);
    git(lane, 'symbolic-ref', tracking('corrupt'), 'refs/heads/main');
    const { io, calls } = salvage();
    expect(messageOf(() => io[method](lane))).toMatch(/corrupt is a symbolic ref/);
    expect(calls).toEqual({ fetch: 0, list: 0 });
    expect(has(lane, tracking('holed'))).toBe(true);
  });
  it('checks again before a delete: refs/remotes/origin linked to ../heads during the fetch leaves every branch', () => {
    git(lane, 'branch', 'holed', c.top); git(lane, 'branch', 'whole', c.old);
    dropObject(lane, c.mid);
    const before = refsOf(lane, 'refs/heads/');
    const { io, calls } = salvage({ failing: () => {
      renameSync(join(lane, '.git', 'refs', 'remotes', 'origin'), join(root, 'moved'));
      symlinkSync('../heads', join(lane, '.git', 'refs', 'remotes', 'origin'));
      return true;
    } });
    expect(messageOf(() => io[method](lane))).toBe(DELTA);
    expect(calls).toEqual({ fetch: 1, list: 0 });
    expect(refsOf(lane, 'refs/heads/')).toBe(before);
  });
  it('gives the retry\'s error when that fails too, keeps the lane\'s own refs, and works again later', () => {
    git(lane, 'branch', 'work', c.m2);
    writeFileSync(join(lane, 'a.txt'), 'one\n'); git(lane, 'add', 'a.txt'); const head = commit(lane, 'local');
    writeFileSync(join(lane, 'a.txt'), 'stashed\n'); git(lane, 'stash', '-q');
    dropObject(lane, c.mid);
    const own = () => ['refs/heads/', 'refs/stash'].map(prefix => refsOf(lane, prefix));
    const before = own();
    let broken = true;
    const { io, calls } = salvage({ failing: () => broken });
    const retry = 'fatal: fetch-pack: invalid index-pack output';
    const failing = salvage({ failing: seen => { if (seen.fetch === 2) throw Object.assign(new Error('second'), { stderr: retry }); return true; } });
    expect(messageOf(() => failing.io[method](lane))).toBe(retry);
    expect(failing.calls.fetch).toBe(2);
    expect(git(lane, 'rev-parse', tracking('main'))).toBe(c.m2);
    expect(own()).toEqual(before);
    expect(git(lane, 'rev-parse', 'HEAD')).toBe(head);
    broken = false;
    expect(io.unmatchedShas(lane, [head])).toEqual([head]);
    expect(calls.fetch).toBe(1);
    expect(own()).toEqual(before);
  });
});

describe('a real lane-pool release, with real Git errors', () => {
  const poolRoot = () => join(root, 'pools');
  const run = (...args) => spawnSync(process.execPath, [LANE_POOL, ...args, `--origin=${origin}`, `--reference=${primary}`, '--name=heal',
    '--branch=main', '--no-install', '--session=holder', '--json'], { encoding: 'utf8', timeout: 60_000,
    env: withGhStub({ ...cleanEnv(), LANE_POOL_NO_RECOVER: '1', LANE_POOL_AUTO_RECOVER: '0', LANE_POOL_ROOT: poolRoot(), WE_LANE_BACKUP_ROOT: join(root, 'backup') }) });
  /** A held lane with one local commit, and the fault of {@link realHole}. */
  const heldLane = () => {
    expect(run('provision', '--count=1').status).toBe(0);
    const dir = join(poolRoot(), 'heal', 'lane-1');
    const acquired = run('acquire', '--lane=1', '--no-reset');
    expect(acquired.status, acquired.stderr).toBe(0);
    const { elsewhere, lost } = realHole(dir);
    writeFileSync(join(dir, 'work.txt'), 'work\n'); git(dir, 'add', 'work.txt');
    return { dir, elsewhere, lost, work: commit(dir, 'lane work') };
  };
  it('releases a lane whose work is on origin, after repairing the ref that made the fetch fail', () => {
    const { dir, elsewhere, lost, work } = heldLane();
    // Origin holds the lane's commit only under a newer tip the lane has never seen, so the release has to fetch.
    git(elsewhere, 'fetch', '-q', dir, 'HEAD'); git(elsewhere, 'reset', '-q', '--hard', work); commit(elsewhere, 'on top');
    git(elsewhere, 'push', '-q', 'origin', 'HEAD:refs/heads/landed');
    const result = run('release', '--lane=1');
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout).released).toBe(1);
    expect(result.stderr).toContain(`deleted incomplete ${tracking('lost')} (${lost})`);
  });
  it('still refuses work that is not on origin, after the same repair', () => {
    const { dir, lost, work } = heldLane();
    const result = run('release', '--lane=1');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('UNPUSHED_WORK');
    expect(result.stderr).toContain(`deleted incomplete ${tracking('lost')} (${lost})`);
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(work);
  });
});
