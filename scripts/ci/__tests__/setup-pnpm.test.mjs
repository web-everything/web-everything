// @vitest-environment node
import { afterAll, describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { checkRepository, pinnedPnpm, verified, WORKSPACE } from '../setup-pnpm.mjs';

const read = (name) => readFileSync(resolve(name), 'utf8');
const real = {
  names: readdirSync('.'), manifest: read('package.json'), workspace: read('pnpm-workspace.yaml'), lock: read('pnpm-lock.yaml'),
};
const manifest = (fields) => JSON.stringify({ ...JSON.parse(real.manifest), ...fields });
const engine = (packageManager) => ({ manifest: manifest({ devEngines: { packageManager } }) });
const HASH_A = 'A'.repeat(86) + '==';
const HASH_B = 'B'.repeat(86) + '==';
const pinEntry = (hash) => `  '@pnpm/exe.linux-x64@1.2.3':\n    resolution: {integrity: sha512-${hash}}\n`;
const lockOf = (own, project = 'packages: {}\n') =>
  `---\nimporters:\n  .:\n    configDependencies: {}\npackages:\n${own}\n---\n${project}`;
const pin = (lock, platform = 'linux-x64', packageManager = 'pnpm@1.2.3') =>
  pinnedPnpm({ manifest: JSON.stringify({ packageManager }), lock, platform });

describe('setup-pnpm: what the repository may hold', () => {
  it('this repository passes: seven build scripts, the exact settings, no pnpmfile, no config dependency', () => {
    expect(() => checkRepository(real)).not.toThrow();
    expect(WORKSPACE.filter((line) => /^ {2}.*: true$/.test(line))).toHaveLength(7);
  });
  it('the devEngines range of the shared setup passes', () => {
    expect(() => checkRepository({ ...real, ...engine({ name: 'pnpm', version: '>=12.18.0 <13.0.0', onFail: 'error' }) })).not.toThrow();
  });
  it.each([
    ['.pnpmfile.cjs', { names: [...real.names, '.pnpmfile.cjs'] }, 'is not allowed'],
    ['.pnpmfile.mjs', { names: [...real.names, '.pnpmfile.mjs'] }, 'is not allowed'],
    ['pnpmfile.js', { names: [...real.names, 'pnpmfile.js'] }, 'is not allowed'],
    ['.npmrc', { names: [...real.names, '.npmrc'] }, 'is not allowed'],
    ['a pnpm field in package.json', { manifest: manifest({ pnpm: {} }) }, '"pnpm" field'],
    ['devEngines naming npm', engine({ name: 'npm', version: '11.0.0', onFail: 'error' }), 'devEngines'],
    ['devEngines without onFail', engine({ name: 'pnpm', version: '12.18.0' }), 'devEngines'],
    ['devEngines that downloads', engine({ name: 'pnpm', version: '12.18.0', onFail: 'download' }), 'devEngines'],
    ['devEngines as a list', engine([{ name: 'pnpm', version: '12.18.0', onFail: 'error' }]), 'devEngines'],
    ['dangerouslyAllowAllBuilds', { workspace: `${real.workspace}dangerouslyAllowAllBuilds: true\n` }, 'pnpm-workspace.yaml'],
    ['an eighth build script', { workspace: `${real.workspace}  other: true\n` }, 'pnpm-workspace.yaml'],
    ['a lower release age', { workspace: real.workspace.replace('Age: 1440', 'Age: 0') }, 'pnpm-workspace.yaml'],
    ['a missing setting', { workspace: real.workspace.replace('verifyDepsBeforeRun: false\n', '') }, 'pnpm-workspace.yaml'],
    ['a config dependency', { lock: real.lock.replace('configDependencies: {}', 'configDependencies:\n      pnpm-plugin-x: 1.0.0') }, 'config dependencies'],
    ['a config dependency in the project part', { lock: `${real.lock}\nconfigDependencies: {}\n` }, 'config dependencies'],
    ['a pnpmfile checksum', { lock: `${real.lock}\npnpmfileChecksum: abc\n` }, 'config dependencies and pnpmfiles'],
    ['a lock file with one part', { lock: real.lock.split(/^---$/m)[2] }, 'exactly two parts'],
  ])('refuses %s', (_label, change, message) => {
    expect(() => checkRepository({ ...real, ...change })).toThrow(message);
  });
});

describe('setup-pnpm: version and hash', () => {
  it('the locked version and hash of this repository are found for linux-x64', () => {
    const found = pinnedPnpm({ ...real, platform: 'linux-x64' });
    expect(`pnpm@${found.version}`).toBe(JSON.parse(real.manifest).packageManager);
    expect(Buffer.from(found.hash, 'base64')).toHaveLength(64);
    expect(found.url).toBe(`https://registry.npmjs.org/@pnpm/exe.linux-x64/-/exe.linux-x64-${found.version}.tgz`);
  });
  it('takes the hash from pnpm\'s own part of the lock file, never from the project part', () => {
    expect(pin(lockOf(pinEntry(HASH_A), pinEntry(HASH_B))).hash).toBe(HASH_A);
    expect(() => pin(lockOf('', pinEntry(HASH_B)))).toThrow('no single hash');
  });
  it.each([
    ['a version range', [lockOf(pinEntry(HASH_A)), 'linux-x64', 'pnpm@^1.2.3'], 'exact version'],
    ['another package manager', [lockOf(pinEntry(HASH_A)), 'linux-x64', 'npm@1.2.3'], 'exact version'],
    ['an unknown platform', [lockOf(pinEntry(HASH_A)), 'win32-x64'], 'no pnpm for'],
    ['an inherited property name as platform', [lockOf(pinEntry(HASH_A)), 'constructor'], 'no pnpm for'],
    ['a lock file with one part', [pinEntry(HASH_A)], 'exactly two parts'],
    ['two entries', [lockOf(pinEntry(HASH_A) + pinEntry(HASH_B))], 'no single hash'],
    ['a cut-off hash', [lockOf(pinEntry(HASH_A.slice(0, 40)))], 'unreadable'],
  ])('refuses %s', (_label, args, message) => {
    expect(() => pin(...args)).toThrow(message);
  });
  it('hands back only bytes that match the hash', () => {
    const bytes = Buffer.from('pnpm');
    const hash = createHash('sha512').update(bytes).digest('base64');
    expect(verified(bytes, hash)).toBe(bytes);
    expect(() => verified(Buffer.from('other'), hash)).toThrow('does not match');
  });
});

describe('setup-pnpm: the whole script, with the download replaced', () => {
  const base = mkdtempSync(join(tmpdir(), 'setup-pnpm-'));
  afterAll(() => rmSync(base, { recursive: true, force: true }));
  let count = 0;

  /** A checkout whose lock file pins a small fake pnpm; `served` is what the registry answers. */
  function run({ served = (good) => good, env = {}, status = 200, nodeModules = false, extra } = {}) {
    const dir = join(base, String(++count));
    const [root, temp, source] = ['root', 'temp', 'source'].map((name) => join(dir, name));
    for (const path of [root, temp, join(source, 'package')]) mkdirSync(path, { recursive: true });
    if (nodeModules) mkdirSync(join(root, 'node_modules'));
    if (extra) writeFileSync(join(root, extra), '');
    writeFileSync(join(source, 'package/pnpm'), '#!/bin/sh\necho fake-pnpm\n');
    execFileSync('tar', ['-czf', join(dir, 'good.tgz'), '-C', source, 'package/pnpm']);
    const good = readFileSync(join(dir, 'good.tgz'));
    writeFileSync(join(dir, 'served.tgz'), served(good));
    writeFileSync(join(root, 'package.json'), JSON.stringify({ packageManager: 'pnpm@1.2.3' }));
    writeFileSync(join(root, 'pnpm-workspace.yaml'), `${WORKSPACE.join('\n')}\n`);
    writeFileSync(join(root, 'pnpm-lock.yaml'), lockOf(pinEntry(createHash('sha512').update(good).digest('base64'))));
    writeFileSync(join(dir, 'fetch.mjs'), `import { readFileSync, writeFileSync } from 'node:fs';
globalThis.fetch = async (url, init) => {
  writeFileSync(${JSON.stringify(join(dir, 'request.json'))}, JSON.stringify({ url, redirect: init?.redirect, signal: Boolean(init?.signal) }));
  return new Response(readFileSync(${JSON.stringify(join(dir, 'served.tgz'))}), { status: ${status} });
};\n`);
    const [pathFile, envFile] = [join(dir, 'path'), join(dir, 'env')];
    const result = spawnSync(process.execPath, ['--import', join(dir, 'fetch.mjs'), resolve('scripts/ci/setup-pnpm.mjs'), root, 'linux-x64'], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH, RUNNER_TEMP: temp, GITHUB_ACTIONS: 'true', GITHUB_PATH: pathFile, GITHUB_ENV: envFile, ...env },
    });
    const text = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : null);
    return { status: result.status, stderr: result.stderr, path: text(pathFile), env: text(envFile), request: text(join(dir, 'request.json')), unpacked: readdirSync(temp) };
  }

  it('a download that matches is unpacked, runs and reaches PATH', () => {
    const done = run();
    expect(done.stderr).toBe('');
    expect(done.status).toBe(0);
    expect(done.env).toBe('PNPM_CONFIG_VIRTUAL_STORE_TYPE=project\n');
    expect(execFileSync(join(done.path.trimEnd(), 'pnpm'), { encoding: 'utf8' })).toBe('fake-pnpm\n');
    expect(JSON.parse(done.request)).toEqual({
      url: 'https://registry.npmjs.org/@pnpm/exe.linux-x64/-/exe.linux-x64-1.2.3.tgz', redirect: 'error', signal: true,
    });
  });
  it('a download whose hash differs from pnpm-lock.yaml is refused and nothing reaches PATH', () => {
    const done = run({ served: (good) => Buffer.concat([good, Buffer.from('x')]) });
    expect(done.status).not.toBe(0);
    expect(done.stderr).toContain('does not match pnpm-lock.yaml');
    expect(done).toMatchObject({ path: null, env: null, unpacked: [] });
  });
  it('an error answer of the registry is refused and nothing reaches PATH', () => {
    const done = run({ status: 503 });
    expect(done.status).not.toBe(0);
    expect(done.stderr).toContain('HTTP 503');
    expect(done).toMatchObject({ path: null, env: null, unpacked: [] });
  });
  it.each([
    ['without GITHUB_PATH', { env: { GITHUB_PATH: '' } }, 'GITHUB_PATH or GITHUB_ENV is missing'],
    ['without GITHUB_ENV', { env: { GITHUB_ENV: '' } }, 'GITHUB_PATH or GITHUB_ENV is missing'],
    ['with a node_modules folder that is there before the install', { nodeModules: true }, 'node_modules exists'],
    ['with a pnpmfile in the checkout', { extra: '.pnpmfile.cjs' }, '.pnpmfile.cjs is not allowed'],
  ])('on a runner it stops before the download %s', (_label, options, message) => {
    const done = run(options);
    expect(done.status).not.toBe(0);
    expect(done.stderr).toContain(message);
    expect(done).toMatchObject({ request: null, path: null, env: null });
  });
});
