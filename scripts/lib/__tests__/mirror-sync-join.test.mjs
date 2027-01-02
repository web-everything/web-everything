/** Joining the shared mirror's packs, against small real Git repositories. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveMirrorSyncPolicy, syncMirror } from '../mirror-sync.mjs';

const START = 1_800_000_000_000;
const SYNC_INTERVAL = 300_000;
const JOIN_INTERVAL = 900_000;
const roots = [];
const children = [];

afterEach(() => {
  for (const child of children.splice(0)) child.kill();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** A bare mirror with one pack per commit, and a borrower that needs commits no mirror ref reaches. */
function fixture({ commits = 5 } = {}) {
  const root = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), 'mirror-join-'));
  roots.push(root);
  const env = {
    PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid',
    GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid',
  };
  const run = (args, { timeoutMs = 60_000, input = '' } = {}) => spawnSync('git', args, {
    encoding: 'utf8', timeout: timeoutMs, env, input, maxBuffer: 64 * 1024 * 1024,
  });
  const git = (args, input) => {
    const out = run(args, { input });
    expect(out.status, `${args.join(' ')}: ${out.stderr}`).toBe(0);
    return out.stdout.trim();
  };
  const mirror = join(root, 'mirror.git');
  const origin = join(root, 'origin.git');
  const borrower = join(root, 'borrower.git');
  for (const dir of [origin, mirror, borrower]) git(['init', '--bare', '--quiet', dir]);
  const at = `--git-dir=${mirror}`;
  git([at, 'remote', 'add', 'origin', origin]);
  const packDir = join(mirror, 'objects', 'pack');
  const shared = Array.from({ length: 400 }, (_, i) => `line ${i} of a file that grows\n`).join('');
  const history = [];
  for (let i = 0; i < commits; i += 1) {
    const blob = git([at, 'hash-object', '-w', '--stdin'], `${shared}version ${i}\n`);
    const tree = git([at, 'mktree'], `100644 blob ${blob}\tfile\n`);
    const parent = history.length ? ['-p', history.at(-1).commit] : [];
    const commit = git([at, 'commit-tree', tree, ...parent, '-m', `c${i}`]);
    git([at, 'pack-objects', '--quiet', join(packDir, 'pack')], `${blob}\n${tree}\n${commit}\n`);
    git([at, 'prune-packed']);
    history.push({ blob, tree, commit });
  }
  // The mirror's only ref is the first commit; the borrower still needs the last.
  git([at, 'update-ref', 'refs/heads/main', history[0].commit]);
  writeFileSync(join(borrower, 'objects', 'info', 'alternates'), `${join(mirror, 'objects')}\n`);
  git([`--git-dir=${borrower}`, 'update-ref', 'refs/heads/work', history.at(-1).commit]);

  const stateDir = join(root, 'state');
  mkdirSync(stateDir);
  // Loose-object packing is not due, so every sync here is free to join.
  writeFileSync(join(stateDir, 'mirror-sync.json'), JSON.stringify({ lastPackAt: START }));
  const f = { mirror, borrower, packDir, stateDir, history, env, run, git, emit: vi.fn(), log: vi.fn() };
  f.sync = (now, overrides = {}) => syncMirror({
    mirrorPath: mirror, stateDir, now, run, log: f.log, emit: f.emit, ...overrides,
  });
  f.state = () => JSON.parse(readFileSync(join(stateDir, 'mirror-sync.json'), 'utf8'));
  f.packs = () => readdirSync(packDir).filter(name => name.endsWith('.pack')).length;
  f.unfinished = () => readdirSync(packDir).filter(name => name.startsWith('tmp_pack_')).length;
  f.assertWhole = () => {
    const b = `--git-dir=${borrower}`;
    git([b, 'fsck', '--full']);
    const ids = git([b, 'rev-list', '--objects', '--all']).split('\n').map(line => line.slice(0, 40));
    expect(ids).toHaveLength(commits * 3);
    const all = history.flatMap(Object.values);
    expect(git([b, 'cat-file', '--batch'], `${all.join('\n')}\n`)).not.toContain(' missing');
  };
  return f;
}

const joinCall = args => args.includes('multi-pack-index');
const joinEvents = f => f.emit.mock.calls.map(([event]) => event).filter(event => event.type === 'mirror-join-failed');

describe('syncMirror pack joining', () => {
  it('joins packs over two runs and keeps every object a borrower needs', async () => {
    const f = fixture();
    expect(f.packs()).toBe(5);
    expect(await f.sync(START)).toEqual({ status: 'synced' });
    f.assertWhole();
    expect(await f.sync(START + JOIN_INTERVAL)).toEqual({ status: 'synced' });
    expect(f.packs()).toBe(1);
    f.assertWhole();
    expect(f.state().lastJoinAt).toBe(START + JOIN_INTERVAL);
    expect(joinEvents(f)).toEqual([]);
  });

  it('waits for the join interval', async () => {
    const f = fixture();
    await f.sync(START);
    const run = vi.fn(f.run);
    await f.sync(START + SYNC_INTERVAL, { run });
    expect(run.mock.calls.filter(([args]) => joinCall(args))).toHaveLength(0);
    expect(f.state().lastJoinAt).toBe(START);
  });

  it('a borrower that is already reading goes on reading while packs are joined and removed', async () => {
    const f = fixture();
    const reader = spawn('git', [`--git-dir=${f.borrower}`, 'cat-file', '--batch-check'], { env: f.env });
    children.push(reader);
    let text = '';
    reader.stdout.on('data', chunk => { text += chunk; });
    const ask = async id => {
      const before = text.split('\n').length;
      reader.stdin.write(`${id}\n`);
      await vi.waitFor(() => expect(text.split('\n').length).toBeGreaterThan(before), { timeout: 10_000 });
      return text.split('\n').at(-2);
    };
    expect(await ask(f.history[0].blob)).toContain(' blob ');
    await f.sync(START);
    expect(await ask(f.history[1].blob)).toContain(' blob ');
    await f.sync(START + JOIN_INTERVAL);
    expect(f.packs()).toBe(1);
    for (const id of f.history.slice(2).flatMap(Object.values)) expect(await ask(id)).not.toContain('missing');
  });

  it('a repack cut off by the time limit loses nothing and the next runs go on', async () => {
    const f = fixture();
    const run = (args, options) => f.run(args, args.includes('repack') ? { ...options, timeoutMs: 1 } : options);
    expect(await f.sync(START, { run })).toEqual({ status: 'synced' });
    expect(joinEvents(f)).toHaveLength(1);
    expect(f.state()).toMatchObject({ lastSyncAt: START, lastJoinAt: START });
    f.assertWhole();
    await f.sync(START + JOIN_INTERVAL);
    await f.sync(START + 2 * JOIN_INTERVAL);
    expect(f.packs()).toBe(1);
    f.assertWhole();
  });

  it('a failed join never fails the fetch, is reported with a fixed text and is tried again later', async () => {
    const f = fixture();
    const lock = join(f.packDir, 'multi-pack-index.lock');
    writeFileSync(lock, '');
    writeFileSync(join(f.packDir, 'tmp_pack_left'), '');
    expect(await f.sync(START)).toEqual({ status: 'synced' });
    expect(joinEvents(f)).toEqual([{ type: 'mirror-join-failed', reason: 'pack join failed; unfinished pack files: 1' }]);
    expect(f.log.mock.calls[0]).toEqual(['mirror-sync: pack join failed; unfinished pack files: 1; retry later']);
    expect(f.packs()).toBe(5);
    rmSync(lock);
    await f.sync(START + JOIN_INTERVAL);
    await f.sync(START + 2 * JOIN_INTERVAL);
    expect(f.packs()).toBe(1);
    expect(existsSync(join(f.packDir, 'tmp_pack_left'))).toBe(true);
  });

  it('starts no join while three half-written pack files are there, and counts them', async () => {
    const f = fixture();
    for (const n of [1, 2, 3]) writeFileSync(join(f.packDir, `tmp_pack_${n}`), '');
    const run = vi.fn(f.run);
    expect(await f.sync(START, { run })).toEqual({ status: 'synced' });
    expect(run.mock.calls.filter(([args]) => joinCall(args))).toHaveLength(0);
    expect(joinEvents(f)).toEqual([{ type: 'mirror-join-failed', reason: 'pack join waits; unfinished pack files: 3' }]);
    expect(f.unfinished()).toBe(3);
  });

  it('exit 0 without an index that names the packs is a failed join', async () => {
    const f = fixture();
    const run = vi.fn((args, options) => (joinCall(args) ? { status: 0 } : f.run(args, options)));
    expect(await f.sync(START, { run })).toEqual({ status: 'synced' });
    expect(run.mock.calls.filter(([args]) => joinCall(args))).toHaveLength(1);
    expect(joinEvents(f)).toEqual([{ type: 'mirror-join-failed', reason: 'pack join failed' }]);
  });

  it('runs write, expire and repack with the memory limits, each within the time left', async () => {
    const f = fixture();
    let remaining = 100_000;
    const run = vi.fn((args, options) => {
      const out = f.run(args, options);
      if (joinCall(args)) remaining -= 30_000;
      return out;
    });
    await f.sync(START, { run, remainingMs: () => remaining });
    const calls = run.mock.calls.filter(([args]) => joinCall(args));
    const head = [`--git-dir=${f.mirror}`, '-c', 'pack.threads=2', '-c', 'pack.windowMemory=400m', 'multi-pack-index'];
    expect(calls.map(([args]) => args)).toEqual([
      [...head, 'write', '--no-progress'],
      [...head, 'expire', '--no-progress'],
      [...head, 'repack', '--batch-size=209715200', '--no-progress'],
    ]);
    expect(calls.map(([, options]) => options.timeoutMs)).toEqual([60_000, 60_000, 40_000]);
  });

  it('the default lease outlives the probe, the fetch and three full-length join calls', async () => {
    const f = fixture();
    const lock = join(f.stateDir, 'mirror-sync.lock');
    const overrides = { fetchTimeoutMs: 1000, joinTimeoutMs: 100_000 };
    const taken = await f.sync(START, {
      ...overrides,
      run: async (args, options) => {
        if (args.includes('fetch')) {
          expect((await f.sync(START + 2000 + 300_000 + 60_000, overrides)).status).toBe('locked');
        }
        return f.run(args, options);
      },
    });
    expect(taken.status).toBe('synced');
    expect(existsSync(lock)).toBe(false);
  });
});

describe('resolveMirrorSyncPolicy join settings', () => {
  const resolve = env => resolveMirrorSyncPolicy({ config: {}, platform: null, env, log: () => {} }).value;

  it('has defaults, takes the environment and ignores an invalid value', () => {
    const standard = {
      joinIntervalMs: JOIN_INTERVAL, joinTimeoutMs: 60_000, joinBatchBytes: 209_715_200,
      packThreads: 2, packWindowMemory: '400m',
    };
    expect(resolve({})).toMatchObject(standard);
    expect(resolve({
      WE_MIRROR_JOIN_INTERVAL_MS: '1000', WE_MIRROR_JOIN_TIMEOUT_MS: '2000', WE_MIRROR_JOIN_BATCH_BYTES: '3000',
      WE_MIRROR_PACK_THREADS: '4', WE_MIRROR_PACK_WINDOW_MEMORY: '1g',
    })).toMatchObject({
      joinIntervalMs: 1000, joinTimeoutMs: 2000, joinBatchBytes: 3000, packThreads: 4, packWindowMemory: '1g',
    });
    expect(resolve({
      WE_MIRROR_JOIN_INTERVAL_MS: '0', WE_MIRROR_JOIN_TIMEOUT_MS: 'x', WE_MIRROR_JOIN_BATCH_BYTES: '-1',
      WE_MIRROR_PACK_THREADS: '1.5', WE_MIRROR_PACK_WINDOW_MEMORY: 'much',
    })).toMatchObject(standard);
  });
});
