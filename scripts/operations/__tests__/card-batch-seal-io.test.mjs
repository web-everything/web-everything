// @vitest-environment node
/** Batch IO ordering, refusal and durable retry boundaries using injected transports. */
import { afterEach, expect, it, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { publishBatch, sealDueBatches, HOLD_LABEL, VERIFY_UNRUN_CAP, resolveAdoptDescendantHead } from '../card-batch-seal-io.mjs';
import { loadCardBatchPolicy } from '../../lib/card-batch-policy.mjs';
import { resolveVerifyRetryMinutes } from '../../lib/card-batch-settings.mjs';
import { admissionLockRoot, admissionStatus, tryAcquireSlot } from '../../readiness/heavy-admission.mjs';
const dirs = [];

it.each(['OPEN', 'merged', {}, true, '', null, 'MERGED', 'CLOSED'])(
  'scan validates terminal evidence and aggregates invalid archives without blocking active batches: %j', async terminalPrState => {
    const dir = mkdtempSync(join(tmpdir(), 'scan-terminal-enum-')); dirs.push(dir);
    const sealed = join(dir, 'sealed'); mkdirSync(sealed);
    const archive = join(sealed, 'org-repo-1-prevention.json');
    const activePath = join(dir, 'org-repo-prevention.json');
    const state = { kind: 'prevention', batchRef: 'lane/card-batch-prevention-1', seq: 1,
      pr: 9, openedAt: 1000, sealedAt: 2000, seal: { step: 'remove-hold' }, members: [] };
    writeFileSync(archive, JSON.stringify({ ...state, terminalPrState }));
    writeFileSync(activePath, JSON.stringify({ ...state, seq: 2, batchRef: 'lane/card-batch-prevention-2' }));
    const before = readFileSync(archive);
    const spawn = vi.fn(() => ({ once(event, cb) { if (event === 'spawn') queueMicrotask(cb); }, unref() {} }));
    const readHeavyQueue = vi.fn(() => { throw new Error('unexpected capacity read'); });
    const policy = Object.fromEntries(['prevention', 'filing', 'prepare'].map(kind => [kind,
      { enabled: true, maxCards: 10, maxAgeMinutes: 120, highPriorityBypass: true }]));
    const result = sealDueBatches({ now: 3000, stateDir: dir, policy, spawn, readHeavyQueue });
    if (terminalPrState === 'MERGED' || terminalPrState === 'CLOSED') {
      expect(await result).toEqual([activePath]);
    } else {
      await expect(result).rejects.toMatchObject({ message: expect.stringContaining('terminal-state-invalid'),
        launched: [activePath] });
    }
    expect(spawn).toHaveBeenCalledOnce();
    expect(spawn.mock.calls[0][1]).toContain(`--state=${activePath}`);
    expect(readHeavyQueue).not.toHaveBeenCalled();
    expect(readFileSync(archive)).toEqual(before);
  },
);

it.each(['MERGED', 'CLOSED'])('publishBatch refuses a retired %s archive before external calls or writes', async terminalPrState => {
  const dir = mkdtempSync(join(tmpdir(), 'publish-terminal-')); dirs.push(dir);
  const sealed = join(dir, 'sealed'); mkdirSync(sealed);
  const statePath = join(sealed, 'org-repo-1-prevention.json');
  writeFileSync(statePath, JSON.stringify({ kind: 'prevention', repo: 'org/repo',
    batchRef: 'lane/card-batch-prevention-1', seq: 1, headSha: 'a'.repeat(40), pr: 9,
    openedAt: 1000, sealedAt: 2000, seal: { step: 'remove-hold' }, terminalPrState,
    restoreProtection: true, members: [] }));
  const before = readFileSync(statePath);
  const exec = vi.fn(() => { throw new Error('unexpected external call'); });
  const gh = vi.fn(() => { throw new Error('unexpected GitHub call'); });
  const policy = Object.fromEntries(['prevention', 'filing', 'prepare'].map(kind => [kind,
    { enabled: true, maxCards: 10, maxAgeMinutes: 120, highPriorityBypass: true }]));
  expect(await publishBatch({ statePath, laneDir: dir }, { root: dir, reference: dir, stateDir: dir,
    exec, gh, clock: () => 3000, remote: 'fixture-origin', env: {}, policy }))
    .toEqual({ action: 'refuse', reason: 'batch-terminal' });
  expect(exec).not.toHaveBeenCalled();
  expect(gh).not.toHaveBeenCalled();
  expect(readFileSync(statePath)).toEqual(before);
  expect(existsSync(`${statePath}.lock`)).toBe(false);
});

it.each(['no pause', 'future pause', 'past pause, full capacity', 'unmarked control'])(
  'a terminal archive is never relaunched, whatever the pause or capacity: %s', async variant => {
    const dir = mkdtempSync(join(tmpdir(), 'terminal-archive-')); dirs.push(dir);
    const sealed = join(dir, 'sealed'); mkdirSync(sealed);
    const path = join(sealed, 'org-repo-1-prevention.json');
    const now = Date.parse('2026-12-03T12:00:00Z');
    writeFileSync(path, JSON.stringify({ kind: 'prevention', batchRef: 'lane/card-batch-prevention-1',
      seq: 1, pr: 9, openedAt: now - 120_000, sealedAt: now - 60_000, seal: { step: 'remove-hold' },
      members: [], ...(variant === 'unmarked control' ? {} : { terminalPrState: 'CLOSED' }),
      ...(variant.includes('pause') && variant !== 'no pause'
        ? { verifyRetryAfter: new Date(now + (variant === 'future pause' ? 60_000 : -1)).toISOString() } : {}) }));
    const spawn = vi.fn(() => ({ once(event, cb) { if (event === 'spawn') queueMicrotask(cb); }, unref() {} }));
    const readHeavyQueue = vi.fn(async () => ({ freeCount: 0 }));
    expect(await sealDueBatches({ now, stateDir: dir, policy: loadCardBatchPolicy(), spawn, readHeavyQueue }))
      .toEqual(variant === 'unmarked control' ? [path] : []);
    expect(spawn).toHaveBeenCalledTimes(variant === 'unmarked control' ? 1 : 0);
    expect(readHeavyQueue).not.toHaveBeenCalled();
  },
);
afterEach(() => vi.unstubAllEnvs());
afterEach(() => dirs.splice(0).forEach(dir => rmSync(dir, { recursive: true, force: true })));
function fixture({ maxCards = 2, red = false, descendant = false, descendantMessages = 'Repair CI\n',
  descendantChanges = ':100644 100644 abc def M\0backlog/123-card.md\0' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'batch-seal-')); dirs.push(dir);
  const statePath = join(dir, 'org-repo-prevention.json');
  const state = { batchRef: 'lane/card-batch-prevention-1', seq: 1, headSha: 'a'.repeat(40), openedAt: 0,
    members: [{ cardId: '123', source: { repo: 'org/repo', pr: 42 } }] };
  writeFileSync(statePath, JSON.stringify(state));
  mkdirSync(join(dir, '.git'));
  const calls = []; let draft = true;
  const exec = vi.fn((cmd, args) => {
    calls.push([cmd, ...args]);
    if (args[0] === 'ls-remote') return state.headSha + '\tref';
    if (args[0] === 'merge-base' && !descendant) throw Object.assign(new Error('not an ancestor'), { status: 1 });
    if (args[0] === 'log') return args.includes('--raw') ? descendantChanges : descendantMessages;
    if (args[0] === 'rev-parse') return args[1] === '--absolute-git-dir' ? join(dir, '.git') : state.headSha;
    if (args[1] === 'acquire') return JSON.stringify({ path: dir, lane: 3, holder: 'holder' });
    if (args[1] === 'verify') {
      if (!red) writeFileSync(join(dir, '.git/.lane-verify'), JSON.stringify({ sha: state.headSha, status: 'green' }));
      return JSON.stringify({ verdict: { ok: !red, blocking: ['red'] } });
    }
    if (args[1] === 'open-pr') return JSON.stringify({ findings: { submit: { effects: [{ result: { outcome: 'opened', pr: 9 } }] } } });
    if (args[1] === 'view') return JSON.stringify({ isDraft: draft });
    if (args[1] === 'ready') draft = false;
    if (args.includes('--undo')) draft = true;
    return '';
  });
  const policy = loadCardBatchPolicy({ prevention: { maxCards, maxAgeMinutes: 1 } });
  return { dir, statePath, state, calls, exec, input: { statePath, laneDir: dir },
    opts: { exec, clock: () => 1000, policy, env: {} }, read: () => { const saved = JSON.parse(readFileSync(statePath, 'utf8')); return saved.lastSealedState ? JSON.parse(readFileSync(saved.lastSealedState, 'utf8')) : saved; } };
}
it('opens through park then immediately holds, and refreshes the body on later publication', async () => {
  const f = fixture();
  await publishBatch(f.input, f.opts);
  const index = f.calls.findIndex(call => call.includes('open-pr'));
  expect(f.calls[index]).toContain('--mode=park');
  // The held draft opens before any verify; pr-land's marker requirement is waived for it (live: refused `unverified`).
  const openOptions = f.exec.mock.calls.find(([, args]) => args[1] === 'open-pr')[2];
  expect(openOptions.env.WE_REQUIRE_VERIFIED).toBe('0');
  expect(f.calls[index + 1]).toEqual(['gh', 'pr', 'edit', '9', '--repo', 'org/repo', '--add-label', HOLD_LABEL]);
  expect(f.calls.some(call => call.includes('create'))).toBe(false);
  await publishBatch(f.input, f.opts);
  expect(f.calls.at(-1)).toContain('--body-file');
});
it('a remembered seal lane now leased by someone else falls back to any lane (live: lane-2 taken by a fix worker)', async () => {
  const f = fixture();
  writeFileSync(f.statePath, JSON.stringify({ ...f.state, sealLane: 2 }));
  const exec = vi.fn((cmd, args, options) => {
    if (args[1] === 'acquire' && args.includes('--lane=2')) throw new Error('lane-2 is leased by fix-4717');
    return f.exec(cmd, args, options);
  });
  await publishBatch(f.input, { ...f.opts, exec });
  const acquires = exec.mock.calls.filter(([, a]) => a[1] === 'acquire').map(([, a]) => a.some(x => x.startsWith('--lane=')));
  expect(acquires).toEqual([true, false]);
  expect(f.read().pr).toBe(9);
});
it('the sealing label-on-green keeps the verify requirement (no waiver)', async () => {
  const f = fixture({ maxCards: 1 });
  expect((await publishBatch(f.input, f.opts)).action).toBe('sealed');
  const [, args, options] = f.exec.mock.calls.find(([, a]) => a[1] === 'open-pr' && a.includes('--mode=label-on-green'));
  expect(args).toContain('--requireVerified=true');
  expect(options.env?.WE_REQUIRE_VERIFIED).toBeUndefined();
});
it('refuses a live admission lease without commands', async () => {
  const f = fixture(); writeFileSync(f.statePath + '.lock', JSON.stringify({ token: 'other', expiresAt: 9000 }));
  expect(await publishBatch(f.input, f.opts)).toEqual({ action: 'refuse', reason: 'lease-held' });
  expect(f.exec).not.toHaveBeenCalled();
});
it('refuses a non-descendant remote head before any publishing', async () => {
  const f = fixture(); f.state.headSha = 'b'.repeat(40);
  expect(await publishBatch(f.input, f.opts)).toEqual({ action: 'refuse', reason: 'head-mismatch' });
  expect(f.read().headSha).toBe('a'.repeat(40));
  expect(f.read().adoptedHeads).toBeUndefined();
  expect(f.calls.some(call => call.includes('open-pr'))).toBe(false);
});
it('adopts a descendant remote head, journals it and verifies the new head before ready', async () => {
  const f = fixture({ maxCards: 1, descendant: true });
  const from = f.state.headSha;
  const previous = { from: 'older', to: from, at: 'earlier' };
  writeFileSync(f.statePath, JSON.stringify({ ...f.state, adoptedHeads: [previous],
    verificationMarker: { sha: from, status: 'green' } }));
  f.state.headSha = 'b'.repeat(40);
  const exec = vi.fn((cmd, args, options) => {
    if (args[1] === 'acquire') {
      expect(f.read().headSha).toBe(f.state.headSha);
      expect(f.read().verificationMarker).toBeUndefined();
    }
    return f.exec(cmd, args, options);
  });
  const log = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  try {
    expect((await publishBatch(f.input, { ...f.opts, exec, remote: 'upstream' })).action).toBe('sealed');
    expect(f.read()).toMatchObject({ headSha: f.state.headSha, members: f.state.members,
      adoptedHeads: [previous, { from, to: f.state.headSha, at: new Date(1000).toISOString() }],
      verificationMarker: { sha: f.state.headSha, status: 'green' } });
    expect(exec.mock.calls.slice(0, 6).map(([, args]) => args)).toEqual([
      ['ls-remote', '--refs', 'upstream', `refs/heads/${f.state.batchRef}`],
      ['fetch', '--no-tags', 'upstream', `refs/heads/${f.state.batchRef}`],
      ['merge-base', '--is-ancestor', from, f.state.headSha],
      ['log', '--format=%B', `${from}..${f.state.headSha}`],
      ['log', '--format=', '--raw', '-z', '--no-renames', '--diff-merges=separate', `${from}..${f.state.headSha}`],
      ['ls-remote', '--refs', 'upstream', `refs/heads/${f.state.batchRef}`],
    ]);
    expect(exec.mock.calls.slice(0, 6).every(([, , options]) => options.cwd === f.dir)).toBe(true);
    expect(f.calls.findIndex(call => call.includes('verify'))).toBeLessThan(f.calls.findIndex(call => call.includes('ready')));
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(expect.stringContaining(`${f.state.batchRef}: ${from}→${f.state.headSha}`));
  } finally { log.mockRestore(); }
});
it('refuses a descendant range containing a coordinator commit without adopting or publishing', async () => {
  const f = fixture({ descendant: true,
    descendantMessages: 'Repair CI\n\nAdmit card 456\n\nCard-Batch: {"cardId":"456"}\n\nAnother repair\n' });
  const recorded = readFileSync(f.statePath, 'utf8');
  const from = f.state.headSha;
  f.state.headSha = 'b'.repeat(40);
  expect(await publishBatch(f.input, f.opts)).toEqual({ action: 'refuse', reason: 'head-mismatch' });
  expect(readFileSync(f.statePath, 'utf8')).toBe(recorded);
  expect(f.read().adoptedHeads).toBeUndefined();
  expect(f.calls).toEqual([
    ['git', 'ls-remote', '--refs', 'origin', `refs/heads/${f.state.batchRef}`],
    ['git', 'fetch', '--no-tags', 'origin', `refs/heads/${f.state.batchRef}`],
    ['git', 'merge-base', '--is-ancestor', from, f.state.headSha],
    ['git', 'log', '--format=%B', `${from}..${f.state.headSha}`],
    ['git', 'ls-remote', '--refs', 'origin', `refs/heads/${f.state.batchRef}`],
  ]);
  expect(f.exec.mock.calls.every(([, , options]) => options.cwd === f.dir)).toBe(true);
});
it('refuses a descendant remote head when adoption is off', async () => {
  const f = fixture({ descendant: true });
  f.state.headSha = 'b'.repeat(40);
  expect(await publishBatch(f.input, { ...f.opts, env: { WE_CARD_BATCH_ADOPT_DESCENDANT_HEAD: 'off' } }))
    .toEqual({ action: 'refuse', reason: 'head-mismatch' });
  expect(f.read().headSha).toBe('a'.repeat(40));
  expect(f.calls.every(call => call.includes('ls-remote'))).toBe(true);
});
it('records red verification and leaves the PR draft and held, including retries', async () => {
  const f = fixture({ maxCards: 1, red: true });
  expect((await publishBatch(f.input, f.opts)).action).toBe('held');
  expect(f.read().sealFailure.reason).toContain('red');
  await publishBatch(f.input, f.opts);
  expect(f.calls.some(call => call.includes('--remove-label') || call.includes('ready') || call.includes('--mode=label-on-green'))).toBe(false);
  expect(f.calls.filter(call => call.includes('verify'))).toHaveLength(1);
  expect(f.calls.some(call => call.includes('release'))).toBe(true);
});
it.each(['open-draft', 'record-sealed', 'verify', 'remove-hold', 'ready', 'label-on-green'])('resumes after %s', async crashAt => {
  const f = fixture({ maxCards: 1 });
  await expect(publishBatch(f.input, { ...f.opts, crashAt })).rejects.toThrow('crash');
  expect((await publishBatch(f.input, f.opts)).action).toBe('sealed');
  expect(f.read().seal.step).toBe('label-on-green');
  expect(f.calls.filter(call => call.includes('verify'))).toHaveLength(1);
  expect(f.calls.filter(call => call.includes('ready'))).toHaveLength(1);
  expect(f.calls.filter(call => call.includes('--mode=label-on-green'))).toHaveLength(1);
});
it('age jobs are detached, unrefed and never awaited; unfinished seals are retried', async () => {
  const f = fixture(); const child = { once: vi.fn((event, callback) => { if (event === 'spawn') queueMicrotask(callback); }), unref: vi.fn(), then: () => { throw Error('awaited'); } };
  const spawn = vi.fn(() => child);
  expect(await sealDueBatches({ now: 60000, stateDir: f.dir, policy: f.opts.policy, spawn })).toEqual([f.statePath]);
  expect(spawn.mock.calls[0][2]).toMatchObject({ detached: true, stdio: 'ignore' });
  expect(child.unref).toHaveBeenCalledOnce();
  writeFileSync(f.statePath, JSON.stringify({ ...f.state, sealedAt: 500, seal: { step: 'verify' } }));
  expect(await sealDueBatches({ now: 1000, stateDir: f.dir, policy: f.opts.policy, spawn })).toEqual([f.statePath]);
});
it('rechecks the remote after verification and refuses drift without releasing the hold', async () => {
  const f = fixture({ maxCards: 1 });
  const original = f.exec;
  const exec = (cmd, args, options) => {
    const result = original(cmd, args, options);
    if (args[1] === 'verify') f.state.headSha = 'b'.repeat(40);
    return result;
  };
  expect(await publishBatch(f.input, { ...f.opts, exec })).toEqual({ action: 'refuse', reason: 'head-mismatch' });
  expect(f.calls.some(call => call.includes('--remove-label'))).toBe(false);
});
it('restores the actual green receipt if a released lane was reused before resuming', async () => {
  const f = fixture({ maxCards: 1 });
  await expect(publishBatch(f.input, { ...f.opts, crashAt: 'verify' })).rejects.toThrow('crash');
  writeFileSync(join(f.dir, '.git/.lane-verify'), JSON.stringify({ sha: 'other', status: 'red' }));
  expect((await publishBatch(f.input, f.opts)).action).toBe('sealed');
  expect(JSON.parse(readFileSync(join(f.dir, '.git/.lane-verify'), 'utf8'))).toMatchObject({ sha: f.state.headSha, status: 'green' });
  expect(f.calls.filter(call => call.includes('verify'))).toHaveLength(1);
});
it('recovers ready succeeding remotely before the local record is written', async () => {
  const f = fixture({ maxCards: 1 }); let crash = true;
  const exec = (cmd, args, options) => {
    const result = f.exec(cmd, args, options);
    if (args[1] === 'ready' && crash) { crash = false; throw Error('transport lost after ready'); }
    return result;
  };
  await expect(publishBatch(f.input, { ...f.opts, exec })).rejects.toThrow('transport lost');
  expect((await publishBatch(f.input, { ...f.opts, exec })).action).toBe('sealed');
  expect(f.calls.filter(call => call.includes('ready'))).toHaveLength(1);
});
it('reports asynchronous spawn failures without waiting for verification', async () => {
  const f = fixture();
  const spawn = () => ({ once(event, callback) { if (event === 'error') queueMicrotask(() => callback(Error('spawn failed'))); }, unref() {} });
  await expect(sealDueBatches({ now: 60000, stateDir: f.dir, policy: f.opts.policy, spawn })).rejects.toThrow('spawn failed');
});
const fakeChild = () => ({ once: vi.fn((event, callback) => { if (event === 'spawn') queueMicrotask(callback); }), unref: vi.fn() });
it.each([
  ['below count, past age', { maxCards: 5, now: 60000, launches: true }],
  ['at count, past age', { maxCards: 1, now: 60000, launches: true }],
  ['over count, past age', { maxCards: 1, members: 3, now: 60000, launches: true }],
  ['at count, before age', { maxCards: 1, now: 1000, launches: true }],
  ['below count, before age', { maxCards: 5, now: 1000, launches: false }],
])('tick launches an unsealed batch that is due by any reason: %s', async (_name, { maxCards, members = 1, now, launches }) => {
  const f = fixture({ maxCards });
  const member = f.state.members[0];
  writeFileSync(f.statePath, JSON.stringify({ ...f.state, members: Array.from({ length: members }, () => member) }));
  const spawn = vi.fn(fakeChild);
  expect(await sealDueBatches({ now, stateDir: f.dir, policy: f.opts.policy, spawn })).toEqual(launches ? [f.statePath] : []);
});
it.each([
  ['a verify run that throws with no stdout (timeout / spawn error)', () => { throw Error('ETIMEDOUT'); }],
  ['a verify run that prints no JSON', () => 'not json'],
  ['a parsed result with no verdict', () => JSON.stringify({ error: 'lane torn down' })],
])('treats %s as retryable, never a terminal seal failure', async (_name, unrun) => {
  const f = fixture({ maxCards: 1 });
  let first = true;
  const exec = (cmd, args, options) => {
    if (args[1] === 'verify' && first) { first = false; return unrun(); }
    return f.exec(cmd, args, options);
  };
  await expect(publishBatch(f.input, { ...f.opts, exec })).rejects.toThrow();
  const saved = JSON.parse(readFileSync(f.statePath, 'utf8'));
  expect(saved.sealFailure).toBeUndefined();
  expect(saved.lastSealedState).toBeUndefined();
  expect(f.calls.some(call => call.includes('release'))).toBe(true);
  expect((await publishBatch(f.input, { ...f.opts, exec })).action).toBe('sealed');
  expect(f.read().seal.step).toBe('label-on-green');
});
it.each([
  ['unrun checks', { ok: false, failed: 0, unrun: 1, blocking: [{ why: 'did-not-run' }] }],
  ['an empty suite', { ok: false, failed: 0, unrun: 0, emptySuite: true, blocking: [] }],
  ['a did-not-run blocker', { ok: false, blocking: [{ why: 'did-not-run' }] }],
])('treats a parsed verdict with %s as retryable, and defers (never holds) after the cap', async (_name, verdict) => {
  const f = fixture({ maxCards: 1 });
  const exec = (cmd, args, options) => (args[1] === 'verify' ? JSON.stringify({ verdict }) : f.exec(cmd, args, options));
  for (let attempt = 1; attempt < VERIFY_UNRUN_CAP; attempt++) {
    await expect(publishBatch(f.input, { ...f.opts, exec })).rejects.toThrow('verify unrun');
    expect(JSON.parse(readFileSync(f.statePath, 'utf8')).sealFailure).toBeUndefined();
  }
  expect((await publishBatch(f.input, { ...f.opts, exec })).action).toBe('deferred');
  const saved = JSON.parse(readFileSync(f.statePath, 'utf8'));
  expect(saved.sealFailure).toBeUndefined();
  expect(saved.batchRef).toBeDefined();
  expect(Date.parse(saved.verifyRetryAfter)).toBe(1000 + 15 * 60_000);
  // Every caller honours the pause until it passes.
  const calls = f.calls.length;
  expect((await publishBatch(f.input, { ...f.opts, exec })).action).toBe('deferred');
  expect(f.calls.length).toBe(calls);
  // Even after the pause passes, only the capacity-checked re-arm may clear it.
  expect((await publishBatch(f.input, { ...f.opts, exec, clock: () => 10 * 60 * 60_000 })).action).toBe('deferred');
  expect(f.calls.length).toBe(calls);
});
it('re-arm leaves a pause that was renewed after the scan', async () => {
  const f = fixture({ maxCards: 1 }); const spawn = vi.fn(fakeChild);
  unrunPausedState(f, 10_000);
  const renewed = new Date(900_000).toISOString();
  const racing = async () => { writeFileSync(f.statePath, JSON.stringify({ ...JSON.parse(readFileSync(f.statePath, 'utf8')), verifyRetryAfter: renewed })); return { freeCount: 1 }; };
  expect(await sealDueBatches({ now: 20_000, stateDir: f.dir, policy: f.opts.policy, spawn, readHeavyQueue: racing })).toEqual([]);
  expect(JSON.parse(readFileSync(f.statePath, 'utf8')).verifyRetryAfter).toBe(renewed);
});
const unrunPausedState = (f, retryAfter) => writeFileSync(f.statePath, JSON.stringify({ ...f.state, sealedAt: 500,
  seal: { step: 'record-sealed' }, verifyUnrun: VERIFY_UNRUN_CAP, verifyRetryAfter: new Date(retryAfter).toISOString() }));
it.each([
  ['all expired', [0, 1, 2], true],
  ['only fast slot expired', [2], true],
  ['all live', [], false],
])('default admission probe: %s', async (_name, expiredSlots, launches) => {
  const f = fixture({ maxCards: 1 });
  vi.stubEnv('LANE_POOL_ROOT', f.dir);
  vi.stubEnv('WE_HEAVY_ADMISSION_CAP', '2');
  vi.stubEnv('WE_HEAVY_ADMISSION_FAST_SLOTS', '1');
  const lockRoot = admissionLockRoot(f.dir);
  const now = 61 * 60_000;
  for (let slot = 0; slot < 3; slot++) {
    const acquiredAt = expiredSlots.includes(slot) ? 0 : now;
    expect(tryAcquireSlot({ lockRoot, cap: 2, slots: [slot], owner: `holder-${slot}`, pid: process.pid,
      nowMs: acquiredAt, nowIso: new Date(acquiredAt).toISOString() }).ok).toBe(true);
  }
  expect(admissionStatus({ lockRoot, cap: 2, fastSlots: 1, nowMs: now }).freeCount).toBe(0);
  unrunPausedState(f, 10_000);
  const spawn = vi.fn(fakeChild);
  expect(await sealDueBatches({ now, stateDir: f.dir, policy: f.opts.policy, spawn })).toEqual(launches ? [f.statePath] : []);
  expect(spawn).toHaveBeenCalledTimes(launches ? 1 : 0);
  expect(f.read().verifyRetryAfter).toBe(launches ? undefined : new Date(10_000).toISOString());
  const status = admissionStatus({ lockRoot, cap: 2, fastSlots: 1, nowMs: now });
  expect(status.held.every(holder => holder.owner.startsWith('holder-'))).toBe(true);
  expect(status.freeCount).toBe(launches ? 1 : 0);
});
it.each(['platform', 'repo', 'env'])('rejects an overflowing retry duration in the %s layer and retains the lower layer', layer => {
  const layers = { now: 1000, platform: { batchVerifyRetryMinutes: 7 }, repo: { batchVerifyRetryMinutes: 9 } };
  if (layer === 'platform') { layers.platform.batchVerifyRetryMinutes = 144000000000; delete layers.repo; }
  if (layer === 'repo') layers.repo.batchVerifyRetryMinutes = 144000000000;
  if (layer === 'env') layers.env = { WE_CARDS_BATCH_VERIFY_RETRY_MINUTES: '144000000000' };
  expect(resolveVerifyRetryMinutes(layers)).toBe({ platform: 15, repo: 7, env: 9 }[layer]);
});
it.each([0, -1, 1.5, true, '7', Number.MAX_SAFE_INTEGER, Infinity])('retains a valid lower retry layer for invalid duration %s', value => {
  expect(resolveVerifyRetryMinutes({ now: 1000, platform: { batchVerifyRetryMinutes: 7 },
    repo: { batchVerifyRetryMinutes: value } })).toBe(7);
});
it('accepts the last representable whole-minute duration and rejects the next minute', () => {
  const now = 1000;
  const lastMinutes = Math.floor((8_640_000_000_000_000 - now) / 60_000);
  expect(resolveVerifyRetryMinutes({ now, repo: { batchVerifyRetryMinutes: lastMinutes } })).toBe(lastMinutes);
  expect(resolveVerifyRetryMinutes({ now, platform: { batchVerifyRetryMinutes: 7 },
    repo: { batchVerifyRetryMinutes: lastMinutes + 1 } })).toBe(7);
});
it('records a durable pause on the third unrun verify despite an overflowing env setting', async () => {
  const f = fixture({ maxCards: 1 });
  vi.stubEnv('WE_CARDS_BATCH_VERIFY_RETRY_MINUTES', '144000000000');
  writeFileSync(f.statePath, JSON.stringify({ ...f.state, verifyUnrun: VERIFY_UNRUN_CAP - 1 }));
  const exec = (cmd, args, options) => args[1] === 'verify'
    ? JSON.stringify({ verdict: { ok: false, unrun: 1 } }) : f.exec(cmd, args, options);
  expect((await publishBatch(f.input, { ...f.opts, exec })).action).toBe('deferred');
  expect(f.read()).toMatchObject({ verifyUnrun: VERIFY_UNRUN_CAP, verifyRetryAfter: new Date(1000 + 15 * 60_000).toISOString() });
  expect(f.read().sealFailure).toBeUndefined();
});
it('re-arms a capacity-paused seal only after the pause and with a free heavy slot', async () => {
  const f = fixture({ maxCards: 1 }); const spawn = vi.fn(fakeChild);
  unrunPausedState(f, 10_000);
  const free = vi.fn(async () => ({ freeCount: 1 }));
  expect(await sealDueBatches({ now: 5000, stateDir: f.dir, policy: f.opts.policy, spawn, readHeavyQueue: free })).toEqual([]);
  expect(await sealDueBatches({ now: 20_000, stateDir: f.dir, policy: f.opts.policy, spawn, readHeavyQueue: async () => ({ freeCount: 0 }) })).toEqual([]);
  expect(JSON.parse(readFileSync(f.statePath, 'utf8')).verifyUnrun).toBe(VERIFY_UNRUN_CAP);
  expect(await sealDueBatches({ now: 20_000, stateDir: f.dir, policy: f.opts.policy, spawn, readHeavyQueue: async () => { throw new Error('unreadable'); } })).toEqual([]);
  expect(await sealDueBatches({ now: 20_000, stateDir: f.dir, policy: f.opts.policy, spawn, readHeavyQueue: free })).toEqual([f.statePath]);
  const saved = JSON.parse(readFileSync(f.statePath, 'utf8'));
  expect(saved.verifyUnrun).toBeUndefined();
  expect(saved.verifyRetryAfter).toBeUndefined();
  expect(saved.sealedAt).toBe(500);
});
it('re-arm never races a running worker: a live batch lease blocks it and the pause is left untouched', async () => {
  const f = fixture({ maxCards: 1 }); const spawn = vi.fn(fakeChild);
  unrunPausedState(f, 10_000);
  const lockPath = `${f.statePath}.lock`;
  const held = JSON.stringify({ owner: 'seal:worker', expiresAt: 3_600_000, token: 'worker-token' });
  writeFileSync(lockPath, held);
  const before = readFileSync(f.statePath, 'utf8');
  const free = vi.fn(async () => ({ freeCount: 1 }));
  expect(await sealDueBatches({ now: 20_000, stateDir: f.dir, policy: f.opts.policy, spawn, readHeavyQueue: free })).toEqual([]);
  expect(spawn).not.toHaveBeenCalled();
  expect(readFileSync(f.statePath, 'utf8')).toBe(before);
  expect(readFileSync(lockPath, 'utf8')).toBe(held);
  // Once the worker's lease has expired the re-arm may proceed, and it releases its own lease afterwards.
  expect(await sealDueBatches({ now: 3_600_001, stateDir: f.dir, policy: f.opts.policy, spawn, readHeavyQueue: free })).toEqual([f.statePath]);
  expect(JSON.parse(readFileSync(f.statePath, 'utf8')).verifyRetryAfter).toBeUndefined();
  expect(existsSync(lockPath)).toBe(false);
});
it('a successful re-arm releases the batch lease for the worker it launches', async () => {
  const f = fixture({ maxCards: 1 });
  unrunPausedState(f, 10_000);
  await sealDueBatches({ now: 20_000, stateDir: f.dir, policy: f.opts.policy, spawn: vi.fn(fakeChild), readHeavyQueue: async () => ({ freeCount: 1 }) });
  expect(existsSync(`${f.statePath}.lock`)).toBe(false);
});
it('a verify that RAN and failed still holds permanently', async () => {
  const f = fixture({ maxCards: 1 });
  const exec = (cmd, args, options) => (args[1] === 'verify' ? JSON.stringify({ verdict: { ok: false, failed: 2, blocking: [{ why: 'failed' }] } }) : f.exec(cmd, args, options));
  expect((await publishBatch(f.input, { ...f.opts, exec })).action).toBe('held');
  expect(f.read().sealFailure).toBeDefined();
  expect(f.read().verifyRetryAfter).toBeUndefined();
});
it('still records a verdict that names a real failure as terminal at once, even alongside unrun checks', async () => {
  const f = fixture({ maxCards: 1 });
  const exec = (cmd, args, options) => (args[1] === 'verify'
    ? JSON.stringify({ verdict: { ok: false, failed: 1, unrun: 1, blocking: [{ why: 'did-not-run' }, { why: 'failed' }] } }) : f.exec(cmd, args, options));
  expect((await publishBatch(f.input, { ...f.opts, exec })).action).toBe('held');
  expect(f.read().sealFailure.reason).toContain('failed');
});
it('tick keeps launching later batches when one state file is unreadable, then reports the error', async () => {
  const f = fixture({ maxCards: 5 });
  writeFileSync(join(f.dir, 'a-corrupt.json'), '{not json');
  const spawn = vi.fn(fakeChild);
  const error = await sealDueBatches({ now: 60000, stateDir: f.dir, policy: f.opts.policy, spawn }).catch(e => e);
  expect(error).toBeInstanceOf(Error);
  expect(error.launched).toEqual([f.statePath]);
  expect(spawn).toHaveBeenCalledOnce();
});
it('tick keeps launching active batches when the sealed archive is corrupt, then reports the archive error', async () => {
  const f = fixture({ maxCards: 5 });
  mkdirSync(join(f.dir, 'sealed'));
  writeFileSync(join(f.dir, 'sealed', 'archive.json'), '{not json');
  const spawn = vi.fn(fakeChild);
  const error = await sealDueBatches({ now: 60000, stateDir: f.dir, policy: f.opts.policy, spawn }).catch(e => e);
  expect(error).toBeInstanceOf(Error);
  expect(error.launched).toEqual([f.statePath]);
  expect(spawn).toHaveBeenCalledOnce();
});
it('tick keeps launching active batches when the sealed archive is unreadable as a directory', async () => {
  const f = fixture({ maxCards: 5 });
  writeFileSync(join(f.dir, 'sealed'), 'not a directory');
  const spawn = vi.fn(fakeChild);
  const error = await sealDueBatches({ now: 60000, stateDir: f.dir, policy: f.opts.policy, spawn }).catch(e => e);
  expect(error).toBeInstanceOf(Error);
  expect(error.launched).toEqual([f.statePath]);
  expect(spawn).toHaveBeenCalledOnce();
});
it('tick treats a batch opened after the tick clock as age zero: no throw, no launch until due', async () => {
  const f = fixture({ maxCards: 5 });
  writeFileSync(f.statePath, JSON.stringify({ ...f.state, openedAt: 5000 }));
  const iso = join(f.dir, 'org-repo-filing.json');
  writeFileSync(iso, JSON.stringify({ ...f.state, batchRef: 'lane/card-batch-filing-1', openedAt: new Date(5000).toISOString() }));
  const spawn = vi.fn(fakeChild);
  expect(await sealDueBatches({ now: 1000, stateDir: f.dir, policy: f.opts.policy, spawn })).toEqual([]);
  expect(spawn).not.toHaveBeenCalled();
});
it('tick still rejects a malformed openedAt rather than clamping it away', async () => {
  const f = fixture({ maxCards: 5 });
  writeFileSync(f.statePath, JSON.stringify({ ...f.state, openedAt: 'yesterday' }));
  await expect(sealDueBatches({ now: 60000, stateDir: f.dir, policy: f.opts.policy, spawn: vi.fn(fakeChild) })).rejects.toThrow('openedAt');
});
it('refreshes the PR body on the retry that applies a missed hold', async () => {
  const f = fixture({ maxCards: 5 });
  let fail = true;
  const exec = (cmd, args, options) => {
    if (cmd === 'gh' && args.includes('--add-label') && fail) { fail = false; throw Error('rate limited'); }
    return f.exec(cmd, args, options);
  };
  await expect(publishBatch(f.input, { ...f.opts, exec })).rejects.toThrow('rate limited');
  await publishBatch(f.input, { ...f.opts, exec });
  expect(f.calls.at(-1)).toContain('--body-file');
});
it('records the PR before labelling, and a failed label is re-asserted before anything else on retry', async () => {
  const f = fixture({ maxCards: 5 });
  let fail = true;
  const exec = (cmd, args, options) => {
    if (cmd === 'gh' && args.includes('--add-label') && fail) { fail = false; throw Error('rate limited'); }
    return f.exec(cmd, args, options);
  };
  await expect(publishBatch(f.input, { ...f.opts, exec })).rejects.toThrow('rate limited');
  expect(JSON.parse(readFileSync(f.statePath, 'utf8')).pr).toBe(9);
  const before = f.calls.length;
  await publishBatch(f.input, { ...f.opts, exec });
  const retry = f.calls.slice(before).filter(call => call[0] === 'gh');
  expect(retry[0]).toEqual(['gh', 'pr', 'edit', '9', '--repo', 'org/repo', '--add-label', HOLD_LABEL]);
  expect(f.calls.filter(call => call.includes('--mode=park'))).toHaveLength(1);
});
it('tick relaunches a batch whose PR exists but whose hold was never confirmed, even if it is not yet due', async () => {
  const f = fixture({ maxCards: 5 });
  const state = { ...f.state, pr: 9 };
  writeFileSync(f.statePath, JSON.stringify(state));
  const spawn = vi.fn(fakeChild);
  expect(await sealDueBatches({ now: 1000, stateDir: f.dir, policy: f.opts.policy, spawn })).toEqual([f.statePath]);
  writeFileSync(f.statePath, JSON.stringify({ ...state, holdApplied: true }));
  expect(await sealDueBatches({ now: 1000, stateDir: f.dir, policy: f.opts.policy, spawn })).toEqual([]);
});
it('keeps the sealed archive terminal when its job is explicitly retried', async () => {
  const f = fixture({ maxCards: 1 });
  await publishBatch(f.input, f.opts);
  const active = JSON.parse(readFileSync(f.statePath, 'utf8'));
  const archived = readFileSync(active.lastSealedState, 'utf8');
  expect((await publishBatch({ statePath: active.lastSealedState }, f.opts)).action).toBe('sealed');
  expect(readFileSync(active.lastSealedState, 'utf8')).toBe(archived);
});

it.each([
  [{}, {}, 'on'],
  [{}, { cardBatch: { adoptDescendantHead: 'off' } }, 'off'],
  [{ WE_CARD_BATCH_ADOPT_DESCENDANT_HEAD: 'on' }, { cardBatch: { adoptDescendantHead: 'off' } }, 'on'],
  [{ WE_CARD_BATCH_ADOPT_DESCENDANT_HEAD: 'off' }, { cardBatch: { adoptDescendantHead: 'on' } }, 'off'],
  [{ WE_CARD_BATCH_ADOPT_DESCENDANT_HEAD: 'invalid' }, { cardBatch: { adoptDescendantHead: 'off' } }, 'off'],
  [{}, { cardBatch: { adoptDescendantHead: 'invalid' } }, 'on'],
])('resolves adoption from env %j and settings %j to %s', (env, settings, expected) => {
  expect(resolveAdoptDescendantHead({ env, read: () => settings })).toBe(expected);
});
it('defaults adoption on if settings cannot be read', () => {
  expect(resolveAdoptDescendantHead({ env: {}, read: () => { throw Error('unreadable'); } })).toBe('on');
});
it('reverifies an adopted head when resuming a seal that already verified the old head', async () => {
  const f = fixture({ maxCards: 1, descendant: true });
  await expect(publishBatch(f.input, { ...f.opts, crashAt: 'verify' })).rejects.toThrow('crash');
  f.state.headSha = 'b'.repeat(40);
  expect((await publishBatch(f.input, f.opts)).action).toBe('sealed');
  expect(f.calls.filter(call => call.includes('verify'))).toHaveLength(2);
  expect(f.read().verificationMarker.sha).toBe(f.state.headSha);
});

it.each([
  ['verifier edit', ':100644 100644 abc def M\0scripts/operations/run.mjs\0'],
  ['edit reverted later', ':100644 100644 abc def M\0scripts/operations/run.mjs\0\n:100644 100644 def abc M\0scripts/operations/run.mjs\0'],
  ['card symlink', ':100644 120000 abc def T\0backlog/123-card.md\0'],
  ['executable card', ':100644 100755 abc def M\0backlog/123-card.md\0'],
  ['rename out of backlog', ':100644 000000 abc 000 D\0backlog/123-card.md\0:000000 100644 000 def A\0scripts/operations/run.mjs\0'],
  ['nested path', ':000000 100644 000 def A\0backlog/sub/123-card.md\0'],
  ['newline path', ':100644 100644 abc def M\0backlog/123-card\n.md\0'],
])('refuses adoption of %s before acquiring or executing the checkout', async (_name, descendantChanges) => {
  const f = fixture({ descendant: true, descendantChanges });
  f.state.headSha = 'b'.repeat(40);
  expect(await publishBatch(f.input, f.opts)).toEqual({ action: 'refuse', reason: 'head-mismatch' });
  expect(f.read().headSha).toBe('a'.repeat(40));
  expect(f.calls.every(call => call[0] === 'git')).toBe(true);
});

it.each(['remove-hold', 'ready'])('restores hold and draft before adopted verification after %s', async crashAt => {
  const f = fixture({ maxCards: 1, descendant: true });
  await expect(publishBatch(f.input, { ...f.opts, crashAt })).rejects.toThrow('crash');
  f.state.headSha = 'b'.repeat(40);
  const start = f.calls.length;
  const exec = (cmd, args, options) => {
    if (args[1] === 'verify') {
      const retry = f.calls.slice(start);
      expect(retry.some(call => call.includes('--add-label'))).toBe(true);
      expect(retry.some(call => call.includes('--undo'))).toBe(crashAt === 'ready');
      expect(retry.some(call => call.includes('--remove-label') || (call.includes('ready') && !call.includes('--undo')))).toBe(false);
      return JSON.stringify({ verdict: { ok: false, failed: 1, blocking: ['red adopted head'] } });
    }
    return f.exec(cmd, args, options);
  };
  expect((await publishBatch(f.input, { ...f.opts, exec })).action).toBe('held');
});

it.each(['--add-label', '--undo'])('recovers a failed %s before refusing subsequent unsafe drift', async failedEffect => {
  const f = fixture({ maxCards: 1, descendant: true });
  await expect(publishBatch(f.input, { ...f.opts, crashAt: 'ready' })).rejects.toThrow('crash');
  f.state.headSha = 'b'.repeat(40);
  const exec = (cmd, args, options) => {
    if (args.includes(failedEffect)) throw Error('protection unavailable');
    return f.exec(cmd, args, options);
  };
  await expect(publishBatch(f.input, { ...f.opts, exec })).rejects.toThrow('protection unavailable');
  expect(f.read().restoreProtection).toBe(true);
  f.state.headSha = 'c'.repeat(40);
  const start = f.calls.length;
  const unsafe = (cmd, args, options) => args.includes('--raw')
    ? ':100644 100644 abc def M\0scripts/operations/run.mjs\0' : f.exec(cmd, args, options);
  expect(await publishBatch(f.input, { ...f.opts, exec: unsafe })).toEqual({ action: 'refuse', reason: 'head-mismatch' });
  const retry = f.calls.slice(start);
  expect(retry[0]).toContain('--add-label');
  expect(retry.some(call => call.includes('--undo'))).toBe(true);
  expect(retry.some(call => call.includes('verify') || call.includes('acquire'))).toBe(false);
  expect(f.read().restoreProtection).toBeUndefined();
  expect(f.read().holdApplied).toBe(true);
});

it('launches the seal worker as the worker App role even when the caller is the read-only observer', async () => {
  const f = fixture(); const spawn = vi.fn(fakeChild);
  const prior = process.env.WE_GITHUB_APP_ROLE; process.env.WE_GITHUB_APP_ROLE = 'observer';
  try { expect(await sealDueBatches({ now: 60000, stateDir: f.dir, policy: f.opts.policy, spawn })).toEqual([f.statePath]); }
  finally { if (prior === undefined) delete process.env.WE_GITHUB_APP_ROLE; else process.env.WE_GITHUB_APP_ROLE = prior; }
  expect(spawn.mock.calls[0][2].env.WE_GITHUB_APP_ROLE).toBe('worker');
  expect(spawn.mock.calls[0][2].env.PATH).toBe(process.env.PATH);
});
it('acquires the seal lane against the primary checkout so a lane-clone job is not refused for lacking an origin', async () => {
  const f = fixture({ maxCards: 1 });
  await publishBatch(f.input, { ...f.opts, reference: '/primary/checkout' });
  const [, args] = f.exec.mock.calls.find(([, a]) => a[1] === 'acquire');
  expect(args).toContain('--reference=/primary/checkout');
});
it('defaults the acquire reference to the derived primary checkout, never the running lane clone', async () => {
  const f = fixture({ maxCards: 1 });
  const primary = join(f.dir, 'web-everything');
  mkdirSync(primary);
  const root = join(f.dir, '.lanes', 'web-everything', 'lane-3');
  mkdirSync(root, { recursive: true });
  await publishBatch(f.input, { ...f.opts, root });
  const [, args] = f.exec.mock.calls.find(([, a]) => a[1] === 'acquire');
  expect(args).toContain(`--reference=${primary}`);
  expect(args).not.toContain(`--reference=${root}`);
});
it.each([false, true])('preserves the trusted env origin for a custom-pool root (busy pinned lane: %s)', async busy => {
  const f = fixture({ maxCards: 1 });
  const root = join(f.dir, 'custom-pool', 'lane-3');
  mkdirSync(root, { recursive: true });
  vi.stubEnv('LANE_POOL_CANONICAL_ORIGIN', 'https://github.com/org/repo.git');
  if (busy) writeFileSync(f.statePath, JSON.stringify({ ...f.state, sealLane: 3 }));
  const attempts = [];
  const exec = (cmd, args, options) => {
    if (args[1] === 'acquire') {
      attempts.push(args);
      if (busy && args.includes('--lane=3')) throw new Error('lane busy');
    }
    return f.exec(cmd, args, options);
  };
  expect((await publishBatch(f.input, { ...f.opts, root, exec })).action).toBe('sealed');
  expect(attempts).toHaveLength(busy ? 2 : 1);
  for (const args of attempts) expect(args.some(arg => arg.startsWith('--reference='))).toBe(false);
});
it('a failed acquire leaves the batch resumable: the next tick relaunches the job and the hold stays', async () => {
  const f = fixture({ maxCards: 1 });
  writeFileSync(f.statePath, JSON.stringify({ ...f.state, pr: 9, holdApplied: true, openedAt: 0 }));
  const exec = vi.fn((cmd, args, o) => { if (args[1] === 'acquire') throw new Error('requires a canonical origin'); return f.exec(cmd, args, o); });
  await expect(publishBatch(f.input, { ...f.opts, exec, reference: '/p' })).rejects.toThrow(/canonical origin/);
  expect(f.calls.some(c => c.includes('--remove-label'))).toBe(false);
  const spawn = vi.fn(() => ({ once: (e, cb) => { if (e === 'spawn') cb(); }, unref() {} }));
  const jobs = await sealDueBatches({ now: 10 * 60_000, stateDir: f.dir, policy: f.opts.policy, spawn });
  expect(jobs).toHaveLength(1);
});
it('an unreadable batch state never launches a seal or touches labels (fail closed)', async () => {
  const f = fixture({ maxCards: 1 });
  writeFileSync(f.statePath, '{not json');
  const spawn = vi.fn();
  await expect(sealDueBatches({ now: 10 * 60_000, stateDir: f.dir, policy: f.opts.policy, spawn })).rejects.toThrow();
  expect(spawn).not.toHaveBeenCalled();
  await expect(publishBatch(f.input, f.opts)).rejects.toThrow();
  expect(f.calls.some(c => c.includes('--remove-label') || c.includes('ready'))).toBe(false);
});
