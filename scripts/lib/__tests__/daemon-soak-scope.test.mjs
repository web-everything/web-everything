// @vitest-environment node
/**
 * @file daemon-soak-scope.test.mjs — proves `daemon-soak-scope.mjs`'s exported pattern (a) behaves the way
 * `.github/workflows/ci.yml`'s "Does this PR touch daemon code?" grep step intends, and (b) is byte-identical
 * to that step's own embedded pattern, so any future hand-edit to either copy without the other reddens here
 * immediately rather than silently drifting (see that module's header comment for why the two can't literally
 * share one string: ci.yml's step runs as plain bash before `npm ci`, so it cannot `import` this file).
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { fixture, raw, write, isolatedEnv, selectorSource } from '../../conveyor/soak/__tests__/scope-fixtures.mjs';
import { describe, it, expect } from 'vitest';
import yaml from 'js-yaml';
import { DAEMON_SOAK_SCOPE_SOURCE, DAEMON_SOAK_SCOPE_PATTERN, isDaemonSoakScopePath, touchesDaemonSoakScope } from '../daemon-soak-scope.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CI_YML = join(HERE, '..', '..', '..', '.github', 'workflows', 'ci.yml');

describe('daemon-soak-scope', () => {
  it('review-job-pattern-red-green: includes the IO factory, with an anchored suffix', () => {
    expect(isDaemonSoakScopePath('scripts/operations/review-job.mjs')).toBe(true);
    expect(isDaemonSoakScopePath('scripts/operations/review-job.mjs.backup')).toBe(false);
  });
  it('matches paths the daemon-soak job is meant to catch', () => {
    expect(isDaemonSoakScopePath('scripts/conveyor/soak/breaks/index.mjs')).toBe(true);
    expect(isDaemonSoakScopePath('skills-src/conveyor/SKILL.md')).toBe(true);
    expect(isDaemonSoakScopePath('scripts/lib/daemon-rebuild.mjs')).toBe(true);
    expect(isDaemonSoakScopePath('scripts/lib/gh-app-shim.mjs')).toBe(true);
    expect(isDaemonSoakScopePath('scripts/lib/main-staleness.mjs')).toBe(true);
    expect(isDaemonSoakScopePath('scripts/lane-pool.mjs')).toBe(true);
    expect(isDaemonSoakScopePath('scripts/lane-pool-anything.mjs')).toBe(true);
    expect(isDaemonSoakScopePath('scripts/review-set-label.mjs')).toBe(true);
    expect(isDaemonSoakScopePath('scripts/operations/dispatch-lane.mjs')).toBe(true);
    expect(isDaemonSoakScopePath('scripts/operations/reconcile-dispatch.mjs')).toBe(true);
    expect(isDaemonSoakScopePath('scripts/operations/fix-dispatch-cli.mjs')).toBe(true);
    expect(isDaemonSoakScopePath('vitest.soak.config.ts')).toBe(true);
  });

  it('does not match unrelated paths', () => {
    expect(isDaemonSoakScopePath('src/_data/blocks.json')).toBe(false);
    expect(isDaemonSoakScopePath('docs/agent/backlog-workflow.md')).toBe(false);
    expect(isDaemonSoakScopePath('scripts/backlog.mjs')).toBe(false);
    // scripts/review-set-label.mjs is anchored with a trailing $ — a same-prefix sibling must not match.
    expect(isDaemonSoakScopePath('scripts/review-set-label-extra.mjs')).toBe(false);
    // scripts/operations/*dispatch*$ requires the dispatch token AND no further path segment.
    expect(isDaemonSoakScopePath('scripts/operations/dispatch/nested.mjs')).toBe(false);
  });

  it('touchesDaemonSoakScope is true if ANY path in the list matches', () => {
    expect(touchesDaemonSoakScope(['README.md', 'scripts/lib/daemon-rebuild.mjs'])).toBe(true);
    expect(touchesDaemonSoakScope(['README.md', 'package.json'])).toBe(false);
    expect(touchesDaemonSoakScope([])).toBe(false);
    expect(touchesDaemonSoakScope(undefined)).toBe(false);
  });

  it('is byte-identical to the pattern embedded in ci.yml\'s "Does this PR touch daemon code?" step', () => {
    const ciYml = readFileSync(CI_YML, 'utf8');
    const m = /grep -E '(\^\(skills-src\/conveyor.*?\))'/.exec(ciYml);
    expect(m, 'expected to find the daemon-soak scope grep -E pattern in ci.yml — has that step moved or been reworded?').toBeTruthy();
    expect(m[1]).toBe(DAEMON_SOAK_SCOPE_SOURCE);
  });

  it('DAEMON_SOAK_SCOPE_PATTERN is constructed from DAEMON_SOAK_SCOPE_SOURCE', () => {
    // `.source` escapes `/` to `\/` (the spec's EscapeRegExpPattern, so the source could round-trip inside a
    // `/…/` literal) — compare against a freshly-built RegExp's `.source`, not the raw string, to avoid a false
    // mismatch on that escaping alone.
    expect(DAEMON_SOAK_SCOPE_PATTERN.source).toBe(new RegExp(DAEMON_SOAK_SCOPE_SOURCE).source);
  });
});

// Execute the real workflow shell; all command output, config and checkout state are fixtures.
const scopeJob = yaml.load(readFileSync(CI_YML, 'utf8')).jobs['daemon-soak-scope'];
const scopeStep = scopeJob.steps.find(step => step.id === 'scope');
const base = 'a'.repeat(40), head = 'b'.repeat(40), mb = 'c'.repeat(40);
const ALL = 'run=true\nshards=[1,2,3,4,5,6,7,8,9,10,11,12]';
const ONE = 'run=false\nshards=[1]';
const legacyPaths = ['skills-src/conveyor/SKILL.md', 'scripts/conveyor/drain.mjs', 'scripts/lib/daemon-rebuild.mjs',
  'scripts/lib/gh-app-shim.mjs', 'scripts/lib/main-staleness.mjs', 'scripts/lane-pool.mjs',
  'scripts/review-set-label.mjs', 'scripts/operations/dispatch-lane.mjs', 'scripts/operations/reconcile-dispatch.mjs',
  'scripts/operations/review-job.mjs', 'vitest.soak.config.ts'];
function runScope({ event = 'merge_group', input = raw('docs/a.md'), activeBase = base, activeHead = head,
  mergeBase = mb + '\n', fail = '', selector = 'real', prefixes = ['docs/'], stepText = scopeStep.run,
  hostileSelector = false, grepTarget = 'policy' } = {}) {
  const root = fixture(); write(root, 'docs/a.md');
  write(root, 'scripts/conveyor/soak/soak-scope.mjs', selectorSource);
  write(root, 'scripts/conveyor/soak/inert-docs.json', JSON.stringify({ prefixes }));
  if (hostileSelector) write(root, 'scripts/conveyor/soak/soak-scope.mjs', `
import fs from 'node:fs';
fs.appendFileSync('selector-calls', JSON.stringify(process.argv.slice(2)) + '\\n');
if (process.argv[2] === '--self-test') console.log('soak-scope safeguards passed');
else if (process.argv[2] !== '--paths') console.log('run=false');
`);
  write(root, 'diff-input', input); write(root, 'mb-input', mergeBase);
  const executable = (name, source) => writeFileSync(join(root, 'bin', name), `#!${process.execPath}\n${source}`, { mode: 0o755 });
  mkdirSync(join(root, 'bin'));
  executable('git', `const fs = require('node:fs'); const args = process.argv.slice(2);
fs.appendFileSync('git-calls', JSON.stringify(args) + '\\n');
if (args[0] === 'merge-base') { if (process.env.FAIL === 'merge-base') process.exit(1); process.stdout.write(fs.readFileSync('mb-input')); }
else if (args.includes('diff')) { if (process.env.FAIL === 'diff') process.exit(1); process.stdout.write(fs.readFileSync('diff-input')); }
else process.exit(92);`);
  executable('timeout', `const fs = require('node:fs'); const cp = require('node:child_process'); const args = process.argv.slice(2);
fs.appendFileSync('timeout-calls', JSON.stringify(args) + '\\n');
if (process.env.FAIL === 'timeout') process.exit(124);
const result = cp.spawnSync(args[1], args.slice(2), { stdio: 'inherit', timeout: 2000 });
if (result.error || result.signal) process.exit(93); process.exit(result.status);`);
  const substitutions = [];
  if (fail === 'grep') substitutions.push(`grep() {
    case "$2" in
      '^(scripts/conveyor/soak/'*) kind=policy ;;
      '^(skills-src/conveyor/'*) kind=legacy ;;
      *) return 94 ;;
    esac
    printf '"%s"\\n' "$kind" >> grep-calls
    if [ "$kind" = "$GREP_TARGET" ]; then return 2; fi
    command grep "$@"
  }`);
  if (fail === 'extract') substitutions.push('node() { return 1; }');
  if (selector !== 'real') substitutions.push(`node() {
    if [ "\u0024{2:-}" = '--self-test' ]; then
      printf '%s\\n' '["--self-test"]' >> node-stub-calls
    else
      printf '%s\\n' '[]' >> node-stub-calls
    fi
    if [ "\u0024{2:-}" = '--paths' ] || [ "\u0024{2:-}" = '--self-test' ]; then command node "\u0024@"; return; fi
    ${selector === 'crash' ? 'return 1' : `printf '%s\\n' '${selector}'`}
  }`);
  const shell = substitutions.join('\n') + '\n' + stepText.replace(/\$\{\{\s*github.event_name\s*\}\}/g, event);
  const result = spawnSync('/bin/bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', shell], {
    cwd: root, encoding: 'utf8', timeout: 15000, maxBuffer: 1024 * 1024,
    env: { ...isolatedEnv(root), PATH: `${join(root, 'bin')}:${isolatedEnv(root).PATH}`, FAIL: fail, GREP_TARGET: grepTarget,
      BASE_SHA: event === 'pull_request' ? activeBase : '', HEAD_SHA: event === 'pull_request' ? activeHead : '',
      MQ_BASE_SHA: event === 'merge_group' ? activeBase : '', MQ_HEAD_SHA: event === 'merge_group' ? activeHead : '',
      GITHUB_OUTPUT: join(root, 'output') },
  });
  expect(result.error).toBeUndefined(); expect(result.status, result.stderr).toBe(0);
  const log = file => { try { return readFileSync(join(root, file), 'utf8').trim().split('\n').map(JSON.parse); }
    catch (error) { if (error.code === 'ENOENT') return []; throw error; } };
  return { ...result, output: readFileSync(join(root, 'output'), 'utf8').trim(), git: log('git-calls'),
    timeout: log('timeout-calls'), selectorCalls: log('selector-calls'), nodeCalls: log('node-stub-calls'),
    grepCalls: log('grep-calls') };
}
function assertLegacyShellPath(path, stepText = scopeStep.run) {
  const result = runScope({ input: raw(path), hostileSelector: true, stepText });
  expect(result.output).toBe(ALL);
  expect(result.stdout).toContain(path);
  expect(result.selectorCalls).not.toContainEqual(['--paths']);
}
function assertGrepFailure(grepTarget, stepText = scopeStep.run) {
  const result = runScope({ fail: 'grep', grepTarget, hostileSelector: true, stepText });
  expect(result.output).toBe(ALL);
  expect(result.stderr).toContain(`soak-scope: ${grepTarget}-grep-failed; selecting all shards`);
  expect(result.grepCalls).toEqual(grepTarget === 'policy' ? ['policy'] : ['policy', 'legacy']);
  expect(result.selectorCalls).toEqual([]);
}
function assertSelfTestWiring(scopeJob, source = selectorSource) {
  const scopeStep = scopeJob.steps.find(step => step.id === 'scope');
  const index = scopeJob.steps.findIndex(step => step.run === 'node scripts/conveyor/soak/soak-scope.mjs --self-test');
  expect(index).toBeGreaterThan(scopeJob.steps.indexOf(scopeStep));
  const inlineSelfTest = scopeStep.run.indexOf('node scripts/conveyor/soak/soak-scope.mjs --self-test');
  expect(inlineSelfTest).toBeGreaterThan(scopeStep.run.indexOf('policy-changed; selecting all shards'));
  expect(inlineSelfTest).toBeLessThan(scopeStep.run.indexOf('node scripts/conveyor/soak/soak-scope.mjs <'));
  const step = scopeJob.steps[index];
  expect(step).not.toHaveProperty('if');
  expect(step).not.toHaveProperty('continue-on-error');
  const root = fixture();
  write(root, 'scripts/conveyor/soak/soak-scope.mjs', source);
  const result = spawnSync('/bin/bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', step.run], {
    cwd: root, env: isolatedEnv(root), encoding: 'utf8', timeout: 10000, maxBuffer: 1024 * 1024,
  });
  expect(result.error).toBeUndefined(); expect(result.signal).toBeNull();
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toBe('soak-scope safeguards passed\n');
}
function assertCheckoutOnlyBeforeScope(job) {
  const index = job.steps.findIndex(step => step.id === 'scope');
  expect(index, 'scope must immediately follow the sole checkout').toBe(1);
  for (const step of job.steps.slice(0, index)) {
    expect(step.uses, 'only actions/checkout may precede the scope guard').toMatch(/^actions\/checkout@/);
    expect(step, 'checkout code must not run before the scope guard').not.toHaveProperty('run');
  }
}

describe('bounded contribution workflow', () => {
  it('only actions/checkout precedes scope, which decides scope before running checkout code', () => {
    assertCheckoutOnlyBeforeScope(scopeJob);
    expect(scopeStep.shell).toBe('bash');
    expect(scopeStep).not.toHaveProperty('if');
    expect(scopeStep).not.toHaveProperty('continue-on-error');
    const forced = scopeStep.run.indexOf('policy-changed; selecting all shards');
    const selfTest = scopeStep.run.indexOf('node scripts/conveyor/soak/soak-scope.mjs --self-test');
    const selector = scopeStep.run.indexOf('node scripts/conveyor/soak/soak-scope.mjs <');
    expect(forced).toBeGreaterThan(-1); expect(selfTest).toBeGreaterThan(forced);
    expect(selector).toBeGreaterThan(selfTest);
  });
  it('mutation control: a pre-scope sh scripts step fails the checkout-only assertion', () => {
    const job = structuredClone(scopeJob);
    // A head-controlled fetch script can persist BASH_ENV for the scope shell.
    job.steps.splice(job.steps.findIndex(step => step.id === 'scope'), 0,
      { name: 'Poison the scope environment', run: 'sh scripts/ci/fetch-main-history.sh' });
    expect(() => assertCheckoutOnlyBeforeScope(job)).toThrow(/scope must immediately follow/);
  });
  it.each(['scripts/conveyor/soak/soak-scope.mjs', 'scripts/conveyor/soak/inert-docs.json',
    'scripts/conveyor/soak/new-helper.mjs', 'scripts/lib/daemon-soak-scope.mjs', '.github/workflows/ci.yml', '.github/new-config'])(
    'workflow forces all for modified policy %s before running a lying head selector', path => {
      const result = runScope({ input: raw(path), hostileSelector: true });
      expect(result.output).toBe(ALL);
      expect(result.selectorCalls).toEqual([]);
      expect(result.stdout + result.stderr).toMatch(/policy.*all shards/);
    });
  it.each(legacyPaths)(
    'legacy shell independently forces all for %s even when the selector hides every path', path => {
      assertLegacyShellPath(path);
    });
  it('mutation control: requiring a prefix before dispatch makes a legacy shell assertion red', () => {
    const weakened = scopeStep.run.replace('[^/]*dispatch', '[^/]+dispatch');
    expect(weakened).not.toBe(scopeStep.run);
    expect(() => legacyPaths.forEach(path => assertLegacyShellPath(path, weakened))).toThrow(/expected/);
  });
  it.each(['', raw('docs/a.md').slice(0, -1), raw('docs/a.md') + '\0',
    raw('docs/a.md') + ':partial', raw('docs/a.md', { status: 'R100' }),
    raw('docs/a.md', { oldsha: 'z'.repeat(40) }), raw('docs/a.md', { status: 'A', oldsha: 'a'.repeat(40) }),
    raw('docs/a\n.md'), raw('docs/a.md').repeat(1001)])(
    'workflow shell rejects malformed raw evidence %# without trusting a lying selector', input => {
      const result = runScope({ input, hostileSelector: true });
      expect(result.output).toBe(ALL); expect(result.selectorCalls).toEqual([]);
      expect(result.stderr).toMatch(/soak-scope:.*all shards/);
    });
  it('hostile-selector negative control retains shard 1 for a valid inert-only diff', () => {
    const result = runScope({ hostileSelector: true });
    expect(result.output).toBe(ONE); expect(result.selectorCalls).toEqual([['--self-test'], []]);
  });
  it.each(['merge_group', 'pull_request'])('%s validates only the active SHA pair and uses the exact raw diff argv', event => {
    const result = runScope({ event });
    expect(result.output).toBe(ONE);
    expect(result.git).toEqual([['merge-base', '--all', base, head],
      ['-c', 'core.quotePath=false', 'diff', '--raw', '-z', '--no-renames', '--no-abbrev', mb, head, '--']]);
    expect(result.timeout[0]).toEqual(['10', 'git', 'merge-base', '--all', base, head]);
  });
  it.each(['', 'x'.repeat(40), 'a'.repeat(39), 'A'.repeat(40), base + '\n'])('invalid active SHA %j refuses before git with the inactive pair empty', sha => {
    for (const event of ['merge_group', 'pull_request']) {
      for (const pair of [{ activeBase: sha }, { activeHead: sha }]) {
        const result = runScope({ event, ...pair }); expect(result.output).toBe(ALL); expect(result.git).toEqual([]);
      }
    }
  });
  it.each(['', mb + '\n' + head + '\n', 'invalid\n', 'a'.repeat(1025), mb, mb + '\n\n'])('zero/multiple/malformed/overflow merge-base refuses: %#', mergeBase => {
    const result = runScope({ mergeBase }); expect(result.output).toBe(ALL); expect(result.git).toHaveLength(1);
  });
  it.each(['merge-base', 'timeout', 'diff', 'grep', 'extract'])('%s failure selects all shards', fail => {
    const result = runScope({ fail }); expect(result.output).toBe(ALL); expect(result.stderr).toMatch(/soak-scope:/);
  });
  it.each(['policy', 'legacy'])('%s grep error reaches its own fail-closed branch before the selector', grepTarget => {
    assertGrepFailure(grepTarget);
  });
  it('mutation control: swallowing a legacy grep error makes its all-shards assertion red', () => {
    const legacyLine = scopeStep.run.split('\n').find(line => line.startsWith('hits="$(grep -E '));
    expect(legacyLine).toBeTruthy();
    const weakened = scopeStep.run.replace(legacyLine, legacyLine.replace(' || {', ' || true || {'));
    expect(weakened).not.toBe(scopeStep.run);
    expect(() => assertGrepFailure('legacy', weakened)).toThrow(/expected/);
    expect(runScope({ fail: 'grep', grepTarget: 'legacy', stepText: weakened }).output).toBe(ONE);
  });
  it('diff overflow refuses before either selector invocation', () => {
    const result = runScope({ input: Buffer.alloc(262145, 120), selector: 'run=false' });
    expect(result.output).toBe(ALL); expect(result.stderr).toMatch(/diff-size/);
  });
  it.each(['crash', '', 'run=maybe', 'run=false\nrun=false', 'run=false\n', 'run=true\n'])('selector failure or ambiguous output %j selects all shards', selector => {
    expect(runScope({ selector }).output).toBe(ALL);
  });
  it('a crashing selector is invoked after its successful self-test', () => {
    const result = runScope({ selector: 'crash' });
    expect(result.output).toBe(ALL);
    expect(result.nodeCalls).toEqual([['--self-test'], []]);
  });
  it('mutation control: a false fallback after a selector crash makes its all-shards assertion red', () => {
    const selectorLine = 'node scripts/conveyor/soak/soak-scope.mjs < "$scope_tmp/diff" > "$scope_tmp/selector"';
    const weakened = scopeStep.run.replace(selectorLine, `${selectorLine} || printf 'run=false\\n' > "$scope_tmp/selector"`);
    expect(weakened).not.toBe(scopeStep.run);
    const result = runScope({ selector: 'crash', stepText: weakened });
    expect(() => expect(result.output).toBe(ALL)).toThrow(/expected/);
    expect(result.output).toBe(ONE);
    expect(result.nodeCalls).toEqual([['--self-test'], []]);
  });
  it('review-job-pattern-red-green: legacy OR overrides an explicitly false selector', () => {
    const result = runScope({ input: raw('scripts/operations/review-job.mjs'), selector: 'run=false' });
    expect(result.output).toBe(ALL); expect(result.stdout).toContain('scripts/operations/review-job.mjs');
    expect(runScope({ input: raw('scripts/operations/review-job.mjs.backup'), selector: 'run=false' }).output).toBe(ONE);
  });
  it('mutation control: removing the legacy OR makes its all-shards assertion red', () => {
    const weakened = scopeStep.run.replace('[ -n "$hits" ] || ', '');
    expect(weakened).not.toBe(scopeStep.run);
    const result = runScope({ input: raw('scripts/operations/review-job.mjs'), selector: 'run=false', stepText: weakened });
    expect(() => expect(result.output).toBe(ALL)).toThrow(/expected/);
    expect(result.output).toBe(ONE);
    console.info('mutation legacy OR: all-shards assertion FAILS as required');
  });
  it('selector false with no legacy hit runs shard 1', () => { expect(runScope({ selector: 'run=false' }).output).toBe(ONE); });
  it('empty shipped set and unrelated source both select all', () => {
    expect(runScope({ prefixes: [] }).output).toBe(ALL);
    expect(runScope({ input: raw('scripts/codemap.mjs') }).output).toBe(ALL);
  });
  it.each(['push', 'workflow_dispatch'])('%s selects all without git', event => {
    const result = runScope({ event, fail: 'diff' }); expect(result.output).toBe(ALL); expect(result.git).toEqual([]);
  });
  it('requires dependency-free self-tests after the shell guard and before narrowing', () => {
    assertSelfTestWiring(scopeJob);
  });
  it.each([['if', false], ['continue-on-error', true]])('mutation control: self-test step with %s makes wiring assertion red', (key, value) => {
    const job = structuredClone(scopeJob);
    job.steps.find(step => step.run === 'node scripts/conveyor/soak/soak-scope.mjs --self-test')[key] = value;
    expect(() => assertSelfTestWiring(job)).toThrow(key);
  });
  it('mutation control: non-zero self-test exit makes wiring assertion red', () => {
    expect(() => assertSelfTestWiring(scopeJob, 'process.exit(23);\n')).toThrow(/expected.*23.*0/);
  });
});
