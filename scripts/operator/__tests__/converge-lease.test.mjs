import { beforeEach, afterEach, describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

let root, repo, lanes, scratch, bin, calls, marker, env;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'converge-lease-'));
  repo = join(root, 'repo'); lanes = join(root, 'lanes'); scratch = join(root, 'logs'); bin = join(root, 'bin');
  calls = join(root, 'node-calls'); marker = join(root, 'claude-spawned');
  for (const dir of [repo, join(lanes, 'lane-5'), scratch, bin, join(root, 'home'), join(root, 'tmp')]) mkdirSync(dir, { recursive: true });
  // Source is only an executable fixture input; assertions observe this scratch module's behavior.
  cpSync(join(dirname(fileURLToPath(import.meta.url)), '../converge.py'), join(repo, 'converge.py'));
  writeFileSync(join(bin, 'node'), '#!/bin/sh\nprintf "%s\\n" "$*" >> "$SHIM_CALLS"\nprintf "%s" "$SHIM_STDOUT"\nprintf "%s" "$SHIM_STDERR" >&2\nexit "$SHIM_EXIT"\n', { mode: 0o755 });
  writeFileSync(join(bin, 'claude'), '#!/bin/sh\nprintf "spawned" > "$SHIM_MARKER"\nexit 0\n', { mode: 0o755 });
  for (const name of ['gh', 'git', 'ps', 'pgrep', 'launchctl']) writeFileSync(join(bin, name), '#!/bin/sh\nexit 97\n', { mode: 0o755 });
  env = { PATH: bin, HOME: join(root, 'home'), TMPDIR: join(root, 'tmp'), WE_REPO: repo, WE_LANES: lanes,
    SHIM_CALLS: calls, SHIM_MARKER: marker, SHIM_EXIT: '3', SHIM_STDOUT: '', SHIM_STDERR: 'STALE CHECKOUT: fixture\n',
    PYTHONDONTWRITEBYTECODE: '1' };
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
function run(body, extra = {}) {
  const script = `import sys, os\nsys.dont_write_bytecode = True\nsys.path.insert(0, ${JSON.stringify(repo)})\nimport converge\nconverge.SCRATCH = ${JSON.stringify(scratch)}\nconverge.time.time = lambda: 1796486400\n${body}\n`;
  const r = spawnSync('/usr/bin/python3', ['-I', '-c', script], { cwd: root, env: { ...env, ...extra },
    encoding: 'utf8', timeout: 10_000, maxBuffer: 256 * 1024 });
  expect(r.error).toBeUndefined();
  return r;
}
function expectStopped(r) {
  expect(r.status).not.toBe(0);
  expect(r.stderr).toContain('RuntimeError'); expect(r.stderr).toContain('stale checkout');
  expect(r.stdout).toContain('lane-5: acquire refused (stale checkout), stopping — STALE CHECKOUT: fixture');
  expect(r.stdout).not.toContain('UNLEASED');
}
describe('converge stale acquire refusal', () => {
  it('import performs no subprocesses or writes', () => {
    expect(run('pass').status).toBe(0);
    expect(existsSync(calls)).toBe(false); expect(existsSync(marker)).toBe(false);
  });
  it.each(['', 'holder slug: lane-5/x\n'])('P1/P1b exit 3 raises before parsing a holder (%j)', holder => {
    const r = run('print("LEASE:", converge.lease(5, "x"))', { SHIM_STDOUT: holder, SHIM_STDERR: env.SHIM_STDERR + holder });
    expect(readFileSync(calls, 'utf8')).toContain('scripts/lane-pool.mjs acquire --lane=5 --purpose=x --no-reset');
    expectStopped(r); expect(r.stdout).not.toContain('LEASE:');
  });
  it('P2 stale acquire stops before claude, log, claim and release', () => {
    const r = run('converge.run_agent("fixture", 5, "fixture-stale", timeout=1)');
    const argv = readFileSync(calls, 'utf8');
    expect(argv).toContain('acquire --lane=5 --purpose=conv-fixture-stale --no-reset');
    console.log(JSON.stringify({ convergeCalls: argv, marker: existsSync(marker), status: r.status, stdout: r.stdout, stderr: r.stderr }));
    expect(existsSync(marker), 'no claude marker').toBe(false);
    expectStopped(r);
    expect(existsSync(join(scratch, 'conv-fixture-stale.log'))).toBe(false);
    expect(existsSync(join(scratch, '.worker-lane-5.json'))).toBe(false);
    expect(argv).not.toContain(' release ');
  });
  it('P3 ordinary exit 1 returns None and reports UNLEASED', () => {
    const r = run('assert converge.lease(5, "x") is None', { SHIM_EXIT: '1', SHIM_STDERR: 'lane-5 is contested\n' });
    expect(r.status, r.stderr).toBe(0); expect(r.stdout).toContain('UNLEASED');
  });
});
