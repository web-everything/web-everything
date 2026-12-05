// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as disk from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import * as subject from '../shared-smoke-identity.mjs';
import snapshotsSource from '../daemon-job-snapshots.mjs?raw';
import depsSource from '../daemon-rebuild/deps-job.mjs?raw';
import feedSource from '../../operations/needs-you-feed.mjs?raw';

const SHA = 'a'.repeat(40);
const MARKER = '2026-11-30T00:00:00.000Z\n';
const LOCK = '{}\n';
const PKG = '{"name":"fixture"}\n';
const hash = (bytes) => createHash('sha256').update(bytes).digest();
const KEY = hash(LOCK).toString('hex').slice(0, 16);
const PINS = {
  'scripts/lib/daemon-job-snapshots.mjs': 'd76d13de90035010ffe59924799cf6c07987371d',
  'scripts/lib/daemon-rebuild/deps-job.mjs': '14e4eca0f3f6cd3248046924d1d0d378eaba14f7',
  'scripts/operations/needs-you-feed.mjs': '676087b967a7ecfd5b1774be08439c017b1f226a',
};
const MENTIONS = [
  'scripts/conveyor/__tests__/health-watch-jobs.test.mjs',
  'scripts/lib/__tests__/daemon-deps-job.test.mjs',
  'scripts/lib/__tests__/store-no-vite.test.mjs',
  'scripts/operations/__tests__/needs-you-feed.test.mjs',
  'scripts/lib/shared-smoke-identity.mjs',
  'scripts/lib/__tests__/shared-smoke-identity.test.mjs',
];
let base;
beforeEach(() => { base = disk.mkdtempSync(join(disk.realpathSync(tmpdir()), 'smoke-fs-')); });
afterEach(() => { disk.rmSync(base, { recursive: true, force: true }); });

const missing = () => Object.assign(new Error('fixture absent'), { code: 'ENOENT' });
const pathBytes = (parent, name) => Buffer.concat([Buffer.from(parent), Buffer.from('/'), Buffer.from(name)]);
function put(path, contents = 'a\n', mode = 0o644) {
  disk.mkdirSync(dirname(String(path)), { recursive: true });
  disk.writeFileSync(path, contents);
  disk.chmodSync(path, mode);
}
function fixture(name = 'job', main = false) {
  const job = join(base, name), snapshot = join(job, '.snapshots/code', SHA);
  const store = join(job, '.snapshots/node-modules', KEY), deps = join(store, 'node_modules');
  disk.mkdirSync(snapshot, { recursive: true });
  disk.mkdirSync(deps, { recursive: true });
  for (const dir of [snapshot, store, deps]) disk.chmodSync(dir, 0o755);
  for (const dir of [snapshot, store]) {
    put(join(dir, '.snapshot-complete'), MARKER);
    put(join(dir, 'package-lock.json'), LOCK);
    put(join(dir, 'package.json'), PKG);
  }
  disk.symlinkSync(deps, join(snapshot, 'node_modules'));
  put(join(snapshot, 'x'));
  disk.mkdirSync(join(snapshot, 'd'), { mode: 0o755 });
  disk.symlinkSync('../x', join(snapshot, 'd/l'));
  put(join(deps, 'bin.js'), 'bin\n');
  if (main) {
    for (const [name, target] of [['skills', 'skills-src'], ['agent-memory', 'agent-memory-src']]) {
      disk.mkdirSync(join(snapshot, target));
      put(join(snapshot, target, 'x'));
      disk.mkdirSync(join(snapshot, '.claude'), { recursive: true });
      disk.symlinkSync(`../${target}`, join(snapshot, '.claude', name));
    }
    disk.mkdirSync(join(deps, '.bin'));
    disk.symlinkSync('../bin.js', join(deps, '.bin/tool'));
  }
  const f = { job, snapshot, store, deps };
  // No operation can reach host ancestors, live clones, HOME, git or a real node_modules.
  f.fs = new Proxy(disk, { get(target, method) {
    if (typeof target[method] !== 'function') return target[method];
    return (...args) => {
      // A symlink's target is stored text; only its destination is accessed.
      const p = method === 'symlinkSync' ? args[1] : args[0];
      if (typeof p === 'string' || Buffer.isBuffer(p)) {
        const s = String(p);
        if (!(s === base || s.startsWith(`${base}/`))) {
          if (method === 'lstatSync' && s.endsWith('/node_modules')) throw missing();
          throw new Error(`fixture port forbids host access: ${method}`);
        }
      }
      return target[method](...args);
    };
  } });
  return f;
}
function port(f, overrides) { return new Proxy(f.fs, { get: (fs, key) => overrides[key] ?? fs[key] }); }
function rawByteFixture() {
  const f = fixture(), backing = f.fs;
  // Present raw bytes at the injected FS boundary, using portable ASCII names on disk.
  // Neither the host filesystem nor its sandbox has to accept invalid UTF-8 paths.
  const names = new Map([[0xff, '.raw-ff'], [0xfe, '.raw-fe']]);
  const encode = (path) => Buffer.isBuffer(path)
    ? Buffer.concat([...path].map((byte) => names.has(byte) ? Buffer.from(names.get(byte)) : Buffer.from([byte])))
    : path;
  const decode = (name) => {
    for (const [byte, alias] of names) if (Buffer.from(name).equals(Buffer.from(alias))) return Buffer.from([byte]);
    return name;
  };
  f.fs = new Proxy(backing, { get(fs, method) {
    if (typeof fs[method] !== 'function') return fs[method];
    return (...args) => {
      args[0] = encode(args[0]);
      if (method === 'renameSync' || method === 'symlinkSync') args[1] = encode(args[1]);
      const result = fs[method](...args);
      if (method === 'readdirSync') return result.map(decode);
      if (method === 'readlinkSync') return decode(result);
      return result;
    };
  } });
  return f;
}
function run(f, overrides = {}, options = {}) {
  return subject.sharedSmokeFsIdentity({ snapshotDir: f.snapshot, fs: port(f, overrides), now: () => 0, ...options });
}
function good(r) { expect(r).toMatchObject({ ok: true }); expect(r.digest).toMatch(/^[a-f0-9]{64}$/); return r; }
function bad(r, reason, rel) {
  expect(r).toMatchObject({ ok: false, digest: null, reason });
  if (rel !== undefined) expect(r.rel).toBe(rel);
  expect(JSON.stringify(r)).not.toContain(base);
}
function afterRead(f, path, effect) {
  const fds = new Map(); let fired = false;
  return {
    openSync(p, ...args) { const fd = f.fs.openSync(p, ...args); fds.set(fd, String(p)); return fd; },
    closeSync(fd) {
      f.fs.closeSync(fd);
      if (!fired && fds.get(fd) === path) { fired = true; effect(); }
      fds.delete(fd);
    },
  };
}

// Independent R4 encoder: the complete fixture manifest is below, with no filesystem discovery.
function reference(code, deps) {
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
  const frame = (b) => Buffer.concat([u32(b.length), b]);
  const root = (kind, rows) => {
    const records = rows.map(([rel, type, mode, contents = '']) => {
      const payload = type === 'F' ? hash(contents) : Buffer.from(contents);
      return frame(Buffer.concat([kind, rel, type, u32(mode), payload].map((s) => frame(Buffer.isBuffer(s) ? s : Buffer.from(s)))));
    }).sort(Buffer.compare);
    return hash(Buffer.concat([Buffer.from(`smoke-shared-fs/1 ${kind === 'snapshot' ? 'code' : 'deps'}\0`), u32(rows.length), ...records]));
  };
  const c = root('snapshot', code), d = root('deps', deps);
  return { codeDigest: c.toString('hex'), depsDigest: d.toString('hex'), digest: hash(Buffer.concat([Buffer.from('smoke-shared-fs/1\0'), c, d])).toString('hex') };
}
const CODE_MANIFEST = [
  ['', 'D', 0o755], ['.snapshot-complete', 'M', 0], ['node_modules', 'E', 0],
  ['package-lock.json', 'F', 0o644, LOCK], ['package.json', 'F', 0o644, PKG],
  ['x', 'F', 0o644, 'a\n'], ['d', 'D', 0o755], ['d/l', 'L', 0, '../x'],
];
const DEPS_MANIFEST = [['', 'D', 0o755], ['bin.js', 'F', 0o644, 'bin\n']];

describe('closed-root identity', () => {
  // R10 explicitly accepts computed marker readers. Keep the observed difference
  // visible while pinning R3/R4 presence-only identity under the current ruling.
  for (const [name, expression] of [
    ['concatenated', '__dirname + "/.snapshot" + "-complete"'],
    ['template', '`${__dirname}/.snap${"shot"}-complete`'],
    ['escaped', '__dirname + "/.snap\\u0073hot-complete"'],
    ['encoded', '__dirname + "/" + Buffer.from("LnNuYXBzaG90LWNvbXBsZXRl", "base64").toString()'],
    ['discovered', '__dirname + "/" + require("node:fs").readdirSync(__dirname).find(n => n.startsWith(".snap"))'],
  ]) it(`r10-residual-computed-marker-reader:${name}`, () => {
    const a = fixture('a'), b = fixture('b');
    const source = `console.log(require("node:fs").readFileSync(${expression}, "utf8"));`;
    put(join(a.snapshot, 'probe.cjs'), source);
    put(join(b.snapshot, 'probe.cjs'), source);
    put(join(b.snapshot, '.snapshot-complete'), '2026-11-29T00:00:00.000Z\n');
    const output = (f) => {
      let value;
      runInNewContext(source, { __dirname: f.snapshot, Buffer,
        require(id) { expect(id).toBe('node:fs'); return f.fs; },
        console: { log(text) { value = text; } } });
      return value;
    };
    expect(output(a)).toBe(MARKER);
    expect(output(b)).toBe('2026-11-29T00:00:00.000Z\n');
    expect(good(run(a)).digest).toBe(good(run(b)).digest);
  });
  for (const marker of ['snapshot', 'store']) it(`r10-residual-cli-computed-marker-reader:${marker}`, () => {
    const a = fixture('a'), b = fixture('b');
    const relative = marker === 'store' ? '..' : `../../../code/${SHA}`;
    const source = `require("node:fs").readFileSync(__dirname + "/${relative}/.snapshot" + "-complete", "utf8")`;
    // Marker bytes outside the dependency walk have the same R10 residual risk.
    for (const f of [a, b]) put(join(f.deps, 'probe.cjs'), source);
    put(join(b[marker], '.snapshot-complete'), '2026-11-29T00:00:00.000Z\n');
    const output = (f) => runInNewContext(source, { __dirname: f.deps,
      require(id) { expect(id).toBe('node:fs'); return f.fs; } });
    expect(output(a)).toBe(MARKER);
    expect(output(b)).toBe('2026-11-29T00:00:00.000Z\n');
    const invoke = (f) => {
      let body;
      expect(subject.sharedSmokeIdentityCli(['--snapshot', f.snapshot], {
        fs: f.fs, now: () => 0, stdout(line) { body = JSON.parse(line); },
      })).toBe(0);
      return good(body);
    };
    const x = invoke(a), y = invoke(b);
    for (const key of ['digest', 'codeDigest', 'depsDigest']) expect(x[key]).toBe(y[key]);
  });
  it('main-shaped snapshot', () => {
    const r = run(fixture('job', true));
    expect(r.digest).toMatch(/^[a-f0-9]{64}$/);
    expect(r.ok).toBe(true);
  });
  it('equal content at two job roots', () => {
    const a = fixture('a', true), b = fixture('b', true);
    const x = good(run(a)), y = good(run(b));
    for (const key of ['digest', 'codeDigest', 'depsDigest']) expect(x[key]).toBe(y[key]);
    // R3/R4 bind marker presence only; build timestamps must not split identities.
    put(join(b.snapshot, '.snapshot-complete'), '2026-11-29T01:02:03.004Z\n');
    put(join(b.store, '.snapshot-complete'), '2025-01-02T03:04:05.006Z\n');
    const changed = good(run(b));
    for (const key of ['digest', 'codeDigest', 'depsDigest']) expect(x[key]).toBe(changed[key]);
  });
  it('ruled-default-caps', () => {
    expect(subject.SHARED_SMOKE_FS_RULES.caps).toEqual({ entries: 500000, bytes: 8 * 1024 ** 3, ms: 120000 });
  });
  it('store-package-json-mismatch', () => {
    const f = fixture(); put(join(f.store, 'package.json'), '{"type":"module"}\n');
    bad(run(f), 'store-package-mismatch');
  });
  it('snapshot-package-json-missing', () => {
    const f = fixture(); disk.unlinkSync(join(f.snapshot, 'package.json'));
    bad(run(f), 'package-missing');
  });
  for (const [file, reason] of [['package.json', 'store-package-mismatch'], ['package-lock.json', 'store-lock-mismatch']]) {
    it(`store-metadata-byte-equality:${file}`, () => {
      const f = fixture();
      put(join(f.store, file), disk.readFileSync(join(f.snapshot, file), 'utf8').trimEnd());
      bad(run(f), reason);
    });
    it(`store-${file}-changes-key-or-refuses`, () => {
      const f = fixture(); good(run(f));
      put(join(f.store, file), '{"changed":true}\n');
      bad(run(f), reason);
    });
  }
  it('matching-package-json-changes-key', () => {
    const f = fixture(), before = good(run(f));
    for (const root of [f.snapshot, f.store]) put(join(root, 'package.json'), '{"type":"module"}\n');
    expect(good(run(f)).digest).not.toBe(before.digest);
  });
  for (const kind of ['direct', 'symlink-entry', 'symlink-ancestor']) it(`cli-main-module:${kind}`, () => {
    let entry = fileURLToPath(new URL('../shared-smoke-identity.mjs', import.meta.url));
    if (kind === 'symlink-entry') {
      disk.symlinkSync(entry, join(base, 'identity.mjs')); entry = join(base, 'identity.mjs');
    }
    if (kind === 'symlink-ancestor') {
      disk.symlinkSync(dirname(entry), join(base, 'lib')); entry = join(base, 'lib/shared-smoke-identity.mjs');
    }
    const invoke = (args) => {
      const result = spawnSync(process.execPath, [entry, ...args], { encoding: 'utf8', timeout: 10000 });
      expect(result.error).toBeUndefined();
      return { status: result.status, body: JSON.parse(result.stdout) };
    };
    expect(invoke([])).toMatchObject({ status: 2, body: { ok: false, reason: 'arguments' } });
    const f = fixture();
    expect(invoke(['--snapshot', f.snapshot])).toMatchObject({ status: 0, body: { ok: true } });
    disk.unlinkSync(join(f.snapshot, '.snapshot-complete'));
    expect(invoke(['--snapshot', f.snapshot])).toMatchObject({ status: 3, body: { ok: false, reason: 'marker-missing' } });
  });
  it('digest-vector-fixed', () => {
    const expected = reference(CODE_MANIFEST, DEPS_MANIFEST);
    expect(expected).toEqual(FIXED_VECTOR);
    const r = good(run(fixture()));
    expect(r).toMatchObject(expected);
    expect(r.entries).toBe(10);
    expect(r.bytes).toBe(Buffer.byteLength(LOCK + PKG + 'a\n' + 'bin\n'));
  });
  it('enumeration-order-independent', () => {
    const f = fixture('job', true), expected = good(run(f));
    for (let seed = 1; seed <= 5; seed++) {
      let state = seed;
      const shuffled = { readdirSync(...args) {
        const a = f.fs.readdirSync(...args);
        for (let i = a.length - 1; i > 0; i--) {
          state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
          const j = state % (i + 1); [a[i], a[j]] = [a[j], a[i]];
        }
        return a;
      } };
      expect(run(f, shuffled)).toEqual(expected);
      put(join(f.snapshot, 'a-fault'));
      disk.linkSync(join(f.snapshot, 'a-fault'), join(base, 'outside'));
      disk.symlinkSync('/outside', join(f.snapshot, 'z-fault'));
      bad(run(f, shuffled), 'hardlink', 'a-fault');
      for (const p of [join(f.snapshot, 'a-fault'), join(base, 'outside'), join(f.snapshot, 'z-fault')]) disk.unlinkSync(p);
    }
  });
  for (const [name, mutate] of [
    ['snapshot-byte-changes-key', (f) => put(join(f.snapshot, 'x'), 'b\n')],
    ['store-byte-changes-key', (f) => put(join(f.deps, 'bin.js'), 'changed')],
    ['mode-flip-changes-key', (f) => disk.chmodSync(join(f.snapshot, 'x'), 0o755)],
    ['store-mode-flip-changes-key', (f) => disk.chmodSync(join(f.deps, 'bin.js'), 0o755)],
    ['dir-mode-changes-key', (f) => disk.chmodSync(join(f.snapshot, 'd'), 0o700)],
    ['rename-permutation-changes-key', (f) => { const a = join(f.snapshot, 'x'), b = join(f.snapshot, 'y'); disk.renameSync(a, `${a}~`); disk.renameSync(b, a); disk.renameSync(`${a}~`, b); }],
    ['bin-retarget-changes-key', (f) => { disk.unlinkSync(join(f.deps, '.bin/tool')); disk.symlinkSync('../other.js', join(f.deps, '.bin/tool')); }],
    ['vite-file-changes-key', (f) => put(join(f.deps, '.vite/x.mjs'), 'cache')],
    ['empty-dir-changes-key', (f) => disk.mkdirSync(join(f.deps, 'empty'))],
  ]) it(name, () => {
    const f = fixture('job', true);
    put(join(f.snapshot, 'y'), 'second'); put(join(f.deps, 'other.js'), 'other');
    const before = good(run(f)); mutate(f);
    expect(good(run(f)).digest).not.toBe(before.digest);
  });
  it('name-bytes-raw', () => {
    const f = rawByteFixture(), a = pathBytes(f.snapshot, [0xff]), b = pathBytes(f.snapshot, [0xfe]);
    f.fs.writeFileSync(a, 'raw'); f.fs.chmodSync(a, 0o644);
    const before = good(run(f));
    expect(before).toMatchObject(reference([...CODE_MANIFEST, [Buffer.from([0xff]), 'F', 0o644, 'raw']], DEPS_MANIFEST));
    f.fs.renameSync(a, b);
    expect(good(run(f)).digest).not.toBe(before.digest);
  });
  it('link-text-bytes-raw', () => {
    const f = rawByteFixture(), target = pathBytes(f.snapshot, [0xff]), other = pathBytes(f.snapshot, [0xfe]);
    f.fs.writeFileSync(target, 'raw'); f.fs.chmodSync(target, 0o644);
    f.fs.writeFileSync(other, 'raw'); f.fs.chmodSync(other, 0o644);
    const l = join(f.snapshot, 'raw-link'); f.fs.symlinkSync(Buffer.from([0xff]), l);
    const before = good(run(f));
    expect(before).toMatchObject(reference([...CODE_MANIFEST,
      [Buffer.from([0xff]), 'F', 0o644, 'raw'], [Buffer.from([0xfe]), 'F', 0o644, 'raw'],
      ['raw-link', 'L', 0, Buffer.from([0xff])],
    ], DEPS_MANIFEST));
    f.fs.unlinkSync(l); f.fs.symlinkSync(Buffer.from([0xfe]), l);
    expect(good(run(f)).digest).not.toBe(before.digest);
  });
  for (const [name, reason, effect] of [
    ['already-read-file-mutated-before-walk-end-null', 'changed-during-walk', (f) => disk.appendFileSync(join(f.snapshot, 'x'), '!')],
    ['snapshot-root-entry-added-null', 'changed-during-walk', (f) => put(join(f.snapshot, 'new'))],
    ['deps-root-entry-added-null', 'changed-during-walk', (f) => put(join(f.deps, 'new'))],
    ['store-fifth-entry-added-null', 'changed-during-walk', (f) => put(join(f.store, 'new'))],
    ['hardlink-write-after-read-null', 'changed-during-walk', (f) => { disk.linkSync(join(f.snapshot, 'x'), join(base, 'outside')); disk.appendFileSync(join(base, 'outside'), '!'); }],
    ['bin-swap-after-validation-null', 'changed-during-walk', (f) => { disk.unlinkSync(join(f.deps, '.bin/tool')); disk.symlinkSync('../other.js', join(f.deps, '.bin/tool')); }],
    ['edge-swap-after-validation-null', 'changed-during-walk', (f) => { disk.unlinkSync(join(f.snapshot, 'node_modules')); disk.symlinkSync(base, join(f.snapshot, 'node_modules')); }],
    ['root-rename-null', 'changed-during-walk', (f) => { disk.renameSync(f.snapshot, `${f.snapshot}-old`); disk.mkdirSync(f.snapshot); }],
    ['phase-c-entry-enoent', 'changed-during-walk', (f) => disk.unlinkSync(join(f.snapshot, 'x'))],
    ['store-metadata-recheck', 'changed-during-walk', (f) => put(join(f.store, '.snapshot-complete'), MARKER)],
    ['ancestor-added-during-walk-null', 'ancestor-node-modules', (f) => disk.mkdirSync(join(f.job, 'node_modules'))],
  ]) it(name, () => {
    const f = fixture('job', true); put(join(f.deps, 'other.js'), 'other');
    bad(run(f, afterRead(f, join(f.deps, 'other.js'), () => effect(f))), reason);
  });
  it('file-mutated-after-final-check-before-return', () => {
    const f = fixture(), expected = good(run(f)); let looks = 0;
    const r = run(f, { lstatSync(p, ...args) {
      const s = f.fs.lstatSync(p, ...args);
      if (String(p) === join(f.snapshot, 'x') && ++looks === 2) disk.appendFileSync(p, '!');
      return s;
    } });
    expect(r).toEqual(expected);
    expect(disk.readFileSync(join(f.snapshot, 'x'), 'utf8')).toBe('a\n!');
  });
  it('hardlink-present-null', () => { const f = fixture(); disk.linkSync(join(f.snapshot, 'x'), join(base, 'outside')); bad(run(f), 'hardlink', 'x'); });
  it('fd-path-mismatch-null', () => {
    const f = fixture(); bad(run(f, { fstatSync(fd, opts) { const s = f.fs.fstatSync(fd, opts); return { ...s, ino: s.ino + 1n }; } }), 'changed-during-walk');
  });
  for (const flag of ['O_NOFOLLOW', 'O_NONBLOCK']) it(`read-open-flag:${flag}`, () => {
    const f = fixture(); let opens = 0;
    good(run(f, { openSync(p, flags, ...args) {
      opens++;
      expect(flags & disk.constants[flag]).toBe(disk.constants[flag]);
      return f.fs.openSync(p, flags, ...args);
    } }));
    expect(opens).toBeGreaterThan(0);
  });
  for (const at of ['pre', 'post']) it(`read-fstat-${at}-backstop-disabled`, () => {
    const f = fixture(); let fdTarget, stats = 0, reads = 0;
    bad(run(f, {
      openSync(p, ...args) { const fd = f.fs.openSync(p, ...args); if (String(p) === join(f.snapshot, 'x')) fdTarget = fd; return fd; },
      fstatSync(fd, ...args) {
        const s = f.fs.fstatSync(fd, ...args);
        return fd === fdTarget && ++stats === (at === 'pre' ? 1 : 2) ? { ...s, ino: s.ino + 1n } : s;
      },
      readSync(fd, ...args) { if (fd === fdTarget) reads++; return f.fs.readSync(fd, ...args); },
    }), 'changed-during-walk', 'x');
    if (at === 'pre') expect(reads).toBe(0);
    else expect(reads).toBeGreaterThan(0);
  });
  it('store-realpath-early-refusal-backstop-disabled', () => {
    const f = fixture(); let calls = 0;
    bad(run(f, { realpathSync(p, ...args) {
      if (String(p) === f.store && ++calls === 1) return Buffer.from(`${f.store}-alias`);
      return f.fs.realpathSync(p, ...args);
    } }), 'store-shape');
  });
  it('ancestors-pre-walk-backstop-disabled', () => {
    const f = fixture(); let walking = false;
    bad(run(f, {
      readdirSync(p, ...args) { if (String(p) === f.snapshot) walking = true; return f.fs.readdirSync(p, ...args); },
      lstatSync(p, ...args) {
        if (!walking && String(p) === join(f.job, 'node_modules')) return f.fs.lstatSync(f.snapshot, ...args);
        return f.fs.lstatSync(p, ...args);
      },
    }), 'ancestor-node-modules');
    expect(walking).toBe(false);
  });
  it('file-grew-null', () => {
    const f = fixture(); let target;
    bad(run(f, {
      openSync(p, ...args) { const fd = f.fs.openSync(p, ...args); if (String(p) === join(f.snapshot, 'x')) target = fd; return fd; },
      readSync(fd, buf, offset, length, pos) { if (fd === target) { buf.fill(97, offset, offset + length); return length; } return f.fs.readSync(fd, buf, offset, length, pos); },
    }), 'changed-during-walk', 'x');
  });
  it('marker-readers-pinned', () => {
    expect(subject.SHARED_SMOKE_MARKER_READERS).toEqual({ consumers: PINS, mentionOnly: MENTIONS });
    expect(Object.isFrozen(subject.SHARED_SMOKE_MARKER_READERS)).toBe(true);
    expect(Object.isFrozen(subject.SHARED_SMOKE_MARKER_READERS.consumers)).toBe(true);
    expect(Object.isFrozen(subject.SHARED_SMOKE_MARKER_READERS.mentionOnly)).toBe(true);
    expect(Object.isFrozen(subject.SHARED_SMOKE_FS_RULES)).toBe(true);
  });
  it('marker-pin-matches-feed-blob', () => {
    // Vite supplies source as data; the test's filesystem reads stay inside the injected checkout.
    const root = join(base, 'checkout');
    const sources = {
      'scripts/lib/daemon-job-snapshots.mjs': snapshotsSource,
      'scripts/lib/daemon-rebuild/deps-job.mjs': depsSource,
      'scripts/operations/needs-you-feed.mjs': feedSource,
    };
    for (const key of Object.keys(PINS)) {
      put(join(root, key), sources[key]);
      const bytes = disk.readFileSync(join(root, key));
      const oid = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
      expect(oid, key).toBe(PINS[key]);
      expect(oid, key).toBe(subject.SHARED_SMOKE_MARKER_READERS.consumers[key]);
    }
  });
  it('marker-consumer-oid-drift-null', () => { const f = fixture(); put(join(f.snapshot, Object.keys(PINS)[0]), PINNED_CONSUMER.subarray(1)); bad(run(f), 'marker-consumer-drift'); });
  it('marker-consumer-disk-drift-null', () => {
    const f = fixture(), p = join(f.snapshot, Object.keys(PINS)[0]); put(p, PINNED_CONSUMER);
    good(run(f)); let target;
    bad(run(f, {
      openSync(path, ...args) { const fd = f.fs.openSync(path, ...args); if (String(path) === p) target = fd; return fd; },
      readSync(fd, buf, offset, length, position) {
        const n = f.fs.readSync(fd, buf, offset, length, position);
        if (fd === target && n && position === 0) buf[offset] ^= 1;
        return n;
      },
    }), 'marker-consumer-drift');
  });
  it('marker-reader-unlisted-null', () => {
    const f = fixture(); put(join(f.snapshot, 'unlisted'), `${'x'.repeat(65530)}snapshot-complete`);
    bad(run(f), 'marker-reader-unlisted', 'unlisted');
  });
  it('marker-in-deps-null', () => { const f = fixture(); put(join(f.deps, 'unlisted'), 'snapshot-complete'); bad(run(f), 'marker-reader-unlisted', 'unlisted'); });
  it('mention-only-accepted', () => { const f = fixture(); for (const p of MENTIONS) put(join(f.snapshot, p), 'snapshot-complete'); good(run(f)); });
  for (const rel of MENTIONS) it(`mention-only-in-deps-refused:${rel}`, () => {
    const f = fixture(); put(join(f.deps, rel), 'snapshot-complete');
    bad(run(f), 'marker-reader-unlisted', rel);
  });
  for (const root of ['snapshot', 'store']) it(`marker-calendar-invalid:${root}`, () => {
    const f = fixture(); put(join(f[root], '.snapshot-complete'), '2026-02-30T00:00:00.000Z\n');
    bad(run(f), root === 'snapshot' ? 'marker-shape' : 'store-marker-shape');
  });
  for (const type of ['link', 'directory']) it(`marker-consumer-not-file-null:${type}`, () => {
    const f = fixture(), p = join(f.snapshot, Object.keys(PINS)[0]); disk.mkdirSync(dirname(p), { recursive: true });
    if (type === 'link') disk.symlinkSync('../../x', p); else disk.mkdirSync(p);
    bad(run(f), 'marker-consumer-drift');
  });
  for (const shape of ['no-newline', 'extra-byte', 'hardlink', 'link', 'directory']) it(`marker-shape:${shape}`, () => {
    const f = fixture(), p = join(f.snapshot, '.snapshot-complete');
    disk.unlinkSync(p);
    if (shape === 'link') disk.symlinkSync('x', p);
    else if (shape === 'directory') disk.mkdirSync(p);
    else { put(p, shape === 'no-newline' ? MARKER.trimEnd() : shape === 'extra-byte' ? `${MARKER}!` : MARKER); if (shape === 'hardlink') disk.linkSync(p, join(base, 'outside')); }
    bad(run(f), 'marker-shape');
  });
  for (const [name, reason, mutate] of [
    ['marker-missing', 'marker-missing', (f) => disk.unlinkSync(join(f.snapshot, '.snapshot-complete'))],
    ['store-marker-shape', 'store-marker-shape', (f) => put(join(f.store, '.snapshot-complete'), 'bad')],
    ['store-shape', 'store-shape', (f) => put(join(f.store, 'fifth'))],
    ['store-lock-mismatch', 'store-lock-mismatch', (f) => put(join(f.store, 'package-lock.json'), '{}!')],
    ['lock-utf8', 'lock-utf8', (f) => put(join(f.snapshot, 'package-lock.json'), Buffer.from([0xff]))],
    ['lock-missing', 'lock-missing', (f) => disk.unlinkSync(join(f.snapshot, 'package-lock.json'))],
    ['edge-missing', 'edge-missing', (f) => disk.unlinkSync(join(f.snapshot, 'node_modules'))],
    ['phase-a-marker-enoent', 'marker-missing', (f) => disk.unlinkSync(join(f.snapshot, '.snapshot-complete'))],
    ['two-faults-first-wins', 'marker-missing', (f) => { disk.unlinkSync(join(f.snapshot, '.snapshot-complete')); disk.symlinkSync('/outside', join(f.snapshot, 'bad')); }],
  ]) it(name, () => { const f = fixture(); mutate(f); bad(run(f), reason); });
  for (const [name, root, text, reason] of [
    ['link-absolute', 'snapshot', '/outside', 'link-absolute'],
    ['link-hop', 'snapshot', 'd/l', 'link-hop'],
    ['link-escape', 'snapshot', '../../outside', 'link-escape'],
    ['link-special-target:marker', 'snapshot', '.snapshot-complete', 'link-special-target'],
    ['link-special-target:edge', 'snapshot', 'node_modules/bin.js', 'link-special-target'],
    ['link-dangling', 'snapshot', 'absent', 'link-dangling'],
    ['phase-b-dangling-link', 'snapshot', 'absent', 'link-dangling'],
    ['link-place', 'deps', 'bin.js', 'link-place'],
    ['bin-target-type', 'deps', '../dir', 'bin-target-type'],
  ]) it(name, () => {
    const f = fixture(); let p = join(f[root], 'bad');
    if (reason === 'bin-target-type') { disk.mkdirSync(join(f.deps, '.bin')); disk.mkdirSync(join(f.deps, 'dir')); p = join(f.deps, '.bin/bad'); }
    disk.symlinkSync(text, p); bad(run(f), reason);
  });
  it('link-nondirectory-component-null', () => {
    [
      ['snapshot', 'x/../x'],
      ['snapshot', 'x/.'],
      ['snapshot', 'x/'],
      ['deps', '../bin.js/../bin.js'],
      ['deps', '../bin.js/.'],
      ['deps', '../bin.js/'],
    ].forEach(([kind, target], index) => {
      const f = fixture(`nondirectory-${index}`, true);
      const root = kind === 'snapshot' ? f.snapshot : f.deps;
      const rel = kind === 'snapshot' ? 'invalid-link' : '.bin/invalid-link';
      const link = join(root, rel);
      disk.symlinkSync(target, link);
      expect(() => f.fs.statSync(link)).toThrow(/ENOTDIR/);
      bad(run(f), 'link-dangling', rel);
    });
  });
  for (const kind of ['wrong-key', 'relative-copy', 'directory']) it(`edge-target:${kind}`, () => {
    const f = fixture(), p = join(f.snapshot, 'node_modules'); disk.unlinkSync(p);
    if (kind === 'directory') disk.mkdirSync(p);
    else { const target = join(f.job, kind === 'wrong-key' ? '.snapshots/node-modules/wrong/node_modules' : 'copy'); disk.mkdirSync(target, { recursive: true }); disk.symlinkSync(kind === 'relative-copy' ? `../../../copy` : target, p); }
    bad(run(f), 'edge-target');
  });
  for (const kind of ['relative', 'symlink-ancestor', 'bad-sha', 'root-link']) it(`root-shape:${kind}`, () => {
    const f = fixture(); let path = f.snapshot;
    if (kind === 'relative') path = 'relative/.snapshots/code/' + SHA;
    if (kind === 'bad-sha') { path += 'z'; disk.renameSync(f.snapshot, path); }
    if (kind === 'root-link') { disk.renameSync(path, `${path}-real`); disk.symlinkSync(`${path}-real`, path); }
    if (kind === 'symlink-ancestor') { disk.symlinkSync(f.job, join(base, 'alias')); path = join(base, 'alias/.snapshots/code', SHA); }
    bad(run(f, {}, { snapshotDir: path }), 'root-shape');
  });
  for (const [name, mode] of [['entry-type-fifo', 0o010000], ['entry-type-socket', 0o140000], ['entry-type-device:char', 0o020000], ['entry-type-device:block', 0o060000], ['special-bits-setuid-file', 0o104644]]) it(name, () => {
    const f = fixture(); bad(run(f, { lstatSync(p, ...args) { const s = f.fs.lstatSync(p, ...args); return String(p) === join(f.snapshot, 'x') ? { ...s, mode: BigInt(mode) } : s; } }), name.startsWith('special') ? 'special-bits' : 'entry-type');
  });
  for (const [name, mode] of [['special-bits-setgid-dir', 0o2755], ['special-bits-sticky-dir', 0o1755]]) it(name, () => {
    const f = fixture();
    bad(run(f, { lstatSync(p, ...args) {
      const s = f.fs.lstatSync(p, ...args);
      return String(p) === join(f.snapshot, 'd') ? { ...s, mode: 0o040000n | BigInt(mode) } : s;
    } }), 'special-bits');
  });
  it('entry-type-real-fifo', () => {
    const f = fixture(), path = join(f.snapshot, 'fifo');
    const result = spawnSync('mkfifo', [path], { encoding: 'utf8', timeout: 10000 });
    expect(result.error).toBeUndefined(); expect(result.status).toBe(0);
    expect(disk.lstatSync(path).isFIFO()).toBe(true);
    bad(run(f), 'entry-type', 'fifo');
  });
  for (const mode of [0o2755, 0o1755]) it(`special-bits-real-directory:${mode.toString(8)}`, (context) => {
    const f = fixture(), path = join(f.snapshot, 'd'); disk.chmodSync(path, mode);
    if ((disk.lstatSync(path).mode & 0o7000) !== (mode & 0o7000)) {
      console.warn(`Host strips chmod(${mode.toString(8)}); real special-bit proof requires a supporting filesystem.`);
      context.skip();
    }
    expect(disk.lstatSync(path).mode & 0o7777).toBe(mode);
    bad(run(f), 'special-bits', 'd');
  });
  for (const name of ['phase-b-entry-enoent', 'vanished']) it(name, () => {
    const f = fixture(); let once = false;
    bad(run(f, { readdirSync(p, ...args) { const names = f.fs.readdirSync(p, ...args); if (!once && String(p) === f.snapshot) { once = true; disk.unlinkSync(join(f.snapshot, 'x')); } return names; } }), 'vanished', 'x');
  });
  it('phase-d-root-replaced', () => {
    const f = fixture(); let roots = 0;
    bad(run(f, { realpathSync(p, ...args) { const resolved = f.fs.realpathSync(p, ...args); return String(p) === f.snapshot && ++roots === 2 ? Buffer.from(`${f.snapshot}-moved`) : resolved; } }), 'root-moved');
  });
  it('oversized-marker', () => {
    const f = fixture(); put(join(f.snapshot, '.snapshot-complete'), 'x'.repeat(26));
    bad(run(f, { openSync() { throw new Error('must refuse before read'); } }), 'marker-shape');
  });
  it('metadata-change-between-check-and-walk', () => {
    const f = fixture(); let fired = false;
    bad(run(f, { readdirSync(p, ...args) { const a = f.fs.readdirSync(p, ...args); if (String(p) === f.snapshot && !fired) { fired = true; put(join(f.store, 'package-lock.json'), 'new'); } return a; } }), 'changed-during-walk');
  });
  for (const where of ['snapshot-directory', 'snapshot-link', 'store-directory']) it(`ancestor-node-modules:${where}`, () => {
    const f = fixture(); const p = join(where === 'store-directory' ? dirname(f.store) : f.job, 'node_modules');
    if (where === 'snapshot-link') disk.symlinkSync(base, p); else disk.mkdirSync(p);
    bad(run(f), 'ancestor-node-modules');
  });
  for (const where of ['file', 'directory', 'ancestor']) it(`unreadable:${where}`, () => {
    const f = fixture(), p = where === 'file' ? join(f.snapshot, 'x') : where === 'directory' ? join(f.snapshot, 'd') : join(f.job, 'node_modules');
    bad(run(f, { lstatSync(path, ...args) { if (String(path) === p) throw Object.assign(new Error('fixture denied'), { code: 'EACCES' }); return f.fs.lstatSync(path, ...args); } }), 'unreadable');
  });
  it('internal', () => { const f = fixture(); bad(run(f, { lstatSync() { throw new Error('not an errno'); } }), 'internal'); });
  it('cap-entries', () => { const f = fixture(); good(run(f, {}, { caps: { entries: 10 } })); bad(run(f, {}, { caps: { entries: 9 } }), 'cap-entries'); });
  it('unknown-caps-key-refused', () => { bad(run(fixture(), {}, { caps: { unknown: 1 } }), 'arguments'); });
  it('cap-bytes', () => {
    const f = fixture(), budget = Buffer.byteLength(LOCK + PKG + LOCK + PKG + MARKER + MARKER + 'a\n' + 'bin\n');
    good(run(f, {}, { caps: { bytes: budget } })); bad(run(f, {}, { caps: { bytes: budget - 1 } }), 'cap-bytes');
  });
  it('cap-time', () => {
    const f = fixture(); let calls = 0;
    good(run(f, {}, { now: () => { calls++; return 0; } }));
    const total = calls; let index = 0;
    good(run(f, {}, { caps: { ms: 1 }, now: () => ++index === total ? 1 : 0 }));
    index = 0; bad(run(f, {}, { caps: { ms: 1 }, now: () => ++index === total ? 2 : 0 }), 'cap-time');
  });
  it('oversized-file-before-read', () => {
    const f = fixture(); bad(run(f, {
      lstatSync(p, ...args) { const s = f.fs.lstatSync(p, ...args); return String(p) === join(f.snapshot, 'x') ? { ...s, size: 9000000000n } : s; },
      openSync(p, ...args) { if (String(p) === join(f.snapshot, 'x')) throw new Error('size must be checked before open'); return f.fs.openSync(p, ...args); },
    }), 'cap-bytes', 'x');
  });
  it('cli-exit-codes', () => {
    const f = fixture();
    const invoke = (args) => { const lines = []; const code = subject.sharedSmokeIdentityCli(args, { fs: f.fs, now: () => 0, stdout: (line) => lines.push(line) }); expect(lines).toHaveLength(1); expect(lines[0]).not.toContain(base); return { code, body: JSON.parse(lines[0]) }; };
    expect(invoke(['--snapshot', f.snapshot])).toMatchObject({ code: 0, body: { ok: true, ms: 0 } });
    disk.unlinkSync(join(f.snapshot, '.snapshot-complete'));
    expect(invoke(['--snapshot', f.snapshot])).toMatchObject({ code: 3, body: { ok: false, reason: 'marker-missing' } });
    for (const args of [[], ['--snapshot'], ['--other', f.snapshot], ['--snapshot', f.snapshot, 'extra']]) expect(invoke(args)).toMatchObject({ code: 2, body: { ok: false, reason: 'arguments' } });
  });
  it('no-production-importer', () => {
    const result = spawnSync('git', ['grep', '-l', '-F', 'shared-smoke-identity.mjs', '--', '*.mjs', '*.js', '*.ts', '*.cjs', '*.mts', '*.cts'], {
      cwd: fileURLToPath(new URL('../../../', import.meta.url)), encoding: 'utf8', timeout: 10000, maxBuffer: 1024 * 1024,
    });
    expect(result.error).toBeUndefined(); expect(result.status).toBe(0);
    const production = result.stdout.trim().split('\n').filter((path) =>
      path !== 'scripts/lib/shared-smoke-identity.mjs' && !path.includes('/__tests__/') && !/\.(test|spec)\.[cm]?[jt]s$/.test(path));
    expect(production).toEqual([]);
  });
});

// Fixed bytes of the c0772c1953 consumer, embedded to avoid reading any checkout in tests.
const PINNED_CONSUMER = Buffer.from('LyoqCiAqIEBmaWxlIHNjcmlwdHMvbGliL2RhZW1vbi1qb2Itc25hcHNob3RzLm1qcwogKiBAZGVzY3JpcHRpb24gUElOTkVEIENPREUgRk9SIFJFQUQtT05MWSBKT0JTICgjNDEyNSwgc3RhdHV0ZSBgI2RhZW1vbi1qb2JzYCk6IGEgYHJlYWRvbmx5LXRyZWVgIGpvYiBydW5zIGZyb20KICogICBhIHNuYXBzaG90IG9mIG9uZSBjb21taXQsIHNvIGEgY2xvbmUgcmVidWlsZCBtaWQtam9iIG5ldmVyIGNoYW5nZXMgdGhlIGNvZGUgdW5kZXIgaXQuCiAqCiAqICAgYDxqb2JzRGlyPi8uc25hcHNob3RzL2NvZGUvPGNvZGVTaGE+L2AgICAgICAgICAg4oCUIGBnaXQgYXJjaGl2ZWAgb2YgdGhlIGNvbW1pdCwgZXh0cmFjdGVkIG9uY2UKICogICBgPGpvYnNEaXI+Ly5zbmFwc2hvdHMvbm9kZS1tb2R1bGVzLzxsb2NrSGFzaD4vYCDigJQgYSBgbm9kZV9tb2R1bGVzYCBzdG9yZSwga2V5ZWQgYnkgdGhlIExPQ0tGSUxFIGhhc2gsIG5vdAogKiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgdGhlIGNvbW1pdCAocmF0aWZ5IHJlZC10ZWFtIGZpbmRpbmcgMzogbW9zdCBjb21taXRzIGRvCiAqICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICBub3QgY2hhbmdlIGRlcGVuZGVuY2llcywgc28gYSBwZXItY29tbWl0IGluc3RhbGwgd291bGQKICogICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIHJlLWRvd25sb2FkIHRoZSB3b3JsZCBvbiBldmVyeSBzbmFwc2hvdCkKICoKICogICBBIHNuYXBzaG90IGxpbmtzIHRoZSBtYXRjaGluZyBzdG9yZSBpbiBhcyBgbm9kZV9tb2R1bGVzYC4gQm90aCBhcmUgYnVpbHQgaW4gYSB0ZW1wIGRpcmVjdG9yeSBhbmQgcmVuYW1lZAogKiAgIGludG8gcGxhY2UsIHNvIGEgaGFsZi1idWlsdCBzbmFwc2hvdCBpcyBuZXZlciB1c2VkLiB7QGxpbmsgZXZpY3RTbmFwc2hvdHN9IHJlbW92ZXMgYW55IHN0b3JlIG5vIGxpdmUgam9iCiAqICAgcmVmZXJlbmNlcywga2VlcGluZyBhdCBtb3N0IDIgKGBkYWVtb24tam9icy5tanMjc2VsZWN0RXZpY3Rpb25zYCkuCiAqCiAqICAgRXZlcnkgcmVhbCBjaGlsZCBjYWxsIChgZ2l0IGFyY2hpdmUgfCB0YXJgLCBgbnBtIGNpYCkgaXMgYm91bmRlZCBhbmQgaW5qZWN0YWJsZSBmb3IgdGVzdHMuCiAqLwoKaW1wb3J0IHsgY3JlYXRlSGFzaCB9IGZyb20gJ25vZGU6Y3J5cHRvJzsKaW1wb3J0IHsgZXhlY0ZpbGVTeW5jIH0gZnJvbSAnbm9kZTpjaGlsZF9wcm9jZXNzJzsKaW1wb3J0IHsgY29weUZpbGVTeW5jLCBleGlzdHNTeW5jLCBta2RpclN5bmMsIHJlYWRkaXJTeW5jLCByZWFkRmlsZVN5bmMsIHJlbmFtZVN5bmMsIHJtU3luYywgc3RhdFN5bmMsIHN5bWxpbmtTeW5jLCB3cml0ZUZpbGVTeW5jIH0gZnJvbSAnbm9kZTpmcyc7CmltcG9ydCB7IGpvaW4gfSBmcm9tICdub2RlOnBhdGgnOwoKaW1wb3J0IHsgREVGQVVMVF9DSElMRF9USU1FT1VUX01TLCBOUE1fSU5TVEFMTF9USU1FT1VUX01TIH0gZnJvbSAnLi9ib3VuZGVkLWNoaWxkLm1qcyc7CmltcG9ydCB7IERFRkFVTFRfU05BUFNIT1RfS0VFUCwgc2VsZWN0RXZpY3Rpb25zIH0gZnJvbSAnLi9kYWVtb24tam9icy5tanMnOwoKY29uc3QgQ09NUExFVEVfTUFSS0VSID0gJy5zbmFwc2hvdC1jb21wbGV0ZSc7CmNvbnN0IEtFWV9SRSA9IC9eW0EtWmEtejAtOV1bQS1aYS16MC05Ll8tXXswLDEyN30kLzsKCi8qKiBgPGpvYnNEaXI+Ly5zbmFwc2hvdHNgIOKAlCBkb3QtbmFtZWQgc28gdGhlIHJ1biBzdG9yZSdzIGAqLmpzb25gIGxpc3RpbmcgbmV2ZXIgc2VlcyBpdC4gKi8KZXhwb3J0IGZ1bmN0aW9uIHNuYXBzaG90c1Jvb3Qoam9ic0RpcikgewogIHJldHVybiBqb2luKGpvYnNEaXIsICcuc25hcHNob3RzJyk7Cn0KCi8qKiBUaGUgcmVmZXJlbmNlIGEgam9iIHJlY29yZCBjYXJyaWVzIChgam9iLnNuYXBzaG90S2V5c2ApIGZvciBhIHN0b3JlIGl0IHJ1bnMgb24uICovCmV4cG9ydCBjb25zdCBjb2RlUmVmID0gKHNoYSkgPT4gYGNvZGU6JHtzaGF9YDsKZXhwb3J0IGNvbnN0IG5vZGVNb2R1bGVzUmVmID0gKGhhc2gpID0+IGBub2RlLW1vZHVsZXM6JHtoYXNofWA7CgovKiogTG9ja2ZpbGUgaGFzaCDigJQgdGhlIGBub2RlX21vZHVsZXNgIHN0b3JlIGtleS4gMTYgaGV4IG9mIHNoYTI1NiwgbGlrZSB0aGUgcmVwbydzIG90aGVyIGNvbnRlbnQga2V5cy4gKi8KZXhwb3J0IGZ1bmN0aW9uIGxvY2tmaWxlS2V5KGxvY2tUZXh0KSB7CiAgcmV0dXJuIGNyZWF0ZUhhc2goJ3NoYTI1NicpLnVwZGF0ZShTdHJpbmcobG9ja1RleHQpKS5kaWdlc3QoJ2hleCcpLnNsaWNlKDAsIDE2KTsKfQoKZnVuY3Rpb24gYXNzZXJ0S2V5KGtleSwgd2hhdCkgewogIGlmICghS0VZX1JFLnRlc3QoU3RyaW5nKGtleSkpKSB0aHJvdyBuZXcgVHlwZUVycm9yKGBkYWVtb24tam9iczogaW52YWxpZCAke3doYXR9ICR7SlNPTi5zdHJpbmdpZnkoa2V5KX1gKTsKfQoKLyoqCiAqIEJ1aWxkIGBkaXJgIG9uY2U6IG1hdGVyaWFsaXplIGludG8gYSBzaWJsaW5nIHRlbXAgZGlyLCBtYXJrIGl0IGNvbXBsZXRlLCByZW5hbWUgaXQgaW50byBwbGFjZS4gQSBsZWZ0b3ZlcgogKiB0ZW1wIGRpciBmcm9tIGEga2lsbGVkIGJ1aWxkIGlzIHJlbW92ZWQgZmlyc3Q7IGEgZmluaXNoZWQgYGRpcmAgaXMgcmV0dXJuZWQgdW50b3VjaGVkLgogKi8KZnVuY3Rpb24gYnVpbGRPbmNlKGRpciwgbWF0ZXJpYWxpemUpIHsKICBpZiAoZXhpc3RzU3luYyhqb2luKGRpciwgQ09NUExFVEVfTUFSS0VSKSkpIHJldHVybiBkaXI7CiAgaWYgKGV4aXN0c1N5bmMoZGlyKSkgcm1TeW5jKGRpciwgeyByZWN1cnNpdmU6IHRydWUsIGZvcmNlOiB0cnVlIH0pOyAvLyBhbiBpbmNvbXBsZXRlIHNuYXBzaG90IGlzIG5ldmVyIHVzZWQKICBjb25zdCB0bXAgPSBgJHtkaXJ9LmJ1aWxkaW5nLiR7cHJvY2Vzcy5waWR9YDsKICBybVN5bmModG1wLCB7IHJlY3Vyc2l2ZTogdHJ1ZSwgZm9yY2U6IHRydWUgfSk7CiAgbWtkaXJTeW5jKHRtcCwgeyByZWN1cnNpdmU6IHRydWUgfSk7CiAgdHJ5IHsKICAgIG1hdGVyaWFsaXplKHRtcCk7CiAgICB3cml0ZUZpbGVTeW5jKGpvaW4odG1wLCBDT01QTEVURV9NQVJLRVIpLCBgJHtuZXcgRGF0ZSgpLnRvSVNPU3RyaW5nKCl9XG5gKTsKICAgIHJlbmFtZVN5bmModG1wLCBkaXIpOwogIH0gY2F0Y2ggKGUpIHsKICAgIHJtU3luYyh0bXAsIHsgcmVjdXJzaXZlOiB0cnVlLCBmb3JjZTogdHJ1ZSB9KTsKICAgIGlmIChleGlzdHNTeW5jKGpvaW4oZGlyLCBDT01QTEVURV9NQVJLRVIpKSkgcmV0dXJuIGRpcjsgLy8gYSBjb25jdXJyZW50IGJ1aWxkZXIgd29uIHRoZSByZW5hbWUKICAgIHRocm93IGU7CiAgfQogIHJldHVybiBkaXI7Cn0KCi8qKiBEZWZhdWx0IGNvZGUgbWF0ZXJpYWxpemVyOiBgZ2l0IGFyY2hpdmUgPHNoYT4gfCB0YXIgLXhgLCBib3VuZGVkLiAqLwpleHBvcnQgZnVuY3Rpb24gZ2l0QXJjaGl2ZU1hdGVyaWFsaXplcihyZXBvRGlyLCBjb2RlU2hhLCB7IHRpbWVvdXRNcyA9IERFRkFVTFRfQ0hJTERfVElNRU9VVF9NUyB9ID0ge30pIHsKICByZXR1cm4gKGludG8pID0+IHsKICAgIGV4ZWNGaWxlU3luYygnc2gnLCBbJy1jJywgJ2dpdCAtQyAiJDEiIGFyY2hpdmUgLS1mb3JtYXQ9dGFyICIkMiIgfCB0YXIgLXggLUMgIiQzIicsICdzaCcsIHJlcG9EaXIsIGNvZGVTaGEsIGludG9dLCB7CiAgICAgIHN0ZGlvOiBbJ2lnbm9yZScsICdpZ25vcmUnLCAncGlwZSddLCB0aW1lb3V0OiB0aW1lb3V0TXMsCiAgICB9KTsKICB9Owp9CgovKioKICogVGhlIHBpbm5lZCBjb2RlIHNuYXBzaG90IGZvciBgY29kZVNoYWAsIGJ1aWx0IG9uIGZpcnN0IHVzZS4KICogQHBhcmFtIHt7am9ic0Rpcjogc3RyaW5nLCBjb2RlU2hhOiBzdHJpbmcsIHJlcG9EaXI/OiBzdHJpbmcsIG1hdGVyaWFsaXplPzogKGludG86IHN0cmluZykgPT4gdm9pZH19IG8KICogQHJldHVybnMge3N0cmluZ30gdGhlIHNuYXBzaG90IGRpcmVjdG9yeQogKi8KZXhwb3J0IGZ1bmN0aW9uIGVuc3VyZUNvZGVTbmFwc2hvdCh7IGpvYnNEaXIsIGNvZGVTaGEsIHJlcG9EaXIsIG1hdGVyaWFsaXplIH0pIHsKICBhc3NlcnRLZXkoY29kZVNoYSwgJ2NvZGVTaGEnKTsKICBjb25zdCBtYWtlID0gbWF0ZXJpYWxpemUgPz8gZ2l0QXJjaGl2ZU1hdGVyaWFsaXplcihyZXBvRGlyLCBjb2RlU2hhKTsKICBjb25zdCBkaXIgPSBqb2luKHNuYXBzaG90c1Jvb3Qoam9ic0RpciksICdjb2RlJywgY29kZVNoYSk7CiAgbWtkaXJTeW5jKGpvaW4oc25hcHNob3RzUm9vdChqb2JzRGlyKSwgJ2NvZGUnKSwgeyByZWN1cnNpdmU6IHRydWUgfSk7CiAgcmV0dXJuIGJ1aWxkT25jZShkaXIsIG1ha2UpOwp9CgovKiogRGVmYXVsdCBpbnN0YWxsZXI6IGBucG0gY2kgLS1pZ25vcmUtc2NyaXB0c2AgaW4gYSBkaXJlY3RvcnkgaG9sZGluZyBvbmx5IHRoZSBtYW5pZmVzdCBhbmQgbG9ja2ZpbGUuICovCmV4cG9ydCBmdW5jdGlvbiBucG1DaUluc3RhbGxlcih7IHRpbWVvdXRNcyA9IE5QTV9JTlNUQUxMX1RJTUVPVVRfTVMgfSA9IHt9KSB7CiAgcmV0dXJuIChpbnRvKSA9PiB7CiAgICBleGVjRmlsZVN5bmMoJ25wbScsIFsnY2knLCAnLS1pZ25vcmUtc2NyaXB0cycsICctLW5vLWF1ZGl0JywgJy0tbm8tZnVuZCddLCB7IGN3ZDogaW50bywgc3RkaW86IFsnaWdub3JlJywgJ2lnbm9yZScsICdwaXBlJ10sIHRpbWVvdXQ6IHRpbWVvdXRNcyB9KTsKICB9Owp9CgovKioKICogVGhlIGBub2RlX21vZHVsZXNgIHN0b3JlIGZvciB0aGUgbG9ja2ZpbGUgaW4gYHNvdXJjZURpcmAsIGJ1aWx0IG9uIGZpcnN0IHVzZS4KICogQHBhcmFtIHt7am9ic0Rpcjogc3RyaW5nLCBzb3VyY2VEaXI6IHN0cmluZywgaW5zdGFsbD86IChpbnRvOiBzdHJpbmcpID0+IHZvaWR9fSBvCiAqIEByZXR1cm5zIHt7a2V5OiBzdHJpbmcsIGRpcjogc3RyaW5nfX0KICovCmV4cG9ydCBmdW5jdGlvbiBlbnN1cmVOb2RlTW9kdWxlc1N0b3JlKHsgam9ic0Rpciwgc291cmNlRGlyLCBpbnN0YWxsID0gbnBtQ2lJbnN0YWxsZXIoKSB9KSB7CiAgY29uc3QgbG9jayA9IHJlYWRGaWxlU3luYyhqb2luKHNvdXJjZURpciwgJ3BhY2thZ2UtbG9jay5qc29uJyksICd1dGY4Jyk7CiAgY29uc3Qga2V5ID0gbG9ja2ZpbGVLZXkobG9jayk7CiAgY29uc3QgZGlyID0gam9pbihzbmFwc2hvdHNSb290KGpvYnNEaXIpLCAnbm9kZS1tb2R1bGVzJywga2V5KTsKICBta2RpclN5bmMoam9pbihzbmFwc2hvdHNSb290KGpvYnNEaXIpLCAnbm9kZS1tb2R1bGVzJyksIHsgcmVjdXJzaXZlOiB0cnVlIH0pOwogIGJ1aWxkT25jZShkaXIsIChpbnRvKSA9PiB7CiAgICBjb3B5RmlsZVN5bmMoam9pbihzb3VyY2VEaXIsICdwYWNrYWdlLmpzb24nKSwgam9pbihpbnRvLCAncGFja2FnZS5qc29uJykpOwogICAgY29weUZpbGVTeW5jKGpvaW4oc291cmNlRGlyLCAncGFja2FnZS1sb2NrLmpzb24nKSwgam9pbihpbnRvLCAncGFja2FnZS1sb2NrLmpzb24nKSk7CiAgICBpbnN0YWxsKGludG8pOwogIH0pOwogIHJldHVybiB7IGtleSwgZGlyIH07Cn0KCi8qKiBMaW5rIGEgc3RvcmUncyBgbm9kZV9tb2R1bGVzYCBpbnRvIGEgY29kZSBzbmFwc2hvdCAoaWRlbXBvdGVudCkuICovCmV4cG9ydCBmdW5jdGlvbiBsaW5rTm9kZU1vZHVsZXMoc25hcHNob3REaXIsIHN0b3JlRGlyKSB7CiAgY29uc3QgbGluayA9IGpvaW4oc25hcHNob3REaXIsICdub2RlX21vZHVsZXMnKTsKICBpZiAoZXhpc3RzU3luYyhsaW5rKSkgcmV0dXJuIGxpbms7CiAgc3ltbGlua1N5bmMoam9pbihzdG9yZURpciwgJ25vZGVfbW9kdWxlcycpLCBsaW5rLCAnZGlyJyk7CiAgcmV0dXJuIGxpbms7Cn0KCmZ1bmN0aW9uIGxpc3RTdG9yZXMoZGlyKSB7CiAgaWYgKCFleGlzdHNTeW5jKGRpcikpIHJldHVybiBbXTsKICByZXR1cm4gcmVhZGRpclN5bmMoZGlyKQogICAgLmZpbHRlcigobmFtZSkgPT4gS0VZX1JFLnRlc3QobmFtZSkgJiYgIW5hbWUuaW5jbHVkZXMoJy5idWlsZGluZy4nKSkKICAgIC5tYXAoKG5hbWUpID0+ICh7IGtleTogbmFtZSwgbXRpbWVNczogc3RhdFN5bmMoam9pbihkaXIsIG5hbWUpKS5tdGltZU1zIH0pKTsKfQoKLyoqCiAqIEV2aWN0IHNuYXBzaG90IHN0b3JlcyBubyBsaXZlIGpvYiByZWZlcmVuY2VzLCBrZWVwaW5nIGF0IG1vc3QgYGtlZXBgIHBlciBzdG9yZSB0eXBlLgogKiBAcGFyYW0ge3tqb2JzRGlyOiBzdHJpbmcsIHJlZmVyZW5jZWQ6IEl0ZXJhYmxlPHN0cmluZz4sIGtlZXA/OiBudW1iZXIsIGRyeVJ1bj86IGJvb2xlYW59fSBvIC0gYHJlZmVyZW5jZWRgCiAqICAgaXMgdGhlIHVuaW9uIG9mIGV2ZXJ5IG5vbi10ZXJtaW5hbCBqb2IncyBgc25hcHNob3RLZXlzYCAoYGNvZGU6PHNoYT5gLCBgbm9kZS1tb2R1bGVzOjxoYXNoPmApLgogKiBAcmV0dXJucyB7e2V2aWN0ZWQ6IHN0cmluZ1tdfX0KICovCmV4cG9ydCBmdW5jdGlvbiBldmljdFNuYXBzaG90cyh7IGpvYnNEaXIsIHJlZmVyZW5jZWQsIGtlZXAgPSBERUZBVUxUX1NOQVBTSE9UX0tFRVAsIGRyeVJ1biA9IGZhbHNlIH0pIHsKICBjb25zdCByZWZzID0gbmV3IFNldChyZWZlcmVuY2VkKTsKICBjb25zdCBldmljdGVkID0gW107CiAgZm9yIChjb25zdCBbc3ViLCByZWZdIG9mIFtbJ2NvZGUnLCBjb2RlUmVmXSwgWydub2RlLW1vZHVsZXMnLCBub2RlTW9kdWxlc1JlZl1dKSB7CiAgICBjb25zdCBkaXIgPSBqb2luKHNuYXBzaG90c1Jvb3Qoam9ic0RpciksIHN1Yik7CiAgICBjb25zdCBzdG9yZXMgPSBsaXN0U3RvcmVzKGRpcik7CiAgICBjb25zdCBoZWxkID0gbmV3IFNldChzdG9yZXMuZmlsdGVyKChzKSA9PiByZWZzLmhhcyhyZWYocy5rZXkpKSkubWFwKChzKSA9PiBzLmtleSkpOwogICAgZm9yIChjb25zdCBrZXkgb2Ygc2VsZWN0RXZpY3Rpb25zKHsgc3RvcmVzLCByZWZlcmVuY2VkOiBoZWxkLCBrZWVwIH0pKSB7CiAgICAgIGlmICghZHJ5UnVuKSBybVN5bmMoam9pbihkaXIsIGtleSksIHsgcmVjdXJzaXZlOiB0cnVlLCBmb3JjZTogdHJ1ZSB9KTsKICAgICAgZXZpY3RlZC5wdXNoKHJlZihrZXkpKTsKICAgIH0KICB9CiAgcmV0dXJuIHsgZXZpY3RlZCB9Owp9Cg==', 'base64');
const FIXED_VECTOR = {"codeDigest":"daba9de18871f4c4c6f3d1dcc759d447221b1e37b4e03ea47b9130d9667279c1","depsDigest":"72852e2e10bc84eda413f557a341488f3f9e975163b8a15b4057a7940f32cbd2","digest":"e04f708ceaa0662b22c2c0d08ba770ac30629d9547bd736c760a203636fd437b"};
