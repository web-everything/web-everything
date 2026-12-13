import { it, expect } from 'vitest';
import b from './logged-smell-persisting-event.mjs';

it(b.title, async () => {
  const report = await b.run({});
  expect(b.judge(report)).toEqual([]);
  expect(report.events).toHaveLength(2);
  expect(report.episodes).toHaveLength(1);
  expect(report.history).toHaveLength(1);
}, 60_000);
