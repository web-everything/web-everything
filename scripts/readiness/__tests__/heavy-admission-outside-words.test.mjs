// @vitest-environment node
// What another component says is printed, saved or returned only as a word or a file name this code accepts.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';
import { runWithRemoteDecision, resolveAdmissionPolicy, resolveRemoteClient, resolveRunClientOverride } from '../heavy-admission.mjs';
import { checkRemoteHealth, peekRemoteBreaker, remoteHealthFile } from '../forge-remote-health.mjs';
import { easternTimestamp } from '../forge-exec-run.mjs';

const roots = [];
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
const temp = () => { const root = mkdtempSync(join(tmpdir(), 'outside-words-')); roots.push(root); return root; };

const RUN = 'r-' + 'c'.repeat(32);
// Made at run time. Letters and digits only, so it has the form a saved trigger name may take.
const made = () => `ZqMark${randomBytes(4).toString('hex')}`;
const WHOLE = ['npm', 'run', 'test:unit'];

function fixture(remoteExec, extra = {}) {
  const root = temp();
  let dispatched = false;
  const f = {
    argv: ['npm', 'run', 'test:unit', '--', 'a.test.mjs'], cwd: join(root, 'lane-1'), env: {}, lockRoot: join(root, 'heavy'),
    policy: resolveAdmissionPolicy({ platform: { remote: { enabled: true, mode: 'always', busyWaitMs: 0 } } }),
    loadPerCore: () => 0, log: vi.fn(), targetExec: async () => ({ code: 0 }),
    readTelemetry: vi.fn(async () => {
      if (dispatched) vi.setSystemTime(Date.now() + 1); // a sample strictly after the question was asked
      return { sampledAtET: easternTimestamp(Date.now()), cores: 8, loadPerCore: 0.1, memFreePct: 90, activeRuns: 0, activeRunIds: [],
        recent: dispatched ? [{ runId: RUN, startedAtET: new Date(Date.now() - 1000).toISOString(), code: 0 }] : [] };
    }),
    remoteExec: vi.fn(async options => { dispatched = true; options.onRun(RUN); return remoteExec(options); }),
    ...extra,
  };
  f.remoteRoot = join(root, 'remote');
  f.rows = name => existsSync(join(f.lockRoot, name))
    ? readFileSync(join(f.lockRoot, name), 'utf8').trim().split('\n').map(JSON.parse) : [];
  f.fallbacks = () => f.rows('remote-fallbacks.jsonl');
  f.ending = () => f.fallbacks().filter(row => row.ending);
  f.printed = () => f.log.mock.calls.flat().join('');
  f.failures = () => readdirSync(f.remoteRoot).filter(name => /^health-.*\.json$/.test(name))
    .map(name => JSON.parse(readFileSync(join(f.remoteRoot, name), 'utf8')).failures);
  f.everything = outcome => f.printed() + JSON.stringify([outcome, f.fallbacks(), f.rows('remote-runs.jsonl')]);
  return f;
}

/** A run killed while the remote call is pending; `answer` arrives during the cancel wait. */
async function killed(answer) {
  vi.useFakeTimers();
  let reply;
  const f = fixture(() => new Promise(resolve => { reply = resolve; }));
  const pending = runWithRemoteDecision(f);
  await vi.waitFor(() => expect(f.remoteExec).toHaveBeenCalled(), { timeout: 4000, interval: 5 });
  process.emit('SIGTERM');
  await vi.advanceTimersByTimeAsync(5);
  reply(answer);
  await vi.advanceTimersByTimeAsync(10);
  return { f, outcome: await pending };
}

describe('each place an outside word can arrive', () => {
  it('a cancel answer with an unlisted mode and no reason is logged as unknown', async () => {
    const mark = made();
    const { f, outcome } = await killed({ mode: mark });
    expect(f.printed()).toContain('remote termination unconfirmed (unknown)');
    expect(f.everything(outcome)).not.toContain(mark);
  });

  it.each(['not-started', 'cancelled'])('a confirmed %s answer keeps its reason and detail out', async mode => {
    const mark = made();
    const f = fixture(() => ({ mode, terminated: true, reason: `${mark} reason`, detail: `${mark} detail` }));
    const outcome = await runWithRemoteDecision(f);
    expect(f.ending()).toEqual([expect.objectContaining({ reason: 'unknown', detail: 'withheld' })]);
    expect(f.everything(outcome)).not.toContain(mark);
  });

  const state = trigger => JSON.stringify({ v: 1, lastReadAt: null, telemetry: null, failures: 0, backoffUntil: Date.now() + 60000, trigger });

  it('a saved trigger name this code never writes is reported as unknown', async () => {
    const mark = made(), root = temp();
    writeFileSync(remoteHealthFile(root, 'mesa-01'), state(mark));
    expect(peekRemoteBreaker({ root, host: 'mesa-01' })).toEqual({ open: true, reason: 'backoff-unknown' });
    expect(await checkRemoteHealth({ root, host: 'mesa-01', settings: { backoffMs: 1000 }, ping: async () => false }))
      .toEqual({ ok: false, reason: 'backoff-unknown' });
  });

  it('a state file that cannot be moved aside reports fixed words only', async () => {
    const mark = made(), root = temp();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.parse('2026-10-29T12:00:00.000Z'));
    const file = remoteHealthFile(root, 'forge');
    writeFileSync(file, `${mark} is not JSON`);
    const blocker = `${file}.invalid-${new Date().toISOString()}`;
    mkdirSync(blocker);
    writeFileSync(join(blocker, 'kept'), 'x');
    const result = await checkRemoteHealth({ root, settings: { backoffMs: 1000 }, readTelemetry: async () => null });
    expect(result).toEqual({ ok: false, reason: 'remote-health-unreadable', detail: expect.stringMatching(/^not readable; quarantine failed: [A-Z]+$/) });
  });

  it('a thrown whole-suite refusal keeps its own word in the saved row', async () => {
    const f = fixture(() => { throw new Error('git-head-unavailable'); }, { argv: WHOLE });
    expect(await runWithRemoteDecision(f)).toEqual({ handled: true, exitCode: 125 });
    expect(f.ending()).toEqual([expect.objectContaining({ ending: 'refused-whole-suite', reason: 'git-head-unavailable' })]);
  });

  it.each(['clientPath', 'per-run override'])('an unreadable %s gives an error code, never a message', kind => {
    const mark = made();
    const fs = { realpathSync: () => { throw new Error(mark); } };
    const answer = kind === 'clientPath'
      ? resolveRemoteClient({ clientPath: '/x/remote-exec.mjs', fs })
      : resolveRunClientOverride({ overridePath: '/x/remote-exec.mjs', fs });
    expect(answer).toEqual({ reason: `${kind} unreadable: error` });
  });
});

it('a marker sent through every outside field of an unfinished run reaches no output, row or returned value', async () => {
  const mark = made();
  const every = extra => options => {
    options.onWarning(mark, mark);
    return { mode: mark, terminated: true, reason: mark, detail: mark, receiptId: mark, run: mark,
      timings: [{ stage: mark, ms: mark }], ...extra };
  };
  const throws = options => { options.onWarning(mark, mark); throw Object.assign(new Error(mark), { code: mark, detail: mark }); };
  const clients = [every({}), every({ mode: 'not-started' }), every({ mode: 'cancelled' }), every({ terminated: false }), throws];
  for (const client of clients) {
    const f = fixture(client);
    const outcome = await runWithRemoteDecision(f);
    expect(f.everything(outcome)).not.toContain(mark);
  }
  const f = fixture(() => { throw new Error('unused'); });
  const host = 'mesa-01';
  mkdirSync(f.remoteRoot, { recursive: true });
  writeFileSync(remoteHealthFile(f.remoteRoot, host), JSON.stringify({ v: 1, lastReadAt: null, telemetry: null, failures: 0,
    backoffUntil: Date.now() + 60000, trigger: mark }));
  const outcome = await runWithRemoteDecision(f);
  expect(f.printed()).toContain('backoff-unknown');
  expect(f.everything(outcome)).not.toContain(mark);
});

describe('a file name is kept only from the built-in client\'s own refusal', () => {
  const refusal = (reason, detail) => () => ({ mode: 'not-started', terminated: true, reason, detail });
  const saved = async (reason, detail, extra) => {
    const f = fixture(refusal(reason, detail), extra);
    await runWithRemoteDecision(f);
    return f.ending()[0].detail;
  };

  it.each([
    ['excluded-source-file', 'docs/a note.md: some-rule-name', 'docs/a note.md'],
    ['bundle-credential-hit', 'src/b.mjs: some-finding', 'src/b.mjs'],
    ['unshipped-scan-file', 'scripts/missing.mjs', 'scripts/missing.mjs'],
    ['dirty', 'scripts/changed.mjs', 'scripts/changed.mjs'],
    ['sibling-inventory-failed', 'frontierui/src/c.ts cause=check:sample', 'frontierui/src/c.ts cause=check:sample'],
    ['command-not-allowed', 'curl', 'curl'],
  ])('%s', async (reason, detail, kept) => {
    expect(await saved(reason, detail)).toBe(kept);
  });

  // The three reasons whose detail is `name: rule`. A rule may hold a word of any form.
  const warned = async detail => {
    const f = fixture(options => {
      options.onWarning('credential-warn', detail);
      return { mode: 'not-started', terminated: true, reason: 'forge-busy' };
    });
    const outcome = await runWithRemoteDecision(f);
    return { f, outcome, detail: f.fallbacks().find(row => row.reason === 'credential-warn').detail };
  };
  const refused = async (reason, detail) => {
    const f = fixture(refusal(reason, detail));
    const outcome = await runWithRemoteDecision(f);
    return { f, outcome, detail: f.ending()[0].detail };
  };
  const senders = [
    ['warning', warned],
    ['bundle-credential-hit', detail => refused('bundle-credential-hit', detail)],
    ['excluded-source-file', detail => refused('excluded-source-file', detail)],
  ];
  const fields = [
    ['capital letters', 'SAMPLEFIELD'], ['underscores', 'sample_field'], ['camel case', 'sampleFieldName'],
    ['dots', 'my.sample.name'], ['blanks and a colon', 'Sample Field: door 42'], ['lines', 'sample\nfield'],
  ];

  describe.each(senders)('%s: the name only, never the rule', (_sender, send) => {
    it.each(fields)('a rule with %s', async (_form, field) => {
      const sent = await send(`docs/notes.md: some-rule-${field}`);
      expect(sent.detail).toBe('docs/notes.md');
      expect(sent.f.everything(sent.outcome)).not.toContain(field);
    });

    it('a made-up marker behind the name', async () => {
      const mark = made();
      const sent = await send(`docs/notes.md: some-rule-${mark}`);
      expect(sent.detail).toBe('docs/notes.md');
      expect(sent.f.everything(sent.outcome)).not.toContain(mark);
    });
  });

  it.each(['dirty', 'untracked', 'oversize'])('%s: a name that holds a colon and a blank stays whole', async reason => {
    expect(await saved(reason, 'docs/plan: draft')).toBe('docs/plan: draft');
  });

  it.each([
    ['an absolute path', '/etc/sample'], ['a path out of the checkout', 'a/../../sample'],
    ['two lines', 'a.mjs\nsecond line'], ['a long text', `${'a'.repeat(201)}.mjs`], ['a value that is not text', { text: 'a.mjs' }],
  ])('%s is withheld', async (_name, detail) => {
    expect(await saved('dirty', detail)).toBe('withheld');
  });

  it('an output line is not a file name', async () => {
    expect(await saved('incomplete-standards-inputs', 'standards: skipped input')).toBe('withheld');
  });

  it('another client\'s file name is withheld', async () => {
    expect(await saved('dirty', 'scripts/changed.mjs', { remoteClientOverride: '/x/remote-exec.mjs' })).toBe('withheld');
  });

  it.each([[undefined, 'notes.md'], ['/x/remote-exec.mjs', 'withheld']])('a warning row (other client: %s)', async (override, kept) => {
    const f = fixture(options => {
      options.onWarning('credential-warn', 'notes.md: some-finding');
      return { mode: 'not-started', terminated: true, reason: 'forge-busy' };
    }, override ? { remoteClientOverride: override } : {});
    await runWithRemoteDecision(f);
    expect(f.fallbacks().filter(row => !row.ending)).toEqual([expect.objectContaining({ reason: 'credential-warn', detail: kept })]);
  });
});

describe('decisions and listed words are as before', () => {
  const answer = (mode, reason, terminated) => () => ({ mode, reason, ...(terminated === undefined ? {} : { terminated }) });
  const thrown = message => () => { throw new Error(message); };
  const local = { handled: false }, held = { handled: true, exitCode: 124 }, refused = { handled: true, exitCode: 125 };
  // [client, argv, outcome, ending, counted failures]
  it.each([
    ['ran', () => ({ mode: 'remote', code: 3 }), undefined, { handled: true, exitCode: 3 }, 'remote', 0],
    ['not started, listed', answer('not-started', 'forge-runner-too-old', true), undefined, local, 'local-fallback', 0],
    ['not started, unlisted', answer('not-started', 'something-else', true), undefined, local, 'local-fallback', 0],
    ['not started, copy failed', answer('not-started', 'copy-failed', true), undefined, local, 'local-fallback', 1],
    ['cancelled, unreachable', answer('cancelled', 'forge-unreachable', true), undefined, local, 'local-fallback', 1],
    ['unconfirmed, settled', answer('unconfirmed', 'ambiguous-result'), undefined, local, 'local-fallback', 0],
    ['thrown, settled', thrown('copy-failed'), undefined, local, 'local-fallback', 1],
    ['thrown unlisted, settled', thrown('something else'), undefined, local, 'local-fallback', 0],
    ['not started, whole suite', answer('not-started', 'git-head-unavailable', true), WHOLE, refused, 'refused-whole-suite', 0],
    ['thrown, whole suite', thrown('bundle-credential-hit'), WHOLE, refused, 'refused-whole-suite', 0],
  ])('%s', async (_name, client, argv, outcome, ending, failures) => {
    const f = fixture(client, argv ? { argv } : {});
    expect(await runWithRemoteDecision(f)).toMatchObject(outcome);
    expect([...f.fallbacks(), ...f.rows('remote-runs.jsonl')].filter(row => row.ending).map(row => row.ending)).toEqual([ending]);
    expect(f.failures()).toEqual([failures]);
  });

  it('a run that does not finish is still held', async () => {
    vi.useFakeTimers();
    const running = async () => ({ sampledAtET: easternTimestamp(Date.now()), cores: 8, loadPerCore: 0.1, memFreePct: 90,
      activeRuns: 1, activeRunIds: [RUN], recent: [] });
    const f = fixture(() => ({ mode: 'uncertain' }), { env: { WE_HEAVY_CONFIRM_WAIT_MS: '0' }, readTelemetry: running });
    vi.useRealTimers();
    expect(await runWithRemoteDecision(f)).toEqual(held);
  });

  it.each([
    'command-not-allowed', 'invalid-parameters', 'invalid-target', 'invalid-slot-units', 'invalid-diff-coverage-base', 'invalid-scan-files',
    'forge-unreachable', 'copy-failed', 'snapshot-staging-failed', 'forge-busy', 'forge-busy-after-wait', 'forge-runner-too-old',
    'bundle-local', 'bundle-main-stale', 'bundle-credential-hit', 'bundle-credential-scan-too-large', 'git-bundle-failed',
    'git-head-unavailable', 'diff-coverage-base-unavailable', 'coverage-report-not-portable', 'coverage-local', 'unbound-worktree',
    'sibling-inventory-failed', 'sibling-missing', 'sibling-not-git', 'sibling-dirty', 'sibling-unsafe', 'unsupported-sibling-dependency',
    'excluded-source-file', 'ignored-test-file', 'unshipped-test-file', 'unshipped-scan-file', 'unshipped-symlink', 'head-symlink-changed',
    'manifest-worktree-mismatch', 'manifest-walk-limit', 'untracked', 'dirty', 'oversize', 'total-oversize', 'binary-type', 'mode',
    'gitlink-unsupported', 'forge-rejected:snapshot-rejected', 'incomplete-standards-inputs', 'guard-report-unavailable', 'client-signal',
    'ambiguous-result', 'remote-timeout', 'ENOENT', 'remote client override: clientPath is inside a lane pool',
    'remote client override: tracked manifest requires built-in client', 'remote client override: clientPath unreadable: ENOENT',
  ])('the listed word %s is saved unchanged', async reason => {
    const f = fixture(() => ({ mode: 'not-started', terminated: true, reason }));
    await runWithRemoteDecision(f);
    expect(f.ending()).toEqual([expect.objectContaining({ reason })]);
  });
});
