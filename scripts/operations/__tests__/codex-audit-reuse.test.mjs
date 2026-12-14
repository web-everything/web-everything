/** Hermetic exact-head audit reuse: all evidence, policy, time and auditor IO are injected. */
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as audit from '../codex-audit.mjs';
import { wellFormedAudit } from '../canonical-audit-gate.mjs';
import { canonicalAuditEvidence } from '../prototype-load.mjs';
import { resolveHunkContextSettings } from '../../lib/audit-settings.mjs';

const { main, QUESTION_HASH } = audit;
const BASE = 'a'.repeat(40), HEAD = 'b'.repeat(40), NEXT = 'c'.repeat(40), OTHER = 'd'.repeat(40);
const F = 'a'.repeat(64), G = 'b'.repeat(64);
const AT = '2026-11-01T12:00:00.000Z', NOW = Date.parse(AT) + 60_000;
const ARGS = ['--base=origin/main', `--head=${HEAD}`];
const USAGE = 'usage: node scripts/operations/codex-audit.mjs --base=<ref|sha> --head=<40-hex sha> [--json] [--now] [--branch=<ref>] [--fresh]\n';
const pass = (over = {}) => ({ at: AT, base: BASE, head: HEAD, baseRef: 'origin/main',
  questionHash: QUESTION_HASH, verdict: 'NOT WEAKENED', findings: [], fingerprint: F, ...over });
const bare = (over = {}) => { const row = pass(over); delete row.fingerprint; return row; };
const digest = text => createHash('sha256').update(text).digest('hex');
let root;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'audit-reuse-'));
  vi.useFakeTimers();
  vi.setSystemTime(NOW); // The gate's self-parse also has a deterministic clock.
});
afterEach(() => { vi.useRealTimers(); rmSync(root, { recursive: true, force: true }); });

function fixture(ledger, overrides = {}, answer = 'NOT WEAKENED') {
  const records = [], output = [], errors = [];
  const deps = {
    resolveSha: vi.fn(ref => ref === 'origin/main' ? BASE : HEAD),
    isDiffEmpty: vi.fn(() => false), runCodex: vi.fn(async () => answer),
    appendRecord: vi.fn(row => { records.push(row); }),
    now: vi.fn(() => AT), nowMs: vi.fn(() => NOW),
    stdout: vi.fn(text => output.push(text)), stderr: vi.fn(text => errors.push(text)),
    resolveEfficiencySettings: vi.fn(() => ({ minutes: 5, maxFiles: 0 })),
    resolveHunkContextSettings: vi.fn(() => 3),
    resolveAuditSettings: vi.fn(() => ({ value: { guardFloorPaths: [], raceBlockPaths: [] },
      configured: { guardFloorPaths: [], raceBlockPaths: [] }, sources: {} })),
    ...(ledger === undefined ? {} : { readRecords: vi.fn(() => ledger) }), ...overrides,
  };
  return { deps, records, output, errors };
}

async function reused(f = fixture([pass()]), args = ARGS, resolvedHead = HEAD) {
  expect(await main(args, f.deps)).toBe(0);
  expect(f.deps.runCodex).not.toHaveBeenCalled();
  expect(f.deps.appendRecord).not.toHaveBeenCalled();
  expect(f.deps.resolveEfficiencySettings).not.toHaveBeenCalled();
  expect(f.deps.resolveHunkContextSettings).not.toHaveBeenCalled();
  expect(f.errors.join('')).toBe(`audit reused: ${resolvedHead.slice(0, 12)} already audited NOT WEAKENED at ${AT} (same base and question); pass --fresh to re-audit\n`);
  return f;
}

async function fullAudit(ledger, overrides = {}, args = ARGS) {
  const f = fixture(ledger, overrides), baseline = fixture(undefined, overrides);
  delete baseline.deps.readRecords;
  expect(await main(args, f.deps)).toBe(await main(args, baseline.deps));
  expect(f.deps.runCodex).toHaveBeenCalledOnce();
  expect(f.deps.appendRecord).toHaveBeenCalledOnce();
  expect(f.errors.join('')).not.toContain('audit reused');
  expect(f.output).toEqual(baseline.output);
  expect(f.errors).toEqual(baseline.errors);
  expect(f.records).toEqual(baseline.records);
  return f;
}

function advancing() {
  let now = NOW;
  return { nowMs: vi.fn(() => { const result = now; now += 30_000; return result; }),
    branchTip: vi.fn(() => HEAD), findBranch: vi.fn(() => 'lane/fixture'), sleep: vi.fn(),
    diffFiles: vi.fn(() => ['src/example.mjs']), isAncestor: vi.fn(() => true) };
}

describe('same-head canonical audit reuse', () => {
  it('R1 a head already audited NOT WEAKENED on the same base is reused without a new auditor run or record', async () => {
    const f = await reused(fixture([pass()], { fingerprint: vi.fn(() => F) }));
    expect(f.output.join('')).toBe('NOT WEAKENED\n');
    expect(f.records).toEqual([]);
    expect(f.deps.fingerprint).not.toHaveBeenCalled();
  });

  it('R2 reused JSON and findings are byte-identical to a fresh pass', async () => {
    const f = fixture([pass({ findings: ['note a'] })]);
    const fresh = fixture(undefined, {}, 'NOT WEAKENED\nnote a');
    await reused(f, [...ARGS, '--json']);
    expect(await main([...ARGS, '--json'], fresh.deps)).toBe(0);
    expect(f.output.join('')).toBe(fresh.output.join(''));
    expect(f.output.join('')).toBe(`${JSON.stringify({ verdict: 'NOT WEAKENED', base: BASE,
      head: HEAD, questionHash: QUESTION_HASH, findings: ['note a'] })}\n`);
  });

  it('R2 plain output preserves findings lines', async () => {
    const f = await reused(fixture([pass({ findings: ['note a', 'note b'] })]));
    expect(f.output.join('')).toBe('NOT WEAKENED\nnote a\nnote b\n');
  });

  it('R3 --fresh forces a full audit without reading reuse evidence', async () => {
    const f = await fullAudit([pass()], {}, [...ARGS, '--fresh']);
    expect(f.deps.readRecords).not.toHaveBeenCalled();
  });

  it.each([
    ['WEAKENED under another base', { base: NEXT, verdict: 'WEAKENED', findings: ['x:1 y'] }],
    ['unknown verdict', { verdict: 'unknown' }], ['invalid date', { at: 'invalid' }],
    ['degraded under another base', { base: NEXT, degraded: true, policyErrors: ['p'] }],
    ['delta under another base', { base: NEXT, basis: NEXT }],
    ['different question', { questionHash: 'f'.repeat(64) }],
  ])('R4 any ineligible same-head row vetoes reuse: %s', async (_name, over) => {
    for (const ledger of [[pass(), pass(over)], [pass(over), pass()]]) await fullAudit(ledger);
  });

  it('R5 a moved base requires a full audit', async () => { await fullAudit([pass({ base: NEXT })]); });

  it.each([
    ['delta', { basis: NEXT }], ['degraded', { degraded: true, policyErrors: ['p'] }],
    ['foreign question', { questionHash: 'f'.repeat(64) }],
    ['far future', { at: '2099-01-01T00:00:00.000Z' }],
    ['conflicting verdict', { findings: ['WEAKENED'] }], ['non-array findings', { findings: 'none' }],
  ])('R6 ineligible candidate requires a full audit: %s', async (_name, over) => { await fullAudit([pass(over)]); });

  it.each([
    ['throws', () => { throw new Error('ledger unreadable'); }],
    ['timed out', () => { throw Object.assign(new Error('ledger timeout'), { code: 'ETIMEDOUT' }); }],
    ['object', () => ({})], ['null', () => null], ['absent', undefined],
  ])('R7 unreadable or missing ledger evidence requires a full audit: %s', async (_name, read) => {
    await fullAudit(undefined, { readRecords: read && vi.fn(read) });
  });

  it('R8 --branch keeps debounce and the full audit, without reading reuse evidence', async () => {
    const f = await fullAudit([pass()], advancing(), [...ARGS, '--branch=lane/fixture']);
    expect(f.deps.branchTip).toHaveBeenCalled();
    expect(f.deps.sleep).toHaveBeenCalled();
    expect(f.deps.readRecords).not.toHaveBeenCalled();
  });

  it('R9 reuse precedes settings, branch discovery, debounce and delta work', async () => {
    const overrides = advancing();
    const f = await reused(fixture([pass()], overrides));
    const baseline = fixture(undefined, advancing());
    expect(await main(ARGS, baseline.deps)).toBe(0);
    for (const key of ['findBranch', 'branchTip', 'sleep', 'isAncestor']) expect(overrides[key]).not.toHaveBeenCalled();
    expect(overrides.diffFiles).toHaveBeenCalledTimes(baseline.deps.diffFiles.mock.calls.length);
  });

  it.each([['--fresh', '--fresh'], ['--fresh=1']])('R10 invalid fresh flag shape refuses with usage: %j', async (...flags) => {
    const f = fixture([pass()]);
    expect(await main([...ARGS, ...flags], f.deps)).toBe(2);
    expect(f.errors.join('')).toBe(USAGE);
    expect(f.deps.runCodex).not.toHaveBeenCalled();
    expect(f.deps.appendRecord).not.toHaveBeenCalled();
  });

  it('R11 no readRecords preserves the existing pass and canonical record', async () => {
    const f = await fullAudit();
    expect(f.output.join('')).toBe('NOT WEAKENED\n');
    expect(f.records).toEqual([bare()]);
  });

  it('R12 normalizes ledger base and head case for a reusable pass', async () => {
    await reused(fixture([pass({ base: BASE.toUpperCase(), head: HEAD.toUpperCase() })]));
  });

  it('R12 normalizes same-head vetoes under another casing', async () => {
    await fullAudit([pass(), pass({ head: HEAD.toUpperCase(), verdict: 'WEAKENED', findings: ['x:1 y'] })]);
  });

  it('R12 JSON keeps CLI-resolved SHA casing', async () => {
    const f = await reused(fixture([pass()], { resolveSha: vi.fn(ref =>
      ref === 'origin/main' ? BASE.toUpperCase() : HEAD.toUpperCase()) }), [...ARGS, '--json'], HEAD.toUpperCase());
    expect(JSON.parse(f.output[0])).toMatchObject({ base: BASE.toUpperCase(), head: HEAD.toUpperCase() });
  });

  it.each([
    ['unresolved commit', { resolveSha: vi.fn(() => null) }, 2],
    ['empty diff', { isDiffEmpty: vi.fn(() => true) }, 3],
    ['unreadable diff', { isDiffEmpty: vi.fn(() => { throw new Error('diff unreadable'); }) }, 3],
    ['ambiguous merge base', { isDiffEmpty: vi.fn(() => { throw Object.assign(new Error('ambiguous-merge-base: rebuild'),
      { code: 'ambiguous-merge-base' }); }) }, 3],
  ])('R13 existing refusal precedes reuse: %s', async (_name, overrides, exit) => {
    const f = fixture([pass()], overrides), baseline = fixture(undefined, overrides);
    expect(await main(ARGS, f.deps)).toBe(exit);
    expect(await main(ARGS, baseline.deps)).toBe(exit);
    expect(f.output).toEqual(baseline.output);
    expect(f.errors).toEqual(baseline.errors);
    expect(f.deps.runCodex).not.toHaveBeenCalled();
    expect(f.deps.appendRecord).not.toHaveBeenCalled();
    expect(f.deps.readRecords).not.toHaveBeenCalled();
    expect(f.deps.resolveEfficiencySettings).not.toHaveBeenCalled();
    expect(f.errors.join('')).not.toContain('audit reused');
  });
  it('R13 positive control passes all pre-auditor checks before reuse', async () => {
    const f = await reused();
    expect(f.deps.resolveSha).toHaveBeenCalledTimes(2);
    expect(f.deps.isDiffEmpty).toHaveBeenCalledWith(BASE, HEAD);
    expect(f.deps.isDiffEmpty.mock.invocationCallOrder[0]).toBeLessThan(f.deps.readRecords.mock.invocationCallOrder[0]);
  });

  it.each([
    ['non-string finding', { findings: [7] }], ['invalid head', { head: 'x' }],
    ['empty fingerprint', { fingerprint: '' }], ['short fingerprint', { fingerprint: 'abc' }],
    ['invalid question hash', { questionHash: 'zz' }], ['invalid base', { base: 'x' }],
    ['non-string date', { at: 1 }], ['null row', null], ['string row', 'row'], ['array row', []],
  ])('R14a whole-ledger shape matches gate refusal: %s', async (_name, over) => {
    const row = over === null || typeof over !== 'object' || Array.isArray(over) ? over : pass(over);
    const unrelated = over === null || typeof over !== 'object' || Array.isArray(over) ? over
      : pass({ head: OTHER, fingerprint: G, ...over });
    expect(wellFormedAudit(row)).toBe(false);
    expect(wellFormedAudit(unrelated)).toBe(false);
    await fullAudit([row]);
    await fullAudit([pass(), unrelated]);
  });

  it.each([['non-string baseRef', { baseRef: 7 }], ['extra key', { extra: 1 }],
    ['missing baseRef', { baseRef: undefined }]])('R14b helper exclusion vetoes only this head or fingerprint: %s', async (_name, over) => {
    const excluded = pass(over);
    if (over.baseRef === undefined && Object.hasOwn(over, 'baseRef')) delete excluded.baseRef;
    expect(wellFormedAudit(excluded)).toBe(true);
    await fullAudit([excluded]);
    await reused(fixture([pass(), { ...excluded, head: OTHER, fingerprint: G }]));
    await fullAudit([pass(), { ...excluded, head: OTHER, fingerprint: F }]);
  });

  it('R14c REUSE_KEYS is frozen and matches both canonical append variants', async () => {
    expect(audit.REUSE_KEYS).toEqual(['at', 'base', 'head', 'baseRef', 'questionHash', 'verdict', 'findings', 'fingerprint']);
    expect(Object.isFrozen(audit.REUSE_KEYS)).toBe(true);
    const noFingerprint = await fullAudit();
    const fingerprinted = await fullAudit(undefined, { fingerprint: vi.fn(() => F) });
    expect(Object.keys(noFingerprint.records[0]).sort()).toEqual(audit.REUSE_KEYS.filter(key => key !== 'fingerprint').sort());
    expect(Object.keys(fingerprinted.records[0]).sort()).toEqual([...audit.REUSE_KEYS].sort());
    await reused(fixture(fingerprinted.records));
    await fullAudit(noFingerprint.records);
  });
  it('R14 positive control has gate-valid shape and reuses', async () => {
    expect(wellFormedAudit(pass())).toBe(true);
    await reused();
  });

  it.each([
    ['WEAKENED', { verdict: 'WEAKENED', findings: ['x:1 y'] }],
    ['degraded', { degraded: true, policyErrors: ['p'] }],
    ['foreign question', { questionHash: 'f'.repeat(64) }],
  ])('R15 equivalent patch veto applies under any head, base or ledger order: %s', async (_name, over) => {
    const negative = pass({ head: OTHER, base: NEXT, fingerprint: F, ...over });
    await fullAudit([pass(), negative]);
    await fullAudit([negative, pass()]);
  });
  it('R15 unfingerprinted passes require a full audit even without other evidence', async () => {
    await fullAudit([bare()]);
    await fullAudit([bare(), pass({ head: OTHER, base: NEXT, fingerprint: G, verdict: 'WEAKENED',
      findings: ['x:1 y'], at: new Date(Date.parse(AT) + 30_000).toISOString() })]);
  });
  it('R15 positive control ignores a negative on another fingerprint and head', async () => {
    await reused(fixture([pass(), pass({ head: OTHER, fingerprint: G, verdict: 'WEAKENED', findings: ['x:1 y'] })]));
  });

  it.each([
    ['NaN clock', { nowMs: vi.fn(() => NaN), now: vi.fn(() => 'x') }],
    ['throwing clock', { nowMs: vi.fn(() => { throw new Error('clock unavailable'); }) }],
    ['unreadable fallback clock', { nowMs: undefined, now: vi.fn(() => 'x') }],
  ])('R16 unreadable clock requires a full audit: %s', async (_name, over) => { await fullAudit([pass()], over); });
  it.each([
    ['empty ledger', []], ['near future within findAudit skew', [pass({ at: new Date(NOW + 60_000).toISOString() })]],
    ['other head only', [pass({ head: OTHER })]],
  ])('R16 missing or future evidence requires a full audit: %s', async (_name, ledger) => { await fullAudit(ledger); });
  it('R16 positive controls use a finite injected clock or its now fallback', async () => {
    await reused();
    await reused(fixture([pass()], { nowMs: undefined }));
  });

  function designDeps() {
    const text = '# Design\nSteps: FIX\nMerge path: adjacent\n## Design ruling\nChange a.\nChange b.\nChange c.\n## Scope\n- we:src/example.mjs\n';
    const bytes = Buffer.from(`${text}Astra-review: PASS r1 2026-11-01 12:00 ET sha256=${digest(text)}\n`);
    return { readDesign: vi.fn(() => bytes), diffFiles: vi.fn(() => ['src/example.mjs']), appendScratchRecord: vi.fn() };
  }
  function designedDeps() {
    const prepSha256 = digest('Reviewed prep');
    const text = `prepSha256: ${prepSha256}\nDC1 | src/example.mjs | 1-9 | Replace check; ordered by Design ruling Change 1\n`;
    return { readDesigned: vi.fn(() => ({ text, prepSha256, designedSha256: digest(text) })),
      diffFiles: vi.fn(() => ['src/example.mjs']), designedHunks: vi.fn(() => [{ path: 'src/example.mjs', start: 5, end: 6 }]) };
  }
  it('R17 --design preserves scratch-only output and range permission', async () => {
    const f = fixture([pass()], designDeps()), baseline = fixture(undefined, designDeps());
    const args = [...ARGS, `--design=${join(root, 'design-prep-2026-11-01.md')}`, '--json'];
    expect(await main(args, f.deps)).toBe(0);
    expect(await main(args, baseline.deps)).toBe(0);
    expect(f.output).toEqual(baseline.output);
    expect(f.errors).toEqual(baseline.errors);
    expect(f.deps.diffFiles).toHaveBeenCalledWith(BASE, HEAD, { mergeBase: true });
    expect(f.deps.appendScratchRecord).toHaveBeenCalledOnce();
    expect(f.deps.appendScratchRecord).toHaveBeenCalledWith(baseline.deps.appendScratchRecord.mock.calls[0][0]);
    expect(JSON.parse(f.output[0])).toMatchObject({ scratch: true, scratchQuestionHash: QUESTION_HASH });
    expect(f.deps.appendRecord).not.toHaveBeenCalled();
    expect(f.deps.readRecords).not.toHaveBeenCalled();
    expect(f.errors.join('')).not.toContain('audit reused');
  });
  it('R17 --designed preserves validation and canonical designed metadata', async () => {
    const deps = designedDeps();
    const f = await fullAudit([pass()], deps, [...ARGS, `--designed=${join(root, 'intent.txt')}`, '--json']);
    expect(deps.readDesigned).toHaveBeenCalled();
    expect(deps.diffFiles).toHaveBeenCalledWith(BASE, HEAD);
    expect(deps.designedHunks).toHaveBeenCalledWith(BASE, HEAD);
    const metadata = { designedSha256: deps.readDesigned.mock.results[0].value.designedSha256, designedCount: 1 };
    expect(f.records[0]).toMatchObject(metadata);
    expect(JSON.parse(f.output[0])).toMatchObject(metadata);
    expect(f.deps.readRecords).not.toHaveBeenCalled();
  });
  it('R17 invalid designed evidence and design range still refuse before reuse', async () => {
    const designed = fixture([pass()], { ...designedDeps(), readDesigned: vi.fn(() => null) });
    const design = fixture([pass()], { ...designDeps(), diffFiles: vi.fn(() => ['scripts/operations/codex-audit.mjs']) });
    for (const [f, flag] of [[designed, `--designed=${join(root, 'intent.txt')}`],
      [design, `--design=${join(root, 'design-prep-2026-11-01.md')}`]]) {
      expect(await main([...ARGS, flag], f.deps)).toBe(2);
      expect(f.deps.runCodex).not.toHaveBeenCalled();
      expect(f.deps.appendRecord).not.toHaveBeenCalled();
      expect(f.deps.readRecords).not.toHaveBeenCalled();
      expect(f.deps.resolveEfficiencySettings).not.toHaveBeenCalled();
      expect(f.errors.join('')).not.toContain('audit reused');
    }
  });
  it('R17 designed ledger entries veto reuse with no designed flag', async () => {
    const metadata = { designedSha256: 'd'.repeat(64), designedCount: 1 };
    await fullAudit([pass(metadata)]);
    await fullAudit([pass(), pass({ base: NEXT, ...metadata })]);
  });
  it('R17 positive control without designed flags reuses', async () => { await reused(); });

  it.each([
    ['appended head veto', () => [pass(), pass({ base: NEXT, verdict: 'WEAKENED', findings: ['x:1 y'] })]],
    ['second read throws', () => { throw new Error('ledger unreadable'); }],
    ['changed eligible candidate', () => [pass(), pass({ at: new Date(Date.parse(AT) + 1000).toISOString() })]],
  ])('R18 second read must preserve the decision and candidate: %s', async (_name, second) => {
    const f = await fullAudit(undefined, { readRecords: vi.fn().mockReturnValueOnce([pass()]).mockImplementationOnce(second) });
    expect(f.deps.readRecords).toHaveBeenCalledTimes(2);
  });
  it('R18 unrelated appended evidence leaves the decision and candidate unchanged', async () => {
    await reused(fixture(undefined, { readRecords: vi.fn().mockReturnValueOnce([pass()])
      .mockReturnValueOnce([pass(), pass({ head: OTHER, fingerprint: G })]) }));
  });
  it('R18 positive control reads identical evidence exactly twice', async () => {
    const f = await reused();
    expect(f.deps.readRecords).toHaveBeenCalledTimes(2);
  });
  it('R18 helper returns the normalized findAudit row without mutating ledger evidence', async () => {
    expect(typeof audit.sameHeadReuse).toBe('function');
    const row = Object.freeze(pass({ base: BASE.toUpperCase(), head: HEAD.toUpperCase() }));
    const f = fixture(Object.freeze([row]));
    expect(await audit.sameHeadReuse(f.deps, BASE, HEAD, {})).toEqual(pass());
    expect(row.head).toBe(HEAD.toUpperCase());
    expect(f.deps.readRecords).toHaveBeenCalledTimes(2);
  });

  it.each(['unreadable', 'malformed', 'invalid', 'missing', 'timed-out'])(
    'fix 1 current %s hunk-context policy degrades a stored pass to WEAKENED', async kind => {
      const readFile = vi.fn(() => {
        if (kind === 'unreadable' || kind === 'timed-out') throw Object.assign(new Error(kind),
          { code: kind === 'timed-out' ? 'ETIMEDOUT' : 'EACCES' });
        return kind === 'malformed' ? '{' : JSON.stringify(kind === 'missing' ? {} : { audit: { hunkContextLines: -1 } });
      });
      const f = fixture([pass()], { resolveHunkContextSettings: vi.fn(options => resolveHunkContextSettings({
        ...options, readFile, platform: null, env: {},
      })) });
      expect(await main([...ARGS, '--json'], f.deps)).toBe(1);
      expect(readFile).toHaveBeenCalledOnce();
      expect(f.deps.runCodex).toHaveBeenCalledOnce();
      expect(f.deps.appendRecord).toHaveBeenCalledOnce();
      expect(JSON.parse(f.output.join(''))).toMatchObject({ verdict: 'WEAKENED', degraded: true,
        policyErrors: [expect.stringContaining('Hunk-context policy error')] });
      expect(f.records[0]).toMatchObject({ verdict: 'WEAKENED', degraded: true });
      expect(f.errors.join('')).not.toContain('audit reused');
    });

  it.each(['during discovery', 'before publication'])(
    'fix 2 automatic branch movement %s supersedes a stored pass', async when => {
      const overrides = advancing();
      overrides.branchTip = when === 'during discovery' ? vi.fn(() => NEXT)
        : vi.fn().mockReturnValueOnce(HEAD).mockReturnValue(NEXT);
      const f = fixture([pass()], overrides);
      expect(await main(ARGS, f.deps)).toBe(4);
      expect(overrides.findBranch).toHaveBeenCalledWith(HEAD);
      expect(overrides.branchTip).toHaveBeenCalledWith('lane/fixture');
      expect(f.deps.runCodex).not.toHaveBeenCalled();
      expect(f.deps.appendRecord).not.toHaveBeenCalled();
      expect(f.output.join('')).toBe(`SUPERSEDED: branch moved to ${NEXT}; audit only the newest head\n`);
      expect(f.errors.join('')).not.toContain('audit reused');
    });

  it('fix 3 equivalent-patch WEAKENED vetoes a stored pass with either fingerprint casing', async () => {
    for (const [candidateFp, vetoFp] of [[F, F.toUpperCase()], [F.toUpperCase(), F]]) {
      const ledger = [pass({ fingerprint: candidateFp }), pass({ head: OTHER, base: NEXT, fingerprint: vetoFp,
        verdict: 'WEAKENED', findings: ['x:1 y'], at: new Date(NOW).toISOString() })];
      expect(canonicalAuditEvidence(ledger, HEAD, () => true, F, { priorQuestionHashes: [], now: NOW }))
        .toMatchObject({ ok: false, reason: 'weakened' });
      await fullAudit(ledger);
    }
  });

  it('fix 4 later unfingerprinted WEAKENED on an equivalent-patch head vetoes reuse', async () => {
    const ledger = [pass(), pass({ head: OTHER }), bare({ head: OTHER, base: NEXT,
      verdict: 'WEAKENED', findings: ['x:1 y'], at: new Date(NOW).toISOString() })];
    expect(canonicalAuditEvidence(ledger, HEAD, () => true, F, { priorQuestionHashes: [], now: NOW }))
      .toMatchObject({ ok: false, reason: 'weakened' });
    await fullAudit(ledger);
  });

  it('fix 5 delta re-reads negative evidence appended during branch discovery returning no branch', async () => {
    const ledger = [pass({ head: OTHER, fingerprint: G })];
    const overrides = { ...advancing(), readRecords: vi.fn(() => [...ledger]),
      findBranch: vi.fn(() => {
        ledger.push(bare({ verdict: 'WEAKENED', findings: ['x:1 y'] }));
        return null;
      }), resolveEfficiencySettings: vi.fn(() => ({ minutes: 5, maxFiles: 5 })) };
    const f = fixture(undefined, overrides);
    expect(await main(ARGS, f.deps)).toBe(0);
    expect(f.deps.runCodex).toHaveBeenCalledOnce();
    expect(f.deps.runCodex.mock.calls[0][1].range).toBe(`${BASE}...${HEAD}`);
    expect(f.deps.appendRecord).toHaveBeenCalledOnce();
    expect(f.records[0]).not.toHaveProperty('basis');
    expect(overrides.readRecords.mock.invocationCallOrder.at(-1))
      .toBeGreaterThan(overrides.findBranch.mock.invocationCallOrder.at(-1));
    expect(f.errors.join('')).not.toContain('audit reused');
  });
});
