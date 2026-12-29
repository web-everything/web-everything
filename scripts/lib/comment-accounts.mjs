/**
 * @file scripts/lib/comment-accounts.mjs
 * @description The one shared reader that adds the account GitHub names (its type and number) to comments read with
 *   `gh --json comments`, which carries only the login. `we:scripts/lib/our-account.mjs` then decides by that account.
 *
 *   Only a comment whose login would count as ours is looked up. A lookup that fails, or that leaves such a comment
 *   unanswered, throws: the caller holds, and nothing is decided on the login.
 */
import { isTrustedMarkerAuthor } from './marker-authorship.mjs';
import { accountFacts } from './our-account.mjs';

const BATCH = 100;
const QUERY = 'query($ids:[ID!]!){nodes(ids:$ids){... on IssueComment{id author{__typename ... on Bot{databaseId} ... on User{databaseId}}}}}';

/** A comment's author never changes, so an answer is kept for the life of the process. */
const answered = new Map();

const needsLookup = (c) => typeof c?.id === 'string' && c.id !== '' && accountFacts(c)?.id === undefined
  && isTrustedMarkerAuthor({ ...c, viewerDidAuthor: false });

function lookUp(ids, gh, cache) {
  for (let at = 0; at < ids.length; at += BATCH) {
    const response = gh(['api', 'graphql', '-f', `query=${QUERY}`, ...ids.slice(at, at + BATCH).flatMap((id) => ['-f', `ids[]=${id}`])]);
    const nodes = response?.data?.nodes;
    if (response?.errors?.length || !Array.isArray(nodes)) throw new Error('comment accounts unreadable');
    for (const node of nodes) {
      // An answered comment with no account number (a deleted or unnumbered writer) is nobody's: number 0.
      if (typeof node?.id === 'string') cache.set(node.id, { __typename: node.author?.__typename ?? 'Unknown', databaseId: node.author?.databaseId ?? 0 });
    }
  }
}

/**
 * `comments` with `author.__typename` and `author.databaseId` added where the login would count as ours. The same
 * array comes back when nothing needs adding.
 * @param {Array<object>|null|undefined} comments
 * @param {{gh:(args:string[])=>object, cache?:Map<string, object>}} o `gh` returns the parsed response.
 */
export function withCommentAccounts(comments, { gh, cache = answered }) {
  if (!Array.isArray(comments)) return comments;
  const wanted = comments.filter(needsLookup);
  if (!wanted.length) return comments;
  lookUp([...new Set(wanted.map((c) => c.id).filter((id) => !cache.has(id)))], gh, cache);
  return comments.map((c) => {
    if (!needsLookup(c)) return c;
    const account = cache.get(c.id);
    if (!account) throw new Error('comment accounts incomplete');
    return { ...c, author: { ...c.author, ...account } };
  });
}
