import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readStoredRedTeamStatus } from '../../lib/red-team-sealed-status.mjs';
import * as core from '../stand-down-answer-core.mjs';
import { buildStandDownComment } from '../stand-down.mjs';
import { planNoteComment } from '../reconcile-note-comment.mjs';
import { planReconcile } from '../reconcile-core.mjs';
import { REARM_COMMENT_MARKER, NO_CHANGE_COMMENT_MARKER, noCodeOwedAuthorization } from '../rearm-review.mjs';
import { runStandDownAnswer } from '../stand-down-answer.mjs';

const HEAD = 'a'.repeat(40);
const c = (id, body, login = 'web-everything') => ({ id, body, author: { login } });
const begin = c('begin', `🔒 conveyor fix-begin — fix claim held

**Branch:** \`lane/x\` at \`${HEAD}\``);
const verdict = c('verdict', `🔁 review — changes requested

Fix the defect
<!-- reviewed-sha: ${HEAD} -->`);
const stop = c('stop', buildStandDownComment({ reason: 'needs-judgment', detail: 'Is code owed?', head: HEAD }));
const answer = c('answer', core.buildOperatorAnswer({ standDownId: 'stop', actor: 'chalbert', channel: 'chat', reason: 'No code owed', disposition: 'rearm-review', noCodeOwed: true }), 'chalbert');
const comments = [verdict, begin, stop, answer];
const predicate = (over = {}) => core.noCodeRearmPlan({ comments, labels: ['review:changes'], headRefOid: HEAD, ...over });
const plan = (thread = comments, over = {}) => planReconcile({ requiredChecks: ['gate'], agents: [], prs: [{ number: 42, state: 'OPEN', headRefName: 'lane/test', headRefOid: HEAD, labels: ['review:changes'], mergeStateStatus: 'CLEAN', statusCheckRollup: [{ name: 'gate', status: 'completed', conclusion: 'success' }], comments: thread, ...over }] });

describe('no-code rearm predicate', () => {
  it('is ready for an eligible operator answer', () => expect(predicate()).toMatchObject({ state: 'ready', answerId: 'answer' }));
  it.each([begin, verdict])('only a trusted later lifecycle marker retires the ruling: $id', marker => {
    expect(predicate({ comments: [...comments, marker] }).state).toBe('none');
    expect(predicate({ comments: [...comments, { ...marker, author: { login: 'outsider' } }] }).state).toBe('ready');
    expect(predicate({ comments: [...comments, c('receipt', core.NO_CODE_REARM_RECEIPT('answer', HEAD)),
      { ...marker, author: { login: 'outsider' } }] }).state).toBe('spent');
  });
  it.each([
    ['head unreadable', { headRefOid: 'bad' }],
    ['head has trailing newline', { headRefOid: HEAD + '\n' }],
    ['labels unreadable', { labels: null }],
    ['non-string label', { labels: ['review:changes', {}] }],
    ['comments unreadable', { comments: null }],
    ['red-team blocked', { labels: ['review:changes', 'red-team:blocked'] }],
    ['ineligible window', { comments: [stop, answer] }],
    ['poster is not operator', { comments: [...comments.slice(0, -1), { ...answer, author: { login: 'outsider' } }] }],
  ])('holds when %s', (_, over) => expect(predicate(over).state).toBe('held'));
  it('holds when an unanswered terminal stand-down follows the operator answer', () => {
    const newer = c('newer', buildStandDownComment({ reason: 'needs-judgment', detail: 'A new question' }));
    expect(predicate({ comments: [...comments, newer] })).toMatchObject({ state: 'held', answerId: 'answer' });
  });
  it.each([[HEAD, 'ready'], ['b'.repeat(40), 'none']])('binds the ruling to stand-down head %s: %s', (head, state) => {
    const pinned = c('stop', buildStandDownComment({ reason: 'needs-judgment', detail: 'Is code owed?', head }));
    expect(predicate({ comments: [verdict, begin, pinned, answer] }).state).toBe(state);
  });
  it('holds an unheaded stand-down and requires a fresh answer', () => {
    const unheaded = c('stop', buildStandDownComment({ reason: 'needs-judgment', detail: 'Is code owed?' }));
    expect(predicate({ comments: [verdict, begin, unheaded, answer] })).toMatchObject({ state: 'held', why: 'stand-down has no head; a fresh answer is needed' });
  });
  it.each([begin, verdict])('an untrusted later marker cannot retire a headless ruling: $id', marker => {
    const headless = c('stop', buildStandDownComment({ reason: 'needs-judgment', detail: 'Legacy question' }));
    expect(predicate({ comments: [verdict, begin, headless, answer,
      { ...marker, author: { login: 'outsider' } }] }).state).toBe('held');
  });
  it('holds a headless ruling without trusted prior head evidence instead of inferring a push', () => {
    const headless = c('stop', buildStandDownComment({ reason: 'needs-judgment', detail: 'Legacy question' }));
    expect(predicate({ headRefOid: 'b'.repeat(40), comments: [
      { ...verdict, author: { login: 'outsider' } }, { ...begin, author: { login: 'outsider' } },
      headless, answer] }).state).toBe('held');
  });
  it.each([
    ['verdict-only fallback', [verdict], 'b'.repeat(40), 'none'],
    ['latest claim overrides an older verdict', [verdict, { ...begin, body: begin.body.replace(HEAD, 'b'.repeat(40)) }], 'b'.repeat(40), 'held'],
    ['latest claim overrides an older claim', [begin, { ...begin, body: begin.body.replace(HEAD, 'b'.repeat(40)) }], 'b'.repeat(40), 'held'],
    ['uppercase abbreviated claim on same head', [{ ...begin, body: begin.body.replace(HEAD, HEAD.slice(0, 9).toUpperCase()) }], HEAD, 'held'],
    ['uppercase abbreviated claim after push', [{ ...begin, body: begin.body.replace(HEAD, HEAD.slice(0, 9).toUpperCase()) }], 'b'.repeat(40), 'none'],
  ])('headless retirement uses trusted window evidence: %s', (_, before, headRefOid, state) => {
    const headless = c('stop', buildStandDownComment({ reason: 'needs-judgment', detail: 'Legacy question' }));
    expect(predicate({ comments: [...before, headless, answer], headRefOid }).state).toBe(state);
  });
  it.each([REARM_COMMENT_MARKER, NO_CHANGE_COMMENT_MARKER])('legacy marker spends ruling: %s', marker => expect(predicate({ comments: [...comments, c('legacy', marker)] }).state).toBe('spent'));
  it('trusted receipt spends the answer even if the head moved', () => {
    const moved = c('stop', buildStandDownComment({ reason: 'needs-judgment', detail: 'Is code owed?', head: 'b'.repeat(40) }));
    expect(predicate({ headRefOid: 'b'.repeat(40), comments: [verdict, begin, moved, answer, c('receipt', core.NO_CODE_REARM_RECEIPT('answer', HEAD))] }).state).toBe('spent');
  });
  it('receipt without poster identity cannot spend a ruling', () => {
    expect(predicate({ comments: [...comments, { id: 'r', body: core.NO_CODE_REARM_RECEIPT('answer', HEAD) }] }).state).toBe('ready');
  });
  it('untrusted receipt is ignored', () => expect(predicate({ comments: [...comments, c('receipt', core.NO_CODE_REARM_RECEIPT('answer', HEAD), 'outsider')] }).state).toBe('ready'));
  it('no review:changes resumes ordinary planning', () => expect(predicate({ labels: ['review:pending'] }).state).toBe('none'));
  it('later untrusted ordinary answer cannot override an eligible no-code ruling', () => {
    const forged = c('forged', core.buildOperatorAnswer({ standDownId: 'stop', actor: 'chalbert', channel: 'chat', reason: 'fix it' }), 'outsider');
    expect(predicate({ comments: [...comments, forged] }).state).toBe('ready');
  });
  it('latest ordinary operator answer supersedes a no-code ruling', () => {
    const ordinary = c('ordinary', core.buildOperatorAnswer({ standDownId: 'stop', actor: 'chalbert', channel: 'chat', reason: 'fix it' }), 'chalbert');
    expect(predicate({ comments: [...comments, ordinary] }).state).toBe('none');
  });
  it('no changes label resumes planning even after a later changes verdict', () => {
    expect(predicate({ comments: [...comments, verdict], labels: ['review:pending'] }).state).toBe('none');
  });
  it('receipt builder and parser preserve the answer and exact head', () => {
    const body = core.NO_CODE_REARM_RECEIPT('answer', HEAD);
    expect(core.parseNoCodeRearmReceipt(c('r', body))).toEqual({ answerId: 'answer', head: HEAD });
    expect(() => core.NO_CODE_REARM_RECEIPT('answer\n', HEAD)).toThrow();
    expect(() => core.NO_CODE_REARM_RECEIPT('answer', HEAD + '\n')).toThrow();
    expect(core.parseNoCodeRearmReceipt(c('r', body, 'outsider'))).toBe(null);
  });
  it.each([null, {}, { disposition: 'rearm-review', noCodeOwed: false }, { disposition: 'close-superseded', noCodeOwed: true }])('requires the exact no-code disposition: %j', value => expect(core.isNoCodeRearmAnswer(value)).toBe(false));
  it('ordinary answer is none', () => expect(predicate({ comments: comments.slice(0, -1) }).state).toBe('none'));
  it('newline answer id is refused and never planned', () => {
    expect(() => core.buildOperatorAnswer({ standDownId: 'stop\n', actor: 'chalbert', channel: 'chat', reason: 'x' })).toThrow(/invalid/);
    expect(plan([...comments.slice(0, -1), { ...answer, id: 'answer\n' }]).dispatch).toEqual([]);
  });
});

describe('pre-verdict red-team pending admission', () => {
  const labels = ['review:changes', 'review:human', 'review-round:1', 'review-status:stood-down',
    'status:answered-waiting-fixer', 'red-team:pending'];
  const pending = over => predicate({ labels, redTeamStatus: null, ...over });
  it('planner admits pre-verdict pending', () => {
    expect(pending()).toMatchObject({ state: 'ready' });
    expect(pending({ redTeamStatus: null })).toMatchObject({ state: 'ready' });
  });
  it.each([
    ['omitted', {}],
    ['undefined', { redTeamStatus: undefined }],
  ])('keeps the pending hold when the caller supplies %s red-team status', (_, status) => {
    const evidence = { labels, comments, headRefOid: HEAD, ...status };
    expect(core.redTeamPendingBlocksNoCodeRearm(evidence))
      .toEqual({ blocks: true, reason: 'red-team status unreadable' });
    expect(core.noCodeRearmPlan(evidence))
      .toEqual({ state: 'held', answerId: 'answer', why: 'red-team status unreadable' });
  });
  it.each(['review:accepted', 'advisory:accepted', 'ready-to-merge', 'red-team:clear'])('pending blocks when accepted: %s', accepted => {
    expect(pending({ labels: [...labels, accepted] })).toMatchObject({ state: 'held', why: 'red-team hold stands' });
  });
  it.each([
    [{ status: 'queued' }, 'red-team pass in flight'],
    [{ status: 'running' }, 'red-team pass in flight'],
    [{ status: 'finished', result: 'ran' }, 'red-team pass in flight'],
    [{ unreadable: true }, 'red-team status unreadable'],
  ])('pending blocks on stored status: %j', (redTeamStatus, why) => {
    expect(pending({ redTeamStatus })).toMatchObject({ state: 'held', why });
  });
  it.each([
    ['full revision', HEAD, 'web-everything', '', 42, true],
    ['seven characters', HEAD.slice(0, 7), 'web-everything', '', 42, true],
    ['uppercase', HEAD.toUpperCase(), 'web-everything', '', 42, true],
    ['quoted mid-body', HEAD, 'web-everything', 'Quoted result:\n> ', 42, true],
    ['foreign PR', HEAD, 'web-everything', '', 999, true],
    ['six characters', HEAD.slice(0, 6), 'web-everything', '', 42, false],
    ['non-hex', 'ggggggg', 'web-everything', '', 42, false],
    ['another head', 'b'.repeat(40), 'web-everything', '', 42, false],
    ['viewer only', HEAD, undefined, '', 42, false],
    ['untrusted author', HEAD, 'outsider', '', 42, false],
  ])('marker rule: %s', (_, rev, login, prefix, pr, blocks) => {
    const marker = { id: 'result', body: `${prefix}<!-- we:red-team-advisory pr=${pr} rev=${rev} -->`,
      ...(login ? { author: { login } } : { viewerDidAuthor: true }) };
    expect(pending({ comments: [...comments, marker] })).toMatchObject(blocks
      ? { state: 'held', why: 'red-team hold stands' } : { state: 'ready' });
  });
  it.each([false, true].flatMap(pending => [false, true].map(accepted => ({ pending, accepted }))))('blocked always holds: %j', ({ pending, accepted }) => {
    expect(predicate({ labels: ['review:changes', 'red-team:blocked', ...(pending ? ['red-team:pending'] : []),
      ...(accepted ? ['review:accepted'] : [])] })).toMatchObject({ state: 'held', why: 'red-team hold stands' });
  });
  const malformed = [
    ['labels not an array', { labels: null }],
    ['non-string label', { labels: [...labels, {}] }],
    ['comments not an array', { comments: null }],
    ['non-string body', { comments: [...comments, { body: 1 }] }],
    ['head not 40 hex', { headRefOid: 'bad' }],
    ['head with trailing newline', { headRefOid: HEAD + '\n' }],
  ];
  it.each(malformed)('predicate fails closed: %s', (_, over) => {
    expect(core.redTeamPendingBlocksNoCodeRearm({ labels, comments, headRefOid: HEAD, ...over }))
      .toEqual({ blocks: true, reason: 'red-team evidence unreadable' });
  });
  it.each(malformed.slice(1))('planner fails closed with pending: %s', (_, over) => {
    expect(pending(over)).toMatchObject({ state: 'held', why: 'red-team evidence unreadable' });
  });
  it('fixer resume still refuses pending', () => {
    expect(noCodeOwedAuthorization({ comments, liveHead: HEAD, labels: ['review:changes', 'red-team:pending'], reviews: [] }))
      .toEqual({ allowed: false, reason: 'no-code evidence withheld; operator inspection required: live review labels do not permit a no-code resume' });
  });
});

describe('no-code red-team status reader identity', () => {
  const identity = { repo: 'owner/repo', pr: 42, head: HEAD };
  let root;
  beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'no-code-status-')); });
  afterEach(() => rmSync(root, { recursive: true, force: true }));
  it.each([
    ['bad repo', { repo: 'owner/repo/extra' }], ['bad PR', { pr: 0 }], ['string PR', { pr: '42' }],
    ['non-40-hex head', { head: 'bad' }], ['uppercase head', { head: HEAD.toUpperCase() }],
    ['newline repo', { repo: 'owner/repo\n' }], ['newline head', { head: HEAD + '\n' }],
  ])('refuses %s before reading', (_, over) => {
    const read = vi.fn();
    expect(core.readNoCodeRedTeamStatus({ ...identity, ...over, read })).toEqual({ unreadable: true });
    expect(read).not.toHaveBeenCalled();
  });
  it('reader throw is unreadable, never absent', () => {
    expect(core.readNoCodeRedTeamStatus({ ...identity, read: () => { throw Error('unreadable'); } })).toEqual({ unreadable: true });
  });
  it.each([null, { status: 'queued' }, { unreadable: true }])('preserves reader result: %j', status => {
    const read = vi.fn(() => status);
    expect(core.readNoCodeRedTeamStatus({ ...identity, read })).toBe(status);
    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith(identity);
  });
  it('ENOENT from the injected file reader is absent', () => {
    const read = vi.fn(() => { throw Object.assign(Error('absent'), { code: 'ENOENT' }); });
    expect(core.readNoCodeRedTeamStatus({ ...identity,
      read: args => readStoredRedTeamStatus({ ...args, env: { WE_SHARED_RUNS_DIR: join(root, 'runs') }, read }),
    })).toBe(null);
    expect(read).toHaveBeenCalledTimes(1);
    expect(read.mock.calls[0][0].startsWith(root + '/')).toBe(true);
  });
});

describe('no-code rearm planning', () => {
  it('ceremony refuses a live head with a trailing newline before posting', () => {
    let writes = 0;
    expect(() => runStandDownAnswer(['42', '--repo=web-everything/web-everything', '--reason=No code owed',
      '--actor=chalbert', '--channel=chat', '--disposition=rearm-review', '--no-code-owed'], {
      gh: args => {
        if (args[1] === 'view') return JSON.stringify({ comments: comments.slice(0, -1),
          labels: [{ name: 'review:changes' }], headRefOid: HEAD + '\n' });
        writes++;
      },
    })).toThrow(/live head is not a 40-hex SHA/);
    expect(writes).toBe(0);
  });
  it.each([false, true])('ceremony refuses a headless stand-down before posting (replacement: %s)', replacement => {
    const headless = { ...c('stop', buildStandDownComment({ reason: 'needs-judgment', detail: 'Legacy question' })),
      createdAt: '2026-01-02T00:00:00Z' };
    const ordinary = c('ordinary', core.buildOperatorAnswer({ standDownId: 'stop', actor: 'chalbert', channel: 'chat', reason: 'Inspect it' }), 'chalbert');
    const thread = [verdict, begin, headless, ...(replacement ? [ordinary] : [])];
    let writes = 0;
    expect(() => runStandDownAnswer(['42', '--repo=web-everything/web-everything', '--reason=No code owed',
      '--actor=chalbert', '--channel=chat', '--disposition=rearm-review', '--no-code-owed'], {
      gh: args => {
        if (args[1] === 'view') return JSON.stringify({ comments: thread, headRefOid: HEAD,
          labels: [{ name: 'review:changes' }, { name: 'status:answered-waiting-fixer' }],
          commits: [{ oid: HEAD, committedDate: '2026-01-01T00:00:00Z' }] });
        writes++;
      },
    })).toThrow(/stand-down has no head/);
    expect(writes).toBe(0);
  });
  it.each([
    { cause: 'changed head', later: [], headRefOid: 'b'.repeat(40), labels: ['review:changes'] },
    { cause: 'later verdict', later: [verdict], headRefOid: HEAD, labels: ['review:changes'] },
    { cause: 'later claim', later: [begin], headRefOid: HEAD, labels: ['review:changes'] },
    { cause: 'removed changes label', later: [], headRefOid: HEAD, labels: ['review:pending'] },
  ])('retires a persisted headless ruling after $cause without passing it to a fixer', ({ later, headRefOid, labels }) => {
    const headless = c('stop', buildStandDownComment({ reason: 'needs-judgment', detail: 'Legacy question' }));
    const thread = [verdict, begin, headless, answer, ...later];
    expect(predicate({ comments: thread, headRefOid, labels }).state).toBe('none');
    const result = plan(thread, { headRefOid, labels });
    expect(result.refusals.filter(r => r.kind.startsWith('no-code-rearm'))).toEqual([]);
    expect(result.dispatch.some(d => d.kind === 'rearm-no-code')).toBe(false);
    if (labels.includes('review:changes')) {
      expect(result.dispatch.map(d => d.kind)).toEqual(['fix']);
      expect(result.dispatch[0]).not.toHaveProperty('operatorAnswer');
    }
  });
  it.each(['red-team:blocked', 'red-team:pending'].flatMap(label => [
    { label, cause: 'changed head', thread: comments, headRefOid: 'b'.repeat(40) },
    { label, cause: 'later changes verdict', thread: [...comments, verdict], headRefOid: HEAD },
    { label, cause: 'later fix claim', thread: [...comments, begin], headRefOid: HEAD },
  ]))('superseded no-code ruling does not hold a red-team fix: $label / $cause', ({ label, thread, headRefOid }) => {
    const labels = ['review:changes', label];
    expect(predicate({ comments: thread, labels, headRefOid })).toMatchObject({ state: 'none' });
    const result = plan(thread, { labels, headRefOid });
    expect(result.refusals.filter(r => r.kind.startsWith('no-code-rearm'))).toEqual([]);
    expect(result.dispatch.some(d => d.kind === 'rearm-no-code')).toBe(false);
    expect(result.dispatch.map(d => d.kind)).toEqual(['fix']);
    expect(result.dispatch[0]).not.toHaveProperty('operatorAnswer');
  });
  it.each([7, 9, 39, 40])('ceremony and planner agree on an unchanged %i-character stand-down SHA', length => {
    const body = buildStandDownComment({ reason: 'needs-judgment', detail: 'Code owed?', head: HEAD.slice(0, length) });
    const pinned = c('stop', body.replace(/head=([0-9a-f]+)/, (_, sha) => `head=${sha.toUpperCase()}`));
    const thread = [verdict, begin, pinned];
    runStandDownAnswer(['42', '--repo=web-everything/web-everything', '--reason=No code owed',
      '--actor=chalbert', '--channel=chat', '--disposition=rearm-review', '--no-code-owed'], {
      gh: args => {
        if (args[1] === 'view') return JSON.stringify({ comments: thread, labels: [{ name: 'review:changes' }], headRefOid: HEAD });
        thread.push(c('answer', args.at(-1), 'chalbert'));
        return '';
      },
    });
    expect(plan(thread).dispatch.map(d => d.kind)).toEqual(['rearm-no-code']);
    expect(plan(thread, { headRefOid: HEAD.toUpperCase() }).dispatch.map(d => d.kind)).toEqual(['rearm-no-code']);
    expect(plan(thread, { headRefOid: 'b'.repeat(40) }).dispatch.map(d => d.kind)).toEqual(['fix']);
    expect(() => runStandDownAnswer(['42', '--repo=web-everything/web-everything', '--reason=Retry', '--actor=chalbert',
      '--channel=chat', '--disposition=rearm-review', '--no-code-owed'], {
      gh: () => JSON.stringify({ comments: thread.slice(0, -1), labels: [{ name: 'review:changes' }], headRefOid: 'b'.repeat(40) }),
    })).toThrow(/head moved/);
  });
  it('explicit ceremony replaces a receipted failed attempt and spends each replacement once', () => {
    const thread = [...comments, c('receipt', core.NO_CODE_REARM_RECEIPT('answer', HEAD))];
    const replace = id => runStandDownAnswer(['42', '--repo=web-everything/web-everything', '--reason=Inspected failed writer; retry once',
      '--actor=chalbert', '--channel=chat', '--disposition=rearm-review', '--no-code-owed'], {
      gh: args => {
        if (args[1] === 'view') return JSON.stringify({ comments: thread, labels: [{ name: 'review:changes' }], headRefOid: HEAD });
        thread.push(c(id, args.at(-1), 'chalbert'));
        return '';
      },
    });
    expect(plan(thread).dispatch).toEqual([]);
    replace('replacement');
    expect(core.parseOperatorAnswer(thread.at(-1))).toMatchObject({ supersedes: 'answer' });
    expect(plan(thread).dispatch.map(d => d.kind)).toEqual(['rearm-no-code']);
    thread.push(c('replacement-receipt', core.NO_CODE_REARM_RECEIPT('replacement', HEAD)));
    expect(plan(thread).dispatch).toEqual([]);
    replace('replacement-2');
    expect(core.parseOperatorAnswer(thread.at(-1))).toMatchObject({ supersedes: 'replacement' });
    expect(plan(thread).dispatch).toHaveLength(1);
    expect(plan(thread).dispatch[0]).toMatchObject({ kind: 'rearm-no-code', answerId: 'replacement-2' });
  });
  it('a manually relayed replacement of the latest receipted ruling clears its original window', () => {
    const replacement = c('replacement', core.buildOperatorAnswer({ standDownId: 'stop', actor: 'chalbert', channel: 'chat',
      reason: 'Inspected failure', disposition: 'rearm-review', noCodeOwed: true, supersedes: 'answer' }), 'chalbert');
    expect(plan([...comments, c('receipt', core.NO_CODE_REARM_RECEIPT('answer', HEAD)), replacement]).dispatch.map(d => d.kind)).toEqual(['rearm-no-code']);
  });
  it.each([
    ['no receipt', []],
    ['forged receipt', [c('r', core.NO_CODE_REARM_RECEIPT('answer', HEAD), 'outsider')]],
    ['wrong receipt answer', [c('r', core.NO_CODE_REARM_RECEIPT('other', HEAD))]],
    ['wrong receipt head', [c('r', core.NO_CODE_REARM_RECEIPT('answer', 'b'.repeat(40)))]],
    ['later fix claim', [c('r', core.NO_CODE_REARM_RECEIPT('answer', HEAD)), begin]],
    ['later changes verdict', [c('r', core.NO_CODE_REARM_RECEIPT('answer', HEAD)), verdict]],
    ['completed rearm', [c('r', core.NO_CODE_REARM_RECEIPT('answer', HEAD)), c('done', REARM_COMMENT_MARKER)]],
    ['completed no-change', [c('r', core.NO_CODE_REARM_RECEIPT('answer', HEAD)), c('done', NO_CHANGE_COMMENT_MARKER)]],
    ['newer stand-down', [c('r', core.NO_CODE_REARM_RECEIPT('answer', HEAD)), c('new-stop', buildStandDownComment({ reason: 'needs-judgment', detail: 'New question', head: HEAD }))]],
    ['newer ordinary answer', [c('r', core.NO_CODE_REARM_RECEIPT('answer', HEAD)), c('ordinary', core.buildOperatorAnswer({ standDownId: 'stop', actor: 'chalbert', channel: 'chat', reason: 'Code is owed' }), 'chalbert')]],
  ])('a replacement cannot bypass %s', (_, between) => {
    const replacement = c('replacement', core.buildOperatorAnswer({ standDownId: 'stop', actor: 'chalbert', channel: 'chat',
      reason: 'Retry', disposition: 'rearm-review', noCodeOwed: true, supersedes: 'answer' }), 'chalbert');
    expect(predicate({ comments: [...comments, ...between, replacement] }).state).not.toBe('ready');
  });
  it.each([undefined, 'missing-answer'])('replacement must explicitly supersede the latest answer (%s)', supersedes => {
    const replacement = c('replacement', core.buildOperatorAnswer({ standDownId: 'stop', actor: 'chalbert', channel: 'chat',
      reason: 'Retry', disposition: 'rearm-review', noCodeOwed: true, supersedes }), 'chalbert');
    expect(predicate({ comments: [...comments, c('r', core.NO_CODE_REARM_RECEIPT('answer', HEAD)), replacement] }).state).toBe('held');
  });
  it('ceremony refuses an unspent ruling without posting a replacement', () => {
    let writes = 0;
    expect(() => runStandDownAnswer(['42', '--repo=web-everything/web-everything', '--reason=Retry',
      '--actor=chalbert', '--channel=chat', '--disposition=rearm-review', '--no-code-owed'], {
      gh: args => {
        if (args[1] === 'view') return JSON.stringify({ comments, labels: [{ name: 'review:changes' }], headRefOid: HEAD });
        writes++;
      },
    })).toThrow(/no unresolved stand-down/);
    expect(writes).toBe(0);
  });
  it('after a spent rearm, a later changes verdict resumes ordinary fix planning', () => {
    const thread = [...comments, c('receipt', core.NO_CODE_REARM_RECEIPT('answer', HEAD))];
    expect(plan(thread, { labels: ['review:pending'] }).dispatch.filter(d => d.kind === 'fix')).toEqual([]);
    thread.push(c('rearmed', REARM_COMMENT_MARKER), { ...verdict, id: 'new-verdict' });
    const result = plan(thread);
    expect(result.dispatch.map(d => d.kind)).toEqual(['fix']);
    expect(result.refusals.filter(r => r.kind.startsWith('no-code-rearm'))).toEqual([]);
  });
  it('a new push retires the old no-code ruling and resumes ordinary fix planning', () => {
    expect(plan(comments, { headRefOid: 'b'.repeat(40) }).dispatch.map(d => d.kind)).toEqual(['fix']);
  });
  it('a no-code answer dispatches rearm-no-code and zero fix rows', () => {
    const result = plan();
    expect(result.dispatch.map(d => d.kind)).toEqual(['rearm-no-code']);
    expect(result.dispatch[0]).toMatchObject({ answerId: 'answer', expectHead: HEAD });
  });
  it('already-landed content refuses a ready no-code answer without rearm-no-code', () => {
    expect(predicate()).toMatchObject({ state: 'ready', answerId: 'answer' });
    const result = plan(comments, { alreadyLandedInMain: { carrierPr: 43 } });
    expect(result.dispatch.filter(d => d.kind === 'rearm-no-code')).toEqual([]);
    expect(result.dispatch).toEqual([]);
    expect(result.refusals).toContainEqual(expect.objectContaining({ kind: 'already-landed', carrierPr: 43 }));
  });
  it('unresolved operator send-back wins over a ready no-code answer without rearm-no-code', () => {
    const sendBack = c('send-back', `🔁 review — changes requested\n\nRecorded by chalbert via chat.\n\nFix the outstanding defect at head \`${'b'.repeat(40)}\`.`, 'chalbert');
    const thread = [sendBack, ...comments];
    expect(predicate({ comments: thread })).toMatchObject({ state: 'ready', answerId: 'answer' });
    const result = plan(thread);
    expect(result.dispatch.filter(d => d.kind === 'rearm-no-code')).toEqual([]);
    expect(result.dispatch).toHaveLength(1);
    expect(result.dispatch[0]).toMatchObject({ kind: 'fix', mode: 'ruling-not-addressed',
      rulingNotAddressed: { items: [expect.objectContaining({ id: 'send-back' })] } });
  });
  it('fix-begin after answer retires the ruling and resumes ordinary fix planning', () => {
    const result = plan([...comments, begin]);
    expect(result.dispatch.map(d => d.kind)).toEqual(['fix']);
    expect(result.refusals.filter(r => r.kind.startsWith('no-code-rearm'))).toEqual([]);
  });
  it('ticks 2 and 3 plan nothing, spent plus one note while changes stands', () => {
    const thread = [...comments, c('receipt', core.NO_CODE_REARM_RECEIPT('answer', HEAD))];
    let posted = 0;
    for (const tick of [2, 3]) {
      const result = plan(thread);
      expect(result.dispatch, `tick ${tick}`).toEqual([]);
      expect(result.refusals).toContainEqual(expect.objectContaining({ kind: 'no-code-rearm-spent' }));
      expect(result.notes).toHaveLength(1);
      expect(result.notes[0].text).toContain('a fresh answer is needed');
      const note = planNoteComment(result.notes[0], thread);
      if (!note.alreadyPosted) { thread.push(c('note', note.body)); posted++; }
    }
    expect(posted).toBe(1);
  });
  it.each([100, 101])('a %i-row incomplete snapshot cannot miss the 101st-comment answer', count => {
    const thread = Array.from({ length: count }, (_, i) => c(`f${i}`, 'filler'));
    const result = plan(thread);
    expect(result.dispatch).toEqual([]);
    expect(result.refusals).toContainEqual(expect.objectContaining({ kind: 'thread-truncated' }));
  });
});
