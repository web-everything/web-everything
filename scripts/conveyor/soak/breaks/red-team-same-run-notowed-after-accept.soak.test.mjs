import { usePolicyFixture } from '../policy-fixture.mjs';
// Import the real source closure before the replay's runtime IO guard starts.
import '../../../lib/review-red-team-on-skip.mjs';
import '../../../lib/drain-red-team-evidence.mjs';
import '../../../operations/run-store.mjs';
import { describe, expect, it } from 'vitest';
import { defineBreakTest } from '../define-break-test.mjs';
import { validateBreakShape } from '../breaks-shape.mjs';
import b from './red-team-same-run-notowed-after-accept.mjs';

describe('same-run post-accept not-owed first pass soak', () => {
  const policy = usePolicyFixture(new Date('2026-12-03T01:56:06Z'));
  defineBreakTest({ ...b, run: options => b.run({ ...options, tempRoot: policy.root }) });
  it('dispatches the first pass and holds all three flagged repetitions', async () => {
    const report = await b.run({ tempRoot: policy.root });
    expect(b.judge(report)).toEqual([]);
    expect(report.observations.map(row => row.action)).toEqual(['dispatch', 'skip', 'skip', 'skip']);
    expect(validateBreakShape(b, `${b.id}.mjs`)).toBe(b);
  });
});
