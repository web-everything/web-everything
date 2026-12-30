import { gqlAccount, numberOurAccounts } from './helpers/our-account-facts.mjs';
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { REFERRAL_CARRY_REASON, AUTO_POLICY_ACTOR, buildOperatorRulingComment, mandatoryReferralReviewer, normalizeFinding, referralFindingKey, renderReferralRecord } from '../jury-core.mjs';
import {
  rulingNeeded, ignoredRulings, unverifiedOnHead, rulingDisputeText, claimSimilarity, sameFinding, hasSentBack, renderRulingNotAddressed,
  fixerRulingBrief, RULING_NOT_ADDRESSED_MARKER,
} from '../ruling-ledger.mjs';

// Ledger fixtures must not depend on which historical commits exist in the host checkout.
// The real Git probe is covered by restack-equivalence.test.mjs.
vi.mock('../restack-equivalence.mjs', () => ({ isRestackOf: () => false }));

const repo = 'web-everything/web-everything';
const H1 = 'a'.repeat(40), H2 = 'b'.repeat(40), H3 = 'c'.repeat(40);
const t = (n) => new Date(Date.parse('2026-10-03T08:00:00Z') + n * 60_000).toISOString();
const finding = (summary, file = 'policy/pointer.md', extra = {}) => ({ summary, file, line: 12, verdict: 'CONFIRMED', impactIfUnfixed: 'broken', ...extra });
const SUMMARY = 'policy pointer files are missing from the standards manifest so the gate cannot see them';

function record({ head, runId, summary = SUMMARY, file, rulings = [], extra }) {
  const original = finding(summary, file, extra);
  const key = referralFindingKey('judge', original);
  const reviewer = mandatoryReferralReviewer(runId);
  return { version: 1, repo, pr: 3794, head, runId, reviewer, authorBody: '<!-- authored-by-actor: author -->',
    attempted: true, referrals: [{ key, seat: 'judge', original, finding: normalizeFinding(original) }],
    rulings: rulings.map((r, i) => ({ id: `r${i}`, key, reviewerId: reviewer.id, lens: reviewer.lens,
      result: r.result, rationale: r.rationale ?? 'no', evidence: r.evidence ?? ['e'], ...(r.card ? { card: r.card } : {}),
      ...(r.supersedes ? { supersedes: r.supersedes } : {}) })) };
}
const comment = (rec, n, login = 'web-everything') => ({ body: renderReferralRecord(rec), createdAt: t(n), author: { login, ...gqlAccount(login) } });
const block = { result: 'block', rationale: 'pointer files must be listed; do not ship without them' };

describe('rulingNeeded', () => {
  it('uses the live operator ruling for attempted findings', () => {
    const r = record({ head: H1, runId: 'run-operator' });
    const body = buildOperatorRulingComment({ version: 1, repo, pr: r.pr, head: H1,
      actor: 'chalbert', channel: 'test', reason: 'not a defect', at: t(6), clearerId: '',
      rulings: [{ runId: r.runId, key: r.referrals[0].key, result: 'not-real' }] });
    expect(rulingNeeded({ headRefOid: H1, comments: [comment(r, 5),
      { body, author: { login: 'chalbert', ...gqlAccount('chalbert') } }] })).toBeNull();
  });
  it('lists pending findings of the current head with file and summary, and when it began', () => {
    const need = rulingNeeded({ headRefOid: H1, comments: [comment(record({ head: H1, runId: 'run-1' }), 5)] });
    expect(need.head).toBe(H1);
    expect(need.findings).toHaveLength(1);
    expect(need.findings[0]).toMatchObject({ file: 'policy/pointer.md', summary: SUMMARY });
    expect(need.since).toBe(Date.parse(t(5)));
  });
  it('clears once every finding has a ruling (last snapshot wins)', () => {
    const comments = [comment(record({ head: H1, runId: 'run-1' }), 5),
      comment(record({ head: H1, runId: 'run-1', rulings: [block] }), 9)];
    expect(rulingNeeded({ headRefOid: H1, comments })).toBeNull();
  });
  it('a record on an earlier head asks nothing of a new head', () => {
    expect(rulingNeeded({ headRefOid: H2, comments: [comment(record({ head: H1, runId: 'run-1' }), 5)] })).toBeNull();
  });
  it('ignores an unattempted record and a record from an untrusted author', () => {
    const unattempted = { ...record({ head: H1, runId: 'run-1' }), attempted: false };
    expect(rulingNeeded({ headRefOid: H1, comments: [comment(unattempted, 1)] })).toBeNull();
    expect(rulingNeeded({ headRefOid: H1, comments: [comment(record({ head: H1, runId: 'run-1' }), 1, 'stranger')] })).toBeNull();
  });
  it('is null without a usable head', () => {
    expect(rulingNeeded({ headRefOid: '', comments: [comment(record({ head: H1, runId: 'r' }), 1)] })).toBeNull();
  });
});

describe('ignoredRulings', () => {
  const history = [
    comment(record({ head: H1, runId: 'run-1' }), 1),
    comment(record({ head: H1, runId: 'run-1', rulings: [block] }), 3),
  ];
  it('flags a block-ruled finding that came back on a new head, carrying the original ruling', () => {
    const comments = [...history, comment(record({ head: H2, runId: 'run-2' }), 20)];
    const ig = ignoredRulings({ headRefOid: H2, comments });
    expect(ig.misses).toBe(1);
    expect(ig.escalate).toBe(false);
    expect(ig.matches[0].ruling).toMatch(/pointer files must be listed/);
    expect(ig.matches[0].priorHead).toBe(H1);
  });
  describe('re-check carries are unverified on the live head (#6296, #6262)', () => {
    const carry = (rec, shape) => {
      const recheck = { status: 'needs re-check on live head', fromHead: H1, head: H2 };
      return shape === 'referral' ? { ...rec, referrals: rec.referrals.map((f) => ({ ...f, recheck })) }
        : { ...rec, rechecks: [{ key: rec.referrals[0].key, ...recheck }] };
    };
    it.each(['referral', 'record.rechecks'])('%s carry does not prove a regression and still holds acceptance', (shape) => {
      const current = carry(record({ head: H2, runId: 'run-2' }), shape);
      const pr = { headRefOid: H2, comments: [...history, comment(current, 20)] };
      expect(ignoredRulings(pr, { humanAt: 1 })).toBeNull();
      expect(unverifiedOnHead(pr)).toEqual([{ finding: expect.objectContaining({ key: current.referrals[0].key, file: 'policy/pointer.md' }),
        runId: 'run-2', priorHead: H1 }]);
      expect(rulingNeeded(pr, { humanAt: 1 })?.findings).toEqual([expect.objectContaining({ reason: 'pending' })]);
    });
    it('without a carry, the same re-list is a real regression', () => {
      const pr = { headRefOid: H2, comments: [...history, comment(record({ head: H2, runId: 'run-2' }), 20)] };
      expect(ignoredRulings(pr)?.matches).toHaveLength(1);
      expect(unverifiedOnHead(pr)).toEqual([]);
    });
    it('only the re-confirmed finding escalates; the dispute names the unverified carry', () => {
      const old = record({ head: H1, runId: 'focus-old', file: 'widget/focus.md', rulings: [block] });
      const current = record({ head: H2, runId: 'focus-new', file: 'widget/focus.md' });
      const carried = carry(record({ head: H2, runId: 'run-2' }), 'referral');
      const pr = { headRefOid: H2, comments: [...history, comment(old, 5), comment(current, 20), comment(carried, 21)] };
      const ig = ignoredRulings(pr, { humanAt: 1 });
      expect(ig.matches).toHaveLength(1);
      expect(ig.matches[0].finding.file).toBe('widget/focus.md');
      expect(ig.escalate).toBe(true);
      expect(ig.unverified).toEqual(unverifiedOnHead(pr));
      expect(ig.unverified).toHaveLength(1);
      expect(rulingDisputeText(6296, ig)).toContain(' Unverified on head (not re-confirmed by a run on this head): policy/pointer.md:12.');
    });
    it('unverified reporting needs a valid head and trusted attempted current-head records', () => {
      const current = carry(record({ head: H2, runId: 'run-2' }), 'referral');
      expect(unverifiedOnHead({ headRefOid: '', comments: [comment(current, 20)] })).toEqual([]);
      expect(unverifiedOnHead({ headRefOid: H3, comments: [comment(current, 20)] })).toEqual([]);
      expect(unverifiedOnHead({ headRefOid: H2, comments: [comment(current, 20, 'stranger')] })).toEqual([]);
      expect(unverifiedOnHead({ headRefOid: H2, comments: [comment({ ...current, attempted: false }, 20)] })).toEqual([]);
    });
  });
  it('matches a reworded claim on the same file, and a drifted line', () => {
    const reworded = 'the policy pointer files are still missing from the standards manifest, so the gate cannot see them';
    const comments = [...history, comment(record({ head: H2, runId: 'run-2', summary: reworded }), 20)];
    expect(ignoredRulings({ headRefOid: H2, comments })?.matches).toHaveLength(1);
  });
  it('does not match a different file or an unrelated claim', () => {
    const other = [...history, comment(record({ head: H2, runId: 'run-2', file: 'other/file.md' }), 20)];
    expect(ignoredRulings({ headRefOid: H2, comments: other })).toBeNull();
    const unrelated = [...history, comment(record({ head: H2, runId: 'run-2', summary: 'button colour contrast is too low in dark theme' }), 20)];
    expect(ignoredRulings({ headRefOid: H2, comments: unrelated })).toBeNull();
  });
  // plateau-app #202, 2026-10-04: a reviewer block on head 1 was overruled by the operator's not-real on head 2;
  // the finding coming back on head 3 is not an ignored ruling, and must not raise advisory:ruling-needed.
  it('is quiet when a later structured operator ruling overruled the earlier block', () => {
    const r2 = record({ head: H2, runId: 'run-2' });
    const overrule = buildOperatorRulingComment({ version: 1, repo, pr: r2.pr, head: H2, actor: 'chalbert',
      channel: 'test', reason: 'fixed', at: t(12), clearerId: '',
      rulings: [{ runId: r2.runId, key: r2.referrals[0].key, result: 'not-real' }] });
    const comments = [...history, comment(r2, 10), { body: overrule, author: { login: 'chalbert', ...gqlAccount('chalbert') }, createdAt: t(12) },
      comment(record({ head: H3, runId: 'run-3' }), 20)];
    expect(ignoredRulings({ headRefOid: H3, comments })).toBeNull();
  });
  describe('what an operator overrule does NOT overrule', () => {
    const opNotReal = (rec, n) => ({ author: { login: 'chalbert', ...gqlAccount('chalbert') }, createdAt: t(n),
      body: buildOperatorRulingComment({ version: 1, repo, pr: rec.pr, head: rec.head, actor: 'chalbert', channel: 'test',
        reason: 'not a defect', at: t(n), clearerId: '', rulings: [{ runId: rec.runId, key: rec.referrals[0].key, result: 'not-real' }] }) });
    it('a reviewer block recorded AFTER the operator overrule stands (ordering)', () => {
      const r1 = record({ head: H1, runId: 'run-1' });
      const r2 = record({ head: H2, runId: 'run-2' });
      const comments = [comment(r1, 1), comment(record({ head: H1, runId: 'run-1', rulings: [block] }), 3), opNotReal(r1, 4),
        comment(r2, 10), comment(record({ head: H2, runId: 'run-2', rulings: [block] }), 12),
        comment(record({ head: H3, runId: 'run-3' }), 20)];
      const ig = ignoredRulings({ headRefOid: H3, comments });
      expect(ig?.matches).toHaveLength(1);
      expect(ig.matches[0].priorHead).toBe(H2);
    });
    it('a short operator not-real on a different same-file finding leaves the longer block standing (match gate)', () => {
      const unrelated = record({ head: H1, runId: 'run-0', summary: 'standards manifest missing' });
      const comments = [...history, comment(unrelated, 2), opNotReal(unrelated, 4), comment(record({ head: H2, runId: 'run-2' }), 20)];
      expect(ignoredRulings({ headRefOid: H2, comments })?.matches).toHaveLength(1);
    });
    // An operator overrule is scoped to the instance the operator saw: the same words at another place, or at another
    // severity, are a different finding, so the earlier ruling must not overrule a standing block on it.
    it.each([
      ['a different line (beyond the window)', { line: 200 }],
      ['a different impact', { impactIfUnfixed: 'unrecoverable' }],
    ])('an operator not-real on one instance does not overrule a same-summary block at %s', (_, extra) => {
      const ruledInstance = record({ head: H1, runId: 'run-0' });
      const blocked = record({ head: H1, runId: 'run-1', extra });
      const comments = [comment(blocked, 1), comment(record({ head: H1, runId: 'run-1', extra, rulings: [block] }), 3),
        comment(ruledInstance, 4), opNotReal(ruledInstance, 5), comment(record({ head: H2, runId: 'run-2', extra }), 20)];
      expect(ignoredRulings({ headRefOid: H2, comments })?.matches).toHaveLength(1);
      // control: the SAME instance (same line and severity) is overruled
      const same = [comment(record({ head: H1, runId: 'run-1' }), 1), comment(record({ head: H1, runId: 'run-1', rulings: [block] }), 3),
        comment(ruledInstance, 4), opNotReal(ruledInstance, 5), comment(record({ head: H2, runId: 'run-2' }), 20)];
      expect(ignoredRulings({ headRefOid: H2, comments: same })).toBeNull();
    });
    // reviewer block -> operator not-real -> operator block: the LATEST operator ruling decides, so the block stands.
    it.each([false, true])('a later operator block withdraws an intervening operator not-real overrule (carried block: %s)', (carriedBlock) => {
      const r1 = record({ head: H1, runId: 'run-1' });
      const opBlock = (rec, n) => ({ author: { login: 'chalbert', ...gqlAccount('chalbert') }, createdAt: t(n),
        body: buildOperatorRulingComment({ version: 1, repo, pr: rec.pr, head: rec.head, actor: 'chalbert', channel: 'test',
          reason: 'it is real after all', at: t(n), clearerId: '', rulings: [{ runId: rec.runId, key: rec.referrals[0].key, result: 'block' }] }) });
      const r3 = record({ head: H3, runId: 'run-3' });
      const key = r3.referrals[0].key;
      const current = carriedBlock ? { ...r3, carried: [{ key, reason: REFERRAL_CARRY_REASON,
        from: { head: H1, runId: 'run-1', key }, result: 'block' }] } : r3;
      const base = [comment(r1, 1), comment(record({ head: H1, runId: 'run-1', rulings: [block] }), 3), opNotReal(r1, 4)];
      // control: without the later block, the not-real overrule stands and nothing is ignored
      expect(ignoredRulings({ headRefOid: H3, comments: [...base, comment(current, 20)] })).toBeNull();
      const ig = ignoredRulings({ headRefOid: H3, comments: [...base, opBlock(r1, 6), comment(current, 20)] });
      expect(ig?.matches).toHaveLength(1);
      expect(ig.matches[0].priorHead).toBe(H1);
    });
    it('a reworded operator overrule of the SAME finding still overrules it', () => {
      const reworded = record({ head: H1, runId: 'run-0', summary: 'the policy pointer files are still missing from the standards manifest, so the gate cannot see them' });
      const comments = [...history, comment(reworded, 2), opNotReal(reworded, 4), comment(record({ head: H2, runId: 'run-2' }), 20)];
      expect(ignoredRulings({ headRefOid: H2, comments })).toBeNull();
    });
  });
  // {reviewer block on an earlier head} x {what settles the finding on THIS head}.
  describe('a finding the operator settled on this head is never an ignored ruling', () => {
    const opComment = (rec, head, result, n) => ({ author: { login: 'chalbert', ...gqlAccount('chalbert') }, createdAt: t(n),
      body: buildOperatorRulingComment({ version: 1, repo, pr: rec.pr, head, actor: 'chalbert', channel: 'test',
        reason: 'settled', at: t(n), clearerId: '', rulings: [{ runId: rec.runId, key: rec.referrals[0].key, result }] }) });
    const r1 = () => record({ head: H1, runId: 'run-1' });
    const carriedOn = (rec) => ({ ...rec, carried: [{ key: rec.referrals[0].key, reason: REFERRAL_CARRY_REASON,
      from: { head: H1, runId: 'run-1', key: rec.referrals[0].key }, result: 'not-real' }] });
    it('is flagged when nothing settled it (control)', () => {
      const r2 = record({ head: H2, runId: 'run-2' });
      expect(ignoredRulings({ headRefOid: H2, comments: [...history, comment(r2, 10)] })?.matches).toHaveLength(1);
    });
    it.each(['not-real', 'block'])('is quiet after the operator ruled %s on this head', (result) => {
      const r2 = record({ head: H2, runId: 'run-2' });
      expect(ignoredRulings({ headRefOid: H2, comments: [...history, comment(r2, 10), opComment(r2, H2, result, 11)] })).toBeNull();
    });
    it('is quiet for a finding carried forward from an operator ruling still in the thread', () => {
      const r2 = carriedOn(record({ head: H2, runId: 'run-2' }));
      // The operator's backing ruling sits BEFORE the reviewer block in the thread, so it does not overrule that
      // block: only the carried skip can settle the finding here.
      const [first, blockRecord] = history;
      expect(ignoredRulings({ headRefOid: H2, comments: [first, opComment(r1(), H1, 'not-real', 2), blockRecord, comment(r2, 10)] })).toBeNull();
    });
    // {carried result} x {reviewer block earlier}: only a carried `block` leaves the finding an ignored ruling — the
    // fixer left the cited lines unchanged, which is exactly what the operator's block told it not to do.
    describe.each([
      ['not-real', false], ['card', false], ['block', true],
    ])('a finding carried forward from an operator %s', (result, flagged) => {
      it(flagged ? 'is still an ignored ruling (the fixer left the blocked lines unchanged)' : 'is settled, not ignored', () => {
        const key = record({ head: H2, runId: 'run-2' }).referrals[0].key;
        const r2 = { ...record({ head: H2, runId: 'run-2' }), carried: [{ key, reason: REFERRAL_CARRY_REASON,
          from: { head: H1, runId: 'run-1', key }, result, ...(result === 'card' ? { card: 'we:backlog/1234-x.md' } : {}) }] };
        const op = { author: { login: 'chalbert', ...gqlAccount('chalbert') }, createdAt: t(2),
          body: buildOperatorRulingComment({ version: 1, repo, pr: r1().pr, head: H1, actor: 'chalbert', channel: 'test',
            reason: 'settled', at: t(2), clearerId: '',
            rulings: [{ runId: 'run-1', key, result, ...(result === 'card' ? { card: 'we:backlog/1234-x.md' } : {}) }] }) };
        const [first, blockRecord] = history;
        const ig = ignoredRulings({ headRefOid: H2, comments: [first, op, blockRecord, comment(r2, 10)] });
        if (flagged) expect(ig?.matches).toHaveLength(1);
        else expect(ig).toBeNull();
      });
    });
    it('is flagged when the carried finding\'s operator backing is gone', () => {
      const r2 = carriedOn(record({ head: H2, runId: 'run-2' }));
      expect(ignoredRulings({ headRefOid: H2, comments: [...history, comment(r2, 10)] })?.matches).toHaveLength(1);
    });
    // The gate (`referralRecordState`) reads the LATEST ruling on the carried-from finding and needs it to still say
    // what was carried; the ledger must agree, or a re-ruled backing leaves the reviewer block unflagged.
    // Only a re-ruling to `block` leaves the reviewer's earlier block standing: a later not-real/card ruling
    // overrules it on its own, which the ledger already honours.
    it.each([
      ['not-real', undefined, 'block', undefined],
      ['card', 'we:backlog/1234-x.md', 'block', undefined],
    ])('is flagged when the operator re-ruled a carried %s (%s) as %s (%s) after the carry', (was, wasCard, now, nowCard) => {
      const key = record({ head: H2, runId: 'run-2' }).referrals[0].key;
      const r2 = { ...record({ head: H2, runId: 'run-2' }), carried: [{ key, reason: REFERRAL_CARRY_REASON,
        from: { head: H1, runId: 'run-1', key }, result: was, ...(wasCard ? { card: wasCard } : {}) }] };
      const op = (result, card, n) => ({ author: { login: 'chalbert', ...gqlAccount('chalbert') }, createdAt: t(n),
        body: buildOperatorRulingComment({ version: 1, repo, pr: r1().pr, head: H1, actor: 'chalbert', channel: 'test',
          reason: 'settled', at: t(n), clearerId: '', rulings: [{ runId: 'run-1', key, result, ...(card ? { card } : {}) }] }) });
      const [first, blockRecord] = history;
      const comments = (...ops) => [first, op(was, wasCard, 2), blockRecord, ...ops, comment(r2, 10)];
      expect(ignoredRulings({ headRefOid: H2, comments: comments() })).toBeNull(); // control: backing intact
      expect(ignoredRulings({ headRefOid: H2, comments: comments(op(now, nowCard, 4)) })?.matches).toHaveLength(1);
    });
  });
  it('is quiet when the earlier ruling was not block (card / not-real)', () => {
    const rulingCard = [comment(record({ head: H1, runId: 'run-1' }), 1),
      comment(record({ head: H1, runId: 'run-1', rulings: [{ result: 'not-real' }] }), 3),
      comment(record({ head: H2, runId: 'run-2' }), 20)];
    expect(ignoredRulings({ headRefOid: H2, comments: rulingCard })).toBeNull();
  });
  it('does not resurrect a block superseded in a later snapshot', () => {
    const withdrawn = [comment(record({ head: H1, runId: 'run-1' }), 1),
      comment(record({ head: H1, runId: 'run-1', rulings: [block] }), 3),
      comment(record({ head: H1, runId: 'run-1', rulings: [block, { result: 'not-real', supersedes: 'r0' }] }), 5)];
    const comments = [...withdrawn, comment(record({ head: H2, runId: 'run-2' }), 20)];
    expect(ignoredRulings({ headRefOid: H2, comments })).toBeNull();
    // control: the same thread without the superseding snapshot still flags the miss
    expect(ignoredRulings({ headRefOid: H2, comments: [...history, comment(record({ head: H2, runId: 'run-2' }), 20)] })?.misses).toBe(1);
  });
  it('keeps the blocks of two runs on one head that reuse the same ruling id', () => {
    const other = 'the widget focus ring is dropped when the host page sets a custom outline colour';
    const comments = [...history,
      comment(record({ head: H1, runId: 'run-1b', summary: other, file: 'widget/focus.md' }), 2),
      comment(record({ head: H1, runId: 'run-1b', summary: other, file: 'widget/focus.md', rulings: [block] }), 4),
      comment(record({ head: H2, runId: 'run-2' }), 20),
      comment(record({ head: H2, runId: 'run-2b', summary: other, file: 'widget/focus.md' }), 21)];
    expect(ignoredRulings({ headRefOid: H2, comments }).matches.map((m) => m.finding.file).sort()).toEqual(['policy/pointer.md', 'widget/focus.md']);
  });
  it('a fresh re-ruling restarts the miss count: it is measured from the latest block, not the first', () => {
    const comments = [...history,
      comment(record({ head: H2, runId: 'run-2' }), 20),
      comment(record({ head: H2, runId: 'run-2', rulings: [block] }), 22),
      comment(record({ head: H3, runId: 'run-3' }), 40)];
    const ig = ignoredRulings({ headRefOid: H3, comments });
    expect(ig.misses).toBe(1);
    expect(ig.escalate).toBe(false);
  });
  it('is quiet once the new head already has its own ruling', () => {
    const comments = [...history, comment(record({ head: H2, runId: 'run-2' }), 20),
      comment(record({ head: H2, runId: 'run-2', rulings: [block] }), 22)];
    expect(ignoredRulings({ headRefOid: H2, comments })).toBeNull();
  });
  it('counts the second miss, and asks the operator at the ladder\'s own threshold (default 3: resend, stronger model, then a person)', () => {
    const comments = [...history, comment(record({ head: H2, runId: 'run-2' }), 20), comment(record({ head: H3, runId: 'run-3' }), 40)];
    const ig = ignoredRulings({ headRefOid: H3, comments });
    expect(ig.misses).toBe(2);
    expect(ig.escalate).toBe(false);
    expect(ignoredRulings({ headRefOid: H3, comments }, { humanAt: 2 }).escalate).toBe(true);
  });
  it('knows when the head was already sent back', () => {
    const comments = [...history, comment(record({ head: H2, runId: 'run-2' }), 20)];
    const ig = ignoredRulings({ headRefOid: H2, comments });
    expect(ig.sentBack).toBe(false);
    const notice = { body: renderRulingNotAddressed(ig), createdAt: t(21), author: { login: 'web-everything', ...gqlAccount('web-everything') } };
    expect(ignoredRulings({ headRefOid: H2, comments: [...comments, notice] }).sentBack).toBe(true);
    expect(hasSentBack([{ ...notice, author: { login: 'stranger' } }], H2)).toBe(false);
    expect(hasSentBack([notice], H3)).toBe(false);
  });
  it('renders the ruling into both the comment and the fixer brief', () => {
    const ig = ignoredRulings({ headRefOid: H2, comments: [...history, comment(record({ head: H2, runId: 'run-2' }), 20)] });
    const body = renderRulingNotAddressed(ig);
    expect(body.startsWith(RULING_NOT_ADDRESSED_MARKER)).toBe(true);
    expect(body).toMatch(/policy\/pointer\.md:12/);
    expect(fixerRulingBrief(ig)).toMatch(/Operator ruling, verbatim: block: pointer files must be listed/);
    expect(fixerRulingBrief(ig)).toMatch(/did not satisfy/);
  });
});

// Held item 141 — live 2026-10-08 on #4361 (head a5938d89), #4433 (head 4705dcf8) and #4402: the daemons raised
// "ruling dispute" / "owed a fix, not a review" for blocks recorded on OLDER heads that the CURRENT head's reviewer had
// ruled not-real (fixed) with line evidence. A block from an older head is satisfied by such a ruling; only a block
// genuinely re-raised on the current head (unruled, or ruled block again) counts as "came back".
describe('ignoredRulings — an older-head block the current-head reviewer ruled not-real with evidence (held item 141)', () => {
  const fixture = (name) => numberOurAccounts(JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'conveyor', '__tests__', 'fixtures', name), 'utf8')));
  const autoBlock = (rec, n) => ({ author: { login: 'web-everything', ...gqlAccount('web-everything') }, createdAt: t(n),
    body: buildOperatorRulingComment({ version: 1, repo, pr: rec.pr, head: rec.head, actor: AUTO_POLICY_ACTOR, channel: 'review daemon',
      reason: 'auto-blocked by policy review.referralDefault=auto-block', at: t(n), clearerId: '',
      rulings: [{ runId: rec.runId, key: rec.referrals[0].key, result: 'block' }] }) });
  const history = [comment(record({ head: H1, runId: 'run-1' }), 1), comment(record({ head: H1, runId: 'run-1', rulings: [block] }), 3)];
  const fixed = { result: 'not-real', rationale: 'the diff no longer has the defect', evidence: ['policy/pointer.md:12 now lists every pointer file'] };

  describe.each([
    ['#4361', 'pr-4361-a5938d89-reviewer-cleared-dispute.json', 81, 77],
    ['#4433', 'pr-4433-4705dcf8-reviewer-cleared-dispute.json', 30, 26],
  ])('replay %s', (_, file, all, beforeRulings) => {
    const fx = fixture(file);
    const pr = (n) => ({ number: fx.pr, headRefOid: fx.headRefOid, body: fx.body, createdAt: fx.createdAt, comments: fx.comments.slice(0, n) });
    it('raises no dispute once the current-head reviewer ruled the old blocks not-real with evidence', () => {
      expect(fx.comments).toHaveLength(all);
      expect(ignoredRulings(pr(all))).toBeNull();
      expect(ignoredRulings(pr(all), { humanAt: 1 })).toBeNull();
      expect(rulingNeeded(pr(all), { humanAt: 1 })?.findings?.filter((f) => f.reason === 'dispute') ?? []).toEqual([]);
    });
    it('still flags the same findings while the current-head reviewer has not ruled them (control)', () => {
      expect(ignoredRulings(pr(beforeRulings))?.matches?.length).toBeGreaterThan(0);
    });
  });

  it('an auto-policy block from an older head is satisfied by the current-head reviewer\'s not-real with evidence', () => {
    const r1 = record({ head: H1, runId: 'run-1' });
    const base = [comment(r1, 1), autoBlock(r1, 3)];
    expect(ignoredRulings({ headRefOid: H2, comments: [...base, comment(record({ head: H2, runId: 'run-2' }), 10)] })?.matches).toHaveLength(1);
    expect(ignoredRulings({ headRefOid: H2, comments: [...base, comment(record({ head: H2, runId: 'run-2' }), 10),
      comment(record({ head: H2, runId: 'run-2', rulings: [fixed] }), 12)] })).toBeNull();
  });
  it('a reviewer not-real written BEFORE the block does not satisfy it (only a later clearance does)', () => {
    const r1 = record({ head: H1, runId: 'run-1', rulings: [fixed] });
    const key = r1.referrals[0].key;
    const r2 = record({ head: H2, runId: 'run-2' });
    const carriedOld = { ...record({ head: H3, runId: 'run-3' }), carried: [{ key, reason: REFERRAL_CARRY_REASON,
      from: { head: H1, runId: 'run-1', key, rulingId: 'r0' }, result: 'not-real' }] };
    const ig = ignoredRulings({ headRefOid: H3, comments: [comment(r1, 1), comment(r2, 5), autoBlock(r2, 6), comment(carriedOld, 10)] });
    expect(ig?.matches).toHaveLength(1);
    expect(ig.matches[0].source).toBe('structured');
  });
  it('a block genuinely re-raised on the current head still came back (ruled block again, or left unruled)', () => {
    const r1 = record({ head: H1, runId: 'run-1' });
    const unruled = ignoredRulings({ headRefOid: H2, comments: [comment(r1, 1), autoBlock(r1, 3), comment(record({ head: H2, runId: 'run-2' }), 10)] });
    expect(unruled?.matches).toHaveLength(1);
    expect(unruled.matches[0].source).toBe('structured');
    // auto-policy blocks it AGAIN on the current head: no person looked, so it still came back (plateau-app #217)
    const r2 = record({ head: H2, runId: 'run-2' });
    const reblocked = ignoredRulings({ headRefOid: H2, comments: [comment(r1, 1), autoBlock(r1, 3), comment(r2, 10), autoBlock(r2, 12)] });
    expect(reblocked?.matches).toHaveLength(1);
    expect(reblocked.misses).toBe(1);
  });
  it('an OPERATOR block on the current head is them looking at it: settled, not came back (control)', () => {
    const r1 = record({ head: H1, runId: 'run-1' });
    const r2 = record({ head: H2, runId: 'run-2' });
    const operatorBlock = { author: { login: 'chalbert', ...gqlAccount('chalbert') }, createdAt: t(12),
      body: buildOperatorRulingComment({ version: 1, repo, pr: r2.pr, head: H2, actor: 'chalbert', channel: 'review cli',
        reason: 'still blocked', at: t(12), clearerId: '', rulings: [{ runId: 'run-2', key: r2.referrals[0].key, result: 'block' }] }) };
    expect(ignoredRulings({ headRefOid: H2, comments: [comment(r1, 1), autoBlock(r1, 3), comment(r2, 10), operatorBlock] })).toBeNull();
  });
  it('replay plateau-app #217 @dfa0b5c7: an auto-block re-raised on the fix head reaches the ladder instead of an endless fixer loop', () => {
    const fx = fixture('pr-pa217-dfa0b5c7-auto-block-came-back.json');
    const ig = ignoredRulings({ number: fx.pr, headRefOid: fx.headRefOid, body: fx.body, createdAt: fx.createdAt, comments: fx.comments });
    expect(ig?.matches).toHaveLength(1);
    expect(ig.matches[0].finding.file).toBe('src/wip/glance/glance-mount.ts');
    expect(ig.misses).toBe(1);
  });
  it('a record block is satisfied by a later head\'s reviewer not-real carried onto the current head', () => {
    const r2 = record({ head: H2, runId: 'run-2', rulings: [fixed] });
    const key = r2.referrals[0].key;
    const carried = { ...record({ head: H3, runId: 'run-3' }), carried: [{ key, reason: REFERRAL_CARRY_REASON,
      from: { head: H2, runId: 'run-2', key, rulingId: 'r0' }, result: 'not-real' }] };
    const comments = [...history, comment(record({ head: H2, runId: 'run-2' }), 10), comment(r2, 12), comment(carried, 20)];
    expect(ignoredRulings({ headRefOid: H3, comments })).toBeNull();
    // control: the same head without the carry is the block coming back
    expect(ignoredRulings({ headRefOid: H3, comments: [...history, comment(record({ head: H2, runId: 'run-2' }), 10), comment(r2, 12),
      comment(record({ head: H3, runId: 'run-3' }), 20)] })?.matches).toHaveLength(1);
  });

  // PR #5762 @5eba5a13 (2026-10-21): the reviewer carried a finding onto the new head for re-check; the head it was
  // carried from had ruled it not-real with evidence after the old block. That is a pending re-check, not "came back".
  describe('a re-check carried from a head that ruled the finding not-real', () => {
    const recheck = (fromHead, rec) => ({ ...rec, referrals: rec.referrals.map((f) => ({ ...f,
      recheck: { status: 'needs re-check on live head', fromHead, head: rec.head } })) });
    const r2 = (rulings) => record({ head: H2, runId: 'run-2', rulings });
    it('raises no dispute, and the finding stays pending (still holds acceptance)', () => {
      const comments = [...history, comment(r2([]), 10), comment(r2([fixed]), 12), comment(recheck(H2, record({ head: H3, runId: 'run-3' })), 20)];
      expect(ignoredRulings({ headRefOid: H3, comments })).toBeNull();
      expect(ignoredRulings({ headRefOid: H3, comments }, { humanAt: 1 })).toBeNull();
      expect(rulingNeeded({ headRefOid: H3, comments })?.findings).toEqual([expect.objectContaining({ reason: 'pending', file: 'policy/pointer.md' })]);
    });
    it.each(['block', 'open', 'original block', 'reblock', 'auto-policy'])('%s source/control: carried is unverified; a fresh re-raise still escalates', (kind) => {
      const reblock = { ...block, supersedes: ['r0'] };
      const source = kind === 'block' ? [comment(r2([]), 10), comment(r2([block]), 12)]
        : kind === 'open' ? [comment(r2([]), 10)]
        : kind === 'reblock' ? [comment(r2([fixed]), 10), comment(r2([fixed, reblock]), 12)]
        : kind === 'auto-policy' ? [comment(r2([]), 10), comment(r2([fixed]), 12)] : [];
      const head = kind === 'original block' ? H2 : H3;
      const fresh = record({ head, runId: head === H2 ? 'run-2' : 'run-3' });
      const carried = recheck(kind === 'original block' ? H1 : H2, fresh);
      const thread = (rec) => ({ headRefOid: head, comments: [...history, ...source, comment(rec, 20),
        ...(kind === 'auto-policy' ? [autoBlock(rec, 22)] : [])] });
      if (kind === 'auto-policy') {
        // an auto-policy block on the carried finding means the gate acted on it on this head: the ladder keeps counting
        expect(ignoredRulings(thread(carried))?.matches).toHaveLength(1);
      } else {
        expect(ignoredRulings(thread(carried))).toBeNull();
        expect(unverifiedOnHead(thread(carried))).toHaveLength(1);
      }
      expect(ignoredRulings(thread(fresh))?.matches).toHaveLength(1);
    });
    it('a carried finding the head\'s verifier reproduced is re-confirmed and still escalates', () => {
      const base = record({ head: H3, runId: 'run-3' });
      const carried = recheck(H2, base);
      const verified = { ...carried, verified: carried.referrals.map((f) => ({ key: f.key, outcome: 'reproduced' })) };
      const comments = [...history, comment(r2([]), 10), comment(r2([block]), 12), comment(verified, 20)];
      expect(ignoredRulings({ headRefOid: H3, comments })?.matches).toHaveLength(1);
      expect(unverifiedOnHead({ headRefOid: H3, comments })).toEqual([]);
    });
    it('replay #5762 @5eba5a13: no false dispute; the re-checked finding is pending', () => {
      const fx = fixture('pr-5762-5eba5a13-recheck-after-not-real.json');
      const pr = { number: fx.pr, headRefOid: fx.headRefOid, body: fx.body, createdAt: fx.createdAt, comments: fx.comments };
      expect(ignoredRulings(pr)).toBeNull();
      const need = rulingNeeded(pr);
      expect(need.findings.filter((f) => f.reason === 'dispute')).toEqual([]);
      expect(need.findings.map((f) => f.summary)).toContain("Reconciliation processes foreign-repository groups using the current repository's PR numbers.");
    });
  });
});

describe('similarity', () => {
  it('scores identical text 1 and disjoint text 0', () => {
    expect(claimSimilarity('abc def ghi', 'abc def ghi')).toBe(1);
    expect(claimSimilarity('abc def ghi', 'xyz uvw rst')).toBe(0);
  });
  it('needs a file on both sides', () => {
    expect(sameFinding({ file: null, summary: SUMMARY }, { file: 'a', summary: SUMMARY })).toBe(false);
    expect(sameFinding({ file: './a', summary: SUMMARY }, { file: 'a', summary: SUMMARY })).toBe(true);
  });
});


describe('#4770 mechanical restack after an auto-policy block', () => {
  const thread = () => {
    const r1 = record({ head: H1, runId: 'restack-before' });
    const auto = { author: { login: 'web-everything', ...gqlAccount('web-everything') }, createdAt: t(3),
      body: buildOperatorRulingComment({ version: 1, repo, pr: r1.pr, head: H1,
        actor: AUTO_POLICY_ACTOR, channel: 'test', reason: block.rationale, at: t(3), clearerId: '',
        rulings: [{ runId: r1.runId, key: r1.referrals[0].key, result: 'block' }] }) };
    return { headRefOid: H2, baseRefName: 'lane/bottom', comments: [comment(r1, 1), auto,
      comment(record({ head: H2, runId: 'restack-after' }), 20)] };
  };
  it.each([true, false])('only suppresses ignored rulings for equivalent code (%s)', (equivalent) => {
    const pr = thread();
    const restackOf = vi.fn(() => equivalent);
    const result = ignoredRulings(pr, { restackOf });
    if (equivalent) expect(result).toBeNull();
    else expect(result?.matches).toEqual([expect.objectContaining({ priorHead: H1, source: 'structured' })]);
    expect(restackOf).toHaveBeenCalledTimes(1);
    expect(restackOf).toHaveBeenCalledWith(H1, H2, pr);
  });
  it.each([true, false])('checks only the latest standing block after a re-block (%s)', (equivalent) => {
    const pr = thread();
    const r2 = record({ head: H2, runId: 'restack-after' });
    pr.comments.push({ author: { login: 'web-everything', ...gqlAccount('web-everything') }, createdAt: t(21),
      body: buildOperatorRulingComment({ version: 1, repo, pr: r2.pr, head: H2,
        actor: AUTO_POLICY_ACTOR, channel: 'test', reason: block.rationale, at: t(21), clearerId: '',
        rulings: [{ runId: r2.runId, key: r2.referrals[0].key, result: 'block' }] }) },
    comment(record({ head: H3, runId: 'restack-latest' }), 30));
    pr.headRefOid = H3;
    const restackOf = vi.fn((from, to) => equivalent && from === H2 && to === H3);
    const result = ignoredRulings(pr, { restackOf });
    if (equivalent) expect(result).toBeNull();
    else expect(result?.matches).toEqual([expect.objectContaining({ priorHead: H2, source: 'structured' })]);
    expect(restackOf).toHaveBeenCalledTimes(1);
    expect(restackOf).toHaveBeenCalledWith(H2, H3, pr);
    expect(restackOf).not.toHaveBeenCalledWith(H1, H3, pr);
  });
  it('fails closed when the equivalence probe throws', () => {
    expect(ignoredRulings(thread(), { restackOf: () => { throw Error('unavailable'); } })?.matches).toHaveLength(1);
  });
  it('does not probe nonmatching findings', () => {
    const pr = thread();
    pr.comments[2] = comment(record({ head: H2, runId: 'restack-after', file: 'unrelated.md' }), 20);
    const restackOf = vi.fn(() => true);
    expect(ignoredRulings(pr, { restackOf })).toBeNull();
    expect(restackOf).not.toHaveBeenCalled();
  });
  it('probes a distinct prior head only once across matching blocks', () => {
    const pr = thread();
    pr.comments.splice(1, 0, comment(record({ head: H1, runId: 'restack-before', rulings: [block] }), 2));
    const restackOf = vi.fn(() => true);
    expect(ignoredRulings(pr, { restackOf })).toBeNull();
    expect(restackOf).toHaveBeenCalledTimes(1);
    expect(restackOf).toHaveBeenCalledWith(H1, H2, pr);
  });
});
