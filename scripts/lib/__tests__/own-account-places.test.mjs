/**
 * @file own-account-places.test.mjs
 * @description Each place that starts or releases something accepts our real accounts, decided by the account GitHub
 *   names (type and number), and the readers in front of them read that account. A reader failure holds.
 */
import { describe, expect, it, vi } from 'vitest';
import { withAuthorAccounts, withListedCommentAccounts } from '../comment-accounts.mjs';
import { isTrustedPrAuthor } from '../../conveyor/main-ci-red-core.mjs';
import { readOpenPrsForOwner } from '../../conveyor/main-ci-red-probe.mjs';
import { isTrustedSupersedeAuthor } from '../../conveyor/supersede-rule.mjs';
import { parseLatestHumanClearedSha, buildClearedHumanMarker, buildReviewedShaMarker } from '../review-escalation.mjs';
import { createGhProvider } from '../review-label-provider.mjs';
import { defaultListPrs as listForRuling } from '../../conveyor/ruling-needed-sweep.mjs';
import { defaultListPrs as listForAdvisory } from '../../conveyor/advisory-label-sweep.mjs';
import { defaultListOpenPrs } from '../../conveyor/stuck-pr-watch.mjs';
import { readPrThread } from '../../operations/record-referral-ruling-io.mjs';

const BOT = { __typename: 'Bot', databaseId: 332649731 };
const OPERATOR = { __typename: 'User', databaseId: 760299 };
const accounts = (rows) => ({ data: { nodes: rows } });

describe('a PR author', () => {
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
    expect(readOpenPrsForOwner({ exec: down })).toBeNull();
  });
  it('asks nothing for an author whose name is not listed', () => {
    const gh = vi.fn();
    const rows = [{ id: 'PR_owner_3', author: { login: 'someone' } }];
    expect(withAuthorAccounts(rows, { gh })).toBe(rows);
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
  const comment = (id) => ({ id, body: 'note', author: { login: 'web-everything' } });
  const readers = [
    ['ruling-needed-sweep', (exec) => listForRuling({ exec, repo: 'o/r' })],
    ['advisory-label-sweep', (exec) => listForAdvisory({ exec, repo: 'o/r' })],
    ['stuck-pr-watch', (exec) => defaultListOpenPrs({ exec, repo: 'o/r' })],
  ];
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
