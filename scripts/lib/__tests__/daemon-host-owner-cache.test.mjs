// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import { constants } from 'node:fs';
import * as syncFs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fork } from 'node:child_process';
import { createOwnerCache, OWNER_CACHE_TTL_MS as TTL, CONTENTS_REVALIDATE_MS as RETAIN,
  LOCK_STALE_MS, MAX_LEADER_ATTEMPTS } from '../daemon-host-owner-cache.mjs';
import { createGitHubOwnershipSource } from '../daemon-host-guard.mjs';

const HOST = '11111111-1111-4111-8111-111111111111';
const SHA = 'a'.repeat(40);
const WALL = 1_800_000_000_000;
const ref = (sha = SHA) => ({ object: { type: 'commit', sha } });
const body = (host = HOST) => ({ type: 'file', encoding: 'base64', content: Buffer.from(host + '\n').toString('base64') });
const roots = [];
afterEach(async () => { for (const root of roots.splice(0)) await fs.rm(root, { recursive: true, force: true }); });
async function rig(extra = {}) {
  const home = await fs.mkdtemp(join(tmpdir(), 'owner-cache-')); roots.push(home);
  let wall = WALL, mono = 1000, calls = 0, contents = 0;
  let token = 0;
  const opts = { home, thisHost: HOST, log: () => {}, uid: (await fs.stat(home)).uid, pid: 77, token: () => String(++token), wallNow: () => wall, clock: () => mono,
    sleep: async (ms) => { wall += ms; mono += ms; }, ...extra };
  const cache = createOwnerCache(opts);
  const dir = join(home, '.claude', 'daemon-host-guard');
  const live = async (_deadline, { contentsFor = () => null } = {}) => {
    calls++;
    return { ref: ref(), contents: contentsFor(SHA) ?? (contents++, body()), readAt: wall };
  };
  const read = (options = {}) => cache.read({ deadline: mono + 31_000, live, ...options });
  const advance = (ms) => { wall += ms; mono += ms; };
  const names = async () => (await fs.readdir(dir)).sort();
  const name = (k = 1, window = Math.floor(wall / TTL)) => join(dir, `gen-${window}-${k}.json`);
  const envelope = (k = 1, at = wall) => ({ v: 1, kind: 'owner-api-cache', host: HOST,
    gen: { window: Math.floor(wall / TTL), k }, ref: { readAt: at, status: 200, body: ref() },
    contents: { [SHA]: { readAt: at, body: body() } } });
  const seed = async (data, k = 1) => {
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    await fs.writeFile(name(k), typeof data === 'string' ? data : JSON.stringify(data), { mode: 0o600 });
  };
  return { home, dir, cache, opts, read, live, advance, names, name, seed, envelope,
    counts: () => [calls, contents], wall: () => wall, mono: () => mono };
}

describe('FLOW-DMN-122 shared owner evidence', () => {
  it('same-window rollback discards carried ownership contents before revalidating a revoked owner', async () => {
    const h = await rig();
    const e = h.envelope();
    e.ref.readAt += 1000; // The clock stepped back without crossing a generation boundary.
    await h.seed(e);
    const other = '22222222-2222-4222-8222-222222222222';
    let carried;
    const result = await h.read({ live: async (_deadline, { contentsFor = () => null }) => {
      carried = contentsFor(SHA);
      return { ref: ref(), contents: carried ?? body(other), readAt: h.wall() };
    } });
    expect(result.contents).toEqual(body(other));
    expect(carried).toBeNull();
    expect(await h.cache.plan()).toBe('live');
  });

  it('same-window future ref timestamps cannot exhaust the attempt budget for healthy readers', async () => {
    const h = await rig();
    await h.seed(h.envelope(1, h.wall() + 1000));
    const outcomes = [];
    for (let i = 0; i < 18; i++) {
      const cache = createOwnerCache(h.opts);
      outcomes.push(await cache.read({ deadline: h.mono() + 31_000, live: async () => ({
        ref: ref(), contents: body(), readAt: h.wall() + 500,
      }) }).then(() => 'active', (error) => error.message));
    }
    expect(outcomes).toEqual(Array(18).fill('active'));
    expect((await h.names()).filter((name) => name.endsWith('.lock'))).toHaveLength(0);
  });

  it('a future contents timestamp keeps repeated readers on live evidence until the clock catches up', async () => {
    const h = await rig();
    const e = h.envelope(); e.contents[SHA].readAt += 1000;
    await h.seed(e);
    await h.read();
    expect(h.cache.health().healthy).toBe(false);
    expect(await h.cache.plan()).toBe('live');
    await h.read();
    expect(h.counts()).toEqual([2, 2]);
    expect(await h.cache.probe()).toBe(false);
    h.advance(1000);
    expect(await h.cache.probe()).toBe(true);
    expect(await h.cache.plan()).toBe('cache');
  });

  it.each([30_000, 300_000, 3_600_000])('eighteen readers stay active after a %i ms rollback or a pre-seeded future generation', async (shift) => {
    const h = await rig();
    await h.read();
    h.advance(shift);
    await h.read(); // Also represents a future generation left by a previous process.
    let mono = 0;
    const logs = [], caches = [];
    let calls = 0;
    const sources = Array.from({ length: 18 }, () => {
      const cache = createOwnerCache({ ...h.opts, wallNow: () => WALL + 1, clock: () => mono,
        sleep: async (ms) => { mono += ms; }, log: (line) => logs.push(line) });
      caches.push(cache);
      return createGitHubOwnershipSource({ cache, wallNow: () => WALL + 1, ghApi: async (path) => {
        calls++;
        return { ok: true, status: 200, body: path.includes('/git/ref/') ? ref() : body() };
      } });
    });
    // Staggered readers share one HOME and exceed the three reservations in its fixed wall window.
    const results = [];
    for (const source of sources) {
      results.push(await source.readOwner({ deadline: mono + 31_000, clock: () => mono })
        .then((owner) => ({ host: owner.host }), (error) => ({ error: error.message })));
    }
    expect(results).toEqual(Array.from({ length: 18 }, () => ({ host: HOST })));
    expect(calls).toBe(36); // Cache is bypassed; both pieces of evidence are fresh for every reader.
    expect(caches.every((cache) => !cache.health().healthy)).toBe(true);
    expect(logs.join('\n')).toContain('clock-regression');
  });

  it('a waiter crossing a window accepts the newer publication without a live read', async () => {
    const h = await rig();
    h.advance(TTL - (h.wall() % TTL) - 1);
    await fs.mkdir(h.dir, { recursive: true, mode: 0o700 });
    await fs.writeFile(h.name().replace('.json', '.lock'), JSON.stringify({ token: 'leader', pid: 88, at: h.wall() }), { mode: 0o600 });
    let waits = 0;
    const cache = createOwnerCache({ ...h.opts, sleep: async (ms) => {
      h.advance(ms);
      if (++waits === 1) await h.seed(h.envelope());
    } });
    expect(await cache.read({ deadline: h.mono() + 31_000, live: h.live })).toMatchObject({ ref: ref(), readAt: WALL + TTL - (WALL % TTL) - 1 + 100 });
    expect(h.counts()).toEqual([0, 0]);
    expect(waits).toBe(1);
    expect(cache.health().healthy).toBe(true);
  });

  it('clock regression discovered after reservation falls back once and recovers only after time catches up', async () => {
    const h = await rig();
    let futurePath;
    const io = { ...fs, open: async (path, ...args) => {
      const handle = await fs.open(path, ...args);
      if (path.endsWith('.lock') && !futurePath) {
        h.advance(TTL);
        await h.seed(h.envelope()); futurePath = h.name();
        h.advance(-TTL);
      }
      return handle;
    } };
    const cache = createOwnerCache({ ...h.opts, fs: io });
    expect(await cache.read({ deadline: h.mono() + 31_000, live: h.live })).toMatchObject({ contents: body() });
    expect(h.counts()).toEqual([1, 1]);
    expect(cache.health().healthy).toBe(false);
    expect(await cache.plan()).toBe('live');
    expect(await cache.probe()).toBe(false);
    h.advance(TTL);
    expect(await cache.probe()).toBe(true);
    expect(await cache.plan()).toBe('cache');
    await cache.read({ deadline: h.mono() + 31_000, live: h.live });
    expect(h.counts()).toEqual([1, 1]);
  });

  it('eighteen concurrent pollers on one host make at most one live ref read per TTL window', async () => {
    const h = await rig({ sleep: (ms) => new Promise((resolve) => setTimeout(resolve, Math.min(ms, 2))) });
    const results = await Promise.all(Array.from({ length: 18 }, () => createOwnerCache(h.opts).read({ deadline: h.mono() + 31_000, live: h.live })));
    expect(results).toHaveLength(18); expect(h.counts()).toEqual([1, 1]);
    expect(results.every((r) => r.ref.object.sha === SHA)).toBe(true);
  });
  it('cold cache: the leader makes one ref read and one contents read at that sha and publishes one envelope holding both', async () => {
    const h = await rig(); const result = await h.read();
    expect(result).toMatchObject({ ref: ref(), contents: body(), readAt: WALL, readAgeMs: 0 });
    expect(h.counts()).toEqual([1, 1]);
    expect(JSON.parse(await fs.readFile(h.name(), 'utf8'))).toEqual(h.envelope());
    expect((await h.names()).filter((n) => n.endsWith('.json'))).toHaveLength(1);
  });
  // The clock starts right after a window turn, so the 6 s stay inside one window. Across a turn a reader does not
  // see the earlier leader's reservation and may read a second time. That is accepted: it costs one extra read, while
  // following that reservation could refuse a reader after one failed leader on each side of the turn, and a refusal
  // stops a running daemon.
  // The waiter starts 6 s into the leader's request. Publication is held until the waiter has either slept (right)
  // or read live (wrong), so the result does not depend on how fast the disk is.
  it('a slow healthy leader (6 s) causes zero waiter live reads', async () => {
    const h = await rig({ sleep: (ms) => new Promise((resolve) => setTimeout(resolve, Math.min(ms, 2))) });
    h.advance(TTL - (h.wall() % TTL)); // the first millisecond of the next window
    let release; const blocked = new Promise((r) => { release = r; }); let entered;
    const started = new Promise((r) => { entered = r; }); let acted;
    const waiterActed = new Promise((r) => { acted = r; });
    const leader = h.read({ live: async (...args) => {
      const readAt = h.wall(); h.advance(6000); entered(); await blocked;
      return { ...await h.live(...args), readAt };
    } });
    await started;
    const waiter = createOwnerCache({ ...h.opts, sleep: (ms) => { acted(); return h.opts.sleep(ms); } })
      .read({ deadline: h.mono() + 31_000, live: (...args) => { acted(); return h.live(...args); } });
    await waiterActed; release();
    await Promise.all([leader, waiter]); expect(h.counts()).toEqual([1, 1]);
  });
  it('a healthy two-request transaction that would last over 16 s times out before a concurrent waiter starts another generation', async () => {
    const h = await rig(), pending = [], timeouts = [];
    let refs = 0, contents = 0, active = 0, maxActive = 0;
    // Immediate fixture IO makes the virtual event order independent of host scheduling.
    const io = {
      mkdir: async (...args) => syncFs.mkdirSync(...args),
      lstat: async (...args) => syncFs.lstatSync(...args),
      readdir: async (...args) => syncFs.readdirSync(...args),
      unlink: async (...args) => syncFs.unlinkSync(...args),
      link: async (...args) => syncFs.linkSync(...args),
      open: async (...args) => {
        const fd = syncFs.openSync(...args);
        return {
          stat: async () => syncFs.fstatSync(fd), close: async () => syncFs.closeSync(fd),
          sync: async () => syncFs.fsyncSync(fd), writeFile: async (bytes) => syncFs.writeFileSync(fd, bytes),
          read: async (buffer, ...args) => ({ buffer, bytesRead: syncFs.readSync(fd, buffer, ...args) }),
        };
      },
    };
    const pause = (duration, timeout = Infinity) => duration === 0 ? Promise.resolve() : new Promise((resolve, reject) => {
      pending.push({ at: h.mono() + Math.min(duration, timeout), wake: () => duration >= timeout ? reject(new Error('HTTP timeout')) : resolve() });
    });
    const drain = async () => { for (let turn = 0; turn < 64; turn++) await Promise.resolve(); };
    const ghApi = async (path, { timeoutMs }) => {
      timeouts.push(timeoutMs);
      if (path.includes('/git/ref/')) {
        active++; maxActive = Math.max(maxActive, active);
        await pause(++refs === 1 ? 8000 : 0, timeoutMs);
        return { ok: true, status: 200, body: ref() };
      }
      try {
        await pause(++contents === 1 ? 12_000 : 0, timeoutMs);
        return { ok: true, status: 200, body: body() };
      } finally { active--; }
    };
    const makeSource = () => createGitHubOwnershipSource({ ghApi, wallNow: h.wall,
      cache: createOwnerCache({ ...h.opts, fs: io, sleep: pause }) });
    const options = { deadline: h.mono() + 31_000, clock: h.opts.clock, fresh: false, mode: 'cache' };
    const leader = makeSource().readOwner(options);
    const leaderResult = Promise.allSettled([leader]);
    await drain(); expect(refs).toBe(1);
    const waiter = makeSource().readOwner(options);
    const results = Promise.allSettled([leader, waiter]);
    await drain();
    // 20 seconds of API latency, including the original stale-lock boundary, without real sleeps.
    for (let step = 0; step < 256 && pending.length; step++) {
      pending.sort((a, b) => a.at - b.at);
      const next = pending.shift(); h.advance(next.at - h.mono()); next.wake(); await drain();
    }
    expect(pending).toHaveLength(0);
    const [first, second] = await results;
    expect(maxActive).toBe(1);
    expect(first).toMatchObject({ status: 'rejected', reason: expect.objectContaining({ message: expect.stringContaining('owner-unreadable:transaction:HTTP timeout') }) });
    expect(second).toMatchObject({ status: 'fulfilled', value: { host: HOST } });
    expect(timeouts.slice(0, 2)).toEqual([15_000, 7000]);
    expect([refs, contents]).toEqual([2, 2]); // One failed transaction followed by the reserved recovery attempt.
    expect((await h.names()).filter((name) => name.endsWith('.json'))).toHaveLength(1);
    await leaderResult;
  });
  it('a reservation filled between fstat and read holds for its healthy leader without an independent live read', async () => {
    const h = await rig(); await fs.mkdir(h.dir, { recursive: true, mode: 0o700 });
    await fs.writeFile(h.name().replace('.json', '.lock'), JSON.stringify({ token: 'leader', pid: 88, at: h.wall() }), { mode: 0o600 });
    let raced = false, waits = 0;
    const io = { ...fs, open: async (path, ...args) => {
      const handle = await fs.open(path, ...args);
      if (!path.endsWith('.lock')) return handle;
      return {
        stat: async () => { const stat = await handle.stat(); if (raced) return stat; raced = true; stat.size = 0; return stat; },
        read: (...args) => handle.read(...args), close: () => handle.close(),
      };
    } };
    const cache = createOwnerCache({ ...h.opts, fs: io, sleep: async () => { waits++; await h.seed(h.envelope()); } });
    expect(await cache.read({ deadline: h.mono() + 31_000, live: h.live })).toMatchObject({ ref: ref() });
    expect(raced).toBe(true); expect(waits).toBe(1); expect(h.counts()).toEqual([0, 0]);
  });
  it('a failing leader: at most three transactions per window, the rest resolve owner-unreadable', async () => {
    const h = await rig(); let calls = 0;
    // A fixed wall window and advancing monotonic wait make all three crash reservations observable.
    const opts = { ...h.opts, wallNow: () => WALL, sleep: async () => h.advance(LOCK_STALE_MS) };
    const cache = createOwnerCache(opts);
    for (let i = 0; i < 5; i++) await expect(cache.read({ deadline: h.mono() + 60_000,
      live: async () => { calls++; throw new Error('owner-unreadable:offline'); } })).rejects.toThrow('owner-unreadable');
    expect(calls).toBe(MAX_LEADER_ATTEMPTS);
  });
  it('repeated leader deaths between request and publication still make at most three transactions and six requests per window', async () => {
    const h = await rig();
    const run = (crash) => new Promise((resolve, reject) => {
      const child = fork(new URL('./fixtures/owner-cache-poller.mjs', import.meta.url), [h.home, String(WALL), HOST, crash],
        { cwd: h.home, stdio: ['ignore', 'ignore', 'pipe', 'ipc'], timeout: 5000, killSignal: 'SIGKILL' });
      child.on('error', reject); child.on('exit', (code) => resolve(code));
    });
    for (let k = 1; k <= 3; k++) {
      expect(await run('crash')).toBe(9);
      const path = h.name(k).replace('.json', '.lock'), lock = JSON.parse(await fs.readFile(path, 'utf8'));
      expect(lock.at).toBe(WALL); expect(lock.pid).toBeGreaterThan(1);
      // Advance this private reservation's wall evidence without spending 16 real seconds.
      await fs.writeFile(path, JSON.stringify({ ...lock, at: WALL - LOCK_STALE_MS }));
    }
    expect(await run('read')).toBe(1);
    expect((await fs.readFile(join(h.home, 'requests.jsonl'), 'utf8')).trim().split('\n')).toHaveLength(3);
    expect((await h.names()).filter((n) => n.endsWith('.lock'))).toHaveLength(3);
    expect((await h.names()).filter((n) => n.endsWith('.json'))).toHaveLength(0);
  });
  it('a contents read failing after a good ref publishes nothing, uses the attempt and resolves owner-unreadable; waiters take k+1 only after LOCK_STALE_MS', async () => {
    const h = await rig();
    await expect(h.read({ live: async () => { throw new Error('owner-unreadable:contents'); } })).rejects.toThrow('owner-unreadable');
    expect(await h.names()).toEqual([`gen-${Math.floor(WALL / TTL)}-1.lock`]);
    const start = h.mono(); await h.read({ deadline: start + 31_000 });
    expect(h.mono() - start).toBeGreaterThanOrEqual(LOCK_STALE_MS);
  });
  it('a leader crash between the ref and contents reads leaves only its lock; waiters take k+1 after LOCK_STALE_MS', async () => {
    const h = await rig(); await fs.mkdir(h.dir, { recursive: true, mode: 0o700 });
    const reservation = h.name().replace('.json', '.lock');
    await fs.writeFile(reservation, JSON.stringify({ token: 'crash', pid: 9, at: WALL }), { mode: 0o600 });
    await h.read(); expect(h.mono()).toBeGreaterThanOrEqual(1000 + LOCK_STALE_MS);
    expect(await fs.stat(reservation)).toBeTruthy();
  });
  it('a carried contents entry younger than CONTENTS_REVALIDATE_MS skips the contents request', async () => {
    const h = await rig(); await h.read(); h.advance(TTL); await h.read(); expect(h.counts()).toEqual([2, 1]);
  });
  it('ten refreshes at one sha make ten ref reads and one contents read', async () => {
    const h = await rig(); for (let i = 0; i < 10; i++) { await h.read(); h.advance(TTL); }
    expect(h.counts()).toEqual([10, 1]);
  });
  it('a hit returns readAt with the evidence, and the source reports readAgeMs and evidenceAt from it', async () => {
    const h = await rig(); await h.read(); h.advance(123); expect(await h.read()).toMatchObject({ readAt: WALL, readAgeMs: 123 });
  });
  it('fresh reads bypass the cache, never publish and never use a generation', async () => {
    const h = await rig(); await h.read({ fresh: true }); expect(h.counts()).toEqual([1, 1]);
    await expect(fs.stat(h.dir)).rejects.toMatchObject({ code: 'ENOENT' });
  });
  it('a fresh read fetches ref and contents live and ignores cached contents', async () => {
    const h = await rig(); await h.read(); await h.read({ fresh: true }); expect(h.counts()).toEqual([2, 2]);
  });
  it('a lock is never renamed or removed while its window is current', async () => {
    const h = await rig(); await h.read(); h.advance(TTL - 1); await h.read();
    expect((await h.names()).filter((n) => n.endsWith('.lock'))).toHaveLength(1);
  });
  it('two gates racing for one generation: exactly one creates the lock, the other waits', async () => {
    const h = await rig({ sleep: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 2))) });
    await Promise.all([h.read(), createOwnerCache(h.opts).read({ deadline: h.mono() + 31_000, live: h.live })]);
    expect(h.counts()).toEqual([1, 1]); expect((await h.names()).filter((n) => n.endsWith('.lock'))).toHaveLength(1);
  });
  it("a stale leader's late publication lands only under its own generation and readers keep the highest one", async () => {
    const h = await rig(); let enter, release;
    const entered = new Promise((r) => { enter = r; }); const hold = new Promise((r) => { release = r; });
    const old = h.read({ deadline: h.mono() + 31_000, live: async () => { enter(); await hold; return h.live(); } });
    await entered; h.advance(LOCK_STALE_MS);
    const newer = await createOwnerCache(h.opts).read({ deadline: h.mono() + 31_000, live: h.live });
    release(); await old;
    expect((await h.names()).filter((n) => n.endsWith('.json'))).toHaveLength(2);
    expect((await h.read()).readAt).toBe(newer.readAt);
  });
  it.each(['EACCES', 'ENOSPC'])('lock creation failing with %s marks the cache unhealthy and reads live', async (code) => {
    const h = await rig(); const io = { ...fs, open: async (p, ...args) => {
      if (p.endsWith('.lock') || p.includes('probe-')) throw Object.assign(new Error(code), { code });
      return fs.open(p, ...args);
    } };
    const cache = createOwnerCache({ ...h.opts, fs: io });
    await cache.read({ deadline: h.mono() + 31_000, live: h.live });
    expect(cache.health()).toMatchObject({ healthy: false }); expect(h.counts()).toEqual([1, 1]);
    await cache.read({ deadline: h.mono() + 31_000, live: h.live });
    expect(cache.health().healthy).toBe(false);
  });
  it('persistent EACCES with successful remote reads stays unhealthy; only a validated publish, entry read or probe restores health', async () => {
    const h = await rig(); let denied = true;
    const io = { ...fs, open: async (...args) => { if (denied) throw Object.assign(new Error('denied'), { code: 'EACCES' }); return fs.open(...args); } };
    const cache = createOwnerCache({ ...h.opts, fs: io });
    await cache.read({ deadline: h.mono() + 31_000, live: h.live }); expect(cache.health().healthy).toBe(false);
    denied = false; await cache.probe(); expect(cache.health()).toEqual({ healthy: true, reason: 'probe' });
  });
  it.each(['v', 'kind', 'host', 'extra', 'future', 'json', 'missing-contents'])('envelope: %s is a miss', async (change) => {
    const h = await rig(); const e = h.envelope();
    if (change === 'v') e.v = 2; if (change === 'kind') e.kind = 'other'; if (change === 'host') e.host = 'other';
    if (change === 'extra') e.extra = true; if (change === 'future') e.gen.window++;
    if (change === 'missing-contents') e.contents = {};
    await h.seed(change === 'json' ? '{' : e); await h.read(); expect(h.counts()).toEqual([1, 1]);
  });
  it('a corrupt or invalid highest generation is a miss and never falls back to an older generation', async () => {
    for (const corrupt of ['{', { v: 2 }]) {
      const h = await rig(); await h.seed(h.envelope()); await h.seed(corrupt, 2);
      await h.read(); expect(h.counts()).toEqual([1, 1]);
    }
  });
  it('a carried contents entry that expires during the transaction is never returned or published as live evidence', async () => {
    const h = await rig(); const e = h.envelope(); e.ref.readAt -= TTL; e.contents[SHA].readAt -= RETAIN - 1000;
    await h.seed(e);
    await expect(h.read({ live: async (deadline, { contentsFor }) => {
      const carried = contentsFor(SHA); expect(carried).toBeNull(); h.advance(2000);
      return { ref: ref(), contents: body(), readAt: h.wall() };
    } })).resolves.toMatchObject({ contents: body() });
    // Also defend against an injected live reader retaining a previously selected object beyond its budget.
    const j = await rig(); const old = j.envelope(); old.ref.readAt -= TTL; old.contents[SHA].readAt -= RETAIN - 40_000; await j.seed(old);
    await expect(j.read({ live: async (_deadline, { contentsFor }) => {
      const contents = contentsFor(SHA); expect(contents).toEqual(body()); j.advance(40_000);
      return { ref: ref(), contents, readAt: j.wall() };
    } })).rejects.toThrow('owner-unreadable:contents-expired');
    expect((await j.names()).filter((n) => n.endsWith('.json'))).toHaveLength(1);
  });
  it('a one-time forged contents entry stops being used after CONTENTS_REVALIDATE_MS', async () => {
    const h = await rig(); const e = h.envelope(); e.contents[SHA].readAt -= RETAIN; e.ref.readAt -= TTL;
    e.contents[SHA].body = body('22222222-2222-4222-8222-222222222222'); await h.seed(e);
    expect((await h.read()).contents).toEqual(body()); expect(h.counts()).toEqual([1, 1]);
  });
  it('TTL boundary: age equal to TTL is a miss, TTL minus 1 ms a hit; a backward wall clock is a miss', async () => {
    const h = await rig(); await h.read(); h.advance(TTL - 1); await h.read(); expect(h.counts()[0]).toBe(1);
    h.advance(1); await h.read(); expect(h.counts()[0]).toBe(2);
    const j = await rig(); await j.seed(j.envelope(1, WALL + 1)); await j.read(); expect(j.counts()[0]).toBe(1);
  });
  it('a backward clock cannot resurrect older ownership behind a future generation, even in a new reader', async () => {
    const h = await rig(); await h.seed(h.envelope());
    h.advance(TTL);
    const revoked = h.envelope(), nextSha = 'b'.repeat(40);
    revoked.ref.body = ref(nextSha);
    revoked.contents = { [nextSha]: { readAt: h.wall(), body: body('22222222-2222-4222-8222-222222222222') } };
    await h.seed(revoked);
    h.advance(-TTL);
    const cache = createOwnerCache(h.opts);
    await expect(cache.read({ deadline: h.mono() + 31_000, live: async () => {
      throw new Error('owner-unreadable:offline-after-rollback');
    } })).rejects.toThrow('owner-unreadable:offline-after-rollback');
  });
  it.each(['symlink', 'directory', 'mode', 'oversize', 'FIFO'])('%s files are misses without blocking and mark the cache unhealthy', async (kind) => {
    const h = await rig(); await h.seed(h.envelope());
    if (kind === 'mode') await fs.chmod(h.name(), 0o644);
    if (kind === 'oversize') await fs.writeFile(h.name(), 'x'.repeat(8193));
    if (kind === 'directory' || kind === 'symlink') { await fs.unlink(h.name()); if (kind === 'directory') await fs.mkdir(h.name()); else await fs.symlink(h.dir, h.name()); }
    const io = kind === 'FIFO' ? { ...fs, open: async (p, ...args) => {
      const handle = await fs.open(p, ...args); if (p.endsWith('.json')) return { close: () => handle.close(), stat: async () => ({ isFile: () => false }) }; return handle;
    } } : fs;
    const cache = createOwnerCache({ ...h.opts, fs: io });
    // Keep the unsafe entry in place and deny recovery probes/publication, observing the fault itself.
    await cache.read({ deadline: h.mono() + 31_000, live: async (...args) => {
      expect(cache.health().healthy).toBe(false); return h.live(...args);
    } });
    expect(h.counts()[0]).toBe(1);
    expect(cache.health().reason).toMatch(/probe|publish|entry|unsafe/);
  });
  it('a fresh ref with expired contents is a miss requiring live revalidation', async () => {
    const h = await rig(); const e = h.envelope(); e.contents[SHA].readAt -= RETAIN;
    await h.seed(e); expect((await h.read()).contents).toEqual(body()); expect(h.counts()).toEqual([1, 1]);
  });
  it('a short cache-file read cannot accept a valid prefix of malformed evidence', async () => {
    const h = await rig(); const valid = JSON.stringify(h.envelope()); await h.seed(valid + 'garbage');
    const io = { ...fs, open: async (path, ...args) => {
      const handle = await fs.open(path, ...args); if (!path.endsWith('.json')) return handle;
      return { stat: () => handle.stat(), close: () => handle.close(), read: async (...readArgs) => {
        const result = await handle.read(...readArgs); return { ...result, bytesRead: Buffer.byteLength(valid) };
      } };
    } };
    const cache = createOwnerCache({ ...h.opts, fs: io });
    await cache.read({ deadline: h.mono() + 31_000, live: h.live }); expect(h.counts()).toEqual([1, 1]);
  });
  it('an oversized generation inventory refuses with an operator fallback and never calls live', async () => {
    const h = await rig(); const io = { ...fs, readdir: async () => Array.from({ length: 513 }, (_, i) => `foreign-${i}`) };
    const cache = createOwnerCache({ ...h.opts, fs: io });
    await expect(cache.read({ deadline: h.mono() + 31_000, live: h.live })).rejects.toThrow('generation-limit:use-owner-cache.off-and-inspect');
    expect(h.counts()).toEqual([0, 0]);
  });
  it('kill switch or unreadable switch plans live; a successful private probe is the recovery signal', async () => {
    const h = await rig(); await fs.mkdir(h.dir, { recursive: true, mode: 0o700 });
    expect(await h.cache.plan()).toBe('cache'); await fs.writeFile(join(h.dir, 'owner-cache.off'), '');
    expect(await h.cache.plan()).toBe('live'); await h.read();
    expect((await h.names()).filter((n) => n.startsWith('gen-'))).toHaveLength(0);
    await fs.unlink(join(h.dir, 'owner-cache.off')); expect(await h.cache.plan()).toBe('cache');
    const cache = createOwnerCache({ ...h.opts, fs: { ...fs, lstat: async (path) => { if (path.endsWith('owner-cache.off')) throw Object.assign(new Error('denied'), { code: 'EACCES' }); return fs.lstat(path); } } });
    expect(await cache.plan()).toBe('live'); expect(cache.health().healthy).toBe(false);
  });
  it('directory symlinks, foreign ownership and public permissions refuse cache reads and cannot restore health', async () => {
    for (const change of ['symlink', 'uid', 'mode']) {
      const h = await rig(); await fs.mkdir(h.dir, { recursive: true, mode: 0o700 });
      const io = { ...fs, lstat: async (path) => {
        const stat = await fs.lstat(path); if (path !== h.dir) return stat;
        return { ...stat, isDirectory: () => change !== 'symlink', uid: change === 'uid' ? stat.uid + 1 : stat.uid, mode: change === 'mode' ? 0o40755 : stat.mode };
      } };
      const cache = createOwnerCache({ ...h.opts, fs: io });
      await cache.read({ deadline: h.mono() + 31_000, live: h.live });
      expect(cache.health().healthy).toBe(false); expect(h.counts()).toEqual([1, 1]);
    }
  });
  it('a failed live read publishes nothing; a leftover tmp file is ignored', async () => {
    const h = await rig(); await fs.mkdir(h.dir, { recursive: true, mode: 0o700 }); await fs.writeFile(join(h.dir, 'leftover.tmp'), '{');
    await expect(h.read({ live: async () => { throw new Error('owner-unreadable:offline'); } })).rejects.toThrow('owner-unreadable');
    expect((await h.names()).filter((n) => n.endsWith('.json'))).toHaveLength(0);
  });
  it('a ref 404 transaction makes one ref request and no contents request, publishes an unset envelope, uses one attempt, and a hit on it reads as unset', async () => {
    const h = await rig(); let calls = 0; const live = async () => { calls++; return { ref: { ok: false, status: 404 }, readAt: h.wall() }; };
    expect((await h.read({ live })).ref).toEqual({ ok: false, status: 404 });
    expect((await h.read({ live })).ref).toEqual({ ok: false, status: 404 }); expect(calls).toBe(1);
    const e = JSON.parse(await fs.readFile(h.name(), 'utf8')); expect(e.ref.status).toBe(404); expect(e.contents).toEqual({});
    expect((await h.names()).filter((n) => n.endsWith('.lock'))).toHaveLength(1);
  });
  it('a sha change reads contents once and keeps at most two shas within 8 KiB', async () => {
    const h = await rig();
    for (const sha of ['a', 'b', 'c'].map((c) => c.repeat(40))) {
      await h.read({ live: async (_deadline, { contentsFor }) => ({ ref: ref(sha), contents: contentsFor(sha) ?? body(), readAt: h.wall() }) }); h.advance(TTL);
    }
    const files = (await h.names()).filter((n) => n.endsWith('.json')); const raw = await fs.readFile(join(h.dir, files.at(-1)), 'utf8');
    expect(Object.keys(JSON.parse(raw).contents)).toHaveLength(2); expect(Buffer.byteLength(raw)).toBeLessThanOrEqual(8192);
  });
  it('eighteen real processes over one HOME make at most one live ref read per TTL window', async () => {
    const h = await rig(); const children = [];
    try {
      const jobs = Array.from({ length: 18 }, () => new Promise((resolve, reject) => {
        const child = fork(new URL('./fixtures/owner-cache-poller.mjs', import.meta.url), [h.home, String(WALL), HOST], { cwd: h.home, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
        children.push(child); let error = ''; child.stderr.on('data', (v) => { error += v; }); child.on('error', reject);
        child.on('exit', (code) => code === 0 ? resolve() : reject(new Error(error || `poller exit ${code}`)));
      }));
      await Promise.all(jobs);
      expect((await fs.readFile(join(h.home, 'requests.jsonl'), 'utf8')).trim().split('\n')).toHaveLength(1);
    } finally { for (const child of children) if (child.exitCode === null) child.kill('SIGKILL'); }
  }, 20_000);
});
