import { usePolicyFixture } from '../policy-fixture.mjs';
// Load immutable runtime fingerprints before the per-test policy/I/O fixture takes over.
import '../../../operations/review-loop-cli.mjs';
import b from './ci-held-record-effect-never-resumes.mjs';
import { defineBreakTest } from '../define-break-test.mjs';
import { describe, expect, it } from 'vitest';
defineBreakTest(b);

describe('LABEL-SWAP-DEADLINE-GUARD isolated replay', () => {
  usePolicyFixture(1795000000000);
  it('deadline-deferred record resumes within the bound and escalates after it (LABEL-SWAP-DEADLINE-GUARD)', async () => {
    const report = await b.run({});
    expect(b.judge(report)).toEqual([]);
    expect(report.cases).toEqual(expect.arrayContaining([
      { kind: 'deadline-deferred record resumes within the bound', runId: 'ci-held-original' },
      { kind: 'deadline-deferred record resumes at the bound', runId: 'ci-held-original' },
      { kind: 'deadline-deferred record escalates after the bound', runId: 'fresh-panel' },
      { kind: 'deadline-first', action: 'review' },
      { kind: 'deadline-over-bound', action: 'skip' },
    ]));
  });
});
