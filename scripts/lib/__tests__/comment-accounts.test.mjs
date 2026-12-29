import { describe, expect, it } from 'vitest';
import { withCommentAccounts } from '../comment-accounts.mjs';
import { isTrustedMarkerAuthor } from '../marker-authorship.mjs';
import { enrichPrsWithCompleteComments } from '../../conveyor/pr-comments-complete.mjs';

const BOT = { __typename: 'Bot', databaseId: 332649731 };
const listed = (id, login = 'web-everything') => ({ id, body: 'x', author: { login } });
/** A fake `gh`: answers each asked id from `accounts`, and keeps what was asked. */
const fake = (accounts, asked = []) => (args) => {
  const ids = args.filter((a) => a.startsWith('ids[]=')).map((a) => a.slice(6));
  asked.push(ids);
  return { data: { nodes: ids.map((id) => (accounts[id] === undefined ? null : { id, author: accounts[id] })) } };
};

describe('the account behind a comment read with the login only', () => {
  it('asks only for comments whose login would count, and decides them by the account', () => {
    const asked = [];
    const comments = [listed('IC_a'), listed('IC_b'), listed('IC_c', 'somebody-else')];
    const out = withCommentAccounts(comments, { gh: fake({ IC_a: BOT, IC_b: { __typename: 'User', databaseId: 1 } }, asked), cache: new Map() });
    expect(asked).toEqual([['IC_a', 'IC_b']]);
    expect(out.map(isTrustedMarkerAuthor)).toEqual([true, false, false]);
  });
  it('a writer GitHub gives no number for is nobody', () => {
    const out = withCommentAccounts([listed('IC_a')], { gh: fake({ IC_a: null }), cache: new Map() });
    expect(isTrustedMarkerAuthor(out[0])).toBe(false);
  });
  it.each([
    ['an unanswered comment', fake({})],
    ['an error answer', () => ({ errors: [{ message: 'x' }] })],
    ['a failed call', () => { throw new Error('HTTP 502'); }],
  ])('%s throws, so nothing is decided on the login', (_name, gh) => {
    expect(() => withCommentAccounts([listed('IC_a')], { gh, cache: new Map() })).toThrow();
  });
  it('returns the same array, with no call, when nothing needs a number', () => {
    const comments = [{ id: 'IC_a', body: 'x', author: { login: 'web-everything', type: 'Bot', id: 332649731 } }, listed('IC_c', 'somebody-else')];
    expect(withCommentAccounts(comments, { gh: () => { throw new Error('no call'); }, cache: new Map() })).toBe(comments);
  });
  it('asks in batches of 100', () => {
    const asked = [];
    const comments = Array.from({ length: 150 }, (_, i) => listed(`IC_batch_${i}`));
    withCommentAccounts(comments, { gh: fake(Object.fromEntries(comments.map((c) => [c.id, BOT])), asked), cache: new Map() });
    expect(asked.map((ids) => ids.length)).toEqual([100, 50]);
  });
});

describe('the planner list read', () => {
  // Each case its own comment id: an answered account is kept for the life of the process.
  const run = (accounts, errors = [], id = 'IC_list_1') => enrichPrsWithCompleteComments(
    [{ number: 1, comments: [listed(id)] }, { number: 2, comments: [] }],
    { accounts, annotate: (pr) => pr, onError: (pr) => errors.push(pr.number) });
  it('gives a short thread the account, so another account under our login does not count', () => {
    const [pr] = run(fake({ IC_list_1: { __typename: 'User', databaseId: 1 } }));
    expect(isTrustedMarkerAuthor(pr.comments[0])).toBe(false);
  });
  it('holds a PR whose accounts cannot be read, and keeps the others', () => {
    const errors = [];
    const out = run(() => { throw new Error('HTTP 502'); }, errors, 'IC_list_2');
    expect(out.map((p) => p.number)).toEqual([2]);
    expect(errors).toEqual([1]);
    expect(out.discoveryIncomplete).toBe(true);
  });
});
