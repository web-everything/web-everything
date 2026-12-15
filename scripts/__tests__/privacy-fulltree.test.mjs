// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { contentLimitReason, scanPrivacyFullTree } from '../privacy-fulltree.mjs';

const hash = text => createHash('sha256').update(text).digest('hex');
const policyPath = 'scripts/settings/privacy-terms-allowlist.json';
const codePaths = ['scripts/privacy-fulltree.mjs', 'scripts/lib/privacy-terms.mjs'];
const home = ['/', 'Us', 'ers/', 'fixtureperson'].join('');
const roots = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'privacy-fulltree-'));
  roots.push(root);
  // Tool caches (including the platform Git launcher) must stay outside the committed fixture tree.
  const env = { PATH: process.env.PATH, HOME: root, TMPDIR: tmpdir(), LC_ALL: 'C',
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null',
    GIT_TEMPLATE_DIR: root, GIT_AUTHOR_NAME: 'Fixture', GIT_COMMITTER_NAME: 'Fixture',
    GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
    GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z' };
  const git = (args, input) => {
    const result = spawnSync('git', args, { cwd: root, env, input, timeout: 5000, maxBuffer: 16 * 1024 * 1024 });
    if (result.error || result.status !== 0) throw new Error('fixture git failed: ' + args[0]);
    return result.stdout;
  };
  const put = (path, content) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  };
  const policy = (entries = [], identities = [hash('unrelatedfixtureidentity')]) => {
    // Exact synthetic policy-source exemption: its matchText line has a stable context,
    // including in this exemption itself. No file-wide exemption is used.
    const context = '      "matchText": "' + home + '",';
    const policyEntry = { ...exactEntry(policyPath), lineSha256: hash(context) };
    put(policyPath, JSON.stringify({ entries: entries.length ? [...entries, policyEntry] : [],
      operatorUsernameSha256: identities }, null, 2));
  };
  const commit = () => {
    git(['add', '-A']); git(['commit', '--quiet', '--allow-empty', '-m', 'fixture']);
    return git(['rev-parse', 'HEAD']).toString().trim();
  };
  const oid = (revision, path) => git(['rev-parse', revision + ':' + path]).toString().trim();
  git(['init', '--quiet']);
  for (const path of codePaths) put(path, '// trusted fixture code\n');
  policy();
  const f = { root, env, git, put, policy, commit, oid };
  f.scan = async (C, T = C, options = {}, flags = []) => {
    const result = await scanPrivacyFullTree(['--commit', C, '--trusted', T, ...flags],
      { cwd: root, env, now: () => 0, spawn, spawnSync, readCode: path => readFileSync(join(root, path)), ...options });
    expect(result.output.trim().split('\n')).toHaveLength(1);
    const inventory = JSON.parse(result.output);
    expect(inventory.schema).toBe('privacy-fulltree.v1');
    expect(inventory.result).toBe(['pass', 'fail', 'incomplete'][result.status]);
    expect(inventory.unreadEntries).toBe(inventory.blobEntries - inventory.blobsRead);
    return { ...result, inventory };
  };
  return f;
}
const exactEntry = path => ({ path, pattern: 'home-path', matchText: home,
  matchSha256: hash(home), lineSha256: hash(home), reason: 'Synthetic fixture' });
function syntheticBatch(f, mutate) {
  const children = [];
  const port = (_command, args, options) => {
    expect(args).toEqual(['cat-file', '--batch']);
    const child = new EventEmitter();
    children.push(child);
    child.stdout = new PassThrough(); child.stderr = new PassThrough();
    child.exitCode = null;
    const close = () => {
      if (child.exitCode !== null) return;
      child.exitCode = 0; child.stdout.end(); child.stderr.end();
      queueMicrotask(() => child.emit('close', 0, null));
    };
    child.kill = () => { close(); return true; };
    child.stdin = new Writable({
      write(chunk, _encoding, callback) {
        const request = chunk.toString().trimEnd();
        const result = spawnSync('git', args, { cwd: f.root, env: options.env, input: chunk,
          timeout: 5000, maxBuffer: 16 * 1024 * 1024 });
        if (result.error || result.status !== 0) { callback(new Error('fixture batch failed')); return; }
        const reply = mutate(request, result.stdout, child);
        if (reply !== null) child.stdout.write(reply);
        callback();
      }, final(callback) { close(); callback(); },
    });
    return child;
  };
  return { spawn: port, children };
}

function listingWithout(revision, paths) {
  const omitted = paths.map(path => Buffer.from(path));
  return (command, args, options) => {
    const result = spawnSync(command, args, options);
    if (result.error || result.signal || result.status !== 0
      || args[0] !== 'ls-tree' || args.at(-1) !== revision) return result;
    const records = [];
    for (let start = 0; start < result.stdout.length;) {
      const end = result.stdout.indexOf(0, start), tab = result.stdout.indexOf(9, start);
      if (end < 0 || tab < start || tab >= end) throw new Error('malformed fixture listing');
      const path = result.stdout.subarray(tab + 1, end);
      if (!omitted.some(bytes => bytes.equals(path))) records.push(result.stdout.subarray(start, end + 1));
      start = end + 1;
    }
    return { ...result, stdout: Buffer.concat(records) };
  };
}

describe('complete-tree privacy proof', () => {
  it.each(['directory', 'file'])('CLI through a symlinked %s prints one inventory and refuses', kind => {
    const root = mkdtempSync(join(tmpdir(), 'privacy-cli-')); roots.push(root);
    const source = fileURLToPath(new URL('../privacy-fulltree.mjs', import.meta.url));
    const link = join(root, kind === 'directory' ? 'linked scripts' : 'linked scanner.mjs');
    symlinkSync(kind === 'directory' ? dirname(source) : source, link);
    const cli = kind === 'directory' ? join(link, 'privacy-fulltree.mjs') : link;
    const result = spawnSync(process.execPath, [cli], { cwd: root, encoding: 'utf8', timeout: 5000 });
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(2);
    expect(result.stdout.trim().split('\n')).toHaveLength(1);
    expect(JSON.parse(result.stdout)).toMatchObject({ schema: 'privacy-fulltree.v1', result: 'incomplete',
      incomplete: ['untrusted-revision'] });
    expect(result.stderr).toBe('untrusted-revision\n');
  });
  it('executable blobs are scanned', async () => {
    const f = fixture();
    f.put('run.sh', home); chmodSync(join(f.root, 'run.sh'), 0o755);
    f.put('clean.sh', 'echo public'); chmodSync(join(f.root, 'clean.sh'), 0o755);
    const C = f.commit();
    const modes = f.git(['ls-tree', C, '--', 'run.sh', 'clean.sh']).toString().trim().split('\n');
    expect(modes).toHaveLength(2);
    expect(modes.every(record => record.startsWith('100755 blob '))).toBe(true);
    const r = await f.scan(C);
    expect(r.status).toBe(1);
    expect(r.inventory.findings).toEqual([{ path: 'run.sh', category: 'home-path', count: 1 }]);
    expect(r.inventory.blobsRead).toBe(r.inventory.blobEntries);
  });
  it('non-printable-ASCII paths are hashed without a path hit', async () => {
    const f = fixture();
    for (const path of ['caf\u00e9.md', 'tab\there.md', 'plain.md']) f.put(path, home);
    const C = f.commit();
    const bytes = f.git(['ls-tree', '-r', '-z', '--full-tree', C]);
    const rawPaths = [];
    for (let start = 0; start < bytes.length;) {
      const end = bytes.indexOf(0, start);
      expect(end).toBeGreaterThan(start);
      const record = bytes.subarray(start, end);
      const tab = record.indexOf(9);
      expect(tab).toBeGreaterThan(0);
      rawPaths.push(record.subarray(tab + 1));
      start = end + 1;
    }
    const privatePaths = rawPaths.filter(path => !/^[\x20-\x7e]+$/.test(path.toString('latin1')));
    expect(privatePaths).toHaveLength(2);
    const r = await f.scan(C);
    expect(r.status).toBe(1); expect(r.inventory.incomplete).toEqual([]);
    expect(r.inventory.blobsRead).toBe(r.inventory.blobEntries);
    const findings = r.inventory.findings.filter(row => row.category === 'home-path');
    expect(findings).toHaveLength(3);
    for (const path of privatePaths) {
      expect(findings).toContainEqual({ path: 'sha256:' + hash(path), category: 'home-path', count: 1 });
    }
    expect(findings).toContainEqual({ path: 'plain.md', category: 'home-path', count: 1 });
    expect(findings.every(row => row.path === 'plain.md' || /^sha256:[0-9a-f]{64}$/.test(row.path))).toBe(true);
    expect(r.output).not.toContain('tab\\there');
  });
  it('inventory counts every hit per path and category', async () => {
    const f = fixture();
    f.put('multi.md', home + '\npublic line\n' + home + '\n');
    f.put('sameline.md', home + ' ' + home + '\n');
    f.put('single.md', home); const C = f.commit();
    const r = await f.scan(C);
    expect(r.status).toBe(1); expect(r.inventory.incomplete).toEqual([]);
    expect(r.inventory.blobsRead).toBe(r.inventory.blobEntries);
    const findings = r.inventory.findings.filter(row => row.category === 'home-path');
    expect(findings).toContainEqual({ path: 'multi.md', category: 'home-path', count: 2 });
    expect(findings).toContainEqual({ path: 'sameline.md', category: 'home-path', count: 2 });
    expect(findings).toContainEqual({ path: 'single.md', category: 'home-path', count: 1 });
    expect(findings).toHaveLength(3);
  });
  it('replace refs cannot hide a hit', async () => {
    const f = fixture(); f.put('public', home + ' replace-fixture'); const C = f.commit();
    const oid = f.oid(C, 'public');
    const clean = f.git(['hash-object', '-w', '--stdin'], 'clean replacement text').toString().trim();
    f.git(['replace', oid, clean]);
    expect(f.git(['cat-file', '-p', oid]).toString()).toBe('clean replacement text');
    const r = await f.scan(C);
    expect(r.status).toBe(1);
    expect(r.inventory.findings).toContainEqual({ path: 'public', category: 'home-path', count: 1 });
  });
  it('a candidate-only entry never exempts a path absent at the trusted revision', async () => {
    const f = fixture(); const T = f.commit();
    f.put('fixtures/new.txt', home); f.policy([exactEntry('fixtures/new.txt')]);
    const C = f.commit(); f.git(['checkout', '--quiet', T]);
    const r = await f.scan(C, T);
    expect(r.status).toBe(1); expect(r.inventory.incomplete).toEqual([]);
    expect(r.inventory.findings).toContainEqual({ path: 'fixtures/new.txt', category: 'home-path', count: 1 });
    expect(r.inventory.findings).toContainEqual({ path: policyPath, category: 'home-path', count: 2 });
  });
  it('a candidate-only entry never exempts a private path name', async () => {
    const f = fixture(); const T = f.commit(); const path = 'fixtures' + home;
    const pathEntry = { ...exactEntry(path), lineSha256: hash(path) };
    const pathLine = { ...exactEntry(policyPath), lineSha256: hash('      "path": "' + path + '",') };
    f.put(path, 'Public text'); f.policy([pathEntry, pathLine]);
    const C = f.commit(); f.git(['checkout', '--quiet', T]);
    const r = await f.scan(C, T);
    expect(r.status).toBe(1); expect(r.inventory.incomplete).toEqual([]);
    expect(r.inventory.findings).toContainEqual({ path: 'sha256:' + hash(path), category: 'path:home-path', count: 1 });
    expect(r.output).not.toContain(path);
  });
  it('a trusted entry exempts a path first added by the candidate', async () => {
    const f = fixture(); f.policy([exactEntry('fixtures/new.txt')]); const T = f.commit();
    f.put('fixtures/new.txt', home); const C = f.commit(); f.git(['checkout', '--quiet', T]);
    const r = await f.scan(C, T);
    expect(r.status).toBe(0); expect(r.inventory.incomplete).toEqual([]);
    expect(r.inventory.findings).toEqual([]);
  });
  it.each([
    ['--max-entries', '200001'], ['--budget-ms', '2700001'],
    ['--max-blob-bytes', '67108865'], ['--max-total-bytes', '2147483649'],
  ])('limit flags cannot raise the ceilings: %s', async (flag, value) => {
    const f = fixture(); const C = f.commit();
    const r = await f.scan(C, C, {}, [flag, value]);
    expect(r.status).toBe(2); expect(r.inventory.incomplete).toContain('invalid-arguments');
  });
  it.each([
    [67108864, 0, false, null], [67108865, 0, false, 'incomplete:blob-bytes'],
    [1, 2147483647, false, null], [1, 2147483648, false, 'incomplete:total-bytes'],
    [1, 2147483648, true, null], [67108865, 0, true, 'incomplete:blob-bytes'],
  ])('omitted limit flags enforce documented defaults: bytes %i + %i (policy %s)', (size, total, policy, reason) => {
    expect(contentLimitReason(size, total, policy)).toBe(reason);
  });
  it.each([200000, 200001])('omitted limit flags enforce documented defaults: %i entries', async count => {
    const f = fixture(); const C = f.commit();
    const oid = f.oid(C, codePaths[0]);
    const listing = Buffer.from(Array.from({ length: count }, (_, i) => `100644 blob ${oid}\tf${i}\0`).join(''));
    const r = await f.scan(C, C, { spawnSync: (command, args, options) => args[0] === 'ls-tree'
      ? { status: 0, stdout: listing } : spawnSync(command, args, options) });
    expect(r.inventory.entries).toBe(count);
    expect(r.inventory.incomplete).toContain(count > 200000 ? 'incomplete:entries' : 'untrusted-revision');
    expect(r.inventory.incomplete.includes('incomplete:entries')).toBe(count > 200000);
  });
  it.each([67108864, 67108865])('omitted limit flags enforce documented defaults: blob header %i', async size => {
    const f = fixture(); const C = f.commit();
    const batch = syntheticBatch(f, (request, bytes, child) => {
      queueMicrotask(() => child.kill());
      return Buffer.from(`${request} commit ${size}\n`);
    });
    const r = await f.scan(C, C, batch);
    expect(r.inventory.incomplete).toContain(size > 67108864 ? 'incomplete:blob-bytes' : 'missing-object');
    expect(r.inventory.incomplete.includes('incomplete:blob-bytes')).toBe(size > 67108864);
  });
  it.each([2699999, 2700000])('omitted limit flags enforce documented defaults: clock %i', async elapsed => {
    const f = fixture(); const C = f.commit(); let calls = 0;
    const r = await f.scan(C, C, { now: () => calls++ === 0 ? 0 : elapsed,
      spawnSync: (command, args, options) => spawnSync(command, args, { ...options, timeout: 5000 }),
      setTimer: () => 0, clearTimer: () => {} });
    expect(r.status).toBe(elapsed < 2700000 ? 0 : 2);
    expect(r.inventory.incomplete.includes('incomplete:budget')).toBe(elapsed >= 2700000);
  });
  it('exempted private path is still hashed', async () => {
    const f = fixture(); const path = 'fixtures' + home;
    const pathEntry = { ...exactEntry(path), lineSha256: hash(path) };
    const pathLine = { ...exactEntry(policyPath), lineSha256: hash('      "path": "' + path + '",') };
    f.put(path, home); f.policy([pathEntry, pathLine]); const C = f.commit();
    const r = await f.scan(C);
    expect(r.status).toBe(1); expect(r.inventory.incomplete).toEqual([]);
    expect(r.inventory.findings).toEqual([{ path: 'sha256:' + hash(path), category: 'home-path', count: 1 }]);
    expect(r.output).not.toContain(path);
  });
  it('running code that differs from the trusted blobs refuses', async () => {
    const f = fixture(); f.put('public.md', 'Public text'); const C = f.commit();
    const r = await f.scan(C, C, { readCode: undefined });
    expect(r.status).toBe(2); expect(r.inventory.incomplete).toContain('untrusted-code');
    expect(r.inventory.trustedCode[codePaths[0]]).toBe(f.oid(C, codePaths[0]));
  });
  it('operator identity paths are hashed with identity path findings', async () => {
    const f = fixture(); const identity = 'syntheticoperator'; const path = 'fixtures/' + identity + '.txt';
    f.policy([], [hash(identity)]); f.put(path, 'public'); const C = f.commit();
    const r = await f.scan(C);
    expect(r.status).toBe(1); expect(r.inventory.incomplete).toEqual([]);
    expect(r.inventory.findings).toEqual([
      { path: 'sha256:' + hash(path), category: 'path:operator-username', count: 1 },
    ]);
    expect(r.output + r.stderr).not.toContain(identity);
  });
  it('trusted entry limit applies when the candidate has fewer entries', async () => {
    const f = fixture(); f.put('removed', 'public'); const T = f.commit();
    rmSync(join(f.root, 'removed')); const C = f.commit(); f.git(['checkout', '--quiet', T]);
    const r = await f.scan(C, T, {}, ['--max-entries', '3']);
    expect(r.inventory.entries).toBe(3);
    expect(r.status).toBe(2); expect(r.inventory.incomplete).toContain('incomplete:entries');
    expect(r.inventory.blobsRead).toBe(0);
  });
  it('post-loop invariant refuses a read interrupted before blobsRead increments', async () => {
    const f = fixture(); f.put('a-target', 'unique interrupted blob'); const C = f.commit();
    const oid = f.oid(C, 'a-target'); let interrupted = false;
    const batch = syntheticBatch(f, (request, bytes) => {
      if (request === oid) interrupted = true;
      return bytes;
    });
    const r = await f.scan(C, C, { ...batch, now: () => interrupted ? 2700000 : 0 });
    expect(r.status).toBe(2); expect(r.inventory.blobsRead).toBe(0);
    expect(r.inventory.incomplete).toContain('incomplete:budget');
    expect(r.inventory.incomplete).toContain('incomplete-enumeration');
  });
  it('running code equal to the trusted blobs is accepted', async () => {
    const f = fixture();
    for (const path of codePaths) f.put(path, readFileSync(new URL('../../' + path, import.meta.url)));
    const C = f.commit();
    const r = await f.scan(C, C, { readCode: undefined });
    expect(r.inventory.incomplete).toEqual([]);
    expect(r.inventory.trustedCode).toEqual(Object.fromEntries(codePaths.map(path => [path, f.oid(C, path)])));
  });
  it('a matching scanner with a mismatched library refuses before any blob read', async () => {
    const f = fixture(); f.put('public.md', 'Public text'); const C = f.commit(); let batches = 0;
    const r = await f.scan(C, C, { spawn: (...args) => { batches++; return spawn(...args); },
      readCode: path => path === codePaths[1] ? Buffer.from('mismatched library') : readFileSync(join(f.root, path)) });
    expect(r.status).toBe(2); expect(r.inventory.incomplete).toContain('untrusted-code');
    expect(r.inventory.incomplete).not.toContain('operational-error');
    expect(r.inventory.trustedCode).toEqual(Object.fromEntries(codePaths.map(path => [path, f.oid(C, path)])));
    expect(batches).toBe(0); expect(r.inventory.blobsRead).toBe(0);
  });
  it('a code-reader exception refuses without leaking its text', async () => {
    const f = fixture(); f.put('public.md', 'Public text'); const C = f.commit(); let batches = 0;
    const sentinel = 'uniquereadersentinel';
    const r = await f.scan(C, C, { spawn: (...args) => { batches++; return spawn(...args); },
      readCode: () => { throw new Error(sentinel); } });
    expect(r.status).toBe(2); expect(r.inventory.incomplete).toContain('untrusted-code');
    expect(r.inventory.incomplete).not.toContain('operational-error');
    expect(batches).toBe(0); expect(r.output + r.stderr).not.toContain(sentinel);
  });
  it('unchanged tracked hit present at the trusted revision still fails the full-tree scan', async () => {
    const f = fixture(); f.put('unchanged.md', home); const T = f.commit();
    f.put('clean.md', 'new public text'); const C = f.commit(); f.git(['checkout', '--quiet', T]);
    const r = await f.scan(C, T);
    expect(r.status).toBe(1);
    expect(r.inventory.findings).toContainEqual({ path: 'unchanged.md', category: 'home-path', count: 1 });
  });
  it('clean tree passes with an independently computed inventory digest and trusted code oids', async () => {
    const f = fixture(); f.put('public.md', 'Public text'); const C = f.commit();
    const records = f.git(['ls-tree', '-r', '-z', '--full-tree', C]).toString().split('\0').filter(Boolean);
    const digest = hash(records.map(record => record.replace(' blob ', ' ')).join('\0') + '\0');
    const r = await f.scan(C);
    expect(r.status).toBe(0); expect(r.inventory.entries).toBe(records.length);
    expect(r.inventory.inventorySha256).toBe(digest);
    expect(r.inventory.blobsRead).toBe(records.length);
    expect(r.inventory.trustedCode).toEqual(Object.fromEntries(codePaths.map(path => [path, f.oid(C, path)])));
  });
  it('symlink target text is scanned and never followed', async () => {
    const f = fixture();
    symlinkSync(home, join(f.root, 'private-link'));
    const outside = mkdtempSync(join(tmpdir(), 'privacy-outside-')); roots.push(outside);
    writeFileSync(join(outside, 'sentinel'), 'sentinel-' + home);
    f.git(['add', 'scripts']);
    symlinkSync(join('..', basename(outside), 'sentinel'), join(f.root, 'public-link'));
    f.git(['add', 'private-link', 'public-link']);
    f.git(['commit', '--quiet', '-m', 'links']);
    const C = f.git(['rev-parse', 'HEAD']).toString().trim();
    const r = await f.scan(C);
    expect(r.status).toBe(1);
    expect(r.inventory.findings).toEqual([{ path: 'private-link', category: 'home-path', count: 1 }]);
  });
  it('gitlink is unscannable without its target', async () => {
    const f = fixture(); f.commit(); const absent = 'a'.repeat(40);
    f.git(['update-index', '--add', '--cacheinfo', '160000,' + absent + ',module']);
    mkdirSync(join(f.root, 'module')); // Clean, unpopulated submodule; the target object remains absent.
    f.git(['commit', '--quiet', '-m', 'gitlink']);
    const C = f.git(['rev-parse', 'HEAD']).toString().trim();
    const requests = [];
    const batch = syntheticBatch(f, (request, bytes) => { requests.push(request); return bytes; });
    const r = await f.scan(C, C, batch);
    expect(r.status, r.output).toBe(1); expect(r.inventory.gitlinks).toBe(1);
    expect(r.inventory.blobsRead).toBe(r.inventory.blobEntries);
    expect(r.inventory.findings).toContainEqual({ path: 'module', category: 'unscannable-gitlink', count: 1 });
    expect(r.inventory.incomplete).toEqual([]); expect(requests).not.toContain(absent);
  });
  it('incomplete wins over findings and red runs keep their inventory', async () => {
    const f = fixture(); f.put('a-hit', home); f.put('z-missing', 'unique missing blob'); const C = f.commit();
    const oid = f.oid(C, 'z-missing'); rmSync(join(f.root, '.git/objects', oid.slice(0, 2), oid.slice(2)));
    const r = await f.scan(C);
    expect(r.status).toBe(2); expect(r.inventory.incomplete).toContain('missing-object');
    expect(r.inventory.findings).toContainEqual({ path: 'a-hit', category: 'home-path', count: 1 });
  });
  it.each(['wrong type', 'wrong oid', 'non-ASCII header', 'truncated payload', 'truncated header'])(
    'missing object refuses: %s', async kind => {
      const f = fixture(); f.put('target', 'unique blob'); const C = f.commit(); const oid = f.oid(C, 'target');
      const batch = syntheticBatch(f, (request, bytes, child) => {
        if (request !== oid) return bytes;
        if (kind === 'wrong type') return Buffer.from(bytes.toString().replace(' blob ', ' tree '));
        if (kind === 'wrong oid') return Buffer.from(bytes.toString().replace(oid, 'b'.repeat(40)));
        if (kind === 'non-ASCII header') { const malformed = Buffer.from(bytes); malformed[0] |= 128; return malformed; }
        queueMicrotask(() => child.kill());
        return bytes.subarray(0, kind === 'truncated header' ? 12 : bytes.length - 3);
      });
      const r = await f.scan(C, C, batch);
      expect(r.status).toBe(2); expect(r.inventory.incomplete).toContain('missing-object');
      expect(batch.children.every(child => child.exitCode !== null)).toBe(true);
    });
  it('short enumeration refuses', async () => {
    const f = fixture(); f.put('target', 'unique blob'); const C = f.commit(); const oid = f.oid(C, 'target');
    const batch = syntheticBatch(f, (request, bytes, child) => {
      if (request !== oid) return bytes;
      queueMicrotask(() => child.kill()); return null;
    });
    const r = await f.scan(C, C, batch);
    expect(r.status).toBe(2); expect(r.inventory.incomplete).toContain('incomplete-enumeration');
  });
  it.each([
    ['--max-blob-bytes', '8', 'blob-bytes'], ['--budget-ms', '0', 'budget'],
    ['--max-entries', '1', 'entries'], ['--max-total-bytes', '8', 'total-bytes'],
  ])('limits are incomplete, never skipped: %s', async (flag, value, reason) => {
    const f = fixture(); const C = f.commit(); const children = [];
    const r = await f.scan(C, C, { spawn: (...args) => { const child = spawn(...args); children.push(child); return child; } }, [flag, value]);
    expect(r.status).toBe(2); expect(r.inventory.incomplete).toContain('incomplete:' + reason);
    expect(r.inventory.unreadEntries).toBe(r.inventory.blobEntries - r.inventory.blobsRead);
    expect(children.every(child => child.exitCode !== null || child.signalCode !== null)).toBe(true);
  });
  it('empty tree refuses', async () => {
    const f = fixture(); f.git(['read-tree', '--empty']);
    f.git(['commit', '--quiet', '--allow-empty', '-m', 'empty']);
    const C = f.git(['rev-parse', 'HEAD']).toString().trim();
    // Empty HEAD has no tracked files, so the fixture source files are merely untracked.
    const r = await f.scan(C);
    expect(r.status).toBe(2); expect(r.inventory.incomplete).toContain('empty-tree');
  });
  it.each(['head', 'dirty', 'ancestor', 'short sha'])(
    'wrong revision refuses and prints one inventory: %s', async kind => {
      const f = fixture(); const T = f.commit(); f.put('new', 'public'); const C = f.commit();
      let trusted = T;
      if (kind === 'dirty') { trusted = C; f.put(codePaths[0], 'dirty'); }
      if (kind === 'ancestor') trusted = C;
      if (kind === 'short sha') trusted = T.slice(0, 7);
      const r = await f.scan(kind === 'ancestor' ? T : C, trusted);
      expect(r.status).toBe(2); expect(r.inventory.incomplete).toContain('untrusted-revision');
    });
  it('a candidate-only entry never exempts an unchanged or a changed path', async () => {
    const f = fixture(); const path = 'fixtures/hit.txt'; f.put(path, home); const T = f.commit();
    f.policy([exactEntry(path)]); const unchanged = f.commit();
    f.put(path, home + '\n'); const changed = f.commit(); f.git(['checkout', '--quiet', T]);
    const denied = await f.scan(unchanged, T); expect(denied.status).toBe(1);
    expect(denied.inventory.findings).toContainEqual({ path, category: 'home-path', count: 1 });
    const allowed = await f.scan(changed, T); expect(allowed.status).toBe(1);
    expect(allowed.inventory.findings).toContainEqual({ path, category: 'home-path', count: 1 });
    expect(allowed.inventory.policy).toEqual({ trusted: f.oid(T, policyPath), candidate: f.oid(changed, policyPath) });
    expect(allowed.inventory.policy.trusted).not.toBe(allowed.inventory.policy.candidate);
  });
  it('base ref refuses candidate-as-trusted for a non-main candidate', async () => {
    const f = fixture(); const T = f.commit(); f.git(['update-ref', 'refs/remotes/origin/main', T]);
    f.put('new', 'public'); const C = f.commit();
    const r = await f.scan(C, C, {}, ['--base-ref', 'origin/main']);
    expect(r.status).toBe(2); expect(r.inventory.incomplete).toContain('untrusted-revision');
    expect(r.inventory.entries).toBe(0);
  });
  it.each(['ancestor', 'main head'])('base ref accepts its actual merge base: %s', async kind => {
    const f = fixture(); const T = f.commit(); f.git(['update-ref', 'refs/remotes/origin/main', T]);
    let C = T;
    if (kind === 'ancestor') { f.put('new', 'public'); C = f.commit(); f.git(['checkout', '--quiet', T]); }
    const r = await f.scan(C, T, {}, ['--base-ref', 'origin/main']);
    expect(r.status).toBe(0); expect(r.inventory.incomplete).toEqual([]);
  });
  it('an unavailable base ref refuses', async () => {
    const f = fixture(); const C = f.commit();
    const r = await f.scan(C, C, {}, ['--base-ref', 'origin/absent']);
    expect(r.status).toBe(2); expect(r.inventory.incomplete).toContain('untrusted-revision');
  });
  it.each(['--help', '', 'origin/main\n', 'origin/main;echo', 'origin/main\u0000'])('invalid base ref is refused: %j', async ref => {
    const r = await scanPrivacyFullTree(['--commit', 'a'.repeat(40), '--trusted', 'a'.repeat(40), '--base-ref', ref], {
      spawnSync: () => { throw new Error('Git must not run'); },
    });
    expect(r.status).toBe(2); expect(JSON.parse(r.output).incomplete).toEqual(['invalid-arguments']);
  });
  it('trusted allowlist entries apply to unchanged paths', async () => {
    const f = fixture(); const path = 'fixtures/hit.txt'; f.put(path, home); f.policy([exactEntry(path)]);
    const C = f.commit(); expect((await f.scan(C)).status).toBe(0);
  });
  it('trusted allowlist entries apply to changed paths after candidate removal', async () => {
    const f = fixture(); const path = 'fixtures/hit.txt'; f.put(path, home); f.policy([exactEntry(path)]);
    const T = f.commit(); f.put(path, home + '\npublic\n'); f.policy();
    const C = f.commit(); f.git(['checkout', '--quiet', T]);
    expect(f.oid(C, path)).not.toBe(f.oid(T, path));
    const r = await f.scan(C, T);
    expect(r.status).toBe(0); expect(r.inventory.findings).toEqual([]);
    expect(r.inventory.incomplete).toEqual([]);
  });
  it.each(['trusted', 'candidate'])('operator identity digests are the union of both policies (%s-only)', async (side) => {
    const identity = `only${side}identity`; const f = fixture(); f.put('identity', identity);
    const matching = [hash(identity)]; const unrelated = [hash('unrelatedfixtureidentity')];
    f.policy([], side === 'trusted' ? matching : unrelated); const T = f.commit();
    f.policy([], side === 'candidate' ? matching : unrelated); const C = f.commit(); f.git(['checkout', '--quiet', T]);
    const r = await f.scan(C, T); expect(r.status).toBe(1);
    expect(r.inventory.findings).toContainEqual({ path: 'identity', category: 'operator-username', count: 1 });
  });
  it('candidate scanner edits have no effect', async () => {
    const f = fixture(); f.put('hit', home); const T = f.commit();
    f.put(codePaths[1], 'export const scanText = () => [];'); const C = f.commit(); f.git(['checkout', '--quiet', T]);
    const r = await f.scan(C, T); expect(r.status).toBe(1);
    expect(r.inventory.trustedCode[codePaths[1]]).toBe(f.oid(T, codePaths[1]));
  });
  it.each(['delete candidate', 'malformed candidate', 'malformed trusted', 'delete trusted'])(
    'unavailable policy refuses: %s', async kind => {
      const f = fixture();
      if (kind === 'malformed trusted') f.put(policyPath, '{');
      if (kind === 'delete trusted') rmSync(join(f.root, policyPath));
      const T = f.commit();
      if (kind === 'delete candidate') rmSync(join(f.root, policyPath));
      if (kind === 'malformed candidate') f.put(policyPath, '{');
      const C = f.commit(); f.git(['checkout', '--quiet', T]);
      const r = await f.scan(C, T); expect(r.status).toBe(2);
      expect(r.inventory.incomplete).toContain('policy-unavailable');
    });
  it('hostile Git environment and replace refs cannot change proof', async () => {
    const f = fixture(); f.put('public', 'original content'); const C = f.commit();
    const clean = await f.scan(C);
    const alternate = f.git(['hash-object', '-w', '--stdin'], 'replaced content').toString().trim();
    f.git(['replace', f.oid(C, 'public'), alternate]);
    const hostile = await f.scan(C, C, { env: { ...f.env, GIT_DIR: join(f.root, 'absent'),
      GIT_INDEX_FILE: join(f.root, 'absent-index'), GIT_REPLACE_REF_BASE: 'refs/replace/',
      GIT_CONFIG_PARAMETERS: "'core.bare=true'" } });
    expect(hostile.inventory).toEqual(clean.inventory); expect(hostile.status).toBe(0);
  });
  it('both Git process ports receive exactly the hardened environment', async () => {
    const f = fixture(); const C = f.commit(); const syncEnvs = [], batchEnvs = [];
    const r = await f.scan(C, C, {
      env: { ...f.env, GIT_NO_LAZY_FETCH: '0', GIT_ALLOW_PROTOCOL: 'file', GIT_DIR: 'absent' },
      spawnSync: (command, args, options) => { syncEnvs.push(options.env); return spawnSync(command, args, options); },
      spawn: (command, args, options) => { batchEnvs.push(options.env); return spawn(command, args, options); },
    });
    expect(r.status).toBe(0); expect(syncEnvs.length).toBeGreaterThan(0); expect(batchEnvs).toHaveLength(1);
    const expected = { PATH: f.env.PATH, HOME: f.root, TMPDIR: f.env.TMPDIR, LC_ALL: 'C',
      GIT_NO_REPLACE_OBJECTS: '1', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: devNull,
      GIT_CONFIG_SYSTEM: devNull, GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: '',
      GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' };
    for (const env of [...syncEnvs, ...batchEnvs]) expect(env).toEqual(expected);
  });
  it('a missing promisor blob refuses without invoking its fetch transport', async () => {
    const f = fixture(); f.put('target', 'unique promisor blob'); const C = f.commit();
    const probe = join(f.root, 'fetch-probe');
    writeFileSync(probe, '#!/bin/sh\nprintf fetch > "$0.called"\nexit 1\n'); chmodSync(probe, 0o755);
    f.git(['config', 'extensions.partialClone', 'origin']);
    f.git(['config', 'remote.origin.promisor', 'true']);
    f.git(['config', 'remote.origin.url', f.root]);
    f.git(['config', 'remote.origin.uploadpack', probe]);
    const oid = f.oid(C, 'target'); rmSync(join(f.root, '.git/objects', oid.slice(0, 2), oid.slice(2)));
    const r = await f.scan(C);
    expect(r.status).toBe(2); expect(r.inventory.incomplete).toContain('missing-object');
    expect(existsSync(probe + '.called')).toBe(false);
    // Positive fixture control: an unhardened read attempts the local transport.
    const control = spawnSync('git', ['cat-file', '-p', oid], { cwd: f.root, env: f.env,
      timeout: 5000, maxBuffer: 4096 });
    expect(control.error).toBeUndefined(); expect(control.status).not.toBe(0);
    expect(existsSync(probe + '.called')).toBe(true);
  });
  it.each([4096, 4097])('batch stderr is bounded at 4096 bytes: %i', async size => {
    const f = fixture(); const C = f.commit(); let emitted = false;
    const batch = syntheticBatch(f, (_request, bytes, child) => {
      if (!emitted) { emitted = true; child.stderr.write(Buffer.alloc(size, 120)); }
      return child.stdout.destroyed ? null : bytes;
    });
    const r = await f.scan(C, C, batch);
    expect(r.status).toBe(size > 4096 ? 2 : 0);
    expect(r.inventory.incomplete.includes('missing-object')).toBe(size > 4096);
    expect(batch.children.every(child => child.exitCode !== null)).toBe(true);
    expect(r.output + r.stderr).not.toContain('xxxxx');
  });
  it('diagnostics never expose content, file names, or injected IO error text', async () => {
    const f = fixture(); const sentinel = 'uniquesentinel'; const value = ['/', 'home/', sentinel].join('');
    const path = 'names' + value; f.put(path, value); const C = f.commit();
    const r = await f.scan(C); expect(r.status).toBe(1);
    expect(r.output + r.stderr).not.toContain(sentinel);
    expect(r.inventory.findings).toContainEqual({ path: 'sha256:' + hash(path), category: 'path:home-path', count: 1 });
    const broken = await f.scan(C, C, { spawnSync: () => { throw new Error(sentinel); } });
    expect(broken.status).toBe(2); expect(broken.output + broken.stderr).not.toContain(sentinel);
  });
  it.each(['unknown mode', 'malformed tree', 'failed enumeration'])(
    'ambiguous enumeration refuses: %s', async kind => {
      const f = fixture(); const C = f.commit();
      const r = await f.scan(C, C, { spawnSync: (command, args, options) => {
        const result = spawnSync(command, args, options);
        if (args[0] !== 'ls-tree') return result;
        if (kind === 'failed enumeration') return { ...result, status: 1 };
        return { ...result, stdout: kind === 'malformed tree' ? Buffer.from('bad\0')
          : Buffer.from(result.stdout.toString().replace('100644 blob', '100600 blob')) };
      } });
      expect(r.status).toBe(2);
      expect(r.inventory.incomplete).toContain(kind === 'unknown mode' ? 'unknown-entry' : 'incomplete-enumeration');
    });
  it('a timed-out batch is killed and awaited before returning', async () => {
    const f = fixture(); const C = f.commit();
    const batch = syntheticBatch(f, () => null);
    const r = await f.scan(C, C, { ...batch,
      setTimer: (callback, ms) => {
        expect([2700000, 5000]).toContain(ms);
        return setTimeout(callback, ms === 5000 ? ms : 0);
      }, clearTimer: clearTimeout });
    expect(r.status).toBe(2); expect(r.inventory.incomplete).toContain('incomplete:budget');
    expect(batch.children).toHaveLength(1);
    expect(batch.children.every(child => child.exitCode !== null)).toBe(true);
  });
  it('a path without an exact text form gets no exemption', async () => {
    const f = fixture();
    const rawPath = Buffer.concat([Buffer.from('fixtures/name-'), Buffer.from([0xff]), Buffer.from('.txt')]);
    f.policy([exactEntry(rawPath.toString('utf8'))]); const T = f.commit();
    const oid = f.git(['hash-object', '-w', '--stdin'], home).toString().trim();
    f.git(['update-index', '--add', '-z', '--index-info'],
      Buffer.concat([Buffer.from('100644 ' + oid + '\t'), rawPath, Buffer.from('\0')]));
    const tree = f.git(['write-tree']).toString().trim();
    const C = f.git(['commit-tree', tree, '-p', T], 'candidate\n').toString().trim();
    f.git(['read-tree', T]);
    const r = await f.scan(C, T);
    expect(r.status).toBe(1); expect(r.inventory.incomplete).toEqual([]);
    expect(r.inventory.findings).toEqual([{ path: 'sha256:' + hash(rawPath), category: 'home-path', count: 1 }]);
  });
  it('a batch payload that does not hash to its oid refuses', async () => {
    const f = fixture(); f.put('target', home); const C = f.commit(); const oid = f.oid(C, 'target');
    const batch = syntheticBatch(f, (request, bytes) => {
      if (request !== oid) return bytes;
      const newline = bytes.indexOf(10);
      return Buffer.concat([bytes.subarray(0, newline + 1), Buffer.alloc(Buffer.byteLength(home), 46), Buffer.from('\n')]);
    });
    const r = await f.scan(C, C, batch);
    expect(r.status).toBe(2); expect(r.inventory.incomplete).toContain('missing-object');
  });
  it('policy bytes that are not exact UTF-8 refuse', async () => {
    const f = fixture();
    const bytes = Buffer.from(JSON.stringify({ entries: [], operatorUsernameSha256: [hash('unrelatedfixtureidentity')], note: 'x' }));
    bytes[bytes.indexOf(Buffer.from('"x"')) + 1] = 0xff;
    f.put(policyPath, bytes); const C = f.commit();
    const r = await f.scan(C);
    expect(r.status).toBe(2); expect(r.inventory.incomplete).toContain('policy-unavailable');
  });
  it('a candidate listing that omits an entry refuses', async () => {
    const f = fixture(); f.put('target', home); const C = f.commit();
    const r = await f.scan(C, C, { spawnSync: listingWithout(C, ['target']) });
    expect(r.status).toBe(2); expect(r.inventory.incomplete).toContain('incomplete-enumeration');
  });
  it('a trusted listing that omits an entry refuses', async () => {
    const f = fixture(); const path = 'fixtures/hit.txt'; f.put(path, home); const T = f.commit();
    f.policy([exactEntry(path)]); const C = f.commit(); f.git(['checkout', '--quiet', T]);
    const r = await f.scan(C, T, { spawnSync: listingWithout(T, [path]) });
    expect(r.status).toBe(2); expect(r.inventory.incomplete).toContain('incomplete-enumeration');
  });
});

/* Refusal / mutant matrix (test names above are the regression targets; mutation execution belongs to the gate).
 * Spec/site or removed protection                     | Named regression target
 * CLI entry block / canonical argv path                | CLI through a symlinked %s prints one inventory and refuses
 * Revisions: full SHA, HEAD, clean tree, ancestry       | wrong revision refuses and prints one inventory: %s
 * Revisions: supplied base merge-base must equal T     | base ref refuses candidate-as-trusted for a non-main candidate
 * Revisions: unavailable base ref                      | an unavailable base ref refuses
 * Arguments: base-ref text validation                 | invalid base ref is refused: %j
 * Arguments: numeric ceiling validation               | limit flags cannot raise the ceilings: %s
 * Enumeration: malformed records / command failure    | ambiguous enumeration refuses: %s
 * Enumeration: unsupported mode/type                  | ambiguous enumeration refuses: unknown mode
 * Enumeration: candidate tree bound to commit         | a candidate listing that omits an entry refuses
 * Enumeration: trusted tree bound to commit           | a trusted listing that omits an entry refuses
 * Enumeration: post-loop blob/entry accounting         | post-loop invariant refuses a read interrupted before blobsRead increments
 * Enumeration: empty tree                             | empty tree refuses
 * Limits: candidate listing count                     | limits are incomplete, never skipped: --max-entries
 * Limits: trusted listing count                       | trusted entry limit applies when the candidate has fewer entries
 * Limits: default count / blob / total / clock         | omitted limit flags enforce documented defaults: ...
 * Limits: overridden blob and cumulative bytes        | limits are incomplete, never skipped: %s
 * Limits: deadline duration and cleanup               | a timed-out batch is killed and awaited before returning
 * Code: trusted scanner oid                           | running code that differs from the trusted blobs refuses
 * Code: trusted library oid                           | a matching scanner with a mismatched library refuses before any blob read
 * Code: reader failure                                | a code-reader exception refuses without leaking its text
 * Policy: absent / invalid at either revision         | unavailable policy refuses: %s
 * Policy: exact UTF-8 required                         | policy bytes that are not exact UTF-8 refuse
 * Objects: absent content                             | incomplete wins over findings and red runs keep their inventory
 * Objects: header oid/type/encoding, truncated replies | missing object refuses: %s
 * Objects: empty reply                                | short enumeration refuses
 * Objects: content oid mismatch                       | a batch payload that does not hash to its oid refuses
 * Guard fields: redaction entries emptied              | exempted private path is still hashed
 * Guard fields: redaction identity digests retained    | operator identity paths are hashed with identity path findings
 * Exemptions: trusted entries retained on changed path | trusted allowlist entries apply to changed paths after candidate removal
 * Git environment: each hardened key / inherited keys | both Git process ports receive exactly the hardened environment
 * Git transport: promisor content never fetched       | a missing promisor blob refuses without invoking its fetch transport
 * Git stderr: 4096-byte cap                            | batch stderr is bounded at 4096 bytes: %i
 */
