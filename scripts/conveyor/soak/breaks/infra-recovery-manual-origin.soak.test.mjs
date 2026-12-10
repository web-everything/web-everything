import { expect, it } from 'vitest';
import { replay } from './infra-recovery-manual-origin.mjs';

it('T13 manual-origin recovery replay has zero violations', async () => {
  expect((await replay()).violations).toEqual([]);
});
