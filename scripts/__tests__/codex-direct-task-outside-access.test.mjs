/**
 * @file Every start of `codex-direct-task` (build, review, resume) runs without web search and connected apps.
 * The codex here is a made-up program that is really started; the real one never is.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { codexDirectTask, runCodexDirectExec, cliExitCode, codexBuildEnv, CODEX_BUILD_ENV_ALLOWLIST, startDetachedJob, buildCodexDirectTaskArgv } from '../codex-direct-task.mjs';
import { classifySession } from '../operations/session-role.mjs';
import { isDaemonCaller } from '../lib/github-auth-policy.mjs';

/** Written out here on purpose, so that a change to the module's list shows up as a red test. */
const OUTSIDE_ACCESS_OFF = [
  '--strict-config', '-c', 'web_search="disabled"',
  '--disable', 'apps', '--disable', 'plugins', '--disable', 'browser_use', '--disable', 'browser_use_external',
  '--disable', 'in_app_browser', '--disable', 'computer_use', '--disable', 'image_generation',
  '--ignore-user-config', '-c', 'mcp_servers={}',
];

/** The git settings every start gets, written out so that a change to them shows up as a red test. */
const SHARED_PINS = {
  GIT_CONFIG_COUNT: '3', GIT_CONFIG_KEY_0: 'core.fsmonitor', GIT_CONFIG_VALUE_0: 'false',
  GIT_CONFIG_KEY_1: 'commit.gpgSign', GIT_CONFIG_VALUE_1: 'false',
  GIT_CONFIG_KEY_2: 'core.attributesFile', GIT_CONFIG_VALUE_2: '/dev/null', GIT_NO_REPLACE_OBJECTS: '1',
};
/** The direct task's: the same, with the repository's hooks off (card 4674). */
const PINS = {
  GIT_CONFIG_COUNT: '4', GIT_CONFIG_KEY_0: 'core.hooksPath', GIT_CONFIG_VALUE_0: '/dev/null',
  GIT_CONFIG_KEY_1: 'core.fsmonitor', GIT_CONFIG_VALUE_1: 'false', GIT_CONFIG_KEY_2: 'commit.gpgSign', GIT_CONFIG_VALUE_2: 'false',
  GIT_CONFIG_KEY_3: 'core.attributesFile', GIT_CONFIG_VALUE_3: '/dev/null', GIT_NO_REPLACE_OBJECTS: '1',
};

const WAYS = [
  ['build', {}],
  ['review', { review: true }],
  ['resume', { resumeThreadId: 'thread-9' }],
];

let dir;
// The suite pins the identity to `none`, which adds a bot list to a start; these tests are about the other names.
beforeEach(() => { vi.stubEnv('WE_DELIVERY_IDENTITY', ''); vi.stubEnv('WE_BUILD_SELF_REVIEW_ENABLED', 'false'); dir = mkdtempSync(join(tmpdir(), 'made-up-codex-')); });
afterEach(() => { vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); });

/**
 * `refuses`: an argument this made-up codex no longer knows. Like the real one under strict config it then exits 1.
 * `checked`: the variable names a test looks at. Only those are written down, never the whole environment.
 */
function madeUpCodex(refuses, checked = []) {
  const cli = join(dir, 'codex');
  const seen = join(dir, 'starts.jsonl');
  const seenEnv = join(dir, 'environment.json');
  writeFileSync(cli, [
    `#!${process.execPath}`,
    "const fs = require('node:fs');",
    'const argv = process.argv.slice(2);',
    `fs.appendFileSync(${JSON.stringify(seen)}, JSON.stringify(argv) + '\\n');`,
    `const checked = ${JSON.stringify(checked)}.filter((name) => name in process.env);`,
    `fs.writeFileSync(${JSON.stringify(seenEnv)}, JSON.stringify(Object.fromEntries(checked.map((name) => [name, process.env[name]]))));`,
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

  it.each(WAYS)('%s: codex gets the listed variables and no other', async (_way, options) => {
    const made = () => `made-up-${randomUUID()}`;
    const left = {
      GH_TOKEN: made(), GITHUB_TOKEN: made(), [`MADE_UP_${randomBytes(4).toString('hex').toUpperCase()}_API_KEY`]: made(),
      SSH_AUTH_SOCK: made(), SSH_AGENT_PID: made(), NOT_LISTED: made(),
    };
    const kept = { LANG: 'C', GIT_INDEX_FILE: join(dir, 'index'), DEVELOPER_DIR: join(dir, 'developer'),WE_HEAVY_ADMISSION_HELD: '1', NODE_OPTIONS: '--no-deprecation' };
    const env = { PATH: '/usr/bin:/bin', ...left, ...kept };
    const { cli, environment } = madeUpCodex('nothing-is-refused', Object.keys(env));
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
    WE_DISPATCH_KIND: 'repair', WE_ORCHESTRATOR_SESSION: '1', DELIVERY_SESSION: 'made-up-delivery',
    OPERATION_COMPLETIONS_DIR: '/made-up/done', OPERATION_DELIVERY_REPORTS_DIR: '/made-up/reports',
    WE_COORDINATION_ROOT: '/made-up/coordination', WE_DAEMON_OVERLAY_DIR: '/made-up/overlays',
    WE_OPERATOR_LOGINS: '', WE_JUDGE_ACTOR: 'judge:r10', WE_JUDGE_ACTOR_ENABLED: 'true', WE_LANE_HOLD: 'enforce',
    WE_LANE_HOLD_MINUTES: '150', WE_LANE_AHEAD_EQUIVALENCE: 'every', WE_POC_BRANCH_SYNC: '0',
  };

  /** One row for each value that would make a check in the child looser than one without the variable. */
  it.each([
    ['WE_LANE_HOLD', 'off'], ['WE_LANE_HOLD', '1'], ['WE_LANE_AHEAD_EQUIVALENCE', 'any'], ['WE_LANE_HOLD_MINUTES', '149'],
    ['WE_LANE_HOLD_MINUTES', '90'], ['WE_LANE_HOLD_MINUTES', 'made-up'], ['WE_JUDGE_ACTOR', 'made-up-actor'],
    ['WE_JUDGE_ACTOR_ENABLED', 'false'], ['WE_ORCHESTRATOR_SESSION', '0'], ['WE_POC_BRANCH_SYNC', '1'],
    ['WE_PLATFORM_PREFERENCES_FILE', '/made-up/preferences.json'], ['WE_PLATFORM_PREFERENCES_FILE', ''],
    ['WE_GUARD_ORIGIN', 'https://made-up.example/repo.git'],
  ])('%s=%s stays behind, asked for by name or not', async (name, value) => {
    for (const asks of [{}, { WE_CODEX_PASS_ENV: name }]) {
      const { cli, environment } = madeUpCodex('nothing-is-refused', [name]);
      expect((await run(cli, { env: { PATH: '/usr/bin:/bin', [name]: value, ...asks } })).code).toBe(0);
      expect(environment()).toEqual({});
    }
  });

  it.each([
    ['WE_AUTOMATION_LOGINS', 'made-up-bot', ','],
    ['WE_AUTOMATION_LOGINS', 'web-everything,web-everything[bot],made-up-bot', 'web-everything,web-everything[bot]'],
    ['WE_AUTOMATION_LOGINS', 'web-everything', 'web-everything'], ['WE_AUTOMATION_LOGINS', '', ''],
    ['WE_AUTOMATION_LOGINS', 'web-everything,web-everything[bot]', 'web-everything,web-everything[bot]'],
    ['WE_OPERATOR_LOGINS', 'made-up-person', ','], ['WE_OPERATOR_LOGINS', 'chalbert,made-up-person', 'chalbert'],
    ['WE_DELIVERY_BOT_LOGINS', 'made-up-bot', '-nobody'], ['WE_DELIVERY_BOT_LOGINS', 'web-everything,made-up-bot', 'web-everything'],
    ['WE_GIT_IDENTITY_EXTRA_PLACEHOLDERS', 'made-up-name', 'made-up-name'],
  ])('%s=%s goes on as %s, asked for by name or not', async (name, value, handed) => {
    for (const asks of [{}, { WE_CODEX_PASS_ENV: name }]) {
      const { cli, environment } = madeUpCodex('nothing-is-refused', [name]);
      expect((await run(cli, { env: { PATH: '/usr/bin:/bin', [name]: value, ...asks } })).code).toBe(0);
      expect(environment()).toEqual({ [name]: handed });
    }
  });

  it.each(WAYS)('%s: names that make a tool stricter are handed on, unchanged',async (_way, options) => {
    const { cli, environment } = madeUpCodex('nothing-is-refused', Object.keys(STRICTER));
    expect((await run(cli, { ...options, env: { PATH: '/usr/bin:/bin', ...STRICTER } })).code).toBe(0);
    const seenEnv = environment();
    expect(seenEnv).toMatchObject(STRICTER);
    expect(classifySession(seenEnv).role).toBe('worker');
    expect(isDaemonCaller(seenEnv)).toBe(true);
  });

  it.each(WAYS)('%s: CI and LANE_SESSION are not handed on', async (_way, options) => {
    const { cli, environment } = madeUpCodex('nothing-is-refused', ['CI', 'LANE_SESSION']);
    const env = { PATH: '/usr/bin:/bin', CI: 'true', LANE_SESSION: 'made-up-lane' };
    expect((await run(cli, { ...options, env })).code).toBe(0);
    const seenEnv = environment();
    expect(seenEnv).not.toHaveProperty('CI');
    expect(seenEnv).not.toHaveProperty('LANE_SESSION');
  });

  it.each(WAYS)('%s: an empty or unknown value is handed on as it is', async (_way, options) => {
    const { cli, environment } = madeUpCodex('nothing-is-refused', ['WE_CONVEYOR_WORKER', 'WE_GITHUB_APP_ROLE']);
    const env = { PATH: '/usr/bin:/bin', WE_CONVEYOR_WORKER: '0', WE_GITHUB_APP_ROLE: '' };
    expect((await run(cli, { ...options, env })).code).toBe(0);
    expect(environment()).toMatchObject({ WE_CONVEYOR_WORKER: '0', WE_GITHUB_APP_ROLE: '' });
  });

  it.each([',', ' ', ' , ,'])('an operator list of only %j goes on as it is: it trusts nobody', async (value) => {
    const { cli, environment } = madeUpCodex('nothing-is-refused', ['WE_OPERATOR_LOGINS']);
    expect((await run(cli, { env: { PATH: '/usr/bin:/bin', WE_OPERATOR_LOGINS: value } })).code).toBe(0);
    expect(environment()).toEqual({ WE_OPERATOR_LOGINS: value });
  });

  const LOOSE = {WE_GITHUB_AUTH: 'personal', WE_GH_AUTH_PERSONAL_FALLBACK: 'allow', WE_OVERLAY_NO_PR: 'warn' };

  it.each(WAYS)('%s: a value that loosens is not handed on, asked for by name or not', async (_way, options) => {
    const { cli, environment } = madeUpCodex('nothing-is-refused', Object.keys(LOOSE));
    for (const asks of [{}, { WE_CODEX_PASS_ENV: 'WE_OVERLAY_NO_PR' }]) {
      expect((await run(cli, { ...options, env: { PATH: '/usr/bin:/bin', ...LOOSE, ...asks } })).code).toBe(0);
      expect(environment()).toEqual({});
    }
  });

  it.each(WAYS)('%s: a strict value goes as the plain one, and an unknown supervision value as it is', async (_way, options) => {
    const { cli, environment } = madeUpCodex('nothing-is-refused', [...Object.keys(LOOSE), 'WE_DISPATCH_SUPERVISION_ENFORCE']);
    const written = { WE_GITHUB_AUTH: ' APP ', WE_GH_AUTH_PERSONAL_FALLBACK: 'Refuse', WE_OVERLAY_NO_PR: ' refuse ', WE_DISPATCH_SUPERVISION_ENFORCE: 'ture' };
    expect((await run(cli, { ...options, env: { PATH: '/usr/bin:/bin', ...written } })).code).toBe(0);
    expect(environment()).toEqual({ WE_GITHUB_AUTH: 'app', WE_GH_AUTH_PERSONAL_FALLBACK: 'refuse', WE_OVERLAY_NO_PR: 'refuse', WE_DISPATCH_SUPERVISION_ENFORCE: 'ture' });
  });

  it.each(WAYS)('%s: none of those names is made up when the caller has none',async (_way, options) => {
    const { cli, environment } = madeUpCodex('nothing-is-refused', Object.keys(STRICTER));
    expect((await run(cli, { ...options, env: { PATH: '/usr/bin:/bin' } })).code).toBe(0);
    const seenEnv = environment();
    // XPC_SERVICE_NAME is left out: macOS itself may give a started program one.
    for (const name of Object.keys(STRICTER).filter((n) => n !== 'XPC_SERVICE_NAME')) expect(seenEnv, name).not.toHaveProperty(name);
    expect(codexBuildEnv({ PATH: '/usr/bin:/bin' })).toEqual({ PATH: '/usr/bin:/bin', ...SHARED_PINS });
  });

  it.each(WAYS)('%s: WE_CODEX_PASS_ENV passes further names on, and is not passed on itself', async (_way, options) => {
    const { cli, environment } = madeUpCodex('nothing-is-refused', ['ASKED_ONE', 'ASKED_TWO', 'NOT_ASKED', 'NOT_SET', 'WE_CODEX_PASS_ENV']);
    const env = { PATH: '/usr/bin:/bin', WE_CODEX_PASS_ENV: ' ASKED_ONE, ASKED_TWO,,NOT_SET ', ASKED_ONE: '1', ASKED_TWO: '2', NOT_ASKED: '3' };
    expect((await run(cli, { ...options, env })).code).toBe(0);
    const seenEnv = environment();
    expect(seenEnv).toMatchObject({ ASKED_ONE: '1', ASKED_TWO: '2' });
    for (const name of ['NOT_ASKED', 'NOT_SET', 'WE_CODEX_PASS_ENV']) expect(seenEnv).not.toHaveProperty(name);
  });

  it.each([
    'GH_TOKEN', 'Client_Secret', 'DB_PASSWORD', 'AWS_CREDENTIALS', 'MADE_UP_API_KEY', 'SSH_AUTH_SOCK', 'SSH_AGENT_PID',
    'PASSWD', 'DB_PASSWD', 'AUTH', 'MADE_UP_AUTH_FILE', 'GH_PAT', 'PAT_VALUE', 'DATABASE_URL', 'Proxy_Url',
  ])('a build refuses to start when asked to pass %s, giving its position', async (name) => {
    const { cli } = madeUpCodex('nothing-is-refused');
    const env = { PATH: '/usr/bin:/bin', WE_CODEX_PASS_ENV: `FINE,${name}` };
    await expect(run(cli, { env })).rejects.toThrow(/entry 2 is a name that is never passed on/);
    expect(() => readFileSync(join(dir, 'starts.jsonl'))).toThrow();
  });

  it('a build passes names that only look like the refused ones', async () => {
    const near = { AUTHOR_NAME: '1', PATTERN: '2', URL_BASE: '3', PASSWDFILE: '4', OAUTHX: '5' };
    const { cli, environment } = madeUpCodex('nothing-is-refused', Object.keys(near));
    const env = { PATH: '/usr/bin:/bin', ...near, WE_CODEX_PASS_ENV: Object.keys(near).join(',') };
    expect((await run(cli, { env })).code).toBe(0);
    expect(environment()).toMatchObject(near);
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

  it.each([['with a checkout', true], ['with a scratch clone to make', false]])('a refused name stops the whole task before anything, %s', async (_what, hasDir) => {
    const logFile = join(dir, 'events.jsonl');
    const lastMessage = join(dir, 'codex-direct-task-last-message.txt');
    writeFileSync(logFile, 'earlier log');
    writeFileSync(lastMessage, 'earlier message');
    const mkTempDir = vi.fn(() => dir);
    const execFn = vi.fn((_bin, args) => (args.includes('--absolute-git-dir') ? dir : 'startsha\n'));
    await expect(codexDirectTask({
      task: 'made-up task', ...(hasDir ? { dir } : { repoRoot: dir }), gate: 'none', stream: false, log: false, logFile,
      env: { PATH: '/usr/bin:/bin', HOME: dir, WE_CODEX_PASS_ENV: 'GH_TOKEN' }, mkTempDir, execFn, installDeps: false,
    })).rejects.toThrow(/entry 1 is a name that is never passed on/);
    expect(mkTempDir).not.toHaveBeenCalled();
    expect(execFn).not.toHaveBeenCalled();
    expect(readFileSync(logFile, 'utf8')).toBe('earlier log');
    expect(readFileSync(lastMessage, 'utf8')).toBe('earlier message');
  });

  it('the build list is this one, name for name', () => {
    expect([...CODEX_BUILD_ENV_ALLOWLIST]).toEqual([
      'HOME', 'PATH', 'TMPDIR', 'TMP', 'TEMP', 'LANG', 'LC_ALL', 'TERM', 'USER', 'LOGNAME', 'SHELL',
      'CODEX_HOME', 'CODEX_JOBS_DIR', 'NODE_OPTIONS', 'DIFF_COVERAGE_BASE', 'LANE_POOL_ROOT', 'GIT_INDEX_FILE',
      'GIT_LITERAL_PATHSPECS', 'DEVELOPER_DIR', 'WE_CODEX_SHIM_DIR', 'WE_CODEX_TRANSCRIPT_CHECK_MODE',
      'WE_HEAVY_ADMISSION_HELD',
      'WE_CONVEYOR_WORKER', 'WE_GH_DAEMON_CALLER', 'XPC_SERVICE_NAME', 'WE_GH_AUTH_PERSONAL_FALLBACK', 'WE_GITHUB_APP_ROLE',
      'WE_OVERLAY_NO_PR', 'WE_GITHUB_AUTH', 'WE_DISPATCH_SUPERVISION_ENFORCE', 'GH_CALLER',
      'CLAUDECODE', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_SESSION_ID', 'CODEX_THREAD_ID',
      'CLAUDE_CONFIG_DIR', 'GH_CONFIG_DIR', 'XDG_CONFIG_HOME',
      'WE_DISPATCH_KIND', 'WE_ORCHESTRATOR_SESSION', 'DELIVERY_SESSION', 'OPERATION_COMPLETIONS_DIR',
      'OPERATION_DELIVERY_REPORTS_DIR', 'WE_COORDINATION_ROOT', 'WE_DAEMON_OVERLAY_DIR',
      'WE_AUTOMATION_LOGINS', 'WE_OPERATOR_LOGINS','WE_JUDGE_ACTOR','WE_JUDGE_ACTOR_ENABLED',
      'WE_LANE_HOLD', 'WE_LANE_HOLD_MINUTES', 'WE_LANE_AHEAD_EQUIVALENCE', 'WE_POC_BRANCH_SYNC',
      'WE_GIT_IDENTITY_EXTRA_PLACEHOLDERS', 'WE_DELIVERY_BOT_LOGINS',
    ]);
  });

  it('no listed name looks like a secret, save two that only go with a strict value', () => {
    const refused = CODEX_BUILD_ENV_ALLOWLIST.filter((name) => {
      try { codexBuildEnv({ WE_CODEX_PASS_ENV: name }); return false; } catch { return true; }
    });
    expect(refused).toEqual(['WE_GH_AUTH_PERSONAL_FALLBACK', 'WE_GITHUB_AUTH']);
    for (const name of refused) expect(codexBuildEnv({ [name]: 'made-up-secret' }), name).toEqual(SHARED_PINS);
  });

  it.each(WAYS)('%s: a setting in the user\'s config file has no say', async (_way, options) => {
    // This made-up codex refuses on the user's config file unless it is told to ignore it.
    const cli = join(dir, 'codex-reads-config');
    writeFileSync(join(dir, 'config.toml'), 'made_up_setting_for_this_check = true\n');
    writeFileSync(cli, [
      `#!${process.execPath}`,
      "const fs = require('node:fs');",
      'const argv = process.argv.slice(2);',
      "if (!argv.includes('--ignore-user-config') && fs.existsSync(process.env.CODEX_HOME + '/config.toml')) { process.stderr.write('unknown configuration field'); process.exit(1); }",
      "fs.writeFileSync(argv[argv.indexOf('-o') + 1], 'done');",
      '',
    ].join('\n'), { mode: 0o755 });
    const result = await run(cli, { ...options, env: { PATH: '/usr/bin:/bin', CODEX_HOME: dir } });
    expect(result.code).toBe(0);
  });

  it('the whole review task reports that failure, never an empty good result', async () => {
    const { cli } = madeUpCodex('web_search="disabled"');
    const report = await codexDirectTask({
      task: 'made-up task', dir, gate: 'none', review: true, stream: false, log: false,
      env: { PATH: '/usr/bin:/bin', HOME: dir },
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

  it.each(WAYS)('%s: the git settings are the start\'s own, never the caller\'s', async (_way, options) => {
    const asked = ['GIT_CONFIG_COUNT', 'GIT_CONFIG_PARAMETERS', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_VALUE_9'];
    const { cli, environment } = madeUpCodex('nothing-is-refused', [...Object.keys(PINS), ...asked]);
    const env = {
      PATH: '/usr/bin:/bin', GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.extraHeader', GIT_CONFIG_VALUE_0: `made-up-${randomUUID()}`,
      GIT_CONFIG_PARAMETERS: "'core.pager=cat'", GIT_CONFIG_GLOBAL: '/made-up/gitconfig', GIT_CONFIG_VALUE_9: 'made-up',
      GIT_NO_REPLACE_OBJECTS: '0', WE_CODEX_PASS_ENV: asked.join(','),
    };
    expect((await run(cli, { ...options, env })).code).toBe(0);
    expect(environment()).toEqual(PINS);
  });

  it('a value pasted where a name belongs is never repeated', () => {
    const made = `made_up_secret_${randomBytes(16).toString('hex')}`;
    const error = (() => { try { codexBuildEnv({ WE_CODEX_PASS_ENV: `FINE,${made}` }); } catch (e) { return e; } return null; })();
    expect(error.message).toMatch(/entry 2 is a name that is never passed on/);
    expect(`${error.message}${error.stack}`).not.toContain(made);
  });

  it.each([['outputSchemaFile', { outputSchemaFile: '-cweb_search="live"' }], ['cwd', { dir: '--enable' }]])(
    'a %s that reads as an option starts nothing', async (what, more) => {
      const { cli, starts } = madeUpCodex('nothing-is-refused');
      await expect(run(cli, more)).rejects.toThrow(new RegExp(`\`${what}\` must not start with a dash`));
      expect(starts).toThrow();
    });

  it.each(['outputSchemaFile', 'outputLastMessageFile', 'addDirs'])('the arguments are not built with a %s that reads as an option', (what) => {
    const value = what === 'addDirs' ? ['/made-up/dir', '--made-up'] : '--made-up';
    expect(() => buildCodexDirectTaskArgv({ cwd: '/made-up/work', env: { PATH: '/usr/bin:/bin' }, [what]: value }))
      .toThrow(new RegExp(`\`${what}\` must not start with a dash`));
  });

  it('directories given by a single-use iterable are all granted', () => {
    function* dirs() { yield '/made-up/one'; yield '/made-up/two'; }
    const argv = buildCodexDirectTaskArgv({ cwd: '/made-up/work', env: { PATH: '/usr/bin:/bin' }, addDirs: dirs() });
    expect(argv.filter((_arg, i) => argv[i - 1] === '--add-dir')).toEqual(['/made-up/one', '/made-up/two']);
  });

  it('an output schema file that reads as an option stops a detached start before any folder, file or child', async () => {
    const jobsDir = join(dir, 'jobs');
    const spawnFn = vi.fn();
    await expect(startDetachedJob({ args: ['--detach', '--task=made-up', '--output-schema-file=--made-up'], jobsDir, spawnFn,
      env: { PATH: '/usr/bin:/bin' } })).rejects.toThrow(/`output-schema-file` must not start with a dash/);
    expect(spawnFn).not.toHaveBeenCalled();
    expect(existsSync(jobsDir)).toBe(false);
  });

  it('a refused name stops a detached start before any folder, file or child', async () => {
    const jobsDir = join(dir, 'jobs');
    const spawnFn = vi.fn();
    await expect(startDetachedJob({ args: ['--detach', '--task=made-up'], jobsDir, spawnFn,
      env: { PATH: '/usr/bin:/bin', WE_CODEX_PASS_ENV: 'MADE_UP_TOKEN' } })).rejects.toThrow(/entry 1 is a name that is never passed on/);
    expect(spawnFn).not.toHaveBeenCalled();
    expect(existsSync(jobsDir)).toBe(false);
  });

  it('a folder that reads as an option stops a detached start before any folder, file or child', async () => {
    const jobsDir = join(dir, 'jobs');
    const spawnFn = vi.fn();
    await expect(startDetachedJob({ args: ['--detach', '--task=made-up', '--dir=--enable'], jobsDir, spawnFn,
      env: { PATH: '/usr/bin:/bin' } })).rejects.toThrow(/`dir` must not start with a dash/);
    expect(spawnFn).not.toHaveBeenCalled();
    expect(existsSync(jobsDir)).toBe(false);
  });
});
