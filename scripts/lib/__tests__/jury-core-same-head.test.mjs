import { gqlAccount } from './helpers/our-account-facts.mjs';
import { describe, it, expect, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  normalizeFinding, normalizeFindingIdentity, referralFindingKey, sameGapSameHead, sameGapPairKey, judgeSameGapPairs, isSecurityClassFinding, findSameHeadSiblingRuling, findCarriedReviewerRuling,
  validateReferralRecord, referralRecordState, mandatoryReferralReviewer, REFERRAL_CARRY_REASON,
  buildOperatorRulingComment, renderReferralRecord, readReferralRecords, mandatoryReferralState,
} from '../jury-core.mjs';
import { createReviewPrSinks } from '../../operations/review-pr-io.mjs';
import { REVIEW_EFFECTS } from '../../operations/review-pr.mjs';

const head = 'a'.repeat(40), otherHead = 'b'.repeat(40), card = 'we:backlog/6901-card.md';
const base = { file: 'backlog/6901-card.md', line: 20, summary: 'Missing validation of the request payload before use',
  verdict: 'CONFIRMED', impactIfUnfixed: 'broken', category: 'correctness' };
const referral = (seat = 'judgeSecurity', over = {}) => {
  const original = { ...base, ...over };
  return { key: referralFindingKey(seat, original), seat, original, finding: normalizeFinding(original) };
};
const record = (referrals, over = {}) => {
  const r = { version: 1, repo: 'o/r', pr: 5530, head, runId: 'run-1', attempted: false,
    authorBody: '<!-- authored-by-actor: author -->', referrals, rulings: [], ...over };
  r.reviewer = mandatoryReferralReviewer(r.runId);
  expect(validateReferralRecord(r)).toBe(true);
  return r;
};
const world = (over = {}, result = 'not-real') => {
  const ruled = referral('judge', over), rec = record([ruled]);
  const op = { repo: rec.repo, pr: rec.pr, head, runId: rec.runId, key: ruled.key, result,
    ...(result === 'card' ? { card } : {}) };
  return { ruled, ctx: { records: [rec], operatorRulings: [op], head, repo: rec.repo, pr: rec.pr } };
};
const carry = (from, target, result = 'not-real', extra = {}) => ({ key: target.key, reason: REFERRAL_CARRY_REASON,
  from: { head, runId: 'run-1', key: from.key }, result, ...(result === 'card' ? { card } : {}), ...extra });
const serializedGate = (ctx, saved) => {
  const post = (body, login = 'web-everything') => ({ body, author: { login, ...gqlAccount(login) } });
  const comments = [...ctx.records, saved].map(r => post(renderReferralRecord(r)));
  for (const o of ctx.operatorRulings) comments.push(post(buildOperatorRulingComment({
    version: 1, repo: o.repo, pr: o.pr, head: o.head, actor: 'chalbert', channel: 'test', reason: 'checked',
    at: '2026-10-24T12:00:00Z', clearerId: '', rulings: [{ runId: o.runId, key: o.key, result: o.result,
      ...(o.card ? { card: o.card } : {}) }],
  }), 'chalbert'));
  const state = mandatoryReferralState(comments, { head, repo: saved.repo, pr: saved.pr, body: saved.authorBody,
    cardReadable: () => true });
  expect(state.malformed).toBe(false);
  expect(state.blocked).toEqual([]);
  return state;
};

describe('sameGapSameHead', () => {
  it.each([
    ['ports', 'Request reaches 127.0.0.1:3000 before validation', 'Request reaches 127.0.0.1:5000 before validation'],
    ['line references', 'Validation is missing at src/cache.mjs:20', 'Validation is missing at src/cache.mjs:30'],
    ['column references', 'Validation is missing at src/cache.mjs:20:3', 'Validation is missing at src/cache.mjs:20:5'],
    ['single-quoted spaces', "Handler accepts 'a  b' before validation", "Handler accepts 'a b' before validation"],
    ['double-quoted spaces', 'Handler accepts "a  b" before validation', 'Handler accepts "a b" before validation'],
    ['backtick spaces', 'Handler accepts `a  b` before validation', 'Handler accepts `a b` before validation'],
    ['escaped quote spaces', String.raw`Handler accepts 'a\'  b' before validation`, String.raw`Handler accepts 'a\' b' before validation`],
    ['literal tab', "Handler accepts 'a\tb' before validation", "Handler accepts 'a b' before validation"],
    ['literal newline', "Handler accepts 'a\nb' before validation", "Handler accepts 'a b' before validation"],
    ['literal nonbreaking space', "Handler accepts 'a\u00a0b' before validation", "Handler accepts 'a b' before validation"],
    ['literal compatibility character', "Handler accepts 'Ａ' before validation", "Handler accepts 'A' before validation"],
    ['trailing operator', 'Handler evaluates value!', 'Handler evaluates value'],
  ])('keeps distinct %s pending without a judge decision', async (_label, source, dest) => {
    const first = { ...base, file: 'src/cache.mjs', summary: source };
    const second = { ...first, summary: dest };
    expect.soft(sameGapSameHead(first, second)).toBe(false);
    expect.soft(sameGapSameHead(second, first)).toBe(false);
    expect.soft(sameGapPairKey(first, second)).not.toBe(sameGapPairKey(first, first));
    const judge = vi.fn(async () => ({ pairs: [{ id: 0, sameGap: false, confidence: 0.99, reason: 'distinct claims' }] }));
    const judged = await judgeSameGapPairs([first, second], { judge });
    expect.soft(judge).toHaveBeenCalledTimes(1);
    expect.soft(sameGapSameHead(first, second, judged)).toBe(false);
    for (const result of ['not-real', 'card']) {
      const { ruled, ctx } = world(first, result), target = referral('judgeCorrectness', second);
      expect.soft(findSameHeadSiblingRuling(target, ctx)).toBeNull();
      expect.soft(serializedGate(ctx, record([target], { runId: 'dest', carried: [carry(ruled, target, result)] })).pending)
        .toEqual([target.key]);
    }
  });
  it.each(["'admin'", '"admin"', 'admin'])('keeps identifier-versus-string/expression delimiters distinct without a decision: %s', expression => {
    for (const category of ['correctness', 'security']) {
      const first = { ...base, category, summary: 'Handler compares `admin` before validation' };
      const second = { ...first, summary: `Handler compares ${expression} before validation` };
      expect(sameGapSameHead(first, second)).toBe(false);
      expect(sameGapSameHead(second, first)).toBe(false);
      expect(sameGapPairKey(first, second)).not.toBe(sameGapPairKey(first, first));
      for (const result of ['not-real', 'card']) {
        const { ruled, ctx } = world(first, result), target = referral('judgeCorrectness', second);
        expect(findSameHeadSiblingRuling(target, ctx)).toBeNull();
        expect(serializedGate(ctx, record([target], { runId: 'dest', carried: [carry(ruled, target, result)] })).pending)
          .toEqual([target.key]);
      }
    }
  });
  it.each([
    ['arithmetic', '`a + b`', '`a - b`'],
    ['comparison', '`a < b`', '`a > b`'],
    ['equality', '`a == b`', '`a === b`'],
    ['logical', '`a && b`', '`a || b`'],
    ['unary', '`!a`', '`a`'],
    ['grouping', '`(a + b) * c`', '`a + (b * c)`'],
    ['operator placement', '`a + b - c`', '`a - b + c`'],
    ['member access', '`a.b`', '`a[b]`'],
    ['optional access', '`a?.b`', '`a.b`'],
    ['single quotes', "'a + b'", "'a - b'"],
    ['double quotes', '"a + b"', '"a - b"'],
    ['escaped quotes', String.raw`"a \" + b"`, String.raw`"a \" - b"`],
    ['unterminated backtick', '`a + b', '`a - b'],
    ['bare operators', 'a + b', 'a - b'],
    ['Unicode symbols', '`a × b`', '`a ÷ b`'],
    ['path separators', '`src/a/b`', '`src/a.b`'],
    ['token boundary', '`a ++ b`', '`a + + b`'],
    ['line break', '`a\n++b`', '`a++\nb`'],
    ['invisible character', '`a + b`', '`a\u200b + b`'],
  ])('refuses different operators inside quoted expressions: %s', (_label, source, dest) => {
    const first = { ...base, file: 'src/cache.mjs', summary: `Handler evaluates ${source} before validation` };
    const second = { ...first, summary: `Handler evaluates ${dest} before validation` };
    expect.soft(sameGapSameHead(first, second)).toBe(false);
    expect.soft(sameGapSameHead(second, first)).toBe(false);
    for (const result of ['not-real', 'card']) {
      const { ruled, ctx } = world(first, result), target = referral('judgeCorrectness', second);
      expect.soft(findSameHeadSiblingRuling(target, ctx)).toBeNull();
      expect.soft(serializedGate(ctx, record([target], { runId: 'dest', carried: [carry(ruled, target, result)] })).pending)
        .toEqual([target.key]);
    }
  });
  it.each(['not-real', 'card'])('keeps an identical expression eligible for a serialized %s carry', result => {
    const first = { ...base, file: 'src/cache.mjs', summary: 'Handler evaluates `a + b` before validation' };
    const second = { ...first };
    expect(sameGapSameHead(first, second)).toBe(true);
    const { ruled, ctx } = world(first, result), target = referral('judgeCorrectness', second);
    expect(findSameHeadSiblingRuling(target, ctx)).toMatchObject({ result });
    expect(serializedGate(ctx, record([target], { runId: 'dest', carried: [carry(ruled, target, result)] })).pending)
      .toEqual([]);
  });
  it('requires exact summaries for symbolic claims even when only surrounding prose changes', () => {
    const first = { ...base, summary: 'The handler evaluates `a + b` before validation' };
    expect(sameGapSameHead(first, { ...first, summary: 'A handler evaluates `a + b` before validation' })).toBe(false);
  });
  it.each([
    ['reversed subject and object', 'The cached record overwrites the request payload before validation',
      'The request payload overwrites the cached record before validation'],
    ['reversed relationship', 'The cache writes before validation and reads after validation',
      'The cache reads before validation and writes after validation'],
    ['function case', 'parseUser returns cached records before validation',
      'parseuser returns cached records before validation'],
    ['quoted identifier case', '`payload` overwrites `record` before validation',
      '`Payload` overwrites `record` before validation'],
    ['single-quoted identifier case', "'payload' overwrites 'record' before validation",
      "'Payload' overwrites 'record' before validation"],
    ['double-quoted identifier case', '"payload" overwrites "record" before validation',
      '"Payload" overwrites "record" before validation'],
    ['path identifier case', 'src/cache.mjs returns cached records before validation',
      'src/Cache.mjs returns cached records before validation'],
    ['uppercase identifier case', 'GET returns cached records before validation',
      'get returns cached records before validation'],
    ['case-sensitive identifier roles', 'parseUser overwrites parseuser before validation',
      'parseuser overwrites parseUser before validation'],
    ['single-letter identifier case', '`x` returns cached records before validation',
      '`X` returns cached records before validation'],
    ['bare single-letter identifier case', 'x returns cached records before validation',
      'X returns cached records before validation'],
    ['Unicode identifier case', 'parseÜser returns cached records before validation',
      'parseüser returns cached records before validation'],
    ['identifier joiner', 'parseUser returns cached records before validation',
      'parseUser\u200d returns cached records before validation'],
    ['identifier combining mark', 'parseUser returns cached records before validation',
      'parseUser\u0301 returns cached records before validation'],
    ['repeated relationship words', 'The cache writes before validation and after validation',
      'The cache writes before validation and before validation and after validation'],
  ])('keeps %s pending through serialized same-head carries', (_label, source, dest) => {
    const first = { ...base, file: 'src/cache.mjs', summary: source };
    const second = { ...first, summary: dest };
    expect(sameGapSameHead(first, second)).toBe(false);
    expect(sameGapSameHead(second, first)).toBe(false);
    for (const result of ['not-real', 'card']) {
      const { ruled, ctx } = world(first, result), target = referral('judgeCorrectness', second);
      expect(findSameHeadSiblingRuling(target, ctx)).toBeNull();
      expect(serializedGate(ctx, record([target], { runId: 'dest', carried: [carry(ruled, target, result)] })).pending)
        .toEqual([target.key]);
    }
  });
  it('requires a decision for reordered wording and negation tokens', () => {
    expect(sameGapSameHead(base, { ...base, line: 24, summary: 'Request payload validation is MISSING before use' })).toBe(false);
  });
  it('refuses GET versus PUT despite otherwise identical authorization claims', () => {
    const summary = 'GET handler skips the authorization check when the cached credential expires';
    expect(sameGapSameHead({ ...base, summary },
      { ...base, line: 24, summary: summary.replace('GET', 'PUT') })).toBe(false);
  });
  it.each([['ID', 'IP'], ['parseUser', 'parseUsers'], ['v2', 'v3']])('refuses identifier %s versus %s', (a, b) => {
    const summary = `${a} handler skips the authorization check when the cached credential expires`;
    expect(sameGapSameHead({ ...base, summary },
      { ...base, line: 24, summary: summary.replace(a, b) })).toBe(false);
  });
  it.each([
    ['read', 'write', 'The handler can read cached credential records before checking authorization during request processing'],
    ['allows', 'denies', 'The handler allows cached credential access before checking authorization during request processing'],
  ])('refuses verb %s versus %s despite high word overlap', (a, b, summary) => {
    expect(sameGapSameHead({ ...base, summary },
      { ...base, line: 24, summary: summary.replace(a, b) })).toBe(false);
  });
  it('requires a decision for an article change', () => {
    expect(sameGapSameHead(base,
      { ...base, line: 24, summary: base.summary.replace('the request', 'a request') })).toBe(false);
  });
  it.each([
    ['before', 'after'], ['all', 'any'], ['first', 'last'], ['always', 'sometimes'],
    ['authenticated', 'unauthenticated'], ['valid', 'invalid'], ['higher', 'lower'], ['and', 'or'],
  ])('refuses antonym %s versus %s despite high word overlap', (a, b) => {
    const summary = `Handler validates the payload ${a} the cache write on every request path in the worker`;
    const first = { ...base, summary }, second = { ...base, line: 24, summary: summary.replace(` ${a} `, ` ${b} `) };
    expect(sameGapSameHead(first, second)).toBe(false);
    expect(sameGapSameHead(second, first)).toBe(false);
    // Pin the persisted-carry path too: an operator's dismissal must not clear the opposite claim.
    const { ruled, ctx } = world(first), target = referral('judgeSecurity', second);
    expect(findSameHeadSiblingRuling(target, ctx)).toBeNull();
    expect(referralRecordState(record([target], { carried: [carry(ruled, target)] }), ctx).pending).toEqual([target.key]);
  });
  it('requires a decision for added claim words regardless of overlap', () => {
    const finding = { ...base, summary: 'Validation checks request payload before processing' };
    const boundary = { ...base, summary: 'Validation checks request payload' };
    for (const [source, suffix, matches] of [[finding, 'malformed', false], [finding, 'malformed input', false],
      [boundary, 'malformed', false]]) {
      const extended = { ...source, summary: `${source.summary} ${suffix}` };
      expect(sameGapSameHead(source, extended)).toBe(matches);
      expect(sameGapSameHead(extended, source)).toBe(matches);
    }
  });
  it('requires a decision for reordered long summaries', () => {
    const finding = { ...base, summary: 'Validation checks request payload before processing cached records' };
    expect(sameGapSameHead(finding, { ...finding, summary: `Malformed ${finding.summary}` })).toBe(false);
    expect(sameGapSameHead(finding, { ...finding,
      summary: 'Before processing cached records validation checks request payload' })).toBe(false);
  });
  it('refuses a substitution even in a short summary', () => {
    const finding = { ...base, summary: 'Validation checks request payload before processing' };
    expect(sameGapSameHead(finding, { ...finding, summary: finding.summary.replace('before', 'after') })).toBe(false);
  });
  it.each(["'", '’', '‘', 'ʼ', '＇'])('refuses contracted negation with apostrophe %s despite identical content words', apostrophe => {
    const summary = 'Handler can validate the payload before the cache write on every request path in the worker';
    expect(sameGapSameHead({ ...base, summary },
      { ...base, summary: summary.replace('can', `can${apostrophe}t`) })).toBe(false);
  });
  it.each([
    ['another file', { file: 'other.md' }], ['distant line', { line: 60 }], ['missing line', { line: undefined }],
    ['fractional line', { line: 20.5 }], ['severity', { impactIfUnfixed: 'unrecoverable' }],
    ['opposite claim', { summary: 'Not missing validation of the request payload before use' }],
    ['unrelated claim', { summary: 'Timeout is never cleared on teardown paths' }],
  ])('refuses %s', (_label, over) => expect(sameGapSameHead(base, { ...base, ...over })).toBe(false));
  it('refuses create versus delete wording despite the shared claim words', () => {
    expect(sameGapSameHead({ ...base, summary: `${base.summary} create` },
      { ...base, summary: `${base.summary} delete` })).toBe(false);
  });
  it.each(['not', 'no', 'never', 'without', 'missing', 'cannot', 'lacks'])('requires parity for %s', token => {
    const a = { ...base, summary: 'Validation checks request payload before processing' };
    expect(sameGapSameHead(a, { ...a, summary: `${token} ${a.summary}` })).toBe(false);
  });
  it('refuses unreadable inputs', () => expect(sameGapSameHead(null, base)).toBe(false));
});

describe('cumulative referral snapshots', () => {
  const readSnapshots = (...snapshots) => readReferralRecords(snapshots.map(snapshot => ({
    body: renderReferralRecord(snapshot), author: { login: 'web-everything', ...gqlAccount('web-everything') },
  })), { head });
  const initialReferrals = () => [referral('judge'), referral('judgeCorrectness')];

  it('accepts additions while retaining prior referrals in order', () => {
    const initial = record(initialReferrals());
    const appended = record([...initial.referrals, referral('judgeSecurity')]);
    expect(readSnapshots(initial, appended)).toEqual({ records: [appended], malformed: false });
  });

  it.each([
    ['removal', referrals => referrals.slice(0, 1)],
    ['reordering', referrals => [...referrals].reverse()],
    ['rewriting a claim', referrals => [referral(referrals[0].seat, {
      summary: 'A different claim replaces the original evidence',
    }), referrals[1]]],
    ['rewriting evidence under the same key', referrals => [referral(referrals[0].seat, {
      impactIfUnfixed: 'unrecoverable',
    }), referrals[1]]],
  ])('rejects %s of prior referrals and retains the last valid snapshot', (_label, change) => {
    const initial = record(initialReferrals());
    // Both snapshots must be individually valid, so rejection exercises the cumulative guard.
    const altered = record(change(initial.referrals));
    expect(readSnapshots(initial, altered)).toEqual({ records: [initial], malformed: true });
  });
});

describe('same-head operator matching and read-time validation', () => {
  it.each(['not-real', 'card'])('persists a valid %s carry and settles the sibling', result => {
    const { ruled, ctx } = world({}, result), target = referral();
    const match = findSameHeadSiblingRuling(target, ctx);
    expect(match).toMatchObject({ result, from: { head, runId: 'run-1', key: ruled.key } });
    const r = record([target], { carried: [carry(ruled, target, result)] });
    expect(referralRecordState(r, { ...ctx, cardReadable: () => true }).pending).toEqual([]);
    expect(referralRecordState(r, { ...ctx, records: [] }).pending).toEqual([target.key]);
  });
  it('settles a judged paraphrase through serialized trusted comments and refuses missing or altered evidence', async () => {
    const { ruled, ctx } = world(), target = referral('judgeCorrectness', {
      summary: 'Request payload validation is MISSING before use',
    });
    expect(findSameHeadSiblingRuling(target, ctx)).toBeNull();
    const judged = await judgeSameGapPairs([ruled.finding, target.finding], { judge: async () => ({ pairs: [{ id: 0, sameGap: true, confidence: 0.95, reason: 'same validation gap' }] }) });
    ctx.sameGapDecisions = judged.decisions;
    const match = findSameHeadSiblingRuling(target, ctx);
    expect(match).toMatchObject({ result: 'not-real' });
    const saved = record([target], { runId: 'dest', carried: [carry(ruled, target, 'not-real', { sameGap: match.sameGap })] });
    expect(serializedGate(ctx, saved).pending).toEqual([]);
    const legacy = structuredClone(match.sameGap);
    for (const field of ['keyA', 'keyB']) {
      const identity = JSON.parse(legacy.record[field]);
      identity[2] = identity[2][0]; // Older records retained only the case-folded claim.
      legacy.record[field] = JSON.stringify(identity);
    }
    legacy.pairKey = JSON.stringify([legacy.record.keyA, legacy.record.keyB].sort());
    saved.carried[0].sameGap = legacy;
    expect(serializedGate(ctx, saved).pending).toEqual([target.key]);
    delete saved.carried[0].sameGap;
    expect(serializedGate(ctx, saved).pending).toEqual([target.key]);
    saved.carried[0].sameGap = { ...match.sameGap, pairKey: sameGapPairKey(base, { ...base, line: 99 }) };
    expect(serializedGate(ctx, saved).pending).toEqual([target.key]);
  });
  it.each([undefined, null, '', '   ', 42, {}, 'security', '  security/authz  ', 'SECURITY/INJECTION'])('refuses not-real with security/unknown category %j on either side', category => {
    expect(isSecurityClassFinding({ category })).toBe(true);
    for (const source of [true, false]) {
      const { ruled, ctx } = world(source ? { category } : {});
      const target = referral('judgeSecurity', source ? {} : { category });
      expect(findSameHeadSiblingRuling(target, ctx)).toBeNull();
      const r = record([target], { carried: [carry(ruled, target)] });
      expect(referralRecordState(r, ctx).pending).toEqual([target.key]);
    }
  });
  it.each([
    'security /authz', ' Security \t/ authz ', 'security\n/authz', 'security\r\n/authz',
    'security\u2028/authz', 'security\u00a0/authz', 'security\ufeff/authz',
    '/authz', ' \t/authz',
  ])('keeps security/empty lenses pending through serialized not-real carries: %j', category => {
    const lens = normalizeFindingIdentity({ ...base, category }).lens;
    expect(['security', 'unknown']).toContain(lens);
    expect.soft(isSecurityClassFinding({ category })).toBe(true);
    for (const source of [true, false]) {
      const { ruled, ctx } = world(source ? { category } : {});
      const target = referral('judgeSecurity', source ? {} : { category });
      expect.soft(findSameHeadSiblingRuling(target, ctx)).toBeNull();
      const saved = record([target], { runId: 'dest', carried: [carry(ruled, target)] });
      expect.soft(serializedGate(ctx, saved).pending).toEqual([target.key]);
    }
  });
  it('recognizes a present non-security category', () => expect(isSecurityClassFinding({ category: ' Correctness ' })).toBe(false));
  it('refuses unreadable security classification and permits an exact security card carry', () => {
    expect(isSecurityClassFinding(null)).toBe(true);
    const { ctx } = world({ category: 'SECURITY' }, 'card');
    expect(findSameHeadSiblingRuling(referral('judgeSecurity', { category: undefined }), ctx)).toBeNull();
    expect(findSameHeadSiblingRuling(referral('judgeSecurity', { category: 'SECURITY' }), ctx)).toMatchObject({ result: 'card', card });
  });
  it.each(['opposite', 'create/delete', 'line'])('withdraws a forged same-head carry at read time: %s', mode => {
    const { ruled, ctx } = world(mode === 'create/delete' ? { summary: `${base.summary} create` } : {});
    const target = referral('judgeSecurity', mode === 'opposite' ? { summary: `Not ${base.summary}` }
      : mode === 'line' ? { line: undefined } : { summary: `${base.summary} delete` });
    expect(findSameHeadSiblingRuling(target, ctx)).toBeNull();
    expect(referralRecordState(record([target], { carried: [carry(ruled, target)] }), ctx).pending).toEqual([target.key]);
  });
  it.each(['block', 'self', 'reviewer'])('rejects invalid same-head carry provenance: %s', mode => {
    const { ruled } = world(), target = referral(), c = carry(ruled, target);
    if (mode === 'block') c.result = 'block';
    if (mode === 'self') c.from.key = target.key;
    if (mode === 'reviewer') c.from.rulingId = 'run-1:0';
    expect(validateReferralRecord({ ...record([target]), carried: [c] })).toBe(false);
  });
  it.each(['record', 'referral'])('refuses an unresolved newer ruling with missing %s', missing => {
    const { ctx } = world();
    ctx.operatorRulings.push({ ...ctx.operatorRulings[0], ...(missing === 'record' ? { runId: 'missing' } : { key: 'missing' }) });
    expect(findSameHeadSiblingRuling(referral(), ctx)).toBeNull();
  });
  it.each(['block', 'not-real', 'card'])('does not skip an unreadable newer %s ruling with the destination key', result => {
    const { ruled, ctx } = world(), target = referral('judgeCorrectness', {
      summary: base.summary,
    });
    const saved = record([target], { runId: 'dest', carried: [carry(ruled, target)] });
    ctx.operatorRulings.push({ ...ctx.operatorRulings[0], runId: 'unreadable-newer-run', key: target.key, result,
      ...(result === 'card' ? { card } : {}) });
    expect(findSameHeadSiblingRuling(target, ctx)).toBeNull();
    expect(serializedGate(ctx, saved).pending).toEqual([target.key]);
    // A readable run with no referral for that key is equally unresolved.
    ctx.records.push(record([ruled], { runId: 'unreadable-newer-run' }));
    expect(findSameHeadSiblingRuling(target, ctx)).toBeNull();
    // This run also introduces its own unruled referral: the operator's original run-scoped clearance cannot settle it.
    expect(serializedGate(ctx, saved).pending).toEqual([ruled.key, target.key]);
  });
  it.each(['block', 'not-real', 'card'])('does not carry over a readable newer destination-key %s ruling', result => {
    const { ruled, ctx } = world(), target = referral('judgeCorrectness');
    const saved = record([target], { runId: 'dest', carried: [carry(ruled, target)] });
    ctx.records.push(record([target], { runId: 'newer' }));
    ctx.operatorRulings.push({ ...ctx.operatorRulings[0], runId: 'newer', key: target.key, result,
      ...(result === 'card' ? { card } : {}) });
    expect(findSameHeadSiblingRuling(target, ctx)).toBeNull();
    // Isolate carry validation first: the newer own-key decision withdraws the old sibling clearance.
    const carryState = referralRecordState(saved, { ...ctx, linkedBlocked: null });
    expect(carryState.pending).toEqual([target.key]);
    expect(carryState.rulings).toEqual([]);
    expect(carryState.blocked).toEqual([]);
    // At the full gate, a counted same-head block also holds every linked instance of this finding.
    const state = referralRecordState(saved, ctx);
    expect(state.pending).toEqual(result === 'block' ? [] : [target.key]);
    expect(state.blocked).toEqual(result === 'block' ? [target.key] : []);
    expect(state.rulings.map(r => r.result)).toEqual(result === 'block' ? ['block'] : []);
  });
  it('refuses a later block, another head/PR, its own key and missing context', () => {
    const { ruled, ctx } = world();
    expect(findSameHeadSiblingRuling(ruled, ctx)).toBeNull();
    expect(findSameHeadSiblingRuling(referral(), { ...ctx, head: otherHead })).toBeNull();
    expect(findSameHeadSiblingRuling(referral(), { ...ctx, pr: 1 })).toBeNull();
    expect(findSameHeadSiblingRuling(referral())).toBeNull();
    ctx.operatorRulings.push({ ...ctx.operatorRulings[0], result: 'block' });
    expect(findSameHeadSiblingRuling(referral(), ctx)).toBeNull();
  });
  it.each(['block', 'card', 'not-real', 'missing-referral', 'missing-record'])('withdraws a persisted carry after a newer matching sibling %s', result => {
    const { ruled, ctx } = world(), target = referral(), third = referral('judgeCorrectness', {
      summary: base.summary,
    });
    const saved = record([target], { carried: [carry(ruled, target)] });
    expect(referralRecordState(saved, ctx).pending).toEqual([]);
    ctx.records.push(record([third], { runId: 'run-3' }));
    ctx.operatorRulings.push({ ...ctx.operatorRulings[0], runId: result === 'missing-record' ? 'missing' : 'run-3',
      key: result === 'missing-referral' ? 'missing' : third.key, result: result.startsWith('missing') ? 'not-real' : result,
      ...(result === 'card' ? { card } : {}) });
    const latest = findSameHeadSiblingRuling(target, ctx);
    if (result === 'card' || result === 'not-real') {
      expect(latest).toMatchObject({ result, from: { head, runId: 'run-3', key: third.key } });
    } else expect(latest).toBeNull();
    expect(referralRecordState(saved, { ...ctx, cardReadable: () => true }).pending).toEqual([target.key]);
  });
});

// Sink coverage includes durable R59 provenance and the read-time gate.
describe('mandatory-referral sink same-head persistence', () => {
  const persistScenario = async mode => {
    const root = mkdtempSync(join(tmpdir(), 'same-head-carry-'));
    try {
      const { ruled, ctx } = world(), target = referral('judgeSecurity', mode === 'judged'
        ? { summary: 'Payload is consumed without validation' } : {}), current = record([ruled, target]);
      const post = (body, login = 'web-everything') => ({ body, author: { login, ...gqlAccount(login) } });
      const state = { headRefOid: head, body: current.authorBody, labels: [], comments: [post(renderReferralRecord(current))] };
      const operatorPost = (r, result = 'not-real') => post(buildOperatorRulingComment({ version: 1,
        repo: r.repo, pr: r.pr, head: r.head, actor: 'chalbert', channel: 'test', reason: 'checked',
        at: '2026-10-04T12:00:00Z', clearerId: '', rulings: [{ runId: r.runId, key: ruled.key, result,
          ...(result === 'card' ? { card } : {}) }] }), 'chalbert');
      state.comments.push(operatorPost(current));
      let reviewerCarry;
      if (mode === 'reviewer-first') {
        const old = record([target], { head: otherHead, runId: 'old', attempted: true });
        old.rulings.push({ id: 'old:0', key: target.key, reviewerId: old.reviewer.id, lens: old.reviewer.lens,
          result: 'card', card, rationale: 'Checked the cited claim', evidence: ['diff:20'] });
        state.comments.unshift(post(renderReferralRecord(old)));
        const candidates = { ...ctx, records: [old, current], body: state.body, cardReadable: () => true };
        expect(findCarriedReviewerRuling(target, candidates)).toMatchObject({ result: 'card', card });
        expect(findSameHeadSiblingRuling(target, candidates)).toMatchObject({ result: 'not-real' });
        reviewerCarry = { ...carry(ruled, target, 'card'),
          from: { head: otherHead, runId: 'old', key: target.key, rulingId: 'old:0' } };
      } else if (!['none', 'judged'].includes(mode)) {
        const old = record([ruled], { head: otherHead, runId: 'old' });
        state.comments.push(post(renderReferralRecord(old)), operatorPost(old, mode === 'unreadable-card' ? 'card' : 'not-real'));
      }
      const changedLines = vi.fn(() => mode === 'reviewer-first' ? new Set()
        : mode === 'old-lines' ? Object.assign(new Set(), { old: new Set([20]) })
        : mode === 'changed-lines' ? new Set([20]) : null), judge = vi.fn(() => { throw new Error('unexpected judge'); });
      const provider = {
        readPrState: () => { state.comments.forEach((c, i) => { c.id ??= String(i); }); return structuredClone(state); },
        editComment: (id, body) => { state.comments.find(c => c.id === id).body = body; },
        postComment: (_repo, _pr, body) => state.comments.push(post(body)), setLabels: () => {},
      };
      const sameGapJudge = vi.fn(async () => ({ pairs: [{ id: 0, sameGap: true, confidence: 0.95, reason: 'same validation gap' }] }));
      const sinks = createReviewPrSinks({ root, env: {}, sameGapJudge, labelProvider: provider, readChangedLines: changedLines,
        referralJudge: judge, cardReadable: () => mode === 'reviewer-first', mirrorReferral: () => {}, appendLedgerRow: () => ({ ok: true }), out: () => {} });
      const result = await sinks[REVIEW_EFFECTS.MANDATORY_REFERRALS]({ referrals: [], read: {
        repo: ctx.repo, pr: ctx.pr, netBasis: { rev: head }, body: state.body } }, { runId: 'sink-run' });
      const saved = readReferralRecords(state.comments).records.find(r => r.runId === current.runId);
      expect(validateReferralRecord(saved)).toBe(true);
      if (mode === 'judged') {
        expect(sameGapJudge).toHaveBeenCalledTimes(1);
        expect(saved.carried).toMatchObject([{ ...carry(ruled, target), sameGap: {
          pairKey: sameGapPairKey(ruled.finding, target.finding), record: { source: 'judge', merged: true, confidence: 0.95 },
        } }]);
        expect(serializedGate(ctx, saved).pending).toEqual([]);
        saved.carried[0].sameGap.record.confidence = 0.89;
        expect(serializedGate(ctx, saved).pending).toEqual([target.key]);
      } else {
        expect(sameGapJudge).not.toHaveBeenCalled();
        expect(saved.carried).toEqual([reviewerCarry ?? carry(ruled, target)]);
      }
      expect(result.pending).toEqual([]);
      expect(judge).not.toHaveBeenCalled();
      expect(changedLines).toHaveBeenCalledTimes(['none', 'unreadable-card', 'judged'].includes(mode) ? 0 : 1);
      for (const [, baseHead, targetHead] of changedLines.mock.calls) expect([baseHead, targetHead]).toEqual([otherHead, head]);
    } finally { rmSync(root, { recursive: true, force: true }); }
  };
  it.each(['none', 'unreadable-card', 'unknown-lines', 'changed-lines', 'old-lines'])(
    'persists without a same-head comparison, falling through failed cross-head proof: %s', persistScenario);
  it('persists one batched judge decision for the pure serialized gate', () => persistScenario('judged'));
  it('persists the reviewer card candidate before a competing same-head not-real candidate', () => persistScenario('reviewer-first'));
});
