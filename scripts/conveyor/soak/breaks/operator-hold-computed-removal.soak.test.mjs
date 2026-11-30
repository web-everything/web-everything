import { it, expect } from 'vitest';
import b from './operator-hold-computed-removal.mjs';
import { defineBreakTest } from '../define-break-test.mjs';

defineBreakTest(b);
it('blocks prefix cleanup and daemon park before any partial label write', async () => {
  const report = await b.run();
  expect(report.violations).toEqual([]);
  expect(report.refusals).toHaveLength(2);
  expect(report.calls).toEqual([]);
  expect(report.labels).toEqual(['review:pending', 'hold:operator']);
});
