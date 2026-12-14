/** Reuse must preserve fresh-audit policy, stability and terminal-output checks. */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { main } from '../codex-audit.mjs';

const BASE = 'a'.repeat(40), HEAD = 'b'.repeat(40), FINGERPRINT = 'c'.repeat(64);
const AT = '2026-12-14T12:00:00.000Z';
const ARGS = ['--base=origin/main', `--head=${HEAD}`];
let root;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'audit-reuse-inputs-')); });
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

function fixture() {
  const rows = [], output = [], errors = [];
  const policy = { context: 3, minutes: 5, maxFiles: 0, invalid: false };
  let clock = Date.parse(AT) + 60_000;
  const deps = {
    cwd: root, repoRoot: root,
    resolveSha: vi.fn(ref => ref === 'origin/main' ? BASE : HEAD),
    isDiffEmpty: vi.fn(() => false),
    readRecords: vi.fn(() => structuredClone(rows)),
    appendRecord: vi.fn(row => { rows.push(structuredClone(row)); }),
    fingerprint: vi.fn(() => FINGERPRINT),
    now: vi.fn(() => AT), nowMs: vi.fn(() => clock),
    findBranch: vi.fn(() => 'lane/fixture'), branchTip: vi.fn(() => HEAD),
    sleep: vi.fn(async ms => { clock += ms; }),
    resolveEfficiencySettings: vi.fn(() => ({ minutes: policy.minutes, maxFiles: policy.maxFiles })),
    resolveHunkContextSettings: vi.fn(({ onPolicyError }) => {
      if (policy.invalid) onPolicyError('Hunk-context policy error: unreadable policy');
      return policy.context;
    }),
    runCodex: vi.fn(() => 'NOT WEAKENED'),
    stdout: vi.fn(text => { output.push(text); }), stderr: vi.fn(text => { errors.push(text); }),
  };
  const reset = () => {
    for (const value of Object.values(deps)) if (vi.isMockFunction(value)) value.mockClear();
    output.length = 0; errors.length = 0;
  };
  const seed = async () => {
    expect(await main([...ARGS, '--fresh', '--now'], deps)).toBe(0);
    expect(rows).toHaveLength(1);
    reset();
  };
  return { deps, rows, output, errors, policy, reset, seed };
}

describe('AUDIT-DEBOUNCE.R2 fix-round input parity', () => {
  it('F1 a zero-context pass cannot certify a later three-context audit', async () => {
    const f = fixture(); f.policy.context = 0; await f.seed();
    f.policy.context = 3;
    expect(await main([...ARGS, '--now'], f.deps)).toBe(0);
    expect(f.deps.runCodex).toHaveBeenCalledTimes(1);
    expect(f.deps.runCodex).toHaveBeenCalledWith(expect.any(String), {
      range: `${BASE}...${HEAD}`, hunkContextLines: 3,
    });
    expect(f.deps.appendRecord).toHaveBeenCalledTimes(1);
    expect(f.errors.join('')).not.toContain('audit reused');
  });

  it('F1 missing persisted settings evidence requires a fresh audit', async () => {
    const f = fixture(); await f.seed(); delete f.rows[0].auditInputs;
    expect(await main([...ARGS, '--now'], f.deps)).toBe(0);
    expect(f.deps.runCodex).toHaveBeenCalledTimes(1);
    expect(f.deps.appendRecord).toHaveBeenCalledTimes(1);
    expect(f.errors.join('')).not.toContain('audit reused');
  });

  it('F2 policy becoming invalid during debounce degrades the audit', async () => {
    const f = fixture();
    const advance = f.deps.sleep.getMockImplementation();
    f.deps.sleep.mockImplementation(async ms => { await advance(ms); f.policy.invalid = true; });
    expect(await main([...ARGS, '--fresh', '--json'], f.deps)).toBe(1);
    expect(f.deps.sleep).toHaveBeenCalled();
    expect(f.deps.resolveHunkContextSettings.mock.invocationCallOrder.at(-1))
      .toBeGreaterThan(f.deps.sleep.mock.invocationCallOrder.at(-1));
    expect(JSON.parse(f.output[0])).toMatchObject({ verdict: 'WEAKENED', degraded: true,
      policyErrors: ['Hunk-context policy error: unreadable policy'] });
    expect(f.rows[0]).toMatchObject({ verdict: 'WEAKENED', degraded: true });
  });

  it('F2 cached evidence cannot hide a stricter policy adopted during the wait', async () => {
    const f = fixture(); f.policy.context = 0; await f.seed();
    const advance = f.deps.sleep.getMockImplementation();
    f.deps.sleep.mockImplementation(async ms => { await advance(ms); f.policy.context = 3; });
    expect(await main(ARGS, f.deps)).toBe(0);
    expect(f.deps.runCodex).toHaveBeenCalledWith(expect.any(String), {
      range: `${BASE}...${HEAD}`, hunkContextLines: 3,
    });
    expect(f.errors.join('')).not.toContain('audit reused');
  });

  it('F3 cached success waits for stability and changed efficiency settings require a fresh audit', async () => {
    const f = fixture(); await f.seed();
    expect(await main(ARGS, f.deps)).toBe(0);
    expect(f.deps.resolveEfficiencySettings).toHaveBeenCalledTimes(1);
    expect(f.deps.sleep.mock.calls.reduce((sum, [ms]) => sum + ms, 0)).toBe(300_000);
    expect(f.deps.runCodex).not.toHaveBeenCalled();
    expect(f.errors.join('')).toContain('audit reused');
    f.reset(); f.policy.minutes = 7;
    expect(await main(ARGS, f.deps)).toBe(0);
    expect(f.deps.sleep.mock.calls.reduce((sum, [ms]) => sum + ms, 0)).toBe(420_000);
    expect(f.deps.runCodex).toHaveBeenCalledTimes(1);
    expect(f.deps.appendRecord).toHaveBeenCalledTimes(1);
    expect(f.errors.join('')).not.toContain('audit reused');
  });

  it('F3 delta efficiency changes cannot reuse the prior settings evidence', async () => {
    const f = fixture(); await f.seed(); f.policy.maxFiles = 2;
    expect(await main([...ARGS, '--now'], f.deps)).toBe(0);
    expect(f.deps.runCodex).toHaveBeenCalledTimes(1);
    expect(f.deps.appendRecord).toHaveBeenCalledTimes(1);
    expect(f.errors.join('')).not.toContain('audit reused');
  });

  it('F5 cached timestamps strip terminal controls without changing ledger evidence', async () => {
    const f = fixture(); await f.seed();
    const raw = 'Mon, 14 Dec 2026 12:00:00 GMT (\u001b[31mcached\u001b[0m\u0007\u009b2J)';
    expect(Date.parse(raw)).toBe(Date.parse(AT));
    f.rows[0].at = raw;
    expect(await main([...ARGS, '--now'], f.deps)).toBe(0);
    expect(f.deps.readRecords).toHaveBeenCalledTimes(2);
    expect(f.deps.runCodex).not.toHaveBeenCalled();
    expect(f.deps.appendRecord).not.toHaveBeenCalled();
    expect(f.output).toEqual(['NOT WEAKENED\n']);
    expect(f.errors).toEqual([
      `audit reused: ${HEAD.slice(0, 12)} already audited NOT WEAKENED at Mon, 14 Dec 2026 12:00:00 GMT (cached) (same base and question); pass --fresh to re-audit\n`,
    ]);
    expect(f.errors.join('')).not.toMatch(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/);
    expect(f.rows).toHaveLength(1);
    expect(f.rows[0].at).toBe(raw);
  });

  it.each([false, true])('F4 cached findings use the fresh-answer sanitizer (json=%s)', async json => {
    const f = fixture(), raw = '\u001b[31mnote\u001b[0m\u0007\u009b2J';
    f.deps.runCodex.mockReturnValue(`NOT WEAKENED\n${raw}`);
    const args = [...ARGS, '--now', ...(json ? ['--json'] : [])];
    expect(await main([...args, '--fresh'], f.deps)).toBe(0);
    const expected = [...f.output];
    f.rows[0].findings = [raw]; f.reset();
    expect(await main(args, f.deps)).toBe(0);
    expect(f.deps.runCodex).not.toHaveBeenCalled();
    expect(f.output).toEqual(expected);
    expect(f.output.join('')).not.toMatch(/[\u001b\u0007\u009b]/);
  });
});
