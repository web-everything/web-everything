/** @file lane-pool-reset-windows.test.mjs — what a lane's settings say just before a reset or a checkout. */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { withGhStub } from './fixtures/shared-git-fixture.mjs';

const SCRIPT = resolve('scripts/lane-pool.mjs');
const git = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const commit = (cwd, message) => git(['-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '--quiet', '-am', message], cwd);
let base, originDir, referenceDir, poolRoot, binDir, env, real;

function runPool(args) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args, `--origin=${originDir}`, `--reference=${referenceDir}`,
    '--name=reset-windows', '--branch=main', '--no-install'], { encoding: 'utf8', timeout: 60_000, env });
  return { code: r.status ?? 1, out: r.stdout || '', err: r.stderr || '' };
}
const lane = () => join(poolRoot, 'reset-windows', 'lane-2');
const stub = (body) => writeFileSync(join(binDir, 'git'), `#!/bin/sh\n${body}\nexec "${real}" "$@"\n`, { mode: 0o755 });

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'lane-reset-windows-')));
  originDir = join(base, 'origin.git');
  referenceDir = join(base, 'reference');
  poolRoot = join(base, 'pool');
  binDir = join(base, 'bin');
  mkdirSync(binDir);
  real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
  // No live session and no live process, so the owner of a lane is never taken to be at work.
  writeFileSync(join(binDir, 'claude'), '#!/bin/sh\necho "[]"\n', { mode: 0o755 });
  writeFileSync(join(binDir, 'lsof'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  env = withGhStub({ ...process.env, LANE_POOL_ROOT: poolRoot, HOME: base, PATH: `${binDir}:${process.env.PATH}`,
    LANE_SESSION: 'reset-windows-test', WE_LANE_SALVAGE_QUIET_MIN: '0', WE_LANE_SALVAGE_DIR: join(base, 'salvage') });
  git(['init', '--quiet', '--bare', '--initial-branch=main', originDir]);
  git(['clone', '--quiet', originDir, referenceDir]);
  writeFileSync(join(referenceDir, 'file.txt'), 'v1\n');
  git(['add', 'file.txt'], referenceDir);
  commit(referenceDir, 'v1');
  git(['push', '--quiet', 'origin', 'main'], referenceDir);
  const r = runPool(['provision', '--count=2']);
  expect(r.code, r.err).toBe(0);
});
afterEach(() => { rmSync(base, { recursive: true, force: true }); });

describe('a remembered origin ref that changes after the reclaim fetch', () => {
  it.each([['reclaim', []], ['reclaim --salvage', ['--salvage']]])('%s keeps HEAD and files when origin/main moves after the first fetch ancestry check', (_name, more) => {
    const dir = lane();
    const head = git(['rev-parse', 'HEAD'], dir);
    writeFileSync(join(dir, 'file.txt'), 'not fetched\n');
    commit(dir, 'not fetched');
    const notFetched = git(['rev-parse', 'HEAD'], dir);
    git(['reset', '--hard', head], dir);
    writeFileSync(join(referenceDir, 'file.txt'), 'v2\n');
    commit(referenceDir, 'v2');
    git(['push', '--quiet', 'origin', 'main'], referenceDir);
    const fetched = join(base, 'fetched');
    const moved = join(base, 'moved');
    // Only a lane with something to save takes the salvage path.
    if (more.length) writeFileSync(join(dir, 'unsaved.txt'), 'work\n');
    // Return the first check's real successful result, then change the ref before reclaim's final check.
    stub(`case " $* " in
*" fetch "*" --refmap= "*) "${real}" "$@"; code=$?; if [ "$(pwd -P)" = '${dir}' ] && [ "$code" -eq 0 ]; then : > '${fetched}'; fi; exit $code;;
*" merge-base --is-ancestor refs/remotes/origin/main FETCH_HEAD "*) "${real}" "$@"; code=$?; if [ "$(pwd -P)" = '${dir}' ] && [ -e '${fetched}' ] && [ ! -e '${moved}' ] && [ "$code" -eq 0 ]; then "${real}" update-ref refs/remotes/origin/main '${notFetched}'; : > '${moved}'; fi; exit $code;;
esac`);
    const r = runPool(['reclaim', '--lane=2', '--json', ...more]);
    expect(r.code, r.err + r.out).toBe(0);
    expect(existsSync(moved), r.err + r.out).toBe(true);
    expect(git(['rev-parse', 'refs/remotes/origin/main'], dir)).toBe(notFetched);
    expect(git(['rev-parse', 'HEAD'], dir), r.err + r.out).toBe(head);
    expect(readFileSync(join(dir, 'file.txt'), 'utf8')).toBe('v1\n');
    if (more.length) expect(readFileSync(join(dir, 'unsaved.txt'), 'utf8')).toBe('work\n');
    expect(r.out).toContain('"kept": true');
    expect(r.out).toContain("origin/main is not what this fetch brought from the pool's origin");
  });
});

describe('a setting that arrives once a salvage save is made', () => {
  it('is read before the reset, so nothing it names runs', () => {
    const ran = join(base, 'ran');
    const set = join(base, 'set');
    // Lane 2 stands one commit behind origin, with a file of its own to save.
    writeFileSync(join(referenceDir, 'file.txt'), 'v2\n');
    commit(referenceDir, 'v2');
    git(['push', '--quiet', 'origin', 'main'], referenceDir);
    const dir = lane();
    git(['fetch', '--quiet', 'origin'], dir);
    writeFileSync(join(dir, 'unsaved.txt'), 'work\n');
    // The setting arrives with the first look at the lane after the save.
    stub(`case " $* " in *" status --porcelain --untracked-files=normal "*) "${real}" "$@"; code=$?; if [ -n "$(ls -A '${join(base, 'salvage')}' 2>/dev/null)" ] && [ ! -e '${set}' ]; then : > '${set}'; "${real}" -C '${dir}' config filter.late.smudge "touch '${ran}'; cat"; mkdir -p '${dir}/.git/info'; echo 'file.txt filter=late' > '${dir}/.git/info/attributes'; fi; exit $code;; esac`);
    const r = runPool(['reclaim', '--lane=2', '--salvage']);
    expect(existsSync(set), r.out + r.err).toBe(true);
    expect(existsSync(ran), r.out + r.err).toBe(false);
    // The lane was still reset: the read that removed the setting did not stop the reclaim.
    expect(readFileSync(join(dir, 'file.txt'), 'utf8'), r.out + r.err).toBe('v2\n');
  });
});

describe('a work tree set right before the reset or checkout', () => {
  it.each([
    ['reclaim', 'reset', []], ['reclaim --salvage', 'reset', ['--salvage']],
    ['refresh', 'reset', []], ['acquire', 'checkout', ['--session=second']],
  ])('%s writes and deletes nothing there at the %s', (name, verb, extra) => {
    if (name === 'reclaim --salvage') writeFileSync(join(lane(), 'unsaved.txt'), 'work\n');
    const other = join(base, 'other');
    const done = join(base, 'set');
    mkdirSync(other);
    writeFileSync(join(other, 'only-here.txt'), 'kept\n');
    stub(`case " $* " in *" ${verb} "*) if [ "$(pwd -P)" = "${lane()}" ] && [ ! -e '${done}' ]; then : > '${done}'; "${real}" -C '${lane()}' config core.worktree '${other}'; fi;; esac`);
    const r = runPool([name.split(' ')[0], '--lane=2', ...extra]);
    expect(existsSync(done), r.out + r.err).toBe(true);
    expect(readdirSync(other), r.out + r.err).toEqual(['only-here.txt']);
  });
});
