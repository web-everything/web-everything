import { expect, it } from 'vitest';
import scenario from './orphan-list-child-timeout-override.mjs';
import { defineBreakTest } from '../define-break-test.mjs';

defineBreakTest(scenario);

it('scans with the supported timeout override and bounds pagination and retry budgets', () => {
  expect(scenario.judge(scenario.run())).toEqual([]);
});
