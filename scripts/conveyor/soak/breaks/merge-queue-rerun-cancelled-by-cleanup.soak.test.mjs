import { expect, it } from 'vitest';
import b from './merge-queue-rerun-cancelled-by-cleanup.mjs';

it(b.title, async () => {
  const report = await b.run({});
  expect(b.judge(report)).toEqual([]);
});
