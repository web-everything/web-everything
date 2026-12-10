import { it, expect } from 'vitest';
import b from './infra-recovery-manual-origin.mjs';

it('T6/T13 recovers a pinned manual record through parent and child gates with hermetic IO', async () => {
  expect(b.judge(await b.run({}))).toEqual([]);
});
