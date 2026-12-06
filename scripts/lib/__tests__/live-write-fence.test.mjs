import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fenceContext, liveWriteTarget, fixtureRootValue, fenceNodeOptions, installLiveWriteFence } from '../live-write-fence.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const file = 'scripts/lib/__tests__/live-write-fence.test.mjs';
const settings = { guardedRoots: [{ id: 'lane-pool', path: '~/workspace/.lanes' }], siblingRepos: ['frontierui'] };
let base, home, pool, checkout, ctx, log, mockHome;
beforeEach(() => {
  base = fs.mkdtempSync(join(tmpdir(), 'fence-test-'));
  home = join(base, 'account'); pool = join(home, 'workspace/.lanes');
  checkout = join(pool, 'lane-under-test');
  fs.mkdirSync(join(pool, '.admission/heavy'), { recursive: true });
  log = join(pool, '.admission/heavy/remote-fallbacks.jsonl');
  fs.writeFileSync(log, 'one\ntwo\nthree\n');
  mockHome = join(base, 'account-home.mjs');
  fs.writeFileSync(mockHome, `import os from 'node:os'; import { syncBuiltinESMExports } from 'node:module'; os.userInfo = () => ({homedir: ${JSON.stringify(home)}}); syncBuiltinESMExports();`);
  ctx = fenceContext({ realHome: home, repoRoot: checkout, settings });
});
afterEach(() => fs.rmSync(base, { recursive: true, force: true }));
function child(code, overrides = {}) {
  return spawnSync(process.execPath, ['-e', code], { cwd: base, encoding: 'utf8', timeout: 10000, maxBuffer: 1024 * 1024,
    env: { PATH: process.env.PATH, TMPDIR: base, HOME: join(base, 'fake-home'), WE_UNDER_TEST: '1', WE_TEST_HERMETIC: '1',
      NODE_OPTIONS: fenceNodeOptions(`--import=${pathToFileURL(mockHome).href}`), LIVE_FENCE_EXTRA_ROOTS: pool,
      WE_HERMETIC_VIOLATIONS_DIR: join(base, 'violations'), WE_HERMETIC_TEST_ID: 'probe', ...overrides } });
}
const js = JSON.stringify;
it.each(['mkdirSync', 'appendFileSync', 'renameSync'])('F1 live write from a test child fails: %s', name => {
  const target = name === 'appendFileSync' ? log : join(pool, '.fence-probe');
  const source = join(base, 'source'); fs.writeFileSync(source, 'source');
  const args = name === 'mkdirSync' ? [target] : name === 'renameSync' ? [source, target] : [target, 'x'];
  const result = child(`require('node:fs').${name}(...${js(args)})`);
  expect(result.status, result.stderr).not.toBe(0);
  expect(result.stderr).toContain('EHERMETIC');
  expect(fs.readFileSync(join(base, 'violations/violations.tsv'), 'utf8')).toBe(`probe\tfs.${name}\t${target} (lane-pool)\n`);
  expect(fs.readFileSync(log, 'utf8')).toBe('one\ntwo\nthree\n');
  if (name !== 'appendFileSync') expect(fs.existsSync(target)).toBe(false);
});
it('F1b recording failure refuses the write and prints the violation even when swallowed', () => {
  const result = child(`try { require('fs').appendFileSync(${js(log)}, 'x') } catch {}`, { WE_HERMETIC_VIOLATIONS_DIR: '' });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(`probe\tfs.appendFileSync\t${log} (lane-pool)`);
  expect(fs.readFileSync(log, 'utf8')).toBe('one\ntwo\nthree\n');
});
it('F2 the temp root is honored, preserving deliberate private sentinels', () => {
  const privatePath = join(base, 'private');
  const alias = join(base, 'alias'); fs.symlinkSync(pool, alias);
  for (const inherited of [undefined, pool, `${pool}/`, alias])
    expect(fixtureRootValue({ inherited, privatePath, ctx })).toBe(privatePath);
  expect(fixtureRootValue({ inherited: base, privatePath, ctx })).toBe(base);
  expect(liveWriteTarget(process.env.LANE_POOL_ROOT, ctx)).toBeNull();
});
it('F3 checkout under test, sibling repos and temp paths are not fenced', () => {
  for (const target of [checkout, join(dirname(checkout), 'frontierui/x'), join(base, 'temp')])
    expect(liveWriteTarget(target, ctx)).toBeNull();
  for (const target of [join(pool, 'lane-other/x'), join(pool, '.admission/heavy/x')])
    expect(liveWriteTarget(target, ctx)).toMatchObject({ id: 'lane-pool' });
});
it('F3b exemptions are write-specific and canonical', () => {
  expect(liveWriteTarget(join(pool, 'lane-other/node_modules/x'), ctx)).not.toBeNull();
  expect(liveWriteTarget(join(checkout, 'node_modules/x'), ctx)).toBeNull();
  const alias = join(base, 'alias'); fs.symlinkSync(pool, alias);
  expect(liveWriteTarget(join(alias, 'missing/x'), ctx)).not.toBeNull();
  const realPool = join(base, 'physical'); fs.renameSync(pool, realPool); fs.symlinkSync(realPool, pool);
  expect(liveWriteTarget(join(realPool, 'missing/x'), ctx)).not.toBeNull();
});
it.each(['sync', 'callback', 'promise'].flatMap(api =>
  ['unlink', 'rm', 'rename-source', 'rename-destination'].map(operation => [api, operation])))
('F3c temporary symlink removal succeeds while guarded directory entries remain protected: %s %s', (api, operation) => {
  const temporary = join(base, 'temporary-link'), moved = join(base, 'moved');
  const source = join(base, 'replacement'), outside = join(base, 'outside');
  const guarded = join(pool, 'guarded-link'), alias = join(base, 'pool-alias');
  fs.writeFileSync(source, 'replacement'); fs.writeFileSync(outside, 'outside');
  fs.symlinkSync(pool, temporary); fs.symlinkSync(outside, guarded); fs.symlinkSync(pool, alias);
  const name = operation.startsWith('rename') ? 'rename' : operation;
  const safeArgs = operation === 'rename-source' ? [temporary, moved]
    : operation === 'rename-destination' ? [source, temporary] : [temporary];
  const guardedArgs = path => operation === 'rename-source' ? [path, moved]
    : operation === 'rename-destination' ? [outside, path] : [path];
  const result = child(`(async () => {
    const fs = require('node:fs'), assert = require('node:assert/strict');
    const call = ${js(api)} === 'sync' ? fs[${js(name + 'Sync')}]
      : ${js(api)} === 'promise' ? fs.promises[${js(name)}] : require('node:util').promisify(fs[${js(name)}]);
    assert.throws(() => fs.writeFileSync(${js(temporary)}, 'bad'), { code: 'EHERMETIC' });
    fs.rmSync(${js(join(base, 'violations'))}, { recursive: true });
    await call(...${js(safeArgs)});
    assert.equal(fs.existsSync(${js(join(base, 'violations'))}), false);
    for (const args of ${js([guardedArgs(guarded), guardedArgs(join(alias, 'guarded-link'))])}) {
      await assert.rejects(async () => call(...args), { code: 'EHERMETIC' });
    }
    await assert.rejects(async () => fs.writeFileSync(${js(join(alias, '.admission/heavy/remote-fallbacks.jsonl'))}, 'bad'), { code: 'EHERMETIC' });
  })().catch(error => { console.error(error); process.exitCode = 1; });`);
  expect(result.status, result.stderr).toBe(0);
  expect(fs.lstatSync(guarded).isSymbolicLink()).toBe(true);
  expect(fs.readFileSync(outside, 'utf8')).toBe('outside');
  expect(fs.readFileSync(log, 'utf8')).toBe('one\ntwo\nthree\n');
  if (operation === 'rename-source') expect(fs.lstatSync(moved).isSymbolicLink()).toBe(true);
  else if (operation === 'rename-destination') expect(fs.readFileSync(temporary, 'utf8')).toBe('replacement');
  else expect(fs.existsSync(temporary)).toBe(false);
});
it('F3d directory-entry mutations protect the guarded root when the root itself is a symlink', () => {
  const physical = join(base, 'physical');
  fs.renameSync(pool, physical); fs.symlinkSync(physical, pool);
  expect(liveWriteTarget(pool, ctx, true)).toMatchObject({ id: 'lane-pool' });
  expect(liveWriteTarget(physical, ctx, true)).toMatchObject({ id: 'lane-pool' });
});
it('F4 production and hermetic-off behavior is unchanged', () => {
  for (const env of [{}, { WE_UNDER_TEST: '1', WE_TEST_HERMETIC: '0' }]) {
    const write = vi.fn(), stub = { appendFileSync: write }, stubP = { appendFile: write };
    expect(installLiveWriteFence({ env, ctx, fs: stub, fsPromises: stubP })).toBeNull();
    expect(stub.appendFileSync).toBe(write); expect(stubP.appendFile).toBe(write);
  }
  const result = child(`const fs = require('fs'); fs.appendFileSync(${js(log)}, 'ok'); console.log(fs.appendFileSync.name)`, { WE_UNDER_TEST: '' });
  expect(result.status, result.stderr).toBe(0); expect(result.stdout.trim()).toBe('appendFileSync');
  expect(fs.readFileSync(log, 'utf8')).toBe('one\ntwo\nthree\nok');
});
it.each([{}, { WE_HERMETIC_MODE: 'report' }, { WE_HERMETIC_DEBT: '1' }])('F5 all modes refuse writes: %j', mode => {
  const write = vi.fn(), record = vi.fn(), stub = { appendFileSync: write };
  installLiveWriteFence({ env: { WE_UNDER_TEST: '1', ...mode }, ctx, fs: stub, fsPromises: {}, record });
  expect(() => stub.appendFileSync(join(pool, 'x'), 'x')).toThrow(expect.objectContaining({ code: 'EHERMETIC' }));
  expect(record).toHaveBeenCalledOnce(); expect(write).not.toHaveBeenCalled();
});
it('F6 fenceNodeOptions is idempotent and keeps existing options', () => {
  const once = fenceNodeOptions('--max-old-space-size=256');
  expect(fenceNodeOptions(once)).toBe(once);
  expect(once).toContain('--max-old-space-size=256');
  expect(once.match(/--import=/g)).toHaveLength(1);
});
it('all listed sync, callback and promise writes check their destination before calling fs', () => {
  const definitions = { writeFile: [0], appendFile: [0], mkdir: [0], rename: [0, 1], copyFile: [1], cp: [1],
    rm: [0], rmdir: [0], unlink: [0], symlink: [1], truncate: [0], open: [0], createWriteStream: [0] };
  const stub = { mkdirSync: vi.fn(), appendFileSync: vi.fn() }, promises = {}, originals = [];
  for (const name of Object.keys(definitions)) {
    for (const [host, key] of [[stub, name], [stub, `${name}Sync`], [promises, name]]) {
      host[key] = vi.fn(); originals.push(host[key]);
    }
  }
  const record = vi.fn();
  installLiveWriteFence({ env: { VITEST: '1' }, ctx, fs: stub, fsPromises: promises, record });
  let count = 0;
  for (const [name, indexes] of Object.entries(definitions)) {
    for (const index of indexes) {
      const args = [join(base, 'safe'), name === 'open' ? 'w' : join(base, 'safe-destination')];
      args[index] = join(pool, 'blocked');
      for (const [host, key] of [[stub, name], [stub, `${name}Sync`], [promises, name]]) {
        expect(() => host[key](...args)).toThrow(expect.objectContaining({ code: 'EHERMETIC' }));
        count++;
      }
    }
  }
  expect(record).toHaveBeenCalledTimes(count);
  for (const original of originals) expect(original).not.toHaveBeenCalled();
});
it('open flags distinguish read from write, and URL and Buffer paths are fenced', () => {
  const open = vi.fn(), stub = { openSync: open }, record = vi.fn();
  installLiveWriteFence({ env: { WE_UNDER_TEST: '1' }, ctx, fs: stub, fsPromises: {}, record });
  const target = join(pool, 'x');
  for (const flags of ['r', fs.constants.O_RDONLY]) stub.openSync(target, flags);
  expect(open).toHaveBeenCalledTimes(2);
  for (const flags of ['w', 'a', 'r+', fs.constants.O_WRONLY, fs.constants.O_RDWR, fs.constants.O_CREAT])
    for (const path of [pathToFileURL(target), Buffer.from(target)])
      expect(() => stub.openSync(path, flags)).toThrow(expect.objectContaining({ code: 'EHERMETIC' }));
  expect(open).toHaveBeenCalledTimes(2);
});
it('recording mkdir and append failures refuse the write with an operator-visible stderr fallback', () => {
  for (const failure of ['mkdir', 'append']) {
    const sink = join(base, `bad-${failure}`);
    if (failure === 'mkdir') fs.writeFileSync(sink, 'not a directory');
    else fs.mkdirSync(join(sink, 'violations.tsv'), { recursive: true });
    const result = child(`try { require('fs').appendFileSync(${js(log)}, 'x') } catch {}`, { WE_HERMETIC_VIOLATIONS_DIR: sink });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('probe\tfs.appendFileSync\t');
    expect(fs.readFileSync(log, 'utf8')).toBe('one\ntwo\nthree\n');
  }
});

// Nested Vitest uses a minimal fixture config, the real setup/hooks, and an injected account home.
// No host home lookup, checkout scan, git, gh, process discovery or clock is used as evidence.
function nested(probe) {
  const config = join(base, 'vitest.config.mjs');
  fs.writeFileSync(config, `export default { test: { environment: 'node', setupFiles: [${js(join(repo, 'vitest.setup.ts'))}], pool: 'forks', poolOptions: { forks: { singleFork: true } }, env: { WE_TEST_HERMETIC: '1' } } };`);
  return spawnSync(process.execPath, [join(repo, 'node_modules/vitest/vitest.mjs'), 'run', '--root', repo, '--config', config, file, '-t', `${probe} probe`], {
    cwd: base, encoding: 'utf8', timeout: 30000, maxBuffer: 2 * 1024 * 1024,
    env: { PATH: process.env.PATH, TMPDIR: base, HOME: join(base, 'fake-home'), NODE_OPTIONS: `--import=${pathToFileURL(mockHome).href}`,
      FENCE_PROBE: probe, FENCE_POOL: pool, LANE_POOL_ROOT: pool, LIVE_FENCE_EXTRA_ROOTS: pool },
  });
}
it.skipIf(Boolean(process.env.FENCE_PROBE))('F1b swallowed error fails the test through the real hooks, starting with no violations dir', () => {
  const result = nested('swallow');
  expect(result.status, result.stderr + result.stdout).not.toBe(0);
  expect(result.stderr + result.stdout).toContain('live GitHub/backlog access in test');
  expect(fs.readFileSync(log, 'utf8')).toBe('one\ntwo\nthree\n');
}, 35000);
it.skipIf(process.env.FENCE_PROBE !== 'swallow')('swallow probe', () => {
  expect(fs.existsSync(process.env.WE_HERMETIC_VIOLATIONS_DIR)).toBe(false);
  const result = spawnSync(process.execPath, ['-e', `try { require('fs').appendFileSync(${js(join(process.env.FENCE_POOL, '.admission/heavy/remote-fallbacks.jsonl'))}, 'x') } catch {}`], {
    cwd: base, env: { ...process.env, LIVE_FENCE_EXTRA_ROOTS: process.env.FENCE_POOL }, encoding: 'utf8', timeout: 5000, maxBuffer: 1024 * 1024,
  });
  expect(result.status, result.stderr).toBe(0);
});
it.skipIf(Boolean(process.env.FENCE_PROBE))('F7 bootstrap replaces a live inherited pool and the child inherits the replacement', () => {
  const result = nested('bootstrap');
  expect(result.status, result.stdout + result.stderr).toBe(0);
}, 35000);
it.skipIf(process.env.FENCE_PROBE !== 'bootstrap')('bootstrap probe', () => {
  expect(process.env.LANE_POOL_ROOT).not.toBe(process.env.FENCE_POOL);
  expect(process.env.LANE_POOL_ROOT).toBe(join(dirname(process.env.WE_HERMETIC_VIOLATIONS_DIR), 'lanes'));
  const result = spawnSync(process.execPath, ['-p', 'process.env.LANE_POOL_ROOT'], { cwd: base, env: process.env, encoding: 'utf8', timeout: 5000, maxBuffer: 1024 * 1024 });
  expect(result.status, result.stderr).toBe(0); expect(result.stdout.trim()).toBe(process.env.LANE_POOL_ROOT);
});
