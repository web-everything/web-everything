/**
 * @file scripts/__tests__/lane-pool-acquire-lane-local-refusal.test.mjs
 * @description LANE-PROVISION-HEAL (bottleneck-lane-provision-2026-12-12). A refusal that belongs to ONE lane
 *   (an old stash that is not on origin, so acquire must not reset it) used to set `sawProvisionFailure`, which
 *   switched off pool growth and auto-recovery for every caller, so the pool froze at its size and every acquire
 *   failed "no free lane". Now:
 *   1. the lane is marked refused (with its cause) and the stash is left untouched;
 *   2. growth still runs, so the same acquire succeeds on a brand-new lane;
 *   3. later acquires stop offering the refused lane;
 *   4. when nothing can be acquired, the final error carries each lane's cause.
 */
import { describe, it, expect, beforeEach, afterEach, beforeAll, afterAll } from 'vitest';
import { sharedRepos, withGhStub } from './fixtures/shared-git-fixture.mjs';
import { spawnSync, execFileSync } from 'node:child_process';
import { writeFileSync, existsSync, mkdtempSync, rmSync, mkdirSync, chmodSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';

const SCRIPT = resolve(process.cwd(), 'scripts/lane-pool.mjs');
const git = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

let base, originDir, referenceDir, poolRoot, fixtureRoot, sharedFixture;

const runPool = (args, extraEnv = {}, cwd = process.cwd()) => {
  const r = spawnSync('node', [SCRIPT, ...args], {
    cwd, encoding: 'utf8', timeout: 60_000, killSignal: 'SIGKILL',
    env: withGhStub({ ...process.env, LANE_POOL_NO_RECOVER: '1', LANE_POOL_ROOT: poolRoot, LANE_POOL_ACQUIRE_DEFAULT_WAIT_MS: '100', ...extraEnv }),
  });
  return { code: r.status ?? 1, out: String(r.stdout || ''), err: String(r.stderr || '') };
};
const REPO = () => [`--origin=${originDir}`, `--reference=${referenceDir}`, '--name=localref', '--branch=main', '--no-install'];
// The reference is DISCOVERED from the cwd checkout (not passed with --reference), so a failing reference clone may be retried.
const AUTO = () => [`--origin=${originDir}`, '--name=localref', '--branch=main', '--no-install'];
const laneDir = n => join(poolRoot, 'localref', `lane-${n}`);

/** lane-1 gets a stash that exists nowhere on origin: acquire must refuse to reset it. */
function stashInLane1() {
  expect(runPool(['provision', '--count=1', ...REPO()]).code).toBe(0);
  writeFileSync(join(laneDir(1), 'file.txt'), 'old work\n');
  git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'stash', 'push', '-m', 'old wip'], laneDir(1));
  expect(git(['stash', 'list'], laneDir(1))).toContain('old wip');
}

beforeAll(() => {
  fixtureRoot = mkdtempSync(join(tmpdir(), 'lane-pool-localref-fixture-'));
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
beforeEach(() => { base = mkdtempSync(join(tmpdir(), 'lane-pool-localref-')); poolRoot = join(base, 'pool'); });
afterEach(() => { rmSync(base, { recursive: true, force: true }); sharedFixture.restore(); });

/** A git shim simulating a PRUNED shared object store: any `--reference` clone, and any fetch in a lane that still
 *  borrows through alternates, fails exactly as git does ("Could not read <sha>" / "did not send all necessary objects"). */
function installPrunedStoreShim() {
  const shimDir = join(base, 'shimbin');
  mkdirSync(shimDir, { recursive: true });
  const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
  const script = [
    '#!/bin/bash',
    'args=("$@"); while [ "${args[0]}" = "-c" ]; do args=("${args[@]:2}"); done',
    'case "${args[0]}" in',
    '  clone) if [[ " ${args[*]} " == *" --reference"* ]]; then echo "error: Could not read 304c20cd6a2f91751e8a7cc58ed7aeb0155b311f" >&2; echo "fatal: did not send all necessary objects" >&2; exit 128; fi ;;',
    '  fetch|fsck) if [ -s "$PWD/.git/objects/info/alternates" ]; then echo "error: Could not read 6ca7311d6a2f91751e8a7cc58ed7aeb0155b311f" >&2; echo "fatal: did not send all necessary objects" >&2; exit 128; fi ;;',
    'esac',
    `exec "${realGit}" "$@"`, '',
  ].join('\n');
  writeFileSync(join(shimDir, 'git'), script);
  chmodSync(join(shimDir, 'git'), 0o755);
  return shimDir;
}

describe('a pruned shared object store (alternates) is dropped or bypassed, never a lane failure', () => {
  it('provision clones new lanes without the broken reference store', () => {
    const shimDir = installPrunedStoreShim();
    const r = runPool(['provision', '--count=2', ...AUTO()], { PATH: `${shimDir}:${process.env.PATH}` }, referenceDir);
    expect(r.code, r.err).toBe(0);
    expect(r.err).toMatch(/retrying without the shared object store/);
    for (const n of [1, 2]) {
      expect(existsSync(join(laneDir(n), '.git'))).toBe(true);
      expect(git(['rev-parse', 'origin/main'], laneDir(n))).toMatch(/^[0-9a-f]{40}$/);
    }
  });

  it('a lane whose alternates store is pruned is refused (alternates untouched) and growth supplies a clean lane', () => {
    expect(runPool(['provision', '--count=1', ...AUTO()], {}, referenceDir).code).toBe(0);
    const alt = join(laneDir(1), '.git', 'objects', 'info', 'alternates');
    mkdirSync(join(laneDir(1), '.git', 'objects', 'info'), { recursive: true });
    writeFileSync(alt, `${referenceDir}/.git/objects\n`);
    const shimDir = installPrunedStoreShim();
    const r = runPool(['acquire', ...AUTO(), '--session=picker', '--no-free-list', '--growth-max-new=1'], { PATH: `${shimDir}:${process.env.PATH}` }, referenceDir);
    expect(r.code, r.err).toBe(0);
    expect(r.out.trim()).toMatch(/lane-2$/);
    expect(existsSync(alt)).toBe(true); // an existing lane's alternates are never edited
    expect(existsSync(join(poolRoot, 'localref', '.acquire-refused', 'lane-1.json'))).toBe(true);
    expect(existsSync(join(referenceDir, '.git', 'objects'))).toBe(true); // the shared store itself is untouched
    expect(existsSync(join(laneDir(2), '.git', 'objects', 'info', 'alternates'))).toBe(false); // the new lane borrows nothing
  });
});

describe('explicit reference and recovery guards', () => {
  it('an explicit --reference that fails to clone is NOT silently retried without it', () => {
    const shimDir = installPrunedStoreShim();
    const r = runPool(['provision', '--count=1', ...REPO()], { PATH: `${shimDir}:${process.env.PATH}` });
    expect(r.code).not.toBe(0);
    expect(r.err).not.toMatch(/retrying without the shared object store/);
  });

  it('auto-recovery (enabled, growth off) never salvages or reclaims a lane refused for unpushed work', () => {
    stashInLane1();
    const before = git(['ls-remote', originDir]);
    const r = runPool(['acquire', ...REPO(), '--session=picker', '--no-free-list'], { LANE_POOL_NO_RECOVER: '', LANE_POOL_ACQUIRE_GROWTH_MAX_NEW: '0' });
    expect(r.code).not.toBe(0);
    expect(git(['stash', 'list'], laneDir(1))).toContain('old wip'); // work still there
    expect(git(['ls-remote', originDir])).toBe(before); // nothing salvaged to origin
  });
});

describe('acquire: a lane-local refusal does not freeze the pool', () => {
  it('a stash-only lane is refused and marked, growth still runs and acquire succeeds on a new lane', () => {
    stashInLane1();
    const r = runPool(['acquire', ...REPO(), '--session=picker', '--no-free-list', '--growth-max-new=1']);
    expect(r.code, r.err).toBe(0);
    expect(r.out.trim()).toMatch(/lane-2$/);
    expect(existsSync(join(poolRoot, 'localref', '.acquire-refused', 'lane-1.json'))).toBe(true);
    expect(git(['stash', 'list'], laneDir(1))).toContain('old wip'); // never deleted
  });

  it('a later acquire no longer offers the refused lane', () => {
    stashInLane1();
    expect(runPool(['acquire', ...REPO(), '--session=first', '--no-free-list', '--growth-max-new=1']).code).toBe(0);
    const r = runPool(['acquire', ...REPO(), '--session=second', '--no-free-list', '--growth-max-new=1']);
    expect(r.code, r.err).toBe(0);
    expect(r.err).not.toMatch(/lane-1 claimed but failed to provision/);
  });

  it('the final error names each lane cause when nothing can be acquired', () => {
    stashInLane1();
    const r = runPool(['acquire', ...REPO(), '--session=picker', '--no-free-list'], { LANE_POOL_ACQUIRE_GROWTH_MAX_NEW: '0' });
    expect(r.code).not.toBe(0);
    expect(r.err).toMatch(/no free lane/);
    expect(r.err).toMatch(/lane causes: lane-1: .*unpushed work/);
  });

  it('real unpushed work is still protected (nothing reset, nothing deleted)', () => {
    stashInLane1();
    runPool(['acquire', ...REPO(), '--session=picker', '--no-free-list', '--growth-max-new=1']);
    expect(git(['stash', 'list'], laneDir(1))).toContain('old wip');
  });
});
