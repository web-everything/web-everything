import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as seats from '../../lib/review-seat-pool.mjs';

const NOW = 1_800_000_000_000;
const DEAD_PID = 2 ** 22 + 12345;
const healthy = () => ({ status: 1, stdout: '' });
let base; let lane; let pool; let rev1; let rev2; let restricted;

function git(cwd, ...args) {
  const r = spawnSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', `user.email=${['t', 't'].join('@')}`, ...args], {
    cwd, encoding: 'utf8', timeout: 10_000, maxBuffer: 1 << 20,
  });
  if (r.error || r.status !== 0) throw new Error(`fixture git: ${r.error?.message ?? r.stderr}`);
  return r.stdout.trim();
}

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'we-pool-unknown-'));
  lane = join(base, 'fixture-lane'); pool = join(base, 'pool');
  mkdirSync(lane); mkdirSync(join(base, 'home'));
  vi.stubEnv('HOME', join(base, 'home'));
  vi.stubEnv('XDG_CONFIG_HOME', join(base, 'home', 'config'));
  vi.stubEnv('GIT_CONFIG_GLOBAL', '/dev/null');
  vi.stubEnv('GIT_CONFIG_SYSTEM', '/dev/null');
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
  vi.stubEnv('GIT_AUTHOR_DATE', '2026-01-01T00:00:00Z');
  vi.stubEnv('GIT_COMMITTER_DATE', '2026-01-01T00:00:00Z');
  vi.spyOn(Date, 'now').mockReturnValue(NOW);
  vi.spyOn(process, 'kill').mockImplementation((pid, signal) => {
    if (signal !== 0) throw new Error('unexpected fixture signal');
    if (pid === process.pid) return true;
    if (pid === DEAD_PID) throw Object.assign(new Error('fixture dead owner'), { code: 'ESRCH' });
    throw new Error(`unexpected fixture pid ${pid}`);
  });
  git(lane, 'init', '--quiet');
  writeFileSync(join(lane, 'stable.txt'), 'same\n');
  writeFileSync(join(lane, 'moves.txt'), 'one\n');
  git(lane, 'add', '-A'); git(lane, 'commit', '-qm', 'one'); rev1 = git(lane, 'rev-parse', 'HEAD');
  writeFileSync(join(lane, 'moves.txt'), 'two\n');
  git(lane, 'commit', '-qam', 'two'); rev2 = git(lane, 'rev-parse', 'HEAD');
});

afterEach(() => {
  if (restricted) { chmodSync(restricted, 0o700); restricted = undefined; }
  vi.restoreAllMocks(); vi.unstubAllEnvs();
  rmSync(base, { recursive: true, force: true });
});

const treeBytes = dir => readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
  .map(e => [e.name, e.isDirectory() ? treeBytes(join(dir, e.name)) : readFileSync(join(dir, e.name)).toString('hex')]);
const acquire = (options = {}) => seats.acquireSeatSlot({ lanePath: lane, rev: rev1, poolDir: pool, now: () => NOW, runLsof: healthy, ...options });
const locks = () => readdirSync(join(pool, 'locks')).sort();
const slotNames = () => readdirSync(join(pool, 'slots')).sort();
const snapshot = n => ({ tree: treeBytes(join(pool, 'slots', `slot-${n}`)), rev: readFileSync(join(pool, 'state', `slot-${n}.rev`), 'utf8') });
function warm(count) {
  const held = [];
  try {
    for (let i = 0; i < count; i++) held.push(acquire({ rev: rev2 }));
  } finally { held.forEach(s => s.release()); }
}

it('U1 unknown lsof on a warm pool hands out a fresh slot below the keep size and leaves the existing slot byte-identical', () => {
  warm(1); const before = snapshot(1);
  const seat = acquire({ runLsof: () => ({ status: 2, stdout: '' }) });
  try {
    expect(seat.slotDir).toBe(join(pool, 'slots', 'slot-2'));
    expect(snapshot(1)).toEqual(before);
    expect(locks()).toEqual(['slot-2']);
    expect(git(seat.dir, 'rev-parse', 'HEAD')).toBe(rev1);
  } finally { seat.release(); }
  expect(locks()).toEqual([]);
});

it('U2 a cold pool creates slot-1 without probing when lsof is missing', () => {
  const runLsof = vi.fn(() => ({ error: Object.assign(new Error('missing lsof'), { code: 'ENOENT' }) }));
  const seat = acquire({ runLsof });
  try {
    expect(seat.slotDir).toBe(join(pool, 'slots', 'slot-1'));
    expect(runLsof).not.toHaveBeenCalled();
    expect(lstatSync(seat.dir).isSymbolicLink()).toBe(true);
    expect(readlinkSync(seat.dir)).toBe(seat.slotDir);
    expect(git(seat.dir, 'rev-parse', 'HEAD')).toBe(rev1);
  } finally { seat.release(); }
});

it('U3 unknown lsof at keep refuses with the first cause and preserves all four slots', () => {
  warm(4); const before = [1, 2, 3, 4].map(snapshot);
  const runLsof = () => ({ error: new Error('lsof boom') });
  expect(() => acquire({ runLsof })).toThrow(/no review seat slot.*lsof unavailable: lsof boom/);
  expect(slotNames()).toEqual(['slot-1', 'slot-2', 'slot-3', 'slot-4']);
  expect(locks()).toEqual([]);
  expect(seats.pruneSeatPool({ poolDir: pool, keep: 0, now: () => NOW, runLsof })).toEqual([]);
  expect([1, 2, 3, 4].map(snapshot)).toEqual(before);
  expect(locks()).toEqual([]);
});

it('U4 the first unknown skips all existing slots with only one probe and takes slot-4', () => {
  warm(3); const before = [1, 2, 3].map(snapshot);
  const runLsof = vi.fn(() => ({ error: new Error('lsof boom') }));
  const seat = acquire({ runLsof });
  try {
    expect(seat.slotDir).toBe(join(pool, 'slots', 'slot-4'));
    expect(runLsof).toHaveBeenCalledTimes(1);
    expect([1, 2, 3].map(snapshot)).toEqual(before);
  } finally { seat.release(); }
});

it('U5 a healthy busy probe skips a surviving descendant without resetting its slot', () => {
  warm(1); const before = snapshot(1);
  const seat = acquire({ runLsof: () => ({ status: 0, stdout: `p1\nn${realpathSync(join(pool, 'slots', 'slot-1'))}/sub\n` }) });
  try {
    expect(seat.slotDir).toBe(join(pool, 'slots', 'slot-2'));
    expect(snapshot(1)).toEqual(before);
    expect(locks()).toEqual(['slot-2']);
  } finally { seat.release(); }
});

it('U6 unknown lsof never reclaims an expired dead-owner lock or leaves a reclaim marker', () => {
  warm(1);
  const lock = join(pool, 'locks', 'slot-1'); mkdirSync(lock);
  writeFileSync(join(lock, 'owner.json'), JSON.stringify({ pid: DEAD_PID, token: 'expired-fixture', expiresAt: NOW - 1 }));
  const beforeLock = treeBytes(lock); const before = snapshot(1);
  const seat = acquire({ runLsof: () => ({ error: new Error('lsof boom') }) });
  try {
    expect(seat.slotDir).toBe(join(pool, 'slots', 'slot-2'));
    expect(treeBytes(lock)).toEqual(beforeLock);
    expect(snapshot(1)).toEqual(before);
    expect(locks()).toEqual(['slot-1', 'slot-2']);
  } finally { seat.release(); }
  expect(locks()).toEqual(['slot-1']);
});

it('U7 a missing path is free without a cwd probe', () => {
  const runLsof = vi.fn(() => { throw new Error('must not probe a missing path'); });
  expect(seats.probeSlot(join(base, 'missing'), runLsof)).toBe('free');
  expect(runLsof).not.toHaveBeenCalled();
});

it.skipIf(process.getuid?.() === 0)('U7 unreadable realpath is unknown and slotBusy refuses (requires non-root permission checks)', () => {
  restricted = join(base, 'restricted'); mkdirSync(join(restricted, 'slot'), { recursive: true });
  const dir = join(restricted, 'slot'); chmodSync(restricted, 0o000);
  const runLsof = vi.fn(healthy);
  expect(seats.probeSlot(dir, runLsof)).toBe('unknown');
  expect(() => seats.slotBusy(dir, runLsof)).toThrow(/seat pool lsof unavailable: realpath EACCES/);
  expect(runLsof).not.toHaveBeenCalled();
});

it('U8 an unknown post-lock probe releases slot-1 before taking a fresh slot and never retries the probe', () => {
  warm(1); const before = snapshot(1);
  const runLsof = vi.fn(() => runLsof.mock.calls.length === 1 ? { error: new Error('lsof timeout') } : healthy());
  const seat = acquire({ runLsof });
  try {
    expect(runLsof).toHaveBeenCalledTimes(1);
    expect(seat.slotDir).toBe(join(pool, 'slots', 'slot-2'));
    expect(locks()).toEqual(['slot-2']);
    expect(snapshot(1)).toEqual(before);
  } finally { seat.release(); }
  expect(locks()).toEqual([]);
});

it('U9 makeScratch pools a cold outage and falls back to a standalone checkout at keep with the lsof cause', () => {
  const scratchTmp = join(base, 'scratch-tmp'); const bin = join(base, 'bin');
  mkdirSync(scratchTmp); mkdirSync(bin);
  writeFileSync(join(bin, 'lsof'), '#!/bin/sh\nexit 2\n', { mode: 0o755 });
  const url = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '..', 'review-extra-seats.mjs')).href;
  const code = `
    import { lstatSync, existsSync, readlinkSync } from 'node:fs';
    import { spawnSync } from 'node:child_process';
    const RealDate = Date;
    globalThis.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : [${NOW}])); } static now() { return ${NOW}; } };
    const { createExtraSeatsIo } = await import(${JSON.stringify(url)});
    const io = createExtraSeatsIo({ root: process.cwd(), storePath: ${JSON.stringify(join(base, 'scores.json'))}, env: process.env });
    const dir = io.makeScratch({ lanePath: process.cwd(), rev: ${JSON.stringify(rev1)} });
    try {
      const head = spawnSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { cwd: process.cwd(), encoding: 'utf8', timeout: 10000, maxBuffer: 1048576 });
      if (head.error || head.status !== 0 || head.stdout.trim() !== ${JSON.stringify(rev1)}) throw new Error('wrong pinned HEAD: ' + head.stderr);
      const pooled = lstatSync(dir).isSymbolicLink();
      if (process.env.EXPECT_POOLED === '1') {
        if (!pooled || readlinkSync(dir) !== process.env.WE_REVIEW_SEAT_POOL_DIR + '/slots/slot-1') throw new Error('expected pooled slot-1 view');
      } else if (pooled || !lstatSync(dir + '/.git').isDirectory()) throw new Error('expected standalone checkout');
      console.log(JSON.stringify({ pooled, head: head.stdout.trim() }));
    } finally { io.removeScratch(dir); }
    if (existsSync(dir)) throw new Error('scratch cleanup failed');
  `;
  const run = (targetPool, pooled) => spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: lane, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, TMPDIR: scratchTmp, TMP: scratchTmp, TEMP: scratchTmp,
      WE_REVIEW_SEAT_POOL: '1', WE_REVIEW_SEAT_POOL_DIR: targetPool, EXPECT_POOLED: pooled ? '1' : '0' },
    encoding: 'utf8', timeout: 30_000, maxBuffer: 1 << 20,
  });
  const cold = run(join(base, 'cold-pool'), true);
  expect(cold.error).toBeUndefined(); expect(cold.status, cold.stderr).toBe(0);
  expect(JSON.parse(cold.stdout)).toEqual({ pooled: true, head: rev1 });
  expect(cold.stderr).not.toMatch(/review seat pool unavailable/);
  warm(4); const before = [1, 2, 3, 4].map(snapshot);
  const full = run(pool, false);
  expect(full.error).toBeUndefined(); expect(full.status, full.stderr).toBe(0);
  expect(JSON.parse(full.stdout)).toEqual({ pooled: false, head: rev1 });
  expect(full.stderr).toMatch(/review seat pool unavailable.*lsof unavailable: exit 2/);
  expect([1, 2, 3, 4].map(snapshot)).toEqual(before);
  expect(locks()).toEqual([]);
  expect(readdirSync(scratchTmp)).toEqual([]);
}, 60_000);
