import { describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import {
  EXIT_CONTINUE_RULING_MARKER, EXIT_CONTINUE_RULING_KIND, EXIT_CONTINUE_REPO,
  EXIT_CONTINUE_LIFETIME_PER_PR, EXIT_CONTINUE_BOUNDS_LINE,
  buildExitContinueRulingBody, verifyExitContinueRuling, pickExitContinueRuling,
  exitContinueLedger, exitContinueGrantableAt, buildStandingRulingBody, verifyStandingRuling,
} from '../standing-ruling-mark.mjs';
import { readExitRulingPrs } from '../../operations/judge-sweep-exit-rulings.mjs';

// Identity settings otherwise read the host at import time. This suite exercises only pure functions.
vi.mock('../../lib/marker-authorship.mjs', () => ({
  OPERATOR_LOGINS: ['fixture-operator'], isTrustedMarkerAuthor: () => false,
}));

const REPO = 'web-everything/web-everything';
const HEAD = 'a'.repeat(40);
const PR = 42;
const WORDS = 'Operator ruling: the orchestrator confirms CONTINUE exits for me (D7, 2026-11-21; R1035, 2026-11-17). When the orchestrator records a CONTINUE exit ruling for a web-everything pull request, that ruling may add 1 review round to it, once per pull request for its whole life. The orchestrator counts as "not the author and not a preparer" by its role, because GitHub cannot tell our agents apart. A round grant never merges, waives, clears or relaxes a gate.';
const BOUNDS = "Bounds: +1 review round per PR for its whole life, from one recorded CONTINUE exit ruling (revoking and re-granting never adds another); repo web-everything/web-everything only; the ledger row must name the PR's exact head and this repo, and its text is copied verbatim; posted by the automation for the orchestrator, who confirms by role, never as the PR's builder or preparer. Close this issue to revoke.";
const MARKER = '🧭 standing ruling — delegated exit-continue round grant';
const RECORD = { version: 1, kind: 'exit-continue', scope: 'exit-ruling', by: 1, maxPerPr: 1,
  repos: [REPO], ruledAt: '2026-11-21', confirmedAt: '2026-11-29', delegate: 'orchestrator', confirmerExclusion: 'role' };
const body = (record = RECORD) => [MARKER, '', WORDS, '', BOUNDS, '', `<!-- standing-ruling: ${JSON.stringify(record)} -->`].join('\n');
const issue = (over = {}) => ({ number: 6000, state: 'OPEN', body: body(), author: { login: 'FIXTURE-OPERATOR' },
  lastEditedAt: null, editor: null, ...over });
const verify = (candidate, repo = REPO) => verifyExitContinueRuling(candidate, { repo });
const refused = result => {
  expect(result).toEqual({ ok: false, why: expect.any(String) });
  expect(result.why.length).toBeGreaterThan(0);
};

describe('Lock 1 exit-continue ruling', () => {
  it('pins constants and builds the exact ruling body without a trailing newline', () => {
    expect([EXIT_CONTINUE_RULING_MARKER, EXIT_CONTINUE_RULING_KIND, EXIT_CONTINUE_REPO,
      EXIT_CONTINUE_LIFETIME_PER_PR, EXIT_CONTINUE_BOUNDS_LINE]).toEqual([MARKER, 'exit-continue', REPO, 1, BOUNDS]);
    expect(buildExitContinueRulingBody({ ruledAt: '2026-11-21', confirmedAt: '2026-11-29', words: WORDS })).toBe(body());
  });

  it('escapes angle brackets in words and record strings', () => {
    const built = buildExitContinueRulingBody({ ruledAt: '<date>', confirmedAt: '2026-11-29', words: '<operator>' });
    expect(built).toContain('\n&lt;operator&gt;\n');
    expect(built).toContain('"ruledAt":"\\u003cdate\\u003e"');
  });

  it.each(['LF', 'CRLF'])('accepts the exact operator ruling with %s line endings', ending => {
    expect(verify(issue({ body: ending === 'CRLF' ? body().replaceAll('\n', '\r\n') : body() })))
      .toEqual({ ok: true, id: `${REPO}#6000`, author: 'fixture-operator' });
  });

  it('accepts an operator last editor', () => {
    expect(verify(issue({ lastEditedAt: '2026-11-29T12:00:00Z', editor: { login: 'fixture-operator' } })).ok).toBe(true);
  });

  it.each([
    ['null issue', null], ['string issue', 'issue'], ['array issue', []],
    ['non-operator author', issue({ author: { login: 'outsider' } })],
    ['missing author', issue({ author: null })],
    ['edited without editor', issue({ lastEditedAt: '2026-11-29T12:00:00Z' })],
    ['non-operator editor', issue({ lastEditedAt: '2026-11-29T12:00:00Z', editor: { login: 'outsider' } })],
    ['closed', issue({ state: 'CLOSED' })], ['missing state', issue({ state: undefined })],
    ['fractional number', issue({ number: 1.5 })], ['unsafe number', issue({ number: 2 ** 53 })],
    ['missing number', issue({ number: undefined })], ['zero number', issue({ number: 0 })], ['negative number', issue({ number: -1 })],
    ['no marker', issue({ body: body().replace(MARKER, 'text') })],
    ['marker without newline', issue({ body: body().replace(`${MARKER}\n\n`, MARKER) })],
    ['zero records', issue({ body: `${MARKER}\n` })],
    ['two records', issue({ body: `${body()}\n<!-- standing-ruling: {} -->` })],
    ['unparseable record', issue({ body: `${MARKER}\n<!-- standing-ruling: {broken -->` })],
    ['non-object record', issue({ body: `${MARKER}\n<!-- standing-ruling: null -->` })],
  ])('refuses %s', (_, candidate) => refused(verify(candidate)));

  it.each([
    ['version', 2], ['kind', 'auto-round-grant'], ['scope', 'card-only'], ['by', 2], ['maxPerPr', 2],
    ['delegate', 'worker'], ['confirmerExclusion', undefined], ['confirmerExclusion', 'identity'],
    ['ruledAt', undefined], ['confirmedAt', undefined], ['ruledAt', '2026-1-21'], ['confirmedAt', '2026-11-29\n'],
    ['repos', undefined], ['repos', REPO], ['repos', []], ['repos', [REPO, 'other/repo']], ['repos', ['other/repo']],
  ])('refuses invalid record %s=%j', (key, value) => refused(verify(issue({ body: body({ ...RECORD, [key]: value }) }))));

  it.each([undefined, '', 'invalid', 'other/repo'])('refuses a non-WE repo (%s)', repo => refused(verifyExitContinueRuling(issue(), { repo })));

  it('rejects the card-only #5751 body shape and the card-only verifier rejects exit-continue', () => {
    const card = issue({ number: 5751, body: buildStandingRulingBody({ repos: [REPO], ruledAt: '2026-10-19', confirmedAt: '2026-10-20', words: 'Fixture card-only ruling' }) });
    expect(verifyStandingRuling(card, { repo: REPO }).ok).toBe(true);
    refused(verify(card));
    expect(verifyStandingRuling(issue(), { repo: REPO })).toEqual({ ok: false, why: 'no standing-ruling marker' });
  });

  it('picks the highest valid issue number, ignoring a higher invalid issue', () => {
    expect(pickExitContinueRuling([issue(), issue({ number: 6100 })], { repo: REPO }).id).toBe(`${REPO}#6100`);
    expect(pickExitContinueRuling([issue(), issue({ number: 6200, state: 'CLOSED' })], { repo: REPO }).id).toBe(`${REPO}#6000`);
  });

  it.each([[], null, {}, [issue({ state: 'CLOSED' })]])('returns null with no valid issues (%j)', issues => {
    expect(pickExitContinueRuling(issues, { repo: REPO })).toBeNull();
  });
});

const row = (over = {}) => ({ key: `review.loop.exit.pr${PR}`, setAt: '2026-11-21 10:00 ET',
  new: { value: `CONTINUE head=${HEAD} repo=${REPO}` }, ...over });
const ledger = rows => exitContinueLedger(rows.map(r => typeof r === 'string' ? r : JSON.stringify(r)).join('\n'), { pr: PR });
const at = (parsed, createdAt = '2026-11-21T15:05:00Z') => exitContinueGrantableAt(parsed, { createdAt });
const withValue = value => ledger([row({ new: { value } })]);

describe('parse-first exit ledger keys and T4', () => {
  it('refuses a whitespace-prefixed PARK instead of keeping an earlier CONTINUE grantable', () => {
    const parsed = ledger([row(), row({ key: ' review.loop.exit.pr42',
      new: { value: 'PARK' }, setAt: '2026-11-21 10:01 ET' })]);
    expect(parsed).toEqual({ ok: false, why: 'exit ledger row 1: malformed exit key' });
    expect(at(parsed)).toEqual({ ok: false, why: 'exit ledger unavailable' });
  });

  it('accepts lowercase and .final keys, omits other PRs, and indexes non-empty lines', () => {
    const result = ledger(['', row({ key: 'review.loop.D7' }), row(), '  ', row({ key: `review.loop.exit.pr${PR}.final` }), row({ key: 'review.loop.exit.pr43' })]);
    expect(result.ok).toBe(true);
    expect(result.rows.map(r => [r.index, r.key, r.mainKeyed])).toEqual([[1, `review.loop.exit.pr${PR}`, true], [2, `review.loop.exit.pr${PR}.final`, true]]);
  });

  it('upper-case-only grantable row gives no credit', () => {
    const result = ledger([row({ key: `review.loop.exit.PR${PR}` })]);
    expect(result.rows[0]).toMatchObject({ mainKeyed: false, kind: 'other', head: HEAD, repo: REPO });
    expect(result.firstGrantable).toBeNull();
    refused(at(result));
  });

  it('a later upper-case CONTINUE is authoritative and blocks T2', () => {
    const result = ledger([row(), row({ key: `review.loop.exit.PR${PR}`, setAt: '2026-11-21 10:01 ET' })]);
    expect(result.authoritative).toBe(result.rows[1]);
    expect(result.firstGrantable).toBe(result.rows[0]);
    refused(at(result));
  });

  it.each([
    `review.loop.exit.pr${PR}.foo`, `review.loop.exit.pr${PR}\n`, `review.loop.exit.pr${PR} `,
    'review.loop.exit.pr0', 'review.loop.exit.pr9007199254740992', `review.loop.exit.pr${'9'.repeat(400)}`,
  ])('refuses malformed exit-shaped key %j, even for another PR', key => refused(ledger([row({ key })])));

  it.each([undefined, null, 42, '', '   '])('refuses missing, non-string or blank key (%j)', key => refused(ledger([row({ key })])));

  it('ignores a non-blank non-exit key', () => {
    expect(ledger([row({ key: 'review.loop.D7' })])).toEqual({ ok: true, rows: [], authoritative: null, firstGrantable: null });
  });

  it('decodes valid Unicode escapes before matching the key', () => {
    const encoded = JSON.stringify(row()).replace('review.loop.exit.pr42', 'review.loop.exit.\\u0070r42');
    expect(ledger([encoded])).toEqual(ledger([row()]));
  });

  it.each([
    row({ ruling: { key: 'review.loop.exit.pr43' } }),
    { ruling: { key: 'review.loop.exit.pr43' } },
    row({ key: 'review.loop.D7', ruling: { key: 'unrelated.key' } }),
  ])('refuses every nested ruling.key (%j)', nested => refused(ledger([nested])));

  it('matches the existing reader on their shared valid domain', () => {
    const fixture = [row(), row({ key: 'review.loop.exit.pr43.final' }), row({ key: 'review.loop.D7' }), row({ key: 'review.loop.exit.pr44' })];
    const text = fixture.map(r => JSON.stringify(r)).join('\n');
    const main = readExitRulingPrs({ path: 'fixture-only.jsonl', readFile: () => text });
    expect(main.errors).toEqual([]);
    for (const pr of [PR, 43, 44, 45]) {
      const parsed = exitContinueLedger(text, { pr });
      expect(parsed.ok).toBe(true);
      expect(parsed.rows.length > 0).toBe(main.prs.has(pr));
    }
  });

  it.each([
    ['malformed this PR', '{"key":"review.loop.exit.pr42",'],
    ['malformed another PR', '{"key":"review.loop.exit.pr43",'],
    ['cut before PR number', '{"key":"review.loop.exit.pr'],
    ['broken Unicode escape', '{"key":"review.loop.exit.\\u00"}'],
    ['array', '[]'], ['number', '12'], ['string', '"record"'], ['null', 'null'], ['boolean', 'true'],
  ])('T4 refuses %s without returning partial rows', (_, corrupt) => refused(ledger([row(), corrupt])));

  it.each([{ setAt: null }, { setAt: 42 }, { new: { value: null } }, { new: { value: 42 } }, { new: {} }, { new: null }])(
    'refuses unreadable fields for this PR (%j)', over => refused(ledger([row(over)])));

  it('accepts the live-shaped top-level happy path and an empty history', () => {
    expect(ledger([row()]).ok).toBe(true);
    expect(ledger([])).toEqual({ ok: true, rows: [], authoritative: null, firstGrantable: null });
  });

  it.each([null, undefined, 42, {}])('refuses non-text ledger input (%j)', text => refused(exitContinueLedger(text, { pr: PR })));
  it.each([undefined, 0, -1, 1.5, 2 ** 53, '42'])('refuses invalid target PR (%j)', pr => refused(exitContinueLedger('', { pr })));
});

describe('ledger rows, exact bytes and token grammar', () => {
  it('preserves é, emoji, U+2028, newline and trailing spaces with a UTF-8 hash', () => {
    const value = `CONTINUE é 🧭\u2028\nhead=${HEAD} repo=${REPO}  `;
    const result = withValue(value);
    expect(result.rows[0]).toEqual({ index: 0, key: `review.loop.exit.pr${PR}`, mainKeyed: true,
      setAt: '2026-11-21 10:00 ET', value, valueSha256: createHash('sha256').update(Buffer.from(value, 'utf8')).digest('hex'),
      kind: 'continue', head: HEAD, repo: REPO });
    expect(Buffer.from(result.rows[0].value)).toEqual(Buffer.from(value));
  });

  it.each([
    ['no tokens', 'CONTINUE', null, null],
    ['two head tokens', `CONTINUE head=${HEAD} head=${HEAD} repo=${REPO}`, null, REPO],
    ['head=<39 hex> gives null', `CONTINUE head=${'a'.repeat(39)}`, null, null],
    ['head=<41 hex> gives null', `CONTINUE head=${'a'.repeat(41)}`, null, null],
    ['head=<40 hex>x gives null', `CONTINUE head=${HEAD}x`, null, null],
    ['xhead=<40 hex> is not a token', `CONTINUE xhead=${HEAD}`, null, null],
    ['uppercase hex is malformed', `CONTINUE head=${'A'.repeat(40)}`, null, null],
    ['malformed head with valid repo', `CONTINUE head=broken repo=${REPO}`, null, REPO],
    ['two repo= tokens give null', `CONTINUE head=${HEAD} repo=${REPO} repo=${REPO}`, HEAD, null],
    ['one malformed repeated repo', `CONTINUE repo=bad repo=${REPO}`, null, null],
    ['malformed repo', `CONTINUE repo=owner/name/extra`, null, null],
    ['blank head token', `CONTINUE head= repo=${REPO}`, null, REPO],
    ['blank repo token', `CONTINUE head=${HEAD} repo=`, HEAD, null],
    ['token at start or after whitespace', `head=${HEAD}\trepo=${REPO}`, HEAD, REPO],
    ['embedded repo is not a token', `CONTINUE xrepo=${REPO}`, null, null],
  ])('%s', (_, value, head, repo) => expect(withValue(value).rows[0]).toMatchObject({ head, repo }));

  it('authoritative is the last row in file order even when times run backwards', () => {
    const result = ledger([row({ setAt: '2026-11-21 11:00 ET' }), row()]);
    expect(result.authoritative).toBe(result.rows[1]);
  });

  it('wrong-repo CONTINUE is not grantable', () => {
    expect(withValue(`CONTINUE head=${HEAD} repo=plateauapp/plateau-app`).firstGrantable).toBeNull();
  });

  it.each([' CONTINUE', 'CONTINUED', 'PARK', 'STOP'])('only a leading CONTINUE word grants (%s)', value => {
    expect(withValue(`${value} head=${HEAD} repo=${REPO}`).firstGrantable).toBeNull();
  });
  it('recognizes a case-insensitive leading CONTINUE word', () => expect(withValue(`continue head=${HEAD} repo=${REPO}`).firstGrantable).not.toBeNull());

  const identity = r => JSON.stringify([r.index, r.setAt, r.valueSha256]);
  it('duplicate rows at different indexes are distinct identities', () => {
    const result = ledger([row(), row()]);
    expect(new Set(result.rows.map(identity)).size).toBe(2);
    expect(result.rows[0].valueSha256).toBe(result.rows[1].valueSha256);
  });
  it('replay of the same indexed row is one identity', () => {
    expect(new Set([ledger([row()]).rows[0], ledger([row()]).rows[0]].map(identity)).size).toBe(1);
  });
});

describe('firstGrantable and T2 posting-time authority', () => {
  it('refuses a firstGrantable CONTINUE recorded after posting, allowing equality', () => {
    const parsed = ledger([row({ setAt: '2026-11-21 10:06 ET' })]);
    expect(parsed.ok).toBe(true);
    expect(parsed.firstGrantable).toBe(parsed.rows[0]);
    expect(at(parsed, '2026-11-21T15:05:00Z')).toEqual({
      ok: false, why: 'exit ledger row 0: grantable row after createdAt',
    });
    expect(at(parsed, '2026-11-21T15:06:00Z')).toEqual({ ok: true, row: parsed.firstGrantable });
  });

  it('firstGrantable is the first grantable row in file order', () => {
    const result = ledger([row({ new: { value: 'PARK' } }), row(), row({ setAt: '2026-11-21 11:00 ET' })]);
    expect(result.firstGrantable).toBe(result.rows[1]);
  });

  it('firstGrantable is the only row of the PR, created after it: ok', () => {
    const result = ledger([row(), row({ key: 'review.loop.exit.pr43', setAt: 'unreadable' })]);
    expect(at(result)).toEqual({ ok: true, row: result.firstGrantable });
  });

  it.each([
    ['another CONTINUE row at or before createdAt: no credit', [row(), row({ setAt: '2026-11-21 10:01 ET' })]],
    ['a PARK row after firstGrantable, at or before createdAt: no credit', [row(), row({ new: { value: 'PARK' }, setAt: '2026-11-21 10:01 ET' })]],
    ['earlier PARK row before firstGrantable: no credit', [row({ new: { value: 'PARK' }, setAt: '2026-11-21 09:00 ET' }), row()]],
    ['row time equal to createdAt counts as at or before', [row(), row({ setAt: '2026-11-21 10:05 ET' })]],
    ['later revoking row with unparseable setAt: no credit', [row(), row({ new: { value: 'PARK' }, setAt: 'unreadable' })]],
    ['earlier row with unparseable setAt: no credit', [row({ new: { value: 'PARK' }, setAt: 'unreadable' }), row()]],
  ])('%s', (_, rows) => refused(at(ledger(rows))));

  it('another row whose time is after createdAt: ok, still returning only firstGrantable', () => {
    const result = ledger([row(), row({ setAt: '2026-11-21 10:06 ET' })]);
    expect(at(result, '2026-11-21T15:05:00.123Z')).toEqual({ ok: true, row: result.firstGrantable });
  });

  it.each([
    'unreadable', '2026-02-30 10:00 ET', '2026-13-01 10:00 ET', '2026-11-21 24:00 ET',
    '2026-11-21 10:60 ET', '2026-11-21 10:00 EST', '2026-11-21T10:00 ET',
    '2026-11-21 10:00 ET\n', '2026-03-08 02:30 ET',
  ])('unparseable row time is never grantable and blocks T2: %s', setAt => {
    const parsed = ledger([row({ setAt })]);
    expect(parsed.firstGrantable).toBeNull();
    refused(at(parsed));
    refused(at(ledger([row(), row({ new: { value: 'PARK' }, setAt })])));
  });

  it('spring-forward valid times use their respective New York offsets', () => {
    const parsed = ledger([row({ setAt: '2026-03-08 01:30 ET' }), row({ setAt: '2026-03-08 03:30 ET', new: { value: 'PARK' } })]);
    expect(at(parsed, '2026-03-08T07:29:59Z').ok).toBe(true);
    refused(at(parsed, '2026-03-08T07:30:00Z'));
  });

  it('fall-back 2026-11-01 01:30 ET reads as the earlier instant (05:30Z)', () => {
    const parsed = ledger([row({ setAt: '2026-11-01 00:00 ET' }), row({ setAt: '2026-11-01 01:30 ET', new: { value: 'PARK' } })]);
    expect(at(parsed, '2026-11-01T05:29:59Z').ok).toBe(true);
    refused(at(parsed, '2026-11-01T05:30:00Z'));
  });

  it.each([undefined, 42, '2026-11-21 10:00', '2026-02-30T10:00:00Z', 'not-a-date',
    '2026-11-21T24:00:00Z', '2026-11-21T10:60:00Z', '2026-11-21T10:00:60Z', '2026-11-21T10:00:00Z\n',
    '2026-11-21T10:00:00+00:00'])('refuses invalid GitHub createdAt (%j)', createdAt => {
    refused(exitContinueGrantableAt(ledger([row()]), { createdAt }));
  });

  it('refuses a failed ledger and no grantable row', () => {
    refused(at({ ok: false, why: 'unreadable' }));
    refused(at(ledger([])));
  });
});
