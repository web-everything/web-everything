import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

vi.mock('../../../lib/settings-files.mjs', async original => ({ ...await original(),
  readSettings: () => ({}), readDeclaredSettings: () => ({ settings: {}, sources: {} }),
}));
vi.mock('../../../lib/review-timing-settings.mjs', async () => {
  const { REVIEW_TIMING_DEFAULTS, FIX_TIMING_DEFAULTS } = await import('../../../lib/review-timing.mjs');
  return { resolveTimingPolicy: () => ({ review: REVIEW_TIMING_DEFAULTS, fix: FIX_TIMING_DEFAULTS }) };
});

import b from './review-seat-timeout-same-model-retry.mjs';
import { dispatchReviewJob } from '../../../operations/review-job.mjs';

let root;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'seat-timeout-replay-test-'));
  vi.spyOn(process, 'cwd').mockReturnValue(root);
  vi.useFakeTimers(); vi.setSystemTime(Date.parse('2026-12-14T14:00:00Z'));
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); rmSync(root, { recursive: true, force: true }); });

it('replays the timeout and proves only the first full dispatch escalates', async () => {
  expect(b.judge(await b.run({ dispatch: dispatchReviewJob }))).toEqual([]);
});

it.each(['missing', 'no-opus'])('replay rejects a second dispatch that is %s', async mode => {
  let calls = 0;
  const dispatch = options => {
    calls += 1;
    if (calls === 2 && mode === 'missing') return { skipped: 'fixture-refusal' };
    return dispatchReviewJob({ ...options, spawnJob: input => options.spawnJob({ ...input,
      argv: calls === 2 && mode === 'no-opus' ? input.argv.filter(flag => flag !== '--review-model=opus') : input.argv,
    }) });
  };
  expect(b.judge(await b.run({ dispatch }))).toContain('second dispatch must spawn with opus exactly once');
});
