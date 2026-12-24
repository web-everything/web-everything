// @vitest-environment node
/** MESA-RUN-ENDINGS: sign of life, the repeated question after a lost answer, one row per ending, named causes. */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runWithRemoteDecision, resolveAdmissionPolicy, adaptLegacyRemoteResult, heldSlots } from '../heavy-admission.mjs';
import { connectionOptions, runRemote, safeErrorDetail, defaultExec } from '../remote-exec.mjs';
import { easternTimestamp } from '../forge-exec-run.mjs';
import { bindingEvidence } from './fixtures/forge-bound-git.mjs';

const roots = [];
afterEach(() => { vi.useRealTimers(); for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
const temp = () => { const root = mkdtempSync(join(tmpdir(), 'mesa-endings-')); roots.push(root); return root; };

const RUN = 'r-' + 'c'.repeat(32);
const lost = { mode: 'unconfirmed', reason: 'ambiguous-result', timings: [{ stage: 'forge-run', ms: 7 }, { stage: 'finish-receipt', ms: 2 }, { stage: 'total', ms: 12 }] };

/** `answer(n)` is the n-th question after the lost answer: 'running', 'finished' or 'slow' (finished after 3 s). */
function fixture({ answer = () => 'finished', remoteExec, raise } = {}) {
  const root = temp();
  let dispatched = false, asked = 0;
  const sample = finished => ({ sampledAtET: easternTimestamp(Date.now()), cores: 8, loadPerCore: 0.1, memFreePct: 90,
    activeRuns: finished ? 0 : 1, activeRunIds: finished ? [] : [RUN],
    recent: dispatched ? [{ runId: RUN, startedAtET: new Date(Date.now() - 1000).toISOString(), code: finished ? 0 : null }] : [] });
  const f = {
    argv: ['npm', 'run', 'test:unit', '--', 'a.test.mjs'], cwd: join(root, 'lane-1'), env: {}, lockRoot: join(root, 'heavy'),
    policy: resolveAdmissionPolicy({ platform: { remote: { enabled: true, mode: 'always' } } }),
    loadPerCore: () => 0, log: vi.fn(), targetExec: async () => ({ code: 0 }),
    readTelemetry: vi.fn(async () => {
      if (!dispatched) return sample(true);
      const what = answer(++asked);
      if (what === 'slow') await new Promise(resolve => setTimeout(resolve, 3000));
      vi.setSystemTime(Date.now() + 1); // a sample strictly after the question was asked
      return sample(what !== 'running');
    }),
    remoteExec: vi.fn(async options => {
      dispatched = true;
      return remoteExec ? remoteExec(options) : (options.onRun(RUN), lost);
    }),
    ...(raise ? { raise } : {}),
  };
  f.remoteRoot = join(root, 'remote');
  f.rows = name => existsSync(join(f.lockRoot, name))
    ? readFileSync(join(f.lockRoot, name), 'utf8').trim().split('\n').map(JSON.parse) : [];
  f.endings = () => [...f.rows('remote-runs.jsonl'), ...f.rows('remote-fallbacks.jsonl')].filter(row => row.ending);
  return f;
}

/** Starts a run and waits, through its real imports and file work, until the remote call is made. */
async function start(f, options = f) {
  const pending = runWithRemoteDecision(options);
  await vi.waitFor(() => expect(f.remoteExec).toHaveBeenCalled(), { timeout: 4000, interval: 5 });
  return { pending }; // wrapped: an async function would otherwise wait for the run itself
}

async function settle(pending, ms) {
  let done = false, value;
  pending.then(v => { done = true; value = v; });
  await vi.advanceTimersByTimeAsync(ms);
  return { done, value };
}

describe('sign of life', () => {
  it.each([{}, { CODEX_SANDBOX: 'seatbelt' }])('every connection has the alive check (%j)', env => {
    const options = connectionOptions({ directory: join(temp(), 'cm'), env });
    expect(options).toEqual(expect.arrayContaining(['ServerAliveInterval=15', 'ServerAliveCountMax=4']));
  });
});

describe('after a lost answer', () => {
  it('asks again until the run has ended, then frees the place', async () => {
    vi.useFakeTimers();
    const f = fixture({ answer: n => (n < 4 ? 'running' : 'finished') });
    const { done, value } = await settle((await start(f)).pending, 10_000);
    expect(done).toBe(true);
    expect(value).toEqual({ handled: false });
    expect(heldSlots({ lockRoot: f.remoteRoot, cap: 8 })).toEqual([]);
  });

  it('gives one question more than a second', async () => {
    vi.useFakeTimers();
    const { value } = await settle((await start(fixture({ answer: () => 'slow' }))).pending, 6_000);
    expect(value).toEqual({ handled: false });
  });

  it('holds the place after 30 s without proof, and leaves one row', async () => {
    vi.useFakeTimers();
    const f = fixture({ answer: () => 'running' });
    const { pending } = await start(f);
    expect((await settle(pending, 29_000)).done).toBe(false);
    expect((await settle(pending, 2_000)).value).toEqual({ handled: true, exitCode: 124 });
    expect(existsSync(join(f.remoteRoot, 'slot-0.unconfirmed'))).toBe(true);
    expect(f.endings()).toEqual([expect.objectContaining({ ending: 'refused-local', reason: 'ambiguous-result',
      step: 'finish-receipt', receiptId: RUN, steps: lost.timings.map(({ stage, ms }) => ({ stage, ms })) })]);
  });

  it('a client kill ends the wait at once with the signal code', async () => {
    vi.useFakeTimers();
    const f = fixture({ answer: () => 'running' });
    const { pending } = await start(f);
    await settle(pending, 5_000);
    process.emit('SIGTERM');
    expect((await settle(pending, 10)).value).toEqual({ handled: true, exitCode: 143, signal: 'SIGTERM' });
    expect(existsSync(join(f.remoteRoot, 'slot-0.unconfirmed'))).toBe(true);
    expect(f.endings()).toEqual([expect.objectContaining({ ending: 'killed', reason: 'client-signal' })]);
  });
});

describe('one row per ending', () => {
  it('a run that ran goes to remote-runs, for any caller', async () => {
    const f = fixture({ remoteExec: options => { options.onRun(RUN); return { mode: 'remote', code: 3, run: RUN, timings: [{ stage: 'forge-run', ms: 5 }, { stage: 'total', ms: 9 }] }; } });
    expect(await runWithRemoteDecision(f)).toMatchObject({ handled: true, exitCode: 3 });
    expect(f.endings()).toEqual([expect.objectContaining({ ending: 'remote', reason: null, step: 'forge-run', receiptId: RUN,
      kind: 'files', ms: expect.any(Number), steps: [{ stage: 'forge-run', ms: 5 }, { stage: 'total', ms: 9 }] })]);
    expect(f.rows('remote-runs.jsonl')).toHaveLength(1);
  });

  it('a failed copy names its step and cause', async () => {
    const f = fixture({ remoteExec: () => ({ mode: 'not-started', terminated: true, reason: 'copy-failed', detail: 'exit-23: Copy failed',
      timings: [{ stage: 'rsync', ms: 4 }, { stage: 'finish-receipt', ms: 1 }, { stage: 'total', ms: 8 }] }) });
    expect(await runWithRemoteDecision(f)).toEqual({ handled: false });
    expect(f.endings()).toEqual([expect.objectContaining({ ending: 'local-fallback', reason: 'copy-failed', detail: 'exit-23: Copy failed', step: 'rsync' })]);
  });

  it('a run killed while running leaves its steps so far', async () => {
    vi.useFakeTimers();
    const f = fixture({ remoteExec: options => { options.onTimings(() => [{ stage: 'forge-run', ms: 11 }]); options.onRun(RUN); return new Promise(() => {}); } });
    const { pending } = await start(f, { ...f, env: { WE_HEAVY_SIGNAL_CANCEL_WAIT_MS: '10' } });
    await settle(pending, 100);
    process.emit('SIGINT');
    expect((await settle(pending, 100)).value).toMatchObject({ exitCode: 130 });
    expect(f.endings()).toEqual([expect.objectContaining({ ending: 'killed', step: 'forge-run', receiptId: RUN, steps: [{ stage: 'forge-run', ms: 11 }] })]);
  });

  it('a caller killed before the run is dispatched leaves a row and still dies of the signal', async () => {
    const raise = vi.fn();
    const f = fixture({ raise });
    let release;
    f.readTelemetry = () => new Promise(resolve => { release = resolve; process.emit('SIGHUP'); });
    const pending = runWithRemoteDecision(f);
    await vi.waitFor(() => expect(raise).toHaveBeenCalledWith('SIGHUP'));
    expect(f.endings()).toEqual([expect.objectContaining({ ending: 'killed', step: 'health', detail: 'SIGHUP' })]);
    release(null); // the real process is gone by now; let the call finish
    await pending;
    expect(f.endings()).toHaveLength(1);
  });

  it('a row that cannot be written changes nothing', async () => {
    const f = fixture({ remoteExec: () => ({ mode: 'remote', code: 5 }) });
    f.lockRoot = join(temp(), 'file');
    writeFileSync(f.lockRoot, '');
    const outcome = await runWithRemoteDecision({ ...f, lockRoot: join(f.lockRoot, 'heavy') }).catch(error => error);
    expect(outcome).not.toBeInstanceOf(Error);
  });
});

describe('a cause never carries a named value', () => {
  it.each([
    ['API_KEY="alpha beta gamma"', ['alpha', 'beta', 'gamma']],
    ['password=hunter2 and more', ['hunter2']],
    ['client_secret: "alpha beta"', ['alpha', 'beta']],
    ['Authorization: Bearer abc.def', ['abc.def']],
    ['sent Bearer abc.def', ['abc.def']],
  ])('drops the rest of the line from %s', (line, values) => {
    const detail = safeErrorDetail(new Error(`fatal: refused ${line}`));
    expect(detail).toContain('fatal: refused');
    for (const value of values) expect(detail).not.toContain(value);
  });

  it('keeps a plain git error readable', () => {
    expect(safeErrorDetail(new Error('fatal: not a git repository'))).toBe('error: fatal: not a git repository');
  });

  const stderrOf = async script => (await defaultExec({ file: process.execPath, args: ['-e', script] })).stderr;

  it('throws away a first line whose start, with the name, was cut off', async () => {
    const stderr = await stderrOf("process.stderr.write('API_KEY=' + 'zz '.repeat(500) + 'tail-value\\nfatal: boom\\n'); process.exit(2)");
    expect(String(stderr)).toBe('fatal: boom\n');
  });

  it('keeps nothing when the only line was cut', async () => {
    expect(await stderrOf("process.stderr.write('API_KEY=' + 'zz '.repeat(500)); process.exit(2)")).toBeUndefined();
  });

  it('keeps a short output whole', async () => {
    expect(String(await stderrOf("process.stderr.write('fatal: boom\\n'); process.exit(2)"))).toBe('fatal: boom\n');
  });
});

describe('the cause of copy-failed', () => {
  it('cleans before it cuts, so a name far from its value still hides it', async () => {
    const cwd = temp();
    writeFileSync(join(cwd, 'package-lock.json'), '{"lockfileVersion":3,"packages":{}}\n');
    writeFileSync(join(cwd, 'a.test.mjs'), 'fixture');
    const exec = async call => {
      const binding = bindingEvidence(call);
      if (binding) return binding;
      if (call.file === 'git') return { code: 0, stdout: Buffer.alloc(0) };
      if (call.file === 'rsync') return { code: 12, stdout: Buffer.alloc(0), stderr: Buffer.from(`rsync: API_KEY="${'word '.repeat(60)}far-value"\n`) };
      const action = call.args.at(-1).split(' ').at(-1);
      if (action === 'true') return { code: 0, stdout: '' };
      if (action === 'prepare') return { code: 0, stdout: JSON.stringify({ run: 'r-' + JSON.parse(call.input).nonce, capabilities: { commandClasses: 1 } }) };
      return { code: 254, stdout: '' };
    };
    const result = await runRemote({ cwd, argv: ['npm', 'run', 'test:unit', '--', 'a.test.mjs'], env: {}, exec,
      listFiles: async () => ['package-lock.json', 'a.test.mjs'], log: () => {} });
    expect(result.detail).toContain('(exit 12)');
    expect(result.detail).not.toContain('far-value');
    expect(result.detail).not.toContain('word word');
  });


  it('reaches the caller with the exit code and stderr, without values or tokens', async () => {
    const cwd = temp();
    writeFileSync(join(cwd, 'package-lock.json'), '{"lockfileVersion":3,"packages":{}}\n');
    writeFileSync(join(cwd, 'a.test.mjs'), 'fixture');
    const token = 'Ab1'.repeat(14);
    const exec = async call => {
      const binding = bindingEvidence(call);
      if (binding) return binding;
      if (call.file === 'git') return { code: 0, stdout: Buffer.alloc(0) };
      if (call.file === 'rsync') return { code: 23, stdout: Buffer.alloc(0), stderr: Buffer.from(`rsync: write failed: No space left API_KEY=hunter2 ${token}\n`) };
      const action = call.args.at(-1).split(' ').at(-1);
      if (action === 'true') return { code: 0, stdout: '' };
      if (action === 'prepare') return { code: 0, stdout: JSON.stringify({ run: 'r-' + JSON.parse(call.input).nonce, capabilities: { commandClasses: 1 } }) };
      return { code: 254, stdout: '' };
    };
    const result = adaptLegacyRemoteResult(await runRemote({ cwd, argv: ['npm', 'run', 'test:unit', '--', 'a.test.mjs'], env: {}, exec,
      listFiles: async () => ['package-lock.json', 'a.test.mjs'], log: () => {} }));
    expect(result).toMatchObject({ mode: 'not-started', reason: 'copy-failed' });
    expect(result.detail).toContain('Copy failed (exit 23)');
    expect(result.detail).toContain('No space left');
    expect(result.detail).not.toContain('hunter2');
    expect(result.detail).not.toContain(token);
  });
});
