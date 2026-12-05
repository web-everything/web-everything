import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import {
  buildExitContinueRulingBody, verifyExitContinueRuling, pickExitContinueRuling, exitContinueLedger,
  EXIT_CONTINUE_REPO as WE, EXIT_CONTINUE_BOUNDS_LINE, verifyStandingRuling, buildStandingRulingBody,
} from '../standing-ruling-mark.mjs';
import { standingRulingScope, readExitContinueRuling, enrichPrsWithStandingRulingGrants } from '../standing-ruling-io.mjs';
import * as grants from '../round-extension-mark.mjs';

vi.mock('../../lib/gh-throttle.mjs', async importOriginal => ({ ...await importOriginal(), execFileSyncThrottled: () => { throw new Error('unexpected external IO'); }, runGhSync: () => { throw new Error('unexpected external IO'); } }));
const H = 'a'.repeat(40), N = 12, TIME = '2026-12-05 10:00 ET';
const words = 'Operator ruling: the orchestrator confirms CONTINUE exits for me (D7, 2026-11-21; R1035, 2026-11-17). When the orchestrator records a CONTINUE exit ruling for a web-everything pull request, that ruling may add 1 review round to it, once per pull request for its whole life. The orchestrator counts as "not the author and not a preparer" by its role, because GitHub cannot tell our agents apart. A round grant never merges, waives, clears or relaxes a gate.';
const bounds = "Bounds: +1 review round per PR for its whole life, from one recorded CONTINUE exit ruling (revoking and re-granting never adds another); repo web-everything/web-everything only; the ledger row must name the PR's exact head and this repo, and its text is copied verbatim; posted by the automation for the orchestrator, who confirms by role, never as the PR's builder or preparer. Close this issue to revoke.";
const body = `🧭 standing ruling — delegated exit-continue round grant\n\n${words}\n\n${bounds}\n\n<!-- standing-ruling: {"version":1,"kind":"exit-continue","scope":"exit-ruling","by":1,"maxPerPr":1,"repos":["web-everything/web-everything"],"ruledAt":"2026-11-21","confirmedAt":"2026-11-29","delegate":"orchestrator","confirmerExclusion":"role"} -->`;
const issue = (over = {}) => ({ number: 9000, state: 'OPEN', body, author: { login: 'chalbert' }, ...over });
const ruling = { ok: true, id: `${WE}#9000`, author: 'chalbert' };
const value = `CONTINUE head=${H} repo=${WE} é 😀\u2028line2\nend  `;
const line = (v = value, setAt = TIME, key = `review.loop.exit.pr${N}`) => JSON.stringify({ key, setAt, new: { value: v } });
const ledger = (text = line()) => exitContinueLedger(text, { pr: N });
function fixture(text = line()) {
  const l = ledger(text), row = l.firstGrantable;
  const record = { repo: WE, pr: N, by: 1, actor: 'chalbert', channel: 'delegated-exit-ruling', reason: row?.value ?? value,
    at: '2026-12-05T15:00:00.000Z', standingRuling: ruling.id, head: H, delegate: 'orchestrator',
    exitRuling: { index: row?.index ?? 0, setAt: row?.setAt ?? TIME, valueSha256: row?.valueSha256 ?? '' },
    episode: `${WE}#${N}@${H}:exit:${row?.setAt ?? TIME}:${row?.valueSha256 ?? ''}` };
  const comment = { id: 'IC_1', author: { login: 'web-everything[bot]' }, createdAt: '2026-12-05T15:00:00Z', body: grants.buildRoundExtensionComment(record) };
  const scope = { exitContinue: { ruling, ledger: l, headsOfPr: [H], uneditedComments: ['IC_1', 'IC_2'], liveHead: H } };
  return { record, comment, scope };
}
const count = (comments, scope, repo = WE) => grants.countGrantedRoundExtensions(comments, { repo, pr: N, standingRuling: scope });
afterEach(() => vi.restoreAllMocks());

describe('operator-owned exit-continue issue', () => {
  it('accepts the exact Operator-question body with LF and CRLF and builds those exact bytes', () => {
    expect(EXIT_CONTINUE_BOUNDS_LINE).toBe(bounds);
    expect(buildExitContinueRulingBody({ ruledAt: '2026-11-21', confirmedAt: '2026-11-29', words })).toBe(body);
    for (const b of [body, body.replace(/\n/g, '\r\n')]) expect(verifyExitContinueRuling(issue({ body: b }), { repo: WE })).toEqual(ruling);
    expect(verifyStandingRuling(issue(), { repo: WE }).ok).toBe(false);
    expect(buildExitContinueRulingBody({ words: '<unsafe>', ruledAt: '2026-11-21', confirmedAt: '2026-11-29' })).toContain('&lt;unsafe&gt;');
    expect(pickExitContinueRuling([issue(), issue({ number: 9001 })], { repo: WE }).id).toBe(`${WE}#9001`);
  });
  it.each([
    { body: body.replace('"maxPerPr":1', '"maxPerPr":2') },
    { body: body.replace('["web-everything/web-everything"]', '["web-everything/web-everything","other/repo"]') },
    { body: body.replace(',"confirmerExclusion":"role"', '') },
    { body: body.replace('"by":1', '"by":2') },
    { body: body + '\n<!-- standing-ruling: {} -->' },
    { lastEditedAt: '2026-12-05', editor: { login: 'outsider' } }, { state: 'CLOSED' }, { author: { login: 'outsider' } },
    { body: buildStandingRulingBody({ repos: [WE], ruledAt: '2026-10-19', confirmedAt: '2026-10-20', words: 'card only' }) },
  ])('refuses widened or untrusted issue %j', over => expect(verifyExitContinueRuling(issue(over), { repo: WE }).ok).toBe(false));
  it('refuses any other repo without reading it', () => {
    expect(verifyExitContinueRuling(issue(), { repo: 'plateauapp/plateau-app' }).ok).toBe(false);
    const readIssues = vi.fn();
    expect(readExitContinueRuling('plateauapp/plateau-app', { readIssues })).toBeNull();
    expect(readIssues).not.toHaveBeenCalled();
    expect(readExitContinueRuling(WE, { readIssues: () => [issue()] })).toEqual(ruling);
  });
});

describe('append-only ledger identity and exact words', () => {
  it('keeps Unicode, multiline text and trailing spaces and hashes the UTF-8 bytes', () => {
    const l = ledger();
    expect(l.ok).toBe(true);
    expect(l.authoritative).toMatchObject({ index: 0, key: 'review.loop.exit.pr12', setAt: TIME, value, kind: 'continue', head: H, repo: WE,
      valueSha256: createHash('sha256').update(Buffer.from(value, 'utf8')).digest('hex') });
    expect(l.firstGrantable).toBe(l.rows[0]);
  });
  it('matches lowercase, PR<N> and .final only, with indexes among nonempty lines', () => {
    const l = ledger(['', '{}', line(), line(value, TIME, 'review.loop.exit.PR12.final'), line(value, TIME, 'review.loop.exit.pr12.foo'), line(value, TIME, 'review.loop.exit.pr123')].join('\n'));
    expect(l.rows.map(r => r.index)).toEqual([1, 2]);
    expect(l.authoritative).toBe(l.rows[1]);
  });
  it('duplicate rows at different indexes are distinct identities; replay of the same indexed row is one identity', () => {
    const l = ledger(`${line()}\n${line()}`);
    expect(l.rows.map(({ index, setAt, valueSha256 }) => ({ index, setAt, valueSha256 }))).toEqual([
      { index: 0, setAt: TIME, valueSha256: l.rows[0].valueSha256 }, { index: 1, setAt: TIME, valueSha256: l.rows[0].valueSha256 },
    ]);
    expect(ledger().rows[0]).toEqual(ledger().rows[0]);
  });
  it.each(['', `head=${H} head=${H}`, `head=${'a'.repeat(39)}`, `head=${'a'.repeat(41)}`, `head=${H}x`, `xhead=${H}`, `head=${H.toUpperCase()}`])('invalid or repeated head token gives null: %s', tokens => {
    expect(ledger(line(`CONTINUE ${tokens} repo=${WE}`)).authoritative.head).toBeNull();
  });
  it.each(['', `repo=${WE} repo=${WE}`, 'repo=bad', `xrepo=${WE}`])('invalid or repeated repo token gives null: %s', tokens => {
    expect(ledger(line(`CONTINUE head=${H} ${tokens}`)).authoritative.repo).toBeNull();
  });
  it('fails closed on malformed rows for this PR and skips malformed other PRs', () => {
    for (const text of ['{"key":"review.loop.exit.pr12"', '{"key":"review.loop.exit.PR12.final"', line(null), line(value, null)]) expect(ledger(text).ok).toBe(false);
    expect(ledger('{"key":"review.loop.exit.pr123"').ok).toBe(true);
    expect(ledger(line(value, 'invalid')).firstGrantable).toBeNull();
  });
  it('resolves a repeated Eastern hour to the earlier instant and refuses nonexistent dates', () => {
    expect(grants.exitContinueRowTime('2026-11-01 01:30 ET')).toBe('2026-11-01T05:30:00.000Z');
    for (const t of ['2026-03-08 02:30 ET', '2026-02-30 10:00 ET', 'invalid']) expect(grants.exitContinueRowTime(t)).toBeNull();
  });
});

describe('two read-time locks and the lifetime anchor', () => {
  it('counts one delegated grant anchored to the first ledger row, with exact reason round-trip', () => {
    const { record, comment, scope } = fixture();
    expect(JSON.parse(/^<!-- round-extension: (.+) -->$/m.exec(comment.body)[1]).reason).toBe(value);
    expect(comment.body).toContain(`Delegated exit ruling (${TIME}) under standing ruling ${ruling.id}`);
    expect(grants.roundExtensionGrants([comment], { repo: WE, pr: N, standingRuling: scope })).toEqual([
      { index: 0, by: 1, at: record.at, standingRuling: ruling.id, head: H },
    ]);
  });
  it('anchors a repost before intervening comments created after the ledger time', () => {
    const f = fixture();
    const comments = [
      { createdAt: '2026-12-05T14:00:00Z', body: 'Earlier round' },
      { createdAt: '2026-12-05T15:30:00Z', body: 'Later round' },
      { ...f.comment, id: 'IC_2', createdAt: '2026-12-05T18:00:00Z' },
    ];
    expect(grants.roundExtensionGrants(comments, { repo: WE, pr: N, standingRuling: f.scope })).toEqual([
      { index: 1, by: 1, at: f.record.at, standingRuling: ruling.id, head: H },
    ]);
  });
  it.each([
    ['missing', {}], ['unparseable', { createdAt: 'invalid' }],
    ['non-string', { createdAt: 1764946800000 }],
  ])('stops the returned index at the first %s timestamp', (_kind, timestamp) => {
    const f = fixture();
    const comments = [
      { createdAt: '2026-12-05T14:00:00Z', body: 'Earlier round' },
      { ...timestamp, body: 'Unknown round time' },
      { createdAt: '2026-12-05T14:30:00Z', body: 'Cannot skip the unknown timestamp' },
      { ...f.comment, id: 'IC_2', createdAt: '2026-12-05T18:00:00Z' },
    ];
    expect(grants.roundExtensionGrants(comments, { repo: WE, pr: N, standingRuling: f.scope })).toEqual([
      { index: 1, by: 1, at: f.record.at, standingRuling: ruling.id, head: H },
    ]);
  });
  it('returns index zero when the first thread comment has an unknown timestamp', () => {
    const f = fixture();
    const comments = [{ body: 'Undated first comment' }, f.comment];
    expect(grants.roundExtensionGrants(comments, { repo: WE, pr: N, standingRuling: f.scope })).toEqual([
      { index: 0, by: 1, at: f.record.at, standingRuling: ruling.id, head: H },
    ]);
  });
  it.each([
    { createdAt: '2026-12-05T15:00:00.000Z' }, { created_at: '2026-12-05T15:00:00Z' },
  ])('includes a timestamp equal to exitAt in the returned index: %j', timestamp => {
    const f = fixture();
    const comments = [
      { createdAt: '2026-12-05T14:00:00Z', body: 'Earlier round' },
      { ...timestamp, body: 'Round at the ledger instant' },
      { createdAt: '2026-12-05T15:01:00Z', body: 'Later round' },
      { ...f.comment, id: 'IC_2', createdAt: '2026-12-05T18:00:00Z' },
    ];
    expect(grants.roundExtensionGrants(comments, { repo: WE, pr: N, standingRuling: f.scope })).toEqual([
      { index: 2, by: 1, at: f.record.at, standingRuling: ruling.id, head: H },
    ]);
  });
  it.each(['no scope', 'wrong ruling', 'edited', 'operator lookalike', 'unproven head', 'row head', 'hash', 'missing row', 'reason', 'foreign repo', 'missing repo', 'invalid time'])('refuses %s', why => {
    const f = fixture();
    if (why === 'no scope') f.scope = null;
    if (why === 'wrong ruling') f.record.standingRuling += '1';
    if (why === 'edited') f.scope.exitContinue.uneditedComments = [];
    if (why === 'operator lookalike') f.comment.author.login = 'chalbert';
    if (why === 'unproven head') f.scope.exitContinue.headsOfPr = [];
    if (why === 'row head') f.scope.exitContinue.ledger.rows[0].head = 'b'.repeat(40);
    if (why === 'hash') f.record.exitRuling.valueSha256 = 'f'.repeat(64);
    if (why === 'missing row') f.scope.exitContinue.ledger = ledger('');
    if (why === 'reason') f.record.reason += 'x';
    if (why === 'foreign repo') f.scope.exitContinue.ledger = ledger(line(value.replace(WE, 'plateauapp/plateau-app')));
    if (why === 'missing repo') f.scope.exitContinue.ledger = ledger(line(value.replace(`repo=${WE}`, '')));
    if (why === 'invalid time') f.comment.createdAt = 'invalid';
    f.comment.body = grants.buildRoundExtensionComment(f.record);
    expect(count([f.comment], f.scope)).toBe(0);
  });
  it('later other revokes whatever its repo; later CONTINUE does not', () => {
    const f = fixture();
    f.scope.exitContinue.ledger = ledger(`${line()}\n${line('ABANDON repo=other/repo')}`);
    expect(count([f.comment], f.scope)).toBe(0);
    f.scope.exitContinue.ledger = ledger(`${line()}\n${line()}`);
    expect(count([f.comment], f.scope)).toBe(1);
  });
  it('record citing a later CONTINUE row: 0; three revoke/re-grant cycles never reopen admission', () => {
    const f = fixture();
    let text = line();
    for (let cycle = 0; cycle < 3; cycle++) {
      text += `\n${line('ABANDON')}\n${line()}`;
      f.scope.exitContinue.ledger = ledger(text);
      const later = { ...f.record, exitRuling: { ...f.record.exitRuling, index: 2 + cycle * 2 } };
      expect(count([f.comment, { ...f.comment, id: 'IC_2', body: grants.buildRoundExtensionComment(later) }], f.scope)).toBe(0);
      expect(count([{ ...f.comment, body: grants.buildRoundExtensionComment(later) }], f.scope)).toBe(0);
    }
  });
  it.each(['marker removed from first record', '"exitRuling" key removed from first record', 'first record deleted after the round was spent, record reposted'])('%s: total stays 1, anchor unchanged', kind => {
    const f = fixture();
    const first = { ...f.comment, body: kind.startsWith('marker') ? f.comment.body.replace(grants.ROUND_EXTENSION_MARKER, 'edited') : f.comment.body.replaceAll('"exitRuling"', '"removed"') };
    const repost = { ...f.comment, id: 'IC_2', createdAt: '2026-12-05T18:00:00Z' };
    const comments = kind.startsWith('first') ? [repost] : [first, repost];
    expect(count(comments, f.scope)).toBe(1);
    expect(grants.roundExtensionGrants(comments, { repo: WE, pr: N, standingRuling: f.scope })[0].at).toBe('2026-12-05T15:00:00.000Z');
  });
  it('first invalid record blocks later records including another ruling id; concurrent identical records count once', () => {
    const f = fixture();
    expect(count([f.comment, { ...f.comment, id: 'IC_2' }], f.scope)).toBe(1);
    f.scope.exitContinue.uneditedComments = ['IC_2'];
    expect(count([f.comment, { ...f.comment, id: 'IC_2' }], f.scope)).toBe(0);
    f.scope.exitContinue.ruling = { ...ruling, id: `${WE}#9001` };
    expect(count([f.comment, { ...f.comment, id: 'IC_2', body: grants.buildRoundExtensionComment({ ...f.record, standingRuling: `${WE}#9001` }) }], f.scope)).toBe(0);
  });
  it.each(['2026-12-06T16:00:00Z', '2026-12-05T14:54:59Z'])('outside the row posting window gives zero: %s', createdAt => {
    const f = fixture(); expect(count([{ ...f.comment, createdAt }], f.scope)).toBe(0);
  });
  it('same PR and shared commit cannot transfer authority across repos', () => {
    const f = fixture();
    expect(count([f.comment], f.scope, 'plateauapp/plateau-app')).toBe(0);
    for (const repoToken of ['repo=plateauapp/plateau-app', '']) {
      f.scope.exitContinue.ledger = ledger(line(value.replace(`repo=${WE}`, repoToken)));
      for (const repo of [WE, 'plateauapp/plateau-app']) expect(count([f.comment], f.scope, repo)).toBe(0);
    }
  });
  it('shares the ten ceiling in both thread orders and separates unverified kind counts and episodes', () => {
    const f = fixture();
    const manual = { author: { login: 'chalbert' }, body: grants.buildRoundExtensionComment({ repo: WE, pr: N, by: 5, actor: 'chalbert', channel: 'console', reason: 'r', at: '2026-12-05T15:00:00Z' }) };
    for (const comments of [[manual, manual, f.comment], [f.comment, manual, manual]]) expect(count(comments, f.scope)).toBe(10);
    expect(grants.countStandingRulingGrantRecords([f.comment], { repo: WE, pr: N, kind: 'card-only' })).toBe(0);
    expect(grants.countStandingRulingGrantRecords([f.comment], { repo: WE, pr: N, kind: 'exit-continue' })).toBe(1);
    expect(grants.standingRulingGrantEpisodes([f.comment], { repo: WE, pr: N, kind: 'card-only' }).episodes).toEqual([]);
    const broken = { ...f.comment, body: `${grants.ROUND_EXTENSION_MARKER}\n"exitRuling" broken` };
    expect(grants.exitContinueGrantRecords([broken, f.comment], { repo: WE, pr: N })).toEqual([broken, f.comment]);
  });
});

describe('scope preserves old consumers and adds optional exit readers', () => {
  it('provides all four return shapes and keeps the existing three-reader card-only bytes', () => {
    const f = fixture();
    const card = { id: `${WE}#5751`, author: 'chalbert', by: 1, maxPerPr: 3, repos: [WE] };
    const cardComment = { ...f.comment, body: grants.buildRoundExtensionComment({ ...f.record, delegate: undefined, exitRuling: undefined, standingRuling: card.id }) };
    const deps = { readRuling: () => card, cardOnly: () => true, unedited: () => ['IC_1'],
      readExitRuling: () => ruling, readLedger: () => ledger(), belongs: () => true };
    const pr = { number: N, headRefOid: H, comments: [cardComment] };
    const before = standingRulingScope({ repo: WE, pr }, { readRuling: deps.readRuling, cardOnly: deps.cardOnly, unedited: deps.unedited });
    expect(before).toEqual({ ...card, cardOnlyHeads: { [H]: true }, uneditedComments: ['IC_1'] });
    expect(standingRulingScope({ repo: WE, pr: { ...pr, comments: [] } }, deps)).toBeNull();
    expect(standingRulingScope({ repo: WE, pr }, deps)).toEqual(before);
    f.scope.exitContinue.uneditedComments = ['IC_1'];
    const only = standingRulingScope({ repo: WE, pr: { ...pr, comments: [f.comment] } }, { ...deps, readRuling: () => null });
    expect(only).toEqual(f.scope);
    expect(standingRulingScope({ repo: WE, pr: { ...pr, comments: [cardComment, f.comment] } }, deps)).toEqual({ ...before, ...f.scope });
    const scope = vi.fn(() => f.scope);
    expect(enrichPrsWithStandingRulingGrants([{ ...pr, comments: [f.comment] }], { repo: WE, readRuling: () => null, scope })[0].standingRuling).toBe(f.scope);
  });
  it('any failed exit read holds exit authority and never falls through to a grant', () => {
    const f = fixture(), pr = { number: N, headRefOid: H, comments: [f.comment] };
    const deps = { readRuling: () => null, unedited: () => ['IC_1'], readExitRuling: () => ruling, readLedger: () => ledger(), belongs: () => true };
    for (const key of ['readExitRuling', 'readLedger', 'belongs', 'unedited']) {
      expect(standingRulingScope({ repo: WE, pr }, { ...deps, [key]: () => { throw new Error(`${key} unreadable`); }, log: () => {} })).toBeNull();
    }
    expect(standingRulingScope({ repo: WE, pr }, { ...deps, readLedger: () => ({ ok: false, why: 'malformed' }) })).toBeNull();
    const readExitRuling = vi.fn();
    expect(standingRulingScope({ repo: 'plateauapp/plateau-app', pr }, { ...deps, readExitRuling })).toBeNull();
    expect(readExitRuling).not.toHaveBeenCalled();
  });
});
