import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as ledger from '../verdict-ledger.mjs';
import { appendLedgerRows } from '../verdict-ledger-io.mjs';

const ports = vi.hoisted(() => ({ home: '', calls: [] }));
vi.mock('node:child_process', async (original) => {
  const actual = await original();
  const blocked = (...args) => {
    ports.calls.push(args);
    throw new Error('external process forbidden in clearance fixture');
  };
  return { ...actual, exec: blocked, execSync: blocked, execFile: blocked, execFileSync: blocked,
    spawn: blocked, spawnSync: blocked };
});
vi.mock('node:os', async (original) => ({
  ...await original(), hostname: () => 'fixture-host', homedir: () => ports.home,
}));

const REPO = 'o/n';
const PR = 1;
const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const AT = '2026-12-20T12:00:00.000Z';
const RULE = 'clear-human proof requires source review-set-label and a full head';
const ERROR = `invalid record refused, nothing written: ${RULE}`;
const base = { repo: REPO, pr: PR, at: AT, source: 'review-set-label', writer: 'fixture-writer' };
const verdict = (over = {}) => ledger.buildVerdictRecord({ ...base, verdict: 'clear-human', headSha: A, ...over });
const approval = (over = {}) => ledger.buildLedgerEvent({
  ...base, type: 'approval', approval: 'clear-human', headSha: A, ...over,
});
const legacy = (rows) => ledger.parseLedgerEvents(rows.map(row => JSON.stringify(row)).join('\n'));
const proof = (rows, expected) => {
  const result = ledger.clearHumanProofHeads(rows, { repo: REPO, pr: PR });
  expect(result).toBeInstanceOf(Set);
  expect([...result]).toEqual(expected);
};

let root;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'clearance-ledger-'));
  ports.home = root;
  ports.calls.length = 0;
  vi.stubEnv('WE_VERDICT_LEDGER_DIR', join(root, 'ledger'));
  vi.spyOn(process, 'cwd').mockReturnValue(root);
  vi.spyOn(process, 'kill').mockImplementation(() => { throw new Error('host liveness forbidden'); });
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(AT));
});
afterEach(() => {
  try { expect(ports.calls).toEqual([]); }
  finally {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  }
});

describe('clear-human ledger clearance', () => {
  it('CL1 a clear-human approval row from a source other than review-set-label is refused and nothing is written', () => {
    expect(ledger.checkLedgerAppendRows([approval({ source: 'operation-reconcile' })], REPO))
      .toEqual({ ok: false, error: ERROR });
  });

  it.each(['operation-reconcile', 'pr-label-mirror'])('CL2 refuses clear-human verdicts from %s, with or without an explicit verdict type', (source) => {
    for (const row of [verdict({ source }), { ...verdict({ source }), type: 'verdict' }]) {
      expect(ledger.checkLedgerAppendRows([row], REPO)).toEqual({ ok: false, error: ERROR });
    }
  });

  it('CL3 refuses missing, short and malformed heads on sanctioned clear-human rows', () => {
    const v = verdict();
    const a = approval();
    const rows = [verdict({ headSha: null }), verdict({ headSha: A.slice(0, 12) }),
      approval({ headSha: undefined }), approval({ headSha: A.slice(0, 12) }),
      { ...v, coverage: { ...v.coverage, headSha: 'z'.repeat(40) } },
      { ...v, coverage: { ...v.coverage, headSha: A + 'a' } },
      { ...a, headSha: 'z'.repeat(40) }, { ...a, headSha: A + 'a' }];
    for (const row of rows) expect(ledger.checkLedgerAppendRows([row], REPO).ok).toBe(false);
  });

  it('CL4 accepts the ceremony pair and preserves other approvals, verdicts and red-team dispositions', () => {
    const pair = ledger.checkLedgerAppendRows([verdict(), approval()], REPO);
    expect(pair.ok).toBe(true);
    expect(pair.records).toMatchObject([
      { verdict: 'clear-human', source: 'review-set-label', coverage: { headSha: A } },
      { type: 'approval', approval: 'clear-human', source: 'review-set-label', headSha: A },
    ]);
    const unrelated = [approval({ approval: 'judge', source: 'other', headSha: undefined }),
      approval({ approval: 'clear-operator', source: 'other', headSha: undefined }),
      verdict({ verdict: 'accepted', source: 'operation-reconcile', headSha: null }),
      verdict({ verdict: 'restamped', source: 'drain', headSha: null }),
      ledger.buildLedgerEvent({ ...base, type: 'finding', source: 'red-team', headSha: A,
        findingId: 'fi-0123456789ab', path: 'scripts/a.mjs', symbol: 'run', defectClass: 'fail-open',
        status: 'open', round: 1, lines: [1] })];
    expect(ledger.checkLedgerAppendRows(unrelated, REPO).ok).toBe(true);
    expect(ledger.checkLedgerAppendRows([{ ...unrelated.at(-1), source: 'other' }], REPO).ok).toBe(false);
    expect(ledger.checkLedgerAppendRows([verdict({ headSha: A.toUpperCase() }),
      approval({ headSha: A.toUpperCase() })], REPO).ok).toBe(true);
  });

  it('CL5 returns only complete sanctioned pairs in approval append order as a Set', () => {
    const v = verdict(); const a = approval();
    const vb = verdict({ headSha: B }); const ab = approval({ headSha: B });
    const cases = [
      [[v, a], [A]], [[v], []], [[a], []], [[a, v], []],
      [legacy([verdict({ source: 'operation-reconcile' }), a]), []],
      [legacy([v, approval({ source: 'operation-reconcile' })]), []],
      [[verdict({ pr: 2 }), a], []], [[v, approval({ pr: 2 })], []],
      [[verdict({ repo: 'o/other' }), a], []], [[v, approval({ repo: 'o/other' })], []],
      [[v, ab], []], [[v, v, a], [A]], [[a, v, a], [A]],
      [[v, a, vb, ab], [A, B]], [[v, vb, ab, a], [B, A]],
      [[v, a, vb, ab, v, a], [A, B]],
      [legacy([verdict({ headSha: null }), approval({ headSha: undefined })]), []],
      [legacy([verdict({ headSha: A.slice(0, 12) }), approval({ headSha: A.slice(0, 12) })]), []],
      [legacy([verdict({ headSha: A.toUpperCase() }), approval({ headSha: A.toUpperCase() })]), [A]],
      [[], []],
    ];
    for (const [rows, expected] of cases) proof(rows, expected);
  });

  it('CL6 uses append order even when timestamps are reversed or equal', () => {
    const late = '2026-12-21T12:00:00.000Z';
    for (const at of [AT, late]) {
      proof([verdict({ at }), approval({ at: AT })], [A]);
      proof([approval({ at: AT }), verdict({ at })], []);
      proof([verdict({ at }), verdict({ headSha: B, at }),
        approval({ headSha: B, at: AT }), approval({ at: AT })], [B, A]);
    }
  });

  const snapshot = () => {
    const path = ledger.verdictLedgerPath(REPO);
    return existsSync(path) ? readFileSync(path, 'utf8') : null;
  };
  const forgedRows = () => [approval({ source: 'operation-reconcile' }), verdict({ source: 'operation-reconcile' })];

  it.each([false, true])('CL7(a) async batch refuses all rows without changing the ledger (existing=%s)', async (existing) => {
    if (existing) {
      expect(ledger.appendVerdict(verdict({ verdict: 'pending' }), { store: 'home', env: {} }).ok).toBe(true);
    }
    const before = snapshot();
    const result = await ledger.homeLedgerStore.append([
      verdict({ verdict: 'accepted' }), forgedRows()[0],
    ], { repo: REPO });
    expect(result).toEqual({ ok: false, appended: 0, error: ERROR });
    expect(snapshot()).toBe(before);
  });

  it('CL7(b) synchronous home refuses both forged row kinds without writing', () => {
    for (const row of forgedRows()) {
      const before = snapshot();
      const result = ledger.appendVerdict(row, { store: 'home', env: {} });
      expect(result).toMatchObject({ ok: false, path: null, record: null, errors: [ERROR] });
      expect(snapshot()).toBe(before);
    }
  });

  it('CL7(c) synchronous dual refuses before either write or transport', () => {
    const gitAppend = vi.fn(() => ({ rows: 1 }));
    for (const row of forgedRows()) {
      const result = ledger.appendVerdict(row, { store: 'dual', board: join(root, 'board'),
        env: {}, gitAppend, warn: () => {} });
      expect(result.ok).toBe(false);
      expect(result.errors.join('; ')).toContain(RULE);
      expect(snapshot()).toBeNull();
    }
    expect(gitAppend).not.toHaveBeenCalled();
  });

  it('CL7(d) git refuses before acquiring a transport lock', () => {
    const withAppendLock = vi.fn(() => { throw new Error('transport must not be reached'); });
    expect(() => appendLedgerRows({ board: join(root, 'board'), repo: REPO,
      records: [forgedRows()[0]], attempts: 1, withAppendLock, clock: () => 0 }))
      .toThrow(new TypeError(`verdict-ledger-io: ${ERROR}`));
    expect(withAppendLock).not.toHaveBeenCalled();
    expect(snapshot()).toBeNull();
  });

  it.each(['home', 'dual'])('CL7(e) async %s refuses both row kinds with no home, git or outbox write', async (store) => {
    const gitAppend = vi.fn(() => ({ rows: 1 }));
    for (const row of forgedRows()) {
      const result = await ledger.appendVerdictAsync(row, { store, board: join(root, 'board'),
        env: {}, gitAppend, warn: () => {} });
      expect(result.ok).toBe(false);
      expect(result.errors.join('; ')).toContain(RULE);
      expect(snapshot()).toBeNull();
    }
    expect(gitAppend).not.toHaveBeenCalled();
  });

  it('CL8 legacy clear-human rows still parse and fold identically', () => {
    const row = verdict({ source: 'operation-reconcile' });
    const textPath = join(root, 'legacy.jsonl');
    writeFileSync(textPath, `${JSON.stringify(row)}\n`);
    const parsed = ledger.parseLedgerEvents(readFileSync(textPath, 'utf8'));
    expect(parsed).toEqual([{ type: 'verdict', ...row }]);
    expect(ledger.foldVerdictLedger(parsed)).toEqual(ledger.foldVerdictLedger([{ type: 'verdict', ...row }]));
    expect(ledger.foldVerdictLedger(parsed).get(PR)).toEqual({
      pr: PR, repo: REPO, current: parsed[0], clears: true, history: parsed, outstandingHolds: [],
    });
  });

  it('CL9 throws TypeError for malformed reader inputs and ignores invalid rows', () => {
    for (const events of [undefined, null, {}, '', new Set()]) {
      expect(() => ledger.clearHumanProofHeads(events, { repo: REPO, pr: PR })).toThrow(TypeError);
    }
    for (const repo of [undefined, null, '', 'o', 'o/n/extra', 1]) {
      expect(() => ledger.clearHumanProofHeads([], { repo, pr: PR })).toThrow(TypeError);
    }
    for (const pr of [undefined, null, 0, -1, 1.5, '1', NaN, Infinity]) {
      expect(() => ledger.clearHumanProofHeads([], { repo: REPO, pr })).toThrow(TypeError);
    }
    expect(() => ledger.clearHumanProofHeads([])).toThrow(TypeError);
    const invalid = [null, {}, [], { ...verdict(), v: 0 }, { ...approval(), at: 'invalid' }];
    proof([...invalid, approval()], []);
    proof([verdict(), ...invalid], []);
    proof([...invalid, verdict(), ...invalid, approval()], [A]);
  });
});
