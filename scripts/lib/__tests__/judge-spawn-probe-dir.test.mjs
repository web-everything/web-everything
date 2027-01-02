/** @repo-scanning-test scope=files — the dependency pin reads an injected temporary source tree. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter, once } from 'node:events';
import { execFile, execFileSync, spawn, spawnSync } from 'node:child_process';
import fs, { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import * as url from 'node:url';
import { runInNewContext } from 'node:vm';
import { transformSync } from 'esbuild';
import { markWorkerEnv } from '../../operations/session-role.mjs';
import workerSource from '../../operations/session-role.mjs?raw';
import accountSource from '../claude-account.mjs?raw';
import { sanitizeSpawnEnv } from '../gh-app-shim.mjs';
import { LANE_GIT_CONFIG_PINS, laneGitHardeningEnv, scrubInheritedGitEnv } from '../lane-git-hardening.mjs';
import gitHardeningSource from '../lane-git-hardening.mjs?raw';
import source from '../judge-spawn.mjs?raw';
import * as boundedChild from '../bounded-child.mjs';
import { scanScope } from '../repo-scan-tests.mjs';
import { CONSTELLATION_REPOS, PENDING_REPOS } from '../constellation-repos.mjs';
import { keepAliveScript } from '../test-keepalive.mjs';
import { deriveVerdict, scopeFindingsToCitedFiles } from '../jury-core.mjs';
import { roundBudgetDecision } from '../review-loop-policy.mjs';

// Keep command output scoped before the cleanup can turn listed paths into filesystem reads.
const ownReviewListing = (bin, table, pids) => bin === 'lsof'
  ? table.split(/(?<=\n)(?=p\d+\n)/).filter((part) => pids.has(Number(part.match(/^p(\d+)\n/)?.[1]))).join('')
  : `${table.split('\n').filter((line) => pids.has(Number(line.trim().split(/\s+/)[0]))).join('\n')}\n`;

// Whole-host listings exercise process visibility, but only fixture paths need real inode/device checks.
const reviewFsPort = (roots, stat = fs.promises.stat) => ({ promises: { ...fs.promises, stat: async (at) => {
  if (!roots.some((root) => at === root || at.startsWith(root + path.sep))) {
    throw Object.assign(new Error('outside the review fixture'), { code: 'ENOENT' });
  }
  return stat(at);
} } });

it('review listing ports exclude unrelated processes and their open paths', () => {
  const pids = new Set([123, 456]);
  expect(ownReviewListing('ps', ' 123 1 1 S start\n 999 1 1 S start\n 456 1 1 S start\n', pids))
    .toBe(' 123 1 1 S start\n 456 1 1 S start\n');
  expect(ownReviewListing('lsof', 'p123\nfcwd\nn/fixture\np999\nfcwd\nn/unrelated-lane\nf7\nn/unrelated-operations\np456\nf8\nn/fixture/open\n', pids))
    .toBe('p123\nfcwd\nn/fixture\np456\nf8\nn/fixture/open\n');
});

it('whole-host review stats never read outside the fixture roots', async () => {
  const stat = vi.fn(async () => ({ ino: 1, dev: 2 }));
  const port = reviewFsPort(['/fixture', '/canonical/fixture'], stat);
  for (const at of ['/fixture', '/fixture/tree/file', '/canonical/fixture/tree2']) {
    await expect(port.promises.stat(at)).resolves.toEqual({ ino: 1, dev: 2 });
  }
  for (const at of ['/', '/fixture-other/file', '/unrelated-lane/file', '/unrelated-operations/file']) {
    await expect(port.promises.stat(at)).rejects.toMatchObject({ code: 'ENOENT' });
  }
  expect(stat.mock.calls.map(([at]) => at)).toEqual(['/fixture', '/fixture/tree/file', '/canonical/fixture/tree2']);
});

// Import actual module text in a fixture tree. Its dependency ports cannot consult host settings,
// resolve a real CLI, or read a real checkout; only the injected lane and probe root exist here.
function sourceFixture(root, moduleSource, { failAttribution = false } = {}) {
  const lib = join(root, 'lib'); mkdirSync(lib); mkdirSync(join(root, 'operations'));
  writeFileSync(join(lib, 'judge-spawn.mjs'), moduleSource.replace("from 'node:fs'", "from './fixture-fs.mjs'"));
  writeFileSync(join(lib, 'fixture-fs.mjs'), `export * from 'node:fs'; import { writeFileSync as write } from 'node:fs';
    export const existsSync = () => false;
    export function writeFileSync(...args) {
      if (${failAttribution} && String(args[0]).endsWith('/.we-probe.json')) throw Object.assign(new Error('fixture attribution denied'), { code: 'EACCES' });
      return write(...args);
    }`);
  writeFileSync(join(lib, 'claude-helper-route.mjs'), "export const CLAUDE_HELPER_MODEL_DEFAULT = 'haiku'; export const resolveClaudeHelperRoute = () => ({ model: 'haiku' });");
  // Actual worker/account code reads only this fixture's account map.
  writeFileSync(join(root, 'operations/session-role.mjs'), workerSource);
  writeFileSync(join(lib, 'claude-account.mjs'), accountSource);
  mkdirSync(join(root, 'settings'));
  writeFileSync(join(root, 'settings/claude-accounts.json'), JSON.stringify({
    accounts: { fixture: { configDir: '/unused' } }, daemons: {}, enforce: true, '*': 'refuse',
  }));
  writeFileSync(join(lib, 'gh-app-shim.mjs'), `export const sanitizeSpawnEnv = ${sanitizeSpawnEnv.toString()};`);
  writeFileSync(join(lib, 'lane-git-hardening.mjs'), gitHardeningSource);
  writeFileSync(join(lib, 'provider-quota-hold.mjs'), 'export const quotaHoldRow = () => null;');
  writeFileSync(join(lib, 'bounded-child.mjs'), 'export const killProcessTree = () => []; export const listMarkedPids = () => [];');
  writeFileSync(join(lib, 'constellation-repos.mjs'), `export const CONSTELLATION_REPOS = ${JSON.stringify(CONSTELLATION_REPOS)};
    export const PENDING_REPOS = ${JSON.stringify(PENDING_REPOS)};`);
  return join(lib, 'judge-spawn.mjs');
}

// Compile the actual module, then inject every dependency and process/clock port. No test-only
// branch or IO bypass is added to production, and no generated module needs Vite's temp-path resolver.
const compiled = transformSync(source, { format: 'cjs', platform: 'node', logLevel: 'silent' }).code;
function loadJudge({ root, driver, processPort, failAttribution = false, compiledSource = compiled, hardening = laneGitHardeningEnv, fsPort = {}, ports = {} }) {
  const modules = {
    'node:fs': { ...fs, existsSync: () => false, writeFileSync: (...args) => {
      if (failAttribution && String(args[0]).endsWith('/.we-probe.json')) {
        throw Object.assign(new Error('fixture attribution denied'), { code: 'EACCES' });
      }
      return writeFileSync(...args);
    }, ...fsPort },
    'node:child_process': { spawn: () => { throw new Error('fixture requires spawnFn'); }, ...ports.childProcess },
    'node:path': path, 'node:url': url, 'node:crypto': crypto,
    './claude-helper-route.mjs': { CLAUDE_HELPER_MODEL_DEFAULT: 'haiku', resolveClaudeHelperRoute: () => ({ model: 'haiku' }) },
    '../operations/session-role.mjs': { markWorkerEnv: env => markWorkerEnv(env, {
      map: { accounts: { fixture: { configDir: join(root, 'unused') } }, daemons: {}, enforce: true, '*': 'refuse' },
    }) },
    './gh-app-shim.mjs': { sanitizeSpawnEnv },
    './lane-git-hardening.mjs': { laneGitHardeningEnv: hardening, scrubInheritedGitEnv },
    './provider-quota-hold.mjs': { quotaHoldRow: () => null },
    './bounded-child.mjs': ports.boundedChild ?? {}, // used when a juror with a real pid is stopped, and at a clean-up
    './constellation-repos.mjs': { CONSTELLATION_REPOS, PENDING_REPOS },
  };
  Object.assign(processPort, { cwd: () => driver, execPath: join(root, 'fake-node'), env: {}, stderr: { write() {} } }, ports.process);
  const module = { exports: {} };
  runInNewContext(compiledSource, { module, exports: module.exports, require: specifier => {
    if (!Object.hasOwn(modules, specifier)) throw new Error(`unprovided fixture dependency: ${specifier}`);
    return modules[specifier];
  }, process: processPort, Date, Math, setTimeout, clearTimeout, Buffer });
  return module.exports;
}

const SID = 'aaaaaaaa-bbbb-8ccc-9ddd-eeeeeeeeeeee';
const NOW = '2026-12-01T20:00:00.000Z';
const pushGuardPath = path.resolve('scripts/guard-git-push.mjs');
const SHAPE = { type: 'object', properties: { verdict: { type: 'string' } }, required: ['verdict'] };
const OK = JSON.stringify({ is_error: false, stop_reason: 'tool_use', session_id: SID,
  structured_output: { verdict: 'accept' }, total_cost_usd: 0.02, duration_ms: 1, num_turns: 1, usage: {} });

// Expected agent pins: every shared protection except the one that disables the repository's guards.
const reviewerConfigPins = LANE_GIT_CONFIG_PINS.filter(([name]) => name !== 'core.hooksPath');
function reviewerProtections(env = {}) {
  const out = laneGitHardeningEnv(env);
  for (const name of Object.keys(out)) if (/^GIT_CONFIG_(COUNT|KEY_\d+|VALUE_\d+)$/.test(name)) delete out[name];
  return { ...out, GIT_CONFIG_COUNT: String(reviewerConfigPins.length),
    ...Object.fromEntries(reviewerConfigPins.flatMap(([key, value], i) => [[`GIT_CONFIG_KEY_${i}`, key], [`GIT_CONFIG_VALUE_${i}`, value]])) };
}

function fakeSpawn(outcomes = ['ok']) {
  const calls = [];
  const spawnFn = vi.fn((cli, argv, opts) => {
    const outcome = outcomes[Math.min(calls.length, outcomes.length - 1)];
    calls.push({ cli, argv, opts });
    if (outcome === 'throw') throw new Error('fixture spawn throw');
    const child = new EventEmitter();
    child.stdout = new EventEmitter(); child.stderr = new EventEmitter();
    child.stdin = { on() {}, end() {} };
    child.kill = vi.fn(() => { queueMicrotask(() => child.emit('close', null, 'SIGKILL')); return true; });
    queueMicrotask(() => {
      if (outcome === 'error') child.emit('error', new Error('fixture child error'));
      else if (outcome !== 'timeout') {
        if (outcome === 'ok') child.stdout.emit('data', OK);
        child.emit('close', outcome === 'ok' ? 0 : 7);
      }
    });
    return child;
  });
  return { calls, spawnFn };
}

describe('PR-bound juror probe directories', () => {
  let root, probeRoot, cwd, request, log, fake, judge, driver, processPort;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'judge-probe-test-'));
    probeRoot = join(root, 'probes'); mkdirSync(probeRoot);
    cwd = join(root, '.lanes', 'fixture', 'lane-7'); mkdirSync(cwd, { recursive: true });
    driver = join(root, 'driver'); mkdirSync(driver);
    vi.spyOn(process, 'cwd').mockReturnValue(driver);
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(NOW));
    processPort = new EventEmitter(); judge = loadJudge({ root, driver, processPort });
    log = vi.fn(); fake = fakeSpawn();
    request = { mandate: 'Review carefully.', input: 'fixture diff', shape: SHAPE, model: 'haiku',
      effort: 'low', budget: 0.25, sessionId: SID, runId: 'fixture-run', lens: 'correctness',
      allowedTools: ['Bash'], probeRepo: CONSTELLATION_REPOS.we.slug, probePr: 7702,
      probeRoot, cwd, cli: join(root, 'fake-cli'), env: {
        A: '1', TMPDIR: join(root, 'caller'), TMP: join(root, 'old-tmp'), TEMP: join(root, 'old-temp'),
      },
      retries: 0, timeoutMs: 1000, log, spawnFn: fake.spawnFn };
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); rmSync(root, { recursive: true, force: true }); });
  const prompt = (call) => call.argv[call.argv.indexOf('--append-system-prompt') + 1];
  const dirs = (root) => readdirSync(join(root, 'probes'));
  function unchanged(call, req, reason) {
    const { GH_TOKEN, GITHUB_TOKEN, ...env } = req.env;
    expect(call.opts.env).toEqual({ ...env, WE_CONVEYOR_WORKER: '1' });
    expect(prompt(call)).toBe(req.mandate);
    expect(dirs(root)).toEqual([]);
    expect(log.mock.calls).toEqual([[`judge-spawn: probe-dir none (${reason})`]]);
  }

  it('an eligible juror spawns with TMPDIR, TMP and TEMP set to <root>/rev<PR>.XXXXXX', async () => {
    await judge.judgeSpawn(request);
    const dir = fake.calls[0].opts.env.TMPDIR;
    expect(dir).toMatch(new RegExp(`^${probeRoot}/rev7702\\.[A-Za-z0-9]{6}$`));
    expect(statSync(dir).isDirectory()).toBe(true);
    expect(fake.calls[0].opts.env).toEqual({ ...reviewerProtections({ A: '1' }), TMPDIR: dir, TMP: dir, TEMP: dir, WE_CONVEYOR_WORKER: '1' });
    expect(JSON.parse(readFileSync(join(dir, '.we-probe.json'), 'utf8'))).toEqual({
      runId: 'fixture-run', lens: 'correctness', pr: 7702, repo: CONSTELLATION_REPOS.we.slug, sessionId: SID, createdAt: NOW,
    });
    expect(log.mock.calls).toEqual([[`judge-spawn: probe-dir ${basename(dir)} created`]]);
  });
  it('PR 99 and 1000000 get no redirect; 100 and 999999 do', async () => {
    for (const probePr of [99, 1000000, 100, 999999]) {
      const run = fakeSpawn(); log.mockClear();
      const req = { ...request, probePr, spawnFn: run.spawnFn };
      await judge.judgeSpawn(req);
      if ([99, 1000000].includes(probePr)) unchanged(run.calls[0], req, 'pr-out-of-range');
      else { expect(basename(run.calls[0].opts.env.TMPDIR)).toMatch(new RegExp(`^rev${probePr}\\.`)); }
    }
  });
  it('PR 0, negative, non-integer and string get no redirect', async () => {
    for (const probePr of [0, -1, 100.5, NaN, Infinity, '7702', '07702', null]) {
      const run = fakeSpawn(); log.mockClear(); const req = { ...request, probePr, spawnFn: run.spawnFn };
      await judge.judgeSpawn(req); unchanged(run.calls[0], req, 'pr-out-of-range');
    }
  });
  it('a foreign repo gets no redirect, even when its PR number matches a closed web-everything PR', async () => {
    for (const probeRepo of ['foreign/repo', 'Web-Everything/web-everything', '', null]) {
      const run = fakeSpawn(); log.mockClear(); const req = { ...request, probeRepo, spawnFn: run.spawnFn };
      await judge.judgeSpawn(req); unchanged(run.calls[0], req, 'not-we-repo');
    }
  });
  const others = [CONSTELLATION_REPOS['plateau-app'].slug, CONSTELLATION_REPOS.frontierui.slug, PENDING_REPOS.longshore.slug];
  it.each(others)('a juror of %s gets its own folder and the copied-tree rule', async (probeRepo) => {
    await judge.judgeSpawn({ ...request, probeRepo });
    const dir = fake.calls[0].opts.env.TMPDIR;
    expect(basename(dir)).toMatch(/^rev7702\./);
    expect(fake.calls[0].opts.env).toEqual({ ...reviewerProtections({ A: '1' }), TMPDIR: dir, TMP: dir, TEMP: dir, WE_CONVEYOR_WORKER: '1' });
    expect(JSON.parse(readFileSync(join(dir, '.we-probe.json'), 'utf8')).repo).toBe(probeRepo);
    expect(prompt(fake.calls[0])).toBe(request.mandate + '\n\n' + judge.PROBE_COPIED_DIR_RULE);
  });
  it('the copied-tree rule keeps the folder sentence and leaves the git-clone recipe out', () => {
    const [folder] = judge.PROBE_DIR_RULE.split('\n\n');
    expect(judge.PROBE_COPIED_DIR_RULE.startsWith(`${folder}\n\nONE TREE FOR PLANTED ERRORS.`)).toBe(true);
    expect(judge.PROBE_COPIED_DIR_RULE).toContain('cp -c -R . "$TMPDIR/tree.part" && mv "$TMPDIR/tree.part" "$TMPDIR/tree"');
    for (const text of ['passed without it', 'build again after the return', 'do not use the tree']) expect(judge.PROBE_COPIED_DIR_RULE).toContain(text);
    for (const text of ['git clone', 'review-copy', 'probe.sh', 'rm -']) expect(judge.PROBE_COPIED_DIR_RULE).not.toContain(text);
  });
  it('the copied-tree folder rule is pinned, byte for byte', () => {
    expect(crypto.createHash('sha256').update(judge.PROBE_COPIED_DIR_RULE).digest('hex')).toBe('1c20878456d645c25af0a703fe1a04a133b3a1ae0958d731d8f971fa1ad63d28');
  });
  it.each([CONSTELLATION_REPOS.we.slug, ...others])('scratch-tree reviewer %s clears inherited Git repository overrides', async (probeRepo) => {
    const overrides = {
      GIT_DIR: join(cwd, '.git'), GIT_WORK_TREE: cwd, GIT_COMMON_DIR: join(cwd, '.git'),
      GIT_INDEX_FILE: join(cwd, '.git', 'index'), GIT_OBJECT_DIRECTORY: join(cwd, '.git', 'objects'),
      GIT_ALTERNATE_OBJECT_DIRECTORIES: join(cwd, '.git', 'objects'),
      GIT_SHALLOW_FILE: join(cwd, '.git', 'shallow'), GIT_GRAFT_FILE: join(cwd, '.git', 'info', 'grafts'),
      GIT_CONFIG: join(cwd, '.git', 'config'), GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'core.worktree', GIT_CONFIG_VALUE_0: cwd,
      GIT_CONFIG_PARAMETERS: "'core.worktree=original-lane'",
      GIT_IMPLICIT_WORK_TREE: '0', GIT_PREFIX: 'original/subdir/', GIT_INTERNAL_SUPER_PREFIX: 'original/',
      GIT_CONFIG_GLOBAL: join(cwd, 'global-config'), GIT_CONFIG_SYSTEM: join(cwd, 'system-config'),
      GIT_CONFIG_KEY_99: 'core.worktree', GIT_CONFIG_VALUE_99: cwd,
      GIT_NAMESPACE: 'original', GIT_CEILING_DIRECTORIES: cwd, GIT_DISCOVERY_ACROSS_FILESYSTEM: '1',
      GIT_QUARANTINE_PATH: join(cwd, 'objects'), GIT_REF_PARANOIA: '0', GIT_REFERENCE_BACKEND: 'files',
      GIT_REPLACE_REF_BASE: 'refs/original/', GIT_ATTR_SOURCE: 'original',
    };
    const env = Object.freeze({ ...request.env, ...overrides, GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1',
      GIT_ALLOW_PROTOCOL: 'file' });
    const run = fakeSpawn(['bad', 'ok']);
    await judge.judgeSpawn({ ...request, probeRepo, env, spawnFn: run.spawnFn, retries: 1 });
    expect(run.calls).toHaveLength(2);
    for (const call of run.calls) {
      const childEnv = call.opts.env;
      // What was inherited is gone; the only Git entries left under those names are the lane protections.
      const pins = reviewerProtections({});
      expect(Object.fromEntries(Object.entries(childEnv).filter(([key, value]) => key in overrides && value !== pins[key]))).toEqual({});
      expect(childEnv).toMatchObject({ ...pins, GIT_TERMINAL_PROMPT: '0' });
      expect(childEnv).toMatchObject({ A: '1', GIT_CONFIG_NOSYSTEM: '1',
        GIT_ALLOW_PROTOCOL: 'file' });
      expect(prompt(call)).toContain('ONE TREE FOR PLANTED ERRORS.');
    }
    expect(env).toMatchObject(overrides);
  });
  it.each(['unrelated repository', 'allocation failure', 'no shell'])('a reviewer without a scratch-tree rule keeps its Git environment: %s', async (reason) => {
    const env = { ...request.env, GIT_DIR: join(cwd, '.git'), GIT_WORK_TREE: cwd };
    const overrides = reason === 'unrelated repository' ? { probeRepo: 'foreign/repo' }
      : reason === 'allocation failure' ? { probeRoot: join(root, 'missing') } : { allowedTools: ['Read'] };
    await judge.judgeSpawn({ ...request, ...overrides, env });
    expect(fake.calls[0].opts.env).toMatchObject(env);
    expect(prompt(fake.calls[0])).toBe(request.mandate);
  });
  it.each([
    ['one tree', 'ONE TREE FOR PLANTED ERRORS.'],
    ['one tree for every run', 'use it for every test run of this review'],
    ['an unfinished copy', 'If tree.part or tree.lock is left over, or a line prints TREE REFUSED, stop and report it; leave the folder for cleanup. Plant no errors then: finish the review by reading, and say so in your summary.'],
    ['no copy per error', 'Do not make a copy for each planted error'],
    ['no copies side by side', 'do not make more copies to run tests side by side'],
    ['no clone or fetch', 'do not clone or fetch'],
    ['the full head commit', 'with the full head commit'],
    ['install nothing', 'install nothing'],
    ['what status already lists', 'were already in the checkout and are not part of the PR'],
    ['the neighbour links are real checkouts', 'lead to the real checkouts of other repositories'],
    ['nothing changed through the links', 'never change anything through them'],
    ['a run without an error first', 'Before the first error, run the tests you will use once without one.'],
    ['what counts as caught', 'a test that failed with it and passed without it'],
    ['one error at a time', 'Plant one error at a time'],
    ['tracked files only', 'files that git tracks; add no new files'],
    ['the return command after each error', 'After each error, also the last, run the second line again (it is the only way back)'],
    ['go on only when clean', 'go on only if it lists nothing that it did not list at the start'],
    ['delete nothing else', 'Delete nothing else.'],
    ['stop when the tree cannot be put back', 'If the tree cannot be put back, plant no more errors.'],
    ['build again', 'build again after the return: git neither lists nor restores build output'],
    ['a failed copy', 'If cp fails, or the checkout after it, do not use the tree, and say so in your summary.'],
    ['built packages', 'if the exports of a package that they use point to build output (dist), build it in the tree before the first run, after each planted error and after each return'],
    ['a package that cannot be built', 'count that error as left out, never as missed'],
    ['no error through a link', 'never plant an error through a link: it would change the real file'],
    ['the closing line', '"Planted errors: <n> run, <n> left out, one tree"'],
    ['the closing line after a stop', '"Planted errors: <n> run, <n> left out, stopped because <reason>"'],
  ])('the copied-tree rule says: %s', (_name, text) => {
    expect(judge.PROBE_COPIED_TREE_RULE.replace(/\s+/g, ' ')).toContain(text);
  });
  // The commands are taken out of the rule and run as a reviewer would run them, in a made-up repository with a
  // workspace package and two neighbours, all inside this test's own folder.
  describe('the printed commands of the copied-tree rule', () => {
    let checkout, temp, head, env, make, settle, link, run, back, fallback;
    const sh = (command, at = checkout, more = {}) => spawnSync('bash', ['-c', command], { cwd: at, env: { ...env, ...more }, encoding: 'utf8' });
    const must = (command, at) => {
      const result = sh(command, at);
      expect(result.status, `${command}\n${result.stderr}`).toBe(0);
      return result.stdout.trim();
    };
    const tree = (...parts) => join(temp, 'tree', ...parts);
    const plant = () => writeFileSync(tree('packages', 'tool', 'index.mjs'), "export const word = 'planted';\n");
    // Everything under a folder, .git included: file bytes and link targets.
    const snapshot = (dir) => readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).flatMap((entry) => {
      const at = join(dir, entry.name);
      if (entry.isSymbolicLink()) return [[at, `link ${fs.readlinkSync(at)}`]];
      return entry.isDirectory() ? snapshot(at) : [[at, readFileSync(at, 'latin1')]];
    });
    const prepare = () => { must(make); must(settle); must(link); };

    beforeEach(() => {
      const base = fs.realpathSync(root);
      checkout = join(base, 'pool', 'app'); temp = join(base, 'scratch');
      mkdirSync(join(checkout, 'packages', 'tool'), { recursive: true }); mkdirSync(join(checkout, 'node_modules', '@made'), { recursive: true });
      mkdirSync(temp); mkdirSync(join(base, 'home'));
      for (const name of ['frontierui', 'webeverything']) {
        mkdirSync(join(base, 'real', name), { recursive: true });
        writeFileSync(join(base, 'real', name, 'name.txt'), name);
        fs.symlinkSync(join(base, 'real', name), join(base, 'pool', name));
      }
      writeFileSync(join(checkout, '.gitignore'), 'node_modules\n');
      writeFileSync(join(checkout, 'app.mjs'), "import { word } from '@made/tool';\nconsole.log(word);\n");
      writeFileSync(join(checkout, 'packages', 'tool', 'package.json'), JSON.stringify({ name: '@made/tool', type: 'module', exports: './index.mjs' }));
      writeFileSync(join(checkout, 'packages', 'tool', 'index.mjs'), "export const word = 'good';\n");
      fs.symlinkSync('../../packages/tool', join(checkout, 'node_modules', '@made', 'tool'));
      // The lines run as a reviewer runs them: with the lane protections set.
      env = reviewerProtections({ ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))),
        HOME: join(base, 'home'), TMPDIR: temp, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' });
      must('git init --quiet && git add -A && git -c user.name=t -c user.email=t@example.invalid commit --quiet -m one');
      head = must('git rev-parse HEAD');
      const commands = [...judge.PROBE_COPIED_TREE_RULE.matchAll(/`([^`]+)`/g)].map((match) => match[1].replaceAll('<head commit>', head));
      [make, settle, link, run] = commands;
      back = settle; // the rule says: to return, run the second line again
      // The other recipe's one forced checkout outside its script.
      fallback = /`(if [^`]+|git -C "\$TMPDIR\/tree" checkout[^`]+)`/.exec(judge.PROBE_ONE_TREE_RULE)[1].replaceAll('<head commit>', head);
      // `cp -c` (share the file data) exists only on macOS; elsewhere the same line runs with a plain copy.
      expect(make).toContain('cp -c -R ');
      if (process.platform !== 'darwin') make = make.replace('cp -c -R ', 'cp -R ');
      // Only the test runner is stood in for: what stands before it in the rule's command stays.
      expect(run).toContain('npx vitest run <test file>');
      run = run.replace('npx vitest run <test file>', `'${process.execPath}' app.mjs`);
    });

    it('a package import reads the copy, with a planted error in it', () => {
      prepare();
      expect(must(run)).toBe('good');
      plant();
      expect(must(run)).toBe('planted');
    });
    it('the original checkout stays unchanged: HEAD, index and files', () => {
      const before = snapshot(checkout);
      prepare(); plant(); must(run); must(back); prepare();
      expect(snapshot(checkout)).toEqual(before);
    });
    it('the return command clears the planted error', () => {
      prepare(); plant();
      expect(must(back)).toBe('');
      expect(must(run)).toBe('good');
    });
    it('the printed lines run no hook of the scratch tree; a git call of your own still does', () => {
      prepare();
      const marker = (name) => join(temp, `${name}-ran`);
      const names = ['post-checkout', 'post-index-change'];
      mkdirSync(tree('.githooks'));
      for (const name of names) writeFileSync(tree('.githooks', name), `#!/bin/sh\ntouch '${marker(name)}'\n`, { mode: 0o755 });
      must('git -C "$TMPDIR/tree" config core.hooksPath .githooks');
      // A new file time makes the next refresh write the index.
      let time = 1_000_000;
      const stale = () => { time += 1000; fs.utimesSync(tree('app.mjs'), time, time); };
      for (const line of [back, fallback]) {
        stale(); must(line);
        expect(names.filter((name) => fs.existsSync(marker(name)))).toEqual([]);
      }
      stale(); must('git -C "$TMPDIR/tree" status --porcelain');
      expect(fs.existsSync(marker('post-index-change'))).toBe(true);
      must(`git -C "$TMPDIR/tree" checkout --quiet --detach '${head}'`);
      expect(fs.existsSync(marker('post-checkout'))).toBe(true);
    });
    it('a failed Git metadata link scan refuses the checkout', () => {
      prepare();
      const result = sh(`find() { return 1; }; ${back}`);
      expect(result.status).not.toBe(0);
      expect(result.stdout).toContain('TREE REFUSED');
    });
    it('the link to each neighbour points to the right folder, also when the lines run twice', () => {
      prepare(); prepare();
      for (const name of ['frontierui', 'webeverything']) {
        const real = join(fs.realpathSync(root), 'real', name);
        expect(fs.readlinkSync(join(temp, name))).toBe(real);
        expect(readFileSync(tree('..', name, 'name.txt'), 'utf8')).toBe(name);
        expect(readdirSync(real)).toEqual(['name.txt']);
      }
      expect(fs.existsSync(tree('app'))).toBe(false);
    });
    it('an interrupted copy cannot be promoted by a later successful copy attempt', () => {
      const before = snapshot(checkout);
      // Model cp reporting failure after leaving files behind, without relying on file permissions.
      expect(sh(`cp() { command cp "$@" && return 1; }; ${make}`).status).not.toBe(0);
      expect(fs.existsSync(join(temp, 'tree.part', 'app.mjs'))).toBe(true);
      expect(fs.existsSync(tree())).toBe(false);
      expect(fs.existsSync(join(temp, 'tree.lock'))).toBe(false);
      expect(sh(make).status).not.toBe(0);
      expect(sh(settle).status).not.toBe(0);
      expect(fs.existsSync(tree())).toBe(false);
      expect(snapshot(checkout)).toEqual(before);
    });
    it('a second start while a copy runs stops without copying', () => {
      const said = join(temp, 'second');
      const first = sh(`cp() { bash -c "$SECOND" > '${said}' 2>&1; echo "exit $?" >> '${said}'; command cp "$@"; }; ${make}`, checkout, { SECOND: make });
      expect(first.status, first.stderr).toBe(0);
      expect(readFileSync(said, 'utf8')).toBe('STOPPED: tree.lock is there, a copy is running or was cut off\nexit 1\n');
      expect(readdirSync(temp).sort()).toEqual(['second', 'tree']);
      expect(fs.existsSync(tree('tree.part'))).toBe(false);
    });
    it('a left-over lock stops with a plain line, without waiting', () => {
      mkdirSync(join(temp, 'tree.lock'));
      const result = sh(make);
      expect(result.status).not.toBe(0);
      expect(result.stdout).toContain('STOPPED: tree.lock is there');
      expect(readdirSync(temp)).toEqual(['tree.lock']);
    });
    it('a scratch folder that cannot take the lock says so, not that a copy is running', () => {
      const result = sh(make, checkout, { TMPDIR: join(temp, 'missing') });
      expect(result.status).not.toBe(0);
      expect(result.stdout).toBe('STOPPED: tree.lock could not be made in the scratch folder\n');
    });
    it('nothing the hardening sets takes effect in a test started by the printed line', () => {
      prepare();
      writeFileSync(tree('app.mjs'), 'console.log(JSON.stringify(Object.keys(process.env)));\n');
      const seen = JSON.parse(must(run));
      expect(Object.keys(laneGitHardeningEnv({})).filter((name) => seen.includes(name) && !/^GIT_CONFIG_(KEY|VALUE)_\d+$/.test(name))).toEqual([]);
      expect(env.GIT_CONFIG_COUNT).toBeDefined();
    });
    // A made-up git guard: it switches off the repository's file monitor before asking for the status.
    const guard = (guarded) => `import { execFileSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
const git = (...args) => execFileSync('git', args, { cwd: 'guarded', stdio: 'pipe' });
execFileSync('git', ['init', '--quiet', 'guarded']);
git('config', 'core.fsmonitor', 'touch ran;');
git(${guarded ? "'-c', 'core.fsmonitor=false', " : ''}'status');
const ran = existsSync('guarded/ran'); rmSync('guarded', { recursive: true, force: true });
if (ran) { console.log('GUARD TEST FAILED'); process.exit(1); }
`;
    it('a planted error in a git guard is caught through the printed line, and would pass without it', () => {
      prepare();
      writeFileSync(tree('app.mjs'), guard(true));
      expect(sh(run).status).toBe(0);
      writeFileSync(tree('app.mjs'), guard(false));
      expect(sh(run).stdout).toContain('GUARD TEST FAILED');
      expect(sh(`cd "$TMPDIR/tree" && '${process.execPath}' app.mjs`).status).toBe(0); // the protections hide it
    });
    it('git diff, log and show work in the tree', () => {
      prepare(); plant();
      expect(must('git -C "$TMPDIR/tree" diff --stat')).toContain('packages/tool/index.mjs');
      expect(must('git -C "$TMPDIR/tree" log -1 --format=%s')).toBe('one');
      expect(must('git -C "$TMPDIR/tree" show --stat --format= HEAD')).toContain('app.mjs');
    });
    // Another checkout with unsaved work, and every way the tree of an earlier attempt can lead to it.
    describe.each([
      ['tree is a link to it', (other) => fs.symlinkSync(other, tree())],
      ['tree/.git is a link to its .git', (other) => { mkdirSync(tree()); fs.symlinkSync(join(other, '.git'), tree('.git')); }],
      ['tree/.git is a file that names it', (other) => { mkdirSync(tree()); writeFileSync(tree('.git'), `gitdir: ${join(other, '.git')}\n`); }],
      ['tree/.git/index is a link to its index', (other) => { must('cp -R . "$TMPDIR/tree"'); fs.rmSync(tree('.git', 'index')); fs.symlinkSync(join(other, '.git', 'index'), tree('.git', 'index')); }],
      ['tree/.git/logs is a link to its logs', (other) => { must('cp -R . "$TMPDIR/tree"'); fs.rmSync(tree('.git', 'logs'), { recursive: true }); fs.symlinkSync(join(other, '.git', 'logs'), tree('.git', 'logs')); }],
      ['tree/.git/extra is a dangling link', () => { must('cp -R . "$TMPDIR/tree"'); fs.symlinkSync(join(temp, 'missing'), tree('.git', 'extra')); }],
      ['tree/.git/.hidden is a link', (other) => { must('cp -R . "$TMPDIR/tree"'); fs.symlinkSync(join(other, '.git', 'logs'), tree('.git', '.hidden')); }],
      ['core.worktree of the tree names it', (other) => { must('cp -R . "$TMPDIR/tree"'); must(`git -C "$TMPDIR/tree" config core.worktree '${other}'`); }],
    ])('when %s', (_name, redirect) => {
      let other, before;
      beforeEach(() => {
        other = join(fs.realpathSync(root), 'other');
        must(`cp -R . '${other}'`);
        writeFileSync(join(other, 'app.mjs'), 'unsaved work'); writeFileSync(join(other, 'notes.txt'), 'untracked');
        before = snapshot(other);
      });
      const refused = (command) => {
        const result = sh(command);
        expect(result.status, result.stdout + result.stderr).not.toBe(0);
        expect(result.stdout).toContain('TREE REFUSED');
        expect(snapshot(other)).toEqual(before);
      };
      it('the first setup refuses and leaves it byte for byte', () => {
        redirect(other); sh(make); refused(settle);
      });
      it('the return after a good setup refuses and leaves it byte for byte', () => {
        prepare(); fs.renameSync(tree(), join(temp, 'earlier'));
        redirect(other); refused(back);
      });
      it('the other recipe\'s fallback checkout refuses and leaves it byte for byte', () => {
        redirect(other); refused(fallback);
      });
    });
    it('the other recipe\'s fallback checkout still works in a tree of its own', () => {
      must('git clone --quiet --shared --no-checkout . "$TMPDIR/tree"');
      must(fallback);
      expect(readFileSync(tree('app.mjs'), 'utf8')).toContain('@made/tool');
    });
    it.each(['directory', 'file', 'dangling link'])('a pre-existing staging %s refuses copying', (kind) => {
      const part = join(temp, 'tree.part');
      if (kind === 'directory') mkdirSync(part);
      else if (kind === 'file') writeFileSync(part, 'unfinished');
      else fs.symlinkSync(join(temp, 'missing'), part);
      expect(sh(make).status).not.toBe(0);
      expect(fs.existsSync(tree())).toBe(false);
      expect(fs.lstatSync(part)).toBeDefined();
    });
    // Root reads every file, so no copy can be made to fail that way.
    it.skipIf(process.getuid?.() === 0)('a failed copy is not used: the line fails and the rule says so', () => {
      writeFileSync(join(checkout, 'node_modules', 'locked'), 'x', { mode: 0 });
      for (let run = 0; run < 2; run += 1) { // a second try must not take the half-made copy for a finished one
        expect(sh(make).status).not.toBe(0);
        expect(sh(settle).status).not.toBe(0);
        expect(fs.existsSync(tree())).toBe(false);
      }
      fs.chmodSync(join(checkout, 'node_modules', 'locked'), 0o600);
      expect(judge.PROBE_COPIED_TREE_RULE).toContain('If cp fails, or the checkout after it, do not use the tree');
    });
    it.each([
      ['core.worktree is set', () => must('git config core.worktree "$PWD"')],
      ['.git is a link', () => must('mv .git ../store && ln -s ../store .git')],
    ])('no copy comes about, and the checkout stays as it is, when %s', (_name, change) => {
      change(); writeFileSync(join(checkout, 'app.mjs'), 'unsaved work');
      const before = snapshot(checkout);
      expect(sh(make).status).not.toBe(0);
      expect(sh(settle).status).not.toBe(0); expect(sh(back).status).not.toBe(0);
      expect(fs.existsSync(tree())).toBe(false);
      expect(snapshot(checkout)).toEqual(before);
    });
    it('started in a linked worktree, no copy comes about', () => {
      const worktree = join(fs.realpathSync(root), 'pool', 'linked');
      must(`git worktree add --quiet --detach '${worktree}'`);
      expect(sh(make, worktree).status).not.toBe(0);
      expect(fs.existsSync(tree())).toBe(false);
    });
  });
  it('the web-everything rule is unchanged, byte for byte', async () => {
    await judge.judgeSpawn(request);
    expect(prompt(fake.calls[0])).toBe(request.mandate + '\n\n' + judge.PROBE_DIR_RULE);
    expect(judge.PROBE_DIR_RULE).toBe("Make every throwaway copy, clone or probe file under $TMPDIR, the scratch directory for this PR's review. Do not create other directories under /tmp or /private/tmp.\n\n" + judge.PROBE_ONE_TREE_RULE);
    expect(crypto.createHash('sha256').update(judge.PROBE_DIR_RULE).digest('hex')).toBe('20bde2d45464b1af8285f8b67b102dec4fc7000f6ddb21d287102798e19605d1');
  });
  it('another repository whose folder cannot be made runs as without one, with the reason logged', async () => {
    const probeRepo = CONSTELLATION_REPOS['plateau-app'].slug;
    await judge.judgeSpawn({ ...request, probeRepo, probeRoot: join(root, 'missing') });
    expect(fake.calls[0].opts.env).toEqual({ ...request.env, WE_CONVEYOR_WORKER: '1' });
    expect(prompt(fake.calls[0])).toBe(request.mandate); expect(dirs(root)).toEqual([]);
    expect(log.mock.calls).toEqual([['judge-spawn: probe-dir unavailable (ENOENT)']]);
  });
  it('a tool-free juror, or one without probePr or probeRepo, gets no redirect', async () => {
    for (const [overrides, reason] of [[{ allowedTools: null }, 'tool-free'], [{ allowedTools: ['Read'] }, 'tool-free'],
      [{ probePr: undefined }, 'pr-out-of-range'], [{ probeRepo: undefined }, 'not-we-repo'],
      [{ allowedTools: null, probeRepo: null, probePr: 0 }, 'tool-free'], [{ probeRepo: null, probePr: 0 }, 'not-we-repo']]) {
      const run = fakeSpawn(); log.mockClear(); const req = { ...request, ...overrides, spawnFn: run.spawnFn };
      await judge.judgeSpawn(req); unchanged(run.calls[0], req, reason);
    }
  });
  it('mkdtemp failure keeps the existing env and mandate and logs unavailable', async () => {
    await judge.judgeSpawn({ ...request, probeRoot: join(root, 'missing') });
    expect(fake.calls[0].opts.env).toEqual({ ...request.env, WE_CONVEYOR_WORKER: '1' });
    expect(prompt(fake.calls[0])).toBe(request.mandate); expect(dirs(root)).toEqual([]);
    expect(log.mock.calls).toEqual([['judge-spawn: probe-dir unavailable (ENOENT)']]);
  });
  it('eligible request without runId or lens retains all six attribution fields', async () => {
    await judge.judgeSpawn({ ...request, runId: undefined, lens: undefined });
    expect(JSON.parse(readFileSync(join(fake.calls[0].opts.env.TMPDIR, '.we-probe.json'), 'utf8'))).toEqual({
      runId: null, lens: null, pr: 7702, repo: CONSTELLATION_REPOS.we.slug, sessionId: SID, createdAt: NOW,
    });
  });
  it('an account-mapping refusal after allocation keeps the dir, logs created, and rejects with the existing could-not-start error', async () => {
    await expect(judge.judgeSpawn({ ...request, env: { XPC_SERVICE_NAME: 'com.we.fixture-unmapped' } }))
      .rejects.toThrow(/judge-spawn: could not start .*claude-account: launchd job .* refused/);
    expect(fake.spawnFn).not.toHaveBeenCalled(); expect(dirs(root)).toHaveLength(1);
    expect(log.mock.calls).toEqual([[`judge-spawn: probe-dir ${dirs(root)[0]} created`]]);
  });
  it('attribution write failure keeps the dir, applies env and rule, logs attribution unwritten with run, lens and session', async () => {
    const failureJudge = loadJudge({ root, driver, processPort, failAttribution: true });
    await failureJudge.judgeSpawn(request);
    const dir = fake.calls[0].opts.env.TMPDIR;
    expect(statSync(dir).isDirectory()).toBe(true); expect(readdirSync(dir)).toEqual([]);
    expect(fake.calls[0].opts.env.TMP).toBe(dir); expect(fake.calls[0].opts.env.TEMP).toBe(dir);
    expect(prompt(fake.calls[0])).toBe(request.mandate + '\n\n' + judge.PROBE_DIR_RULE);
    expect(log.mock.calls).toEqual([[`judge-spawn: probe-dir ${basename(dir)} created; attribution unwritten (EACCES) run=fixture-run lens=correctness session=${SID}`]]);
  });
  it('the dir survives success, retries exhausted, timeout, spawn throw and child error, with the original outcome intact', async () => {
    for (const [outcome, error] of [['ok', null], ['empty', /did not emit parseable JSON/], ['timeout', /exceeded 5ms/],
      ['throw', /could not start .*fixture spawn throw/], ['error', /failed to run: fixture child error/]]) {
      const run = fakeSpawn([outcome]);
      const promise = judge.judgeSpawn({ ...request, timeoutMs: 5, spawnFn: run.spawnFn });
      if (error) await expect(promise).rejects.toThrow(error); else expect((await promise).value).toEqual({ verdict: 'accept' });
      expect(statSync(run.calls[0].opts.env.TMPDIR).isDirectory()).toBe(true);
      const entries = dirs(root); expect(entries.length).toBeGreaterThan(0);
      expect(entries.every(name => statSync(join(probeRoot, name, '.we-probe.json')).isFile())).toBe(true);
    }
    expect(dirs(root)).toHaveLength(5);
  });
  describe('workers appearing between cleanup snapshots', () => {
    const old = 'Mon Jan  1 00:00:00 2001';
    const recent = 'Tue Dec  1 20:00:00 2026';
    const uid = process.getuid();
    it.each([
      ['a worker first observed after lsof keeps both copies', {}, true],
      ['a new worker running as another user keeps both copies', { euid: uid + 1 }, true],
      ['a new worker with an unreadable start time keeps both copies', { euid: uid + 1, start: 'unknown' }, true],
      ['a reused pid missing from lsof keeps both copies', { before: true }, true],
      ['a reused pid with the old working folder in lsof keeps both copies', { before: true, cwd: true }, true],
      ['a new zombie does not hold the copies', { stat: 'Z' }, false],
      ['a new process belonging to another user does not hold the copies', { euid: uid + 1, ruid: uid + 1 }, false],
      ['an old terminal login first seen after lsof does not hold the copies', { euid: uid + 1, start: old }, false],
      ['a worker first seen in lsof with a readable working folder does not hold the copies', { cwd: true }, false],
      ['the completed process-listing child does not hold the copies', { collectorOnly: true }, false],
    ])('%s', async (_name, variant, retain) => {
      const self = `1 ${uid} ${uid} S ${old}\n`;
      const worker = `2 ${variant.euid ?? uid} ${variant.ruid ?? uid} ${variant.stat ?? 'S'} ${variant.start ?? recent}\n`;
      const calls = [];
      let snapshots = 0;
      const marked = vi.fn(() => []);
      const using = loadJudge({ root, driver, processPort: new EventEmitter(), ports: {
        process: { pid: 1, getuid: () => uid, platform: 'darwin' },
        boundedChild: { listMarkedPids: marked },
        childProcess: { execFile: (bin, _args, _options, done) => {
          const command = basename(bin);
          calls.push(command);
          const listingPid = 10 + snapshots;
          const stdout = command === 'ps'
            ? self + (++snapshots === 1 ? (variant.before ? `2 ${uid} ${uid} S ${old}\n` : '') : variant.collectorOnly ? '' : worker)
              + `${listingPid} ${uid} ${uid} S ${recent}\n`
            : `p1\nfcwd\nn${root}\n${variant.cwd ? `p2\nfcwd\nn${root}\n` : ''}`;
          done(null, stdout, '');
          return { pid: listingPid };
        } },
      } });
      let dir;
      const spawnFn = (...args) => {
        dir = args[2].env.TMPDIR;
        mkdirSync(join(dir, 'tree')); mkdirSync(join(dir, 'tree2'));
        return fake.spawnFn(...args);
      };
      const result = await using.judgeSpawn({ ...request, spawnFn });
      expect(result.value).toEqual({ verdict: 'accept' });
      expect(calls).toEqual(['ps', 'lsof', 'ps']);
      expect(readdirSync(dir).sort()).toEqual(retain ? ['.we-probe.json', 'tree', 'tree2'] : ['.we-probe.json']);
      const cleanup = log.mock.calls.flat().filter((line) => line.includes('keeps its copies'));
      expect(cleanup).toEqual(retain ? [expect.stringMatching(/1 process\(es\) cannot be read$/)] : []);
      expect(marked).toHaveBeenCalledTimes(retain ? 0 : 1);
    });
  });
  // The real `ps` and `lsof` list this host; the folders, the reviewer and what it leaves running are made up here.
  const LSOF = process.platform === 'darwin' ? '/usr/sbin/lsof' : 'lsof';
  const hasLsof = !spawnSync(LSOF, ['-v']).error;
  describe.skipIf(!hasLsof)('a review that has ended removes its copies', { timeout: 60_000 }, () => {
    const ALIKE = 'FVZFBes7sSfwGzLD7iivN', EMPTY = 'twenty-one-letters-xy';
    const KEPT = ['.we-probe.json', ALIKE, 'own', 'probe.log', 'repro', EMPTY].sort();
    const ALL = [...KEPT, 'tree', 'tree2'].sort();
    const mac = process.platform === 'darwin';
    let outside, workers, uid, tamper, real, port;

    // The process table is cut to this test and what it started: which other processes a host has, and whether they
    // can be read, is not this test's to say (a Linux host reached over SSH always has some that cannot). The open
    // files are cut to those same pids before tampering; `lsof` and `ps` themselves are the real ones.
    const ours = (bin, table) => {
      const pids = new Set([process.pid, ...workers.map((child) => child.pid)]);
      return ownReviewListing(bin, table, pids);
    };
    // The real commands, with a chance to change what they say.
    const childProcess = {
      execFileSync: (bin, args, options) => tamper(basename(bin), execFileSync(bin, args, options)).stdout,
      execFile: (bin, args, options, done) => execFile(bin, args, options, (error, stdout, stderr) => {
        const said = tamper(basename(bin), ours(basename(bin), stdout));
        done(said.error ?? error, said.stdout, said.stderr ?? stderr);
      }),
    };
    const load = (fsPort = {}) => loadJudge({ root, driver, processPort: port, fsPort, ports: {
      childProcess,
      boundedChild,
      process: { pid: process.pid, getuid: () => uid, platform: process.platform, env: { ...process.env } },
    } });
    beforeEach(() => {
      vi.useRealTimers();
      workers = []; uid = process.getuid(); port = new EventEmitter();
      tamper = (_bin, stdout) => ({ stdout });
      real = load();
    });
    afterEach(() => { for (const child of workers) child.kill('SIGKILL'); });

    /** What a reviewer leaves: two copies with a link to the lane's packages, and its own small things. */
    const leave = (dir) => {
      outside = join(root, 'outside'); mkdirSync(outside, { recursive: true }); writeFileSync(join(outside, 'package.json'), '{}');
      for (const name of ['tree', 'tree2']) {
        mkdirSync(join(dir, name, 'src'), { recursive: true }); writeFileSync(join(dir, name, 'src', 'a.mjs'), 'x');
        if (!fs.existsSync(join(dir, name, 'node_modules'))) fs.symlinkSync(outside, join(dir, name, 'node_modules'));
      }
      // The reviewer's own probe, named and filled like a folder a test run leaves, and an empty one.
      for (const sub of ['web', 'ssr']) { mkdirSync(join(dir, ALIKE, sub), { recursive: true }); writeFileSync(join(dir, ALIKE, sub, 'note'), 'x'); }
      mkdirSync(join(dir, EMPTY), { recursive: true });
      for (const name of ['own', 'repro']) { mkdirSync(join(dir, name), { recursive: true }); writeFileSync(join(dir, name, 'note'), 'x'); }
      writeFileSync(join(dir, 'probe.log'), 'line\n');
    };
    /** A process the reviewer leaves running. It has done `code` when this returns. */
    const worker = (code, { cwd: at = root, env = {} } = {}) => {
      const ready = join(root, `ready-${workers.length}`);
      const child = spawn(process.execPath, ['-e', keepAliveScript({ prelude: `${code};require('fs').writeFileSync(${JSON.stringify(ready)}, '1');` })],
        { cwd: at, env: { PATH: process.env.PATH, ...env }, stdio: 'ignore' });
      workers.push(child);
      const nap = new Int32Array(new SharedArrayBuffer(4));
      for (let i = 0; i < 600 && !fs.existsSync(ready); i += 1) Atomics.wait(nap, 0, 0, 50);
      if (!fs.existsSync(ready)) throw new Error('the worker did not start');
      return child;
    };
    const run = async ({ outcomes = ['ok'], prepare = leave, using = real, ...extra } = {}) => {
      const spawned = fakeSpawn(outcomes), seen = [];
      let dir;
      const spawnFn = (...args) => { dir = args[2].env.TMPDIR; seen.push(readdirSync(dir)); prepare(dir); return spawned.spawnFn(...args); };
      const result = await using.judgeSpawn({ ...request, timeoutMs: 100, ...extra, spawnFn }).catch((error) => error);
      return { result, seen, dir, left: readdirSync(dir).sort() };
    };
    const lines = () => log.mock.calls.flat().filter((line) => / cop|clean-up|could not remove/.test(line) && !line.includes(' COPY '));
    const kept = (left, why) => {
      expect(left).toEqual(ALL);
      expect(lines()).toHaveLength(1);
      expect(lines()[0]).toMatch(why);
    };

    it.each([['ok', undefined], ['empty', /parseable JSON/], ['timeout', /exceeded 100ms/], ['throw', /could not start/], ['error', /failed to run/]])(
      'a plain finished review loses its two copies and nothing else: after %s', async (outcome, message) => {
        const { result, left } = await run({ outcomes: [outcome] });
        if (message) expect(result.message).toMatch(message); else expect(result.value).toEqual({ verdict: 'accept' });
        expect(lines()).toEqual([]);
        expect(left).toEqual(KEPT);
        expect(readdirSync(outside)).toEqual(['package.json']);
        expect(dirs(root)).toHaveLength(1); // the private folder they were moved into is gone too
      });
    // macOS only: on a Mac the rule has to let the copies go with the whole real process table, terminal logins and all.
    it.skipIf(!mac)('on macOS they go with the whole process table of the host', async () => {
      const whole = loadJudge({ root, driver, processPort: port, ports: {
        childProcess: { execFileSync, execFile }, boundedChild,
        process: { pid: process.pid, getuid: () => uid, platform: process.platform, env: { ...process.env } },
      }, fsPort: reviewFsPort([root, fs.realpathSync(root)]) });
      const { left } = await run({ using: whole });
      expect(lines()).toEqual([]);
      expect(left).toEqual(KEPT);
    });
    it('only after the last attempt: the second one still finds them', async () => {
      const { seen, left } = await run({ outcomes: ['empty', 'ok'], retries: 1 });
      expect(seen[1]).toEqual(expect.arrayContaining(['tree', 'tree2']));
      expect(left).toEqual(KEPT);
    });
    it('a copy that is a link stays, and so does what it leads to', async () => {
      const { left } = await run({ prepare: (dir) => {
        outside = join(root, 'outside'); mkdirSync(outside); writeFileSync(join(outside, 'file'), 'x'); fs.symlinkSync(outside, join(dir, 'tree'));
      } });
      expect(left).toEqual(['.we-probe.json', 'tree']); expect(readdirSync(outside)).toEqual(['file']);
    });

    describe('point 1: a process elsewhere that still uses the folder', () => {
      it('holds an open file in a copy', async () => {
        const { left } = await run({ prepare: (dir) => { leave(dir); worker(`require('fs').openSync(${JSON.stringify(join(dir, 'tree', 'src', 'a.mjs'))})`); } });
        kept(left, /1 process\(es\) still use the folder$/);
      });
      it('carries the folder as TEMP and holds nothing there', async () => {
        const { left } = await run({ prepare: (dir) => { leave(dir); worker('0', { env: { TEMP: dir } }); } });
        kept(left, /1 process\(es\) still use the folder$/);
      });
    });

    describe('point 2: in doubt both stay', () => {
      const inTree = (dir) => { leave(dir); return worker('0', { cwd: join(dir, 'tree') }); };
      it('a child that works in a copy, found by the real listing', async () => {
        const { left } = await run({ prepare: inTree });
        kept(left, /1 process\(es\) still use the folder$/);
      });
      it.each([['listed without a working folder', /\n(?:fcwd\n)?n[^\n]*/],['left out of the open files', /[^]*/]])(
        'that child %s', async (_name, cut) => {
          let pid;
          tamper = (bin, stdout) => ({ stdout: bin !== 'lsof' ? stdout
            : stdout.split(/(?<=\n)(?=p\d+\n)/).map((part) => (part.startsWith(`p${pid}\n`) ? part.replace(cut, '') : part)).join('') });
          const { left } = await run({ prepare: (dir) => { pid = inTree(dir).pid; } });
          kept(left, /1 process\(es\) cannot be read$/);
        });
      const row = (euid, start) => `  999999 ${euid} ${uid} Ss ${start}\n`;
      it('a program of this user that runs as another one and started during the review', async () => {
        // One start time, as `ps` gives for one process: taken at the first listing, so after the review began.
        let start;
        const now = () => new Date().toString().replace(/^(\w+ \w+ \d+) (\d+) ([\d:]+).*/, '$1 $3 $2');
        tamper = (bin, stdout) => ({ stdout: bin === 'ps' ? stdout + row(uid + 1, start ??= now()) : stdout });
        const { left } = await run();
        kept(left, /1 process\(es\) cannot be read$/);
      });
      it('but one that was there before the review, as a terminal login is, does not hold the copies', async () => {
        tamper = (bin, stdout) => ({ stdout: bin === 'ps' ? stdout + row(uid + 1, 'Mon Jan  1 00:00:00 2001') : stdout });
        expect((await run()).left).toEqual(KEPT);
      });
      it('a folder that other users can enter', async () => {
        const { left } = await run({ prepare: (dir) => { leave(dir); fs.chmodSync(dir, 0o755); } });
        kept(left, /the folder is open to other users$/);
      });
      it.each([
        ['warns', () => ({ stderr: 'lsof: WARNING: made up\n' }), /\(WARNED\)$/],
        ['ends with an error', () => ({ error: Object.assign(new Error('made up'), { code: 1 }) }), /\(1\)$/],
        ['is cut off', (stdout) => ({ stdout: stdout.slice(0, stdout.indexOf('\nn')) }), /the listing is not complete$/],
      ])('a listing that %s', async (_name, say, why) => {
        tamper = (bin, stdout) => ({ stdout, ...(bin === 'lsof' ? say(stdout) : {}) });
        const { result, left } = await run();
        expect(result.value).toEqual({ verdict: 'accept' });
        kept(left, why);
      });
      it('what a failed listing said never reaches the log', async () => {
        const secret = () => crypto.randomBytes(12).toString('hex');
        const parts = [secret(), secret(), secret(), secret()];
        const said = `password="two words ${parts[0]}"\napi_token=${parts[1]}\nkey="over\n${parts[2]}\nlines"\ntoken=${parts[3]}`;
        tamper = (bin, stdout) => ({ stdout, ...(bin === 'lsof' ? { stderr: said, error: Object.assign(new Error(said), { code: 1 }) } : {}) });
        const { left } = await run();
        expect(left).toEqual(ALL);
        for (const part of parts) expect(log.mock.calls.flat().join('\n')).not.toContain(part);
      });
    });

    describe('point 3: another spelling of the same folder', () => {
      it('in what the listing says', async () => {
        let dir;
        const alias = join(root, 'alias');
        tamper = (bin, stdout) => ({ stdout: bin === 'lsof' ? stdout.replaceAll(fs.realpathSync(dir), alias) : stdout });
        const { left } = await run({ prepare: (made) => { dir = made; leave(made); fs.symlinkSync(made, alias); worker('0', { cwd: join(made, 'tree') }); } });
        kept(left, /1 process\(es\) still use the folder$/);
      });
      // Only macOS spells one folder two ways in the real listing: letter case, and the data volume's firmlink.
      it.skipIf(!mac).each([['letter case', () => join(root, 'PROBES')], ['a firmlink', () => `/System/Volumes/Data${fs.realpathSync.native(probeRoot)}`]])(
        'by %s, with the real listing', async (_name, spelled) => {
          const { left } = await run({ probeRoot: spelled(), prepare: (dir) => { leave(dir); worker('0', { cwd: join(dir, 'tree') }); } });
          kept(left, /1 process\(es\) still use the folder$/);
        });
    });

    it('point 4: a probe that only looks like a folder of built files stays, and so does an empty one', async () => {
      const { left } = await run();
      expect(left).toEqual(KEPT);
      expect(readdirSync(join(probeRoot, dirs(root)[0], ALIKE)).sort()).toEqual(['ssr', 'web']);
    });

    describe('point 5: what is removed is what was noted', () => {
      const elsewhere = () => {
        const other = join(root, 'elsewhere');
        for (const name of ['tree', 'tree2']) { mkdirSync(join(other, name), { recursive: true }); writeFileSync(join(other, name, 'precious'), 'x'); }
        return other;
      };
      const untouched = (other) => { for (const name of ['tree', 'tree2']) expect(readdirSync(join(other, name))).toEqual(['precious']); };
      const during = (change) => { let done = false; return (bin, stdout) => { if (bin === 'lsof' && !done) { done = true; change(); } return { stdout }; }; };

      it('the scratch folder is swapped for a link during the listing: nothing is removed anywhere', async () => {
        const other = elsewhere(), moved = join(root, 'moved');
        let dir;
        tamper = during(() => { fs.renameSync(dir, moved); fs.symlinkSync(other, dir); });
        const { result } = await run({ prepare: (made) => { dir = made; leave(made); } });
        expect(result.value).toEqual({ verdict: 'accept' });
        untouched(other);
        expect(readdirSync(moved).sort()).toEqual(ALL);
        expect(lines().join('\n')).toContain('or the folder was replaced');
      });
      it('a copy is swapped for another folder during the listing: the new one stays', async () => {
        let dir;
        tamper = during(() => { fs.renameSync(join(dir, 'tree'), join(root, 'earlier')); mkdirSync(join(dir, 'tree')); writeFileSync(join(dir, 'tree', 'precious'), 'x'); });
        const { left } = await run({ prepare: (made) => { dir = made; leave(made); } });
        expect(left).toEqual([...KEPT, 'tree'].sort());
        expect(readdirSync(join(probeRoot, dirs(root)[0], 'tree'))).toEqual(['precious']);
        expect(lines()).toEqual([expect.stringContaining('tree or the folder was replaced')]);
      });
      it('a copy is swapped between the last check and the move: it is put back', async () => {
        let swapped = false;
        const using = load({ renameSync: (from, to) => {
          if (!swapped) { swapped = true; fs.renameSync(from, join(root, 'earlier')); mkdirSync(from); writeFileSync(join(from, 'precious'), 'x'); }
          return fs.renameSync(from, to);
        } });
        const { left } = await run({ using });
        expect(left).toEqual([...KEPT, 'tree'].sort());
        expect(readdirSync(join(probeRoot, dirs(root)[0], 'tree'))).toEqual(['precious']);
        expect(dirs(root)).toHaveLength(1);
        expect(lines()).toEqual([expect.stringContaining('tree was replaced while it was moved')]);
      });
    });

    // Root removes anything, so no removal can be made to fail that way.
    it.skipIf(process.getuid() === 0)('a copy that cannot be removed changes nothing in the result, and one line says so', async () => {
      let locked;
      try {
        const { result } = await run({ prepare: (dir) => {
          leave(dir); locked = join(dir, 'tree', 'src'); fs.chmodSync(locked, 0o500);
        } });
        expect(result.value).toEqual({ verdict: 'accept' });
        expect(lines()).toEqual([expect.stringMatching(/could not remove tree \(E[A-Z]+\)/)]);
      } finally {
        for (const name of dirs(root)) { const at = join(probeRoot, name, 'tree', 'src'); if (fs.existsSync(at)) fs.chmodSync(at, 0o700); }
      }
    });
    it('a listing that never ends holds the result no longer than the limit', async () => {
      const dir = join(probeRoot, 'rev7702.limit0'); mkdirSync(dir, { mode: 0o700 }); leave(dir);
      const never = () => new Promise(() => {});
      await real.removeReviewCopies(dir, { log, limitMs: 50, io: { processes: never } });
      expect(readdirSync(dir)).toEqual(expect.arrayContaining(['tree', 'tree2']));
      expect(log.mock.calls).toEqual([['judge-spawn: probe-dir rev7702.limit0 clean-up passed its time limit; the review goes on']]);
    });
  });
  it('all retry attempts reuse one dir and only one probe-dir line is logged', async () => {
    const run = fakeSpawn(['empty', 'ok']);
    const result = await judge.judgeSpawn({ ...request, retries: 1, spawnFn: run.spawnFn });
    expect(result.attempts).toBe(2); expect(dirs(root)).toHaveLength(1);
    expect(run.calls[0].opts.env.TMPDIR).toBe(run.calls[1].opts.env.TMPDIR);
    expect(log.mock.calls.filter(([line]) => line.startsWith('judge-spawn: probe-dir'))).toHaveLength(1);
    expect(run.calls[1].argv[run.calls[1].argv.indexOf('--session-id') + 1]).toBe(judge.retrySessionId(SID, 2));
    const attribution = JSON.parse(readFileSync(join(run.calls[1].opts.env.TMPDIR, '.we-probe.json'), 'utf8'));
    expect(attribution.sessionId).toBe(SID);
  });
  it('judgeSpawn installs no exit or signal listener', async () => {
    const listeners = ['exit', 'SIGINT', 'SIGTERM', 'SIGHUP'].map(name => [name, process.listeners(name)]);
    await judge.judgeSpawn(request);
    for (const [name, before] of listeners) expect(process.listeners(name)).toEqual(before);
    expect(processPort.eventNames()).toEqual([]);
  });
  it('an ineligible juror keeps exactly the existing sanitize + worker-mark transform', async () => {
    const req = { ...request, probeRepo: 'foreign/repo', env: { ...request.env, GH_TOKEN: 'gh', GITHUB_TOKEN: 'github' } };
    await judge.judgeSpawn(req); unchanged(fake.calls[0], req, 'not-we-repo');
  });
  it('an eligible juror still loses GH_TOKEN and GITHUB_TOKEN and gains WE_CONVEYOR_WORKER', async () => {
    await judge.judgeSpawn({ ...request, env: { GH_TOKEN: 'gh', GITHUB_TOKEN: 'github' } });
    expect(fake.calls[0].opts.env).not.toHaveProperty('GH_TOKEN'); expect(fake.calls[0].opts.env).not.toHaveProperty('GITHUB_TOKEN');
    expect(fake.calls[0].opts.env.WE_CONVEYOR_WORKER).toBe('1');
  });
  it('caller TMP and TEMP are overridden and the caller env object is not mutated', async () => {
    const before = { ...request.env }; Object.freeze(request.env); await judge.judgeSpawn(request);
    expect(request.env).toEqual(before); expect(fake.calls[0].opts.env.TMP).toBe(fake.calls[0].opts.env.TMPDIR);
    expect(fake.calls[0].opts.env.TEMP).toBe(fake.calls[0].opts.env.TMPDIR);
  });
  it('a refused spawn logs no probe-dir line and creates no dir', async () => {
    await expect(judge.judgeSpawn({ ...request, input: '' })).rejects.toThrow(/input/);
    expect(dirs(root)).toEqual([]); expect(log).not.toHaveBeenCalled(); expect(fake.spawnFn).not.toHaveBeenCalled();
  });
  it('two concurrent eligible jurors on one PR get different dirs', async () => {
    const other = fakeSpawn(); await Promise.all([judge.judgeSpawn(request), judge.judgeSpawn({ ...request, spawnFn: other.spawnFn })]);
    expect(fake.calls[0].opts.env.TMPDIR).not.toBe(other.calls[0].opts.env.TMPDIR); expect(dirs(root)).toHaveLength(2);
  });
  it('PROBE_DIR_RULE is appended only after successful allocation and the session id is unchanged', async () => {
    expect(judge.PROBE_DIR_RULE).toBe("Make every throwaway copy, clone or probe file under $TMPDIR, the scratch directory for this PR's review. Do not create other directories under /tmp or /private/tmp." + '\n\n' + judge.PROBE_ONE_TREE_RULE);
    await judge.judgeSpawn({ ...request, sessionId: undefined });
    expect(prompt(fake.calls[0])).toBe(request.mandate + '\n\n' + judge.PROBE_DIR_RULE);
    expect(fake.calls[0].argv[fake.calls[0].argv.indexOf('--session-id') + 1]).toBe(judge.deriveSessionId(judge.sessionSeed([request.runId, request.lens])));
  });
  it('the created basename matches the S3 review-copy pattern', async () => {
    await judge.judgeSpawn(request);
    // DISK-HYGIENE.S3 review-copy regex; keep this compatibility subset literal.
    expect(basename(fake.calls[0].opts.env.TMPDIR)).toMatch(/^(rev|rv|review)(\d{3,6})[a-z]?([.-][A-Za-z0-9.-]{1,40})?$/);
  });

  it('an eligible reviewer is told to use one tree, one planted error at a time, with a clean check in between', async () => {
    await judge.judgeSpawn(request);
    expect(judge.PROBE_ONE_TREE_RULE).toEqual(expect.any(String));
    const instructions = prompt(fake.calls[0]);
    const oldRule = "Make every throwaway copy, clone or probe file under $TMPDIR, the scratch directory for this PR's review. Do not create other directories under /tmp or /private/tmp.";
    expect(instructions).toBe(request.mandate + '\n\n' + oldRule + '\n\n' + judge.PROBE_ONE_TREE_RULE);
    expect(instructions.split(judge.PROBE_ONE_TREE_RULE)).toHaveLength(2);
    expect(fake.calls[0].opts.env.TMPDIR).toBe(fake.calls[0].opts.env.TMP);
  });

  it('a reviewer with a shell is told its time limit, when to answer, and to name what it did not read', async () => {
    await judge.judgeSpawn({ ...request, timeoutMs: undefined });
    const expectedRule = [
      'YOUR TIME. You are stopped 40 minutes after you start, and without an answer by then the whole review is lost.',
      'Run `date -u` first, and again before each longer step. Read the riskiest changes first and all of the diff before you',
      'plant errors. Give your answer by minute 30; start no test run that may not end by then. Never pass over what you did not get',
      'to: if a part of the diff is unread, report that as a finding of its own, and do not accept.',
      'Leave `file` empty (`file: ""`) and name every unread file in `summary` so the citation gate retains this finding.',
      'Set `disposition: "blocker"` and `impactIfUnfixed: "broken"` on this incomplete-review finding, whatever the three direction answers say: an',
      'unread part is never a small point that may wait on a card.',
    ].join('\n');
    expect(judge.probeTimeRule(judge.JUDGE_TOOL_TIMEOUT_MS)).toBe(expectedRule);
    expect(prompt(fake.calls[0])).toBe(request.mandate + '\n\n' + judge.PROBE_DIR_RULE + '\n\n' + expectedRule);
  });

  it('a retried reviewer gets the time rule and a fresh clock on both attempts', async () => {
    const run = fakeSpawn(['empty', 'ok']);
    const result = await judge.judgeSpawn({ ...request, timeoutMs: undefined, retries: 1, spawnFn: run.spawnFn });
    expect(result.attempts).toBe(2);
    expect(run.calls).toHaveLength(2);
    for (const call of run.calls) {
      expect(prompt(call)).toContain('YOUR TIME');
      expect(prompt(call)).toContain('stopped 40 minutes after you start');
      expect(prompt(call)).toContain('Run `date -u` first');
      expect(prompt(call)).toContain('answer by minute 30');
      expect(prompt(call)).toContain('disposition: "blocker"');
    }
    expect(run.calls[1].argv[run.calls[1].argv.indexOf('--session-id') + 1]).toBe(judge.retrySessionId(SID, 2));
  });

  it.each(['degraded', 'broken', undefined])('an unread-part finding prescribed by the time rule blocks acceptance at impact %s', async (impactIfUnfixed) => {
    await judge.judgeSpawn({ ...request, timeoutMs: undefined });
    const unreadFiles = ['scripts/a.mjs', 'scripts/b.mjs'];
    // Without an explicit file value, the old instruction to name the files permits this
    // comma-separated citation, which the production citation gate withholds in full.
    const instructions = prompt(fake.calls[0]);
    const file = instructions.match(/file: "([^"]*)"/)?.[1] ?? unreadFiles.join(', ');
    const finding = {
      summary: `Review incomplete: ${unreadFiles.join(', ')} were unread when the answer deadline arrived.`,
      file,
      introduced: false, worseThanBase: false, parallelizable: true, impactIfUnfixed,
    };
    // Honest direction answers alone carve out an unread file. Use the disposition the actual
    // emitted instruction prescribes, so deleting or weakening it makes this verdict fail open.
    expect(deriveVerdict({ findings: [finding] })).toBe('accept');
    const disposition = instructions.match(/disposition: "([^"]+)"/)?.[1];
    const scoped = scopeFindingsToCitedFiles([{ ...finding, disposition }], { scope: unreadFiles });
    expect(deriveVerdict({ findings: scoped.admitted })).toBe('changes');
    expect(scoped.enforced).toBe(true);
    expect(scoped.unverifiable).toEqual([]);
    expect(scoped.admitted).toHaveLength(1);
    expect(scoped.admitted[0].file ?? '').toBe(''); // an empty file is left out of the answer
    for (const unread of unreadFiles) expect(scoped.admitted[0].summary).toContain(unread);
  });

  it('an unread part still blocks after the round budget, where a small point becomes a card', async () => {
    await judge.judgeSpawn({ ...request, timeoutMs: undefined });
    const instructions = prompt(fake.calls[0]);
    const told = (name) => instructions.match(new RegExp(`${name}: "([^"]+)"`))?.[1];
    const finding = { summary: 'Review incomplete: scripts/a.mjs was unread.', category: 'security/coverage', verdict: 'PLAUSIBLE',
      introduced: false, worseThanBase: false, parallelizable: true, disposition: told('disposition') };
    const round4 = (impactIfUnfixed) => roundBudgetDecision({ round: 4, budget: 3,
      verdict: { verdict: 'changes', admittedFindings: [{ ...finding, impactIfUnfixed }] } });
    expect(round4('degraded')).toMatchObject({ apply: true, reason: 'over-budget' });
    expect(told('impactIfUnfixed')).toBe('broken');
    expect(round4(told('impactIfUnfixed'))).toMatchObject({ apply: false, reason: 'blocking-impact' });
  });

  it('a reviewer with a shell gets the time rule also when its probe directory could not be made', async () => {
    await judge.judgeSpawn({ ...request, timeoutMs: undefined, probeRoot: join(root, 'missing') });
    expect(dirs(root)).toEqual([]);
    expect(prompt(fake.calls[0])).toBe(request.mandate + '\n\n' + judge.probeTimeRule(judge.JUDGE_TOOL_TIMEOUT_MS));
  });

  it('the time rule follows the limit of the call', async () => {
    await judge.judgeSpawn({ ...request, timeoutMs: 20 * 60_000 });
    expect(prompt(fake.calls[0])).toContain('stopped 20 minutes after you start');
    expect(prompt(fake.calls[0])).toContain('answer by minute 15');
  });

  it('a reviewer without a shell, which has no clock, and one without a limit are told nothing about time', async () => {
    await judge.judgeSpawn({ ...request, allowedTools: ['Read'], timeoutMs: undefined });
    await judge.judgeSpawn({ ...request, timeoutMs: 0 });
    expect(fake.calls).toHaveLength(2);
    for (const call of fake.calls) expect(prompt(call)).not.toContain('YOUR TIME');
  });

  it('the one-tree rule names every part', async () => {
    await judge.judgeSpawn(request);
    const instructions = prompt(fake.calls[0]);
    for (const part of [
      'ONE TREE FOR PLANTED ERRORS.', '"$TMPDIR/tree"', 'one error at a time, never two at once',
      'not make more copies, full or partial, to run tests side by side', 'a link named node_modules',
      'sh "$TMPDIR/probe.sh" save', 'sh "$TMPDIR/probe.sh" check',
      `sh "$TMPDIR/probe.sh" start e1 && ${judge.PROBE_TEST_RUN}; sh "$TMPDIR/probe.sh" end e1 $?`,
      'sh "$TMPDIR/probe.sh" back', 'Do this after the last error too.', 'with the name clean', 'use the name base',
      'Give each error its own name: e1, e2, e3', 'If you repeat an error, use its old name again.',
      'once, when the script accepted a start and an end', 'every other error you planned is left out',
      'Exit code 97 with PROBE REFUSED', 'only if the output names a failed test', 'also files that git ignores', '"$TMPDIR/tree2"', 'make no third tree',
      'already there from an earlier attempt', 'no saved', 'do not save one now',
      'Plant as many errors as you would have planted with more copies.', 'name the errors you left',
      'Planted errors: <n> run, <n> left out, one tree',
      'Planted errors: <n> run, <n> left out, fresh tree because <reason>',
      'Planted errors: <n> run, <n> left out, stopped because <reason>',
      'H=<head commit>',
    ]) expect(instructions).toContain(part);
  });

  it.each([
    ['M1', " + '\\n\\n' + PROBE_ONE_TREE_RULE", '', {}, 'eligible reviewer receives the one-tree rule'],
    ['M2', "probeDir ? mandate + '\\n\\n' + rule : mandate", "mandate + '\\n\\n' + rule",
      { allowedTools: ['Read'] }, 'a reviewer without a shell keeps its mandate'],
  ])('%s turns the named instruction guarantee red: %s', async (id, from, to, overrides) => {
    expect(source.split(from)).toHaveLength(2);
    const compiledSource = transformSync(source.replace(from, to), { format: 'cjs', platform: 'node', logLevel: 'silent' }).code;
    const mutant = loadJudge({ root, driver, processPort, compiledSource });
    await mutant.judgeSpawn({ ...request, ...overrides });
    const guarantee = () => id === 'M1'
      ? expect(prompt(fake.calls[0])).toContain(judge.PROBE_ONE_TREE_RULE)
      : expect(prompt(fake.calls[0])).toBe(request.mandate);
    expect(guarantee).toThrow();
  });

  it('the reviewer is told to make its copy with review-copy.mjs, never from GitHub, and what to do when that fails', () => {
    for (const part of ['git clone --quiet --shared --no-checkout . "$TMPDIR/tree" && node scripts/review-copy.mjs tree <head commit>', 'COPY READY', 'write tree2 instead of tree', 'Do not clone or fetch from GitHub',
      'is missing or prints COPY FAILED', 'git -C "$TMPDIR/tree" -c core.hooksPath=/dev/null checkout --force --detach <head commit>', 'say in your summary']) expect(judge.PROBE_ONE_TREE_RULE).toContain(part);
  });
  it('the reviewer inherits every lane protection except the hook override', async () => {
    await judge.judgeSpawn(request);
    const gitOnly = env => Object.fromEntries(Object.entries(env).filter(([name]) => name.startsWith('GIT_')));
    expect(gitOnly(fake.calls[0].opts.env)).toEqual(gitOnly(reviewerProtections({})));
    expect(Object.values(fake.calls[0].opts.env)).not.toContain('core.hooksPath');
  });
  it.each(['main', 'pinned'].flatMap(kind => [false, true].map(inherited => [kind, inherited])))('the captured reviewer environment preserves the repository pre-push %s guard (inherited pins: %s)', async (kind, inherited) => {
    await judge.judgeSpawn({ ...request, env: inherited ? laneGitHardeningEnv(request.env) : request.env });
    const repo = join(root, 'push-repo'), remote = join(root, 'remote.git'); mkdirSync(repo);
    const bare = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
    const env = { ...bare, ...fake.calls[0].opts.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', MAIN_PUSH_OK: '0' };
    const git = (...args) => spawnSync('git', args, { cwd: repo, env, encoding: 'utf8', timeout: 5000, maxBuffer: 65536 });
    expect(git('init', '--quiet').status).toBe(0);
    expect(git('init', '--bare', '--quiet', remote).status).toBe(0);
    expect(git('-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--quiet', '--allow-empty', '-m', 'fixture').status).toBe(0);
    mkdirSync(join(repo, '.githooks'));
    writeFileSync(join(repo, '.githooks', 'pre-push'), `#!/bin/sh\nexec '${process.execPath}' '${pushGuardPath}' "$@"\n`, { mode: 0o755 });
    expect(git('config', 'core.hooksPath', '.githooks').status).toBe(0);
    if (kind === 'pinned') writeFileSync(join(repo, '.git', '.lane-lease'), JSON.stringify({ at: 'fixture-pin' }));
    const result = git('push', '--dry-run', remote, `HEAD:refs/heads/${kind === 'main' ? 'main' : 'lane/fixture'}`);
    expect(result.status, result.stderr).toBe(1);
    expect(result.stderr).toContain(kind === 'main' ? 'pre-push BLOCKED: a push targets' : 'pre-push BLOCKED: this pinned runner cannot push');
    expect(git('--git-dir', remote, 'for-each-ref', '--format=%(refname)').stdout).toBe('');
  });
  it.each([['without', env => env], ['with', env => laneGitHardeningEnv(env)]])('a reviewer started %s the lane protections gets them once, and they hold', async (_name, inherit) => {
    await judge.judgeSpawn({ ...request, env: inherit(request.env) });
    const childEnv = fake.calls[0].opts.env;
    expect(childEnv.GIT_CONFIG_COUNT).toBe(String(reviewerConfigPins.length));
    const repo = join(root, 'repo'), marker = join(root, 'ran'); mkdirSync(repo);
    const bare = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
    const status = env => spawnSync('git', ['status'], { cwd: repo, env: { ...bare, ...env }, encoding: 'utf8' }).status;
    expect(spawnSync('git', ['init', '--quiet'], { cwd: repo, env: bare }).status).toBe(0);
    expect(spawnSync('git', ['config', 'core.fsmonitor', `touch '${marker}';`], { cwd: repo, env: bare }).status).toBe(0);
    expect(status(Object.fromEntries(Object.entries(childEnv).filter(([key]) => key.startsWith('GIT_'))))).toBe(0);
    expect(fs.existsSync(marker)).toBe(false);
    status({});
    expect(fs.existsSync(marker)).toBe(true); // the made-up setting does run without them
  });
  it('the printed test lines take off every variable the hardening sets but the pairs, a later one too', async () => {
    const later = loadJudge({ root: mkdtempSync(join(root, 'again-')), driver, processPort,
      hardening: (env) => ({ ...laneGitHardeningEnv(env), GIT_A_LATER_PIN: '1' }) });
    for (const rule of [later.PROBE_ONE_TREE_RULE, later.PROBE_COPIED_TREE_RULE]) expect(rule).toContain(' -u GIT_A_LATER_PIN ');
    // Git reads the KEY/VALUE pairs only with GIT_CONFIG_COUNT, so they are left out of the line.
    const names = Object.keys(laneGitHardeningEnv({})).filter((name) => !/^GIT_CONFIG_(KEY|VALUE)_\d+$/.test(name));
    expect(names).toContain('GIT_CONFIG_COUNT');
    expect(judge.PROBE_TEST_RUN).not.toMatch(/GIT_CONFIG_(KEY|VALUE)_/);
    expect(judge.PROBE_TEST_RUN.split(' npx ')[0]).toBe(`env ${names.map((name) => `-u ${name}`).join(' ')}`);
    for (const rule of [judge.PROBE_ONE_TREE_RULE, judge.PROBE_COPIED_TREE_RULE]) expect(rule).toContain(judge.PROBE_TEST_RUN);
  });
  // What a test run can leave where the copy log is expected.
  it.each([
    ['a pipe', (own) => { expect(spawnSync('mkfifo', [join(own, 'copy.log')]).status).toBe(0); }],
    ['a link to a file', (own) => { writeFileSync(join(root, 'elsewhere'), 'COPY FROM ELSEWHERE\n'); fs.symlinkSync(join(root, 'elsewhere'), join(own, 'copy.log')); }],
    ['a log in a linked folder', (own) => { rmSync(own, { recursive: true }); mkdirSync(join(root, 'other')); writeFileSync(join(root, 'other', 'copy.log'), 'COPY FROM ELSEWHERE\n'); fs.symlinkSync(join(root, 'other'), own); }],
    ['a folder', (own) => { mkdirSync(join(own, 'copy.log')); }],
  ])('the copy log is not read when it is %s', async (_name, leave) => {
    const spawnFn = (...args) => { const own = join(args[2].env.TMPDIR, 'own'); mkdirSync(own); leave(own); return fake.spawnFn(...args); };
    await judge.judgeSpawn({ ...request, spawnFn });
    expect(log.mock.calls).toEqual([[`judge-spawn: probe-dir ${dirs(root)[0]} created`]]);
  });
  it('only the start of a large copy log is read', async () => {
    const reads = [], unbounded = [];
    const boundedJudge = loadJudge({ root, driver, processPort, fsPort: {
      readSync: (...args) => { reads.push(args); return fs.readSync(...args); },
      readFileSync: (...args) => { unbounded.push(args); return fs.readFileSync(...args); },
    } });
    const spawnFn = (...args) => { const own = join(args[2].env.TMPDIR, 'own'); mkdirSync(own);
      writeFileSync(join(own, 'copy.log'), `COPY READY early\n${'x'.repeat(70 * 1024)}\nCOPY READY late\n`); return fake.spawnFn(...args); };
    await boundedJudge.judgeSpawn({ ...request, spawnFn });
    expect(unbounded).toEqual([]);
    expect(reads).toHaveLength(1);
    for (const [, buffer, offset, length, position] of reads) {
      expect(buffer.byteLength).toBeLessThanOrEqual(65536);
      expect(offset).toBe(0);
      expect(position).toBe(0);
      expect(length).toBeGreaterThan(0);
      expect(length).toBeLessThanOrEqual(65536);
    }
    expect(log.mock.calls.flat().filter(line => line.includes('COPY'))).toEqual([`judge-spawn: probe-dir ${dirs(root)[0]} COPY READY early`]);
  });
  it.each(others)('no copy log is read for %s, whose recipe writes none', async (probeRepo) => {
    const spawnFn = (...args) => { const own = join(args[2].env.TMPDIR, 'own'); mkdirSync(own);
      writeFileSync(join(own, 'copy.log'), 'COPY READY made up\n'); return fake.spawnFn(...args); };
    await judge.judgeSpawn({ ...request, probeRepo, spawnFn });
    expect(log.mock.calls.flat().filter(line => line.includes('COPY'))).toEqual([]);
  });
  it.each([['ok', 'an answer'], ['timeout', 'a time limit'], ['bad', 'an unreadable answer']])('what review-copy.mjs said is in the output of the review run, once: after %s', async outcome => {
    const run = fakeSpawn([outcome]);
    const spawnFn = (...args) => { const own = join(args[2].env.TMPDIR, 'own'); mkdirSync(own, { recursive: true });
      if (!run.calls.length) writeFileSync(join(own, 'copy.log'), 'COPY READY, IN FULL tree: block clones failed (No space left on device) after 3 of 9 files\nsomething else\n');
      return run.spawnFn(...args); };
    await judge.judgeSpawn({ ...request, spawnFn, timeoutMs: 50, retries: outcome === 'bad' ? 1 : 0 }).catch(() => {});
    const told = log.mock.calls.flat().filter(line => line.includes('COPY') || line.includes('something else'));
    expect(told).toEqual([`judge-spawn: probe-dir ${dirs(root)[0]} COPY READY, IN FULL tree: block clones failed (No space left on device) after 3 of 9 files`]);
  });

  // Each test starts many real git and sh processes; on a loaded host one start takes seconds.
  describe('one-tree script from reviewer instructions', { timeout: 120_000 }, () => {
    let scratch, tree, script, env, head, base;
    function exec(command, args, overrides = {}) {
      const result = spawnSync(command, args, { cwd: root, env, encoding: 'utf8', timeout: 30_000,
        maxBuffer: 256 * 1024, ...overrides });
      if (result.error) throw result.error;
      expect(result.signal).toBeNull();
      return result;
    }
    function gitAt(dir, ...args) {
      const result = exec('git', ['-C', dir, ...args]);
      expect(result.status, result.stderr).toBe(0);
      return result.stdout.trim();
    }
    function createTree(name) {
      const dir = join(scratch, name); mkdirSync(dir);
      gitAt(dir, 'init', '--quiet', '--initial-branch=fixture');
      writeFileSync(join(dir, '.gitignore'), 'node_modules/\n');
      writeFileSync(join(dir, 'file.txt'), 'base\n');
      writeFileSync(join(dir, 'delete.txt'), 'keep\n');
      mkdirSync(join(dir, 'src')); writeFileSync(join(dir, 'src/file.js'), 'kept\n');
      gitAt(dir, 'add', '.'); gitAt(dir, 'commit', '--quiet', '-m', 'base');
      const treeBase = gitAt(dir, 'rev-parse', 'HEAD');
      writeFileSync(join(dir, 'file.txt'), 'head\n');
      gitAt(dir, 'commit', '--quiet', '-am', 'head');
      fs.symlinkSync(join(root, 'deps'), join(dir, 'node_modules'));
      return { dir, base: treeBase, head: gitAt(dir, 'rev-parse', 'HEAD') };
    }
    function run(...args) { return exec('sh', [script, ...args]); }
    function ok(...args) {
      const result = run(...args); expect(result.status, result.stderr + result.stdout).toBe(0);
      return result;
    }
    function refused(...args) {
      const result = run(...args);
      expect(result.status, result.stderr + result.stdout).toBe(97);
      expect(result.stdout).toContain('PROBE REFUSED');
      expect(result.stdout).not.toContain('CLEAN (');
      return result;
    }
    const cleanFile = () => join(scratch, fs.existsSync(join(scratch, 'tree2')) ? 'tree2.clean' : 'tree.clean');
    const logText = () => readFileSync(join(scratch, 'probe.log'), 'utf8');
    function saved() { ok('save'); expect(ok('check').stdout).toBe('CLEAN (tree)\n'); }
    it('the printed start and end lines carry a caught error through, with the protections off for the test only', () => {
      saved();
      const line = judge.PROBE_ONE_TREE_RULE.split('\n').find((text) => text.startsWith('`sh "$TMPDIR/probe.sh" start e1')).slice(1, -1);
      writeFileSync(join(root, 'bin', 'seen.sh'), 'test -z "$GIT_CONFIG_COUNT$GIT_NO_REPLACE_OBJECTS$GIT_NO_LAZY_FETCH" || exit 0\necho FAILED made-up test; exit 1\n');
      const result = exec('sh', ['-c', line.replace('npx vitest run <test file>', 'sh seen.sh').replace('sh seen.sh', `sh '${join(root, 'bin', 'seen.sh')}'`)],
        { cwd: tree, env: laneGitHardeningEnv(env) });
      expect(result.status, result.stdout + result.stderr).toBe(1);
      expect(result.stdout).toContain('TESTS ENDED (e1): exit 1');
    });
    it('no command of the script runs a hook of the scratch tree; a git call of your own still does', () => {
      const marker = join(root, 'index-hook-ran');
      writeFileSync(join(tree, '.git/hooks/post-index-change'), `#!/bin/sh\n: > '${marker}'\n`, { mode: 0o755 });
      // A new file time makes the next refresh write the index.
      let time = 1_000_000;
      const stale = () => { time += 1000; fs.utimesSync(join(tree, 'file.txt'), time, time); };
      for (const command of [['save'], ['check'], ['start', 'e1'], ['end', 'e1', '0'], ['back'], ['check']]) {
        stale(); ok(...command);
        expect(fs.existsSync(marker), command.join(' ')).toBe(false);
      }
      stale(); gitAt(tree, 'status', '--porcelain');
      expect(fs.existsSync(marker)).toBe(true);
    });
    it('a tree that was swapped for a link to another checkout is refused by every command, and that checkout stays', () => {
      saved();
      const other = createTree('other');
      writeFileSync(join(other.dir, 'file.txt'), 'unsaved work\n');
      fs.renameSync(tree, join(scratch, 'earlier')); fs.symlinkSync(other.dir, tree);
      const index = readFileSync(join(other.dir, '.git/index'));
      for (const command of [['back'], ['check'], ['start', 'e1']]) refused(...command);
      expect(readFileSync(join(other.dir, 'file.txt'), 'utf8')).toBe('unsaved work\n');
      expect(readFileSync(join(other.dir, '.git/index'))).toEqual(index);
    });
    it('linked reflogs refuse back, check and start without writing the other tree', () => {
      saved();
      const other = createTree('other');
      const headLog = join(other.dir, '.git/logs/HEAD'), before = readFileSync(headLog);
      fs.renameSync(join(tree, '.git/logs'), join(scratch, 'original-logs'));
      fs.symlinkSync(join(other.dir, '.git/logs'), join(tree, '.git/logs'));
      refused('back'); refused('check'); refused('start', 'e1');
      expect(readFileSync(headLog)).toEqual(before);
    });
    function shim(name, text) { writeFileSync(join(root, 'bin', name), text, { mode: 0o755 }); }

    beforeEach(async () => {
      await judge.judgeSpawn(request);
      const instructions = prompt(fake.calls[0]);
      const start = instructions.indexOf('H=<head commit>\n');
      expect(start, 'the reviewer must receive the runnable script').toBeGreaterThanOrEqual(0);
      scratch = fake.calls[0].opts.env.TMPDIR;
      mkdirSync(join(root, 'home')); mkdirSync(join(root, 'bin')); mkdirSync(join(root, 'deps'));
      writeFileSync(join(root, 'gitconfig'), '');
      env = { HOME: join(root, 'home'), TMPDIR: scratch, TMP: scratch, TEMP: scratch,
        PATH: `${join(root, 'bin')}:/usr/bin:/bin`, LC_ALL: 'C', TZ: 'UTC',
        GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_SYSTEM: join(root, 'gitconfig'), GIT_CONFIG_GLOBAL: join(root, 'gitconfig'),
        GIT_CEILING_DIRECTORIES: root, GIT_TERMINAL_PROMPT: '0',
        GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
        GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
        GIT_AUTHOR_DATE: NOW, GIT_COMMITTER_DATE: NOW };
      // The script's clock and all Git configuration are fixture-owned, independent of the host.
      shim('date', "#!/bin/sh\nprintf '%s\\n' '2026-12-01T20:00:00Z'\n");
      ({ dir: tree, head, base } = createTree('tree'));
      script = join(scratch, 'probe.sh');
      writeFileSync(script, instructions.slice(start).replace('H=<head commit>', `H=${head}`));
    }, 60_000);

    it('a clean tree with a linked node_modules passes', () => {
      saved(); expect(ok('back').stdout).toBe('CLEAN (tree)\n');
      expect(readFileSync(cleanFile(), 'utf8')).toBe(`${head}\nnode_modules -> ${join(root, 'deps')}.\n`);
    });
    it.each(['changed', 'staged', 'added', 'deleted', 'another commit'])('each leftover is reported: %s', kind => {
      if (kind === 'added') gitAt(tree, 'config', 'status.showUntrackedFiles', 'no');
      saved();
      if (kind === 'changed' || kind === 'staged') writeFileSync(join(tree, 'file.txt'), 'error\n');
      if (kind === 'staged') gitAt(tree, 'add', 'file.txt');
      if (kind === 'added') {
        writeFileSync(join(tree, 'added.txt'), 'error\n');
      }
      if (kind === 'deleted') fs.unlinkSync(join(tree, 'delete.txt'));
      if (kind === 'another commit') gitAt(tree, 'checkout', '--quiet', '--detach', base);
      refused('check'); expect(logText()).toContain('tree not clean:');
    });
    it.each(['changed', 'staged', 'deleted', 'added'])('back clears every leftover that git tracks: %s', kind => {
      saved();
      if (kind === 'changed' || kind === 'staged') writeFileSync(join(tree, 'file.txt'), 'error\n');
      if (kind === 'staged') gitAt(tree, 'add', 'file.txt');
      if (kind === 'deleted') fs.unlinkSync(join(tree, 'delete.txt'));
      if (kind === 'added') {
        writeFileSync(join(tree, 'added.txt'), 'error\n'); refused('back'); fs.unlinkSync(join(tree, 'added.txt'));
      }
      expect(ok('back').stdout).toBe('CLEAN (tree)\n');
      expect(readFileSync(join(tree, 'file.txt'), 'utf8')).toBe('head\n');
      expect(readFileSync(join(tree, 'delete.txt'), 'utf8')).toBe('keep\n');
    });
    it('base to head: back returns to the pinned head', () => {
      saved(); gitAt(tree, 'checkout', '--quiet', '--detach', base);
      writeFileSync(join(tree, 'file.txt'), 'base error\n');
      ok('start', 'base'); ok('end', 'base', '0'); ok('back');
      expect(gitAt(tree, 'rev-parse', 'HEAD')).toBe(head); ok('check');
    });
    it.each(['tracked', 'untracked', 'node_modules file', 'another commit', 'other link'])('save refuses a tree that is already dirty: %s', kind => {
      if (kind === 'tracked') writeFileSync(join(tree, 'file.txt'), 'error\n');
      if (kind === 'untracked') writeFileSync(join(tree, 'extra.txt'), 'error\n');
      if (kind === 'node_modules file') { fs.unlinkSync(join(tree, 'node_modules')); writeFileSync(join(tree, 'node_modules'), 'error\n'); }
      if (kind === 'another commit') gitAt(tree, 'checkout', '--quiet', '--detach', base);
      if (kind === 'other link') fs.symlinkSync(join(root, 'deps'), join(tree, 'other-link'));
      refused('save'); expect(fs.existsSync(cleanFile())).toBe(false);
    });
    it.each(['node_modules/', 'node_modules'])('ignored dependency link retargeting refuses CLEAN: %s', rule => {
      fs.appendFileSync(join(tree, '.git/info/exclude'), `${rule}\n`);
      saved(); fs.unlinkSync(join(tree, 'node_modules')); mkdirSync(join(root, 'other-deps'));
      fs.symlinkSync(join(root, 'other-deps'), join(tree, 'node_modules'));
      refused('check'); refused('back'); refused('start', 'e1');
    });
    it.each(['node_modules/', 'node_modules'])('dependency link targets preserve trailing newlines: %s', rule => {
      fs.appendFileSync(join(tree, '.git/info/exclude'), `${rule}\n`); saved();
      fs.unlinkSync(join(tree, 'node_modules')); fs.symlinkSync(`${join(root, 'deps')}\n`, join(tree, 'node_modules'));
      refused('check'); refused('back');
    });
    it.each(['modified', 'added', 'deleted', 'retargeted', 'nested', 'empty directory'])('existing ignored content changes refuse CLEAN: %s', kind => {
      const build = join(tree, 'build'); mkdirSync(build);
      writeFileSync(join(build, 'before.js'), 'saved\n');
      fs.symlinkSync(join(root, 'deps'), join(build, 'link'));
      fs.appendFileSync(join(tree, '.git/info/exclude'), 'build/\n'); saved();
      if (kind === 'modified') writeFileSync(join(build, 'before.js'), 'changed\n');
      if (kind === 'added') writeFileSync(join(build, 'after.js'), 'added\n');
      if (kind === 'deleted') fs.unlinkSync(join(build, 'before.js'));
      if (kind === 'retargeted') { fs.unlinkSync(join(build, 'link')); fs.symlinkSync(join(root, 'home'), join(build, 'link')); }
      if (kind === 'nested') { mkdirSync(join(build, 'nested')); writeFileSync(join(build, 'nested/file'), 'added\n'); }
      if (kind === 'empty directory') mkdirSync(join(build, 'empty'));
      refused('check'); refused('back'); refused('start', 'e1');
    });
    it.each([
      ['executable removed', 'build/helper', 0o755, 0o644],
      ['executable added', 'build/helper', 0o644, 0o755],
      ['directory mode', 'build', 0o755, 0o700],
    ])('existing ignored executable-mode changes refuse CLEAN: %s', (_kind, target, before, after) => {
      mkdirSync(join(tree, 'build')); writeFileSync(join(tree, 'build/helper'), 'saved\n');
      fs.appendFileSync(join(tree, '.git/info/exclude'), 'build/\n');
      fs.chmodSync(join(tree, target), before); saved();
      fs.chmodSync(join(tree, target), after);
      refused('check'); refused('back'); refused('start', 'e1');
      fs.chmodSync(join(tree, target), before); ok('back'); ok('start', 'e1');
    });
    it.each([
      ['empty folder', () => mkdirSync(join(tree, 'src/new')), () => fs.rmdirSync(join(tree, 'src/new'))],
      ['tracked file mode', () => fs.chmodSync(join(tree, 'src/file.js'), 0o444), () => fs.chmodSync(join(tree, 'src/file.js'), 0o644)],
      ['tracked folder mode', () => fs.chmodSync(join(tree, 'src'), 0o555), () => fs.chmodSync(join(tree, 'src'), 0o755)],
    ])('leftovers that git status never lists refuse CLEAN: %s', (_kind, change, repair) => {
      saved();
      // A non-empty folder without write permission would break the fixture teardown.
      try { change(); refused('check'); refused('back'); refused('start', 'e1'); } finally { repair(); }
      ok('back'); ok('start', 'e1');
    });
    it('a run started just before the lock is taken refuses the racing check', () => {
      saved();
      // The other command runs completely just before this check takes probe.lock.
      shim('mkdir', `#!/bin/sh
case "$1" in */probe.lock)
  if [ ! -e "$TMPDIR/race" ]; then
    printf started > "$TMPDIR/race"
    sh "$TMPDIR/probe.sh" start e1 > "$TMPDIR/raced-start"
    printf '%s\\n' "$?" > "$TMPDIR/raced-status"
  fi ;;
esac
exec /bin/mkdir "$@"
`);
      expect(refused('check').stdout).toContain('a run has not ended');
      expect(readFileSync(join(scratch, 'raced-status'), 'utf8')).toBe('0\n');
      refused('start', 'e2'); ok('end', 'e1', '0');
    });
    it.each(['missing', 'empty'])('missing or empty audit log refuses check after save: %s', kind => {
      saved(); ok('start', 'e1');
      const audit = join(scratch, 'probe.log');
      if (kind === 'missing') fs.unlinkSync(audit); else writeFileSync(audit, '');
      refused('check'); refused('back'); refused('start', 'e2');
      expect(fs.existsSync(audit) ? readFileSync(audit, 'utf8') : '').toBe('');
    });
    it('check racing with start cannot authorize another run', () => {
      saved();
      shim('date', `#!/bin/sh
if [ ! -e "$TMPDIR/race" ]; then
  printf started > "$TMPDIR/race"
  sh "$TMPDIR/probe.sh" start e1 > "$TMPDIR/raced-start"
  printf '%s\\n' "$?" > "$TMPDIR/raced-status"
fi
printf '%s\\n' '2026-12-01T20:00:00Z'
`);
      ok('check');
      expect(readFileSync(join(scratch, 'raced-status'), 'utf8')).toBe('97\n');
      expect(readFileSync(join(scratch, 'raced-start'), 'utf8')).toContain('probe.lock');
      ok('start', 'e1'); refused('start', 'e2'); refused('check');
    });
    it('a stale lock refuses without changing history or removing another holder', () => {
      saved(); const before = logText(); mkdirSync(join(scratch, 'probe.lock'));
      refused('check'); refused('back'); refused('start', 'e1');
      expect(logText()).toBe(before); expect(statSync(join(scratch, 'probe.lock')).isDirectory()).toBe(true);
      fs.rmdirSync(join(scratch, 'probe.lock')); ok('check');
    });
    it('saving a replacement cannot recreate lost audit history', () => {
      saved(); ok('start', 'e1'); fs.unlinkSync(join(scratch, 'probe.log')); createTree('tree2');
      refused('save'); expect(fs.existsSync(cleanFile())).toBe(false); refused('back');
    });
    it('a missing clean state is not clean', () => {
      refused('check'); refused('back'); refused('start', 'e1'); expect(fs.existsSync(cleanFile())).toBe(false);
    });
    it('a check never changes the saved clean state', () => {
      saved(); const bytes = readFileSync(cleanFile()); ok('check'); expect(readFileSync(cleanFile())).toEqual(bytes);
      writeFileSync(join(tree, 'file.txt'), 'error\n'); refused('check'); expect(readFileSync(cleanFile())).toEqual(bytes);
      refused('save'); expect(readFileSync(cleanFile())).toEqual(bytes);
    });
    it.each(['rev-parse', 'status', 'ls-files', 'checkout'])('a failed git command is not clean: %s', operation => {
      // An empty legitimate status makes an empty failed status indistinguishable without its exit code.
      if (operation === 'status') fs.unlinkSync(join(tree, 'node_modules'));
      saved();
      // Only local fixture Git operations may run; this stand-in returns no output on failure.
      shim('git', `#!/bin/sh\nif [ "$3" = "${operation}" ] || [ "$5" = "${operation}" ]; then exit 1; fi\nexec /usr/bin/git "$@"\n`);
      refused(operation === 'checkout' ? 'back' : 'check'); refused('start', 'e1');
    });
    it.each(['retargeted', 'removed', 'replaced by file'])('a changed dependency link is reported: %s', kind => {
      saved(); fs.unlinkSync(join(tree, 'node_modules'));
      if (kind === 'retargeted') { mkdirSync(join(root, 'other-deps')); fs.symlinkSync(join(root, 'other-deps'), join(tree, 'node_modules')); }
      if (kind === 'replaced by file') writeFileSync(join(tree, 'node_modules'), 'error\n');
      refused('check'); refused('back');
    });
    it('with tree2 every command uses tree2 and its own clean state', () => {
      saved(); writeFileSync(join(tree, 'file.txt'), 'first tree error\n');
      const second = createTree('tree2'); expect(second.head).toBe(head);
      ok('save'); expect(ok('check').stdout).toBe('CLEAN (tree2)\n');
      ok('start', 'e1'); ok('end', 'e1', '0'); ok('back');
      expect(readFileSync(join(tree, 'file.txt'), 'utf8')).toBe('first tree error\n');
      expect(readFileSync(join(scratch, 'tree2.clean'), 'utf8')).toBe(`${head}\nnode_modules -> ${join(root, 'deps')}.\n`);
      gitAt(tree, 'checkout', '--quiet', '--force', '--detach', head);
      writeFileSync(join(second.dir, 'file.txt'), 'second tree error\n'); refused('check'); refused('start', 'e2');
      ok('back');
      fs.unlinkSync(join(scratch, 'tree2.clean')); refused('back'); refused('start', 'e2');
    });
    it('when tree2 cannot be put back no run can start', () => {
      saved(); const second = createTree('tree2'); ok('save'); ok('check');
      writeFileSync(join(second.dir, 'leftover.txt'), 'error\n'); refused('back'); refused('start', 'e1');
      expect(gitAt(tree, 'status', '--porcelain', '--untracked-files=all')).toBe('?? node_modules');
    });
    it('a second attempt finds the same active tree', () => {
      saved(); ok('start', 'e1'); writeFileSync(join(tree, 'file.txt'), 'interrupted error\n');
      refused('check'); expect(ok('back').stdout).toBe('CLEAN (tree)\n'); ok('start', 'e1');
      createTree('tree2'); refused('back'); refused('start', 'e1');
      ok('save'); ok('check'); ok('start', 'e1'); refused('check');
      expect(ok('back').stdout).toBe('CLEAN (tree2)\n'); ok('start', 'e1');
    });
    it('no second run without an end and a clean check', () => {
      ok('save'); refused('start', 'e1'); ok('check'); ok('start', 'e1'); refused('start', 'e2');
      refused('end', 'e2', '0'); ok('end', 'e1', '0'); refused('start', 'e2');
      ok('check'); ok('start', 'e2'); ok('end', 'e2', '0'); ok('back'); ok('start', 'e3');
    });
    it('refused duplicate start neither executes tests nor closes the existing run', () => {
      saved(); ok('start', 'e1'); const before = logText();
      shim('probe-tests', '#!/bin/sh\nprintf ran > "$HOME/tests-ran"\n');
      const command = prompt(fake.calls[0]).match(/`(sh .* start e1 && env .* npx vitest run <test file>; sh .* end e1 \$\?)`/);
      expect(command).not.toBeNull();
      const result = exec('sh', ['-c', command[1].replace('npx vitest run <test file>', 'probe-tests')]);
      expect(result.status).toBe(97); expect(logText()).toBe(before);
      expect(fs.existsSync(join(env.HOME, 'tests-ran'))).toBe(false);
      ok('end', 'e1', '0');
    });
    it.each(['0', '1'])('end keeps the exit code of the tests: %s', code => {
      saved(); ok('start', 'e1'); const result = run('end', 'e1', code);
      expect(result.status).toBe(Number(code)); expect(result.stdout).toBe(`TESTS ENDED (e1): exit ${code}\n${code === '1' ? 'This is a caught error only if the output of the tests names a failed test.\n' : ''}`);
      expect(logText()).toContain(`tree end e1 exit ${code}\n`);
    });
    it('failed audit-log writes refuse every command without accepting a result', () => {
      const clock = '#!/bin/sh\nprintf \'%s\\n\' \'2026-12-01T20:00:00Z\'\n';
      function refusesAppend(...args) {
        const logPath = join(scratch, 'probe.log');
        const before = fs.existsSync(logPath) ? logText() : null;
        // Keep the log readable for last(), then cause a real append failure at the clock call.
        // A directory refuses writes even when the test runner has elevated permissions.
        shim('date', `#!/bin/sh
if [ -f "$TMPDIR/probe.log" ]; then
  mv "$TMPDIR/probe.log" "$TMPDIR/probe.log.before-write" || exit 1
fi
mkdir "$TMPDIR/probe.log" || exit 1
printf '%s\\n' '2026-12-01T20:00:00Z'
`);
        try {
          const result = refused(...args);
          expect(result.stdout).toContain('the probe log could not be written');
          expect(result.stdout).not.toContain('TESTS ENDED');
          expect(statSync(logPath).isDirectory()).toBe(true);
          if (before !== null) expect(readFileSync(join(scratch, 'probe.log.before-write'), 'utf8')).toBe(before);
        } finally {
          fs.rmdirSync(logPath);
          if (before !== null) fs.renameSync(join(scratch, 'probe.log.before-write'), logPath);
          shim('date', clock);
        }
      }
      refusesAppend('save'); expect(fs.existsSync(cleanFile())).toBe(false); refused('start', 'e1'); saved();
      refusesAppend('check'); refusesAppend('back'); refusesAppend('start', 'e1');
      ok('start', 'e1'); refusesAppend('end', 'e1', '0'); refusesAppend('end', 'e1', '1');
      refused('check'); refused('start', 'e2'); ok('end', 'e1', '0'); ok('back');
      writeFileSync(join(tree, 'file.txt'), 'error\n'); refusesAppend('check'); ok('back');
    });
    it('end refuses real runner-launch failures without counting the error', () => {
      saved();
      writeFileSync(join(env.HOME, 'blocked-runner'), '#!/bin/sh\nprintf ran > "$HOME/tests-ran"\n', { mode: 0o644 });
      function refusesLaunch(command, code) {
        ok('start', 'e1'); const before = logText();
        const launch = exec('sh', ['-c', command]); expect(launch.status).toBe(code);
        const result = refused('end', 'e1', String(launch.status));
        expect(result.stdout).not.toContain('TESTS ENDED'); expect(logText()).toBe(before);
        expect(fs.existsSync(join(env.HOME, 'tests-ran'))).toBe(false);
        refused('check'); refused('start', 'e2'); ok('back');
      }
      refusesLaunch('"$HOME/blocked-runner"', 126);
      refusesLaunch('"$HOME/missing-runner"', 127);
      ok('start', 'e1'); ok('end', 'e1', '0'); ok('back');
    });
    it('a new file that git ignores is reported until it is deleted', () => {
      mkdirSync(join(tree, 'build')); writeFileSync(join(tree, 'build/before.js'), 'made before save\n');
      fs.appendFileSync(join(tree, '.git/info/exclude'), 'build/\nout/\n');
      saved(); expect(readFileSync(cleanFile(), 'utf8')).toContain('ignored build/\n');
      ok('start', 'e1'); mkdirSync(join(tree, 'out')); writeFileSync(join(tree, 'out/made.js'), 'built from e1\n'); ok('end', 'e1', '0');
      refused('back'); refused('check'); refused('start', 'e2');
      rmSync(join(tree, 'out'), { recursive: true }); ok('back'); ok('start', 'e2');
    });
    it('a check refuses when the probe log cannot be read, so an open run stays open', () => {
      saved(); ok('start', 'e1'); const before = logText();
      shim('tail', '#!/bin/sh\nexit 1\n');
      expect(refused('check').stdout).toContain('the probe log could not be read'); refused('start', 'e2');
      expect(logText()).toBe(before); fs.unlinkSync(join(root, 'bin/tail')); ok('end', 'e1', '0');
    });
    it('two starts at the same moment never give two accepted runs', () => {
      saved();
      // The other start appends its line between this start's look at the log and its own line.
      shim('date', `#!/bin/sh
printf '%s\\n' '2026-12-01T20:00:00Z tree start e2' >> "$TMPDIR/probe.log"
printf '%s\\n' '2026-12-01T20:00:00Z'
`);
      expect(refused('start', 'e1').stdout).toContain('at the same moment');
      expect(logText()).toMatch(/tree check ok\n.*tree start e2\n.*tree start e1\n$/);
      refused('end', 'e2', '1'); refused('end', 'e1', '97'); refused('start', 'e3');
      shim('date', "#!/bin/sh\nprintf '%s\\n' '2026-12-01T20:00:00Z'\n"); ok('back'); ok('start', 'e1');
    });
    it.each(['2', '75', '124', '125', '130', '137', '143', '255', '256', '257', '99999999999999999999'])('end refuses an exit code that finished tests do not give: %s', code => {
      saved(); ok('start', 'e1'); const before = logText();
      expect(refused('end', 'e1', code).stdout).not.toContain('TESTS ENDED'); expect(logText()).toBe(before);
      ok('end', 'e1', '0');
    });
    it.each([undefined, '97', 'word'])('end refuses an invalid test exit code: %s', code => {
      saved(); ok('start', 'e1'); const before = logText();
      refused('end', 'e1', ...(code === undefined ? [] : [code])); expect(logText()).toBe(before);
      ok('end', 'e1', '0');
    });
    it('interrupted-run recovery is distinguishable from an ordinary check', () => {
      saved(); ok('start', 'e1'); const before = logText(); refused('check'); expect(logText()).toBe(before);
      ok('back'); expect(logText()).toContain('tree start e1\n2026-12-01T20:00:00Z tree back ok\n');
      ok('check'); expect(logText()).toMatch(/tree check ok\n$/);
    });
    it('a repeated error counts once', () => {
      saved(); ok('start', 'e1'); ok('back'); ok('start', 'e1'); expect(run('end', 'e1', '1').status).toBe(1);
      ok('back'); ok('start', 'e1'); ok('end', 'e1', '0'); ok('back'); ok('start', 'e2'); ok('back');
      const ended = [...logText().matchAll(/ tree end (e\d+) exit /g)].map(match => match[1]);
      expect(ended).toEqual(['e1', 'e1']); expect(new Set(ended)).toEqual(new Set(['e1']));
    });

    // Mutate only the script extracted from the fake reviewer's prompt, in its temp fixture.
    // Each named acceptance assertion must throw under its mutant; no production file is changed.
    const replacements = {
      M3: ['case "$p" in "$N check ok"|"$N back ok") ;; *) no \'no clean check since the last run\' ;; esac', ':'],
      M4: [' --untracked-files=all', ''],
      M5: [' --force', ''],
      M6: ['N=tree; if [ -e "$TMPDIR/tree2" ]; then N=tree2; fi', 'N=tree'],
      M7: ['"$T.clean"', '"$TMPDIR/tree.clean"'],
      M8: ["[ -s \"$T.clean\" ] || dirty 'no saved clean state'", '[ -s "$T.clean" ] || { S=$(state); printf \'%s\\n\' "$S" > "$T.clean"; }'],
      M9: ['printf \'%s -> %s\\n\' "$p" "$t"', 'printf \'%s\\n\' "$p"'],
      M10: ['s=$(git -C "$T" -c core.hooksPath=/dev/null status --porcelain --untracked-files=all) || return 1', 's=$(git -C "$T" -c core.hooksPath=/dev/null status --porcelain --untracked-files=all)'],
      M11: ['case "$3" in 0|1) ;; *) no \'only exit code 0 or 1 can come from finished tests, so there is no run to end\' ;; esac', 'case "$3" in 0|1|97) ;; *) no \'only exit code 0 or 1 can come from finished tests, so there is no run to end\' ;; esac'],
      M12: ['log "$C ok"', 'log "check ok"'],
    };
    it.each([
      ['M3', 'no second run without an end and a clean check'],
      ['M4', 'each leftover is reported: added'],
      ['M5', 'back clears every leftover that git tracks: changed'],
      ['M6', 'with tree2 every command uses tree2 and its own clean state'],
      ['M7', 'with tree2 every command uses tree2 and its own clean state'],
      ['M8', 'a missing clean state is not clean'],
      ['M9', 'a changed dependency link is reported: retargeted'],
      ['M10', 'a failed git command is not clean: status'],
      ['M11', 'end refuses an invalid test exit code: 97'],
      ['M12', 'interrupted-run recovery is distinguishable from an ordinary check'],
    ])('%s turns the named script guarantee red: %s', id => {
      const [from, to] = replacements[id];
      const original = readFileSync(script, 'utf8'); expect(original).toContain(from);
      writeFileSync(script, original.replaceAll(from, to));
      let guarantee;
      if (id === 'M3') {
        ok('save'); guarantee = () => refused('start', 'e1');
      } else if (id === 'M4') {
        gitAt(tree, 'config', 'status.showUntrackedFiles', 'no'); saved();
        writeFileSync(join(tree, 'added.txt'), 'error\n'); guarantee = () => refused('check');
      } else if (id === 'M5') {
        saved(); writeFileSync(join(tree, 'file.txt'), 'error\n'); guarantee = () => ok('back');
      } else if (id === 'M6' || id === 'M7') {
        saved(); createTree('tree2'); guarantee = () => { ok('save'); ok('check'); };
      } else if (id === 'M8') {
        saved(); fs.unlinkSync(cleanFile());
        guarantee = () => refused('check');
      } else if (id === 'M9') {
        saved(); fs.unlinkSync(join(tree, 'node_modules')); mkdirSync(join(root, 'other-deps'));
        fs.symlinkSync(join(root, 'other-deps'), join(tree, 'node_modules')); guarantee = () => refused('check');
      } else if (id === 'M10') {
        fs.unlinkSync(join(tree, 'node_modules')); saved();
        shim('git', '#!/bin/sh\ncase "$5" in status) exit 1 ;; esac\nexec /usr/bin/git "$@"\n');
        guarantee = () => refused('check');
      } else if (id === 'M11') {
        saved(); ok('start', 'e1'); guarantee = () => refused('end', 'e1', '97');
      } else if (id === 'M12') {
        saved(); ok('start', 'e1'); ok('back'); guarantee = () => expect(logText()).toContain('tree back ok\n');
      }
      expect(guarantee).toThrow();
    });

    // A refusal-line inventory is checked below. Each row runs its assertion against both
    // the shipped prompt and a fixture-only mutant, so a mapped but surviving mutant fails CI.
    const guardMutations = [
      ['M13', 'save refuses a tree that is already dirty: another commit', '[ "$h" = "$H" ] || return 1', ':', 'wrong-head'],
      ['M14', 'save refuses a tree that is already dirty: other link', "case \"$l\" in '?? node_modules'|'?? '*/node_modules) ;; *) exit 1 ;; esac", ':', 'other-link'],
      ['M15', 'a stale lock refuses without changing history', "|| no 'another command holds probe.lock; if it crashed, confirm it stopped before removing the lock'", '|| :', 'lock'],
      ['M16', 'missing or empty audit log refuses check after save', "p=$(last) || no 'the probe log could not be read or is missing or empty'", 'p=$(last) || :', 'lost-log'],
      ['M17', 'an unreadable audit log refuses check', 'last() { [ -s "$L" ] || return 1; l=$(tail -n 1 "$L" 2>/dev/null) || return 1; [ -n "$l" ] || return 1;', 'last() { l=$(tail -n 1 "$L" 2>/dev/null);', 'unreadable-log'],
      ['M18', 'save refuses an unreadable dependency link', 't=$(readlink -n "$T/$p" && printf .) || return 1', 't=$(readlink -n "$T/$p" && printf .) || :', 'readlink'],
      ['M19', 'save refuses a failed head read', 'h=$(git -C "$T" rev-parse HEAD) || return 1', 'h=$(git -C "$T" rev-parse HEAD) || :', 'rev-parse'],
      ['M20', 'save refuses a failed ignored-path read', 'i=$(git -C "$T" ls-files --others --ignored --exclude-standard --directory) || return 1', 'i=$(git -C "$T" ls-files --others --ignored --exclude-standard --directory) || :', 'ls-files'],
      ['M21', 'save refuses a failed ignored-directory walk', 'entries=$(find "$T/$p" -print) || exit 1', 'entries=$(find "$T/$p" -print) || :', 'find'],
      ['M22', 'save propagates dependency-link read failures', 'link || exit 1', 'link || :', 'readlink'],
      ['M22-ignored', 'save propagates ignored dependency-link read failures', 'link || exit 1', 'link || :', 'ignored-readlink'],
      ['M23', 'save refuses a failed ignored-file hash', 'digest=$(git -C "$T" hash-object --no-filters -- "$f") || exit 1', 'digest=$(git -C "$T" hash-object --no-filters -- "$f") || :', 'hash-object'],
      ['M24', 'save refuses an unsupported ignored file type', '\n          exit 1\n', '\n          :\n', 'fifo'],
      ['M25', 'save propagates failures within an ignored directory', 'done || exit 1', 'done || :', 'ignored-readlink'],
      ['M26', 'save propagates failures across ignored directories', 'done || return 1', 'done || :', 'ignored-readlink'],
      ['M27', 'check refuses a failed state even when its output matches', "S=$(state) || dirty 'git failed, another commit is checked out, or a file differs'", 'S=$(state) || :', 'partial-state'],
      ['M28', 'check compares the saved dependency target', '[ "$S" = "$(cat "$T.clean")" ] || dirty \'the tree differs from its saved clean state; see git status --ignored, then look for empty folders and changed permissions\'', ':', 'retargeted'],
      ['M29', 'save refuses to replace an existing snapshot', '[ ! -e "$T.clean" ] || no \'a clean state is already saved\'', ':', 'saved-state'],
      ['M30', 'save propagates a failed state read', "S=$(state) || dirty 'only node_modules links may differ from the head commit'", 'S=$(state) || :', 'wrong-head'],
      ['M31', 'save refuses a failed snapshot write', "|| no 'the clean state could not be saved'", '|| :', 'snapshot-write'],
      ['M32', 'no clean check while a run remains open', 'case "$p" in *\' start \'*) no \'a run has not ended\' ;; esac', ':', 'open-run'],
      ['M33', 'back refuses a failed checkout', "|| dirty 'git could not go back to the head commit'", '|| :', 'checkout'],
      ['M34', 'start refuses a concurrent external log append', '|| no \'another command used the log at the same moment\'', '|| :', 'external-append'],
      ['M35', 'end refuses a different run identifier', '[ "$(last)" = "$N start $E" ] || no \'this is not the run that was started last\'', ':', 'wrong-run'],
      ['M36', 'unknown commands refuse', "*) no 'unknown command' ;;", '*) : ;;', 'unknown'],
      ['M37', 'save refuses an audit-log write failure', "|| no 'the probe log could not be written'", '|| :', 'log-write'],
      ['M38', 'refusals exit with 97', 'exit 97; }', 'exit 0; }', 'wrong-head'],
      ['M39', 'dirty trees stop before any clean authorization', 'dirty() { log "not clean: $1"; no "$1"; }', 'dirty() { log "not clean: $1"; :; }', 'wrong-head'],
      ['M40', 'save refuses a failed ignored-entry sort', 'entries=$(printf \'%s\\n\' "$entries" | LC_ALL=C sort) || exit 1', 'entries=$(printf \'%s\\n\' "$entries" | LC_ALL=C sort) || :', 'sort'],
      ['M41', 'save refuses a failed permission read', 'm=$(ls -ld "$f") || exit 1', 'm=$(ls -ld "$f") || :', 'ls'],
      ['M42', 'check refuses a changed ignored-file permission', "'file %.10s", "'file %.1s", 'file-mode'],
      ['M43', 'check refuses a changed ignored-directory permission', "'directory %.10s", "'directory %.1s", 'directory-mode'],
      ['M44', 'a run started just before the lock refuses the racing check', ...lockOrder(), 'lock-order'],
      ['M45', 'check refuses a leftover empty folder', ' -o -type d -empty -print', '', 'empty-folder'],
      ['M46', 'check refuses a changed folder permission', ' -o -type d ! -perm -700 -print', '', 'folder-mode'],
      ['M47', 'check refuses a changed tracked-file permission', ' -o -type f ! -perm -600 -print', '', 'tracked-mode'],
      ['M48', 'save refuses a failed leftover search', '-type f ! -perm -600 -print) || return 1', '-type f ! -perm -600 -print) || :', 'leftover-find'],
      ['M49', 'save refuses a failed leftover sort', 'odd=$(printf \'%s\\n\' "$odd" | LC_ALL=C sort) || return 1', 'odd=$(printf \'%s\\n\' "$odd" | LC_ALL=C sort) || :', 'leftover-sort'],
      ['M50', 'a tree that is not its own is refused', "|| no 'the tree is a link or not its own work tree'", '|| :', 'own-tree'],
    ];
    // The order mutation for "the lock is held from before the audit log is read": move the read above it.
    // Cut from the module text: the prompt script is not loaded yet when these rows are built.
    function lockOrder() {
      const lockAt = source.indexOf('mkdir "$TMPDIR/probe.lock"'), readAt = source.indexOf('if [ "$C" != save ]');
      const lock = source.slice(lockAt, readAt), read = source.slice(readAt, source.indexOf('link() {'));
      return [lock + read, read + lock];
    }
    it('every refusal line has a mutation row that reddens a named guarantee', () => {
      const targets = [...Object.values(replacements).filter(([from]) => /\|\||\*\)/.test(from)),
        // The order row quotes the whole lock and log-read block, so it must not stand in for their own rows.
        ...guardMutations.filter(row => row[4] !== 'lock-order').map(([, , from, to]) => [from, to])];
      const lines = judge.PROBE_TREE_SCRIPT.split('\n').filter(line =>
        /\|\|\s*(?:no\b|dirty\b|return 1\b|exit 1\b)|\*\)\s*(?:no\b|exit 1\b)|^\s*exit 1\b|exit 97; }|no "\$1"/.test(line));
      expect(lines.length).toBeGreaterThan(20);
      expect(lines.filter(line => !targets.some(([from]) => line.includes(from.trim()) || from.includes(line.trim())))).toEqual([]);
    });
    function refusalScenario(scenario) {
      const failedGit = operation => shim('git', `#!/bin/sh\nif [ "$3" = "${operation}" ] || [ "$5" = "${operation}" ]; then /usr/bin/git "$@"; exit 1; fi\nexec /usr/bin/git "$@"\n`);
      const ignored = () => {
        mkdirSync(join(tree, 'build')); writeFileSync(join(tree, 'build/file'), 'saved\n');
        fs.appendFileSync(join(tree, '.git/info/exclude'), 'build/\n');
      };
      if (scenario === 'wrong-head') gitAt(tree, 'checkout', '--quiet', '--detach', base);
      else if (scenario === 'other-link') fs.symlinkSync(join(root, 'deps'), join(tree, 'other-link'));
      else if (scenario === 'own-tree') {
        saved(); fs.renameSync(join(tree, '.git'), join(scratch, 'store')); fs.symlinkSync(join(scratch, 'store'), join(tree, '.git'));
        return () => refused('check');
      }
      else if (scenario === 'readlink') shim('readlink', '#!/bin/sh\n/usr/bin/readlink "$@"\nexit 1\n');
      else if (scenario === 'rev-parse' || scenario === 'ls-files') failedGit(scenario);
      // The leftover search is the only find whose first argument is ".".
      else if (scenario === 'find') { ignored(); shim('find', '#!/bin/sh\n[ "$2" = -mindepth ] && exec /usr/bin/find "$@"\n/usr/bin/find "$@"\n[ "$1" = . ] && exit 0\nexit 1\n'); }
      else if (scenario === 'leftover-find') shim('find', '#!/bin/sh\n/usr/bin/find "$@" || exit 1\n[ "$1" != . ]\n');
      else if (scenario === 'leftover-sort') { mkdirSync(join(tree, 'src/new')); shim('sort', '#!/bin/sh\n/usr/bin/sort "$@"\nexit 1\n'); }
      else if (['empty-folder', 'folder-mode', 'tracked-mode'].includes(scenario)) {
        return () => {
          saved();
          const target = join(tree, scenario === 'tracked-mode' ? 'src/file.js' : scenario === 'folder-mode' ? 'src' : 'src/new');
          if (scenario === 'empty-folder') mkdirSync(target); else fs.chmodSync(target, scenario === 'folder-mode' ? 0o555 : 0o444);
          try { refused('check'); } finally { if (scenario === 'folder-mode') fs.chmodSync(target, 0o755); }
        };
      }
      else if (scenario === 'sort') { ignored(); shim('sort', '#!/bin/sh\n/usr/bin/sort "$@"\nexit 1\n'); }
      else if (scenario === 'hash-object') { ignored(); failedGit('hash-object'); }
      else if (scenario === 'ls') { ignored(); shim('ls', '#!/bin/sh\n/bin/ls "$@"\nexit 1\n'); }
      else if (scenario === 'file-mode' || scenario === 'directory-mode') {
        ignored();
        const target = join(tree, scenario === 'file-mode' ? 'build/file' : 'build');
        fs.chmodSync(target, 0o755);
        // Save inside the guarantee: the mutant must write and compare its own snapshot.
        return () => { saved(); fs.chmodSync(target, 0o700); refused('check'); };
      } else if (scenario === 'lock-order') {
        saved();
        shim('mkdir', `#!/bin/sh
case "$1" in */probe.lock)
  if [ ! -e "$TMPDIR/race" ]; then
    printf started > "$TMPDIR/race"
    sh "$TMPDIR/probe.sh" start e1 > "$TMPDIR/raced-start"
  fi ;;
esac
exec /bin/mkdir "$@"
`);
        return () => refused('check');
      }
      else if (scenario === 'fifo') { ignored(); expect(exec('mkfifo', [join(tree, 'build/pipe')]).status).toBe(0); }
      else if (scenario === 'ignored-readlink') {
        ignored(); fs.unlinkSync(join(tree, 'node_modules')); fs.symlinkSync(join(root, 'deps'), join(tree, 'build/link'));
        shim('readlink', '#!/bin/sh\nexit 1\n');
      } else if (scenario === 'snapshot-write') {
        shim('date', '#!/bin/sh\nmkdir "$TMPDIR/tree.clean"\nprintf clock\n');
      } else if (scenario === 'log-write') mkdirSync(join(scratch, 'probe.log'));
      else {
        saved();
        if (scenario === 'lock') mkdirSync(join(scratch, 'probe.lock'));
        else if (scenario === 'lost-log') fs.unlinkSync(join(scratch, 'probe.log'));
        else if (scenario === 'unreadable-log') shim('tail', '#!/bin/sh\nexit 1\n');
        else if (scenario === 'partial-state') shim('git', '#!/bin/sh\n/usr/bin/git "$@"\nif [ "$5" = status ]; then printf "?? other-link\\n"; fi\n');
        else if (scenario === 'retargeted') {
          fs.unlinkSync(join(tree, 'node_modules')); fs.symlinkSync(join(root, 'home'), join(tree, 'node_modules'));
        } else if (scenario === 'saved-state') {
          shim('git', '#!/bin/sh\nif [ "$3" = rev-parse ]; then rm "$TMPDIR/tree.clean"; fi\nexec /usr/bin/git "$@"\n');
        } else if (scenario === 'open-run' || scenario === 'wrong-run') ok('start', 'e1');
        else if (scenario === 'checkout') failedGit('checkout');
        else if (scenario === 'external-append') shim('date', '#!/bin/sh\nprintf "clock tree start e2\\n" >> "$TMPDIR/probe.log"\nprintf clock\n');
        if (scenario === 'saved-state') return () => refused('save');
        if (scenario === 'checkout') return () => refused('back');
        if (scenario === 'external-append') return () => refused('start', 'e1');
        if (scenario === 'wrong-run') return () => refused('end', 'e2', '0');
        if (scenario === 'unknown') return () => refused('unknown');
        return () => refused('check');
      }
      return () => {
        refused('save');
        if (scenario === 'snapshot-write') expect(statSync(cleanFile()).isDirectory()).toBe(true);
        else expect(fs.existsSync(cleanFile())).toBe(false);
      };
    }
    it.each(guardMutations.flatMap(row => ['original', 'mutant'].map(mode => [...row, mode])))('%s guards %s (%s → %s; %s, %s)', (_id, _name, from, to, scenario, mode) => {
      const guarantee = refusalScenario(scenario);
      if (mode === 'mutant') {
        const original = readFileSync(script, 'utf8'); expect(original).toContain(from);
        writeFileSync(script, original.replaceAll(from, to)); expect(guarantee).toThrow();
      } else guarantee();
    });
  });
  it.each([
    ['invalid retries refuse before allocation', { retries: -1 }, /retries/],
    ['invalid fractional retries refuse before allocation', { retries: 0.5 }, /retries/],
    ['invalid NaN retries refuse before allocation', { retries: NaN }, /retries/],
    ['oversized retries refuse before allocation', { retries: 4 }, /retries/],
    ['invalid effort refuses before allocation', { effort: 'invalid' }, /effort/],
    ['invalid budget refuses before allocation: zero', { budget: 0 }, /budget/],
    ['invalid budget refuses before allocation: negative', { budget: -1 }, /budget/],
    ['invalid budget refuses before allocation: string', { budget: '5' }, /budget/],
    ['a non-canonical sessionId refuses before allocation', { sessionId: 'invalid' }, /canonical lowercase UUID/],
    ['an empty model refuses before allocation', { model: '' }, /model/],
    ["a forbidden-argv model ('--bare') refuses before allocation", { model: '--bare' }, /refusing to spawn with --bare/],
    ['an empty tool list refuses before allocation', { allowedTools: [] }, /allowedTools/],
    ['an invalid mandate refuses before allocation', { mandate: '' }, /mandate/],
    ['an invalid shape refuses before allocation', { shape: null }, /shape/],
    ['a missing cwd refuses before allocation', { cwd: null }, /no `cwd`/],
  ])('%s', async (_name, overrides, error) => {
    await expect(judge.judgeSpawn({ ...request, ...overrides })).rejects.toThrow(error);
    expect(dirs(root)).toEqual([]); expect(log).not.toHaveBeenCalled(); expect(fake.spawnFn).not.toHaveBeenCalled();
  });

  const scope = scanScope();
  it.runIf(!scope || scope.has('scripts/lib/judge-spawn.mjs'))('judge-spawn.mjs imports the same module specifiers as today', () => {
    const repoRoot = join(root, 'source-fixture'); mkdirSync(join(repoRoot, 'scripts/lib'), { recursive: true });
    writeFileSync(join(repoRoot, 'scripts/lib/judge-spawn.mjs'), source);
    const inspected = readFileSync(join(repoRoot, 'scripts/lib/judge-spawn.mjs'), 'utf8');
    const specifiers = [...inspected.matchAll(/^import[\s\S]*?\bfrom\s+['"]([^'"]+)['"]/gm)].map(match => match[1]);
    expect(specifiers.sort()).toEqual(['./claude-helper-route.mjs', 'node:child_process', 'node:crypto', 'node:url',
      'node:path', 'node:fs', '../operations/session-role.mjs', './gh-app-shim.mjs', './provider-quota-hold.mjs', './constellation-repos.mjs',
      './bounded-child.mjs', // REVIEWER-KILL-ENDS-CHILDREN: the shared process-tree stop
      './lane-git-hardening.mjs'].sort()); // a reviewer with a scratch folder gets no inherited Git paths
    expect(inspected).not.toContain('web-everything/web-everything');
  });
  it('ai-routing pins still hold', () => {
    expect(source.match(/model = resolveClaudeHelperRoute\(\).model/g)).toHaveLength(2);
  });

  it('parent termination while the child runs leaves the dir', async () => {
    // Execute the actual module text with dependency ports in a temporary tree, never a live clone or CLI.
    sourceFixture(root, source);
    const pidFile = join(root, 'child.pid'); const childFile = join(root, 'sleeping-cli.mjs');
    writeFileSync(childFile, keepAliveScript({ anchorPid: process.pid, maxLifetimeMs: 30000,
      prelude: "import { writeFileSync } from 'node:fs'; writeFileSync(process.argv[2], String(process.pid));",
      postlude: "process.stdout.write('ready');",
    }));
    const parentFile = join(root, 'parent.mjs');
    writeFileSync(parentFile, `import { spawn } from 'node:child_process'; import { judgeSpawn } from './lib/judge-spawn.mjs';
      const Clock = Date; globalThis.Date = class extends Clock {
        constructor(...args) { super(...(args.length ? args : [${JSON.stringify(NOW)}])); }
        static now() { return ${Date.parse('2026-12-01T20:00:00.000Z')}; }
      };
      await judgeSpawn({ ...${JSON.stringify({ ...request, spawnFn: undefined, log: undefined })},
        spawnFn: (_cli, _argv, opts) => { const child = spawn(process.execPath, [${JSON.stringify(childFile)}, ${JSON.stringify(pidFile)}], opts);
          child.stdout.once('data', () => process.send({ ready: true })); return child; } });`);
    const parent = spawn(process.execPath, [parentFile], { cwd: root, env: { TMPDIR: root }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    let childPid;
    const exited = once(parent, 'exit');
    try {
      const ready = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('fixture parent readiness timed out')), 5000);
        parent.once('message', value => { clearTimeout(timer); resolve(value); });
        parent.once('error', error => { clearTimeout(timer); reject(error); });
        parent.once('exit', () => { clearTimeout(timer); reject(new Error('fixture parent exited before readiness')); });
      });
      expect(ready).toEqual({ ready: true }); childPid = Number(readFileSync(pidFile, 'utf8'));
      expect(Number.isInteger(childPid) && childPid > 1).toBe(true);
      expect(parent.kill('SIGTERM')).toBe(true); expect((await exited)[1]).toBe('SIGTERM');
      expect(dirs(root)).toHaveLength(1); expect(statSync(join(probeRoot, dirs(root)[0])).isDirectory()).toBe(true);
    } finally {
      if (parent.exitCode === null && parent.signalCode === null) { parent.kill('SIGKILL'); await exited; }
      if (childPid === undefined) { try { childPid = Number(readFileSync(pidFile, 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; } }
      if (Number.isInteger(childPid) && childPid > 1) {
        try { process.kill(childPid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
        await new Promise((resolve, reject) => {
          const deadline = performance.now() + 5000;
          const check = () => {
            try { process.kill(childPid, 0); } catch (error) { if (error.code === 'ESRCH') { resolve(); return; } reject(error); return; }
            if (performance.now() >= deadline) { reject(new Error('fixture child did not terminate within 5s')); return; }
            setTimeout(check, 25);
          }; check();
        });
      }
    }
  }, 15000);
});
