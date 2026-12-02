// @vitest-environment node
// PR #4279 review finding — the unit-shard step must FAIL when shard-assign.mjs fails or hands back no files.
// `mapfile -t files < <(node …)` swallows the producer's exit status (bash does not propagate a process
// substitution's status), so a rejected assignment ran vitest with NO file filters = the whole suite in every
// shard. This test runs the real `run:` script of the step under GitHub's default `bash -e` with stub `node` /
// `npm` binaries and asserts vitest is never invoked on a bad assignment.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import yaml from 'js-yaml';

const raw = readFileSync(new URL('../../../.github/workflows/ci.yml', import.meta.url), 'utf8');
const steps = yaml.load(raw).jobs['test-shard'].steps.filter((s) => /^Unit suite (shard|no-coverage group)/.test(s.name ?? ''));
let script;

let dir;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'unit-shard-step-'));
  mkdirSync(join(dir, 'bin'));
  // Stub `node`: behaviour chosen by STUB_ASSIGN; stub `npm` records its argv so we can see if vitest would launch.
  writeFileSync(join(dir, 'bin', 'node'), [
    '#!/bin/bash',
    'case "$1" in',
    '  scripts/ci/quarantine-skip.mjs) exit 0 ;;',
    '  scripts/ci/shard-failure-summary.mjs) printf "%s\\n" "$@" > "$RUNNER_TEMP/summary-args"; exit "$STUB_SUMMARY_RC" ;;',
    'esac',
    'case "$STUB_ASSIGN" in',
    '  fail) echo "shard-assign: filter is a substring of another test path" >&2; exit 2 ;;',
    '  fail-after-output) echo "a.test.ts"; exit 2 ;;',
    '  empty) exit 0 ;;',
    '  ok) printf "a.test.ts\\nb/c.test.ts\\n"; exit 0 ;;',
    'esac',
  ].join('\n'));
  writeFileSync(join(dir, 'bin', 'npm'), '#!/bin/bash\nprintf \'%s\\n\' "$@" > "$RUNNER_TEMP/npm-args"\necho "shard output"\nexit "$STUB_NPM_RC"\n');
  writeFileSync(join(dir, 'bin', 'tee'), '#!/bin/bash\n: > "$1"\nwhile IFS= read -r line; do printf \'%s\\n\' "$line"; printf \'%s\\n\' "$line" >> "$1"; done\nexit "$STUB_TEE_RC"\n');
  chmodSync(join(dir, 'bin', 'node'), 0o755);
  chmodSync(join(dir, 'bin', 'npm'), 0o755);
  chmodSync(join(dir, 'bin', 'tee'), 0o755);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function runStep(assign, { npm = 0, tee = 0, summary = 0, probePipefail = false } = {}) {
  const command = (probePipefail ? 'npm() { [[ -o pipefail ]] || return 41; command npm "$@"; }\n' : '') + script;
  const r = spawnSync('bash', ['-e', '-c', command], {
    cwd: dir,
    env: { PATH: `${join(dir, 'bin')}:/usr/bin:/bin`, HOME: dir, TMPDIR: dir, RUNNER_TEMP: dir,
      STUB_ASSIGN: assign, STUB_NPM_RC: String(npm), STUB_TEE_RC: String(tee), STUB_SUMMARY_RC: String(summary) },
    encoding: 'utf8',
    timeout: 5000,
    maxBuffer: 64 * 1024,
  });
  // A timeout, buffer overflow or signal leaves status=null; that must fail the test, never satisfy `.not.toBe(0)`.
  if (r.error || r.signal || typeof r.status !== 'number') throw new Error(`step subprocess did not exit normally: ${r.error?.message ?? r.signal ?? 'status=' + r.status}`);
  return { ...r, summaryCalled: existsSync(join(dir, 'summary-args')),
    summaryArgs: existsSync(join(dir, 'summary-args')) ? readFileSync(join(dir, 'summary-args'), 'utf8') : '',
    log: existsSync(join(dir, 'shard-1.log')) ? readFileSync(join(dir, 'shard-1.log'), 'utf8') : '',
    npmCalled: existsSync(join(dir, 'npm-args')), npmArgs: existsSync(join(dir, 'npm-args')) ? readFileSync(join(dir, 'npm-args'), 'utf8').split('\n').filter(Boolean) : [] };
}

expect(steps.length).toBe(2);
describe.each(steps)('ci.yml $name — assignment failure prevents vitest invocation', step => {
  beforeEach(() => { script = step.run.replaceAll('${{ matrix.shard }}', '1').replaceAll('${{ strategy.job-total }}', '10'); });
  it('fails the step and never launches vitest when shard-assign exits non-zero', () => {
    const r = runStep('fail');
    expect(r.status).not.toBe(0);
    expect(r.npmCalled).toBe(false);
  });

  it('fails the step even when shard-assign printed some files before exiting non-zero', () => {
    const r = runStep('fail-after-output');
    expect(r.status).not.toBe(0);
    expect(r.npmCalled).toBe(false);
  });

  it('fails the step and never launches vitest when the assignment is empty (no filters = whole suite)', () => {
    const r = runStep('empty');
    expect(r.status).not.toBe(0);
    expect(r.npmCalled).toBe(false);
  });

  it('passes each assigned file to vitest as its own filter on success', () => {
    const r = runStep('ok');
    expect(r.status).toBe(0);
    expect(r.npmArgs.slice(-2)).toEqual(['a.test.ts', 'b/c.test.ts']);
  });

  it('never feeds a test selection through process substitution (its exit status is dropped)', () => {
    expect(script).not.toMatch(/<\s*<\(/);
  });

  it.each([
    [7, 0, 0, 7], [7, 0, 23, 7], [0, 9, 0, 9], [7, 9, 23, 9], [0, 0, 0, 0],
  ])('preserves rightmost pipeline status: npm=%s tee=%s summary=%s -> %s', (npm, tee, summary, expected) => {
    const r = runStep('ok', { npm, tee, summary });
    expect(r.status, r.stderr).toBe(expected);
    expect(r.summaryCalled).toBe(expected !== 0);
    expect(r.log).toBe('shard output\n');
    if (expected !== 0) expect(r.summaryArgs).toBe(`scripts/ci/shard-failure-summary.mjs\n--shard=1\n${join(dir, 'shard-1.log')}\n`);
  });

  it('enables pipefail in the executing shard shell', () => {
    const r = runStep('ok', { probePipefail: true });
    expect(r.status, r.stderr).toBe(0);
    expect(r.npmCalled).toBe(true);
  });
});
