/** Exact-head reuse: injected audit, ledger, policy, Git and clock; no host evidence. */
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import * as audit from '../codex-audit.mjs';
import { wellFormedAudit } from '../canonical-audit-gate.mjs';
import { canonicalAuditEvidence } from '../prototype-load.mjs';
import { resolveHunkContextSettings } from '../../lib/audit-settings.mjs';

const { main, QUESTION_HASH } = audit;
const BASE = 'a'.repeat(40), HEAD = 'b'.repeat(40), NEXT = 'c'.repeat(40), OTHER = 'd'.repeat(40);
const F = 'a'.repeat(64), G = 'b'.repeat(64);
const AT = '2026-12-14T12:00:00.000Z', NOW = Date.parse(AT) + 60_000;
const ARGS = ['--base=origin/main', `--head=${HEAD}`];
const iso = offset => new Date(Date.parse(AT) + offset).toISOString();
const pass = (over = {}) => ({ at: AT, base: BASE, head: HEAD, baseRef: 'origin/main',
  questionHash: QUESTION_HASH, verdict: 'NOT WEAKENED', findings: [], fingerprint: F, ...over });
const bare = over => { const row = pass(over); delete row.fingerprint; return row; };
const marker = `audit reused: ${HEAD.slice(0, 12)} already audited NOT WEAKENED at ${AT} (same base and question); pass --fresh to re-audit\n`;
const deferred = 'audit reuse deferred: branch discovery unavailable; running fresh audit\n';
const digest = text => createHash('sha256').update(text).digest('hex');
let root;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'audit-reuse-'));
  vi.spyOn(Date, 'now').mockReturnValue(NOW);
});
afterEach(() => { vi.restoreAllMocks(); rmSync(root, { recursive: true, force: true }); });

function fixture(rows = [pass()], answer = 'NOT WEAKENED') {
  const records = [], output = [], errors = [];
  const deps = {
    resolveSha: vi.fn(ref => ref === 'origin/main' ? BASE : HEAD),
    isDiffEmpty: vi.fn(() => false), runCodex: vi.fn(() => answer),
    appendRecord: vi.fn(row => records.push(row)), now: vi.fn(() => AT), nowMs: vi.fn(() => NOW),
    stdout: vi.fn(text => output.push(text)), stderr: vi.fn(text => errors.push(text)),
    resolveEfficiencySettings: vi.fn(() => ({ minutes: 5, maxFiles: 0 })),
    resolveHunkContextSettings: vi.fn(() => 3),
    resolveAuditSettings: vi.fn(() => ({ value: { guardFloorPaths: [], raceBlockPaths: [] },
      configured: { guardFloorPaths: [], raceBlockPaths: [] }, sources: {}, errors: [] })),
  };
  if (rows !== undefined) deps.readRecords = vi.fn(() => rows);
  return { deps, records, output, errors };
}
function freshFixture(answer) {
  const f = fixture([], answer); delete f.deps.readRecords; return f;
}
function branchBound(f) {
  let now = NOW;
  Object.assign(f.deps, { nowMs: vi.fn(() => { const value = now; now += 30_000; return value; }),
    findBranch: vi.fn(() => 'lane/x'), branchTip: vi.fn(() => HEAD), sleep: vi.fn(),
    isAncestor: vi.fn(() => true), diffFiles: vi.fn(() => ['src/example.mjs']) });
}
function noReuse(f) { expect(f.errors.join('')).not.toContain('audit reused'); }
async function reused(f = fixture(), args = ARGS) {
  expect(await main(args, f.deps)).toBe(0);
  for (const name of ['runCodex', 'appendRecord', 'resolveEfficiencySettings', 'fingerprint', 'sleep', 'isAncestor']) {
    if (f.deps[name]) expect(f.deps[name], name).not.toHaveBeenCalled();
  }
  expect(f.deps.resolveHunkContextSettings).toHaveBeenCalledTimes(1);
  expect(f.deps.readRecords).toHaveBeenCalledTimes(2);
  expect(f.errors.join('')).toBe(marker);
  expect(f.records).toEqual([]);
  return f;
}
async function fullAudit(rows, configure = () => {}, args = ARGS, hasDeferral = false) {
  const f = fixture(rows), original = freshFixture();
  configure(f); configure(original);
  expect(await main(args, f.deps)).toBe(0);
  expect(await main(args, original.deps)).toBe(0);
  expect(f.deps.runCodex).toHaveBeenCalledTimes(1);
  expect(f.deps.appendRecord).toHaveBeenCalledTimes(1);
  noReuse(f);
  expect(f.output).toEqual(original.output);
  expect(f.records).toEqual(original.records);
  expect(f.errors.join('')).toBe((hasDeferral ? deferred : '') + original.errors.join(''));
  return f;
}

describe('same-head canonical audit reuse', () => {
  it('R1 a head already audited NOT WEAKENED on the same base is reused without a new auditor run or record', async () => {
    const f = fixture(); f.deps.fingerprint = vi.fn(() => F);
    await reused(f);
    expect(f.output).toEqual(['NOT WEAKENED\n']);
  });
  it('R2 JSON is byte-equal to a fresh verdict, including findings order', async () => {
    const f = fixture([pass({ findings: ['note a'] })]);
    await reused(f, [...ARGS, '--json']);
    const fresh = freshFixture('NOT WEAKENED\nnote a');
    expect(await main([...ARGS, '--json'], fresh.deps)).toBe(0);
    expect(f.output).toEqual(fresh.output);
    expect(JSON.parse(f.output[0])).toEqual({ verdict: 'NOT WEAKENED', base: BASE, head: HEAD,
      questionHash: QUESTION_HASH, findings: ['note a'] });
  });
  it('R3 --fresh forces a new audit', async () => { await fullAudit([pass()], () => {}, [...ARGS, '--fresh']); });
  it.each([
    ['other base negative', { base: NEXT, verdict: 'WEAKENED', findings: ['x:1 y'] }],
    ['other question negative', { questionHash: 'f'.repeat(64), verdict: 'WEAKENED', findings: ['x:1 y'] }],
    ['unknown verdict', { verdict: 'unknown' }], ['invalid time', { at: 'invalid' }],
    ['degraded', { base: NEXT, degraded: true, policyErrors: ['p'] }], ['delta', { base: NEXT, basis: NEXT }],
  ])('R4 any ineligible row for the head vetoes: %s', async (_, over) => { await fullAudit([pass(), pass(over)]); });
  it('R5 a different base needs a full audit', async () => { await fullAudit([pass({ base: NEXT })]); });
  it.each([
    ['delta', { basis: NEXT }], ['degraded', { degraded: true, policyErrors: ['p'] }],
    ['foreign question', { questionHash: 'f'.repeat(64) }], ['future', { at: '2099-01-01T00:00:00.000Z' }],
    ['conflict', { findings: ['WEAKENED'] }], ['non-array findings', { findings: 'none' }],
  ])('R6 excludes %s', async (_, over) => { await fullAudit([pass(over)]); });
  it.each(['throws', 'object', 'null', 'missing'])('R7 unreadable ledger: %s', async mode => {
    await fullAudit([], f => {
      if (mode === 'missing') delete f.deps.readRecords;
      else if (f.deps.readRecords) f.deps.readRecords.mockImplementation(() => {
        if (mode === 'throws') throw new Error('ledger unreadable');
        return mode === 'object' ? {} : null;
      });
    });
  });
  it('R8 explicit --branch retains debounce and full audit', async () => {
    const f = await fullAudit([pass()], branchBound, [...ARGS, '--branch=lane/x']);
    expect(f.deps.branchTip).toHaveBeenCalledWith('lane/x');
    expect(f.deps.sleep).toHaveBeenCalled();
  });
  it('R9 automatic branch binding checks both tips before output, without debounce or delta', async () => {
    const f = fixture(); branchBound(f);
    f.deps.resolveEfficiencySettings.mockReturnValue({ minutes: 5, maxFiles: 5 });
    const original = freshFixture(); branchBound(original);
    await main(ARGS, original.deps);
    await reused(f);
    expect(f.deps.findBranch).toHaveBeenCalledTimes(1);
    expect(f.deps.findBranch).toHaveBeenCalledWith(HEAD);
    expect(f.deps.branchTip).toHaveBeenCalledTimes(2);
    expect(f.deps.branchTip.mock.calls).toEqual([['lane/x'], ['lane/x']]);
    const calls = f.deps.branchTip.mock.invocationCallOrder, reads = f.deps.readRecords.mock.invocationCallOrder;
    expect(f.deps.findBranch.mock.invocationCallOrder[0]).toBeLessThan(calls[0]);
    expect(calls[0]).toBeLessThan(reads[0]);
    expect(reads[1]).toBeLessThan(calls[1]);
    expect(calls[1]).toBeLessThan(f.deps.stdout.mock.invocationCallOrder[0]);
    expect(f.deps.diffFiles.mock.calls).toEqual(original.deps.diffFiles.mock.calls);
  });
  it.each([['--fresh', '--fresh'], ['--fresh=1']])('R10 malformed fresh flags refuse: %j', async (...flags) => {
    const f = fixture(); expect(await main([...ARGS, ...flags], f.deps)).toBe(2);
    expect(f.errors.join('')).toMatch(/^usage:/); expect(f.deps.runCodex).not.toHaveBeenCalled();
    expect(f.deps.appendRecord).not.toHaveBeenCalled();
  });
  it('R11 missing readRecords keeps the canonical output and append shape', async () => {
    const f = freshFixture(); expect(await main(ARGS, f.deps)).toBe(0);
    expect(f.output).toEqual(['NOT WEAKENED\n']);
    expect(f.records).toEqual([{ at: AT, base: BASE, head: HEAD, baseRef: 'origin/main',
      questionHash: QUESTION_HASH, verdict: 'NOT WEAKENED', findings: [] }]);
  });
  it('R12 upper-case ledger SHAs reuse, and upper-case negative heads veto', async () => {
    await reused(fixture([pass({ base: BASE.toUpperCase(), head: HEAD.toUpperCase() })]));
    await fullAudit([pass(), pass({ head: HEAD.toUpperCase(), verdict: 'WEAKENED', findings: ['x:1 y'] })]);
  });
  it.each(['unresolved', 'empty', 'unreadable', 'ambiguous'])('R13 refuses %s before reuse', async kind => {
    const configure = f => {
      if (kind === 'unresolved') f.deps.resolveSha.mockReturnValue(null);
      else f.deps.isDiffEmpty.mockImplementation(() => {
        if (kind === 'ambiguous') throw Object.assign(new Error('ambiguous merge bases'), { code: 'ambiguous-merge-base' });
        return kind === 'empty' ? true : null;
      });
    };
    const f = fixture(), original = freshFixture(); configure(f); configure(original);
    expect(await main(ARGS, f.deps)).toBe(kind === 'unresolved' ? 2 : 3);
    expect(await main(ARGS, original.deps)).toBe(kind === 'unresolved' ? 2 : 3);
    expect(f.output).toEqual(original.output); expect(f.errors).toEqual(original.errors);
    for (const name of ['runCodex', 'appendRecord', 'readRecords', 'resolveEfficiencySettings']) expect(f.deps[name]).not.toHaveBeenCalled();
    noReuse(f);
  });
  it('R13 positive control after all refusals', async () => { await reused(); });
  it.each([
    ['non-string finding', { findings: [7] }], ['bad head', { head: 'x' }], ['empty fingerprint', { fingerprint: '' }],
    ['short fingerprint', { fingerprint: 'abc' }], ['bad question hash', { questionHash: 'zz' }], ['null', null], ['string', 'row'],
  ])('R14a gate-invalid %s vetoes the entire ledger, even on unrelated heads', async (_, over) => {
    const row = over && typeof over === 'object' ? pass(over) : over;
    expect(wellFormedAudit(row)).toBe(false);
    await fullAudit([row]);
    const unrelated = over && typeof over === 'object' ? pass({ head: OTHER, fingerprint: G, ...over }) : over;
    expect(wellFormedAudit(unrelated)).toBe(false);
    await fullAudit([pass(), unrelated]);
  });
  it.each([{ baseRef: 7 }, { extra: 1 }])('R14b helper-only exclusion is head/fingerprint-specific: %j', async over => {
    expect(wellFormedAudit(pass(over))).toBe(true);
    await fullAudit([pass(over)]);
    await reused(fixture([pass(), pass({ head: OTHER, fingerprint: G, ...over })]));
    await fullAudit([pass(), pass({ head: OTHER, fingerprint: F, ...over })]);
  });
  it('R14c frozen explicit keys match both canonical append variants; only fingerprinted one reuses', async () => {
    const keys = ['at', 'base', 'head', 'baseRef', 'questionHash', 'verdict', 'findings', 'fingerprint'];
    expect(audit.REUSE_KEYS).toEqual(keys); expect(Object.isFrozen(audit.REUSE_KEYS)).toBe(true);
    const f = freshFixture(); expect(await main(ARGS, f.deps)).toBe(0);
    expect(Object.keys(f.records[0]).sort()).toEqual(keys.filter(k => k !== 'fingerprint').sort());
    await fullAudit(f.records);
    const fp = freshFixture(); fp.deps.fingerprint = vi.fn(() => F);
    expect(await main(ARGS, fp.deps)).toBe(0);
    expect(Object.keys(fp.records[0]).sort()).toEqual([...keys].sort());
    await reused(fixture(fp.records));
  });
  it('R14 positive shape control', async () => { await reused(); });
  it('R14 required baseRef cannot be omitted, even though the gate accepts that shape', async () => {
    const row = pass(); delete row.baseRef;
    expect(wellFormedAudit(row)).toBe(true);
    await fullAudit([row]);
  });
  it.each([
    ['equivalent negative', [pass(), pass({ head: OTHER, base: NEXT, verdict: 'WEAKENED', findings: ['x:1 y'] })]],
    ['equivalent degraded', [pass(), pass({ head: OTHER, base: NEXT, degraded: true, policyErrors: ['p'] })]],
    ['unfingerprinted', [bare()]],
    ['unfingerprinted with other negative', [bare(), pass({ head: OTHER, base: NEXT, fingerprint: G,
      verdict: 'WEAKENED', findings: ['x:1 y'], at: iso(30_000) })]],
  ])('R15 requires candidate fingerprint and vetoes %s', async (_, rows) => { await fullAudit(rows); });
  it('R15 unrelated negative does not veto', async () => {
    await reused(fixture([pass(), pass({ head: OTHER, fingerprint: G, verdict: 'WEAKENED', findings: ['x:1 y'] })]));
  });
  it.each([[F, F.toUpperCase()], [F.toUpperCase(), F]])('R15 fingerprint casing %s / %s matches gate veto', async (x, y) => {
    const rows = [pass({ fingerprint: x }), pass({ head: OTHER, base: NEXT, fingerprint: y,
      verdict: 'WEAKENED', findings: ['x:1 y'], at: iso(60_000) })];
    expect(canonicalAuditEvidence(rows, HEAD, () => true, x, { priorQuestionHashes: [], now: NOW }))
      .toEqual({ ok: false, reason: 'weakened' });
    await fullAudit(rows);
  });
  it('R15 later unfingerprinted WEAKENED on an equivalent head matches gate veto', async () => {
    const rows = [pass(), pass({ head: OTHER }), bare({ head: OTHER, base: NEXT,
      verdict: 'WEAKENED', findings: ['x:1 y'], at: iso(60_000) })];
    expect(canonicalAuditEvidence(rows, HEAD, () => true, F, { priorQuestionHashes: [], now: NOW }))
      .toEqual({ ok: false, reason: 'weakened' });
    await fullAudit(rows);
  });
  it.each(['clock', 'empty', 'near future', 'other head'])('R16 unknown evidence: %s', async mode => {
    const rows = mode === 'empty' ? [] : [pass(mode === 'near future' ? { at: iso(120_000) } : mode === 'other head' ? { head: OTHER } : {})];
    await fullAudit(rows, f => {
      if (mode === 'clock') { f.deps.nowMs.mockReturnValue(NaN); f.deps.now.mockReturnValue('x'); }
    });
  });
  it('R16 positive clock control and injected now fallback', async () => {
    await reused(); const f = fixture(); delete f.deps.nowMs; await reused(f);
  });
  function designDeps(f) {
    const body = '# Design\nSteps: FIX\nMerge path: adjacent\n## Design ruling\nChange a.\nChange b.\nChange c.\n## Scope\n- we:scripts/example.mjs\n';
    f.deps.readDesign = vi.fn(() => Buffer.from(`${body}Astra-review: PASS r1 2026-12-14 10:00 ET sha256=${digest(body)}\n`));
    f.deps.diffFiles = vi.fn(() => ['scripts/example.mjs']);
    f.deps.appendScratchRecord = vi.fn();
  }
  function designedDeps(f) {
    const prepSha256 = 'e'.repeat(64), text = `prepSha256: ${prepSha256}\nDC1 | src/example.mjs | 1-9 | change; ordered by Design ruling Change 1\n`;
    f.deps.readDesigned = vi.fn(() => ({ text, prepSha256, designedSha256: digest(text) }));
    f.deps.diffFiles = vi.fn(() => ['src/example.mjs']);
    f.deps.designedHunks = vi.fn(() => [{ path: 'src/example.mjs', start: 5, end: 6 }]);
  }
  it.each(['design', 'designed'])('R17 --%s preserves validation, output and its persistence', async mode => {
    const f = fixture(), original = freshFixture(), configure = mode === 'design' ? designDeps : designedDeps;
    configure(f); configure(original);
    const args = [...ARGS, '--json', `--${mode}=${join(root, 'intent-prep-2026-12-14.md')}`];
    expect(await main(args, f.deps)).toBe(0); expect(await main(args, original.deps)).toBe(0);
    expect(f.output).toEqual(original.output); expect(f.errors).toEqual(original.errors); noReuse(f);
    expect(f.deps.runCodex).toHaveBeenCalledTimes(1);
    expect(f.deps.diffFiles).toHaveBeenCalledTimes(1);
    if (mode === 'design') {
      expect(f.deps.appendRecord).not.toHaveBeenCalled();
      expect(f.deps.appendScratchRecord).toHaveBeenCalledTimes(1);
      expect(f.deps.appendScratchRecord).toHaveBeenCalledWith(expect.objectContaining({ scratch: true, scratchQuestionHash: QUESTION_HASH }));
      expect(f.deps.appendScratchRecord.mock.calls).toEqual(original.deps.appendScratchRecord.mock.calls);
      const refused = fixture(); designDeps(refused); refused.deps.diffFiles.mockReturnValue(['scripts/operations/codex-audit.mjs']);
      expect(await main(args, refused.deps)).toBe(2); noReuse(refused);
      expect(refused.deps.runCodex).not.toHaveBeenCalled(); expect(refused.deps.appendScratchRecord).not.toHaveBeenCalled();
    } else {
      expect(f.deps.readDesigned).toHaveBeenCalledTimes(1); expect(f.deps.designedHunks).toHaveBeenCalledTimes(1);
      expect(f.deps.appendRecord).toHaveBeenCalledTimes(1);
      expect(f.deps.appendRecord).toHaveBeenCalledWith(expect.objectContaining({ designedSha256: expect.any(String), designedCount: 1 }));
      expect(JSON.parse(f.output[0])).toMatchObject({ designedSha256: f.records[0].designedSha256, designedCount: 1 });
      const refused = fixture(); designedDeps(refused); refused.deps.readDesigned.mockImplementation(() => { throw new Error('missing intent'); });
      expect(await main(args, refused.deps)).toBe(2); noReuse(refused);
      expect(refused.deps.runCodex).not.toHaveBeenCalled(); expect(refused.deps.appendRecord).not.toHaveBeenCalled();
    }
  });
  it('R17 designed metadata vetoes even without flags; ordinary positive control', async () => {
    const over = { designedSha256: 'd'.repeat(64), designedCount: 1 };
    await fullAudit([pass(over)]); await fullAudit([pass(), pass({ base: NEXT, ...over })]); await reused();
  });
  it.each(['negative append', 'throws', 'changed candidate'])('R18 re-read race: %s requires full audit', async mode => {
    await fullAudit([pass()], f => {
      if (f.deps.readRecords) f.deps.readRecords.mockReset().mockReturnValueOnce([pass()]).mockImplementation(() => {
        if (mode === 'throws') throw new Error('second read failed');
        return [pass(), pass(mode === 'negative append' ? { base: NEXT, verdict: 'WEAKENED', findings: ['x:1 y'] } : { at: iso(1000) })];
      });
    });
  });
  it('R18 unrelated append preserves reuse; identical reads positive control', async () => {
    const f = fixture(); f.deps.readRecords.mockReturnValueOnce([pass()]).mockReturnValueOnce([pass(), pass({ head: OTHER, fingerprint: G })]);
    await reused(f); await reused();
  });
  it('R18 snapshots candidate findings before a second read can mutate the same dependency value', async () => {
    const row = pass(), f = fixture([row]);
    f.deps.readRecords.mockReturnValueOnce([row]).mockImplementation(() => { row.findings.push('new note'); return [row]; });
    expect(await main(ARGS, f.deps)).toBe(0);
    expect(f.deps.runCodex).toHaveBeenCalledTimes(1);
    expect(f.deps.appendRecord).toHaveBeenCalledTimes(1); noReuse(f);
  });
  it.each(['unreadable', 'malformed', 'invalid', 'missing', 'timed-out'])('R19 current %s policy degrades a full audit', async mode => {
    const f = fixture(), readFile = vi.fn(() => {
      if (mode === 'unreadable' || mode === 'missing' || mode === 'timed-out') throw Object.assign(new Error(mode),
        { code: mode === 'missing' ? 'ENOENT' : mode === 'timed-out' ? 'ETIMEDOUT' : 'EACCES' });
      return mode === 'malformed' ? '{' : '{"audit":{"hunkContextLines":4}}';
    });
    f.deps.resolveHunkContextSettings.mockImplementation(options => resolveHunkContextSettings({
      ...options, readFile, platform: null, env: {}, platformRead: () => { throw new Error('unexpected platform read'); },
    }));
    expect(await main([...ARGS, '--json'], f.deps)).toBe(1);
    expect(readFile).toHaveBeenCalledTimes(1); expect(f.deps.resolveHunkContextSettings).toHaveBeenCalledTimes(1);
    expect(f.deps.runCodex).toHaveBeenCalledTimes(1); expect(f.deps.appendRecord).toHaveBeenCalledTimes(1); noReuse(f);
    expect(JSON.parse(f.output[0])).toMatchObject({ verdict: 'WEAKENED', degraded: true,
      findings: [expect.stringContaining('Hunk-context policy error')] });
  });
  it.each(['before reads', 'after reads'])('R20 moved automatic branch %s exits SUPERSEDED', async mode => {
    const f = fixture(); branchBound(f);
    if (mode === 'before reads') f.deps.branchTip.mockReturnValue(NEXT);
    else f.deps.branchTip.mockReturnValueOnce(HEAD).mockReturnValue(NEXT);
    expect(await main(ARGS, f.deps)).toBe(4);
    expect(f.output).toEqual([`SUPERSEDED: branch moved to ${NEXT}; audit only the newest head\n`]);
    expect(f.deps.runCodex).not.toHaveBeenCalled(); expect(f.deps.appendRecord).not.toHaveBeenCalled(); noReuse(f);
    expect(f.deps.readRecords).toHaveBeenCalledTimes(mode === 'before reads' ? 0 : 2);
  });
  it.each(['missing', 'throws'])('R20 unavailable discovery %s defers reuse to full audit', async mode => {
    await fullAudit([pass()], f => {
      branchBound(f); f.deps.findBranch.mockImplementation(() => {
        if (mode === 'throws') throw new Error('discovery unavailable'); return null;
      });
    }, ARGS, true);
  });
  it.each([null, 'invalid', 'throws'])('R20 unreadable tip %s refuses without publication', async tip => {
    const f = fixture(); branchBound(f); f.deps.branchTip.mockImplementation(() => {
      if (tip === 'throws') throw new Error('tip unavailable'); return tip;
    });
    expect(await main(ARGS, f.deps)).toBe(3); noReuse(f);
    expect(f.deps.runCodex).not.toHaveBeenCalled(); expect(f.deps.appendRecord).not.toHaveBeenCalled();
  });
  it('R21 delta re-reads ledger after discovery appends exact-head negative evidence', async () => {
    const rows = [pass({ head: OTHER })], f = fixture(rows); branchBound(f);
    f.deps.resolveEfficiencySettings.mockReturnValue({ minutes: 5, maxFiles: 5 });
    f.deps.findBranch.mockImplementation(() => { rows.push(bare({ verdict: 'WEAKENED', findings: ['x:1 y'] })); return null; });
    expect(await main(ARGS, f.deps)).toBe(0);
    expect(f.deps.runCodex).toHaveBeenCalledTimes(1);
    expect(f.deps.runCodex).toHaveBeenCalledWith(expect.any(String), { range: `${BASE}...${HEAD}`, hunkContextLines: 3 });
    expect(f.records[0]).not.toHaveProperty('basis'); noReuse(f);
    expect(f.deps.readRecords.mock.invocationCallOrder.at(-1)).toBeGreaterThan(f.deps.findBranch.mock.invocationCallOrder.at(-1));
  });
});
