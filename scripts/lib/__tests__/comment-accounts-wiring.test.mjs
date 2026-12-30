import { describe, expect, it } from 'vitest';
import { defaultFetchOpenPrs } from '../../conveyor/open-pr-fetch.mjs';
import { defaultReadPrs } from '../../conveyor/reconcile-pass.mjs';
import { isHumanOperatorComment } from '../operator-identity.mjs';
import { captureFromComment } from '../review-precedents.mjs';
import { capturePrecedents, recordCitationsFromComments } from '../review-precedents-io.mjs';
import { GITHUB_APP_ROLES, OUR_ACCOUNTS, resolveBotLogins } from '../github-app-identity.mjs';

/** A list read with one login-only comment, and an account lookup that names another account for it. */
const gh = (id) => (args) => JSON.stringify(args.includes('graphql')
  ? { data: { nodes: [{ id, author: { __typename: 'User', databaseId: 1 } }] } }
  : [{ number: 1, comments: [{ id, body: 'x', author: { login: 'web-everything' } }] }]);

describe('the list reads ask for the account behind a counted login', () => {
  it('open-pr-fetch', () => {
    const [pr] = defaultFetchOpenPrs({ exec: gh('IC_fetch') });
    expect(pr.comments[0].author).toMatchObject({ __typename: 'User', databaseId: 1 });
  });
  it('the planner read', () => {
    const answer = gh('IC_plan');
    const [pr] = defaultReadPrs({ exec: (_file, args) => answer(args), readCommits: () => [] });
    expect(pr.comments[0].author).toMatchObject({ __typename: 'User', databaseId: 1 });
  });
});

describe('the listed bot logins and the account numbers', () => {
  it('match: every listed bot login has its number, the role apps included', () => {
    const identity = { roles: Object.fromEntries(GITHUB_APP_ROLES.map((role) => [role, { botLogin: `plateau-${role}` }])) };
    const listed = new Set(resolveBotLogins({ identity }).map((l) => l.toLowerCase().replace(/^app\//, '').replace(/\[bot\]$/, '')));
    const numbered = OUR_ACCOUNTS.filter((a) => a.type === 'Bot' && Number.isSafeInteger(a.id) && a.id > 0).map((a) => a.login);
    expect([...listed].sort()).toEqual(numbered.sort());
  });
});

describe('a comment that is not from our account', () => {
  it('gives no citation, whatever viewerDidAuthor says', () => {
    const comment = (author) => ({ id: 'IC_cite', author, viewerDidAuthor: true, createdAt: '2026-10-20T00:00:00Z',
      body: '✅ review — accepted\n\nPrecedent: RP-0001' });
    const events = (author) => recordCitationsFromComments({ repo: 'o/r', pr: 1, info: { headRefOid: 'a'.repeat(40), comments: [comment(author)] }, at: '2026-10-20T00:00:00Z' });
    expect(events({ login: 'web-everything', type: 'User', id: 1 })).toEqual([]);
  });
  it('is not read for a precedent', async () => {
    let read = 0;
    const comment = { author: { login: 'chalbert', type: 'User', id: 1 }, get body() { read += 1; return 'x'; } };
    expect(await capturePrecedents({ repo: 'o/r', pr: 1, info: { comments: [comment] } })).toEqual({ drafts: [], skipped: [], invalid: [] });
    expect(read).toBe(0);
  });
});

describe('a login held by another account', () => {
  const impostor = { body: 'x', author: { login: 'chalbert', type: 'User', id: 1 } };
  it('is not the operator writing', () => {
    expect(isHumanOperatorComment(impostor)).toBe(false);
  });
  it('makes no precedent, and neither does a comment with no account number', () => {
    const options = { operatorLogins: ['chalbert'], parseRuling: () => ({ record: { actor: 'chalbert', rulings: [] } }) };
    const asked = [];
    const parseChangesVerdict = () => { asked.push(1); return null; };
    for (const comment of [impostor, { body: 'x', author: { login: 'chalbert' } }])
      expect(captureFromComment(comment, { ...options, parseChangesVerdict })).toEqual([]);
    expect(asked).toEqual([]);
  });
});
