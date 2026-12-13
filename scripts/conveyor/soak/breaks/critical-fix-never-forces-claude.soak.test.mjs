import { expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import b from './critical-fix-never-forces-claude.mjs';
import * as mod from './critical-fix-never-forces-claude.mjs';
import { defineBreakTest } from '../define-break-test.mjs';
defineBreakTest(b);

it('detects the fix by executing critical, takeover and exhausted-chain routing', () => {
  expect(b.fixPresent(fileURLToPath(new URL('../../../../', import.meta.url)))).toBe(true);
});

it('T6: violations rejects a critical pick that launches nothing or skips review', () => {
  expect(typeof mod.violations).toBe('function');
  const report = { critical: { executor: 'codex', requiresReview: true },
    takeover: { executor: 'codex', requiresReview: true }, exhausted: { executor: 'claude' }, mode: 'direct' };
  for (const key of ['critical', 'takeover']) {
    for (const pick of [{ executor: null, requiresReview: true }, { executor: 'claude', requiresReview: true },
      { executor: 'codex', requiresReview: false }, { executor: 'codex' }]) {
      expect(mod.violations({ ...report, [key]: pick })).not.toEqual([]);
    }
    expect(mod.violations({ ...report, [key]: { executor: 'antigravity', requiresReview: true } })).toEqual([]);
  }
});
