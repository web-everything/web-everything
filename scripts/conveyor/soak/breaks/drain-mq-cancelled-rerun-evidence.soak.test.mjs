import { expect, it } from 'vitest';
import b from './drain-mq-cancelled-rerun-evidence.mjs';

it(b.title, async () => {
  const report = await b.run({});
  expect(b.judge(report)).toEqual([]);
});
