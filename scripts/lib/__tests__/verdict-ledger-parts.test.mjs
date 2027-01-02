/**
 * @file verdict-ledger-parts.test.mjs - the ledger as a directory of parts, on real small Git repositories:
 *   both forms read the same, every kind of damage is unreadable, an append writes the last part only, and the
 *   reads and writes that know one file only fail loudly on the directory instead of seeing less.
 */
import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  appendLedgerRows, createGitLedgerStore, readLedgerFromGit, ledgerGitPath, sizedLedgerRun,
  LEDGER_READ_MAX_BYTES_ENV, LEDGER_READ_MAX_TOTAL_BYTES_ENV, LEDGER_TRANSPORT_BRANCH as BRANCH,
} from '../verdict-ledger-io.mjs';
import { readFromTransportBranch, stageOnTransportBranch } from '../git-transport-branch.mjs';
import { formatLedgerPartsIndex, ledgerPartName, ledgerPartSha256 } from '../verdict-ledger-parts.mjs';
import { buildVerdictRecord } from '../verdict-ledger.mjs';
import { withBareOrigin, git, writeLocalIdentity } from '../../operations/__tests__/helpers/real-repo.mjs';

const REPO = 'web-everything/web-everything';
const PATH = ledgerGitPath(REPO);
const row = (pr) => buildVerdictRecord({ repo: REPO, pr, verdict: 'accepted', at: '2026-10-07T12:00:00.000Z', source: 'test' });
const lines = (...prs) => prs.map((pr) => `${JSON.stringify(row(pr))}\n`).join('');
const noLock = (_key, fn) => fn();
const noSleep = () => {};
const quiet = () => {};

/** The files of a sound parts directory for these part texts (the last one is the part written to). */
function partsFiles(texts, { atLeast } = {}) {
  const finished = texts.slice(0, -1).map((text, i) => ({ name: ledgerPartName(i + 1), bytes: Buffer.byteLength(text), sha256: ledgerPartSha256(text) }));
  const open = { name: ledgerPartName(texts.length), atLeast: atLeast ?? Buffer.byteLength(texts.at(-1)) };
  const files = { 'parts.json': formatLedgerPartsIndex({ finished, open }) };
  texts.forEach((text, i) => { files[ledgerPartName(i + 1)] = text; });
  return files;
}

/** A clone that writes the transport branch by hand: `put` makes the ledger path exactly what it is given. */
function seeder(ctx) {
  ctx.seedOriginBranch(BRANCH, { 'README.md': 'transport\n' });
  const dir = join(ctx.tmp, 'seeder');
  git(['clone', '--quiet', '--branch', BRANCH, ctx.origin, dir], { cwd: ctx.tmp });
  writeLocalIdentity(dir);
  return {
    dir,
    put(value, { symlink } = {}) {
      git(['pull', '--quiet', '--no-rebase'], { cwd: dir });
      const abs = join(dir, PATH);
      rmSync(abs, { recursive: true, force: true });
      mkdirSync(dirname(abs), { recursive: true });
      if (symlink) symlinkSync(symlink, abs);
      else if (typeof value === 'string') writeFileSync(abs, value);
      else {
        for (const [name, text] of Object.entries(value)) {
          mkdirSync(dirname(join(abs, name)), { recursive: true });
          writeFileSync(join(abs, name), text);
        }
      }
      git(['add', '-A'], { cwd: dir });
      git(['commit', '--quiet', '-m', 'put'], { cwd: dir });
      git(['push', '--quiet', 'origin', BRANCH], { cwd: dir });
    },
  };
}

const read = (ctx, env = {}) => readLedgerFromGit({ board: ctx.clone, repo: REPO, env, settings: {}, log: quiet });
const append = (ctx, prs, extra = {}) => appendLedgerRows({
  board: ctx.clone, repo: REPO, records: prs.map(row), withAppendLock: noLock, sleep: noSleep, ...extra,
});
const tip = (ctx) => git(['rev-parse', BRANCH], { cwd: ctx.origin }).trim();
const blob = (ctx, file) => git(['rev-parse', `${BRANCH}:${PATH}/${file}`], { cwd: ctx.origin }).trim();
const onOrigin = (ctx, file) => git(['show', `${BRANCH}:${PATH}/${file}`], { cwd: ctx.origin });

describe('append with checkout transformations (scripted Git, real worktree files)', () => {
  it.each([
    { label: 'CRLF checkout, empty open part', open: '', eol: '\n', checkout: (text) => text.replace(/\n/g, '\r\n') },
    { label: 'CRLF checkout, populated open part', open: lines(3), eol: '\n', checkout: (text) => text.replace(/\n/g, '\r\n') },
    { label: 'LF checkout, canonical CRLF blobs', open: lines(3), eol: '\r\n', checkout: (text) => text.replace(/\r\n/g, '\n') },
    { label: 'custom smudge filter', open: lines(3), eol: '\n', checkout: (text) => text.replace(/accepted/g, 'rejected') },
    { label: 'damaged canonical blob, valid checkout', open: lines(3), eol: '\n', checkout: (text) => text, damaged: true },
    { label: 'unreadable canonical blob, valid checkout', open: lines(3), eol: '\n', checkout: (text) => text, unreadable: true },
  ])('uses canonical parts: $label', ({ open, eol, checkout, damaged, unreadable }) => {
    const board = mkdtempSync(join(tmpdir(), 'ledger-checkout-'));
    const files = partsFiles([lines(1, 2).replace(/\n/g, eol), open.replace(/\n/g, eol)]);
    const checkoutFiles = { ...files };
    if (damaged) files['0001.jsonl'] = files['0001.jsonl'].replace('accepted', 'rejected');
    const commit = 'a'.repeat(40);
    const oids = Object.fromEntries(Object.keys(files).map((name, i) => [name, String(i + 1).padStart(40, '0')]));
    const nameForOid = (oid) => Object.keys(oids).find((name) => oids[name] === oid);
    const writes = [];
    const calls = [];
    const run = (args, opts) => {
      calls.push({ args, cwd: opts?.cwd });
      if (args[0] === 'worktree' && args[1] === 'add') {
        const abs = join(args.at(-2), PATH);
        mkdirSync(abs, { recursive: true });
        Object.entries(checkoutFiles).forEach(([name, text]) => writeFileSync(join(abs, name), checkout(text)));
      }
      if (args[0] === 'rev-parse') {
        if (args.at(-1) === 'HEAD^0') return commit;
        expect(args.at(-1)).toMatch(new RegExp(`^${commit}:`));
        return oids[args.at(-1).split('/').at(-1)];
      }
      if (args[0] === 'ls-tree') {
        expect(args).toEqual(['ls-tree', '-l', commit, '--', `${PATH}/`]);
        return Object.entries(files).map(([name, text]) => `100644 blob ${oids[name]} ${Buffer.byteLength(text)}\t${PATH}/${name}`).join('\n');
      }
      if (args[0] === 'cat-file') {
        if (unreadable && args[1] === 'blob' && nameForOid(args[2]) === '0001.jsonl') throw new Error('canonical blob unavailable');
        const text = files[nameForOid(args[2])];
        if (args[1] === '-s') return String(Buffer.byteLength(text));
        expect(args[1]).toBe('blob');
        expect(opts.maxBuffer).toBeGreaterThan(Buffer.byteLength(text));
        return opts.encoding === null ? Buffer.from(text) : text;
      }
      if (args[0] === 'diff') return `${PATH}/0002.jsonl`;
      return '';
    };
    try {
      const attempt = () => appendLedgerRows({
        board, repo: REPO, records: [row(1), row(4)], attempts: 1, run,
        withAppendLock: noLock, sleep: noSleep, now: () => 1,
        write: (path, content) => { if (path.endsWith('.jsonl')) writes.push({ path, content: String(content) }); },
      });
      if (damaged || unreadable) {
        expect(attempt).toThrow(damaged ? /does not match its sha256/ : /canonical blob unavailable/);
        expect(writes).toEqual([]);
        expect(calls.some(({ args }) => args[0] === 'push')).toBe(false);
        return;
      }
      expect(attempt()).toMatchObject({ status: 'appended', rows: 1, duplicates: 1 });
      expect(writes).toHaveLength(1);
      expect(writes[0].path).toBe(join(board, '.operations/transport/wt-1', PATH, '0002.jsonl'));
      expect(writes[0].content.startsWith(files['0002.jsonl'])).toBe(true);
      if (eol === '\n') expect(writes[0].content).not.toContain('\r');
      expect(writes[0].content.trim().split('\n').map(JSON.parse).map((r) => r.pr))
        .toEqual(open === '' ? [4] : [3, 4]);
      expect(calls.filter(({ args }) => ['rev-parse', 'ls-tree', 'cat-file'].includes(args[0]))
        .every(({ cwd }) => cwd === join(board, '.operations/transport/wt-1'))).toBe(true);
      expect(calls.some(({ args }) => args[0] === 'push')).toBe(true);
    } finally {
      rmSync(board, { recursive: true, force: true });
    }
  });
});

describe('a ledger in parts', () => {
  it.each(['', lines(3)])('appends from an autocrlf clone with open bytes %j', async (open) => {
    await withBareOrigin(async (ctx) => {
      seeder(ctx).put(partsFiles([lines(1, 2), open]));
      const kept = [blob(ctx, '0001.jsonl'), blob(ctx, 'parts.json')];
      let checkedOut = 0;
      const run = (args, opts) => {
        const result = execFileSync('git', ['-c', 'core.autocrlf=true', ...args], {
          encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts,
        });
        if (args[0] === 'worktree' && args[1] === 'add') {
          expect(readFileSync(join(args.at(-2), PATH, '0001.jsonl'), 'utf8')).toBe(lines(1, 2).replace(/\n/g, '\r\n'));
          checkedOut++;
        }
        return result;
      };
      expect(append(ctx, [1, 4], { run, attempts: 1 })).toMatchObject({ rows: 1, duplicates: 1 });
      expect(append(ctx, [4, 5], { run, attempts: 1 })).toMatchObject({ rows: 1, duplicates: 1 });
      expect(checkedOut).toBe(2);
      expect([blob(ctx, '0001.jsonl'), blob(ctx, 'parts.json')]).toEqual(kept);
      const openBytes = onOrigin(ctx, '0002.jsonl');
      expect(openBytes.startsWith(open)).toBe(true);
      expect(openBytes).not.toContain('\r');
      expect(read(ctx).records.map((r) => r.pr)).toEqual(open ? [1, 2, 3, 4, 5] : [1, 2, 4, 5]);
    });
  });

  it('reads the same records, text and order as the one file it was cut from', async () => {
    await withBareOrigin(async (ctx) => {
      const seed = seeder(ctx);
      const whole = lines(1, 2, 3, 4, 5);
      seed.put(whole);
      const one = read(ctx);
      seed.put(partsFiles([lines(1, 2), lines(3, 4), lines(5)]));
      const parts = read(ctx);
      expect(parts).toMatchObject({ status: 'ok' });
      expect(parts.text).toBe(whole);
      expect(parts.text).toBe(one.text);
      expect(parts.records).toEqual(one.records);
      const store = await createGitLedgerStore().read({ board: ctx.clone, repo: REPO, env: {}, log: quiet });
      expect(store.rows.map((r) => r.pr)).toEqual([1, 2, 3, 4, 5]);
    });
  });

  const sound = () => partsFiles([lines(1, 2), lines(3)]);
  const damage = {
    'a missing finished part': () => { const f = sound(); delete f['0001.jsonl']; return f; },
    'a missing open part': () => { const f = sound(); delete f['0002.jsonl']; return f; },
    'a part too many': () => ({ ...sound(), '0003.jsonl': lines(4) }),
    'a file that is not a part': () => ({ ...sound(), notes: 'x\n' }),
    'a directory inside': () => ({ ...sound(), 'deeper/0003.jsonl': lines(4) }),
    'a finished part of another length': () => ({ ...sound(), '0001.jsonl': lines(1) }),
    'a finished part of the same length and other bytes': () => ({ ...sound(), '0001.jsonl': lines(2, 1) }),
    'an open part shorter than it ever was': () => ({ ...sound(), '0002.jsonl': '' }),
    'no parts.json': () => { const f = sound(); delete f['parts.json']; return f; },
    'a parts.json that is not JSON': () => ({ ...sound(), 'parts.json': '{' }),
    'a parts.json of another version': () => ({ ...sound(), 'parts.json': sound()['parts.json'].replace('"version": 1', '"version": 2') }),
    'a gap in the numbers': () => ({ ...sound(), 'parts.json': sound()['parts.json'].replace('"name": "0002.jsonl"', '"name": "0003.jsonl"') }),
  };

  it.each(Object.keys(damage))('%s is unreadable and refuses an append', async (name) => {
    await withBareOrigin(async (ctx) => {
      seeder(ctx).put(damage[name]());
      const before = tip(ctx);
      const r = read(ctx);
      expect(r).toMatchObject({ status: 'unreadable', reason: 'ledger-parts-damaged' });
      expect(r.records).toBeUndefined();
      expect(() => append(ctx, [9], { attempts: 1 })).toThrow(/FAILED/);
      expect(tip(ctx)).toBe(before);
    });
  });

  it('a symbolic link at the ledger path is unreadable and refuses an append', async () => {
    await withBareOrigin(async (ctx) => {
      seeder(ctx).put(null, { symlink: 'elsewhere' });
      expect(read(ctx)).toMatchObject({ status: 'unreadable', reason: 'ledger-parts-damaged' });
      expect(() => append(ctx, [9], { attempts: 1 })).toThrow(/FAILED/);
    });
  });

  it('the read cap holds for each part, and the total limit for all of them', async () => {
    await withBareOrigin(async (ctx) => {
      const texts = [lines(1, 2), lines(3)];
      seeder(ctx).put(partsFiles(texts));
      const total = Buffer.byteLength(texts.join(''));
      // One part may be smaller than the cap while all of them together are larger.
      const cap = String(Buffer.byteLength(texts[0]) + 400);
      expect(read(ctx, { [LEDGER_READ_MAX_BYTES_ENV]: cap }).status).toBe('ok');
      expect(read(ctx, { [LEDGER_READ_MAX_BYTES_ENV]: '40' })).toMatchObject({ status: 'unreadable', reason: 'ledger-exceeds-read-cap' });
      expect(read(ctx, { [LEDGER_READ_MAX_TOTAL_BYTES_ENV]: String(total) }).status).toBe('ok');
      const over = read(ctx, { [LEDGER_READ_MAX_TOTAL_BYTES_ENV]: String(total - 1) });
      expect(over).toMatchObject({ status: 'unreadable', reason: 'ledger-exceeds-read-cap' });
      expect(over.error).toMatch(/readMaxTotalBytes/);
    });
  });

  it('an append writes the last part only, and looks for duplicate ids in every part', async () => {
    await withBareOrigin(async (ctx) => {
      seeder(ctx).put(partsFiles([lines(1, 2), lines(3)]));
      const kept = [blob(ctx, '0001.jsonl'), blob(ctx, 'parts.json')];
      expect(append(ctx, [4])).toMatchObject({ status: 'appended', rows: 1, duplicates: 0 });
      expect([blob(ctx, '0001.jsonl'), blob(ctx, 'parts.json')]).toEqual(kept);
      expect(onOrigin(ctx, '0002.jsonl').startsWith(lines(3))).toBe(true);
      expect(read(ctx).records.map((r) => r.pr)).toEqual([1, 2, 3, 4]);
      const before = tip(ctx);
      // Row 1 stands in a finished part (without a stored id): it is not written a second time.
      expect(append(ctx, [1])).toMatchObject({ rows: 0, duplicates: 1 });
      expect(tip(ctx)).toBe(before);
    });
  });

  it('after a lost push race the append is made again on the new tip, and no row is lost', async () => {
    await withBareOrigin(async (ctx) => {
      seeder(ctx).put(partsFiles([lines(1), lines(2)]));
      const rival = join(ctx.tmp, 'rival');
      git(['clone', '--quiet', ctx.origin, rival], { cwd: ctx.tmp });
      writeLocalIdentity(rival);
      let raced = false;
      const retries = [];
      const { execFileSync } = await import('node:child_process');
      const run = (args, opts) => {
        if (args[0] === 'push' && !raced) { raced = true; appendLedgerRows({ board: rival, repo: REPO, records: [row(3)], withAppendLock: noLock, sleep: noSleep }); }
        return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts });
      };
      expect(append(ctx, [4], { run, onRetry: (x) => retries.push(x.attempt) })).toMatchObject({ status: 'appended', attempts: 2, rows: 1 });
      expect(retries).toEqual([1]);
      expect(read(ctx).records.map((r) => r.pr)).toEqual([1, 2, 3, 4]);
    });
  });

  it('a read and a write that know only one file fail on the directory: never an empty or short ledger', async () => {
    await withBareOrigin(async (ctx) => {
      seeder(ctx).put(partsFiles([lines(1), lines(2)]));
      const before = tip(ctx);
      // The earlier reader: the transport read of the one path, with the sized `show`.
      expect(() => readFromTransportBranch({ board: ctx.clone, branch: BRANCH, paths: [PATH], run: sizedLedgerRun({}), fresh: true })).toThrow();
      // The earlier writer: one file whose new bytes are computed from the existing ones.
      expect(() => stageOnTransportBranch({
        board: ctx.clone, branch: BRANCH, message: 'one file', files: [{ path: PATH, content: ({ existing }) => `${existing ?? ''}x\n` }],
      })).toThrow(/EISDIR|directory/i);
      expect(tip(ctx)).toBe(before);
    });
  });
});
