/**
 * A comment the reader itself wrote gets its account number too, listed login or not, and the number decides.
 * Every account here is made up except our App's published number.
 */
import { describe, it, expect, vi } from 'vitest';
import { withCommentAccounts } from '../comment-accounts.mjs';
import { isAutomationAuthored } from '../marker-authorship.mjs';

vi.unmock('../our-account.mjs');

const own = id => ({ id, viewerDidAuthor: true, author: { login: 'unlisted-sign-in' }, body: 'x' });
const answer = author => vi.fn(() => ({ data: { nodes: [{ id: 'IC_1', author }] } }));

describe('a comment by the reading sign-in under a login that is not listed', () => {
  it('is looked up, and another account number is not counted', () => {
    const gh = answer({ __typename: 'User', databaseId: 1 });
    const [read] = withCommentAccounts([own('IC_1')], { gh, cache: new Map() });
    expect(gh).toHaveBeenCalledTimes(1);
    expect(isAutomationAuthored(read)).toBe(false);
  });
  it('counts when the number is one of ours', () => {
    const [read] = withCommentAccounts([own('IC_1')], { gh: answer({ __typename: 'Bot', databaseId: 332649731 }), cache: new Map() });
    expect(isAutomationAuthored(read)).toBe(true);
  });
  it.each([{ __typename: 'User', databaseId: 1 }, { type: 'User' }])('account facts %j decide before the reader flag', (facts) => {
    expect(isAutomationAuthored({ viewerDidAuthor: true, author: { login: 'web-everything', ...facts } })).toBe(false);
  });
});
