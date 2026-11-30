/** Closed-root smoke identity. Intentionally unwired: sharing remains disabled.
 * This is a point-in-time observation, not a lease against subsequent writers.
 */
import * as disk from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SHARED_SMOKE_MARKER_READERS = Object.freeze({
  consumers: Object.freeze({
    'scripts/lib/daemon-job-snapshots.mjs': 'd76d13de90035010ffe59924799cf6c07987371d',
    'scripts/lib/daemon-rebuild/deps-job.mjs': '14e4eca0f3f6cd3248046924d1d0d378eaba14f7',
    'scripts/operations/needs-you-feed.mjs': '1e8857a5539ee873f98904e7c6f985c86278ced2',
  }),
  mentionOnly: Object.freeze([
    'scripts/conveyor/__tests__/health-watch-jobs.test.mjs',
    'scripts/lib/__tests__/daemon-deps-job.test.mjs',
    'scripts/lib/__tests__/store-no-vite.test.mjs',
    'scripts/operations/__tests__/needs-you-feed.test.mjs',
    'scripts/lib/shared-smoke-identity.mjs',
    'scripts/lib/__tests__/shared-smoke-identity.test.mjs',
  ]),
});
export const SHARED_SMOKE_FS_RULES = Object.freeze({
  version: 'smoke-shared-fs/1',
  caps: Object.freeze({ entries: 500000, bytes: 8 * 1024 ** 3, ms: 120000 }),
  fallback: 'run-unshared-smoke',
});
const MARKER = '.snapshot-complete';
const TOKEN = Buffer.from('snapshot-complete');
const sha256 = (bytes) => createHash('sha256').update(bytes).digest();
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
const frame = (b) => Buffer.concat([u32(b.length), b]);
const child = (parent, name) => Buffer.concat([Buffer.from(parent), Buffer.from('/'), Buffer.from(name)]);
const same = (a, b) => ['dev', 'ino', 'mode', 'nlink', 'size', 'mtimeNs', 'ctimeNs'].every((k) => a[k] === b[k]);
const type = (s) => Number(s.mode & 0o170000n);

export function sharedSmokeFsIdentity({ snapshotDir, fs = disk, now = Date.now, caps = {} } = {}) {
  const limits = { ...SHARED_SMOKE_FS_RULES.caps, ...caps };
  const started = now();
  let entries = 0, bytes = 0, readBytes = 0, phase = 'initial', currentRel;
  const observed = new Map(), contents = new Map();
  const refuse = (reason, rel = currentRel) => { throw Object.assign(new Error(reason), { refusal: reason, rel }); };
  const tick = () => { const time = now(); if (time - started > limits.ms) refuse('cap-time'); return time; };
  function stat(path, missingReason = 'vanished', rel = currentRel) {
    currentRel = rel;
    tick();
    try { return fs.lstatSync(path, { bigint: true }); }
    catch (e) { if (e.code === 'ENOENT') refuse(missingReason, rel); throw e; }
  }
  function remember(path, s) { observed.set(Buffer.from(path).toString('hex'), { path, s, rel: currentRel }); }
  function directory(path, reason) {
    const s = stat(path, reason);
    if (type(s) !== 0o040000) refuse(reason);
    if (s.mode & 0o7000n) refuse('special-bits');
    remember(path, s);
    return s;
  }
  function read(path, s, collect = false) {
    const key = Buffer.from(path).toString('hex');
    if (contents.has(key)) return contents.get(key);
    if (s.size > BigInt(limits.bytes - readBytes)) refuse('cap-bytes');
    const h = createHash('sha256'), blob = createHash('sha1').update(`blob ${s.size}\0`);
    const parts = [], buf = Buffer.alloc(65536);
    let tail = Buffer.alloc(0), mentions = false, position = 0;
    const fd = fs.openSync(path, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    try {
      if (!same(s, fs.fstatSync(fd, { bigint: true }))) refuse('changed-during-walk');
      while (position < Number(s.size)) {
        tick();
        const n = fs.readSync(fd, buf, 0, Math.min(buf.length, Number(s.size) - position), position);
        if (!n) refuse('changed-during-walk');
        const chunk = buf.subarray(0, n);
        h.update(chunk); blob.update(chunk);
        const scan = Buffer.concat([tail, chunk]);
        mentions ||= scan.includes(TOKEN);
        tail = Buffer.from(scan.subarray(-TOKEN.length + 1));
        if (collect) parts.push(Buffer.from(chunk));
        position += n; readBytes += n;
      }
      if (fs.readSync(fd, buf, 0, 1, position) !== 0 || !same(s, fs.fstatSync(fd, { bigint: true }))) refuse('changed-during-walk');
    } finally { fs.closeSync(fd); }
    const result = { hash: h.digest(), oid: blob.digest('hex'), mentions, data: collect ? Buffer.concat(parts) : undefined };
    contents.set(key, result);
    return result;
  }
  function metadata(path, reason, marker = false, missingReason = reason) {
    const s = stat(path, missingReason);
    if (type(s) !== 0o100000 || s.nlink !== 1n || (s.mode & 0o7000n) || (marker && s.size !== 25n)) refuse(reason);
    remember(path, s);
    const result = read(path, s, true);
    if (marker) {
      const text = result.data.toString('utf8');
      if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z\n$/.test(text)
        || !Number.isFinite(Date.parse(text.trim())) || new Date(text.trim()).toISOString() + '\n' !== text) refuse(reason);
    }
    return result.data;
  }
  function ancestors(roots) {
    for (const root of roots) {
      for (let p = dirname(root); ; p = dirname(p)) {
        tick();
        try { fs.lstatSync(join(p, 'node_modules'), { bigint: true }); refuse('ancestor-node-modules'); }
        catch (e) { if (e.code !== 'ENOENT') throw e; }
        if (dirname(p) === p) break;
      }
    }
  }
  function walk(root, kind) {
    const rows = [], inventory = new Map(), links = [];
    function visit(path, rel) {
      currentRel = rel.toString(); tick();
      if (++entries > limits.entries) refuse('cap-entries');
      const key = Buffer.from(path).toString('hex'), prior = observed.get(key);
      const s = prior?.s ?? stat(path);
      if (!prior) remember(path, s);
      const relText = rel.toString(), t = type(s);
      const consumer = kind === 'snapshot' && Object.hasOwn(SHARED_SMOKE_MARKER_READERS.consumers, relText);
      if (consumer && t !== 0o100000) refuse('marker-consumer-drift');
      if (s.mode & 0o7000n) refuse('special-bits');
      let tag, mode = 0, payload = Buffer.alloc(0);
      if (kind === 'snapshot' && relText === MARKER) tag = 'M';
      else if (kind === 'snapshot' && relText === 'node_modules') tag = 'E';
      else if (t === 0o040000) {
        tag = 'D'; mode = Number(s.mode & 0o777n);
      } else if (t === 0o100000) {
        if (s.nlink !== 1n) refuse('hardlink');
        tag = 'F'; mode = Number(s.mode & 0o777n);
        const result = read(path, s);
        if (consumer && result.oid !== SHARED_SMOKE_MARKER_READERS.consumers[relText]) refuse('marker-consumer-drift');
        if (result.mentions && !consumer && !(kind === 'snapshot' && SHARED_SMOKE_MARKER_READERS.mentionOnly.includes(relText))) refuse('marker-reader-unlisted');
        payload = result.hash; bytes += Number(s.size);
      } else if (t === 0o120000) {
        tag = 'L'; payload = fs.readlinkSync(path, { encoding: 'buffer' });
        links.push({ rel, target: payload });
      } else refuse('entry-type');
      inventory.set(rel.toString('hex'), tag);
      rows.push(frame(Buffer.concat([Buffer.from(kind), rel, Buffer.from(tag), u32(mode), payload].map(frame))));
      if (tag === 'D') {
        const names = fs.readdirSync(path, { encoding: 'buffer' }).map((n) => Buffer.from(n)).sort(Buffer.compare);
        for (const name of names) visit(child(path, name), rel.length ? child(rel, name) : name);
      }
    }
    visit(root, Buffer.alloc(0));
    for (const { rel, target } of links) {
      currentRel = rel.toString(); tick();
      if (target[0] === 47) refuse('link-absolute');
      const split = (b) => {
        const out = []; let start = 0;
        for (let i = 0; i <= b.length; i++) if (i === b.length || b[i] === 47) { out.push(b.subarray(start, i)); start = i + 1; }
        return out;
      };
      const location = split(rel); location.pop();
      if (kind === 'deps' && location.at(-1)?.toString() !== '.bin') refuse('link-place');
      // Check every traversed component, including those subsequently followed by '..'.
      const components = [...location];
      const targetParts = split(target);
      for (const [index, part] of targetParts.entries()) {
        const text = part.toString();
        if (!part.length || text === '.') continue;
        if (text === '..') { if (!components.length) refuse('link-escape'); components.pop(); }
        else components.push(part);
        const relative = Buffer.concat(components.flatMap((p, i) => i ? [Buffer.from('/'), p] : [p]));
        const first = components[0]?.toString();
        if (kind === 'snapshot' && (first === MARKER || first === 'node_modules')) refuse('link-special-target');
        const tag = inventory.get(relative.toString('hex'));
        if (tag === 'L') refuse('link-hop');
        if (!tag) refuse('link-dangling');
        if (index < targetParts.length - 1 && tag !== 'D') refuse('link-dangling');
      }
      const resolved = Buffer.concat(components.flatMap((p, i) => i ? [Buffer.from('/'), p] : [p]));
      const tag = inventory.get(resolved.toString('hex'));
      if (!tag) refuse('link-dangling');
      if (kind === 'deps' && tag !== 'F') refuse('bin-target-type');
    }
    rows.sort(Buffer.compare);
    // R3/R4 bind marker presence only: each copy has its own build timestamp.
    // Computed/encoded marker readers remain the accepted R10 residual risk.
    return sha256(Buffer.concat([Buffer.from(`${SHARED_SMOKE_FS_RULES.version} ${kind === 'snapshot' ? 'code' : 'deps'}\0`), u32(rows.length), ...rows]));
  }
  try {
    if (Object.keys(caps).some((key) => !Object.hasOwn(SHARED_SMOKE_FS_RULES.caps, key))
      || Object.values(limits).some((n) => !Number.isSafeInteger(n) || n < 0)) refuse('arguments');
    if (typeof snapshotDir !== 'string' || !isAbsolute(snapshotDir)
      || !/\/\.snapshots\/code\/[a-f0-9]{40}$/.test(snapshotDir)) refuse('root-shape');
    if (!Buffer.from(fs.realpathSync(snapshotDir, { encoding: 'buffer' })).equals(Buffer.from(snapshotDir))) refuse('root-shape');
    directory(snapshotDir, 'root-shape');
    metadata(join(snapshotDir, MARKER), 'marker-shape', true, 'marker-missing');
    const lock = metadata(join(snapshotDir, 'package-lock.json'), 'lock-missing');
    const pkg = metadata(join(snapshotDir, 'package.json'), 'package-missing');
    try { new TextDecoder('utf-8', { fatal: true }).decode(lock); } catch { refuse('lock-utf8'); }
    const store = join(dirname(dirname(snapshotDir)), 'node-modules', sha256(lock).toString('hex').slice(0, 16));
    const deps = join(store, 'node_modules'), edge = join(snapshotDir, 'node_modules');
    const edgeStat = stat(edge, 'edge-missing');
    if (type(edgeStat) !== 0o120000 || !fs.readlinkSync(edge, { encoding: 'buffer' }).equals(Buffer.from(deps))) refuse('edge-target');
    remember(edge, edgeStat);
    directory(store, 'store-shape');
    if (!Buffer.from(fs.realpathSync(store, { encoding: 'buffer' })).equals(Buffer.from(store))) refuse('store-shape');
    const storeNames = fs.readdirSync(store, { encoding: 'buffer' }).map((n) => Buffer.from(n).toString()).sort();
    if (JSON.stringify(storeNames) !== JSON.stringify([MARKER, 'node_modules', 'package-lock.json', 'package.json'])) refuse('store-shape');
    metadata(join(store, MARKER), 'store-marker-shape', true);
    if (!metadata(join(store, 'package-lock.json'), 'store-lock-mismatch').equals(lock)) refuse('store-lock-mismatch');
    if (!metadata(join(store, 'package.json'), 'store-shape').equals(pkg)) refuse('store-package-mismatch');
    directory(deps, 'store-shape');
    ancestors([snapshotDir, store]);
    phase = 'walk';
    const codeDigest = walk(snapshotDir, 'snapshot'), depsDigest = walk(deps, 'deps');
    phase = 'recheck';
    for (const { path, s, rel } of observed.values()) {
      if (!same(s, stat(path, 'changed-during-walk', rel))) refuse('changed-during-walk');
    }
    for (const root of [snapshotDir, store, deps]) {
      if (!Buffer.from(fs.realpathSync(root, { encoding: 'buffer' })).equals(Buffer.from(root))) refuse('root-moved');
    }
    ancestors([snapshotDir, store]);
    const ended = tick();
    return { ok: true, digest: sha256(Buffer.concat([Buffer.from(`${SHARED_SMOKE_FS_RULES.version}\0`), codeDigest, depsDigest])).toString('hex'),
      codeDigest: codeDigest.toString('hex'), depsDigest: depsDigest.toString('hex'), entries, bytes, ms: ended - started };
  } catch (error) {
    const reason = error.refusal ?? (['EACCES', 'EPERM'].includes(error.code) ? 'unreadable'
      : ['ENOENT', 'ELOOP', 'ENOTDIR'].includes(error.code) ? (phase === 'initial' ? 'root-shape' : 'changed-during-walk') : 'internal');
    return { ok: false, digest: null, reason, ...(error.rel !== undefined ? { rel: error.rel } : {}), fallback: SHARED_SMOKE_FS_RULES.fallback };
  }
}

export function sharedSmokeIdentityCli(args, { stdout = (line) => process.stdout.write(line), ...ports } = {}) {
  if (args.length !== 2 || args[0] !== '--snapshot' || !args[1]) {
    stdout(JSON.stringify({ ok: false, digest: null, reason: 'arguments', fallback: SHARED_SMOKE_FS_RULES.fallback }) + '\n');
    return 2;
  }
  const result = sharedSmokeFsIdentity({ ...ports, snapshotDir: args[1] });
  stdout(JSON.stringify(result) + '\n');
  return result.ok ? 0 : 3;
}
function isMainModule() {
  if (!process.argv[1]) return false;
  try {
    return disk.realpathSync(process.argv[1]) === disk.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}
if (isMainModule()) process.exitCode = sharedSmokeIdentityCli(process.argv.slice(2));
