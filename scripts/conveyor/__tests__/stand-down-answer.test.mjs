import { usePolicyFixture } from '../soak/policy-fixture.mjs';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { createHash } from 'node:crypto';
import * as releaseCore from '../stand-down-answer-core.mjs';
import * as reconcileCore from '../reconcile-core.mjs';
import * as headCommitDate from '../head-commit-date.mjs';
import * as standDownCore from '../stand-down.mjs';
import * as fixLoopLedger from '../fix-loop-ledger.mjs';
import * as childProcess from 'node:child_process';
import { defaultReadPrs } from '../reconcile-pass.mjs';
import { operatorHoldsFromPlan } from '../../../skills-src/conveyor/review-daemon.mjs';
import { readCompletePrComments } from '../pr-comments-complete.mjs';
import { GH_ARGV } from '../../lib/review-label-provider.mjs';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import standDown3507 from './fixtures/stand-down-3507.json';
import { buildOperatorAnswer, isOperatorAnswerStandDownSuperseded, latestUnresolvedStandDown, latestOperatorAnswer, parseOperatorAnswer } from '../stand-down-answer-core.mjs';
import { rearmCoversVerdict } from '../../review-set-label.mjs';
import { runStandDownAnswer } from '../stand-down-answer.mjs';
import { decideEmptyFixRound, rearmWindow, REARM_COMMENT_MARKER, NO_CHANGE_COMMENT_MARKER } from '../rearm-review.mjs';
import { buildStandDownComment } from '../stand-down.mjs';
import { countUnresolvedStandDowns, planReconcile } from '../reconcile-core.mjs';
import { buildAuthorActorMarker } from '../../lib/review-independence.mjs';
import { dispatchFix, planFixesFromReconcile, tryResumeFix } from '../reconcile-fix-dispatch.mjs';

const reason = 'Scope correction is fine but must be careful to going against goal and decision and escalate if needed';
const record = { standDownId: 'IC_stopped', reason, actor: 'chalbert', channel: 'Codex chat' };
const trusted = (body, id = 'IC_answer') => ({ id, body, author: { login: 'web-everything' }, viewerDidAuthor: false });
const stop = trusted(buildStandDownComment({ reason: 'needs-judgment', detail: '#4650 conflicts with #4658' }), record.standDownId);
const answer = trusted(buildOperatorAnswer(record));
const argv = ['3181', '--repo=web-everything/web-everything', `--reason=${reason}`, '--actor=chalbert', '--channel=Codex chat'];
const pr = (comments) => ({ number: 3181, state: 'OPEN', headRefName: 'lane/answer-test', headRefOid: 'a'.repeat(40),
  labels: [{ name: 'review:changes' }], mergeStateStatus: 'CLEAN', statusCheckRollup: [{ name: 'test', conclusion: 'SUCCESS', status: 'COMPLETED' }],
  comments: [trusted('1. Correct the prepare scope guard.'), ...comments], files: [{ path: 'scripts/prepare.mjs' }] });

describe('content-bound explicit release (STANDDOWN-RERECORD-RELEASE.S2)', () => {
  const H = '332cdee292e06972214421204c60a9f8bf133ad1';
  const date = '2026-11-25T18:54:00Z', at = '2026-11-25T18:55:00Z';
  const now = Date.parse('2026-11-30T15:00:00Z');
  usePolicyFixture(now);
  const row = (id, body) => ({ ...trusted(body, id), createdAt: at });
  const terminal = (id, head) => row(id, buildStandDownComment({ reason: 'needs-judgment', head }));
  const ruling = (id = 'A', over = {}) => row(id, buildOperatorAnswer({ ...record, standDownId: 'N',
    disposition: 'rearm-review', noCodeOwed: true, head: H, ...over }));
  const thread = () => [row('V', '🔁 review — changes requested'),
    row('B', `🔒 conveyor fix-begin — fix claim held\n\n**Branch:** \`lane/fixture\` at \`${H.slice(0, 9)}\``),
    terminal('L'), row('F', '🔓 conveyor fix-end — fix claim released'), terminal('N', H), ruling()];
  const sha = text => createHash('sha256').update(text).digest('hex');
  // Independent wire fixture: the red run exercises the hold, before the codec exists.
  const released = (cs = thread()) => {
    const fields = { answerId: 'A', answerDigest: sha(cs.find(c => c.id === 'A').body), standDownId: 'N',
      releases: [{ id: 'L', digest: releaseCore.releaseSpanDigest(cs, cs.findIndex(c => c.id === 'L'), cs.findIndex(c => c.id === 'N')) }],
      head: H, reason: 'R1012: same question re-recorded', actor: 'chalbert', channel: 'chat' };
    const body = `<!-- conveyor-stand-down-release:v1 -->\n## Operator release — re-recorded stand-down\n\nRelayed on the operator's explicit instruction: @chalbert, via chat.\nReleases earlier unbound stand-down(s) \`L\` re-recorded by \`N\`, under operator answer \`A\` (no code owed, head \`${H}\`). This does not clear review gates.\n\n> ${fields.reason}\n\n<!-- conveyor-stand-down-release-record:${Buffer.from(JSON.stringify(fields)).toString('base64')} -->`;
    return [...cs, row('R', body)];
  };
  const evidence = { headRefOid: H, headChangedAt: date };
  const plan = cs => planReconcile({ repo: 'we', prs: [{ ...pr(cs), headRefOid: H, headChangedAt: date }], agents: [], now,
    ciHealBudget: { cap: 3, capSource: 'fixture', resetOnFixHead: true, resetSource: 'fixture' },
    ciHealBudgetRestore: false, verdictSettings: {}, codeqlOwnBudget: false, reviewLabelHeal: 'off',
    standDownHoldsAcrossHeads: { value: false, source: 'fixture' }, shadowDeps: { mode: 'off' },
    requiredChecks: ['test'], reviewTiming: { startAfter: 'ci-green' } });

  it('#7483 shape: a content-bound release record for the existing no-code answer releases the earlier legacy stand-down', () => {
    const cs = released();
    expect(countUnresolvedStandDowns(cs, evidence)).toBe(0);
    expect(plan(cs).refusals.some(r => r.kind === 'stood-down')).toBe(false);
    expect(plan(cs).dispatch).toContainEqual(expect.objectContaining({ kind: 'rearm-no-code' }));
    expect(releaseCore.noCodeRearmPlan({ comments: cs, labels: ['review:changes'], headRefOid: H }))
      .toMatchObject({ state: 'ready', answerId: 'A' });
  });
  it('edit after the fresh read: a changed L body voids the release', () => {
    const cs = released();
    expect(countUnresolvedStandDowns(cs, evidence)).toBe(0);
    cs.find(c => c.id === 'L').body += '\nA different question';
    expect(countUnresolvedStandDowns(cs, evidence)).toBe(1);
  });

  const fields = (cs, over = {}) => ({ answerId: 'A', answerDigest: sha(cs.find(c => c.id === 'A').body), standDownId: 'N',
    releases: [{ id: 'L', digest: releaseCore.releaseSpanDigest(cs, cs.findIndex(c => c.id === 'L'), cs.findIndex(c => c.id === 'N')) }],
    head: H, reason: 'R1012: same question re-recorded', actor: 'chalbert', channel: 'chat', ...over });
  const withRelease = (cs = thread(), over) => [...cs, row('R', releaseCore.buildStandDownRelease(fields(cs, over)))];
  const held = cs => countUnresolvedStandDowns(cs, { ...evidence, lapseOnNewHead: 'off' });
  const valid = cs => releaseCore.isLegacyStandDownReleased(cs, cs.findIndex(c => c.id === 'L'), evidence);

  it('T-1: an operator-login re-record also releases; T-13: R leaves the honoured answer at A', () => {
    const cs = thread(); cs[4].author.login = 'chalbert';
    const all = withRelease(cs);
    expect(held(all)).toBe(0); expect(valid(all)).toBe(true);
    expect(rearmWindow(all).honouredAnswerAt).toBe(5);
  });
  it('N0/N14: no implicit cover for distinct questions; only explicit listing releases L', () => {
    const cs = thread();
    cs[2].body = buildStandDownComment({ reason: 'needs-judgment', detail: 'Question A' });
    cs[4].body = buildStandDownComment({ reason: 'needs-judgment', detail: 'Question B', head: H });
    expect(held(cs)).toBe(1); expect(held(withRelease(cs))).toBe(0);
  });
  it.each(['N', 'F', 'A'])('DG2-DG4: editing %s after approval voids the release', id => {
    const cs = withRelease();
    if (id === 'A') cs[5] = ruling('A', { reason: 'A different canonical ruling' });
    else cs.find(c => c.id === id).body += '\nchanged';
    expect(valid(cs)).toBe(false); expect(held(cs)).toBe(1);
  });
  it('DG5: a digest wrong by one hex character holds', () => {
    const cs = thread(), f = fields(cs), d = f.releases[0].digest;
    const all = withRelease(cs, { releases: [{ id: 'L', digest: (d[0] === '0' ? '1' : '0') + d.slice(1) }] });
    expect(valid(all)).toBe(false); expect(held(all)).toBe(1);
  });
  it.each(['L', 'N', 'A', 'R', 'F'])('DEL2: deletion of %s invalidates release independently of remaining holds', id => {
    // An older plain rearm answer keeps N answered even if A is deleted; it grants no release of L.
    const before = thread(); before.splice(5, 0, ruling('backup', { noCodeOwed: undefined, head: undefined }));
    const cs = withRelease(before).filter(c => c.id !== id);
    expect(valid(cs)).toBe(false); expect(held(cs)).toBe(id === 'L' ? 0 : 1);
  });
  it('deleting the sole answer holds both L and N', () => {
    const cs = withRelease().filter(c => c.id !== 'A'); expect(valid(cs)).toBe(false); expect(held(cs)).toBe(2);
  });
  it('LT1/RL3/DEL1: A→B→R holds, deletion of B makes R valid again', () => {
    const cs = withRelease([...thread(), ruling('A2')]);
    expect(valid(cs)).toBe(false); expect(held(cs)).toBe(1);
    const deleted = cs.filter(c => c.id !== 'A2');
    expect(valid(deleted)).toBe(true); expect(held(deleted)).toBe(0);
  });
  it('LT2/RL3: A→R→B keeps L released', () => {
    const cs = [...withRelease(), ruling('A2')]; expect(valid(cs)).toBe(true); expect(held(cs)).toBe(0);
  });
  it('LA1: even an answer naming a nonexistent record between A and R voids R', () => {
    const cs = withRelease([...thread(), ruling('A2', { standDownId: 'absent' })]);
    expect(valid(cs)).toBe(false); expect(held(cs)).toBe(1);
  });
  it.each([
    ['N1: no-code missing', cs => cs[5] = ruling('A', { noCodeOwed: undefined, head: undefined })],
    ['N2: answer head differs', cs => cs[5] = ruling('A', { head: 'a'.repeat(40) })],
    ['N2: named head differs', cs => cs[4] = terminal('N', 'a'.repeat(40))],
    ['N3: named head missing', cs => cs[4] = terminal('N')],
    ['N5: L is head-bound', cs => cs[2] = terminal('L', H)],
    ['N7: intervening claim', cs => cs.splice(3, 0, { ...cs[1], id: 'B2' })],
    ['N8: intervening changes', cs => cs.splice(3, 0, row('V2', '🔁 review — changes requested'))],
    ['N8b: another verdict and claim', cs => cs.splice(3, 0, row('V2', '🔁 review — changes requested'), { ...cs[1], id: 'B2' })],
    ['N8c: accepted', cs => cs.splice(3, 0, row('V2', '✅ human review — accepted'))],
    ['N8c: rearm', cs => cs.splice(3, 0, row('M', REARM_COMMENT_MARKER))],
    ['N8c: no change', cs => cs.splice(3, 0, row('M', NO_CHANGE_COMMENT_MARKER))],
    ['N8c: receipt', cs => cs.splice(3, 0, row('M', releaseCore.NO_CODE_REARM_RECEIPT('prior', H)))],
    ['N8c: answer', cs => cs.splice(3, 0, ruling('B2'))],
    ['N8c: release', cs => cs.splice(3, 0, row('R0', releaseCore.buildStandDownRelease(fields(cs))))],
    ['N8c: bound stand-down', cs => cs.splice(3, 0, terminal('N2', H))],
    ['N9: latest claim at another head', cs => cs[1].body = cs[1].body.replace(H.slice(0, 9), 'a'.repeat(9))],
    ['N10: no claim', cs => cs[1].body = 'unrelated'],
    ['N4: L timestamp missing', cs => delete cs[2].createdAt],
  ])('%s refuses even when the live span is listed', (_name, mutate) => {
    const cs = thread(); mutate(cs); const all = withRelease(cs);
    expect(valid(all)).toBe(false); expect(held(all)).toBeGreaterThanOrEqual(1);
  });
  it.each([undefined, 'garbage', '2026-11-25T18:56:00Z'])('N4: missing, invalid or later head evidence %s holds', headChangedAt => {
    const cs = withRelease(), options = { headRefOid: H, headChangedAt, lapseOnNewHead: 'off' };
    expect(releaseCore.isLegacyStandDownReleased(cs, 2, options)).toBe(false);
    expect(countUnresolvedStandDowns(cs, options)).toBe(1);
  });
  it('N2: a different live head holds when automatic lapse is off', () => {
    expect(countUnresolvedStandDowns(withRelease(), { ...evidence, headRefOid: 'a'.repeat(40), lapseOnNewHead: 'off' })).toBe(1);
    expect(held(withRelease(thread(), { head: 'a'.repeat(40) }))).toBe(1);
  });
  it('N6: an unbound record after N cannot be released', () => {
    const cs = thread(); cs.splice(5, 0, terminal('late'));
    const all = withRelease(cs, { releases: [...fields(cs).releases, { id: 'late', digest: 'a'.repeat(64) }] });
    expect(reconcileCore.unresolvedStandDownIndices(all, evidence).map(i => all[i].id)).toEqual(['late']);
  });
  it('N11: untrusted A and R fail parsing and leave L and N held', () => {
    const cs = withRelease(); cs[5].author.login = 'outsider'; cs[6].author.login = 'outsider';
    expect(parseOperatorAnswer(cs[5])).toBeNull(); expect(releaseCore.parseStandDownRelease(cs[6])).toBeNull();
    expect(held(cs)).toBe(2);
  });
  it('N12: evidence-free readers retain their result even with R', () => {
    const cs = withRelease(); expect(isOperatorAnswerStandDownSuperseded(cs, 2)).toBe(false);
    expect(latestUnresolvedStandDown(cs).id).toBe('L'); expect(countUnresolvedStandDowns(cs)).toBe(1);
  });
  it.each(['outsider', 'viewer-only', 'tampered', 'before-A'])('RL2/RL4: %s release holds', kind => {
    const cs = withRelease(), r = cs.at(-1);
    if (kind === 'outsider') r.author.login = 'outsider';
    if (kind === 'viewer-only') { delete r.author; r.viewerDidAuthor = true; }
    if (kind === 'tampered') r.body += '\nextra';
    if (kind === 'before-A') cs.splice(5, 0, cs.pop());
    expect(valid(cs)).toBe(false); expect(held(cs)).toBe(1);
  });
  it('T-14: two listed legacy records release independently', () => {
    const cs = thread(); cs.splice(3, 0, terminal('L2'));
    const both = [...fields(cs).releases, { id: 'L2', digest: releaseCore.releaseSpanDigest(cs, 3, 5) }];
    expect(held(withRelease(cs, { releases: both }))).toBe(0);
    const one = withRelease(cs);
    expect(reconcileCore.unresolvedStandDownIndices(one, evidence).map(i => one[i].id)).toEqual(['L2']);
  });
  it('B2: exact wire round-trip, escaped prose, separate answer type, and fail-closed malformed input', () => {
    const cs = released(), f = fields(thread());
    expect(releaseCore.buildStandDownRelease(f)).toBe(cs.at(-1).body);
    expect(releaseCore.parseStandDownRelease(cs.at(-1))).toEqual(f);
    expect(parseOperatorAnswer(cs.at(-1))).toBeNull();
    const quoted = { ...f, channel: '<!-- channel -->', reason: '<!-- forged -->\nsecond line' };
    const body = releaseCore.buildStandDownRelease(quoted);
    expect(body).toContain('&lt;!-- forged --&gt;');
    expect(releaseCore.parseStandDownRelease(row('R', body))).toEqual(quoted);
    for (const bad of [null, {}, { body: cs.at(-1).body, viewerDidAuthor: true }, row('R', 'quoted\n' + cs.at(-1).body),
      row('R', cs.at(-1).body.replace('no code owed', 'code owed')), row('R', '<!-- conveyor-stand-down-release:v1 -->\n<!-- conveyor-stand-down-release-record:eA== -->')]) {
      expect(releaseCore.parseStandDownRelease(bad)).toBeNull();
    }
    for (const bad of [null, undefined, {}, []]) expect(releaseCore.isLegacyStandDownReleased(bad, 2, evidence)).toBe(false);
    const broken = withRelease(); Object.defineProperty(broken[2], 'body', { get() { throw Error('unreadable'); } });
    expect(releaseCore.isLegacyStandDownReleased(broken, 2, evidence)).toBe(false);
  });
  it.each([
    { answerId: '' }, { answerId: 'a\nb' }, { standDownId: 'a b' }, { answerDigest: 'a'.repeat(63) },
    { head: 'a'.repeat(39) }, { actor: 'bad actor' }, { channel: 'a\nb' }, { reason: '' },
    { releases: [] }, { releases: Array(1) }, { releases: [{ id: 'N', digest: 'a'.repeat(64) }] },
    { releases: [{ id: 'a\nb', digest: 'a'.repeat(64) }] }, { releases: [{ id: 'L', digest: 'x'.repeat(64) }] },
    { releases: [{ id: 'L', digest: 'a'.repeat(64) }, { id: 'L', digest: 'b'.repeat(64) }] },
    { releases: Array.from({ length: 21 }, (_, i) => ({ id: `L${i}`, digest: 'a'.repeat(64) })) },
  ])('B2: invalid or oversized release record refuses (%j)', bad => {
    expect(() => releaseCore.buildStandDownRelease(fields(thread(), bad))).toThrow();
  });
  it.each(['missing comment', 'missing body', 'missing author', 'duplicate id'])('incomplete thread: %s after A cannot authorize a release', kind => {
    const cs = withRelease();
    const bad = kind === 'missing comment' ? null : kind === 'missing body' ? row('unknown', null)
      : kind === 'missing author' ? { id: 'unknown', body: 'unreadable poster' } : row('A', 'duplicate');
    cs.splice(6, 0, bad);
    expect(valid(cs)).toBe(false);
  });

  // All transports are declared. Both complete reads share normalized ids, independent of cwd.
  const fake = (initial = thread(), changeFresh = () => {}, options = {}) => {
    let current = structuredClone(initial), views = 0;
    const gh = vi.fn(a => {
      if (a[0] === 'pr' && a[1] === 'view') {
        const onlyHead = a[a.indexOf('--json') + 1] === 'headRefOid';
        if (!onlyHead && ++views === 2) changeFresh(current, options);
        return JSON.stringify(onlyHead ? { headRefOid: H } : { headRefOid: options.head ?? H,
          labels: options.labels ?? [{ name: 'review:changes' }], comments: current.slice(0, 100) });
      }
      if (a[0] === 'api' && a[1] === 'graphql') return JSON.stringify({ data: { repository: { pullRequest: {
        comments: { totalCount: options.badCount ? current.length + 1 : current.length },
      } } } });
      if (a[0] === 'api' && a[1].includes('/comments?')) {
        if (views === 2 && options.throwFresh) throw Error('fresh comments timed out');
        const page = Number(new URL(a[1], 'https://fixture.invalid/').searchParams.get('page'));
        return JSON.stringify(current.slice((page - 1) * 100, page * 100).map((c, i) => ({
          node_id: c.id, id: 1234 + i, body: c.body, user: c.author, created_at: c.createdAt,
        })));
      }
      if (a[0] === 'api' && a[1].includes('/git/commits/')) {
        if (options.throwDate) throw Error('date timed out');
        return JSON.stringify({ sha: H, committer: { date } });
      }
      if (a[0] === 'pr' && a[1] === 'comment') return 'posted';
      throw Error('undeclared fixture gh call: ' + JSON.stringify(a));
    });
    return gh;
  };
  const invoke = (gh, flags) => runStandDownAnswer([...argv, ...flags], { gh, now: () => now });
  const flags = cs => ['--release-for=A', `--releases=L@${fields(cs).releases[0].digest}`];
  const writes = gh => gh.mock.calls.filter(([a]) => a[0] === 'pr' && a[1] === 'comment');
  it('RL1: complete first and fresh reads post exactly one release, retaining the no-code ruling', () => {
    const cs = thread(), gh = fake(cs);
    expect(invoke(gh, flags(cs))).toBe('posted');
    expect(writes(gh)).toHaveLength(1);
    const r = row('R', writes(gh)[0][0].at(-1));
    expect(releaseCore.parseStandDownRelease(r)).toEqual(fields(cs, { reason, channel: record.channel }));
    expect(held([...cs, r])).toBe(0);
    expect(releaseCore.noCodeRearmPlan({ comments: [...cs, r], headRefOid: H, labels: ['review:changes'] }).state).toBe('ready');
    expect(gh.mock.calls.filter(([a]) => a[1] === 'graphql')).toHaveLength(2);
    expect(gh.mock.calls.filter(([a]) => a[1] === 'view' && a[a.indexOf('--json') + 1] === 'labels,headRefOid')).toHaveLength(1);
    const preview = fake(cs); const out = JSON.parse(invoke(preview, [...flags(cs), '--preview']));
    expect(out).not.toHaveProperty('body'); expect(writes(preview)).toEqual([]);
    expect(preview.mock.calls.filter(([a]) => a[1] === 'graphql')).toHaveLength(1);
  });
  it.each([
    ['FR1: added comment', cs => cs.push(row('extra', 'added'))], ['FR2: removed comment', cs => cs.splice(3, 1)],
    ['FR3: edited L', cs => cs[2].body += '\nchanged'], ['FR4: moved head', (_cs, o) => o.head = 'a'.repeat(40)],
    ['FR5: label changed', (_cs, o) => o.labels = []], ['FR6: throwing read', (_cs, o) => o.throwFresh = true],
    ['FR: reordered comments', cs => cs.splice(0, 2, cs[1], cs[0])],
    ['FR: unreadable labels', (_cs, o) => o.labels = [{}]], ['FR: missing live head', (_cs, o) => o.head = ''],
  ])('%s refuses before posting', (_name, change) => {
    const cs = thread(), gh = fake(cs, change);
    expect(() => invoke(gh, flags(cs))).toThrow(/release refused:.*(?:changed since it was read|could not be read)/);
    expect(writes(gh)).toEqual([]);
  });
  it('fresh re-evaluation refuses changed trust evidence even when ids, bodies, head and labels match', () => {
    const cs = thread(), gh = fake(cs, fresh => fresh[4].author.login = 'outsider');
    expect(() => invoke(gh, flags(cs))).toThrow(/release refused:|answer refused:/); expect(writes(gh)).toEqual([]);
  });
  it('fresh read compares labels as a set', () => {
    const cs = thread(), o = { labels: [{ name: 'review:changes' }, { name: 'fixture' }] };
    const gh = fake(cs, (_cs, fresh) => fresh.labels.reverse(), o);
    expect(invoke(gh, flags(cs))).toBe('posted'); expect(writes(gh)).toHaveLength(1);
  });
  it.each(['missing', 'extra', 'digest', 'empty'])('A1-A3: %s exact-set evidence refuses a write', kind => {
    const cs = thread(), d = fields(cs).releases[0].digest, gh = fake(cs);
    const set = { missing: `other@${d}`, extra: `L@${d},other@${d}`, digest: `L@${'0'.repeat(64)}`, empty: '' }[kind];
    expect(() => invoke(gh, ['--release-for=A', `--releases=${set}`])).toThrow('release refused:'); expect(writes(gh)).toEqual([]);
  });
  it.each([{ throwDate: true }, { badCount: true }])('C4/CR1: unreadable evidence refuses a write (%j)', options => {
    const cs = thread(), gh = fake(cs, undefined, options);
    expect(() => invoke(gh, flags(cs))).toThrow('release refused:'); expect(writes(gh)).toEqual([]);
  });
  it('CR2: a 130-comment thread proves and hashes the L..N span on page 2', () => {
    const cs = [...Array.from({ length: 124 }, (_, i) => row(`f${i}`, 'filler')), ...thread()], gh = fake(cs);
    expect(invoke(gh, flags(cs))).toBe('posted');
    const r = row('R', writes(gh)[0][0].at(-1));
    expect(releaseCore.parseStandDownRelease(r).releases[0].digest).toBe(releaseCore.releaseSpanDigest(cs, 126, 128));
    expect(held([...cs, r])).toBe(0);
    expect(gh.mock.calls.filter(([a]) => a[1]?.includes('/comments?'))).toHaveLength(4);
  });
  it('oversized release refuses with a shorten-and-preview fallback before writing', () => {
    const cs = thread(), gh = fake(cs);
    expect(() => runStandDownAnswer([...argv.map(a => a.startsWith('--reason=') ? `--reason=${'x'.repeat(65536)}` : a), ...flags(cs)],
      { gh, now: () => now })).toThrow('release refused: record exceeds GitHub comment limit; shorten the reason and re-run the preview');
    expect(writes(gh)).toEqual([]);
  });
  it('LA1 CLI: a canonical answer naming no existing record is still a later answer', () => {
    const cs = [...thread(), ruling('A2', { standDownId: 'absent' })], gh = fake(cs);
    expect(() => invoke(gh, flags(cs))).toThrow('release refused: a later operator answer stands; preview against it');
    expect(writes(gh)).toEqual([]);
  });
  describe('I-1: production reader to planner to review operator holds', () => {
    afterEach(() => vi.restoreAllMocks());
    it.each([false, true])('holdsAcrossHeads=%s has the documented production evidence and decision', holdsAcrossHeads => {
      vi.spyOn(standDownCore, 'resolveStandDownHoldsAcrossHeads').mockReturnValue({ value: holdsAcrossHeads, source: 'fixture' });
      const dateReader = vi.spyOn(headCommitDate, 'readHeadCommitDate').mockReturnValue({ ok: true, value: date });
      const realProcess = vi.spyOn(childProcess, 'execFileSync').mockImplementation(() => { throw Error('real process forbidden'); });
      vi.spyOn(fixLoopLedger, 'readFixLoopRows').mockReturnValue([]);
      vi.spyOn(fixLoopLedger, 'fixLoopConfig').mockReturnValue({});
      const cs = withRelease(), full = [...Array.from({ length: 100 }, (_, i) => row(`filler${i}`, 'filler')), ...cs];
      const listed = { ...pr(cs), number: 7483, headRefOid: H, comments: full.slice(0, 100) };
      const exec = vi.fn((file, a) => {
        expect(file).toBe('gh'); expect(a.slice(0, 2)).toEqual(['pr', 'list']);
        return JSON.stringify([listed]);
      });
      const readComments = vi.fn(() => cs);
      // List pages cannot claim fewer total comments than the displayed page.
      readComments.mockReturnValue(full);
      const rows = defaultReadPrs({ repo: 'web-everything/web-everything', exec, readComments,
        readCommits: () => { throw Error('review:changes must not read commit lists'); }, readOnly: true });
      expect(rows).toHaveLength(1); expect(readComments).toHaveBeenCalledTimes(1);
      expect(standDownCore.standDownHeadChangeAt(rows[0])).toBe(holdsAcrossHeads ? null : date);
      const result = planReconcile({ repo: 'we', agents: [], prs: rows, now, requiredChecks: ['test'],
        ciHealBudget: { cap: 3, capSource: 'fixture', resetOnFixHead: true, resetSource: 'fixture' },
        ciHealBudgetRestore: false, verdictSettings: {}, codeqlOwnBudget: false, reviewLabelHeal: 'off',
        standDownHoldsAcrossHeads: { value: holdsAcrossHeads, source: 'fixture' }, shadowDeps: { mode: 'off' },
        reviewTiming: { startAfter: 'ci-green' } });
      expect(result.refusals.some(r => r.kind === 'stood-down')).toBe(holdsAcrossHeads);
      expect(operatorHoldsFromPlan(result).some(r => r.prNumber === 7483 && r.kind === 'stood-down')).toBe(holdsAcrossHeads);
      expect(result.dispatch.some(r => r.kind === 'rearm-no-code')).toBe(!holdsAcrossHeads);
      expect(dateReader).toHaveBeenCalledTimes(holdsAcrossHeads ? 0 : 1); expect(realProcess).not.toHaveBeenCalled();
    });
  });
});

describe('release preview and leftover refusal (STANDDOWN-RERECORD-RELEASE.S1)', () => {
  const H = '332cdee292e06972214421204c60a9f8bf133ad1';
  const date = '2026-11-25T18:54:00Z', at = '2026-11-25T18:55:00Z';
  const now = Date.parse('2026-11-30T15:00:00Z');
  usePolicyFixture(now);
  const row = (id, body, login = 'web-everything') => ({ ...trusted(body, id), author: { login }, createdAt: at });
  const begin = id => row(id, `🔒 conveyor fix-begin — fix claim held\n\n**Branch:** \`lane/fixture\` at \`${H.slice(0, 9)}\``);
  const terminal = (id, head = null) => row(id, buildStandDownComment({ reason: 'needs-judgment', head }));
  const ruling = (id = 'A', over = {}) => row(id, buildOperatorAnswer({ ...record, standDownId: 'N',
    disposition: 'rearm-review', noCodeOwed: true, head: H, ...over }), 'chalbert');
  const thread = () => [row('V', '🔁 review — changes requested'), begin('B'), terminal('L'),
    row('F', '🔓 conveyor fix-end — fix claim released'), terminal('N', H), ruling()];
  const digest = (cs, from = cs.findIndex(c => c.id === 'L'), to = cs.findIndex(c => c.id === 'N')) =>
    createHash('sha256').update(JSON.stringify(cs.slice(from, to + 1).map(c => [String(c.id), c.body]))).digest('hex');
  const rest = cs => cs.map(({ id, author, createdAt, ...c }, i) => ({ ...c, id: i + 1234, node_id: id, user: author, created_at: createdAt }));
  const candidates = (cs, over = {}) => releaseCore.legacyReleaseCandidates(cs, {
    candidateIndices: over.candidateIndices ?? reconcileCore.unresolvedStandDownIndices(cs), targetIndex: cs.findIndex(c => c.id === 'N'),
    answer: parseOperatorAnswer(cs.find(c => c.id === 'A')), headRefOid: H, headChangedAt: date, ...over,
  });
  const fake = (cs = thread(), over = {}) => {
    const rows = rest(cs);
    const gh = vi.fn(a => {
      if (a[0] === 'pr' && a[1] === 'view') return JSON.stringify(a[a.indexOf('--json') + 1] === 'headRefOid'
        ? { headRefOid: H } : { comments: cs.slice(0, 100), headRefOid: H, labels: [], ...over.view });
      if (a[0] === 'api' && a[1] === 'graphql') return JSON.stringify({ data: { repository: { pullRequest: {
        comments: { totalCount: over.count ?? cs.length },
      } } } });
      if (a[0] === 'api' && a[1].includes('/comments?')) {
        if (over.readError) throw Error('comments timed out\nprivate diagnostics');
        const page = Number(new URL(a[1], 'https://fixture.invalid/').searchParams.get('page'));
        return JSON.stringify(rows.slice((page - 1) * 100, page * 100));
      }
      if (a[0] === 'api' && a[1].includes('/git/commits/')) {
        if (over.dateError) throw Error('date timed out');
        return JSON.stringify({ sha: H, committer: { date } });
      }
      if (a[0] === 'pr' && a[1] === 'comment') return 'posted';
      throw Error('undeclared fixture gh call: ' + JSON.stringify(a));
    });
    return gh;
  };
  const writes = gh => gh.mock.calls.filter(([a]) => a[0] === 'pr' && a[1] === 'comment');
  const invoke = (gh, flags = ['--release-for=A', '--preview']) => runStandDownAnswer([...argv, ...flags], { gh, now: () => now });
  const noCode = ['--disposition=rearm-review', '--no-code-owed'];

  it('release preview: #7483 shape lists the earlier unbound stand-down as eligible with its span digest and writes nothing', () => {
    const cs = thread(), gh = fake(cs), d = digest(cs);
    expect(JSON.parse(invoke(gh))).toEqual({ ok: true, preview: true, pr: 3181, releaseFor: 'A', head: H,
      commentsComplete: true, eligibleReleases: [{ id: 'L', eligible: true, why: null, digest: d }],
      releasesFlag: `--releases=L@${d}`, leftover: [] });
    expect(writes(gh)).toEqual([]);
    expect(gh.mock.calls.filter(([a]) => JSON.stringify(a) === JSON.stringify(GH_ARGV.readCommentsTotalCount('web-everything/web-everything', '3181')))).toHaveLength(1);
    expect(gh.mock.calls.filter(([a]) => a[1]?.includes('/git/commits/'))).toHaveLength(1);
  });
  it('pre-post check: an ordinary answer that would leave a stand-down unresolved is refused', () => {
    const crossing = thread().slice(0, -1); crossing.splice(3, 0, begin('B2'));
    // C1b's claimed implicit cover is absent on this base: its unchanged consumer
    // suite requires L to stay held even in the fix-end/re-record shape.
    for (const cs of [crossing, thread().slice(0, -1)]) {
      for (const flags of [noCode, [...noCode, '--preview'], ['--disposition=rearm-review']]) {
        const gh = fake(cs);
        expect(() => invoke(gh, flags)).toThrow('answer refused: it would leave stand-down(s) L unresolved, so the PR would stay held');
        expect(writes(gh)).toEqual([]);
      }
    }
  });
  it('D1: hashes only normalized ids and bodies, binding edits and deletions in the inclusive span', () => {
    const cs = thread(), d = digest(cs);
    expect(releaseCore.releaseSpanDigest(cs, 2, 4)).toBe(d);
    expect(releaseCore.releaseSpanDigest(structuredClone(cs), 2, 4)).toBe(d);
    for (const i of [2, 3, 4]) {
      const changed = structuredClone(cs); changed[i].body += ' edited';
      expect(releaseCore.releaseSpanDigest(changed, 2, 4)).not.toBe(d);
    }
    const deleted = cs.filter(c => c.id !== 'F');
    expect(releaseCore.releaseSpanDigest(deleted, 2, 3)).not.toBe(d);
    const metadata = cs.map(c => ({ ...c, author: { login: 'other' }, createdAt: 'garbage' }));
    expect(releaseCore.releaseSpanDigest(metadata, 2, 4)).toBe(d);
    expect(releaseCore.releaseSpanDigest(readCompletePrComments('3181', { repo: 'web-everything/web-everything', gh: a => JSON.parse(fake(cs)(a)) }), 2, 4)).toBe(d);
    expect(releaseCore.releaseSpanDigest(rest(cs), 2, 4)).not.toBe(d);
  });
  it.each([[4, 2], [-1, 4], [2, 6], [1.5, 4], [NaN, 4], ['2', 4], [2, NaN], [2, 3.5], [2, '4']])('D1: refuses invalid span %s..%s', (from, to) => {
    expect(releaseCore.releaseSpanDigest(thread(), from, to)).toBeNull();
  });
  it('D1: refuses missing ids, non-string bodies and non-arrays', () => {
    for (const change of [{ id: null }, { id: undefined }, { body: null }, { body: 42 }]) {
      const cs = thread(); Object.assign(cs[3], change);
      expect(releaseCore.releaseSpanDigest(cs, 2, 4)).toBeNull();
    }
    for (const cs of [null, undefined, {}]) expect(releaseCore.releaseSpanDigest(cs, 0, 0)).toBeNull();
    const sparse = thread(); delete sparse[3];
    expect(releaseCore.releaseSpanDigest(sparse, 2, 4)).toBeNull();
  });
  it('E0/E11: lists strict candidates oldest first with distinct span digests', () => {
    const cs = thread(); cs.splice(3, 0, terminal('L2'));
    expect(candidates(cs)).toEqual(['L', 'L2'].map(id => ({ id, index: cs.findIndex(c => c.id === id), eligible: true,
      why: null, digest: digest(cs, cs.findIndex(c => c.id === id)) })));
    expect(new Set(candidates(cs).map(c => c.digest)).size).toBe(2);
  });
  it.each([
    ['no-code ruling missing', 'answer', cs => cs[5] = ruling('A', { noCodeOwed: undefined, head: undefined })],
    ['answer head moved', 'answer', cs => cs[5] = ruling('A', { head: 'a'.repeat(40) })],
    ['target headless', 'answer', cs => cs[4] = terminal('N')],
    ['target head moved', 'answer', cs => cs[4] = terminal('N', 'a'.repeat(40))],
    ['legacy timestamp missing', 'head-evidence', cs => delete cs[2].createdAt],
    ['legacy has head', 'unbound', cs => cs[2] = terminal('L', H)],
    ['latest claim differs', 'raised-at-head', cs => cs[1].body = cs[1].body.replace(H.slice(0, 9), 'a'.repeat(9))],
    ['no claim', 'raised-at-head', cs => cs[1].body = 'unrelated'],
    ['untrusted target even with viewerDidAuthor', 'answer', cs => { cs[4].author.login = 'outsider'; cs[4].viewerDidAuthor = true; }],
  ])('E1-E9: %s refuses at %s', (_name, why, mutate) => {
    const cs = thread(); mutate(cs);
    expect(candidates(cs)).toEqual([expect.objectContaining({ id: 'L', eligible: false, why })]);
  });
  it.each([null, 'garbage', '2026-11-25T18:56:00Z'])('E: missing, invalid or later head date %s refuses', headChangedAt => {
    expect(candidates(thread(), { headChangedAt })[0]).toMatchObject({ eligible: false, why: 'head-evidence' });
  });
  it.each([
    ['fix-begin', () => begin('B2')], ['changes', () => row('V2', '🔁 review — changes requested')],
    ['accepted', () => row('V2', '✅ human review — accepted')], ['rearm', () => row('R', REARM_COMMENT_MARKER)],
    ['no-change', () => row('R', NO_CHANGE_COMMENT_MARKER)],
    ['receipt', () => row('R', releaseCore.NO_CODE_REARM_RECEIPT('earlier', H))],
    ['answer', () => ruling('A2')], ['headed terminal', () => terminal('N2', H)],
  ])('E: intervening %s refuses at between', (_name, make) => {
    const cs = thread(); cs.splice(3, 0, make());
    expect(candidates(cs)[0]).toMatchObject({ eligible: false, why: 'between' });
  });
  it('E: a null digest and a throwing row refuse, and untrusted boundaries stay inert', () => {
    const cs = thread(); cs[3].id = null;
    expect(candidates(cs)[0]).toMatchObject({ eligible: false, why: 'digest', digest: null });
    const broken = thread(); Object.defineProperty(broken[2], 'createdAt', { get() { throw Error('unreadable'); } });
    expect(candidates(broken, { candidateIndices: [2] })[0]).toMatchObject({ eligible: false, why: 'unreadable' });
    const inert = thread(); inert.splice(3, 0, { ...begin('untrusted'), author: { login: 'outsider' }, viewerDidAuthor: true });
    expect(candidates(inert)[0].eligible).toBe(true);
  });
  it('E10: excludes untrusted legacy records and records after the target', () => {
    const cs = thread(); cs[2].author.login = 'outsider'; cs.push(terminal('later'));
    expect(candidates(cs)).toEqual([]);
    cs[2].viewerDidAuthor = true;
    expect(candidates(cs)[0]).toMatchObject({ eligible: false, why: 'unbound' });
  });
  it('X1/R0b: index extraction preserves counts and planner holds without a release; a content-bound listing releases L', () => {
    for (const cs of [thread(), [...thread(), row('later', 'operator preview only')], [terminal('L')], []]) {
      const options = { headRefOid: H, headChangedAt: date, lapseOnNewHead: 'off' };
      expect(reconcileCore.unresolvedStandDownIndices(cs, options).length).toBe(countUnresolvedStandDowns(cs, options));
    }
    for (const cs of [null, undefined, {}]) expect(reconcileCore.unresolvedStandDownIndices(cs)).toEqual([]);
    for (const cs of [thread(), [...thread(), row('later', 'operator preview only')]]) {
      expect(countUnresolvedStandDowns(cs, { headRefOid: H, headChangedAt: date })).toBe(1);
      expect(planReconcile({ repo: 'we', prs: [{ ...pr(cs), headRefOid: H, headChangedAt: date }], agents: [], now,
        ciHealBudget: { cap: 3, capSource: 'fixture', resetOnFixHead: true, resetSource: 'fixture' },
        ciHealBudgetRestore: false, verdictSettings: {}, codeqlOwnBudget: false,
        reviewLabelHeal: 'off', standDownHoldsAcrossHeads: { value: false, source: 'fixture' },
        shadowDeps: { mode: 'off' }, requiredChecks: ['test'], reviewTiming: { startAfter: 'ci-green' },
      }).refusals)
        .toContainEqual(expect.objectContaining({ kind: 'stood-down', standDowns: 1 }));
    }
    const cs = thread();
    cs.push(row('R', releaseCore.buildStandDownRelease({ answerId: 'A', answerDigest: createHash('sha256').update(cs[5].body).digest('hex'),
      standDownId: 'N', releases: [{ id: 'L', digest: digest(cs) }], head: H, reason, actor: record.actor, channel: record.channel })));
    expect(countUnresolvedStandDowns(cs, { headRefOid: H, headChangedAt: date })).toBe(0);
  });
  it('P2: pending no-code answer previews the exact eligible set without an answer body', () => {
    const cs = thread().slice(0, -1), gh = fake(cs);
    const out = JSON.parse(invoke(gh, [...noCode, `--releases=L@${digest(cs)}`, '--preview']));
    expect(out).toMatchObject({ target: 'N', leftover: [], commentsComplete: true });
    expect(out).not.toHaveProperty('body'); expect(writes(gh)).toEqual([]);
  });
  it.each(['missing', 'extra', 'digest'])('P2: refuses %s in the exact set and names E', kind => {
    const cs = thread(), d = digest(cs);
    const releases = kind === 'missing' ? `other@${d}` : kind === 'extra' ? `L@${d},other@${d}` : `L@${'0'.repeat(64)}`;
    const gh = fake(cs);
    expect(() => invoke(gh, ['--release-for=A', `--releases=${releases}`, '--preview'])).toThrow(`eligible releases are L@${d}; --releases must equal them`);
    expect(writes(gh)).toEqual([]);
  });
  it('P3b: --release-for without --releases still refuses before any IO; a complete exact-set write posts exactly one comment', () => {
    for (const flags of [['--release-for=A'], [...noCode, `--releases=L@${'0'.repeat(64)}`]]) {
      const gh = vi.fn(); expect(() => invoke(gh, flags)).toThrow('a write requires both --release-for and --releases');
      expect(gh).not.toHaveBeenCalled();
    }
    const cs = thread(), gh = fake(cs);
    expect(invoke(gh, ['--release-for=A', `--releases=L@${digest(cs)}`])).toBe('posted');
    expect(writes(gh)).toHaveLength(1);
  });
  it.each([
    ['--release-for=A', '--disposition=rearm-review'], ['--release-for=A', '--no-code-owed'],
    [`--releases=L@${'0'.repeat(64)}`],
  ])('P4: release flag combinations refuse before IO (%s)', (...flags) => {
    const gh = vi.fn(); expect(() => invoke(gh, [...flags, '--preview'])).toThrow(/release refused:/); expect(gh).not.toHaveBeenCalled();
  });
  it.each([
    ['--releases='], [`--releases=a@${'a'.repeat(64)},,b@${'b'.repeat(64)}`],
    [`--releases=${Array.from({ length: 21 }, (_, i) => `c${i}@${'a'.repeat(64)}`).join(',')}`],
    [`--releases=a@${'a'.repeat(64)},a@${'b'.repeat(64)}`], [`--releases=a@${'a'.repeat(63)}`],
    [`--releases=a@${'A'.repeat(64)}`], [`--releases=a b@${'a'.repeat(64)}`],
  ])('P4b: malformed releases refuse before IO: %s', flag => {
    const gh = vi.fn(); expect(() => invoke(gh, [flag, '--preview'])).toThrow('release refused: --releases must list 1-20 unique <id>@<sha256> entries');
    expect(gh).not.toHaveBeenCalled();
  });
  it.each(['--release-for=', '--release-for=a b'])('P4b: malformed answer id refuses before IO: %s', flag => {
    const gh = vi.fn(); expect(() => invoke(gh, [flag, '--preview'])).toThrow('--release-for must be a comment id'); expect(gh).not.toHaveBeenCalled();
  });
  it('P4b: duplicate releases use the existing duplicate argument refusal', () => {
    const gh = vi.fn(), flag = `--releases=a@${'a'.repeat(64)}`;
    expect(() => invoke(gh, [flag, flag, '--preview'])).toThrow(`unknown or duplicate argument: ${flag}`); expect(gh).not.toHaveBeenCalled();
  });
  it.each([
    ['missing', cs => cs.pop(), 'answer was not found'],
    ['non-latest', cs => cs.push(ruling('A2')), 'latest operator answer'],
    ['not no-code', cs => cs[5] = ruling('A', { noCodeOwed: undefined, head: undefined }), 'head-bound no-code rearm-review answer'],
    ['moved head', cs => cs[5] = ruling('A', { head: 'a'.repeat(40) }), 'answer head does not match the live head'],
    ['missing terminal', cs => cs[4].body = 'not a terminal record', 'earlier terminal stand-down'],
  ])('P4: %s answer refuses', (_name, mutate, message) => {
    const cs = thread(); mutate(cs); const gh = fake(cs);
    expect(() => invoke(gh)).toThrow(message); expect(writes(gh)).toEqual([]);
  });
  it.each([undefined, {}, [{}], [{ name: 42 }]].map(labels => ({ labels })))('P4c: unreadable labels $labels refuse', ({ labels }) => {
    const gh = fake(thread(), { view: { labels } }); expect(() => invoke(gh)).toThrow('PR labels were not returned completely'); expect(writes(gh)).toEqual([]);
  });
  it.each(['red-team:blocked', 'red-team:pending'])('P6: %s refuses after the complete read', name => {
    const gh = fake(thread(), { view: { labels: [{ name }] } }); expect(() => invoke(gh)).toThrow(name); expect(writes(gh)).toEqual([]);
  });
  it.each([{ count: 5 }, { readError: true }])('P5: incomplete or timed-out thread refuses (%s)', over => {
    const gh = fake(thread(), over); expect(() => invoke(gh)).toThrow('release refused: the complete comment thread could not be read'); expect(writes(gh)).toEqual([]);
  });
  it('P5: a full tenth page refuses with an operator-visible page-cap reason', () => {
    const cs = Array.from({ length: 1000 }, (_, i) => row(`f${i}`, 'filler')), gh = fake(cs);
    expect(() => invoke(gh)).toThrow('complete comment thread could not be read (comment evidence exceeds page cap)');
    expect(gh.mock.calls.filter(([a]) => a[1]?.includes('/comments?'))).toHaveLength(10); expect(writes(gh)).toEqual([]);
  });
  it('P7: failed head-date evidence leaves no eligible candidates and refuses', () => {
    expect(candidates(thread(), { headChangedAt: null })[0]).toMatchObject({ why: 'head-evidence', eligible: false });
    const gh = fake(thread(), { dateError: true }); expect(() => invoke(gh)).toThrow('no earlier stand-down is eligible for release'); expect(writes(gh)).toEqual([]);
  });
  it('P8: an exact eligible set still refuses the earlier ineligible leftover', () => {
    const cs = [begin('B'), terminal('L2'), begin('B2'), terminal('L'), terminal('N', H), ruling()];
    expect(candidates(cs).map(({ id, eligible, why }) => ({ id, eligible, why }))).toEqual([
      { id: 'L2', eligible: false, why: 'between' }, { id: 'L', eligible: true, why: null },
    ]);
    const gh = fake(cs); expect(() => invoke(gh, ['--release-for=A', `--releases=L@${digest(cs)}`, '--preview']))
      .toThrow('answer refused: it would leave stand-down(s) L2 unresolved, so the PR would stay held'); expect(writes(gh)).toEqual([]);
  });
  it.each([false, true])('C1c: beyond 100 rows uses count-proved comments before selecting N (bad count %s)', mismatch => {
    const cs = [...Array.from({ length: 124 }, (_, i) => row(`f${i}`, 'filler')), ...thread().slice(0, -1)];
    cs.splice(127, 0, begin('B2')); expect(cs).toHaveLength(130);
    const gh = fake(cs, mismatch ? { count: 129 } : {});
    expect(() => invoke(gh, noCode)).toThrow(mismatch ? 'answer refused: the complete comment thread could not be read'
      : 'answer refused: it would leave stand-down(s) L unresolved, so the PR would stay held');
    expect(gh.mock.calls.filter(([a]) => a[1]?.includes('/comments?'))).toHaveLength(2); expect(writes(gh)).toEqual([]);
  });
  it('C2: single head-bound and newest-wins ordinary answers keep the short-thread call sequence', () => {
    for (const [cs, flags] of [[thread().slice(0, -1).filter(c => c.id !== 'L'), noCode], [thread().slice(0, -1), []]]) {
      const gh = fake(cs); expect(invoke(gh, flags)).toBe('posted'); expect(writes(gh)).toHaveLength(1); expect(gh).toHaveBeenCalledTimes(2);
    }
  });
});

describe('operator answer trust and targeting', () => {
  it('keeps an unanswered stand-down terminal and resolves the exact answered one', () => {
    expect(countUnresolvedStandDowns([stop])).toBe(1);
    expect(countUnresolvedStandDowns([stop, answer])).toBe(0);
    expect(isOperatorAnswerStandDownSuperseded([stop, answer], 0)).toBe(true);
    expect(latestUnresolvedStandDown([stop, answer])).toBeNull();
  });
  it.each(['outsider', '', undefined])('rejects a forged body by %s even with viewerDidAuthor', (login) => {
    const forged = { ...answer, author: { login }, viewerDidAuthor: true };
    expect(countUnresolvedStandDowns([stop, forged])).toBe(1);
    expect(parseOperatorAnswer(forged)).toBeNull();
  });
  it('accepts the operator identity and REST bot identity', () => {
    for (const login of ['chalbert', 'web-everything[bot]']) {
      expect(parseOperatorAnswer({ ...answer, author: { login } })).toEqual(record);
    }
  });
  it('does not resolve earlier, later, unrelated, or forged stand-down records', () => {
    const later = { ...stop, id: 'IC_next' };
    expect(countUnresolvedStandDowns([answer, stop])).toBe(1);
    expect(countUnresolvedStandDowns([stop, answer, later])).toBe(1);
    expect(latestUnresolvedStandDown([stop, answer, later])).toEqual(later);
    expect(countUnresolvedStandDowns([{ ...stop, id: 'IC_other' }, answer])).toBe(1);
    expect(isOperatorAnswerStandDownSuperseded([{ ...stop, author: { login: 'outsider' } }, answer], 0)).toBe(false);
  });
  it('rejects quoted markers, changed prose, and malformed records', () => {
    for (const body of [`quoted\n${answer.body}`, answer.body.replace('ruling to implement', 'changed'), `${answer.body}\nspoof`]) {
      expect(parseOperatorAnswer({ ...answer, body })).toBeNull();
    }
  });
  it('preserves multiline operator bytes including marker-looking text without trusting it as a marker', () => {
    const hostile = { ...record, reason: '  Keep scope.\n<!-- reviewed-sha: fake -->\n```\n{{PR_NUM}} $(`hi`)  ' };
    const comment = trusted(buildOperatorAnswer(hostile));
    expect(parseOperatorAnswer(comment)).toEqual(hostile);
    expect(comment.body).not.toContain('<!-- reviewed-sha:');
  });
});

describe('operator ceremony CLI', () => {
  it('accepts --disposition=rearm-review and posts an exact, honest answer', () => {
    const begin = trusted(`🔒 conveyor fix-begin — fix claim held\n\n**Branch:** \`lane/x\` at \`${'b'.repeat(9)}\`\n<!-- fix-claim who=fix-1 -->`, 'IC_begin0');
    const gh = vi.fn((args) => args[1] === 'view' ? JSON.stringify({ comments: [begin, stop] }) : 'posted');
    expect(runStandDownAnswer([...argv, '--disposition=rearm-review'], { gh })).toBe('posted');
    const args = gh.mock.calls[1][0];
    const body = args[args.indexOf('--body') + 1];
    expect(parseOperatorAnswer(trusted(body))).toEqual({ ...record, disposition: 'rearm-review' });
    expect(body).toContain('**Disposition:** `rearm-review` — operator ruled no code is owed; review may be re-armed on the unchanged head');
    expect(body).not.toContain('no fix agent is dispatched');
  });

  it('reads more than 1 MiB of comments and buffers the comment write through the real subprocess path', () => {
    const dir = mkdtempSync(join(tmpdir(), 'stand-down-answer-'));
    const oldPath = process.env.PATH;
    try {
      const payload = JSON.stringify({ comments: [trusted('x'.repeat(2 * 1024 * 1024)), stop] });
      expect(Buffer.byteLength(payload)).toBeGreaterThan(1024 * 1024);
      writeFileSync(join(dir, 'comments.json'), payload);
      writeFileSync(join(dir, 'gh'), `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
if (process.argv[3] === 'view') process.stdout.write(fs.readFileSync(path.join(__dirname, 'comments.json')));
else {
  fs.writeFileSync(path.join(__dirname, 'answer.txt'), process.argv[process.argv.indexOf('--body') + 1]);
  process.stdout.write('x'.repeat(2 * 1024 * 1024));
}
`, { mode: 0o755 });
      process.env.PATH = `${dir}:${oldPath}`;
      expect(runStandDownAnswer(argv)).toHaveLength(2 * 1024 * 1024);
      expect(parseOperatorAnswer(trusted(readFileSync(join(dir, 'answer.txt'), 'utf8')))).toEqual(record);
    } finally {
      if (oldPath === undefined) delete process.env.PATH;
      else process.env.PATH = oldPath;
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it('names a failed comments read in one line and performs no write', () => {
    const gh = vi.fn(() => { throw new Error('spawnSync gh ENOBUFS\nlarge subprocess diagnostics'); });
    expect(() => runStandDownAnswer(argv, { gh })).toThrow(
      /^Could not read comments for web-everything\/web-everything PR #3181: spawnSync gh ENOBUFS$/,
    );
    expect(gh).toHaveBeenCalledTimes(1);
  });
  it('keeps #3507’s later-cycle stand-down unresolved and posts an answer to that exact comment', () => {
    const { comments } = structuredClone(standDown3507);
    const target = comments.at(-1);
    expect(latestUnresolvedStandDown(comments)).toEqual(target);
    expect(countUnresolvedStandDowns(comments)).toBe(1);
    const gh = vi.fn((args) => {
      if (args[1] === 'view') return JSON.stringify({ comments });
      comments.push(trusted(args[args.indexOf('--body') + 1]));
      return 'posted';
    });
    expect(runStandDownAnswer(['3507', ...argv.slice(1)], { gh })).toBe('posted');
    expect(parseOperatorAnswer(comments.at(-1))).toEqual({ ...record, standDownId: target.id });
    expect(countUnresolvedStandDowns(comments)).toBe(0);
    expect(latestUnresolvedStandDown(comments)).toBeNull();
    expect(gh).toHaveBeenCalledTimes(2);
  });
  it.each(['reason', 'actor', 'channel', 'repo'])('refuses missing/blank --%s before IO', (key) => {
    for (const replacement of [null, `--${key}=   `]) {
      const args = argv.filter((a) => !a.startsWith(`--${key}=`));
      if (replacement) args.push(replacement);
      const gh = vi.fn();
      expect(() => runStandDownAnswer(args, { gh })).toThrow(`--${key}`);
      expect(gh).not.toHaveBeenCalled();
    }
  });
  it.each([[[]], [[stop, answer]]])('refuses with no unresolved stand-down', (comments) => {
    const gh = vi.fn(() => JSON.stringify({ comments }));
    expect(() => runStandDownAnswer(argv, { gh })).toThrow('no unresolved stand-down');
    expect(gh).toHaveBeenCalledTimes(1);
  });
  it('posts ONE comment against the latest unresolved stop; a rerun refuses', () => {
    const comments = [stop, { ...stop, id: 'IC_latest' }];
    const gh = vi.fn((args) => {
      if (args[1] === 'view') return JSON.stringify({ comments });
      const body = args[args.indexOf('--body') + 1];
      comments.push(trusted(body));
      return 'posted';
    });
    expect(runStandDownAnswer(argv, { gh })).toBe('posted');
    expect(gh.mock.calls.filter(([args]) => args[1] === 'comment')).toHaveLength(1);
    expect(parseOperatorAnswer(comments.at(-1))).toEqual({ ...record, standDownId: 'IC_latest' });
    // NEWEST WINS (live plateau #220, 2026-10-10): answering the latest stop also clears every older one — an
    // older record left standing refused the PR `stood-down` forever after the operator had answered.
    expect(countUnresolvedStandDowns(comments)).toBe(0);
    const single = [stop];
    const once = (args) => {
      if (args[1] === 'view') return JSON.stringify({ comments: single });
      single.push(trusted(args.at(-1))); return '';
    };
    runStandDownAnswer(argv, { gh: once });
    expect(() => runStandDownAnswer(argv, { gh: once })).toThrow('no unresolved');
  });
  it('fails closed on missing comments, missing ids, failed reads, and failed writes', () => {
    for (const snapshot of [{}, { comments: [{ ...stop, id: undefined }] }]) {
      const gh = vi.fn(() => JSON.stringify(snapshot));
      expect(() => runStandDownAnswer(argv, { gh })).toThrow();
      expect(gh).toHaveBeenCalledTimes(1);
    }
    const gh = vi.fn(() => { throw new Error('read failed'); });
    expect(() => runStandDownAnswer(argv, { gh })).toThrow('read failed');
    const writeFailure = vi.fn((args) => {
      if (args[1] === 'view') return JSON.stringify({ comments: [stop] });
      throw new Error('ambiguous write');
    });
    expect(() => runStandDownAnswer(argv, { gh: writeFailure })).toThrow('ambiguous write');
    expect(writeFailure).toHaveBeenCalledTimes(2);
  });
});

it('reconciles the answered PR into a fix and carries the verbatim ruling through planning into the spawned brief', () => {
  const plan = (comments) => planReconcile({ prs: [pr(comments)], agents: [], durableCounts: {}, now: Date.now() });
  expect(plan([stop]).refusals[0].kind).toBe('stood-down');
  const result = plan([stop, answer]);
  expect(result.refusals).toEqual([]);
  expect(result.dispatch).toHaveLength(1);
  expect(result.dispatch[0]).toMatchObject({ kind: 'fix', operatorAnswer: record });
  const { planned } = planFixesFromReconcile(result.dispatch, () => null, () => [], () => [], 'we', () => ['scripts/prepare.mjs']);
  expect(planned[0].operatorAnswer).toEqual(record);
  const spawnAgent = vi.fn(() => '');
  dispatchFix({ ...planned[0], lane: 9 }, {
    root: '/repo', readBrief: () => 'Fix PR {{PR_NUM}}', mintSessionId: () => 'answer-test', spawnAgent,
    acquireClaim: () => ({ ok: true }), releaseClaim: () => {},
    ensureSessionCwd: (cwd) => cwd, sessionCwdFor: () => '/tmp/answer-test',
    resolveSettingsEnv: () => ({}), isolateSession: () => ({ worktreeSettings: {} }),
  });
  const prompt = spawnAgent.mock.calls[0][0].at(-1);
  expect(prompt).toContain(reason);
  expect(prompt.indexOf(reason)).toBeLessThan(prompt.indexOf('Fix PR 3181'));
  expect(prompt).toContain('lifecycle fields');
});


it('carries the ruling into an ownership-confirmed resumed fix as well', () => {
  const candidate = 'cand-0000-0000-0000-000000000000';
  const head = 'deadbeef'.repeat(5);
  // This prompt fixture uses a synthetic lane; real permission migration is covered in reconcile-fix-dispatch.test.mjs.
  const grantConflictHelper = vi.fn(() => ({ ok: true }));
  const spawnAgent = vi.fn(() => 'backgrounded · candxxxx\n');
  const result = tryResumeFix({ pr: 3181, itemNum: null, laneRef: 'lane/answer-test', scope: ['we:scripts/prepare.mjs'],
    isConflict: true, body: buildAuthorActorMarker(candidate), headRefOid: head, operatorAnswer: record }, {
    root: '/repo', spawnAgent, grantConflictHelper,
    listAgentsAll: () => [{ sessionId: candidate, id: 'candxxxx', cwd: '/lanes/lane-4', name: 'fix-3181' }],
    resolveHead: () => head, acquireClaim: () => ({ ok: true }), releaseClaim: () => {},
    ensureSessionCwd: (cwd) => cwd, sessionCwdFor: () => '/tmp/answer-resume',
  });
  expect(result.resumed).toBe(true);
  expect(grantConflictHelper).toHaveBeenCalledTimes(1);
  expect(grantConflictHelper).toHaveBeenCalledWith('/lanes/lane-4');
  expect(spawnAgent).toHaveBeenCalledTimes(1);
  expect(spawnAgent.mock.calls[0][0].at(-1)).toContain(reason);
});

it('passes the most recently posted valid answer even when older holds are answered last', () => {
  const newerStop = { ...stop, id: 'IC_newer' };
  const newerAnswer = trusted(buildOperatorAnswer({ ...record, standDownId: newerStop.id, reason: 'Second question answered first.' }));
  expect(latestOperatorAnswer([stop, newerStop, newerAnswer, answer])).toEqual(record);
});

import { buildLoadFlakeResolvedComment } from '../stand-down.mjs';
it('exhausted load retries are terminal until the operator answers', () => {
  const exhausted = trusted(buildLoadFlakeResolvedComment({ altSha: '9202eee8a', result: 'exhausted' }), record.standDownId);
  expect(countUnresolvedStandDowns([exhausted])).toBe(1);
  expect(latestUnresolvedStandDown([exhausted])).toEqual(exhausted);
  expect(countUnresolvedStandDowns([exhausted, answer])).toBe(0);
});

describe('rearm-review re-answer supersedes an answered stand-down (#6748 deadlock)', () => {
  const fixBegin = trusted(`🔒 conveyor fix-begin — fix claim held\n\n**Branch:** \`lane/x\` at \`${'b'.repeat(9)}\`\n<!-- fix-claim who=fix-1 -->`, 'IC_begin');
  const dated = (c, createdAt) => ({ ...c, createdAt });
  const view = (over = {}) => ({
    comments: [dated(fixBegin, '2026-11-14T09:30:00Z'), dated(stop, '2026-11-14T10:00:00Z'), dated(answer, '2026-11-14T10:05:00Z')],
    labels: [{ name: 'status:answered-waiting-fixer' }],
    commits: [{ committedDate: '2026-11-14T09:00:00Z', oid: 'b'.repeat(40) }],
    headRefOid: 'b'.repeat(40),
    ...over,
  });
  const run = (snapshot, extra = ['--disposition=rearm-review']) => {
    const gh = vi.fn((args) => args[0] === 'api' ? JSON.stringify({ sha: snapshot.commits?.at(-1)?.oid ?? snapshot.headRefOid, committer: { date: snapshot.commits?.at(-1)?.committedDate } }) : args[1] === 'view' ? JSON.stringify(snapshot) : 'posted');
    return { gh, call: () => runStandDownAnswer([...argv, ...extra], { gh }) };
  };
  it.each([
    ['an unresolved stand-down', false, 'web-everything'],
    ['an already answered stand-down', true, 'web-everything'],
    ['an unresolved stand-down via the App bot', false, 'web-everything[bot]'],
    ['an already answered stand-down via the App bot', true, 'web-everything[bot]'],
  ])('the operator relay posts an answer the guard accepts for %s', (_name, alreadyAnswered, login) => {
    const snapshot = view();
    if (!alreadyAnswered) snapshot.comments.pop();
    const gh = vi.fn((args) => {
      if (args[0] === 'api') return JSON.stringify({ sha: snapshot.commits?.at(-1)?.oid, committer: { date: snapshot.commits?.at(-1)?.committedDate } });
      if (args[1] === 'view') return JSON.stringify(snapshot);
      // The documented relay inherits automation credentials; --actor names the operator, not the poster.
      snapshot.comments.push({ ...trusted(args[args.indexOf('--body') + 1], 'IC_relay'), author: { login } });
      return 'posted';
    });
    expect(runStandDownAnswer([...argv, '--disposition=rearm-review'], { gh })).toBe('posted');
    expect(parseOperatorAnswer(snapshot.comments.at(-1))).toMatchObject({ actor: 'chalbert', disposition: 'rearm-review' });
    expect(latestUnresolvedStandDown(snapshot.comments)).toBeNull();
    // Consume the same posted record in the REST shape used by the production rearm CLI.
    const restComments = snapshot.comments.map(({ author, id, ...c }, i) => ({ ...c, user: author, id: i + 1, node_id: id }));
    expect(decideEmptyFixRound({ comments: restComments, liveHead: snapshot.headRefOid }).empty).toBe(false);
    expect(() => runStandDownAnswer([...argv, '--disposition=rearm-review'], { gh })).toThrow('no unresolved stand-down');
    expect(gh.mock.calls.filter(([args]) => args[1] === 'comment')).toHaveLength(1);
    // A later fix-begin still owes a change; the relay cannot be reused to waive that new round.
    expect(decideEmptyFixRound({ comments: [...snapshot.comments, fixBegin], liveHead: snapshot.headRefOid }).empty).toBe(true);
  });
  it('succeeds on an answered stand-down at answered-waiting-fixer on the same head and records the supersede', () => {
    const { gh, call } = run(view());
    expect(call()).toBe('posted');
    const args = gh.mock.calls.find(([a]) => a[1] === 'comment')[0];
    const body = args[args.indexOf('--body') + 1];
    expect(parseOperatorAnswer(trusted(body))).toMatchObject({ standDownId: record.standDownId, disposition: 'rearm-review', supersedes: 'IC_answer' });
    expect(body).toContain('IC_answer');
  });
  const assertRefusalCalls = (gh, _n) => {
    const lookups = gh.mock.calls.filter(([a]) => a[0] === 'api');
    const expectedLookup = ['head moved after the stand-down', 'commit date unreadable', 'last commit is not the live head'].includes(_n);
    expect(lookups).toHaveLength(expectedLookup ? 1 : 0);
    expect(gh.mock.calls.filter(([a]) => a[1] === 'comment')).toHaveLength(0);
    expect(gh.mock.calls.filter(([a]) => a[a.indexOf('--json') + 1] === 'comments,labels,headRefOid')).toHaveLength(1);
    const expected = [['pr', 'view', '3181', '--repo=web-everything/web-everything', '--json', 'comments,labels,headRefOid']];
    if (expectedLookup) expected.push(['api', `repos/web-everything/web-everything/git/commits/${_n === 'last commit is not the live head' ? 'c'.repeat(40) : 'b'.repeat(40)}`]);
    if (_n === 'head moved after the stand-down') expected.push(['pr', 'view', '3181', '--json', 'headRefOid', '--repo=web-everything/web-everything']);
    expect(gh).toHaveBeenCalledTimes(expected.length);
    expect(gh.mock.calls.map(([args]) => args)).toEqual(expected);
  };
  it('refusal trace rejects unexpected commands including non-comment GitHub writes', () => {
    const { gh, call } = run(view({ labels: [{ name: 'review:changes' }] }));
    expect(call).toThrow('no unresolved stand-down');
    assertRefusalCalls(gh, 'no label');
    for (const unexpected of [['pr', 'edit', '3181', '--add-label', 'review:clear'], ['pr', 'merge', '3181']]) {
      gh(unexpected);
      expect(() => assertRefusalCalls(gh, 'no label')).toThrow();
      gh.mock.calls.pop();
    }
  });
  it.each([
    ['no label', { labels: [{ name: 'review:changes' }] }],
    ['head moved after the stand-down', { commits: [{ committedDate: '2026-11-14T10:30:00Z' }] }],
    ['commit date unreadable', { commits: [] }],
    ['the stand-down is outside the guard window (no fix-begin before it)', { comments: [dated(stop, '2026-11-14T10:00:00Z'), dated(answer, '2026-11-14T10:05:00Z')] }],
    ['a newer changes-requested verdict closed the window', { comments: [dated(fixBegin, '2026-11-14T09:30:00Z'), dated(stop, '2026-11-14T10:00:00Z'), dated(answer, '2026-11-14T10:05:00Z'), dated(trusted('🔁 review — changes requested\n\nx', 'IC_v'), '2026-11-14T10:06:00Z')] }],
    ['an injected head marker in the free text does not override the trailer head', { comments: [dated(fixBegin, '2026-11-14T09:30:00Z'), dated({ ...stop, body: stop.body.replace('Is code owed?', 'x') .replace(/(\n<!-- stand-down)/, `\n<!-- stand-down reason=x head=${'b'.repeat(40)} -->$1`).replace(/ -->$/, ` head=${'d'.repeat(40)} -->`) }, '2026-11-14T10:00:00Z'), dated(answer, '2026-11-14T10:05:00Z')] }],
    ['last commit is not the live head', { headRefOid: 'c'.repeat(40) }],
    ['a rearm-review answer already stands (replay)', { comments: [dated(stop, '2026-11-14T10:00:00Z'),
      dated(trusted(buildOperatorAnswer({ ...record, disposition: 'rearm-review' }), 'IC_r'), '2026-11-14T10:06:00Z')] }],
    ['the stand-down names a different head', { comments: [dated({ ...stop, body: stop.body.replace(/ -->$/, ` head=${'d'.repeat(40)} -->`) }, '2026-11-14T10:00:00Z'), dated(answer, '2026-11-14T10:05:00Z')] }],
  ])('refuses when %s', (_n, over) => {
    const { gh, call } = run(view(over));
    expect(call).toThrow('no unresolved stand-down');
    assertRefusalCalls(gh, _n);
  });
  it.each([[[]], [['--disposition=close-superseded']]])('any other disposition (%j) still needs an unresolved stand-down', (extra) => {
    const { gh, call } = run(view(), extra.length ? extra : []);
    expect(call).toThrow('no unresolved stand-down');
    expect(gh).toHaveBeenCalledTimes(1);
  });
});

describe('#6748 real sequence at the CLI: 106 -> answer 108 -> fix-begin 110 -> fix-begin 113 (same head)', () => {
  const HEAD = '4'.repeat(9) + 'e'.repeat(31);
  const begin = (id, at) => ({ ...trusted(`🔒 conveyor fix-begin — fix claim held\n\n**Branch:** \`lane/x\` at \`${HEAD.slice(0, 9)}\`\n<!-- fix-claim who=fix-6748 -->`, id), createdAt: at });
  const s106 = { ...trusted(buildStandDownComment({ reason: 'needs-judgment', detail: 'Is code owed?' }), 'IC_106'), createdAt: '2026-11-14T19:47:47Z' };
  const a108 = { ...trusted(buildOperatorAnswer({ ...record, standDownId: 'IC_106' }), 'IC_108'), createdAt: '2026-11-14T19:54:00Z' };
  const snap = (extra = []) => ({
    comments: [begin('IC_105', '2026-11-14T19:47:37Z'), s106, a108, begin('IC_110', '2026-11-14T22:49:59Z'), begin('IC_113', '2026-11-14T23:35:29Z'), ...extra],
    labels: [{ name: 'status:answered-waiting-fixer' }], headRefOid: HEAD,
    commits: [{ oid: HEAD, committedDate: '2026-11-14T17:41:22Z' }],
  });
  const post = (snapshot) => {
    const gh = vi.fn((args) => args[0] === 'api' ? JSON.stringify({ sha: snapshot.commits?.at(-1)?.oid ?? snapshot.headRefOid, committer: { date: snapshot.commits?.at(-1)?.committedDate } }) : args[1] === 'view' ? JSON.stringify(snapshot) : 'posted');
    return { gh, call: () => runStandDownAnswer([...argv, '--disposition=rearm-review'], { gh }) };
  };
  it('posts a rearm-review answer that targets 106 and supersedes 108', () => {
    const { gh, call } = post(snap());
    expect(call()).toBe('posted');
    const args = gh.mock.calls.find(([a]) => a[1] === 'comment')[0];
    expect(parseOperatorAnswer(trusted(args[args.indexOf('--body') + 1]))).toMatchObject({ standDownId: 'IC_106', supersedes: 'IC_108', disposition: 'rearm-review' });
  });
  it('the guard accepts exactly the answer the CLI posts', () => {
    const { gh, call } = post(snap());
    call();
    const args = gh.mock.calls.find(([a]) => a[1] === 'comment')[0];
    const posted = { ...trusted(args[args.indexOf('--body') + 1], 'IC_new'), author: { login: 'chalbert' } };
    expect(decideEmptyFixRound({ comments: [...snap().comments, posted], liveHead: HEAD }).empty).toBe(false);
  });
  it('refuses a second rearm-review in the same window', () => {
    const posted = { ...trusted(buildOperatorAnswer({ ...record, standDownId: 'IC_106', disposition: 'rearm-review', supersedes: 'IC_108' }), 'IC_new'), author: { login: 'chalbert' }, createdAt: '2026-11-14T23:50:00Z' };
    const { gh, call } = post(snap([posted, begin('IC_120', '2026-11-14T23:55:00Z')]));
    expect(call).toThrow('no unresolved stand-down');
    expect(gh).toHaveBeenCalledTimes(1);
  });
});

describe('rearm-review on an UNRESOLVED stand-down goes through the same guard window', () => {
  const fixBegin = trusted(`🔒 conveyor fix-begin — fix claim held\n\n**Branch:** \`lane/x\` at \`${'b'.repeat(9)}\`\n<!-- fix-claim who=fix-1 -->`, 'IC_begin');
  const run = (comments) => {
    const gh = vi.fn((args) => args[1] === 'view' ? JSON.stringify({ comments }) : 'posted');
    return { gh, call: () => runStandDownAnswer([...argv, '--disposition=rearm-review'], { gh }) };
  };
  it('refuses an unresolved stand-down the guard would ignore (no fix-begin before it)', () => {
    const { gh, call } = run([stop]);
    expect(call).toThrow(/guard|window/);
    expect(gh).toHaveBeenCalledTimes(1);
  });
  const done = trusted(buildOperatorAnswer({ ...record, disposition: 'rearm-review' }), 'IC_done');
  const later = { ...stop, id: 'IC_later' };
  const renewed = [fixBegin, stop, done, fixBegin, later];
  it('refuses a stale unresolved id outside the latest verdict window without writing', () => {
    const { gh, call } = run([...renewed, trusted('🔁 review — changes requested'), fixBegin]);
    expect(call).toThrow(/guard|window/);
    expect(gh).toHaveBeenCalledTimes(1);
  });
  it('refuses answering the same rearmed stand-down twice after a later fix-begin', () => {
    const { gh, call } = run([fixBegin, stop, done, fixBegin]);
    expect(call).toThrow('no unresolved');
    expect(gh).toHaveBeenCalledTimes(1);
  });
  it.each([false, true])('accepts the newest post-rearm stand-down (already answered: %s)', alreadyAnswered => {
    const comments = [...renewed, fixBegin];
    if (alreadyAnswered) comments.push(trusted(buildOperatorAnswer({ ...record, standDownId: later.id }), 'IC_non_rearm'));
    const snapshot = { comments, labels: [{ name: 'status:answered-waiting-fixer' }],
      headRefOid: 'b'.repeat(40), commits: [{ oid: 'b'.repeat(40), committedDate: '2026-11-14T09:00:00Z' }] };
    snapshot.comments = comments.map(c => ({ ...c, createdAt: '2026-11-14T10:00:00Z' }));
    const gh = vi.fn(args => args[0] === 'api' ? JSON.stringify({ sha: snapshot.commits?.at(-1)?.oid, committer: { date: snapshot.commits?.at(-1)?.committedDate } }) : args[1] === 'view' ? JSON.stringify(snapshot) : 'posted');
    expect(runStandDownAnswer([...argv, '--disposition=rearm-review'], { gh })).toBe('posted');
    const posted = trusted(gh.mock.calls.find(([a]) => a[1] === 'comment')[0].at(-1), 'IC_new');
    expect(parseOperatorAnswer(posted)).toMatchObject({ standDownId: later.id, disposition: 'rearm-review',
      ...(alreadyAnswered ? { supersedes: 'IC_non_rearm' } : {}) });
    expect(decideEmptyFixRound({ comments: [...comments, posted], liveHead: 'b'.repeat(40) }).empty).toBe(false);
    snapshot.comments.push(posted, fixBegin);
    expect(() => runStandDownAnswer([...argv, '--disposition=rearm-review'], { gh })).toThrow('no unresolved');
  });
  it('posts for an unresolved stand-down inside the window, and the guard accepts that answer', () => {
    const { gh, call } = run([fixBegin, stop]);
    expect(call()).toBe('posted');
    const args = gh.mock.calls[1][0];
    const posted = { ...trusted(args[args.indexOf('--body') + 1], 'IC_new'), author: { login: 'chalbert' } };
    expect(decideEmptyFixRound({ comments: [fixBegin, stop, posted], liveHead: 'b'.repeat(40) }).empty).toBe(false);
  });
});


describe('explicit no-code-owed ceremony', () => {
  const HEAD = 'b'.repeat(40);
  const begin = trusted(`🔒 conveyor fix-begin — fix claim held\n\n**Branch:** \`lane/x\` at \`${HEAD.slice(0, 9)}\`\n<!-- fix-claim who=fix-1 -->`, 'IC_begin');
  const rearm = (standDownId) => trusted(buildOperatorAnswer({ ...record, standDownId, disposition: 'rearm-review' }));
  const comments = [begin, stop, rearm(stop.id), begin, { ...stop, id: 'IC_second' }, rearm('IC_second'),
    begin, { ...stop, id: 'IC_third' }];
  // Successful no-code ceremonies now require the stand-down itself to pin the head.
  const headedComments = comments.map(c => c.body === stop.body
    ? { ...c, body: c.body.replace(/ -->$/, ` head=${HEAD} -->`) } : c);
  const args = [...argv, '--disposition=rearm-review', '--no-code-owed'];
  const mock = (labels, thread = comments) => vi.fn(a => a[1] === 'view' ? JSON.stringify({ comments: thread, labels, headRefOid: HEAD }) : 'posted');

  it('refuses noCodeOwed without rearm-review or with a non-boolean value', () => {
    for (const noCodeOwed of [true, false, 'true', null]) {
      expect(() => buildOperatorAnswer({ ...record, noCodeOwed })).toThrow('noCodeOwed');
    }
    expect(() => buildOperatorAnswer({ ...record, disposition: 'close-superseded', noCodeOwed: true })).toThrow('noCodeOwed');
    expect(() => buildOperatorAnswer({ ...record, disposition: 'rearm-review', noCodeOwed: 'true' })).toThrow('noCodeOwed');
  });
  it('rejects invalid, valued, duplicate, and unknown CLI flags before IO', () => {
    for (const flags of [['--no-code-owed'], ['--disposition=close-superseded', '--no-code-owed'],
      ['--disposition=rearm-review', '--no-code-owed=true'],
      ['--disposition=rearm-review', '--no-code-owed', '--no-code-owed'], ['--unknown']]) {
      const gh = vi.fn();
      expect(() => runStandDownAnswer([...argv, ...flags], { gh })).toThrow();
      expect(gh).not.toHaveBeenCalled();
    }
  });
  it('refuses no-code-owed while red-team:blocked stands without writing', () => {
    const gh = mock([{ name: 'red-team:blocked' }]);
    expect(() => runStandDownAnswer(args, { gh })).toThrow('rearm-review --no-code-owed refused: red-team:blocked stands, a fix is owed');
    expect(gh).toHaveBeenCalledTimes(1);
  });
  it('refuses no-code-owed while red-team:pending without writing', () => {
    const gh = mock([{ name: 'red-team:pending' }]);
    expect(() => runStandDownAnswer(args, { gh, readRedTeamStatus: () => ({ status: 'queued' }) })).toThrow('rearm-review --no-code-owed refused: red-team:pending, a security verdict is not final (red-team pass in flight)');
    expect(gh).toHaveBeenCalledTimes(1);
  });
  it.each([false, true])('refuses a moved named head (already answered: %s)', answered => {
    const target = { ...comments.at(-1), body: comments.at(-1).body.replace(/ -->$/, ` head=${'a'.repeat(40)} -->`) };
    const snapshot = { comments: [...comments.slice(0, -1), target, ...(answered ? [rearm(target.id)] : [])],
      labels: [{ name: 'status:answered-waiting-fixer' }], headRefOid: HEAD };
    const gh = vi.fn(a => a[1] === 'view' ? JSON.stringify(snapshot) : 'posted');
    expect(() => runStandDownAnswer(args, { gh })).toThrow('rearm-review --no-code-owed refused: head moved since the stand-down');
    expect(gh).toHaveBeenCalledTimes(1);
  });
  it.each([undefined, '', 'b'.repeat(39), 'g'.repeat(40)])('refuses an unreadable live head without a named head (%s)', headRefOid => {
    const gh = vi.fn(() => JSON.stringify({ comments, labels: [], headRefOid }));
    expect(() => runStandDownAnswer(args, { gh })).toThrow('live head is not a 40-hex SHA');
    expect(gh).toHaveBeenCalledTimes(1);
  });
  it.each([false, true])('refuses a missing prior answer id (named head: %s)', named => {
    const target = { ...comments.at(-1), ...(named ? { body: comments.at(-1).body.replace(/ -->$/, ` head=${HEAD} -->`) } : {}) };
    const prior = { ...rearm(target.id), id: undefined };
    const snapshot = { comments: [...comments.slice(0, -1), target, prior],
      labels: [{ name: 'status:answered-waiting-fixer' }], headRefOid: HEAD };
    const gh = vi.fn(a => a[1] === 'view' ? JSON.stringify(snapshot) : 'posted');
    expect(() => runStandDownAnswer(args, { gh })).toThrow('no unresolved stand-down');
    expect(gh).toHaveBeenCalledTimes(1);
  });
  it.each([undefined, null, [{}]])('refuses no-code-owed with incomplete labels (%j)', labels => {
    const gh = mock(labels);
    expect(() => runStandDownAnswer(args, { gh })).toThrow('labels');
    expect(gh).toHaveBeenCalledTimes(1);
  });
  it('plain rearm still refuses the cap-blocked stand-down', () => {
    const gh = mock([]);
    expect(() => runStandDownAnswer(args.slice(0, -1), { gh })).toThrow('guard would ignore');
    expect(gh).toHaveBeenCalledTimes(1);
  });
  it.each([false, true])('refuses a second no-code-owed override before writing (retry: %s)', retry => {
    const firstOverride = trusted(buildOperatorAnswer({ ...record, standDownId: 'IC_third',
      disposition: 'rearm-review', noCodeOwed: true }), 'IC_override');
    const fourth = { ...stop, id: 'IC_fourth' };
    const ignored = trusted(buildOperatorAnswer({ ...record, standDownId: fourth.id,
      disposition: 'rearm-review', noCodeOwed: true }), 'IC_ignored');
    const snapshot = { comments: [...comments, firstOverride, begin, fourth, ...(retry ? [ignored] : [])]
      .map(c => ({ ...c, createdAt: '2026-11-14T10:00:00Z' })),
      labels: [{ name: 'status:answered-waiting-fixer' }], headRefOid: HEAD,
      commits: [{ oid: HEAD, committedDate: '2026-11-14T09:00:00Z' }] };
    expect(decideEmptyFixRound({ comments: snapshot.comments, liveHead: HEAD }).empty).toBe(true);
    const gh = vi.fn(a => a[1] === 'view' ? JSON.stringify(snapshot) : 'posted');
    expect(() => runStandDownAnswer(args, { gh })).toThrow(retry ? 'no unresolved stand-down' : 'guard would ignore');
    expect(gh).toHaveBeenCalledTimes(1);
  });
  it.each([undefined, 'rearm-review'])('refuses superseding another answer after the override is spent (%s)', disposition => {
    const fourth = { ...stop, id: 'IC_fourth' };
    const snapshot = { comments: [...comments,
      trusted(buildOperatorAnswer({ ...record, standDownId: 'IC_third', disposition: 'rearm-review', noCodeOwed: true }), 'IC_override'),
      begin, fourth, trusted(buildOperatorAnswer({ ...record, standDownId: fourth.id,
        ...(disposition ? { disposition } : {}) }), 'IC_prior')]
      .map(c => ({ ...c, createdAt: '2026-11-14T10:00:00Z' })),
      labels: [{ name: 'status:answered-waiting-fixer' }], headRefOid: HEAD,
      commits: [{ oid: HEAD, committedDate: '2026-11-14T09:00:00Z' }] };
    const gh = vi.fn(() => JSON.stringify(snapshot));
    expect(() => runStandDownAnswer(args, { gh })).toThrow('no unresolved stand-down');
    expect(gh).toHaveBeenCalledTimes(1);
  });
  it('a new changes verdict permits another cap override through the CLI and reader', () => {
    const override = trusted(buildOperatorAnswer({ ...record, standDownId: 'IC_third',
      disposition: 'rearm-review', noCodeOwed: true }), 'IC_override');
    const snapshot = { comments: [...headedComments, override, trusted('🔁 review — changes requested', 'IC_new_verdict'), ...headedComments],
      labels: [], headRefOid: HEAD };
    const gh = vi.fn(a => {
      if (a[1] === 'view') return JSON.stringify(snapshot);
      snapshot.comments.push(trusted(a[a.indexOf('--body') + 1], 'IC_next_override'));
      return 'posted';
    });
    expect(runStandDownAnswer(args, { gh })).toBe('posted');
    expect(gh).toHaveBeenCalledTimes(2);
    expect(decideEmptyFixRound({ comments: snapshot.comments, liveHead: HEAD }).empty).toBe(false);
  });
  it.each([
    ['no claim', [stop]],
    ['a newer verdict', [...comments, trusted('🔁 review — changes requested', 'IC_verdict')]],
    ['an already honoured answer', [begin, stop, rearm(stop.id)]],
    ['a malformed claim', [{ ...begin, body: begin.body.replace(HEAD.slice(0, 9), 'unreadable') }, stop]],
    ['an untrusted stand-down', [begin, { ...stop, author: { login: 'outsider' }, viewerDidAuthor: true }]],
    ['the plain waiver cap', comments, false],
  ])('CLI and guard both refuse %s before a write', (_name, thread, noCodeOwed = true) => {
    const candidate = { standDownId: thread.at(-1).id, disposition: 'rearm-review', noCodeOwed };
    expect(rearmWindow(thread).wouldHonour(candidate)).toBe(false);
    const gh = vi.fn(() => JSON.stringify({ comments: thread, labels: [], headRefOid: HEAD }));
    expect(() => runStandDownAnswer(noCodeOwed ? args : args.slice(0, -1), { gh }))
      .toThrow(/guard would ignore|no unresolved stand-down/);
    expect(gh).toHaveBeenCalledTimes(1);
  });
  it('no-code-owed still refuses a stand-down outside the guard window', () => {
    const gh = vi.fn(() => JSON.stringify({ comments: [stop], labels: [] }));
    expect(() => runStandDownAnswer(args, { gh })).toThrow('guard would ignore');
    expect(gh).toHaveBeenCalledTimes(1);
  });
  it.each([false, true])('round-trips noCodeOwed exactly (%s) and authenticates the body', noCodeOwed => {
    const rec = { ...record, disposition: 'rearm-review', noCodeOwed };
    const body = buildOperatorAnswer(rec);
    expect(parseOperatorAnswer(trusted(body))).toEqual(rec);
    expect(body).toContain(`**No code owed:** \`${noCodeOwed}\``);
    expect(parseOperatorAnswer(trusted(body.replace('**No code owed:**', '**Changed:**')))).toBeNull();
  });
  it.each([undefined, 'rearm-review'])('supersedes a prior cap-ignored answer (%s) once', disposition => {
    const prior = trusted(buildOperatorAnswer({ ...record, standDownId: 'IC_third',
      ...(disposition ? { disposition } : {}) }), 'IC_prior');
    const snapshot = { comments: [...headedComments, prior].map(c => ({ ...c, createdAt: '2026-11-14T10:00:00Z' })),
      labels: [{ name: 'status:answered-waiting-fixer' }], headRefOid: HEAD,
      commits: [{ oid: HEAD, committedDate: '2026-11-14T09:00:00Z' }] };
    const gh = vi.fn(a => a[1] === 'view' ? JSON.stringify(snapshot) : 'posted');
    expect(runStandDownAnswer(args, { gh })).toBe('posted');
    const posted = trusted(gh.mock.calls[1][0].at(-1));
    expect(parseOperatorAnswer(posted)).toMatchObject({ noCodeOwed: true, supersedes: 'IC_prior' });
    snapshot.comments.push(posted, begin);
    expect(decideEmptyFixRound({ comments: snapshot.comments.slice(0, -1), liveHead: HEAD }).empty).toBe(false);
    expect(() => runStandDownAnswer(args, { gh })).toThrow('no unresolved');
  });
  it('posts the explicit ruling for the latest cap-blocked stand-down and the guard accepts it', () => {
    const gh = mock([], headedComments);
    expect(runStandDownAnswer(args, { gh })).toBe('posted');
    const posted = trusted(gh.mock.calls[1][0].at(-1));
    expect(parseOperatorAnswer(posted)).toMatchObject({ standDownId: 'IC_third', noCodeOwed: true });
    expect(decideEmptyFixRound({ comments: [...comments, posted], liveHead: HEAD }).empty).toBe(false);
  });
  const makeRearmCli = (over = {}) => {
    const dir = mkdtempSync(join(tmpdir(), 'no-code-rearm-'));
    const stateFile = join(dir, 'state.json');
    const logFile = join(dir, 'calls.jsonl');
    // An observed empty formal-review list permits the ceremony; an omitted list is unreadable evidence.
    const snapshot = { ...pr(headedComments), headRefOid: HEAD, reviews: [], comments: [{ ...trusted('🔁 review — changes requested', 'IC_changes'), createdAt: '2026-11-25T11:45:50Z' }, ...headedComments], ...over };
    writeFileSync(stateFile, JSON.stringify(snapshot));
    writeFileSync(logFile, '');
    // Every subprocess stays local. Unknown GitHub calls fail; git cannot read or write a real checkout.
    writeFileSync(join(dir, 'git'), `#!${process.execPath}\nprocess.exit(1);\n`, { mode: 0o755 });
    writeFileSync(join(dir, 'gh'), `#!${process.execPath}
const fs = require('node:fs');
const a = process.argv.slice(2);
const state = JSON.parse(fs.readFileSync(process.env.REARM_STATE, 'utf8'));
fs.appendFileSync(process.env.REARM_CALLS, JSON.stringify(a) + '\\n');
if (a[0] === 'pr' && a[1] === 'view') {
  if (!a.includes('headRefOid')) {
    state.fullViews = (state.fullViews || 0) + 1;
    if (state.moveBeforeSwap && state.fullViews >= 2) {
      state.headRefOid = state.moveBeforeSwap;
      delete state.moveBeforeSwap;
    }
    fs.writeFileSync(process.env.REARM_STATE, JSON.stringify(state));
  }
  console.log(JSON.stringify(state));
}
else if (a[0] === 'api' && a[1] === 'repos/web-everything/web-everything/issues/3181/comments' && a.includes('--slurp')) {
  console.log(JSON.stringify([state.comments.map(({ author, id, ...c }, i) => ({ ...c, user: author, id: i + 1, node_id: id }))]));
} else if (a[0] === 'api' && a.includes('repos/web-everything/web-everything/pulls/3181/reviews') && a.includes('--paginate')) {
  if (!Array.isArray(state.reviews)) { console.error('reviews unavailable'); process.exit(1); }
  process.stdout.write(state.reviews.map(review => JSON.stringify(review)).join('\\n'));
} else if (a[0] === 'pr' && a[1] === 'edit') {
  const remove = a.filter((v, i) => a[i - 1] === '--remove-label');
  state.labels = state.labels.filter(l => !remove.includes(l.name));
  if (a.includes('--add-label')) state.labels.push({ name: a[a.indexOf('--add-label') + 1] });
  if (state.moveOnSwap) { state.headRefOid = state.moveOnSwap; delete state.moveOnSwap; }
  if (state.holdOnSwap) { state.labels.push({ name: state.holdOnSwap }); delete state.holdOnSwap; }
  fs.writeFileSync(process.env.REARM_STATE, JSON.stringify(state));
} else if (a[0] === 'pr' && a[1] === 'comment') {
  const f = a[a.indexOf('--body-file') + 1];
  state.comments.push({ id: 'IC_cli_' + state.comments.length, author: { login: 'web-everything' }, body: fs.readFileSync(f === '-' ? 0 : f, 'utf8') });
  fs.writeFileSync(process.env.REARM_STATE, JSON.stringify(state));
} else { console.error('unsupported fake gh call: ' + JSON.stringify(a)); process.exit(1); }
`, { mode: 0o755 });
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(WE_|GH_|GITHUB_|LANE_POOL_ROOT$)/.test(k)));
    const rearm = (extra = []) => spawnSync(process.execPath,
      [resolve(dirname(fileURLToPath(import.meta.url)), '../rearm-review.mjs'), '3181', '--repo=web-everything/web-everything', ...extra], {
        cwd: dir, encoding: 'utf8', timeout: 60000,
        env: { ...env, PATH: `${dir}:${process.env.PATH}`, HOME: dir, TMPDIR: dir,
          WE_GH_THROTTLE_LOCK_ROOT: join(dir, 'throttle'), WE_VERDICT_LEDGER_DIR: join(dir, 'ledger'),
          WE_VERDICT_LEDGER_STORE: 'home', REARM_STATE: stateFile, REARM_CALLS: logFile },
      });
    return { dir, stateFile, logFile, rearm,
      state: () => JSON.parse(readFileSync(stateFile, 'utf8')),
      calls: () => readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse),
    };
  };
  it('rearm-review succeeds after a cap-blocked no-code-owed answer', () => {
    const { dir, stateFile, logFile, rearm } = makeRearmCli();
    try {
      const before = rearm();
      expect(before.status, before.stderr).toBe(1);
      expect(before.stdout).toContain('no change made — fix still owed');
      expect(readFileSync(logFile, 'utf8')).not.toContain('"edit"');
      const gh = vi.fn(a => {
        const state = JSON.parse(readFileSync(stateFile, 'utf8'));
        if (a[1] === 'view') return JSON.stringify(state);
        state.comments.push(trusted(a[a.indexOf('--body') + 1], 'IC_no_code'));
        writeFileSync(stateFile, JSON.stringify(state));
        return 'posted';
      });
      expect(runStandDownAnswer(args, { gh })).toBe('posted');
      expect(gh).toHaveBeenCalledTimes(2);
      const resumed = JSON.parse(readFileSync(stateFile, 'utf8'));
      resumed.comments.push({ ...begin, id: 'IC_resumed' });
      writeFileSync(stateFile, JSON.stringify(resumed));
      const after = rearm();
      expect(after.status, after.stderr + after.stdout).toBe(0);
      expect(JSON.parse(after.stdout.trim().split('\n').at(-1))).toMatchObject({ ok: true, rearmed: true });
      const final = JSON.parse(readFileSync(stateFile, 'utf8'));
      expect(final.labels.map(l => l.name)).toEqual(['review:pending']);
      expect(final.comments.at(-1).body).toContain(REARM_COMMENT_MARKER);
      const calls = readFileSync(logFile, 'utf8').trim().split('\n').map(JSON.parse);
      expect(calls.filter(a => a[0] === 'pr' && a[1] === 'edit')).toHaveLength(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 120000);
  const Y = 'c'.repeat(40);
  const headedSnapshot = () => ({ comments: [{ ...trusted('🔁 review — changes requested', 'IC_changes'), createdAt: '2026-11-25T11:45:50Z' }, begin, stop,
    trusted(buildOperatorAnswer({ ...record, standDownId: stop.id, disposition: 'rearm-review', noCodeOwed: true, head: HEAD }), 'IC_headed'),
    { ...begin, id: 'IC_resumed' }] });
  it.each([
    ['omitted', undefined], ['null', null], ['malformed', [{}]],
    ['changes requested', [{ state: 'CHANGES_REQUESTED' }]],
    ['oversized', Array(1001).fill({ state: 'APPROVED' })],
  ])('headed no-code CLI refuses %s formal reviews before a label swap', (_name, reviews) => {
    const h = makeRearmCli({ ...headedSnapshot(), reviews });
    try {
      const r = h.rearm();
      expect(r.status, r.stdout + r.stderr).toBe(1);
      expect(r.stdout).toContain('formal reviews unreadable, oversized or still hold the repair');
      expect(h.state().labels).toEqual([{ name: 'review:changes' }]);
      expect(h.calls().filter(a => a[0] === 'pr' && a[1] === 'edit')).toEqual([]);
      expect(h.state().comments.filter(c => c.body.startsWith(REARM_COMMENT_MARKER))).toEqual([]);
    } finally { rmSync(h.dir, { recursive: true, force: true }); }
  }, 120000);
  it('headed answer → resumed claim → pinned review:pending swap and durable 🔧 marker', () => {
    const h = makeRearmCli(headedSnapshot());
    try {
      const r = h.rearm();
      expect(r.status, r.stdout + r.stderr).toBe(0);
      expect(h.state().labels).toEqual([{ name: 'review:pending' }]);
      expect(h.state().comments.filter(c => c.body.startsWith(REARM_COMMENT_MARKER))).toHaveLength(1);
      expect(h.state().comments.filter(c => c.body.includes('no change made'))).toHaveLength(0);
      // The plain pinned path swaps BEFORE the marker; unpinned rearm posts first.
      const writes = h.calls().filter(a => a[0] === 'pr' && ['edit', 'comment'].includes(a[1]));
      expect(writes.map(a => a[1])).toEqual(['edit', 'comment']);
    } finally { rmSync(h.dir, { recursive: true, force: true }); }
  }, 120000);
  it('conflicting caller --expect-head refuses with no write', () => {
    const h = makeRearmCli(headedSnapshot());
    try {
      const r = h.rearm([`--expect-head=${Y}`]);
      expect(r.status, r.stdout + r.stderr).toBe(1);
      expect(r.stdout + r.stderr).toMatch(/expect-head/);
      expect(h.calls().filter(a => a[0] === 'pr' && ['edit', 'comment'].includes(a[1]))).toEqual([]);
    } finally { rmSync(h.dir, { recursive: true, force: true }); }
  }, 120000);
  it('head moves before the swap: no label or comment write (α)', () => {
    const h = makeRearmCli({ ...headedSnapshot(), moveBeforeSwap: Y });
    try {
      const r = h.rearm();
      expect(r.status, r.stdout + r.stderr).toBe(1);
      expect(r.stdout + r.stderr).toMatch(/live head differs from --expect-head/);
      expect(h.state().headRefOid).toBe(Y);
      expect(h.state().labels).toEqual([{ name: 'review:changes' }]);
      expect(h.calls().filter(a => a[0] === 'pr' && ['edit', 'comment'].includes(a[1]))).toEqual([]);
    } finally { rmSync(h.dir, { recursive: true, force: true }); }
  }, 120000);
  it.each([null, 'review:human', 'review:held-mechanical'])('head moves between swap and marker (β): pinned recovery with hold %s', holdOnSwap => {
    const h = makeRearmCli({ ...headedSnapshot(), moveOnSwap: Y, holdOnSwap });
    try {
      const first = h.rearm();
      expect(first.status, first.stdout + first.stderr).toBe(1);
      expect(first.stdout + first.stderr).toMatch(/live head differs from --expect-head/);
      expect(h.state().labels.map(l => l.name)).toEqual(['review:pending', ...(holdOnSwap ? [holdOnSwap] : [])]);
      expect(h.calls().filter(a => a[0] === 'pr' && a[1] === 'comment')).toEqual([]);
      const callCount = h.calls().length;
      const second = h.rearm([`--expect-head=${Y}`]);
      expect(second.status, second.stdout + second.stderr).toBe(holdOnSwap ? 1 : 0);
      const writes = h.calls().slice(callCount).filter(a => a[0] === 'pr' && ['edit', 'comment'].includes(a[1]));
      expect(writes.map(a => a[1])).toEqual(holdOnSwap ? [] : ['comment']);
      const markers = h.state().comments.filter(c => c.body.startsWith(REARM_COMMENT_MARKER));
      expect(markers).toHaveLength(holdOnSwap ? 0 : 1);
      if (!holdOnSwap) expect(rearmCoversVerdict(markers[0].body, h.state().comments[0])).toBe(true);
    } finally { rmSync(h.dir, { recursive: true, force: true }); }
  }, 120000);

});


describe('headed answer record and preview ceremony', () => {
  const HEAD = '8539625bf05ab56a92dfcfe11c8c04e92d753dac';
  const headed = { ...record, disposition: 'rearm-review', noCodeOwed: true, head: HEAD };
  const begin = trusted(`🔒 conveyor fix-begin — fix claim held\n\n**Branch:** \`lane/x\` at \`${HEAD.slice(0, 9)}\``, 'IC_begin');
  const snapshot = () => ({ comments: [begin, { ...stop, body: stop.body.replace(/ -->$/, ` head=${HEAD} -->`) }], labels: [], headRefOid: HEAD });
  const args = [...argv, '--disposition=rearm-review', '--no-code-owed'];
  const fake = view => vi.fn(a => {
    if (a[1] !== 'view') return 'posted';
    if (view instanceof Error) throw view;
    return JSON.stringify(view);
  });
  it('--no-code-owed records the live head and parse round-trips it', () => {
    const gh = fake(snapshot());
    runStandDownAnswer(args, { gh });
    expect(parseOperatorAnswer(trusted(gh.mock.calls[1][0].at(-1)))).toEqual(headed);
    expect(parseOperatorAnswer(trusted(buildOperatorAnswer(headed)))).toEqual(headed);
    const legacy = { ...record, disposition: 'rearm-review', noCodeOwed: true };
    expect(parseOperatorAnswer(trusted(buildOperatorAnswer(legacy)))).toEqual(legacy);
  });
  it.each([
    { ...record, head: HEAD }, { ...headed, noCodeOwed: false }, { ...headed, head: null },
    ...['', 'abc1234', 'b'.repeat(39), 'g'.repeat(40), 'a'.repeat(41)].map(head => ({ ...headed, head })),
  ])('buildOperatorAnswer refuses head without noCodeOwed or non-40-hex head: %j', rec => {
    expect(() => buildOperatorAnswer(rec)).toThrow(/head/);
  });
  it.each([null, 'bad', 'a'.repeat(39), 'z'.repeat(40), 'b'.repeat(41)])('malformed head record parses as null: %j', head => {
    const body = buildOperatorAnswer(headed).replace(/conveyor-stand-down-answer-record:[A-Za-z0-9+/=]+/,
      'conveyor-stand-down-answer-record:' + Buffer.from(JSON.stringify({ ...headed, head })).toString('base64'));
    expect(parseOperatorAnswer(trusted(body))).toBeNull();
  });
  it.each([undefined, false])('a record with head but noCodeOwed=%s parses as null', noCodeOwed => {
    const body = buildOperatorAnswer(headed).replace(/conveyor-stand-down-answer-record:[A-Za-z0-9+/=]+/,
      'conveyor-stand-down-answer-record:' + Buffer.from(JSON.stringify({ ...headed, noCodeOwed })).toString('base64'));
    expect(parseOperatorAnswer(trusted(body))).toBeNull();
  });
  it('parse checks build-equality for the head field', () => {
    const body = buildOperatorAnswer(headed).replace(/conveyor-stand-down-answer-record:[A-Za-z0-9+/=]+/,
      'conveyor-stand-down-answer-record:' + Buffer.from(JSON.stringify({ ...headed, head: 'b'.repeat(40) })).toString('base64'));
    // The changed head itself is valid; the canonical body's record must exactly reflect it.
    expect(parseOperatorAnswer(trusted(body))).toEqual({ ...headed, head: 'b'.repeat(40) });
    expect(parseOperatorAnswer(trusted(body.replace('ruling to implement', 'tampered')))).toBeNull();
  });
  it.each([false, true])('--preview prints typed JSON, posts no comment, body equals posting on identical snapshot (supersedes=%s)', superseding => {
    const view = snapshot();
    if (superseding) {
      view.comments = view.comments.map(c => ({ ...c, createdAt: '2026-11-25T14:00:00Z' }));
      view.comments.push(answer);
      view.labels.push({ name: 'status:answered-waiting-fixer' });
      view.commits = [{ oid: HEAD, committedDate: '2026-11-25T13:00:00Z' }];
    }
    const ghPreview = fake(view), ghPost = fake(view);
    const result = JSON.parse(runStandDownAnswer([...args, '--preview'], { gh: ghPreview }));
    expect(ghPreview).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ ok: true, preview: true, pr: 3181, target: stop.id,
      supersedes: superseding ? answer.id : null, head: HEAD, body: expect.any(String) });
    expect(runStandDownAnswer(args, { gh: ghPost })).toBe('posted');
    expect(result.body).toBe(ghPost.mock.calls[1][0].at(-1));
    expect(parseOperatorAnswer(trusted(result.body)).head).toBe(HEAD);
  });
  it('plain answer preview reports null head', () => {
    const gh = fake(snapshot());
    const out = JSON.parse(runStandDownAnswer([...argv, '--preview'], { gh }));
    expect(out).toMatchObject({ ok: true, preview: true, head: null, supersedes: null });
    expect(gh).toHaveBeenCalledTimes(1);
  });
  it('--preview subprocess exits 0 with typed JSON and no comment write', () => {
    const dir = mkdtempSync(join(tmpdir(), 'standdown-preview-'));
    try {
      writeFileSync(join(dir, 'snapshot.json'), JSON.stringify(snapshot()));
      writeFileSync(join(dir, 'gh'), `#!${process.execPath}
const fs = require('node:fs');
if (process.argv[3] !== 'view') { fs.writeFileSync(__dirname + '/unexpected-write', 'write'); process.exit(1); }
process.stdout.write(fs.readFileSync(__dirname + '/snapshot.json', 'utf8'));
`, { mode: 0o755 });
      const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(WE_|GH_|GITHUB_|LANE_POOL_ROOT$)/.test(k)));
      const result = spawnSync(process.execPath, [resolve(dirname(fileURLToPath(import.meta.url)), '../stand-down-answer.mjs'),
        ...args, '--preview'], { cwd: dir, encoding: 'utf8', timeout: 60000, maxBuffer: 1024 * 1024,
        env: { ...env, PATH: `${dir}:${process.env.PATH}`, TMPDIR: dir, HOME: dir } });
      expect(result.status, result.stdout + result.stderr).toBe(0);
      expect(JSON.parse(result.stdout)).toMatchObject({ ok: true, preview: true, pr: 3181, head: HEAD, target: stop.id });
      expect(() => readFileSync(join(dir, 'unexpected-write'))).toThrow();
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 120000);
  const refusals = [
    ['bad PR', a => ['0', ...a.slice(1)], snapshot, /PR/],
    ...['repo', 'reason', 'actor', 'channel'].map(key => [`missing ${key}`, a => a.filter(x => !x.startsWith(`--${key}=`)), snapshot, new RegExp(key)]),
    ['bad repo', a => a.map(x => x.startsWith('--repo=') ? '--repo=bad' : x), snapshot, /repo/],
    ['unknown flag', a => [...a, '--unknown'], snapshot, /unknown/],
    ['duplicate flag', a => [...a, '--actor=chalbert'], snapshot, /duplicate/],
    ['duplicate --preview', a => [...a, '--preview', '--preview'], snapshot, /duplicate/],
    ['unreadable snapshot', a => a, () => new Error('unreadable snapshot'), /Could not read/],
    ['incomplete labels', a => a, () => ({ ...snapshot(), labels: [{}] }), /labels/],
    ...['blocked', 'pending'].map(status => [`red-team:${status}`, a => a, () => ({ ...snapshot(), labels: [{ name: `red-team:${status}` }] }), new RegExp(`red-team:${status}`)]),
    ['no unresolved stand-down', a => a, () => ({ ...snapshot(), comments: [] }), /no unresolved/],
    ['guard-would-ignore', a => a, () => ({ ...snapshot(), comments: [stop] }), /guard would ignore/],
    ['no durable id', a => a.filter(x => !['--no-code-owed', '--disposition=rearm-review'].includes(x)), () => ({ ...snapshot(), comments: [{ ...stop, id: undefined }] }), /durable comment id/],
    ['non-40-hex head', a => a, () => ({ ...snapshot(), headRefOid: 'abc1234' }), /40-hex/],
    ['oversize body', a => a.map(x => x.startsWith('--reason=') ? '--reason=' + 'x'.repeat(65536) : x), snapshot, /comment limit/],
  ];
  it.each(refusals)('--preview refuses exactly as posting does: %s', (_name, changeArgs, view, message) => {
    const errors = [];
    for (const preview of [false, true]) {
      const gh = fake(view());
      try { runStandDownAnswer([...changeArgs(args), ...(preview ? ['--preview'] : [])], { gh }); }
      catch (error) { errors.push(error.message); }
      expect(gh.mock.calls.every(([a]) => a[1] === 'view')).toBe(true);
    }
    expect(errors).toHaveLength(2);
    expect(errors[0]).toMatch(message);
    expect(errors[1]).toBe(errors[0]);
  });
});


describe('direct legacy re-arm head evidence', () => {
  const head = 'b'.repeat(40), date = '2026-11-14T09:00:00Z', at = '2026-11-14T10:00:00Z';
  const fixedNow = Date.parse('2026-11-15T00:00:00Z');
  const begin = trusted(`🔒 conveyor fix-begin — fix claim held\n\n**Branch:** \`lane/x\` at \`${head.slice(0, 9)}\`\n<!-- fix-claim who=fix-1 -->`, 'IC_begin');
  const snapshot = (named = false) => ({ headRefOid: head, labels: [{ name: 'status:answered-waiting-fixer' }],
    comments: [{ ...begin, createdAt: '2026-11-14T08:00:00Z' }, { ...stop, createdAt: at,
      ...(named ? { body: buildStandDownComment({ reason: 'needs-judgment', head }) } : {}) }, answer],
    commits: Array.from({ length: 100 }, (_, i) => ({ oid: String(i).padStart(40, '0'), committedDate: date })),
  });
  const args = [...argv, '--disposition=rearm-review'];
  const fixture = ({ dateValue = date, failure = false, heads = [head, head], named = false } = {}) => {
    let reads = 0; const snap = snapshot(named);
    const gh = vi.fn((a, opts) => {
      if (a[0] === 'api') { if (failure) throw Error('head failed'); return JSON.stringify({ sha: head, committer: { date: dateValue } }); }
      if (a[a.indexOf('--json') + 1] === 'headRefOid') {
        const value = heads[reads++]; if (value instanceof Error) throw value; return JSON.stringify({ headRefOid: value });
      }
      if (a[1] === 'view') return JSON.stringify(snap);
      if (a[1] === 'comment') return 'posted';
      throw Error(`unexpected gh ${a}`);
    });
    return { gh, call: (extra = []) => runStandDownAnswer([...args, ...extra], { gh }) };
  };
  const count = (gh, pred) => gh.mock.calls.filter(([a]) => pred(a)).length;
  const writes = gh => count(gh, a => a[1] === 'comment');
  const dates = gh => count(gh, a => a[0] === 'api');
  const heads = gh => count(gh, a => a[a.indexOf('--json') + 1] === 'headRefOid');
  beforeEach(() => vi.spyOn(Date, 'now').mockReturnValue(fixedNow));
  afterEach(() => vi.restoreAllMocks());
  it('stand-down-answer legacy re-arm works on a 225-commit PR', () => {
    const f = fixture(); expect(f.call()).toBe('posted'); expect(writes(f.gh)).toBe(1); expect(dates(f.gh)).toBe(1);
  });
  it('legacy-rearm-equal-timestamp-succeeds', () => { const f = fixture({ dateValue: at }); expect(f.call()).toBe('posted'); expect(writes(f.gh)).toBe(1); });
  it.each([['failed', { failure: true }, 0], ['newer', { dateValue: '2026-11-14T11:00:00Z' }, 1],
    ['future', { dateValue: new Date(fixedNow + 86_400_000).toISOString() }, 0]])('legacy-answer-refuses-%s-head-date', (_n, opts, rereads) => {
    const f = fixture(opts); expect(f.call).toThrow('no unresolved'); expect(writes(f.gh)).toBe(0); expect(dates(f.gh)).toBe(1); expect(heads(f.gh)).toBe(rereads);
  });
  it('answer-uses-injected-gh', () => {
    const f = fixture(); expect(f.call()).toBe('posted');
    expect(f.gh.mock.calls.find(([a]) => a[0] === 'api')[0]).toEqual(['api', `repos/web-everything/web-everything/git/commits/${head}`]);
  });
  it('answer-head-read-forwards-1mib-maxbuffer', async () => {
    const f = fixture(); expect(f.call()).toBe('posted');
    expect(f.gh.mock.calls.find(([a]) => a[0] === 'api')[1]).toMatchObject({ maxBuffer: 1_048_576, timeout: 60_000 });
    vi.resetModules(); const fresh = fixture(); const exec = vi.fn((_bin, a, opts) => fresh.gh(a, opts));
    vi.doMock('node:child_process', async importOriginal => { const cp = { ...await importOriginal(), execFileSync: exec, execSync: vi.fn(), spawnSync: vi.fn(), spawn: vi.fn() }; return { ...cp, default: cp }; });
    try {
      const { runStandDownAnswer: run } = await import('../stand-down-answer.mjs');
      expect(run(args)).toBe('posted');
      expect(exec.mock.calls.find(([, a]) => a[0] === 'api')[2]).toMatchObject({ maxBuffer: 1_048_576, timeout: 60_000 });
      expect(exec.mock.calls.find(([, a]) => a[1] === 'view')[2].maxBuffer).toBe(64 * 1024 * 1024);
    } finally { vi.doUnmock('node:child_process'); vi.resetModules(); }
  });
  it('answer-snapshot-drops-commits-field', () => {
    const f = fixture({ named: true }); f.call(); const a = f.gh.mock.calls[0][0];
    expect(a[a.indexOf('--json') + 1].split(',')).toEqual(['comments', 'labels', 'headRefOid']);
  });
  it('named-head-answer-makes-no-date-lookup', () => {
    const f = fixture({ named: true }); f.call(['--preview']); expect(dates(f.gh)).toBe(0); expect(heads(f.gh)).toBe(0); expect(f.gh).toHaveBeenCalledTimes(1);
  });
  it('legacy-answer-makes-one-date-lookup', () => {
    const f = fixture(); f.call(); expect(dates(f.gh)).toBe(1); expect(heads(f.gh)).toBe(2); expect(writes(f.gh)).toBe(1);
    for (const [a] of f.gh.mock.calls) if (a.includes('--json')) expect(a[a.indexOf('--json') + 1].split(',')).not.toContain('commits');
  });
  it.each([['moves', 'c'.repeat(40)], ['fails', new Error('pre-post read failed')]])('legacy-answer-head-%s-before-post', (_n, live) => {
    for (const extra of [[], ['--preview']]) {
      const f = fixture({ heads: [head, live] }); expect(() => f.call(extra)).toThrow(/head/); expect(writes(f.gh)).toBe(0); expect(heads(f.gh)).toBe(2);
    }
  });
  it('legacy-answer-head-unmoved-posts-once', () => { const f = fixture(); f.call(); expect(heads(f.gh)).toBe(2); expect(writes(f.gh)).toBe(1); });
  it('nocode-owed-headless-target-still-refused-unchanged', () => {
    const f = fixture(); expect(() => f.call(['--no-code-owed'])).toThrow(/no head/); expect(dates(f.gh)).toBe(0); expect(writes(f.gh)).toBe(0);
  });
  it('answer-passes-date-now', () => {
    const f = fixture({ dateValue: new Date(fixedNow + 86_400_000).toISOString() }); expect(f.call).toThrow(); expect(writes(f.gh)).toBe(0);
    expect(Date.now).toHaveBeenCalled();
  });
});


describe('pending no-code CLI admission', () => {
  usePolicyFixture('2026-12-02T17:00:00Z');
  const head = '566c9206bd687a4b263031baf0c78b85727539c3';
  const labels = ['review:changes', 'review:human', 'review-round:1', 'review-status:stood-down',
    'status:answered-waiting-fixer', 'red-team:pending'];
  const c = (id, body) => ({ id, body, author: { login: 'chalbert' } });
  const thread = [c('v', `🔁 review — changes requested\n<!-- reviewed-sha: ${head} -->`),
    c('b', `🔒 conveyor fix-begin — fix claim held\n\n**Branch:** \`lane/fixture\` at \`${head}\``),
    c('s', buildStandDownComment({ reason: 'needs-judgment', detail: 'No code owed?', head }))];
  const args = ['7672', '--repo=web-everything/web-everything', '--reason=No code owed',
    '--actor=chalbert', '--channel=chat', '--disposition=rearm-review', '--no-code-owed'];
  const fixture = (extra = [], status = () => null, comments = thread) => {
    const gh = vi.fn(a => {
      if (a[1] !== 'view') throw Error('unexpected write');
      return JSON.stringify({ comments, labels: [...labels, ...extra].map(name => ({ name })), headRefOid: head });
    });
    const readRedTeamStatus = vi.fn(status);
    return { gh, readRedTeamStatus, now: () => Date.parse('2026-12-02T17:00:00Z') };
  };
  it('no-code preview admits a pre-verdict red-team:pending', () => {
    const f = fixture();
    expect(JSON.parse(runStandDownAnswer([...args, '--preview'], f))).toMatchObject({ ok: true, preview: true });
    expect(f.gh).toHaveBeenCalledTimes(1); expect(f.readRedTeamStatus).toHaveBeenCalledTimes(1);
    expect(f.readRedTeamStatus).toHaveBeenCalledWith({ repo: 'web-everything/web-everything', pr: 7672, head });
  });
  it('pending receipted failure still previews an explicit replacement answer', () => {
    const answer = c('answer', buildOperatorAnswer({ standDownId: 's', actor: 'chalbert', channel: 'chat',
      reason: 'No code owed', disposition: 'rearm-review', noCodeOwed: true, head }));
    const f = fixture([], () => null, [...thread, answer, c('receipt', releaseCore.NO_CODE_REARM_RECEIPT('answer', head))]);
    expect(JSON.parse(runStandDownAnswer([...args, '--preview'], f)))
      .toMatchObject({ ok: true, preview: true, supersedes: 'answer', target: 's', head });
    expect(f.gh).toHaveBeenCalledTimes(1); expect(f.readRedTeamStatus).toHaveBeenCalledTimes(1);
  });
  it.each(['review:accepted', 'advisory:accepted', 'ready-to-merge', 'red-team:clear'])(
    'pending blocks when accepted: %s', label => {
      const f = fixture([label]);
      expect(() => runStandDownAnswer(args, f)).toThrow('red-team:pending, a security verdict is not final (red-team hold stands)');
      expect(f.gh).toHaveBeenCalledTimes(1);
    });
  it.each([
    [{ status: 'queued' }, 'red-team pass in flight'], [{ status: 'running' }, 'red-team pass in flight'],
    [{ status: 'finished', result: 'ran' }, 'red-team pass in flight'], [{ unreadable: true }, 'red-team status unreadable'],
    [undefined, 'red-team status unreadable'],
  ])('pending blocks on stored status %j without writing', (status, reason) => {
    const f = fixture([], () => status);
    expect(() => runStandDownAnswer(args, f)).toThrow(`red-team:pending, a security verdict is not final (${reason})`);
    expect(f.gh).toHaveBeenCalledTimes(1);
  });
  it('throwing status port refuses without writing', () => {
    const f = fixture([], () => { throw Error('store failed'); });
    expect(() => runStandDownAnswer(args, f)).toThrow('(red-team status unreadable)');
    expect(f.gh).toHaveBeenCalledTimes(1);
  });
  it.each([false, true].flatMap(pending => [false, true].map(accepted => ({ pending, accepted }))))(
    'red-team:blocked always refuses without reading status: %j', ({ pending, accepted }) => {
      const f = fixture();
      f.gh.mockReturnValue(JSON.stringify({ comments: thread, headRefOid: head,
        labels: ['review:changes', 'red-team:blocked', ...(pending ? ['red-team:pending'] : []),
          ...(accepted ? ['review:accepted'] : [])].map(name => ({ name })) }));
      expect(() => runStandDownAnswer(args, f)).toThrow('red-team:blocked stands, a fix is owed');
      expect(f.gh).toHaveBeenCalledTimes(1); expect(f.readRedTeamStatus).not.toHaveBeenCalled();
    });
});
