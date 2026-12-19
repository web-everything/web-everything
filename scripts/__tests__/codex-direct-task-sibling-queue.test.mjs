import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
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
afterEach(() => fixtures.splice(0).forEach(dir => rmSync(dir, { recursive: true, force: true })));

function fixture() {
  const dir = mkdtempSync(join(process.env.TMPDIR, 'sibling-queue-'));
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
  expect(result.stderr).toContain(`Run it through: node ${cli ?? relativeCli} run -- npx vitest run fixture.test.mjs`);
}

describe('Codex sibling checkout heavy-run queue', () => {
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
    expect(buildCodexPrompt('Build the fixture', { dir, existsFn, policy })).toContain(queueRule(toolCli));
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
