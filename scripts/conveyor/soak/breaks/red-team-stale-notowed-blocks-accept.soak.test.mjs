import { usePolicyFixture } from '../policy-fixture.mjs';
// Load source modules before the runtime IO guard starts; the replay itself
// injects every mutable reader and keeps all persisted evidence under tempRoot.
import '../../../lib/review-red-team-on-skip.mjs';
import '../../../lib/drain-red-team-evidence.mjs';
import { describe, expect, it } from 'vitest';
import { defineBreakTest } from '../define-break-test.mjs';
import { validateBreakShape } from '../breaks-shape.mjs';
import b from './red-team-stale-notowed-blocks-accept.mjs';

describe('stale pre-accept exception is one-shot soak', () => {
  const policy = usePolicyFixture(new Date('2026-12-02T00:00:00Z'));
  defineBreakTest({ ...b, run: options => b.run({ ...options, tempRoot: policy.root }) });

  it('the direct replay preserves original admission and holds all three flagged repetitions', async () => {
    const report = await b.run({ tempRoot: policy.root });
    expect(b.judge(report)).toEqual([]);
    expect(report.observations.map(row => row.action)).toEqual(['dispatch', 'skip', 'skip', 'skip']);
    expect(validateBreakShape(b, `${b.id}.mjs`)).toBe(b);
  });
});
