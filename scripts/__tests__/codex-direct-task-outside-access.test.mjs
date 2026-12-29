/**
 * @file Every start of `codex-direct-task` (build, review, resume) runs without web search and connected apps.
 * The codex here is a made-up program that is really started; the real one never is.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { codexDirectTask, runCodexDirectExec, cliExitCode, codexBuildEnv } from '../codex-direct-task.mjs';
import { classifySession } from '../operations/session-role.mjs';
import { isDaemonCaller } from '../lib/github-auth-policy.mjs';

/** Written out here on purpose, so that a change to the module's list shows up as a red test. */
const OUTSIDE_ACCESS_OFF = [
  '--strict-config', '-c', 'web_search="disabled"',
  '--disable', 'apps', '--disable', 'plugins', '--disable', 'browser_use', '--disable', 'browser_use_external',
  '--disable', 'in_app_browser', '--disable', 'computer_use', '--disable', 'image_generation',
  '--ignore-user-config', '-c', 'mcp_servers={}',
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

  const BUILDS = WAYS.filter(([way]) => way !== 'review');

  it('review: codex starts without the two agent variables, the rest as it was', async () => {
    const { cli, environment } = madeUpCodex('nothing-is-refused');
    const env = { PATH: '/usr/bin:/bin', SSH_AUTH_SOCK: '/made-up/agent.sock', SSH_AGENT_PID: '4242', KEPT: 'yes' };
    const before = { ...env };
    expect((await run(cli, { review: true, env })).code).toBe(0);
    const seenEnv = environment();
    expect(seenEnv).not.toHaveProperty('SSH_AUTH_SOCK');
    expect(seenEnv).not.toHaveProperty('SSH_AGENT_PID');
    expect(seenEnv.KEPT).toBe('yes');
    expect(env).toEqual(before);
  });

  it.each(BUILDS)('%s: codex gets the listed variables and no other', async (_way, options) => {
    const { cli, environment } = madeUpCodex('nothing-is-refused');
    const made = () => `made-up-${randomUUID()}`;
    const left = {
      GH_TOKEN: made(), GITHUB_TOKEN: made(), [`MADE_UP_${randomBytes(4).toString('hex').toUpperCase()}_API_KEY`]: made(),
      SSH_AUTH_SOCK: made(), SSH_AGENT_PID: made(), NOT_LISTED: made(),
    };
    const kept = { LANG: 'C', GIT_INDEX_FILE: join(dir, 'index'), DEVELOPER_DIR: join(dir, 'developer'),WE_HEAVY_ADMISSION_HELD: '1', NODE_OPTIONS: '--no-deprecation' };
    const env = { PATH: '/usr/bin:/bin', ...left, ...kept };
    const before = { ...env };
    expect((await run(cli, { ...options, env })).code).toBe(0);
    const seenEnv = environment();
    for (const name of Object.keys(left)) expect(seenEnv, name).not.toHaveProperty(name);
    expect(seenEnv).toMatchObject(kept);
    expect(env).toEqual(before);
  });

  /** Written out here on purpose, so that a change to the module's list shows up as a red test. */
  const STRICTER = {
    WE_CONVEYOR_WORKER: '1', WE_GH_DAEMON_CALLER: 'made-up-service', XPC_SERVICE_NAME: 'com.we.made-up',
    WE_GH_AUTH_PERSONAL_FALLBACK: 'refuse', WE_GITHUB_APP_ROLE: 'observer', WE_OVERLAY_NO_PR: 'refuse', WE_GITHUB_AUTH: 'app',
    WE_DISPATCH_SUPERVISION_ENFORCE: 'on', GH_CALLER: 'made-up-caller', CLAUDECODE: '1',
    CLAUDE_CODE_SESSION_ID: 'made-up-session', CLAUDE_SESSION_ID: 'made-up-session-2', CODEX_THREAD_ID: 'made-up-thread',
    CLAUDE_CONFIG_DIR: '/made-up/claude', GH_CONFIG_DIR: '/made-up/gh', XDG_CONFIG_HOME: '/made-up/config',
  };

  it.each(BUILDS)('%s: names that make a tool stricter are handed on, unchanged', async (_way, options) => {
    const { cli, environment } = madeUpCodex('nothing-is-refused');
    expect((await run(cli, { ...options, env: { PATH: '/usr/bin:/bin', ...STRICTER } })).code).toBe(0);
    const seenEnv = environment();
    expect(seenEnv).toMatchObject(STRICTER);
    expect(classifySession(seenEnv).role).toBe('worker');
    expect(isDaemonCaller(seenEnv)).toBe(true);
  });

  it.each(BUILDS)('%s: CI and LANE_SESSION are not handed on', async (_way, options) => {
    const { cli, environment } = madeUpCodex('nothing-is-refused');
    const env = { PATH: '/usr/bin:/bin', CI: 'true', LANE_SESSION: 'made-up-lane' };
    expect((await run(cli, { ...options, env })).code).toBe(0);
    const seenEnv = environment();
    expect(seenEnv).not.toHaveProperty('CI');
    expect(seenEnv).not.toHaveProperty('LANE_SESSION');
  });

  it.each(BUILDS)('%s: an empty or unknown value is handed on as it is', async (_way, options) => {
    const { cli, environment } = madeUpCodex('nothing-is-refused');
    const env = { PATH: '/usr/bin:/bin', WE_CONVEYOR_WORKER: '0', WE_GITHUB_APP_ROLE: '' };
    expect((await run(cli, { ...options, env })).code).toBe(0);
    expect(environment()).toMatchObject({ WE_CONVEYOR_WORKER: '0', WE_GITHUB_APP_ROLE: '' });
  });

  it.each(BUILDS)('%s: none of those names is made up when the caller has none', async (_way, options) => {
    const { cli, environment } = madeUpCodex('nothing-is-refused');
    expect((await run(cli, { ...options, env: { PATH: '/usr/bin:/bin' } })).code).toBe(0);
    const seenEnv = environment();
    // XPC_SERVICE_NAME is left out: macOS itself may give a started program one.
    for (const name of Object.keys(STRICTER).filter((n) => n !== 'XPC_SERVICE_NAME')) expect(seenEnv, name).not.toHaveProperty(name);
    expect(codexBuildEnv({ PATH: '/usr/bin:/bin' })).toEqual({ PATH: '/usr/bin:/bin' });
  });

  it.each(BUILDS)('%s: WE_CODEX_PASS_ENV passes further names on, and is not passed on itself', async (_way, options) => {
    const { cli, environment } = madeUpCodex('nothing-is-refused');
    const env = { PATH: '/usr/bin:/bin', WE_CODEX_PASS_ENV: ' ASKED_ONE, ASKED_TWO,,NOT_SET ', ASKED_ONE: '1', ASKED_TWO: '2', NOT_ASKED: '3' };
    expect((await run(cli, { ...options, env })).code).toBe(0);
    const seenEnv = environment();
    expect(seenEnv).toMatchObject({ ASKED_ONE: '1', ASKED_TWO: '2' });
    for (const name of ['NOT_ASKED', 'NOT_SET', 'WE_CODEX_PASS_ENV']) expect(seenEnv).not.toHaveProperty(name);
  });

  it.each([
    'GH_TOKEN', 'Client_Secret', 'DB_PASSWORD', 'AWS_CREDENTIALS', 'MADE_UP_API_KEY', 'SSH_AUTH_SOCK', 'SSH_AGENT_PID',
  ])('a build refuses to start when asked to pass %s, naming it', async (name) => {
    const { cli } = madeUpCodex('nothing-is-refused');
    const env = { PATH: '/usr/bin:/bin', WE_CODEX_PASS_ENV: `FINE,${name}` };
    await expect(run(cli, { env })).rejects.toThrow(new RegExp(`names ${name}, which is never passed on`));
    expect(() => readFileSync(join(dir, 'starts.jsonl'))).toThrow();
  });

  it.each([
    ['an entry that is not a name, which is not repeated', 'FINE,made-up=value', /entry 2 is not a variable name/],
    ['more than 20 names', Array.from({ length: 21 }, (_, i) => `N${i}`).join(','), /more than 20 names/],
  ])('a build refuses to start on %s', async (_what, list, why) => {
    const { cli } = madeUpCodex('nothing-is-refused');
    const error = await run(cli, { env: { PATH: '/usr/bin:/bin', WE_CODEX_PASS_ENV: list } }).catch((e) => e);
    expect(error.message).toMatch(why);
    expect(error.message).not.toContain('made-up=value');
    expect(() => readFileSync(join(dir, 'starts.jsonl'))).toThrow();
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
