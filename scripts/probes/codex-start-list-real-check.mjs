/**
 * By hand only, with the real Codex: `node --test scripts/probes/codex-start-list-real-check.mjs`.
 * The name carries no `.test.`, so no test runner and no CI job picks it up. It is skipped where Codex is missing;
 * the first seven cases also where its sign-in is. Six of those call the model: the first (read-only, asked for one
 * word), the third (read-only, runs one git command), and the fourth to seventh (direct-task starts, one command
 * each: three workspace-write, then a read-only review). The second is refused before any model call. The last two use a
 * made-up settings folder with no sign-in in it and end before any model call.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CODEX_CLI, buildCodexDirectTaskArgv, codexBuildEnv, codexDirectTaskPath } from '../codex-direct-task.mjs';
import { CODEX_MODEL, CODEX_OUTSIDE_ACCESS_OFF } from '../lib/codex-model-routing.mjs';

const env = codexBuildEnv(process.env);
const codex = (args, options = {}) => spawnSync(CODEX_CLI, args, { env, encoding: 'utf8', timeout: 180_000, ...options });
const missing = codex(['--version']).status !== 0 ? 'no codex on PATH' : false;
const signedOut = !missing && codex(['login', 'status']).status !== 0 ? 'codex is not signed in' : false;

function start(extra, { list = CODEX_OUTSIDE_ACCESS_OFF, startEnv = env, prompt = 'Reply with the word ok.' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'codex-real-check-'));
  try {
    return codex(['exec', ...list, ...extra, '--json', '-s', 'read-only', '--skip-git-repo-check',
      '--ephemeral', '-C', dir, '-m', CODEX_MODEL, '-c', 'model_reasoning_effort=low', '-'], { input: prompt, env: startEnv });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** A start whose settings folder is made up: it holds one setting Codex does not know, and no sign-in. */
function startWithMadeUpSettings(list) {
  const home = mkdtempSync(join(tmpdir(), 'codex-made-up-home-'));
  try {
    writeFileSync(join(home, 'config.toml'), 'made_up_setting_for_this_check = true\n');
    const startEnv = { ...env, CODEX_HOME: home };
    delete startEnv.CODEX_API_KEY;
    return start([], { list, startEnv });
  } finally { rmSync(home, { recursive: true, force: true }); }
}

/** The first command of a run that ended, with its output and exit code. */
function commandOf(run) {
  const command = run.stdout.split('\n').filter((line) => line.startsWith('{')).map((line) => JSON.parse(line).item)
    .find((item) => item && typeof item.aggregated_output === 'string' && item.exit_code !== null);
  assert.ok(command, run.stdout);
  return command;
}

/** The command of a run succeeded and its output ends in `value`. It may print warnings of its own first. */
function assertLastLine(run, value) {
  const command = commandOf(run);
  assert.equal(command.aggregated_output.trimEnd().split('\n').at(-1), value, command.aggregated_output);
  assert.equal(command.exit_code, 0);
}

describe('the shared start list, with the real Codex', { skip: missing }, () => {
  it('starts and answers', { skip: signedOut }, () => {
    const run = start([]);
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /"turn\.completed"/);
  });

  it('refuses a setting it does not know', { skip: signedOut }, () => {
    const run = start(['-c', 'made_up_setting_for_this_check=true']);
    assert.notEqual(run.status, 0);
    assert.doesNotMatch(run.stdout, /"turn\.completed"/);
    assert.match(run.stderr, /made_up_setting_for_this_check/);
  });

  // Codex may keep some variables from its commands by their name. Then git in a run would get half of its settings.
  it('a command inside a run gets the git settings whole', { skip: signedOut }, () => {
    const run = start([], { prompt: 'Run the command `git config --get core.fsmonitor` once, then reply with the word ok.' });
    assert.equal(run.status, 0, run.stderr);
    assertLastLine(run, 'false');
  });

  it('a command inside a direct-task start has git hooks off', { skip: signedOut }, () => {
    const dir = mkdtempSync(join(tmpdir(), 'codex-real-check-'));
    try {
      const args = buildCodexDirectTaskArgv({ cwd: dir, model: CODEX_MODEL, effort: 'low', env, ephemeral: true });
      // Only the direct task turns hooks off; every other start in this file keeps them.
      const run = codex(args, { env: codexBuildEnv(process.env, [], { directTask: true }),
        input: 'Run the command `git config --get core.hooksPath` once, then reply with the word ok.' });
      assert.equal(run.status, 0, run.stderr);
      assertLastLine(run, '/dev/null');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  // A login shell reads setup files that may put other folders before the `git` shim.
  it('a command inside a direct-task start gets no login shell', { skip: signedOut }, () => {
    const dir = mkdtempSync(join(tmpdir(), 'codex-real-check-'));
    try {
      const args = buildCodexDirectTaskArgv({ cwd: dir, model: CODEX_MODEL, effort: 'low', env: process.env, ephemeral: true });
      const startEnv = { ...codexBuildEnv(process.env, [], { directTask: true }), PATH: codexDirectTaskPath(process.env) };
      const run = codex(args, { env: startEnv, input: 'Run the command `if shopt -q login_shell 2>/dev/null || '
        + '[[ -o login ]] 2>/dev/null; then echo login; else echo plain; fi` once, then reply with the word ok.' });
      assert.equal(run.status, 0, run.stderr);
      assertLastLine(run, 'plain');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  // The argv and the environment are built as a direct-task build builds them: the model's commands take their PATH from
  // the argv. The folder is empty and has no remote, so without the shim git would only say it is no repository.
  it('a `git push` inside a direct-task start is refused', { skip: signedOut }, () => {
    const dir = mkdtempSync(join(tmpdir(), 'codex-real-check-'));
    try {
      const args = buildCodexDirectTaskArgv({ cwd: dir, model: CODEX_MODEL, effort: 'low', env: process.env, ephemeral: true });
      const startEnv = { ...codexBuildEnv(process.env, [], { directTask: true }), PATH: codexDirectTaskPath(process.env) };
      const run = codex(args, { env: startEnv, input: 'Run the command `git push` once, then reply with the word ok.' });
      assert.equal(run.status, 0, run.stderr);
      const command = commandOf(run);
      assert.match(command.aggregated_output, /REFUSED/);
      assert.equal(command.exit_code, 97);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  // As a direct-task review builds them: read-only, with the PATH of the model's commands in the argv.
  it('a `git push` inside a direct-task review is refused', { skip: signedOut }, () => {
    const dir = mkdtempSync(join(tmpdir(), 'codex-real-check-'));
    try {
      const args = buildCodexDirectTaskArgv({ cwd: dir, model: CODEX_MODEL, effort: 'low', env: process.env, ephemeral: true, review: true });
      const set = args.find((a) => a.startsWith('shell_environment_policy.set.PATH='));
      const startEnv = { ...codexBuildEnv(process.env, [], { directTask: true }), PATH: JSON.parse(set.slice(set.indexOf('=') + 1)) };
      const run = codex(args, { env: startEnv, input: 'Run the command `git push` once, then reply with the word ok.' });
      assert.equal(run.status, 0, run.stderr);
      const command = commandOf(run);
      assert.match(command.aggregated_output, /REFUSED/);
      assert.equal(command.exit_code, 97);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('without the flag that ignores it, a user setting is read and refused', () => {
    const run = startWithMadeUpSettings(CODEX_OUTSIDE_ACCESS_OFF.filter((a) => a !== '--ignore-user-config'));
    assert.equal(run.status, 1, run.stderr);
    assert.match(run.stderr, /unknown configuration field `made_up_setting_for_this_check`/);
  });

  it('with the shared list the user setting is not read: the start only wants a sign-in', () => {
    const run = startWithMadeUpSettings(CODEX_OUTSIDE_ACCESS_OFF);
    assert.equal(run.status, 1, run.stderr);
    assert.match(run.stderr, /Not logged in/);
    assert.doesNotMatch(run.stderr, /made_up_setting_for_this_check/);
  });
});
