import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

// The module's default settings snapshot must not read the tooling checkout or home.
vi.mock('../verify-settings.mjs', async importOriginal => ({
  ...await importOriginal(), loadVerifySettingsFile: () => ({}),
}));
import { resolveDefaultGate, selectionRequiredResult } from '../verify-lane-gate.mjs';

function fakeGit(changedFiles, { deleted = [], untracked = [], grepHits = {} } = {}) {
  return args => {
    if (args[0] === 'remote') return 'https://github.com/web-everything/web-everything.git';
    if (args.includes('--show-toplevel')) return '';
    if (args[0] === 'branch') return 'lane/verify-count-no-run';
    if (args[0] === 'merge-base') return 'deadbeef';
    if (args[0] === 'rev-list') return 'a'.repeat(40);
    if (args[0] === 'diff' && args.includes('--diff-filter=D')) return deleted.join('\n');
    if (args[0] === 'diff') {
      expect(args).toEqual(['diff', '--name-only', 'deadbeef']);
      return changedFiles.join('\n');
    }
    if (args[0] === 'ls-files') return untracked.join('\n');
    if (args[0] === 'grep') {
      const needles = args.filter((_, i) => args[i - 1] === '-e');
      const hits = [...new Set(needles.flatMap(needle => grepHits[needle] || []))];
      if (!hits.length) throw new Error('git grep: exit 1 (no match)');
      return hits.join('\n');
    }
    if (args.includes('--show-toplevel')) return ''; // no checkout behind this stand-in: nothing unlisted
    throw new Error(`unexpected fixture git call: ${args.join(' ')}`);
  };
}

const idle = () => ({ saturated: false, known: true, reason: 'idle host' });
const resolveGate = (options = {}) => resolveDefaultGate({
  fileConfig: null, env: { WE_VERIFY_TEST_TIMEOUT_FACTOR: '1' },
  runGit: fakeGit(['package.json']), saturation: idle,
  countGit: () => 'fixture.test.mjs\0', cpus: 8, admissionCap: 2,
  ...options,
});
const expectOffloadRefusal = gate => {
  expect(gate.command).toBeNull();
  expect(gate.testCommand).toBeUndefined();
  expect(gate.decision.mode).toBe('blocked');
  const reasons = gate.decision.reasons.join(' ');
  expect(reasons).toContain('whole-suite-offload-unavailable');
  expect(reasons).toContain('R913');
  expect(reasons).toContain('explicit affected-test --gate');
};

describe('R913 broad-diff whole-suite placement', () => {
  let repo, prepDir;
  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'vcnr-'));
    prepDir = join(repo, 'designs');
    mkdirSync(prepDir);
  });
  afterEach(() => rmSync(repo, { recursive: true, force: true }));

  it('W1: idle broad diffs refuse without an offload predicate', () => {
    expectOffloadRefusal(resolveGate());
  });

  it.each([
    ['false', () => false], ['throw', () => { throw new Error('x'); }],
    ['string', () => 'true'], ['number', () => 1], ['undefined', () => undefined],
  ])('W2: offload %s fails closed', (_name, wholeSuiteOffload) => {
    expectOffloadRefusal(resolveGate({ wholeSuiteOffload }));
  });

  it('W3: exact true preserves the full fallback command', () => {
    const gate = resolveGate({ wholeSuiteOffload: () => true });
    expect(gate.command).toBe('npx vitest run && node scripts/check-standards.mjs');
    expect(gate.testCommand).toBe('npx vitest run');
    expect(gate.decision.mode).toBe('full');
  });

  it.each([
    ['W4: saturated', () => ({ saturated: true, known: true })],
    ['W4b: unknown', () => ({ saturated: false, known: false })],
    ['W4b: unreadable', () => { throw new Error('unreadable saturation'); }],
  ])('%s refuses before consulting offload', (_name, saturation) => {
    const wholeSuiteOffload = vi.fn(() => true);
    const gate = resolveGate({ saturation, wholeSuiteOffload });
    expect(gate.command).toBeNull();
    expect(gate.decision.mode).toBe('blocked');
    expect(gate.decision.reasons).toEqual([
      'config / setup / dependency / shared-test-helper file(s) changed (package.json) — broad selection (the module graph cannot scope these)',
      'No local full suite: supply an explicit affected-test --gate or use CI for exhaustive verification.',
    ]);
    expect(wholeSuiteOffload).not.toHaveBeenCalled();
  });

  it.each([['selected', false, 'shrink'], ['opt-out', true, 'blocked']])(
    'W5: %s never consults offload', (_name, optOut, mode) => {
      const wholeSuiteOffload = vi.fn(() => true);
      const gate = resolveGate({ runGit: fakeGit(optOut ? ['package.json'] : ['scripts/lib/a.mjs']),
        env: { WE_VERIFY_TEST_TIMEOUT_FACTOR: '1', ...(optOut ? { WE_DIFF_TEST_SELECTION: '0' } : {}) },
        wholeSuiteOffload });
      expect(gate.decision.mode).toBe(mode);
      expect(wholeSuiteOffload).not.toHaveBeenCalled();
    });

  it('W6: offload refusal retains the selection-required exit contract', () => {
    const gate = resolveGate();
    expectOffloadRefusal(gate);
    const result = selectionRequiredResult({ gate, repo, prepDir, runGit: fakeGit(['package.json']) });
    expect(result).toMatchObject({ status: 'selection-required', reason: 'local-selection-bound',
      exitCode: 3, ok: false, redCause: 'refused' });
    expect(result.selectionDetail).toContain('whole-suite-offload-unavailable');
    expect(result.detail).toContain('whole-suite-offload-unavailable');
  });

  it.each([false, true])('W7: since-last-green fallback passes offload=%s through', offload => {
    const wholeSuiteOffload = vi.fn(() => offload);
    const gate = resolveGate({ wholeSuiteOffload, hasGreen: () => false,
      env: { WE_VERIFY_TEST_TIMEOUT_FACTOR: '1', WE_VERIFY_SELECTION: 'since-last-green' } });
    if (offload) expect(gate.decision.mode).toBe('full');
    else expectOffloadRefusal(gate);
    expect(wholeSuiteOffload).toHaveBeenCalled();
    expect(gate.decision.selectionMode.mode).toBe('pr');
  });

  it('W8: absent prep yields the generic hint and preserves the R913 refusal', () => {
    const gate = resolveGate();
    expectOffloadRefusal(gate);
    const result = selectionRequiredResult({ gate, repo, prepDir, runGit: fakeGit(['package.json']) });
    expect(result.hint).toEqual({ reason: 'prep-missing' });
    expect(result.detail).toContain('No prep suggestion (prep-missing); inspect the prep and supply --gate manually, or use CI for exhaustive verification.');
    expect(result.detail).toContain('whole-suite-offload-unavailable');
    expect(result.exitCode).toBe(3);
  });
});
