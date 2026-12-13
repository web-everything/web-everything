import { afterEach, beforeEach, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { baseDirectory } from '../readiness/forge-exec-bases.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const setupUrl = pathToFileURL(join(repoRoot, 'vitest.globalSetup.mjs')).href;
const tmpRootUrl = pathToFileURL(join(repoRoot, 'scripts/lib/test-tmp-root.mjs')).href;
const seatPoolUrl = pathToFileURL(join(repoRoot, 'scripts/lib/review-seat-pool.mjs')).href;
let fixture;
let env;

beforeEach(() => {
  fixture = mkdtempSync(join(tmpdir(), 'we-umask-pin-'));
  for (const name of ['bin', 'cwd', 'home', 'tmp']) mkdirSync(join(fixture, name));
  // Setup resolves git on PATH while writing its shims; it must see only fixture evidence.
  writeFileSync(join(fixture, 'bin', 'git'), '#!/bin/sh\nexit 99\n', { mode: 0o755 });
  symlinkSync('/bin/sh', join(fixture, 'bin', 'sh'));
  env = {
    PATH: join(fixture, 'bin'), HOME: join(fixture, 'home'),
    TMPDIR: join(fixture, 'tmp'), TMP: join(fixture, 'tmp'), TEMP: join(fixture, 'tmp'),
    WE_TMP_LEAK_MODE: 'fail', WE_TMP_LEAK_MAX: '0', WE_TMP_LEAK_KEEP: '0',
  };
});

afterEach(() => rmSync(fixture, { recursive: true, force: true }));

// Each child has a fresh TMPDIR, cwd, PATH and clock. Only the real module URLs cross into it.
// Instrument built-ins before importing setup so its native ESM imports see the injected boundaries.
const childSource = String.raw`
  import assert from 'node:assert/strict';
  import cp from 'node:child_process';
  import fs from 'node:fs';
  import { syncBuiltinESMExports } from 'node:module';
  import { tmpdir } from 'node:os';
  import { dirname, join } from 'node:path';

  const [mode, setupUrl, tmpRootUrl, seatPoolUrl, fixture] = process.argv.slice(1);
  Date.now = () => 1_700_000_000_000;
  const externalCalls = [];
  cp.spawnSync = (...args) => {
    externalCalls.push(args);
    throw new Error('unexpected external call: ' + args[0]);
  };
  syncBuiltinESMExports();
  process.umask(0o002);
  const { runRootParentName } = await import(tmpRootUrl);
  const parent = join(fs.realpathSync(tmpdir()), runRootParentName());
  assert.equal(fs.existsSync(parent), false, 'run-root parent must start absent');

  if (mode === 'setup-failure') {
    const injected = new Error('injected parent-creation failure');
    const calls = [];
    let boundaryMask;
    const originalUmask = process.umask.bind(process);
    process.umask = (mask) => {
      const previous = mask === undefined ? originalUmask() : originalUmask(mask);
      calls.push({ mask: mask ?? null, previous });
      return previous;
    };
    const originalMkdir = fs.mkdirSync;
    fs.mkdirSync = (path, ...args) => {
      if (path === parent) {
        boundaryMask = process.umask();
        throw injected;
      }
      return originalMkdir(path, ...args);
    };
    syncBuiltinESMExports();
    const { default: setup } = await import(setupUrl);
    let caught;
    try { setup(); } catch (error) { caught = error; }
    const finalMask = process.umask();
    console.log(JSON.stringify({ sameError: caught === injected, boundaryMask, calls, finalMask }));
  } else {
    const { default: setup } = await import(setupUrl);
    const teardown = setup();
    const root = process.env.TMPDIR;
    const afterSetup = process.umask();
    assert.equal(dirname(root), parent, 'parent must derive from os.tmpdir() and runRootParentName');
    let result;
    if (mode === 'teardown-failure') {
      assert.notEqual(process.getuid(), 0, 'run as non-root');
      const originalRm = fs.rmSync;
      let removalError;
      fs.rmSync = (...args) => {
        try { return originalRm(...args); }
        catch (error) { removalError = error; throw error; }
      };
      syncBuiltinESMExports();
      fs.chmodSync(parent, 0o500);
      let caught;
      try { teardown(); } catch (error) { caught = error; }
      finally { fs.chmodSync(parent, 0o700); }
      result = { code: caught?.code, sameError: !!caught && caught === removalError, finalMask: process.umask() };
    } else {
      try {
        if (mode === 'seat-pool') {
          const { acquireSeatSlot } = await import(seatPoolUrl);
          const lanePath = join(fixture, 'lane');
          const poolDir = join(fixture, 'pool');
          fs.mkdirSync(lanePath);
          fs.mkdirSync(poolDir);
          fs.chmodSync(poolDir, 0o775);
          let lsofCalls = 0;
          let caught;
          try {
            acquireSeatSlot({ lanePath, rev: 'a'.repeat(40), poolDir, now: () => 1234,
              runLsof: (command, args) => {
                assert.equal(command, 'lsof');
                assert.deepEqual(args, ['-a', '-d', 'cwd', '-Fn']);
                lsofCalls++;
                return { status: 1, stdout: '', stderr: '' };
              } });
          } catch (error) { caught = error; }
          result = { message: caught?.message, lsofCalls, externalCalls };
        } else {
          result = { parentMode: fs.statSync(parent).mode & 0o777,
            rootMode: fs.statSync(root).mode & 0o777, afterSetup };
        }
      } finally { teardown(); }
      Object.assign(result, { finalMask: process.umask(), rootExists: fs.existsSync(root),
        parentEntries: fs.readdirSync(parent) });
      assert.equal(process.env.TMPDIR, join(fixture, 'tmp'));
    }
    console.log(JSON.stringify(result));
  }
`;

function runChild(mode) {
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', childSource,
    mode, setupUrl, tmpRootUrl, seatPoolUrl, fixture], {
    cwd: join(fixture, 'cwd'), env, encoding: 'utf8', timeout: 10_000, maxBuffer: 128 * 1024,
  });
  expect(child.error, child.stderr).toBeUndefined();
  expect(child.status, child.stderr).toBe(0);
  return JSON.parse(child.stdout);
}

it('umask pin: worker sees 0022', () => {
  expect(process.umask()).toBe(0o022);
});

it('umask pin: spawned child sees 0022', () => {
  const child = spawnSync('sh', ['-c', 'umask'], {
    cwd: join(fixture, 'cwd'), env, encoding: 'utf8', timeout: 10_000, maxBuffer: 1024,
  });
  expect(child.error, child.stderr).toBeUndefined();
  expect(child.status, child.stderr).toBe(0);
  expect(child.stdout.trim()).toBe('0022');
});

it('umask pin: run-root parent not group-writable', () => {
  const result = runChild('modes');
  expect(result.parentMode & 0o022).toBe(0);
  expect(result.rootMode).toBe(0o700);
});

it('umask pin: teardown restores', () => {
  expect(runChild('lifecycle')).toMatchObject({ afterSetup: 0o022, finalMask: 0o002,
    rootExists: false, parentEntries: [] });
});

it('umask pin: setup failure restores', () => {
  const result = runChild('setup-failure');
  expect(result.sameError).toBe(true);
  expect(result.boundaryMask).toBe(0o022);
  expect(result.calls.filter(({ mask }) => mask !== null)).toEqual([
    { mask: 0o022, previous: 0o002 }, { mask: 0o002, previous: 0o022 },
  ]);
  expect(result.finalMask).toBe(0o002);
});

it('umask pin: teardown failure restores', () => {
  expect(runChild('teardown-failure')).toEqual({ code: 'EACCES', sameError: true, finalMask: 0o002 });
});

it('umask pin: guards still refuse', async () => {
  const unsafe = join(fixture, 'unsafe-base');
  mkdirSync(unsafe);
  chmodSync(unsafe, 0o775);
  await expect(baseDirectory(unsafe)).rejects.toThrow('Unsafe base directory');
});

it('umask pin: seat pool still refuses', () => {
  expect(runChild('seat-pool')).toMatchObject({
    message: expect.stringContaining('not a private directory'), lsofCalls: 1, externalCalls: [],
  });
});
