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


import { checkCapLedger } from '../card-batch.mjs';
import { vi } from 'vitest';
import * as capGh from '../../lib/gh-throttle.mjs';
function capFixture() {
  const root = mkdtempSync(join(tmpdir(), 'prevention-cap-'));
  roots.push(root);
  const laneDir = join(root, 'lane'), remote = join(root, 'origin.git'), stateDir = join(root, 'state');
  mkdirSync(laneDir); mkdirSync(stateDir);
  const local = gitIn(laneDir);
  local(['init', '--bare', '-q', remote]); local(['init', '-q']);
  writeFileSync(join(laneDir, 'base'), 'base'); local(['add', 'base']); local(['commit', '-qm', 'base']);
  const baseSha = local(['rev-parse', 'HEAD']).trim();
  local(['remote', 'add', 'origin', remote]);
  mkdirSync(join(laneDir, 'backlog'));
  const statePath = join(stateDir, 'org-repo-prevention.json'), ledgerPath = statePath + '.cap.log';
  writeFileSync(statePath, JSON.stringify({ seq: 0 }));
  let time = Date.parse('2026-12-03T18:00:00Z');
  const calls = [];
  const options = { stateDir, remote, owner: 'cap-fixture', clock: () => time,
    batchCap: { maxPerDay: 6, maxOpenPrs: 2 }, readCapPage: ({ query }) => { calls.push(query); return []; }, log: () => {} };
  const card = (id = '599') => {
    const cardPath = `backlog/${id}-cap.md`; writeFileSync(join(laneDir, cardPath), 'card ' + id);
    return { kind: 'prevention', laneDir, cardPath, cardId: id, idemKey: 'card:' + id, baseSha, source: { repo: 'org/repo' } };
  };
  const ledgerText = () => existsSync(ledgerPath) ? readFileSync(ledgerPath, 'utf8') : '';
  const ledger = () => ledgerText().trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
  const refs = () => gitIn(remote)(['for-each-ref', '--format=%(refname)', 'refs/heads/']).trim();
  const row = suffix => ({ ref: 'lane/card-batch-prevention-' + suffix, repo: 'org/repo', created: '2026-12-03T17:00:00Z' });
  return { root, laneDir, remote, stateDir, statePath, ledgerPath, calls, options, card, ledgerText, ledger, refs, row,
    tick: delta => { time += delta; } };
}

describe('prevention cap admission IO', () => {
  it.each([
    ['day cap refuses at the bound', { maxPerDay: 6, maxOpenPrs: null }, 'day', 6, 'batch-cap-day', 'at-bound', 1],
    ['extraction after the daily bound, at the bound', { maxPerDay: 6, maxOpenPrs: null }, 'remainder', 6, 'batch-cap-day', 'at-bound', 1],
    ['open cap counts prevention batch heads and remainders only', { maxPerDay: null, maxOpenPrs: 2 }, 'open', 2, 'batch-cap-open', 'at-bound', 1],
    ['closure between pages cannot undercount', { maxPerDay: null, maxOpenPrs: 2 }, 'full-open', 100, 'batch-cap-unknown', 'page-full', 1],
    ['day page full inside today refuses', { maxPerDay: 6, maxOpenPrs: null }, 'day', 100, 'batch-cap-unknown', 'day-incomplete', 1],
    ['zero day caps pause without reads', { maxPerDay: 0, maxOpenPrs: null }, 'throw', 0, 'batch-cap-day', 'zero', 0],
    ['zero open caps pause without reads', { maxPerDay: null, maxOpenPrs: 0 }, 'throw', 0, 'batch-cap-open', 'zero', 0],
    ['IO precedence: zero open beats a failing day read', { maxPerDay: 6, maxOpenPrs: 0 }, 'throw', 0, 'batch-cap-open', 'zero', 0],
    ['IO precedence: zero day beats a failing open read', { maxPerDay: 0, maxOpenPrs: 2 }, 'throw', 0, 'batch-cap-day', 'zero', 0],
    ['IO precedence: day refusal skips the open read', { maxPerDay: 6, maxOpenPrs: 2 }, 'day', 6, 'batch-cap-day', 'at-bound', 1],
    ['invalid cap refuses without reads', { maxPerDay: '6', maxOpenPrs: 2 }, 'throw', 0, 'batch-cap-unknown', 'invalid-cap', 0],
  ])('%s', async (_name, batchCap, kind, count, reason, detail, reads) => {
    const f = capFixture(), before = readFileSync(f.statePath);
    const readCapPage = ({ query }) => {
      f.calls.push(query); expect(query).not.toContain('page=');
      if (kind === 'throw') throw new Error('no read allowed');
      if (kind === 'open') return [f.row('7'), f.row('5-r1'), { ref: 'lane/card-batch-filing-3' }, { ref: 'card-extract-4' }, { ref: 'other' }];
      const rows = Array.from({ length: count }, (_, i) => f.row(String(i + 10)));
      return kind === 'remainder' ? [...rows, f.row('5-r1')] : rows;
    };
    expect(await admitCard(f.card(), { ...f.options, batchCap, readCapPage })).toEqual({ action: 'refuse', reason });
    expect(readFileSync(f.statePath)).toEqual(before); expect(f.refs()).toBe('');
    expect(existsSync(f.statePath + '.lock')).toBe(false); expect(f.calls).toHaveLength(reads);
    expect(f.ledger()).toEqual([expect.objectContaining({ decision: 'refused', reason, detail, cap: expect.any(Object) })]);
  });
  it.each([
    ['throw', 'read-failed'], ['non-array', 'read-failed'], ['bad row', 'bad-row'], ['bad date', 'bad-created'],
  ])('unreadable page refuses: %s', async (mode, detail) => {
    const f = capFixture(), before = readFileSync(f.statePath);
    const readCapPage = () => {
      if (mode === 'throw') throw new Error('unreadable');
      if (mode === 'non-array') return {};
      return mode === 'bad row' ? [{}] : [{ ...f.row('1'), created: 'x' }];
    };
    expect(await admitCard(f.card(), { ...f.options, readCapPage })).toMatchObject({ reason: 'batch-cap-unknown' });
    expect(f.ledger()[0].detail).toBe(detail); expect(f.refs()).toBe(''); expect(readFileSync(f.statePath)).toEqual(before);
    expect(existsSync(f.statePath + '.lock')).toBe(false);
  });
  it.each(['near', 'during'])('lease %s cap read writes nothing', async mode => {
    const f = capFixture(), before = readFileSync(f.statePath);
    const options = { ...f.options, leaseMs: mode === 'near' ? 34_999 : 60_000,
      readCapPage: ({ query }) => { f.calls.push(query); f.tick(60_000); return []; } };
    expect(await admitCard(f.card(), options)).toEqual({ action: 'refuse', reason: 'lease-held' });
    expect(f.calls).toHaveLength(mode === 'near' ? 0 : 1); expect(f.ledgerText()).toBe('');
    expect(f.refs()).toBe(''); expect(readFileSync(f.statePath)).toEqual(before); expect(existsSync(f.statePath + '.lock')).toBe(false);
  });
  it.each([
    ['extraction after the daily bound, below it', 'remainder', 5],
    ['a PR created yesterday ET does not count', 'yesterday', 0],
    ['a full day page ending before today is complete', 'full', 0],
    ['both caps off read nothing', 'off', null],
    ['no batchCap behaves as main', 'absent', null],
  ])('%s', async (_name, mode, createdToday) => {
    const f = capFixture();
    const batchCap = mode === 'off' ? { maxPerDay: null, maxOpenPrs: null } : mode === 'absent' ? undefined : { maxPerDay: 6, maxOpenPrs: null };
    const readCapPage = ({ query }) => {
      f.calls.push(query);
      if (mode === 'remainder') return [...Array.from({ length: 5 }, (_, i) => f.row(String(i))), f.row('3-r1')];
      return Array.from({ length: mode === 'full' ? 100 : 6 }, (_, i) => ({ ...f.row(String(i)), created: '2026-12-03T04:59:00Z' }));
    };
    const result = await admitCard(f.card(), { ...f.options, batchCap, readCapPage });
    expect(result.action).toBe('admit'); expect(f.refs()).toBe('refs/heads/lane/card-batch-prevention-1');
    expect(JSON.parse(readFileSync(f.statePath, 'utf8')).batchRef).toBe(result.batchRef);
    expect(gitIn(f.remote)(['rev-list', '--count', `${result.member.commitSha}^..${result.member.commitSha}`]).trim()).toBe('1');
    if (mode === 'absent') expect(f.ledger()).toEqual([]);
    else expect(f.ledger()).toEqual([expect.objectContaining({ decision: 'opened', confirmedBy: 'push', cap: expect.objectContaining({ createdToday }) })]);
    if (['off', 'absent'].includes(mode)) expect(f.calls).toHaveLength(0);
  });
  it('cap never blocks a join or a dedupe', async () => {
    const f = capFixture(); await admitCard(f.card(), { ...f.options, batchCap: undefined });
    const options = { ...f.options, batchCap: { maxPerDay: 0, maxOpenPrs: 0 } };
    expect((await admitCard(f.card('600'), options)).action).toBe('admit');
    expect((await admitCard(f.card('600'), options)).action).toBe('dedupe');
    expect(f.calls).toHaveLength(0); expect(f.ledger()).toEqual([]);
  });
  it('an opening is confirmed once after push', async () => {
    const f = capFixture(); const result = await admitCard(f.card(), f.options);
    const data = JSON.parse(gitIn(f.remote)(['show', '-s', '--format=%B', result.member.commitSha]).split('\n').find(line => line.startsWith('Card-Batch: ')).slice(12));
    expect(f.ledger()).toEqual([expect.objectContaining({ decision: 'opened', confirmedBy: 'push', cap: data.cap })]);
    expect(data.cap).toEqual({ maxPerDay: 6, maxOpenPrs: 2, createdToday: 0, openPrs: 0 });
  });
  it.each(['after-commit', 'after-push', 'after-ledger'])('%s retry produces one confirmed opening', async crashAt => {
    const f = capFixture(), card = f.card();
    await expect(admitCard(card, { ...f.options, crashAt })).rejects.toMatchObject({ code: 'CARD_BATCH_CRASH' });
    expect(f.ledger()).toHaveLength(crashAt === 'after-ledger' ? 1 : 0);
    await admitCard(card, f.options); await admitCard(card, f.options);
    expect(f.ledger()).toEqual([expect.objectContaining({ decision: 'opened', confirmedBy: crashAt === 'after-push' ? 'recovery' : 'push' })]);
  });
  it.each(['after-push', 'after-record', 'after-commit'])('capped retry after a first-admission crash recovers with no read: %s', async crashAt => {
    const f = capFixture(), card = f.card();
    await expect(admitCard(card, { ...f.options, crashAt })).rejects.toMatchObject({ code: 'CARD_BATCH_CRASH' });
    f.calls.length = 0;
    const result = await admitCard(card, { ...f.options, batchCap: { maxPerDay: 0, maxOpenPrs: 0 } });
    expect(result).toMatchObject(crashAt === 'after-commit' ? { reason: 'batch-cap-day' } : { action: 'dedupe' });
    expect(f.calls).toHaveLength(0);
  });
  it('capped second producer reconciles an unrecorded push', async () => {
    const f = capFixture();
    await expect(admitCard(f.card(), { ...f.options, crashAt: 'after-push' })).rejects.toMatchObject({ code: 'CARD_BATCH_CRASH' });
    f.calls.length = 0;
    expect((await admitCard(f.card('600'), { ...f.options, batchCap: { maxPerDay: 0, maxOpenPrs: 0 } })).action).toBe('admit');
    expect(JSON.parse(readFileSync(f.statePath, 'utf8')).members).toHaveLength(2); expect(f.calls).toHaveLength(0);
  });
  it('predeployment unrecorded push recovers after cap deployment', async () => {
    const f = capFixture();
    await expect(admitCard(f.card(), { ...f.options, batchCap: undefined, crashAt: 'after-push' })).rejects.toMatchObject({ code: 'CARD_BATCH_CRASH' });
    expect((await admitCard(f.card('600'), f.options)).action).toBe('admit');
    expect(f.calls).toHaveLength(0);
    expect(f.ledger()).toEqual([expect.objectContaining({ confirmedBy: 'recovery', cap: null, legacy: true })]);
    expect(checkCapLedger({ ledgerText: f.ledgerText(), prs: [{ ...f.row('1'), created: '2026-12-03T18:00:00Z' }], since: '2026-12-03T17:00:00Z' }).status).toBe('pass');
  });
  it.each(['refusal', 'opening'])('ledger append failure: %s', async mode => {
    const f = capFixture(), card = f.card();
    if (mode === 'refusal') mkdirSync(f.ledgerPath);
    const hook = point => { if (mode === 'opening' && point === 'after-push') mkdirSync(f.ledgerPath); };
    await expect(admitCard(card, { ...f.options, hook, batchCap: mode === 'refusal' ? { maxPerDay: 0, maxOpenPrs: null } : f.options.batchCap })).rejects.toThrow();
    expect(f.refs()).toBe(mode === 'refusal' ? '' : 'refs/heads/lane/card-batch-prevention-1');
    expect(JSON.parse(readFileSync(f.statePath, 'utf8'))).toEqual({ seq: 0 });
    rmSync(f.ledgerPath, { recursive: true });
    if (mode === 'opening') {
      await admitCard(card, f.options); expect(f.ledger()[0].confirmedBy).toBe('recovery');
    }
  });
  it.each(['unreadable', 'malformed', 'duplicate'])('an existing %s ledger blocks a new push and preserves the card', async mode => {
    const f = capFixture(), card = f.card(), before = readFileSync(f.statePath);
    const opening = { at: '2026-12-03T17:00:00Z', decision: 'opened', confirmedBy: 'push', batchRef: 'lane/card-batch-prevention-9',
      cap: { maxPerDay: 6, maxOpenPrs: 2, createdToday: 0, openPrs: 0 } };
    const evidence = mode === 'duplicate' ? `${JSON.stringify(opening)}\n`.repeat(2) : '{"at":"x","decision":"opened"}\n';
    if (mode === 'unreadable') mkdirSync(f.ledgerPath);
    else writeFileSync(f.ledgerPath, evidence);
    await expect(admitCard(card, f.options)).rejects.toThrow();
    expect(f.refs()).toBe('');
    expect(readFileSync(f.statePath)).toEqual(before);
    expect(readFileSync(join(f.laneDir, card.cardPath), 'utf8')).toBe('card 599');
    expect(existsSync(f.statePath + '.lock')).toBe(false);
    if (mode === 'unreadable') expect(readdirSync(f.ledgerPath)).toEqual([]);
    else expect(f.ledgerText()).toBe(evidence);
  });
  it('partial opening append recovers once', async () => {
    const f = capFixture(), card = f.card(), logs = [];
    const earlier = JSON.stringify({ at: '2026-12-03T17:00:00Z', decision: 'refused', reason: 'batch-cap-day' }) + '\n';
    writeFileSync(f.ledgerPath, earlier);
    await expect(admitCard(card, { ...f.options, crashAt: 'after-ledger', hook: point => {
      if (point === 'after-ledger') writeFileSync(f.ledgerPath, earlier + '{"decision":"opened"');
    } })).rejects.toMatchObject({ code: 'CARD_BATCH_CRASH' });
    await admitCard(card, { ...f.options, log: line => logs.push(line) }); await admitCard(card, f.options);
    expect(logs.join('')).toContain('torn tail cut'); expect(f.ledgerText().startsWith(earlier)).toBe(true);
    expect(f.ledger().filter(row => row.decision === 'opened')).toEqual([expect.objectContaining({ confirmedBy: 'recovery', cap: { maxPerDay: 6, maxOpenPrs: 2, createdToday: 0, openPrs: 0 } })]);
  });
  it('partial refusal append preserves subsequent records', async () => {
    const f = capFixture();
    const earlier = [1, 2].map(() => JSON.stringify({ at: '2026-12-03T17:00:00Z', decision: 'refused', reason: 'batch-cap-day' }) + '\n').join('');
    writeFileSync(f.ledgerPath, earlier + '{"decision":"refused"');
    await admitCard(f.card(), { ...f.options, batchCap: { maxPerDay: 0, maxOpenPrs: null } });
    expect(f.ledgerText().startsWith(earlier)).toBe(true); expect(f.ledgerText().endsWith('\n')).toBe(true); expect(f.ledger()).toHaveLength(3);
    expect(checkCapLedger({ ledgerText: f.ledgerText(), prs: [], since: '2026-12-03T17:00:00Z' }).status).toBe('pass');
  });
  it('push failure does not record an opening', async () => {
    const f = capFixture();
    writeFileSync(join(f.remote, 'hooks', 'pre-receive'), '#!/bin/sh\necho "[rejected] fixture" >&2\nexit 1\n');
    chmodSync(join(f.remote, 'hooks', 'pre-receive'), 0o755);
    expect(await admitCard(f.card(), f.options)).toMatchObject({ reason: 'ff-reject' }); expect(f.ledger()).toEqual([]); expect(f.refs()).toBe('');
  });
  it('actual admission ledger passes checkCapLedger', async () => {
    const f = capFixture(), first = await admitCard(f.card(), f.options);
    writeFileSync(f.statePath, JSON.stringify({ seq: 1 }));
    const second = f.card('600');
    await expect(admitCard(second, { ...f.options, crashAt: 'after-push' })).rejects.toMatchObject({ code: 'CARD_BATCH_CRASH' });
    await admitCard(second, f.options);
    writeFileSync(f.statePath, JSON.stringify({ seq: 2 }));
    await admitCard(f.card('601'), { ...f.options, batchCap: { maxPerDay: 0, maxOpenPrs: null } });
    expect(f.ledger().map(row => row.decision)).toEqual(['opened', 'opened', 'refused']);
    expect(checkCapLedger({ ledgerText: f.ledgerText(), prs: [f.row('1'), f.row('2')], since: '2026-12-03T16:00:00Z' }).status).toBe('pass');
    expect(first.action).toBe('admit');
  });
  it('concurrent openers under the cap open one batch', async () => {
    const f = capFixture(), cards = [f.card(), f.card('600')];
    const results = await Promise.all(cards.map((card, i) => admitCard(card, { ...f.options, owner: 'producer-' + i })));
    const refused = results.findIndex(result => result.action === 'refuse');
    if (refused >= 0) await admitCard(cards[refused], f.options);
    expect(f.ledger().filter(row => row.decision === 'opened')).toHaveLength(1);
    expect(JSON.parse(readFileSync(f.statePath, 'utf8')).members).toHaveLength(2);
  });
});


it('malformed complete ledger evidence refuses publication without discarding it', async () => {
  const f = capFixture(), before = readFileSync(f.statePath);
  writeFileSync(f.ledgerPath, '{"at":"x","decision":"opened"}\n');
  await expect(admitCard(f.card(), { ...f.options, batchCap: { maxPerDay: 0, maxOpenPrs: null } })).rejects.toThrow();
  expect(readFileSync(f.statePath)).toEqual(before); expect(f.refs()).toBe('');
  expect(f.ledgerText()).toBe('{"at":"x","decision":"opened"}\n');
});

it('a day rollover during cap reads holds the opening', async () => {
  const f = capFixture();
  const result = await admitCard(f.card(), { ...f.options, readCapPage: () => { f.tick(24 * 60 * 60 * 1000); return []; }, leaseMs: 2 * 24 * 60 * 60 * 1000 });
  expect(result).toMatchObject({ action: 'refuse', reason: 'batch-cap-unknown' });
  expect(f.refs()).toBe(''); expect(f.ledger()[0].detail).toBe('day-changed');
});

describe('repository-qualified prevention cap admission', () => {
  it.each(['day', 'open', 'both'])('fork lookalikes consume neither bound: %s', async kind => {
    const f = capFixture();
    const batchCap = { maxPerDay: kind === 'open' ? null : 6, maxOpenPrs: kind === 'day' ? null : 2 };
    const forks = ['20', '21'].map(suffix => ({ ...f.row(suffix), repo: 'contributor/repo' }));
    const result = await admitCard(f.card(), { ...f.options, batchCap, readCapPage: ({ query }) => {
      f.calls.push(query);
      return query.startsWith('state=all')
        ? [...Array.from({ length: 5 }, (_, i) => ({ ...f.row(String(i + 10)), repo: 'org/repo' })), ...forks]
        : [{ ...f.row('7-r1'), repo: 'org/repo' }, ...forks, { ...f.row('22-r1'), repo: 'contributor/repo' }];
    } });
    expect(result.action).toBe('admit');
    expect(f.calls).toEqual([...(kind === 'open' ? [] : ['state=all&sort=created&direction=desc']), ...(kind === 'day' ? [] : ['state=open'])]);
    expect(f.ledger()).toEqual([expect.objectContaining({ decision: 'opened', cap: {
      ...batchCap, createdToday: kind === 'open' ? null : 5, openPrs: kind === 'day' ? null : 1,
    } })]);
  });

  it.each(['day', 'open'].flatMap(kind => [undefined, null, 42, 'not-a-slug'].map(repo => [kind, repo])))
    ('unreadable head repository holds the %s cap: %s', async (kind, repo) => {
      const f = capFixture(), before = readFileSync(f.statePath);
      const batchCap = { maxPerDay: kind === 'day' ? 6 : null, maxOpenPrs: kind === 'open' ? 2 : null };
      expect(await admitCard(f.card(), { ...f.options, batchCap, readCapPage: () => [{ ...f.row('7'), repo }] }))
        .toEqual({ action: 'refuse', reason: 'batch-cap-unknown' });
      expect(readFileSync(f.statePath)).toEqual(before); expect(f.refs()).toBe('');
      expect(f.ledger()).toEqual([expect.objectContaining({ decision: 'refused', detail: 'bad-repo' })]);
    });

  it.each(['day', 'open'])('same repository identity is case insensitive for the %s bound', async kind => {
    const f = capFixture();
    const batchCap = { maxPerDay: kind === 'day' ? 1 : null, maxOpenPrs: kind === 'open' ? 1 : null };
    expect(await admitCard(f.card(), { ...f.options, batchCap, readCapPage: () => [{ ...f.row('7'), repo: 'ORG/Repo' }] }))
      .toEqual({ action: 'refuse', reason: 'batch-cap-' + kind });
    expect(f.refs()).toBe('');
  });

  it('cap page projection preserves the head repository identity', async () => {
    const f = capFixture();
    const gh = vi.spyOn(capGh, 'execFileSyncThrottled').mockReturnValue('[]');
    try {
      expect((await admitCard(f.card(), { ...f.options, readCapPage: undefined })).action).toBe('admit');
      expect(gh).toHaveBeenCalledTimes(2);
      for (const [command, argv] of gh.mock.calls) {
        expect(command).toBe('gh');
        expect(argv[argv.indexOf('--jq') + 1]).toContain('repo: .head.repo.full_name');
      }
    } finally { gh.mockRestore(); }
  });
});
