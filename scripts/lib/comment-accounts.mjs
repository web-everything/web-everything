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
const nodesOf = (kind) => `nodes(ids:$ids){... on ${kind}{id author{__typename ... on Bot{databaseId} ... on User{databaseId}}}}`;
const query = (kind) => `query($ids:[ID!]!){${nodesOf(kind)}}`;
/** The same read, naming the repository it reads: the `gh` wrapper takes its sign-in from `owner` and `name`. */
const repoQuery = (kind) => `query($ids:[ID!]!,$owner:String!,$name:String!){repository(owner:$owner,name:$name){nameWithOwner} ${nodesOf(kind)}}`;

/** A comment's or PR's author never changes, so an answer is kept for the life of the process. */
const answered = new Map();

// A comment by the reading sign-in is looked up too, whatever its login: its number must decide, not the reader flag.
const needsLookup = (c) => accountFacts(c)?.id === undefined && isTrustedMarkerAuthor(c);

/** The query and its repository fields for `repo` (`owner/name`); `null` is the current repository, named by nobody. */
function target(repo, kind) {
  if (repo === null) return { args: ['-f', `query=${query(kind)}`], answers: () => true };
  const [owner, name, ...rest] = String(repo).split('/');
  if (!owner || !name || rest.length) throw new Error('comment accounts need an owner/name repository');
  return {
    args: ['-f', `query=${repoQuery(kind)}`, '-f', `owner=${owner}`, '-f', `name=${name}`],
    answers: (data) => String(data?.repository?.nameWithOwner).toLowerCase() === `${owner}/${name}`.toLowerCase(),
  };
}

function lookUp(ids, gh, cache, repo, kind = 'IssueComment') {
  if (!ids.length) return;
  const { args, answers } = target(repo, kind);
  for (let at = 0; at < ids.length; at += BATCH) {
    const response = gh(['api', 'graphql', ...args, ...ids.slice(at, at + BATCH).flatMap((id) => ['-f', `ids[]=${id}`])]);
    const nodes = response?.data?.nodes;
    if (response?.errors?.length || !Array.isArray(nodes) || !answers(response.data)) throw new Error('comment accounts unreadable');
    for (const node of nodes) {
      const account = typeof node?.id === 'string' ? accountOf(node.author) : null;
      if (account) cache.set(node.id, account);
    }
  }
}

/**
 * The account an answer gives, or null when the answer is incomplete: then nothing is remembered. A deleted writer
 * (`author: null`) and a kind the query asks no number for are complete answers, and nobody's: number 0.
 */
function accountOf(author) {
  if (author === null) return { __typename: 'Unknown', databaseId: 0 };
  const type = author?.__typename;
  if (typeof type !== 'string' || !type) return null;
  if (type !== 'Bot' && type !== 'User') return { __typename: type, databaseId: 0 };
  return Number.isInteger(author.databaseId) && author.databaseId > 0 ? { __typename: type, databaseId: author.databaseId } : null;
}

/** `owner/name` as a listed comment's own `url` gives it, for a caller that passed no repository; else `null`. */
const repoOfComments = (comments) => comments
  .map((c) => /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/(?:pull|issues)\//.exec(String(c?.url ?? ''))?.[1])
  .find(Boolean) ?? null;

/**
 * `comments` with `author.__typename` and `author.databaseId` added where the login would count as ours. The same
 * array comes back when nothing needs adding.
 * @param {Array<object>|null|undefined} comments
 * @param {{gh:(args:string[])=>object, repo?:string|null, cache?:Map<string, object>}} o `gh` returns the parsed
 *   response. `repo` is the `owner/name` the comments come from; `null` is the current repository.
 */
export function withCommentAccounts(comments, { gh, repo = null, cache = answered }) {
  if (!Array.isArray(comments)) return comments;
  const wanted = comments.filter(needsLookup);
  if (!wanted.length) return comments;
  if (wanted.some((c) => typeof c?.id !== 'string' || !c.id)) throw new Error('comment accounts incomplete: a comment has no id');
  lookUp([...new Set(wanted.map((c) => c.id).filter((id) => !cache.has(id)))], gh, cache, repo ?? repoOfComments(wanted));
  return comments.map((c) => {
    if (!needsLookup(c)) return c;
    const account = cache.get(c.id);
    if (!account) throw new Error('comment accounts incomplete');
    return { ...c, author: { ...c.author, ...account } };
  });
}

/**
 * PR rows that carry `comments`, numbered in as few requests as the whole list needs. Throws as above, so the caller
 * holds the pass.
 */
export function withListedCommentAccounts(prs, o) {
  if (!Array.isArray(prs)) return prs;
  withCommentAccounts(prs.flatMap((pr) => (Array.isArray(pr?.comments) ? pr.comments : [])), o);
  return prs.map((pr) => {
    const comments = withCommentAccounts(pr?.comments, o);
    return comments === pr?.comments ? pr : { ...pr, comments };
  });
}

/** What the one-row-at-a-time reads may take together; each call may itself take up to its own time limit. */
export const ONE_BY_ONE_BUDGET_MS = 30_000;

/**
 * `o` with a `gh` that stops: no call after one timed out, and none once the time for the one-by-one reads is used.
 * A row that still needs a lookup then is unreadable at once. `oneByOne()` starts that time.
 */
function bounded(o) {
  const now = o.now ?? Date.now;
  let until = Infinity, timedOut = false;
  const gh = (args) => {
    if (timedOut || now() >= until) throw new Error('comment accounts unreadable: no time left');
    try { return o.gh(args); } catch (e) { timedOut ||= e?.code === 'ETIMEDOUT'; throw e; }
  };
  return { o: { ...o, gh }, oneByOne: () => { until = now() + ONE_BY_ONE_BUDGET_MS; } };
}

/**
 * As {@link withListedCommentAccounts}, but an account that cannot be read holds only its own PR: that row stays in
 * the list without its comments, marked `accountsUnreadable: true`, so nothing is decided on a login. After a
 * timeout, or when the reads row by row take too long, every row that still needs a lookup is held so.
 */
export function withListedCommentAccountsPerPr(prs, o) {
  if (!Array.isArray(prs)) return prs;
  const limit = bounded(o);
  try { return withListedCommentAccounts(prs, limit.o); } catch { /* one row at a time below */ }
  limit.oneByOne();
  return prs.map((pr) => {
    try { return withListedCommentAccounts([pr], limit.o)[0]; } catch {
      const { comments, ...row } = pr;
      return { ...row, accountsUnreadable: true };
    }
  });
}

/** A pass's list without the rows marked `accountsUnreadable`: nothing is decided about them. One line each. */
export function readableRows(prs, { pass, log = (line) => process.stderr.write(`${line}\n`) }) {
  if (!Array.isArray(prs)) return prs;
  for (const pr of prs) if (pr?.accountsUnreadable) log(`${pass}: PR #${pr.number} held: comment accounts unreadable`);
  return prs.filter((pr) => !pr?.accountsUnreadable);
}

/** `gh` for the readers here: run `gh` through the caller's `exec` and parse what it prints. */
export const parsedGh = (exec) => (args) => JSON.parse(String(exec('gh', args,
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000, maxBuffer: 64 * 1024 * 1024 })));

/** `gh pr list --json author` names an App as `app/<slug>`; the trust list holds the slug. Only picks what to look up. */
const unnumberedListedAuthor = (pr) => Boolean(pr) && accountFacts(pr)?.id === undefined && typeof pr.author?.login === 'string'
  && isTrustedMarkerAuthor({ author: { login: pr.author.login.replace(/^app\//i, '') } });
const needsAuthorLookup = (pr) => typeof pr?.id === 'string' && pr.id !== '' && unnumberedListedAuthor(pr);

/**
 * PR rows read with `--json …,id,author`, with `author.__typename` and `author.databaseId` added the same way. A row
 * without its node `id` stays as read, so it carries no account number and no deciding place counts it.
 * @param {Array<object>|null|undefined} prs
 * @param {{gh:(args:string[])=>object, repo:string, cache?:Map<string, object>}} o `repo` is the `owner/name` the
 *   rows come from. It is required: it picks the sign-in and the answer is checked against it.
 */
export function withAuthorAccounts(prs, { gh, repo, cache = answered }) {
  requireRepo(repo);
  if (!Array.isArray(prs)) return prs;
  const wanted = prs.filter(needsAuthorLookup);
  if (!wanted.length) return prs;
  lookUp([...new Set(wanted.map((pr) => pr.id).filter((id) => !cache.has(id)))], gh, cache, repo, 'PullRequest');
  return prs.map((pr) => {
    if (!needsAuthorLookup(pr)) return pr;
    const account = cache.get(pr.id);
    if (!account) throw new Error('PR author accounts incomplete');
    return { ...pr, author: { ...pr.author, ...account } };
  });
}

function requireRepo(repo) {
  if (typeof repo !== 'string' || !repo) throw new Error('PR author accounts need a repository (owner/name)');
}

/**
 * As {@link withAuthorAccounts} for a list, but an account that cannot be read holds only its own PR: that row stays
 * in the list without an account number, marked `accountsUnreadable: true`, so it never counts as ours. A row with a
 * listed login and no node `id` to look it up by is such a row too.
 */
export function withListedAuthorAccountsPerPr(prs, o) {
  requireRepo(o?.repo);
  if (!Array.isArray(prs)) return prs;
  const held = (pr) => (unnumberedListedAuthor(pr) ? { ...pr, accountsUnreadable: true } : pr);
  const limit = bounded(o);
  try { return withAuthorAccounts(prs, limit.o).map(held); } catch { /* one row at a time below */ }
  limit.oneByOne();
  return prs.map((pr) => {
    try { return held(withAuthorAccounts([pr], limit.o)[0]); } catch { return { ...pr, accountsUnreadable: true }; }
  });
}
