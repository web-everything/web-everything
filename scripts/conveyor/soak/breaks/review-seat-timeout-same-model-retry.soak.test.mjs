import { expect, it } from 'vitest';
import b from './review-seat-timeout-same-model-retry.mjs';
import { dispatchReviewJob } from '../../../operations/review-job.mjs';

it('replays the timeout and proves only the first full dispatch escalates', async () => {
  expect(b.judge(await b.run({ dispatch: dispatchReviewJob }))).toEqual([]);
});
