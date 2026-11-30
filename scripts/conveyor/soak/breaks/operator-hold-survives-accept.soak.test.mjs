import { it, expect, vi } from 'vitest';
// Inject the strategy's remaining settings reader: the replay never reads the host or checkout settings.
vi.mock('../../../lib/red-team-check-run.mjs', async original => ({ ...await original(),
  readRedTeamGateSource: () => ({ value: { source: 'both' }, sources: { source: 'fixture' } }),
}));
import b from './operator-hold-survives-accept.mjs';
import { defineBreakTest } from '../define-break-test.mjs';
defineBreakTest(b);
it('dequeues an operator-held PR with default queue safety settings', async () => {
  const report = await b.run();
  expect(report.violations).toEqual([]);
  expect(report.lines.join('\n')).toContain('dequeueOnSendBack=true (standard)');
  expect(report.dequeues).toBe(1);
  expect(report.queued).toBe(false);
  expect(report.queueReads.slice(-2)).toEqual([true, false]);
});
it('refuses prefix-based cleanup before label IO and keeps the accepted PR held through the drain', async () => {
  const report = await b.run();
  expect(report.cleanupRefused).toBe(true);
  expect(report.cleanupWrites).toBe(0);
  expect(report.violations).toEqual([]);
});
