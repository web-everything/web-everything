// @vitest-environment node
/**
 * @file own-account-places.test.mjs
 * @description Each place that starts or releases something accepts our real accounts, decided by the account GitHub
 *   names (type and number), and the readers in front of them read that account. A reader failure holds.
 */
import { describe, expect, it, vi } from 'vitest';
import { withAuthorAccounts, withListedAuthorAccountsPerPr, withListedCommentAccounts } from '../comment-accounts.mjs';
import { isTrustedPrAuthor, decideOwner, findOwnerPrs, heldOwnerCandidates, MAIN_CI_RED_DEFAULTS } from '../../conveyor/main-ci-red-core.mjs';
import { readOpenPrsForOwner } from '../../conveyor/main-ci-red-probe.mjs';
import { isTrustedSupersedeAuthor } from '../../conveyor/supersede-rule.mjs';
import { parseLatestHumanClearedSha, buildClearedHumanMarker, buildReviewedShaMarker } from '../review-escalation.mjs';
import { createGhProvider } from '../review-label-provider.mjs';
import { defaultListPrs as listForRuling } from '../../conveyor/ruling-needed-sweep.mjs';
import { defaultListPrs as listForAdvisory } from '../../conveyor/advisory-label-sweep.mjs';
import { defaultListOpenPrs } from '../../conveyor/stuck-pr-watch.mjs';
import { readPrThread } from '../../operations/record-referral-ruling-io.mjs';
import { defaultListPrs as listForClear } from '../../conveyor/delegated-clear-human.mjs';
import { defaultReadPrView } from '../../conveyor/draft-promotion-loop.mjs';
import { enrichPrsWithCompleteComments } from '../../conveyor/pr-comments-complete.mjs';
import { createPrReader } from '../../operations/pr-status-io.mjs';
import { isTrustedMarkerAuthor } from '../marker-authorship.mjs';
import { makePrepReviewDeps } from '../../conveyor/prep-review-io.mjs';
import { gatherPrFacts } from '../../merge-gate-check.mjs';
import { readRepairFloors } from '../../conveyor/tick-core.mjs';
import { isFixRoundRearmComment, REARM_COMMENT_MARKER } from '../../conveyor/rearm-round-count.mjs';

const BOT = { __typename: 'Bot', databaseId: 332649731 };
const OPERATOR = { __typename: 'User', databaseId: 760299 };
const accounts = (rows) => ({ data: { nodes: rows } });

describe('a PR author', () => {
  it.each([
    ['main-ci-red-probe', exec => readOpenPrsForOwner({ exec, repoSlug: 'o/r' })[0]],
    ['prep-review-io', exec => makePrepReviewDeps({ root: '.', env: {}, exec, provider: {} }).readPrAuthor({ number: 7191 }, 'o/r')],
    ['merge-gate-check', exec => gatherPrFacts({ repo: 'o/r', num: 1, cwd: '.', defaultBranch: 'main', exec }).pr],
  ])('%s retains the looked-up foreign account instead of trusting its listed login', (name, read) => {
    const id = `PR_foreign_${name}`;
    const row = { id, number: 1, author: { login: 'app/web-everything' }, labels: [], isCrossRepository: false };
    const exec = (_file, args) => JSON.stringify(args[0] === 'api'
      ? { data: { repository: { nameWithOwner: 'o/r' }, nodes: [{ id, author: { __typename: 'Bot', databaseId: 1 } }] } }
      : args[1] === 'list' ? [row] : row);
    const result = read(exec);
    expect(result.author.databaseId).toBe(1);
    expect(isTrustedPrAuthor(result)).toBe(false);
  });
  const ours = [['app/web-everything', BOT], ['chalbert', OPERATOR]];
  it('is ours by the account, in the red-main and supersede places', () => {
    for (const [login, account] of ours) {
      expect(isTrustedPrAuthor({ author: { login, ...account } })).toBe(true);
      expect(isTrustedSupersedeAuthor({ author: { login, ...account } })).toBe(true);
    }
  });
  it('is not ours on a name alone or with another account', () => {
    for (const author of [{ login: 'app/web-everything' }, { login: 'chalbert' }, { login: 'chalbert', __typename: 'User', databaseId: 1 }]) {
      expect(isTrustedPrAuthor({ author })).toBe(false);
      expect(isTrustedSupersedeAuthor({ author })).toBe(false);
    }
  });
  it('is numbered by the list read, and an unreadable account leaves ownership unknown', () => {
    const row = { id: 'PR_owner_1', author: { login: 'app/web-everything' } };
    const answer = { data: { ...accounts([{ id: row.id, author: BOT }]).data, repository: { nameWithOwner: 'web-everything/web-everything' } } };
    const exec = (_file, args) => JSON.stringify(args[0] === 'api' ? answer : [row]);
    expect(isTrustedPrAuthor(readOpenPrsForOwner({ exec })[0])).toBe(true);
    const down = (_file, args) => {
      if (args[0] === 'api') throw new Error('gh down');
      return JSON.stringify([{ ...row, id: 'PR_owner_2' }]);
    };
    const held = readOpenPrsForOwner({ exec: down });
    expect(held.map((pr) => pr.accountsUnreadable)).toEqual([true]);
    expect(isTrustedPrAuthor(held[0])).toBe(false);
  });
  it('an unreadable author holds only its own row; while it could be the owner, ownership is unknown', () => {
    const rows = [1, 2].map((number) => ({ number, id: `PR_owner_part_${number}`, headRefName: `lane/main-fix-${number}`, author: { login: 'app/web-everything' } }));
    const exec = (_file, args) => {
      if (args[0] !== 'api') return JSON.stringify(rows);
      if (args.includes(`ids[]=${rows[0].id}`)) throw new Error('gh down');
      return JSON.stringify({ data: { nodes: [{ id: rows[1].id, author: BOT }], repository: { nameWithOwner: 'web-everything/web-everything' } } });
    };
    const prs = readOpenPrsForOwner({ exec });
    expect(prs.map((pr) => pr.accountsUnreadable === true)).toEqual([true, false]);
    expect(isTrustedPrAuthor(prs[1])).toBe(true);
    const state = { status: 'red', firstRed: { sha: 'b'.repeat(40), createdAt: '2026-01-01T00:00:00Z' }, redSinceMs: 0 };
    const settings = { ...MAIN_CI_RED_DEFAULTS, mainCiRedEnabled: true, mainCiRedOwnerDispatch: true, mainCiRedThresholdMs: 0 };
    const only = [prs[0]];
    expect(findOwnerPrs({ firstRed: state.firstRed, prs: only, settings })).toEqual([]);
    expect(heldOwnerCandidates({ firstRed: state.firstRed, prs: only, settings }).map((pr) => pr.number)).toEqual([1]);
    expect(decideOwner({ state, now: Date.parse('2026-01-02T00:00:00Z'), settings, prs: only })).toMatchObject({ owed: false, reason: 'owner-unknown' });
    expect(findOwnerPrs({ firstRed: state.firstRed, prs, settings }).map((pr) => pr.number)).toEqual([2]);
  });
  it.each([['no', undefined], ['an empty', ''], ['an unusable', 7]])('holds a row of a listed login with %s node id, and no other', (_what, id) => {
    const gh = vi.fn();
    const row = { number: 1, ...(id === undefined ? {} : { id }), author: { login: 'web-everything' } };
    const stranger = { ...row, number: 2, author: { login: 'someone' } };
    const numbered = { ...row, number: 3, author: { login: 'web-everything', ...BOT } };
    const rows = withListedAuthorAccountsPerPr([row, stranger, numbered], { gh, repo: 'o/r' });
    expect(rows.map((pr) => pr.accountsUnreadable === true)).toEqual([true, false, false]);
    expect(gh).not.toHaveBeenCalled();
  });
  it('needs a repository', () => {
    expect(() => withAuthorAccounts([], { gh: vi.fn() })).toThrow(/need a repository/);
  });
  it('asks nothing for an author whose name is not listed', () => {
    const gh = vi.fn();
    const rows = [{ id: 'PR_owner_3', author: { login: 'someone' } }];
    expect(withAuthorAccounts(rows, { gh, repo: 'o/r' })).toBe(rows);
    expect(gh).not.toHaveBeenCalled();
  });
});

describe('human clearance', () => {
  const head = 'a'.repeat(40);
  const body = `${buildReviewedShaMarker(head)}\n${buildClearedHumanMarker('chalbert')}`;
  const cleared = (author) => parseLatestHumanClearedSha([{ author, body }]);
  it('counts the operator account and not another account under that name', () => {
    expect(cleared({ login: 'chalbert', ...OPERATOR })).toBe(head);
    expect(cleared({ login: 'chalbert', __typename: 'User', databaseId: 1 })).toBeNull();
    expect(cleared({ login: 'chalbert', ...BOT })).toBeNull();
  });
});

describe('a comment list read', () => {
  it('tick-core does not count a rearm marker from a foreign account under our listed login', () => {
    const id = 'IC_floor_foreign';
    const exec = (_file, args) => JSON.stringify(args[0] === 'api'
      ? accounts([{ id, author: { __typename: 'Bot', databaseId: 1 } }])
      : { comments: [{ id, author: { login: 'web-everything' }, body: REARM_COMMENT_MARKER }] });
    const result = readRepairFloors({ prs: [{ prNumber: 1, labels: ['review:changes'] }], repo: 'o/r', exec,
      countRearmComments: comments => comments.filter(isFixRoundRearmComment).length });
    expect(result.prRearmCounts).toEqual({ 1: 0 });
    expect(result.repairHeldPrs).toEqual([]);
  });
  const comment = (id) => ({ id, body: 'note', author: { login: 'web-everything' } });
  const readers = [
    ['ruling-needed-sweep', (exec) => listForRuling({ exec, repo: 'o/r' })],
    ['advisory-label-sweep', (exec) => listForAdvisory({ exec, repo: 'o/r' })],
    ['stuck-pr-watch', (exec) => defaultListOpenPrs({ exec, repo: 'o/r' })],
    ['delegated-clear-human', (exec) => listForClear({ exec, repo: 'o/r' })],
  ];
  it.each(readers)('%s does not count a marker from a foreign account under our listed login', (name, read) => {
    const id = `IC_${name}_foreign`;
    const exec = (_file, args) => JSON.stringify(args[0] === 'api'
      ? accounts([{ id, author: { __typename: 'Bot', databaseId: 1 } }])
      : [{ number: 1, comments: [comment(id)] }]);
    const rows = read(exec);
    expect(rows).toHaveLength(1);
    expect(rows[0].comments.filter(isTrustedMarkerAuthor)).toEqual([]);
  });

  it.each([
    ['draft-promotion-loop', (exec) => defaultReadPrView({ repoSlug: 'o/r', prNumber: 1,
      runGh: args => exec('gh', args) }).comments],
    ['review-label-provider', (exec) => createGhProvider({ exec: args => exec('gh', args) }).readPrState('o/r', 1).comments],
    ['record-referral-ruling', (exec) => readPrThread('o/r', 1, { readJson: args => JSON.parse(exec('gh', args)) }).comments],
    ['pr-comments-complete', (exec) => enrichPrsWithCompleteComments([JSON.parse(exec('gh', ['pr', 'view']))],
      { accounts: args => JSON.parse(exec('gh', args)), annotate: pr => pr })[0].comments],
    ['pr-status', (exec) => createPrReader({ run: exec, reconcile: true })({ repo: 'o/r', pr: 1 }).prs[0].comments],
  ])('%s returns numbered comments that reject a foreign account under our listed login', (name, read) => {
    const id = `IC_return_${name}`;
    const exec = (_file, args) => JSON.stringify(args[0] === 'api'
      ? { data: { repository: { nameWithOwner: 'o/r' }, nodes: [{ id, author: { __typename: 'Bot', databaseId: 1 } }] } }
      : { number: 1, headRefOid: 'a'.repeat(40), labels: [], isCrossRepository: false, comments: [comment(id)] });
    const comments = read(exec);
    expect(comments).toHaveLength(1);
    expect(comments.filter(isTrustedMarkerAuthor)).toEqual([]);
  });
  it('carries the account, and leaves a row out when it cannot be read', () => {
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    for (const [name, read] of readers) {
      const id = `IC_${name}`;
      const exec = (_file, args) => JSON.stringify(args[0] === 'api' ? accounts([{ id, author: BOT }]) : [{ number: 1, comments: [comment(id)] }]);
      expect(read(exec)[0].comments[0].author).toMatchObject(BOT);
      const down = (_file, args) => {
        if (args[0] === 'api') throw new Error('gh down');
        return JSON.stringify([{ number: 1, comments: [comment(`${id}_down`)] }]);
      };
      expect(read(down), name).toEqual([]);
    }
    vi.restoreAllMocks();
  });
  it('carries the account in the verdict state and referral thread reads', () => {
    const view = (id) => ({ headRefOid: 'a'.repeat(40), comments: [comment(id)] });
    const asked = [];
    // The read names its repository, and only an answer from that one counts.
    const from = (nameWithOwner) => createGhProvider({ exec: (args) => {
      if (args[0] !== 'api') return JSON.stringify(view('IC_state'));
      asked.push(args);
      return JSON.stringify({ data: { repository: { nameWithOwner }, ...accounts([{ id: 'IC_state', author: BOT }]).data } });
    } });
    expect(() => from('other/r').readPrState('o/r', 1)).toThrow('comment accounts unreadable');
    expect(from('o/r').readPrState('o/r', 1).comments[0].author).toMatchObject(BOT);
    expect(asked[0]).toEqual(expect.arrayContaining(['owner=o', 'name=r']));
    const readJson = (args) => (args[0] === 'api' ? accounts([{ id: 'IC_thread', author: BOT }]) : view('IC_thread'));
    expect(readPrThread('o/r', 1, { readJson }).comments[0].author).toMatchObject(BOT);
  });
  it('asks once for a whole list', () => {
    const gh = vi.fn(() => accounts([{ id: 'IC_a', author: BOT }, { id: 'IC_b', author: BOT }]));
    withListedCommentAccounts([{ comments: [comment('IC_a')] }, { comments: [comment('IC_b')] }], { gh, cache: new Map() });
    expect(gh).toHaveBeenCalledTimes(1);
  });
});
