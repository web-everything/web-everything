/** FLOW-DMN-122: host-local, immutable raw evidence; never grants ownership. */
import * as nodeFs from 'node:fs/promises';
import { constants as C } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleepTimer } from 'node:timers/promises';

export const OWNER_CACHE_TTL_MS = 22_000;
export const CONTENTS_REVALIDATE_MS = 600_000;
export const LOCK_STALE_MS = 16_000; // Outlasts the source's entire 15 s ref-plus-contents transaction.
export const MAX_LEADER_ATTEMPTS = 3;
const LIMIT = 8192;
const object = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const keys = (v, allowed) => object(v) && Object.keys(v).length === allowed.length && allowed.every((k) => Object.hasOwn(v, k));
const instant = (v) => Number.isSafeInteger(v) && v >= 0;
const sha = (v) => typeof v === 'string' && /^[a-f0-9]{40}$/.test(v);
const validOwnerRef = (v) => keys(v, ['object']) && keys(v.object, ['type', 'sha']) && v.object.type === 'commit' && sha(v.object.sha);
const validOwnerContents = (v) => keys(v, ['type', 'encoding', 'content']) && v.type === 'file' && v.encoding === 'base64'
  && typeof v.content === 'string' && v.content.length <= 1024
  && /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(v.content.replace(/[\r\n]/g, ''))
  && Buffer.from(v.content.replace(/[\r\n]/g, ''), 'base64').toString('base64') === v.content.replace(/[\r\n]/g, '');
const unset = (v) => keys(v, ['ok', 'status']) && v.ok === false && v.status === 404;
const unreadable = (reason) => new Error(`owner-unreadable:${reason}`);

export function createOwnerCache({ thisHost, home = homedir(), fs = nodeFs, wallNow = Date.now,
  clock = () => performance.now(), sleep = sleepTimer, uid = process.getuid(), pid = process.pid, token = randomUUID,
  log = (line) => console.error(line) } = {}) {
  const dir = join(home, '.claude', 'daemon-host-guard');
  let state = { healthy: true, reason: 'initial' };
  let clockRegressed = false;
  const bad = (reason) => {
    state = { healthy: false, reason };
    log(`owner-cache: disabled:${String(reason).replace(/[\x00-\x1f\x7f-\x9f]/g, '').slice(0, 256)}; fallback=live-or-owner-unreadable; inspect cache permissions or use owner-cache.off`);
  };
  const good = (reason) => { state = { healthy: true, reason }; };
  const directory = async () => {
    if (typeof thisHost !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(thisHost)) throw unreadable('invalid-host');
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    const s = await fs.lstat(dir);
    if (!s.isDirectory() || s.uid !== uid || (s.mode & 0o077) !== 0) throw unreadable('unsafe-directory');
  };
  const secureRead = async (path) => {
    const fd = await fs.open(path, C.O_RDONLY | C.O_NOFOLLOW | C.O_NONBLOCK);
    try {
      const s = await fd.stat();
      if (!s.isFile() || s.uid !== uid || (s.mode & 0o7777) !== 0o600 || s.size > LIMIT) throw unreadable('unsafe-file');
      const bytes = Buffer.alloc(LIMIT + 1);
      const { bytesRead } = await fd.read(bytes, 0, bytes.length, 0);
      if (bytesRead > LIMIT) throw unreadable('unsafe-file');
      // A newly reserved lock can be filled after fstat. Retry its incomplete
      // snapshot under the reservation instead of falling back to unshared IO.
      if (bytesRead !== s.size) throw new SyntaxError('incomplete-file');
      return JSON.parse(bytes.subarray(0, bytesRead).toString('utf8'));
    } finally { await fd.close(); }
  };
  const validEnvelope = (e, w, k) => keys(e, ['v', 'kind', 'host', 'gen', 'ref', 'contents'])
    && e.v === 1 && e.kind === 'owner-api-cache' && e.host === thisHost
    && keys(e.gen, ['window', 'k']) && e.gen.window === w && e.gen.k === k
    && keys(e.ref, ['readAt', 'status', 'body']) && instant(e.ref.readAt)
    && object(e.contents) && Object.keys(e.contents).length <= 2
    && Object.entries(e.contents).every(([s, c]) => sha(s) && keys(c, ['readAt', 'body']) && instant(c.readAt) && validOwnerContents(c.body))
    && ((e.ref.status === 404 && e.ref.body === null) || (e.ref.status === 200 && validOwnerRef(e.ref.body) && Object.hasOwn(e.contents, e.ref.body.object.sha)));
  const regression = () => {
    clockRegressed = true;
    throw Object.assign(new Error('clock-regression'), { code: 'CLOCK_REGRESSION' });
  };
  const newest = async () => {
    const names = await fs.readdir(dir);
    if (names.length > 512) throw unreadable('generation-limit:use-owner-cache.off-and-inspect');
    const entries = names.map((name) => ({ name, m: /^gen-(\d+)-([1-3])\.json$/.exec(name) }))
      .filter(({ m }) => m && Number.isSafeInteger(Number(m[1])))
      .sort((a, b) => Number(b.m[1]) - Number(a.m[1]) || Number(b.m[2]) - Number(a.m[2]));
    for (const { name, m } of entries) {
      // A rollback must not hide newer evidence and resurrect an older owner.
      // Compare with the clock now, not the reservation window captured before a wait.
      // A future generation disables sharing: an ordinary miss would exhaust the
      // attempt budget for healthy gates while the future file remains on disk.
      if (Number(m[1]) > Math.floor(wallNow() / OWNER_CACHE_TTL_MS)) {
        regression();
      }
      let e;
      try { e = await secureRead(join(dir, name)); }
      catch (error) {
        if (error.code === 'ENOENT') continue;
        if (error instanceof SyntaxError) return null; // corrupt highest generation must not resurrect older evidence
        throw error;
      }
      if (!validEnvelope(e, Number(m[1]), Number(m[2]))) return null;
      // Rollback can stay inside the same 22 s window. Treat future evidence as
      // regression before carrying any contents or consuming another reservation.
      const now = wallNow();
      if (e.ref.readAt > now || Object.values(e.contents).some((c) => c.readAt > now)) regression();
      good('entry'); return e;
    }
    return null;
  };
  const hit = (e) => {
    if (!e) return null;
    const age = wallNow() - e.ref.readAt;
    if (!(age >= 0 && age < OWNER_CACHE_TTL_MS)) return null;
    if (e.ref.status === 200) {
      const contentsAge = wallNow() - e.contents[e.ref.body.object.sha].readAt;
      if (!(contentsAge >= 0 && contentsAge < CONTENTS_REVALIDATE_MS)) return null;
    }
    return { ref: e.ref.status === 404 ? { ok: false, status: 404 } : e.ref.body,
      ...(e.ref.status === 200 ? { contents: e.contents[e.ref.body.object.sha].body } : {}), readAt: e.ref.readAt, readAgeMs: age };
  };
  const validateLive = (result) => {
    if (!result || !instant(result.readAt) || !(unset(result.ref) || (validOwnerRef(result.ref) && validOwnerContents(result.contents)))) throw unreadable('invalid-transaction');
    return { ...result, readAgeMs: 0 };
  };
  const probe = async () => {
    const path = join(dir, `probe-${pid}-${token()}.tmp`);
    let fd, created = false;
    try {
      await directory(); fd = await fs.open(path, C.O_CREAT | C.O_EXCL | C.O_WRONLY | C.O_NOFOLLOW, 0o600); created = true;
      await fd.writeFile('owner-cache-probe\n'); await fd.sync(); await fd.close(); fd = null;
      await fs.unlink(path); created = false;
      // Writable storage alone cannot recover from a future generation.
      if (clockRegressed) { await newest(); clockRegressed = false; }
      good('probe'); return true;
    } catch (error) { bad(`probe:${error.code ?? error.message}`); return false; }
    finally {
      if (fd) { try { await fd.close(); } catch (error) { bad(`probe-close:${error.code ?? error.message}`); } }
      if (created) { try { await fs.unlink(path); } catch (error) { bad(`probe-cleanup:${error.code ?? error.message}`); } }
    }
  };
  const plan = async () => {
    try { await fs.lstat(join(dir, 'owner-cache.off')); return 'live'; }
    catch (error) { if (error.code !== 'ENOENT') { bad(`switch:${error.code ?? error.message}`); return 'live'; } }
    return state.healthy ? 'cache' : 'live';
  };
  const fallback = async (live, deadline) => {
    try { if (!(deadline > clock())) throw unreadable('deadline'); return validateLive(await live(deadline, {})); }
    finally { await probe(); }
  };
  const read = async ({ fresh = false, deadline, live, mode } = {}) => {
    if (!Number.isFinite(deadline) || !(deadline > clock()) || typeof live !== 'function') throw unreadable('deadline');
    if (fresh) return validateLive(await live(deadline, {}));
    if (mode === 'live' || await plan() === 'live') return fallback(live, deadline);
    let reserved = false;
    try {
      await directory();
      const window = Math.floor(wallNow() / OWNER_CACHE_TTL_MS);
      if (!instant(window)) throw unreadable('clock');
      let carried = await newest(), found = hit(carried);
      if (found) return found;
      for (let k = 1; k <= MAX_LEADER_ATTEMPTS; k++) {
        if (!(deadline > clock())) throw unreadable('deadline');
        const stem = join(dir, `gen-${window}-${k}`);
        // A published name remains consumed even if its reservation was lost or forged away.
        try { await fs.lstat(stem + '.json'); continue; }
        catch (error) { if (error.code !== 'ENOENT') throw error; }
        let fd;
        try { fd = await fs.open(stem + '.lock', C.O_CREAT | C.O_EXCL | C.O_WRONLY | C.O_NOFOLLOW, 0o600); }
        catch (error) {
          if (error.code !== 'EEXIST') throw error;
          let lock;
          // O_EXCL reserves before its writer can fill the file. Partial reservations HOLD,
          // never trigger an independent live read or an early next attempt.
          for (let checks = 0; checks < 320 && clock() < deadline; checks++) {
            try { lock = await secureRead(stem + '.lock'); break; }
            catch (error) { if (!(error instanceof SyntaxError)) throw error; }
            await sleep(Math.min(100, Math.max(0, deadline - clock())));
          }
          if (!lock) throw unreadable('incomplete-lock');
          if (!keys(lock, ['token', 'pid', 'at']) || typeof lock.token !== 'string' || !Number.isSafeInteger(lock.pid) || lock.pid <= 0 || !instant(lock.at)) throw unreadable('invalid-lock');
          // Monotonic waiting prevents a wall-clock step from stretching a waiter's deadline.
          const until = clock() + Math.max(0, LOCK_STALE_MS - (wallNow() - lock.at));
          while (clock() < until && clock() < deadline) {
            found = hit(await newest()); if (found) return found;
            await sleep(Math.min(100, until - clock(), deadline - clock()));
          }
          found = hit(await newest()); if (found) return found;
          continue;
        }
        reserved = true;
        try { await fd.writeFile(JSON.stringify({ token: token(), pid, at: wallNow() })); await fd.sync(); }
        finally { await fd.close(); }
        carried = await newest(); found = hit(carried); if (found) return found;
        const contents = { ...carried?.contents }, carriedReadTimes = new Map();
        const contentsFor = (s) => {
          const c = contents[s], age = c ? wallNow() - c.readAt : -1;
          if (c && age >= 0 && age + Math.max(0, deadline - clock()) < CONTENTS_REVALIDATE_MS) {
            carriedReadTimes.set(c.body, c.readAt); return c.body;
          }
          return null;
        };
        let result;
        try { result = validateLive(await live(deadline, { contentsFor })); }
        catch (error) { throw unreadable(`transaction:${error.message}`); }
        const carriedAt = carriedReadTimes.get(result.contents);
        if (carriedAt !== undefined && !(wallNow() - carriedAt >= 0 && wallNow() - carriedAt < CONTENTS_REVALIDATE_MS)) throw unreadable('contents-expired');
        if (!(deadline > clock())) throw unreadable('deadline');
        const isUnset = unset(result.ref);
        if (!isUnset) contents[result.ref.object.sha] = { readAt: carriedAt ?? result.readAt, body: result.contents };
        const retained = Object.fromEntries(Object.entries(contents).sort((a, b) => b[1].readAt - a[1].readAt).slice(0, 2));
        const envelope = { v: 1, kind: 'owner-api-cache', host: thisHost, gen: { window, k },
          ref: { readAt: result.readAt, status: isUnset ? 404 : 200, body: isUnset ? null : result.ref }, contents: retained };
        if (!validEnvelope(envelope, window, k)) throw unreadable('invalid-publication');
        const bytes = JSON.stringify(envelope); if (Buffer.byteLength(bytes) > LIMIT) throw unreadable('oversize-publication');
        const tmp = `${stem}-${token()}.tmp`;
        const out = await fs.open(tmp, C.O_CREAT | C.O_EXCL | C.O_WRONLY | C.O_NOFOLLOW, 0o600);
        try { await out.writeFile(bytes); await out.sync(); } finally { await out.close(); }
        try { await fs.link(tmp, stem + '.json'); } finally { await fs.unlink(tmp); }
        good('publish');
        for (const name of await fs.readdir(dir)) {
          const match = /^gen-(\d+)-[1-3](?:\.lock|\.json|-[a-zA-Z0-9-]+\.tmp)$/.exec(name);
          if (match && Number(match[1]) < window - 10) await fs.unlink(join(dir, name));
        }
        return result;
      }
      throw unreadable('attempts-exhausted');
    } catch (error) {
      if (error.message?.startsWith('owner-unreadable:') && !error.message.includes('unsafe-')) throw error;
      if (error.code === 'CLOCK_REGRESSION') {
        bad('clock-regression');
        // newest() only runs before live(), even in the post-reservation check.
        // This fallback therefore performs the first transaction, never a second.
        return fallback(live, deadline);
      }
      bad(`cache:${error.code ?? error.message}`);
      // Once a transaction was reserved, a failure must not cause a second unbudgeted transaction.
      if (reserved) throw unreadable(state.reason);
      return fallback(live, deadline);
    }
  };
  return { read, probe, plan, health: () => ({ ...state }) };
}
