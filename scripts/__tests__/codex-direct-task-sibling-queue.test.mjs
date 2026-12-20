import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { buildCodexDirectTaskArgv, buildCodexPrompt, heavyAdmissionCli } from '../codex-direct-task.mjs';

const relativeCli = 'scripts/readiness/heavy-admission.mjs';
const here = dirname(fileURLToPath(import.meta.url));
const toolCli = resolve(here, '../readiness/heavy-admission.mjs');
const guard = resolve(here, '../codex-shims/_guard.sh');
const policy = { finalGate: 'none', selfReview: { enabled: false }, reviewerExpectations: { enabled: false } };
const queueRule = cli => 'Run tests ONLY through the host heavy-run queue: `node ' + cli
  + ' run -- npx vitest run <test-file>` (or `npm run test:unit -- <test-file>`, `npm run check:standards`). Never run a '
  + 'bare `npx vitest`, `npm test`, or `node scripts/check-standards.mjs` — they skip the queue and overload the host.';
const fixtures = [];
const checkoutNames = ['Dev Work', 'Dev\'s "Work"', 'Dev`printf injected`$(printf injected)$HOME;#', 'Dev\nWork\r\u2028', 'Ｄev\u200b Work'];
afterEach(() => fixtures.splice(0).forEach(dir => rmSync(dir, { recursive: true, force: true })));

// Use os.tmpdir() for temp roots so fixtures work with TMPDIR, TMP and TEMP unset.
// When moving os.tmpdir(), set TMPDIR, TMP and TEMP alike and check tmpdir() returns that directory.
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'sibling-queue-'));
  fixtures.push(dir);
  return dir;
}

function argvCli(cwd, existsFn) {
  const argv = buildCodexDirectTaskArgv({ cwd, existsFn, env: { PATH: '/usr/bin:/bin' },
    route: { model: 'gpt-5.4', effort: 'high' } });
  const prefix = 'shell_environment_policy.set.WE_HEAVY_ADMISSION_CLI=';
  const value = argv.find(arg => arg.startsWith(prefix));
  expect(value).toBeDefined();
  return JSON.parse(value.slice(prefix.length));
}

function expectRefusal(cwd, cli) {
  const result = spawnSync('/bin/sh', ['-c', '. "$0"; we_guard vitest run fixture.test.mjs', guard], {
    cwd, env: { PATH: '/usr/bin:/bin', HOME: cwd, TMPDIR: cwd,
      ...(cli === undefined ? {} : { WE_HEAVY_ADMISSION_CLI: cli }) },
    encoding: 'utf8', timeout: 5000, maxBuffer: 64 * 1024,
  });
  expect(result.error).toBeUndefined();
  expect(result.status).toBe(97);
  const marker = 'Run it through: ';
  expect(result.stderr).toContain(marker);
  expectShellCommand(result.stderr.slice(result.stderr.indexOf(marker) + marker.length).replace(/\n$/, ''), cli ?? relativeCli, cwd);
}

function expectShellCommand(command, cli, cwd) {
  const parsed = spawnSync('/bin/sh', ['-c', 'node() { printf \'%s\\0\' "$@"; }; ' + command], {
    cwd, encoding: 'utf8', timeout: 5000, maxBuffer: 64 * 1024,
  });
  expect(parsed.error).toBeUndefined();
  expect(parsed.status).toBe(0);
  expect(parsed.stderr).toBe('');
  expect(parsed.stdout.split('\0')).toEqual([
    cli, 'run', '--', 'npx', 'vitest', 'run', 'fixture.test.mjs', '',
  ]);
}

function expectPromptCommand(prompt, cli, cwd) {
  const prefix = 'Run tests ONLY through the host heavy-run queue: `';
  expect(prompt).toContain(prefix);
  const start = prompt.indexOf(prefix) + prefix.length;
  const end = prompt.indexOf(' run -- npx vitest run <test-file>`', start);
  expect(end).toBeGreaterThan(start);
  expectShellCommand(prompt.slice(start, end) + ' run -- npx vitest run fixture.test.mjs', cli, cwd);
}

describe('Codex sibling checkout heavy-run queue', () => {
  it('fixture makes its temp dir when TMPDIR is unset', () => {
    const keys = ['TMPDIR', 'TMP', 'TEMP'];
    const saved = keys.map(key => process.env[key]);
    keys.forEach(key => { delete process.env[key]; });
    try {
      const dir = fixture();
      expect(dir.startsWith(join(tmpdir(), 'sibling-queue-'))).toBe(true);
      keys.forEach(key => { process.env[key] = dir; });
      expect(tmpdir()).toBe(dir);
      const inner = fixture();
      expect(inner.startsWith(join(dir, 'sibling-queue-'))).toBe(true);
    } finally {
      keys.forEach((key, index) => {
        if (saved[index] === undefined) delete process.env[key];
        else process.env[key] = saved[index];
      });
    }
  });

  it.each(checkoutNames)(
    'keeps the prompt fallback CLI as one literal shell argument for checkout %j', name => {
      const dir = fixture();
      const tools = join(dir, name);
      symlinkSync(resolve(here, '../..'), tools, 'dir');
      const cli = join(tools, relativeCli);
      // Import through the checkout alias so the real renderer resolves its fallback there.
      const promptResult = spawnSync(process.execPath, ['--preserve-symlinks', '--input-type=module', '-e',
        'const { buildCodexPrompt } = await import(process.argv[1]); '
        + 'process.stdout.write(JSON.stringify(buildCodexPrompt("Build the fixture", '
        + '{ dir: process.argv[2], existsFn: () => false, policy: JSON.parse(process.argv[3]) })));',
        pathToFileURL(join(tools, 'scripts/codex-direct-task.mjs')).href, dir, JSON.stringify(policy)], {
        cwd: dir, encoding: 'utf8', timeout: 10000, maxBuffer: 1024 * 1024,
      });
      expect(promptResult.error).toBeUndefined();
      expect(promptResult.status, promptResult.stderr).toBe(0);
      const prompt = JSON.parse(promptResult.stdout);
      expectPromptCommand(prompt, cli, dir);
    });

  // Node's ESM loader rejects a backslash in its own module path; the shim's env path is unrestricted.
  it.each([...checkoutNames, 'Dev\\Work', 'Dev\n'])(
    'keeps the shim fallback CLI as one literal shell argument for checkout %j', name => {
      const dir = fixture();
      const cli = join(dir, name, relativeCli);
      const refusal = spawnSync('/bin/sh', ['-c', '. "$0"; we_guard vitest run fixture.test.mjs', guard], {
        cwd: dir, env: { PATH: '/usr/bin:/bin', WE_HEAVY_ADMISSION_CLI: cli },
        encoding: 'utf8', timeout: 5000, maxBuffer: 64 * 1024,
      });
      expect(refusal.error).toBeUndefined();
      expect(refusal.status).toBe(97);
      const marker = 'Run it through: ';
      expect(refusal.stderr).toContain(marker);
      expectShellCommand(refusal.stderr.slice(refusal.stderr.indexOf(marker) + marker.length).replace(/\n$/, ''), cli, dir);
    });

  it('keeps the relative sentence and argv for a WE checkout with its own queue CLI', () => {
    const dir = fixture();
    const existsFn = vi.fn(path => path === join(dir, relativeCli));
    expect(heavyAdmissionCli(dir, existsFn)).toBe(relativeCli);
    expect(existsFn).toHaveBeenCalledWith(join(dir, relativeCli));
    expect(buildCodexPrompt('Build the fixture', { dir, existsFn, policy })).toContain(queueRule(relativeCli));
    expect(argvCli(dir, existsFn)).toBe(relativeCli);
    expectRefusal(dir, relativeCli);
  });

  it('uses the tool checkout absolute CLI when the sibling has no queue, retaining never-bare and exit 97', () => {
    const dir = fixture();
    const existsFn = vi.fn(() => false);
    expect(heavyAdmissionCli(dir, existsFn)).toBe(toolCli);
    expect(existsFn).toHaveBeenCalledWith(join(dir, relativeCli));
    expectPromptCommand(buildCodexPrompt('Build the fixture', { dir, existsFn, policy }), toolCli, dir);
    expect(argvCli(dir, existsFn)).toBe(toolCli);
    expectRefusal(dir, toolCli);
  });

  it('preserves today’s sentence without a directory and the shim default when unset', () => {
    const existsFn = vi.fn(() => { throw new Error('No ambient checkout reads'); });
    expect(buildCodexPrompt('Build the fixture', { existsFn, policy })).toContain(queueRule(relativeCli));
    expect(existsFn).not.toHaveBeenCalled();
    expectRefusal(fixture());
  });
});
