/** Pure Lock 1 / ledger fixtures: no host identity, checkout, clock or network reads. */
import { describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';

vi.mock('../../lib/marker-authorship.mjs', () => ({
  // A listed operator counts only with an account number on record, so the fixture list names the recorded person.
  OPERATOR_LOGINS: Object.freeze(['chalbert']),
  isTrustedMarkerAuthor: () => false,
}));
import { OPERATOR_LOGINS } from '../../lib/marker-authorship.mjs';
import {
  EXIT_CONTINUE_RULING_MARKER, EXIT_CONTINUE_RULING_KIND, EXIT_CONTINUE_REPO,
  EXIT_CONTINUE_LIFETIME_PER_PR, EXIT_CONTINUE_BOUNDS_LINE,
  buildExitContinueRulingBody, verifyExitContinueRuling, pickExitContinueRuling,
  classifyExitKey, exitContinueLedger, exitContinueGrantableAt,
  buildStandingRulingBody, verifyStandingRuling,
} from '../standing-ruling-mark.mjs';
import { readExitRulingPrs } from '../../operations/judge-sweep-exit-rulings.mjs';

const REPO = 'web-everything/web-everything';
const HEAD = 'a'.repeat(40);
const WORDS = 'Operator ruling: the orchestrator confirms CONTINUE exits for me (D7, 2026-11-21; R1035, 2026-11-17). When the orchestrator records a CONTINUE exit ruling for a web-everything pull request, that ruling may add 1 review round to it, once per pull request for its whole life. The orchestrator counts as "not the author and not a preparer" by its role, because GitHub cannot tell our agents apart. A round grant never merges, waives, clears or relaxes a gate.';
const BODY = `🧭 standing ruling — delegated exit-continue round grant

${WORDS}

Bounds: +1 review round per PR for its whole life, from one recorded CONTINUE exit ruling (revoking and re-granting never adds another); repo web-everything/web-everything only; the ledger row must name the PR's exact head and this repo, and its text is copied verbatim; posted by the automation for the orchestrator, who confirms by role, never as the PR's builder or preparer. Close this issue to revoke.

<!-- standing-ruling: {"version":1,"kind":"exit-continue","scope":"exit-ruling","by":1,"maxPerPr":1,"repos":["web-everything/web-everything"],"ruledAt":"2026-11-21","confirmedAt":"2026-11-29","delegate":"orchestrator","confirmerExclusion":"role"} -->`;
const issue = (over = {}) => ({ number: 6000, state: 'OPEN', body: BODY,
  author: { login: OPERATOR_LOGINS[0].toUpperCase(), __typename: 'User', databaseId: 760299 }, lastEditedAt: null, editor: null, ...over });
const recordBody = (over = {}, missing) => {
  const record = JSON.parse(BODY.match(/<!-- standing-ruling: (.+) -->/)[1]);
  Object.assign(record, over);
  if (missing) delete record[missing];
  return BODY.replace(/<!-- standing-ruling: .+ -->/, `<!-- standing-ruling: ${JSON.stringify(record)} -->`);
};
const assertRefused = result => {
  expect(result).toMatchObject({ ok: false, why: expect.any(String) });
  expect(result.why.length).toBeGreaterThan(0);
};

describe('Lock 1 exit-continue ruling', () => {
  it('pins the exact constants and Ruling body, including record key order', () => {
    expect(EXIT_CONTINUE_RULING_MARKER).toBe(BODY.split('\n')[0]);
    expect(EXIT_CONTINUE_RULING_KIND).toBe('exit-continue');
    expect(EXIT_CONTINUE_REPO).toBe(REPO);
    expect(EXIT_CONTINUE_LIFETIME_PER_PR).toBe(1);
    expect(EXIT_CONTINUE_BOUNDS_LINE).toBe(BODY.split('\n')[4]);
    expect(buildExitContinueRulingBody({ ruledAt: '2026-11-21', confirmedAt: '2026-11-29', words: WORDS })).toBe(BODY);
  });
  it.each(['LF', 'CRLF'])('accepts the exact %s body with an OPERATOR_LOGINS author', newline => {
    expect(verifyExitContinueRuling(issue({ body: newline === 'CRLF' ? BODY.replaceAll('\n', '\r\n') : BODY }), { repo: REPO }))
      .toEqual({ ok: true, id: `${REPO}#6000`, author: OPERATOR_LOGINS[0] });
  });
  it('escapes angle brackets in words', () => {
    const body = buildExitContinueRulingBody({ ruledAt: '2026-11-21', confirmedAt: '2026-11-29', words: '<!-- x -->' });
    expect(body.split('\n')[2]).toBe('&lt;!-- x --&gt;');
    expect(verifyExitContinueRuling(issue({ body }), { repo: REPO }).ok).toBe(true);
  });
  it('accepts an operator-edited issue', () => {
    expect(verifyExitContinueRuling(issue({ lastEditedAt: '2026-11-30T10:00:00Z', editor: { login: OPERATOR_LOGINS[0], __typename: 'User', databaseId: 760299 } }), { repo: REPO }).ok).toBe(true);
  });
  it.each([
    ['null issue', null], ['non-object issue', 'issue'],
    ['non-operator author', issue({ author: { login: 'outsider' } })],
    ['missing author', issue({ author: null })],
    ['edited without an editor', issue({ lastEditedAt: '2026-11-30', editor: null })],
    ['non-operator last editor', issue({ lastEditedAt: '2026-11-30', editor: { login: 'outsider' } })],
    ['fractional number', issue({ number: 1.5 })], ['unsafe number', issue({ number: 2 ** 53 })],
    ['missing number', issue({ number: undefined })], ['zero number', issue({ number: 0 })],
    ['negative number', issue({ number: -1 })], ['closed issue', issue({ state: 'CLOSED' })],
    ['no marker', issue({ body: BODY.replace('🧭', '') })],
    ['marker without newline', issue({ body: BODY.replace('grant\n', 'grant ') })],
    ['zero records', issue({ body: BODY.replace(/<!-- standing-ruling: .+ -->/, '') })],
    ['two records', issue({ body: `${BODY}\n<!-- standing-ruling: {} -->` })],
    ['unparseable record', issue({ body: BODY.replace('"version":1', '"version":') })],
    ['version 2', issue({ body: recordBody({ version: 2 }) })],
    ['kind auto-round-grant', issue({ body: recordBody({ kind: 'auto-round-grant' }) })],
    ['scope card-only', issue({ body: recordBody({ scope: 'card-only' }) })],
    ['by 2', issue({ body: recordBody({ by: 2 }) })],
    ['maxPerPr 2', issue({ body: recordBody({ maxPerPr: 2 }) })],
    ['delegate worker', issue({ body: recordBody({ delegate: 'worker' }) })],
    ['missing confirmerExclusion', issue({ body: recordBody({}, 'confirmerExclusion') })],
    ['confirmerExclusion identity', issue({ body: recordBody({ confirmerExclusion: 'identity' }) })],
    ['missing ruledAt', issue({ body: recordBody({}, 'ruledAt') })],
    ['missing confirmedAt', issue({ body: recordBody({}, 'confirmedAt') })],
    ['date not YYYY-MM-DD', issue({ body: recordBody({ ruledAt: '2026-1-21' }) })],
    ['date with trailing newline', issue({ body: recordBody({ confirmedAt: '2026-11-29\n' }) })],
    ['missing repos', issue({ body: recordBody({}, 'repos') })],
    ['non-array repos', issue({ body: recordBody({ repos: REPO }) })],
    ['empty repos', issue({ body: recordBody({ repos: [] }) })],
    ['second repo', issue({ body: recordBody({ repos: [REPO, 'other/repo'] }) })],
    ['wrong repos', issue({ body: recordBody({ repos: ['plateauapp/plateau-app'] }) })],
    ['non-object record', issue({ body: BODY.replace(/<!-- standing-ruling: .+ -->/, '<!-- standing-ruling: null -->') })],
  ])('refuses %s', (_name, value) => assertRefused(verifyExitContinueRuling(value, { repo: REPO })));
  it.each([undefined, 'web-everything', 'plateauapp/plateau-app'])('refuses missing, malformed or non-WE repo %s', repo => {
    assertRefused(verifyExitContinueRuling(issue(), { repo }));
  });
  it('rejects the card-only #5751 ruling kind while the existing verifier still accepts it', () => {
    const card = issue({ number: 5751, body: buildStandingRulingBody({ repos: [REPO], ruledAt: '2026-10-19', confirmedAt: '2026-10-20', words: 'card-only fixture' }) });
    expect(verifyStandingRuling(card, { repo: REPO }).ok).toBe(true);
    assertRefused(verifyExitContinueRuling(card, { repo: REPO }));
    expect(verifyStandingRuling(issue(), { repo: REPO })).toEqual({ ok: false, why: 'no standing-ruling marker' });
  });
  it('picks the highest issue number, independent of list order', () => {
    expect(pickExitContinueRuling([issue({ number: 6100 }), issue()], { repo: REPO }).id).toBe(`${REPO}#6100`);
  });
  it('a higher invalid issue never hides the lower valid ruling', () => {
    expect(pickExitContinueRuling([issue(), issue({ number: 6200, state: 'CLOSED' })], { repo: REPO }).id).toBe(`${REPO}#6000`);
  });
  it.each([
    { name: 'all-invalid issues', issues: [issue({ state: 'CLOSED' })] },
    { name: 'empty array', issues: [] }, { name: 'null', issues: null }, { name: 'non-array', issues: 'issues' },
  ])('returns null for $name', ({ issues }) => {
    expect(pickExitContinueRuling(issues, { repo: REPO })).toBeNull();
  });
});

const CONTINUE = `CONTINUE head=${HEAD} repo=${REPO}`;
const row = (over = {}) => ({ key: 'review.loop.exit.pr42', setAt: '2026-11-21 10:00 ET', new: { value: CONTINUE }, ...over });
const lines = rows => rows.map(value => JSON.stringify(value)).join('\n');
const ledger = rows => exitContinueLedger(lines(rows), { pr: 42 });
const at = (rows, createdAt = '2026-11-21T15:01:00Z') => exitContinueGrantableAt(ledger(rows), { createdAt });
const identity = value => [value.index, value.setAt, value.valueSha256];

const REFUSED_KEYS = [
  'review.loop.exit.pr+42', 'review.loop.exit.pr 42', ' review.loop.exit.pr42', 'review.loop.exit.pr42 ',
  'review.loop.exit.pr42\t', 'review.loop.exit.pr42\n', 'review.loop.exit.pr42\u200b',
  'review.loop.exit.pr٤٢', 'review.loop.exit.pr４２', 'rеview.loop.exit.pr42', 'review.loop.exit.pr42/x',
  'review.loop.exit', 'review.loop.exitpr42', 'review_loop_exit_pr42', 'review..loop.exit.pr42', 'review.loop.exit.',
  'review.loop.exit.pr0', 'review.loop.exit.pr042', 'review.loop.exit.pr9007199254740992',
  'review.loop.exit.0', 'review.loop.exit.we-0',
  'review.loop.exit.pr42.foo', 'review.loop.exit.pr42..final', 'review.loop.exit.pr42.final.x', 'review.loop.exit.42.park',
  'review.loop.exit.pr', 'review.loop.exit.we', 'review.loop.exit.pr42x', 'review.loop.exit.pr-42',
  'review.loop.exit.pr_42', 'review.loop.exit.we42', 'review.loop.exit.we-pr42', 'review.loop.exit.42abc', 'review.loop.exit.pr42-final',
];
const PR_KEYS = [
  ['review.loop.exit.pr42', 'canonical'], ['review.loop.exit.pr42.final', 'canonical'],
  ['review.loop.exit.PR42', 'case'], ['review.loop.exit.Pr42', 'case'],
  ['review.loop.exit.pr42.FINAL', 'case'], ['Review.Loop.Exit.pr42', 'case'],
  ['review.loop.exit.42', 'alias'], ['review.loop.exit.42.final', 'alias'],
  ['review.loop.exit.we-42', 'alias'], ['review.loop.exit.WE-42', 'alias'],
];
const IGNORED_KEYS = [
  'review.loop.D7', 'review.loop.securityNoExit', 'delivery.exitAssessmentFreeze',
  'review.loop.exit.prQUARANTINE-EARLY', 'review.loop.exit.PRE-ENQUEUE-CONDITION-GATE',
  'review.loop.exit.RS-7170-1', 'review.loop.exit.fui-55', 'review.loop.exit.catchupExit1',
];

describe('complete exit-key grammar', () => {
  it('refuses empty exit-key heads globally instead of discarding a PARK after CONTINUE', () => {
    const createdAt = '2026-11-21T15:02:00Z';
    expect(exitContinueGrantableAt(ledger([row()]), { createdAt }).ok).toBe(true);
    for (const key of [
      'review.loop.exit..pr42', 'review.loop.exit..pr42.final', 'review.loop.exit...pr42',
      'review.loop.exit..42', 'review.loop.exit..we-42', 'Review.Loop.Exit..PR42',
    ]) {
      const text = lines([row(), row({ key, setAt: '2026-11-21 10:01 ET', new: { value: 'PARK' } })]);
      const result = exitContinueLedger(text, { pr: 42 });
      assertRefused(exitContinueGrantableAt(result, { createdAt }));
      expect(classifyExitKey(key)).toMatchObject({ kind: 'refuse', why: expect.any(String) });
      expect(result).toEqual({ ok: false, why: 'exit ledger key head missing (non-empty line 1)' });
      assertRefused(exitContinueLedger(text, { pr: 99 }));
    }
  });
  it.each(REFUSED_KEYS)('refuses %j globally, including another PR line', key => {
    expect(classifyExitKey(key)).toMatchObject({ kind: 'refuse', why: expect.any(String) });
    assertRefused(ledger([row(), row({ key })]));
    assertRefused(exitContinueLedger(lines([row({ key })]), { pr: 99 }));
  });
  it.each(PR_KEYS)('classifies %s as %s and grants only canonical keys', (key, form) => {
    expect(classifyExitKey(key)).toEqual({ kind: 'pr', pr: 42, form, mainKeyed: form === 'canonical' });
    const result = ledger([row({ key })]);
    expect(result.ok).toBe(true);
    expect(result.rows[0]).toMatchObject({ key, mainKeyed: form === 'canonical', kind: form === 'canonical' ? 'continue' : 'other' });
    if (form === 'canonical') expect(result.firstGrantable).toBe(result.rows[0]);
    else {
      expect(result.firstGrantable).toBeNull();
      assertRefused(exitContinueGrantableAt(result, { createdAt: '2026-11-21T15:02:00Z' }));
    }
  });
  it.each(IGNORED_KEYS)('ignores the non-PR key %s', key => {
    expect(classifyExitKey(key)).toEqual({ kind: 'ignore' });
    expect(ledger([row({ key })])).toEqual({ ok: true, rows: [], authoritative: null, firstGrantable: null });
  });
  it.each(['review.loop.exit.42', 'review.loop.exit.we-42', 'review.loop.exit.PR42'])('%s PARK is authoritative and blocks T2', key => {
    const rows = [row(), row({ key, setAt: '2026-11-21 10:01 ET', new: { value: 'PARK' } })];
    const result = ledger(rows);
    expect(result.authoritative).toBe(result.rows[1]);
    assertRefused(exitContinueGrantableAt(result, { createdAt: '2026-11-21T15:02:00Z' }));
  });
  it('a later uppercase CONTINUE is authoritative and blocks T2', () => {
    const rows = [row(), row({ key: 'review.loop.exit.PR42', setAt: '2026-11-21 10:01 ET' })];
    const result = ledger(rows);
    expect(result.authoritative).toMatchObject({ mainKeyed: false, kind: 'other' });
    assertRefused(at(rows, '2026-11-21T15:02:00Z'));
  });
  it('another PR does not belong to this ledger', () => {
    expect(ledger([row({ key: 'review.loop.exit.pr43' })]).rows).toEqual([]);
  });
  it('parses JSON escapes before matching the decoded key', () => {
    const escaped = lines([row()]).replace('review.loop.exit.pr42', '\\u0072eview.loop.exit.pr\\u00342');
    expect(exitContinueLedger(escaped, { pr: 42 })).toEqual(ledger([row()]));
  });
  it('has PR-presence parity with the existing reader on the shared valid domain', () => {
    const text = lines([row(), row({ key: 'review.loop.exit.pr43.final' }), row({ key: 'review.loop.exit.pr100' }),
      ...IGNORED_KEYS.map(key => row({ key }))]);
    const main = readExitRulingPrs({ path: 'injected-ledger', readFile: () => text });
    expect(main).toEqual({ prs: new Set([42, 43, 100]), errors: [] });
    for (const pr of [1, 42, 43, 44, 100]) {
      const result = exitContinueLedger(text, { pr });
      expect(result.ok).toBe(true);
      expect(result.rows.length > 0).toBe(main.prs.has(pr));
    }
  });
});

describe('ledger rows, tokens and byte identity', () => {
  it('accepts a live-shaped row with all fields and ignores empty lines', () => {
    const result = exitContinueLedger(`\n${lines([row()])}\n  \n`, { pr: 42 });
    expect(result).toEqual({ ok: true, rows: [{ index: 0, key: 'review.loop.exit.pr42', mainKeyed: true,
      setAt: '2026-11-21 10:00 ET', value: CONTINUE,
      valueSha256: createHash('sha256').update(Buffer.from(CONTINUE, 'utf8')).digest('hex'),
      kind: 'continue', head: HEAD, repo: REPO }], authoritative: result.rows[0], firstGrantable: result.rows[0] });
  });
  it.each([
    ['zero tokens', 'CONTINUE', null, null],
    ['two head tokens', `CONTINUE head=${HEAD} head=${HEAD} repo=${REPO}`, null, REPO],
    ['two repo tokens', `CONTINUE head=${HEAD} repo=${REPO} repo=${REPO}`, HEAD, null],
    ['head=<39 hex> gives null', `CONTINUE head=${'a'.repeat(39)} repo=${REPO}`, null, REPO],
    ['head=<41 hex> gives null', `CONTINUE head=${'a'.repeat(41)} repo=${REPO}`, null, REPO],
    ['head=<40 hex>x gives null', `CONTINUE head=${HEAD}x repo=${REPO}`, null, REPO],
    ['xhead=<40 hex> is not a token', `CONTINUE xhead=${HEAD} repo=${REPO}`, null, REPO],
    ['uppercase hex gives null', `CONTINUE head=${'A'.repeat(40)} repo=${REPO}`, null, REPO],
    ['malformed repo', `CONTINUE head=${HEAD} repo=missing-slash`, HEAD, null],
    ['tokens at start and after whitespace', `head=${HEAD}\nrepo=${REPO}`, HEAD, REPO],
    ['malformed and valid head are still repeated', `CONTINUE head=bad head=${HEAD}`, null, null],
    ['malformed and valid repo are still repeated', `CONTINUE repo=bad repo=${REPO}`, null, null],
  ])('%s', (_name, value, head, repo) => {
    expect(ledger([row({ new: { value } })]).rows[0]).toMatchObject({ head, repo });
  });
  it.each(['CONTINUE', 'continue', 'Continue: yes'])('classifies the main-keyed word prefix %s', prefix => {
    expect(ledger([row({ new: { value: `${prefix} head=${HEAD} repo=${REPO}` } })]).rows[0].kind).toBe('continue');
  });
  it.each([' CONTINUE', 'CONTINUED', 'PARK'])('does not normalize the value prefix %s', prefix => {
    expect(ledger([row({ new: { value: `${prefix} head=${HEAD} repo=${REPO}` } })]).firstGrantable).toBeNull();
  });
  it('authoritative is the last row in file order even when times run backwards', () => {
    const result = ledger([row({ setAt: '2026-11-21 10:02 ET' }), row()]);
    expect(result.authoritative).toBe(result.rows[1]);
    expect(result.authoritative.setAt).toBe('2026-11-21 10:00 ET');
  });
  it('wrong-repo CONTINUE is not grantable', () => {
    expect(ledger([row({ new: { value: `CONTINUE head=${HEAD} repo=plateauapp/plateau-app` } })]).firstGrantable).toBeNull();
  });
  it('duplicate rows at different indexes are distinct identities', () => {
    const result = ledger([row(), row()]);
    expect(identity(result.rows[0])).not.toEqual(identity(result.rows[1]));
  });
  it('replay of the same indexed row is one identity', () => {
    expect(identity(ledger([row()]).rows[0])).toEqual(identity(ledger([row()]).rows[0]));
  });
  it('indexes count all non-empty lines, including ignored and other-PR rows', () => {
    const result = ledger([row({ key: 'review.loop.D7' }), row({ key: 'review.loop.exit.pr43' }), row()]);
    expect(result.rows[0].index).toBe(2);
  });
  it('preserves é, emoji, U+2028, newline and trailing spaces and hashes their UTF-8 bytes', () => {
    const value = `${CONTINUE} é 🧭\u2028\n  `;
    const result = ledger([row({ new: { value } })]).rows[0];
    expect(Buffer.from(result.value, 'utf8')).toEqual(Buffer.from(value, 'utf8'));
    expect(result.valueSha256).toBe(createHash('sha256').update(Buffer.from(value, 'utf8')).digest('hex'));
  });
});

describe('T4 refuses incomplete evidence', () => {
  it.each([
    ['malformed this PR', '{"key":"review.loop.exit.pr42"'],
    ['malformed another PR', '{"key":"review.loop.exit.pr99"'],
    ['cut before PR number', '{"key":"review.loop.exit.pr'],
    ['broken Unicode escape', '{"key":"review.loop.exit.pr42","value":"\\u00"}'],
    ['array', '[]'], ['number', '42'], ['string', '"row"'], ['null', 'null'],
  ])('refuses %s', (_name, text) => assertRefused(exitContinueLedger(text, { pr: 42 })));
  it.each([
    ['missing key', { setAt: 'x' }], ['non-string key', row({ key: 42 })],
    ['empty key', row({ key: '' })], ['whitespace key', row({ key: '   ' })],
    ['nested different key', row({ ruling: { key: 'review.loop.exit.pr99' } })],
    ['only nested key', { ruling: { key: 'review.loop.exit.pr99' } }],
    ['non-string setAt', row({ setAt: 42 })], ['missing setAt', row({ setAt: undefined })],
    ['non-string value', row({ new: { value: 42 } })], ['missing new', row({ new: undefined })],
    ['missing value', row({ new: {} })],
    ['alias non-string setAt', row({ key: 'review.loop.exit.we-42', setAt: null })],
    ['case non-string value', row({ key: 'review.loop.exit.PR42', new: { value: null } })],
  ])('refuses %s', (_name, value) => assertRefused(ledger([value])));
  it.each([undefined, null, 42, {}])('refuses non-text input %j', text => assertRefused(exitContinueLedger(text, { pr: 42 })));
  it.each([undefined, 0, -1, 1.5, 2 ** 53, '42'])('refuses invalid requested PR %j', pr => {
    assertRefused(exitContinueLedger(lines([row()]), { pr }));
  });
});

describe('T2 firstGrantable and authoritative-at-posting evidence', () => {
  it('firstGrantable is the first grantable row in file order', () => {
    const result = ledger([row({ new: { value: 'PARK' } }), row(), row({ setAt: '2026-11-21 09:00 ET' })]);
    expect(result.firstGrantable).toBe(result.rows[1]);
  });
  it('firstGrantable is the only row of the PR, created after it: ok', () => {
    const result = ledger([row()]);
    expect(exitContinueGrantableAt(result, { createdAt: '2026-11-21T15:01:00Z' })).toEqual({ ok: true, row: result.firstGrantable });
  });
  it.each([
    ['another CONTINUE at or before createdAt', [row(), row({ setAt: '2026-11-21 10:01 ET' })]],
    ['PARK after firstGrantable at or before createdAt', [row(), row({ new: { value: 'PARK' } })]],
    ['earlier PARK before firstGrantable', [row({ setAt: '2026-11-21 09:00 ET', new: { value: 'PARK' } }), row()]],
    ['later revoking unreadable setAt', [row(), row({ setAt: 'unreadable', new: { value: 'PARK' } })]],
    ['earlier unreadable setAt', [row({ setAt: 'unreadable' }), row()]],
  ])('%s: no credit', (_name, rows) => assertRefused(at(rows, '2026-11-21T15:02:00Z')));
  it('another row after createdAt gives only firstGrantable, never the later row', () => {
    const result = ledger([row(), row({ setAt: '2026-11-21 10:03 ET' })]);
    expect(exitContinueGrantableAt(result, { createdAt: '2026-11-21T15:02:00Z' })).toEqual({ ok: true, row: result.firstGrantable });
  });
  it('an unreadable time on another PR is irrelevant', () => {
    expect(at([row(), row({ key: 'review.loop.exit.pr43', setAt: 'unreadable' })]).ok).toBe(true);
  });
  it('refuses a failed ledger and no grantable row', () => {
    assertRefused(exitContinueGrantableAt({ ok: false, why: 'bad snapshot' }, { createdAt: '2026-11-21T15:01:00Z' }));
    assertRefused(at([]));
  });
  it.each([
    '2026-02-30 10:00 ET', '2026-13-01 10:00 ET', '2026-11-21 24:00 ET', '2026-11-21 10:60 ET',
    '2026-11-21 10:00 EST', '2026-11-21T10:00 ET', '2026-11-21 10:00 ET\n',
    '2026-03-08 02:30 ET', '2026-03-08 02:00 ET', '2026-03-08 02:59 ET',
    '1999-11-21 10:00 ET', '2100-11-21 10:00 ET',
  ])('unparseable row time %j is not grantable and gives no credit', setAt => {
    expect(ledger([row({ setAt })]).firstGrantable).toBeNull();
    assertRefused(at([row({ setAt })]));
    assertRefused(at([row(), row({ setAt, new: { value: 'PARK' } })]));
  });
  it.each(['before', 'after'])('a PARK in the spring gap %s firstGrantable refuses', position => {
    const park = row({ setAt: '2026-03-08 02:30 ET', new: { value: 'PARK' } });
    assertRefused(at(position === 'before' ? [park, row()] : [row(), park]));
  });
  it.each([
    undefined, 42, '2026-11-21 10:00', '2026-02-30T10:00:00Z', 'not-a-date',
    '2026-11-21T15:01:00.5Z', '2026-11-21T15:01:00+00:00', '2026-11-21T15:01Z',
    '2026-12-31T23:59:60Z', '1999-12-31T23:59:59Z', '2100-01-01T00:00:00Z',
    '2026-11-21t15:01:00z', '2026-11-21T15:01:00Z\n',
  ])('refuses invalid GitHub createdAt %j', createdAt => assertRefused(at([row()], createdAt === undefined ? null : createdAt)));
  it('refuses missing createdAt', () => assertRefused(exitContinueGrantableAt(ledger([row()]), {})));

  it.each([
    ['2026-11-21T15:00:30Z', false], ['2026-11-21T15:00:59Z', false],
    ['2026-11-21T15:01:00Z', true], ['2026-11-21T14:59:59Z', false],
  ])('firstGrantable truncated minute at %s gives credit=%s', (posted, ok) => expect(at([row()], posted).ok).toBe(ok));
  it.each([
    ['2026-11-01T06:00:00Z', false], ['2026-11-01T06:30:30Z', false], ['2026-11-01T06:31:00Z', true],
  ])('firstGrantable fall-back fold at %s gives credit=%s', (posted, ok) => {
    expect(at([row({ setAt: '2026-11-01 01:30 ET' })], posted).ok).toBe(ok);
  });
  it.each([
    ['2026-11-21T14:59:59Z', true], ['2026-11-21T15:00:00Z', false], ['2026-11-21T15:00:30Z', false],
  ])('other-row truncated minute at %s gives credit=%s (equality refuses)', (posted, ok) => {
    expect(at([row({ setAt: '2026-11-21 09:00 ET' }), row({ new: { value: 'PARK' } })], posted).ok).toBe(ok);
  });
  it.each([
    ['2026-11-01T05:29:59Z', true], ['2026-11-01T05:30:00Z', false],
    ['2026-11-01T06:00:00Z', false], ['2026-11-01T06:45:00Z', false],
  ])('other-row fall-back fold at %s gives credit=%s', (posted, ok) => {
    expect(at([row({ setAt: '2026-11-01 00:00 ET' }), row({ setAt: '2026-11-01 01:30 ET', new: { value: 'PARK' } })], posted).ok).toBe(ok);
  });
  it.each([
    ['2026-11-21 10:00 ET', '2026-11-21T15:00:00Z', '2026-11-21T15:01:00Z'],
    ['2026-03-08 01:59 ET', '2026-03-08T06:59:00Z', '2026-03-08T07:00:00Z'],
    ['2026-03-08 03:00 ET', '2026-03-08T07:00:00Z', '2026-03-08T07:01:00Z'],
    ['2026-11-01 01:00 ET', '2026-11-01T05:00:00Z', '2026-11-01T06:01:00Z'],
    ['2026-11-01 01:59 ET', '2026-11-01T05:59:00Z', '2026-11-01T07:00:00Z'],
    ['2026-11-01 00:59 ET', '2026-11-01T04:59:00Z', '2026-11-01T05:00:00Z'],
    ['2026-11-01 02:00 ET', '2026-11-01T07:00:00Z', '2026-11-01T07:01:00Z'],
  ])('pins the full possible-instant window for %s', (setAt, earliest, latestEnd) => {
    const oneSecondBeforeEnd = new Date(Date.parse(latestEnd) - 1000).toISOString().replace('.000Z', 'Z');
    expect(at([row({ setAt })], oneSecondBeforeEnd).ok).toBe(false);
    expect(at([row({ setAt })], latestEnd).ok).toBe(true);
    const other = [row({ setAt: '2026-01-01 00:00 ET' }), row({ setAt, new: { value: 'PARK' } })];
    const oneSecondBeforeStart = new Date(Date.parse(earliest) - 1000).toISOString().replace('.000Z', 'Z');
    expect(at(other, oneSecondBeforeStart).ok).toBe(true);
    expect(at(other, earliest).ok).toBe(false);
  });
});
