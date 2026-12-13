import { expect, it } from 'vitest';
import b from './paused-review-judge-inflight.mjs';
import { defineBreakTest } from '../define-break-test.mjs';

defineBreakTest(b);

it('persists the running judge through the engine and run store before reading and publishing', () => {
  expect(b.judge(b.run())).toEqual([]);
});
