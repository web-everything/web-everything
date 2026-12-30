import { usePolicyFixture } from '../soak/policy-fixture.mjs';
import { describe, it, expect, vi } from 'vitest';
import { basename } from 'node:path';
import { sealedStatusPath } from '../../lib/red-team-sealed-status.mjs';
import * as core from '../stand-down-answer-core.mjs';
import { buildStandDownComment } from '../stand-down.mjs';
import { planNoteComment } from '../reconcile-note-comment.mjs';
import { planReconcile } from '../reconcile-core.mjs';
import { REARM_COMMENT_MARKER, NO_CHANGE_COMMENT_MARKER, noCodeOwedAuthorization } from '../rearm-review.mjs';
import { runStandDownAnswer } from '../stand-down-answer.mjs';

const HEAD = 'a'.repeat(40);
/** A writer as GitHub names it: our two accounts carry their type and number, any other login stands alone. */
const who = (login) => (login === 'web-everything' ? { login, __typename: 'Bot', databaseId: 332649731 }
  : login === 'chalbert' ? { login, __typename: 'User', databaseId: 760299 } : { login });
const c = (id, body, login = 'web-everything') => ({ id, body, author: who(login) });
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
    ['red-team pending', { labels: ['review:changes', 'red-team:pending'], redTeamStatus: { status: 'queued' } }],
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


describe('pre-verdict pending no-code evidence', () => {
  const fixture = usePolicyFixture('2026-12-02T17:00:00Z');
  const labels = ['review:changes', 'review:human', 'review-round:1', 'review-status:stood-down',
    'status:answered-waiting-fixer', 'red-team:pending'];
  const input = (over = {}) => ({ labels, comments, headRefOid: HEAD, ...over });
  const gate = (over = {}) => core.redTeamPendingBlocksNoCodeRearm(input(over));
  const marker = (rev, pr = 42) => `<!-- we:red-team-advisory pr=${pr} rev=${rev} -->`;

  it('planner admits pre-verdict pending', () => {
    expect(predicate({ labels })).toMatchObject({ state: 'ready',
      why: 'ready; red-team status is re-read by the executor before any write' });
    expect(predicate({ labels, redTeamStatus: null })).toMatchObject({ state: 'ready' });
    const replay = planReconcile({ requiredChecks: ['gate'], agents: [], now: 0,
      verdictSettings: { recheckNotCiBreak: false, voidNeedsHumanWhenCiGreen: false },
      prs: [{ number: 42, state: 'OPEN', headRefName: 'lane/fixture', headRefOid: HEAD, labels, comments,
        mergeStateStatus: 'CLEAN', statusCheckRollup: [{ name: 'gate', status: 'completed', conclusion: 'success' }] }] });
    expect(replay.dispatch).toContainEqual(expect.objectContaining({ kind: 'rearm-no-code',
      why: 'ready; red-team status is re-read by the executor before any write' }));
  });
  it('planner omission still detects a spent pending answer', () => {
    expect(predicate({ labels, comments: [...comments, c('r', core.NO_CODE_REARM_RECEIPT('answer', HEAD))] }))
      .toMatchObject({ state: 'spent' });
  });
  it.each(['review:accepted', 'advisory:accepted', 'ready-to-merge', 'red-team:clear'])(
    'pending blocks when accepted: %s', label => {
      expect(gate({ labels: [...labels, label], redTeamStatus: null }))
        .toEqual({ blocks: true, reason: 'red-team hold stands' });
      expect(predicate({ labels: [...labels, label], redTeamStatus: null }))
        .toMatchObject({ state: 'held', why: 'red-team hold stands' });
    });
  it.each([
    [{ status: 'queued' }, 'red-team pass in flight'],
    [{ status: 'running' }, 'red-team pass in flight'],
    [{ status: 'finished', result: 'ran' }, 'red-team pass in flight'],
    [{ unreadable: true }, 'red-team status unreadable'],
    [false, 'red-team status unreadable'],
  ])('pending blocks on stored status %j', (redTeamStatus, why) => {
    expect(predicate({ labels, redTeamStatus })).toMatchObject({ state: 'held', why });
  });
  it.each([
    ['full', marker(HEAD), 'chalbert', true],
    ['short prefix', marker(HEAD.slice(0, 7)), 'chalbert', true],
    ['uppercase', marker(HEAD.toUpperCase()), 'chalbert', true],
    ['quoted mid-body', `quoted result\n> ${marker(HEAD)}\nend`, 'chalbert', true],
    ['foreign PR', marker(HEAD, 999), 'chalbert', true],
    ['six chars', marker(HEAD.slice(0, 6)), 'chalbert', false],
    ['non hex', marker('z'.repeat(40)), 'chalbert', false],
    ['another head', marker('b'.repeat(40)), 'chalbert', false],
    ['viewer only', marker(HEAD), null, false],
    ['outsider', marker(HEAD), 'outsider', false],
    ['later matching marker', `${marker('b'.repeat(40))}\n${marker(HEAD)}`, 'chalbert', true],
  ])('marker rule: %s', (_, body, login, blocks) => {
    const result = c('red-team-result', body, login);
    if (login === null) { delete result.author; result.viewerDidAuthor = true; }
    const evidence = [...comments, result];
    expect(gate({ comments: evidence, redTeamStatus: null }).blocks).toBe(blocks);
    expect(predicate({ labels, comments: evidence, redTeamStatus: null }).state).toBe(blocks ? 'held' : 'ready');
  });
  it.each([
    ['labels not array', { labels: null }],
    ['non-string label', { labels: [...labels, {}] }],
    ['comments not array', { comments: null }],
    ['non-string body', { comments: [...comments, c('bad', null)] }],
    ['null comment', { comments: [...comments, null] }],
    ['head not 40 hex', { headRefOid: 'bad' }],
    ['head newline', { headRefOid: HEAD + '\n' }],
  ])('fail closed on %s', (_, over) => {
    expect(gate(over)).toEqual({ blocks: true, reason: 'red-team evidence unreadable' });
    expect(predicate({ labels, ...over })).toMatchObject({ state: 'held', why: 'red-team evidence unreadable' });
  });
  it.each([false, true].flatMap(pending => [false, true].map(accepted => ({ pending, accepted }))))(
    'red-team:blocked always refuses: %j', ({ pending, accepted }) => {
      expect(predicate({ labels: ['review:changes', 'red-team:blocked',
        ...(pending ? ['red-team:pending'] : []), ...(accepted ? ['review:accepted'] : [])], redTeamStatus: null }))
        .toMatchObject({ state: 'held', why: 'red-team hold stands' });
    });
  it('fixer path still refuses pending', () => {
    expect(noCodeOwedAuthorization({ comments, liveHead: HEAD, labels, reviews: [] }))
      .toMatchObject({ allowed: false, reason: expect.stringContaining('live review labels do not permit a no-code resume') });
  });

  const store = (over = {}) => {
    const env = { WE_SHARED_RUNS_DIR: fixture.root + '/runs' };
    const identity = { repo: 'owner/repo', pr: 42, head: HEAD, env };
    const name = basename(sealedStatusPath(identity, env));
    const listDir = vi.fn(() => ['other-head.json', name]);
    const read = vi.fn(() => ({ status: 'queued' }));
    const options = { ...identity, listDir, read, ...over };
    return { options, name, listDir, read, run: () => core.readNoCodeRedTeamStatus(options) };
  };
  it.each([
    { repo: 'bad' }, { repo: null }, { pr: Symbol('bad') }, { pr: 0 }, { pr: '1x' }, { pr: 1.5 },
    { head: HEAD.slice(0, 7) }, { head: HEAD.toUpperCase() }, { head: HEAD + '\n' },
  ])('store rejects bad identity without IO: %j', over => {
    const s = store(over);
    expect(s.run()).toEqual({ unreadable: true, why: 'identity' });
    expect(s.listDir).not.toHaveBeenCalled(); expect(s.read).not.toHaveBeenCalled();
  });
  it.each(['ENOENT', 'ENOTDIR', 'EACCES'])('store listing %s is unreadable', code => {
    const s = store({ listDir: () => { throw Object.assign(Error(code), { code }); } });
    expect(s.run()).toEqual({ unreadable: true, why: 'store unreadable' });
    expect(s.read).not.toHaveBeenCalled();
  });
  it.each([[], ['README'], null, [42]])('empty or malformed store listing refuses: %j', listing => {
    const s = store({ listDir: () => listing });
    expect(s.run()).toMatchObject({ unreadable: true }); expect(s.read).not.toHaveBeenCalled();
  });
  it('only a readable populated store without this head means absence', () => {
    const s = store({ listDir: () => ['other-head.json'] });
    expect(s.run()).toBe(null); expect(s.read).not.toHaveBeenCalled();
    expect(s.options.listDir).toBeTypeOf('function');
  });
  it('store reads the exact writer path and passes through stored status', () => {
    const status = { status: 'queued' };
    const s = store({ read: vi.fn(() => status) });
    expect(s.run()).toBe(status);
    expect(s.listDir).toHaveBeenCalledWith(fixture.root + '/red-team-status');
    expect(s.options.read).toHaveBeenCalledWith({ repo: 'owner/repo', pr: 42, head: HEAD, env: s.options.env });
  });
  it.each([null, undefined, false, 'malformed', { unreadable: true }])('vanished or malformed stored status: %j', status => {
    const s = store({ read: () => status });
    expect(s.run()).toMatchObject({ unreadable: true });
    if (status === null) expect(s.run().why).toBe('status vanished');
  });
  it('stored read exceptions fail closed', () => {
    expect(store({ read: () => { throw Error('read failed'); } }).run())
      .toEqual({ unreadable: true, why: 'read failed' });
  });
});
