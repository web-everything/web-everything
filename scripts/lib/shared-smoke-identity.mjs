/**
 * Closed-root smoke identity, smoke-shared-fs/1 (SMOKE-SHARED-PER-SHA.S1).
 * Binds observed bytes, permission modes and link texts in a job snapshot and
 * its deps root. Only the top-level snapshot marker (presence/shape) and deps
 * edge (bound by depsDigest) have special records. Every observation, including
 * store metadata, is rechecked after all reads. No git, subprocesses or writes.
 *
 * This is NOT an atomic snapshot: a file can change after its own final check.
 * No production consumer or reuse is enabled. Reuse requires the remaining
 * identity slices, immutable inputs, reader-semantics proof and S2 live proofs.
 * External host/world inputs and reads outside these roots are not covered.
 */
import * as nodeFs from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lockfileKey } from './daemon-job-snapshots.mjs';

// The JS realpath implementation decodes symlink text internally, even with
// encoding: 'buffer'. The native implementation preserves raw name/link bytes.
const DEFAULT_FS = Object.freeze({ ...nodeFs, realpathSync: nodeFs.realpathSync.native });

const MARKER = '.snapshot-complete';
const MARKER_BYTES = Buffer.from('snapshot-complete');
const EMPTY = Buffer.alloc(0);
const STAT_FIELDS = ['dev', 'ino', 'mode', 'nlink', 'size', 'mtimeNs', 'ctimeNs'];
const DEFAULT_CAPS = Object.freeze({ entries: 500_000, bytes: 8 * 1024 ** 3, ms: 120_000 });
const CHUNK = 64 * 1024;
const fileType = (s) => Number(s.mode & 0o170000n);
const special = (s) => (s.mode & 0o7000n) !== 0n;
const sameStat = (a, b) => STAT_FIELDS.every((key) => a[key] === b[key]);
const sameNames = (a, b) => a.length === b.length && a.every((name, i) => name.equals(b[i]));
const child = (parent, name) => Buffer.concat([parent, Buffer.from('/'), name]);
const inside = (root, path) => path.equals(root) || path.subarray(0, root.length + 1).equals(child(root, EMPTY));

function freezeRows(rows) { return Object.freeze(rows.map((row) => Object.freeze(row))); }

/** Frozen classification table; there are no filesystem exclusions. */
export const SHARED_SMOKE_FS_RULES = Object.freeze({
  rootChecks: freezeRows([
    { check: 'snapshot root', reason: 'root-shape' },
    { check: 'snapshot marker', reason: 'marker-missing', shape: 'marker-shape' },
    { check: 'lockfile', reason: 'lock-missing', shape: 'lock-utf8' },
    { check: 'edge', reason: 'edge-missing', shape: 'edge-target' },
    { check: 'store shape', reason: 'store-shape', marker: 'store-marker-shape', mismatch: 'store-lock-mismatch' },
    { check: 'ancestors', reason: 'ancestor-node-modules' },
  ]),
  entries: freezeRows([
    { accepts: (_root, _rel, s) => special(s), reason: 'special-bits' },
    { accepts: (_root, _rel, s) => fileType(s) === 0o100000 && s.nlink !== 1n, reason: 'hardlink' },
    { accepts: (root, rel) => root === 'snapshot' && rel.equals(Buffer.from(MARKER)), type: 'M' },
    { accepts: (root, rel) => root === 'snapshot' && rel.equals(Buffer.from('node_modules')), type: 'E' },
    { accepts: (_root, _rel, s) => fileType(s) === 0o100000, type: 'F' },
    { accepts: (_root, _rel, s) => fileType(s) === 0o040000, type: 'D' },
    { accepts: (root, _rel, s) => root === 'snapshot' && fileType(s) === 0o120000, type: 'L' },
    { accepts: (root, rel, s) => root === 'deps' && fileType(s) === 0o120000
      && rel.includes(47)
      && rel.subarray(0, rel.lastIndexOf(47)).subarray(rel.subarray(0, rel.lastIndexOf(47)).lastIndexOf(47) + 1).equals(Buffer.from('.bin')), type: 'L' },
    { accepts: (_root, _rel, s) => fileType(s) === 0o120000, reason: 'link-place' },
    { accepts: () => true, reason: 'entry-type' },
  ]),
});

/** Pure classification; link destinations and descriptor reads are validated by the walker. */
export function classifyEntry(rootKind, relBytes, lstat) {
  if (!['snapshot', 'deps'].includes(rootKind) || !Buffer.isBuffer(relBytes)) return { reason: 'entry-type' };
  const row = SHARED_SMOKE_FS_RULES.entries.find((rule) => rule.accepts(rootKind, relBytes, lstat));
  return row.reason ? { reason: row.reason } : { type: row.type };
}

export const SHARED_SMOKE_MARKER_READERS = Object.freeze({
  consumers: freezeRows([
    { relPath: 'scripts/lib/daemon-job-snapshots.mjs', oid: 'd76d13de90035010ffe59924799cf6c07987371d' },
    { relPath: 'scripts/lib/daemon-rebuild/deps-job.mjs', oid: '14e4eca0f3f6cd3248046924d1d0d378eaba14f7' },
    { relPath: 'scripts/operations/needs-you-feed.mjs', oid: '1e8857a5539ee873f98904e7c6f985c86278ced2' },
  ]),
  mentionOnly: Object.freeze([
    'scripts/conveyor/__tests__/health-watch-jobs.test.mjs',
    'scripts/lib/__tests__/daemon-deps-job.test.mjs',
    'scripts/operations/__tests__/needs-you-feed.test.mjs',
    'scripts/lib/shared-smoke-identity.mjs',
    'scripts/lib/__tests__/shared-smoke-identity.test.mjs',
  ]),
});

class Refusal extends Error {
  constructor(reason, rel) {
    super(reason);
    this.reason = reason;
    this.rel = rel;
  }
}
function fail(reason, rel) { throw new Refusal(reason, rel); }
function errorReason(error, phase, missing) {
  if (phase === 'C') return 'changed-during-walk';
  if (phase === 'D') return 'root-moved';
  if (typeof error?.code !== 'string') return 'internal';
  return ['ENOENT', 'ENOTDIR'].includes(error.code) ? missing : 'unreadable';
}
function statFields(stat) {
  if (!STAT_FIELDS.every((key) => typeof stat[key] === 'bigint') || stat.size < 0n) fail('internal');
  return Object.fromEntries(STAT_FIELDS.map((key) => [key, stat[key]]));
}
const u32 = (value) => { const out = Buffer.alloc(4); out.writeUInt32BE(value); return out; };
const frame = (bytes) => Buffer.concat([u32(bytes.length), bytes]);
const hash = (bytes) => createHash('sha256').update(bytes).digest();
function record(rootKind, rel, type, mode, payload = EMPTY) {
  return frame(Buffer.concat([Buffer.from(rootKind), rel, Buffer.from(type), u32(mode), payload].map(frame)));
}
function rootDigest(kind, records) {
  return hash(Buffer.concat([Buffer.from(`smoke-shared-fs/1 ${kind}\0`), u32(records.length), ...records.sort(Buffer.compare)]));
}
function lexicalTarget(path, text) {
  const parts = [];
  const raw = child(path.subarray(0, path.lastIndexOf(47)), text);
  let start = 0;
  for (let i = 0; i <= raw.length; i++) {
    if (i !== raw.length && raw[i] !== 47) continue;
    const part = raw.subarray(start, i);
    start = i + 1;
    if (!part.length || part.equals(Buffer.from('.'))) continue;
    if (part.equals(Buffer.from('..'))) parts.pop(); else parts.push(part);
  }
  return Buffer.concat(parts.flatMap((part) => [Buffer.from('/'), part]));
}

/**
 * Read-only, synchronous identity through an injectable node:fs-shaped port.
 * Caps may narrow the default budget, never widen it. A refusal requires a fresh
 * complete walk (or operator investigation); it must never become a reuse key.
 */
export function sharedSmokeFsIdentity(options = {}) {
  try {
    const { snapshotDir, fs = DEFAULT_FS, now = () => performance.now(), caps = {} } = options;
    const limits = { ...DEFAULT_CAPS, ...caps };
    if (Object.keys(limits).some((key) => !Object.hasOwn(DEFAULT_CAPS, key)
      || !Number.isSafeInteger(limits[key]) || limits[key] < 0 || limits[key] > DEFAULT_CAPS[key])) fail('internal');
    const started = now();
    let lastTime = started;
    if (!Number.isFinite(started)) fail('internal');
    const checkTime = () => {
      const time = now();
      if (!Number.isFinite(time) || time < lastTime) fail('internal');
      lastTime = time;
      if (time - started > limits.ms) fail('cap-time');
    };
    const call = (phase, missing, rel, op, ...args) => {
      checkTime();
      try { const result = fs[op](...args); checkTime(); return result; }
      catch (error) {
        if (error instanceof Refusal) throw error;
        fail(errorReason(error, phase, missing), rel);
      }
    };
    const observations = new Map();
    let budgetBytes = 0;
    let bytes = 0;
    let entries = 0;
    const observe = (path, rel, phase = 'A', missing = 'root-shape') => {
      const key = path.toString('hex');
      if (observations.has(key)) return observations.get(key);
      const stat = statFields(call(phase, missing, rel, 'lstatSync', path, { bigint: true }));
      const obs = { path, rel, stat };
      observations.set(key, obs);
      return obs;
    };
    const names = (obs, phase) => {
      const list = call(phase, phase === 'A' ? 'store-shape' : 'vanished', obs.rel, 'readdirSync', obs.path, { encoding: 'buffer' });
      if (!Array.isArray(list) || list.some((name) => !Buffer.isBuffer(name) || !name.length || name.includes(0) || name.includes(47)
        || name.equals(Buffer.from('.')) || name.equals(Buffer.from('..')))) fail('internal', obs.rel);
      const sorted = list.slice().sort(Buffer.compare);
      if (sorted.some((name, i) => i > 0 && name.equals(sorted[i - 1]))) fail('internal', obs.rel);
      return sorted;
    };
    const readLink = (obs, phase, missing) => call(phase, missing, obs.rel, 'readlinkSync', obs.path, { encoding: 'buffer' });
    const read = (obs, collect = false, phase = 'A', missing = 'lock-missing') => {
      if (obs.content) return obs.content;
      budgetBytes += Number(obs.stat.size);
      if (!Number.isSafeInteger(budgetBytes) || budgetBytes > limits.bytes) fail('cap-bytes', obs.rel);
      const flags = nodeFs.constants.O_RDONLY | nodeFs.constants.O_NOFOLLOW | nodeFs.constants.O_NONBLOCK;
      const fd = call(phase, missing, obs.rel, 'openSync', obs.path, flags);
      let failure;
      let content;
      try {
        const bound = () => {
          const actual = statFields(call(phase, missing, obs.rel, 'fstatSync', fd, { bigint: true }));
          if (!sameStat(obs.stat, actual)) fail('changed-during-walk', obs.rel);
        };
        bound();
        const sha256 = createHash('sha256');
        const oid = createHash('sha1').update(`blob ${obs.stat.size}\0`);
        const chunks = [];
        let total = 0;
        let carry = EMPTY;
        let marker = false;
        const buffer = Buffer.alloc(Math.min(CHUNK, Number(obs.stat.size) + 1));
        while (total <= Number(obs.stat.size)) {
          const length = Math.min(buffer.length, Number(obs.stat.size) + 1 - total);
          const n = call(phase, missing, obs.rel, 'readSync', fd, buffer, 0, length, total);
          if (!Number.isInteger(n) || n < 0 || n > length) fail('internal', obs.rel);
          if (n === 0) break;
          total += n;
          if (total > Number(obs.stat.size)) fail('changed-during-walk', obs.rel);
          const chunk = buffer.subarray(0, n);
          sha256.update(chunk);
          oid.update(chunk);
          const scan = Buffer.concat([carry, chunk]);
          marker ||= scan.includes(MARKER_BYTES);
          carry = Buffer.from(scan.subarray(-16));
          if (collect) chunks.push(Buffer.from(chunk));
        }
        if (total !== Number(obs.stat.size)) fail('changed-during-walk', obs.rel);
        bound();
        content = { digest: sha256.digest(), oid: oid.digest('hex'), marker, data: collect ? Buffer.concat(chunks) : undefined };
      } catch (error) { failure = error; }
      // Always close even after a cap/refusal. Keep the first failure if close
      // also fails, while a standalone close failure refuses the identity.
      try { fs.closeSync(fd); } catch (error) { failure ??= new Refusal(errorReason(error, phase, missing), obs.rel); }
      if (failure) throw failure;
      obs.content = content;
      return content;
    };
    const markerCheck = (path, missing, shape) => {
      const obs = observe(path, MARKER, 'A', missing);
      if (fileType(obs.stat) !== 0o100000 || obs.stat.nlink !== 1n || special(obs.stat) || obs.stat.size > 25n) fail(shape, MARKER);
      const data = read(obs, true, 'A', missing).data;
      if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z\n$/.test(data.toString('ascii')) || data.some((b) => b > 127)) fail(shape, MARKER);
      return obs;
    };
    const jsonCheck = (root, filename, missing, store = false) => {
      const obs = observe(child(root, Buffer.from(filename)), filename, 'A', missing);
      if (fileType(obs.stat) !== 0o100000) fail(missing, filename);
      if (special(obs.stat)) fail('special-bits', filename);
      if (obs.stat.nlink !== 1n) fail(store ? 'store-shape' : 'hardlink', filename);
      return read(obs, true, 'A', missing).data;
    };
    const rootCheck = (path, missing, rel) => {
      const obs = observe(path, rel, 'A', missing);
      if (fileType(obs.stat) !== 0o040000) fail(missing, rel);
      const real = call('A', missing, rel, 'realpathSync', path, { encoding: 'buffer' });
      if (!path.equals(real)) fail(missing, rel);
      return obs;
    };

    // Phase A, exactly the root-table order. Required metadata reads retain the
    // same observations/descriptors/caps used later by the two walks.
    const checks = SHARED_SMOKE_FS_RULES.rootChecks;
    if (typeof snapshotDir !== 'string' || !isAbsolute(snapshotDir)
      || !/\/\.snapshots\/code\/[a-fA-F0-9]{40}$/.test(snapshotDir)) fail(checks[0].reason);
    const snapshot = Buffer.from(snapshotDir);
    const snapshotRoot = rootCheck(snapshot, checks[0].reason);
    markerCheck(child(snapshot, Buffer.from(MARKER)), checks[1].reason, checks[1].shape);
    const lock = jsonCheck(snapshot, 'package-lock.json', checks[2].reason);
    const pkg = jsonCheck(snapshot, 'package.json', checks[2].reason);
    let lockText;
    try { lockText = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(lock); }
    catch { fail(checks[2].shape, 'package-lock.json'); }
    const jobDir = dirname(dirname(dirname(snapshotDir)));
    const storePath = join(jobDir, '.snapshots/node-modules', lockfileKey(lockText));
    const deps = Buffer.from(join(storePath, 'node_modules'));
    const edge = observe(child(snapshot, Buffer.from('node_modules')), 'node_modules', 'A', checks[3].reason);
    if (fileType(edge.stat) !== 0o120000) fail(checks[3].shape, edge.rel);
    if (special(edge.stat)) fail('special-bits', edge.rel);
    edge.link = readLink(edge, 'A', checks[3].reason);
    const actualDeps = call('A', checks[3].shape, edge.rel, 'realpathSync', edge.path, { encoding: 'buffer' });
    if (!deps.equals(actualDeps)) fail(checks[3].shape, edge.rel);
    const depsRoot = observe(deps, undefined, 'A', checks[3].shape);
    if (fileType(depsRoot.stat) !== 0o040000) fail(checks[3].shape, edge.rel);
    const storeRoot = rootCheck(Buffer.from(storePath), checks[4].reason);
    if (special(storeRoot.stat)) fail('special-bits');
    storeRoot.names = names(storeRoot, 'A');
    const expectedStore = [MARKER, 'node_modules', 'package.json', 'package-lock.json'].map((n) => Buffer.from(n)).sort(Buffer.compare);
    if (!sameNames(storeRoot.names, expectedStore)) fail(checks[4].reason);
    markerCheck(child(storeRoot.path, Buffer.from(MARKER)), checks[4].reason, checks[4].marker);
    const storeLock = jsonCheck(storeRoot.path, 'package-lock.json', checks[4].reason, true);
    const storePkg = jsonCheck(storeRoot.path, 'package.json', checks[4].reason, true);
    if (!storeLock.equals(lock) || !storePkg.equals(pkg)) fail(checks[4].mismatch);
    for (const root of [snapshotDir, storePath]) {
      let ancestor = dirname(root);
      for (;;) {
        const path = join(ancestor, 'node_modules');
        // The store's own node_modules is not an ancestor probe; it is depsRoot.
        checkTime();
        let absent = false;
        try { fs.lstatSync(path, { bigint: true }); }
        catch (error) {
          if (error?.code === 'ENOENT') absent = true;
          else fail(errorReason(error, 'A', checks[5].reason));
        }
        if (!absent) fail(checks[5].reason);
        if (ancestor === dirname(ancestor)) break;
        ancestor = dirname(ancestor);
      }
    }

    const validateLink = (obs, rootKind, root) => {
      const text = readLink(obs, 'B', 'vanished');
      if (!Buffer.isBuffer(text)) fail('internal', obs.rel);
      obs.link = text;
      if (text[0] === 47) fail('link-absolute', obs.rel);
      const target = lexicalTarget(obs.path, text);
      if (!inside(root, target)) fail('link-escape', obs.rel);
      if (rootKind === 'snapshot' && (target.equals(child(root, Buffer.from(MARKER)))
        || inside(child(root, Buffer.from('node_modules')), target))) fail('link-special-target', obs.rel);
      const rawTarget = child(obs.path.subarray(0, obs.path.lastIndexOf(47)), text);
      const real = call('B', 'link-dangling', obs.rel, 'realpathSync', rawTarget, { encoding: 'buffer' });
      if (!real.equals(target)) fail('link-hop', obs.rel);
      const stat = statFields(call('B', 'link-dangling', obs.rel, 'lstatSync', target, { bigint: true }));
      if (rootKind === 'deps' && fileType(stat) !== 0o100000) fail('bin-target-type', obs.rel);
      return text;
    };
    const walk = (rootKind, root) => {
      const records = [];
      const stack = [{ path: root, rel: EMPTY }];
      while (stack.length) {
        checkTime();
        const { path, rel } = stack.pop();
        const diagnostic = rel.toString('utf8');
        const obs = observe(path, diagnostic, 'B', 'vanished');
        const classification = classifyEntry(rootKind, rel, obs.stat);
        entries++;
        if (entries > limits.entries) fail('cap-entries', diagnostic);
        if (classification.reason) fail(classification.reason, diagnostic);
        const { type } = classification;
        const consumer = rootKind === 'snapshot' && SHARED_SMOKE_MARKER_READERS.consumers.find((r) => rel.equals(Buffer.from(r.relPath)));
        if (consumer && type !== 'F') fail('marker-consumer-drift', diagnostic);
        let payload = EMPTY;
        if (type === 'D') {
          obs.names ??= names(obs, 'B');
          for (let i = obs.names.length - 1; i >= 0; i--) {
            const name = obs.names[i];
            stack.push({ path: child(path, name), rel: rel.length ? child(rel, name) : name });
          }
        } else if (type === 'L') payload = validateLink(obs, rootKind, root);
        else if (type === 'F') {
          const content = read(obs, false, 'B', 'vanished');
          bytes += Number(obs.stat.size);
          if (consumer && content.oid !== consumer.oid) fail('marker-consumer-drift', diagnostic);
          const mention = rootKind === 'snapshot' && SHARED_SMOKE_MARKER_READERS.mentionOnly.some((r) => rel.equals(Buffer.from(r)));
          if (content.marker && !consumer && !mention) fail('marker-reader-unlisted', diagnostic);
          payload = content.digest;
        }
        records.push(record(rootKind, rel, type, type === 'D' || type === 'F' ? Number(obs.stat.mode & 0o777n) : 0, payload));
      }
      return records;
    };
    // Phase B: deterministic depth-first snapshot, then deps.
    const codeRecords = walk('snapshot', snapshot);
    const depsRecords = walk('deps', deps);
    // Phase C: insertion order is root-table order followed by both walks.
    for (const obs of observations.values()) {
      const stat = statFields(call('C', 'changed-during-walk', obs.rel, 'lstatSync', obs.path, { bigint: true }));
      if (!sameStat(obs.stat, stat)) fail('changed-during-walk', obs.rel);
      if (obs.link && !obs.link.equals(readLink(obs, 'C', 'changed-during-walk'))) fail('changed-during-walk', obs.rel);
      if (obs.names && !sameNames(obs.names, names(obs, 'C'))) fail('changed-during-walk', obs.rel);
    }
    // Phase D: check the three root identities and canonical paths again.
    for (const obs of [snapshotRoot, storeRoot, depsRoot]) {
      const real = call('D', 'root-moved', obs.rel, 'realpathSync', obs.path, { encoding: 'buffer' });
      const stat = statFields(call('D', 'root-moved', obs.rel, 'lstatSync', obs.path, { bigint: true }));
      if (!real.equals(obs.path) || stat.dev !== obs.stat.dev || stat.ino !== obs.stat.ino) fail('root-moved', obs.rel);
    }
    const codeDigest = rootDigest('code', codeRecords);
    const depsDigest = rootDigest('deps', depsRecords);
    const digest = hash(Buffer.concat([Buffer.from('smoke-shared-fs/1\0'), codeDigest, depsDigest]));
    checkTime();
    return { ok: true, digest: digest.toString('hex'), codeDigest: codeDigest.toString('hex'), depsDigest: depsDigest.toString('hex'), entries, bytes };
  } catch (error) {
    return { ok: false, digest: null, reason: error instanceof Refusal ? error.reason : 'internal',
      ...(error instanceof Refusal && error.rel !== undefined ? { rel: error.rel } : {}) };
  }
}

/** CLI port returns the process exit status, allowing hermetic argv/output tests. */
export function sharedSmokeIdentityCli(argv, { fs = DEFAULT_FS, now = () => performance.now(), stdout = (line) => process.stdout.write(line) } = {}) {
  const start = now();
  const valid = argv.length === 2 && argv[0] === '--snapshot' && typeof argv[1] === 'string' && argv[1].length > 0;
  const result = valid ? sharedSmokeFsIdentity({ snapshotDir: argv[1], fs, now }) : { ok: false, digest: null, reason: 'arguments' };
  stdout(`${JSON.stringify({ ...result, ms: now() - start })}\n`);
  return valid ? result.ok ? 0 : 3 : 2;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = sharedSmokeIdentityCli(process.argv.slice(2));
}
