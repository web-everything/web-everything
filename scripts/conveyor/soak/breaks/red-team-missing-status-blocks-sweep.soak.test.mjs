import { expect, it } from 'vitest';
import scenario from './red-team-missing-status-blocks-sweep.mjs';
it(scenario.title, async () => {
  expect(scenario.judge(await scenario.run())).toEqual([]);
});
