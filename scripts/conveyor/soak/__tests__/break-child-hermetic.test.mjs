// @vitest-environment node
// @repo-scanning-test scope=full
import { afterEach, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { LIVE_GITHUB_ENV_KEYS, fakeGhScript, parseViolationLog } from '../../../lib/hermetic-tests.mjs';

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const BREAK = 'red-team-skip-never-settles';
const JOB = ['scripts', 'operations', 'review-job.mjs'].join('/');
const GUARD = 'isUnderTest(env) || isUnderTest(process.env) ? () => false :';
const temporary = [];
afterEach(() => { for (const root of temporary.splice(0)) rmSync(root, { recursive: true, force: true }); });

function fixture() {
  const root = realpathSync(mkdtempSync(join(process.env.TMPDIR || tmpdir(), 'break-child-')));
  temporary.push(root);
  const sourceRoot = join(root, 'repo');
  mkdirSync(sourceRoot);
  const write = (path, source, mode) => {
    const target = join(sourceRoot, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, source, mode ? { mode } : undefined);
  };
  const paths = execFileSync('git', ['ls-files', '-z', '--', 'scripts', 'skills-src', 'schemas', 'src/_data', 'package.json', 'package-lock.json', '.gitignore', 'docs/agent/reviewer-expectations.md'], {
    cwd: ROOT, encoding: 'utf8', timeout: 10_000, maxBuffer: 8 * 1024 * 1024,
  }).split('\0').filter(Boolean);
  for (const path of paths) {
    if (/\.(?:test|spec)\.|\.(?:jsonl|png|jpg)$/.test(path)) continue;
    mkdirSync(dirname(join(sourceRoot, path)), { recursive: true });
    copyFileSync(join(ROOT, path), join(sourceRoot, path));
  }
  symlinkSync(join(ROOT, 'node_modules'), join(sourceRoot, 'node_modules'), 'dir');
  // Instrument the real scenario in the throwaway tree only. The reader remains the actual
  // production default; no injected reader or replacement can make the fixed proof pass.
  const scenarioPath = `scripts/conveyor/soak/breaks/${BREAK}.mjs`;
  const scenario = readFileSync(join(sourceRoot, scenarioPath), 'utf8');
  const needle = "const { createReviewJobIo, runReviewJob } = await load('scripts/operations/review-job.mjs');";
  expect(scenario).toContain(needle);
  write(scenarioPath, scenario.replace(needle, `${needle}
      process.stdout.write('CHILD_ENV ' + JSON.stringify({ hermetic: process.env.WE_TEST_HERMETIC, underTest: process.env.WE_UNDER_TEST }) + '\\n');
      createReviewJobIo({ root: sourceRoot, env: process.env, dir: sourceRoot }).redTeamResultVisible({ repo: 'fixture/repo', pr: 1, head: 'a'.repeat(40) });
  `));
  const sentinel = join(root, 'sentinel.jsonl'), hostile = join(root, 'hostile.jsonl');
  mkdirSync(join(root, 'bin'));
  writeFileSync(join(root, 'bin/gh'), `#!${process.execPath}
const fs = require('node:fs');
fs.appendFileSync(${JSON.stringify(sentinel)}, JSON.stringify({ args: process.argv.slice(2), credentials: ${JSON.stringify(LIVE_GITHUB_ENV_KEYS)}.filter(key => process.env[key]), home: process.env.HOME, config: process.env.GH_CONFIG_DIR, state: process.env.WE_GH_THROTTLE_LOCK_ROOT }) + '\\n');
process.stderr.write('controlled-gh-sentinel\\n'); process.exit(91);
`, { mode: 0o755 });
  writeFileSync(join(root, 'hostile-gh'), `#!${process.execPath}
require('node:fs').appendFileSync(${JSON.stringify(hostile)}, 'HOSTILE'); process.exit(92);
`, { mode: 0o755 });
  const env = {
    PATH: `${join(root, 'bin')}:${dirname(process.execPath)}:/usr/bin:/bin`,
    HOME: join(root, 'home'), XDG_CONFIG_HOME: join(root, 'config'), XDG_STATE_HOME: join(root, 'state'),
    TMPDIR: root, GH_CONFIG_DIR: join(root, 'gh-config'),
    WE_GH_THROTTLE_GH_BIN: join(root, 'hostile-gh'),
    WE_GH_AUTH_PERSONAL_FALLBACK: '1', WE_GITHUB_AUTH_PERSONAL_EXCEPTIONS: 'reads',
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.test',
    GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.test',
    GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
    NODE_OPTIONS: `--import=${join(root, 'clock.mjs')}`,
  };
  writeFileSync(join(root, 'clock.mjs'), `const NativeDate = Date;
globalThis.Date = class extends NativeDate {
  constructor(...args) { super(...(args.length ? args : ['2026-01-01T00:00:00Z'])); }
  static now() { return 1767225600000; }
};`);
  for (const dir of [env.HOME, env.XDG_CONFIG_HOME, env.XDG_STATE_HOME, env.GH_CONFIG_DIR]) mkdirSync(dir);
  const git = args => execFileSync('git', args, { cwd: sourceRoot, env, encoding: 'utf8', timeout: 10_000, maxBuffer: 8 * 1024 * 1024 }).trim();
  const guarded = readFileSync(join(sourceRoot, JOB), 'utf8');
  expect(guarded).toContain(GUARD);
  write(JOB, guarded.replace(GUARD, ''));
  git(['init', '-q']); git(['add', '-A']); git(['commit', '-qm', 'fixture baseline']);
  write(JOB, guarded);
  git(['add', '-A']); git(['commit', '-qm', 'fixture fix']);
  const revision = git(['rev-parse', 'HEAD']);
  const run = (args, extraEnv = {}) => spawnSync(process.execPath, args, {
    cwd: sourceRoot, env: { ...env, ...extraEnv }, encoding: 'utf8', timeout: 60_000, maxBuffer: 8 * 1024 * 1024,
  });
  return { root, sourceRoot, write, run, revision, sentinel, hostile };
}

it('caught forbidden child access retains the parent violation log and test attribution', () => {
  const f = fixture();
  const scenarioPath = `scripts/conveyor/soak/breaks/${BREAK}.mjs`;
  const scenario = readFileSync(join(f.sourceRoot, scenarioPath), 'utf8');
  const needle = "const { createReviewJobIo, runReviewJob } = await load('scripts/operations/review-job.mjs');";
  expect(scenario).toContain(needle);
  f.write(scenarioPath, scenario.replace(needle, `${needle}
      try { (await import('node:child_process')).execFileSync('gh', ['api', 'user'], { stdio: 'pipe' }); } catch {}
  `));
  writeFileSync(join(f.root, 'bin/gh'), fakeGhScript(), { mode: 0o755 });
  const violationsDir = join(f.root, 'parent-violations');
  mkdirSync(violationsDir);
  const result = f.run(['scripts/conveyor/soak/run.mjs', 'break', BREAK], {
    WE_HERMETIC_VIOLATIONS_DIR: violationsDir, WE_HERMETIC_TEST_ID: 'caught-child-access',
  });
  expect(result.error).toBeUndefined();
  expect(result.status, result.stdout + result.stderr).toBe(0);
  const log = join(violationsDir, 'violations.tsv');
  expect(existsSync(log), 'caught refusals must remain visible to parent afterEach enforcement').toBe(true);
  expect(parseViolationLog(readFileSync(log, 'utf8'))).toEqual([
    { testId: 'caught-child-access', kind: 'gh', target: 'gh api user' },
  ]);
}, 90_000);

it('break-child-no-live-gh-red-green: direct CLI sets both markers before the real scenario/default', () => {
  const f = fixture();
  const result = f.run(['scripts/conveyor/soak/run.mjs', 'break', BREAK]);
  expect(result.error).toBeUndefined();
  expect(result.status, result.stdout + result.stderr).toBe(0);
  expect(result.stdout).toContain('CHILD_ENV {"hermetic":"1","underTest":"1"}');
  expect(existsSync(f.sentinel)).toBe(false);
  expect(existsSync(f.hostile)).toBe(false);
  console.info(`direct child: exit=${result.status}; ${result.stdout.split('\n').find(line => line.startsWith('CHILD_ENV '))}; sentinel=[]`);
}, 90_000);

it('break-child-hostile-override-isolated: unguarded default reaches only sanitized PATH sentinel and fails', () => {
  const f = fixture();
  const source = readFileSync(join(f.sourceRoot, JOB), 'utf8');
  // Remove only the default's test predicate, preserving its comment-backed implementation.
  expect(source).toContain(GUARD);
  f.write(JOB, source.replace(GUARD, ''));
  const result = f.run(['scripts/conveyor/soak/run.mjs', 'break', BREAK]);
  expect(result.error).toBeUndefined();
  expect(result.status, result.stdout + result.stderr).not.toBe(0);
  expect(existsSync(f.hostile)).toBe(false);
  expect(existsSync(f.sentinel), result.stdout + result.stderr).toBe(true);
  const calls = readFileSync(f.sentinel, 'utf8').trim().split('\n').map(JSON.parse);
  expect(calls.length).toBeGreaterThan(0);
  expect(calls.every(call => call.credentials.length === 0 && call.home.startsWith(f.root)
    && call.config.startsWith(f.root) && call.state.startsWith(f.root))).toBe(true);
  console.info(`unguarded child: exit=${result.status}; sentinel=${JSON.stringify(calls)}; hostile=[]`);
}, 90_000);

it('real red-green launcher gives both break children hermetic defaults from a marker-free hostile parent', () => {
  const f = fixture();
  const result = f.run(['scripts/conveyor/soak/red-green.mjs', `--break=${BREAK}`, `--revert=${f.revision}`]);
  expect(result.error).toBeUndefined();
  expect(result.status, result.stdout + result.stderr).toBe(0);
  expect(result.stdout.match(/CHILD_ENV \{"hermetic":"1","underTest":"1"\}/g)).toHaveLength(2);
  expect(result.stdout).toContain('GREEN side exit 0');
  expect(result.stdout).toContain('RED side exit 1');
  expect(existsSync(f.sentinel)).toBe(true);
  const calls = readFileSync(f.sentinel, 'utf8').trim().split('\n').map(JSON.parse);
  expect(calls).toHaveLength(1);
  expect(calls[0].credentials).toEqual([]);
  expect(calls[0].home.startsWith(f.root) && calls[0].config.startsWith(f.root) && calls[0].state.startsWith(f.root)).toBe(true);
  expect(existsSync(f.hostile)).toBe(false);
  console.info(`red-green launcher: exit=${result.status}; ${result.stdout.split('\n').filter(line => line.startsWith('CHILD_ENV ') || line.includes('PROVEN:')).join('; ')}; sentinel=${JSON.stringify(calls)}; hostile=[]`);
}, 90_000);
