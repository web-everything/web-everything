import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BasicReporter, TapReporter } from 'vitest/reporters';
import { getHooks } from 'vitest/suite';
import * as fs from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { EventEmitter } from 'node:events';
import { buildHeavyTestInvocation, heavyTestReport, runHeavyTests, kickAutoRebase, resolveAutoRebaseSwitch, runAutoRebase, finishPendingSwaps } from '../daemon-rebuild/auto-rebase.mjs';
import { addOverlay, removeOverlay, readOverlays, overlayFilePath, appendOverlayEvent, persistStackBases } from '../daemon-overlays.mjs';
import * as overlays from '../daemon-overlays.mjs';
import { planRebuild } from '../daemon-rebuild/plan.mjs';
import { prepareRebuild } from '../daemon-rebuild/prepare.mjs';
import { writeRebuildState, readRebuildState, alertsFilePath } from '../daemon-rebuild/state.mjs';
import { runTestInventoryCase } from '../../conveyor/soak/breaks/auto-rebase-operator-withdrawal.mjs';
import { allowedCommand } from '../../readiness/forge-exec-run.mjs';
import { runRemote } from '../../readiness/remote-exec.mjs';
import { runScratchForgeCase, scratchGitBinding, scratchTestOutput } from '../../conveyor/soak/breaks/scratch-tests-forge-command.mjs';

const temps = [];
const temp = () => { const p = fs.mkdtempSync(join(tmpdir(), 'we-auto-test-')); temps.push(p); return p; };
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); temps.splice(0).forEach(p => fs.rmSync(p, { recursive: true, force: true })); });
const run = (args, opts = {}) => spawnSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', ...args], { encoding: 'utf8', timeout: 20_000, ...opts, env: { ...process.env, ...opts.env } });
const ok = (cwd, args) => { const r = run(args, { cwd }); if (r.status !== 0) throw new Error(`${args}: ${r.stderr}`); return r.stdout.trim(); };
const write = (root, name, text) => { fs.mkdirSync(dirname(join(root, name)), { recursive: true }); fs.writeFileSync(join(root, name), text); };
const ref = 'lane/fix';
const overlay = { ref, pr: 123 };
const agentResult = (report = {}) => ({ status: 0, stdout: JSON.stringify({ exitCode: 0, timedOut: false, events: { terminal: 'turn.completed' }, ...report }) });
const reportPassingTests = ({ root, args, testReport }) => {
  expect(args.slice(-3)).toEqual(['--reporter=basic', '--reporter=tap', '--no-color']);
  expect(allowedCommand(args.slice(args.indexOf('--') + 1))).toBe(true);
  fs.writeFileSync(testReport, JSON.stringify({
    testResults: args.slice(8, -3).map(file => ({ name: join(fs.realpathSync(root), file), assertionResults: [{ status: 'passed' }] })),
  }));
  return { status: 0 };
};
function fixture({ extraModule = false, workerTest = true, baseFiles = {}, branchFiles = {}, mainFiles = {}, resolvedFiles = {} } = {}) {
  const base = temp(), root = join(base, 'clone'), origin = join(base, 'origin.git');
  fs.mkdirSync(root); fs.mkdirSync(join(root, 'node_modules'));
  ok(base, ['init', '--bare', '-q', origin]);
  ok(root, ['init', '-q', '-b', 'main']);
  write(root, '.gitignore', 'node_modules/\n');
  write(root, 'worker.mjs', 'base\n');
  if (workerTest) write(root, 'worker.test.mjs', "import './worker.mjs';\n");
  for (const [file, content] of Object.entries(baseFiles)) write(root, file, content);
  if (extraModule) {
    write(root, 'extra.mjs', 'original extra module\n');
    write(root, 'extra.test.mjs', "import './extra.mjs';\n");
  }
  ok(root, ['add', '.']); ok(root, ['commit', '-qm', 'base']);
  ok(root, ['remote', 'add', 'origin', origin]); ok(root, ['push', '-qu', 'origin', 'main']);
  const baseSha = ok(root, ['rev-parse', 'HEAD']);
  ok(root, ['checkout', '-qb', ref]); write(root, 'worker.mjs', 'overlay\n');
  for (const [file, content] of Object.entries(branchFiles)) write(root, file, content);
  if (Object.keys(branchFiles).length) ok(root, ['add', '.']);
  ok(root, ['commit', '-qam', 'hotfix']); ok(root, ['push', '-q', 'origin', ref]);
  const oldSha = ok(root, ['rev-parse', 'HEAD']);
  ok(root, ['checkout', '-q', 'main']);
  const env = { ...process.env, WE_DAEMON_OVERLAY_DIR: join(base, 'overlays'), WE_DAEMON_STATE_DIR: join(base, 'state'), WE_PLATFORM_PREFERENCES_FILE: join(base, 'missing'), WE_DAEMON_AUTO_REBASE: '1', WE_DAEMON_REBUILD_SKIP_UNRELATED: '0' };
  addOverlay(root, overlay, { env });
  const moveMain = () => {
    for (const [file, content] of Object.entries(mainFiles)) write(root, file, content);
    if (Object.keys(mainFiles).length) ok(root, ['add', '.']);
    write(root, 'worker.mjs', 'main\n'); ok(root, ['commit', '-qam', 'main moved']);
    ok(root, ['push', '-q', 'origin', 'main']);
  };
  const calls = [], scratched = [];
  const deps = {
    io: { ...fs, mkdtempSync: prefix => { const p = fs.mkdtempSync(prefix); scratched.push(p); return p; } },
    codex: vi.fn(async ({ root: scratch, args, taskFile }) => {
      calls.push('codex');
      expect(args).toContain('--gate=none'); expect(args).toContain('--task-kind=fix');
      expect(fs.readFileSync(taskFile, 'utf8')).toContain('BOTH');
      write(scratch, 'worker.mjs', 'overlay + main\n'); ok(scratch, ['add', 'worker.mjs']);
      for (const [file, content] of Object.entries(resolvedFiles)) {
        write(scratch, file, content); ok(scratch, ['add', file]);
      }
      return agentResult();
    }),
    testRunner: vi.fn(async ({ root: scratch, args, testReport }) => {
      calls.push('tests');
      expect(args.slice(0, -3)).toEqual([resolve(root, 'scripts/readiness/heavy-admission.mjs'), 'run', `--repo=${fs.realpathSync(scratch)}`, '--wait-ms=540000', '--', 'npx', 'vitest', 'run', 'worker.test.mjs']);
      return reportPassingTests({ root: scratch, args, testReport });
    }),
    auditor: vi.fn(async ({ args }) => { calls.push('audit'); expect(args).toContain('--review'); return agentResult({ lastMessage: 'NOT WEAKENED' }); }),
    addOverlay: (...args) => { calls.push('add'); return addOverlay(...args); },
    appendOverlayEvent: (...args) => { calls.push(args[1].kind); return appendOverlayEvent(...args); },
    now: () => '2026-10-23T00:00:00.000Z',
  };
  return { base, root, origin, baseSha, oldSha, env, moveMain, calls, scratched, deps };
}
const needsYouAlerts = f => fs.readFileSync(alertsFilePath(f.root, f.env), 'utf8')
  .trim().split('\n').map(JSON.parse).filter(e => e.kind === 'auto-rebase-needs-you');
const needsYouAlert = f => {
  const alerts = needsYouAlerts(f);
  expect(alerts).toHaveLength(1);
  return alerts[0];
};
const pendingDir = f => `${overlayFilePath(f.root, f.env)}.auto-rebase`;
const job = f => runAutoRebase({ root: f.root, ref, env: f.env, deps: f.deps });
const swaps = f => finishPendingSwaps({ root: f.root, env: f.env, run,
  removeOverlay: (...args) => { f.calls.push('remove'); return removeOverlay(...args); },
  appendOverlayEvent: (...args) => { f.calls.push(args[1].kind); return appendOverlayEvent(...args); } });

describe('auto-rebase hotpatch refs', () => {
  it('never re-registers a hotpatch ref; escalates instead', async () => {
    const f = fixture(); f.moveMain();
    const hp = `hotpatch/${'a'.repeat(40)}`;
    addOverlay(f.root, { ref: hp }, { env: f.env });
    await expect(runAutoRebase({ root: f.root, ref: hp, env: f.env, deps: f.deps })).rejects.toThrow(/hotpatch/);
    expect(f.calls).not.toContain('add');
    expect(f.scratched).toEqual([]);
    const alert = needsYouAlert(f);
    expect(alert.detail.ref).toBe(hp);
    expect(alert.detail.reason).toMatch(/hotpatch/);
  });
});

describe('scratch reporter listener ownership', () => {
  let before;
  beforeEach(() => { before = process.listeners('unhandledRejection'); });
  afterEach(() => {
    vi.restoreAllMocks();
    // Contain the deliberately red regression without leaving listeners in Vitest.
    for (const listener of process.listeners('unhandledRejection')) {
      if (!before.includes(listener)) process.off('unhandledRejection', listener);
    }
  });
  it('restores reporter spies in the ownership suite cleanup hook', async ({ task }) => {
    const original = TapReporter.prototype.onFinished;
    vi.spyOn(TapReporter.prototype, 'onFinished').mockResolvedValue(undefined);
    for (const cleanup of getHooks(task.suite).afterEach) await cleanup();
    expect(TapReporter.prototype.onFinished).toBe(original);
  });
  it.each([true, false])('restores listener identities after three calls (summary=%s)', async summary => {
    const existing = () => {};
    process.on('unhandledRejection', existing);
    const expected = process.listeners('unhandledRejection');
    for (let i = 0; i < 3; i++) await scratchTestOutput([], { summary });
    expect(process.listeners('unhandledRejection')).toEqual(expected);
  });
  it('removes a listener registered by a constructor before it throws', async () => {
    vi.spyOn(BasicReporter.prototype, 'registerUnhandledRejection').mockImplementation(() => {
      process.on('unhandledRejection', () => {});
      throw new Error('constructor failed');
    });
    await expect(scratchTestOutput([])).rejects.toThrow('constructor failed');
    expect(process.listeners('unhandledRejection')).toEqual(before);
  });
  it('restores listeners when TapReporter.onFinished rejects', async () => {
    vi.spyOn(TapReporter.prototype, 'onFinished').mockRejectedValue(new Error('tap failed'));
    await expect(scratchTestOutput([])).rejects.toThrow('tap failed');
    expect(process.listeners('unhandledRejection')).toEqual(before);
  });
  it('restores listeners when reportTestSummary rejects', async () => {
    vi.spyOn(BasicReporter.prototype, 'reportTestSummary').mockRejectedValue(new Error('summary failed'));
    await expect(scratchTestOutput([])).rejects.toThrow('summary failed');
    expect(process.listeners('unhandledRejection')).toEqual(before);
  });
  it('preserves unrelated listeners registered during awaited reporter work', async () => {
    const unrelated = () => {};
    vi.spyOn(TapReporter.prototype, 'onFinished').mockImplementation(async () => {
      await Promise.resolve();
      process.on('unhandledRejection', unrelated);
    });
    await scratchTestOutput([], { summary: false });
    expect(process.listeners('unhandledRejection')).toEqual([...before, unrelated]);
  });
  it('awaits closers in order and isolates synchronous throws and rejected promises before removing owned listeners', async () => {
    const order = [];
    vi.spyOn(TapReporter.prototype, 'onInit').mockImplementation(ctx => {
      ctx.onClose(() => { order.push('sync'); throw new Error('sync closer'); });
      ctx.onClose(async () => { await Promise.resolve(); order.push('async'); throw new Error('async closer'); });
      ctx.onClose(async () => { await Promise.resolve(); order.push('last'); });
    });
    vi.spyOn(TapReporter.prototype, 'onFinished').mockResolvedValue(undefined);
    await scratchTestOutput([], { summary: false });
    expect(order).toEqual(['sync', 'async', 'last']);
    expect(process.listeners('unhandledRejection')).toEqual(before);
  });
});

describe('auto-rebase executed-test inventory', () => {
  it.each(['empty', 'nested-empty', 'mixed', 'skipped-empty'])(
    'refuses ambiguous TAP execution evidence from %s suites', async mode => {
      const root = temp(), file = 'worker.test.mjs';
      const invocation = buildHeavyTestInvocation({ root, scratch: root, selected: [file], env: {} });
      const empty = { type: 'suite', name: 'empty describe', mode: mode === 'skipped-empty' ? 'skip' : 'run',
        result: { state: 'pass', duration: 0 }, tasks: [] };
      const tasks = mode === 'nested-empty' ? [{ ...empty, name: 'outer', tasks: [empty] }] : [empty];
      if (mode === 'mixed') tasks.push({ type: 'test', name: 'real test', mode: 'run', result: { state: 'pass', duration: 0 } });
      const stdout = await scratchTestOutput([{ type: 'suite', name: file, mode: 'run', result: { state: 'pass', duration: 0 }, tasks }],
        { summary: invocation.args.includes('--reporter=basic') });
      expect(() => heavyTestReport(stdout, invocation)).toThrow(/inventory/);
    },
  );
  it('offloads the real scratch invocation and verifies its Forge receipt and local inventory', async () => {
    expect(await runScratchForgeCase()).toMatchObject({ violations: [], mode: 'remote', runs: 1 });
  });
  it('rejects empty-suite evidence after a successful Forge receipt without a local rerun', async () => {
    expect(await runScratchForgeCase({ emptySuite: true })).toMatchObject({ violations: [], mode: 'remote', runs: 1 });
  });
  it.each(['before', 'after'])('accepts zero-duration tests with the typed summary %s TAP', async order => {
    const root = temp(), file = 'worker.test.mjs';
    const invocation = buildHeavyTestInvocation({ root, scratch: root, selected: [file], env: {} });
    let stdout = await scratchTestOutput([{ type: 'suite', name: file, mode: 'run', result: { state: 'pass', duration: 0 },
      tasks: [{ type: 'test', name: 'instant test', mode: 'run', result: { state: 'pass', duration: 0 } }] }]);
    if (order === 'before') {
      const boundary = stdout.indexOf('\n}\n') + 3;
      stdout = stdout.slice(boundary) + stdout.slice(0, boundary);
    }
    expect(heavyTestReport(stdout, invocation).testResults[0].assertionResults).toEqual([{ status: 'passed' }]);
  });
  it.each(['before', 'after'])('validates real ANSI-colored reporter summaries %s TAP', async order => {
    const root = temp(), file = 'worker.test.mjs';
    const invocation = buildHeavyTestInvocation({ root, scratch: root, selected: [file], testReport: join(root, 'report.json'), env: {} });
    // Reporters choose colors at import time. Use a fresh process to exercise
    // their CI output even when the parent test runner disables colors.
    const producer = pathToFileURL(resolve(dirname(fileURLToPath(import.meta.url)),
      '../../conveyor/soak/breaks/scratch-tests-forge-command.mjs')).href;
    const env = { ...process.env, FORCE_COLOR: '1' };
    delete env.NO_COLOR;
    const emit = tasks => {
      const files = [{ type: 'suite', name: file, mode: 'run', result: { state: 'pass', duration: 0 }, tasks }];
      const result = spawnSync(process.execPath, ['--input-type=module', '-e',
        `import { scratchTestOutput } from ${JSON.stringify(producer)}; process.stdout.write(await scratchTestOutput(JSON.parse(process.argv[1])));`,
        JSON.stringify(files)], { env, encoding: 'utf8', timeout: 10_000, maxBuffer: 1024 * 1024 });
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain('\x1b[2m Test Files ');
      const boundary = result.stdout.indexOf('\n}\n') + 3;
      return order === 'before' ? result.stdout.slice(boundary) + result.stdout.slice(0, boundary) : result.stdout;
    };
    const test = { type: 'test', name: 'instant test', mode: 'run', result: { state: 'pass', duration: 0 } };
    const stdout = emit([test, { ...test, mode: 'skip', result: undefined }, { ...test, mode: 'todo', result: undefined }]);
    const exec = vi.fn(async () => ({ status: 0, stdout, stderr: '' }));
    await runHeavyTests(invocation, { exec });
    expect(exec).toHaveBeenCalledOnce();
    expect(JSON.parse(fs.readFileSync(invocation.testReport, 'utf8')).testResults[0].assertionResults)
      .toEqual([{ status: 'passed' }, { status: 'pending' }, { status: 'pending' }]);
    // Color normalization must not excuse duplicate/missing counts, truncated
    // plans, or the ambiguous TAP leaf emitted for an empty describe suite.
    const summaryLine = stdout.split('\n').find(line => line.includes('Tests'));
    expect(summaryLine).toBeDefined();
    expect(() => heavyTestReport(stdout + summaryLine + '\n', invocation)).toThrow(/inventory/);
    expect(() => heavyTestReport(stdout.split('\n').filter(line => !line.includes('Tests')).join('\n'), invocation)).toThrow(/inventory/);
    expect(() => heavyTestReport(stdout.replace('\n}\n', '\n'), invocation)).toThrow(/inventory/);
    const empty = { type: 'suite', name: 'empty describe', mode: 'run', result: { state: 'pass', duration: 0 }, tasks: [] };
    expect(() => heavyTestReport(emit([empty]), invocation)).toThrow(/inventory/);
    expect(() => heavyTestReport(emit([empty, test]), invocation)).toThrow(/inventory/);
  });
  it.each(['', 'no tests', '2 passed (2)', '1 passed (2)', '1 failed (1)', '1 passed | 0 passed (1)',
    '1 passed (9007199254740992)', '1 passed (1)\n      Tests  1 passed (1)', 'truncated'])(
    'refuses missing, duplicate or inconsistent typed-test counts %#', summary => {
      const root = temp(), invocation = buildHeavyTestInvocation({ root, scratch: root, selected: ['worker.test.mjs'], env: {} });
      const stdout = (summary ? `      Tests  ${summary}\n` : '')
        + 'TAP version 13\n1..1\nok 1 - worker.test.mjs {\n    1..1\n    ok 1 - real test # time=0ms\n}\n';
      expect(() => heavyTestReport(stdout, invocation)).toThrow(/inventory/);
    },
  );
  it.each(['worker.test.mjs', 'dir/a # quote`é.test.mjs'])('captures the real TAP producer without remote output-file flags (%s)', async file => {
    const root = temp();
    const invocation = buildHeavyTestInvocation({ root, scratch: root, selected: [file], testReport: join(root, 'report.json'), env: {} });
    const stdout = await scratchTestOutput([{ type: 'suite', name: file, mode: 'run', result: { state: 'pass', duration: 1 }, tasks: [
      { type: 'test', name: 'assertion', mode: 'run', result: { state: 'pass', duration: 1 } },
    ] }]);
    const exec = vi.fn(async () => ({ status: 0, stdout, stderr: '' }));
    await runHeavyTests(invocation, { exec });
    expect(JSON.parse(fs.readFileSync(invocation.testReport, 'utf8'))).toEqual({ testResults: [
      { name: join(fs.realpathSync(root), file), assertionResults: [{ status: 'passed' }] },
    ] });
    expect(exec).toHaveBeenCalledWith(process.execPath, invocation.args, { cwd: root, env: {} });
    const transport = vi.fn(async call => scratchGitBinding(call) ?? { code: 1 });
    const remote = await runRemote({ argv: invocation.args.slice(5), cwd: root, env: {}, exec: transport });
    expect(remote.reason).toBe('forge-unreachable');
    expect(transport.mock.calls.some(([call]) => call.file === 'ssh' && call.args.at(-1) === 'true')).toBe(true);
  });

  it.each([
    ['LF', 'line\nbreak'], ['CR', 'carriage\rreturn'], ['CRLF', 'line\r\nbreak'],
    ['LS', 'line\u2028separator'], ['PS', 'paragraph\u2029separator'],
    ['punctuation', '`backtick` "quote" # hash'], ['leading option', '--leading'],
    ['path', '../relative'], ['Unicode', 'café cafe\u0301 \u200b'],
    ['concatenation', 'carriage\r' + 'return\u2028separator'],
  ])('preserves execution evidence from real TAP titles containing %s', async (_label, title) => {
    const root = temp(), file = 'worker.test.mjs';
    const invocation = buildHeavyTestInvocation({ root, scratch: root, selected: [file], testReport: join(root, 'report.json'), env: {} });
    const stdout = await scratchTestOutput([{ type: 'suite', name: file, mode: 'run', result: { state: 'pass', duration: 1 }, tasks: [
      { type: 'suite', name: title, mode: 'run', result: { state: 'pass', duration: 1 }, tasks: [
        { type: 'test', name: title, mode: 'run', result: { state: 'pass', duration: 1 } },
        { type: 'test', name: title, mode: 'skip' },
        { type: 'test', name: title, mode: 'todo' },
      ] },
    ] }]);
    const result = { status: 0, stdout, stderr: '' };
    const exec = vi.fn(async () => result);
    expect(await runHeavyTests(invocation, { exec })).toBe(result);
    expect(exec).toHaveBeenCalledOnce();
    expect(JSON.parse(fs.readFileSync(invocation.testReport, 'utf8'))).toEqual({ testResults: [
      { name: join(fs.realpathSync(root), file), assertionResults: [{ status: 'passed' }, { status: 'pending' }, { status: 'pending' }] },
    ] });
  });

  it.each(['', 'TAP version 13\n1..1\n', 'TAP version 13\n1..1\nok 1 - worker.test.mjs {\n    1..1\n',
    'TAP version 13\n1..1\nok 2 - worker.test.mjs\n', 'TAP version 13\n1..0\nnot ok 1 - worker.test.mjs\n',
    'TAP version 13\n1..0\nTAP version 13\n1..0\n', 'x'.repeat(8 * 1024 * 1024 + 1)])(
    'refuses incomplete, malformed or oversized TAP inventory %#', stdout => {
      const root = temp(), invocation = buildHeavyTestInvocation({ root, scratch: root, selected: ['worker.test.mjs'], env: {} });
      expect(() => heavyTestReport(stdout, invocation)).toThrow(/inventory/);
    },
  );

  it('preserves skipped suites and empty files as non-execution evidence', () => {
    const root = temp(), invocation = buildHeavyTestInvocation({ root, scratch: root, selected: ['worker.test.mjs', 'empty.test.mjs'], env: {} });
    const report = heavyTestReport('      Tests  1 skipped (1)\nTAP version 13\n1..2\nok 1 - worker.test.mjs # SKIP {\n    1..1\n    ok 1 - nested {\n        1..1\n        ok 1 - assertion # time=1ms\n    }\n}\nok 2 - empty.test.mjs\n', invocation);
    expect(report.testResults.map(r => r.assertionResults)).toEqual([[{ status: 'pending' }], []]);
  });

  it.each([1, 124])('preserves exit %s without writing inventory or rerunning', async status => {
    const root = temp(), invocation = buildHeavyTestInvocation({ root, scratch: root, selected: ['worker.test.mjs'], testReport: join(root, 'report.json'), env: {} });
    const result = { status, stdout: '', stderr: 'remote termination unconfirmed; refusing local rerun (exit 124).' };
    const exec = vi.fn(async () => result);
    expect(await runHeavyTests(invocation, { exec })).toBe(result);
    expect(exec).toHaveBeenCalledOnce();
    expect(fs.existsSync(invocation.testReport)).toBe(false);
  });

  it('fails closed on a zero exit with truncated inventory without a local retry', async () => {
    const root = temp(), invocation = buildHeavyTestInvocation({ root, scratch: root, selected: ['worker.test.mjs'], testReport: join(root, 'report.json'), env: {} });
    const exec = vi.fn(async () => ({ status: 0, stdout: 'TAP version 13\n1..1\n', stderr: '' }));
    await expect(runHeavyTests(invocation, { exec })).rejects.toThrow(/inventory/);
    expect(exec).toHaveBeenCalledOnce();
    expect(fs.existsSync(invocation.testReport)).toBe(false);
  });

  it.each(['excluded', 'all-excluded', 'missing', 'malformed', 'oversized', 'empty-assertions', 'empty-suite', 'unknown-status', 'skipped', 'wrong-root', 'failed'])(
    'refuses %s evidence before audit, push and registration', async mode => {
      const result = await runTestInventoryCase({ mode });
      expect(result.failure).toBeTruthy();
      expect(result).toMatchObject({ pushed: false, registered: false, audited: false, cleaned: true, remaining: [], overlays: ['lane/fix'] });
      expect(result.events).toContainEqual(expect.objectContaining({ kind: 'auto-rebase-needs-you', stage: 'tests' }));
    },
  );
  it('accepts a complete executed-file inventory', async () => {
    const result = await runTestInventoryCase({ mode: 'complete' });
    expect(result.failure).toBeUndefined();
    expect(result).toMatchObject({ pushed: true, registered: true, audited: true, cleaned: true });
    expect(result.remaining).toEqual(['lane%2Ffix.json']);
  });
  it('rejects a real zero-test Vitest run with passWithNoTests enabled', async () => {
    const result = await runTestInventoryCase({ realRunner: true, mode: 'empty-suite' });
    expect(result.runnerResult.status, result.runnerResult.stderr).toBe(0);
    expect(result.runnerResult.stdout).toContain('empty describe');
    expect(result.failure).toMatch(/inventory/);
    expect(result).toMatchObject({ pushed: false, registered: false, audited: false, cleaned: true, remaining: [] });
  }, 40_000);
  it('rejects the real Vitest zero exit when a failing selected integration file is excluded', async () => {
    const integration = 'scripts/operations/__tests__/dispatch-spawn-live.test.mjs';
    const configRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
    expect(fs.readFileSync(join(configRoot, 'vitest.config.ts'), 'utf8')).toContain(integration);
    expect(fs.readFileSync(join(configRoot, 'vitest.integration.config.ts'), 'utf8')).toContain(integration);
    const result = await runTestInventoryCase({ realRunner: true });
    expect(result.runnerResult.status, result.runnerResult.stderr).toBe(0);
    expect(result.runnerResult.stdout).toContain('TAP version 13');
    expect(result.failure).toMatch(/selected tests did not execute/);
    expect(result).toMatchObject({ pushed: false, registered: false, audited: false, cleaned: true, remaining: [] });
  }, 40_000);
});

describe('established overlay auto rebase', () => {

  it('builds a scratch test command accepted by the Forge executor', () => {
    const scratch = temp();
    const invocation = buildHeavyTestInvocation({ root: scratch, scratch,
      selected: ['worker.test.mjs'], testReport: join(scratch, 'report.json'), env: {} });
    expect(allowedCommand(invocation.args.slice(invocation.args.indexOf('--') + 1))).toBe(true);
  });

  it('uses the daemon wrapper, canonical scratch repo and a copied env without LANE_POOL_ROOT', async () => {
    const f = fixture(); f.moveMain();
    f.env.LANE_POOL_ROOT = join(f.base, 'must-not-inherit');
    const alias = join(f.base, 'alias');
    fs.symlinkSync(f.root, alias, 'dir');
    const invocation = buildHeavyTestInvocation({ root: f.root, scratch: alias,
      selected: ['worker.test.mjs'], testReport: 'report.json', env: f.env });
    expect(invocation.args.slice(0, 8)).toEqual([resolve(f.root, 'scripts/readiness/heavy-admission.mjs'),
      'run', `--repo=${fs.realpathSync(alias)}`, '--wait-ms=540000', '--', 'npx', 'vitest', 'run']);
    expect(invocation.env).toEqual(Object.fromEntries(Object.entries(f.env).filter(([key]) => key !== 'LANE_POOL_ROOT')));
    expect(invocation.env).not.toBe(f.env);
    const passing = f.deps.testRunner;
    f.deps.testRunner = vi.fn(async options => {
      expect(options.env).toEqual(invocation.env);
      return passing(options);
    });
    await expect(job(f)).resolves.toMatchObject({ ref: `${ref}-auto-1` });
    expect(f.env.LANE_POOL_ROOT).toBe(join(f.base, 'must-not-inherit'));
  });

  it.each(['runner', 'process'])('skips remote-unconfirmed exit 124 without passing, publishing or rerunning (%s)', async mode => {
    const f = fixture(); f.moveMain();
    const diagnostic = 'remote termination unconfirmed; refusing local rerun (exit 124).';
    f.env.LANE_POOL_ROOT = join(f.base, 'must-not-inherit');
    if (mode === 'runner') f.deps.testRunner = vi.fn(async options => {
      reportPassingTests(options); // Even a passing inventory cannot authorize publication.
      return { status: 124, stderr: diagnostic };
    });
    else {
      delete f.deps.testRunner;
      write(f.root, 'scripts/readiness/heavy-admission.mjs', `
        import { realpathSync, appendFileSync } from 'node:fs';
        if (process.env.LANE_POOL_ROOT || !process.argv.includes('--repo=' + realpathSync(process.cwd()))) process.exit(99);
        appendFileSync(${JSON.stringify(join(f.base, 'runner-calls'))}, 'run\\n');
        process.stderr.write(${JSON.stringify(diagnostic)});
        process.exit(124);
      `);
    }
    expect(await job(f)).toEqual({ skipped: true, reason: 'remote-termination-unconfirmed' });
    expect(f.deps.auditor).not.toHaveBeenCalled();
    expect(f.calls).not.toContain('add');
    expect(f.calls).not.toContain('auto-rebase-needs-you');
    expect(f.calls).toContain('auto-rebase-skipped');
    expect(ok(f.origin, ['for-each-ref', '--format=%(refname)', `refs/heads/${ref}-auto-*`])).toBe('');
    expect(readOverlays(f.root, { env: f.env }).map(o => o.ref)).toEqual([ref]);
    expect(fs.readdirSync(pendingDir(f))).toEqual([]);
    expect(f.scratched.every(p => !fs.existsSync(p))).toBe(true);
    if (mode === 'runner') expect(f.deps.testRunner).toHaveBeenCalledOnce();
    else expect(fs.readFileSync(join(f.base, 'runner-calls'), 'utf8')).toBe('run\n');
  });

  it.each([
    [124, 'ordinary timeout', ''],
    [124, 'remote termination unconfirmed', ''],
    [1, 'remote termination unconfirmed; refusing local rerun (exit 124).', ''],
    [124, '', 'remote termination unconfirmed; refusing local rerun (exit 124).'],
  ])('retains normal test failure for other status/stderr combinations (%s, %s)', async (status, stderr, stdout) => {
    const f = fixture(); f.moveMain();
    f.deps.testRunner = vi.fn(async () => ({ status, stderr, stdout }));
    await expect(job(f)).rejects.toThrow('selected test failed or incomplete');
    expect(needsYouAlert(f).detail.stage).toBe('tests');
    expect(f.deps.auditor).not.toHaveBeenCalled();
    expect(f.calls).not.toContain('add');
    expect(f.calls).not.toContain('auto-rebase-skipped');
  });

  it.each(['success', 'test failure'])('links the sibling Frontier UI checkout for selected tests and unlinks only the link on %s', async outcome => {
    const f = fixture(); f.moveMain();
    const source = resolve(f.root, '..', 'frontierui');
    write(source, 'plugs/marker.txt', 'keep source checkout');
    const symlink = vi.spyOn(f.deps.io, 'symlinkSync');
    const unlink = vi.spyOn(f.deps.io, 'unlinkSync');
    const remove = vi.spyOn(f.deps.io, 'rmSync');
    let scratch, target;
    f.deps.testRunner = vi.fn(async options => {
      scratch = options.root;
      target = join(dirname(scratch), 'frontierui');
      expect(options.args).toContain('worker.test.mjs');
      expect(symlink).toHaveBeenCalledWith(source, target, 'dir');
      expect(fs.lstatSync(target).isSymbolicLink()).toBe(true);
      expect(fs.readlinkSync(target)).toBe(source);
      expect(fs.readFileSync(join(target, 'plugs/marker.txt'), 'utf8')).toBe('keep source checkout');
      expect(dirname(scratch)).toBe(f.scratched[0]);
      expect(fs.statSync(dirname(scratch)).mode & 0o777).toBe(0o700);
      return outcome === 'success' ? reportPassingTests(options) : { status: 1, stderr: 'selected test failed' };
    });
    if (outcome === 'success') await job(f);
    else await expect(job(f)).rejects.toThrow('selected test failed');
    expect(f.deps.testRunner).toHaveBeenCalledOnce();
    expect(unlink).toHaveBeenCalledOnce();
    expect(unlink).toHaveBeenCalledWith(target);
    expect(unlink.mock.invocationCallOrder[0]).toBeLessThan(remove.mock.invocationCallOrder.at(-1));
    expect(remove).toHaveBeenCalledWith(dirname(scratch), { recursive: true, force: true });
    expect(remove.mock.calls.some(([file]) => file === source || file.startsWith(`${source}/`))).toBe(false);
    expect(fs.existsSync(dirname(scratch))).toBe(false);
    expect(fs.readFileSync(join(source, 'plugs/marker.txt'), 'utf8')).toBe('keep source checkout');
  });

  it('runs selected tests without throwing or creating a Frontier UI link when the sibling is missing', async () => {
    const f = fixture(); f.moveMain();
    const source = resolve(f.root, '..', 'frontierui');
    const stat = vi.spyOn(f.deps.io, 'statSync');
    const symlink = vi.spyOn(f.deps.io, 'symlinkSync');
    const unlink = vi.spyOn(f.deps.io, 'unlinkSync');
    f.deps.testRunner = vi.fn(async options => {
      expect(options.args).toContain('worker.test.mjs');
      expect(stat).toHaveBeenCalledWith(source);
      expect(fs.existsSync(join(dirname(options.root), 'frontierui'))).toBe(false);
      return reportPassingTests(options);
    });
    await expect(job(f)).resolves.toMatchObject({ ref: `${ref}-auto-1` });
    expect(f.deps.testRunner).toHaveBeenCalledOnce();
    expect(symlink.mock.calls.some(([file]) => file === source)).toBe(false);
    expect(unlink).not.toHaveBeenCalled();
    expect(f.scratched.every(p => !fs.existsSync(p))).toBe(true);
  });

  it.each(['auditor', 'addOverlay'])('accepts stackBases rewrites during %s and completes adoption', async phase => {
    const f = fixture(); f.moveMain();
    const original = f.deps[phase];
    f.deps[phase] = (...args) => {
      persistStackBases(f.root, new Map([[overlay.pr, ['lane/stack-base']]]), { env: f.env });
      return original(...args);
    };
    const replacement = await job(f);
    expect(readOverlays(f.root, { env: f.env }).map(o => o.ref)).toEqual([ref, replacement.ref]);
    ok(f.root, ['fetch', 'origin']); ok(f.root, ['reset', '--hard', replacement.newSha]);
    swaps(f);
    expect(readOverlays(f.root, { env: f.env }).map(o => o.ref)).toEqual([replacement.ref]);
    expect(fs.readdirSync(pendingDir(f))).toEqual([]);
  });

  it.each(['writeFileSync', 'renameSync'])('recovers registration when pending-swap persistence fails (%s)', async operation => {
    const f = fixture(); f.moveMain();
    const original = readOverlays(f.root, { env: f.env });
    f.deps.io[operation] = (file, ...args) => {
      if (file.startsWith(pendingDir(f)) && file.endsWith('.tmp')) throw new Error('pending persistence failed');
      return fs[operation](file, ...args);
    };
    await expect(job(f)).rejects.toThrow('pending persistence failed');
    expect(readOverlays(f.root, { env: f.env })).toEqual(original);
    expect(f.calls).not.toContain('add');
    expect(f.calls).not.toContain('auto-rebase-registered');
    expect(fs.readdirSync(pendingDir(f))).toEqual([]);
    expect(needsYouAlert(f).detail.stage).toBe('register');
    f.deps.io[operation] = fs[operation];
    const replacement = await job(f);
    expect(readOverlays(f.root, { env: f.env }).map(o => o.ref)).toEqual([ref, replacement.ref]);
  });

  it.each([undefined, '0', '1'])('requires explicit auto-rebase opt-in under Vitest (switch %s)', async setting => {
    const f = fixture();
    const live = await planRebuild({ git: (a, o) => run(a, { cwd: f.root, ...o }), headSha: f.baseSha, mainRef: 'origin/main', overlays: [overlay] });
    f.moveMain(); ok(f.root, ['reset', '--hard', live.finalSha]);
    writeRebuildState(f.root, { adopted: { head: live.finalSha } }, f.env);
    const env = { ...f.env }; delete env.WE_DAEMON_AUTO_REBASE;
    if (setting !== undefined) env.WE_DAEMON_AUTO_REBASE = setting;
    const kick = vi.fn(() => ({ started: [ref], skipped: [] })), cleanup = vi.fn();
    const result = await prepareRebuild({ root: f.root, env, run, log: {}, now: Date.now,
      prState: async () => 'OPEN', prBaseChain: async () => null,
      autoRebase: { resolveAutoRebaseSwitch, kickAutoRebase: kick, finishPendingSwaps: cleanup } });
    expect(result.result.reason).toBe('established-overlay-conflict');
    expect(kick).toHaveBeenCalledTimes(setting === '1' ? 1 : 0);
    expect(cleanup).toHaveBeenCalledTimes(setting === '1' ? 1 : 0);
    expect(env.WE_DAEMON_AUTO_REBASE).toBe(setting);
  }, 30_000); // real git work: 5 to 6 s on a busy runner, right at the usual limit

  describe('operator withdrawal during detached repair', () => {
    it.each(['codex', 'testRunner', 'auditor', 'push', 'register'])(
      'does not resurrect an overlay removed during %s', async phase => {
        const f = fixture(); f.moveMain();
        const withdraw = () => removeOverlay(f.root, ref, { env: f.env });
        if (phase === 'push') {
          f.deps.git = (args, opts) => {
            if (args[0] === 'push') withdraw();
            return run(args, opts);
          };
        } else {
          const key = phase === 'register' ? 'addOverlay' : phase;
          const original = f.deps[key];
          f.deps[key] = (...args) => { withdraw(); return original(...args); };
        }
        await expect(job(f)).rejects.toThrow(/registration.*(unavailable|changed)/i);
        expect(readOverlays(f.root, { env: f.env })).toEqual([]);
        expect(f.calls).not.toContain('auto-rebase-registered');
        expect(fs.existsSync(pendingDir(f)) ? fs.readdirSync(pendingDir(f)).filter(n => n.endsWith('.json')) : []).toEqual([]);
        expect(f.scratched.every(p => !fs.existsSync(p))).toBe(true);
        expect(needsYouAlert(f).detail.stage).toBe(phase === 'push' || phase === 'register' ? 'register' : 'push');
        if (!['push', 'register'].includes(phase)) {
          expect(ok(f.root, ['ls-remote', 'origin', `${ref}-auto-*`])).toBe('');
        }
      },
    );

    it.each(['changed', 're-added', 'corrupt'])('refuses a %s source registration after audit', async kind => {
      const f = fixture(); f.moveMain();
      const audit = f.deps.auditor;
      f.deps.auditor = async (...args) => {
        if (kind === 'corrupt') fs.writeFileSync(overlayFilePath(f.root, f.env), '{');
        else {
          if (kind === 're-added') removeOverlay(f.root, ref, { env: f.env });
          addOverlay(f.root, { ...overlay, reason: 'new operator intent', now: '2099-01-01T00:00:00.000Z' }, { env: f.env });
        }
        return audit(...args);
      };
      await expect(job(f)).rejects.toThrow(/registration.*(unavailable|changed)/i);
      expect(f.calls).not.toContain('add');
      expect(f.calls).not.toContain('auto-rebase-registered');
      expect(ok(f.root, ['ls-remote', 'origin', `${ref}-auto-*`])).toBe('');
      expect(fs.existsSync(pendingDir(f)) ? fs.readdirSync(pendingDir(f)).filter(n => n.endsWith('.json')) : []).toEqual([]);
      expect(needsYouAlert(f).detail.stage).toBe('push');
    });

    it.each(['changed', 're-added', 'corrupt'])('refuses a %s source at the locked registration boundary', async kind => {
      const f = fixture(); f.moveMain();
      const add = f.deps.addOverlay;
      f.deps.addOverlay = (...args) => {
        if (kind === 'corrupt') fs.writeFileSync(overlayFilePath(f.root, f.env), '{');
        else {
          if (kind === 're-added') removeOverlay(f.root, ref, { env: f.env });
          addOverlay(f.root, { ...overlay, reason: 'new operator intent', now: '2099-01-01T00:00:00.000Z' }, { env: f.env });
        }
        return add(...args);
      };
      await expect(job(f)).rejects.toThrow(/corrupt|registration.*(unavailable|changed)/i);
      expect(readOverlays(f.root, { env: f.env }).some(o => o.ref === `${ref}-auto-1`)).toBe(false);
      expect(f.calls).not.toContain('auto-rebase-registered');
      expect(fs.existsSync(pendingDir(f)) ? fs.readdirSync(pendingDir(f)).filter(n => n.endsWith('.json')) : []).toEqual([]);
      expect(needsYouAlert(f).detail.stage).toBe('register');
    });

    it('preserves an unrelated registration added during audit', async () => {
      const f = fixture(); f.moveMain();
      const audit = f.deps.auditor;
      f.deps.auditor = async (...args) => {
        addOverlay(f.root, { ref: 'lane/other', pr: 456 }, { env: f.env });
        return audit(...args);
      };
      const result = await job(f);
      expect(readOverlays(f.root, { env: f.env }).map(o => o.ref)).toEqual([ref, 'lane/other', result.ref]);
    });
  });

  describe('test-selection fallback and durable evidence', () => {
    const records = file => fs.readFileSync(file, 'utf8').trim().split('\n').map(JSON.parse);
    const events = f => records(overlayFilePath(f.root, f.env).replace(/\.json$/, '.events.jsonl'));
    const assertRule = (f, result, rule) => {
      expect(events(f).filter(e => e.kind === 'auto-rebase-registered')).toEqual([
        expect.objectContaining({ ref, new: result.ref, rule }),
      ]);
      const pending = fs.readdirSync(pendingDir(f)).filter(n => n.endsWith('.json'));
      expect(pending).toHaveLength(1);
      expect(JSON.parse(fs.readFileSync(join(pendingDir(f), pending[0]), 'utf8'))).toMatchObject({
        old: ref, oldOverlay: expect.objectContaining({ ref }), new: result.ref, rule,
      });
    };
    const assertUnregistered = f => {
      expect(f.calls).not.toContain('add');
      expect(events(f).some(e => e.kind === 'auto-rebase-registered')).toBe(false);
      expect(readOverlays(f.root, { env: f.env })).toEqual([expect.objectContaining(overlay)]);
      expect(ok(f.root, ['ls-remote', 'origin', `${ref}-auto-*`])).toBe('');
      expect(fs.existsSync(pendingDir(f)) ? fs.readdirSync(pendingDir(f)).filter(n => n.endsWith('.json')) : []).toEqual([]);
      expect(f.scratched).toHaveLength(1);
      expect(f.scratched.every(p => !fs.existsSync(p))).toBe(true);
    };

    it.each(['added', 'changed'])('runs an overlay-%s test even without an import edge to the uncovered conflict', async kind => {
      const f = fixture({
        baseFiles: { 'uncovered.txt': 'base\n', ...(kind === 'changed' ? { 'branch.test.mjs': '// original test\n' } : {}) },
        branchFiles: { 'uncovered.txt': 'overlay\n', 'branch.test.mjs': '// overlay regression test\n' },
        mainFiles: { 'uncovered.txt': 'main\n' },
        resolvedFiles: { 'uncovered.txt': 'overlay + main\n' },
      });
      f.moveMain();
      f.deps.testRunner = vi.fn(async ({ root, args, testReport }) => {
        expect(args.slice(0, 8)).toEqual([resolve(f.root, 'scripts/readiness/heavy-admission.mjs'), 'run', `--repo=${fs.realpathSync(root)}`, '--wait-ms=540000', '--', 'npx', 'vitest', 'run']);
        expect(args.slice(8, -3).sort()).toEqual(['branch.test.mjs', 'worker.test.mjs']);
        return reportPassingTests({ root, args, testReport });
      });
      const result = await job(f);
      expect(f.deps.testRunner).toHaveBeenCalledOnce();
      assertRule(f, result, 'overlay-branch-tests+import-graph');
    });

    it('reaches a main-only test through imports of an overlay-changed source module', async () => {
      const f = fixture({
        baseFiles: {
          'uncovered.txt': 'base\n', 'feature.mjs': 'export const value = 1;\n',
          'bridge.mjs': "export { value } from './feature.mjs';\n",
          'feature.test.mjs': "import './bridge.mjs';\n",
        },
        branchFiles: { 'uncovered.txt': 'overlay\n', 'feature.mjs': 'export const value = 2;\n' },
        mainFiles: { 'uncovered.txt': 'main\n' },
        resolvedFiles: { 'uncovered.txt': 'overlay + main\n' },
      });
      f.moveMain();
      // This module is unchanged by the merge; only the overlay's branch diff identifies it.
      expect(ok(f.root, ['diff', '--name-only', f.baseSha, f.oldSha]).split('\n')).not.toContain('feature.test.mjs');
      f.deps.testRunner = vi.fn(async ({ root, args, testReport }) => {
        expect(ok(root, ['show', 'HEAD:feature.mjs'])).toBe('export const value = 2;');
        expect(args.slice(8, -3).sort()).toEqual(['feature.test.mjs', 'worker.test.mjs']);
        return reportPassingTests({ root, args, testReport });
      });
      const result = await job(f);
      expect(f.deps.testRunner).toHaveBeenCalledOnce();
      assertRule(f, result, 'overlay-branch-tests+import-graph');
    });

    it.each(['non-conflicting', 'conflicting', 'leading whitespace'])('runs a directly importing non-ASCII test for a %s module changed by the fixer', async kind => {
      const prefix = kind === 'leading whitespace' ? ' ' : '';
      const file = `${prefix}café.mjs`, test = `${prefix}café.test.mjs`;
      const f = fixture({
        baseFiles: { [file]: 'export const value = 1;\n', [test]: `import './${file}';\n` },
        branchFiles: kind === 'conflicting' ? { [file]: 'export const value = 2;\n' } : {},
        mainFiles: kind === 'conflicting' ? { [file]: 'export const value = 3;\n' } : {},
        resolvedFiles: { [file]: 'export const value = 4;\n' },
      });
      f.deps.git = (args, opts) => run(['-c', 'core.quotepath=true', ...args], opts);
      f.moveMain();
      f.deps.testRunner = vi.fn(async ({ root, args, testReport }) => {
        expect(args.slice(8, -3).sort()).toEqual([test, 'worker.test.mjs']);
        expect(ok(root, ['show', `HEAD:${file}`])).toBe('export const value = 4;');
        return reportPassingTests({ root, args, testReport });
      });
      const result = await job(f);
      expect(f.deps.testRunner).toHaveBeenCalledOnce();
      assertRule(f, result, 'related-tests');
      const evidence = records(alertsFilePath(f.root, f.env)).find(e => e.kind === 'auto-rebase-evidence');
      expect(evidence.detail).toMatchObject({ rule: 'related-tests', noTestFiles: [] });
      if (kind === 'conflicting') expect(evidence.detail.conflicts[file]).toContain('<<<<<<<');
    });

    it('finds a non-ASCII overlay source and its importing test in the branch fallback', async () => {
      const file = 'café.mjs', test = 'café.test.mjs';
      const f = fixture({
        workerTest: false,
        baseFiles: { [file]: 'export const value = 1;\n', [test]: `import './${file}';\n` },
        branchFiles: { [file]: 'export const value = 2;\n' },
      });
      f.deps.git = (args, opts) => run(['-c', 'core.quotepath=true', ...args], opts);
      f.moveMain();
      f.deps.testRunner = vi.fn(async ({ root, args, testReport }) => {
        expect(args.slice(8, -3)).toEqual([test]);
        return reportPassingTests({ root, args, testReport });
      });
      const result = await job(f);
      expect(f.deps.testRunner).toHaveBeenCalledOnce();
      assertRule(f, result, 'overlay-branch-tests+import-graph');
    });

    it('requires a Codex review and registers its rule when there are no tests anywhere', async () => {
      const f = fixture({ workerTest: false }); f.moveMain();
      const result = await job(f);
      expect(f.deps.testRunner).not.toHaveBeenCalled();
      expect(f.deps.auditor).toHaveBeenCalledOnce();
      expect(f.deps.auditor.mock.calls[0][0].args).toContain('--review');
      expect(f.calls).toEqual(['codex', 'audit', 'add', 'auto-rebase-registered']);
      assertRule(f, result, 'codex-audit-required');
    });

    it.each(['WEAKENED', 'Probably NOT WEAKENED', undefined])('refuses empty-fallback registration without an exact audit certification: %s', async lastMessage => {
      const f = fixture({ workerTest: false }); f.moveMain();
      f.deps.auditor = vi.fn(async () => agentResult({ lastMessage }));
      await expect(job(f)).rejects.toThrow(/audit/i);
      expect(f.deps.testRunner).not.toHaveBeenCalled();
      expect(f.deps.auditor).toHaveBeenCalledOnce();
      expect(f.deps.auditor.mock.calls[0][0].args).toContain('--review');
      assertUnregistered(f);
    });

    it.each(['NOT WEAKENED', 'WEAKENED', 'Probably NOT WEAKENED', 'NOT WEAKENED\n', undefined])(
      'rejects a fixer-deleted existing test before audit even with verdict %s', async lastMessage => {
        const f = fixture(); f.moveMain();
        const resolveConflicts = f.deps.codex;
        f.deps.codex = async options => {
          const result = await resolveConflicts(options);
          expect(fs.existsSync(join(options.root, 'worker.test.mjs'))).toBe(true);
          fs.unlinkSync(join(options.root, 'worker.test.mjs'));
          return result;
        };
        f.deps.auditor = vi.fn(async () => agentResult({ lastMessage }));
        await expect(job(f)).rejects.toThrow('existing test removed by resolution; human review required');
        assertUnregistered(f);
        expect(needsYouAlert(f)).toMatchObject({ detail: { ref, stage: 'tests' } });
        expect(f.deps.testRunner).not.toHaveBeenCalled();
        expect(f.deps.auditor).not.toHaveBeenCalled();
      },
    );

    it.each(['overlay', 'main'])('rejects deletion of an unrelated test present only in %s even when related tests remain', async parent => {
      const file = 'unrelated-\u00e9.test.ts';
      const f = fixture({ [parent === 'overlay' ? 'branchFiles' : 'mainFiles']: { [file]: '// existing test\n' } });
      f.moveMain();
      const resolveConflicts = f.deps.codex;
      f.deps.codex = async options => {
        const result = await resolveConflicts(options);
        expect(fs.existsSync(join(options.root, 'worker.test.mjs'))).toBe(true);
        fs.unlinkSync(join(options.root, file));
        return result;
      };
      await expect(job(f)).rejects.toThrow('existing test removed by resolution; human review required');
      assertUnregistered(f);
      expect(needsYouAlert(f)).toMatchObject({ detail: { ref, stage: 'tests' } });
      expect(f.deps.testRunner).not.toHaveBeenCalled();
      expect(f.deps.auditor).not.toHaveBeenCalled();
    });

    it.each(['overlay', 'main'])('rejects renaming an existing %s test to a non-test filename', async parent => {
      const file = 'regression.test.mjs', renamed = 'regression.mjs';
      const f = fixture({ [parent === 'overlay' ? 'branchFiles' : 'mainFiles']: { [file]: '// existing test\n' } });
      f.moveMain();
      const parentSha = parent === 'overlay' ? f.oldSha : ok(f.root, ['rev-parse', 'HEAD']);
      const resolveConflicts = f.deps.codex;
      f.deps.codex = async options => {
        const result = await resolveConflicts(options);
        ok(options.root, ['mv', file, renamed]);
        expect(ok(options.root, ['diff', '--cached', '--name-status', '--find-renames', parentSha]))
          .toContain(`R100\t${file}\t${renamed}`);
        return result;
      };
      await expect(job(f)).rejects.toThrow('existing test removed by resolution; human review required');
      assertUnregistered(f);
      expect(needsYouAlert(f)).toMatchObject({ detail: { ref, stage: 'tests' } });
      expect(f.deps.testRunner).not.toHaveBeenCalled();
      expect(f.deps.auditor).not.toHaveBeenCalled();
    });

    it.each(['overlay', 'main'])('rejects deleting an existing %s Playwright .spec.ts test', async parent => {
      const file = 'browser.spec.ts';
      const f = fixture({ [parent === 'overlay' ? 'branchFiles' : 'mainFiles']: { [file]: '// existing Playwright test\n' } });
      f.moveMain();
      const resolveConflicts = f.deps.codex;
      f.deps.codex = async options => {
        const result = await resolveConflicts(options);
        fs.unlinkSync(join(options.root, file));
        return result;
      };
      await expect(job(f)).rejects.toThrow('existing test removed by resolution; human review required');
      assertUnregistered(f);
      expect(needsYouAlert(f)).toMatchObject({ detail: { ref, stage: 'tests' } });
      expect(f.deps.testRunner).not.toHaveBeenCalled();
      expect(f.deps.auditor).not.toHaveBeenCalled();
    });

    it.each(['overlay', 'main', 'candidate'])('fails closed before audit when the %s file list cannot be read', async parent => {
      const f = fixture({ workerTest: false }); f.moveMain();
      const parentSha = parent === 'overlay' ? f.oldSha : ok(f.root, ['rev-parse', 'HEAD']);
      f.deps.git = (args, opts) => args[0] === 'ls-tree' && (parent === 'candidate'
        ? !args.includes(f.oldSha) && !args.includes(parentSha) : args.includes(parentSha))
        ? { status: 1, stdout: '' } : run(args, opts);
      await expect(job(f)).rejects.toThrow('command failed or incomplete');
      assertUnregistered(f);
      expect(needsYouAlert(f)).toMatchObject({ detail: { ref, stage: 'tests' } });
      expect(f.deps.testRunner).not.toHaveBeenCalled();
      expect(f.deps.auditor).not.toHaveBeenCalled();
    });

    it.each(['evidence only', 'all alerts'])('fails closed at tests when appending %s fails', async failure => {
      const f = fixture(); f.moveMain();
      const alerts = alertsFilePath(f.root, f.env);
      const error = new Error('injected evidence append failure');
      f.deps.io.appendFileSync = vi.fn((file, data, ...args) => {
        if (file === alerts && (failure === 'all alerts' || JSON.parse(data).kind === 'auto-rebase-evidence')) throw error;
        return fs.appendFileSync(file, data, ...args);
      });
      await expect(job(f)).rejects.toBe(error);
      expect(f.deps.io.appendFileSync).toHaveBeenCalledWith(alerts, expect.stringContaining('auto-rebase-evidence'));
      expect(f.deps.testRunner).not.toHaveBeenCalled();
      expect(f.deps.auditor).not.toHaveBeenCalled();
      expect(events(f).filter(e => e.kind === 'auto-rebase-needs-you')).toEqual([
        expect.objectContaining({ ref, stage: 'tests', reason: error.message }),
      ]);
      if (failure === 'evidence only') expect(needsYouAlert(f)).toMatchObject({
        detail: { ref, stage: 'tests', reason: error.message },
      });
      assertUnregistered(f);
    });

    it.each(['success', 'audit failure'])('persists original conflict markers and noTestFiles before audit, surviving cleanup on %s', async outcome => {
      const f = fixture({ workerTest: false }); f.moveMain();
      let conflicted;
      const resolveConflicts = f.deps.codex;
      f.deps.codex = async options => {
        conflicted = fs.readFileSync(join(options.root, 'worker.mjs'), 'utf8');
        expect(conflicted).toContain('<<<<<<<');
        expect(conflicted).toContain('=======');
        expect(conflicted).toContain('>>>>>>>');
        return resolveConflicts(options);
      };
      const evidence = () => records(alertsFilePath(f.root, f.env)).filter(e => e.kind === 'auto-rebase-evidence');
      const assertEvidence = () => expect(evidence()).toEqual([expect.objectContaining({
        detail: { ref, rule: 'codex-audit-required', noTestFiles: ['worker.mjs'], conflicts: { 'worker.mjs': conflicted } },
      })]);
      f.deps.auditor = vi.fn(async ({ root }) => {
        expect(fs.existsSync(root)).toBe(true);
        assertEvidence();
        return agentResult({ lastMessage: outcome === 'success' ? 'NOT WEAKENED' : 'WEAKENED' });
      });
      if (outcome === 'success') await job(f);
      else await expect(job(f)).rejects.toThrow(/audit/i);
      expect(f.deps.auditor).toHaveBeenCalledOnce();
      expect(f.deps.testRunner).not.toHaveBeenCalled();
      expect(f.scratched).toHaveLength(1);
      expect(f.scratched.every(p => !fs.existsSync(p))).toBe(true);
      assertEvidence();
      if (outcome === 'audit failure') assertUnregistered(f);
    });

    it('caps each persisted conflict at 64KB and retains the audit escalation for oversized evidence', async () => {
      const f = fixture({
        workerTest: false,
        baseFiles: { 'large.txt': 'base\n' },
        branchFiles: { 'large.txt': `${'overlay\n'.repeat(10_000)}` },
        mainFiles: { 'large.txt': `${'main\n'.repeat(15_000)}` },
        resolvedFiles: { 'large.txt': 'overlay + main\n' },
      });
      f.moveMain();
      let conflicted;
      const resolveConflicts = f.deps.codex;
      f.deps.codex = async options => {
        conflicted = fs.readFileSync(join(options.root, 'large.txt'), 'utf8');
        expect(Buffer.byteLength(conflicted)).toBeGreaterThan(64 * 1024);
        return resolveConflicts(options);
      };
      await job(f);
      const evidence = records(alertsFilePath(f.root, f.env)).find(e => e.kind === 'auto-rebase-evidence');
      expect(evidence).toBeDefined();
      expect(evidence.detail.rule).toBe('codex-audit-required');
      expect(evidence.detail.noTestFiles.sort()).toEqual(['large.txt', 'worker.mjs']);
      const captured = evidence.detail.conflicts['large.txt'];
      expect(captured).toBe(conflicted.slice(0, 64 * 1024));
      expect(Buffer.byteLength(captured)).toBeLessThanOrEqual(64 * 1024);
      expect(evidence.detail.conflicts['worker.mjs']).toContain('<<<<<<<');
      expect(f.deps.testRunner).not.toHaveBeenCalled();
      expect(f.deps.auditor).toHaveBeenCalledOnce();
    });

    it('never captures an external secret through a conflicted symlink in alerts', async () => {
      const f = fixture();
      const secret = 'EXTERNAL_SECRET_MUST_NEVER_REACH_ALERTS';
      const external = join(f.base, 'external-secret.txt');
      fs.writeFileSync(external, secret);
      ok(f.root, ['checkout', '-q', ref]);
      fs.symlinkSync(external, join(f.root, 'secret.txt'));
      ok(f.root, ['add', 'secret.txt']); ok(f.root, ['commit', '-qm', 'overlay symlink']);
      ok(f.root, ['push', '-q', 'origin', ref]);
      ok(f.root, ['checkout', '-q', 'main']);
      fs.symlinkSync('main-target.txt', join(f.root, 'secret.txt'));
      ok(f.root, ['add', 'secret.txt']);
      f.moveMain();
      f.deps.io.lstatSync = vi.fn(fs.lstatSync);
      f.deps.io.openSync = vi.fn(fs.openSync);
      const resolveConflicts = f.deps.codex;
      f.deps.codex = async options => {
        const path = join(options.root, 'secret.txt');
        expect(ok(options.root, ['diff', '--name-only', '--diff-filter=U']).split('\n')).toContain('secret.txt');
        expect(fs.lstatSync(path).isSymbolicLink()).toBe(true);
        expect(fs.readlinkSync(path)).toBe(external);
        expect(f.deps.io.lstatSync).toHaveBeenCalledWith(path);
        expect(f.deps.io.openSync.mock.calls.some(([file]) => file === path)).toBe(false);
        fs.unlinkSync(path);
        write(options.root, 'secret.txt', 'resolved\n');
        ok(options.root, ['add', 'secret.txt']);
        return resolveConflicts(options);
      };
      await job(f);
      const alerts = alertsFilePath(f.root, f.env);
      expect(fs.readFileSync(alerts, 'utf8')).not.toContain(secret);
      const evidence = records(alerts).find(e => e.kind === 'auto-rebase-evidence');
      expect(evidence.detail.conflicts).not.toHaveProperty('secret.txt');
      expect(evidence.detail.conflicts['worker.mjs']).toContain('<<<<<<<');
      expect(fs.readFileSync(external, 'utf8')).toBe(secret);
      expect(f.deps.auditor).toHaveBeenCalledOnce();
    });

    it('reads at most 64KB per conflict and closes descriptors after read failure', async () => {
      const f = fixture({
        workerTest: false,
        baseFiles: { 'large.txt': 'base\n' },
        branchFiles: { 'large.txt': 'overlay\n'.repeat(10_000) },
        mainFiles: { 'large.txt': 'main\n'.repeat(15_000) },
        resolvedFiles: { 'large.txt': 'overlay + main\n' },
      });
      f.moveMain();
      const captures = [], descriptors = new Map();
      f.deps.io.openSync = (path, flags) => {
        const fd = fs.openSync(path, flags);
        const capture = { path, flags, fd, reads: [], bytes: 0, closed: false };
        captures.push(capture); descriptors.set(fd, capture);
        return fd;
      };
      f.deps.io.readSync = (fd, buffer, offset, length, position) => {
        const capture = descriptors.get(fd);
        capture.reads.push({ offset, length, position, capacity: buffer.length });
        if (capture.path.endsWith('worker.mjs')) throw new Error('injected read failure');
        const bytes = fs.readSync(fd, buffer, offset, Math.min(length, 4096), position);
        capture.bytes += bytes;
        return bytes;
      };
      f.deps.io.closeSync = vi.fn(fd => {
        descriptors.get(fd).closed = true;
        descriptors.delete(fd);
        fs.closeSync(fd);
      });
      await job(f);
      expect(captures).toHaveLength(2);
      for (const capture of captures) {
        expect(capture.flags).toBe(fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
        expect(capture.bytes).toBeLessThanOrEqual(64 * 1024);
        expect(capture.closed).toBe(true);
        expect(f.deps.io.closeSync).toHaveBeenCalledWith(capture.fd);
        for (const read of capture.reads) {
          expect(read.capacity).toBe(64 * 1024);
          expect(read.offset + read.length).toBeLessThanOrEqual(64 * 1024);
          expect(read.position + read.length).toBeLessThanOrEqual(64 * 1024);
        }
      }
      const large = captures.find(c => c.path.endsWith('large.txt'));
      expect(large.reads.length).toBeGreaterThan(1);
      expect(large.bytes).toBe(64 * 1024);
      const failed = captures.find(c => c.path.endsWith('worker.mjs'));
      expect(failed.reads).toHaveLength(1);
      expect(descriptors.size).toBe(0);
      const evidence = records(alertsFilePath(f.root, f.env)).find(e => e.kind === 'auto-rebase-evidence');
      expect(Buffer.byteLength(evidence.detail.conflicts['large.txt'])).toBe(64 * 1024);
      expect(evidence.detail.conflicts).not.toHaveProperty('worker.mjs');
      expect(f.deps.testRunner).not.toHaveBeenCalled();
      expect(f.deps.auditor).toHaveBeenCalledOnce();
    });

    it('records related-tests in the registration event and pending swap on the existing path', async () => {
      const f = fixture(); f.moveMain();
      const result = await job(f);
      expect(f.deps.testRunner).toHaveBeenCalledOnce();
      assertRule(f, result, 'related-tests');
    });

    it.each([
      ['nonzero exit', { status: 1, stderr: 'regression failed' }],
      ['signal exit', { status: null, signal: 'SIGTERM' }],
      ['process error', { status: 0, error: new Error('runner error') }],
      ['missing status', {}],
      ['missing result', undefined],
    ])('records related-tests evidence before a failing test run (%s) and never registers a pass', async (_mode, result) => {
      const f = fixture(); f.moveMain();
      f.deps.testRunner = vi.fn(async () => result);
      await expect(job(f)).rejects.toThrow('selected test failed or incomplete');
      expect(f.deps.testRunner).toHaveBeenCalledOnce();
      expect(f.deps.auditor).not.toHaveBeenCalled();
      assertUnregistered(f);
      expect(needsYouAlert(f).detail).toMatchObject({ stage: 'tests', reason: 'selected test failed or incomplete' });
      expect(records(alertsFilePath(f.root, f.env))).toContainEqual(expect.objectContaining({
        kind: 'auto-rebase-evidence', detail: expect.objectContaining({ ref, rule: 'related-tests', noTestFiles: [] }),
      }));
    });
  });

  it('defaults on, follows policy sources, and logs every consultation', () => {
    const dir = temp(), settingsPath = join(dir, 'settings.json');
    const env = { WE_PLATFORM_PREFERENCES_FILE: join(dir, 'missing') };
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(resolveAutoRebaseSwitch(env, { settingsPath })).toEqual({ enabled: true, source: 'standard' });
    fs.writeFileSync(settingsPath, JSON.stringify({ autoRebase: { enabled: true } }));
    expect(resolveAutoRebaseSwitch(env, { settingsPath })).toEqual({ enabled: true, source: 'tool' });
    expect(resolveAutoRebaseSwitch({ ...env, WE_DAEMON_AUTO_REBASE: '0' }, { settingsPath })).toEqual({ enabled: false, source: 'env' });
    expect(log).toHaveBeenCalledWith('autoRebase=off source=env');
    expect(log).toHaveBeenCalledTimes(3);
  });

  it('env off disables kick without spawning or writing markers', () => {
    const f = fixture(), spawnFn = vi.fn();
    expect(kickAutoRebase({ ...f, env: { ...f.env, WE_DAEMON_AUTO_REBASE: '0' }, lost: [overlay], spawnFn })).toEqual({ started: [], skipped: [ref] });
    expect(spawnFn).not.toHaveBeenCalled(); expect(fs.existsSync(pendingDir(f))).toBe(false);
  });

  it('single-flights each ref, uses detached node, recovers a stale marker, and releases a failed spawn', () => {
    const f = fixture(), unref = vi.fn(), spawnFn = vi.fn(() => ({ unref }));
    const kick = () => kickAutoRebase({ ...f, lost: [overlay], spawnFn });
    expect(kick().started).toEqual([ref]); expect(kick().skipped).toEqual([ref]);
    expect(spawnFn.mock.calls[0][1]).toEqual(expect.arrayContaining([`--clone=${f.root}`, `--ref=${ref}`]));
    expect(spawnFn.mock.calls[0][2]).toMatchObject({ detached: true, stdio: 'ignore' }); expect(unref).toHaveBeenCalledTimes(1);
    const marker = join(pendingDir(f), fs.readdirSync(pendingDir(f))[0]);
    fs.utimesSync(marker, new Date(0), new Date(0)); expect(kick().started).toEqual([ref]);
    fs.unlinkSync(marker); spawnFn.mockImplementationOnce(() => { throw new Error('spawn failed'); });
    expect(kick().skipped).toEqual([ref]); expect(kick().started).toEqual([ref]);
  });

  it('retains a failed worker marker to bound retries until it becomes stale', () => {
    const f = fixture(), spawnFn = vi.fn(() => ({ unref() {} }));
    kickAutoRebase({ ...f, lost: [overlay], spawnFn });
    removeOverlay(f.root, ref, { env: f.env }); // fail before git, network, or Codex is consulted
    const args = spawnFn.mock.calls[0][1];
    const worker = spawnSync(process.execPath, args, { env: f.env, encoding: 'utf8', timeout: 20_000 });
    expect(worker.status).toBe(1);
    expect(kickAutoRebase({ ...f, lost: [overlay], spawnFn }).skipped).toEqual([ref]);
    expect(spawnFn).toHaveBeenCalledTimes(1);
  });

  it.each(['success', 'failure'])('heartbeats a live worker past marker expiry and clears its unrefed timer on %s', async outcome => {
    const f = fixture(); f.moveMain();
    const spawnFn = vi.fn(() => ({ unref() {} }));
    const kick = () => kickAutoRebase({ ...f, lost: [overlay], spawnFn });
    kick();
    const marker = join(pendingDir(f), `${encodeURIComponent(ref)}.lock`);
    const token = fs.readFileSync(marker, 'utf8');
    vi.useFakeTimers({ now: new Date('2026-10-23T00:00:00.000Z') });
    const start = Date.now();
    fs.utimesSync(marker, new Date(start), new Date(start));
    const touch = vi.fn((...args) => fs.utimesSync(...args));
    f.deps.io.utimesSync = touch;
    const interval = vi.spyOn(globalThis, 'setInterval');
    let release;
    const paused = new Promise(resolve => { release = resolve; });
    const original = f.deps.codex;
    f.deps.codex = async options => {
      await paused;
      if (outcome === 'failure') throw new Error('worker failed');
      return original(options);
    };
    const worker = runAutoRebase({ root: f.root, ref, token, env: f.env, deps: f.deps });
    const completed = outcome === 'failure' ? expect(worker).rejects.toThrow('worker failed') : expect(worker).resolves.toMatchObject({ ref: `${ref}-auto-1` });
    try {
      expect(interval).toHaveBeenCalledWith(expect.any(Function), 60_000);
      expect(interval.mock.results[0].value.hasRef()).toBe(false);
      await vi.advanceTimersByTimeAsync(31 * 60_000);
      expect(touch).toHaveBeenCalledTimes(31);
      expect(fs.statSync(marker).mtimeMs).toBe(start + 31 * 60_000);
      expect(kick().skipped).toEqual([ref]);
      expect(spawnFn).toHaveBeenCalledOnce();
      // A replaced marker belongs to another flight and must never be refreshed.
      fs.writeFileSync(marker, 'another-worker');
      await vi.advanceTimersByTimeAsync(60_000);
      expect(touch).toHaveBeenCalledTimes(31);
    } finally {
      release();
      await completed;
    }
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(touch).toHaveBeenCalledTimes(31);
  });

  it.each(['async spawn', 'sync spawn', 'marker creation'])('alerts in both sinks on %s launch failure', async failure => {
    const f = fixture(), child = new EventEmitter(); child.unref = vi.fn();
    const spawnFn = vi.fn(() => child);
    if (failure === 'sync spawn') spawnFn.mockImplementation(() => { throw new Error('spawn failed'); });
    if (failure === 'marker creation') fs.writeFileSync(pendingDir(f), 'blocked marker directory');
    const result = kickAutoRebase({ ...f, lost: [overlay], spawnFn });
    if (failure === 'async spawn') {
      expect(result.started).toEqual([ref]);
      await Promise.resolve(); child.emit('error', new Error('spawn failed asynchronously'));
      expect(fs.existsSync(join(pendingDir(f), `${encodeURIComponent(ref)}.lock`))).toBe(false);
    } else expect(result.skipped).toEqual([ref]);
    if (failure === 'marker creation') expect(spawnFn).not.toHaveBeenCalled();
    const events = fs.readFileSync(overlayFilePath(f.root, f.env).replace(/\.json$/, '.events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
    expect(events.filter(e => e.kind === 'auto-rebase-needs-you')).toEqual([
      expect.objectContaining({ ref, stage: 'launch', reason: expect.any(String) }),
    ]);
    expect(needsYouAlert(f)).toMatchObject({
      kind: 'auto-rebase-needs-you', detail: { ref, stage: 'launch', reason: expect.any(String) },
    });
    expect(readOverlays(f.root, { env: f.env })).toEqual([expect.objectContaining(overlay)]);
  });

  it('does not escalate an active marker as a launch failure', () => {
    const f = fixture(), spawnFn = vi.fn(() => ({ unref() {} }));
    kickAutoRebase({ ...f, lost: [overlay], spawnFn });
    expect(kickAutoRebase({ ...f, lost: [overlay], spawnFn }).skipped).toEqual([ref]);
    expect(spawnFn).toHaveBeenCalledOnce();
    expect(fs.existsSync(alertsFilePath(f.root, f.env))).toBe(false);
  });

  it('merges both parents, tests then audits then registers; only removes old after real HEAD adoption; stack clears hold', async () => {
    const f = fixture();
    const live = await planRebuild({ git: (a, o) => run(a, { cwd: f.root, ...o }), headSha: f.baseSha, mainRef: 'origin/main', overlays: [overlay] });
    f.moveMain();
    const lost = await planRebuild({ git: (a, o) => run(a, { cwd: f.root, ...o }), headSha: live.finalSha, mainRef: 'origin/main', overlays: [overlay] });
    expect(lost.establishedLost.map(o => o.ref)).toEqual([ref]);
    const result = await job(f);
    expect(result.ref).toBe(`${ref}-auto-1`);
    expect(f.calls).toEqual(['codex', 'tests', 'audit', 'add', 'auto-rebase-registered']);
    expect(readOverlays(f.root, { env: f.env })).toEqual(expect.arrayContaining([expect.objectContaining({ ref: result.ref, pr: overlay.pr, reason: `auto-rebase of ${ref}` })]));
    expect(f.scratched.every(p => !fs.existsSync(p))).toBe(true);
    swaps(f); expect(f.calls).not.toContain('remove');
    ok(f.root, ['fetch', 'origin']);
    const plan = await planRebuild({ git: (a, o) => run(a, { cwd: f.root, ...o }), headSha: live.finalSha, mainRef: 'origin/main', overlays: readOverlays(f.root, { env: f.env }), prState: async () => 'OPEN', prBaseChain: async () => ['main'] });
    expect(plan.establishedLost).toEqual([]);
    expect(plan.decisions).toContainEqual(expect.objectContaining({ ref, reason: 'stack-contained' }));
    ok(f.root, ['reset', '--hard', plan.finalSha]); swaps(f);
    expect(f.calls.slice(-2)).toEqual(['remove', 'auto-rebase-swapped']);
    expect(readOverlays(f.root, { env: f.env }).map(o => o.ref)).toEqual([result.ref]);
    expect(fs.readdirSync(pendingDir(f))).toEqual([]);
  });

  it('selects related tests for a non-conflicting module edited by the fixer', async () => {
    const f = fixture({ extraModule: true }); f.moveMain();
    const resolveConflicts = f.deps.codex;
    f.deps.codex = async options => {
      const result = await resolveConflicts(options);
      write(options.root, 'extra.mjs', 'fixer also changed this module\n');
      return result; // The worker stages this additional edit through git add -A.
    };
    f.deps.testRunner = vi.fn(async ({ root, args, testReport }) => {
      expect(args.slice(0, 8)).toEqual([resolve(f.root, 'scripts/readiness/heavy-admission.mjs'), 'run', `--repo=${fs.realpathSync(root)}`, '--wait-ms=540000', '--', 'npx', 'vitest', 'run']);
      expect(args.slice(8, -3).sort()).toEqual(['extra.test.mjs', 'worker.test.mjs']);
      expect(ok(root, ['show', 'HEAD:extra.mjs'])).toBe('fixer also changed this module');
      return reportPassingTests({ root, args, testReport });
    });
    await job(f);
    expect(f.deps.testRunner).toHaveBeenCalledOnce();
  });

  it.each(['advanced origin tip', 'failed fetch', 'unreadable tip'])('keeps both registrations and alerts when the pending replacement cannot cover %s', async failure => {
    const f = fixture(); f.moveMain(); const replacement = await job(f);
    ok(f.root, ['fetch', 'origin']); ok(f.root, ['reset', '--hard', replacement.newSha]);
    if (failure === 'advanced origin tip') {
      const author = join(f.base, 'author');
      ok(f.base, ['clone', '-q', '--branch', ref, f.origin, author]);
      write(author, 'worker.mjs', 'new overlay intent\n'); ok(author, ['commit', '-qam', 'old ref advanced']);
      ok(author, ['push', '-q', 'origin', ref]);
      expect(ok(f.root, ['rev-parse', `origin/${ref}`])).toBe(f.oldSha);
    }
    const probe = vi.fn((args, opts) => {
      if (failure === 'failed fetch' && args[0] === 'fetch') return { status: 1 };
      if (failure === 'unreadable tip' && args[0] === 'rev-parse') return { status: 0, stdout: '' };
      return run(args, opts);
    });
    finishPendingSwaps({ root: f.root, env: f.env, run: probe });
    expect(probe).toHaveBeenCalledWith(['fetch', 'origin', `+refs/heads/${ref}:refs/remotes/origin/${ref}`], expect.objectContaining({ cwd: f.root }));
    expect(readOverlays(f.root, { env: f.env }).map(o => o.ref)).toEqual([ref, replacement.ref]);
    expect(fs.readdirSync(pendingDir(f))).toHaveLength(1);
    expect(needsYouAlert(f)).toMatchObject({
      kind: 'auto-rebase-needs-you', detail: { ref, stage: 'swap' },
    });
    const events = fs.readFileSync(overlayFilePath(f.root, f.env).replace(/\.json$/, '.events.jsonl'), 'utf8');
    expect(events).toContain('auto-rebase-needs-you'); expect(events).not.toContain('auto-rebase-swapped');
  });

  it.each(['removed registration', 'corrupt list', 'deleted remote', 'rewound remote', 'rewritten remote', 'failed replacement fetch', 'unreadable replacement tip'])(
    'retains the old registration and pending evidence and alerts in both sinks on %s after adoption', async failure => {
      const f = fixture(); f.moveMain(); const replacement = await job(f);
      ok(f.root, ['fetch', 'origin']); ok(f.root, ['reset', '--hard', replacement.newSha]);
      const listFile = overlayFilePath(f.root, f.env);
      if (failure === 'removed registration') removeOverlay(f.root, replacement.ref, { env: f.env });
      if (failure === 'corrupt list') fs.appendFileSync(listFile, '\n{');
      if (failure === 'deleted remote') ok(f.origin, ['update-ref', '-d', `refs/heads/${replacement.ref}`]);
      if (failure === 'rewound remote' || failure === 'rewritten remote') {
        const tip = failure === 'rewound remote' ? f.oldSha : ok(f.root, ['rev-parse', 'origin/main']);
        ok(f.origin, ['update-ref', `refs/heads/${replacement.ref}`, tip]);
      }
      // Cached origin still passes: only a fresh remote read can detect deletion or rewriting.
      expect(ok(f.root, ['rev-parse', `origin/${replacement.ref}`])).toBe(replacement.newSha);
      const pendingFile = join(pendingDir(f), fs.readdirSync(pendingDir(f))[0]);
      const pending = fs.readFileSync(pendingFile, 'utf8'), list = fs.readFileSync(listFile, 'utf8');
      const remove = vi.fn(), probe = vi.fn((args, opts) => {
        if (failure === 'failed replacement fetch' && args[0] === 'fetch' && args.includes(`+refs/heads/${replacement.ref}:refs/remotes/origin/${replacement.ref}`)) return { status: 1 };
        if (failure === 'unreadable replacement tip' && args[0] === 'rev-parse' && args.includes(`refs/remotes/origin/${replacement.ref}`)) return { status: 0, stdout: '' };
        return run(args, opts);
      });
      finishPendingSwaps({ root: f.root, env: f.env, run: probe, removeOverlay: remove });
      expect(remove).not.toHaveBeenCalled();
      expect(fs.readFileSync(listFile, 'utf8')).toBe(list);
      expect(fs.readFileSync(pendingFile, 'utf8')).toBe(pending);
      if (failure !== 'corrupt list') expect(readOverlays(f.root, { env: f.env }).map(o => o.ref)).toEqual(
        failure === 'removed registration' ? [ref] : [ref, replacement.ref]);
      const events = fs.readFileSync(listFile.replace(/\.json$/, '.events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
      expect(events.filter(e => e.kind === 'auto-rebase-needs-you')).toEqual([
        expect.objectContaining({ ref, stage: 'swap', reason: expect.any(String) }),
      ]);
      expect(events.some(e => e.kind === 'auto-rebase-swapped')).toBe(false);
      expect(needsYouAlert(f)).toMatchObject({
        kind: 'auto-rebase-needs-you', detail: { ref, stage: 'swap', reason: expect.any(String) },
      });
    },
  );

  it('finishes a pending swap when the registered remote replacement advances beyond newSha', async () => {
    const f = fixture(); f.moveMain(); const replacement = await job(f);
    ok(f.root, ['fetch', 'origin']); ok(f.root, ['reset', '--hard', replacement.newSha]);
    const author = join(f.base, 'author');
    ok(f.base, ['clone', '-q', '--branch', replacement.ref, f.origin, author]);
    write(author, 'followup.txt', 'replacement advanced\n'); ok(author, ['add', '.']);
    ok(author, ['commit', '-qm', 'replacement followup']); ok(author, ['push', '-q', 'origin', replacement.ref]);
    swaps(f);
    expect(ok(f.root, ['rev-parse', `origin/${replacement.ref}`])).toBe(ok(author, ['rev-parse', 'HEAD']));
    expect(readOverlays(f.root, { env: f.env }).map(o => o.ref)).toEqual([replacement.ref]);
    expect(fs.readdirSync(pendingDir(f))).toEqual([]);
    expect(f.calls.slice(-2)).toEqual(['remove', 'auto-rebase-swapped']);
    expect(needsYouAlerts(f)).toEqual([]);
  });

  it('keeps the original and pending evidence when the replacement is withdrawn before cleanup takes the list mutex', async () => {
    const f = fixture(); f.moveMain(); const replacement = await job(f);
    ok(f.root, ['fetch', 'origin']); ok(f.root, ['reset', '--hard', replacement.newSha]);
    // The operator unloads the replacement after cleanup's registration read, just before the removal locks the list.
    const remove = (root, r, opts) => { removeOverlay(root, replacement.ref, { env: f.env }); return removeOverlay(root, r, opts); };
    expect(() => finishPendingSwaps({ root: f.root, env: f.env, run, removeOverlay: remove })).not.toThrow();
    expect(readOverlays(f.root, { env: f.env }).map(o => o.ref)).toEqual([ref]);
    expect(fs.readdirSync(pendingDir(f))).toHaveLength(1);
    expect(needsYouAlert(f)).toMatchObject({ detail: { ref, stage: 'swap', reason: 'replacement registration unavailable' } });
  });

  it('escalates a pending swap whose replacement is unregistered before adoption, keeping the original and evidence', async () => {
    const f = fixture(); f.moveMain(); const replacement = await job(f);
    removeOverlay(f.root, replacement.ref, { env: f.env });
    expect(() => swaps(f)).not.toThrow();
    expect(f.calls).not.toContain('remove');
    expect(readOverlays(f.root, { env: f.env }).map(o => o.ref)).toEqual([ref]);
    expect(fs.readdirSync(pendingDir(f))).toHaveLength(1);
    expect(needsYouAlert(f)).toMatchObject({ detail: { ref, stage: 'swap', reason: expect.stringContaining('unregistered before adoption') } });
  });

  it('never removes an original the operator re-registers before cleanup takes the list mutex', async () => {
    const f = fixture(); f.moveMain(); const replacement = await job(f);
    ok(f.root, ['fetch', 'origin']); ok(f.root, ['reset', '--hard', replacement.newSha]);
    const remove = (root, r, opts) => { addOverlay(root, { ref, pr: 999, reason: 'operator re-registration' }, { env: f.env }); return removeOverlay(root, r, opts); };
    expect(() => finishPendingSwaps({ root: f.root, env: f.env, run, removeOverlay: remove })).not.toThrow();
    expect(readOverlays(f.root, { env: f.env })).toEqual(expect.arrayContaining([
      expect.objectContaining({ ref, pr: 999 }), expect.objectContaining({ ref: replacement.ref }),
    ]));
    expect(fs.readdirSync(pendingDir(f))).toHaveLength(1);
    expect(needsYouAlert(f)).toMatchObject({ detail: { ref, stage: 'swap', reason: 'registration changed; refusing removal' } });
    // The next tick reads the re-registration fresh; it must still never be taken for the retired original.
    expect(() => swaps(f)).not.toThrow();
    expect(readOverlays(f.root, { env: f.env })).toEqual(expect.arrayContaining([expect.objectContaining({ ref, pr: 999 })]));
    expect(fs.readdirSync(pendingDir(f))).toHaveLength(1);
  });

  it('skips removal when the original is absent at recheck, preserving a subsequent re-registration', async () => {
    const f = fixture(); f.moveMain(); const replacement = await job(f);
    ok(f.root, ['fetch', 'origin']); ok(f.root, ['reset', '--hard', replacement.newSha]);
    removeOverlay(f.root, ref, { env: f.env });
    const readState = overlays.readOverlayState;
    const recheck = vi.spyOn(overlays, 'readOverlayState').mockImplementationOnce((root, opts) => {
      const snapshot = readState(root, opts);
      expect(snapshot.overlays.some(o => o.ref === ref)).toBe(false);
      addOverlay(root, { ref, pr: 999, reason: 'operator re-registration' }, { env: f.env });
      return snapshot;
    });
    const remove = vi.fn(removeOverlay), event = vi.fn(appendOverlayEvent);
    expect(() => finishPendingSwaps({ root: f.root, env: f.env, run, removeOverlay: remove, appendOverlayEvent: event })).not.toThrow();
    expect(recheck).toHaveBeenCalledTimes(1);
    expect(remove).not.toHaveBeenCalled();
    expect(readOverlays(f.root, { env: f.env })).toEqual(expect.arrayContaining([
      expect.objectContaining({ ref, pr: 999 }), expect.objectContaining({ ref: replacement.ref }),
    ]));
    expect(fs.readdirSync(pendingDir(f))).toEqual([]);
    expect(event).toHaveBeenCalledWith(f.root, expect.objectContaining({ kind: 'auto-rebase-swapped', old: ref }), { env: f.env });
    expect(needsYouAlerts(f)).toEqual([]);
    expect(() => swaps(f)).not.toThrow();
    expect(readOverlays(f.root, { env: f.env })).toEqual(expect.arrayContaining([
      expect.objectContaining({ ref, pr: 999 }), expect.objectContaining({ ref: replacement.ref }),
    ]));
    expect(fs.readdirSync(pendingDir(f))).toEqual([]);
  });

  it('never removes an identical-looking original the operator removed and re-added after the swap was recorded', async () => {
    const f = fixture(); f.moveMain(); const replacement = await job(f);
    ok(f.root, ['fetch', 'origin']); ok(f.root, ['reset', '--hard', replacement.newSha]);
    const recorded = readOverlays(f.root, { env: f.env }).find(o => o.ref === ref);
    removeOverlay(f.root, ref, { env: f.env });
    addOverlay(f.root, { ref, pr: recorded.pr, reason: recorded.reason, now: '2099-01-01T00:00:00.000Z' }, { env: f.env });
    expect(() => swaps(f)).not.toThrow();
    expect(readOverlays(f.root, { env: f.env }).map(o => o.ref)).toEqual([replacement.ref, ref]);
    expect(fs.readdirSync(pendingDir(f))).toHaveLength(1);
    expect(needsYouAlert(f)).toMatchObject({ detail: { ref, stage: 'swap', reason: 'registration changed; refusing removal' } });
  });

  it('completes the swap when the original is already gone and stays gone', async () => {
    const f = fixture(); f.moveMain(); const replacement = await job(f);
    ok(f.root, ['fetch', 'origin']); ok(f.root, ['reset', '--hard', replacement.newSha]);
    removeOverlay(f.root, ref, { env: f.env });
    expect(() => swaps(f)).not.toThrow();
    expect(readOverlays(f.root, { env: f.env }).map(o => o.ref)).toEqual([replacement.ref]);
    expect(fs.readdirSync(pendingDir(f))).toEqual([]);
    expect(f.calls).not.toContain('remove');
    expect(f.calls.at(-1)).toBe('auto-rebase-swapped');
    expect(needsYouAlerts(f)).toEqual([]);
  });

  it('still retires the original after the rebuild rewrote its stackBases', async () => {
    const f = fixture(); f.moveMain(); const replacement = await job(f);
    ok(f.root, ['fetch', 'origin']); ok(f.root, ['reset', '--hard', replacement.newSha]);
    const original = readOverlays(f.root, { env: f.env }).find(o => o.ref === ref);
    persistStackBases(f.root, new Map([[original.pr, ['lane/stack-base']]]), { env: f.env });
    expect(readOverlays(f.root, { env: f.env }).find(o => o.ref === ref).stackBases).toEqual(['lane/stack-base']);
    expect(() => swaps(f)).not.toThrow();
    expect(readOverlays(f.root, { env: f.env }).map(o => o.ref)).toEqual([replacement.ref]);
    expect(fs.readdirSync(pendingDir(f))).toEqual([]);
    expect(needsYouAlerts(f)).toEqual([]);
  });

  it('fails closed on a pending swap that never recorded the original registration', async () => {
    const f = fixture(); f.moveMain(); const replacement = await job(f);
    ok(f.root, ['fetch', 'origin']); ok(f.root, ['reset', '--hard', replacement.newSha]);
    const file = join(pendingDir(f), fs.readdirSync(pendingDir(f))[0]);
    const { oldOverlay, ...legacy } = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(oldOverlay).toMatchObject({ ref });
    fs.writeFileSync(file, JSON.stringify(legacy));
    expect(() => swaps(f)).not.toThrow();
    expect(f.calls).not.toContain('remove');
    expect(readOverlays(f.root, { env: f.env }).map(o => o.ref)).toEqual([ref, replacement.ref]);
    expect(fs.readdirSync(pendingDir(f))).toHaveLength(1);
    expect(needsYouAlert(f)).toMatchObject({ detail: { ref, stage: 'swap', reason: expect.stringContaining('lacks the recorded original registration') } });
  });

  describe('mechanism-pinned original', () => {
    const mechanism = 'scripts/lib/daemon-rebuild/prepare.mjs';
    const pinnedFixture = async ({ forcePush = false } = {}) => {
      const f = fixture({
        baseFiles: { 'scripts/lib/daemon-rebuild.mjs': 'core\n', 'scripts/lib/daemon-overlays.mjs': 'core\n', [mechanism]: 'base\n' },
        branchFiles: { [mechanism]: 'overlay\n' }, mainFiles: { [mechanism]: 'main\n' }, resolvedFiles: { [mechanism]: 'overlay + main\n' },
      });
      f.deps.testRunner = vi.fn(async options => reportPassingTests(options));
      const live = await planRebuild({ git: (a, o) => run(a, { cwd: f.root, ...o }), headSha: f.baseSha, mainRef: 'origin/main', overlays: [overlay] });
      f.moveMain(); ok(f.root, ['reset', '--hard', live.finalSha]);
      writeRebuildState(f.root, { adopted: { head: live.finalSha } }, f.env);
      if (forcePush) {
        // The author rewrites the live overlay: the repair then carries the new tip, never the head the build runs.
        ok(f.root, ['checkout', '-qb', 'rewrite', f.baseSha]);
        write(f.root, 'worker.mjs', 'rewritten\n'); write(f.root, mechanism, 'rewritten\n');
        ok(f.root, ['commit', '-qam', 'rewritten hotfix']); ok(f.root, ['push', '-qf', 'origin', `HEAD:${ref}`]);
        ok(f.root, ['checkout', '-q', 'main']);
      }
      return { f, replacement: await job(f) };
    };
    const prepare = (f, runFn = run) => prepareRebuild({ root: f.root, env: f.env, run: runFn, log: {}, now: Date.now, prState: async () => 'OPEN', prBaseChain: async () => null });

    it('builds with its registered repair, then cleanup retires the original', async () => {
      const { f, replacement } = await pinnedFixture();
      const built = await prepare(f);
      expect(built.result?.reason).not.toBe('established-overlay-conflict');
      expect(built.terminal).toBe(false);
      expect(built.plan.decisions).toContainEqual(expect.objectContaining({ ref, reason: 'pinned-overlay-conflict-skipped' }));
      expect(run(['merge-base', '--is-ancestor', replacement.newSha, built.plan.finalSha], { cwd: f.root }).status).toBe(0);
      ok(f.root, ['reset', '--hard', built.plan.finalSha]); swaps(f);
      expect(readOverlays(f.root, { env: f.env }).map(o => o.ref)).toEqual([replacement.ref]);
      expect(fs.readdirSync(pendingDir(f))).toEqual([]);
    });

    it('still holds when the build cannot prove it carries the original tip', async () => {
      const { f } = await pinnedFixture();
      const blind = (args, opts) => (args[0] === 'merge-base' && args[1] === '--is-ancestor' && args[2] === f.oldSha
        ? { status: 128, stdout: '', stderr: 'unreadable' } : run(args, opts));
      const held = await prepare(f, blind);
      expect(held.result.reason).toBe('established-overlay-conflict');
      expect(held.result.detail.refs).toEqual([ref]);
      expect(readOverlays(f.root, { env: f.env }).map(o => o.ref)).toContain(ref);
    });

    it('still holds when the repair carries a force-pushed tip but not the head the running build carries', async () => {
      const { f, replacement } = await pinnedFixture({ forcePush: true });
      ok(f.root, ['fetch', 'origin']);
      expect(run(['merge-base', '--is-ancestor', f.oldSha, replacement.newSha], { cwd: f.root }).status).toBe(1);
      const held = await prepare(f);
      expect(held.result.reason).toBe('established-overlay-conflict');
      expect(held.result.detail.refs).toEqual([ref]);
    });
  });

  describe.each(['codex', 'auditor'])('%s JSON report validation', agent => {
    it.each([
      ['nonzero exit', { exitCode: 1 }], ['timeout', { timedOut: true }],
      ['failed terminal', { events: { terminal: 'turn.failed' } }], ['missing terminal', { events: {} }],
      ['missing exit', { exitCode: undefined }], ['malformed JSON', null],
    ])('rejects %s despite wrapper status zero and a success message', async (_label, report) => {
      const f = fixture(); f.moveMain(); const original = f.deps[agent];
      f.deps[agent] = async options => {
        await original(options); // Even a fixer that staged a resolution must prove successful completion.
        return report === null ? { status: 0, stdout: '{' } : agentResult({ lastMessage: 'NOT WEAKENED', ...report });
      };
      await expect(job(f)).rejects.toThrow();
      expect(f.calls).not.toContain('add'); expect(f.calls).toContain('auto-rebase-needs-you');
      if (agent === 'codex') expect(f.deps.testRunner).not.toHaveBeenCalled();
      expect(readOverlays(f.root, { env: f.env })).toEqual([expect.objectContaining(overlay)]);
      expect(ok(f.root, ['ls-remote', 'origin', `${ref}-auto-*`])).toBe('');
      expect(needsYouAlert(f)).toMatchObject({
        kind: 'auto-rebase-needs-you', detail: { ref, stage: agent === 'codex' ? 'resolve' : 'audit' },
      });
      expect(f.scratched.every(p => !fs.existsSync(p))).toBe(true);
    });
  });

  it('requires the exact auditor message even with a successful report', async () => {
    const f = fixture(); f.moveMain();
    f.deps.auditor = async () => agentResult({ lastMessage: 'NOT WEAKENED\n' });
    await expect(job(f)).rejects.toThrow('audit did not certify NOT WEAKENED');
    expect(f.calls).not.toContain('add'); expect(f.calls).toContain('auto-rebase-needs-you');
  });

  it.each(['disabled', 'missing adoption', 'different adoption', 'interrupted unverified', 'legacy unverified', 'interrupted verified'])(
    'finishes pending swaps only on enabled, recovered, verified HEAD: %s', async scenario => {
      const f = fixture(); f.moveMain(); const replacement = await job(f);
      ok(f.root, ['fetch', 'origin']);
      const prevHead = ok(f.root, ['rev-parse', 'origin/main']);
      ok(f.root, ['reset', '--hard', replacement.newSha]);
      const state = { adopted: { head: replacement.newSha } };
      if (scenario === 'missing adoption') state.adopted = null;
      if (scenario === 'different adoption' || scenario.includes('unverified') || scenario === 'interrupted verified') state.adopted = { head: prevHead };
      if (scenario.startsWith('interrupted')) state.inProgress = {
        target: replacement.newSha, prevHead, startedAt: '1970-01-01T00:00:00.000Z',
        host: 'interrupted-host', verified: scenario === 'interrupted verified',
      };
      if (scenario === 'legacy unverified') state.unverified = { head: replacement.newSha, prevHead };
      writeRebuildState(f.root, state, f.env);
      const observed = [], cleanup = vi.fn(options => {
        const current = readRebuildState(f.root, f.env);
        observed.push({ head: ok(f.root, ['rev-parse', 'HEAD']), adopted: current.adopted?.head, inProgress: current.inProgress, unverified: current.unverified });
        return finishPendingSwaps(options);
      });
      const result = await prepareRebuild({
        root: f.root, env: { ...f.env, WE_DAEMON_AUTO_REBASE: scenario === 'disabled' ? '0' : '1' },
        run, log: {}, now: Date.now, prState: async () => 'OPEN', prBaseChain: async () => null,
        autoRebase: { resolveAutoRebaseSwitch, finishPendingSwaps: cleanup, kickAutoRebase: vi.fn() },
      });
      if (scenario === 'interrupted verified') {
        expect(result.result.reason).toBe('recovered-adopted');
        expect(observed).toEqual([{ head: replacement.newSha, adopted: replacement.newSha, inProgress: null, unverified: null }]);
        expect(readOverlays(f.root, { env: f.env }).map(o => o.ref)).toEqual([replacement.ref]);
        expect(fs.readdirSync(pendingDir(f))).toEqual([]);
      } else {
        if (scenario.includes('unverified')) {
          expect(result.alerts).toContainEqual(expect.objectContaining({ kind: scenario === 'legacy unverified' ? 'unverified-build-rolled-back' : 'rebuild-interrupted-recovered' }));
          expect(observed).toEqual([{ head: prevHead, adopted: prevHead, inProgress: null, unverified: null }]);
        } else expect(cleanup).not.toHaveBeenCalled();
        expect(readOverlays(f.root, { env: f.env }).map(o => o.ref)).toEqual([ref, replacement.ref]);
        expect(fs.readdirSync(pendingDir(f))).toHaveLength(1);
      }
    },
  );

  it.each(['codex', 'testRunner', 'auditor', 'ambiguous-audit', 'missing-audit', 'unreadable-graph', 'oversized-tests'])('fails closed on %s, alerts needs-you, cleans scratch, and leaves old registration', async failure => {
    const f = fixture(); f.moveMain();
    if (failure === 'ambiguous-audit') f.deps.auditor = async () => agentResult({ lastMessage: 'Probably NOT WEAKENED' });
    else if (failure === 'missing-audit') f.deps.auditor = async () => agentResult();
    else if (failure === 'unreadable-graph') f.deps.io.readFileSync = (p, ...args) => { if (p.endsWith('worker.test.mjs')) throw new Error('unreadable test'); return fs.readFileSync(p, ...args); };
    else if (failure === 'oversized-tests') {
      const original = f.deps.codex;
      f.deps.codex = async o => {
        const r = await original(o);
        for (let n = 0; n < 101; n++) write(o.root, `x${n}.test.mjs`, "import './worker.mjs';\n");
        ok(o.root, ['add', '-A']); return r;
      };
    } else f.deps[failure] = async () => ({ status: 1 });
    await expect(job(f)).rejects.toThrow();
    expect(readOverlays(f.root, { env: f.env })).toEqual([expect.objectContaining(overlay)]);
    expect(f.calls).not.toContain('add'); expect(f.calls).toContain('auto-rebase-needs-you');
    const alert = needsYouAlert(f);
    expect(alert).toMatchObject({ kind: 'auto-rebase-needs-you', detail: { ref } });
    expect(alert.detail.stage).toBeTruthy(); expect(alert.detail.reason).toBeTruthy();
    expect(ok(f.root, ['ls-remote', 'origin', `${ref}-auto-*`])).toBe('');
    expect(f.scratched.every(p => !fs.existsSync(p))).toBe(true);
  });

  it('handles a clean merge without invoking the conflict fixer', async () => {
    const f = fixture(); ok(f.root, ['remote', 'set-url', 'origin', '../origin.git']);
    write(f.root, 'worker.test.mjs', "import './worker.mjs';\n// main improvement\n");
    ok(f.root, ['commit', '-qam', 'main test improvement']); ok(f.root, ['push', 'origin', 'main']);
    await job(f);
    expect(f.deps.codex).not.toHaveBeenCalled();
    expect(f.calls).toEqual(['tests', 'audit', 'add', 'auto-rebase-registered']);
  });

  it('preserves pending evidence when cleanup fails and retries removal after adoption', async () => {
    const f = fixture(); f.moveMain(); const replacement = await job(f);
    ok(f.root, ['fetch', 'origin']); ok(f.root, ['reset', '--hard', replacement.newSha]);
    expect(() => finishPendingSwaps({ root: f.root, env: f.env, run,
      removeOverlay: () => { throw new Error('busy list'); } })).not.toThrow();
    expect(needsYouAlert(f)).toMatchObject({
      kind: 'auto-rebase-needs-you', detail: { ref, stage: 'swap', reason: 'busy list' },
    });
    expect(fs.readFileSync(overlayFilePath(f.root, f.env).replace(/\.json$/, '.events.jsonl'), 'utf8')).toContain('auto-rebase-needs-you');
    expect(readOverlays(f.root, { env: f.env }).map(o => o.ref)).toContain(ref);
    expect(fs.readdirSync(pendingDir(f))).toHaveLength(1);
    swaps(f); expect(f.calls.slice(-2)).toEqual(['remove', 'auto-rebase-swapped']);
  });

  it.each(['malformed JSON', 'invalid swap', 'null swap', 'invalid SHA type', 'removeOverlay failure'])(
    'reports %s in both sinks, retains its evidence and registration, and still finishes another pending file', failure => {
      const f = fixture(), healthy = 'lane/healthy', replacement = `${healthy}-auto-1`;
      ok(f.root, ['reset', '--hard', f.oldSha]);
      ok(f.root, ['push', '-q', 'origin', `${f.oldSha}:refs/heads/${healthy}`, `${f.oldSha}:refs/heads/${replacement}`]);
      for (const r of [healthy, replacement]) addOverlay(f.root, { ref: r, pr: 456 }, { env: f.env });
      const registered = r => readOverlays(f.root, { env: f.env }).find(o => o.ref === r);
      fs.mkdirSync(pendingDir(f), { recursive: true });
      const badFile = join(pendingDir(f), '00-bad.json'), goodFile = join(pendingDir(f), '99-good.json');
      const bad = failure === 'malformed JSON' ? '{' : failure === 'invalid swap' ? '{}' : failure === 'null swap' ? 'null'
        : JSON.stringify({ old: ref, oldOverlay: registered(ref), new: replacement, newSha: failure === 'invalid SHA type' ? [f.oldSha] : f.oldSha });
      fs.writeFileSync(badFile, bad);
      fs.writeFileSync(goodFile, JSON.stringify({ old: healthy, oldOverlay: registered(healthy), new: replacement, newSha: f.oldSha }));
      const remove = vi.fn((root, r, opts) => {
        if (r === ref) throw new Error('busy list');
        return removeOverlay(root, r, opts);
      });
      const event = vi.fn((...args) => appendOverlayEvent(...args));
      expect(() => finishPendingSwaps({ root: f.root, env: f.env, run, removeOverlay: remove, appendOverlayEvent: event })).not.toThrow();
      expect(fs.readFileSync(badFile, 'utf8')).toBe(bad);
      expect(fs.existsSync(goodFile)).toBe(false);
      expect(readOverlays(f.root, { env: f.env }).map(o => o.ref)).toEqual([ref, replacement]);
      expect(remove.mock.calls.map(c => c[1])).toEqual(failure === 'removeOverlay failure' ? [ref, healthy] : [healthy]);
      const failures = fs.readFileSync(overlayFilePath(f.root, f.env).replace(/\.json$/, '.events.jsonl'), 'utf8')
        .trim().split('\n').map(JSON.parse).filter(e => e.kind === 'auto-rebase-needs-you');
      expect(failures).toEqual([expect.objectContaining({
        ref: failure === 'removeOverlay failure' ? ref : '00-bad.json', stage: 'swap', reason: expect.any(String),
      })]);
      const alerts = fs.readFileSync(alertsFilePath(f.root, f.env), 'utf8').trim().split('\n').map(JSON.parse);
      expect(alerts).toEqual([expect.objectContaining({ kind: 'auto-rebase-needs-you', detail: {
        ref: failures[0].ref, stage: 'swap', reason: failures[0].reason,
      } })]);
      expect(event).toHaveBeenCalledWith(f.root, expect.objectContaining({ kind: 'auto-rebase-swapped', old: healthy }), { env: f.env });
    },
  );

  it.each(['report', 'scratch', 'both'])('reports %s cleanup failures once while preserving the original registration', async failure => {
    const f = fixture(); f.moveMain();
    const cleaned = [];
    f.deps.io.rmSync = (p, opts) => {
      cleaned.push(p); fs.rmSync(p, opts);
      const kind = p.endsWith('.vitest-report') ? 'report' : 'scratch';
      if (failure === 'both' || failure === kind) throw new Error(`${kind} cleanup failed`);
    };
    await expect(job(f)).rejects.toThrow('cleanup failed');
    expect(readOverlays(f.root, { env: f.env }).map(o => o.ref)).toContain(ref);
    const alert = needsYouAlert(f);
    expect(alert.detail.stage).toBe('cleanup');
    for (const kind of failure === 'both' ? ['report', 'scratch'] : [failure]) {
      expect(alert.detail.reason).toContain(`${kind} cleanup failed`);
    }
    expect(cleaned).toEqual([expect.stringMatching(/\.vitest-report$/), ...f.scratched]);
    expect(cleaned.every(p => !fs.existsSync(p))).toBe(true);
    expect(f.calls.filter(c => c === 'auto-rebase-needs-you')).toHaveLength(1);
    expect(fs.readdirSync(pendingDir(f)).filter(n => n.endsWith('.json'))).toHaveLength(1);
    expect(f.scratched.every(p => !fs.existsSync(p))).toBe(true);
  });

  it('selects the next unused numeric suffix', async () => {
    const f = fixture(); f.moveMain();
    for (const n of [1, 2, 4]) ok(f.root, ['push', 'origin', `${f.oldSha}:refs/heads/${ref}-auto-${n}`]);
    expect((await job(f)).ref).toBe(`${ref}-auto-5`);
  });

  it('pending registrations suppress repeated jobs and unreadable swaps never remove overlays', async () => {
    const f = fixture(); f.moveMain(); await job(f);
    const spawnFn = vi.fn(); expect(kickAutoRebase({ ...f, lost: [overlay], spawnFn }).skipped).toEqual([ref]);
    expect(spawnFn).not.toHaveBeenCalled();
    const file = join(pendingDir(f), fs.readdirSync(pendingDir(f))[0]); fs.writeFileSync(file, '{}');
    expect(() => swaps(f)).not.toThrow(); expect(f.calls).not.toContain('remove');
    expect(f.calls).toContain('auto-rebase-needs-you');
    expect(needsYouAlert(f)).toMatchObject({
      kind: 'auto-rebase-needs-you', detail: { stage: 'swap', reason: 'invalid pending swap' },
    });
    expect(fs.readFileSync(file, 'utf8')).toBe('{}');
  });

  it('keeps the terminal hold byte-identical with switch off, and tolerates worker/cleanup failures when enabled', async () => {
    const f = fixture();
    const live = await planRebuild({ git: (a, o) => run(a, { cwd: f.root, ...o }), headSha: f.baseSha, mainRef: 'origin/main', overlays: [overlay] });
    f.moveMain(); ok(f.root, ['reset', '--hard', live.finalSha]);
    writeRebuildState(f.root, { adopted: { head: live.finalSha } }, f.env);
    const kick = vi.fn(() => { throw new Error('unavailable'); });
    const cleanup = vi.fn(() => { throw new Error('unavailable'); });
    const prepare = enabled => prepareRebuild({ root: f.root, env: { ...f.env, WE_DAEMON_AUTO_REBASE: enabled ? '1' : '0' }, run, log: {}, now: Date.now, prState: async () => 'OPEN', prBaseChain: async () => null, autoRebase: { resolveAutoRebaseSwitch: () => ({ enabled, source: 'env' }), kickAutoRebase: kick, finishPendingSwaps: cleanup } });
    const off = await prepare(false);
    expect(off.terminal).toBe(true); expect(off.result.reason).toBe('established-overlay-conflict');
    expect(off.result.detail).not.toHaveProperty('autoRebase'); expect(kick).not.toHaveBeenCalled();
    expect(cleanup).not.toHaveBeenCalled();
    const on = await prepare(true);
    expect(on.result.detail.autoRebase).toEqual({ started: [], skipped: [ref], source: 'env' });
    const { autoRebase, ...unchanged } = on.result.detail; expect(unchanged).toEqual(off.result.detail);
    expect(cleanup).toHaveBeenCalledOnce();
    expect(on.alerts).toContainEqual(expect.objectContaining({
      kind: 'auto-rebase-needs-you', detail: { ref: 'pending-swaps', stage: 'swap', reason: 'unavailable' },
    }));
    const alerts = fs.readFileSync(alertsFilePath(f.root, f.env), 'utf8').trim().split('\n').map(JSON.parse);
    expect(alerts).toContainEqual(expect.objectContaining({ kind: 'auto-rebase-needs-you', detail: { ref: 'pending-swaps', stage: 'swap', reason: 'unavailable' } }));
    const events = fs.readFileSync(overlayFilePath(f.root, f.env).replace(/\.json$/, '.events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
    expect(events).toContainEqual(expect.objectContaining({ kind: 'auto-rebase-needs-you', ref: 'pending-swaps', stage: 'swap', reason: 'unavailable' }));
  });
});
