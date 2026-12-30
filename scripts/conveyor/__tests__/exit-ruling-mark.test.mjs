import { gqlAccount, restAccount } from '../../lib/__tests__/helpers/our-account-facts.mjs';
import { describe, it, expect, vi } from 'vitest';

vi.hoisted(() => {
  process.env.WE_OPERATOR_LOGINS = 'chalbert';
  process.env.WE_AUTOMATION_LOGINS = 'web-everything';
});
vi.mock('../../lib/github-app-identity.mjs', async (importOriginal) => ({ ...await importOriginal(), readBotLogins: () => ['web-everything'] }));

import {
  EXIT_RULING_MARKER, EXIT_RULING_ALLOWED_FIX_MODES, buildExitRulingMark, parseExitRulingMark,
  exitRulingHold, exitRulingRefuses, exitRulingHoldNoteText, exitRulingIgnoredNoteText,
} from '../exit-ruling-mark.mjs';

const fields = { repo: 'web-everything/web-everything', pr: 7586,
  head: '71fa2e3259b4f021f2d773ee02ee78d542453229', fixRounds: 0, reviewRounds: 0,
  key: 'review.loop.exit.PR7586', setAt: '2026-12-02 16:19 ET' };
const scope = { repo: 'we', pr: 7586 };
const comment = (over = {}, login = 'chalbert') => ({ author: { login, ...gqlAccount(login) },
  createdAt: '2026-12-02T21:19:00Z', body: buildExitRulingMark({ ...fields, ...over }) });
const hold = comments => exitRulingHold(comments, { ...scope, isReviewAccept: c => c.accept === true });
const golden = [
  '⛔ conveyor — exit ruling recorded', '',
  'Exit ruling `review.loop.exit.PR7586` (recorded 2026-12-02 16:19 ET) on head `71fa2e3259b4f021f2d773ee02ee78d542453229`: automatic fix rounds 0, review rounds 0.',
  'The daemons hold what this ruling sets to 0 (fix rounds: advisory, review-change and referral fixes; review rounds: new reviews). CI-heal and conflict repairs continue. A later ruling or a new review accept lifts the hold.', '',
  '<!-- exit-ruling: {"v":1,"repo":"web-everything/web-everything","pr":7586,"head":"71fa2e3259b4f021f2d773ee02ee78d542453229","fixRounds":0,"reviewRounds":0,"key":"review.loop.exit.PR7586","setAt":"2026-12-02 16:19 ET"} -->',
].join('\n');
const raw = record => ({ ...comment(), body: `${EXIT_RULING_MARKER}\n\n<!-- exit-ruling: ${JSON.stringify(record)} -->` });

describe('operator exit-ruling marker contract', () => {
  it('P1 parses an operator-authored marker into a fix and review hold', () => {
    expect(parseExitRulingMark(comment(), scope)).toEqual({ ok: true, mark: { v: 1, ...fields } });
    expect(hold([comment()])).toMatchObject({ hold: { ...fields, fix: true, review: true,
      commentAt: '2026-12-02T21:19:00Z' }, ignored: [] });
  });
  it('P2 builder output equals the golden string byte for byte, and CRLF parses', () => {
    expect(buildExitRulingMark(fields)).toBe(golden);
    expect(parseExitRulingMark({ ...comment(), body: golden.replaceAll('\n', '\r\n') }, scope).ok).toBe(true);
    expect(parseExitRulingMark({ ...comment(), author: undefined, user: { login: 'CHALBERT', ...restAccount('chalbert') } }, scope).ok).toBe(true);
  });
  it('P3 the newest marker comment wins', () => {
    expect(hold([comment({ fixRounds: 2 }), comment()]).hold.fix).toBe(true);
    expect(hold([comment(), comment({ fixRounds: 1 }), comment()]).hold.fix).toBe(true);
    expect(hold([comment({ reviewRounds: 1 })]).hold).toMatchObject({ fix: true, review: false });
  });
  it('P4 a hold covers later heads and later advisory-changes notes', () => {
    expect(hold([comment(), { head: 'b'.repeat(40), accept: false }]).hold.head).toBe(fields.head);
  });
  it.each(['stranger', 'web-everything', undefined])('N1 an untrusted or automation author is ignored: %s', login => {
    const c = comment();
    c.author = login ? { login, ...gqlAccount(login) } : undefined;
    c.viewerDidAuthor = true;
    expect(parseExitRulingMark(c, scope)).toBeNull();
    expect(hold([c])).toEqual({ hold: null, ignored: [] });
  });
  it.each([{ pr: 7587 }, { repo: 'x/y' }])('N2 another PR or repo is unreadable and holds both: %j', over => {
    expect(hold([comment(over)])).toMatchObject({ hold: { fix: true, review: true, unreadable: true }, ignored: [{ index: 0,
      createdAt: '2026-12-02T21:19:00Z', reason: 'scope-mismatch' }] });
  });
  const invalid = [
    ['version', { v: 2 }], ['missing version', { v: undefined }], ['head', { head: 'wrong' }],
    ['uppercase head', { head: 'A'.repeat(40) }], ['short head', { head: 'a'.repeat(39) }],
    ['negative count', { fixRounds: -1 }], ['large count', { fixRounds: 10 }], ['string count', { fixRounds: '0' }],
    ['missing reviewRounds', { reviewRounds: undefined }], ['bad reviewRounds', { reviewRounds: 1.5 }],
    ['extra key', { extra: true }], ['key', { key: 'review.loop.other' }],
    ['oversized key', { key: `review.loop.exit.${'a'.repeat(200)}` }], ['timestamp', { setAt: '16:19' }],
    ['fractional PR', { pr: 7586.5 }],
  ];
  it.each(invalid)('N3 malformed %s holds both and is reported', (_name, over) => {
    const record = { v: 1, ...fields, ...over };
    expect(parseExitRulingMark(raw(record), scope)).toMatchObject({ ok: false, reason: expect.any(String) });
    expect(hold([raw(record)])).toMatchObject({ hold: { fix: true, review: true, unreadable: true }, ignored: [{ index: 0 }] });
    expect(() => buildExitRulingMark(record)).toThrow();
  });
  it.each([
    ['bad JSON', `${'⛔ conveyor — exit ruling recorded'}\n<!-- exit-ruling: { -->`],
    ['two machine lines', `${golden}\n${golden.split('\n').at(-1)}`],
    ['missing machine line', '⛔ conveyor — exit ruling recorded\n'],
  ])('N3 malformed %s is surfaced', (_name, body) => {
    expect(hold([{ ...comment(), body }])).toMatchObject({ hold: { fix: true, review: true, unreadable: true }, ignored: [{ index: 0 }] });
  });
  it('N3 quoted copies and a marker without its newline are not markers', () => {
    for (const body of [`> ${golden}`, EXIT_RULING_MARKER, `intro\n${golden}`]) {
      expect(parseExitRulingMark({ ...comment(), body }, scope)).toBeNull();
      expect(hold([{ ...comment(), body }]).ignored).toEqual([]);
    }
  });
  it('N4 positive counts do not enforce an N-round cap', () => {
    expect(hold([comment({ fixRounds: 9, reviewRounds: 1 })]).hold).toBeNull();
    expect(buildExitRulingMark({ ...fields, fixRounds: 1, reviewRounds: 1 }))
      .toContain('This ruling allows automatic rounds again and lifts any earlier exit-ruling hold on this PR.');
  });
  it('N5 a later ruling lifts only the hold it allows', () => {
    expect(hold([comment(), comment({ fixRounds: 1, reviewRounds: 1 })]).hold).toBeNull();
    expect(hold([comment(), comment({ fixRounds: 1 })]).hold).toMatchObject({ fix: false, review: true });
  });
  it('N6 an accept after the marker lifts it; one before it does not', () => {
    expect(hold([comment(), { accept: true }]).hold).toBeNull();
    expect(hold([{ accept: true }, comment()]).hold).toMatchObject({ fix: true, review: true });
    expect(exitRulingHold([comment(), { accept: true }], scope).hold).toMatchObject({ fix: true });
  });
  it.each([{ fixRounds: 0, reviewRounds: 1 }, { fixRounds: 1, reviewRounds: 1 }])('N7 an unreadable later marker replaces %j with hold-both', previous => {
    expect(hold([comment(previous), raw({ v: 1, ...fields, head: 'broken', fixRounds: 1, reviewRounds: 1 })]))
      .toMatchObject({ hold: { fix: true, review: true, unreadable: true, key: null, head: null,
        setAt: null, fixRounds: null, reviewRounds: null, commentAt: '2026-12-02T21:19:00Z' }, ignored: [{ index: 1 }] });
  });
  it.each([[1, 1, null], [0, 1, { fix: true, review: false }]])('N9 a readable later marker replaces an unreadable one: %s/%s', (fixRounds, reviewRounds, expected) => {
    const result = hold([raw({ v: 2 }), comment({ fixRounds, reviewRounds })]);
    if (expected) expect(result.hold).toMatchObject(expected);
    else expect(result.hold).toBeNull();
    expect(result.ignored).toHaveLength(1);
  });
  it.each([
    ...['advisory-fix', 'block-ruled-referral', undefined, 'takeover', 'ruling-not-addressed', 'operator-send-back']
      .map(mode => [{ kind: 'fix', mode }, true]),
    [{ kind: 'card-batch-extract' }, true], [{ kind: 'fix', isConflict: true }, false],
    ...['stale-base-rebase', 'stacked-rebase', 'scope-bloat-rebase', 'mq-failure-recovery']
      .map(mode => [{ kind: 'fix', mode }, false]),
    [{ kind: 'ci-heal' }, false], [{ kind: 'promote-draft' }, false], [{ kind: 'review' }, true],
  ])('N8 classifies row %j as refused=%s', (row, refused) => {
    expect(exitRulingRefuses(row, hold([comment()]).hold)).toBe(refused);
    expect(exitRulingRefuses(row, null)).toBe(false);
    if (row.kind === 'review') expect(exitRulingRefuses(row, { fix: true, review: false })).toBe(false);
  });
  it('names the complete allow-list and stable, actionable note texts', () => {
    expect([...EXIT_RULING_ALLOWED_FIX_MODES]).toEqual(['stale-base-rebase', 'stacked-rebase', 'scope-bloat-rebase', 'mq-failure-recovery']);
    const text = exitRulingHoldNoteText(7586, hold([comment()]).hold);
    for (const value of [fields.key, fields.setAt, fields.head.slice(0, 9), '0', 'later ruling', 'accept']) expect(text).toContain(value);
    expect(exitRulingIgnoredNoteText(7586, { createdAt: 'fixture-time', reason: 'secret' }))
      .toContain('posted fixture-time could not be read; automatic fix and review rounds stay held until a readable ruling is posted (record-decision.mjs) or the live head is accepted');
    expect(exitRulingIgnoredNoteText(7586, { createdAt: 'fixture-time', reason: 'secret' })).not.toContain('secret');
  });
});
