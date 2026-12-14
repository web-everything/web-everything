import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chmodSync, copyFileSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The only host probe in plist generation is developer-tools discovery. Pin it in both processes.
vi.mock('../../lib/lane-git-hardening.mjs', () => ({ pinDeveloperDir: env => env }));
import { buildAgyUsagePlist, installPlan } from '../scheduled-sweep.mjs';

const operations = join(dirname(fileURLToPath(import.meta.url)), '..');
const reader = 'agy-usage-reader';
const developerDir = '/fixture/developer-tools';
const isRoot = process.getuid?.() === 0;
let tmp, home, agents, files, repoRoot, cli;

function snapshot(dir) {
  const stat = lstatSync(dir);
  if (!(stat.mode & 0o444)) return { mode: stat.mode };
  return stat.isDirectory()
    ? { mode: stat.mode, entries: readdirSync(dir).sort().map(name => [name, snapshot(join(dir, name))]) }
    : { mode: stat.mode, bytes: readFileSync(dir).toString('hex') };
}

function run(...args) {
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd: tmp, env: { HOME: home, DEVELOPER_DIR: developerDir, NODE_ENV: 'test' },
    encoding: 'utf8', timeout: 15_000, maxBuffer: 1024 * 1024,
  });
  expect(result.error).toBeUndefined();
  expect(result.signal).toBeNull();
  return result;
}

function check(...args) {
  const before = snapshot(home);
  const result = run('--check', ...args);
  expect(snapshot(home)).toEqual(before);
  return result;
}

function installAll() {
  expect(run('--apply').status).toBe(0);
}

function expectError(result, message) {
  expect(result.status).toBe(2);
  expect(result.stdout).toBe('');
  expect(result.stderr.trim().split('\n')).toHaveLength(1);
  expect(result.stderr).toMatch(message);
}

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'agy-reader-'));
  repoRoot = join(tmp, 'repo');
  const fixtureOperations = join(repoRoot, 'scripts', 'operations');
  mkdirSync(fixtureOperations, { recursive: true });
  cli = join(fixtureOperations, 'install-scheduled-sweeps.mjs');
  // Execute the shipped CLI with a temporary repo root and the real plan implementation.
  copyFileSync(join(operations, 'install-scheduled-sweeps.mjs'), cli);
  writeFileSync(join(fixtureOperations, 'scheduled-sweep.mjs'),
    `export * from ${JSON.stringify(pathToFileURL(join(operations, 'scheduled-sweep.mjs')).href)};\n`);
  home = join(tmp, 'home');
  agents = join(home, 'Library', 'LaunchAgents');
  mkdirSync(agents, { recursive: true });
  // Supplying a developer directory avoids consulting the real host's tool installation.
  const previous = process.env.DEVELOPER_DIR;
  process.env.DEVELOPER_DIR = developerDir;
  try { files = installPlan({ repoRoot, nodePath: process.execPath, home }).files; }
  finally {
    if (previous === undefined) delete process.env.DEVELOPER_DIR;
    else process.env.DEVELOPER_DIR = previous;
  }
});

afterEach(() => rmSync(tmp, { recursive: true, force: true }));

describe('scheduled-sweeps install check', () => {
  it('check lists a listed pass with no installed agent', () => {
    expect(files.map(file => file.pass)).toContain(reader);
    const result = check();
    expect(result.status).toBe(1);
    expect(result.stderr).toBe('');
    expect(result.stdout).toBe(files.map(file => `MISSING ${file.pass}\n`).join(''));
  });

  it('checks the remaining passes after a selected apply, then succeeds after every pass is installed', () => {
    expect(run('--apply', `--pass=${reader}`).status).toBe(0);
    const result = check();
    expect(result.status).toBe(1);
    expect(result.stdout).toBe(files.filter(file => file.pass !== reader).map(file => `MISSING ${file.pass}\n`).join(''));
    installAll();
    expect(check()).toMatchObject({ status: 0, stdout: '', stderr: '' });
  });

  it('reports byte drift when a listed interval was edited', () => {
    installAll();
    const file = files.find(file => file.pass === reader);
    writeFileSync(file.path, file.xml.replace('<integer>1800</integer>', '<integer>60</integer>'));
    expect(check()).toMatchObject({ status: 1, stdout: `DRIFT ${reader}\n`, stderr: '' });
  });

  it('ignores unlisted plists', () => {
    installAll();
    writeFileSync(join(agents, 'unlisted.plist'), 'operator-owned');
    expect(check()).toMatchObject({ status: 0, stdout: '', stderr: '' });
  });

  it('keeps selected apply output and the half-hour plist bytes unchanged', () => {
    const file = files.find(file => file.pass === reader);
    const xml = buildAgyUsagePlist({ repoRoot, nodePath: process.execPath, home });
    expect(xml).toContain('<key>StartInterval</key><integer>1800</integer>');
    expect(run('--apply', `--pass=${reader}`)).toMatchObject({
      status: 0, stderr: '',
      stdout: `wrote ${file.path}\nThen load them yourself, one at a time:\n  launchctl bootstrap gui/$(id -u) ${file.path}\n`,
    });
    expect(readFileSync(file.path)).toEqual(Buffer.from(xml));
    expect(check(`--pass=${reader}`)).toMatchObject({ status: 0, stdout: '', stderr: '' });
  });

  it.each([
    [['--apply'], /--check.*--apply/],
    [['--pass='], /unknown installable pass/],
    [['--pass=nope'], /unknown installable pass/],
  ])('rejects invalid check arguments %j without writing', (args, message) => {
    expectError(check(...args), message);
    expect(readdirSync(agents)).toEqual([]);
  });

  it('reports a missing LaunchAgents directory without creating it', () => {
    rmSync(agents, { recursive: true });
    expect(check(`--pass=${reader}`)).toMatchObject({ status: 1, stdout: `MISSING ${reader}\n`, stderr: '' });
  });

  it.skipIf(isRoot)('fails closed on an unreadable LaunchAgents directory', () => {
    chmodSync(agents, 0o000);
    try { expectError(check(), /EACCES|EPERM/); }
    finally { chmodSync(agents, 0o700); }
  });

  it.skipIf(isRoot)('fails closed without partial verdicts on an unreadable listed plist', () => {
    const file = files.find(file => file.pass === reader);
    writeFileSync(file.path, file.xml);
    chmodSync(file.path, 0o000);
    try { expectError(check(), /EACCES|EPERM/); }
    finally { chmodSync(file.path, 0o600); }
  });
});
