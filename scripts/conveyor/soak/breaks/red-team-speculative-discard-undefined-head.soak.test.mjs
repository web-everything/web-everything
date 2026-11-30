import { afterEach, beforeEach, expect, it, vi } from 'vitest';
vi.mock('node:os', async original => ({ ...await original(), hostname: () => 'fixture-host' }));
vi.mock('../../../lib/pid-alive.mjs', async original => ({ ...await original(), pidNamespace: () => 'fixture-ns', pidStartTime: () => 'fixture-start' }));
import scenario from './red-team-speculative-discard-undefined-head.mjs';
beforeEach(() => { vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-30T17:00:00Z')); });
afterEach(() => vi.restoreAllMocks());
it(scenario.title, async () => {
  expect(scenario.judge(await scenario.run({}))).toEqual([]);
});
