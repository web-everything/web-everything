import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ghRepoSlug } from '../../constellation-repos.mjs';
import { askPinMoved, raiseOrchestratorAsk } from '../orchestrator-ask.mjs';
import { validCost } from '../../failure-record-fields.mjs';

const unknownCost = {
  tokensFresh: { value: null, basis: 'unknown' }, tokensCacheRead: { value: null, basis: 'unknown' },
  calls: { value: null, basis: 'unknown' }, elapsedMs: { value: null, basis: 'unknown' },
  waitMs: { value: null, basis: 'unknown' },
  breakdown: { waitQueueMs: null, waitLockMs: null, tokensOutput: null, tokensCacheWrite: null },
};

const roots = [];
afterEach(() => { for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true }); });
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'orch-ask-')); roots.push(root);
  const file = join(root, 'sub', 'asks.jsonl');
  return { file, env: { WE_ORCHESTRATOR_ASKS_PATH: file } };
}
const lines = (file) => readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const sha = (c) => c.repeat(40);

describe('orchestrator asks', () => {
  it('20 ticks past the same pin append exactly one ask', () => {
    const { file, env } = fixture();
    for (let i = 0; i < 20; i++) askPinMoved({ ref: 'lane/x', pr: 7, adopted: sha('a'), newTip: sha(String(i % 10)), env });
    const rows = lines(file);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: 'pin-moved', key: `pin-moved:lane/x@${sha('a')}`, repo: ghRepoSlug('we') });
  });

  it('a new pin sha asks again', () => {
    const { file, env } = fixture();
    askPinMoved({ ref: 'lane/x', pr: 7, adopted: sha('a'), newTip: sha('b'), env });
    askPinMoved({ ref: 'lane/x', pr: 7, adopted: sha('c'), newTip: sha('d'), env });
    expect(lines(file)).toHaveLength(2);
  });

  it('an unwritable asks file never throws and reports not ok', () => {
    const { env } = fixture();
    const fs = { read: () => '', mkdir: () => {}, append: () => { throw new Error('EROFS'); } };
    expect(() => raiseOrchestratorAsk({ pr: 7, findings: 'none', key: 'k', ask: 'a', env, fs })).not.toThrow();
    expect(raiseOrchestratorAsk({ pr: 7, findings: 'none', key: 'k', ask: 'a', env, fs })).toMatchObject({ ok: false });
  });

  it('a failed append is retried on the next tick', () => {
    const { file, env } = fixture();
    let fail = true;
    const fs = { append: (f, d) => { if (fail) { fail = false; throw new Error('once'); } writeFileSync(f, d, { flag: 'a' }); } };
    expect(raiseOrchestratorAsk({ pr: 7, findings: 'none', key: 'k', ask: 'a', env, fs })).toMatchObject({ ok: false });
    expect(raiseOrchestratorAsk({ pr: 7, findings: 'none', key: 'k', ask: 'a', env, fs })).toMatchObject({ ok: true, asked: true });
    expect(lines(file)).toHaveLength(1);
  });

  it('a truncated last line is skipped and the ask is written on its own line', () => {
    const { file, env } = fixture();
    raiseOrchestratorAsk({ pr: 7, findings: 'none', key: 'other', ask: 'a', env });
    writeFileSync(file, '{"key":"k","ask', { flag: 'a' });
    expect(raiseOrchestratorAsk({ pr: 7, findings: 'none', key: 'k', ask: 'a', env })).toMatchObject({ asked: true });
    const text = readFileSync(file, 'utf8');
    expect(text.split('\n').filter((l) => l.startsWith('{"at"') && l.includes('"key":"k"'))).toHaveLength(1);
  });

  it('equal timestamps still dedupe by key', () => {
    const { file, env } = fixture();
    const now = () => '2026-11-24T00:00:00.000Z';
    raiseOrchestratorAsk({ pr: 7, findings: 'none', key: 'k', ask: 'a', env, now });
    raiseOrchestratorAsk({ pr: 7, findings: 'none', key: 'k', ask: 'a', env, now });
    expect(lines(file)).toHaveLength(1);
  });
});

describe('failure-record ask fields', () => {
  const now = () => '2026-12-01T20:00:00.000Z';
  const invalid = [
    {}, { findings: 'none' }, { pr: 55 }, { pr: null, findings: 'none' },
    { pr: '55', findings: 'none' }, { pr: 0, findings: 'none' },
    { pr: null, card: '.bad', findings: 'none' }, { pr: 55, findings: [] },
    { pr: 55, findings: ['a.mjs:0'] }, { pr: 55, findings: ['a.mjs:1', 'a.mjs:1'] },
    { pr: 55, findings: 'none', findingsTotal: 1 },
    { pr: 55, findings: 'none', findingsTruncated: false },
    { pr: 55, findings: ['a.mjs:1'], findingsTotal: 0 },
    { pr: 55, findings: ['a.mjs:1'], findingsTruncated: 'yes' },
    { pr: 55, findings: ['a.mjs:1'], findingsTotal: 1, findingsTruncated: true },
    ...['\n', '\r', '\r\n', '\u2028', '\u2029'].flatMap((end) => [
      ...[`a${end}`, `a${end}b`].map((card) => ({ pr: null, card, findings: 'none' })),
      ...['a.mjs:1', 'unlocated#1'].flatMap((entry) => [entry + end, entry + end + 'b'])
        .map((entry) => ({ pr: 55, findings: [entry] })),
    ]),
  ];
  it.each(invalid)('strict: missing or malformed fields refuse before filesystem access: %j', (fields) => {
    const { env } = fixture();
    const fs = { read: vi.fn(() => ''), mkdir: vi.fn(), append: vi.fn() };
    const result = raiseOrchestratorAsk({ key: 'k', ask: 'a', env, now, fs, ...fields });
    expect(result).toMatchObject({ ok: false, asked: false, error: expect.any(String) });
    for (const call of Object.values(fs)) expect(call).not.toHaveBeenCalled();
  });

  it('strict: a control character in a findings path refuses before filesystem access', () => {
    const { env } = fixture();
    const fs = { read: vi.fn(() => ''), mkdir: vi.fn(), append: vi.fn() };
    const result = raiseOrchestratorAsk({
      key: 'k', ask: 'a', pr: 7000, findings: ['\x1b[2Ja.mjs:1'], env, now, fs,
    });
    expect(result).toMatchObject({ ok: false, asked: false, error: expect.stringContaining('invalid-findings') });
    for (const call of Object.values(fs)) expect(call).not.toHaveBeenCalled();
  });

  it.each([
    { pr: 55, findings: 'none' },
    { pr: null, card: 'card-1', findings: 'none' },
    { pr: 55, findings: ['a.mjs:1'], findingsTotal: 2, findingsTruncated: false },
    { pr: 55, findings: Array.from({ length: 200 }, (_, i) => `unlocated#${i + 1}`), findingsTotal: 201, findingsTruncated: true },
  ])('valid ask serializes top-level fields: %j', (fields) => {
    const { file, env } = fixture();
    const evidence = { pr: 999, unchanged: true };
    expect(raiseOrchestratorAsk({ key: 'k', ask: 'a', evidence, env, now, ...fields })).toEqual({ ok: true, asked: true });
    expect(lines(file)).toEqual([{
      at: now(), repo: ghRepoSlug('we'), kind: 'pin-moved', key: 'k', ask: 'a', evidence,
      ...fields, ...(fields.pr === null ? { pr: 'none' } : {}), ...unknownCost,
    }]);
  });

  it.each([55, null])('askPinMoved maps pr %j without changing evidence.pr', (pr) => {
    const { file, env } = fixture();
    expect(askPinMoved({ ref: 'lane/fixture', pr, adopted: sha('a'), newTip: sha('b'), env, now })).toEqual({ ok: true, asked: true });
    expect(lines(file)[0]).toMatchObject({
      ...(pr === null ? { pr: 'none', card: 'pin-moved-aaaaaaaa' } : { pr }), findings: 'none',
      evidence: { pr, ref: 'lane/fixture', adopted: sha('a'), newTip: sha('b') },
      ...unknownCost,
    });
    expect(validCost(lines(file)[0])).toEqual({ ok: true, error: null });
    if (pr !== null) expect(lines(file)[0]).not.toHaveProperty('card');
    console.info(`FRF replay pin-moved: ${JSON.stringify(lines(file)[0])}`);
  });

  it('askPinMoved refuses malformed pr without touching the store', () => {
    const { env } = fixture();
    const fs = { read: vi.fn(() => ''), mkdir: vi.fn(), append: vi.fn() };
    expect(askPinMoved({ ref: 'lane/fixture', pr: '55', adopted: sha('a'), newTip: sha('b'), env, now, fs })).toMatchObject({ ok: false });
    for (const call of Object.values(fs)) expect(call).not.toHaveBeenCalled();
  });

  it('ask rows carry the unknown cost block and ignore caller cost arguments', () => {
    const { file, env } = fixture();
    expect(raiseOrchestratorAsk({ key: 'cost', ask: 'fixture', pr: 55, findings: 'none', env, now,
      cost: { elapsedMs: 123 }, elapsedMs: 999,
    })).toEqual({ ok: true, asked: true });
    const [row] = lines(file);
    expect(row).toEqual({ at: now(), repo: ghRepoSlug('we'), kind: 'pin-moved', key: 'cost',
      ask: 'fixture', pr: 55, findings: 'none', ...unknownCost });
    expect(validCost(row)).toEqual({ ok: true, error: null });
  });
});
