import { gqlAccount } from '../../lib/__tests__/helpers/our-account-facts.mjs';
import { usePolicyFixture } from '../soak/policy-fixture.mjs';
import { describe, expect, it } from 'vitest';
import { countUnresolvedStandDowns, planReconcile } from '../reconcile-core.mjs';
import {
  buildOperatorAnswer, isOperatorAnswerStandDownSuperseded, noCodeRearmPlan,
} from '../stand-down-answer-core.mjs';
import { buildStandDownComment } from '../stand-down.mjs';
import { rearmWindow } from '../rearm-review.mjs';

const HEAD = '332cdee292e06972214421204c60a9f8bf133ad1';
const HEAD_CHANGED_AT = '2026-11-25T18:00:00Z';
const NOW = Date.parse('2026-11-30T15:00:00Z');
const L = 'IC_kwDORBt1-c8AAAABq3W7PA';
const N = 'IC_kwDORBt1-c8AAAABsgk0JQ';
const A = 'IC_kwDORBt1-c8AAAABsglEmQ';
const HEAD_OPTIONS = { headRefOid: HEAD, headChangedAt: HEAD_CHANGED_AT, lapseOnNewHead: 'on' };
const comment = (id, createdAt, body, login = 'chalbert') => ({
  id, createdAt, body, author: { login, ...gqlAccount(login) },
});

// Frozen, trimmed #7483 thread. Every timestamp is after the current head's commit date,
// so legacy head lapse cannot clear L independently of the answer under test.
function thread({ olderHead = null, olderLogin = 'chalbert', answer = {} } = {}) {
  return [
    comment('IC_verdict', '2026-11-25T18:52:00Z',
      `🔁 review — changes requested\n\non head \`${HEAD}\``),
    comment('IC_begin', '2026-11-25T18:53:22Z',
      `🔒 conveyor fix-begin — fix claim held\n\n**Branch:** \`lane/fixture-7483\` at \`${HEAD.slice(0, 9)}\``),
    comment(L, '2026-11-25T18:55:28Z', buildStandDownComment({
      reason: 'needs-judgment', detail: 'Is the earlier scope ruling still required?', head: olderHead,
    }), olderLogin),
    comment(N, '2026-11-30T14:46:44Z', buildStandDownComment({
      reason: 'needs-judgment', detail: 'Is any code owed before re-arming review?', head: HEAD,
    })),
    comment(A, '2026-11-30T14:46:53Z', buildOperatorAnswer({
      standDownId: N, reason: 'No code is owed for the named stand-down.', actor: 'chalbert',
      channel: 'fixture', disposition: 'rearm-review', noCodeOwed: true, head: HEAD, ...answer,
    })),
  ];
}

function plan(comments) {
  return planReconcile({
    repo: 'we', now: NOW, agents: [], durableCounts: {},
    ciHealBudget: { cap: 3, capSource: 'fixture', resetOnFixHead: true, resetSource: 'fixture' },
    ciHealBudgetRestore: false, verdictSettings: {}, codeqlOwnBudget: false,
    reviewLabelHeal: 'off', standDownHoldsAcrossHeads: { value: false, source: 'fixture' },
    shadowDeps: { mode: 'off' }, requiredChecks: ['gate'], reviewTiming: { startAfter: 'ci-green' },
    prs: [{
      number: 7483, state: 'OPEN', isDraft: false, headRefName: 'lane/fixture-7483',
      headRefOid: HEAD, headChangedAt: HEAD_CHANGED_AT, rowsComplete: true, rowsHead: HEAD,
      labels: [{ name: 'review:changes' }], comments, commits: [], mergeStateStatus: 'CLEAN',
      statusCheckRollup: [{ name: 'gate', status: 'completed', conclusion: 'success' }],
    }],
  });
}

function expectHeld(comments) {
  expect(countUnresolvedStandDowns(comments, HEAD_OPTIONS)).toBe(1);
  const result = plan(comments);
  expect(result.refusals).toContainEqual(expect.objectContaining({
    prNumber: 7483, kind: 'stood-down', standDowns: 1,
  }));
  expect(result.dispatch).not.toContainEqual(expect.objectContaining({ kind: 'rearm-no-code' }));
}

describe('rearm-review consumer resolves only the explicitly named stand-down', () => {
  // Private temp cwd/config and fixed clock; the shared fixture rejects all child processes
  // and undeclared filesystem reads, including live GitHub, lanes and home-directory state.
  usePolicyFixture(NOW);

  it('#7483 shape: an unlisted older stand-down stays held under a head-bound no-code rearm-review answer', () => {
    const comments = thread();
    expect(noCodeRearmPlan({ comments, headRefOid: HEAD, labels: ['review:changes'] }))
      .toMatchObject({ state: 'ready', answerId: A });
    expect(countUnresolvedStandDowns(comments)).toBe(1);
    expect(isOperatorAnswerStandDownSuperseded(comments, comments.findIndex(c => c.id === L))).toBe(false);
    expect(isOperatorAnswerStandDownSuperseded(comments, comments.findIndex(c => c.id === N))).toBe(true);
    expectHeld(comments);
  });

  it('same-head proof does not release an unlisted record', () => {
    const claimed = thread();
    expect(rearmWindow(claimed.slice(0, -1)).claims).toEqual([HEAD.slice(0, 9)]);
    expect(countUnresolvedStandDowns(claimed, HEAD_OPTIONS)).toBe(1);
    const reviewedOnly = claimed.filter(c => c.id !== 'IC_begin');
    expect(rearmWindow(reviewedOnly.slice(0, -1)).reviewedHead).toBe(HEAD);
    expect(rearmWindow(reviewedOnly.slice(0, -1)).claims).toEqual([]);
    expect(countUnresolvedStandDowns(reviewedOnly, HEAD_OPTIONS)).toBe(1);
  });

  it('head-bound unlisted older record stays held', () => {
    expectHeld(thread({ olderHead: HEAD }));
  });

  it('two needs-judgment questions on one head', () => {
    const comments = thread({ olderHead: HEAD });
    expect(isOperatorAnswerStandDownSuperseded(comments, comments.findIndex(c => c.id === L))).toBe(false);
    expect(isOperatorAnswerStandDownSuperseded(comments, comments.findIndex(c => c.id === N))).toBe(true);
    expectHeld(comments);
  });

  it('named record alone is resolved', () => {
    const comments = thread().filter(c => c.id !== L);
    expect(countUnresolvedStandDowns(comments, HEAD_OPTIONS)).toBe(0);
    const result = plan(comments);
    expect(result.refusals).toEqual([]);
    expect(result.dispatch).toContainEqual(expect.objectContaining({
      prNumber: 7483, kind: 'rearm-no-code', expectHead: HEAD, answerId: A,
    }));
  });

  it('later plain answer resolves both (newest-wins)', () => {
    const comments = [...thread(), comment('IC_plain', '2026-11-30T14:47:00Z', buildOperatorAnswer({
      standDownId: N, reason: 'Both questions are answered.', actor: 'chalbert', channel: 'fixture',
    }))];
    expect(countUnresolvedStandDowns(comments, HEAD_OPTIONS)).toBe(0);
  });

  it('untrusted older record is never counted', () => {
    expect(countUnresolvedStandDowns(thread({ olderLogin: 'untrusted-fixture' }), HEAD_OPTIONS)).toBe(0);
  });

  it('rearm-review without noCodeOwed leaves L held', () => {
    expectHeld(thread({ answer: { noCodeOwed: undefined, head: undefined } }));
  });

  it('rearm-review without an answer head leaves L held', () => {
    expectHeld(thread({ answer: { head: undefined } }));
  });
});
