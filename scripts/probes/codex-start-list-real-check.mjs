/**
 * By hand only, with the real Codex: `node --test scripts/probes/codex-start-list-real-check.mjs`.
 * The name carries no `.test.`, so no test runner and no CI job picks it up. It is skipped where Codex is missing;
 * the first two cases also where its sign-in is. The first case asks the model for one word; the others end before any
 * model call. The last two use a made-up settings folder with no sign-in in it.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CODEX_CLI, codexBuildEnv } from '../codex-direct-task.mjs';
import { CODEX_MODEL, CODEX_OUTSIDE_ACCESS_OFF } from '../lib/codex-model-routing.mjs';

const env = codexBuildEnv(process.env);
const codex = (args, options = {}) => spawnSync(CODEX_CLI, args, { env, encoding: 'utf8', timeout: 180_000, ...options });
const missing = codex(['--version']).status !== 0 ? 'no codex on PATH' : false;
const signedOut = !missing && codex(['login', 'status']).status !== 0 ? 'codex is not signed in' : false;

function start(extra, { list = CODEX_OUTSIDE_ACCESS_OFF, startEnv = env } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'codex-real-check-'));
  try {
    return codex(['exec', ...list, ...extra, '--json', '-s', 'read-only', '--skip-git-repo-check',
      '--ephemeral', '-C', dir, '-m', CODEX_MODEL, '-c', 'model_reasoning_effort=low', '-'], { input: 'Reply with the word ok.', env: startEnv });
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
