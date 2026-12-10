import { describe, expect, it, vi } from 'vitest';
import { createMqFailureLedger } from '../mq-failure-ledger.mjs';
import { drainMqFailureRecovery } from '../drain-mq-failure-recovery.mjs';

const identity = { repo: 'acme/web', pr: 42, head: 'a'.repeat(40) };
// Atomic storage contract: update(state) -> {state, result}; the adapter serializes
// transactions and persists state before resolving result. Entirely in memory here.
function storage(initial = {}) {
  let state = structuredClone(initial);
  let tail = Promise.resolve();
  return {
    atomicUpdate: vi.fn(update => {
      const operation = tail.then(async () => {
        const next = await update(structuredClone(state));
        state = structuredClone(next.state);
        return next.result;
      });
      tail = operation.catch(() => {});
      return operation;
    }),
    snapshot: () => structuredClone(state),
  };
}
const claim = (ledger, kind = 'route', overrides = {}) => ledger.claim({ ...identity, ...overrides, kind });
const key = kind => JSON.stringify([identity.repo, identity.pr, identity.head, kind]);
function routeOptions(ledger, labels = []) {
  return { removal: identity, ledger, dryRun: false,
    hold: { reason: 'mq-same-head-failed', historyComplete: true, mergeState: 'CLEAN', retriesExhausted: false },
    io: {
      collectEvidence: async () => ({ failedJobs: ['unit'], testFiles: ['tests/widget.test.mjs'],
        assertions: ['FAIL tests/widget.test.mjs > retains state'], complete: true }),
      readLabels: async () => ({ complete: true, labels: [...labels] }),
      postComment: vi.fn(async () => ({ id: 1 })), addLabel: vi.fn(async () => {}),
    } };
}

describe('mq failure once-per-head ledger', () => {
  it('route_real_is_independent_and_persisted_with_bare_true_values', async () => {
    const io = storage(), ledger = createMqFailureLedger({ io });
    for (const kind of ['route', 'route-real', 'refresh']) expect(await claim(ledger, kind)).toEqual({ claimed: true });
    expect(await claim(ledger, 'route-real')).toEqual({ claimed: false, note: 'Already routed this head' });
    expect(io.snapshot()).toEqual({ [key('route')]: true, [key('route-real')]: true, [key('refresh')]: true });
    const reloaded = createMqFailureLedger({ io: storage(io.snapshot()) });
    for (const kind of ['route', 'route-real', 'refresh']) expect(await claim(reloaded, kind)).toMatchObject({ claimed: false });
  });

  it.each(['unknown', '', 'fix-fallback', 'refresh-successor', 'route-real '])(
    'claim_allowlist_rejects_without_storage: %j', async kind => {
      const io = storage();
      await expect(claim(createMqFailureLedger({ io }), kind)).rejects.toThrow('Unknown MQ ledger claim kind');
      expect(io.atomicUpdate).not.toHaveBeenCalled(); expect(io.snapshot()).toEqual({});
    });

  it('route_real_requires_route_key', async () => {
    const io = storage(), ledger = createMqFailureLedger({ io });
    expect(await claim(ledger, 'route-real')).toEqual({ claimed: false, note: 'Route slot not claimed; route-real refused' });
    expect(io.snapshot()).toEqual({});
    expect(await claim(ledger)).toEqual({ claimed: true });
    expect(await claim(ledger, 'route-real')).toEqual({ claimed: true });
  });

  it.each([{ repo: 'acme/other' }, { pr: 43 }, { head: 'b'.repeat(40) }])(
    'route_real_requires_same_identity_route: %j', async overrides => {
      const io = storage(), ledger = createMqFailureLedger({ io }); await claim(ledger);
      expect(await claim(ledger, 'route-real', overrides)).toEqual({ claimed: false, note: 'Route slot not claimed; route-real refused' });
      expect(io.snapshot()).toEqual({ [key('route')]: true });
    });

  it.each([['route-real', 'route', 'route-real', 'route'], ['route', 'route-real', 'route', 'route-real']])(
    'route_real_precondition_is_atomic: %j %j %j %j', async (...kinds) => {
      const io = storage(), a = createMqFailureLedger({ io }), b = createMqFailureLedger({ io });
      await Promise.all(kinds.map((kind, index) => claim(index % 2 ? a : b, kind)));
      expect(io.snapshot()).toEqual({ [key('route')]: true, [key('route-real')]: true });
      expect(io.atomicUpdate).toHaveBeenCalledTimes(4);
    });

  it.each([false, true])('concurrent_claims_two_ledger_instances: route preclaimed=%s', async preclaimed => {
    const io = storage(), a = createMqFailureLedger({ io }), b = createMqFailureLedger({ io });
    if (preclaimed) await claim(a);
    const options = [routeOptions(a), routeOptions(b), routeOptions(a), routeOptions(b)];
    const results = await Promise.all(options.map(option => drainMqFailureRecovery(option)));
    const publications = preclaimed ? 1 : 2;
    expect(results.filter(result => result.action === 'routed')).toHaveLength(publications);
    expect(results.filter(result => result.action === 'skip')).toEqual(Array(4 - publications).fill({ action: 'skip', note: 'Already routed this head' }));
    expect(options.reduce((count, option) => count + option.io.postComment.mock.calls.length, 0)).toBe(publications);
    expect(options.reduce((count, option) => count + option.io.addLabel.mock.calls.length, 0)).toBe(publications);
    expect(io.snapshot()).toEqual({ [key('route')]: true, [key('route-real')]: true });
  });

  it('concurrent_claims_two_ledger_instances_label_visible_after_addLabel', async () => {
    const io = storage(), a = createMqFailureLedger({ io }), b = createMqFailureLedger({ io }), labels = [];
    const claims = [], ledgers = [a, b].map(ledger => ({ claim: args => { claims.push(args.kind); return ledger.claim(args); } }));
    const first = routeOptions(ledgers[0], labels);
    let release; const publishedLabel = new Promise(resolve => { release = resolve; });
    first.io.postComment.mockImplementation(async () => { expect(labels).toEqual([]); return { id: 1 }; });
    first.io.addLabel.mockImplementation(async () => { labels.push('mq-failure-recovery'); release(); });
    const later = [routeOptions(ledgers[1], labels), routeOptions(ledgers[0], labels), routeOptions(ledgers[1], labels)];
    const publishing = drainMqFailureRecovery(first);
    const pending = later.map(async options => { await publishedLabel; await publishing; return drainMqFailureRecovery(options); });
    expect(await publishing).toEqual({ action: 'routed' });
    expect(await Promise.all(pending)).toEqual(Array(3).fill({ action: 'skip', note: 'Already routed this head' }));
    expect(claims).toEqual(['route', 'route', 'route', 'route']);
    expect(first.io.postComment).toHaveBeenCalledTimes(1); expect(first.io.addLabel).toHaveBeenCalledTimes(1);
    for (const options of later) { expect(options.io.postComment).not.toHaveBeenCalled(); expect(options.io.addLabel).not.toHaveBeenCalled(); }
    expect(io.snapshot()).toEqual({ [key('route')]: true });
  });

  it('atomically allows only one of concurrent claims for the same repo/PR/head', async () => {
    const io = storage();
    const a = createMqFailureLedger({ io });
    const b = createMqFailureLedger({ io });
    const results = await Promise.all([claim(a), claim(b), claim(a)]);
    expect(results.filter(result => result.claimed)).toHaveLength(1);
    expect(results.filter(result => !result.claimed)).toHaveLength(2);
    expect(io.atomicUpdate).toHaveBeenCalled();
  });

  it('keeps route and refresh states separate, refusing the second claim of each', async () => {
    const ledger = createMqFailureLedger({ io: storage() });
    expect(await claim(ledger)).toMatchObject({ claimed: true });
    expect(await claim(ledger, 'refresh')).toMatchObject({ claimed: true });
    expect(await claim(ledger)).toMatchObject({ claimed: false });
    expect(await claim(ledger, 'refresh')).toMatchObject({ claimed: false });
  });

  it('keys claims by all three identity fields', async () => {
    const ledger = createMqFailureLedger({ io: storage() });
    await claim(ledger);
    for (const overrides of [{ repo: 'acme/other' }, { pr: 43 }, { head: 'b'.repeat(40) }]) {
      expect(await claim(ledger, 'route', overrides)).toMatchObject({ claimed: true });
    }
  });

  it('refuses duplicate claims after reload from persisted state', async () => {
    const io = storage();
    await claim(createMqFailureLedger({ io }));
    const reloaded = createMqFailureLedger({ io: storage(io.snapshot()) });
    expect(await claim(reloaded)).toMatchObject({ claimed: false });
    expect(await claim(reloaded, 'refresh')).toMatchObject({ claimed: true });
  });

  it('records the refreshed successor so a subsequent failing refreshed head cannot loop', async () => {
    const io = storage();
    const ledger = createMqFailureLedger({ io });
    expect(await claim(ledger, 'refresh')).toMatchObject({ claimed: true });
    await ledger.recordRefresh({ ...identity, newHead: 'b'.repeat(40) });
    const resumed = createMqFailureLedger({ io: storage(io.snapshot()) });
    expect(await claim(resumed, 'refresh', { head: 'b'.repeat(40) })).toMatchObject({ claimed: false, note: expect.stringMatching(/already refreshed/i) });
  });

  it('fails closed when atomic storage is unreadable instead of granting a claim', async () => {
    const io = { atomicUpdate: vi.fn(async () => { throw new Error('corrupt ledger'); }) };
    await expect(claim(createMqFailureLedger({ io }))).rejects.toThrow(/corrupt ledger/);
  });

  it.each([{ head: '' }, { repo: '' }, { pr: null }, { kind: 'unknown' }])('rejects an unknown identity/state without touching storage: %j', async overrides => {
    const io = storage();
    const ledger = createMqFailureLedger({ io });
    await expect(ledger.claim({ ...identity, kind: 'route', ...overrides })).rejects.toThrow();
    expect(io.atomicUpdate).not.toHaveBeenCalled();
  });
});


// ── The production file-backed storage, against a real temp directory ─────────────────────────────────────
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach } from 'vitest';
import { mqFailureLedgerStorage } from '../mq-failure-ledger.mjs';
import { acquireLockDir } from '../../readiness/file-locks.mjs';

describe('mq failure ledger production storage (real filesystem)', () => {
  const roots = [];
  const freshRoot = () => { const root = mkdtempSync(join(tmpdir(), 'mq-ledger-test-')); roots.push(root); return root; };
  afterEach(() => { while (roots.length) rmSync(roots.pop(), { recursive: true, force: true }); });
  const files = root => ({ dir: join(root, 'mq-failure-recovery'), file: join(root, 'mq-failure-recovery', 'ledger.json'),
    locks: join(root, 'mq-failure-recovery', 'locks') });
  const seed = (root, bytes) => { const { dir, file } = files(root); mkdirSync(dir, { recursive: true }); writeFileSync(file, bytes); };

  it('persisted_refusal_after_restart', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-09T12:00:00Z'));
    try {
      const root = freshRoot(), first = createMqFailureLedger({ io: mqFailureLedgerStorage(root) });
      expect(await claim(first)).toEqual({ claimed: true });
      expect(await claim(first, 'route-real')).toEqual({ claimed: true });
      const restarted = createMqFailureLedger({ io: mqFailureLedgerStorage(root) });
      expect(await claim(restarted, 'route-real')).toEqual({ claimed: false, note: 'Already routed this head' });
      const options = routeOptions(restarted);
      expect(await drainMqFailureRecovery(options)).toEqual({ action: 'skip', note: 'Already routed this head' });
      expect(options.io.postComment).not.toHaveBeenCalled(); expect(options.io.addLabel).not.toHaveBeenCalled();
      expect(JSON.parse(readFileSync(files(root).file, 'utf8'))).toEqual({ [key('route')]: true, [key('route-real')]: true });
    } finally { vi.useRealTimers(); }
  });

  it('persists a claim durably and refuses the same head from an independent ledger instance', async () => {
    const root = freshRoot();
    const first = createMqFailureLedger({ io: mqFailureLedgerStorage(root) });
    const second = createMqFailureLedger({ io: mqFailureLedgerStorage(root) });
    expect(await claim(first)).toEqual({ claimed: true });
    expect(await claim(second)).toMatchObject({ claimed: false });
    expect(Object.values(JSON.parse(readFileSync(files(root).file, 'utf8')))).toEqual([true]);
    expect(readdirSync(files(root).dir).filter(name => name.startsWith('ledger-'))).toEqual([]); // no temp left behind
    expect(readdirSync(files(root).locks)).toEqual([]); // lock released
  });

  it('production storage refuses an existing lock without reclaiming it', async () => {
    const root = freshRoot();
    const { dir, file, locks } = files(root);
    const ledger = createMqFailureLedger({ io: mqFailureLedgerStorage(root) });
    expect(await claim(ledger, 'route', { pr: 7 })).toEqual({ claimed: true });
    const bytesBefore = readFileSync(file);
    mkdirSync(dir, { recursive: true });
    expect(acquireLockDir(locks, 'ledger', { owner: 'other-dispatcher', pid: 1, heartbeatAt: '2000-01-01T00:00:00.000Z' })).toBe(true);
    const lockBefore = readFileSync(join(locks, readdirSync(locks)[0], 'lock.json'), 'utf8');
    await expect(claim(ledger, 'route', { pr: 8 })).rejects.toThrow(/busy/);
    // An old heartbeat is still not reclaimed: the held lock and the ledger are byte-for-byte unchanged.
    expect(readFileSync(join(locks, readdirSync(locks)[0], 'lock.json'), 'utf8')).toBe(lockBefore);
    expect(readFileSync(file).equals(bytesBefore)).toBe(true);
  });

  it.each([
    ['unparseable JSON', Buffer.from('{not json')],
    ['a non-true value', Buffer.from('{"k":1}')],
    ['an array', Buffer.from('[]')],
    ['null', Buffer.from('null')],
  ])('a corrupt ledger (%s) is rejected and left untouched, with the lock released', async (_name, bytes) => {
    const root = freshRoot();
    seed(root, bytes);
    const ledger = createMqFailureLedger({ io: mqFailureLedgerStorage(root) });
    await expect(claim(ledger)).rejects.toThrow();
    expect(readFileSync(files(root).file).equals(bytes)).toBe(true);
    expect(readdirSync(files(root).locks)).toEqual([]);
  });

  it('a ledger file over 8 MB is rejected before it is read', async () => {
    const root = freshRoot();
    seed(root, Buffer.alloc(8 * 1024 * 1024 + 1, 0x20));
    const readFile = vi.fn(() => { throw new Error('the oversized ledger must not be read'); });
    const ledger = createMqFailureLedger({ io: mqFailureLedgerStorage(root, { readFile }) });
    await expect(claim(ledger)).rejects.toThrow(/oversized/);
    expect(readFile).not.toHaveBeenCalled(); // observable: rejection happens on the size, before any content read
    expect(readdirSync(files(root).locks)).toEqual([]);
  });

  it('a ledger file at the 8 MB limit is still read (the spy sees the read, so the previous test discriminates)', async () => {
    const root = freshRoot();
    seed(root, Buffer.from('{}'));
    const readFile = vi.fn(path => readFileSync(path, 'utf8'));
    const ledger = createMqFailureLedger({ io: mqFailureLedgerStorage(root, { readFile }) });
    expect(await claim(ledger)).toMatchObject({ claimed: true });
    expect(readFile).toHaveBeenCalledTimes(1);
  });

  it('a transaction that would grow the ledger past 8 MB is rejected and nothing is written', async () => {
    const root = freshRoot();
    const storage = mqFailureLedgerStorage(root);
    expect(() => storage.atomicUpdate(state => ({ state: { ...state, ['k'.repeat(8 * 1024 * 1024)]: true }, result: 1 }))).toThrow(/oversized/);
    expect(existsSync(files(root).file)).toBe(false);
  });

  it('exactly one of many claims for the same head wins across independent ledgers', async () => {
    const root = freshRoot();
    const ledgers = Array.from({ length: 6 }, () => createMqFailureLedger({ io: mqFailureLedgerStorage(root) }));
    const results = await Promise.all(ledgers.map(ledger => claim(ledger, 'refresh')));
    expect(results.filter(result => result.claimed)).toHaveLength(1);
  });
});
