import { it, expect } from 'vitest';
import scenario from '../conveyor/soak/breaks/linked-worktree-settings-guard.mjs';

it('both trim checks retain linked worktrees with unsafe or unreadable settings before content probes', async () => {
  const report = await scenario.run();
  // 36 looks at a worktree's settings, plus a rewritten tracking ref, removal with and without
  // --discard, and an unreadable-history diagnostic during the removal re-check.
  expect(report.cases).toBe(40);
  expect(scenario.judge(report)).toEqual([]);
});
