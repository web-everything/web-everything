/**
 * The default source reads live on every call. Only the host gate opts into shared
 * raw evidence (FLOW-DMN-121/122); every grant still requires live evidence.
 */
import { closeSync, constants, fstatSync, linkSync, mkdirSync, openSync, readSync, unlinkSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { CONSTELLATION_REPOS } from './constellation-repos.mjs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';

export const FRESH_READ_MS = 60_000;
export const OWNER_REF = 'daemon-host-owner';
export const OWNER_FILE = 'host';
const MAX_BUFFER = 1024 * 1024;
export const LIVE_RESOLVE_MS = 15_000;
export const RESOLVE_TIMEOUT_MS = 31_000;
const READ_TIMEOUT_MS = LIVE_RESOLVE_MS;
const validId = (value) => typeof value === 'string' && value.length === 36
  && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
const validAlias = (value) => typeof value === 'string' && value.length <= 253
  && /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?![\s\S])/.test(value) && !validId(value);
const isBindings = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const legacyOwner = (value, bindings) => validAlias(value) && isBindings(bindings)
  && Object.hasOwn(bindings, value) && validId(bindings[value]);
const validOwner = (value) => validId(value) || validAlias(value);
const standby = (reason) => ({ role: 'standby', reason });
const lineValue = (value) => value.replace(/\r?\n$/, '');
const NO_BINDINGS = Object.freeze(Object.create(null));

/**
 * Deprecated local configuration reader retained for callers doing discovery.
 * Its output is NOT ownership evidence; only a source record can authorize an alias.
 */
export function getLegacyOwnerValues(env = process.env) {
  return parseLegacyOwnerValues(env.WE_DAEMON_LEGACY_OWNER_VALUES);
}

/** Comma-separated `alias=uuid`; invalid or duplicate entries disable all bindings. */
function parseLegacyOwnerValues(raw) {
  if (typeof raw !== 'string' || raw.length > 1024) return NO_BINDINGS;
  const bindings = Object.create(null);
  for (const entry of raw.split(',')) {
    const parts = entry.split('=');
    if (parts.length !== 2 || !validAlias(parts[0]) || !validId(parts[1]) || parts[0] in bindings) return NO_BINDINGS;
    bindings[parts[0]] = parts[1];
  }
  return Object.freeze(bindings);
}

export function defaultHostIdPath(home = homedir()) {
  return join(home, '.claude', 'host-id');
}

function readHostId(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || (stat.mode & 0o7777) !== 0o600 || stat.size > 38
      || (typeof process.getuid === 'function' && stat.uid !== process.getuid())) throw new Error('invalid host ID file');
    const bytes = Buffer.alloc(39);
    const length = readSync(fd, bytes, 0, bytes.length, 0);
    const id = lineValue(bytes.subarray(0, length).toString('utf8'));
    if (!validId(id)) throw new Error('invalid host ID');
    return id;
  } finally { closeSync(fd); }
}

/** Provision once with atomic, no-overwrite publication; corrupt IDs stay closed. */
export function getThisHost({ home = homedir(), create = true } = {}) {
  const path = defaultHostIdPath(home);
  try {
    try { return readHostId(path); }
    catch (error) { if (!create || error.code !== 'ENOENT') return ''; }
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    const temporary = path + '.' + randomUUID() + '.tmp';
    try {
      writeFileSync(temporary, randomUUID() + '\n', { mode: 0o600, flag: 'wx' });
      try { linkSync(temporary, path); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
    } finally { unlinkSync(temporary); }
    return readHostId(path);
  } catch { return ''; }
}

/** Local name for deprecated aliases; null means lookup failure, '' a readable mismatch or no bindings. No OS-hostname fallback. */
export function getLegacyHost({ exec = execFileSync, legacyOwnerValues = NO_BINDINGS,
  timeoutMs = READ_TIMEOUT_MS } = {}) {
  if (!isBindings(legacyOwnerValues) || Object.keys(legacyOwnerValues).length === 0) return '';
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return null;
  const timeout = Math.min(READ_TIMEOUT_MS, Math.max(1, Math.floor(timeoutMs)));
  let name;
  try {
    name = String(exec('scutil', ['--get', 'HostName'], {
      encoding: 'utf8', timeout, killSignal: 'SIGKILL', maxBuffer: MAX_BUFFER, stdio: ['ignore', 'pipe', 'pipe'],
    })).trim();
  } catch { return null; }
  if (!name) return null;
  return legacyOwner(name, legacyOwnerValues) ? name : '';
}

/** Pure decision over fresh evidence. ownerRecord must come from the same shared read as owner. */
export function decideHostRole({ thisHost, owner, ownerReadAt, now, legacyHost = '', ownerRecord } = {}) {
  if (!validId(thisHost) || !Number.isFinite(now)) return standby('invalid-input');
  if (!Number.isFinite(ownerReadAt) || ownerReadAt > now || now - ownerReadAt > FRESH_READ_MS) {
    return standby('owner-unreadable');
  }
  if (owner === '') return standby('owner-unset');
  if (!validOwner(owner)) return standby('owner-unreadable');
  const legacyOwnerValues = ownerRecord?.host === owner ? ownerRecord.legacyOwnerValues : NO_BINDINGS;
  if (validAlias(owner) && !legacyOwner(owner, legacyOwnerValues)) return standby('owner-alias-ambiguous');
  // Local bindings are deliberately ignored: every host must use the shared record's UUID binding.
  return owner === thisHost || (owner === legacyHost && legacyOwner(owner, legacyOwnerValues)
    && legacyOwnerValues[owner] === thisHost)
    ? { role: 'active', reason: 'fresh-owner-is-this-host' }
    : standby('owner-is-other-host');
}

/**
 * One bounded `gh api` read. The child is synchronous, so a timer cannot interrupt it: the caller's remaining
 * deadline (`timeoutMs`, never above READ_TIMEOUT_MS, at least 1 ms) is the child's own timeout and it is SIGKILLed.
 */
export function runGhApi(path, { execFile = execFileSync, timeoutMs = READ_TIMEOUT_MS } = {}) {
  const timeout = Number.isFinite(timeoutMs) ? Math.min(READ_TIMEOUT_MS, Math.max(1, Math.floor(timeoutMs))) : 1;
  try {
    // Pin the canonical host: an inherited GH_HOST must never let another server's same-named repo authorize this host.
    const output = execFile('gh', ['api', '--hostname', 'github.com', path], {
      env: { ...process.env, GH_HOST: 'github.com' },
      timeout, killSignal: 'SIGKILL', maxBuffer: MAX_BUFFER, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { ok: true, status: 200, body: JSON.parse(output) };
  } catch (error) {
    const message = String(error?.stderr ?? '') + '\n' + String(error?.stdout ?? '') + '\n' + String(error?.message ?? error);
    const status = /(?:HTTP\s+|["']?status["']?\s*:\s*)(\d{3})\b/i.exec(message);
    return { ok: false, status: status ? Number(status[1]) : null };
  }
}

/**
 * OwnershipSource: readOwner() -> Promise<{host, version, legacyOwnerValues?}>.
 * The shared `host` file holds a UUID or alias on line one. For alias migration,
 * line two holds comma-separated `alias=uuid` bindings (e.g. `legacy-alpha=<UUID>`).
 * Both lines are read at the same commit; duplicate/malformed bindings are ambiguous.
 * LF and CRLF are supported. A plain UUID file keeps its original format and behavior.
 */
export function createGitHubOwnershipSource({ ghApi: api = runGhApi, cache, wallNow = Date.now } = {}) {
  // The source validates again independently of the storage envelope (including uncached preflight).
  const validOwnerRef = (ref) => ref?.object?.type === 'commit' && typeof ref.object.sha === 'string' && /^[a-f0-9]{40}$/.test(ref.object.sha);
  const validOwnerContents = (file) => file?.type === 'file' && file.encoding === 'base64'
    && typeof file.content === 'string' && file.content.length <= 1024;
  return {
    plan: async () => cache ? cache.plan() : 'live',
    /** `deadline` is an absolute `clock()` time shared by both reads; each read gets only the time left. */
    async readOwner({ deadline, clock = () => performance.now(), fresh, mode } = {}) {
      const end = Number.isFinite(deadline) ? deadline : clock() + READ_TIMEOUT_MS;
      const live = async (liveDeadline, { contentsFor = () => null } = {}) => {
        // Cache-mode's 31 s includes waiting for a reservation. The ref and contents
        // together retain one 15 s budget, shorter than the 16 s stale-lock interval.
        const transactionDeadline = Math.min(liveDeadline, clock() + READ_TIMEOUT_MS);
        const read = async (path) => {
          const remaining = transactionDeadline - clock();
          if (!(remaining > 0)) throw new Error('owner read deadline');
          const response = await api(path, { timeoutMs: remaining, fresh: fresh === true });
          if (!(clock() < transactionDeadline)) throw new Error('owner read deadline');
          return response;
        };
        const base = `repos/${CONSTELLATION_REPOS.we.slug}`;
        const readAt = wallNow();
        const response = await read(`${base}/git/ref/heads/${OWNER_REF}`);
        if (response?.ok === false && response.status === 404) return { ref: { ok: false, status: 404 }, readAt };
        const ref = { object: { type: response?.body?.object?.type, sha: response?.body?.object?.sha } };
        if (response?.ok !== true || response.status !== 200 || !validOwnerRef(ref)) throw new Error('owner ref unreadable');
        const carried = contentsFor(ref.object.sha);
        let contents = carried;
        if (!carried) {
          const file = await read(`${base}/contents/${OWNER_FILE}?ref=${ref.object.sha}`);
          contents = { type: file?.body?.type, encoding: file?.body?.encoding, content: file?.body?.content };
          if (file?.ok !== true || file.status !== 200) throw new Error('owner contents unreadable');
        }
        if (!validOwnerContents(contents)) throw new Error('owner contents unreadable');
        return { ref, contents, readAt };
      };
      const evidence = cache ? await cache.read({ fresh: fresh === true, deadline: end, live, mode }) : { ...await live(end), readAgeMs: 0 };
      const metadata = cache || fresh !== undefined ? { readAgeMs: evidence.readAgeMs, evidenceAt: evidence.readAt } : {};
      if (evidence.ref?.ok === false && evidence.ref.status === 404) return { host: '', version: 'unset', ...metadata };
      if (!validOwnerRef(evidence.ref) || !validOwnerContents(evidence.contents)) throw new Error('owner evidence unreadable');
      const version = evidence.ref.object.sha;
      const file = { body: evidence.contents };
      const encoded = file.body.content.replace(/[\r\n]/g, '');
      if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) {
        throw new Error('invalid owner encoding');
      }
      const bytes = Buffer.from(encoded, 'base64');
      if (bytes.toString('base64') !== encoded) throw new Error('noncanonical owner encoding');
      const [host, bindings, ...extra] = lineValue(bytes.toString('utf8')).split(/\r?\n/);
      if (host !== '' && !validOwner(host)) throw new Error('invalid owner ID');
      if (extra.length || (bindings !== undefined && !validAlias(host))) throw new Error('invalid owner record');
      return bindings === undefined ? { host, version, ...metadata }
        : { host, version, legacyOwnerValues: parseLegacyOwnerValues(bindings), ...metadata };
    },
  };
}

/** Each invocation performs its own bounded read, including startup and retries. */
export async function resolveHostRole({ thisHost = getThisHost(), source = createGitHubOwnershipSource(),
  legacyHost, clock = () => performance.now(), fresh, mode = 'live',
  timeoutMs = mode === 'cache' ? RESOLVE_TIMEOUT_MS : LIVE_RESOLVE_MS } = {}) {
  let timer;
  try {
    if (!validId(thisHost) || !Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > FRESH_READ_MS) {
      return { ...standby('invalid-input'), source: 'remote-failed' };
    }
    const started = clock();
    const deadline = started + timeoutMs;
    const result = await Promise.race([
      Promise.resolve().then(() => source.readOwner({ deadline, clock, fresh, mode })),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('owner read timeout')), timeoutMs); }),
    ]);
    if (!result || Object.keys(result).some((key) => !['host', 'version', 'legacyOwnerValues', 'readAgeMs', 'evidenceAt'].includes(key))
      || (result.host !== '' && !validOwner(result.host))
      || typeof result.version !== 'string' || result.version.length < 1 || result.version.length > 128
      || /[^A-Za-z0-9._-]/.test(result.version)) {
      throw new Error('unexpected owner result');
    }
    const hasAge = Object.hasOwn(result, 'readAgeMs');
    if (Object.hasOwn(result, 'evidenceAt') !== hasAge) throw new Error('incomplete owner evidence metadata');
    const readAgeMs = hasAge ? result.readAgeMs : 0;
    if (!Number.isFinite(readAgeMs) || readAgeMs < 0 || readAgeMs > FRESH_READ_MS
      || (hasAge && (!Number.isSafeInteger(result.evidenceAt) || result.evidenceAt < 0))) throw new Error('owner evidence age');
    const legacyOwnerValues = result.legacyOwnerValues;
    let localAlias = '';
    if (legacyOwner(result.host, legacyOwnerValues)) {
      if (legacyHost !== undefined) localAlias = legacyHost;
      else {
        const remaining = Math.max(0, deadline - clock());
        localAlias = remaining > 0 ? getLegacyHost({ legacyOwnerValues, timeoutMs: remaining }) : null;
      }
      if (localAlias == null) return { ...standby('host-identity-unknown'), source: 'remote' };
    }
    const finished = clock();
    if (!Number.isFinite(started) || !Number.isFinite(finished) || finished < started
      || finished - started >= timeoutMs) throw new Error('owner read expired');
    const ownerReadAt = started - readAgeMs;
    return { ...decideHostRole({ thisHost, owner: result.host, ownerReadAt, now: finished,
      legacyHost: localAlias, ownerRecord: result }),
      source: 'remote', ...(hasAge ? { ownerReadAt, evidenceAt: result.evidenceAt } : {}) };
  } catch {
    return { ...standby('owner-unreadable'), source: 'remote-failed' };
  } finally { clearTimeout(timer); }
}
