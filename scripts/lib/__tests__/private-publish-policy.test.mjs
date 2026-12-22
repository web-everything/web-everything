// @vitest-environment node
/**
 * @file private-publish-policy.test.mjs
 * @description Hermetic private policy contract, trust checks and bounded reader proofs.
 */
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { PRIVATE_POLICY_ENV, PRIVATE_POLICY_LIMITS, PrivatePolicyError, parsePrivatePolicy,
  loadPrivatePolicy, privateReasons, encodePrivatePolicyFrame, privatePolicySourceLine } from '../private-publish-policy.mjs';
import declaration from '../../settings/private-publish-policy.json';
import metadata from '../settings-registry-metadata.d/settings/privatePublishPolicy.json';
import originalDeclarations from './fixtures/settings-registry-original-declarations.json';
import { buildRegistry } from '../settings-registry.mjs';
import { CAPACITY_LEAVES } from '../operator-override-reader.mjs';

const email = ['synthetic-mailbox', 'example.invalid'].join('@');
const service = 'kiln.example.invalid';
const policy = { version: 1, patterns: [{ category: 'email', value: email }, { category: 'service', value: service }] };
const bytes = (p = policy) => Buffer.from(typeof p === 'string' ? p : JSON.stringify(p));
const roots = [];
afterEach(() => { for (const root of roots.splice(0)) { fs.chmodSync(root, 0o700); fs.rmSync(root, { recursive: true, force: true }); } });
function fixture() {
  const root = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), 'private-policy-'))); roots.push(root);
  fs.chmodSync(root, 0o700);
  const path = join(root, 'policy.json'); fs.writeFileSync(path, bytes(), { mode: 0o600 });
  return { root, path, env: { [PRIVATE_POLICY_ENV]: path } };
}
function refused(fn, reason, code = 'private-policy-unavailable', sensitive = []) {
  let error; try { fn(); } catch (e) { error = e; }
  expect(error).toBeInstanceOf(PrivatePolicyError);
  expect(error).toMatchObject({ code, reason });
  expect(error.message).toBe(`${code} (${reason}); reprovision private policy or split input; rerun`);
  for (const output of [error.message, JSON.stringify(error), String(error.stack)])
    for (const value of [email, service, ...sensitive]) expect(output).not.toContain(value);
}
function reader(f, overrides = {}) {
  const calls = { reads: [], closes: [], flags: [] };
  const io = { ...fs, openSync: (p, flags) => { calls.flags.push(flags); return fs.openSync(p, flags); },
    readSync: (fd, b, offset, length, position) => { const n = fs.readSync(fd, b, offset, length, position); calls.reads.push([position, length, n]); return n; },
    closeSync: fd => { calls.closes.push(fd); fs.closeSync(fd); }, ...overrides };
  return { io, calls, load: () => loadPrivatePolicy({ env: f.env, io, euid: process.geteuid(), platform: process.platform }) };
}
function row(category, value) { return { category, value }; }
function changedRow(value, category = 'service') { return { ...policy, patterns: [policy.patterns[0], row(category, value)] }; }
function byteCases() {
  const raw = JSON.stringify(policy);
  const invalid = [
    raw.replace('kiln.example.invalid', '\\u00e9.invalid'),
    '{', '\ufeff' + raw, Buffer.from([255]), raw.replace('"version":1', '"version":1,"version":1'),
    raw.replace('"category":"email"', '"category":"email","category":"email"'),
    raw.replace('"version":1', '"extra":0,"version":1'), raw.replace('"category":"email"', '"extra":0,"category":"email"'),
    { ...policy, version: 2 }, { ...policy, version: '1' }, { ...policy, patterns: {} },
    { ...policy, patterns: [] }, { ...policy, patterns: [policy.patterns[0]] }, { ...policy, patterns: [policy.patterns[1]] },
    { ...policy, patterns: [null, policy.patterns[1]] }, changedRow(service, 'other'),
    ...['A.invalid', 'a .invalid', 'a\n.invalid', 'é.invalid', '\ud800.invalid', 'aa', 'a'.repeat(255),
      'a'.repeat(64) + '.invalid', '-a.invalid', 'a-.invalid', 'single'].map(v => changedRow(v)),
    ...[['a', 'b', 'c'].join('@'), ['','b'].join('@'), ['a',''].join('@')].map(v => changedRow(v, 'email')),
    { ...policy, patterns: [...policy.patterns, policy.patterns[0]] },
    [1, policy.patterns.map(p => [p.category, p.value])],
    [1, policy.patterns],
    { ...policy, patterns: [['email', email], policy.patterns[1]] },
    { ...policy, patterns: [policy.patterns[0], ['service', service]] },
    [1, Array.from({ length: 129 }, (_, i) => i ? row('service', `s${i}.invalid`) : policy.patterns[0])],
  ];
  const cases = invalid.map((p, i) => ({ name: `invalid-${i}`, policyBytes: Buffer.isBuffer(p) ? p : bytes(p), textBytes: Buffer.from('clean'), reason: 'invalid' }));
  for (const version of ['1.0', '1e0']) cases.push({ name: version, policyBytes: bytes(raw.replace('"version":1', `"version":${version}`)), textBytes: Buffer.from('clean') });
  for (const value of ['a'.repeat(63) + '.invalid', 'a'.repeat(63) + '.' + 'b'.repeat(63) + '.' + 'c'.repeat(63) + '.' + 'd'.repeat(62)])
    cases.push({ name: 'valid-value-boundary', policyBytes: bytes(changedRow(value)), textBytes: Buffer.from('clean') });
  for (const [count, total] of [[128, null], [129, null], [128, 16384], [128, 16385]]) {
    const patterns = [policy.patterns[0]];
    for (let i = 1; i < count; i++) patterns.push(row('service', `s${i}.invalid`));
    if (total) {
      let remaining = total - patterns.reduce((n, p) => n + p.value.length, 0);
      for (let i = 1; remaining && i < count; i++) {
        const extra = Math.min(remaining, 240 - patterns[i].value.length); remaining -= extra;
        patterns[i].value = ('a'.repeat(50) + '.').repeat(Math.floor(extra / 51)) + 'b'.repeat(extra % 51) + patterns[i].value;
      }
      expect(remaining).toBe(0);
    }
    cases.push({ name: `limit-${count}-${total}`, policyBytes: bytes({ version: 1, patterns }), textBytes: Buffer.from('clean'), reason: count > 128 || total > 16384 ? 'limit' : undefined });
  }
  cases.push({ name: 'limit-129-positional', policyBytes: bytes({ version: 1, patterns: Array.from({ length: 129 }, (_, i) => i ? ['service', `s${i}.invalid`] : ['email', email]) }), textBytes: Buffer.from('clean'), reason: 'limit' });
  return cases;
}

it('policy_valid_loads', () => {
  const f = fixture(), r = reader(f), p = r.load();
  expect(p).toEqual(policy); expect(Object.isFrozen(p)).toBe(true);
  expect(Object.isFrozen(p.patterns)).toBe(true); expect(p.patterns.every(Object.isFrozen)).toBe(true);
  expect(privatePolicySourceLine(f.env)).toBe('private-policy: configured (environment)');
  for (const flag of [fs.constants.O_NOFOLLOW, fs.constants.O_NONBLOCK, fs.constants.O_NOCTTY]) expect(r.calls.flags[0] & flag).toBe(flag);
  expect(PRIVATE_POLICY_LIMITS).toEqual({ fileBytes: 65536, readChunk: 4096, patternsMin: 2, patternsMax: 128, valueBytesTotal: 16384, valueMin: 3, valueMax: 254, textBytes: 1048576 });
});
for (const name of ['policy_invalid_table', 'policy_limits']) it(name, () => {
  for (const c of byteCases().filter(c => name === 'policy_limits' ? c.name.startsWith('limit-') : !c.name.startsWith('limit-')))
    if (c.reason) refused(() => parsePrivatePolicy(c.policyBytes), c.reason); else expect(parsePrivatePolicy(c.policyBytes).version).toBe(1);
});
it('policy_read_budget', () => {
  for (const size of [65537, 9e9]) {
    const f = fixture(), r = reader(f, { fstatSync: fd => Object.assign(Object.create(fs.fstatSync(fd)), { size }) });
    refused(r.load, 'limit'); expect(r.calls.reads).toEqual([]); expect(r.calls.closes).toHaveLength(1);
  }
  const f = fixture(); let returned = 0, reads = 0;
  const r = reader(f, { readSync: (fd, b, o, n, pos) => {
    expect(n).toBeLessThanOrEqual(4096); expect(n).toBeLessThanOrEqual(65537 - returned); expect(pos).toBe(returned);
    b.fill(32, o, o + n); returned += n; reads++; return n;
  } });
  refused(r.load, 'limit'); expect(returned).toBe(65537); expect(reads).toBe(17); expect(r.calls.closes).toHaveLength(1);
  fs.writeFileSync(f.path, Buffer.concat([bytes(), Buffer.alloc(65536 - bytes().length, 32)]));
  const exact = reader(f); expect(exact.load()).toEqual(policy);
  expect(exact.calls.reads.at(-1)).toEqual([65536, 1, 0]);
  expect(exact.calls.reads.reduce((n, v) => n + v[2], 0)).toBe(65536);
  expect(exact.calls.closes).toHaveLength(1);
});
it('policy_untrusted_file', () => {
  const f = fixture();
  const check = (env = f.env, overrides = {}, platform = process.platform) => {
    const r = reader({ ...f, env }, overrides);
    refused(() => loadPrivatePolicy({ env, io: r.io, euid: process.geteuid(), platform }), 'untrusted', undefined, [f.root]);
    expect(r.calls.reads).toEqual([]); expect(r.calls.closes.length).toBe(r.calls.flags.length);
  };
  check({ [PRIVATE_POLICY_ENV]: 'relative.json' });
  fs.mkdirSync(join(f.root, 'sub')); check({ [PRIVATE_POLICY_ENV]: `${f.root}/sub/../policy.json` });
  fs.symlinkSync(f.path, join(f.root, 'link')); check({ [PRIVATE_POLICY_ENV]: join(f.root, 'link') });
  fs.symlinkSync(join(f.root, 'sub'), join(f.root, 'linked-parent'));
  fs.writeFileSync(join(f.root, 'sub', 'policy.json'), bytes(), { mode: 0o600 });
  check({ [PRIVATE_POLICY_ENV]: join(f.root, 'linked-parent', 'policy.json') });
  check({ [PRIVATE_POLICY_ENV]: join(f.root, 'sub') });
  fs.chmodSync(f.path, 0o640); check(); fs.chmodSync(f.path, 0o600);
  check(f.env, { fstatSync: fd => Object.assign(Object.create(fs.fstatSync(fd)), { uid: process.geteuid() + 1 }) });
  check(f.env, { fstatSync: fd => Object.assign(Object.create(fs.fstatSync(fd)), { ino: -1 }) });
  for (const mode of [0o770, 0o707]) { fs.chmodSync(f.root, mode); check(); } fs.chmodSync(f.root, 0o700);
  check(f.env, { lstatSync: p => p === f.root ? { ...fs.lstatSync(p), uid: process.geteuid() + 100, isDirectory: () => true, isSymbolicLink: () => false } : fs.lstatSync(p) });
  check(f.env, { lstatSync: p => p === f.root ? { ...fs.lstatSync(p), mode: 0o41777, isDirectory: () => true, isSymbolicLink: () => false } : p === f.path ? { ...fs.lstatSync(p), uid: process.geteuid() + 100, isFile: () => true, isSymbolicLink: () => false } : fs.lstatSync(p) });
  for (const kind of ['directory', 'file']) {
    const git = join(f.root, '.git'); if (kind === 'file') fs.writeFileSync(git, 'fixture'); else fs.mkdirSync(git);
    check(); fs.rmSync(git, { recursive: true });
  }
  check(f.env, {}, 'win32');
});
it('policy_unset_and_read', () => {
  for (const env of [{}, { [PRIVATE_POLICY_ENV]: '' }]) {
    refused(() => loadPrivatePolicy({ env }), 'unset'); expect(privatePolicySourceLine(env)).toBe('private-policy: unavailable (standard)');
  }
  const f = fixture(); fs.unlinkSync(f.path); refused(() => loadPrivatePolicy({ env: f.env }), 'read');
});
it('policy_unreadable_file_read_injected', () => {
  const f = fixture(), r = reader(f, { openSync: () => { throw Object.assign(Error('synthetic'), { code: 'EACCES' }); } }); refused(r.load, 'read');
});
// root bypasses mode bits
it.skipIf(process.getuid() === 0)('policy_unreadable_file_read_real', () => {
  const f = fixture(); fs.chmodSync(f.path, 0); try { refused(() => loadPrivatePolicy({ env: f.env }), 'read'); } finally { fs.chmodSync(f.path, 0o600); }
});
it('policy_replaced_during_read', () => {
  const f = fixture(); let read = false;
  const r = reader(f, { readSync: (...args) => { read = true; return fs.readSync(...args); },
    lstatSync: p => { const s = fs.lstatSync(p); return read && p === f.path ? { ...s, ino: -1 } : s; } });
  refused(r.load, 'changed'); expect(r.calls.closes).toHaveLength(1);
});
it('policy_parent_replaced_before_open', () => {
  for (const higher of [false, true]) {
    const f = fixture(); let opened = false; const target = higher ? dirname(f.root) : f.root;
    const r = reader(f, { openSync: (...args) => { opened = true; return fs.openSync(...args); },
      lstatSync: p => { const s = fs.lstatSync(p); return opened && p === target ? { ...s, ino: -1 } : s; } });
    refused(r.load, 'changed'); expect(r.calls.reads).toEqual([]); expect(r.calls.closes).toHaveLength(1);
  }
});
it('policy_rechecks_file_and_ancestor_trust_before_and_after_reads', () => {
  for (const phase of ['before', 'after']) {
    for (const kind of ['file-mode', 'file-owner', 'file-type', 'file-symlink',
      'ancestor-mode', 'ancestor-owner', 'ancestor-type', 'ancestor-symlink', 'sticky-child-owner']) {
      const f = fixture(); let active = false, reads = 0;
      const r = reader(f, {
        fstatSync: fd => { const s = fs.fstatSync(fd); if (phase === 'before') active = true; return s; },
        readSync: (...args) => { reads++; active = true; return fs.readSync(...args); },
        lstatSync: p => {
          const s = fs.lstatSync(p), patch = {};
          if (active && p === f.path) {
            if (kind === 'file-mode') patch.mode = s.mode | 0o044;
            if (kind === 'file-owner' || kind === 'sticky-child-owner') patch.uid = process.geteuid() + 100;
            if (kind === 'file-type') patch.isFile = () => false;
            if (kind === 'file-symlink') patch.isSymbolicLink = () => true;
          }
          if (p === f.root) {
            if (kind === 'sticky-child-owner') patch.mode = 0o41777;
            if (active && kind === 'ancestor-mode') patch.mode = s.mode | 0o022;
            if (active && kind === 'ancestor-owner') patch.uid = process.geteuid() + 100;
            if (active && kind === 'ancestor-type') patch.isDirectory = () => false;
            if (active && kind === 'ancestor-symlink') patch.isSymbolicLink = () => true;
          }
          return Object.assign(Object.create(s), patch);
        },
      });
      refused(r.load, 'untrusted', undefined, [f.root]);
      expect(reads === 0).toBe(phase === 'before'); expect(r.calls.closes).toHaveLength(1);
    }
  }
});
it('policy_rechecks_checkout_exclusion_before_and_after_reads', () => {
  for (const phase of ['before', 'after']) for (const kind of ['file', 'directory', 'unreadable']) {
    const f = fixture(); let active = false, reads = 0;
    const r = reader(f, {
      fstatSync: fd => { const s = fs.fstatSync(fd); if (phase === 'before') active = true; return s; },
      readSync: (...args) => { reads++; active = true; return fs.readSync(...args); },
      lstatSync: p => {
        if (active && p === join(f.root, '.git')) {
          if (kind === 'unreadable') throw Object.assign(Error('synthetic'), { code: 'EACCES' });
          return fs.lstatSync(kind === 'file' ? f.path : f.root);
        }
        return fs.lstatSync(p);
      },
    });
    refused(r.load, kind === 'unreadable' ? 'read' : 'untrusted', undefined, [f.root]);
    expect(reads === 0).toBe(phase === 'before'); expect(r.calls.closes).toHaveLength(1);
  }
});
it('policy_refuses_same_length_rewrite_with_restored_mtime_by_ctime', () => {
  const f = fixture(), original = fs.lstatSync(f.path); let rewritten = false, reads = 0;
  const replacement = bytes(changedRow('mill.example.invalid'));
  expect(replacement.length).toBe(original.size);
  const r = reader(f, {
    readSync: (...args) => {
      if (!rewritten) { fs.writeFileSync(f.path, replacement); rewritten = true; }
      reads++; return fs.readSync(...args);
    },
    lstatSync: p => {
      const s = fs.lstatSync(p);
      // Deterministic timestamps model restored mtime without depending on filesystem clock resolution.
      return p === f.path && rewritten ? Object.assign(Object.create(s), {
        mtimeMs: original.mtimeMs, ctimeMs: original.ctimeMs + 1,
      }) : s;
    },
  });
  refused(r.load, 'changed', undefined, [f.root]);
  expect(reads).toBeGreaterThan(0); expect(r.calls.closes).toHaveLength(1);
});
for (const swap of [false, true]) it(swap ? 'policy_replaced_by_fifo_before_open' : 'policy_fifo_refuses_without_writer', () => {
  const f = fixture(), fifo = join(f.root, 'fifo'); execFileSync('mkfifo', [fifo], { cwd: f.root, timeout: 5000 });
  if (!swap) { fs.unlinkSync(f.path); fs.renameSync(fifo, f.path); }
  const url = new URL('../private-publish-policy.mjs', import.meta.url).href;
  const script = `import fs from 'node:fs'; import { loadPrivatePolicy } from ${JSON.stringify(url)};
    let opens=0, reads=0, closes=0; const path=${JSON.stringify(f.path)};
    const io={...fs,openSync:(...args)=>{ opens++; ${swap ? `fs.renameSync(${JSON.stringify(fifo)},path);` : ''} return fs.openSync(...args); },
      readSync:(...args)=>{reads++;return fs.readSync(...args);},closeSync:fd=>{closes++;fs.closeSync(fd);}};
    try { loadPrivatePolicy({env:{WE_PRIVATE_PUBLISH_POLICY_FILE:path},io,euid:${process.geteuid()},platform:${JSON.stringify(process.platform)}}); process.exitCode=1; }
    catch(e){console.log(e.reason,opens,reads,closes);}`;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: f.root, env: {}, encoding: 'utf8', timeout: 5000, maxBuffer: 4096 });
  expect(result.signal).toBeNull(); expect(result.stderr).toBe(''); expect(result.status).toBe(0); expect(result.stdout.trim()).toBe(swap ? 'untrusted 1 0 1' : 'untrusted 0 0 0');
});
it('policy_logs_redacted', () => {
  const f = fixture(); fs.chmodSync(f.path, 0o644);
  refused(() => loadPrivatePolicy({ env: f.env }), 'untrusted', undefined, [f.root]);
  for (const c of byteCases().filter(c => c.reason)) refused(() => parsePrivatePolicy(c.policyBytes), c.reason);
});
it('private_literal_boundaries', () => {
  const p = parsePrivatePolicy(bytes());
  for (const [text, expected] of [[email.toUpperCase(), ['private-email']], [`x${email}y`, ['private-email']],
    [`https://${service}/x`, ['private-service']], [`${service} ${email}`, ['private-email', 'private-service']],
    ['clean', []], [service.replace('k', 'K'), []], [service.replace('i', 'İ'), []], ['ｋｉｌｎ.example.invalid', []]]) expect(privateReasons(text, p)).toEqual(expected);
});
it('private_reasons_requires_parsed_policy', () => {
  for (const p of [{ version: 1, patterns: [] }, JSON.parse(JSON.stringify(parsePrivatePolicy(bytes()))), null]) refused(() => privateReasons('clean', p), 'invalid');
});
it('private_input_limit', () => {
  const p = parsePrivatePolicy(bytes()); expect(privateReasons('x'.repeat(1048576), p)).toEqual([]);
  expect(privateReasons('x'.repeat(1048576 - email.length) + email, p)).toEqual(['private-email']);
  refused(() => privateReasons('x'.repeat(1048577), p), 'input-limit', 'private-input-refused');
  refused(() => privateReasons(null, p), 'input-invalid', 'private-input-refused');
});
it('private_policy_setting_declared', () => {
  expect(Object.keys(declaration).sort()).toEqual(['$comment', 'privatePublishPolicy']);
  expect(declaration.privatePublishPolicy).toEqual({ transport: 'env', envVar: PRIVATE_POLICY_ENV });
  expect(JSON.stringify(originalDeclarations)).not.toContain('privatePublishPolicy');
  expect(metadata).toMatchObject({ changeVia: 'env', owner: 'scripts/settings/private-publish-policy.json' });
  const f = fixture();
  const write = (p, value) => { const dest = join(f.root, p); fs.mkdirSync(dirname(dest), { recursive: true }); fs.writeFileSync(dest, JSON.stringify(value)); };
  write('scripts/settings/private-publish-policy.json', declaration); write('scripts/dispatch-settings.json', {});
  for (const p of ['delivery-platform-preferences', 'delivery-priority-settings']) write(`scripts/lib/${p}.json`, {});
  write('scripts/lib/settings-registry-metadata.json', { settings: { privatePublishPolicy: metadata },
    capacityLeaves: Object.fromEntries(Object.keys(CAPACITY_LEAVES).map(k => [k, { description: 'Fixture', range: 'fixture' }])),
    instantGaps: [], toSettle: [], discoveryPasses: ['one', 'two'].map(pass => ({ pass, family: 'fixture', scope: 'fixture', newItems: 0, newHighImpactItems: 0 })) });
  expect(buildRegistry({ root: f.root }).problems).toEqual([]);
});
it('encode_frame_shape', () => {
  const p = parsePrivatePolicy(bytes()), t = 'clean é', frame = encodePrivatePolicyFrame(p, t), n = frame.indexOf(10);
  expect(frame.subarray(0, n).toString()).toBe(String(bytes().length)); expect(parsePrivatePolicy(frame.subarray(n + 1, n + 1 + bytes().length))).toEqual(p);
  expect(frame.subarray(n + 1 + bytes().length).toString()).toBe(t);
  refused(() => encodePrivatePolicyFrame({}, t), 'invalid');
});
