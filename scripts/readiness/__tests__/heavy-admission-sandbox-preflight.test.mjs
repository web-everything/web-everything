import { describe, it, expect, vi, afterEach } from 'vitest';
import * as fs from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { EventEmitter } from 'node:events';
import { reserve, lockDirFor, readLockEntry } from '../file-locks.mjs';
import { codexDirectTask } from '../../codex-direct-task.mjs';
import * as admission from '../heavy-admission.mjs';

vi.mock('../../lib/codex-task-route.mjs', () => ({ resolveCodexTaskRoute: () => ({ model: 'gpt-6.1-sol', effort: 'medium' }) }));
vi.mock('../../lib/codex-usage-ledger.mjs', () => ({ withCodexUsage: (_meta, execute) => execute() }));
vi.mock('../../lib/build-policy.mjs', async importOriginal => {
  const original = await importOriginal();
  return {
    ...original,
    resolveBuildPolicy: ({ env }) => ({ ...original.resolveBuildPolicy({ env, tool: {}, platform: {} }), finalGate: 'standards', selfReview: { enabled: env.REPAIR === '1', maxRounds: 2 }, reviewerExpectations: { enabled: false } }),
  };
});

const fixtures = [];
afterEach(() => { for (const dir of fixtures.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });
function fixture() {
  const dir = fs.mkdtempSync(join(tmpdir(), 'sandbox-preflight-'));
  fixtures.push(dir);
  const root = join(dir, 'pool', '.admission', 'heavy');
  return { dir, root };
}
function probe(options) {
  expect(admission.sandboxPreflight, 'the disposable sandbox authority probe is exported').toBeTypeOf('function');
  return admission.sandboxPreflight(options);
}
const success = root => ({ version: 1, root, success: true, operation: 'complete', code: null, cleanupErrors: [] });
const error = code => Object.assign(new Error(code), { code });

describe('sandbox rename authority', () => {
  it('success preserves live slots', () => {
    const { root } = fixture();
    fs.mkdirSync(join(root, 'live-slot'), { recursive: true });
    fs.writeFileSync(join(root, 'live-slot', 'lease'), 'unchanged');
    expect(probe({ root })).toEqual(success(root));
    expect(fs.readdirSync(root)).toEqual(['.gone', 'live-slot']);
    expect(fs.readdirSync(join(root, '.gone'))).toEqual([]);
    expect(fs.readFileSync(join(root, 'live-slot', 'lease'), 'utf8')).toBe('unchanged');
    expect(fs.readdirSync(dirname(root))).toEqual(['heavy']);
  });
  it('missing-root creation', () => {
    const { root } = fixture();
    expect(probe({ root })).toEqual(success(root));
    expect(fs.readdirSync(root)).toEqual(['.gone']);
  });
  for (const code of ['EPERM', 'EACCES']) {
    for (const operation of ['create-root', 'create-source', 'reserve-destination', 'rename', 'remove']) {
      it(`${code} on ${operation} fails closed`, () => {
        const { root } = fixture();
        let creates = 0;
        const mkdir = (path, opts) => {
          const op = ++creates === 1 ? 'create-root' : creates === 2 ? 'create-source' : 'reserve-destination';
          if (op === operation) throw error(code);
          return fs.mkdirSync(path, opts);
        };
        const rename = (...args) => { if (operation === 'rename') throw error(code); return fs.renameSync(...args); };
        const remove = (...args) => { if (operation === 'remove') throw error(code); return fs.rmSync(...args); };
        expect(probe({ root, mkdir, rename, remove })).toMatchObject({ version: 1, root, success: false, operation, code });
      });
    }
  }
  it('dual cleanup failure retains both errors', () => {
    const { root } = fixture();
    const remove = vi.fn(path => { throw error(path.includes('/.gone/') ? 'EBUSY' : 'EACCES'); });
    expect(probe({ root, rename: () => { throw error('EPERM'); }, remove })).toEqual({
      version: 1, root, success: false, operation: 'rename', code: 'EPERM',
      cleanupErrors: [{ operation: 'remove-source', code: 'EACCES' }, { operation: 'remove-destination', code: 'EBUSY' }],
    });
    expect(remove).toHaveBeenCalledTimes(2);
  });
  it('cleanup failure alone reports remove and its first code', () => {
    const { root } = fixture();
    expect(probe({ root, remove: () => { throw error('EACCES'); } })).toEqual({
      version: 1, root, success: false, operation: 'remove', code: 'EACCES',
      cleanupErrors: [{ operation: 'remove-destination', code: 'EACCES' }],
    });
  });
  it('uncoded errors use null without extending protocol v1', () => {
    const { root } = fixture();
    expect(probe({ root, rename: () => { throw new Error('uncoded'); } })).toEqual({
      version: 1, root, success: false, operation: 'rename', code: null, cleanupErrors: [],
    });
  });
  for (const [name, collision] of [['existing source directory is unchanged', 'source'], ['existing destination directory is unchanged', 'destination'], ['destination symlink is unchanged', 'symlink']]) {
    it(name, () => {
      const { root, dir } = fixture();
      fs.mkdirSync(root, { recursive: true });
      const source = join(root, '.sandbox-preflight-source-collision');
      fs.mkdirSync(join(root, '.gone'));
      const dest = join(root, '.gone', '.sandbox-preflight-destination-collision');
      const existing = collision === 'source' ? source : dest;
      const target = join(dir, 'target');
      fs.mkdirSync(target); fs.writeFileSync(join(target, 'contents'), 'keep');
      if (collision === 'symlink') fs.symlinkSync(target, existing);
      else { fs.mkdirSync(existing); fs.writeFileSync(join(existing, 'contents'), 'keep'); }
      let count = 0;
      expect(probe({ root, random: () => count++ < (collision === 'source' ? 1 : 2) ? 'collision' : `unique-${count}` })).toEqual(success(root));
      expect(fs.readFileSync(join(existing, 'contents'), 'utf8')).toBe('keep');
      expect(fs.lstatSync(existing).isSymbolicLink()).toBe(collision === 'symlink');
    });
  }
  it('failure to create does not remove pre-existing entry', () => {
    const { root } = fixture(); fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(join(root, 'lease'), 'keep');
    const remove = vi.fn();
    expect(probe({ root, mkdir: () => { throw error('EACCES'); }, remove })).toMatchObject({ operation: 'create-root', code: 'EACCES' });
    expect(remove).not.toHaveBeenCalled();
    expect(fs.readFileSync(join(root, 'lease'), 'utf8')).toBe('keep');
  });
  it('simultaneous probes are independent', () => {
    const { root } = fixture(); let nested = false;
    const rename = (source, destination) => {
      if (!nested) { nested = true; expect(probe({ root })).toEqual(success(root)); }
      fs.renameSync(source, destination);
    };
    expect(probe({ root, rename })).toEqual(success(root));
    expect(fs.readdirSync(root)).toEqual(['.gone']);
    expect(fs.readdirSync(join(root, '.gone'))).toEqual([]);
    expect(fs.readdirSync(dirname(root))).toEqual(['heavy']);
  });

  it('preflight .gone held by a regular file fails reserve-destination', () => {
    const { root } = fixture();
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(join(root, '.gone'), 'keep file');
    const rename = vi.fn();
    expect(probe({ root, rename })).toMatchObject({ success: false, operation: 'reserve-destination', code: expect.stringMatching(/^(EEXIST|ENOTDIR)$/) });
    expect(rename).not.toHaveBeenCalled();
    expect(fs.readFileSync(join(root, '.gone'), 'utf8')).toBe('keep file');
    expect(fs.readdirSync(root)).toEqual(['.gone']);
  });

  it('preflight .gone symlink is refused', () => {
    const { root, dir } = fixture();
    fs.mkdirSync(root, { recursive: true });
    const target = join(dir, 'target');
    fs.mkdirSync(target);
    fs.writeFileSync(join(target, 'marker'), 'keep target');
    fs.symlinkSync(target, join(root, '.gone'));
    const rename = vi.fn();
    expect(probe({ root, rename })).toMatchObject({ success: false, operation: 'reserve-destination', code: 'tomb-dir-escapes-lock-root' });
    expect(rename).not.toHaveBeenCalled();
    expect(fs.lstatSync(join(root, '.gone')).isSymbolicLink()).toBe(true);
    expect(fs.readlinkSync(join(root, '.gone'))).toBe(target);
    expect(fs.readdirSync(target)).toEqual(['marker']);
    expect(fs.readFileSync(join(target, 'marker'), 'utf8')).toBe('keep target');
    expect(fs.readdirSync(root)).toEqual(['.gone']);
  });

  it('container mkdir fails after shared .gone exists', () => {
    const { root } = fixture();
    const tombDir = join(root, '.gone');
    fs.mkdirSync(tombDir, { recursive: true });
    const mkdir = vi.fn((path, options) => {
      if (dirname(path) === tombDir) throw error('EPERM');
      return fs.mkdirSync(path, options);
    });
    const rename = vi.fn();
    expect(probe({ root, mkdir, rename })).toMatchObject({ success: false, operation: 'reserve-destination', code: 'EPERM', cleanupErrors: [] });
    expect(mkdir).toHaveBeenCalledWith(tombDir, { recursive: true });
    expect(rename).not.toHaveBeenCalled();
    expect(fs.readdirSync(root)).toEqual(['.gone']);
    expect(fs.readdirSync(tombDir)).toEqual([]);
  });

  it('preflight preserves another reclaim tombstone', () => {
    const { root } = fixture();
    const tomb = join(root, '.gone', 'aabbcc');
    fs.mkdirSync(tomb, { recursive: true });
    fs.writeFileSync(join(tomb, 'marker'), 'other reclaimer');
    expect(probe({ root })).toEqual(success(root));
    expect(fs.readdirSync(join(root, '.gone'))).toEqual(['aabbcc']);
    expect(fs.readFileSync(join(tomb, 'marker'), 'utf8')).toBe('other reclaimer');
    expect(fs.readdirSync(dirname(root))).toEqual(['heavy']);
  });
});


describe('launcher sandbox boundary', () => {
  function harness({ change, spawnError, errorEvent = false, timeoutMs = 0, review = false, repair = false, resumeThreadId, missingProbe = false, gate = 'standards', closeGraceMs, holdOpen = false, workerProbe = false } = {}) {
    const { dir, root } = fixture();
    const cwd = join(dir, 'checkout'); fs.mkdirSync(cwd);
    fs.mkdirSync(join(cwd, 'scripts', 'readiness'), { recursive: true });
    fs.writeFileSync(join(cwd, 'scripts', 'readiness', 'heavy-admission.mjs'), "flags.local === true; flags['run-ceiling-ms']; flags['wait-ms']; WE_HEAVY_TIMEOUT_CANCEL_WAIT_MS");
    const env = { LANE_POOL_ROOT: join(dir, 'pool'), CODEX_HOME: join(dir, 'codex-home'), HOME: dir, PATH: '', VITEST: 'true', WE_BUILD_SANDBOX_PREFLIGHT: 'enforce', REPAIR: repair ? '1' : '0' };
    const logs = [];
    const calls = []; let builders = 0; let probes = 0;
    const gateExecFn = vi.fn(async () => 'gate');
    const execFn = vi.fn((_bin, args) => args.includes('--absolute-git-dir') ? join(cwd, '.git') : args.includes('rev-parse') ? 'sha' : args.includes('diff') ? 'change' : '');
    const spawnFn = vi.fn((_bin, argv, options) => {
      if (workerProbe && !fixtures.includes(options.env.TMPDIR)) fixtures.push(options.env.TMPDIR);
      const preflight = argv[argv.indexOf('-o') + 1].includes('codex-sandbox-preflight-');
      calls.push({ preflight, argv, options });
      if (preflight && spawnError && !errorEvent) throw spawnError;
      if (preflight) probes++; else builders++;
      const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stderr = new EventEmitter();
      child.stdin = { on() {}, end(prompt) { queueMicrotask(() => {
        if (preflight && spawnError && errorEvent) { child.emit('error', spawnError); return; }
        if (preflight) {
          expect(prompt).toContain('node scripts/readiness/heavy-admission.mjs sandbox-preflight');
          const result = workerProbe
            ? probe({ root: resolve(options.cwd, admission.admissionLockRoot(options.cwd, options.env)) })
            : success(root);
          const item = { id: 'probe-command', type: 'command_execution', command: 'node scripts/readiness/heavy-admission.mjs sandbox-preflight', status: 'completed', exit_code: 0, aggregated_output: JSON.stringify(result) + '\n' };
          const transport = { events: [{ type: 'item.completed', item }, { type: 'turn.completed' }], code: 0 };
          change?.(transport, probes);
          // Keep the mutable command at index zero for fault injection, then wrap it in the worker lifecycle.
          transport.events.unshift({ type: 'thread.started', thread_id: 'probe-thread' }, { type: 'turn.started' });
          // A failed probe command is valid evidence even when the worker completes its turn.
          if (item.exit_code === 1) { item.status = 'failed'; transport.code = 0; }
          child.stdout.emit('data', Buffer.from(transport.raw ?? transport.events.map(e => JSON.stringify(e)).join('\n') + '\n'));
          if (!holdOpen) child.emit('close', transport.code);
        } else {
          fs.writeFileSync(argv[argv.indexOf('-o') + 1], `builder-${builders}`);
          child.stdout.emit('data', Buffer.from(JSON.stringify({ type: 'thread.started', thread_id: 'builder-thread' }) + '\n'));
          child.emit('close', 0);
        }
      }); } };
      child.kill = () => { if (!holdOpen) child.emit('close', null); };
      return child;
    });
    const selfReviewFn = vi.fn().mockResolvedValueOnce(['defect']).mockResolvedValueOnce([]);
    const run = () => codexDirectTask({ dir: cwd, task: 'fixture', gate, env, timeoutMs, closeGraceMs, review, resumeThreadId,
      selfReview: repair, spawnFn, execFn, gateExecFn, existsFn: path => !(missingProbe && path.endsWith('scripts/readiness/heavy-admission.mjs')), stream: false, log: line => logs.push(line),
      selfReviewFn, readQuotaFn: () => ({ quota: null, rolloutFile: null }),
      loadTranscriptCheck: async () => ({ checkRunTranscript: () => ({ pass: true }) }) });
    return { run, calls, root, cwd, env, logs, gateExecFn, execFn, get builders() { return builders; } };
  }
  it('missing probe script respects warn and enforce with gate none', async () => {
    for (const mode of ['warn', 'enforce']) {
      const h = harness({ missingProbe: true, gate: 'none' }); h.env.WE_BUILD_SANDBOX_PREFLIGHT = mode;
      if (mode === 'enforce') await expect(h.run()).rejects.toMatchObject({ operation: 'availability', code: 'ENOENT' });
      else expect((await h.run()).sandboxPreflights).toEqual([expect.objectContaining({ success: false, operation: 'availability', code: 'ENOENT' })]);
      expect(h.calls.map(c => c.preflight)).toEqual(mode === 'warn' ? [false] : []);
      expect(h.gateExecFn).not.toHaveBeenCalled();
    }
  });
  it('default warn records a failed preflight and continues to the builder and gate', async () => {
    const h = harness({ spawnError: Object.assign(new Error('probe denied'), { code: 'EPERM' }) });
    delete h.env.WE_BUILD_SANDBOX_PREFLIGHT;
    const report = await h.run();
    expect(report.buildPolicy).toMatchObject({ sandboxPreflight: 'warn', sources: { sandboxPreflight: 'standard' } });
    expect(report.sandboxPreflights).toEqual([expect.objectContaining({ success: false, operation: 'worker', code: 'EPERM' })]);
    expect(h.logs.join('\n')).toContain('sandbox preflight (warn):');
    expect(h.builders).toBe(1); expect(h.gateExecFn).toHaveBeenCalled();
    expect(fs.readFileSync(join(h.cwd, '.git', 'codex-direct-task-gate.log'), 'utf8')).toContain('# gate round 1 ');
  });
  for (const mode of ['warn', 'enforce']) {
    it(mode === 'warn' ? 'warn failure continues with recorded evidence' : 'enforce failure stops before worker and gate', async () => {
      const h = harness({ change: t => {
        t.events[0].item.aggregated_output = JSON.stringify({ ...success(h.root), success: false, operation: 'rename', code: 'EPERM' });
        t.events[0].item.exit_code = 1; t.code = 1;
      } });
      h.env.WE_BUILD_SANDBOX_PREFLIGHT = mode;
      if (mode === 'enforce') {
        await expect(h.run()).rejects.toMatchObject({ code: 'EPERM', operation: 'rename' });
        expect(h.builders).toBe(0); expect(h.gateExecFn).not.toHaveBeenCalled();
      } else {
        const report = await h.run();
        expect(report.sandboxPreflights).toEqual([expect.objectContaining({ success: false, code: 'EPERM', operation: 'rename' })]);
        expect(h.builders).toBe(1); expect(h.gateExecFn).toHaveBeenCalled();
      }
      expect(h.logs.join('\n')).toContain('operation=rename code=EPERM');
    });
  }
  it.each([
    [Object.assign(new Error('cannot spawn probe'), { code: 'EACCES' }), 'EACCES'],
    [new Error('probe transport failed'), 'unclassified'],
    [Object.assign(new Error('async spawn denied'), { code: 'EPERM' }), 'EPERM', true],
  ])('worker failure preserves code %s and the message', async (spawnError, code, errorEvent) => {
    const h = harness({ spawnError, errorEvent });
    await expect(h.run()).rejects.toMatchObject({ operation: 'worker', code, message: expect.stringContaining(spawnError.message) });
    expect(h.builders).toBe(0); expect(h.gateExecFn).not.toHaveBeenCalled();
  });
  it('unclassified worker evidence retains the diagnostic message', async () => {
    const h = harness({ change: t => { t.raw = 'bad evidence'; } });
    await expect(h.run()).rejects.toThrow(/code=unclassified;.*bad evidence/);
    expect(h.builders).toBe(0);
  });
  it.each([['EPERM', 'EPERM'], [undefined, 'unclassified']])('worker placeholder preserves errno %s without reporting unknown', async (errno, code) => {
    const h = harness({ spawnError: Object.assign(new Error('worker diagnostic'), { code: 'unknown', errno }) });
    await expect(h.run()).rejects.toMatchObject({ operation: 'worker', code, message: expect.stringContaining('worker diagnostic') });
    expect(h.builders).toBe(0); expect(h.gateExecFn).not.toHaveBeenCalled();
    expect(h.logs.join('\n')).not.toContain('code=unknown');
  });
  it('initial and resumed preflight ordering', async () => {
    for (const resumeThreadId of [undefined, 'resumed-thread']) {
      const h = harness({ repair: true, resumeThreadId }); await h.run();
      expect(h.calls.map(c => c.preflight)).toEqual([true, false, true, false]);
      if (resumeThreadId) expect(h.calls[1].argv.slice(-3)).toEqual(['resume', resumeThreadId, '-']);
      expect(h.calls[3].argv.slice(-3)).toEqual(['resume', 'builder-thread', '-']);
      for (const c of h.calls) {
        expect(c.options.cwd).toBe(h.cwd);
        expect(c.argv[c.argv.indexOf('-s') + 1]).toBe('workspace-write');
      }
    }
  });
  it.each(['/bin/zsh', '/bin/bash'])('shell wrapping accepts exact invocation through %s', async shell => {
    const h = harness({ change: t => { t.events[0].item.command = `${shell} -lc 'node scripts/readiness/heavy-admission.mjs sandbox-preflight'`; } });
    expect((await h.run()).sandboxPreflights[0].success).toBe(true);
    expect(h.builders).toBe(1); expect(h.gateExecFn).toHaveBeenCalled();
  });
  it('root override matches launcher', async () => {
    const h = harness(); await h.run();
    const roots = h.calls.map(c => JSON.parse(c.argv.find(a => a.startsWith('sandbox_workspace_write.writable_roots=')).slice('sandbox_workspace_write.writable_roots='.length)));
    expect(roots[0]).toEqual(roots[1]); expect(roots[0][1]).toBe(h.root);
    expect(h.calls[0].options.env).toEqual(h.calls[1].options.env);
  });
  it.each(['.pool', '../pool override', './nested/../.pool', '.', '~/.pool', '<absolute>'])(
    'resolves pool override %s from the worker checkout for initial, resumed and repair runs', async override => {
      for (const resumeThreadId of [undefined, 'resumed-thread']) {
        const h = harness({ workerProbe: true, repair: true, resumeThreadId });
        const pool = override === '<absolute>' ? h.env.LANE_POOL_ROOT : override;
        h.env.LANE_POOL_ROOT = pool;
        const expectedPool = pool === '~/.pool' ? join(h.env.HOME, '.pool') : resolve(h.cwd, pool);
        const expectedRoot = join(expectedPool, '.admission', 'heavy');
        const report = await h.run();
        expect(report.sandboxPreflights).toEqual([
          expect.objectContaining({ success: true }), expect.objectContaining({ success: true }),
        ]);
        expect(h.calls.map(c => c.preflight)).toEqual([true, false, true, false]);
        for (const c of h.calls) {
          const roots = JSON.parse(c.argv.find(a => a.startsWith('sandbox_workspace_write.writable_roots=')).slice('sandbox_workspace_write.writable_roots='.length));
          expect(roots.slice(1, 3)).toEqual([expectedRoot, join(expectedPool, '.admission', 'remote')]);
          expect(c.options.env.LANE_POOL_ROOT).toBe(expectedPool);
        }
        expect(h.gateExecFn).toHaveBeenCalledTimes(2);
        for (const [, , options] of h.gateExecFn.mock.calls) expect(options.env.LANE_POOL_ROOT).toBe(expectedPool);
        expect(h.env.LANE_POOL_ROOT).toBe(pool); // Do not mutate the caller's environment.
        expect(fs.readdirSync(expectedRoot)).toEqual(['.gone']);
        expect(fs.readdirSync(join(expectedRoot, '.gone'))).toEqual([]);
      }
    },
  );
  it('repair preflight preserves builder transcript and thread', async () => {
    const h = harness({ repair: true }); const report = await h.run();
    expect(report.lastMessage).toBe('builder-2');
    expect(fs.readFileSync(report.logFile, 'utf8').match(/builder-thread/g)).toHaveLength(2);
    const outputs = h.calls.map(c => c.argv[c.argv.indexOf('-o') + 1]);
    expect(outputs[0]).not.toBe(outputs[1]); expect(outputs[2]).not.toBe(outputs[1]); expect(outputs[0]).not.toBe(outputs[2]);
    expect(outputs[1]).toBe(outputs[3]);
  });
  it('review skips preflight', async () => {
    const h = harness({ review: true }); await h.run();
    expect(h.calls.map(c => c.preflight)).toEqual([false]);
    expect(h.calls[0].argv[h.calls[0].argv.indexOf('-s') + 1]).toBe('read-only');
  });
  it('descendant holds stdout open within total preflight deadline', async () => {
    vi.useFakeTimers();
    try {
      const h = harness({ holdOpen: true, timeoutMs: 20, closeGraceMs: 30 });
      let settled = false;
      const pending = h.run().then(() => { settled = true; return null; }, e => { settled = true; return e; });
      await vi.advanceTimersByTimeAsync(21);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(29);
      expect(await pending).toMatchObject({ operation: 'worker', code: 'ETIMEDOUT' });
      expect(settled).toBe(true); expect(h.builders).toBe(0); expect(h.gateExecFn).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });
  it('preflight timeout zero below and above 30 seconds', async () => {
    for (const [timeoutMs, expected] of [[0, 30000], [100, 100], [60000, 30000]]) {
      const timers = vi.spyOn(globalThis, 'setTimeout');
      try { await harness({ timeoutMs }).run(); expect(timers.mock.calls[0][1]).toBe(expected); }
      finally { timers.mockRestore(); }
    }
  });
  for (const [name, change] of [
    ['reject malformed missing and interrupted results: missing', t => { t.events = []; }],
    ['reject malformed missing and interrupted results: malformed', t => { t.raw = '{'; }],
    ['reject malformed missing and interrupted results: agent message', t => { t.events[0].item.type = 'agent_message'; }],
    ['reject malformed missing and interrupted results: worker interrupted', t => { t.events.push({ type: 'turn.interrupted' }); }],
    ...['X=1 node scripts/readiness/heavy-admission.mjs sandbox-preflight',
      '/bin/zsh -lc \'node scripts/readiness/heavy-admission.mjs sandbox-preflight; true\'',
      '/bin/zsh -lc \'node scripts/readiness/heavy-admission.mjs sandbox-preflight $(id)\'',
      'node scripts/readiness/heavy-admission.mjs sandbox-preflight extra',
      '/bin/bash -lc \'node scripts/readiness/heavy-admission.mjs sandbox-preflight; true\'',
      '/bin/bash -lc \'node scripts/readiness/heavy-admission.mjs sandbox-preflight $(id)\''].map(command =>
      ['shell wrapping rejects appended commands and environment overrides: ' + command, t => { t.events[0].item.command = command; }]),
    ['reject wrong root', t => { t.events[0].item.aggregated_output = JSON.stringify({ ...success('/wrong') }); }],
    ['reject unsupported version', t => { const v = JSON.parse(t.events[0].item.aggregated_output); v.version = 2; t.events[0].item.aggregated_output = JSON.stringify(v); }],
    ['reject duplicate results', t => t.events.push(t.events[0])],
    ['reject successful command followed by worker failure', t => { t.code = 1; }],
    ['reject malformed missing and interrupted results', t => { t.events[0].item.status = 'interrupted'; }],
    ['reject unknown protocol fields', t => { const v = JSON.parse(t.events[0].item.aggregated_output); v.extra = true; t.events[0].item.aggregated_output = JSON.stringify(v); }],
    ['reject wrong field types', t => { const v = JSON.parse(t.events[0].item.aggregated_output); v.success = 'true'; t.events[0].item.aggregated_output = JSON.stringify(v); }],
    ['reject inconsistent success and error combinations', t => { const v = JSON.parse(t.events[0].item.aggregated_output); v.code = 'EPERM'; t.events[0].item.aggregated_output = JSON.stringify(v); }],
    ['reject extra captured output', t => { t.events[0].item.aggregated_output += 'extra'; }],
    ['shell wrapping rejects appended commands and environment overrides', t => { t.events[0].item.command += '; true'; }],
    ['failed probe retains operation and OS code', t => { const v = JSON.parse(t.events[0].item.aggregated_output); Object.assign(v, { success: false, operation: 'reserve-destination', code: 'EPERM' }); t.events[0].item.aggregated_output = JSON.stringify(v); t.events[0].item.exit_code = 1; t.code = 1; }],
  ]) {
    it(name, async () => {
      for (const mode of ['enforce', 'warn']) {
        const h = harness({ change }); h.env.WE_BUILD_SANDBOX_PREFLIGHT = mode;
        if (mode === 'enforce') {
          await expect(h.run()).rejects.toThrow(name === 'failed probe retains operation and OS code' ? /heavy-queue-sandbox-unwritable: operation=reserve-destination code=EPERM/ : /heavy-queue-sandbox-unwritable/);
          expect(h.execFn.mock.calls.some(([, args]) => args.includes('scripts/verify-lane.mjs'))).toBe(false);
          expect(h.builders).toBe(0); expect(h.gateExecFn).not.toHaveBeenCalled();
        } else {
          expect((await h.run()).sandboxPreflights[0].success).toBe(false);
          expect(h.builders).toBe(1); expect(h.gateExecFn).toHaveBeenCalled();
        }
      }
    });
  }
});

it('stale reclaim EPERM prevents command and green verdict', async () => {
  const { root, dir } = fixture(); fs.mkdirSync(root, { recursive: true });
  // Defaults reached by admission must resolve against the fixture, even when the
  // runner was launched inside a live checkout.
  const cwd = vi.spyOn(process, 'cwd').mockReturnValue(dir);
  try {
    const then = Date.parse('2020-01-01T00:00:00Z');
    reserve(root, admission.slotPath(0), 'old', then, new Date(then).toISOString(), null);
    expect(readLockEntry(root, admission.slotPath(0))).toMatchObject({ owner: 'old' });
    const before = fs.readFileSync(join(lockDirFor(root, admission.slotPath(0)), 'lock.json'), 'utf8');
    const reclaim = vi.fn((source, destination) => {
      if (source === lockDirFor(root, admission.slotPath(0))) throw error('EPERM');
      return fs.renameSync(source, destination);
    });
    const exec = vi.fn(); const verdict = vi.fn();
    const policy = { settings: { ...admission.ADMISSION_POLICY_STANDARD, cap: 1, fastSlots: 0, priority: { mode: 'off' } }, sources: {}, ignored: [], invalid: [] };
    await expect(admission.runUnderAdmission({ lockRoot: root, cap: 1, owner: 'new', lane: 'fixture-lane', cwd: dir, repo: dir,
      fsDeps: { rename: reclaim }, kind: 'FULL', command: ['node', 'fixture'], exec, log: () => {}, env: { LANE_POOL_ROOT: join(dir, 'pool'), HOME: dir }, policy,
      now: () => then + 120 * 60_000, sleep: vi.fn(), hostAdmission: () => ({ admitted: true }) }).then(value => { if (value.exitCode === 0) verdict('green'); return value; })).rejects.toMatchObject({ code: 'EPERM' });
    expect(reclaim).toHaveBeenCalledWith(lockDirFor(root, admission.slotPath(0)), expect.any(String));
    expect(exec).not.toHaveBeenCalled(); expect(verdict).not.toHaveBeenCalled();
    expect(fs.readFileSync(join(lockDirFor(root, admission.slotPath(0)), 'lock.json'), 'utf8')).toBe(before);
  } finally { cwd.mockRestore(); }
});
