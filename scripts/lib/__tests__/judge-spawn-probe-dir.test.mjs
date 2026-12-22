/** @repo-scanning-test scope=files — the dependency pin reads an injected temporary source tree. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter, once } from 'node:events';
import { spawn } from 'node:child_process';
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
import source from '../judge-spawn.mjs?raw';
import { scanScope } from '../repo-scan-tests.mjs';
import { CONSTELLATION_REPOS } from '../constellation-repos.mjs';
import { keepAliveScript } from '../test-keepalive.mjs';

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
  writeFileSync(join(lib, 'provider-quota-hold.mjs'), 'export const quotaHoldRow = () => null;');
  writeFileSync(join(lib, 'bounded-child.mjs'), 'export const killProcessTree = () => []; export const listMarkedPids = () => [];');
  writeFileSync(join(lib, 'constellation-repos.mjs'), `export const CONSTELLATION_REPOS = ${JSON.stringify(CONSTELLATION_REPOS)};`);
  return join(lib, 'judge-spawn.mjs');
}

// Compile the actual module, then inject every dependency and process/clock port. No test-only
// branch or IO bypass is added to production, and no generated module needs Vite's temp-path resolver.
const compiled = transformSync(source, { format: 'cjs', platform: 'node', logLevel: 'silent' }).code;
function loadJudge({ root, driver, processPort, failAttribution = false }) {
  const modules = {
    'node:fs': { ...fs, existsSync: () => false, writeFileSync: (...args) => {
      if (failAttribution && String(args[0]).endsWith('/.we-probe.json')) {
        throw Object.assign(new Error('fixture attribution denied'), { code: 'EACCES' });
      }
      return writeFileSync(...args);
    } },
    'node:child_process': { spawn: () => { throw new Error('fixture requires spawnFn'); } },
    'node:path': path, 'node:url': url, 'node:crypto': crypto,
    './claude-helper-route.mjs': { CLAUDE_HELPER_MODEL_DEFAULT: 'haiku', resolveClaudeHelperRoute: () => ({ model: 'haiku' }) },
    '../operations/session-role.mjs': { markWorkerEnv: env => markWorkerEnv(env, {
      map: { accounts: { fixture: { configDir: join(root, 'unused') } }, daemons: {}, enforce: true, '*': 'refuse' },
    }) },
    './gh-app-shim.mjs': { sanitizeSpawnEnv },
    './provider-quota-hold.mjs': { quotaHoldRow: () => null },
    './bounded-child.mjs': {}, // used only when a juror with a real pid is stopped
    './constellation-repos.mjs': { CONSTELLATION_REPOS },
  };
  Object.assign(processPort, { cwd: () => driver, execPath: join(root, 'fake-node'), env: {}, stderr: { write() {} } });
  const module = { exports: {} };
  runInNewContext(compiled, { module, exports: module.exports, require: specifier => {
    if (!Object.hasOwn(modules, specifier)) throw new Error(`unprovided fixture dependency: ${specifier}`);
    return modules[specifier];
  }, process: processPort, Date, Math, setTimeout, clearTimeout, Buffer });
  return module.exports;
}

const SID = 'aaaaaaaa-bbbb-8ccc-9ddd-eeeeeeeeeeee';
const NOW = '2026-12-01T20:00:00.000Z';
const SHAPE = { type: 'object', properties: { verdict: { type: 'string' } }, required: ['verdict'] };
const OK = JSON.stringify({ is_error: false, stop_reason: 'tool_use', session_id: SID,
  structured_output: { verdict: 'accept' }, total_cost_usd: 0.02, duration_ms: 1, num_turns: 1, usage: {} });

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
    expect(fake.calls[0].opts.env).toEqual({ A: '1', TMPDIR: dir, TMP: dir, TEMP: dir, WE_CONVEYOR_WORKER: '1' });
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
    expect(judge.PROBE_DIR_RULE).toBe("Make every throwaway copy, clone or probe file under $TMPDIR, the scratch directory for this PR's review. Do not create other directories under /tmp or /private/tmp.");
    await judge.judgeSpawn({ ...request, sessionId: undefined });
    expect(prompt(fake.calls[0])).toBe(request.mandate + '\n\n' + judge.PROBE_DIR_RULE);
    expect(fake.calls[0].argv[fake.calls[0].argv.indexOf('--session-id') + 1]).toBe(judge.deriveSessionId(judge.sessionSeed([request.runId, request.lens])));
  });
  it('the created basename matches the S3 review-copy pattern', async () => {
    await judge.judgeSpawn(request);
    // DISK-HYGIENE.S3 review-copy regex; keep this compatibility subset literal.
    expect(basename(fake.calls[0].opts.env.TMPDIR)).toMatch(/^(rev|rv|review)(\d{3,6})[a-z]?([.-][A-Za-z0-9.-]{1,40})?$/);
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
      './bounded-child.mjs'].sort()); // REVIEWER-KILL-ENDS-CHILDREN: the shared process-tree stop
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
