import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  readlinkSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cloneNodeModulesInstaller as rebuildInstaller } from '../daemon-rebuild/rebuild-job.mjs';
import { cloneNodeModulesInstaller as healthWatchInstaller } from '../../conveyor/health-watch-job.mjs';
import { ensureNodeModulesStore, lockfileKey, snapshotsRoot } from '../daemon-job-snapshots.mjs';

const LOCK = '{"lockfileVersion":3,"packages":{}}\n';
const NOW = new Date('2026-11-30T07:00:00.000Z');

describe.each([
  ['rebuild', rebuildInstaller],
  ['health-watch', healthWatchInstaller],
])('%s clone store installer', (_name, makeInstaller) => {
  let root, source, into, exec, fallback, restricted;
  const put = (path, bytes) => writeFileSync(path, bytes);
  const cacheFile = (dir) => join(dir, 'node_modules', '.vite', 'vitest', 'results.json');
  const fingerprint = (path) => ({
    sha256: createHash('sha256').update(readFileSync(path)).digest('hex'),
    size: statSync(path).size,
    mtimeMs: statSync(path).mtimeMs,
  });
  const copy = (command, args, options) => {
    if (command !== 'cp') throw new Error(`unexpected child: ${command}`);
    return execFileSync(command, args, {
      ...options, cwd: root, env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' }, maxBuffer: 1024 * 1024,
    });
  };
  const install = (target = into) => makeInstaller(source, { exec, fallback })(target);
  const denyCacheRemoval = () => {
    exec.mockImplementation((command, args, options) => {
      // Exercise a successful clone branch even on filesystems without clonefile support.
      const result = copy(command, ['-R', ...args.slice(1)], options);
      const path = join(args[2], '.vite', 'vitest');
      restricted.push(path);
      chmodSync(path, 0o500);
      return result;
    });
  };
  const restorePermissions = () => {
    for (const path of restricted) if (existsSync(path)) chmodSync(path, 0o700);
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    root = mkdtempSync(join(realpathSync(tmpdir()), 'we-store-no-vite-'));
    source = join(root, 'source');
    into = join(root, 'into');
    restricted = [];
    for (const dir of [source, into]) {
      mkdirSync(dir);
      put(join(dir, 'package.json'), '{}\n');
      put(join(dir, 'package-lock.json'), LOCK);
    }
    for (const name of ['pkg', '.bin', '.cache', '.vite/vitest']) {
      mkdirSync(join(source, 'node_modules', name), { recursive: true });
    }
    put(join(source, 'node_modules', 'pkg', 'index.js'), 'export const value = 42;\n');
    symlinkSync('../pkg/index.js', join(source, 'node_modules', '.bin', 'x'));
    put(join(source, 'node_modules', '.cache', 'keep'), Buffer.from([0, 1, 255, 10]));
    put(cacheFile(source), '{"results":["source-only"]}\n');
    utimesSync(cacheFile(source), NOW, NOW);
    exec = vi.fn(copy);
    fallback = vi.fn(() => { throw new Error('unexpected npm fallback'); });
  });

  afterEach(() => {
    restorePermissions();
    rmSync(root, { recursive: true, force: true });
    vi.useRealTimers();
  });

  it('clone installer drops .vite', () => {
    install();
    expect(existsSync(join(into, 'node_modules', '.vite'))).toBe(false);
    expect(fallback).not.toHaveBeenCalled();
  });

  it('other entries kept exactly', () => {
    install();
    for (const name of ['pkg/index.js', '.cache/keep']) {
      expect(readFileSync(join(into, 'node_modules', name))).toEqual(readFileSync(join(source, 'node_modules', name)));
    }
    expect(lstatSync(join(into, 'node_modules', '.bin', 'x')).isSymbolicLink()).toBe(true);
    expect(readlinkSync(join(into, 'node_modules', '.bin', 'x'))).toBe('../pkg/index.js');
  });

  it('source cache untouched', () => {
    const before = fingerprint(cacheFile(source));
    install();
    expect(fingerprint(cacheFile(source))).toEqual(before);
  });

  it.each(['clone-copy', 'plain-copy', 'partial-clone-copy-retry'])('symlink-root installation preserves source cache (%s)', (mode) => {
    const shared = join(root, 'shared-node-modules');
    renameSync(join(source, 'node_modules'), shared);
    symlinkSync(shared, join(source, 'node_modules'), 'dir');
    const before = fingerprint(cacheFile(source));
    exec.mockImplementation((command, args, options) => {
      if (args[0] === '-cR' && mode !== 'clone-copy') {
        if (mode === 'partial-clone-copy-retry') mkdirSync(join(into, 'node_modules', 'pkg'), { recursive: true });
        throw new Error('clonefile unavailable');
      }
      // Real cp, with a successful clone branch on filesystems without clonefile support.
      return copy(command, ['-R', ...args.slice(1)], options);
    });
    install();
    expect(existsSync(cacheFile(source))).toBe(true);
    expect(fingerprint(cacheFile(source))).toEqual(before);
    expect(readlinkSync(join(source, 'node_modules'))).toBe(shared);
    expect(lstatSync(join(into, 'node_modules')).isSymbolicLink()).toBe(false);
    expect(existsSync(join(into, 'node_modules', 'node_modules'))).toBe(false);
    expect(existsSync(join(into, 'node_modules', '.vite'))).toBe(false);
    expect(readFileSync(join(into, 'node_modules', 'pkg', 'index.js'))).toEqual(readFileSync(join(shared, 'pkg', 'index.js')));
    expect(fallback).not.toHaveBeenCalled();
  });

  it('plain-copy path also drops .vite', () => {
    exec.mockImplementation((command, args, options) => {
      if (args[0] === '-cR') throw new Error('clonefile unavailable');
      return copy(command, args, options);
    });
    install();
    expect(exec.mock.calls.map(([, args]) => args[0])).toEqual(['-cR', '-R']);
    expect(existsSync(join(into, 'node_modules', '.vite'))).toBe(false);
  });

  it('partial-clone-copy-retry', () => {
    exec.mockImplementation((command, args, options) => {
      if (args[0] === '-cR') {
        mkdirSync(join(into, 'node_modules', 'pkg'), { recursive: true });
        throw new Error('partial clone copy');
      }
      return copy(command, args, options);
    });
    install();
    expect(existsSync(join(into, 'node_modules', 'pkg', 'index.js'))).toBe(true);
    expect(existsSync(join(into, 'node_modules', 'node_modules'))).toBe(false);
    expect(existsSync(join(into, 'node_modules', '.vite'))).toBe(false);
  });

  it('plain-copy failure propagates', () => {
    exec.mockImplementation(() => { throw new Error('copy failed'); });
    expect(() => install()).toThrow('copy failed');
    expect(exec.mock.calls.map(([, args]) => args[0])).toEqual(['-cR', '-R']);
    expect(fallback).not.toHaveBeenCalled();
  });

  it('successful-clone-removal-failure-does-not-retry', () => {
    denyCacheRemoval();
    expect(() => install()).toThrow(/EACCES|EPERM/);
    expect(exec.mock.calls.map(([, args]) => args[0])).toEqual(['-cR']);
    expect(fallback).not.toHaveBeenCalled();
  });

  it('removal failure publishes no store', () => {
    denyCacheRemoval();
    const jobsDir = join(root, 'jobs');
    // End the injected permission fault before buildOnce's real cleanup runs.
    const transientFault = (target) => {
      try { install(target); } finally { restorePermissions(); }
    };
    expect(() => ensureNodeModulesStore({ jobsDir, sourceDir: source, install: transientFault })).toThrow(/EACCES|EPERM/);
    const stores = join(snapshotsRoot(jobsDir), 'node-modules');
    expect(existsSync(join(stores, lockfileKey(LOCK)))).toBe(false);
    expect(readdirSync(stores)).toEqual([]);
    expect(exec.mock.calls.map(([, args]) => args[0])).toEqual(['-cR']);
    expect(fallback).not.toHaveBeenCalled();
  });

  it('completed store keeps its cache', () => {
    const jobsDir = join(root, 'jobs');
    const key = lockfileKey(LOCK);
    const dir = join(snapshotsRoot(jobsDir), 'node-modules', key);
    mkdirSync(join(dir, 'node_modules', '.vite', 'vitest'), { recursive: true });
    put(cacheFile(dir), 'completed-store-cache');
    put(join(dir, '.snapshot-complete'), `${NOW.toISOString()}\n`);
    const before = fingerprint(cacheFile(dir));
    const installer = vi.fn(makeInstaller(source, { exec, fallback }));
    expect(ensureNodeModulesStore({ jobsDir, sourceDir: source, install: installer })).toEqual({ key, dir });
    expect(installer).not.toHaveBeenCalled();
    expect(exec).not.toHaveBeenCalled();
    expect(fingerprint(cacheFile(dir))).toEqual(before);
  });

  it('no .vite is fine', () => {
    rmSync(join(source, 'node_modules', '.vite'), { recursive: true });
    expect(() => install()).not.toThrow();
    expect(existsSync(join(into, 'node_modules', 'pkg', 'index.js'))).toBe(true);
    expect(fallback).not.toHaveBeenCalled();
  });

  it('missing source uses fallback', () => {
    rmSync(join(source, 'node_modules'), { recursive: true });
    fallback.mockImplementation(() => {});
    install();
    expect(fallback).toHaveBeenCalledTimes(1);
    expect(fallback).toHaveBeenCalledWith(into);
    expect(exec).not.toHaveBeenCalled();
  });

  it('lockfile mismatch uses fallback', () => {
    put(join(into, 'package-lock.json'), '{"different":true}\n');
    fallback.mockImplementation(() => {});
    install();
    expect(fallback).toHaveBeenCalledTimes(1);
    expect(fallback).toHaveBeenCalledWith(into);
    expect(exec).not.toHaveBeenCalled();
    expect(existsSync(join(into, 'node_modules'))).toBe(false);
  });
});
