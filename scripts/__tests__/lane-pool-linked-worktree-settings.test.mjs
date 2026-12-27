import { it, expect } from 'vitest';
import scenario from '../conveyor/soak/breaks/linked-worktree-settings-guard.mjs';

it('both trim checks retain linked worktrees with unsafe or unreadable settings before content probes', async () => {
  const report = await scenario.run();
  expect(report.cases).toBe(36);
  expect(scenario.judge(report)).toEqual([]);
});
