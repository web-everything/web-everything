import { it, expect } from 'vitest';
import scenario from '../conveyor/soak/breaks/linked-worktree-settings-guard.mjs';

it('both trim checks retain linked worktrees with unsafe or unreadable settings before content probes', async () => {
  const report = await scenario.run();
  // 36 looks at a worktree's settings, and three cases beside them: a tracking ref that origin has rewritten, and a
  // removal with and without --discard.
  expect(report.cases).toBe(39);
  expect(scenario.judge(report)).toEqual([]);
});
