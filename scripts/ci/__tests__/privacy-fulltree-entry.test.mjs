// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync as nativeSpawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { join } from 'node:path';

const T = 'a'.repeat(40), C = 'b'.repeat(40);
const scanner = 'scripts/privacy-fulltree.mjs';
const notice = 'privacy-fulltree: bootstrap — scanner not on trusted base, using PR copy';
const roots = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
const temp = () => { const root = mkdtempSync(join(tmpdir(), 'privacy-entry-')); roots.push(root); return root; };
const tree = () => Buffer.from('100644 blob ' + 'c'.repeat(40) + '\t' + scanner + '\0');
const ok = (stdout = Buffer.alloc(0)) => ({ status: 0, stdout, stderr: Buffer.alloc(0) });

function fixture({ base = tree(), candidate = tree(), fault = () => undefined } = {}) {
  const cwd = temp(), calls = [], logs = [];
  const env = { PATH: '/fixture/bin', HOME: cwd, TMPDIR: cwd,
    GIT_DIR: '/hostile/git', GIT_WORK_TREE: '/hostile/tree', GIT_CONFIG_COUNT: '1' };
  return {
    cwd, calls, logs,
    async run(argv = ['--commit', C, '--trusted', T]) {
      const { runPrivacyFulltreeEntry } = await import('../privacy-fulltree-entry.mjs');
      return runPrivacyFulltreeEntry(argv, { cwd, env, node: '/fixture/node',
        log: line => logs.push(line),
        spawnSync(command, args, options) {
          calls.push({ command, args, options });
          expect(options.cwd).toBe(cwd);
          expect(options.timeout).toBeGreaterThan(0);
          expect(options.timeout).toBeLessThanOrEqual(command === 'git' ? 10000 : 2760000);
          expect(options.shell).not.toBe(true);
          expect(options.env.HOME).toBe(cwd);
          expect(options.env.GIT_DIR).toBeUndefined();
          expect(options.env.GIT_WORK_TREE).toBeUndefined();
          expect(options.env.GIT_CONFIG_COUNT).toBeUndefined();
          expect(options.env.GIT_ALLOW_PROTOCOL).toBe('');
          const failure = fault(command, args);
          if (failure !== undefined) return failure;
          if (command !== 'git') return ok();
          if (args[0] === 'checkout') return ok();
          expect(args).toEqual(['ls-tree', '-z', args[2], '--', scanner]);
          return ok(args[2] === T ? base : candidate);
        },
      });
    },
  };
}
const scans = f => f.calls.filter(call => call.command !== 'git');
const checkouts = f => f.calls.filter(call => call.args[0] === 'checkout').map(call => call.args.at(-1));

describe('privacy-fulltree scanner selection', () => {
  it('runs the trusted-base scanner when present, without consulting or running the PR scanner', async () => {
    const f = fixture();
    expect(await f.run()).toBe(0);
    expect(checkouts(f)).toEqual([T]);
    expect(f.calls.filter(call => call.args[0] === 'ls-tree').map(call => call.args[2])).toEqual([T]);
    expect(scans(f)).toMatchObject([{ command: '/fixture/node',
      args: [scanner, '--commit', C, '--trusted', T], options: { stdio: 'inherit' } }]);
    expect(f.logs).toEqual([]);
  });
  it('bootstraps only when the trusted base lacks the scanner, scans the PR as its own trusted revision and prints the notice', async () => {
    const f = fixture({ base: Buffer.alloc(0) });
    expect(await f.run()).toBe(0);
    expect(checkouts(f)).toEqual([T, C]);
    expect(scans(f)).toMatchObject([{ args: [scanner, '--commit', C, '--trusted', C] }]);
    expect(f.logs).toEqual([notice]);
  });
  it('refuses when the scanner is missing on both revisions without running a scan', async () => {
    const f = fixture({ base: Buffer.alloc(0), candidate: Buffer.alloc(0) });
    expect(await f.run()).toBe(2);
    expect(scans(f)).toEqual([]);
    expect(checkouts(f)).toEqual([T]);
    expect(f.logs).toEqual(['privacy-fulltree: scanner-missing']);
  });
  it.each([1, 2])('propagates scanner exit %s without falling back to the PR scanner', async status => {
    const f = fixture({ fault: command => command === 'git' ? undefined : { status } });
    expect(await f.run()).toBe(status);
    expect(scans(f)).toHaveLength(1);
    expect(checkouts(f)).toEqual([T]);
  });
  it('propagates a failing bootstrap scan instead of treating the bootstrap notice as success', async () => {
    const f = fixture({ base: Buffer.alloc(0), fault: command => command === 'git' ? undefined : { status: 1 } });
    expect(await f.run()).toBe(1);
    expect(scans(f)).toHaveLength(1);
    expect(f.logs).toEqual([notice]);
  });
  it.each(['trusted checkout', 'trusted tree', 'candidate tree', 'candidate checkout'])(
    '%s failure refuses immediately without a scan or an alternative revision', async stage => {
      const bootstrap = stage.startsWith('candidate');
      const f = fixture({ base: bootstrap ? Buffer.alloc(0) : tree(),
        fault: (_command, args) => {
          const operation = stage.endsWith('checkout') ? 'checkout' : 'ls-tree';
          const revision = bootstrap ? C : T;
          return args[0] === operation && args.includes(revision) ? { status: 128 } : undefined;
        } });
      expect(await f.run()).toBe(2);
      expect(scans(f)).toEqual([]);
      expect(f.logs).toEqual(['privacy-fulltree: ' + (stage.endsWith('checkout') ? 'checkout-failed' : 'scanner-unavailable')]);
      expect(f.calls.at(-1).args[0]).toBe(stage.endsWith('checkout') ? 'checkout' : 'ls-tree');
    });
  it.each([
    ['timeout', { status: null, error: new Error('ETIMEDOUT') }],
    ['signal', { status: null, signal: 'SIGTERM' }],
    ['unreadable output', { status: 0, stdout: null }],
    ['inconsistent success', { status: 0, error: new Error('unreadable'), stdout: Buffer.alloc(0) }],
  ])('a %s reading the trusted tree refuses instead of bootstrapping', async (_name, result) => {
    const f = fixture({ fault: (_command, args) => args[0] === 'ls-tree' ? result : undefined });
    expect(await f.run()).toBe(2);
    expect(scans(f)).toEqual([]);
    expect(checkouts(f)).toEqual([T]);
    expect(f.logs).toEqual(['privacy-fulltree: scanner-unavailable']);
  });
  it.each([
    '120000 blob ' + 'c'.repeat(40) + '\t' + scanner + '\0',
    '040000 tree ' + 'c'.repeat(40) + '\t' + scanner + '\0',
    '100644 blob malformed\t' + scanner + '\0',
    tree().toString().repeat(2),
    tree().toString().slice(0, -1),
    tree().toString() + '\n',
    'x'.repeat(4097),
  ])('malformed or ambiguous scanner evidence refuses without a fallback: %s', async source => {
    const f = fixture({ base: Buffer.from(source) });
    expect(await f.run()).toBe(2);
    expect(scans(f)).toEqual([]);
    expect(checkouts(f)).toEqual([T]);
    expect(f.logs).toEqual(['privacy-fulltree: scanner-unavailable']);
  });
  it.each([
    ['timeout', () => ({ status: null, error: new Error('ETIMEDOUT') })],
    ['signal', () => ({ status: null, signal: 'SIGKILL' })],
    ['exception', () => { throw new Error('private exception text'); }],
    ['absent result', () => null],
  ])('scanner %s refuses and logs a fixed reason', async (_name, failure) => {
    const f = fixture({ fault: command => command === 'git' ? undefined : failure() });
    expect(await f.run()).toBe(2);
    expect(f.logs).toEqual(['privacy-fulltree: scanner-failed']);
    expect(scans(f)).toHaveLength(1);
  });
  it('refuses invalid revisions before any external call', async () => {
    const f = fixture();
    expect(await f.run(['--commit', 'HEAD', '--trusted', T])).toBe(2);
    expect(f.calls).toEqual([]);
    expect(f.logs).toEqual(['privacy-fulltree: invalid-arguments']);
  });
});

describe('scanner selection in an isolated Git repository', () => {
  it.each([false, true])('executes exactly the selected scanner after a real checkout (bootstrap=%s)', async bootstrap => {
    const cwd = temp();
    const env = { PATH: process.env.PATH, HOME: cwd, TMPDIR: cwd, LC_ALL: 'C',
      GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_SYSTEM: devNull,
      GIT_TEMPLATE_DIR: cwd, GIT_AUTHOR_NAME: 'Fixture', GIT_COMMITTER_NAME: 'Fixture',
      GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
      GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z' };
    const git = args => {
      const result = nativeSpawnSync('git', args, { cwd, env, timeout: 5000, maxBuffer: 4096 });
      if (result.error || result.signal || result.status !== 0) throw new Error('fixture git failed');
      return result.stdout.toString().trim();
    };
    const putScanner = label => {
      mkdirSync(join(cwd, 'scripts'), { recursive: true });
      writeFileSync(join(cwd, scanner), 'console.log(JSON.stringify({ label: ' + JSON.stringify(label)
        + ', argv: process.argv.slice(2) }));\n');
    };
    git(['init', '--quiet']);
    writeFileSync(join(cwd, 'public.md'), 'fixture');
    if (!bootstrap) putScanner('base');
    git(['add', '-A']); git(['commit', '--quiet', '-m', 'base']);
    const trusted = git(['rev-parse', 'HEAD']);
    putScanner('candidate');
    git(['add', '-A']); git(['commit', '--quiet', '-m', 'candidate']);
    const commit = git(['rev-parse', 'HEAD']);
    const logs = [], outputs = [];
    const { runPrivacyFulltreeEntry } = await import('../privacy-fulltree-entry.mjs');
    const status = runPrivacyFulltreeEntry(['--commit', commit, '--trusted', trusted], {
      cwd, env, node: process.execPath, log: line => logs.push(line),
      spawnSync(command, args, options) {
        const result = nativeSpawnSync(command, args, { ...options, stdio: 'pipe' });
        if (command !== 'git') outputs.push(JSON.parse(result.stdout.toString()));
        return result;
      },
    });
    expect(status).toBe(0);
    expect(outputs).toEqual([{ label: bootstrap ? 'candidate' : 'base',
      argv: ['--commit', commit, '--trusted', bootstrap ? commit : trusted] }]);
    expect(git(['rev-parse', 'HEAD'])).toBe(bootstrap ? commit : trusted);
    expect(logs).toEqual(bootstrap ? [notice] : []);
  });
});
