/**
 * @file scripts/__tests__/lane-pool-borrowers.test.mjs
 * @description `lane-pool.mjs trim` and `remove` keep a lane while another copy borrows its git data or its
 *   `node_modules`, keep every lane when the look for such copies cannot finish, and never move a lane before the
 *   last look. Made-up origin, pool and copies in one temp folder per test; the real pool is never read.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../lane-pool.mjs', import.meta.url));
let fixtureRoot, origin, reference, base, poolRoot, review, preload;
const LIVE_AT = '2030-01-01T00:00:00.000Z';
const fixtureEnv = () => ({ PATH: process.env.PATH, HOME: fixtureRoot, TMPDIR: fixtureRoot,
  GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0',
  GIT_AUTHOR_DATE: LIVE_AT, GIT_COMMITTER_DATE: LIVE_AT, WE_UNDER_TEST: '1' });
const git = (args, cwd = fixtureRoot) => execFileSync('git', args, { cwd, env: fixtureEnv(), timeout: 10_000, maxBuffer: 1024 * 1024, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const poolDir = () => join(poolRoot, 'borrowtest');
const lane = (n) => join(poolDir(), `lane-${n}`);
const marker = (n) => join(lane(n), '.git', '.lane-lease');
const argv = (args) => [script, ...args, `--origin=${origin}`, `--reference=${reference}`, '--name=borrowtest', '--branch=main', '--no-install'];
const env = (extra = {}) => ({ ...fixtureEnv(), LANE_POOL_ROOT: poolRoot, ...extra });
const run = (args, extra) => spawnSync(process.execPath, ['--import', preload, ...argv(args)], { cwd: base || reference, encoding: 'utf8', timeout: 30_000, maxBuffer: 1024 * 1024, killSignal: 'SIGKILL', env: env(extra) });
const trim = (extra, ...args) => {
  const r = run(['trim', '--max=0', '--json', ...args], extra);
  expect(r.status, r.stderr).toBe(0);
  return JSON.parse(r.stdout);
};
const kept = (report, n) => report.kept.find((k) => k.lane === n);
const bothThere = () => expect([1, 2].map((n) => existsSync(join(lane(n), 'file.txt')))).toEqual([true, true]);
const nothingLeft = () => expect(readdirSync(poolDir()).filter((e) => /^\.(trash|kept)-/.test(e))).toEqual([]);
/** A rename changes this time of a folder, work below its `.git` does not: equal means the lane was never moved. */
const lastMove = (n) => statSync(lane(n)).ctimeMs;
/** Lane `n` gets a lease of `session`, by default one that ended long ago. */
const leased = (n, session, acquiredAt = '2020-01-01T00:00:00.000Z') => writeFileSync(marker(n), JSON.stringify({ session, acquiredAt, ttlMinutes: 240 }));
/** A review copy that borrows lane `n`'s git data. */
const borrow = (n, name = 'review') => {
  git(['clone', '--quiet', '--shared', lane(n), join(review, name)]);
  return join(review, name);
};
/** Stop a run at `stage` ('evaluated': after the first look; 'claimed': the first one, lane 2, is locked, before the second look;
 *  'looked': after it, before the move;
 *  'checked': its lock was checked for the last time; 'moved': it lies in the trash, not yet confirmed), do `during`,
 *  let it go on. */
const pausedAt = async (stage, args, during, extra) => {
  const barrier = join(base, 'barrier');
  const child = spawn(process.execPath, ['--import', preload, ...argv(args)], { cwd: base, timeout: 40_000, killSignal: 'SIGKILL', env: env({ LANE_POOL_TRIM_TEST_BARRIER: barrier, LANE_POOL_TRIM_TEST_BARRIER_AT: stage, ...extra }) });
  let out = '', err = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { err += d; });
  const done = new Promise((res) => child.on('exit', res));
  for (let i = 0; i < 600 && !existsSync(`${barrier}.ready`); i++) await new Promise((r) => setTimeout(r, 50));
  try { expect(existsSync(`${barrier}.ready`)).toBe(true); during(); } finally { writeFileSync(`${barrier}.go`, ''); }
  return { status: await done, out, err };
};

beforeAll(() => {
  fixtureRoot = mkdtempSync(join(tmpdir(), 'lane-borrowers-fixture-'));
  preload = join(fixtureRoot, 'inject.mjs');
  // A fixed clock and host name, and no command but git. The look itself is the real one, in the fixture's own folders.
  writeFileSync(preload, `
import { syncBuiltinESMExports } from 'node:module';
import cp from 'node:child_process';
import os from 'node:os';
import fs, { existsSync, readdirSync } from 'node:fs';
// FIXTURE_LOCK_STUCK: the selected lane's mutation lock cannot be released after its lease disappears or moves.
const rename = fs.renameSync;
fs.renameSync = (from, to) => {
  const lane = process.env.FIXTURE_LOCK_STUCK_LANE || '2';
  if (process.env.FIXTURE_LOCK_STUCK && String(to).includes('.lane-' + lane + '.lease-mutation-lock.released-')
    && !existsSync(String(from).replace('.lane-' + lane + '.lease-mutation-lock', 'lane-' + lane + '/.git/.lane-lease'))) throw Error('made-up release fault');
  return rename(from, to);
};
// FIXTURE_PROBE_THROWS: the remote probe cannot clean up after itself, so it throws instead of answering.
const remove = fs.rmSync;
fs.rmSync = (path, options) => {
  if (process.env.FIXTURE_PROBE_THROWS && fs.existsSync(process.env.FIXTURE_PROBE_THROWS) && String(path).includes('lane-remote-probe-')) throw Error('made-up probe fault');
  return remove(path, options);
};
const clockStart = performance.now();
const NativeDate = Date;
globalThis.Date = class extends NativeDate {
  constructor(...args) { super(...(args.length ? args : [Date.now()])); }
  static now() { return NativeDate.parse(${JSON.stringify(LIVE_AT)}) + Math.floor(performance.now() - clockStart); }
};
os.homedir = () => process.env.HOME;
os.hostname = () => 'borrower-fixture';
const execute = cp.execFileSync;
cp.execFileSync = (command, args, options) => {
  if (command === 'ps' || command === '/bin/ps' || command === 'pgrep' || command === 'launchctl') return '';
  if (command === 'ls') {
    if (!args.at(-1).startsWith(process.env.HOME)) throw Error('listing outside fixture');
    return readdirSync(args.at(-1)).filter(name => !name.startsWith('.')).join('\\n');
  }
  if (command === process.execPath) return execute(command, args, options);
  if (command !== 'git') throw Error('fixture refuses external command: ' + command);
  if (!options?.cwd?.startsWith(process.env.HOME)) throw Error('git cwd outside fixture: ' + options?.cwd);
  return execute(command, args, { ...options, env: { ...process.env, ...options?.env } });
};
syncBuiltinESMExports();
`);
  origin = join(fixtureRoot, 'origin.git');
  reference = join(fixtureRoot, 'reference');
  git(['init', '--quiet', '--bare', '--initial-branch=main', origin]);
  git(['clone', '--quiet', origin, reference]);
  writeFileSync(join(reference, 'file.txt'), 'v1\n');
  writeFileSync(join(reference, '.gitignore'), 'node_modules\n');
  git(['add', '.'], reference);
  git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '--quiet', '-m', 'v1'], reference);
  git(['push', '--quiet', 'origin', 'main'], reference);
});
afterAll(() => rmSync(fixtureRoot, { recursive: true, force: true }));
beforeEach(() => {
  base = mkdtempSync(join(fixtureRoot, 'lane-borrowers-'));
  poolRoot = join(base, 'pool');
  review = join(base, 'rev123.abc');
  mkdirSync(review);
  const r = run(['provision', '--count=2']);
  expect(r.status, r.stderr).toBe(0);
});
afterEach(() => {
  rmSync(base, { recursive: true, force: true });
  git(['clean', '-ffdxq'], reference);
});

describe('trim', () => {
  it('keeps a lane whose git data a review copy borrows, and still removes the free one', () => {
    const copy = borrow(2);
    const report = trim();
    expect(report.removed).toEqual([1]);
    expect(kept(report, 2)).toMatchObject({ kind: 'borrowed', reason: expect.stringContaining('rev123.abc') });
    expect(report.lookFailed).toBe(null);
    expect(existsSync(lane(2))).toBe(true);
    expect(git(['log', '--oneline'], copy)).toContain('v1'); // the borrower still works
  });

  it('keeps a lane whose node_modules a copy links to', () => {
    mkdirSync(join(lane(2), 'node_modules'));
    symlinkSync(join(lane(2), 'node_modules'), join(review, 'node_modules'));
    const report = trim();
    expect(report.removed).toEqual([1]);
    expect(kept(report, 2).kind).toBe('borrowed');
    expect(existsSync(join(lane(2), 'node_modules'))).toBe(true);
  });

  it('takes the next lane down instead of a borrowed one', () => {
    borrow(2);
    expect(trim({}, '--max=1').removed).toEqual([1]);
  });

  it('removes nothing and says so when the look runs out of time', () => {
    const r = run(['trim', '--max=0', '--json'], { LANE_POOL_BORROWER_LOOK_MS: '0' });
    const report = JSON.parse(r.stdout);
    expect(report.removed).toEqual([]);
    expect(report.lookFailed).toContain('not finished');
    expect(kept(report, 1).kind).toBe('unknown');
    expect(r.stderr).toContain('no lane removed');
    bothThere();
  });

  it('removes nothing when one copy cannot be understood', () => {
    mkdirSync(join(review, 'odd', '.git', 'objects', 'info'), { recursive: true });
    writeFileSync(join(review, 'odd', '.git', 'objects', 'info', 'alternates'), '"/never closed\n');
    expect(trim().removed).toEqual([]);
    bothThere();
  });

  it('a dry run names the borrowed lane too', () => {
    borrow(2);
    const report = trim({}, '--dry-run');
    expect(report.removed).toEqual([1]);
    expect(kept(report, 2).kind).toBe('borrowed');
    bothThere();
  });

  it.each(['evaluated', 'claimed'])('finds a copy made after the first look (%s); the lane never leaves its place', async (stage) => {
    let copy;
    const before = lastMove(2);
    const { out } = await pausedAt(stage, ['trim', '--max=0', '--json'], () => {
      bothThere();
      nothingLeft();
      copy = borrow(2);
    });
    const report = JSON.parse(out);
    expect(report.removed).toEqual([1]);
    expect(kept(report, 2).kind).toBe('borrowed');
    expect(git(['log', '--oneline'], copy)).toContain('v1');
    expect(existsSync(marker(2))).toBe(false); // the run's own lock is gone again
    expect(lastMove(2)).toBe(before);
    nothingLeft();
  }, 60_000);

  it('a second look that fails keeps every lane and takes the locks off', async () => {
    const { out } = await pausedAt('claimed', ['trim', '--max=0', '--json'], () => writeFileSync(join(review, '.git'), 'odd\n'));
    const report = JSON.parse(out);
    expect(report.removed).toEqual([]);
    expect(report.lookFailed).toContain('names no git folder');
    bothThere();
    expect([1, 2].map((n) => existsSync(marker(n)))).toEqual([false, false]);
  }, 60_000);

  it('work that appears in a locked lane before the second look keeps it', async () => {
    const { out } = await pausedAt('claimed', ['trim', '--max=0', '--json'], () => writeFileSync(join(lane(2), 'work.txt'), 'new'));
    const report = JSON.parse(out);
    expect(report.removed).toEqual([1]);
    expect(kept(report, 2).kind).toBe('work');
    expect(existsSync(join(lane(2), 'work.txt'))).toBe(true);
    expect(existsSync(marker(2))).toBe(false);
  }, 60_000);

  it('nothing is moved before the second look is done', async () => {
    const { out } = await pausedAt('looked', ['trim', '--max=0', '--json'], () => {
      bothThere();
      nothingLeft();
      expect([1, 2].map((n) => existsSync(marker(n)))).toEqual([true, true]);
    });
    expect(JSON.parse(out).removed).toEqual([1, 2]);
    nothingLeft();
  }, 60_000);

  it('a run that breaks off leaves the lanes in place and without its locks', () => {
    const r = run(['trim', '--max=0'], { LANE_POOL_TRIM_TEST_BARRIER: join(base, 'missing', 'x'), LANE_POOL_TRIM_TEST_BARRIER_AT: 'looked' });
    expect(r.status).not.toBe(0);
    bothThere();
    expect([1, 2].map((n) => existsSync(marker(n)))).toEqual([false, false]);
  });

  it('takes its lock off a kept lane also when the lease file is busy for a moment', async () => {
    const busy = join(poolDir(), '.lane-2.lease-mutation-lock');
    await pausedAt('claimed', ['trim', '--max=0', '--json'], () => {
      borrow(2);
      mkdirSync(busy);
      setTimeout(() => rmdirSync(busy), 1500);
    });
    expect(existsSync(lane(2))).toBe(true);
    expect(existsSync(marker(2))).toBe(false);
  }, 60_000);

  it('exits 1 when its own lock stays on a kept lane, and still finishes the other lanes', async () => {
    const { status, out } = await pausedAt('claimed', ['trim', '--max=0', '--json'], () => {
      borrow(2);
      mkdirSync(join(poolDir(), '.lane-2.lease-mutation-lock')); // somebody else's, and it never goes away
    });
    expect(status).toBe(1);
    expect(JSON.parse(out).removed).toEqual([1]);
    expect(existsSync(join(lane(2), 'file.txt'))).toBe(true);
    expect(readFileSync(marker(2), 'utf8')).toContain('lane-pool-trim');
    nothingLeft();
  }, 60_000);

  it('exits 1 when a mutation lock is left behind, and still finishes the other lanes', async () => {
    const { status, out } = await pausedAt('evaluated', ['trim', '--max=0', '--json'], () => writeFileSync(join(lane(2), 'work.txt'), 'new'), { FIXTURE_LOCK_STUCK: '1' });
    expect(status).toBe(1);
    expect(JSON.parse(out).removed).toEqual([1]);
    expect(existsSync(join(lane(2), 'work.txt'))).toBe(true);
    expect(existsSync(join(poolDir(), '.lane-2.lease-mutation-lock'))).toBe(true);
    nothingLeft();
  }, 60_000);

  it('a new borrower is refused while the lane is locked', async () => {
    let refused;
    await pausedAt('claimed', ['trim', '--max=1', '--json'], () => { refused = run(['acquire', '--lane=2', '--session=late', '--no-reset']); });
    expect(refused.status).not.toBe(0);
    expect(refused.stderr).toContain('lane-pool-trim');
  }, 60_000);
});

it.each(['trim --max=0', 'remove --lane=2'])('%s puts a lane back that changed hands at the very last moment', async (args) => {
  leased(2, 'first', args.startsWith('trim') ? undefined : LIVE_AT);
  await pausedAt('checked', args.split(' '), () => leased(2, 'second', LIVE_AT));
  expect(existsSync(join(lane(2), 'file.txt'))).toBe(true);
  expect(readFileSync(marker(2), 'utf8')).toContain('second');
  nothingLeft();
}, 60_000);

it.each([
  ['trim --max=0', 'absolute'], ['trim --max=0', 'relative'], ['remove --lane=2', 'absolute'], ['remove --lane=2', 'relative'],
])('%s keeps a lane referenced through a symlinked gitdir file (%s path)', (args, kind) => {
  const copy = join(review, 'linked');
  mkdirSync(copy);
  // git reads a relative `gitdir:` from the folder of the link, not of the file it leads to.
  const target = join(lane(2), '.git');
  writeFileSync(join(base, 'pointer'), `gitdir: ${kind === 'absolute' ? target : relative(copy, target)}\n`);
  symlinkSync(join(base, 'pointer'), join(copy, '.git'));
  run(args.split(' '));
  expect(existsSync(join(lane(2), 'file.txt'))).toBe(true);
  expect(git(['log', '--oneline'], copy)).toContain('v1');
});

/** A lease that changes while the lane lies in the trash, as a writer without the mutation lock can do. */
const renewInTrash = () => {
  const [trash] = readdirSync(poolDir()).filter((e) => e.startsWith('.trash-2-'));
  writeFileSync(join(poolDir(), trash, '.git', '.lane-lease'), JSON.stringify({ session: 'second', acquiredAt: LIVE_AT, ttlMinutes: 240 }));
};

it.each(['trim --max=0', 'remove --lane=2'])('%s moves a lane back out of the trash when its lease changed during the move', async (args) => {
  leased(2, 'first', args.startsWith('trim') ? undefined : LIVE_AT);
  await pausedAt('moved', args.split(' '), renewInTrash);
  expect(existsSync(join(lane(2), 'file.txt'))).toBe(true);
  expect(readFileSync(marker(2), 'utf8')).toContain('second');
  nothingLeft();
}, 60_000);

it.each(['trim --max=0', 'remove --lane=2'])('%s parks a renewed lane it cannot move back, and never deletes it', async (args) => {
  leased(2, 'first', args.startsWith('trim') ? undefined : LIVE_AT);
  await pausedAt('moved', args.split(' '), () => {
    renewInTrash();
    mkdirSync(join(lane(2), 'in-the-way'), { recursive: true }); // the move back cannot replace a folder that is not empty
  });
  const [parked] = readdirSync(poolDir()).filter((e) => e.startsWith('.kept-lane-2-'));
  expect(readFileSync(join(poolDir(), parked, '.git', '.lane-lease'), 'utf8')).toContain('second');
  expect(existsSync(join(poolDir(), parked, 'file.txt'))).toBe(true);
}, 60_000);

it('trim takes its lock off when the work check of a locked lane throws', async () => {
  // A commit made after the first look sends the second look to the remote, and that probe breaks off.
  const failure = join(base, 'probe-fails');
  const { status, err } = await pausedAt('evaluated', ['trim', '--max=0', '--json'], () => {
    writeFileSync(join(lane(2), 'work.txt'), 'new');
    git(['add', 'work.txt'], lane(2));
    git(['-c', 'user.email=t@t.com', '-c', 'user.name=t', 'commit', '--quiet', '-m', 'work'], lane(2));
    writeFileSync(failure, '');
  }, { FIXTURE_PROBE_THROWS: failure });
  expect(status).not.toBe(0);
  expect(err).toContain('made-up probe fault');
  bothThere();
  expect(existsSync(marker(2))).toBe(false);
}, 60_000);

describe.each(['trim --max=0 --json', 'remove --all'])('%s removal safeguards', (command) => {
  it('exits 1 after a moved lane leaves a mutation lock, and still deletes and unmaps every selected lane', () => {
    const registry = join(reference, '.claude', 'lane-ports.json');
    mkdirSync(join(reference, '.claude'), { recursive: true });
    const unrelated = { lane: 1, repo: 'other-pool' };
    writeFileSync(registry, JSON.stringify({
      first: { lane: 1, repo: 'borrowtest' }, second: { lane: 2, repo: 'borrowtest' }, unrelated,
    }));
    // Fail on the first move, so the test also requires a later lane to finish.
    const first = command.startsWith('trim') ? 2 : 1;
    const r = run(command.split(' '), { FIXTURE_LOCK_STUCK: '1', FIXTURE_LOCK_STUCK_LANE: String(first) });
    expect(r.status, r.stderr).toBe(1);
    expect([1, 2].map((n) => existsSync(lane(n))), r.stderr).toEqual([false, false]);
    nothingLeft();
    expect(JSON.parse(readFileSync(registry, 'utf8'))).toEqual({ unrelated });
    expect(existsSync(join(poolDir(), `.lane-${first}.lease-mutation-lock`))).toBe(true);
    if (command.startsWith('trim')) expect(JSON.parse(r.stdout).removed).toEqual([1, 2]);
  });

  it.each(['odd', '{}', '{"session":"holder"}', '{"session":"holder","acquiredAt":"invalid"}'])('keeps an unreadable or incomplete lease without rewriting it: %s', (body) => {
    writeFileSync(marker(1), body);
    const before = lastMove(1);
    const r = run(command.split(' '));
    expect(r.status, r.stderr).toBe(command.startsWith('trim') ? 0 : 1);
    expect(lastMove(1)).toBe(before);
    expect(readFileSync(marker(1), 'utf8')).toBe(body);
    expect(existsSync(lane(2))).toBe(false);
    if (command.startsWith('trim')) expect(kept(JSON.parse(r.stdout), 1).kind).toBe('unknown');
    expect(r.stderr + r.stdout).toContain('its lease file cannot be read');
    nothingLeft();
  });

  it('keeps the lane without moving it when the mutation lock is held at the final check', async () => {
    const target = command.startsWith('trim') ? 2 : 1;
    // A live lease on remove avoids a later claim cleanup masking the move result.
    if (command.startsWith('remove')) leased(target, 'holder', LIVE_AT);
    const before = lastMove(target);
    const { status, out, err } = await pausedAt('checked', command.split(' '), () => {
      mkdirSync(join(poolDir(), `.lane-${target}.lease-mutation-lock`));
    });
    expect(status).toBe(1);
    expect(lastMove(target)).toBe(before);
    expect(existsSync(join(lane(target), 'file.txt'))).toBe(true);
    expect(out + err).toContain('removal lock failed');
    expect(existsSync(lane(target === 1 ? 2 : 1))).toBe(false);
    nothingLeft();
  }, 60_000);
});

describe('remove', () => {
  it.each(['evaluated', 'claimed', 'looked', 'checked'])('keeps a lane renewed by its existing holder during remove (%s)', async (stage) => {
    leased(1, 'holder', LIVE_AT);
    const lease = JSON.parse(readFileSync(marker(1), 'utf8'));
    const renewed = JSON.stringify({ ...lease, renewedAt: '2030-01-01T00:01:00.000Z' }) + '\n';
    const before = lastMove(1);
    const { status } = await pausedAt(stage, ['remove', '--lane=1'], () => writeFileSync(marker(1), renewed));
    expect(status).toBe(1);
    expect(lastMove(1)).toBe(before);
    bothThere();
    expect(readFileSync(marker(1), 'utf8')).toBe(renewed);
    nothingLeft();
  }, 60_000);

  it.each(['--lane=2', '--lane=2 --force', '--all', '--all --force'])('keeps a borrowed lane and exits 1: %s', (flags) => {
    const args = flags.split(' ');
    const registry = join(reference, '.claude', 'lane-ports.json');
    mkdirSync(join(reference, '.claude'), { recursive: true });
    const ports = { first: { lane: 1, repo: 'borrowtest' }, second: { lane: 2, repo: 'borrowtest' } };
    writeFileSync(registry, JSON.stringify(ports));
    borrow(2);
    const r = run(['remove', ...args]);
    expect(r.status).toBe(1);
    expect(r.stderr + r.stdout).toMatch(/lane-2: kept .*rev123/);
    expect(existsSync(join(lane(2), 'file.txt'))).toBe(true);
    expect(existsSync(lane(1))).toBe(args[0] !== '--all');
    // A kept lane still serves: only a removed lane loses its page mapping.
    expect(JSON.parse(readFileSync(registry, 'utf8'))).toEqual(args[0] === '--all' ? { second: ports.second } : ports);
    nothingLeft();
  });

  it('keeps a lane that a review folder link points straight at', () => {
    const alias = join(base, 'rev123.alias');
    symlinkSync(lane(1), alias);
    const r = run(['remove', '--lane=1']);
    expect(r.status).toBe(1);
    expect(r.stderr + r.stdout).toMatch(/lane-1: kept .*rev123\.alias/);
    expect(existsSync(join(alias, 'file.txt'))).toBe(true);
    nothingLeft();
  });

  it('keeps the lane when the look runs out of time', () => {
    expect(run(['remove', '--lane=1'], { LANE_POOL_BORROWER_LOOK_MS: '0' }).status).toBe(1);
    bothThere();
  });

  it('a dry run says which lane would stay, and exits 0', () => {
    borrow(2);
    const r = run(['remove', '--all', '--dry-run']);
    expect(r.status).toBe(0);
    expect(r.stderr + r.stdout).toMatch(/lane-2: kept/);
    expect(r.stderr + r.stdout).toMatch(/would remove lane-1/);
    bothThere();
  });

  it('explicit discard removes a lane with uncommitted work, and one with a lease', () => {
    writeFileSync(join(lane(1), 'work.txt'), 'x');
    expect(run(['acquire', '--lane=2', '--session=holder', '--no-reset']).status).toBe(0);
    const r = run(['remove', '--all', '--discard']);
    expect(r.status, r.stderr).toBe(0);
    expect(existsSync(lane(1)) || existsSync(lane(2))).toBe(false);
    nothingLeft();
  });

  it('a borrowed lane keeps the lease it had', () => {
    expect(run(['acquire', '--lane=2', '--session=holder', '--no-reset']).status).toBe(0);
    const before = readFileSync(marker(2), 'utf8');
    borrow(2);
    expect(run(['remove', '--lane=2']).status).toBe(1);
    expect(readFileSync(marker(2), 'utf8')).toBe(before);
  });

  it.each(['evaluated', 'claimed'])('finds a copy made after the first look (%s)', async (stage) => {
    const before = lastMove(2);
    const { status } = await pausedAt(stage, ['remove', '--lane=2'], () => borrow(2));
    expect(status).toBe(1);
    expect(lastMove(2)).toBe(before);
    bothThere();
    expect(existsSync(marker(2))).toBe(false);
  }, 60_000);

  it('keeps a lane that someone acquired during the first look', async () => {
    const { status } = await pausedAt('evaluated', ['remove', '--lane=1'], () => {
      const a = run(['acquire', '--lane=1', '--session=worker', '--no-reset']);
      expect(a.status, a.stderr).toBe(0);
    });
    expect(status).toBe(1);
    bothThere();
    expect(readFileSync(marker(1), 'utf8')).toContain('worker');
  }, 60_000);

  it('locks a lane whose lease has ended: nobody can take it over during the second look', async () => {
    leased(1, 'ended');
    let refused;
    const { status } = await pausedAt('claimed', ['remove', '--lane=1'], () => { refused = run(['acquire', '--lane=1', '--session=late', '--no-reset']); });
    expect(refused.status).not.toBe(0);
    expect(refused.stderr).toContain('lane-pool-remove');
    expect(status).toBe(0);
    expect(existsSync(lane(1))).toBe(false);
  }, 60_000);

  it('keeps a lane whose lease file cannot be read, and says so', () => {
    writeFileSync(marker(1), 'odd');
    const r = run(['remove', '--lane=1']);
    expect(r.status).toBe(1);
    expect(r.stderr + r.stdout).toContain('its lease file cannot be read');
    bothThere();
    expect(readFileSync(marker(1), 'utf8')).toBe('odd');
  });

  it.each(['{}', '{"session":"holder"}', '{"session":"holder","acquiredAt":"invalid"}'])('keeps an incomplete lease without rewriting it: %s', (body) => {
    writeFileSync(marker(1), body);
    const r = run(['remove', '--lane=1']);
    expect(r.status, r.stderr).toBe(1);
    bothThere();
    expect(readFileSync(marker(1), 'utf8')).toBe(body);
  });

  it.each(['claimed', 'looked'])('never moves a lane whose lease changed hands (%s)', async (stage) => {
    expect(run(['acquire', '--lane=1', '--session=first', '--no-reset']).status).toBe(0);
    const before = lastMove(1);
    const { status } = await pausedAt(stage, ['remove', '--lane=1'], () => leased(1, 'second', LIVE_AT));
    expect(status).toBe(1);
    expect(lastMove(1)).toBe(before);
    bothThere();
    expect(readFileSync(marker(1), 'utf8')).toContain('second');
  }, 60_000);
});
