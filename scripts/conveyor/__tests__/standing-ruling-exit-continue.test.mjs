/**
 * Exit credit fixtures use only injected IO and fixed GitHub times.
 * @repo-scanning-test scope=files
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import ts from 'typescript';
import { scopedScanFiles } from '../../lib/repo-scan-tests.mjs';
import copiedGrantSource from '../round-extension-mark.mjs?raw';
vi.mock('../../lib/gh-throttle.mjs', async original => ({ ...await original(), execFileSyncThrottled: vi.fn(() => { throw new Error('unexpected host IO'); }) }));
import { execFileSyncThrottled } from '../../lib/gh-throttle.mjs';
import {
  buildRoundExtensionComment, ROUND_EXTENSION_MARKER, roundExtensionGrants,
  exitContinueGrantRecords, countStandingRulingGrantRecords, standingRulingGrantEpisodes,
} from '../round-extension-mark.mjs';
import { buildExitContinueRulingBody, exitContinueLedger, exitContinueGrantableAt } from '../standing-ruling-mark.mjs';
import {
  readExitContinueRuling, readHeadAtPost, readForcePushes, standingRulingScope, enrichPrsWithStandingRulingGrants,
} from '../standing-ruling-io.mjs';
import { gateRoundGrants } from '../../lib/red-team-gate.mjs';

const REPO = 'web-everything/web-everything', PR = 42;
const H1 = 'a'.repeat(40), H2 = 'b'.repeat(40), H3 = 'c'.repeat(40), ZERO = '0'.repeat(40);
const ROW_TIME = '2026-12-05 10:00 ET', C = '2026-12-05T15:02:00Z';
const NOW = Date.parse('2026-12-05T16:00:00Z');
const ruling = { id: `${REPO}#6000`, author: 'chalbert' };
const sourceRow = (over = {}) => ({ key: 'review.loop.exit.pr42', setAt: ROW_TIME,
  new: { value: `CONTINUE head=${H1} repo=${REPO} é\nverbatim <exitRuling>` }, ...over });
const text = (rows = [sourceRow()]) => rows.map(r => JSON.stringify(r)).join('\n');
const ledger = (rows) => exitContinueLedger(text(rows), { pr: PR });
const record = (over = {}) => {
  const row = ledger().firstGrantable;
  return { repo: REPO, pr: PR, by: 1, actor: ruling.author, channel: 'delegated-exit-ruling', reason: row.value,
    at: C, standingRuling: ruling.id, head: H1, delegate: 'orchestrator',
    exitRuling: { index: row.index, setAt: row.setAt, valueSha256: row.valueSha256 },
    episode: `${REPO}#${PR}@${H1}:exit:${row.setAt}:${row.valueSha256}`, ...over };
};
const comment = (over = {}, fields = {}) => ({ id: 'IC_exit', author: { login: 'web-everything[bot]' }, createdAt: C,
  body: buildRoundExtensionComment(record(over)), ...fields });
const exitScope = (over = {}, rows) => {
  const parsed = ledger(rows);
  return { exitContinue: { ruling, ledger: parsed, uneditedComments: ['IC_exit'], headsOfPr: { [H1]: true },
    headAtPost: H1, grantableAt: exitContinueGrantableAt(parsed, { createdAt: C }), ...over } };
};
const grants = (comments = [comment()], scope = exitScope(), repo = REPO) => roundExtensionGrants(comments, { repo, pr: PR, standingRuling: scope });
const total = (...args) => grants(...args).reduce((n, g) => n + g.by, 0);
const filler = (createdAt, body = 'spent round') => ({ createdAt, body });
const op = (by = 1, reason = 'operator') => ({ author: { login: 'chalbert' }, createdAt: C,
  body: buildRoundExtensionComment({ repo: REPO, pr: PR, by, actor: 'chalbert', channel: 'chat', reason, at: C }) });
const cardScope = { id: `${REPO}#5751`, author: 'chalbert', by: 1, maxPerPr: 3, repos: [REPO],
  uneditedComments: ['IC_card1', 'IC_card2', 'IC_card3'], cardOnlyHeads: { [H1]: true } };
const card = (n = 1) => ({ id: `IC_card${n}`, author: { login: 'web-everything[bot]' }, createdAt: C,
  body: buildRoundExtensionComment({ ...record(), standingRuling: cardScope.id, episode: `${REPO}#42@${H1}:fix:${n}/10`,
    delegate: undefined, exitRuling: undefined, reason: 'quotes "exitRuling" and Delegated exit ruling (' }) });
const activity = (over = {}) => ({ activity_type: 'push', before: H2, after: H1, timestamp: '2026-12-05T15:00:00Z', ...over });
const meta = (over = {}) => ({ isCrossRepository: false, headRefName: 'lane/fixture', headRefOid: H1, ...over });
const head = (entries = [activity()], extra = {}, input = {}) => readHeadAtPost({ repo: REPO, pr: PR, createdAt: C, ...input }, {
  readPrMeta: () => meta(), readActivity: () => entries, belongs: () => true, now: () => NOW, log: () => {}, ...extra,
});
const io = (over = {}) => ({ readRuling: () => null, cardOnly: () => false, unedited: () => ['IC_exit'],
  readExitRuling: () => ruling, readLedger: () => text(), readPrMeta: () => meta(),
  readActivity: () => [activity()], belongs: () => true, readForcePushes: () => [], now: () => NOW, log: () => {}, ...over });
const scope = (opts = {}, pr = {}) => standingRulingScope({ repo: REPO, pr: { number: PR, headRefOid: H1, comments: [comment()], ...pr } }, io(opts));
const roots = [];
const fixtureRoot = () => { const root = mkdtempSync(join(tmpdir(), 'exit-credit-')); roots.push(root); return root; };
afterEach(() => { vi.restoreAllMocks(); for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

describe('structural records and first-slot lifetime', () => {
  it('builds the delegated header and preserves reason bytes through JSON escaping', () => {
    const body = comment().body;
    expect(body.split('\n')[2]).toBe(`Delegated exit ruling (${ROW_TIME}) under standing ruling ${ruling.id} (operator @chalbert) granted +1 auto-repair round via delegated-exit-ruling`);
    expect(JSON.parse(body.match(/^<!-- round-extension: (.+) -->$/m)[1]).reason).toBe(record().reason);
    expect(body).not.toContain('<exitRuling>');
  });
  it('finds only automation-authored exit records in thread order', () => {
    const first = comment(), second = comment({}, { id: 'second' });
    expect(exitContinueGrantRecords([card(), first, op(), second], { repo: REPO, pr: PR }).map(g => g.index)).toEqual([1, 3]);
    expect(exitContinueGrantRecords([{ ...first, author: { login: 'chalbert' } }], { repo: REPO, pr: PR })).toEqual([]);
  });
  it('operator grant whose reason quotes "exitRuling" is credited as on main', () => expect(total([op(2, '"exitRuling"')])).toBe(2));
  it('card-only records whose reason quotes "exitRuling" count as card-only, as on main', () => {
    const comments = [card(1), card(2), card(3)];
    expect(countStandingRulingGrantRecords(comments, { repo: REPO, pr: PR, kind: 'card-only' })).toBe(3);
    expect(standingRulingGrantEpisodes(comments, { repo: REPO, pr: PR, kind: 'card-only' })).toEqual({ episodes: comments.map((_, i) => `${REPO}#42@${H1}:fix:${i + 1}/10`), unrecoverable: 0 });
    expect(exitContinueGrantRecords(comments, { repo: REPO, pr: PR })).toEqual([]);
  });
  it('quoted word never lifts the hard cap or makes a delegated grant', () => {
    expect(total(Array.from({ length: 11 }, () => op(1, '"exitRuling"')))).toBe(10);
    expect(exitContinueGrantRecords([op(1, 'exitRuling')], { repo: REPO, pr: PR })).toEqual([]);
  });
  it.each(['card-only', 'exit-continue', 'all'])('filters records and episodes by kind %s', kind => {
    const comments = [comment(), card()];
    expect(countStandingRulingGrantRecords(comments, { repo: REPO, pr: PR, kind })).toBe(kind === 'all' ? 2 : 1);
    expect(standingRulingGrantEpisodes(comments, { repo: REPO, pr: PR, kind }).episodes).toHaveLength(kind === 'all' ? 2 : 1);
  });
  it.each([
    ['unparseable JSON', c => ({ ...c, body: c.body.replace(/<!-- round-extension: .+ -->/, '<!-- round-extension: broken -->') })],
    ['two JSON records', c => ({ ...c, body: c.body + '\n<!-- round-extension: {} -->' })],
    ['edited first record', c => ({ ...c, id: 'edited' })],
    ['invalid first record', () => comment({ delegate: 'worker' })],
  ])('%s still consumes the first slot forever', (_name, change) => {
    expect(total([change(comment()), comment()])).toBe(0);
  });
  it('two concurrent identical records: 1', () => expect(total([comment(), comment()])).toBe(1));
  it('a second record under another ruling id: 0', () => expect(total([comment({ standingRuling: 'old' }), comment()])).toBe(0));
  it('a later other row revokes whatever its repo; later CONTINUE does not', () => {
    const later = sourceRow({ setAt: '2026-12-05 10:10 ET', new: { value: `PARK repo=plateauapp/plateau-app` } });
    expect(total([comment()], exitScope({}, [sourceRow(), later]))).toBe(0);
    expect(total([comment()], exitScope({}, [sourceRow(), sourceRow({ setAt: later.setAt })]))).toBe(1);
  });
  it('first grant, ABANDON, new CONTINUE and second record: 0, through three cycles', () => {
    const rows = [sourceRow()];
    for (let i = 1; i <= 3; i++) {
      rows.push(sourceRow({ setAt: `2026-12-05 10:${i}0 ET`, new: { value: 'ABANDON' } }), sourceRow({ setAt: `2026-12-05 10:${i}1 ET` }));
      expect(total([comment(), comment()], exitScope({}, rows))).toBe(0);
    }
  });
});

describe('every exit reader lock', () => {
  it('counts a fully verified record', () => expect(total()).toBe(1));
  it('scope-free judge reader credits no exit-continue grant or anchor', () => expect(gateRoundGrants([comment()], PR, REPO, null)).toEqual([]));
  it.each([
    ['wrong ruling id', { standingRuling: `${REPO}#1` }], ['delegate worker', { delegate: 'worker' }],
    ['delegate missing', { delegate: undefined }], ['actor not ruling author', { actor: 'other' }],
    ['by 2', { by: 2 }], ['by 0', { by: 0 }], ['wrong PR', { pr: PR + 1 }],
    ['reason one character different', { reason: record().reason + '!' }],
    ['row hash mismatch', { exitRuling: { ...record().exitRuling, valueSha256: '0'.repeat(64) } }],
    ['episode different head', { episode: record().episode.replace(H1, H2) }],
    ['episode different setAt', { episode: record().episode.replace(ROW_TIME, 'other') }],
    ['episode different hash', { episode: record().episode + '0' }],
    ['episode without exit', { episode: record().episode.replace(':exit:', ':fix:') }],
    ['record cites later CONTINUE', { exitRuling: { ...record().exitRuling, index: 1 } }],
  ])('%s: 0', (_name, over) => expect(total([comment(over)])).toBe(0));
  it.each([
    ['no scope', null], ['no exit scope', {}], ['edited comment', exitScope({ uneditedComments: [] })],
    ['node id absent', exitScope({ uneditedComments: ['different'] })],
    ['head outside PR', exitScope({ headsOfPr: { [H2]: true } })],
    ['headAtPost null', exitScope({ headAtPost: null })], ['headAtPost differs', exitScope({ headAtPost: H2 })],
    ['missing row', exitScope({ ledger: ledger([]) })],
    ['row head differs', exitScope({}, [sourceRow({ new: { value: `CONTINUE head=${H2} repo=${REPO}` } })])],
    ['T2 refused', exitScope({ grantableAt: { ok: false, why: 'another row' } })],
  ])('%s: 0', (_name, value) => expect(total([comment()], value)).toBe(0));
  it('an operator lookalike cannot grant', () => expect(total([comment({}, { author: { login: 'chalbert-lookalike' } })])).toBe(0));
  it.each([
    ['row time - 5 min', '2026-12-05T14:55:00Z', 1],
    ['row time - 5 min - 1s', '2026-12-05T14:54:59Z', 0],
    ['row time + 24h', '2026-12-06T15:00:00Z', 1],
    ['row time + 24h + 1s', '2026-12-06T15:00:01Z', 0],
    ['25h after row', '2026-12-06T16:00:00Z', 0], ['invalid createdAt', 'unknown', 0],
  ])('%s', (_name, createdAt, expected) => expect(total([comment({}, { createdAt })])).toBe(expected));
  it.each(['plateauapp/plateau-app', undefined])('ledger repo %s gives no credit', repo => {
    const rows = [sourceRow({ new: { value: `CONTINUE head=${H1}${repo ? ` repo=${repo}` : ''}` } })];
    expect(total([comment()], exitScope({}, rows))).toBe(0);
  });
  it('WE row on another repo gives no credit even for a shared head and PR number', () => expect(total([comment({ repo: 'plateauapp/plateau-app' })], exitScope(), 'plateauapp/plateau-app')).toBe(0));
});

describe('T3 prefix and stable gate identity', () => {
  it.each([
    ['exact cutoff is outside prefix', ['2026-12-05T14:54:59Z', '2026-12-05T14:55:00Z'], 1],
    ['one second before cutoff is inside', ['2026-12-05T14:54:59Z'], 1],
    ['first out-of-order position wins', ['2026-12-05T15:01:00Z', '2026-12-05T14:00:00Z'], 0],
    ['no time at cutoff uses record index', ['2026-12-05T14:00:00Z', '2026-12-05T14:01:00Z'], 2],
  ])('%s', (_name, times, expected) => {
    const comments = [...times.map(t => filler(t)), comment()];
    expect(grants(comments)[0]).toMatchObject({ index: times.length, anchorIndex: expected, at: '2026-12-05T14:55:00.000Z' });
  });
  it.each([
    ['missing createdAt', {}], ['unparseable createdAt', { createdAt: '?' }],
    ['different createdAt and created_at', { createdAt: C, created_at: '2026-12-05T15:03:00Z' }],
  ])('%s before record: 0', (_name, c) => expect(total([c, comment()])).toBe(0));
  it('REST-only times and node ids work', () => {
    expect(grants([{ created_at: '2026-12-05T14:00:00Z' }, comment({}, { id: 123, node_id: 'IC_exit', createdAt: undefined, created_at: C })])[0])
      .toMatchObject({ index: 1, anchorIndex: 1 });
  });
  it('invalid timestamp after the cutoff still refuses instead of guessing a prefix', () => expect(total([filler(C), {}, comment()])).toBe(0));
  it('editing an intermediate body leaves gate id unchanged; record index remains its own', () => {
    const comments = [filler('2026-12-05T14:00:00Z'), filler(C), comment()];
    const before = gateRoundGrants(comments, PR, REPO, exitScope());
    expect(before[0]).toMatchObject({ index: 2, anchorIndex: 1 });
    comments[1].body = 'changed';
    expect(gateRoundGrants(comments, PR, REPO, exitScope())[0].id).toBe(before[0].id);
  });
  it.each(['marker', 'deleted'])('%s removed from first record and reposted: one credit, same anchor', kind => {
    const c = comment();
    if (kind === 'marker') c.body = c.body.replace(ROUND_EXTENSION_MARKER, 'removed');
    const comments = [filler('2026-12-05T14:00:00Z'), ...(kind === 'deleted' ? [] : [c]), filler(C), comment()];
    expect(total(comments)).toBe(1);
    expect(grants(comments)[0].anchorIndex).toBe(1);
    expect(grants(comments)[0].anchorIndex).toBeLessThanOrEqual(grants(comments)[0].index);
  });
  it('exitRuling key removed: invalid first record blocks; after deletion a repost retains the same anchor', () => {
    const c = comment();
    c.body = c.body.replace(/,"exitRuling":\{[^}]+\}/, '');
    const prefix = [filler('2026-12-05T14:00:00Z')];
    expect(total([...prefix, c, filler(C), comment()])).toBe(0);
    const reposted = [...prefix, filler(C), comment()];
    expect(total(reposted)).toBe(1);
    expect(grants(reposted)[0]).toMatchObject({ index: 2, anchorIndex: 1 });
  });
});

describe('S5 ceiling: non-exit grants have precedence', () => {
  it.each([
    ['exit then 10 operator (by 1)', [1,1,1,1,1,1,1,1,1,1], true, 0],
    ['10 operator then exit', [1,1,1,1,1,1,1,1,1,1], false, 0],
    ['exit then 9 operator', [1,1,1,1,1,1,1,1,1], true, 1],
    ['9 operator then exit', [1,1,1,1,1,1,1,1,1], false, 1],
    ['operator by 5, by 5, then exit', [5,5], false, 0],
    ['exit then operator by 5, by 5', [5,5], true, 0],
  ])('%s', (_name, amounts, first, exit) => {
    const operators = amounts.map(n => op(n));
    const comments = first ? [comment(), ...operators] : [...operators, comment()];
    const actual = grants(comments);
    expect(actual.filter(g => g.standingRuling).reduce((n,g) => n + g.by, 0)).toBe(exit);
    expect(actual.filter(g => !g.standingRuling)).toEqual(roundExtensionGrants(comments, { repo: REPO, pr: PR }));
    expect(total(comments)).toBe(10);
    expect(actual.map(g => g.index)).toEqual(actual.map(g => g.index).sort((a,b) => a-b));
  });
  it('exit, 9 operator, then 1 more operator: exit drops to 0, operators 10', () => {
    const comments = [comment(), ...Array.from({ length: 9 }, () => op())];
    expect(grants(comments)[0]).toHaveProperty('anchorIndex');
    comments.push(op());
    expect(grants(comments)).toEqual(roundExtensionGrants(comments, { repo: REPO, pr: PR }));
  });
  it.each([true, false])('card-only grants take precedence like operators, exit first=%s', first => {
    const others = [op(5), op(4), card()];
    const comments = first ? [comment(), ...others] : [...others, comment()];
    expect(grants(comments, { ...cardScope, ...exitScope() })).toEqual(roundExtensionGrants(comments, { repo: REPO, pr: PR, standingRuling: cardScope }));
  });
  it('exit dropped by precedence: operator gateRoundGrants ids unchanged', () => {
    const comments = [comment(), op(5), op(5)];
    expect(gateRoundGrants(comments, PR, REPO, exitScope())).toEqual(gateRoundGrants(comments, PR, REPO, null));
  });
});

describe('T1 GitHub activity head reconstruction', () => {
  it('head at C equals r.head after two later pushes: counts', () => {
    expect(head([activity({ before: H2, after: H3, timestamp: '2026-12-05T15:40:00Z' }),
      activity({ before: H1, after: H2, timestamp: '2026-12-05T15:30:00Z' }), activity()], { readPrMeta: () => meta({ headRefOid: H3 }) })).toEqual({ ok: true, head: H1 });
  });
  it('record posted after a push to H2 citing H1: 0', () => {
    const result = head([activity({ after: H2 })], { readPrMeta: () => meta({ headRefOid: H2 }) });
    expect(result).toEqual({ ok: true, head: H2 });
    expect(total([comment()], exitScope({ headAtPost: result.head }))).toBe(0);
  });
  it('force-push between C and now keeps the head at C', () => expect(head([
    activity({ activity_type: 'force_push', before: H1, after: H2, timestamp: '2026-12-05T15:30:00Z' }), activity(),
  ], { readPrMeta: () => meta({ headRefOid: H2 }) })).toEqual({ ok: true, head: H1 }));
  it.each([
    ['without timestamp', { timestamp: undefined }], ['unparseable timestamp', { timestamp: 'bad' }],
    ['bad before', { before: 'bad' }], ['bad after', { after: H2.slice(1) }],
    ['all-zero before on push', { before: ZERO }], ['unlisted activity type', { activity_type: 'branch_rename' }],
    ['branch deletion after C', { activity_type: 'branch_deletion', timestamp: '2026-12-05T15:03:00Z' }],
    ['branch deletion before C', { activity_type: 'branch_deletion' }],
    ['tie at C', { timestamp: C }], ['tie at C to the second', { timestamp: '2026-12-05T15:02:00.100Z' }],
    ['late activity live-head mismatch', { after: H2 }],
  ])('%s: unreadable', (_name, over) => expect(head([activity(over)])).toMatchObject({ ok: false, why: expect.any(String) }));
  it.each(['push', 'force_push', 'branch_creation', 'pr_merge', 'merge_queue_merge'])('allows %s', type => {
    expect(head([activity({ activity_type: type, ...(type === 'branch_creation' ? { before: ZERO } : {}) })])).toEqual({ ok: true, head: H1 });
  });
  it.each([
    ['cross-repository', { isCrossRepository: true }], ['missing isCrossRepository', { isCrossRepository: undefined }],
    ['missing headRefName', { headRefName: undefined }], ['blank headRefName', { headRefName: ' ' }],
    ['missing headRefOid', { headRefOid: undefined }], ['invalid headRefOid', { headRefOid: 'bad' }],
  ])('%s: unreadable, no activity call', (_name, over) => {
    const readActivity = vi.fn();
    expect(head(undefined, { readPrMeta: () => meta(over), readActivity })).toMatchObject({ ok: false });
    expect(readActivity).not.toHaveBeenCalled();
  });
  it('caller head differs from same-pass metadata: unreadable', () => expect(head(undefined, {}, { headRefOid: H2 })).toMatchObject({ ok: false }));
  it.each([
    ['activity throws', { readActivity: () => { throw new Error('403'); } }],
    ['non-200 response', { readActivity: () => ({ status: 403, body: [] }) }],
    ['non-JSON response', { readActivity: () => '<html>' }],
    ['belongs false', { belongs: () => false }], ['belongs throws', { belongs: () => { throw new Error('timeout'); } }],
    ['metadata throws', { readPrMeta: () => { throw new Error('timeout'); } }],
  ])('%s: unreadable', (_name, over) => expect(head(undefined, over)).toMatchObject({ ok: false, why: expect.any(String) }));
  it('broken chain: unreadable', () => expect(head([activity({ timestamp: '2026-12-05T15:30:00Z', before: H3 }), activity()])).toMatchObject({ ok: false }));
  it('out-of-order activity timestamps: unreadable', () => expect(head([activity(), activity({ timestamp: '2026-12-05T15:30:00Z' })])).toMatchObject({ ok: false }));
  it('each activity entry logs read time - timestamp; logging failure changes no result', () => {
    const log = vi.fn();
    expect(head(undefined, { log })).toEqual({ ok: true, head: H1 });
    expect(log).toHaveBeenCalledWith(expect.stringContaining('lagSeconds=3600'));
    expect(log.mock.calls[0][0]).toContain(H1);
    expect(log.mock.calls[0][0]).toContain('pr=42');
    expect(head(undefined, { log: () => { throw new Error('closed'); } })).toEqual({ ok: true, head: H1 });
  });
});

describe('S4 scope and T1a settle / force-push veto', () => {
  it('only exitContinue has no id and a parsed ledger', () => {
    const s = scope();
    expect(s).not.toHaveProperty('id');
    expect(s.exitContinue.ledger).toEqual(ledger());
    expect(total([comment()], s)).toBe(1);
  });
  it('neither kind returns null, with no new IO', () => {
    const readPrMeta = vi.fn();
    expect(scope({ readPrMeta }, { comments: [] })).toBeNull();
    expect(readPrMeta).not.toHaveBeenCalled();
  });
  it('card-only shape and call order stay identical with only the historical three seams', () => {
    const calls = [];
    const s = standingRulingScope({ repo: REPO, pr: { number: PR, headRefOid: H1, comments: [card()] } }, {
      readRuling: () => { calls.push('ruling'); return cardScope; },
      cardOnly: () => { calls.push('card'); return true; }, unedited: () => { calls.push('unedited'); return ['IC_card1']; },
    });
    expect(s).toEqual({ ...cardScope, uneditedComments: ['IC_card1'] });
    expect(calls).toEqual(['ruling', 'card', 'unedited']);
  });
  it('both scopes coexist; code current head gates only card-only', () => {
    const opts = { readRuling: () => cardScope, cardOnly: () => true, unedited: () => ['IC_exit', 'IC_card1'] };
    const comments = [card(), comment()];
    expect(scope(opts, { comments })).toMatchObject({ id: cardScope.id, exitContinue: { headAtPost: H1 } });
    expect(scope({ ...opts, cardOnly: () => false }, { comments })).not.toHaveProperty('id');
  });
  it.each([
    ['ruling read error', { readExitRuling: () => { throw new Error('403'); } }],
    ['no ruling', { readExitRuling: () => null }],
    ['ledger read error', { readLedger: () => { throw new Error('EACCES'); } }],
    ['ledger malformed', { readLedger: () => '{' }],
    ['hand-built ledger object', { readLedger: () => ledger() }],
    ['ledger ok:false', { readLedger: () => ({ ok: false }) }],
    ['unedited read error', { unedited: () => { throw new Error('timeout'); } }],
  ])('%s gives zero exit credit and a named log', (_name, opts) => {
    const log = vi.fn();
    expect(total([comment()], scope({ ...opts, log }))).toBe(0);
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/exit-continue.*(refus|unreadable|failed)/));
  });
  it('non-WE scope makes no exit ruling read', () => {
    const readExitRuling = vi.fn();
    expect(standingRulingScope({ repo: 'plateauapp/plateau-app', pr: { number: PR, comments: [comment()], headRefOid: H1 } }, io({ readExitRuling }))).toBeNull();
    expect(readExitRuling).not.toHaveBeenCalled();
  });
  it.each([
    ['before C+S', { now: () => Date.parse(C) + 15*60_000 - 1 }, null],
    ['at C+S', { now: () => Date.parse(C) + 15*60_000 }, H1],
    ['force push at lower window edge', { readForcePushes: () => ['2026-12-05T14:47:00Z'] }, null],
    ['force push at upper window edge', { readForcePushes: () => ['2026-12-05T15:17:00Z'] }, H1],
    ['ABA both entries late, force push in window', { readForcePushes: () => ['2026-12-05T15:01:00Z'] }, null],
    ['timeline unreadable', { readForcePushes: () => { throw new Error('403'); } }, null],
    ['timeline event missing created_at', { readForcePushes: () => [undefined] }, null],
  ])('%s', (_name, opts, expected) => expect(scope(opts).exitContinue.headAtPost).toBe(expected));
  it.each([[5,5], [4,15], ['x',15], [7.5,15], [30,30]])('settleMinutes %s uses %s', (value, expected) => {
    expect(scope({ settleMinutes: value, now: () => Date.parse(C) + expected*60_000 - 1 }).exitContinue.headAtPost).toBeNull();
    expect(scope({ settleMinutes: value, now: () => Date.parse(C) + expected*60_000 }).exitContinue.headAtPost).toBe(H1);
  });
  it('read before C+S makes zero head requests', () => {
    const readPrMeta = vi.fn(), readActivity = vi.fn(), belongs = vi.fn(), readForcePushes = vi.fn();
    expect(scope({ readPrMeta, readActivity, belongs, readForcePushes, now: () => Date.parse(C) }).exitContinue.headAtPost).toBeNull();
    for (const fn of [readPrMeta, readActivity, belongs, readForcePushes]) expect(fn).not.toHaveBeenCalled();
  });
  it('unreadable activity makes no belongs or timeline call; logs why', () => {
    const belongs = vi.fn(), readForcePushes = vi.fn(), log = vi.fn();
    const s = scope({ readActivity: () => { throw new Error('403'); }, belongs, readForcePushes, log });
    expect(s.exitContinue.headAtPost).toBeNull();
    expect(total([comment()], s)).toBe(0);
    expect(belongs).not.toHaveBeenCalled(); expect(readForcePushes).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('403'));
  });
  it('cross-repository stops after metadata', () => {
    const readPrMeta = vi.fn(() => meta({ isCrossRepository: true })), readActivity = vi.fn();
    expect(scope({ readPrMeta, readActivity }).exitContinue.headAtPost).toBeNull();
    expect(readPrMeta).toHaveBeenCalledTimes(1); expect(readActivity).not.toHaveBeenCalled();
  });
  it.each([
    ['another CONTINUE before post', [sourceRow(), sourceRow({ setAt: '2026-12-05 10:01 ET' })]],
    ['earlier PARK before firstGrantable', [sourceRow({ setAt: '2026-12-05 09:00 ET', new: { value: 'PARK' } }), sourceRow()]],
  ])('T2: %s gives zero', (_name, rows) => expect(total([comment()], scope({ readLedger: () => text(rows) }))).toBe(0));
  it('T2 another CONTINUE after post does not block', () => expect(total([comment()], scope({ readLedger: () => text([sourceRow(), sourceRow({ setAt: '2026-12-05 10:03 ET' })]) }))).toBe(1));
  it('readable pass 1 -> unreadable pass 0 -> next readable pass 1', () => {
    expect(total([comment()], scope())).toBe(1);
    expect(total([comment()], scope({ readActivity: () => { throw new Error('timeout'); } }))).toBe(0);
    expect(total([comment()], scope())).toBe(1);
  });
  it('exit ruling reads are WE-only and fail closed', () => {
    const readIssues = vi.fn(() => [{ number: 6000, state: 'OPEN', author: { login: 'chalbert' }, lastEditedAt: null,
      body: buildExitContinueRulingBody({ ruledAt: '2026-11-21', confirmedAt: '2026-11-29', words: 'fixture' }) }]);
    expect(readExitContinueRuling('we', { readIssues })).toMatchObject(ruling);
    readIssues.mockClear();
    expect(readExitContinueRuling('plateauapp/plateau-app', { readIssues })).toBeNull();
    expect(readIssues).not.toHaveBeenCalled();
    expect(readExitContinueRuling(REPO, { readIssues: () => { throw new Error('403'); }, log: () => {} })).toBeNull();
  });
  it.each(['reconcile list row', 'drain sparse row', 'gate sparse row'])('production %s reads its own metadata once', shape => {
    execFileSyncThrottled.mockImplementation((_file, args) => {
      if (args[0] === 'pr') return JSON.stringify(meta());
      if (args.some(a => a.includes('/activity?'))) return JSON.stringify([activity()]);
      if (args.some(a => a.includes('/pulls'))) return '42\n';
      if (args.some(a => a.includes('/timeline?'))) return '[]';
      throw new Error(`unexpected request ${args[0]}`);
    });
    execFileSyncThrottled.mockClear();
    const { readPrMeta, readActivity, belongs, readForcePushes, ...opts } = io();
    const pr = { number: PR, headRefOid: H1, comments: [comment()], ...(shape === 'reconcile list row' ? { headRefName: 'fixture', state: 'OPEN' } : {}) };
    const result = shape === 'reconcile list row'
      ? enrichPrsWithStandingRulingGrants([pr], { repo: REPO, readRuling: opts.readRuling, scope: input => standingRulingScope(input, opts) })[0].standingRuling
      : standingRulingScope({ repo: REPO, pr }, opts);
    expect(total([comment()], result)).toBe(1);
    expect(execFileSyncThrottled.mock.calls.filter(([,args]) => args[0] === 'pr')).toHaveLength(1);
    expect(execFileSyncThrottled).toHaveBeenCalledTimes(4);
    for (const [, , options] of execFileSyncThrottled.mock.calls) expect(options.throttle).toEqual({ personalRoute: false });
    execFileSyncThrottled.mockReset();
  });
  it('enrich runs the exit-only scope even without card-only cited heads', () => {
    const p = { number: PR, comments: [comment()] };
    const injectedScope = vi.fn(() => exitScope());
    expect(enrichPrsWithStandingRulingGrants([p], { repo: REPO, readRuling: () => null, scope: injectedScope })[0].standingRuling).toEqual(exitScope());
    expect(injectedScope).toHaveBeenCalledTimes(1);
  });
  it.each([
    ['null scope', () => null],
    ['unreadable scope', () => { throw new Error('403'); }],
  ])('a reused enriched PR loses stale exit credit after a %s read', (_name, readScope) => {
    const comments = [comment()], pr = { number: PR, headRefOid: H1, comments, standingRuling: exitScope() };
    const next = enrichPrsWithStandingRulingGrants([pr], { repo: REPO, readRuling: () => null, scope: readScope })[0];
    expect(total(comments, next.standingRuling ?? null)).toBe(0);
  });
});

describe('bounded default endpoint readers', () => {
  it('full pass makes 1 metadata + 3 activity + 1 belongs + 3 timeline calls', () => {
    const requests = [];
    execFileSyncThrottled.mockImplementation((_file, args) => {
      if (args[0] === 'pr') { requests.push('metadata'); return JSON.stringify(meta()); }
      const endpoint = args.find(arg => arg.startsWith('repos/'));
      if (endpoint.includes('/pulls')) { requests.push('belongs'); return '42'; }
      const page = Number(new URL('https://fixture.invalid/' + endpoint).searchParams.get('page'));
      if (endpoint.includes('/activity?')) {
        requests.push('activity');
        return JSON.stringify(Array.from({ length: page < 3 ? 100 : 1 }, (_, i) => activity({ before: H1,
          timestamp: new Date(Date.parse(C) + (((page-1)*100+i) < 200 ? 201_000 - ((page-1)*100+i)*1000 : -1000)).toISOString() })));
      }
      if (endpoint.includes('/timeline?')) { requests.push('timeline'); return JSON.stringify(Array.from({ length: page < 3 ? 100 : 1 }, () => ({ event: 'commented', created_at: C }))); }
      throw new Error('unexpected fixture request');
    });
    const { readPrMeta, readActivity, belongs, readForcePushes, ...opts } = io();
    const result = standingRulingScope({ repo: REPO, pr: { number: PR, headRefOid: H1, comments: [comment()] } }, opts);
    expect(total([comment()], result)).toBe(1);
    expect(requests).toEqual(['metadata', 'activity', 'activity', 'activity', 'belongs', 'timeline', 'timeline', 'timeline']);
    execFileSyncThrottled.mockReset();
  });
  it('malformed exit header still reserves ceiling room, but never card-only usage', () => {
    const broken = comment({}, { body: comment().body.replace(/<!-- round-extension: .+ -->/, '<!-- round-extension: broken -->') });
    expect(countStandingRulingGrantRecords([broken], { repo: REPO, pr: PR, kind: 'exit-continue' })).toBe(1);
    expect(countStandingRulingGrantRecords([broken], { repo: REPO, pr: PR, kind: 'card-only' })).toBe(0);
  });
  it('no pre-C entry within three pages refuses and never reads page four', () => {
    const gh = vi.fn((_file, args) => args[0] === 'pr' ? JSON.stringify(meta()) : JSON.stringify(Array.from({ length: 100 }, () => activity({ before: H1, timestamp: '2026-12-05T15:03:00Z' }))));
    execFileSyncThrottled.mockImplementation(gh);
    const result = readHeadAtPost({ repo: REPO, pr: PR, createdAt: C }, { now: () => NOW, log: () => {}, belongs: () => true });
    expect(result).toMatchObject({ ok: false });
    expect(gh.mock.calls.filter(([,args]) => args.some(a => a.includes('/activity?')))).toHaveLength(3);
    execFileSyncThrottled.mockReset();
  });
  it('timeline page cap refuses and never reads a fourth page', () => {
    const gh = vi.fn(() => JSON.stringify(Array.from({ length: 100 }, () => ({ event: 'commented', created_at: C }))));
    expect(() => readForcePushes({ repo: REPO, number: PR }, { gh })).toThrow(/cap/);
    expect(gh).toHaveBeenCalledTimes(3);
  });
  it('timeline returns only force pushes and refuses malformed event times', () => {
    expect(readForcePushes({ repo: REPO, number: PR }, { gh: () => JSON.stringify([{ event: 'commented', created_at: C }, { event: 'head_ref_force_pushed', created_at: C }]) })).toEqual([C]);
    expect(() => readForcePushes({ repo: REPO, number: PR }, { gh: () => JSON.stringify([{ event: 'head_ref_force_pushed' }]) })).toThrow();
  });
  it.each([
    ['committed', { event: 'committed', sha: H1, author: { name: 'Author', email: 'author@example.test', date: C },
      committer: { name: 'Committer', email: 'committer@example.test', date: C } }],
    ['reviewed', { event: 'reviewed', id: 123, user: { login: 'reviewer' }, state: 'approved', submitted_at: C }],
  ])('valid %s timeline events preserve force-push verification without created_at', (_name, event) => {
    const read = events => readForcePushes({ repo: REPO, number: PR }, { gh: () => JSON.stringify(events) });
    expect(read([event, { event: 'head_ref_force_pushed', created_at: C }])).toEqual([C]);
    expect(read([event])).toEqual([]);
    expect(total([comment()], scope({ readForcePushes: () => read([event]) }))).toBe(1);
    expect(total([comment()], scope({ readForcePushes: () => read([event, { event: 'head_ref_force_pushed', created_at: C }]) }))).toBe(0);
  });
  it.each([
    ['commented missing created_at', { event: 'commented' }],
    ['force push invalid created_at', { event: 'head_ref_force_pushed', created_at: 'invalid' }],
    ['reviewed missing submitted_at', { event: 'reviewed', created_at: C }],
    ['reviewed invalid submitted_at', { event: 'reviewed', submitted_at: 'invalid' }],
    ['committed missing author date', { event: 'committed', created_at: C, committer: { date: C } }],
    ['committed invalid committer date', { event: 'committed', author: { date: C }, committer: { date: 'invalid' } }],
    ['missing event type', { created_at: C }],
  ])('timeline %s refuses according to its timestamp schema', (_name, event) => {
    expect(() => readForcePushes({ repo: REPO, number: PR }, { gh: () => JSON.stringify([event]) })).toThrow();
  });
});

describe('frozen consumer seams carry an exit-only scope unchanged', () => {
  it('red-team-gate-apply io.readGrantScope -> liveResultGateState', async () => {
    const gate = await import('../../lib/red-team-gate.mjs');
    const apply = await import('../../operations/red-team-gate-apply.mjs');
    const s = exitScope(), comments = [comment()];
    const read = vi.spyOn(gate, 'liveResultGateState').mockReturnValue({ result: null });
    await apply.applyRedTeamGate({ repo: REPO, pr: PR, dryRun: true, cap: 5 }, {
      readPr: () => ({ headRefOid: H1, comments }), readGrantScope: () => s,
    });
    expect(read).toHaveBeenCalledWith(comments, PR, H1, REPO, s);
    expect(read.mock.calls[0][4]).toBe(s);
  });
  it('review-set-label redTeamRulingHeld -> redTeamRulingNeeded', async () => {
    const gate = await import('../../lib/red-team-gate.mjs');
    const labels = await import('../../review-set-label.mjs');
    const s = exitScope(), read = vi.spyOn(gate, 'redTeamRulingNeeded').mockReturnValue(null);
    expect(labels.redTeamRulingHeld({ repo: REPO, pr: PR, headSha: H1, comments: [comment()], labels: [], setting: {}, readGrantScope: () => s })).toBe(false);
    expect(read.mock.calls[0][2].standingRuling).toBe(s);
  });
  it('red-team-status-labels readGrantScope -> readRedTeamDisposition', async () => {
    const gate = await import('../../lib/red-team-gate.mjs');
    const labels = await import('../../lib/red-team-status-labels.mjs');
    const s = exitScope();
    vi.spyOn(gate, 'readRedTeamProbes').mockReturnValue({ value: { statusLabels: true } });
    const read = vi.spyOn(gate, 'readRedTeamDisposition').mockImplementation(() => { throw new Error('fixture reader reached'); });
    expect(() => labels.syncRedTeamStatusLabels({ repo: REPO, pr: PR, head: H1, env: {},
      provider: {}, recheckProvider: {}, live: { headRefOid: H1, labels: [] }, comments: [comment()], dryRun: true, readGrantScope: () => s }))
      .toThrow('fixture reader reached');
    expect(read.mock.calls[0][0].standingRuling).toBe(s);
  });
  it('red-team-gate-catchup readGrantScope -> readDisposition', async () => {
    const gate = await import('../../lib/red-team-gate.mjs');
    const catchup = await import('../../lib/red-team-gate-catchup.mjs');
    const s = exitScope();
    vi.spyOn(gate, 'liveResultGateState').mockReturnValue({ result: {} });
    const readDisposition = vi.fn(() => { throw new Error('fixture reader reached'); });
    catchup.planGateCatchUp({ repo: REPO, now: NOW, history: new Map(), setting: {},
      refusals: [{ kind: 'already-reviewed-head', prNumber: PR, headSha: H1 }],
      rawPrs: [{ number: PR, headRefOid: H1, comments: [comment()] }], readGrantScope: () => s, readDisposition });
    expect(readDisposition.mock.calls[0][0].standingRuling).toBe(s);
  });
  it('record-red-team-ruling-io readStandingRulingScope -> reader context', async () => {
    const recordIo = await import('../../operations/record-red-team-ruling-io.mjs');
    const settings = await import('../../operations/record-referral-ruling-io.mjs');
    vi.spyOn(settings, 'readCardRulingFileMode').mockReturnValue({ value: 'off', sources: {} });
    vi.spyOn(settings, 'readCardAllowNonRegression').mockReturnValue({ value: false, sources: {} });
    const s = exitScope();
    const context = recordIo.createRecordRedTeamRulingReader({ env: {}, tool: {}, assertFresh: () => {},
      readThread: () => ({ headRefOid: H1, labels: [], comments: [comment()] }),
      readStandingRulingScope: () => s, readScope: () => ({ value: {}, sources: {} }),
      readSetting: () => ({ value: {} }), readFile: () => '{}',
      resolveIdentity: () => 'chalbert', now: () => new Date(NOW).toISOString(), log: () => {},
    })({ repo: REPO, pr: PR, actor: 'chalbert' });
    expect(context.standingRuling).toBe(s);
  });
  it('drain-merge-strategy readGrantScope -> redTeamEnqueueHold', async () => {
    const drain = await import('../../lib/drain-merge-strategy.mjs');
    const safety = await import('../../lib/drain-queue-safety.mjs');
    const checks = await import('../../lib/red-team-check-run.mjs');
    const queue = await import('../../lib/merge-queue-enqueue.mjs');
    const labels = await import('../../lib/red-team-status-labels.mjs');
    vi.spyOn(checks, 'readRedTeamGateSource').mockReturnValue({ value: { source: 'drain-scan' } });
    vi.spyOn(queue, 'resolveMainFixJump').mockReturnValue({ value: 'off', source: 'fixture', invalid: [] });
    vi.spyOn(queue, 'mergeActionFor').mockReturnValue('enqueue');
    vi.spyOn(labels, 'syncRedTeamStatusLabels').mockReturnValue({ add: null, remove: [] });
    const s = exitScope(), read = vi.spyOn(safety, 'redTeamEnqueueHold').mockReturnValue('fixture hold');
    const root = fixtureRoot();
    const strategy = drain.createDrainMergeStrategy({ env: {}, cwd: root, primary: null, localSlug: REPO,
      statePath: join(root, 'state.json'), resolved: { policy: {}, note: null }, quiet: true, log: { write: () => {} },
      queueSafety: { value: { waitForRedTeamBeforeEnqueue: true }, sources: {} },
      cardGroupHold: () => null, readRedTeamQueueBlock: () => null, labelProvider: {},
      readGrantScope: () => s, readRedTeamEvidence: () => ({ ok: true, inFlight: true }), now: () => NOW,
      readFile: () => '{"pending":{},"followedUp":{}}', writeState: () => {},
      exec: (_file, args) => args.includes('--slurp') ? JSON.stringify([[comment()]]) : JSON.stringify({ headRefOid: H1, labels: ['ready-to-merge'], reviews: [] }),
    });
    const outcome = strategy.enqueue({ repo: REPO, num: PR }, H1);
    expect(outcome.reason).toBe('fixture hold');
    expect(read.mock.calls[0][0].standingRuling).toBe(s);
  });
  it('auto-round-grant-io scopeOf -> roundExtensionGrants', async () => {
    const marks = await import('../round-extension-mark.mjs');
    const writer = await import('../auto-round-grant-io.mjs');
    const s = exitScope(), original = marks.roundExtensionGrants;
    const read = vi.spyOn(marks, 'roundExtensionGrants').mockImplementation(original);
    const thread = { state: 'OPEN', headRefOid: H1, comments: [comment()] };
    writer.autoRoundGrant({ repo: REPO, note: { kind: 'round-cap-exhausted', prNumber: PR, attempts: 10, cap: 9, capKind: 'fix', text: 'cap' },
      pr: { headRefOid: H1 } }, { settings: { enabled: true, maxPerPr: 3, repos: [REPO], sources: {} },
      readRuling: () => cardScope, scopeOf: () => s, readThread: () => thread,
      readNet: () => ({ ok: true, files: ['backlog/x8js7c9-prevention.md'], added: [] }),
      ledger: (_repo, _pr, fn) => fn({ seeded: true, baseline: 0, entries: [], save: () => {} }),
      post: () => { throw new Error('exit-only scope cannot post a card-only grant'); }, now: () => C,
    });
    expect(read.mock.calls.length).toBeGreaterThan(0);
    expect(read.mock.calls[0][1].standingRuling).toBe(s);
  });
  it('red-team-check-run readStandingRuling -> live result reader', async () => {
    const gate = await import('../../lib/red-team-gate.mjs');
    const check = await import('../../lib/red-team-check-run.mjs');
    const s = exitScope(), root = fixtureRoot();
    const read = vi.spyOn(gate, 'readRedTeamDisposition').mockImplementation(() => { throw new Error('fixture reader reached'); });
    const fixtureApplication = { id: 1234 };
    check.publishRedTeamCheckFromLive({ repo: REPO, pr: PR, headSha: H1, appId: fixtureApplication.id,
      env: { WE_RED_TEAM_CHECK_LOCK_DIR: root }, lock: (_path, fn) => fn(),
      readLive: () => ({ headRefOid: H1, labels: [] }), readComments: () => [comment()],
      readStandingRuling: () => s, gh: () => { throw new Error('unexpected fixture gh'); }, clearHold: () => {},
    });
    expect(read.mock.calls[0][0].standingRuling).toBe(s);
  });
  it('merge-ai-prs exit-only scope gives the same enqueue hold as null', async () => {
    const { redTeamEnqueueHold } = await import('../../lib/drain-queue-safety.mjs');
    const gate = await import('../../lib/red-team-gate.mjs');
    const read = vi.spyOn(gate, 'readRedTeamDisposition').mockReturnValue({ sendBack: [], held: [], result: null });
    const input = { repo: REPO, pr: PR, head: H1, comments: [comment()], ok: false, reason: 'fixture unknown', env: {}, confirmedBreaks: {} };
    expect(redTeamEnqueueHold({ ...input, standingRuling: exitScope() })).toBe(redTeamEnqueueHold({ ...input, standingRuling: null }));
    expect(read.mock.calls[0][0].standingRuling).toHaveProperty('exitContinue');
  });
});

// Vite imports immutable source inputs; the scanner itself reads only an injected temporary root.
const scriptSources = import.meta.glob(['../../**/*.mjs', '!../../**/__tests__/**', '!../../**/__fixtures__/**', '!../../**/*.test.mjs'], { query: '?raw', import: 'default' });
const inventory = {
  'scripts/conveyor/auto-round-grant-io.mjs': 2,
  'scripts/conveyor/standing-ruling-io.mjs': 1,
  'scripts/lib/drain-merge-strategy.mjs': 1,
  'scripts/lib/red-team-check-run.mjs': 1,
  'scripts/lib/red-team-gate-catchup.mjs': 1,
  'scripts/lib/red-team-status-labels.mjs': 1,
  'scripts/merge-ai-prs.mjs': 1,
  'scripts/operations/record-red-team-ruling-io.mjs': 2,
  'scripts/operations/red-team-gate-apply.mjs': 1,
  'scripts/review-set-label.mjs': 2,
};
function scopeSites(source) {
  let count = 0;
  const visit = node => {
    if ((ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'standingRulingScope')
      || (ts.isBindingElement(node) && node.initializer && ts.isIdentifier(node.initializer) && node.initializer.text === 'standingRulingScope')) count++;
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('fixture.mjs', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS));
  return count;
}
describe('consumer inventory and copied pure fixture', () => {
  it('pins every standingRulingScope call/default by path and symbol, scoped to selected inputs', async () => {
    const root = fixtureRoot();
    const selected = scopedScanFiles(Object.keys(scriptSources).map(p => p.replace(/^\.\.\/\.\.\//, 'scripts/')));
    for (const file of selected) {
      const source = await scriptSources[file.replace(/^scripts\//, '../../')]();
      if (!source.includes('standingRulingScope')) continue;
      const path = join(root, file);
      mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, source);
    }
    const found = {};
    const walk = dir => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else { const count = scopeSites(readFileSync(path, 'utf8')); if (count) found[path.slice(root.length + 1)] = count; }
      }
    };
    walk(root);
    expect(found).toEqual(Object.fromEntries(Object.entries(inventory).filter(([file]) => selected.includes(file))));
    expect(scopeSites('function fresh() { standingRulingScope({}); }')).toBe(1);
  }, 30_000);
  it('round-extension-mark loads in a copied fixture with only its two existing imports', async () => {
    const root = fixtureRoot();
    mkdirSync(join(root, 'conveyor')); mkdirSync(join(root, 'lib'));
    writeFileSync(join(root, 'conveyor/round-extension-mark.mjs'), copiedGrantSource);
    writeFileSync(join(root, 'lib/marker-authorship.mjs'), `export const OPERATOR_LOGINS=['chalbert'];
      export const isOperatorAuthored=c=>c?.author?.login==='chalbert';
      export const isAutomationAuthored=c=>c?.author?.login==='web-everything[bot]';
      export const isTrustedMarkerAuthor=c=>isOperatorAuthored(c)||isAutomationAuthored(c);`);
    writeFileSync(join(root, 'lib/constellation-repos.mjs'), `export const CONSTELLATION_REPOS={we:{slug:'${REPO}'}};`);
    const output = execFileSync(process.execPath, ['--input-type=module', '-e', `
      import { readFileSync } from 'node:fs'; import { pathToFileURL } from 'node:url';
      const copied = await import(pathToFileURL(process.argv[1]));
      const input = JSON.parse(readFileSync(0, 'utf8'));
      console.log(JSON.stringify(copied.roundExtensionGrants(input.comments, input.scope)));
    `, join(root, 'conveyor/round-extension-mark.mjs')], { cwd: root, env: { TMPDIR: root, HOME: root },
      timeout: 5000, maxBuffer: 8192, encoding: 'utf8', input: JSON.stringify({ comments: [op(2)], scope: { repo: REPO, pr: PR } }) });
    expect(JSON.parse(output)).toEqual([{ index: 0, by: 2, at: C }]);
  });
});
