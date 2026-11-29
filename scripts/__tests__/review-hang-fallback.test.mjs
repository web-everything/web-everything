// Hermetic fixtures only: no agent, GitHub, git, host process listing, or checkout reads.
// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { spawn, execFile } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { keepAliveScript } from '../lib/test-keepalive.mjs';
import { main, parseOptions, runReview, watchSeat, formatET } from '../review-hang-fallback.mjs';

const roots = [];
const START = Date.parse('2026-11-29T15:00:00Z');
const agy = (extra = {}) => ({ exitCode: 0, timedOut: false, gate: { pass: true },
  events: { terminal: 'SUCCESS', finalResponse: 'PASS agy', toolErrors: [] },
  fallbackDecision: 'none', quotaState: 'available', servedModel: 'gemini-observed', ...extra });
const codex = (extra = {}) => ({ exitCode: 0, timedOut: false, lastMessage: 'PASS codex', model: 'route',
  transcriptCheck: { verdict: 'clean' }, ...extra });
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'review-hang-test-'));
  roots.push(root);
  mkdirSync(join(root, 'scripts'));
  writeFileSync(join(root, 'task.txt'), 'Review a fixture');
  writeFileSync(join(root, 'agy.jsonl'), '');
  return root;
}
function fakeChild() {
  const child = new EventEmitter();
  child.pid = 12345;
  child.once('close', () => { child.closed = true; });
  for (const key of ['stdout', 'stderr', 'stdin']) child[key] = Object.assign(new EventEmitter(), { destroy: vi.fn() });
  return child;
}
function harness() {
  const root = fixture(), children = [], calls = [], records = [], signals = [];
  let size = 0, model = null;
  const io = { repoRoot: root, cwd: root, env: {}, node: process.execPath,
    now: () => Date.now(), setTimer: setTimeout, clearTimer: clearTimeout,
    spawn: (bin, args, opts) => { const child = fakeChild(); child.pid += children.length; children.push(child); calls.push({ bin, args, opts }); return child; },
    killGroup: (pid, signal) => {
      signals.push([pid, signal]);
      if (signal === 'SIGKILL') for (const child of children) if (child.pid === pid) child.groupKilled = true;
      return true;
    },
    groupExists: pid => children.some(child => child.pid === pid && !child.closed && !child.groupKilled), processEvents: new EventEmitter(),
    fileSize: () => size, readModel: () => model, log: line => records.push(line),
  };
  const options = parseOptions([`--dir=${root}`, `--task-file=${join(root, 'task.txt')}`, '--total-ms=570000'], {}, root);
  const done = (n, report, code = 0) => { children[n].stdout.emit('data', typeof report === 'string' ? report : JSON.stringify(report)); children[n].emit('close', code); };
  return { root, children, calls, records, signals, io, options, done,
    grow: () => { size += 10; }, model: value => { model = value; },
    run: (overrides = {}) => runReview({ ...options, ...overrides }, { ...io, logFile: join(root, 'agy.jsonl') }),
  };
}
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(START); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
async function flush() { await Promise.resolve(); await Promise.resolve(); }
async function finishFallback(h, pending, report = codex(), code = 0) { await flush(); h.done(1, report, code); return pending; }

describe('input contract', () => {
  it('resolves only explicit fixture paths, defaults, environment and flag precedence', () => {
    const root = fixture(), args = ['--dir=.', '--task-file=task.txt'];
    expect(parseOptions(args, {}, root)).toMatchObject({ dir: root, taskFile: join(root, 'task.txt'), totalMs: 1500000, idleMs: 900000 });
    expect(parseOptions(args, { WE_REVIEW_HANG_TOTAL_MS: '570000', WE_REVIEW_HANG_IDLE_MS: '0' }, root)).toMatchObject({ totalMs: 570000, idleMs: 0 });
    expect(parseOptions([...args, '--total-ms=360000', '--idle-ms=1000'], { WE_REVIEW_HANG_TOTAL_MS: 'bad' }, root)).toMatchObject({ totalMs: 360000, idleMs: 1000 });
    expect(parseOptions([...args, '--total-ms=2147483647', '--idle-ms=2147483647'], {}, root).totalMs).toBe(2147483647);
  });
  it.each(['--total-ms=359999', '--total-ms=4294967296', '--total-ms=NaN', '--total-ms=360000.5', '--total-ms=Infinity',
    '--idle-ms=999', '--idle-ms=-1', '--idle-ms=4294967296', '--idle-ms=1.1', '--idle-ms=', '--repo-root=x', '--gate=none', '--unknown=x', '--dir', '--dir=x --dir=y'])('refuses %s before spawning and emits one refusal JSON', async flag => {
    const h = harness(), stdout = [], stderr = [];
    const exit = await main([`--dir=${h.root}`, '--task-file=task.txt', ...flag.split(' ')], {
      ...h.io, tmpRoot: h.root, stdout: text => stdout.push(text), stderr: text => stderr.push(text),
    });
    expect(exit).toBe(1); expect(h.calls).toHaveLength(0);
    expect(stdout).toHaveLength(1); expect(JSON.parse(stdout[0]).answer).toBeNull();
    expect(stderr.at(-1)).toContain('review-seat '); expect(stderr.at(-1)).toContain('ran=none');
  });
  it.each([[], ['--dir=.'], ['--task-file=task.txt']])('requires both paths: %j', args => {
    expect(() => parseOptions(args, {}, fixture())).toThrow();
  });
  it('refuses invalid environment values', () => {
    expect(() => parseOptions(['--dir=.', '--task-file=t'], { WE_REVIEW_HANG_IDLE_MS: 'NaN' }, fixture())).toThrow();
  });
});

describe('idle, wall, and settlement', () => {
  it.each(['unreadable', 'missing', 'malformed', 'shrinking', 'oversized'])('validates final %s log evidence before accepting close', async kind => {
    const h = harness(); let final = false;
    h.io.fileSize = () => {
      if (!final) return 10;
      if (kind === 'unreadable' || kind === 'missing') throw Error(kind);
      return kind === 'shrinking' ? 0 : kind === 'oversized' ? 8 * 1024 * 1024 + 1 : 20;
    };
    h.io.readModel = () => { if (final && kind === 'malformed') throw Error('malformed init log'); return null; };
    const pending = h.run(); final = true; h.done(0, agy());
    await flush();
    // Finish the fallback only if it ran, so the old permissive path fails an assertion rather than hanging.
    if (h.children[1]) h.done(1, codex());
    expect(await pending).toMatchObject({ exitCode: 3, result: { why: 'agy-fail', answer: 'PASS codex' } });
    expect(h.records.join('\n')).toContain('log-evidence');
  });
  it('rechecks idle at close with an injected clock twice the idle interval ahead of timers', async () => {
    const h = harness(); let clock = START;
    h.io.now = () => clock;
    const pending = h.run({ idleMs: 1000 }); clock += 2000;
    h.done(0, agy()); await flush();
    if (h.children[1]) h.done(1, codex());
    expect(await pending).toMatchObject({ exitCode: 3, result: { why: 'agy-idle', stalled: 'idle', answer: 'PASS codex' } });
    expect(vi.getTimerCount()).toBe(0);
  });
  it('keeps the group kill grace after direct close and refuses unknown group evidence', async () => {
    const h = harness(); let group = true;
    h.io.groupExists = () => group;
    const pending = h.run({ idleMs: 1000 });
    await vi.advanceTimersByTimeAsync(1000); h.children[0].emit('close', 0); await flush();
    expect(h.calls).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(h.signals.map(s => s[1])).toEqual(['SIGTERM', 'SIGKILL']);
    group = false; h.done(1, codex());
    expect((await pending).result.killConfirmed).toBe(false);
  });
  it('a failed group probe cannot confirm a closed child and retains the kill grace', async () => {
    const h = harness(); h.io.groupExists = () => { throw Error('EPERM'); };
    const pending = h.run({ idleMs: 1000 });
    await vi.advanceTimersByTimeAsync(1000); h.children[0].emit('close', 0);
    await vi.advanceTimersByTimeAsync(5000); h.done(1, codex());
    await vi.advanceTimersByTimeAsync(5000);
    expect(await pending).toMatchObject({ exitCode: 1, result: { answer: null, killConfirmed: false } });
    expect(h.records.join('\n')).toContain('group-probe-failed');
  });
  it.each(['SIGINT', 'SIGTERM'])('forwards wrapper %s to all retained groups and never falls through to an answer', async sig => {
    const h = harness(); let nextPid = 42000;
    h.io.spawn = () => { const child = fakeChild(); child.pid = ++nextPid; h.children.push(child); return child; };
    h.io.groupExists = () => true;
    const pending = h.run({ idleMs: 1000 });
    await vi.advanceTimersByTimeAsync(6000);
    expect(h.children).toHaveLength(2);
    h.io.processEvents.emit(sig);
    expect(h.signals).toContainEqual([42001, sig]); expect(h.signals).toContainEqual([42002, sig]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await pending).toMatchObject({ exitCode: 1, result: { seat: 'none', answer: null } });
    expect(h.io.processEvents.listenerCount('exit')).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('kills an init followed by silence, drops late output, and switches once', async () => {
    const h = harness(); h.model('gemini-observed'); h.grow();
    const pending = h.run({ idleMs: 30000 });
    await vi.advanceTimersByTimeAsync(30000);
    expect(h.signals).toEqual([[12345, 'SIGTERM']]);
    h.done(0, agy({ quotaState: 'exhausted' }));
    const result = await finishFallback(h, pending);
    expect(result).toMatchObject({ exitCode: 3, result: { why: 'agy-idle', stalled: 'idle', fallback: 'ok', answer: 'PASS codex', killConfirmed: true } });
    expect(h.calls).toHaveLength(2); expect(vi.getTimerCount()).toBe(0);
    expect(result.result.lastOutputAt).toBe(new Date(START).toISOString());
  });
  it('stderr and log growth reset idle, but a fixed wall still kills steady output', async () => {
    const h = harness(), pending = h.run({ idleMs: 30000 });
    for (let i = 0; i < 10; i++) { await vi.advanceTimersByTimeAsync(25000); h.grow(); h.children[0].stderr.emit('data', 'progress'); }
    await vi.advanceTimersByTimeAsync(10000);
    expect(h.signals).toHaveLength(1); h.children[0].emit('close', null);
    expect((await finishFallback(h, pending)).result).toMatchObject({ why: 'agy-wall', stalled: 'wall' });
  });
  it('log growth alone resets the idle timer after a poll', async () => {
    const h = harness(), pending = h.run({ idleMs: 30000 });
    await vi.advanceTimersByTimeAsync(20000); h.grow();
    await vi.advanceTimersByTimeAsync(29000); expect(h.signals).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(2000); h.children[0].emit('close', null);
    expect((await finishFallback(h, pending)).result.lastOutputAt).toBe(new Date(START + 21000).toISOString());
  });
  it('silence without any output still fires idle', async () => {
    const h = harness(), pending = h.run({ idleMs: 1000 });
    await vi.advanceTimersByTimeAsync(6000);
    const r = await finishFallback(h, pending);
    expect(r.result).toMatchObject({ why: 'agy-idle', killConfirmed: false });
    expect(h.signals.map(s => s[1])).toEqual(['SIGTERM', 'SIGKILL']);
    expect(h.children[0].stdout.destroy).toHaveBeenCalledOnce(); expect(vi.getTimerCount()).toBe(0);
  });
  it.each([0, 260000, 900000])('idle %i arms no idle timer', async idleMs => {
    const h = harness(), pending = h.run({ idleMs });
    await vi.advanceTimersByTimeAsync(259999); expect(h.signals).toHaveLength(0);
    h.done(0, agy()); expect((await pending).exitCode).toBe(0); expect(vi.getTimerCount()).toBe(0);
  });
  it('close before the idle deadline keeps the answer and never switches', async () => {
    const h = harness(), pending = h.run({ idleMs: 1000 });
    await vi.advanceTimersByTimeAsync(999); h.done(0, agy());
    const r = await pending; expect(r.result.answer).toBe('PASS agy'); expect(h.calls).toHaveLength(1); expect(h.signals).toHaveLength(0);
  });
  it('stall before close cannot accept a completed JSON or stderr during grace', async () => {
    const h = harness(), pending = h.run({ idleMs: 1000 });
    await vi.advanceTimersByTimeAsync(1000); h.children[0].stderr.emit('data', 'late');
    await vi.advanceTimersByTimeAsync(4999); h.done(0, agy());
    const r = await finishFallback(h, pending); expect(r.result.why).toBe('agy-idle');
    expect(r.result.lastOutputAt).toBe(new Date(START).toISOString()); expect(vi.getTimerCount()).toBe(0);
  });
  it.each(['unreadable', 'missing', 'malformed', 'shrank'])('refuses %s log evidence and names the failure', async kind => {
    const h = harness(); let n = 0;
    h.io.fileSize = () => { n++; if (kind === 'malformed') return NaN; if (kind === 'shrank') return n === 1 ? 10 : 0; throw Error(kind); };
    const pending = h.run(); await vi.advanceTimersByTimeAsync(1000); h.children[0].emit('close', null);
    expect((await finishFallback(h, pending)).result.why).toBe('agy-fail');
    expect(h.records.join('\n')).toContain('log-evidence');
  });
  it('bounds output and refuses oversized reports with an operator-visible reason', async () => {
    const h = harness(), pending = h.run();
    h.children[0].stdout.emit('data', 'x'.repeat(8 * 1024 * 1024 + 1)); h.children[0].emit('close', 0);
    expect((await finishFallback(h, pending)).result.why).toBe('agy-fail');
    expect(h.records.join('\n')).toContain('output-limit');
  });
  it('checks failed signals and still settles without claiming confirmation', async () => {
    const h = harness(); h.io.killGroup = () => { throw Error('EPERM'); };
    const pending = h.run({ idleMs: 1000 }); await vi.advanceTimersByTimeAsync(6000);
    expect((await finishFallback(h, pending)).result.killConfirmed).toBe(false);
    expect(h.records.join('\n')).toContain('signal-failed');
  });
});

describe('complete agy decision table', () => {
  it.each([
    ['agy-hold', agy({ fallbackDecision: 'skip-model-mismatch' }), 1],
    ['agy-hold', agy({ quotaState: 'exhausted', events: { errorMessage: 'error' } }), 1],
    ['agy-hold', agy({ modelEvidence: 'not-launched' }), 1],
    ['agy-noreport', 'not JSON', 0], ['agy-noreport', '', 1],
    ['agy-empty', agy({ events: { terminal: 'SUCCESS', finalResponse: ' \n' } }), 0],
    ['agy-fail', agy(), 1], ['agy-fail', agy({ events: { finalResponse: 'text' } }), 0],
    ['agy-fail', agy({ gate: { pass: false } }), 0], ['agy-fail', agy({ timedOut: true }), 0],
    ['agy-fail', agy({ fallbackDecision: 'unknown' }), 0],
    ['agy-fail', agy({ fallbackDecision: { startsWith: 'skip-' } }), 0],
  ])('%s rejects evidence %# and publishes only Codex', async (why, report, code) => {
    const h = harness(), pending = h.run(); h.done(0, report, code);
    const r = await finishFallback(h, pending); expect(r).toMatchObject({ exitCode: 3, result: { why, answer: 'PASS codex' } });
  });
});

describe('Codex acceptance and absolute budget', () => {
  it.each([
    ['failed', codex(), 1], ['failed', codex({ exitCode: 2 }), 0],
    ['timeout', codex({ timedOut: true }), 0], ['rejected', codex({ lastMessage: '  ' }), 0],
    ['rejected', 'bad JSON', 0], ['rejected', codex({ timedOut: undefined }), 0], ['rejected', 'null', 0],
  ])('fallback=%s rejects Codex evidence %# without text', async (fallback, report, code) => {
    const h = harness(), pending = h.run(); h.done(0, 'bad');
    expect(await finishFallback(h, pending, report, code)).toMatchObject({ exitCode: 1, result: { seat: 'none', fallback, answer: null } });
  });
  it('both spawn throws fail closed and leave no timers', async () => {
    const h = harness(); h.io.spawn = () => { throw Error('spawn refused'); };
    const r = await h.run(); expect(r).toMatchObject({ exitCode: 1, result: { why: 'agy-fail', fallback: 'failed', answer: null } });
    expect(vi.getTimerCount()).toBe(0);
  });
  it('handles an asynchronous spawn error without waiting for a nonexistent process', async () => {
    const h = harness(), pending = h.run(); h.children[0].pid = undefined; h.children[0].emit('error', Error('ENOENT'));
    const r = await finishFallback(h, pending); expect(r.result.why).toBe('agy-fail'); expect(r.result.killConfirmed).toBe(false);
  });
  it('has no fallback below 240000ms and logs nobudget', async () => {
    const h = harness(), pending = h.run(); vi.setSystemTime(START + 311000); h.done(0, 'bad');
    const r = await pending; expect(r.result.fallback).toBe('nobudget'); expect(h.calls).toHaveLength(1); expect(h.records.at(-1)).toContain('fallback=nobudget');
  });
  it('counts the full agy grace inside the reserve, kills Codex at A-5000, and ends by A+1000', async () => {
    const h = harness(), pending = h.run({ idleMs: 0 });
    await vi.advanceTimersByTimeAsync(265000);
    expect(h.calls[1].args).toContain('--timeout-ms=285000');
    await vi.advanceTimersByTimeAsync(300000); expect(h.signals.at(-1)[1]).toBe('SIGTERM');
    await vi.advanceTimersByTimeAsync(5000);
    const r = await pending; expect(r).toMatchObject({ exitCode: 1, result: { fallback: 'timeout', answer: null, killConfirmed: false } });
    expect(Date.now()).toBeLessThanOrEqual(START + 571000); expect(vi.getTimerCount()).toBe(0);
  });
  it('rechecks remaining time immediately before the fallback spawn', async () => {
    const h = harness(); h.io.log = line => { h.records.push(line); if (line.startsWith('review-seat-switch')) vi.setSystemTime(START + 311000); };
    const pending = h.run(); h.done(0, 'bad');
    expect((await pending).result.fallback).toBe('nobudget'); expect(h.calls).toHaveLength(1);
  });
});

describe('records and CLI', () => {
  it('records total and idle values with their flag/environment/standard provenance', async () => {
    const h = harness();
    const options = parseOptions([`--dir=${h.root}`, '--task-file=task.txt', '--total-ms=570000'], { WE_REVIEW_HANG_IDLE_MS: '1000' }, h.root);
    const pending = runReview(options, { ...h.io, logFile: join(h.root, 'agy.jsonl') }); h.done(0, agy()); await pending;
    expect(h.records[0]).toContain('totalMs=570000 source=flag'); expect(h.records[0]).toContain('idleMs=1000 source=env');
  });
  it('refuses ambiguous duplicate properties in both seat reports', async () => {
    const h = harness(), pending = h.run();
    h.done(0, JSON.stringify(agy()).replace('"exitCode":0', '"exitCode":1,"exitCode":0'));
    await flush(); expect(h.calls).toHaveLength(2);
    h.done(1, JSON.stringify(codex()).replace('"exitCode":0', '"exitCode":1,"exitCode":0'));
    expect(await pending).toMatchObject({ exitCode: 1, result: { why: 'agy-noreport', fallback: 'rejected', answer: null } });
  });
  it('uses winter and summer ET offsets', () => {
    expect(formatET(START)).toBe('2026-11-29T10:00:00-05:00');
    expect(formatET(Date.parse('2026-07-01T15:00:00Z'))).toBe('2026-07-01T11:00:00-04:00');
  });
  it('sanitizes observed/requested models, records the switch before spawning, and always marks family unproven', async () => {
    const h = harness(); h.model('gemini/obs\n\u001b[31m;`$'); h.grow();
    h.io.spawn = (bin, args, opts) => { if (h.calls.length) expect(h.records.at(-1)).toContain('review-seat-switch');
      const child = fakeChild(); h.children.push(child); h.calls.push({ bin, args, opts }); return child; };
    const pending = h.run({ idleMs: 1000 }); await vi.advanceTimersByTimeAsync(1000); h.children[0].emit('close', null);
    const r = await finishFallback(h, pending, codex({ model: 'route\n;$`' }));
    expect(r.result.seat).toBe('codex/route@requested'); expect(r.result.switchLine).toContain('from=agy/gemini/obs31m');
    expect(r.result.seatLine).toBe(h.records.at(-1));
    for (const record of h.records.filter(s => s.startsWith('review-seat'))) { expect(record).toContain('crossFamily=unproven'); expect(record).not.toMatch(/[\n\u001b]/); }
    expect(h.records.join('')).not.toContain('crossFamily=yes');
  });
  it('uses exact isolated child commands and a private log; help describes the normative contract', async () => {
    const h = harness(), pending = h.run({ model: 'chosen' }); h.done(0, 'bad');
    const r = await finishFallback(h, pending); expect(r.exitCode).toBe(3);
    expect(h.calls[0].args).toEqual([join(h.root, 'scripts/gemini-direct-task.mjs'), '--review', '--json', '--gate=none',
      `--dir=${h.root}`, `--task-file=${join(h.root, 'task.txt')}`, `--log=${join(h.root, 'agy.jsonl')}`, '--model=chosen', '--timeout-ms=320000']);
    expect(h.calls[1].args).toEqual([join(h.root, 'scripts/codex-direct-task.mjs'), '--review', '--json', '--no-stream',
      `--dir=${h.root}`, `--task-file=${join(h.root, 'task.txt')}`, '--timeout-ms=550000']);
    for (const call of h.calls) expect(call.opts).toMatchObject({ cwd: h.root, detached: true, env: {}, stdio: ['ignore', 'pipe', 'pipe'] });
    const stdout = [];
    expect(await main(['--help'], { ...h.io, stdout: s => stdout.push(s) })).toBe(0);
    expect(stdout[0]).toContain('crossFamily=unproven'); expect(stdout[0]).toContain('310000');
  });
  it('refuses missing input files before spawning', async () => {
    const h = harness(), stdout = [], stderr = [];
    const code = await main([`--dir=${h.root}`, '--task-file=missing'], { ...h.io, tmpRoot: h.root, stdout: s => stdout.push(s), stderr: s => stderr.push(s) });
    expect(code).toBe(1); expect(h.calls).toHaveLength(0); expect(JSON.parse(stdout[0]).answer).toBeNull(); expect(stderr.at(-1)).toContain('ran=none');
  });
});

describe('real processes, isolated fixture CLIs', () => {
  it.each(['SIGINT', 'SIGTERM', 'exit', 'descendant'])('cleans up real groups on wrapper %s even when a descendant resists TERM', async mode => {
    vi.useRealTimers();
    const root = fixture(), moduleUrl = new URL('../review-hang-fallback.mjs', import.meta.url).href;
    const sleeper = keepAliveScript({ anchorPid: process.pid, maxLifetimeMs: 15000 });
    writeFileSync(join(root, 'worker.mjs'), `
      process.on('SIGTERM', () => {}); process.on('SIGINT', () => {});
      ${sleeper}
      process.send({ workerPid: process.pid });
    `);
    writeFileSync(join(root, 'scripts/gemini-direct-task.mjs'), `
      import { spawn } from 'node:child_process'; import { writeFileSync } from 'node:fs';
      const worker = spawn(process.execPath, ['worker.mjs'], { cwd: ${JSON.stringify(root)}, env: {}, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
      for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => {
        writeFileSync('forwarded.txt', sig);
        if (${JSON.stringify(mode)} === 'descendant') process.exit(143);
      });
      worker.once('message', message => process.send({ ...message, childPid: process.pid }));
      ${sleeper}
    `);
    writeFileSync(join(root, 'scripts/codex-direct-task.mjs'), `console.log(${JSON.stringify(JSON.stringify(codex()))});`);
    writeFileSync(join(root, 'driver.mjs'), `
      import { main } from ${JSON.stringify(moduleUrl)}; import { spawn } from 'node:child_process';
      const start = Date.now();
      process.on('message', message => { if (message === 'exit') process.exit(23); });
      process.exitCode = await main(['--dir=.', '--task-file=task.txt', '--total-ms=360000', '--idle-ms=0'], {
        repoRoot: ${JSON.stringify(root)}, cwd: ${JSON.stringify(root)}, tmpRoot: ${JSON.stringify(root)}, env: {},
        now: () => ${START} + (Date.now() - start) * 20,
        setTimer: (fn, ms) => setTimeout(fn, ms / 20), clearTimer: clearTimeout,
        spawn: (bin, args, options) => {
          const child = spawn(bin, args, { ...options, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
          child.on('message', message => process.send(message)); return child;
        },
      });
      process.disconnect();
    `);
    const driver = spawn(process.execPath, ['driver.mjs'], { cwd: root, env: { PATH: '', TMPDIR: root }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    let stdout = '', stderr = '', pids, readinessTimer, completionTimer;
    driver.stdout.on('data', chunk => { stdout += chunk; }); driver.stderr.on('data', chunk => { stderr += chunk; });
    const completed = new Promise((resolve, reject) => {
      driver.once('error', reject); driver.once('close', (code, signal) => resolve({ code, signal }));
    });
    try {
      pids = await Promise.race([
        new Promise(resolve => driver.once('message', resolve)),
        new Promise((_, reject) => { readinessTimer = setTimeout(() => reject(Error('fixture ready deadline')), 4000); }),
      ]);
      clearTimeout(readinessTimer);
      if (mode === 'exit') expect(driver.send('exit')).toBe(true);
      else if (mode !== 'descendant') expect(driver.kill(mode)).toBe(true);
      const result = await Promise.race([completed, new Promise((_, reject) => {
        completionTimer = setTimeout(() => reject(Error('wrapper completion deadline')), 7000);
      })]);
      // Allow the OS to reap SIGKILLed orphans, then probe every fixture pid (never a host listing).
      await new Promise(resolve => setTimeout(resolve, 100));
      for (const pid of [pids.childPid, pids.workerPid]) expect(() => process.kill(pid, 0)).toThrow(expect.objectContaining({ code: 'ESRCH' }));
      expect(result).toEqual({ code: mode === 'exit' ? 23 : mode === 'descendant' ? 3 : 1, signal: null });
      if (mode !== 'exit') {
        expect(readFileSync(join(root, 'forwarded.txt'), 'utf8')).toBe(mode === 'descendant' ? 'SIGTERM' : mode);
        expect(JSON.parse(stdout)).toMatchObject(mode === 'descendant'
          ? { why: 'agy-wall', fallback: 'ok', answer: 'PASS codex' }
          : { seat: 'none', answer: null });
        expect(stderr.trim().split('\n').at(-1)).toContain('review-seat ');
      }
    } finally {
      clearTimeout(readinessTimer); clearTimeout(completionTimer);
      for (const pid of [pids?.childPid, pids?.workerPid, driver.pid].filter(Number.isInteger)) {
        try { process.kill(pid, 'SIGKILL'); } catch (e) { if (e.code !== 'ESRCH') throw e; }
      }
      await completed;
    }
  }, 13000);
  it.each(['forward', 'ignore'])('reaps a %s SIGTERM child, bounds the wrapper, and prints exactly one JSON document', async mode => {
    vi.useRealTimers();
    const root = fixture();
    const moduleUrl = new URL('../review-hang-fallback.mjs', import.meta.url).href;
    const report = JSON.stringify(codex());
    writeFileSync(join(root, 'scripts/codex-direct-task.mjs'), `console.log(${JSON.stringify(report)});`);
    const sleeper = keepAliveScript({ anchorPid: process.pid, maxLifetimeMs: 20000 });
    writeFileSync(join(root, 'grandchild.mjs'), sleeper);
    writeFileSync(join(root, 'scripts/gemini-direct-task.mjs'), mode === 'forward' ? `
      import { spawn } from 'node:child_process'; import { writeFileSync } from 'node:fs';
      const worker = spawn(process.execPath, ['grandchild.mjs'], { detached: true, stdio: 'ignore' });
      writeFileSync('pids.json', JSON.stringify([process.pid, worker.pid]));
      process.on('SIGTERM', () => { process.kill(-worker.pid, 'SIGKILL'); worker.on('close', () => process.exit(143)); });
      ${sleeper}
    ` : `import { writeFileSync } from 'node:fs'; writeFileSync('pids.json', JSON.stringify([process.pid]));
      process.on('SIGTERM', () => {}); ${sleeper}`);
    // Accelerate the injected clock/timers together; production budgets remain unchanged.
    writeFileSync(join(root, 'driver.mjs'), `
      import { main } from ${JSON.stringify(moduleUrl)};
      const start = Date.now(), epoch = ${START};
      process.exitCode = await main(['--dir=.', '--task-file=task.txt', '--total-ms=360000', '--idle-ms=0'], {
        repoRoot: ${JSON.stringify(root)}, cwd: ${JSON.stringify(root)}, tmpRoot: ${JSON.stringify(root)}, env: {},
        now: () => epoch + (Date.now() - start) * 20,
        setTimer: (fn, ms) => setTimeout(fn, ms / 20), clearTimer: clearTimeout,
      });
    `);
    const start = Date.now();
    const result = await new Promise((resolve, reject) => execFile(process.execPath, ['driver.mjs'], {
      cwd: root, env: { PATH: '', TMPDIR: root }, timeout: 20000, maxBuffer: 1024 * 1024,
    }, (error, stdout, stderr) => error && error.code !== 3 ? reject(error) : resolve({ code: error?.code ?? 0, stdout, stderr })));
    expect(result.code).toBe(3); expect(Date.now() - start).toBeLessThan(18550);
    expect(JSON.parse(result.stdout)).toMatchObject({ why: 'agy-wall', fallback: 'ok', answer: 'PASS codex', killConfirmed: mode === 'forward' });
    expect(result.stderr.trim().split('\n').at(-1)).toContain('review-seat ');
    const pids = JSON.parse(readFileSync(join(root, 'pids.json'), 'utf8'));
    for (const pid of pids) expect(() => process.kill(pid, 0)).toThrow(expect.objectContaining({ code: 'ESRCH' }));
  }, 22000);
  it('default clock/timer/file seams observe a changing fixture log and clear timers', async () => {
    vi.useRealTimers();
    const root = fixture(), logFile = join(root, 'agy.jsonl');
    const source = `import { writeFileSync } from 'node:fs';
      writeFileSync(${JSON.stringify(logFile)}, JSON.stringify({ event: 'init', init: { model: 'observed' } }) + String.fromCharCode(10));
      setTimeout(() => { console.log(${JSON.stringify(JSON.stringify(agy()))}); }, 1200);`;
    const started = Date.now();
    const r = await watchSeat({ argv: ['--input-type=module', '-e', source], cwd: root, deadline: Date.now() + 10000, idleMs: 3000, logFile }, {
      spawn: (bin, args, opts) => spawn(bin, args, { ...opts, env: { PATH: '', TMPDIR: root } }), node: process.execPath,
    });
    expect(r, JSON.stringify({ ...r, elapsed: Date.now() - started, log: readFileSync(logFile, 'utf8') })).toMatchObject({ code: 0, stalled: null, killConfirmed: true, servedModel: 'observed' });
  });
});

describe('audit fixes: expired idle, advisory logs and process ownership', () => {
  it.each(['stderr', 'log'])('late %s cannot revive idle after a delayed timer', async source => {
    const h = harness(); let clock = START;
    h.io.now = () => clock;
    const pending = h.run({ idleMs: 1000 });
    clock += 2000;
    if (source === 'stderr') h.children[0].stderr.emit('data', 'late progress');
    else { h.grow(); await vi.advanceTimersByTimeAsync(1000); }
    h.done(0, agy()); await flush();
    if (h.children[1]) h.done(1, codex({ transcriptCheck: { verdict: 'clean' } }));
    expect(await pending).toMatchObject({ exitCode: 3, result: {
      why: 'agy-idle', stalled: 'idle', lastOutputAt: new Date(START).toISOString(),
    } });
  });
  it.each(['unreadable', 'missing', 'malformed', 'shrinking', 'oversized', 'ambiguous'])('%s log is advisory, gives no progress and clears the model', async kind => {
    const h = harness(); let samples = 0;
    h.io.fileSize = () => {
      if (++samples === 1) return 10;
      if (kind === 'unreadable' || kind === 'missing') throw Error(kind);
      return kind === 'shrinking' ? 0 : kind === 'oversized' ? 8 * 1024 * 1024 + 1 : kind === 'ambiguous' ? NaN : 20;
    };
    h.io.readModel = () => { if (samples > 1 && kind === 'malformed') throw Error('malformed init'); return 'old-init'; };
    const pending = watchSeat({ argv: [], cwd: h.root, deadline: START + 10000, idleMs: 3000,
      logFile: join(h.root, 'agy.jsonl') }, h.io);
    await vi.advanceTimersByTimeAsync(1000);
    h.done(0, agy());
    expect(await pending).toMatchObject({ code: 0, stalled: null, error: null, lastOutputAt: START, servedModel: null });
    expect(h.signals).toEqual([]);
    expect(h.records.join('\n')).toContain('log-advisory');
  });
  it('never reads the log at close and prefers the report model over a cached init', async () => {
    const h = harness(); h.grow(); h.model('cached-init');
    h.io.fileSize = vi.fn(() => 10);
    const pending = h.run(); h.done(0, agy({ servedModel: 'report-model' }));
    expect(await pending).toMatchObject({ exitCode: 0, result: { seat: 'agy/report-model' } });
    expect(h.io.fileSize).toHaveBeenCalledOnce();
  });
  it('unrefs a settled child and removes owned child and stream listeners', async () => {
    const h = harness(), pending = h.run();
    h.children[0].unref = vi.fn(); h.done(0, agy()); await pending;
    expect(h.children[0].unref).toHaveBeenCalledOnce();
    for (const event of ['close', 'error']) expect(h.children[0].listenerCount(event)).toBe(0);
    for (const key of ['stdout', 'stderr']) expect(h.children[0][key].listenerCount('data')).toBe(0);
  });
  it('a grace SIGKILL never confirms a closed direct child, even when its group then disappears', async () => {
    const h = harness();
    h.io.groupExists = pid => h.children.some(child => child.pid === pid && !child.groupKilled);
    const pending = h.run({ idleMs: 1000 });
    await vi.advanceTimersByTimeAsync(1000); h.children[0].emit('close', null);
    await vi.advanceTimersByTimeAsync(5000);
    h.children[1].groupKilled = true; h.done(1, codex({ transcriptCheck: { verdict: 'clean' } }));
    expect((await pending).result.killConfirmed).toBe(false);
  });
  it('never signals a finished absent group when interrupting the fallback', async () => {
    const h = harness(), pending = h.run();
    h.done(0, 'bad'); await flush();
    h.io.processEvents.emit('SIGTERM');
    await vi.advanceTimersByTimeAsync(5000); await pending;
    expect(h.signals.some(([pid]) => pid === h.children[0].pid)).toBe(false);
    expect(h.signals).toContainEqual([h.children[1].pid, 'SIGTERM']);
  });
  it('retires an observed absent group before a reused pid can be retained again', async () => {
    const h = harness(); let observedAbsent = false;
    h.io.groupExists = pid => {
      if (pid !== 12345) return h.children.some(child => child.pid === pid && !child.closed && !child.groupKilled);
      if (!observedAbsent) { observedAbsent = true; return false; }
      return true; // A different group now owns the number; the settled seat no longer owns it.
    };
    const pending = h.run(); h.done(0, 'bad'); await flush();
    h.io.processEvents.emit('SIGTERM');
    await vi.advanceTimersByTimeAsync(5000); await pending;
    expect(h.signals.some(([pid]) => pid === 12345)).toBe(false);
  });
  it('help states that log evidence is advisory and kill confirmation covers only the direct group', async () => {
    const h = harness(), output = [];
    await main(['--help'], { ...h.io, stdout: s => output.push(s) });
    expect(output[0]).toContain('log is never acceptance evidence');
    expect(output[0]).toContain("direct child's group only");
    expect(output[0]).toContain('orphaned inner groups');
  });
});

describe('audit fix: fail-closed fallback transcript evidence', () => {
  it.each([
    ['missing', undefined], ['error', { mode: 'warn', error: 'unreadable' }],
    ['error', { verdict: 'clean', error: null }], ['skipped', { verdict: 'skipped' }],
    ['skipped', { verdict: 'clean', skipped: true }], ['warn', { verdict: 'warn' }],
    ['fail', { verdict: 'fail' }], ['unknown', {}], ['unknown', null],
  ])('rejects a zero-exit answer with %s transcript evidence', async (transcript, transcriptCheck) => {
    const h = harness(), pending = h.run(); h.done(0, 'bad');
    const result = await finishFallback(h, pending, codex({ transcriptCheck }));
    expect(result).toMatchObject({ exitCode: 1, result: { fallback: 'rejected', seat: 'none', answer: null, transcript } });
    expect(h.records.at(-2)).toContain(`review-transcript verdict=${transcript}`);
    expect(h.records.at(-1)).toContain('review-seat ');
  });
  it('accepts clean transcript evidence and records it before the final seat record', async () => {
    const h = harness(), pending = h.run(); h.done(0, 'bad');
    expect(await finishFallback(h, pending, codex({ transcriptCheck: { verdict: 'clean' } })))
      .toMatchObject({ exitCode: 3, result: { transcript: 'clean', fallback: 'ok', answer: 'PASS codex' } });
    expect(h.records.at(-2)).toContain('review-transcript verdict=clean');
  });
});

describe('audit fix: real-process settlement after signal failure', () => {
  it('ends by the absolute bound despite children that cannot be signalled', async () => {
    vi.useRealTimers();
    const root = fixture(), moduleUrl = new URL('../review-hang-fallback.mjs', import.meta.url).href;
    const sleeper = keepAliveScript({ anchorPid: process.pid, maxLifetimeMs: 9000 });
    for (const seat of ['gemini', 'codex']) writeFileSync(join(root, `scripts/${seat}-direct-task.mjs`),
      `import { writeFileSync } from 'node:fs'; writeFileSync('${seat}.pid', String(process.pid)); ${sleeper}`);
    writeFileSync(join(root, 'driver.mjs'), `
      import { main } from ${JSON.stringify(moduleUrl)};
      const start = Date.now();
      process.exitCode = await main(['--dir=.', '--task-file=task.txt', '--total-ms=360000', '--idle-ms=0'], {
        repoRoot: ${JSON.stringify(root)}, cwd: ${JSON.stringify(root)}, tmpRoot: ${JSON.stringify(root)}, env: {},
        now: () => ${START} + (Date.now() - start) * 100,
        setTimer: (fn, ms) => setTimeout(fn, ms / 100), clearTimer: clearTimeout,
        fileSize: () => 0, readModel: () => null,
        killGroup: () => { throw Error('forced signal failure'); }, groupExists: () => true,
      });
    `);
    const started = Date.now();
    try {
      const result = await new Promise(resolve => execFile(process.execPath, ['driver.mjs'], {
        cwd: root, env: { PATH: '', TMPDIR: root }, timeout: 6000, maxBuffer: 1024 * 1024,
      }, (error, stdout, stderr) => resolve({ error, stdout, stderr })));
      expect(result.error?.code).toBe(1);
      expect(result.error?.killed).not.toBe(true);
      expect(Date.now() - started).toBeLessThan(4600);
      expect(JSON.parse(result.stdout)).toMatchObject({ seat: 'none', answer: null, killConfirmed: false });
      expect(result.stderr).toContain('signal-failed');
    } finally {
      for (const seat of ['gemini', 'codex']) {
        const pid = Number(readFileSync(join(root, `${seat}.pid`), 'utf8'));
        try { process.kill(-pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
      }
    }
  }, 8000);
});
