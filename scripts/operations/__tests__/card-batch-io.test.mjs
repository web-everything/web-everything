// @vitest-environment node
/** Real Git admission probes: remote trees, crash recovery and durable state, with no host repository writes. */
import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout } from 'node:timers/promises';
import { loadCardBatchPolicy } from '../../lib/card-batch-policy.mjs';
import { admitCard, gitIn } from '../card-batch-io.mjs';

const roots = [];

it.each([undefined, 'OPEN', ''])('retireSealedState rejects terminal-state-invalid before any write: %s', async terminalPrState => {
  const { retireSealedState } = await import('../card-batch-io.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'retire-terminal-invalid-')); roots.push(dir);
  const statePath = join(dir, 'org-repo-prevention.json');
  const state = { batchRef: 'lane/card-batch-prevention-1', seq: 1, sealedAt: 1000,
    seal: { step: 'remove-hold' }, members: [] };
  writeFileSync(statePath, JSON.stringify(state));
  const before = readFileSync(statePath);
  const checkpoints = [];
  const options = { kind: 'prevention', repo: 'org/repo', terminalPrState,
    held: () => { checkpoints.push('held'); return true; }, crash: point => checkpoints.push(point) };
  expect(() => retireSealedState(statePath, state, options)).toThrow('terminal-state-invalid');
  expect(readFileSync(statePath)).toEqual(before);
  expect(readdirSync(dir)).toEqual(['org-repo-prevention.json']);
  mkdirSync(join(dir, 'sealed'));
  const archive = join(dir, 'sealed', 'org-repo-1-prevention.json');
  writeFileSync(archive, JSON.stringify({ ...state, terminalPrState: 'CLOSED' }));
  const archiveBefore = readFileSync(archive);
  expect(() => retireSealedState(statePath, state, options)).toThrow('terminal-state-invalid');
  expect(readFileSync(statePath)).toEqual(before);
  expect(readFileSync(archive)).toEqual(archiveBefore);
  expect(checkpoints).toEqual([]);
});

it.each(['OPEN', 'merged', {}, true, '', null])('retireSealedState rejects an unfinished archive with invalid terminal evidence: %j', async terminalPrState => {
  const { retireSealedState } = await import('../card-batch-io.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'retire-archive-invalid-')); roots.push(dir);
  const statePath = join(dir, 'org-repo-prevention.json');
  const state = { batchRef: 'lane/card-batch-prevention-1', seq: 1, sealedAt: 1000,
    seal: { step: 'remove-hold' }, members: [] };
  writeFileSync(statePath, JSON.stringify(state));
  mkdirSync(join(dir, 'sealed'));
  const archive = join(dir, 'sealed', 'org-repo-1-prevention.json');
  writeFileSync(archive, JSON.stringify({ ...state, terminalPrState }));
  const before = readFileSync(statePath); const archiveBefore = readFileSync(archive);
  const checkpoints = [];
  expect(() => retireSealedState(statePath, state, { kind: 'prevention', repo: 'org/repo',
    terminalPrState: 'MERGED', held: () => true, crash: point => checkpoints.push(point) }))
    .toThrow('archive-unexpected');
  expect(readFileSync(statePath)).toEqual(before);
  expect(readFileSync(archive)).toEqual(archiveBefore);
  expect(checkpoints).toEqual([]);
});

it.each([
  ['retires a sealed state whose PR merged on the next admission', 'merged'],
  ['closed-unmerged batch is archived and retired', 'closed'],
  ['merged batch with a deleted branch still retires', 'deleted'],
  ['a capacity-paused sealed slot retires on admission', 'paused'],
  ['retirement retry over a same-batch archive keeps extractedTo', 'extracted'],
  ['an extract audit write after retirement keeps the marker', 'extract-after'],
  ['open sealed PR stays sealed and keeps refusing batch-sealed', 'open'],
  ['unreadable PR state stays sealed and held: throw', 'throw'],
  ['unreadable PR state stays sealed and held: timed out', 'timeout'],
  ['unreadable PR state stays sealed and held: oversized output', 'oversized'],
  ['unreadable PR state stays sealed and held: empty', 'empty'],
  ['unreadable PR state stays sealed and held: unknown state', 'unknown'],
  ['unreadable PR state stays sealed and held: number mismatch', 'number'],
  ['unreadable PR state stays sealed and held: head mismatch', 'head'],
  ['missing PR number never reads GitHub', 'missing'],
  ['lease expiry during the PR read writes nothing', 'expiry'],
  ['open sealed PR with a deleted branch is refused before any head check', 'open-deleted'],
  ['a malformed existing archive refuses: invalid JSON', 'malformed'],
  ['a malformed existing archive refuses: null', 'null'],
  ['a malformed existing archive refuses: array', 'array'],
  ['a malformed existing archive refuses: conflicting batch', 'conflict'],
  ['a malformed existing archive refuses: unexpected same batch', 'unexpected'],
  ['archive write failure leaves the slot sealed', 'write-failure'],
  ['seed write failure leaves archive and sealed slot', 'seed-failure'],
  ['lease loss between archive and seed writes', 'lease-loss'],
  ['archive failure preserves the active slot and retry preserves every member: before archive', 'retry-before'],
  ['retry after a partial retirement completes once: seed failure', 'retry-seed'],
  ['retry after a partial retirement completes once: lease loss', 'retry-lease'],
  ['sealed-member retry dedupes when the branch is at headSha', 'member'],
  ['sealed-member retry with a deleted branch refuses head-mismatch', 'member-deleted'],
  ['sealed-member retry with a moved branch refuses head-mismatch', 'member-moved'],
  ['interleaving: a stale extract write after retirement cannot resume worker launches: label-on-green', 'stale-label'],
  ['interleaving: a stale extract write after retirement cannot resume worker launches: sealFailure', 'stale-failure'],
  ['interleaving: a stale extract write after retirement cannot resume worker launches: remove-hold control', 'stale-control'],
])('%s', async (_name, variant) => {
  const f = fixture();
  // All Git transports resolve to this fixture's bare repository; clocks, owners and policy are explicit.
  const options = { ...f.options, policy: loadCardBatchPolicy() };
  const first = f.card(); const second = f.card('5193'); const incoming = f.card('5194');
  await admitCard(first, options); await admitCard(second, options);
  const sealed = { ...f.state(), kind: 'prevention', repo: 'org/repo', pr: 9,
    sealedAt: new Date(f.now()).toISOString(), seal: { step: 'remove-hold' },
    adoptedHeads: [{ headSha: f.baseSha, reason: 'fixture' }] };
  if (variant === 'missing') delete sealed.pr;
  if (variant === 'paused') sealed.verifyRetryAfter = new Date(f.now() + 3_600_000).toISOString();
  writeFileSync(f.statePath, JSON.stringify(sealed));
  const archiveDir = join(f.stateDir, 'sealed');
  const archive = join(archiveDir, 'org-repo-1-prevention.json');
  const extractedTo = { standalone: 7, remainder: null };
  const priorArchive = {
    malformed: '{not json', null: 'null', array: '[]',
    conflict: JSON.stringify({ ...sealed, batchRef: 'lane/another' }),
    unexpected: JSON.stringify(sealed), 'stale-control': JSON.stringify(sealed),
    extracted: JSON.stringify({ ...sealed, seal: { step: 'label-on-green' }, extractedTo }),
    'stale-label': JSON.stringify({ ...sealed, seal: { step: 'label-on-green' } }),
    'stale-failure': JSON.stringify({ ...sealed, sealFailure: { reason: 'verify-red' } }),
  }[variant];
  if (priorArchive !== undefined || variant === 'write-failure') mkdirSync(archiveDir);
  if (priorArchive !== undefined) writeFileSync(archive, priorArchive);
  if (variant.includes('deleted')) git(f.remote, ['update-ref', '-d', f.ref]);
  if (variant === 'member-moved') {
    const tree = git(f.remote, ['rev-parse', `${f.ref}^{tree}`]).trim();
    const moved = git(f.remote, ['commit-tree', tree, '-p', sealed.headSha, '-m', 'unrelated']).trim();
    git(f.remote, ['update-ref', f.ref, moved]);
  }
  const before = readFileSync(f.statePath);
  const refs = () => git(f.remote, ['for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads/']);
  const beforeRefs = refs();
  const terminalPrState = ['closed', 'paused'].includes(variant) ? 'CLOSED' : 'MERGED';
  let reads = 0;
  const readPrState = args => {
    reads++;
    expect(args).toEqual({ repo: 'org/repo', pr: 9 });
    if (['throw', 'timeout', 'oversized'].includes(variant)) throw Object.assign(new Error('unreadable'),
      { code: variant === 'timeout' ? 'ETIMEDOUT' : variant === 'oversized' ? 'ENOBUFS' : 'EIO' });
    if (variant === 'expiry') f.tick(options.leaseMs + 1);
    if (variant === 'empty') return '';
    return { number: variant === 'number' ? 10 : 9,
      headRefName: variant === 'head' ? 'lane/another' : sealed.batchRef,
      state: variant.startsWith('open') ? 'OPEN' : variant === 'unknown' ? 'WEIRD' : terminalPrState };
  };
  const successor = JSON.stringify({ owner: 'successor', token: 'successor-token', expiresAt: f.now() + 600_000 });
  const partial = ['seed-failure', 'lease-loss', 'retry-seed', 'retry-lease', 'retry-before'].includes(variant);
  const leaseLoss = ['lease-loss', 'retry-lease'].includes(variant);
  const crashAt = variant === 'retry-before' ? 'retire-before-archive'
    : ['seed-failure', 'retry-seed'].includes(variant) ? 'retire-archived' : undefined;
  const hook = point => {
    if (leaseLoss && point === 'retire-archived') writeFileSync(`${f.statePath}.lock`, successor);
  };
  const badArchive = ['malformed', 'null', 'array', 'conflict', 'unexpected', 'stale-control'].includes(variant);
  const held = ['open', 'open-deleted', 'throw', 'timeout', 'oversized', 'empty', 'unknown', 'number', 'head', 'missing', 'expiry'].includes(variant);
  const memberRetry = variant.startsWith('member');
  const input = memberRetry ? first : incoming;
  if (variant === 'write-failure') chmodSync(archiveDir, 0o555);
  let result;
  try {
    const admission = admitCard(input, { ...options, readPrState, crashAt, hook });
    if (badArchive || variant === 'write-failure' || partial) {
      const error = await admission.then(() => null, error => error);
      if (badArchive) expect(error?.message).toContain(['malformed', 'null', 'array'].includes(variant)
        ? 'archive-malformed' : variant === 'conflict' ? 'archive-conflict' : 'archive-unexpected');
      else if (variant === 'write-failure') expect(error).toMatchObject({ code: 'EACCES' });
      else if (leaseLoss) expect(error?.message).toContain('lease-held');
      else expect(error).toMatchObject({ code: 'CARD_BATCH_CRASH', point: crashAt });
      expect(readFileSync(f.statePath)).toEqual(before);
      expect(refs()).toBe(beforeRefs);
      if (partial && variant !== 'retry-before') {
        expect(JSON.parse(readFileSync(archive, 'utf8'))).toMatchObject({ terminalPrState, members: sealed.members });
      } else if (priorArchive !== undefined) expect(readFileSync(archive, 'utf8')).toBe(priorArchive);
      else expect(existsSync(archive)).toBe(false);
      if (leaseLoss) expect(readFileSync(`${f.statePath}.lock`, 'utf8')).toBe(successor);
      else expect(existsSync(`${f.statePath}.lock`)).toBe(false);
      expect(reads).toBe(1);
      if (!variant.startsWith('retry-')) return;
      if (leaseLoss) rmSync(`${f.statePath}.lock`);
      result = await admitCard(incoming, { ...options, readPrState });
    } else {
      result = await admission;
    }
  } finally {
    if (variant === 'write-failure') chmodSync(archiveDir, 0o755);
  }
  if (held || memberRetry) {
    expect(result).toMatchObject(memberRetry && variant === 'member' ? { action: 'dedupe' }
      : { action: 'refuse', reason: variant === 'expiry' ? 'lease-held'
        : memberRetry ? 'head-mismatch' : 'batch-sealed' });
    expect(readFileSync(f.statePath)).toEqual(before);
    expect(refs()).toBe(beforeRefs);
    expect(existsSync(archive)).toBe(false);
    expect(existsSync(`${f.statePath}.lock`)).toBe(false);
    expect(reads).toBe(memberRetry || variant === 'missing' ? 0 : 1);
    return;
  }
  expect(result).toMatchObject({ action: 'admit', batchRef: 'lane/card-batch-prevention-2' });
  const archived = JSON.parse(readFileSync(archive, 'utf8'));
  expect(archived).toMatchObject({ terminalPrState, members: sealed.members, headSha: sealed.headSha,
    pr: 9, batchRef: sealed.batchRef, adoptedHeads: sealed.adoptedHeads, kind: 'prevention', repo: 'org/repo' });
  if (variant === 'extracted') expect(archived.extractedTo).toEqual(extractedTo);
  expect(f.state()).toMatchObject({ seq: 2, batchRef: 'lane/card-batch-prevention-2', members: [result.member] });
  expect(result.member.idemKey).toBe(incoming.idemKey);
  const newRef = 'refs/heads/lane/card-batch-prevention-2';
  expect(Number(git(f.remote, ['rev-list', '--count', `${f.baseSha}..${newRef}`]).trim())).toBe(1);
  expect(git(f.remote, ['rev-parse', newRef]).trim()).toBe(result.member.commitSha);
  expect(git(f.remote, ['for-each-ref', '--format=%(refname) %(objectname)', f.ref]))
    .toBe(variant === 'deleted' ? '' : `${f.ref} ${sealed.headSha}\n`);
  expect(reads).toBe(partial ? 2 : 1);
  expect(existsSync(`${f.statePath}.lock`)).toBe(false);
  const after = readFileSync(archive);
  expect((await admitCard(incoming, { ...options, readPrState })).action).toBe('dedupe');
  expect(readFileSync(archive)).toEqual(after);
  expect(f.state().members).toEqual([result.member]);
  expect(reads).toBe(partial ? 2 : 1);
  if (variant === 'extract-after') {
    writeFileSync(archive, JSON.stringify({ ...JSON.parse(readFileSync(archive, 'utf8')), extractedTo }));
    expect(JSON.parse(readFileSync(archive, 'utf8')).terminalPrState).toBe(terminalPrState);
  }
  if (variant.startsWith('stale-')) {
    writeFileSync(archive, JSON.stringify({ ...JSON.parse(priorArchive), extractedTo }));
    expect(JSON.parse(readFileSync(archive, 'utf8')).terminalPrState).toBeUndefined();
    const { sealDueBatches } = await import('../card-batch-seal-io.mjs');
    let launches = 0; let queueReads = 0;
    expect(await sealDueBatches({ stateDir: f.stateDir, now: f.now(), policy: options.policy,
      spawn: () => { launches++; return { once(event, cb) { if (event === 'spawn') queueMicrotask(cb); }, unref() {} }; },
      readHeavyQueue: () => { queueReads++; throw new Error('unexpected queue read'); },
    })).toEqual([]);
    expect(launches).toBe(0); expect(queueReads).toBe(0);
  }
});
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
const env = { ...process.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@localhost',
  GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@localhost' };
const git = (cwd, args, options = {}) => execFileSync('git', args, {
  cwd, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe'], ...options,
});
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'card-batch-test-'));
  roots.push(root);
  const laneDir = join(root, 'producer');
  const remote = join(root, 'remote.git');
  const stateDir = join(root, 'state');
  mkdirSync(laneDir);
  mkdirSync(stateDir);
  git(root, ['init', '--bare', '-q', remote]);
  git(laneDir, ['init', '-q']);
  writeFileSync(join(laneDir, '.gitattributes'), '*.md text eol=lf\n');
  git(laneDir, ['add', '.gitattributes']);
  git(laneDir, ['commit', '-qm', 'base']);
  const baseSha = git(laneDir, ['rev-parse', 'HEAD']).trim();
  git(laneDir, ['remote', 'add', 'origin', remote]);
  git(laneDir, ['push', '-q', 'origin', 'HEAD:refs/heads/main']);
  mkdirSync(join(laneDir, 'backlog'));
  let time = Date.parse('2026-10-06T12:00:00Z');
  const options = { stateDir, remote: 'origin', owner: 'producer-a', clock: () => time, leaseMs: 60_000 };
  const card = (id = '5192', bytes = Buffer.from(`# Card ${id}\r\nCafé\r\n`)) => {
    const cardPath = `backlog/${id}-card.md`;
    writeFileSync(join(laneDir, cardPath), bytes);
    return { cardPath, cardId: id, idemKey: `key-${id}`, baseSha, kind: 'prevention',
      source: { repo: 'org/repo', pr: 123, head: baseSha }, laneDir };
  };
  const ref = 'refs/heads/lane/card-batch-prevention-1';
  const statePath = join(stateDir, 'org-repo-prevention.json');
  const state = () => JSON.parse(readFileSync(statePath, 'utf8'));
  const head = () => git(remote, ['rev-parse', '--verify', ref]).trim();
  const count = () => Number(git(remote, ['rev-list', '--count', `${baseSha}..${ref}`]).trim());
  const bytes = path => git(remote, ['show', `${ref}:${path}`], { encoding: 'buffer' });
  return { root, laneDir, remote, stateDir, options, card, ref, baseSha, statePath, state, head, count, bytes,
    tick: delta => { time += delta; }, now: () => time };
}

async function retry(input, options) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const result = await admitCard(input, options);
    if (!['lease-held', 'ff-reject'].includes(result.reason)) return result;
    await setTimeout(5);
  }
  throw new Error('bounded admission retries exhausted');
}

function assertRecorded(f, inputs) {
  expect(f.count()).toBe(inputs.length);
  expect(f.state().headSha).toBe(f.head());
  expect(f.state().members).toHaveLength(inputs.length);
  for (const input of inputs) {
    expect(f.bytes(input.cardPath)).toEqual(readFileSync(join(input.laneDir, input.cardPath)));
    const member = f.state().members.find(member => member.idemKey === input.idemKey);
    expect(member).toMatchObject({ cardId: input.cardId, source: input.source, admittedAt: expect.any(String) });
    expect(git(f.remote, ['diff-tree', '--no-commit-id', '--name-status', '-r', member.commitSha]).trim()).toBe(`A\t${input.cardPath}`);
    const message = git(f.remote, ['show', '-s', '--format=%B', member.commitSha]);
    expect(message).toContain(input.cardId);
    expect(message).toContain(input.idemKey);
  }
  expect(readdirSync(f.stateDir)).toEqual(['org-repo-prevention.json']);
}

describe('durable card batch IO', () => {
  it('admits two concurrent producers with exactly one byte-identical commit each', async () => {
    const f = fixture();
    const first = f.card();
    const second = f.card('5193', Buffer.from('different\0bytes\r\n'));
    const otherLane = join(f.root, 'other-producer');
    git(f.root, ['clone', '-q', f.laneDir, otherLane]);
    mkdirSync(join(otherLane, 'backlog'));
    writeFileSync(join(otherLane, second.cardPath), readFileSync(join(f.laneDir, second.cardPath)));
    second.laneDir = otherLane;
    const results = await Promise.all([
      retry(first, f.options), retry(second, { ...f.options, remote: f.remote, owner: 'producer-b' }),
    ]);
    expect(results.map(result => result.action)).toEqual(['admit', 'admit']);
    assertRecorded(f, [first, second]);
    expect(git(f.laneDir, ['rev-parse', 'HEAD']).trim()).toBe(f.baseSha);
    expect(git(otherLane, ['rev-parse', 'HEAD']).trim()).toBe(f.baseSha);
  });

  it('returns original membership on idempotent retry without rewriting the state', async () => {
    const f = fixture();
    const input = f.card();
    const original = await admitCard(input, f.options);
    const before = readFileSync(f.statePath);
    f.tick(1000);
    const again = await admitCard(input, { ...f.options, owner: 'other' });
    expect(again).toMatchObject({ action: 'dedupe', member: original.member });
    expect(readFileSync(f.statePath)).toEqual(before);
    assertRecorded(f, [input]);
  });

  it.each(['after-commit', 'after-push', 'after-record'])('recovers first admission crash %s', async crashAt => {
    const f = fixture();
    const input = f.card();
    await expect(admitCard(input, { ...f.options, crashAt })).rejects.toMatchObject({ code: 'CARD_BATCH_CRASH', point: crashAt });
    expect(existsSync(`${f.statePath}.lock`)).toBe(false);
    expect(existsSync(f.statePath)).toBe(crashAt === 'after-record');
    if (crashAt !== 'after-commit') expect(f.count()).toBe(1);
    await admitCard(input, f.options);
    assertRecorded(f, [input]);
    expect((await admitCard(input, f.options)).action).toBe('dedupe');
    expect(f.count()).toBe(1);
  });

  it.each(['after-commit', 'after-push', 'after-record'])('recovers an existing batch crash %s', async crashAt => {
    const f = fixture();
    const first = f.card();
    const second = f.card('5193');
    await admitCard(first, f.options);
    await expect(admitCard(second, { ...f.options, crashAt })).rejects.toMatchObject({ code: 'CARD_BATCH_CRASH' });
    await admitCard(second, f.options);
    assertRecorded(f, [first, second]);
  });

  it('reconciles another producer’s unrecorded push before adding the next card', async () => {
    const f = fixture();
    const first = f.card();
    const second = f.card('5193');
    await expect(admitCard(first, { ...f.options, crashAt: 'after-push' })).rejects.toMatchObject({ code: 'CARD_BATCH_CRASH' });
    expect((await admitCard(second, f.options)).action).toBe('admit');
    assertRecorded(f, [first, second]);
  });

  it('takes over an expired lease and records the new owner', async () => {
    const f = fixture();
    const input = f.card();
    writeFileSync(`${f.statePath}.lock`, JSON.stringify({ owner: 'old', expiresAt: f.now() - 1 }));
    expect((await admitCard(input, f.options)).action).toBe('admit');
    expect(f.state().lease.owner).toBe(f.options.owner);
    assertRecorded(f, [input]);
  });

  it('refuses a live lease without touching state, remote, or the owner’s lock', async () => {
    const f = fixture();
    await admitCard(f.card(), f.options);
    const input = f.card('5193');
    const before = readFileSync(f.statePath);
    const head = f.head();
    const held = JSON.stringify({ owner: 'other', expiresAt: f.now() + 10000, token: 'other-token' });
    writeFileSync(`${f.statePath}.lock`, held);
    expect(await admitCard(input, f.options)).toEqual({ action: 'refuse', reason: 'lease-held' });
    expect(readFileSync(f.statePath)).toEqual(before);
    expect(f.head()).toBe(head);
    expect(readFileSync(`${f.statePath}.lock`, 'utf8')).toBe(held);
  });

  it('refuses an unrelated remote head even for a previously admitted key', async () => {
    const f = fixture();
    const input = f.card();
    await admitCard(input, f.options);
    const before = readFileSync(f.statePath);
    const tree = git(f.remote, ['rev-parse', `${f.ref}^{tree}`]).trim();
    const foreign = git(f.remote, ['commit-tree', tree, '-p', f.head(), '-m', 'unrelated commit']).trim();
    git(f.remote, ['update-ref', f.ref, foreign]);
    expect(await admitCard(input, f.options)).toEqual({ action: 'refuse', reason: 'head-mismatch' });
    expect(readFileSync(f.statePath)).toEqual(before);
    expect(f.head()).toBe(foreign);
  });

  it.each([
    ['invalid-policy', {}, { policy: {} }],
    ['kind-disabled', {}, { policy: loadCardBatchPolicy({ prevention: { enabled: false } }) }],
    ['unknown-kind', { kind: 'unknown' }, {}],
    ['ineligible-change', { cardPath: 'package.json' }, {}],
  ])('refuses %s with state and ref untouched', async (reason, changes, options) => {
    const f = fixture();
    await admitCard(f.card(), f.options);
    const input = { ...f.card('5193'), ...changes };
    const before = readFileSync(f.statePath);
    const head = f.head();
    expect(await admitCard(input, { ...f.options, ...options })).toEqual({ action: 'refuse', reason });
    expect(readFileSync(f.statePath)).toEqual(before);
    expect(f.head()).toBe(head);
    expect(readdirSync(f.stateDir)).toEqual(['org-repo-prevention.json']);
  });

  it.each(['existing', 'executable', 'symlink'])('refuses a %s file without mutation', async type => {
    const f = fixture();
    const first = f.card();
    await admitCard(first, f.options);
    const input = type === 'existing' ? { ...first, idemKey: 'new-key' } : f.card('5193');
    if (type === 'executable') chmodSync(join(f.laneDir, input.cardPath), 0o755);
    if (type === 'symlink') {
      rmSync(join(f.laneDir, input.cardPath));
      symlinkSync(join(f.laneDir, first.cardPath), join(f.laneDir, input.cardPath));
    }
    const before = readFileSync(f.statePath);
    const head = f.head();
    expect(await admitCard(input, f.options)).toEqual({ action: 'refuse', reason: 'ineligible-change' });
    expect(readFileSync(f.statePath)).toEqual(before);
    expect(f.head()).toBe(head);
  });

  it('refuses sealed batches and uses the saved sequence for a successor', async () => {
    const f = fixture();
    await admitCard(f.card(), f.options);
    const sealed = { ...f.state(), sealedAt: new Date(f.now()).toISOString() };
    writeFileSync(f.statePath, JSON.stringify(sealed));
    const input = f.card('5193');
    expect(await admitCard(input, f.options)).toEqual({ action: 'refuse', reason: 'batch-sealed' });
    const oldHead = f.head();
    writeFileSync(f.statePath, JSON.stringify({ seq: sealed.seq }));
    const result = await admitCard(input, f.options);
    expect(result.batchRef).toBe('lane/card-batch-prevention-2');
    expect(f.head()).toBe(oldHead);
  });

  describe('lease edge cases', () => {
    const lockOf = f => `${f.statePath}.lock`;
    const successor = f => JSON.stringify({ owner: 'successor', expiresAt: f.now() + 600_000, token: 'successor-token' });
    const age = (path, f, byMs) => { const seconds = (f.now() - byMs) / 1000; utimesSync(path, seconds, seconds); };

    it('does not take a lock a successor created after the expiry was observed', async () => {
      const f = fixture();
      const lock = lockOf(f);
      writeFileSync(lock, JSON.stringify({ owner: 'old', expiresAt: f.now() - 1, token: 'old-token' }));
      const live = successor(f);
      const hook = point => { if (point === 'before-stale-removal') { rmSync(lock); writeFileSync(lock, live); } };
      expect(await admitCard(f.card(), { ...f.options, hook })).toEqual({ action: 'refuse', reason: 'lease-held' });
      expect(readFileSync(lock, 'utf8')).toBe(live);
      expect(readdirSync(f.stateDir)).toEqual(['org-repo-prevention.json.lock']);
      expect(existsSync(f.statePath)).toBe(false);
    });

    it.each(['', '{"owner":"killed mid-wri'])('takes over an old lock left unparseable by a killed producer (%j)', async content => {
      const f = fixture();
      const input = f.card();
      writeFileSync(lockOf(f), content);
      age(lockOf(f), f, 120_000);
      expect((await admitCard(input, f.options)).action).toBe('admit');
      assertRecorded(f, [input]);
    });

    it('refuses while a fresh unparseable lock may still be mid-write', async () => {
      const f = fixture();
      writeFileSync(lockOf(f), '');
      age(lockOf(f), f, 1000);
      expect(await admitCard(f.card(), f.options)).toEqual({ action: 'refuse', reason: 'lease-held' });
      expect(readFileSync(lockOf(f), 'utf8')).toBe('');
      expect(existsSync(f.statePath)).toBe(false);
    });

    it.each(['after-commit', 'after-push'])('refuses without releasing a successor lease taken before %s is checked', async point => {
      const f = fixture();
      const live = successor(f);
      const hook = p => { if (p === point) writeFileSync(lockOf(f), live); };
      expect(await admitCard(f.card(), { ...f.options, hook })).toEqual({ action: 'refuse', reason: 'lease-held' });
      expect(readFileSync(lockOf(f), 'utf8')).toBe(live);
      expect(existsSync(f.statePath)).toBe(false);
    });

    it('still returns the admission when a successor is mid-write on the lock at release', async () => {
      const f = fixture();
      const hook = p => { if (p === 'after-record') writeFileSync(lockOf(f), ''); };
      const result = await admitCard(f.card(), { ...f.options, hook });
      expect(result.action).toBe('admit');
      expect(readFileSync(lockOf(f), 'utf8')).toBe('');
    });
  });

  it('refuses a non-fast-forward push, leaving state alone and releasing the lease', async () => {
    const f = fixture();
    await admitCard(f.card(), f.options);
    const before = readFileSync(f.statePath);
    const hook = point => {
      if (point !== 'after-commit') return;
      const tree = git(f.remote, ['rev-parse', `${f.ref}^{tree}`]).trim();
      git(f.remote, ['update-ref', f.ref, git(f.remote, ['commit-tree', tree, '-p', f.head(), '-m', 'racing writer']).trim()]);
    };
    expect(await admitCard(f.card('5193'), { ...f.options, hook })).toEqual({ action: 'refuse', reason: 'ff-reject' });
    expect(readFileSync(f.statePath)).toEqual(before);
    expect(existsSync(`${f.statePath}.lock`)).toBe(false);
  });

  it('bounds captured git output at 16 MiB and lets no caller raise it', () => {
    const f = fixture();
    const run = gitIn(f.laneDir);
    const blob = (size) => git(f.laneDir, ['hash-object', '-w', '--stdin'], { input: 'x'.repeat(size) }).trim();
    expect(run(['cat-file', 'blob', blob(2 * 1024 * 1024)])).toHaveLength(2 * 1024 * 1024);
    const over = blob(16 * 1024 * 1024 + 1);
    expect(() => run(['cat-file', 'blob', over])).toThrow(/ENOBUFS/);
    expect(() => run(['cat-file', 'blob', over], { maxBuffer: 64 * 1024 * 1024 })).toThrow(/ENOBUFS/);
  }, 30_000);

  describe('git argv from untrusted values', () => {
    it.each(['--upload-pack=touch ${marker}', '-x', 'HEAD', 'abc123', ''])('rejects baseSha %j before any git runs', async template => {
      const f = fixture();
      const marker = join(f.root, 'pwned');
      const input = { ...f.card(), baseSha: template.replace('${marker}', marker) };
      await expect(admitCard(input, f.options)).rejects.toThrow(TypeError);
      expect(existsSync(marker)).toBe(false);
      expect(readdirSync(f.stateDir)).toEqual([]);
    });

    it('refuses a state file whose headSha is not a commit id', async () => {
      const f = fixture();
      await admitCard(f.card(), f.options);
      const marker = join(f.root, 'pwned');
      writeFileSync(f.statePath, JSON.stringify({ ...f.state(), headSha: `--upload-pack=touch ${marker}` }));
      const before = readFileSync(f.statePath);
      expect(await admitCard(f.card('5193'), f.options)).toEqual({ action: 'refuse', reason: 'head-mismatch' });
      expect(existsSync(marker)).toBe(false);
      expect(readFileSync(f.statePath)).toEqual(before);
    });
  });

  it('has no force-push option anywhere in its source', () => {
    expect(readFileSync(new URL('../card-batch-io.mjs', import.meta.url), 'utf8')).not.toContain('--force');
  });
});
