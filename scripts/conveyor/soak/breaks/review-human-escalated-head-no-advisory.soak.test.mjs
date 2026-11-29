import { usePolicyFixture } from '../policy-fixture.mjs';
import { describe, expect, it } from 'vitest';
import { defineBreakTest } from '../define-break-test.mjs';
import * as hold from '../../review-referral-hold.mjs';
import * as core from '../../reconcile-core.mjs';
import * as review from '../../../operations/review-pr.mjs';
import * as jury from '../../../lib/jury-core.mjs';
import b, { NOW, REPO, CAPTURED_OPTIONS, rawRun, scenario } from './review-human-escalated-head-no-advisory.mjs';
import { scanMultiRepo } from '../../../lib/multi-repo-scan.mjs';

defineBreakTest(b);

describe('review-human-escalated-head-no-advisory', () => {
  usePolicyFixture(NOW);

  it('uses a repository-neutral fixture whose raw records retain their explicit repository', () => {
    // Scan the exported fixture value in memory: no checkout walk or source-file read.
    expect(scanMultiRepo(`const repo = ${JSON.stringify(REPO)};`)).toEqual([]);
    const record = rawRun({ jury });
    expect(record.input.repo).toBe(REPO);
    expect(hold.reviewRunEvidence(record).repo).toBe(REPO);
  });

  it('exercises both ticks, partial publication, counted failures, missing anchor and conversion deferral', async () => {
    const report = await b.run({ api: { hold, core, review, jury } });
    expect(b.judge(report)).toEqual([]);
  });

  it('tick 1 refuses dispatch and names the refused run and operator re-arm', () => {
    const { pr, plan } = scenario({ hold, core, review, jury }, CAPTURED_OPTIONS);
    expect(plan.dispatch).toEqual([]);
    expect(plan.refusals.map(row => row.kind)).toContain('review-referrals-pending');
    expect(pr.referralHoldAutoResolve).toMatchObject({ outcome: 'stay' });
    expect(pr.referralHoldAutoResolve.why).toContain('review-pr-pr7385-332540e3');
    expect(pr.referralHoldAutoResolve.why).toContain('an operator re-arm runs the one owed advisory');
  });
});
