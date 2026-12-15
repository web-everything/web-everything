// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createOwnerCache, OWNER_CACHE_TTL_MS as TTL, CONTENTS_REVALIDATE_MS,
  LOCK_STALE_MS, MAX_LEADER_ATTEMPTS } from '../daemon-host-owner-cache.mjs';

const HOST = '11111111-1111-4111-8111-111111111111';
const SHA = 'a'.repeat(40);
const roots = [];
afterEach(() => { vi.useRealTimers(); for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });
function rig(options = {}) {
  const root = fs.mkdtempSync(join(tmpdir(), 'owner-cache-')); roots.push(root);
  let wall = 1_800_000_000_000;
  let mono = 0;
  let token = 0;
  const cacheOptions = { thisHost: HOST, root, wallNow: () => wall, clock: () => mono,
    uid: process.getuid(), pid: 1234, token: () => String(++token),
    sleep: async (ms) => { wall += ms; mono += ms; }, ...options };
  const cache = createOwnerCache(cacheOptions);
  const ref = (sha = SHA) => ({ ok: true, status: 200, body: { object: { type: 'commit', sha } } });
  const contents = { ok: true, status: 200, body: { type: 'file', encoding: 'base64', content: Buffer.from(HOST + '\n').toString('base64') } };
  const calls = [];
  const live = vi.fn(async (_deadline, { contentsFor = () => undefined } = {}) => {
    calls.push('ref');
    const carried = contentsFor(SHA);
    if (!carried) calls.push('contents');
    return { ref: ref(), contents: carried ?? contents, readAt: wall, contentsReadAt: wall };
  });
  return { root, cache, cacheOptions, live, ref, contents, calls, now: () => wall,
    advance: (ms) => { wall += ms; mono += ms; }, setWall: (v) => { wall = v; },
    read: (extra = {}) => cache.read({ deadline: mono + 31_000, live, ...extra }),
    entries: () => fs.readdirSync(root).filter((n) => /^gen-.*\.json$/.test(n)),
    locks: () => fs.readdirSync(root).filter((n) => n.endsWith('.lock')) };
}
function envelope(r, changes = {}) {
  return { v: 1, kind: 'owner-api-cache', host: HOST, gen: { window: Math.floor(r.now() / TTL), k: 1 },
    ref: { readAt: r.now(), status: 200, body: r.ref().body },
    contents: { [SHA]: { readAt: r.now(), body: r.contents.body } }, ...changes };
}
function publish(r, entry, mode = 0o600) {
  const file = join(r.root, `gen-${entry.gen.window}-${entry.gen.k}.json`);
  fs.writeFileSync(file, JSON.stringify(entry), { mode }); return file;
}

describe('FLOW-DMN-121/122 shared owner evidence', () => {
  it('eighteen concurrent pollers on one host make at most one live ref read per TTL window', async () => {
    const r = rig();
    const values = await Promise.all(Array.from({ length: 18 }, () => r.read()));
    expect(values.every((v) => v.ref.body.object.sha === SHA)).toBe(true);
    expect(r.calls).toEqual(['ref', 'contents']);
    expect(r.entries()).toHaveLength(1);
  });
  it('a slow healthy leader (6 s) causes zero waiter live reads', async () => {
    vi.useFakeTimers();
    const r = rig({ wallNow: () => Date.now(), clock: () => performance.now(),
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) });
    const live = vi.fn(async () => { const readAt = Date.now(); await new Promise((resolve) => setTimeout(resolve, 6000));
      return { ref: r.ref(), contents: r.contents, readAt, contentsReadAt: Date.now() }; });
    const reads = Promise.all(Array.from({ length: 18 }, () => r.cache.read({ deadline: performance.now() + 31_000, live })));
    await vi.advanceTimersByTimeAsync(6100);
    expect(await reads).toHaveLength(18); expect(live).toHaveBeenCalledTimes(1);
  });
  it('a failing leader: at most three transactions per window, the rest resolve owner-unreadable', async () => {
    const r = rig(); const live = vi.fn(async () => { throw new Error('owner-unreadable'); });
    // Pin the wall window while advancing the independent waiter deadline.
    r.cacheOptions.wallNow = () => 1_800_000_000_000;
    const c = createOwnerCache(r.cacheOptions);
    for (let i = 0; i < 8; i++) {
      await expect(c.read({ live, deadline: 31_000 })).rejects.toThrow();
      // Model the next caller arriving after the failed reservation has aged.
      for (const name of r.locks()) {
        const path = join(r.root, name); const lock = JSON.parse(fs.readFileSync(path, 'utf8'));
        lock.at = 1_800_000_000_000 - LOCK_STALE_MS; fs.writeFileSync(path, JSON.stringify(lock));
      }
    }
    expect(live).toHaveBeenCalledTimes(3); expect(r.locks()).toHaveLength(3); expect(r.entries()).toEqual([]);
  });
  it('repeated leader deaths between request and publication still make at most three transactions and six requests per window', async () => {
    const r = rig();
    for (let k = 1; k <= MAX_LEADER_ATTEMPTS; k++) fs.writeFileSync(join(r.root, `gen-${Math.floor(r.now() / TTL)}-${k}.lock`),
      JSON.stringify({ token: 'dead', pid: 10 + k, at: r.now() - LOCK_STALE_MS }), { mode: 0o600 });
    await expect(r.read()).rejects.toThrow('attempts-exhausted'); expect(r.live).not.toHaveBeenCalled();
  });
  it('eighteen real processes over one HOME make at most one live ref read per TTL window', async () => {
    const r = rig(); const children = [];
    try {
      for (let i = 0; i < 18; i++) children.push(spawn(process.execPath,
        [new URL('./fixtures/owner-cache-poller.mjs', import.meta.url).pathname, r.root, String(r.now()), HOST],
        { cwd: r.root, env: { PATH: process.env.PATH, HOME: r.root, TMPDIR: r.root }, stdio: ['ignore', 'pipe', 'pipe'] }));
      const results = await Promise.all(children.map(async (c) => { let errors = ''; c.stderr.on('data', (s) => { errors += s; });
        const [code] = await once(c, 'exit'); return { code, errors }; }));
      expect(results).toEqual(Array.from({ length: 18 }, () => ({ code: 0, errors: '' })));
      expect(fs.readFileSync(join(r.root, 'requests'), 'utf8').trim().split('\n')).toEqual(['ref', 'contents']);
    } finally { for (const c of children) if (c.exitCode === null) c.kill('SIGKILL'); }
  }, 20_000);
  it('cold cache: the leader makes one ref read and one contents read at that sha and publishes one envelope holding both', async () => {
    const r = rig(); await r.read();
    const entry = JSON.parse(fs.readFileSync(join(r.root, r.entries()[0]), 'utf8'));
    expect(entry).toEqual(envelope(r)); expect(r.calls).toEqual(['ref', 'contents']);
    expect(fs.statSync(join(r.root, r.entries()[0])).mode & 0o777).toBe(0o600);
  });
  it('a contents read failing after a good ref publishes nothing, uses the attempt and resolves owner-unreadable; waiters take k+1 only after LOCK_STALE_MS', async () => {
    const r = rig(); await expect(r.read({ live: async () => { throw new Error('contents failed'); } })).rejects.toThrow();
    const before = r.now(); await r.read();
    expect(r.now() - before).toBeGreaterThanOrEqual(LOCK_STALE_MS);
    expect(r.locks()).toHaveLength(2); expect(r.entries()).toHaveLength(1);
  });
  it('a leader crash between the ref and contents reads leaves only its lock; waiters take k+1 after LOCK_STALE_MS', async () => {
    const r = rig(); const w = Math.floor(r.now() / TTL);
    fs.writeFileSync(join(r.root, `gen-${w}-1.lock`), JSON.stringify({ token: 'dead', pid: 99, at: r.now() }), { mode: 0o600 });
    const before = r.now(); await r.read(); expect(r.now() - before).toBe(LOCK_STALE_MS);
    expect(r.locks()).toContain(`gen-${w}-1.lock`);
  });
  it('a carried contents entry younger than CONTENTS_REVALIDATE_MS skips the contents request', async () => {
    const r = rig(); await r.read(); r.advance(TTL); await r.read(); expect(r.calls).toEqual(['ref', 'contents', 'ref']);
  });
  it('carried contents expiring between selection and publication retain their original timestamp', async () => {
    const r = rig(); const originalReadAt = r.now();
    await r.read(); r.advance(CONTENTS_REVALIDATE_MS - 1);
    const selectedAt = r.now();
    await r.read({ live: async (_deadline, { contentsFor }) => {
      r.calls.push('ref');
      const carried = contentsFor(SHA);
      expect(carried).toEqual(r.contents);
      r.advance(1);
      return { ref: r.ref(), contents: carried, readAt: selectedAt, contentsReadAt: selectedAt };
    } });
    const storedAt = (readAt) => r.entries().map((name) => JSON.parse(fs.readFileSync(join(r.root, name), 'utf8')))
      .find((entry) => entry.ref.readAt === readAt).contents[SHA].readAt;
    expect(storedAt(selectedAt)).toBe(originalReadAt);
    expect(r.calls).toEqual(['ref', 'contents', 'ref']);
    // The ref is still fresh; the expired contents must force another remote transaction.
    const revalidated = await r.read();
    expect(r.calls).toEqual(['ref', 'contents', 'ref', 'ref', 'contents']);
    expect(storedAt(revalidated.readAt)).toBe(revalidated.contentsReadAt);
    expect(storedAt(revalidated.readAt)).toBeGreaterThan(originalReadAt);
  });
  it('a remotely fetched response keeps its new timestamp when eligible carried contents were consulted but not reused', async () => {
    const r = rig(); await r.read(); r.advance(TTL);
    const remoteReadAt = r.now();
    await r.read({ live: async (_deadline, { contentsFor }) => {
      expect(contentsFor(SHA)).toEqual(r.contents);
      return { ref: r.ref(), contents: { ...r.contents, body: { ...r.contents.body } },
        readAt: remoteReadAt, contentsReadAt: remoteReadAt };
    } });
    const entry = r.entries().map((name) => JSON.parse(fs.readFileSync(join(r.root, name), 'utf8')))
      .find((value) => value.ref.readAt === remoteReadAt);
    expect(entry.contents[SHA].readAt).toBe(remoteReadAt);
  });
  it('a hit returns readAt with the evidence, and the source reports readAgeMs and evidenceAt from it', async () => {
    const r = rig(); const first = await r.read(); r.advance(500); const hit = await r.read();
    expect(hit.readAt).toBe(first.readAt); expect(hit.readAgeMs).toBe(500); expect(hit.evidenceAt).toBe(first.readAt);
  });
  it('a 200 ref envelope without contents for its sha is a miss', async () => {
    const r = rig(); publish(r, envelope(r, { contents: {} })); await r.read(); expect(r.live).toHaveBeenCalledTimes(1);
  });
  it('fresh reads bypass the cache, never publish and never use a generation', async () => {
    const r = rig(); await r.read({ fresh: true }); await r.read({ fresh: true });
    expect(r.live).toHaveBeenCalledTimes(2); expect(r.entries()).toEqual([]); expect(r.locks()).toEqual([]);
  });
  it('a lock is never renamed or removed while its window is current', async () => {
    const r = rig(); await r.read(); const name = r.locks()[0]; const inode = fs.statSync(join(r.root, name)).ino;
    await r.read(); expect(fs.statSync(join(r.root, name)).ino).toBe(inode);
  });
  it("a stale leader's late publication lands only under its own generation and readers keep the highest one", async () => {
    const r = rig(); let finish;
    const first = r.read({ live: () => new Promise((resolve) => { finish = resolve; }) });
    await Promise.resolve(); r.advance(LOCK_STALE_MS);
    await r.read(); finish({ ref: r.ref('b'.repeat(40)), contents: r.contents, readAt: r.now(), contentsReadAt: r.now() });
    await first; expect((await r.read()).ref.body.object.sha).toBe(SHA); expect(r.entries()).toHaveLength(2);
  });
  it('a reservation is visible before its JSON is written: waiters hold and consume the published evidence without another live read', async () => {
    const r = rig(); const other = createOwnerCache(r.cacheOptions); let waiter; let injected = false;
    const io = { ...fs, openSync: (path, flags, ...args) => {
      const fd = fs.openSync(path, flags, ...args);
      if (!injected && path.endsWith('.lock') && (flags & fs.constants.O_CREAT)) {
        injected = true; waiter = other.read({ live: r.live, deadline: 31_000 });
        // Attach rejection handling immediately; Promise.all below still observes it.
        waiter.catch(() => {});
      }
      return fd;
    } };
    const leader = createOwnerCache({ ...r.cacheOptions, fs: io });
    const first = leader.read({ live: r.live, deadline: 31_000 });
    expect(await Promise.all([first, waiter])).toHaveLength(2);
    expect(r.live).toHaveBeenCalledTimes(1); expect(r.locks()).toHaveLength(1);
  });
  it('two gates racing for one generation: exactly one creates the lock, the other waits', async () => {
    const r = rig(); const other = createOwnerCache(r.cacheOptions);
    await Promise.all([r.read(), other.read({ live: r.live, deadline: 31_000 })]);
    expect(r.live).toHaveBeenCalledTimes(1); expect(r.locks()).toHaveLength(1);
  });
  it.each(['EACCES', 'ENOSPC'])('lock creation failing with %s marks the cache unhealthy and reads live', async (code) => {
    const r = rig(); const io = { ...fs, openSync: (path, ...args) => {
      if (path.endsWith('.lock') || path.includes('probe-')) throw Object.assign(new Error(code), { code });
      return fs.openSync(path, ...args); } };
    const c = createOwnerCache({ ...r.cacheOptions, fs: io });
    await c.read({ live: r.live, deadline: 31_000 }); expect(r.live).toHaveBeenCalledTimes(1);
    expect(c.health()).toMatchObject({ healthy: false, reason: expect.stringContaining(code) });
  });
  it('ten refreshes at one sha make ten ref reads and one contents read', async () => {
    const r = rig(); for (let i = 0; i < 10; i++) { await r.read(); r.advance(TTL); }
    expect(r.calls.filter((s) => s === 'ref')).toHaveLength(10); expect(r.calls.filter((s) => s === 'contents')).toHaveLength(1);
  });
  it('a sha change reads contents once and keeps at most two shas within 8 KiB', async () => {
    const r = rig();
    for (const char of ['a', 'b', 'c']) { await r.read({ live: async (_d, { contentsFor }) => {
      const sha = char.repeat(40); expect(contentsFor(sha)).toBeUndefined();
      return { ref: r.ref(sha), contents: r.contents, readAt: r.now(), contentsReadAt: r.now() };
    } }); r.advance(TTL); }
    const last = r.entries().sort().at(-1); const path = join(r.root, last);
    expect(Object.keys(JSON.parse(fs.readFileSync(path, 'utf8')).contents)).toHaveLength(2);
    expect(fs.statSync(path).size).toBeLessThanOrEqual(8192);
  });
  it('a one-time forged contents entry stops being used after CONTENTS_REVALIDATE_MS', async () => {
    const r = rig(); publish(r, envelope(r)); r.advance(CONTENTS_REVALIDATE_MS); await r.read();
    expect(r.calls).toEqual(['ref', 'contents']);
  });
  it('a fresh read fetches ref and contents live and ignores cached contents', async () => {
    const r = rig(); await r.read(); await r.read({ fresh: true }); expect(r.calls).toEqual(['ref', 'contents', 'ref', 'contents']);
  });
  it.each(['v', 'kind', 'host', 'extra', 'future', 'json'])('envelope: %s corruption is a miss', async (kind) => {
    const r = rig(); const e = envelope(r);
    if (kind === 'extra') e.extra = true;
    else if (kind === 'future') e.gen.window += 1;
    else if (kind !== 'json') e[kind] = 'wrong';
    const path = publish(r, e); if (kind === 'json') fs.writeFileSync(path, '{');
    await r.read(); expect(r.live).toHaveBeenCalledTimes(1);
  });
  it('TTL boundary: age equal to TTL is a miss, TTL minus 1 ms a hit; a backward wall clock is a miss', async () => {
    const r = rig(); await r.read(); r.advance(TTL - 1); await r.read(); expect(r.live).toHaveBeenCalledTimes(1);
    r.advance(1); await r.read(); expect(r.live).toHaveBeenCalledTimes(2);
    r.setWall(r.now() - TTL - 1); await expect(r.read()).rejects.toThrow('lock-invalid'); expect(r.live).toHaveBeenCalledTimes(2);
  });
  it.each(['symlink', 'FIFO', 'directory', '0644', 'oversize'])('%s files are misses without blocking and mark the cache unhealthy', async (kind) => {
    const r = rig(); const path = join(r.root, `gen-${Math.floor(r.now() / TTL)}-1.json`);
    if (kind === 'symlink') fs.symlinkSync(join(r.root, 'absent'), path);
    else if (kind === 'directory') fs.mkdirSync(path);
    else if (kind === 'FIFO') execFileSync('mkfifo', [path], { cwd: r.root, timeout: 1000 });
    else { fs.writeFileSync(path, kind === 'oversize' ? 'x'.repeat(8193) : JSON.stringify(envelope(r)), { mode: kind === '0644' ? 0o644 : 0o600 }); }
    const io = { ...fs, unlinkSync: (p) => { if (p.includes('probe-')) throw Object.assign(new Error('probe blocked'), { code: 'EACCES' }); return fs.unlinkSync(p); } };
    const c = createOwnerCache({ ...r.cacheOptions, fs: io }); await c.read({ live: r.live, deadline: 31_000 });
    expect(c.health().healthy).toBe(false); expect(r.live).toHaveBeenCalledTimes(1);
  });
  it('persistent EACCES with successful remote reads stays unhealthy; only a validated publish, entry read or probe restores health', async () => {
    const r = rig(); let denied = true;
    const c = createOwnerCache({ ...r.cacheOptions, fs: { ...fs, openSync: (...args) => {
      if (denied) throw Object.assign(new Error('denied'), { code: 'EACCES' }); return fs.openSync(...args); } } });
    for (let i = 0; i < 2; i++) { await c.read({ live: r.live, deadline: 31_000 }); expect(c.health().healthy).toBe(false); }
    denied = false; expect(c.probe()).toBe(true); expect(c.health().healthy).toBe(true);
  });
  it('a failed live read publishes nothing; a leftover tmp file is ignored', async () => {
    const r = rig(); fs.writeFileSync(join(r.root, 'orphan.tmp'), '{}');
    await expect(r.read({ live: async () => { throw new Error('offline'); } })).rejects.toThrow('offline'); expect(r.entries()).toEqual([]);
  });
  it('a ref 404 transaction makes one ref request and no contents request, publishes an unset envelope, uses one attempt, and a hit on it reads as unset', async () => {
    const r = rig(); const live = vi.fn(async () => ({ ref: { ok: false, status: 404 }, contents: null, readAt: r.now() }));
    expect((await r.read({ live })).ref.status).toBe(404); expect((await r.read({ live })).ref.status).toBe(404);
    expect(live).toHaveBeenCalledTimes(1); expect(r.locks()).toHaveLength(1);
    expect(JSON.parse(fs.readFileSync(join(r.root, r.entries()[0]), 'utf8')).ref).toEqual({ status: 404, readAt: r.now(), body: null });
  });
});


it('an incomplete reservation holds until the bounded deadline, then refuses without a live read or another generation', async () => {
  const r = rig();
  fs.writeFileSync(join(r.root, `gen-${Math.floor(r.now() / TTL)}-1.lock`), '', { mode: 0o600 });
  await expect(r.read({ deadline: 500 })).rejects.toThrow('deadline');
  expect(r.live).not.toHaveBeenCalled(); expect(r.locks()).toHaveLength(1);
});

it('a lock close failure is checked before starting the one live fallback and never publishes', async () => {
  const r = rig();
  const io = { ...fs, closeSync: (fd) => { fs.closeSync(fd); throw Object.assign(new Error('close failed'), { code: 'EIO' }); } };
  const c = createOwnerCache({ ...r.cacheOptions, fs: io });
  await c.read({ deadline: 31_000, live: r.live });
  expect(r.live).toHaveBeenCalledTimes(1); expect(r.entries()).toEqual([]); expect(c.health().healthy).toBe(false);
});

it('kill switch presence or unreadable stat plans live; removing the switch needs a successful probe after an IO fault', async () => {
  const r = rig(); const off = join(r.root, 'owner-cache.off');
  fs.writeFileSync(off, ''); expect(r.cache.plan()).toBe('live'); fs.unlinkSync(off); expect(r.cache.plan()).toBe('cache');
  let denied = true;
  const c = createOwnerCache({ ...r.cacheOptions, fs: { ...fs, lstatSync: (path) => {
    if (path === off && denied) throw Object.assign(new Error('denied'), { code: 'EACCES' }); return fs.lstatSync(path); } } });
  expect(c.plan()).toBe('live'); expect(c.health().healthy).toBe(false);
  denied = false; expect(c.plan()).toBe('live'); expect(c.probe()).toBe(true); expect(c.plan()).toBe('cache');
});

it.each([{ mode: 'unknown' }, { fresh: 'yes' }, { deadline: NaN }])('malformed cache read refuses before remote IO: %j', async (options) => {
  const r = rig(); await expect(r.read(options)).rejects.toThrow('invalid-input'); expect(r.live).not.toHaveBeenCalled();
});
