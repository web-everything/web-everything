import { describe, expect, it } from 'vitest';
import { withAuthorAccounts, withCommentAccounts } from '../comment-accounts.mjs';
import { isTrustedMarkerAuthor } from '../marker-authorship.mjs';
import { ownerFromGhArgv } from '../github-app-installations.mjs';
import { createOpenPrCommentReader, enrichPrsWithCompleteComments } from '../../conveyor/pr-comments-complete.mjs';
import { buildStandDownComment, standDownComments } from '../../conveyor/stand-down.mjs';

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
  it.each([
    ['a type and no number', { __typename: 'Bot' }],
    ['a number that is null', { __typename: 'User', databaseId: null }],
    ['no type', {}],
  ])('%s is an incomplete answer: it throws, and the next read asks again', (_name, author) => {
    const cache = new Map();
    const asked = [];
    expect(() => withCommentAccounts([listed('IC_a')], { gh: fake({ IC_a: author }, asked), cache })).toThrow();
    const out = withCommentAccounts([listed('IC_a')], { gh: fake({ IC_a: BOT }, asked), cache });
    expect(asked).toEqual([['IC_a'], ['IC_a']]);
    expect(isTrustedMarkerAuthor(out[0])).toBe(true);
  });
  it('a deleted writer is nobody, holds nothing up and is not asked about again', () => {
    const cache = new Map();
    const asked = [];
    const gh = fake({ IC_a: null, IC_b: BOT }, asked);
    const read = () => withCommentAccounts([listed('IC_a'), listed('IC_b')], { gh, cache }).map(isTrustedMarkerAuthor);
    expect(read()).toEqual([false, true]);
    expect(read()).toEqual([false, true]);
    expect(asked).toEqual([['IC_a', 'IC_b']]);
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
  it('a comment with no id throws: it cannot be asked about, so it is not decided on the login', () => {
    const comments = [{ body: 'x', author: { login: 'web-everything' } }];
    expect(() => withCommentAccounts(comments, { gh: () => { throw new Error('no call'); }, cache: new Map() })).toThrow(/no id/);
  });
  it('reuses an answered account across calls with the default cache', () => {
    const asked = [];
    const gh = fake({ IC_kept: BOT }, asked);
    const read = () => withCommentAccounts([listed('IC_kept')], { gh }).map(isTrustedMarkerAuthor);
    expect([read(), read()]).toEqual([[true], [true]]);
    expect(asked).toEqual([['IC_kept']]);
  });
});

describe('the lookup names the repository it reads', () => {
  const HERE = 'web-everything/web-everything';
  const THERE = 'plateauapp/plateau-app';
  /**
   * A fake `gh` behind the wrapper: it signs in for the owner the arguments name (the checkout's own when they name
   * none), and a comment of another owner's repository is not found.
   */
  const wrapper = (home, asked = []) => (args) => {
    const signedIn = ownerFromGhArgv(args) ?? 'web-everything';
    const ids = args.filter((a) => a.startsWith('ids[]=')).map((a) => a.slice(6));
    const value = (key) => args.find((a) => a.startsWith(`${key}=`))?.slice(key.length + 1);
    asked.push(ids);
    const nodes = ids.map((id) => (home[id]?.split('/')[0] === signedIn ? { id, author: BOT } : null));
    const data = { nodes, ...(value('owner') ? { repository: { nameWithOwner: `${value('owner')}/${value('name')}` } } : {}) };
    return nodes.includes(null) ? { data, errors: [{ type: 'NOT_FOUND', message: 'x' }] } : { data };
  };
  const run = (repo, ids, accounts, errors = []) => enrichPrsWithCompleteComments(
    ids.map((id, n) => ({ number: n + 1, comments: [listed(id)] })),
    { repo, accounts, annotate: (pr) => pr, onError: (pr) => errors.push(pr.number) });

  it.each([[THERE, 'IC_there'], [HERE, 'IC_here']])('reads the accounts of %s', (repo, id) => {
    const out = run(repo, [id], wrapper({ [id]: repo }));
    expect(out.map((p) => p.number)).toEqual([1]);
    expect(isTrustedMarkerAuthor(out[0].comments[0])).toBe(true);
  });
  it('with no repository given, asks for the current one and names none', () => {
    const calls = [];
    const gh = (args) => { calls.push(args); return wrapper({ IC_current: HERE })(args); };
    expect(run(null, ['IC_current'], gh)).toHaveLength(1);
    expect(calls.flat().filter((a) => /^(owner|name)=/.test(a))).toEqual([]);
  });
  it.each([
    ['is not found (null, with an error)', (gh) => gh],
    ['is not found (the call fails)', (gh) => (args) => { const r = gh(args); if (r.errors) throw new Error('gh: NOT_FOUND'); return r; }],
    ['answers null with no error', (gh) => (args) => ({ data: gh(args).data })],
  ])('holds only the request whose comment %s', (_name, shape) => {
    // The second comment is gone between the list read and the lookup.
    const key = _name.replace(/\W+/g, '_');
    const ids = [`IC_${key}_1`, `IC_${key}_gone`, `IC_${key}_3`];
    const errors = [];
    const out = run(THERE, ids, shape(wrapper({ [ids[0]]: THERE, [ids[2]]: THERE })), errors);
    expect(errors).toEqual([2]);
    expect(out.map((p) => p.number)).toEqual([1, 3]);
    expect(out.discoveryIncomplete).toBe(true);
  });
  it('with no repository given, names the one the listed comment is on', () => {
    const calls = [];
    const gh = (args) => { calls.push(args); return wrapper({ IC_url: THERE })(args); };
    const comment = { ...listed('IC_url'), url: `https://github.com/${THERE}/pull/7#issuecomment-1` };
    expect(withCommentAccounts([comment], { gh, cache: new Map() }).map(isTrustedMarkerAuthor)).toEqual([true]);
    expect(calls[0]).toEqual(expect.arrayContaining(['owner=plateauapp', 'name=plateau-app']));
  });
  it('the lookup of a PR writer names the repository too', () => {
    const calls = [];
    const gh = (args) => { calls.push(args); return wrapper({ PR_there: THERE })(args); };
    const rows = [{ id: 'PR_there', author: { login: 'app/web-everything' } }];
    expect(withAuthorAccounts(rows, { gh, repo: THERE, cache: new Map() })[0].author.databaseId).toBe(BOT.databaseId);
    expect(calls[0]).toEqual(expect.arrayContaining(['owner=plateauapp', 'name=plateau-app']));
  });
  it.each([
    ['an answer for another repository', 'o/r', () => ({ data: { repository: { nameWithOwner: 'o/other' }, nodes: [{ id: 'IC_r', author: BOT }] } })],
    ['an answer naming no repository', 'o/r', () => ({ data: { nodes: [{ id: 'IC_r', author: BOT }] } })],
    ['a repository that is not owner/name', 'only-a-name', () => { throw new Error('no call'); }],
  ])('%s throws', (_name, repo, gh) => {
    expect(() => withCommentAccounts([listed('IC_r')], { gh, repo, cache: new Map() })).toThrow(/comment accounts/);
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
  it('withholds a PR with a hold while its lookup gives no number, and has the hold again after a full answer', () => {
    const comment = { id: 'IC_list_hold', author: { login: 'web-everything' },
      body: buildStandDownComment({ reason: 'needs-judgment', detail: 'x' }) };
    const read = (accounts) => enrichPrsWithCompleteComments([{ number: 1, comments: [comment] }],
      { accounts, annotate: (pr) => pr, onError: () => {} });
    const held = read(fake({ IC_list_hold: { __typename: 'Bot' } }));
    expect(held).toEqual([]);
    expect(held.discoveryIncomplete).toBe(true);
    expect(standDownComments(read(fake({ IC_list_hold: BOT }))[0].comments)).toHaveLength(1);
  });
  it('holds a PR whose accounts cannot be read, and keeps the others', () => {
    const errors = [];
    const out = run(() => { throw new Error('HTTP 502'); }, errors, 'IC_list_2');
    expect(out.map((p) => p.number)).toEqual([2]);
    expect(errors).toEqual([1]);
    expect(out.discoveryIncomplete).toBe(true);
  });
});

describe('the open-PR read with long threads', () => {
  // 32 PRs with exactly 100 comments each: one list request, then two comment pages and one count per PR.
  const read = (userOf) => {
    const rows = (pr) => Array.from({ length: 100 }, (_, i) => ({
      node_id: `IC_long_${pr}_${i}`, id: pr * 1000 + i, body: 'x', created_at: '2026-01-01T00:00:00Z', user: userOf(pr),
    }));
    const calls = [];
    const exec = (_file, args) => {
      calls.push(args);
      if (args[0] === 'pr') {
        return JSON.stringify(Array.from({ length: 32 }, (_, n) => ({
          number: n + 1, comments: rows(n + 1).map((r) => listed(r.node_id)),
        })));
      }
      if (args[1] === 'graphql') {
        const number = args.map((a) => /^(?:number|n)=(\d+)$/.exec(a)?.[1]).find(Boolean);
        if (!number) return JSON.stringify(fake(new Proxy({}, { get: () => BOT }))(args));
        return JSON.stringify({ data: { repository: { pullRequest: { comments: { totalCount: 100 } } } } });
      }
      const [, pr, page] = /issues\/(\d+)\/comments\?per_page=100&page=(\d+)/.exec(args[1]);
      return JSON.stringify(page === '1' ? rows(Number(pr)) : []);
    };
    return { out: createOpenPrCommentReader({ exec, env: {} })('o/r'), calls };
  };

  it('stays at 97 requests and decides each comment by number and type', () => {
    const { out, calls } = read((pr) => ({ login: 'web-everything[bot]', type: 'Bot', id: pr === 1 ? 5 : 332649731 }));
    expect(calls).toHaveLength(97);
    expect(out).toHaveLength(32);
    expect(out[0].comments.some(isTrustedMarkerAuthor)).toBe(false);
    expect(out[1].comments.every(isTrustedMarkerAuthor)).toBe(true);
  });
});
