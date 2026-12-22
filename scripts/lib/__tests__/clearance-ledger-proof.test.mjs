// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readClearanceLedgerEvents, proveClearanceHead } from '../clearance-ledger-proof.mjs';
import * as ledger from '../verdict-ledger.mjs';
import { clearanceLedgerRows, withClearanceRepository, CLEARANCE_REPO as repo } from './fixtures/clearance-ledger-rows.mjs';
import { ledgerGitPath } from '../verdict-ledger-io.mjs';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { findRawPushes } from '../push-gate-lint.mjs';
import pushGateAllowlist from '../../push-gate-allowlist.json';

const H = 'abcdef0123456789'.repeat(2) + 'abcdef01', pr = 9;
const FP = 'd'.repeat(64), OTHER = 'e'.repeat(64);
const rows = (reviewedDiff = FP) => clearanceLedgerRows({ repo, pr, headSha: H, reviewedDiff });
const prove = (events = rows(), options = {}) => proveClearanceHead({ repo, pr, headSha: H, readEvents: () => events, ...options });
afterEach(() => vi.restoreAllMocks());

it('refuses same-count raw-push substitutions in the clearance ledger reader', () => {
  const file = 'scripts/lib/clearance-ledger-proof.mjs';
  const entry = pushGateAllowlist.entries[file];
  const source = "import { execFileSync } from 'node:child_process';\n"
    + Array.from({ length: entry.sites }, () => "execFileSync('git', ['push', remote, head]);").join('\n');
  expect(findRawPushes(source, file)).toHaveLength(entry.sites);
  expect(() => findRawPushes(source, file, entry.commands)).toThrow(/not pinned/);
});

describe('clear-human head proof', () => {
  it('CMT8 append order wins over reversed or equal timestamps', () => {
    for (const at of ['2026-12-19T12:00:00Z', '2026-12-20T12:00:00Z']) {
      const events = rows(); events[1].at = at;
      expect(prove(events).status).toBe('proven');
      expect(prove(events.toReversed()).status).toBe('unproven');
    }
  });
  it('CMT13 uppercase normalizes but prefixes and different full heads refuse', () => {
    expect(prove(undefined, { headSha: H.toUpperCase() }).status).toBe('proven');
    for (const headSha of [H.slice(0, 9), null, {}, H.slice(0, 12) + '0'.repeat(28)]) {
      expect(prove(undefined, { headSha }).status).toBe('unproven');
    }
  });
  it('CMT13 malformed inputs and absent readers never throw or prove', () => {
    expect(proveClearanceHead().status).toBe('unproven');
    expect(prove(undefined, { repo: null }).status).toBe('unreadable');
    expect(prove(undefined, { readEvents: undefined }).status).toBe('unreadable');
    expect(prove(undefined, { readEvents: () => Promise.resolve(rows()) }).status).toBe('unreadable');
    vi.spyOn(ledger, 'clearHumanProofHeads').mockReturnValue([]);
    expect(prove().status).toBe('unreadable');
  });
  it.each([[FP, FP, 'proven'], [FP, OTHER, 'unproven'], [null, null, 'proven'],
    [FP, null, 'unproven'], [null, FP, 'unproven']])('CMT13b recorded %s, cited %s: %s', (recorded, sourceDiff, status) => {
    expect(prove(rows(recorded), { sourceDiff }).status).toBe(status);
  });
  it('CMT13b the cited diff must belong to a clear-human row from the ceremony writer', () => {
    const events = rows();
    const accepted = { ...events[0], verdict: 'accepted', coverage: { headSha: H, reviewedDiff: OTHER, reviewedContribution: null } };
    expect(prove([...events, accepted], { sourceDiff: OTHER }).status).toBe('unproven');
    expect(prove(events, { sourceDiff: FP })).toMatchObject({ status: 'proven', verdict: events[0], approval: events[1] });
  });
});

function readerFixture({ text = rows().map(JSON.stringify).join('\n'), detail = { board: 'fixture-board', certain: true },
  store = 'git', origin = repo, result } = {}) {
  const resolveBoard = vi.fn(() => detail), probe = vi.fn(() => ({ slug: origin }));
  const readGit = vi.fn(() => result ?? { status: 'ok', text });
  const readStore = vi.fn((_repo, _env, options) => { expect(options.resolveBoard()).toBe(detail); return store; });
  const options = { env: {}, resolveBoard, readStore, probeOrigin: probe, readGit, exec: vi.fn(),
    homePath: () => 'fixture-home-ledger', readFile: vi.fn(() => text) };
  return { options, resolveBoard, probe, readGit, read: () => readClearanceLedgerEvents(repo, options) };
}

describe('strict production ledger reader', () => {
  it('CMT12 a real clone reads the named board origin and observes newly published transport rows', () => withClearanceRepository(r => {
    const path = ledgerGitPath(repo);
    mkdirSync(join(r.cwd, dirname(path)), { recursive: true });
    r.write(path, rows().map(JSON.stringify).join('\n') + '\n');
    let tip = r.commit('first ceremony');
    r.git('branch', 'ops/review-requests', tip);
    const board = join(r.cwd, 'reader');
    r.git('clone', '--shared', '--quiet', r.cwd, board);
    r.exec('git', ['remote', 'set-url', 'origin', `https://github.invalid/${repo}.git`], { cwd: board });
    const exec = vi.fn((args, options) => {
      expect(options.cwd).toBe(board);
      // Remote IO is injected: shared local objects emulate publication after the clone's last read.
      if (args[0] === 'fetch') {
        expect(args).toEqual(['fetch', '--quiet', 'origin', '+refs/heads/ops/review-requests:refs/remotes/origin/ops/review-requests']);
        return r.exec('git', ['update-ref', 'refs/remotes/origin/ops/review-requests', tip], options);
      }
      return r.exec('git', args, options);
    });
    const options = { env: { WE_VERDICT_LEDGER_BOARD: board, WE_VERDICT_LEDGER_STORE: 'git', WE_OPS_FETCH_TTL_MS: '0' },
      exec, settings: {}, log: vi.fn() };
    expect(readClearanceLedgerEvents(repo, options)).toHaveLength(2);
    const next = clearanceLedgerRows({ repo, pr, headSha: 'b'.repeat(40), reviewedDiff: FP });
    r.write(path, [...rows(), ...next].map(JSON.stringify).join('\n') + '\n');
    r.git('add', path); r.git('commit', '-qm', 'next ceremony'); tip = r.git('rev-parse', 'HEAD');
    r.git('update-ref', 'refs/heads/ops/review-requests', tip);
    expect(readClearanceLedgerEvents(repo, options)).toHaveLength(4);
    expect(exec.mock.calls.filter(([args]) => args[0] === 'fetch')).toHaveLength(2);
    expect(exec.mock.calls.filter(([args]) => args[0] === 'remote')).toHaveLength(2);
  }));
  it.each([repo, 'fixture/sibling'])('CMT12 resolves %s once and passes that board with fresh true', target => {
    const f = readerFixture({ origin: target });
    readClearanceLedgerEvents(target, f.options);
    expect(f.resolveBoard).toHaveBeenCalledTimes(1);
    expect(f.readGit).toHaveBeenCalledWith(expect.objectContaining({ repo: target, board: 'fixture-board', fresh: true, env: {} }));
  });
  it.each([
    ['null board', { detail: { board: null, certain: false } }, /no ledger board/],
    ['wrong origin', { origin: 'fixture/other' }, /origin/],
    ['missing board path', { origin: '' }, /origin/],
  ])('CMT12 %s throws before reading', (_name, input, reason) => {
    const f = readerFixture(input);
    expect(f.read).toThrow(reason); expect(f.readGit).not.toHaveBeenCalled();
  });
  it.each([
    ['missing ledger', ''], ['damaged row', '{'], ['invalid row', '{}'], ['whitespace-only ledger', ' \n '],
  ])('CMT12 %s is unreadable, never an empty proof', (_name, text) => {
    const f = readerFixture({ text });
    expect(f.read).toThrow();
    expect(prove(undefined, { readEvents: f.read }).status).toBe('unreadable');
  });
  it.each(['ledger-exceeds-read-cap', 'transport-read-failed'])('CMT12 %s holds with its named operator reason', reason => {
    const f = readerFixture({ result: { status: 'unreadable', reason, error: 'restore ledger access or raise read cap' } });
    expect(f.read).toThrow(reason);
    expect(prove(undefined, { readEvents: f.read }).status).toBe('unreadable');
  });
  it('CMT12 only ENOENT is empty in the explicit home store', () => {
    const f = readerFixture({ store: 'home' });
    f.options.readFile.mockImplementation(() => { throw Object.assign(Error('absent'), { code: 'ENOENT' }); });
    expect(f.read()).toEqual([]); expect(f.readGit).not.toHaveBeenCalled(); expect(f.probe).not.toHaveBeenCalled();
    f.options.readFile.mockImplementation(() => { throw Object.assign(Error('permission denied'), { code: 'EACCES' }); });
    expect(f.read).toThrow('permission denied');
  });
  it('CMT12 unknown stores refuse without fallback', () => {
    const f = readerFixture({ store: 'unknown' });
    expect(f.read).toThrow(/store/); expect(f.readGit).not.toHaveBeenCalled(); expect(f.options.readFile).not.toHaveBeenCalled();
  });
  it('CMT12 the real sized reader refuses a short blob and an oversized blob', () => {
    for (const oversized of [false, true]) {
      const text = rows().map(JSON.stringify).join('\n');
      const exec = vi.fn(args => {
        if (args[0] === 'fetch') return '';
        if (args[0] === 'ls-tree') return 'ledger';
        if (args[0] === 'rev-parse') return 'f'.repeat(40);
        if (args[0] === 'cat-file' && args[1] === '-s') return String(oversized ? 67_108_865 : Buffer.byteLength(text) + 1);
        if (args[0] === 'cat-file' && args[1] === 'blob') return text;
        throw Error(`unexpected command: ${args[0]}`);
      });
      const read = () => readClearanceLedgerEvents(repo, { env: { WE_OPS_FETCH_TTL_MS: '0' }, exec, resolveBoard: () => ({ board: 'fixture-board', certain: true }),
        probeOrigin: () => ({ slug: repo }), readStore: () => 'git', settings: {}, log: vi.fn() });
      expect(read).toThrow(oversized ? /ledger-exceeds-read-cap/ : /blob.*size|short blob/);
      expect(prove(undefined, { readEvents: read }).status).toBe('unreadable');
      if (oversized) expect(exec.mock.calls.some(([args]) => args[0] === 'cat-file' && args[1] === 'blob')).toBe(false);
    }
  });
});
