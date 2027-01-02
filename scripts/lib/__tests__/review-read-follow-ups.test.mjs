/** What is decided when a thread or an account cannot be read in one go. */
import { describe, expect, it, vi } from 'vitest';
import { ONE_BY_ONE_BUDGET_MS, withListedCommentAccountsPerPr } from '../comment-accounts.mjs';
import { shapePrs } from '../../readiness/conveyor-state.mjs';
import { readTamperClearance } from '../../merge-ai-prs.mjs';
import { producerReviewVerdict } from '../../pr-land.mjs';
import { readHealThread } from '../../operations/probation-heal-run.mjs';
import { REVIEW_LABELS } from '../review-escalation.mjs';

const rows = (n, tag) => Array.from({ length: n }, (_, i) => ({ number: i + 1,
  comments: [{ id: `IC_${tag}_${i}`, author: { login: 'web-everything' }, body: 'x' }] }));

describe('the account reads row by row', () => {
  it('make no further call after one timed out', () => {
    const gh = vi.fn(() => { throw Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' }); });
    const out = withListedCommentAccountsPerPr(rows(20, 'timeout'), { gh, repo: 'o/n', cache: new Map() });
    expect(gh).toHaveBeenCalledTimes(1);
    expect(out.every((pr) => pr.accountsUnreadable && !pr.comments)).toBe(true);
  });

  it('stop when their time is used, and leave rows that need no lookup as they are', () => {
    let time = 0;
    const gh = vi.fn(() => { time += ONE_BY_ONE_BUDGET_MS / 3; throw new Error('HTTP 502'); });
    const plain = { number: 99, comments: [] };
    const out = withListedCommentAccountsPerPr([...rows(20, 'slow'), plain], { gh, repo: 'o/n', cache: new Map(), now: () => time });
    expect(gh).toHaveBeenCalledTimes(4);
    expect(out.filter((pr) => pr.accountsUnreadable)).toHaveLength(20);
    expect(out.at(-1)).toEqual(plain);
  });
});

describe('what an unread thread says', () => {
  it('does not say that a request is not stood down', () => {
    expect(shapePrs([{ number: 1, accountsUnreadable: true }])[0].stoodDown).toBeNull();
    expect(shapePrs([{ number: 1, comments: [] }])[0].stoodDown).toBe(false);
  });

  it('does not say that a head has no clearance when the first page is full', () => {
    const page = Array.from({ length: 100 }, (_, i) => ({ id: `IC_page_${i}`, author: { login: 'someone' }, body: 'x' }));
    const readComments = vi.fn(() => { throw new Error('unavailable'); });
    expect(readTamperClearance({ comments: page, gh: () => ({}), readComments })).toMatchObject({ read: false });
    expect(readComments).toHaveBeenCalledTimes(1);
  });

  it('leaves no older acceptance standing alone: the hold is set when the acceptance cannot be read', () => {
    const ask = (labels, readComments) => producerReviewVerdict({ label: REVIEW_LABELS.pending, currentLabels: labels,
      sha: 'a'.repeat(40), humanRequired: false, reasons: ['large'], readComments });
    const fail = () => { throw new Error('unavailable'); };
    expect(ask([REVIEW_LABELS.accepted], fail)).toMatchObject({ label: REVIEW_LABELS.pending, apply: true, reasons: ['large'] });
    expect(ask([REVIEW_LABELS.accepted], () => [])).toMatchObject({ label: REVIEW_LABELS.pending, apply: true });
    expect(ask([REVIEW_LABELS.accepted, REVIEW_LABELS.pending], fail)).toMatchObject({ label: REVIEW_LABELS.pending, apply: false });
  });

  it('is read whole to confirm a heal note when the first page is full', () => {
    const calls = [];
    const exec = (_bin, args) => {
      calls.push(args.join(' '));
      if (args[0] === 'pr') return JSON.stringify({ comments: Array.from({ length: 100 }, () => ({ body: 'x' })) });
      throw new Error('stop at the full read');
    };
    expect(() => readHealThread({ pr: 7 }, exec)).toThrow();
    expect(calls.length).toBeGreaterThan(1);
  });
});
