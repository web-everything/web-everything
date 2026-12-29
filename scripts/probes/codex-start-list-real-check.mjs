/**
 * By hand only, with the real Codex: `node --test scripts/probes/codex-start-list-real-check.mjs`.
 * The name carries no `.test.`, so no test runner and no CI job picks it up. It is skipped where Codex or its
 * sign-in is missing. The first case asks the model for one word; the second is refused before any model call.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CODEX_CLI, codexBuildEnv } from '../codex-direct-task.mjs';
import { CODEX_MODEL, CODEX_OUTSIDE_ACCESS_OFF } from '../lib/codex-model-routing.mjs';

const env = codexBuildEnv(process.env);
const codex = (args, options = {}) => spawnSync(CODEX_CLI, args, { env, encoding: 'utf8', timeout: 180_000, ...options });
const missing = codex(['--version']).status !== 0 ? 'no codex on PATH'
  : codex(['login', 'status']).status !== 0 ? 'codex is not signed in'
    : false;

function start(extra) {
  const dir = mkdtempSync(join(tmpdir(), 'codex-real-check-'));
  try {
    return codex(['exec', ...CODEX_OUTSIDE_ACCESS_OFF, ...extra, '--json', '-s', 'read-only', '--skip-git-repo-check',
      '--ephemeral', '-C', dir, '-m', CODEX_MODEL, '-c', 'model_reasoning_effort=low', '-'], { input: 'Reply with the word ok.' });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

describe('the shared start list, with the real Codex', { skip: missing }, () => {
  it('starts and answers', () => {
    const run = start([]);
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /"turn\.completed"/);
  });

  it('refuses a setting it does not know', () => {
    const run = start(['-c', 'made_up_setting_for_this_check=true']);
    assert.notEqual(run.status, 0);
    assert.doesNotMatch(run.stdout, /"turn\.completed"/);
    assert.match(run.stderr, /made_up_setting_for_this_check/);
  });
});
