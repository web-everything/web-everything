import { describe, it, expect, vi, afterEach } from 'vitest';
import * as fs from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { EventEmitter } from 'node:events';
import { reserve, lockDirFor } from '../file-locks.mjs';
import { codexDirectTask } from '../../codex-direct-task.mjs';
import * as admission from '../heavy-admission.mjs';

vi.mock('node:fs', async importOriginal => {
  const actual = await importOriginal();
  return { ...actual, renameSync: vi.fn(actual.renameSync) };
});
vi.mock('../../lib/codex-task-route.mjs', () => ({ resolveCodexTaskRoute: () => ({ model: 'gpt-6.1-sol', effort: 'medium' }) }));
vi.mock('../../lib/codex-usage-ledger.mjs', () => ({ withCodexUsage: (_meta, execute) => execute() }));
vi.mock('../../lib/build-policy.mjs', async importOriginal => ({
  ...await importOriginal(),
  resolveBuildPolicy: ({ env }) => ({ finalGate: 'standards', sources: {}, selfReview: { enabled: env.REPAIR === '1', maxRounds: 2 }, reviewerExpectations: { enabled: false } }),
}));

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
const success = root => ({ version: 1, root, success: true, operation: 'complete', code: null, cleanupError: null });
const error = code => Object.assign(new Error(code), { code });

describe('sandbox rename authority', () => {
  it('success preserves live slots', () => {
    const { root } = fixture();
    fs.mkdirSync(join(root, 'live-slot'), { recursive: true });
    fs.writeFileSync(join(root, 'live-slot', 'lease'), 'unchanged');
    expect(probe({ root })).toEqual(success(root));
    expect(fs.readdirSync(root)).toEqual(['live-slot']);
    expect(fs.readFileSync(join(root, 'live-slot', 'lease'), 'utf8')).toBe('unchanged');
    expect(fs.readdirSync(dirname(root))).toEqual(['heavy']);
  });
  it('missing-root creation', () => {
    const { root } = fixture();
    expect(probe({ root })).toEqual(success(root));
    expect(fs.readdirSync(root)).toEqual([]);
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
  it('cleanup failure retains primary error', () => {
    const { root } = fixture();
    const result = probe({ root, rename: () => { throw error('EPERM'); }, remove: () => { throw error('EACCES'); } });
    expect(result).toMatchObject({ success: false, operation: 'rename', code: 'EPERM', cleanupError: { operation: 'remove-source', code: 'EACCES' } });
  });
  for (const [name, collision] of [['existing source directory is unchanged', 'source'], ['existing destination directory is unchanged', 'destination'], ['destination symlink is unchanged', 'symlink']]) {
    it(name, () => {
      const { root, dir } = fixture();
      fs.mkdirSync(root, { recursive: true });
      const source = join(root, '.sandbox-preflight-source-collision');
      const dest = join(dirname(root), '.sandbox-preflight-destination-collision');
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
    expect(fs.readdirSync(root)).toEqual([]);
    expect(fs.readdirSync(dirname(root))).toEqual(['heavy']);
  });
});


describe('launcher sandbox boundary', () => {
  function harness({ change, timeoutMs = 0, review = false, repair = false, resumeThreadId } = {}) {
    const { dir, root } = fixture();
    const cwd = join(dir, 'checkout'); fs.mkdirSync(cwd);
    const env = { LANE_POOL_ROOT: join(dir, 'pool'), CODEX_HOME: join(dir, 'codex-home'), HOME: dir, PATH: '', VITEST: 'true', REPAIR: repair ? '1' : '0' };
    const calls = []; let builders = 0; let probes = 0;
    const gateExecFn = vi.fn(async () => 'gate');
    const execFn = vi.fn((_bin, args) => args.includes('--absolute-git-dir') ? join(cwd, '.git') : args.includes('rev-parse') ? 'sha' : args.includes('diff') ? 'change' : '');
    const spawnFn = vi.fn((_bin, argv, options) => {
      const preflight = argv[argv.indexOf('-o') + 1].includes('codex-sandbox-preflight-');
      calls.push({ preflight, argv, options });
      if (preflight) probes++; else builders++;
      const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stderr = new EventEmitter();
      child.stdin = { on() {}, end(prompt) { queueMicrotask(() => {
        if (preflight) {
          expect(prompt).toContain('node scripts/readiness/heavy-admission.mjs sandbox-preflight');
          const item = { type: 'command_execution', command: 'node scripts/readiness/heavy-admission.mjs sandbox-preflight', status: 'completed', exit_code: 0, aggregated_output: JSON.stringify(success(root)) + '\n' };
          const transport = { events: [{ type: 'item.completed', item }], code: 0 };
          change?.(transport, probes);
          child.stdout.emit('data', Buffer.from(transport.raw ?? transport.events.map(e => JSON.stringify(e)).join('\n') + '\n'));
          child.emit('close', transport.code);
        } else {
          fs.writeFileSync(argv[argv.indexOf('-o') + 1], `builder-${builders}`);
          child.stdout.emit('data', Buffer.from(JSON.stringify({ type: 'thread.started', thread_id: 'builder-thread' }) + '\n'));
          child.emit('close', 0);
        }
      }); } };
      child.kill = () => child.emit('close', null);
      return child;
    });
    const selfReviewFn = vi.fn().mockResolvedValueOnce(['defect']).mockResolvedValueOnce([]);
    const run = () => codexDirectTask({ dir: cwd, task: 'fixture', gate: 'standards', env, timeoutMs, review, resumeThreadId,
      selfReview: repair, spawnFn, execFn, gateExecFn, existsFn: () => true, stream: false, log: false,
      selfReviewFn, readQuotaFn: () => ({ quota: null, rolloutFile: null }),
      loadTranscriptCheck: async () => ({ checkRunTranscript: () => ({ pass: true }) }) });
    return { run, calls, root, cwd, env, gateExecFn, execFn, get builders() { return builders; } };
  }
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
  it('root override matches launcher', async () => {
    const h = harness(); await h.run();
    const roots = h.calls.map(c => JSON.parse(c.argv.find(a => a.startsWith('sandbox_workspace_write.writable_roots=')).slice('sandbox_workspace_write.writable_roots='.length)));
    expect(roots[0]).toEqual(roots[1]); expect(roots[0][1]).toBe(h.root);
    expect(h.calls[0].options.env).toEqual(h.calls[1].options.env);
  });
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
  it('preflight timeout zero below and above 30 seconds', async () => {
    for (const [timeoutMs, expected] of [[0, 30000], [100, 100], [60000, 30000]]) {
      const timers = vi.spyOn(globalThis, 'setTimeout');
      try { await harness({ timeoutMs }).run(); expect(timers.mock.calls[0][1]).toBe(expected); }
      finally { timers.mockRestore(); }
    }
  });
  for (const [name, change] of [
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
      const h = harness({ change });
      await expect(h.run()).rejects.toThrow(name === 'failed probe retains operation and OS code' ? /heavy-queue-sandbox-unwritable: operation=reserve-destination code=EPERM/ : /heavy-queue-sandbox-unwritable/);
      expect(h.builders).toBe(0); expect(h.gateExecFn).not.toHaveBeenCalled();
      expect(h.execFn.mock.calls.some(([, args]) => args.includes('scripts/verify-lane.mjs'))).toBe(false);
    });
  }
});

it('stale reclaim EPERM prevents command and green verdict', async () => {
  const { root, dir } = fixture(); fs.mkdirSync(root, { recursive: true });
  const then = Date.parse('2020-01-01T00:00:00Z');
  reserve(root, admission.slotPath(0), 'old', then, new Date(then).toISOString(), null);
  const before = fs.readFileSync(join(lockDirFor(root, admission.slotPath(0)), 'lock.json'), 'utf8');
  const actualFs = await vi.importActual('node:fs');
  fs.renameSync.mockImplementation((source, destination) => {
    if (source === lockDirFor(root, admission.slotPath(0))) throw error('EPERM');
    return actualFs.renameSync(source, destination);
  });
  const exec = vi.fn(); const verdict = vi.fn();
  const policy = { settings: { ...admission.ADMISSION_POLICY_STANDARD, cap: 1, fastSlots: 0, priority: { mode: 'off' } }, sources: {}, ignored: [], invalid: [] };
  await expect(admission.runUnderAdmission({ lockRoot: root, cap: 1, owner: 'new', lane: 'fixture-lane', cwd: dir, repo: dir,
    command: ['node', 'fixture'], exec, log: () => {}, env: { LANE_POOL_ROOT: join(dir, 'pool'), HOME: dir }, policy,
    now: () => then + 120 * 60_000, sleep: vi.fn(), hostAdmission: () => ({ admitted: true }) }).then(value => { if (value.exitCode === 0) verdict('green'); return value; })).rejects.toMatchObject({ code: 'EPERM' });
  fs.renameSync.mockImplementation(actualFs.renameSync);
  expect(exec).not.toHaveBeenCalled(); expect(verdict).not.toHaveBeenCalled();
  expect(fs.readFileSync(join(lockDirFor(root, admission.slotPath(0)), 'lock.json'), 'utf8')).toBe(before);
});
