/**
 * @file Every start of `codex-direct-task` (build, review, resume) runs without web search and connected apps.
 * The codex here is a made-up program that is really started; the real one never is.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { codexDirectTask, runCodexDirectExec, cliExitCode } from '../codex-direct-task.mjs';

/** Written out here on purpose, so that a change to the module's list shows up as a red test. */
const OUTSIDE_ACCESS_OFF = [
  '--strict-config', '-c', 'web_search="disabled"',
  '--disable', 'apps', '--disable', 'plugins', '--disable', 'browser_use', '--disable', 'browser_use_external',
  '--disable', 'in_app_browser', '--disable', 'computer_use', '--disable', 'image_generation',
];

const WAYS = [
  ['build', {}],
  ['review', { review: true }],
  ['resume', { resumeThreadId: 'thread-9' }],
];

let dir;
beforeEach(() => { vi.stubEnv('WE_BUILD_SELF_REVIEW_ENABLED', 'false'); dir = mkdtempSync(join(tmpdir(), 'made-up-codex-')); });
afterEach(() => { vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); });

/** `refuses`: an argument this made-up codex no longer knows. Like the real one under strict config it then exits 1. */
function madeUpCodex(refuses) {
  const cli = join(dir, 'codex');
  const seen = join(dir, 'starts.jsonl');
  const seenEnv = join(dir, 'environment.json');
  writeFileSync(cli, [
    `#!${process.execPath}`,
    "const fs = require('node:fs');",
    'const argv = process.argv.slice(2);',
    `fs.appendFileSync(${JSON.stringify(seen)}, JSON.stringify(argv) + '\\n');`,
    `fs.writeFileSync(${JSON.stringify(seenEnv)}, JSON.stringify(process.env));`,
    `if (argv.includes(${JSON.stringify(refuses)})) { process.stderr.write('Error: unknown setting\\n'); process.exit(1); }`,
    "fs.writeFileSync(argv[argv.indexOf('-o') + 1], 'done');",
    "console.log(JSON.stringify({ type: 'thread.started', thread_id: 'thread-9' }));",
    "console.log(JSON.stringify({ type: 'turn.completed' }));",
    '',
  ].join('\n'), { mode: 0o755 });
  const starts = () => readFileSync(seen, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  return { cli, starts, environment: () => JSON.parse(readFileSync(seenEnv, 'utf8')) };
}

const run = (cli, options) => runCodexDirectExec({
  dir, gitDir: dir, task: 'made-up task', logFile: join(dir, 'events.jsonl'), stream: false, cli,
  env: { PATH: '/usr/bin:/bin' }, ...options,
});

describe('codex-direct-task runs without web search and connected apps', () => {
  it.each(WAYS)('%s: codex really starts with the list right after exec', async (way, options) => {
    const { cli, starts } = madeUpCodex('nothing-is-refused');
    const result = await run(cli, options);
    expect(result.code).toBe(0);
    const [argv] = starts();
    expect(argv.slice(0, OUTSIDE_ACCESS_OFF.length + 2)).toEqual(['exec', ...OUTSIDE_ACCESS_OFF, '--json']);
    // Shell, sandbox and network stay as they were.
    expect(argv[argv.indexOf('-s') + 1]).toBe(way === 'review' ? 'read-only' : 'workspace-write');
    expect(argv.includes('sandbox_workspace_write.network_access=true')).toBe(way !== 'review');
    if (way === 'resume') expect(argv.slice(-3)).toEqual(['resume', 'thread-9', '-']);
  });

  it.each(WAYS)('%s: an unknown setting is a failed run, started once', async (_way, options) => {
    const { cli, starts } = madeUpCodex('image_generation');
    const result = await run(cli, options);
    expect(result.code).toBe(1);
    expect(result.stdout).toBe('');
    expect(() => readFileSync(result.outputLastMessageFile, 'utf8')).toThrow();
    expect(starts()).toHaveLength(1);
  });

  it.each(WAYS)('%s: codex starts without variables it does not need, the rest as it was', async (_way, options) => {
    const { cli, environment } = madeUpCodex('nothing-is-refused');
    const env = { PATH: '/usr/bin:/bin', SSH_AUTH_SOCK: '/made-up/agent.sock', SSH_AGENT_PID: '4242', KEPT: 'yes' };
    const before = { ...env };
    expect((await run(cli, { ...options, env })).code).toBe(0);
    const seenEnv = environment();
    expect(seenEnv).not.toHaveProperty('SSH_AUTH_SOCK');
    expect(seenEnv).not.toHaveProperty('SSH_AGENT_PID');
    expect(seenEnv.KEPT).toBe('yes');
    expect(env).toEqual(before);
  });

  it('the whole review task reports that failure, never an empty good result', async () => {
    const { cli } = madeUpCodex('web_search="disabled"');
    const report = await codexDirectTask({
      task: 'made-up task', dir, gate: 'none', review: true, stream: false, log: false,
      spawnFn: (_cli, argv, opts) => spawn(cli, argv, opts),
      execFn: (_bin, args) => {
        if (args.includes('--absolute-git-dir')) return dir;
        return args.includes('rev-parse') ? 'startsha\n' : '';
      },
      readQuotaFn: () => ({ quota: null, rolloutFile: null }),
    });
    expect(report.exitCode).toBe(1);
    expect(report.lastMessage).toBeNull();
    expect(cliExitCode(report)).toBe(1);
  });
});
