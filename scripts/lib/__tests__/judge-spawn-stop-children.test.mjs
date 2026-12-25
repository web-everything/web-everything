import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import * as url from 'node:url';
import { tmpdir } from 'node:os';
import { runInNewContext } from 'node:vm';
import { transformSync } from 'esbuild';
import judgeSource from '../judge-spawn.mjs?raw';
import boundedSource from '../bounded-child.mjs?raw';
import { laneGitHardeningEnv, scrubInheritedGitEnv } from '../lane-git-hardening.mjs';

// Execute the actual modules with a fixture process table. No host process evidence or signals.
const judgeCode = transformSync(judgeSource, { format: 'cjs', platform: 'node' }).code;
const boundedCode = transformSync(boundedSource, { format: 'cjs', platform: 'node' }).code;
const ANSWER = JSON.stringify({ is_error: false, stop_reason: 'tool_use', session_id: 's',
  structured_output: { verdict: 'accept' }, total_cost_usd: 0.02, duration_ms: 1, num_turns: 1, usage: {} });
let root;
beforeEach(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), 'judge-stop-'))); vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-22T12:00:00Z')); });
afterEach(() => { vi.useRealTimers(); fs.rmSync(root, { recursive: true, force: true }); });

function fixture() {
  const table = new Map(); const sent = []; const log = []; const hooks = {}; const events = [];
  const probes = path.join(root, 'probes'); fs.mkdirSync(probes, { recursive: true });
  const cwd = path.join(root, '.lanes', 'fixture', 'lane-7'); fs.mkdirSync(cwd, { recursive: true });
  const processPort = { pid: 900, env: {}, cwd: () => root, execPath: path.join(root, 'node'), platform: 'darwin',
    kill: (pid, signal) => {
      if (!table.has(pid)) throw new Error('gone');
      sent.push([pid, signal]); events.push([pid, signal]); hooks.afterSignal?.(pid, signal);
      if (signal === 'SIGKILL' || !table.get(pid)?.stubborn) table.delete(pid);
    } };
  const starts = () => new Map([...table].map(([pid, row]) => [pid, row.start]));
  const listing = (bin, args) => {
    events.push([bin, ...args]);
    if (bin === 'lsof') return args[args.indexOf('-p') + 1].split(',').filter(pid => table.has(Number(pid)))
      .map(pid => `p${pid}\nn${table.get(Number(pid)).cwd}\n`).join('');
    if (bin !== 'ps') throw new Error('unexpected command');
    if (args.includes('pid=,lstart=')) {
      if (hooks.unreadableStarts) throw new Error('ps failed');
      const text = [...starts()].map(([pid, start]) => `${pid} ${start}`).join('\n'); hooks.afterStarts?.(); return text;
    }
    if (args.includes('pid=,ppid=,pgid=,lstart=')) {
      if (hooks.unreadableStarts) throw new Error('ps failed');
      const text = [...table].map(([pid, row]) => `${pid} ${row.ppid} ${row.pgid} ${row.start}`).join('\n'); hooks.afterStarts?.(); return text;
    }
    if (args.includes('ppid=,pgid=,lstart=')) {
      const row = table.get(Number(args.at(-1))); return row ? `${row.ppid} ${row.pgid} ${row.start}` : '';
    }
    if (args.includes('command=')) {
      const row = table.get(Number(args.at(-1)));
      if (!row || row.unreadableCommand) throw new Error('command unreadable');
      return `${row.args}${args.includes('-E') ? ` ${row.env}` : ''}\n`;
    }
    if (args.includes('lstart=')) return table.get(Number(args.at(-1)))?.start ?? '';
    if (args.includes('pid=,ppid=,pgid=')) return [...table].map(([pid, row]) => `${pid} ${row.ppid} ${pid}`).join('\n');
    if (args.includes('pid=,command=')) { hooks.whileFindingOrphans?.(); return [...table].map(([pid, row]) => `${pid} ${row.args} ${row.env}`).join('\n'); }
    throw new Error('unexpected ps arguments');
  };
  const modules = {
    'node:child_process': { execFileSync: listing, spawn: () => { throw new Error('spawn must be injected'); } },
    'node:fs': { ...fs, existsSync: () => false }, 'node:path': path, 'node:url': url, 'node:crypto': crypto,
    './claude-helper-route.mjs': { CLAUDE_HELPER_MODEL_DEFAULT: 'haiku', resolveClaudeHelperRoute: () => ({ model: 'haiku' }) },
    '../operations/session-role.mjs': { markWorkerEnv: env => env },
    './gh-app-shim.mjs': { sanitizeSpawnEnv: env => env }, './provider-quota-hold.mjs': { quotaHoldRow: () => null },
    './lane-git-hardening.mjs': { laneGitHardeningEnv, scrubInheritedGitEnv },
    './constellation-repos.mjs': {
      CONSTELLATION_REPOS: { we: { slug: 'fixture/we' }, frontierui: { slug: 'fixture/ui' }, 'plateau-app': { slug: 'fixture/app' } },
      PENDING_REPOS: { longshore: { slug: 'fixture/shore' } },
    },
  };
  function load(code) {
    const module = { exports: {} };
    runInNewContext(code, { module, exports: module.exports, require: specifier => {
      if (!Object.hasOwn(modules, specifier)) throw new Error(`unprovided dependency: ${specifier}`);
      return modules[specifier];
    }, process: processPort, Date, Math, setTimeout, clearTimeout, Buffer });
    return module.exports;
  }
  modules['./bounded-child.mjs'] = load(boundedCode);
  const api = load(judgeCode);
  const add = (pid, { ppid = 1, cwd: dir = root, temp = '', stubborn = false, pgid = pid, start = `Mon Dec 22 12:00:${pid} 2026`, args = 'node', env = `TEMP=${temp}`, unreadableCommand = false } = {}) => {
    table.set(pid, { ppid, pgid, cwd: dir, temp, stubborn, start, args, env, unreadableCommand });
  };
  const child = new EventEmitter(); child.pid = 500;
  child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.stdin = { on() {}, end() {} };
  child.kill = signal => {
    if (!table.has(500)) return false;
    sent.push([500, signal]); events.push([500, signal]); table.delete(500); hooks.afterReviewerKill?.(); queueMicrotask(() => child.emit('close', null, signal)); return true;
  };
  function reviewer({ starts: entries = [], answers = false } = {}) {
    return (cli, argv, opts) => {
      add(500); entries.forEach(({ pid, via, ...entry }) => add(pid, {
        ppid: via ? 1 : 500, cwd: opts.env.TEMP, temp: opts.env.TEMP, ...entry,
      }));
      hooks.afterSpawn?.(opts.env.TEMP);
      if (answers) queueMicrotask(() => { child.stdout.emit('data', ANSWER); table.delete(500); child.emit('close', 0); });
      return child;
    };
  }
  const launch = (spawnFn, overrides = {}) => api.judgeSpawn({ mandate: 'm', input: 'i', shape: { type: 'object' }, model: 'haiku', effort: 'low',
      runId: 'r', lens: 'correctness', cli: path.join(root, 'cli'), cwd, env: {}, allowedTools: ['Bash'],
      probeRoot: probes, probePr: 7915, probeRepo: 'fixture/we', retries: 0, timeoutMs: 4000,
      childrenGraceMs: 1500, spawnFn, log: line => log.push(line), ...overrides });
  const judge = async (spawnFn) => {
    const outcome = launch(spawnFn);
    const result = outcome.then(value => ({ value }), error => ({ error }));
    await vi.advanceTimersByTimeAsync(6500);
    return result;
  };
  return { api, table, sent, events, hooks, log, add, child, reviewer, launch, judge, starts };
}

describe('REVIEWER-KILL-ENDS-CHILDREN', () => {
  it('the reviewer is killed after one listing and before any check of a child', async () => {
    for (const count of [1, 20]) {
      const t = fixture(); t.add(500);
      for (let i = 1; i <= count; i++) t.add(500 + i, { ppid: 500 });
      await t.api.stopJurorTree(t.child, { graceMs: 0, log: () => {} });
      const killed = t.events.findIndex(event => event[0] === 500 && event[1] === 'SIGKILL');
      expect(t.events.slice(0, killed)).toEqual([['ps', '-A', '-o', 'pid=,ppid=,pgid=,lstart=']]);
      expect(t.sent.slice(1)).toEqual(Array.from({ length: count }, (_, i) => [501 + i, 'SIGTERM']));
    }
  });
  it('a pid reused within the same second gets no signal', async () => {
    for (const parent of [777, 1]) {
      const t = fixture(); t.add(500); t.add(501, { ppid: 500, start: new Date(Date.now()).toUTCString() });
      t.hooks.afterReviewerKill = () => { t.table.get(501).ppid = parent; };
      await t.api.stopJurorTree(t.child, { graceMs: 0, log: () => {} });
      expect(t.sent.filter(([pid]) => pid === 501)).toEqual(parent === 1 ? [[501, 'SIGTERM']] : []);
    }
  });
  it('a process with the marker only in its arguments survives', async () => {
    const t = fixture(); t.add(500);
    t.add(501, { args: `node TEMP=${root}`, env: 'OTHER=value' });
    t.add(502, { env: `TEMP=${root}` });
    t.add(503, { env: `TEMP=${root}`, unreadableCommand: true });
    await t.api.stopJurorTree(t.child, { probeDir: root, graceMs: 0, log: () => {} });
    expect(t.sent).toEqual([[500, 'SIGKILL'], [502, 'SIGTERM']]);
    expect([501, 503].map(pid => t.table.has(pid))).toEqual([true, true]);
  });
  it('refuses invalid or oversized childrenGraceMs before allocating a probe or spawning; callers must use 0..20000ms', async () => {
    const t = fixture(); const spawn = vi.fn(t.reviewer({ answers: true }));
    for (const childrenGraceMs of [Infinity, NaN, -1, 0.5, 20_001, Number.MAX_SAFE_INTEGER, '20000', null]) {
      await expect(t.launch(spawn, { childrenGraceMs })).rejects.toThrow(/childrenGraceMs.*integer.*0.*20000/);
    }
    expect(spawn).not.toHaveBeenCalled(); expect(t.log).toEqual([]);
    expect(fs.readdirSync(path.join(root, 'probes'))).toEqual([]);
  });
  it('a throwing cleanup logger cannot strand timeout settlement or discard the partial answer', async () => {
    for (const partial of [false, true]) {
      const t = fixture(); let result;
      const promise = t.launch(t.reviewer({ starts: [{ pid: 501, stubborn: true }] }), {
        log: line => { if (line.includes('juror stopped') || line.includes('could not stop')) throw new Error('logger failed'); },
      }).then(value => { result = { value }; }, error => { result = { error }; });
      if (partial) t.child.stdout.emit('data', ANSWER);
      await vi.advanceTimersByTimeAsync(6500);
      expect(t.sent.filter(([pid]) => pid === 501)).toEqual([[501, 'SIGTERM'], [501, 'SIGKILL']]);
      expect(t.table.has(501)).toBe(false);
      expect(result).toBeDefined();
      if (partial) {
        expect(result.value.value).toEqual({ verdict: 'accept' }); expect(result.value.timedOut).toBe(true);
      } else expect(result.error?.message).toMatch(/exceeded 4000ms and was killed/);
      await promise;
    }
  });
  it('a stopped reviewer takes along a detached child and a detached grandchild whose parent has ended', async () => {
    const t = fixture(); const result = await t.judge(t.reviewer({ starts: [{ pid: 501 }, { pid: 502, via: true }] }));
    expect(result.error?.message).toMatch(/exceeded 4000ms and was killed/);
    expect(t.table.has(501)).toBe(false); expect(t.table.has(502)).toBe(false);
    expect(t.log.at(-1)).toMatch(/2 process\(es\).*0 of them with SIGKILL/);
  });
  it('a child that ignores SIGTERM is gone when the reviewer is reported as stopped', async () => {
    const t = fixture(); const result = await t.judge(t.reviewer({ starts: [{ pid: 501, stubborn: true }] }));
    expect(result.error?.message).toMatch(/was killed/); expect(t.table.has(501)).toBe(false);
    expect(t.sent.filter(([pid]) => pid === 501)).toEqual([[501, 'SIGTERM'], [501, 'SIGKILL']]);
  });
  it('a child that still has its parent is stopped even when it works outside the folder', async () => {
    const t = fixture(); const result = await t.judge(t.reviewer({ starts: [{ pid: 501, cwd: root }] }));
    expect(result.error?.message).toMatch(/was killed/); expect(t.table.has(501)).toBe(false);
  });
  it('neighbours survive: another run, a process that only sits in the folder, and a shared helper the reviewer handed work to', async () => {
    const t = fixture(); t.add(510, { temp: 'another-run' });
    t.hooks.afterSpawn = dir => t.add(511, { cwd: dir });
    await t.judge(t.reviewer({ starts: [{ pid: 501 }, { pid: 502, via: true, cwd: root }] }));
    expect(t.table.has(501)).toBe(false);
    expect([510, 511, 502].map(pid => t.table.has(pid))).toEqual([true, true, true]);
  });
  it('a reviewer that ends normally keeps its answer, and nothing is signalled', async () => {
    const t = fixture(); const result = await t.judge(t.reviewer({ starts: [{ pid: 501 }], answers: true }));
    expect(result.value.value).toEqual({ verdict: 'accept' }); expect(t.sent).toEqual([]); expect(t.table.has(501)).toBe(true);
  });
});

describe('REVIEWER-KILL-ENDS-CHILDREN: a reused process number never gets a signal', () => {
  const setup = () => {
    const t = fixture(); t.add(500); t.add(501, { ppid: 500, stubborn: true }); t.add(502, { temp: 'fixture', stubborn: true });
    const io = { startTimes: () => { const value = t.starts(); t.hooks.afterStarts?.(); return value; },
      startOf: pid => t.table.get(pid)?.start ?? '', kill: (pid, signal) => { t.sent.push([pid, signal]); t.hooks.afterSignal?.(pid, signal); },
      listProcesses: () => '500 1 1\n501 500 501\n502 1 502\n', listMarked: () => { t.hooks.whileFindingOrphans?.(); return [502]; } };
    return { ...t, run: () => t.api.stopJurorTree(t.child, { probeDir: root, graceMs: 0, log: line => t.log.push(line), io }) };
  };
  const reuse = (t, pid) => { t.table.get(pid).start = 'new owner'; };
  it('control: nothing reused, so both get SIGTERM and then SIGKILL', async () => {
    const t = setup(); await t.run();
    expect(t.sent).toEqual([[501, 'SIGTERM'], [500, 'SIGKILL'], [502, 'SIGTERM'], [501, 'SIGKILL'], [502, 'SIGKILL']]);
  });
  it('reused before the first signal: no SIGTERM and no SIGKILL, for a child and for an orphan', async () => {
    const a = setup(); let once = false; a.hooks.afterStarts = () => { if (!once) { once = true; reuse(a, 501); } }; await a.run();
    expect(a.sent.filter(([pid]) => pid === 501)).toEqual([]); expect(a.sent).toContainEqual([502, 'SIGKILL']);
    const b = setup(); b.hooks.whileFindingOrphans = () => reuse(b, 502); await b.run();
    expect(b.sent.filter(([pid]) => pid === 502)).toEqual([]); expect(b.sent).toContainEqual([501, 'SIGKILL']);
  });
  it('reused between the two signals: no SIGKILL', async () => {
    const t = setup(); t.hooks.afterSignal = (pid, signal) => { if (pid === 501 && signal === 'SIGTERM') reuse(t, 501); }; await t.run();
    expect(t.sent.filter(([pid]) => pid === 501)).toEqual([[501, 'SIGTERM']]); expect(t.sent).toContainEqual([502, 'SIGKILL']);
  });
  it('reused after the last look and right before SIGKILL: no SIGKILL', async () => {
    const t = setup(); let looks = 0; t.hooks.afterStarts = () => { if (++looks === 2) reuse(t, 501); }; await t.run();
    expect(looks).toBe(2); expect(t.sent.filter(([pid]) => pid === 501)).toEqual([[501, 'SIGTERM']]);
  });
  it('start times that cannot be read: only the juror is stopped', async () => {
    const t = setup(); t.hooks.afterStarts = () => { throw new Error('ps failed'); }; await t.run();
    expect(t.sent).toEqual([[500, 'SIGKILL']]);
  });
});
