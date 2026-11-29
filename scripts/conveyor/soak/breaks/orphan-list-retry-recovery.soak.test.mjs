import { expect, it } from 'vitest';
import scenario from './orphan-list-retry-recovery.mjs';
import { defineBreakTest } from '../define-break-test.mjs';

defineBreakTest(scenario);

it('recovers persisted listing failures after N+1 failed dependency probes', async () => {
  expect(scenario.judge(await scenario.run())).toEqual([]);
});
