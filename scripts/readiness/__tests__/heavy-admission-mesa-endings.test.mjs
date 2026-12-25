// @vitest-environment node
/** MESA-RUN-ENDINGS: sign of life, the repeated question after a lost answer, one row per ending, named causes. */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';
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
    const f = fixture({ remoteExec: () => ({ mode: 'not-started', terminated: true, reason: 'copy-failed', detail: 'error: copy exit 23 unknown',
      timings: [{ stage: 'rsync', ms: 4 }, { stage: 'finish-receipt', ms: 1 }, { stage: 'total', ms: 8 }] }) });
    expect(await runWithRemoteDecision(f)).toEqual({ handled: false });
    expect(f.endings()).toEqual([expect.objectContaining({ ending: 'local-fallback', reason: 'copy-failed', detail: 'error: copy exit 23 unknown', step: 'rsync' })]);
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

describe('a cause is built from fixed parts only', () => {
  const stderr = text => ({ step: 'copy', exitCode: 12, message: 'Copy failed', stderr: Buffer.from(text) });
  it.each([
    ['not-a-git-repository', 'fatal: not a git repository (or any of the parent directories): .git'],
    ['bad-object', 'fatal: bad object 4b825dc642cb6eb9a060e54bf8d69288fbee4904'],
    ['no-space', 'rsync: [receiver] write failed on "/srv/x": No space left on device (28)\nrsync error: some files/attrs were not transferred'],
    ['permission-denied', 'ops@mesa: Permission denied (publickey,password).'],
    ['connection-refused', 'ssh: connect to host mesa port 22: Connection refused'],
    ['connection-timed-out', 'ssh: connect to host mesa port 22: Operation timed out'],
    ['connection-timed-out', 'Timeout, server mesa not responding.'],
    ['host-unknown', 'ssh: Could not resolve hostname mesa: nodename nor servname provided, or not known'],
    ['connection-closed', 'rsync: connection unexpectedly closed (0 bytes received so far) [sender]'],
    ['output-too-large', 'stdout maxBuffer length exceeded'],
    ['file-not-found', 'rsync: [sender] link_stat "/x" failed: No such file or directory (2)'],
    ['rsync-partial', 'rsync error: some files/attrs were not transferred (see previous errors) (code 23) at main.c(1338)'],
    ['unknown', 'fatal: cannot write pack'],
  ])('%s', (word, text) => {
    expect(safeErrorDetail(stderr(text))).toBe(`error: copy exit 12 ${word}`);
  });

  const key = '-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBg\nkqhkiG9w0BAQEF\n-----END PRIVATE KEY-----';
  it.each([
    `fatal: ${key}`, 'API_KEY="alpha beta gamma"', 'Authorization: Bearer abc.def', 'password=hunter2',
    'client_secret: "alpha beta"', 'ghp_abcdefghijklmnopqrstuvwxyz0123456789',
  ])('copies nothing from stderr, a message or a detail (%#)', text => {
    for (const error of [stderr(text), new Error(text), Object.assign(new Error('x'), { detail: text }), { step: text, code: text }]) {
      expect(safeErrorDetail(error)).toMatch(/^error: (copy exit 12 )?unknown$/);
    }
  });

  it('takes a code only in a fixed form or from our own list', () => {
    const coded = code => safeErrorDetail({ code, message: 'x' });
    expect(coded('ghp_abcdefghijklmnopqrstuvwxyz0123456789')).toBe('error: unknown');
    expect(coded('AKIAABCDEFGHIJKLMNOP')).toBe('error: unknown');
    expect(coded('ENOSPC')).toBe('ENOSPC: no-space');
    expect(coded('ERR_CHILD_PROCESS_STDIO_MAXBUFFER')).toBe('ERR_CHILD_PROCESS_STDIO_MAXBUFFER: output-too-large');
    expect(coded('bundle-create-failed')).toBe('bundle-create-failed: unknown');
  });

  it('keeps the end of a failed command\'s stderr to recognise the cause', async () => {
    const result = await defaultExec({ file: process.execPath, args: ['-e', "process.stderr.write('zz '.repeat(3000) + 'Connection refused'); process.exit(2)"] });
    expect(safeErrorDetail({ stderr: result.stderr })).toBe('error: connection-refused');
  });
});

describe('a row and a log carry no error text', () => {
  const secret = 'ghp_abcdefghijklmnopqrstuvwxyz0123456789';

  it.each([null, 'rsync', [null], [{}, 7, { stage: secret, ms: 1 }]])('writes the row whatever the timings are (%j)', async timings => {
    const f = fixture({ remoteExec: () => ({ mode: 'not-started', terminated: true, reason: 'copy-failed', timings }) });
    expect(await runWithRemoteDecision(f)).toEqual({ handled: false });
    expect(f.endings()).toEqual([expect.objectContaining({ ending: 'local-fallback', reason: 'copy-failed', steps: [] })]);
    expect(JSON.stringify(f.endings())).not.toContain(secret);
  });

  const made = () => randomBytes(16).toString('hex');
  const forms = [
    ['quoted, with blanks', v => `API_KEY="${v} ${v}"`],
    ['lower-case name', v => `api_key=${v}`],
    ['over several lines', v => `value:\n${v}\n${v}`],
    ['cut short', v => `API_KEY="${v.slice(0, 16)}`],
  ];
  const written = f => JSON.stringify(f.endings()) + f.log.mock.calls.flat().join('');
  const REFUSING = 'remote termination unconfirmed; refusing local rerun (exit 124).';

  it.each(forms)('a throw before the run id keeps the message out of the row and the log (%s)', async (_form, text) => {
    const value = made();
    const f = fixture({ remoteExec: () => { throw new Error(text(value)); } });
    expect(await runWithRemoteDecision(f)).toEqual({ handled: true, exitCode: 124 });
    expect(f.endings()).toEqual([expect.objectContaining({ ending: 'refused-local', reason: 'executor-error (error)' })]);
    expect(f.log.mock.calls.flat().join('')).toContain(`remote failed (executor-error (error)) - ${REFUSING}`);
    expect(written(f)).not.toContain(value.slice(0, 16));
  });

  it.each(forms)('a throw after the run id keeps the message out of the row and the log (%s)', async (_form, text) => {
    const value = made();
    const f = fixture({ remoteExec: options => { options.onRun(RUN); throw new Error(text(value)); } });
    expect(await runWithRemoteDecision(f)).toEqual({ handled: false });
    expect(f.endings()).toEqual([expect.objectContaining({ ending: 'local-fallback', reason: 'executor-error (error)' })]);
    expect(f.log.mock.calls.flat().join('')).toContain('remote failed (fallback: executor-error (error)) - falling back');
    expect(written(f)).not.toContain(value.slice(0, 16));
  });

  it.each(forms)('an unconfirmed answer keeps its own reason out of the row and the log (%s)', async (_form, text) => {
    const value = made();
    const f = fixture({ remoteExec: () => ({ mode: 'unconfirmed', reason: text(value) }) });
    expect(await runWithRemoteDecision(f)).toEqual({ handled: true, exitCode: 124 });
    expect(f.endings()).toEqual([expect.objectContaining({ ending: 'refused-local', reason: 'unconfirmed remote result' })]);
    expect(f.log.mock.calls.flat().join('')).toContain(REFUSING);
    expect(written(f)).not.toContain(value.slice(0, 16));
  });

  it.each(['free', 'git-bundle-failed'])('an unconfirmed answer settled by telemetry keeps no free text (%s)', async reason => {
    const value = made();
    const f = fixture({ remoteExec: options => { options.onRun(RUN); return { mode: 'unconfirmed', reason: reason === 'free' ? value : reason, detail: value }; } });
    expect(await runWithRemoteDecision(f)).toEqual({ handled: false });
    expect(f.endings()).toEqual([expect.objectContaining({ reason: 'unconfirmed remote result', detail: 'withheld' })]);
    expect(written(f)).not.toContain(value);
  });

  it('an unconfirmed answer keeps a listed reason', async () => {
    const f = fixture({ remoteExec: () => ({ mode: 'unconfirmed', reason: 'copy-failed' }) });
    await runWithRemoteDecision(f);
    expect(f.endings()).toEqual([expect.objectContaining({ reason: 'copy-failed' })]);
  });

  it('a kill answered without confirmation logs no free reason', async () => {
    vi.useFakeTimers();
    const value = made();
    let answer;
    const f = fixture({ remoteExec: options => { options.onRun(RUN); return new Promise(resolve => { answer = resolve; }); } });
    const { pending } = await start(f);
    process.emit('SIGTERM');
    await settle(pending, 5);
    answer({ mode: 'unconfirmed', reason: value });
    expect((await settle(pending, 10)).value).toMatchObject({ exitCode: 143 });
    expect(f.log.mock.calls.flat().join('')).toContain('remote termination unconfirmed (unconfirmed remote result)');
    expect(written(f)).not.toContain(value);
  });

  it('a thrown executor error leaves its system code only', async () => {
    const f = fixture({ remoteExec: () => { throw Object.assign(new Error(`boom ${secret}`), { code: 'ECONNRESET' }); } });
    await runWithRemoteDecision(f);
    expect(f.endings()).toEqual([expect.objectContaining({ reason: 'executor-error (ECONNRESET)' })]);
    expect(JSON.stringify(f.endings())).not.toContain(secret);
  });

});

describe('the client’s own word still decides', () => {
  const REFUSES = ['git-head-unavailable', 'sibling-inventory-failed', 'bundle-credential-hit', 'bundle-credential-scan-too-large'];
  const answers = [
    ['an unconfirmed answer', reason => ({ mode: 'unconfirmed', reason })],
    ['an answer in the old fallback shape', reason => ({ mode: 'fallback', reason })],
    ['a thrown message', reason => { throw new Error(reason); }],
  ];
  const run = (answer, argv) => {
    const f = fixture({ remoteExec: options => { options.onRun(RUN); return answer(); } });
    if (argv) f.argv = argv;
    return f;
  };
  const WHOLE = ['npm', 'run', 'test:unit'];

  describe.each(answers)('%s', (_label, answer) => {
    it.each(REFUSES)('refuses a whole-suite run on %s', async reason => {
      const f = run(() => answer(reason), WHOLE);
      expect(await runWithRemoteDecision(f)).toEqual({ handled: true, exitCode: 125 });
      expect(f.endings()).toEqual([expect.objectContaining({ ending: 'refused-whole-suite' })]);
      expect(f.log.mock.calls.flat().join('')).toContain(`refusing local fallback (${reason})`);
    });
  });

  it.each(['copy-failed', 'forge-unreachable', 'forge-busy'])('counts a thrown %s as one failure', async reason => {
    const f = run(() => { throw new Error(reason); });
    expect(await runWithRemoteDecision(f)).toEqual({ handled: false });
    const health = readdirSync(f.remoteRoot).filter(name => /^health-.*\.json$/.test(name));
    expect(health.map(name => JSON.parse(readFileSync(join(f.remoteRoot, name), 'utf8')).failures)).toEqual([1]);
    expect(f.endings()).toEqual([expect.objectContaining({ reason: 'executor-error (error)' })]);
  });
});

describe('only fixed lists reach a row or a log', () => {
  const SECRET = 'error: password maple-river-secret';
  const CODE = 'EPRIVATEPASSWORD';
  const RUNS = ['copy-failed', 'git-bundle-failed'];
  const everything = f => JSON.stringify(f.endings()) + f.log.mock.calls.flat().join('');
  const failing = extra => fixture({ remoteExec: () => ({ mode: 'not-started', terminated: true, reason: 'copy-failed', ...extra }) });

  it('drops an older client\'s detail, as before', () => {
    expect(adaptLegacyRemoteResult({ mode: 'fallback', reason: 'copy-failed', detail: SECRET }))
      .toEqual({ mode: 'not-started', terminated: true, reason: 'copy-failed' });
  });

  it.each(RUNS.flatMap(reason => [SECRET, `${CODE}: unknown`, 'error: maple-river-secret', 'error: password exit 1 unknown'].map(detail => [reason, detail])))(
    '%s withholds a detail that is not from the lists: %s', async (reason, detail) => {
      const f = fixture({ remoteExec: () => ({ mode: 'not-started', terminated: true, reason, detail }) });
      await runWithRemoteDecision(f);
      expect(everything(f)).not.toContain(detail);
      expect(f.endings()).toEqual([expect.objectContaining({ detail: 'withheld' })]);
    });

  it.each([[SECRET, 'withheld'], ['error: copy exit 23 no-space', 'error: copy exit 23 no-space']])(
    'a run that may still be going keeps only a listed detail: %s', async (detail, kept) => {
      const f = fixture({ remoteExec: () => ({ mode: 'uncertain', terminated: false, reason: 'unknown-reason', detail }) });
      expect(await runWithRemoteDecision(f)).toEqual({ handled: true, exitCode: 124 });
      expect(f.endings()).toEqual([expect.objectContaining({ ending: 'refused-local', detail: kept })]);
      if (detail === SECRET) expect(everything(f)).not.toContain(detail);
    });

  it.each(['error: copy exit 23 no-space', 'bundle-create-failed: git bundle exit 128 unknown', 'ENOSPC: no-space', 'bundle-copy-failed'])(
    'keeps our own detail: %s', async detail => {
      const f = failing({ detail });
      await runWithRemoteDecision(f);
      expect(f.endings()).toEqual([expect.objectContaining({ detail })]);
    });

  it('takes an error code only from the fixed list', async () => {
    expect(safeErrorDetail({ code: CODE, message: 'x' })).toBe('error: unknown');
    expect(safeErrorDetail({ code: 'ERR_PRIVATE_PASSWORD', message: 'x' })).toBe('error: unknown');
    expect(safeErrorDetail({ code: 'ERR_STREAM_PREMATURE_CLOSE', message: 'x' })).toBe('ERR_STREAM_PREMATURE_CLOSE: unknown');
    const thrown = fixture({ remoteExec: () => { throw Object.assign(new Error('x'), { code: CODE }); } });
    await runWithRemoteDecision(thrown);
    expect(JSON.stringify(thrown.endings())).not.toContain(CODE);
    const unreadable = fixture({ remoteExec: () => ({ mode: 'not-started', terminated: true, reason: `remote client override: clientPath unreadable: ${CODE}` }) });
    await runWithRemoteDecision(unreadable);
    expect(unreadable.endings()[0].reason).toBe('remote client override: clientPath unreadable: error');
  });

  it('takes a timing step only by a name our code uses', async () => {
    const f = failing({ timings: [{ stage: 'password-maple-river-secret', ms: 1 }, { stage: 'rsync', ms: 2 }] });
    await runWithRemoteDecision(f);
    expect(f.endings()).toEqual([expect.objectContaining({ steps: [{ stage: 'rsync', ms: 2 }], step: 'rsync' })]);
  });

  it('keeps a run id only once the marker has accepted it', async () => {
    const f = fixture({ remoteExec: options => { options.onRun(CODE); return lost; } });
    await runWithRemoteDecision(f);
    expect(f.endings()).toEqual([expect.objectContaining({ receiptId: null })]);
    expect(JSON.stringify(f.endings())).not.toContain(CODE);
  });

  it('bounds the added fields', async () => {
    const f = fixture({ remoteExec: () => ({ mode: 'remote', code: 0, run: CODE.repeat(500),
      timings: Array.from({ length: 50 }, (_, ms) => ({ stage: 'rsync', ms })) }) });
    await runWithRemoteDecision(f);
    const [row] = f.endings();
    expect(row.steps).toHaveLength(20);
    expect(row.steps.at(-1)).toEqual({ stage: 'rsync', ms: 49 });
    expect(row.receiptId).toBeNull();
  });
});

describe('the cause of copy-failed', () => {
  it('never carries a value from stderr', async () => {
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
    expect(result.detail).toBe('error: copy exit 12 unknown');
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
    expect(result.detail).toBe('error: copy exit 23 no-space');
    expect(result.detail).not.toContain('hunter2');
    expect(result.detail).not.toContain(token);
  });
});
