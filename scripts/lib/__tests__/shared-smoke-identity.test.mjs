// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { sharedSmokeFsIdentity, SHARED_SMOKE_FS_RULES, SHARED_SMOKE_MARKER_READERS, sharedSmokeIdentityCli } from '../shared-smoke-identity.mjs';

let base;
beforeEach(() => { base = fs.mkdtempSync(join(fs.realpathSync(tmpdir()), 'closed-root-')); });
afterEach(() => { fs.rmSync(base, { recursive: true, force: true }); });
const missing = () => Object.assign(new Error('fixture absent'), { code: 'ENOENT' });
const put = (path, bytes, mode = 0o644) => {
  fs.mkdirSync(Buffer.isBuffer(path) ? path.subarray(0, path.lastIndexOf(47)) : dirname(path), { recursive: true, mode: 0o755 });
  fs.writeFileSync(path, bytes);
  fs.chmodSync(path, mode);
};
function fixture(name = 'job', marker = '2026-11-30T00:00:00.000Z\n') {
  const job = join(base, name);
  const snapshot = join(job, '.snapshots/code', 'a'.repeat(40));
  const lock = '{}\n';
  const key = createHash('sha256').update(lock).digest('hex').slice(0, 16);
  const store = join(job, '.snapshots/node-modules', key);
  const deps = join(store, 'node_modules');
  for (const dir of [snapshot, store]) {
    put(join(dir, '.snapshot-complete'), marker);
    put(join(dir, 'package-lock.json'), lock);
    put(join(dir, 'package.json'), '{}\n');
  }
  put(join(snapshot, 'x'), 'a\n');
  put(join(snapshot, 'skills-src/a'), 'skill\n');
  put(join(snapshot, 'agent-memory-src/a'), 'memory\n');
  fs.mkdirSync(join(snapshot, '.claude'));
  fs.symlinkSync('../skills-src', join(snapshot, '.claude/skills'));
  fs.symlinkSync('../agent-memory-src', join(snapshot, '.claude/agent-memory'));
  put(join(deps, 'pkg/bin.js'), 'bin\n');
  fs.mkdirSync(join(deps, '.bin'));
  fs.symlinkSync('../pkg/bin.js', join(deps, '.bin/tool'));
  fs.symlinkSync(deps, join(snapshot, 'node_modules'));
  return { job, snapshot, store, deps };
}

// Every filesystem call is confined to this test's temp tree. Ancestor absence is
// injected, so a real host node_modules (or permission) cannot influence a test.
function port(overrides = {}) {
  const api = { constants: fs.constants };
  for (const op of ['lstatSync', 'realpathSync', 'readdirSync', 'readlinkSync', 'openSync']) {
    api[op] = (path, ...args) => {
      const p = Buffer.isBuffer(path) ? path : Buffer.from(path);
      const inside = p.equals(Buffer.from(base)) || p.subarray(0, Buffer.byteLength(base) + 1).equals(Buffer.from(`${base}/`));
      if (!inside) {
        if (op === 'lstatSync' && p.subarray(-13).equals(Buffer.from('/node_modules'))) throw missing();
        throw new Error(`fixture escaped at ${op}`);
      }
      return (op === 'realpathSync' ? fs.realpathSync.native : fs[op])(path, ...args);
    };
  }
  for (const op of ['fstatSync', 'readSync', 'closeSync']) api[op] = (...args) => fs[op](...args);
  return { ...api, ...overrides };
}
const identity = (f, options = {}) => sharedSmokeFsIdentity({ snapshotDir: f.snapshot, fs: port(), now: () => 0, ...options });
const refused = (r, reason, rel) => {
  expect(r).toMatchObject({ ok: false, digest: null, reason });
  if (rel !== undefined) expect(r.rel).toBe(rel);
  expect(JSON.stringify(r)).not.toContain(base);
};
const replaceLink = (path, target) => { fs.unlinkSync(path); fs.symlinkSync(target, path); };
const isPath = (actual, expected) => Buffer.from(actual).equals(Buffer.from(expected));

// Hooks run after the real operation, making mutations synchronous and repeatable.
function instrument(hook) {
  const io = port();
  const fds = new Map();
  return Object.fromEntries(Object.entries(io).map(([op, fn]) => [op, typeof fn !== 'function' ? fn : (...args) => {
    const path = op === 'fstatSync' || op === 'readSync' || op === 'closeSync' ? fds.get(args[0]) : args[0];
    const value = fn(...args);
    if (op === 'openSync') fds.set(value, path);
    hook({ op, path, args, value });
    if (op === 'closeSync') fds.delete(args[0]);
    return value;
  }]));
}
function afterRead(path, mutate) {
  let fired = false;
  return instrument((event) => {
    if (!fired && event.op === 'closeSync' && isPath(event.path, path)) { fired = true; mutate(); }
  });
}

// Independent R4 encoder: the vector manifest below is complete, not derived by
// walking the fixture or importing any production encoder/classifier.
function referenceIdentity(manifest) {
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
  const hash = (b) => createHash('sha256').update(b).digest();
  const frame = (b) => Buffer.concat([u32(b.length), b]);
  const roots = ['snapshot', 'deps'].map((root) => {
    const records = manifest[root].map(([rel, type, mode, content]) => frame(Buffer.concat([
      Buffer.from(root), Buffer.from(rel), Buffer.from(type), u32(mode),
      type === 'F' ? hash(Buffer.from(content)) : Buffer.from(content),
    ].map(frame)))).sort(Buffer.compare);
    return hash(Buffer.concat([Buffer.from(`smoke-shared-fs/1 ${root === 'snapshot' ? 'code' : 'deps'}\0`), u32(records.length), ...records]));
  });
  return { digest: hash(Buffer.concat([Buffer.from('smoke-shared-fs/1\0'), ...roots])).toString('hex'),
    codeDigest: roots[0].toString('hex'), depsDigest: roots[1].toString('hex') };
}

const vectorManifest = {
  snapshot: [
    ['', 'D', 0o755, ''], ['.snapshot-complete', 'M', 0, ''], ['node_modules', 'E', 0, ''],
    ['package.json', 'F', 0o644, '{}\n'], ['package-lock.json', 'F', 0o644, '{}\n'],
    ['x', 'F', 0o644, 'a\n'], ['d', 'D', 0o755, ''], ['d/l', 'L', 0, '../x'],
  ],
  deps: [['', 'D', 0o755, ''], ['x', 'F', 0o644, 'a\n']],
  // Outside the two record roots: observed and rechecked, sizes still counted.
  store: [['', 'D', 0o755, ''], ['.snapshot-complete', 'M', 0, '2026-11-30T00:00:00.000Z\n'],
    ['package.json', 'F', 0o644, '{}\n'], ['package-lock.json', 'F', 0o644, '{}\n']],
};

describe('closed-root identity', () => {
  it('main-shaped snapshot', () => {
    const r = identity(fixture());
    expect(r.digest).toMatch(/^[a-f0-9]{64}$/);
    expect(r.ok).toBe(true);
  });

  it('equal content at two job roots', () => {
    const a = identity(fixture('a'));
    const b = identity(fixture('b', '2026-12-01T12:34:56.789Z\n'));
    expect(a.ok).toBe(true);
    expect(b).toEqual(a);
  });

  it('digest-vector-fixed', () => {
    const f = fixture();
    for (const name of ['.claude', 'skills-src', 'agent-memory-src']) fs.rmSync(join(f.snapshot, name), { recursive: true });
    fs.rmSync(f.deps, { recursive: true });
    put(join(f.deps, 'x'), 'a\n');
    fs.mkdirSync(join(f.snapshot, 'd'), { mode: 0o755 });
    fs.symlinkSync('../x', join(f.snapshot, 'd/l'));
    for (const root of [f.snapshot, f.deps]) fs.chmodSync(root, 0o755);
    const pinned = { digest: '67a33aed729fa102fa0e1d7502ff95514867f8af2fa72bde3b9fb384988b9883', codeDigest: '592ccbe9b2fdd8f3b88f162ddfca442da64c4adac23112725c25c788408d4382', depsDigest: '939dc9ad6600905d08c33cdd754e445315423b3815c3b02fe78f62eb74d5616f' };
    expect(referenceIdentity(vectorManifest)).toEqual(pinned);
    expect(identity(f)).toEqual({ ok: true, ...pinned, entries: 10, bytes: 10 });
  });

  it('enumeration-order-independent', () => {
    const f = fixture();
    const expected = identity(f);
    expect(expected.ok).toBe(true);
    const shuffled = (seed) => {
      let state = seed;
      return port({ readdirSync: (...args) => {
        const names = port().readdirSync(...args);
        for (let i = names.length - 1; i > 0; i--) {
          state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
          const j = state % (i + 1);
          [names[i], names[j]] = [names[j], names[i]];
        }
        return names;
      } });
    };
    for (const seed of [1, 2, 3, 4, 5]) expect(identity(f, { fs: shuffled(seed) })).toEqual(expected);
    fs.symlinkSync('/absolute', join(f.snapshot, 'a-bad'));
    fs.symlinkSync('missing', join(f.snapshot, 'z-bad'));
    for (const seed of [1, 2, 3, 4, 5]) refused(identity(f, { fs: shuffled(seed) }), 'link-absolute', 'a-bad');
  });

  it.each(['name-bytes-raw', 'link-text-bytes-raw'])('%s', (name) => {
    const f = fixture();
    // macOS forbids invalid UTF-8 names on disk. The fs port projects a temp
    // file to raw bytes; every IO call still reaches only the temp fixture.
    const disk = Buffer.from(join(f.snapshot, 'raw-name'));
    put(disk, 'raw');
    if (name === 'link-text-bytes-raw') fs.symlinkSync('raw-name', join(f.snapshot, 'raw-link'));
    const rawPort = (byte) => {
      const io = port();
      const raw = Buffer.concat([Buffer.from(`${f.snapshot}/`), Buffer.from([byte])]);
      const translate = (path) => isPath(path, raw) ? disk : path;
      const projected = { ...io };
      for (const op of ['lstatSync', 'openSync']) projected[op] = (path, ...args) => io[op](translate(path), ...args);
      projected.readdirSync = (path, ...args) => io.readdirSync(path, ...args).map((n) => isPath(path, f.snapshot) && n.equals(Buffer.from('raw-name')) ? Buffer.from([byte]) : n);
      projected.readlinkSync = (path, ...args) => isPath(path, join(f.snapshot, 'raw-link')) ? Buffer.from([byte]) : io.readlinkSync(path, ...args);
      projected.realpathSync = (path, ...args) => {
        const result = io.realpathSync(translate(path), ...args);
        return result.equals(disk) ? raw : result;
      };
      return projected;
    };
    const a = identity(f, { fs: rawPort(0xff) });
    const b = identity(f, { fs: rawPort(0xfe) });
    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    expect(a.digest).not.toBe(b.digest);
  });

  it.each([
    ['snapshot-byte-changes-key', (f) => fs.appendFileSync(join(f.snapshot, 'x'), 'b')],
    ['store-byte-changes-key', (f) => fs.appendFileSync(join(f.deps, 'pkg/bin.js'), 'b')],
    ['mode-flip-changes-key', (f) => fs.chmodSync(join(f.snapshot, 'x'), 0o755)],
    ['store-mode-flip-changes-key', (f) => fs.chmodSync(join(f.deps, 'pkg/bin.js'), 0o755)],
    ['dir-mode-changes-key', (f) => fs.chmodSync(join(f.snapshot, 'skills-src'), 0o700)],
    ['snapshot-root-mode-changes-key', (f) => fs.chmodSync(f.snapshot, 0o700)],
    ['deps-root-mode-changes-key', (f) => fs.chmodSync(f.deps, 0o700)],
    ['rename-permutation-changes-key', (f) => {
      fs.renameSync(join(f.snapshot, 'x'), join(f.snapshot, 'swap'));
      fs.renameSync(join(f.snapshot, 'skills-src/a'), join(f.snapshot, 'x'));
      fs.renameSync(join(f.snapshot, 'swap'), join(f.snapshot, 'skills-src/a'));
    }],
    ['bin-retarget-changes-key', (f) => replaceLink(join(f.deps, '.bin/tool'), '../pkg/other.js')],
    ['vite-file-changes-key', (f) => put(join(f.deps, '.vite/x.mjs'), 'cached')],
    ['empty-dir-changes-key', (f) => fs.mkdirSync(join(f.deps, 'empty'))],
    ['dot-state-changes-key', (f) => put(join(f.snapshot, '.operations/.cache/.conveyor/x'), 'state')],
    ['nested-marker-is-ordinary', (f) => put(join(f.snapshot, 'nested/.snapshot-complete'), 'ordinary')],
  ])('%s', (_name, mutate) => {
    const f = fixture();
    put(join(f.deps, 'pkg/other.js'), 'other');
    const a = identity(f);
    mutate(f);
    const b = identity(f);
    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    expect(b.digest).not.toBe(a.digest);
  });

  it('already-read-file-mutated-before-walk-end-null', () => {
    const f = fixture();
    refused(identity(f, { fs: afterRead(join(f.snapshot, 'x'), () => fs.appendFileSync(join(f.snapshot, 'x'), '!')) }), 'changed-during-walk', 'x');
  });

  it.each(['snapshot-root-entry-added-null', 'deps-root-entry-added-null', 'store-fifth-entry-added-null'])('%s', (name) => {
    const f = fixture();
    const root = name.startsWith('snapshot') ? f.snapshot : name.startsWith('deps') ? f.deps : f.store;
    let done = false;
    const io = instrument(({ op, path }) => {
      if (!done && op === 'readdirSync' && isPath(path, root)) { done = true; put(join(root, 'new'), 'new'); }
    });
    refused(identity(f, { fs: io }), 'changed-during-walk');
  });

  it('file-mutated-after-final-check-before-return', () => {
    const f = fixture();
    const expected = identity(f);
    let looks = 0;
    const io = instrument(({ op, path }) => {
      if (op === 'lstatSync' && isPath(path, join(f.snapshot, 'x')) && ++looks === 2) fs.appendFileSync(path, '!');
    });
    expect(identity(f, { fs: io })).toEqual(expected);
    expect(looks).toBe(2);
    expect(identity(f).digest).not.toBe(expected.digest);
  });

  it('hardlink-write-after-read-null', () => {
    const f = fixture();
    const x = join(f.snapshot, 'x');
    const io = afterRead(x, () => { fs.linkSync(x, join(base, 'outside')); fs.appendFileSync(join(base, 'outside'), '!'); });
    refused(identity(f, { fs: io }), 'changed-during-walk', 'x');
  });
  it('hardlink-present-null', () => {
    const f = fixture();
    fs.linkSync(join(f.snapshot, 'x'), join(base, 'outside'));
    refused(identity(f), 'hardlink', 'x');
  });
  it.each(['bin-swap-after-validation-null', 'edge-swap-after-validation-null', 'root-rename-null'])('%s', (name) => {
    const f = fixture();
    const io = afterRead(join(f.deps, 'pkg/bin.js'), () => {
      if (name.startsWith('bin')) replaceLink(join(f.deps, '.bin/tool'), '../pkg/other.js');
      else if (name.startsWith('edge')) replaceLink(join(f.snapshot, 'node_modules'), join(base, 'different'));
      else { fs.renameSync(f.snapshot, `${f.snapshot}-old`); fs.mkdirSync(f.snapshot); }
    });
    refused(identity(f, { fs: io }), 'changed-during-walk');
  });
  it('fd-path-mismatch-null', () => {
    const f = fixture();
    const io = port({ fstatSync: (...args) => { const s = fs.fstatSync(...args); return { ...s, ino: s.ino + 1n }; } });
    refused(identity(f, { fs: io }), 'changed-during-walk');
  });
  it('file-grew-null', () => {
    const f = fixture();
    const io = port({ readSync: (fd, buffer, offset, length) => { buffer.fill(120, offset, offset + length); return length; } });
    refused(identity(f, { fs: io }), 'changed-during-walk');
  });

  it('marker-readers-pinned', () => {
    expect(SHARED_SMOKE_MARKER_READERS).toEqual({
      consumers: [
        { relPath: 'scripts/lib/daemon-job-snapshots.mjs', oid: 'd76d13de90035010ffe59924799cf6c07987371d' },
        { relPath: 'scripts/lib/daemon-rebuild/deps-job.mjs', oid: '14e4eca0f3f6cd3248046924d1d0d378eaba14f7' },
        { relPath: 'scripts/operations/needs-you-feed.mjs', oid: '1e8857a5539ee873f98904e7c6f985c86278ced2' },
      ],
      mentionOnly: ['scripts/conveyor/__tests__/health-watch-jobs.test.mjs', 'scripts/lib/__tests__/daemon-deps-job.test.mjs',
        'scripts/operations/__tests__/needs-you-feed.test.mjs', 'scripts/lib/shared-smoke-identity.mjs', 'scripts/lib/__tests__/shared-smoke-identity.test.mjs'],
    });
    expect(Object.isFrozen(SHARED_SMOKE_MARKER_READERS)).toBe(true);
    expect(Object.isFrozen(SHARED_SMOKE_MARKER_READERS.consumers)).toBe(true);
    expect(Object.isFrozen(SHARED_SMOKE_MARKER_READERS.consumers[0])).toBe(true);
    expect(Object.isFrozen(SHARED_SMOKE_FS_RULES)).toBe(true);
  });
  it('marker-consumer-oid-drift-null', () => {
    const f = fixture();
    const path = join(f.snapshot, 'scripts/lib/daemon-job-snapshots.mjs');
    put(path, PINNED_CONSUMER);
    expect(identity(f).ok).toBe(true);
    fs.appendFileSync(path, ' ');
    refused(identity(f), 'marker-consumer-drift');
  });
  it('marker-consumer-non-file-drift-null', () => {
    for (const [index, { relPath }] of SHARED_SMOKE_MARKER_READERS.consumers.entries()) {
      for (const type of ['symlink', 'directory']) {
        const f = fixture(`consumer-${index}-${type}`);
        const consumer = join(f.snapshot, relPath);
        const ordinary = `${consumer}.replacement`;
        if (type === 'symlink') {
          put(join(dirname(ordinary), 'replacement-target.mjs'), 'export default 1;\n');
          fs.symlinkSync('replacement-target.mjs', ordinary);
        } else fs.mkdirSync(ordinary, { recursive: true });
        expect(identity(f).ok).toBe(true);
        expect(fs.existsSync(consumer)).toBe(false);
        fs.renameSync(ordinary, consumer);
        refused(identity(f), 'marker-consumer-drift', relPath);
      }
    }
  });
  it('marker-consumer-disk-drift-null', () => {
    const f = fixture();
    const path = join(f.snapshot, 'scripts/lib/daemon-job-snapshots.mjs');
    put(path, PINNED_CONSUMER);
    let consumerFd;
    const io = instrument(({ op, path: p, value, args }) => {
      if (op === 'openSync' && isPath(p, path)) consumerFd = value;
      if (op === 'readSync' && args[0] === consumerFd && value > 0) args[1][args[2]] ^= 1;
    });
    refused(identity(f, { fs: io }), 'marker-consumer-drift');
  });
  it.each(['marker-reader-unlisted-null', 'marker-in-deps-null'])('%s', (name) => {
    const f = fixture();
    put(join(name === 'marker-in-deps-null' ? f.deps : f.snapshot, 'reader'), 'snapshot-complete');
    refused(identity(f), 'marker-reader-unlisted', 'reader');
  });
  it('marker-reader-unlisted-null split across chunk boundary', () => {
    const f = fixture();
    put(join(f.snapshot, 'reader'), 'xxxxx snapshot-complete');
    const io = port({ readSync: (fd, buffer, offset, length, position) => fs.readSync(fd, buffer, offset, Math.min(length, 8), position) });
    refused(identity(f, { fs: io }), 'marker-reader-unlisted', 'reader');
  });
  it('mention-only-accepted', () => {
    const f = fixture();
    for (const name of SHARED_SMOKE_MARKER_READERS.mentionOnly) put(join(f.snapshot, name), 'my own snapshot-complete mention');
    expect(identity(f).ok).toBe(true);
  });

  it('marker-missing', () => {
    const f = fixture();
    fs.unlinkSync(join(f.snapshot, '.snapshot-complete'));
    refused(identity(f), 'marker-missing');
  });
  it.each(['no-newline', 'extra-byte', 'hardlink', 'link', 'directory'])('marker-shape %s', (shape) => {
    const f = fixture();
    const path = join(f.snapshot, '.snapshot-complete');
    if (shape === 'no-newline') put(path, '2026-11-30T00:00:00.000Z');
    if (shape === 'extra-byte') fs.appendFileSync(path, 'x');
    if (shape === 'hardlink') fs.linkSync(path, join(base, 'outside'));
    if (shape === 'link' || shape === 'directory') { fs.unlinkSync(path); if (shape === 'link') fs.symlinkSync('x', path); else fs.mkdirSync(path); }
    refused(identity(f), 'marker-shape');
  });
  it('store-marker-shape', () => {
    const f = fixture();
    put(join(f.store, '.snapshot-complete'), 'invalid');
    refused(identity(f), 'store-marker-shape');
  });
  it('store-shape', () => {
    const f = fixture();
    put(join(f.store, 'extra'), 'fifth');
    refused(identity(f), 'store-shape');
  });
  it('store-lock-mismatch', () => {
    const f = fixture();
    fs.appendFileSync(join(f.store, 'package-lock.json'), ' ');
    refused(identity(f), 'store-lock-mismatch');
  });
  it('lock-utf8', () => {
    const f = fixture();
    put(join(f.snapshot, 'package-lock.json'), Buffer.from([0xff]));
    refused(identity(f), 'lock-utf8');
  });
  it('lock-missing', () => {
    const f = fixture();
    fs.unlinkSync(join(f.snapshot, 'package.json'));
    refused(identity(f), 'lock-missing');
  });

  it.each(['.binx', '.biny'])('rejects root-level %s symlink', (name) => {
    const f = fixture();
    fs.symlinkSync('pkg/bin.js', join(f.deps, name));
    refused(identity(f), 'link-place');
  });

  it.each([
    ['link-absolute', (f) => fs.symlinkSync(join(f.snapshot, 'x'), join(f.snapshot, 'link'))],
    ['link-hop', (f) => { fs.symlinkSync('skills-src', join(f.snapshot, 'hop')); fs.symlinkSync('hop/a', join(f.snapshot, 'link')); }],
    ['link-escape', (f) => fs.symlinkSync('../../outside', join(f.snapshot, 'link'))],
    ['link-special-target', (f) => fs.symlinkSync('.snapshot-complete', join(f.snapshot, 'link'))],
    ['link-special-target', (f) => fs.symlinkSync('node_modules/pkg/bin.js', join(f.snapshot, 'link'))],
    ['link-dangling', (f) => fs.symlinkSync('missing', join(f.snapshot, 'link'))],
    ['link-place', (f) => fs.symlinkSync('pkg/bin.js', join(f.deps, 'link'))],
    ['bin-target-type', (f) => replaceLink(join(f.deps, '.bin/tool'), '../pkg')],
  ])('%s', (reason, mutate) => { const f = fixture(); mutate(f); refused(identity(f), reason); });

  it('edge-missing', () => {
    const f = fixture();
    fs.unlinkSync(join(f.snapshot, 'node_modules'));
    refused(identity(f), 'edge-missing');
  });
  it.each(['wrong-key', 'relative-copy', 'directory', 'dangling'])('edge-target %s', (kind) => {
    const f = fixture();
    const edge = join(f.snapshot, 'node_modules');
    fs.unlinkSync(edge);
    if (kind === 'directory') fs.mkdirSync(edge);
    else if (kind === 'wrong-key') { fs.mkdirSync(join(f.job, '.snapshots/node-modules/wrong/node_modules'), { recursive: true }); fs.symlinkSync(join(f.job, '.snapshots/node-modules/wrong/node_modules'), edge); }
    else if (kind === 'relative-copy') { fs.mkdirSync(join(f.snapshot, 'copy')); fs.symlinkSync('copy', edge); }
    else fs.symlinkSync('absent', edge);
    refused(identity(f), 'edge-target');
  });
  it('relative edge to the correct store accepted', () => {
    const f = fixture();
    const key = f.store.split('/').at(-1);
    replaceLink(join(f.snapshot, 'node_modules'), `../../node-modules/${key}/node_modules`);
    expect(identity(f).ok).toBe(true);
  });
  it.each(['relative', 'ancestor-link', 'bad-sha', 'root-link', 'missing'])('root-shape %s', (kind) => {
    const f = fixture();
    let snapshot = f.snapshot;
    if (kind === 'relative') snapshot = 'job/.snapshots/code/' + 'a'.repeat(40);
    else if (kind === 'ancestor-link') { fs.symlinkSync(f.job, join(base, 'alias')); snapshot = join(base, 'alias/.snapshots/code', 'a'.repeat(40)); }
    else if (kind === 'bad-sha') { snapshot = join(dirname(f.snapshot), 'bad'); fs.renameSync(f.snapshot, snapshot); }
    else if (kind === 'root-link') { fs.renameSync(f.snapshot, `${f.snapshot}-old`); fs.symlinkSync(`${f.snapshot}-old`, f.snapshot); }
    else fs.rmSync(f.snapshot, { recursive: true });
    refused(identity({ snapshot }), 'root-shape');
  });

  it('entry-type-fifo', () => {
    const f = fixture();
    execFileSync('mkfifo', [join(f.snapshot, 'fifo')], { cwd: base, timeout: 2000, stdio: 'pipe' });
    refused(identity(f), 'entry-type', 'fifo');
  });
  it.each([['entry-type-socket', 0o140000], ['entry-type-device-char', 0o020000], ['entry-type-device-block', 0o060000], ['entry-type-unknown', 0]])('%s', (_name, mode) => {
    const f = fixture();
    const io = port({ lstatSync: (path, ...args) => {
      const stat = port().lstatSync(path, ...args);
      return isPath(path, join(f.snapshot, 'x')) ? { ...stat, mode: BigInt(mode | 0o644) } : stat;
    } });
    refused(identity(f, { fs: io }), 'entry-type', 'x');
  });
  it.each([['special-bits-setgid-dir', 0o2755], ['special-bits-sticky-dir', 0o1755]])('%s', (_name, mode) => {
    const f = fixture();
    const path = join(f.snapshot, 'skills-src');
    fs.chmodSync(path, mode);
    // Some hosts strip setgid on chmod. Project the requested directory bit
    // through the fs fixture on every host; keep the exact refusal assertion.
    const io = port({ lstatSync: (p, ...args) => {
      const stat = port().lstatSync(p, ...args);
      return isPath(p, path) ? { ...stat, mode: stat.mode | BigInt(mode & 0o7000) } : stat;
    } });
    refused(identity(f, { fs: io }), 'special-bits');
  });
  it('special-bits-setuid-file', () => {
    const f = fixture();
    const io = port({ lstatSync: (path, ...args) => {
      const stat = port().lstatSync(path, ...args);
      return isPath(path, join(f.snapshot, 'x')) ? { ...stat, mode: stat.mode | 0o4000n } : stat;
    } });
    refused(identity(f, { fs: io }), 'special-bits', 'x');
  });

  it('phase-a-marker-enoent', () => {
    const f = fixture();
    const io = port({ lstatSync: (p, ...args) => { if (isPath(p, join(f.snapshot, '.snapshot-complete'))) throw missing(); return port().lstatSync(p, ...args); } });
    refused(identity(f, { fs: io }), 'marker-missing');
  });
  it('phase-b-entry-enoent vanished', () => {
    const f = fixture();
    let once = false;
    const io = instrument(({ op, path }) => { if (!once && op === 'readdirSync' && isPath(path, f.snapshot)) { once = true; fs.unlinkSync(join(f.snapshot, 'x')); } });
    refused(identity(f, { fs: io }), 'vanished', 'x');
  });
  it('phase-b-dangling-link', () => {
    const f = fixture();
    fs.symlinkSync('missing', join(f.snapshot, 'link'));
    refused(identity(f), 'link-dangling');
  });
  it('phase-c-entry-enoent', () => {
    const f = fixture();
    refused(identity(f, { fs: afterRead(join(f.snapshot, 'x'), () => fs.unlinkSync(join(f.snapshot, 'x'))) }), 'changed-during-walk');
  });
  it('phase-d-root-replaced', () => {
    const f = fixture();
    let looks = 0;
    const io = instrument(({ op, path }) => {
      if (op === 'realpathSync' && isPath(path, f.snapshot) && ++looks === 2) {
        fs.renameSync(f.snapshot, `${f.snapshot}-old`);
        fs.mkdirSync(f.snapshot);
      }
    });
    refused(identity(f, { fs: io }), 'root-moved');
  });
  it('two-faults-first-wins', () => {
    const f = fixture();
    fs.symlinkSync('/absolute', join(f.snapshot, 'a-bad'));
    fs.unlinkSync(join(f.snapshot, '.snapshot-complete'));
    refused(identity(f), 'marker-missing');
  });
  it('oversized-marker', () => {
    const f = fixture();
    put(join(f.snapshot, '.snapshot-complete'), 'x'.repeat(26));
    let opens = 0;
    const io = instrument(({ op }) => { if (op === 'openSync') opens++; });
    refused(identity(f, { fs: io }), 'marker-shape');
    expect(opens).toBe(0);
  });
  it('metadata-change-between-check-and-walk', () => {
    const f = fixture();
    const path = join(f.store, 'package-lock.json');
    refused(identity(f, { fs: afterRead(path, () => fs.appendFileSync(path, ' ')) }), 'changed-during-walk');
  });
  it('store-metadata-recheck', () => {
    const f = fixture();
    const io = afterRead(join(f.deps, 'pkg/bin.js'), () => fs.utimesSync(join(f.store, '.snapshot-complete'), 1, 2));
    refused(identity(f, { fs: io }), 'changed-during-walk');
  });
  it.each(['snapshot-directory', 'snapshot-link', 'store-directory', 'store-link'])('ancestor-node-modules %s', (kind) => {
    const f = fixture();
    const ancestor = kind.startsWith('snapshot') ? dirname(f.snapshot) : dirname(f.store);
    const path = join(ancestor, 'node_modules');
    if (kind.endsWith('directory')) fs.mkdirSync(path); else fs.symlinkSync(f.deps, path);
    refused(identity(f), 'ancestor-node-modules');
  });
  it.each(['file', 'directory', 'ancestor'])('unreadable %s', (kind) => {
    const f = fixture();
    const target = kind === 'file' ? join(f.snapshot, 'x') : kind === 'directory' ? join(f.snapshot, 'skills-src') : join(dirname(f.snapshot), 'node_modules');
    const io = port({ lstatSync: (p, ...args) => { if (isPath(p, target)) throw Object.assign(new Error('injected'), { code: 'EACCES' }); return port().lstatSync(p, ...args); } });
    refused(identity(f, { fs: io }), 'unreadable');
  });
  it('internal', () => {
    const f = fixture();
    refused(identity(f, { fs: port({ lstatSync() { throw new Error('not errno'); } }) }), 'internal');
  });
  it('close failure refuses', () => {
    const f = fixture();
    const io = port({ closeSync(fd) { fs.closeSync(fd); throw Object.assign(new Error('injected'), { code: 'EIO' }); } });
    refused(identity(f, { fs: io }), 'unreadable');
  });
  it.each(['entries', 'bytes'])('cap-%s at and over', (cap) => {
    const f = fixture();
    const baseline = identity(f);
    expect(baseline.ok).toBe(true);
    // Budget also includes the two shape-only markers and store json files;
    // output bytes is the sum of F record sizes in the two record roots (R4).
    const limit = baseline[cap] + (cap === 'bytes' ? 56 : 0);
    expect(identity(f, { caps: { [cap]: limit } })).toEqual(baseline);
    refused(identity(f, { caps: { [cap]: limit - 1 } }), `cap-${cap}`);
  });
  it('cap-time at and over', () => {
    const f = fixture();
    let calls = 0;
    expect(identity(f, { now: () => calls++ === 0 ? 0 : 1, caps: { ms: 1 } }).ok).toBe(true);
    calls = 0;
    refused(identity(f, { now: () => calls++ === 0 ? 0 : 2, caps: { ms: 1 } }), 'cap-time');
  });
  it('oversized-file-before-read', () => {
    const f = fixture();
    let opened = false;
    const io = port({
      lstatSync: (p, ...args) => { const s = port().lstatSync(p, ...args); return isPath(p, join(f.snapshot, 'x')) ? { ...s, size: 10000n } : s; },
      openSync: (p, ...args) => { if (isPath(p, join(f.snapshot, 'x'))) { opened = true; throw new Error('must not open'); } return port().openSync(p, ...args); },
    });
    refused(identity(f, { fs: io, caps: { bytes: 1000 } }), 'cap-bytes');
    expect(opened).toBe(false);
  });
  it('descriptor flags close symlink and FIFO races', () => {
    const f = fixture();
    let count = 0;
    const io = instrument(({ op, args }) => {
      if (op === 'openSync') {
        expect(args[1]).toBe(fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
        count++;
      }
    });
    expect(identity(f, { fs: io }).ok).toBe(true);
    expect(count).toBeGreaterThan(5);
  });
  it.each(['readdirSync', 'readlinkSync', 'lstatSync'])('phase-c %s errno is changed-during-walk', (operation) => {
    const f = fixture();
    const target = operation === 'readlinkSync' ? join(f.deps, '.bin/tool') : f.deps;
    let seen = 0;
    const io = port({ [operation]: (p, ...args) => {
      if (isPath(p, target) && ++seen === 2) throw Object.assign(new Error('injected'), { code: 'EACCES' });
      return port()[operation](p, ...args);
    } });
    refused(identity(f, { fs: io }), 'changed-during-walk');
  });
  it('cli-exit-codes', () => {
    const f = fixture();
    for (const [argv, exitCode] of [[['--snapshot', f.snapshot], 0], [['--snapshot', join(base, 'missing')], 3], [[], 2], [['--snapshot', f.snapshot, '--unknown'], 2]]) {
      const lines = [];
      const status = sharedSmokeIdentityCli(argv, { fs: port(), now: () => 10, stdout: (line) => lines.push(line) });
      expect(status).toBe(exitCode);
      expect(lines).toHaveLength(1);
      const out = JSON.parse(lines[0]);
      expect(out.ms).toBe(0);
      expect(lines[0]).not.toContain(base);
      expect(lines[0].endsWith('\n')).toBe(true);
    }
  });
});

// Raw c0772c1953 blob, embedded so tests never read the checkout or git.
const PINNED_CONSUMER = Buffer.from("LyoqCiAqIEBmaWxlIHNjcmlwdHMvbGliL2RhZW1vbi1qb2Itc25hcHNob3RzLm1qcwogKiBAZGVzY3JpcHRpb24gUElOTkVEIENPREUgRk9SIFJFQUQtT05MWSBKT0JTICgjNDEyNSwgc3RhdHV0ZSBgI2RhZW1vbi1qb2JzYCk6IGEgYHJlYWRvbmx5LXRyZWVgIGpvYiBydW5zIGZyb20KICogICBhIHNuYXBzaG90IG9mIG9uZSBjb21taXQsIHNvIGEgY2xvbmUgcmVidWlsZCBtaWQtam9iIG5ldmVyIGNoYW5nZXMgdGhlIGNvZGUgdW5kZXIgaXQuCiAqCiAqICAgYDxqb2JzRGlyPi8uc25hcHNob3RzL2NvZGUvPGNvZGVTaGE+L2AgICAgICAgICAg4oCUIGBnaXQgYXJjaGl2ZWAgb2YgdGhlIGNvbW1pdCwgZXh0cmFjdGVkIG9uY2UKICogICBgPGpvYnNEaXI+Ly5zbmFwc2hvdHMvbm9kZS1tb2R1bGVzLzxsb2NrSGFzaD4vYCDigJQgYSBgbm9kZV9tb2R1bGVzYCBzdG9yZSwga2V5ZWQgYnkgdGhlIExPQ0tGSUxFIGhhc2gsIG5vdAogKiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgdGhlIGNvbW1pdCAocmF0aWZ5IHJlZC10ZWFtIGZpbmRpbmcgMzogbW9zdCBjb21taXRzIGRvCiAqICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICBub3QgY2hhbmdlIGRlcGVuZGVuY2llcywgc28gYSBwZXItY29tbWl0IGluc3RhbGwgd291bGQKICogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIHJlLWRvd25sb2FkIHRoZSB3b3JsZCBvbiBldmVyeSBzbmFwc2hvdCkKICoKICogICBBIHNuYXBzaG90IGxpbmtzIHRoZSBtYXRjaGluZyBzdG9yZSBpbiBhcyBgbm9kZV9tb2R1bGVzYC4gQm90aCBhcmUgYnVpbHQgaW4gYSB0ZW1wIGRpcmVjdG9yeSBhbmQgcmVuYW1lZAogKiAgIGludG8gcGxhY2UsIHNvIGEgaGFsZi1idWlsdCBzbmFwc2hvdCBpcyBuZXZlciB1c2VkLiB7QGxpbmsgZXZpY3RTbmFwc2hvdHN9IHJlbW92ZXMgYW55IHN0b3JlIG5vIGxpdmUgam9iCiAqICAgcmVmZXJlbmNlcywga2VlcGluZyBhdCBtb3N0IDIgKGBkYWVtb24tam9icy5tanMjc2VsZWN0RXZpY3Rpb25zYCkuCiAqCiAqICAgRXZlcnkgcmVhbCBjaGlsZCBjYWxsIChgZ2l0IGFyY2hpdmUgfCB0YXJgLCBgbnBtIGNpYCkgaXMgYm91bmRlZCBhbmQgaW5qZWN0YWJsZSBmb3IgdGVzdHMuCiAqLwoKaW1wb3J0IHsgY3JlYXRlSGFzaCB9IGZyb20gJ25vZGU6Y3J5cHRvJzsKaW1wb3J0IHsgZXhlY0ZpbGVTeW5jIH0gZnJvbSAnbm9kZTpjaGlsZF9wcm9jZXNzJzsKaW1wb3J0IHsgY29weUZpbGVTeW5jLCBleGlzdHNTeW5jLCBta2RpclN5bmMsIHJlYWRkaXJTeW5jLCByZWFkRmlsZVN5bmMsIHJlbmFtZVN5bmMsIHJtU3luYywgc3RhdFN5bmMsIHN5bWxpbmtTeW5jLCB3cml0ZUZpbGVTeW5jIH0gZnJvbSAnbm9kZTpmcyc7CmltcG9ydCB7IGpvaW4gfSBmcm9tICdub2RlOnBhdGgnOwoKaW1wb3J0IHsgREVGQVVMVF9DSElMRF9USU1FT1VUX01TLCBOUE1fSU5TVEFMTF9USU1FT1VUX01TIH0gZnJvbSAnLi9ib3VuZGVkLWNoaWxkLm1qcyc7CmltcG9ydCB7IERFRkFVTFRfU05BUFNIT1RfS0VFUCwgc2VsZWN0RXZpY3Rpb25zIH0gZnJvbSAnLi9kYWVtb24tam9icy5tanMnOwoKY29uc3QgQ09NUExFVEVfTUFSS0VSID0gJy5zbmFwc2hvdC1jb21wbGV0ZSc7CmNvbnN0IEtFWV9SRSA9IC9eW0EtWmEtejAtOV1bQS1aYS16MC05Ll8tXXswLDEyN30kLzsKCi8qKiBgPGpvYnNEaXI+Ly5zbmFwc2hvdHNgIOKAlCBkb3QtbmFtZWQgc28gdGhlIHJ1biBzdG9yZSdzIGAqLmpzb25gIGxpc3RpbmcgbmV2ZXIgc2VlcyBpdC4gKi8KZXhwb3J0IGZ1bmN0aW9uIHNuYXBzaG90c1Jvb3Qoam9ic0RpcikgewogIHJldHVybiBqb2luKGpvYnNEaXIsICcuc25hcHNob3RzJyk7Cn0KCi8qKiBUaGUgcmVmZXJlbmNlIGEgam9iIHJlY29yZCBjYXJyaWVzIChgam9iLnNuYXBzaG90S2V5c2ApIGZvciBhIHN0b3JlIGl0IHJ1bnMgb24uICovCmV4cG9ydCBjb25zdCBjb2RlUmVmID0gKHNoYSkgPT4gYGNvZGU6JHtzaGF9YDsKZXhwb3J0IGNvbnN0IG5vZGVNb2R1bGVzUmVmID0gKGhhc2gpID0+IGBub2RlLW1vZHVsZXM6JHtoYXNofWA7CgovKiogTG9ja2ZpbGUgaGFzaCDigJQgdGhlIGBub2RlX21vZHVsZXNgIHN0b3JlIGtleS4gMTYgaGV4IG9mIHNoYTI1NiwgbGlrZSB0aGUgcmVwbydzIG90aGVyIGNvbnRlbnQga2V5cy4gKi8KZXhwb3J0IGZ1bmN0aW9uIGxvY2tmaWxlS2V5KGxvY2tUZXh0KSB7CiAgcmV0dXJuIGNyZWF0ZUhhc2goJ3NoYTI1NicpLnVwZGF0ZShTdHJpbmcobG9ja1RleHQpKS5kaWdlc3QoJ2hleCcpLnNsaWNlKDAsIDE2KTsKfQoKZnVuY3Rpb24gYXNzZXJ0S2V5KGtleSwgd2hhdCkgewogIGlmICghS0VZX1JFLnRlc3QoU3RyaW5nKGtleSkpKSB0aHJvdyBuZXcgVHlwZUVycm9yKGBkYWVtb24tam9iczogaW52YWxpZCAke3doYXR9ICR7SlNPTi5zdHJpbmdpZnkoa2V5KX1gKTsKfQoKLyoqCiAqIEJ1aWxkIGBkaXJgIG9uY2U6IG1hdGVyaWFsaXplIGludG8gYSBzaWJsaW5nIHRlbXAgZGlyLCBtYXJrIGl0IGNvbXBsZXRlLCByZW5hbWUgaXQgaW50byBwbGFjZS4gQSBsZWZ0b3ZlcgogKiB0ZW1wIGRpciBmcm9tIGEga2lsbGVkIGJ1aWxkIGlzIHJlbW92ZWQgZmlyc3Q7IGEgZmluaXNoZWQgYGRpcmAgaXMgcmV0dXJuZWQgdW50b3VjaGVkLgogKi8KZnVuY3Rpb24gYnVpbGRPbmNlKGRpciwgbWF0ZXJpYWxpemUpIHsKICBpZiAoZXhpc3RzU3luYyhqb2luKGRpciwgQ09NUExFVEVfTUFSS0VSKSkpIHJldHVybiBkaXI7CiAgaWYgKGV4aXN0c1N5bmMoZGlyKSkgcm1TeW5jKGRpciwgeyByZWN1cnNpdmU6IHRydWUsIGZvcmNlOiB0cnVlIH0pOyAvLyBhbiBpbmNvbXBsZXRlIHNuYXBzaG90IGlzIG5ldmVyIHVzZWQKICBjb25zdCB0bXAgPSBgJHtkaXJ9LmJ1aWxkaW5nLiR7cHJvY2Vzcy5waWR9YDsKICBybVN5bmModG1wLCB7IHJlY3Vyc2l2ZTogdHJ1ZSwgZm9yY2U6IHRydWUgfSk7CiAgbWtkaXJTeW5jKHRtcCwgeyByZWN1cnNpdmU6IHRydWUgfSk7CiAgdHJ5IHsKICAgIG1hdGVyaWFsaXplKHRtcCk7CiAgICB3cml0ZUZpbGVTeW5jKGpvaW4odG1wLCBDT01QTEVURV9NQVJLRVIpLCBgJHtuZXcgRGF0ZSgpLnRvSVNPU3RyaW5nKCl9XG5gKTsKICAgIHJlbmFtZVN5bmModG1wLCBkaXIpOwogIH0gY2F0Y2ggKGUpIHsKICAgIHJtU3luYyh0bXAsIHsgcmVjdXJzaXZlOiB0cnVlLCBmb3JjZTogdHJ1ZSB9KTsKICAgIGlmIChleGlzdHNTeW5jKGpvaW4oZGlyLCBDT01QTEVURV9NQVJLRVIpKSkgcmV0dXJuIGRpcjsgLy8gYSBjb25jdXJyZW50IGJ1aWxkZXIgd29uIHRoZSByZW5hbWUKICAgIHRocm93IGU7CiAgfQogIHJldHVybiBkaXI7Cn0KCi8qKiBEZWZhdWx0IGNvZGUgbWF0ZXJpYWxpemVyOiBgZ2l0IGFyY2hpdmUgPHNoYT4gfCB0YXIgLXhgLCBib3VuZGVkLiAqLwpleHBvcnQgZnVuY3Rpb24gZ2l0QXJjaGl2ZU1hdGVyaWFsaXplcihyZXBvRGlyLCBjb2RlU2hhLCB7IHRpbWVvdXRNcyA9IERFRkFVTFRfQ0hJTERfVElNRU9VVF9NUyB9ID0ge30pIHsKICByZXR1cm4gKGludG8pID0+IHsKICAgIGV4ZWNGaWxlU3luYygnc2gnLCBbJy1jJywgJ2dpdCAtQyAiJDEiIGFyY2hpdmUgLS1mb3JtYXQ9dGFyICIkMiIgfCB0YXIgLXggLUMgIiQzIicsICdzaCcsIHJlcG9EaXIsIGNvZGVTaGEsIGludG9dLCB7CiAgICAgIHN0ZGlvOiBbJ2lnbm9yZScsICdpZ25vcmUnLCAncGlwZSddLCB0aW1lb3V0OiB0aW1lb3V0TXMsCiAgICB9KTsKICB9Owp9CgovKioKICogVGhlIHBpbm5lZCBjb2RlIHNuYXBzaG90IGZvciBgY29kZVNoYWAsIGJ1aWx0IG9uIGZpcnN0IHVzZS4KICogQHBhcmFtIHt7am9ic0Rpcjogc3RyaW5nLCBjb2RlU2hhOiBzdHJpbmcsIHJlcG9EaXI/OiBzdHJpbmcsIG1hdGVyaWFsaXplPzogKGludG86IHN0cmluZykgPT4gdm9pZH19IG8KICogQHJldHVybnMge3N0cmluZ30gdGhlIHNuYXBzaG90IGRpcmVjdG9yeQogKi8KZXhwb3J0IGZ1bmN0aW9uIGVuc3VyZUNvZGVTbmFwc2hvdCh7IGpvYnNEaXIsIGNvZGVTaGEsIHJlcG9EaXIsIG1hdGVyaWFsaXplIH0pIHsKICBhc3NlcnRLZXkoY29kZVNoYSwgJ2NvZGVTaGEnKTsKICBjb25zdCBtYWtlID0gbWF0ZXJpYWxpemUgPz8gZ2l0QXJjaGl2ZU1hdGVyaWFsaXplcihyZXBvRGlyLCBjb2RlU2hhKTsKICBjb25zdCBkaXIgPSBqb2luKHNuYXBzaG90c1Jvb3Qoam9ic0RpciksICdjb2RlJywgY29kZVNoYSk7CiAgbWtkaXJTeW5jKGpvaW4oc25hcHNob3RzUm9vdChqb2JzRGlyKSwgJ2NvZGUnKSwgeyByZWN1cnNpdmU6IHRydWUgfSk7CiAgcmV0dXJuIGJ1aWxkT25jZShkaXIsIG1ha2UpOwp9CgovKiogRGVmYXVsdCBpbnN0YWxsZXI6IGBucG0gY2kgLS1pZ25vcmUtc2NyaXB0c2AgaW4gYSBkaXJlY3RvcnkgaG9sZGluZyBvbmx5IHRoZSBtYW5pZmVzdCBhbmQgbG9ja2ZpbGUuICovCmV4cG9ydCBmdW5jdGlvbiBucG1DaUluc3RhbGxlcih7IHRpbWVvdXRNcyA9IE5QTV9JTlNUQUxMX1RJTUVPVVRfTVMgfSA9IHt9KSB7CiAgcmV0dXJuIChpbnRvKSA9PiB7CiAgICBleGVjRmlsZVN5bmMoJ25wbScsIFsnY2knLCAnLS1pZ25vcmUtc2NyaXB0cycsICctLW5vLWF1ZGl0JywgJy0tbm8tZnVuZCddLCB7IGN3ZDogaW50bywgc3RkaW86IFsnaWdub3JlJywgJ2lnbm9yZScsICdwaXBlJ10sIHRpbWVvdXQ6IHRpbWVvdXRNcyB9KTsKICB9Owp9CgovKioKICogVGhlIGBub2RlX21vZHVsZXNgIHN0b3JlIGZvciB0aGUgbG9ja2ZpbGUgaW4gYHNvdXJjZURpcmAsIGJ1aWx0IG9uIGZpcnN0IHVzZS4KICogQHBhcmFtIHt7am9ic0Rpcjogc3RyaW5nLCBzb3VyY2VEaXI6IHN0cmluZywgaW5zdGFsbD86IChpbnRvOiBzdHJpbmcpID0+IHZvaWR9fSBvCiAqIEByZXR1cm5zIHt7a2V5OiBzdHJpbmcsIGRpcjogc3RyaW5nfX0KICovCmV4cG9ydCBmdW5jdGlvbiBlbnN1cmVOb2RlTW9kdWxlc1N0b3JlKHsgam9ic0Rpciwgc291cmNlRGlyLCBpbnN0YWxsID0gbnBtQ2lJbnN0YWxsZXIoKSB9KSB7CiAgY29uc3QgbG9jayA9IHJlYWRGaWxlU3luYyhqb2luKHNvdXJjZURpciwgJ3BhY2thZ2UtbG9jay5qc29uJyksICd1dGY4Jyk7CiAgY29uc3Qga2V5ID0gbG9ja2ZpbGVLZXkobG9jayk7CiAgY29uc3QgZGlyID0gam9pbihzbmFwc2hvdHNSb290KGpvYnNEaXIpLCAnbm9kZS1tb2R1bGVzJywga2V5KTsKICBta2RpclN5bmMoam9pbihzbmFwc2hvdHNSb290KGpvYnNEaXIpLCAnbm9kZS1tb2R1bGVzJyksIHsgcmVjdXJzaXZlOiB0cnVlIH0pOwogIGJ1aWxkT25jZShkaXIsIChpbnRvKSA9PiB7CiAgICBjb3B5RmlsZVN5bmMoam9pbihzb3VyY2VEaXIsICdwYWNrYWdlLmpzb24nKSwgam9pbihpbnRvLCAncGFja2FnZS5qc29uJykpOwogICAgY29weUZpbGVTeW5jKGpvaW4oc291cmNlRGlyLCAncGFja2FnZS1sb2NrLmpzb24nKSwgam9pbihpbnRvLCAncGFja2FnZS1sb2NrLmpzb24nKSk7CiAgICBpbnN0YWxsKGludG8pOwogIH0pOwogIHJldHVybiB7IGtleSwgZGlyIH07Cn0KCi8qKiBMaW5rIGEgc3RvcmUncyBgbm9kZV9tb2R1bGVzYCBpbnRvIGEgY29kZSBzbmFwc2hvdCAoaWRlbXBvdGVudCkuICovCmV4cG9ydCBmdW5jdGlvbiBsaW5rTm9kZU1vZHVsZXMoc25hcHNob3REaXIsIHN0b3JlRGlyKSB7CiAgY29uc3QgbGluayA9IGpvaW4oc25hcHNob3REaXIsICdub2RlX21vZHVsZXMnKTsKICBpZiAoZXhpc3RzU3luYyhsaW5rKSkgcmV0dXJuIGxpbms7CiAgc3ltbGlua1N5bmMoam9pbihzdG9yZURpciwgJ25vZGVfbW9kdWxlcycpLCBsaW5rLCAnZGlyJyk7CiAgcmV0dXJuIGxpbms7Cn0KCmZ1bmN0aW9uIGxpc3RTdG9yZXMoZGlyKSB7CiAgaWYgKCFleGlzdHNTeW5jKGRpcikpIHJldHVybiBbXTsKICByZXR1cm4gcmVhZGRpclN5bmMoZGlyKQogICAgLmZpbHRlcigobmFtZSkgPT4gS0VZX1JFLnRlc3QobmFtZSkgJiYgIW5hbWUuaW5jbHVkZXMoJy5idWlsZGluZy4nKSkKICAgIC5tYXAoKG5hbWUpID0+ICh7IGtleTogbmFtZSwgbXRpbWVNczogc3RhdFN5bmMoam9pbihkaXIsIG5hbWUpKS5tdGltZU1zIH0pKTsKfQoKLyoqCiAqIEV2aWN0IHNuYXBzaG90IHN0b3JlcyBubyBsaXZlIGpvYiByZWZlcmVuY2VzLCBrZWVwaW5nIGF0IG1vc3QgYGtlZXBgIHBlciBzdG9yZSB0eXBlLgogKiBAcGFyYW0ge3tqb2JzRGlyOiBzdHJpbmcsIHJlZmVyZW5jZWQ6IEl0ZXJhYmxlPHN0cmluZz4sIGtlZXA/OiBudW1iZXIsIGRyeVJ1bj86IGJvb2xlYW59fSBvIC0gYHJlZmVyZW5jZWRgCiAqICAgaXMgdGhlIHVuaW9uIG9mIGV2ZXJ5IG5vbi10ZXJtaW5hbCBqb2IncyBgc25hcHNob3RLZXlzYCAoYGNvZGU6PHNoYT5gLCBgbm9kZS1tb2R1bGVzOjxoYXNoPmApLgogKiBAcmV0dXJucyB7e2V2aWN0ZWQ6IHN0cmluZ1tdfX0KICovCmV4cG9ydCBmdW5jdGlvbiBldmljdFNuYXBzaG90cyh7IGpvYnNEaXIsIHJlZmVyZW5jZWQsIGtlZXAgPSBERUZBVUxUX1NOQVBTSE9UX0tFRVAsIGRyeVJ1biA9IGZhbHNlIH0pIHsKICBjb25zdCByZWZzID0gbmV3IFNldChyZWZlcmVuY2VkKTsKICBjb25zdCBldmljdGVkID0gW107CiAgZm9yIChjb25zdCBbc3ViLCByZWZdIG9mIFtbJ2NvZGUnLCBjb2RlUmVmXSwgWydub2RlLW1vZHVsZXMnLCBub2RlTW9kdWxlc1JlZl1dKSB7CiAgICBjb25zdCBkaXIgPSBqb2luKHNuYXBzaG90c1Jvb3Qoam9ic0RpciksIHN1Yik7CiAgICBjb25zdCBzdG9yZXMgPSBsaXN0U3RvcmVzKGRpcik7CiAgICBjb25zdCBoZWxkID0gbmV3IFNldChzdG9yZXMuZmlsdGVyKChzKSA9PiByZWZzLmhhcyhyZWYocy5rZXkpKSkubWFwKChzKSA9PiBzLmtleSkpOwogICAgZm9yIChjb25zdCBrZXkgb2Ygc2VsZWN0RXZpY3Rpb25zKHsgc3RvcmVzLCByZWZlcmVuY2VkOiBoZWxkLCBrZWVwIH0pKSB7CiAgICAgIGlmICghZHJ5UnVuKSBybVN5bmMoam9pbihkaXIsIGtleSksIHsgcmVjdXJzaXZlOiB0cnVlLCBmb3JjZTogdHJ1ZSB9KTsKICAgICAgZXZpY3RlZC5wdXNoKHJlZihrZXkpKTsKICAgIH0KICB9CiAgcmV0dXJuIHsgZXZpY3RlZCB9Owp9Cg==", "base64");
