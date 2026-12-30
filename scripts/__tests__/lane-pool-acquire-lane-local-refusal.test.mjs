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
import { writeFileSync, readFileSync, lstatSync, existsSync, mkdtempSync, rmSync, mkdirSync, chmodSync, realpathSync, symlinkSync } from 'node:fs';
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

/** A git shim simulating a PRUNED reference store: `git fsck` run inside the reference repo exits 1. Everything else is real git. */
function installPrunedReferenceShim(mode = 'fail') {
  const shimDir = join(base, 'shimbin');
  mkdirSync(shimDir, { recursive: true });
  const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
  const script = [
    '#!/bin/bash',
    'args=("$@"); while [ "${args[0]}" = "-c" ]; do args=("${args[@]:2}"); done',
    'if [ "${args[0]}" = "fsck" ] && [ "$(pwd -P)" = "$PRUNED_REFERENCE" ]; then',
    '  case "$PRUNED_MODE" in',
    '    hostwide) echo "fatal: No space left on device" >&2; exit 1 ;;',
    '    permission) echo "error: cannot open index: Permission denied" >&2; exit 1 ;;',
    '    casewrong) echo "Missing blob c5718122" >&2; exit 1 ;;',
    '    stdoutmissing) echo "missing blob c5718122"; exit 1 ;;',
    '    timeout) sleep 20; exit 1 ;;',
    '    signal) kill -9 $$ ;;',
    '    *) echo "broken link from tree 0ef17bcd to blob c5718122" >&2; echo "missing blob c5718122" >&2; exit 1 ;;',
    '  esac',
    'fi',
    `exec "${realGit}" "$@"`, '',
  ].join('\n');
  writeFileSync(join(shimDir, 'git'), script);
  chmodSync(join(shimDir, 'git'), 0o755);
  return { PATH: `${shimDir}:${process.env.PATH}`, PRUNED_REFERENCE: realpathSync(referenceDir), PRUNED_MODE: mode };
}
const hasAlternates = n => existsSync(join(laneDir(n), '.git', 'objects', 'info', 'alternates'));

describe('implicit reference: one up-front connectivity check decides whether new lanes borrow from it', () => {
  it('control: a connected reference is borrowed, as before', () => {
    const r = runPool(['provision', '--count=1', ...AUTO()], {}, referenceDir);
    expect(r.code, r.err).toBe(0);
    expect(hasAlternates(1)).toBe(true);
    expect(r.err).not.toMatch(/fsck --connectivity-only/);
  });

  it('a reference that fails the check is logged once and new lanes are cloned without it', () => {
    const r = runPool(['provision', '--count=2', ...AUTO()], installPrunedReferenceShim(), referenceDir);
    expect(r.code, r.err).toBe(0);
    expect(r.err.match(/failed 'git fsck --connectivity-only'/g)).toHaveLength(1);
    for (const n of [1, 2]) {
      expect(hasAlternates(n)).toBe(false);
      expect(git(['rev-parse', 'origin/main'], laneDir(n))).toMatch(/^[0-9a-f]{40}$/);
    }
  });

  it.each([
    ['a host-wide failure', 'hostwide', {}],
    ['a timeout (shared WE_CHILD_TIMEOUT_MS ceiling)', 'timeout', { WE_CHILD_TIMEOUT_MS: '2000' }],
    ['a killed fsck (no exit status)', 'signal', {}],
    ['a permission error (non-zero exit, no connectivity diagnostic)', 'permission', {}],
    ['a differently-cased line (match is case-sensitive)', 'casewrong', {}],
  ])('%s is inconclusive: the reference is kept and the real clone decides', (_name, mode, extraEnv) => {
    const r = runPool(['provision', '--count=1', ...AUTO()], { ...installPrunedReferenceShim(mode), ...extraEnv }, referenceDir);
    expect(r.code, r.err).toBe(0);
    expect(r.err).toMatch(/was inconclusive/);
    expect(r.err).not.toMatch(/new lanes are cloned without it/);
    expect(hasAlternates(1)).toBe(true);
  });

  it('a "missing ..." line on STDOUT with a non-zero exit also counts as proof', () => {
    const r = runPool(['provision', '--count=1', ...AUTO()], installPrunedReferenceShim('stdoutmissing'), referenceDir);
    expect(r.code, r.err).toBe(0);
    expect(r.err).toMatch(/new lanes are cloned without it/);
    expect(hasAlternates(1)).toBe(false);
  });

  it('a rejected reference is not re-attached afterwards by the alternates repair (validated-reference path)', () => {
    // No --origin/--reference: origin and the reference are discovered from the cwd checkout, which is the path that
    // sets alternatesReferencePath (the alternates repair only runs for an ownership-validated reference).
    const discovered = ['--name=localref', '--branch=main', '--no-install'];
    const control = runPool(['provision', '--count=1', ...discovered], {}, referenceDir);
    expect(control.code, control.err).toBe(0);
    expect(hasAlternates(1)).toBe(true); // control: on this path lanes DO borrow from the reference
    rmSync(join(poolRoot, 'localref'), { recursive: true, force: true });
    const r = runPool(['provision', '--count=1', ...discovered], installPrunedReferenceShim(), referenceDir);
    expect(r.code, r.err).toBe(0);
    expect(r.err).toMatch(/new lanes are cloned without it/);
    expect(hasAlternates(1)).toBe(false);
  });

  it('an explicit --reference is never second-guessed (no check, still borrowed)', () => {
    const r = runPool(['provision', '--count=1', ...REPO()], installPrunedReferenceShim());
    expect(r.code, r.err).toBe(0);
    expect(r.err).not.toMatch(/fsck --connectivity-only/);
    expect(hasAlternates(1)).toBe(true);
  });

  it('growth next to a stash lane clones the new lane without a pruned reference', () => {
    expect(runPool(['provision', '--count=1', ...AUTO()], {}, referenceDir).code).toBe(0);
    writeFileSync(join(laneDir(1), 'file.txt'), 'old work\n');
    git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'stash', 'push', '-m', 'old wip'], laneDir(1));
    const r = runPool(['acquire', ...AUTO(), '--session=picker', '--no-free-list', '--growth-max-new=1'], installPrunedReferenceShim(), referenceDir);
    expect(r.code, r.err).toBe(0);
    expect(r.out.trim()).toMatch(/lane-2$/);
    expect(hasAlternates(2)).toBe(false);
  });
});

describe('the refusal memo never writes through a symlink', () => {
  it('a symlinked memo file is replaced, never followed (the target keeps its content)', () => {
    stashInLane1();
    const victim = join(base, 'victim.txt');
    writeFileSync(victim, 'precious\n');
    mkdirSync(join(poolRoot, 'localref'), { recursive: true });
    symlinkSync(victim, join(poolRoot, 'localref', '.acquire-refused-lane-1.json'));
    const r = runPool(['acquire', ...REPO(), '--session=picker', '--no-free-list', '--growth-max-new=1']);
    expect(r.code, r.err).toBe(0);
    expect(readFileSync(victim, 'utf8')).toBe('precious\n');
  });

  it('the memo is a plain file directly in the pool dir (no subdirectory to swap), replacing the symlink', () => {
    stashInLane1();
    const victim = join(base, 'victim2.txt');
    writeFileSync(victim, 'precious\n');
    symlinkSync(victim, join(poolRoot, 'localref', '.acquire-refused-lane-1.json'));
    expect(runPool(['acquire', ...REPO(), '--session=picker', '--no-free-list', '--growth-max-new=1']).code).toBe(0);
    const memo = join(poolRoot, 'localref', '.acquire-refused-lane-1.json');
    expect(lstatSync(memo).isSymbolicLink()).toBe(false);
    expect(lstatSync(memo).isFile()).toBe(true);
    expect(existsSync(join(poolRoot, 'localref', '.acquire-refused'))).toBe(false);
    expect(readFileSync(victim, 'utf8')).toBe('precious\n');
  });
});

describe('unproven unpushed evidence stays a pool-wide failure', () => {
  it('a failed remote-sha probe (empty set) is NOT tagged lane-local: no refusal memo, growth stays stopped', () => {
    stashInLane1();
    // An unreadable listing of the tracking refs makes localRemoteShas() fail closed with an EMPTY set.
    // (A lane's own non-standard fetch lines no longer do: the pool writes them back before it fetches.)
    const shimDir = join(base, 'probebin');
    mkdirSync(shimDir, { recursive: true });
    const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    writeFileSync(join(shimDir, 'git'), `#!/bin/sh\ncase "$*" in *"for-each-ref --format=%(objectname) %(refname) %(symref)"*) exit 1 ;; esac\nexec "${realGit}" "$@"\n`, { mode: 0o755 });
    const r = runPool(['acquire', ...REPO(), '--session=picker', '--no-free-list', '--growth-max-new=1'], { PATH: `${shimDir}:${process.env.PATH}` });
    expect(r.code, r.err + r.out).not.toBe(0);
    expect(existsSync(join(poolRoot, 'localref', '.acquire-refused-lane-1.json'))).toBe(false);
    expect(r.err).toMatch(/failed to provision/);
    expect(git(['stash', 'list'], laneDir(1))).toContain('old wip');
  });
});

describe('recovery never reclaims a lane this call refused for unpushed work', () => {
  it('a stale-leased stash lane (a recovery candidate) keeps its work and nothing is salvaged to origin', () => {
    stashInLane1();
    writeFileSync(join(laneDir(1), '.git', '.lane-lease'), JSON.stringify({ lane: 1, holder: 'old-holder', session: 'old', ownerSession: 'old', acquiredAt: '2020-01-01T00:00:00.000Z', ttlMinutes: 1 }));
    const before = git(['ls-remote', originDir]);
    const r = runPool(['acquire', ...REPO(), '--session=picker', '--no-free-list'], { LANE_POOL_NO_RECOVER: '', LANE_POOL_ACQUIRE_GROWTH_MAX_NEW: '0' });
    expect(r.code).not.toBe(0);
    expect(git(['stash', 'list'], laneDir(1))).toContain('old wip');
    expect(git(['ls-remote', originDir])).toBe(before);
    // The refused lane is not even offered to recovery (it is not counted as kept, leased or skipped).
    expect(r.err).toMatch(/auto-recover: reclaimed 0, kept-unpushed 0, leased 0, skipped 0, salvaged none/);
  });
});

describe('acquire: a lane-local refusal does not freeze the pool', () => {
  it('a stash-only lane is refused and marked, growth still runs and acquire succeeds on a new lane', () => {
    stashInLane1();
    const r = runPool(['acquire', ...REPO(), '--session=picker', '--no-free-list', '--growth-max-new=1']);
    expect(r.code, r.err).toBe(0);
    expect(r.out.trim()).toMatch(/lane-2$/);
    expect(existsSync(join(poolRoot, 'localref', '.acquire-refused-lane-1.json'))).toBe(true);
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

  it('a later failed acquire includes each memoized refusal cause exactly once', () => {
    stashInLane1();
    expect(runPool(['provision', '--count=2', ...REPO()]).code).toBe(0);
    writeFileSync(join(laneDir(2), 'file.txt'), 'other old work\n');
    git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'stash', 'push', '-m', 'other old wip'], laneDir(2));
    const args = ['acquire', ...REPO(), '--no-free-list', '--growth-max-new=0'];
    const first = runPool([...args, '--session=first']);
    expect(first.code).not.toBe(0);
    expect(first.err).toMatch(/lane causes: lane-1: .*unpushed work.*; lane-2: .*unpushed work/);

    const later = runPool([...args, '--session=later', '--wait-ms=1000']);
    expect(later.code).not.toBe(0);
    expect(later.err).not.toMatch(/claimed but failed to provision/);
    const finalError = later.err.trim().split('\n').at(-1);
    expect(finalError).toMatch(/lane causes: lane-1: .*unpushed work.*; lane-2: .*unpushed work/);
    expect(finalError.match(/lane-1: /g)).toHaveLength(1);
    expect(finalError.match(/lane-2: /g)).toHaveLength(1);
    expect(git(['stash', 'list'], laneDir(1))).toContain('old wip');
    expect(git(['stash', 'list'], laneDir(2))).toContain('other old wip');
  });

  it('memoized causes are bounded and stay on the final error line', () => {
    expect(runPool(['provision', '--count=1', ...REPO()]).code).toBe(0);
    writeFileSync(join(poolRoot, 'localref', '.acquire-refused-lane-1.json'), JSON.stringify({
      lane: 1, atMs: Date.now(), cause: `lane-1: saved refusal\n\u001b${'x'.repeat(2500)}\ntruncated tail`,
    }));
    const r = runPool(['acquire', ...REPO(), '--session=picker', '--no-free-list', '--growth-max-new=0']);
    expect(r.code).not.toBe(0);
    const finalError = r.err.trim().split('\n').at(-1);
    expect(finalError).toContain('lane causes: lane-1: saved refusal  xxx');
    expect(finalError).not.toContain('\u001b');
    expect(finalError).not.toContain('truncated tail');
    expect(finalError.length).toBeLessThan(2300);
  });

  it('an active memo with no string cause still identifies the refused lane', () => {
    expect(runPool(['provision', '--count=1', ...REPO()]).code).toBe(0);
    writeFileSync(join(poolRoot, 'localref', '.acquire-refused-lane-1.json'), JSON.stringify({
      lane: 1, atMs: Date.now(), cause: null,
    }));
    const r = runPool(['acquire', ...REPO(), '--session=picker', '--no-free-list', '--growth-max-new=0']);
    expect(r.code).not.toBe(0);
    expect(r.err).toContain('lane causes: lane-1: recent acquire refusal (cause unavailable)');
  });

  it('real unpushed work is still protected (nothing reset, nothing deleted)', () => {
    stashInLane1();
    runPool(['acquire', ...REPO(), '--session=picker', '--no-free-list', '--growth-max-new=1']);
    expect(git(['stash', 'list'], laneDir(1))).toContain('old wip');
  });
});
