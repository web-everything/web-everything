// @vitest-environment node
// Source contracts use a static raw import, so Vitest tracks the dependency without scanning checkout files.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter, once } from 'node:events';
import { PassThrough } from 'node:stream';
import { spawn } from 'node:child_process';
import { join, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { keepAliveScript } from '../test-keepalive.mjs';
import source from '../judge-spawn.mjs?raw';
import * as judge from '../judge-spawn.mjs';
import { mkdtempSync, writeFileSync } from 'node:fs';

vi.mock('node:fs', async (original) => {
  const fs = await original();
  return { ...fs, existsSync: () => false,
    mkdtempSync: vi.fn(fs.mkdtempSync), writeFileSync: vi.fn(fs.writeFileSync) };
});
// Exercise the real worker-mark and account refusal without reading a host account map or Keychain.
vi.mock('../claude-account.mjs', async (original) => ({
  ...await original(),
  loadAccountMap: () => ({ daemons: { 'com.we.fixture': 'missing' }, accounts: {} }),
}));
const fs = await vi.importActual('node:fs');
const REPO = 'web-everything/web-everything';
const SID = judge.deriveSessionId('probe-fixture');
const NOW = Date.parse('2026-12-01T20:00:00.000Z');
const MANDATE = 'Review the supplied change.';
const RULE = 'Make every throwaway copy, clone or probe file under $TMPDIR, the scratch directory for this PR\'s review. Do not create other directories under /tmp or /private/tmp.';
const VALUE = { verdict: 'accept' };
const OUTPUT = JSON.stringify({ structured_output: VALUE, session_id: SID, stop_reason: 'tool_use' });
const flag = (argv, key) => argv[argv.indexOf(key) + 1];

function fakeSpawn(modes = ['success']) {
  const calls = [];
  const fn = vi.fn((cli, argv, opts) => {
    const mode = modes[Math.min(calls.length, modes.length - 1)];
    calls.push({ cli, argv, opts });
    if (mode === 'throw') throw new Error('fixture spawn refusal');
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.stdin = new PassThrough();
    child.kill = vi.fn(() => { child.emit('close', null, 'SIGKILL'); return true; });
    queueMicrotask(() => {
      if (mode === 'timeout') return;
      if (mode === 'error') { child.emit('error', new Error('fixture child error')); return; }
      child.stdout.write(mode === 'invalid' ? 'not JSON' : OUTPUT);
      child.emit('close', mode === 'invalid' ? 7 : 0, null);
    });
    return child;
  });
  return { fn, calls };
}

describe('PR-bound probe directories (DISK-HYGIENE.S2)', () => {
  let root, probeRoot, cwd, logs, fake, retainFixture;
  beforeEach(() => {
    root = fs.mkdtempSync(join(tmpdir(), 'judge-probe-fixture-'));
    retainFixture = false;
    probeRoot = join(root, 'probes');
    cwd = join(root, '.lanes', 'fixture-pool', 'lane-731');
    fs.mkdirSync(probeRoot);
    fs.mkdirSync(cwd, { recursive: true });
    // Both the driver's cwd and juror lane are fixture inputs, including from an unrelated launch cwd.
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    vi.spyOn(Date, 'now').mockReturnValue(NOW);
    vi.spyOn(Math, 'random').mockReturnValue(0.25);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    logs = [];
    fake = fakeSpawn();
    mkdtempSync.mockClear();
    writeFileSync.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    if (retainFixture) process.stderr.write(`probe-fixture-retained: child-exit-unconfirmed ${root}\n`);
    else fs.rmSync(root, { recursive: true, force: true });
  });
  const request = (extra = {}) => ({
    mandate: MANDATE, input: 'fixture diff', shape: { type: 'object' }, model: 'fixture-model',
    sessionId: SID, runId: 'run-fixture', lens: 'correctness',
    allowedTools: ['Bash'], probeRepo: REPO, probePr: 7702,
    ...extra,
  });
  const probeLines = (lines) => lines.filter(line => line.startsWith('judge-spawn: probe-dir'));
  function run(extra = {}) {
    return judge.judgeSpawn(request({ cwd, probeRoot, retries: 0, cli: 'fixture-cli', now: () => NOW,
      env: { TMPDIR: join(root, 'caller'), TMP: 'caller-tmp', TEMP: 'caller-temp', A: '1' },
      spawnFn: fake.fn, log: line => logs.push(line), ...extra }));
  }
  function directory() {
    const names = fs.readdirSync(probeRoot);
    expect(names).toHaveLength(1);
    return join(probeRoot, names[0]);
  }
  async function noRedirect(extra, reason) {
    const env = { TMPDIR: join(root, 'caller'), TMP: 't', TEMP: 'e', A: '1', GH_TOKEN: 'x', GITHUB_TOKEN: 'y' };
    await run({ env, ...extra });
    const call = fake.calls.at(-1);
    expect(fs.readdirSync(probeRoot)).toEqual([]);
    expect(call.opts.env).toEqual({ TMPDIR: env.TMPDIR, TMP: 't', TEMP: 'e', A: '1', WE_CONVEYOR_WORKER: '1' });
    expect(flag(call.argv, '--append-system-prompt')).toBe(MANDATE);
    expect(probeLines(logs).at(-1)).toBe(`judge-spawn: probe-dir none (${reason})`);
  }

  it('an eligible juror spawns with TMPDIR, TMP and TEMP set to <root>/rev<PR>.XXXXXX', async () => {
    const result = await run();
    const dir = directory();
    expect(basename(dir)).toMatch(/^rev7702\.[A-Za-z0-9]{6}$/);
    expect(fake.calls[0].opts.env).toMatchObject({ TMPDIR: dir, TMP: dir, TEMP: dir });
    expect(JSON.parse(fs.readFileSync(join(dir, '.we-probe.json'), 'utf8'))).toEqual({
      runId: 'run-fixture', lens: 'correctness', pr: 7702, repo: REPO, sessionId: SID,
      createdAt: new Date(NOW).toISOString(),
    });
    expect(writeFileSync).toHaveBeenCalledWith(join(dir, '.we-probe.json'), expect.any(String), { flag: 'wx' });
    expect(probeLines(logs)).toEqual([`judge-spawn: probe-dir ${basename(dir)} created`]);
    expect(result.value).toEqual(VALUE);
  });
  it('PR 99 and 1000000 get no redirect; 100 and 999999 do', async () => {
    for (const probePr of [99, 1000000]) await noRedirect({ probePr }, 'pr-out-of-range');
    for (const probePr of [100, 999999]) {
      await run({ probePr });
      expect(basename(fake.calls.at(-1).opts.env.TMPDIR)).toMatch(new RegExp(`^rev${probePr}\\.`));
    }
    expect(fs.readdirSync(probeRoot)).toHaveLength(2);
  });
  it('PR 0, negative, non-integer and string get no redirect', async () => {
    for (const probePr of [0, -1, 7702.5, '7702', NaN, Infinity, null]) await noRedirect({ probePr }, 'pr-out-of-range');
  });
  it('a foreign repo gets no redirect, even when its PR number matches a closed web-everything PR', async () => {
    for (const probeRepo of ['foreign/repo', 'Web-Everything/web-everything', '', null]) await noRedirect({ probeRepo }, 'not-we-repo');
  });
  it('a tool-free juror, or one without probePr or probeRepo, gets no redirect', async () => {
    await noRedirect({ allowedTools: null, probeRepo: null, probePr: null }, 'tool-free');
    await noRedirect({ allowedTools: ['Read'] }, 'tool-free');
    await noRedirect({ probeRepo: undefined, probePr: undefined }, 'not-we-repo');
    await noRedirect({ probeRepo: undefined }, 'not-we-repo');
    await noRedirect({ probePr: undefined }, 'pr-out-of-range');
  });
  it('mkdtemp failure keeps the existing env and mandate and logs unavailable', async () => {
    mkdtempSync.mockImplementationOnce(() => { throw Object.assign(new Error('full'), { code: 'ENOSPC' }); });
    await run();
    expect(fs.readdirSync(probeRoot)).toEqual([]);
    expect(fake.calls[0].opts.env).toEqual({ TMPDIR: join(root, 'caller'), TMP: 'caller-tmp', TEMP: 'caller-temp', A: '1', WE_CONVEYOR_WORKER: '1' });
    expect(flag(fake.calls[0].argv, '--append-system-prompt')).toBe(MANDATE);
    expect(logs).toEqual(['judge-spawn: probe-dir unavailable (ENOSPC)']);
  });
  it('eligible request without runId or lens retains all six attribution fields', async () => {
    await run({ runId: undefined, lens: undefined, sessionId: undefined });
    const metadata = JSON.parse(fs.readFileSync(join(directory(), '.we-probe.json'), 'utf8'));
    expect(metadata).toEqual({ runId: null, lens: null, pr: 7702, repo: REPO,
      sessionId: flag(fake.calls[0].argv, '--session-id'), createdAt: new Date(NOW).toISOString() });
  });
  it('an account-mapping refusal after allocation keeps the dir, logs created, and rejects with the existing could-not-start error', async () => {
    await expect(run({ env: { XPC_SERVICE_NAME: 'com.we.fixture' } })).rejects.toThrow(/judge-spawn: could not start.*no usable Claude account mapping/);
    const dir = directory();
    expect(fake.fn).not.toHaveBeenCalled();
    expect(logs).toEqual([`judge-spawn: probe-dir ${basename(dir)} created`]);
  });
  it('attribution write failure keeps the dir, applies env and rule, logs attribution unwritten with run, lens and session', async () => {
    writeFileSync.mockImplementationOnce(() => { throw Object.assign(new Error('denied'), { code: 'EACCES' }); });
    await run();
    const dir = directory();
    expect(fs.readdirSync(dir)).toEqual([]);
    expect(fake.calls[0].opts.env).toMatchObject({ TMPDIR: dir, TMP: dir, TEMP: dir });
    expect(flag(fake.calls[0].argv, '--append-system-prompt')).toBe(`${MANDATE}\n\n${RULE}`);
    expect(logs).toEqual([`judge-spawn: probe-dir ${basename(dir)} created; attribution unwritten (EACCES) run=run-fixture lens=correctness session=${SID}`]);
  });
  it.each(['success', 'invalid', 'timeout', 'throw', 'error'])('the dir survives success, retries exhausted, timeout, spawn throw and child error, with the original outcome intact: %s', async mode => {
    fake = fakeSpawn([mode]);
    const pending = run({ timeoutMs: 10 }).then(value => ({ value }), error => ({ error }));
    if (mode === 'timeout') await vi.advanceTimersByTimeAsync(11);
    const result = await pending;
    expect(fs.statSync(directory()).isDirectory()).toBe(true);
    if (mode === 'success') expect(result.value.value).toEqual(VALUE);
    if (mode === 'invalid') expect(result.error).toBeInstanceOf(judge.JudgeUnparseableError);
    if (mode === 'timeout') expect(result.error).toBeInstanceOf(judge.JudgeTimeoutError);
    if (mode === 'throw') expect(result.error.message).toBe('judge-spawn: could not start `fixture-cli`: fixture spawn refusal');
    if (mode === 'error') expect(result.error.message).toBe('judge-spawn: `fixture-cli` failed to run: fixture child error');
  });
  it('all retry attempts reuse one dir and only one probe-dir line is logged', async () => {
    fake = fakeSpawn(['invalid', 'invalid', 'success']);
    const result = await run({ retries: 2 });
    const dir = directory();
    expect(fake.calls.map(call => call.opts.env.TMPDIR)).toEqual([dir, dir, dir]);
    expect(mkdtempSync).toHaveBeenCalledTimes(1);
    expect(probeLines(logs)).toHaveLength(1);
    expect(result.attempts).toBe(3);
    expect(new Set(fake.calls.map(call => flag(call.argv, '--session-id'))).size).toBe(3);
  });
  it('judgeSpawn installs no exit or signal listener', async () => {
    const events = ['exit', 'beforeExit', 'SIGTERM', 'SIGINT', 'SIGHUP'];
    const before = events.map(event => process.listeners(event));
    const on = vi.spyOn(process, 'on');
    const onceSpy = vi.spyOn(process, 'once');
    await run();
    expect(events.map(event => process.listeners(event))).toEqual(before);
    expect(on.mock.calls.filter(([event]) => events.includes(event))).toEqual([]);
    expect(onceSpy.mock.calls.filter(([event]) => events.includes(event))).toEqual([]);
  });
  it('an ineligible juror keeps exactly the existing sanitize + worker-mark transform', async () => {
    await noRedirect({ probeRepo: 'fixture/other' }, 'not-we-repo');
  });
  it('an eligible juror still loses GH_TOKEN and GITHUB_TOKEN and gains WE_CONVEYOR_WORKER', async () => {
    await run({ env: { GH_TOKEN: 'secret', GITHUB_TOKEN: 'secret2', A: '1' } });
    const dir = directory();
    expect(fake.calls[0].opts.env).toEqual({ A: '1', TMPDIR: dir, TMP: dir, TEMP: dir, WE_CONVEYOR_WORKER: '1' });
  });
  it('caller TMP and TEMP are overridden and the caller env object is not mutated', async () => {
    const env = Object.freeze({ TMPDIR: 'caller-dir', TMP: 'caller-tmp', TEMP: 'caller-temp' });
    await run({ env });
    const dir = directory();
    expect(fake.calls[0].opts.env).toMatchObject({ TMPDIR: dir, TMP: dir, TEMP: dir });
    expect(env).toEqual({ TMPDIR: 'caller-dir', TMP: 'caller-tmp', TEMP: 'caller-temp' });
  });
  it.each([
    ['invalid retries refuse before allocation', { retries: -1 }, /`retries`/],
    ['fractional retries refuse before allocation', { retries: 0.5 }, /`retries`/],
    ['NaN retries refuse before allocation', { retries: NaN }, /`retries`/],
    ['oversized retries refuse before allocation', { retries: 999999 }, /`retries`/],
    ['invalid effort refuses before allocation', { effort: 'invalid' }, /`effort`/],
    ...[0, -1, '5'].map(budget => ['invalid budget refuses before allocation', { budget }, /`budget`/]),
    ['a non-canonical sessionId refuses before allocation', { sessionId: 'invalid' }, /`sessionId`/],
    ['an empty model refuses before allocation', { model: '' }, /`model`/],
    ["a forbidden-argv model ('--bare') refuses before allocation", { model: '--bare' }, /refusing to spawn with --bare/],
    ['a refused spawn logs no probe-dir line and creates no dir', { input: '' }, /`input`/],
    ['a missing lane refuses before allocation', { cwd: null }, /no `cwd`/],
  ])('%s', async (_name, extra, error) => {
    await expect(run(extra)).rejects.toThrow(error);
    expect(mkdtempSync).not.toHaveBeenCalled();
    expect(fs.readdirSync(probeRoot)).toEqual([]);
    expect(probeLines(logs)).toEqual([]);
    expect(fake.fn).not.toHaveBeenCalled();
  });
  it('two concurrent eligible jurors on one PR get different dirs', async () => {
    await Promise.all([run(), run()]);
    const dirs = fake.calls.map(call => call.opts.env.TMPDIR);
    expect(new Set(dirs).size).toBe(2);
    expect(fs.readdirSync(probeRoot)).toHaveLength(2);
  });
  it('PROBE_DIR_RULE is appended only after successful allocation and the session id is unchanged', async () => {
    expect(judge.PROBE_DIR_RULE).toBe(RULE);
    await run({ sessionId: undefined });
    const argv = fake.calls[0].argv;
    expect(flag(argv, '--append-system-prompt')).toBe(`${MANDATE}\n\n${RULE}`);
    expect(flag(argv, '--session-id')).toBe(judge.deriveSessionId(judge.sessionSeed(['run-fixture', 'correctness'])));
  });
  it('the created basename matches the S3 review-copy pattern', async () => {
    await run();
    // DISK-HYGIENE.S3's literal review-copy regex (only the review family is produced here).
    const match = /^(rev|rv|review)(\d{3,6})[a-z]?([.-][A-Za-z0-9.-]{1,40})?$/.exec(basename(directory()));
    expect(match?.[2]).toBe('7702');
  });
  it('judge-spawn.mjs imports the same module specifiers as today', () => {
    const specifiers = [...source.matchAll(/^import[\s\S]*?\bfrom\s+['"]([^'"]+)['"]/gm)].map(match => match[1]);
    expect(specifiers.sort()).toEqual(['./claude-helper-route.mjs', 'node:child_process', 'node:crypto', 'node:url', 'node:path', 'node:fs', '../operations/session-role.mjs', './gh-app-shim.mjs', './provider-quota-hold.mjs'].sort());
  });
  it('ai-routing pins still hold', () => {
    expect(source.match(/model = resolveClaudeHelperRoute\(\)\.model/g)).toHaveLength(2);
  });
  it('parent termination while the child runs leaves the dir', async () => {
    vi.useRealTimers();
    retainFixture = true;
    // Run the exact bundled implementation with fixture-local imports, never the live checkout or accounts.
    const deps = join(root, 'deps.mjs');
    fs.writeFileSync(deps, `export const CLAUDE_HELPER_MODEL_DEFAULT='fixture';
      export const resolveClaudeHelperRoute=()=>({model:'fixture'});
      export const markWorkerEnv=env=>({...env, WE_CONVEYOR_WORKER:'1'});
      export const sanitizeSpawnEnv=env=>({...env}); export const quotaHoldRow=()=>null;`);
    fs.writeFileSync(join(root, 'fs.mjs'), `export * from 'node:fs'; export const existsSync=()=>false;`);
    fs.writeFileSync(join(root, 'judge.mjs'), source.replace(/from ['"](?:\.\/claude-helper-route|\.\.\/operations\/session-role|\.\/gh-app-shim|\.\/provider-quota-hold)\.mjs['"]/g, "from './deps.mjs'").replace("from 'node:fs'", "from './fs.mjs'"));
    const pidFile = join(root, 'child.pid');
    const sleeper = join(root, 'sleeper.mjs');
    fs.writeFileSync(sleeper, keepAliveScript({ anchorPid: process.pid, maxLifetimeMs: 15000,
      prelude: `import {writeFileSync} from 'node:fs'; writeFileSync(process.env.PID_FILE,String(process.pid)); process.stdout.write('ready');`,
    }));
    const runner = join(root, 'parent.mjs');
    fs.writeFileSync(runner, `import {judgeSpawn} from './judge.mjs'; import {spawn} from 'node:child_process';
      await judgeSpawn({...${JSON.stringify(request())}, cwd:${JSON.stringify(cwd)}, probeRoot:${JSON.stringify(probeRoot)}, retries:0, now:()=>${NOW},
        env:{PID_FILE:${JSON.stringify(pidFile)}}, log:()=>{},
        spawnFn:(_cli,_argv,opts)=>{const child=spawn(process.execPath,[${JSON.stringify(sleeper)}],opts);
          child.stdout.once('data',()=>process.send('ready')); return child;}});`);
    const parent = spawn(process.execPath, [runner], { cwd: root, env: { TMPDIR: root }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    let childPid;
    try {
      const ready = await Promise.race([once(parent, 'message'), once(parent, 'exit').then(([code]) => { throw new Error(`fixture parent exited ${code}`); }),
        new Promise((_, reject) => { const timer = setTimeout(() => reject(new Error('fixture parent readiness timeout')), 5000); timer.unref(); })]);
      expect(ready[0]).toBe('ready');
      childPid = Number(fs.readFileSync(pidFile, 'utf8'));
      const exited = once(parent, 'exit');
      expect(parent.kill('SIGTERM')).toBe(true);
      expect(await exited).toEqual([null, 'SIGTERM']);
      expect(fs.statSync(directory()).isDirectory()).toBe(true);
    } finally {
      if (parent.exitCode === null && parent.signalCode === null) { const exited = once(parent, 'exit'); parent.kill('SIGKILL'); await exited; }
      if (!childPid && fs.existsSync(pidFile)) childPid = Number(fs.readFileSync(pidFile, 'utf8'));
      if (childPid) {
        try { process.kill(childPid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
        const deadline = performance.now() + 5000;
        await new Promise((resolve, reject) => {
          const check = () => {
            try { process.kill(childPid, 0); } catch (error) { if (error.code === 'ESRCH') return resolve(); return reject(error); }
            if (performance.now() >= deadline) return reject(new Error('fixture child did not exit within 5s'));
            setTimeout(check, 20);
          };
          check();
        });
        retainFixture = false;
      }
    }
  }, 12000);
});
