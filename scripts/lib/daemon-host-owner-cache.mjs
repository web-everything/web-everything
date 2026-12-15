/** FLOW-DMN-121/122: host-local raw evidence, immutable generations, never a grant. */
import * as nodeFs from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as timerSleep } from 'node:timers/promises';

export const OWNER_CACHE_TTL_MS = 22_000;
export const CONTENTS_REVALIDATE_MS = 600_000;
export const LOCK_STALE_MS = 16_000;
export const MAX_LEADER_ATTEMPTS = 3;
export const RESOLVE_TIMEOUT_MS = 31_000;
const MAX_BYTES = 8192;
const SHA = /^[a-f0-9]{40}$/;
const keys = (v, names) => v && typeof v === 'object' && !Array.isArray(v)
  && Object.keys(v).length === names.length && names.every((n) => Object.hasOwn(v, n));
const fileBody = (v) => {
  if (!keys(v, ['type', 'encoding', 'content']) || v.type !== 'file' || v.encoding !== 'base64'
    || typeof v.content !== 'string' || v.content.length > 1024) return false;
  const encoded = v.content.replace(/[\r\n]/g, '');
  return /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)
    && Buffer.from(encoded, 'base64').toString('base64') === encoded;
};
const refBody = (v) => keys(v, ['object']) && keys(v.object, ['type', 'sha'])
  && v.object.type === 'commit' && SHA.test(v.object.sha);
const finiteTime = (v) => Number.isSafeInteger(v) && v >= 0;

export function createOwnerCache({ thisHost, root = join(homedir(), '.claude', 'daemon-host-guard'),
  fs = nodeFs, wallNow = Date.now, clock = () => performance.now(),
  sleep = (ms) => timerSleep(ms), uid = process.getuid(), pid = process.pid, token = randomUUID } = {}) {
  let state = { healthy: true, reason: 'cache-initializing' };
  const bad = (reason) => { state = { healthy: false, reason: `owner-cache:${reason}; use owner-cache.off and repair cache permissions` }; };
  const good = () => { state = { healthy: true, reason: 'validated-cache-operation' }; };
  const windowNow = () => {
    const now = wallNow(); if (!finiteTime(now)) throw new Error('wall-clock-invalid');
    return Math.floor(now / OWNER_CACHE_TTL_MS);
  };
  const directory = () => {
    const s = fs.lstatSync(root);
    if (!s.isDirectory() || s.uid !== uid || (s.mode & 0o077) !== 0) throw new Error('unsafe-directory');
  };
  try {
    if (typeof thisHost !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(thisHost)) throw new Error('invalid-host');
    try { directory(); } catch (e) { if (e.code !== 'ENOENT') throw e; fs.mkdirSync(root, { recursive: true, mode: 0o700 }); directory(); }
  } catch (e) { bad(e.code ?? e.message); }
  const secureRead = (name, growing = false) => {
    let fd;
    try {
      fd = fs.openSync(join(root, name), fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
      const s = fs.fstatSync(fd);
      if (!s.isFile() || s.uid !== uid || (s.mode & 0o777) !== 0o600 || s.size > MAX_BYTES) throw new Error('unsafe-file');
      const bytes = Buffer.alloc(MAX_BYTES + 1); const n = fs.readSync(fd, bytes, 0, bytes.length, 0);
      if (n > MAX_BYTES || (!growing && n !== s.size)) throw new Error('file-changed-or-oversize');
      return JSON.parse(bytes.subarray(0, n).toString('utf8'));
    } finally { if (fd !== undefined) { try { fs.closeSync(fd); } catch (e) { bad(e.code ?? e.message); throw e; } } }
  };
  const validEnvelope = (e, w, k) => keys(e, ['v', 'kind', 'host', 'gen', 'ref', 'contents'])
    && e.v === 1 && e.kind === 'owner-api-cache' && e.host === thisHost
    && keys(e.gen, ['window', 'k']) && e.gen.window === w && e.gen.k === k
    && keys(e.ref, ['readAt', 'status', 'body']) && finiteTime(e.ref.readAt)
    && keys(e.contents, Object.keys(e.contents ?? {})) && Object.keys(e.contents).length <= 2
    && Object.entries(e.contents).every(([sha, c]) => SHA.test(sha) && keys(c, ['readAt', 'body']) && finiteTime(c.readAt) && fileBody(c.body))
    && ((e.ref.status === 404 && e.ref.body === null)
      || (e.ref.status === 200 && refBody(e.ref.body) && Object.hasOwn(e.contents, e.ref.body.object.sha)));
  const newest = (window) => {
    directory();
    const names = fs.readdirSync(root);
    if (names.length > 4096) throw new Error('directory-oversize; archive old generations');
    const entries = names.map((n) => ({ n, m: /^gen-(\d+)-([123])\.json$/.exec(n) })).filter(({ m }) => m)
      .map(({ n, m }) => ({ n, w: Number(m[1]), k: Number(m[2]) })).filter(({ w }) => w <= window)
      .sort((a, b) => b.w - a.w || b.k - a.k);
    for (const { n, w, k } of entries) {
      let e;
      try { e = secureRead(n); } catch (err) {
        if (err.code === 'ENOENT') continue;
        if (err instanceof SyntaxError) continue;
        throw err;
      }
      if (validEnvelope(e, w, k)) { good(); return e; }
    }
    return null;
  };
  const hit = (e) => {
    const age = e ? wallNow() - e.ref.readAt : NaN;
    const content = e?.ref.status === 200 ? e.contents[e.ref.body.object.sha] : null;
    const contentAge = content ? wallNow() - content.readAt : 0;
    if (!(age >= 0 && age < OWNER_CACHE_TTL_MS && contentAge >= 0 && contentAge < CONTENTS_REVALIDATE_MS)) return null;
    return { ref: e.ref.status === 404 ? { ok: false, status: 404 } : { ok: true, status: 200, body: e.ref.body },
      contents: content ? { ok: true, status: 200, body: content.body } : null,
      readAt: e.ref.readAt, readAgeMs: age, evidenceAt: e.ref.readAt, mode: 'cache' };
  };
  const probe = () => {
    let fd; const name = join(root, `probe-${pid}-${token()}.tmp`); let created = false;
    try {
      directory(); fd = fs.openSync(name, fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_WRONLY | fs.constants.O_NOFOLLOW, 0o600); created = true;
      fs.writeFileSync(fd, 'owner-cache-probe'); fs.fsyncSync(fd); fs.closeSync(fd); fd = undefined;
      fs.unlinkSync(name); created = false; good(); return true;
    } catch (e) { bad(e.code ?? e.message); return false; }
    finally {
      if (fd !== undefined) { try { fs.closeSync(fd); } catch (e) { bad(e.code ?? e.message); } }
      if (created) { try { fs.unlinkSync(name); } catch (e) { bad(e.code ?? e.message); } }
    }
  };
  const plan = () => {
    try { directory(); fs.lstatSync(join(root, 'owner-cache.off')); return 'live'; }
    catch (e) { if (e.code !== 'ENOENT') { bad(e.code ?? e.message); return 'live'; } }
    return state.healthy ? 'cache' : 'live';
  };
  const liveRead = async (live, deadline, recover = false) => {
    if (!(deadline > clock())) throw new Error('owner-unreadable:deadline');
    try { const v = await live(deadline, { contentsFor: () => undefined }); return { ...v, readAgeMs: 0, evidenceAt: v.readAt, mode: 'live' }; }
    finally { if (recover) probe(); }
  };
  const collect = (window) => {
    for (const name of fs.readdirSync(root)) {
      const m = /^gen-(\d+)-[123]\.(?:json|lock|.*\.tmp)$/.exec(name);
      if (m && Number(m[1]) < window - 10) {
        try { fs.unlinkSync(join(root, name)); } catch (e) { if (e.code !== 'ENOENT') throw e; }
      }
    }
  };
  return {
    health: () => ({ ...state }), plan, probe,
    async read({ fresh = false, deadline, live, mode } = {}) {
      if (typeof fresh !== 'boolean' || (mode !== undefined && !['cache', 'live'].includes(mode))
        || !Number.isFinite(deadline) || deadline <= clock() || typeof live !== 'function') throw new Error('owner-unreadable:invalid-input');
      if (fresh) return liveRead(live, deadline);
      if (mode === 'live' || plan() === 'live') return liveRead(live, deadline, true);
      let window; let carried;
      try { window = windowNow(); carried = newest(window); const cached = hit(carried); if (cached) return cached; }
      catch (e) { bad(e.code ?? e.message); return liveRead(live, deadline, true); }
      for (let k = 1; k <= MAX_LEADER_ATTEMPTS; k++) {
        if (clock() >= deadline) throw new Error('owner-unreadable:deadline');
        const base = `gen-${window}-${k}`; let fd; let reserved = false; let fault;
        try {
          directory();
          fd = fs.openSync(join(root, `${base}.lock`), fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_WRONLY | fs.constants.O_NOFOLLOW, 0o600);
          reserved = true; fs.writeFileSync(fd, JSON.stringify({ token: token(), pid, at: wallNow() })); fs.fsyncSync(fd);
        } catch (e) {
          if (e.code !== 'EEXIST' || reserved) fault = e;
        } finally { if (fd !== undefined) { try { fs.closeSync(fd); } catch (e) { fault ??= e; } } }
        if (fault) { bad(fault.code ?? fault.message); return liveRead(live, deadline, true); }
        if (!reserved) {
          // No process/liveness probe: a dead leader has still consumed its reservation.
          for (let waited = 0; waited <= LOCK_STALE_MS; waited += 100) {
            try { const cached = hit(newest(window)); if (cached) return cached; }
            catch (e) { bad(e.code ?? e.message); throw new Error('owner-unreadable:waiter-cache-fault'); }
            if (clock() >= deadline) throw new Error('owner-unreadable:deadline');
            let lock;
            try { lock = secureRead(`${base}.lock`, true); }
            catch (e) {
              // O_EXCL reserves before the first write. Incomplete JSON holds; it never
              // releases a reservation or starts another transaction without evidence.
              if (!(e instanceof SyntaxError)) { bad(e.code ?? e.message); throw new Error('owner-unreadable:lock-unreadable'); }
            }
            if (lock !== undefined) {
              if (!keys(lock, ['token', 'pid', 'at']) || typeof lock.token !== 'string' || !lock.token.length
                || !Number.isSafeInteger(lock.pid) || lock.pid <= 0 || !finiteTime(lock.at) || lock.at > wallNow()) throw new Error('owner-unreadable:lock-invalid');
              if (wallNow() - lock.at >= LOCK_STALE_MS) break;
            }
            if (waited === LOCK_STALE_MS) throw new Error('owner-unreadable:lock-incomplete-or-clock-bound; use owner-cache.off and inspect reservations');
            await sleep(Math.min(100, deadline - clock(), lock ? LOCK_STALE_MS - (wallNow() - lock.at) : 100));
          }
          continue;
        }
        // Recheck after the reservation. A winner never overwrites another generation.
        try { carried = newest(window); const cached = hit(carried); if (cached) return cached; }
        catch (e) { bad(e.code ?? e.message); return liveRead(live, deadline, true); }
        const contents = { ...(carried?.contents ?? {}) };
        const carriedReadTimes = new WeakMap();
        const contentsFor = (sha) => {
          const c = contents[sha]; const age = c ? wallNow() - c.readAt : NaN;
          if (!(age >= 0 && age < CONTENTS_REVALIDATE_MS)) return undefined;
          const response = { ok: true, status: 200, body: c.body };
          // Bind provenance at selection; eligibility may expire before publication.
          carriedReadTimes.set(response, c.readAt);
          return response;
        };
        // Remote failures retain the lock and never fall through to a second transaction.
        const result = await live(deadline, { contentsFor });
        if (clock() >= deadline || !finiteTime(result?.readAt) || result.readAt > wallNow()) throw new Error('owner-unreadable:transaction-expired');
        const ref = result.ref;
        let storedRef;
        if (ref?.ok === false && ref.status === 404) storedRef = { readAt: result.readAt, status: 404, body: null };
        else {
          const body = { object: { type: ref?.body?.object?.type, sha: ref?.body?.object?.sha } };
          const f = result.contents;
          const bodyFile = { type: f?.body?.type, encoding: f?.body?.encoding, content: f?.body?.content };
          if (ref?.ok !== true || ref.status !== 200 || !refBody(body) || f?.ok !== true || f.status !== 200 || !fileBody(bodyFile)) throw new Error('owner-unreadable:transaction-invalid');
          const sha = body.object.sha;
          contents[sha] = { readAt: carriedReadTimes.get(f) ?? result.contentsReadAt ?? result.readAt, body: bodyFile };
          storedRef = { readAt: result.readAt, status: 200, body };
        }
        const kept = Object.fromEntries(Object.entries(contents).sort((a, b) => b[1].readAt - a[1].readAt).slice(0, 2));
        // Equal timestamps must still retain the just-read sha.
        if (storedRef.status === 200 && !kept[storedRef.body.object.sha]) { delete kept[Object.keys(kept).at(-1)]; kept[storedRef.body.object.sha] = contents[storedRef.body.object.sha]; }
        const entry = { v: 1, kind: 'owner-api-cache', host: thisHost, gen: { window, k }, ref: storedRef, contents: kept };
        if (!validEnvelope(entry, window, k)) throw new Error('owner-unreadable:invalid-envelope');
        const data = JSON.stringify(entry); if (Buffer.byteLength(data) > MAX_BYTES) throw new Error('owner-unreadable:envelope-oversize');
        const tmp = join(root, `${base}.${pid}-${token()}.tmp`); let out; let created = false;
        try {
          directory(); out = fs.openSync(tmp, fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_WRONLY | fs.constants.O_NOFOLLOW, 0o600); created = true;
          fs.writeFileSync(out, data); fs.fsyncSync(out); fs.closeSync(out); out = undefined;
          fs.linkSync(tmp, join(root, `${base}.json`)); fs.unlinkSync(tmp); created = false;
          collect(window); good();
        } catch (e) { bad(e.code ?? e.message); }
        finally {
          if (out !== undefined) { try { fs.closeSync(out); } catch (e) { bad(e.code ?? e.message); } }
          if (created) { try { fs.unlinkSync(tmp); } catch (e) { bad(e.code ?? e.message); } }
        }
        return { ...result, readAgeMs: 0, evidenceAt: result.readAt, mode: 'live' };
      }
      throw new Error('owner-unreadable:attempts-exhausted; use owner-cache.off or await the next window');
    },
  };
}
