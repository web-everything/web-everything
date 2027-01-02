/**
 * @file pr-comments-complete.mjs — complete PR comment threads for the conveyor's open-PR snapshots.
 *
 * `gh pr list --json comments` returns only the first page (100) of each PR's comments. Every durable marker
 * counter (operator round-extension grants, note-episode dedup, rearm counts) reads that array, so on a long
 * thread the newest comments — exactly where a fresh grant or an earlier note lives — were invisible: the cap
 * ignored the grants and the "needs your decision" note was re-posted every tick (#4017).
 *
 * A PR whose listed comments reach the page size is re-read through the complete paginated REST reader, with
 * the safe process reader (no 1 MiB default buffer). A failed read NEVER yields an empty or partial thread:
 * the PR is left out of this tick's snapshot, so nothing is decided (or posted) on a view that may miss grants.
 */
import { readFixLoopRows, fixLoopConfig, fixLoopRedMainLapse } from './fix-loop-ledger.mjs';
import { repoKeyForSlug } from '../lib/constellation-repos.mjs';
import { annotateLapsedStandDowns, standDownComments, standDownHead, standDownHeadChangeAt, resolveStandDownHoldsAcrossHeads, STAND_DOWN_MARKER } from './stand-down.mjs';
import { readHeadCommitDate } from './head-commit-date.mjs';
import { asText } from '../lib/strict-read.mjs';
import { withCommentAccounts } from '../lib/comment-accounts.mjs';
import { execRead } from '../lib/proc-read.mjs';
import { defaultListPrComments } from './pr-comments-list.mjs'; // the leaf — parked-pr-conflict-watch would close an import cycle via rearm-review
import { GH_ARGV, assertCompletePrComments } from '../lib/review-label-provider.mjs';

/** `gh pr list --json comments` page size; a listed thread this long may be truncated. */
export const LIST_COMMENTS_PAGE_SIZE = 100;

/** Complete, paginated read, proved by count, unique node ids, string bodies and author logins; throws on missing proof. */
export function readCompletePrComments(number, { repo = null, exec = execRead, gh, maxPages = 10 } = {}) {
  const countArgv = GH_ARGV.readCommentsTotalCount(repo, number);
  const rows = defaultListPrComments({ number, repo, exec: (file, args, opts) => exec(file, args, opts), gh, maxPages });
  // REST ids are numeric; the completeness proof and listed GraphQL page use node ids.
  const comments = gh ? rows.map(c => ({ ...c, id: c.node_id ?? c.id })) : rows;
  const response = gh ? gh(countArgv) : JSON.parse(exec('gh', countArgv, {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000, maxBuffer: 64 * 1024 * 1024,
  }));
  assertCompletePrComments(comments, response);
  return comments;
}

/**
 * A thread listed by `gh pr view` that fills a page may be cut: then the whole thread is read. Null when the listed
 * one is short enough to be whole. A failed read throws.
 */
export function wholeThreadIfCapped(listed, number, o) {
  return Array.isArray(listed) && listed.length >= LIST_COMMENTS_PAGE_SIZE ? readCompletePrComments(number, o) : null;
}

/** One tick's open-PR discovery. Short threads stay in the list call; capped threads
 * use the complete reader. All repositories, pages and count proofs share a budget.
 * Exhaustion or unreadable evidence throws, allowing the caller to retain prior alerts.
 */
export function createOpenPrCommentReader({ exec = execRead, env = process.env, maxCalls = 128, maxPages = 10 } = {}) {
  if (!Number.isSafeInteger(maxCalls) || maxCalls < 1 || !Number.isSafeInteger(maxPages) || maxPages < 1) throw Error('invalid comment discovery bounds');
  let calls = 0;
  const gh = args => {
    if (calls >= maxCalls) throw Error('comment discovery request budget exceeded; operator must inspect full threads before resolving alerts');
    calls++;
    return JSON.parse(exec('gh', args, { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000, maxBuffer: 64 * 1024 * 1024 }));
  };
  return repo => {
    const prs = gh(['pr', 'list', '--repo', repo, '--state', 'open', '--limit', '1000', '--json', 'number,title,labels,isDraft,updatedAt,headRefOid,changedFiles,additions,body,comments']);
    if (!Array.isArray(prs) || prs.length >= 1000 || prs.some(pr => !Array.isArray(pr?.comments) || pr.comments.some(c => typeof c?.body !== 'string'))) {
      throw Error('incomplete PR/comment listing; operator must inspect discovery before resolving alerts');
    }
    return enrichPrsWithCompleteComments(prs, {
      repo, annotate: pr => pr, accounts: gh,
      readComments: number => readCompletePrComments(number, { repo, gh, maxPages }),
      onError: (pr, error) => { throw Error(`PR #${pr.number}: ${error.message}; operator must inspect full thread before resolving alerts`); },
    });
  };
}

/** Complete edit history metadata: REST updated_at cannot prove a comment was never edited. Throws on any
 * failed, malformed or incomplete GraphQL page, so callers never trust a partial thread. */
export function readCompletePrCommentEditHistory(number, { repo, exec = execRead } = {}) {
  const [owner, name] = String(repo ?? '').split('/');
  if (!owner || !name) throw new Error('comment edit history requires an explicit repository');
  const query = `query($owner:String!,$name:String!,$n:Int!,$cursor:String){repository(owner:$owner,name:$name){pullRequest(number:$n){comments(first:100,after:$cursor){nodes{id lastEditedAt} pageInfo{hasNextPage endCursor}}}}}`;
  const comments = [];
  const cursors = new Set();
  let cursor;
  for (;;) {
    const args = ['api', 'graphql', '-f', `query=${query}`, '-F', `owner=${owner}`, '-F', `name=${name}`, '-F', `n=${number}`,
      ...(cursor ? ['-f', `cursor=${cursor}`] : [])];
    const page = JSON.parse(String(exec('gh', args, {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000, maxBuffer: 64 * 1024 * 1024,
    })));
    const connection = page?.data?.repository?.pullRequest?.comments;
    const info = connection?.pageInfo;
    if (page?.errors?.length || !Array.isArray(connection?.nodes) || typeof info?.hasNextPage !== 'boolean'
      || connection.nodes.some((c) => typeof c?.id !== 'string' || !(c.lastEditedAt === null || typeof c.lastEditedAt === 'string'))) {
      throw new Error('comment edit history returned an invalid page');
    }
    comments.push(...connection.nodes);
    if (!info.hasNextPage) return comments;
    if (typeof info.endCursor !== 'string' || !info.endCursor || cursors.has(info.endCursor)) {
      throw new Error('comment edit history pagination did not advance');
    }
    cursor = info.endCursor;
    cursors.add(cursor);
  }
}

/** Read the exact head date only for a legacy unbound hold. A matching current-head commit date proves a later head. */
export function enrichStandDownHeadChange(pr, { repo = null, exec = execRead, now = Date.now } = {}) {
  if (!/^[0-9a-f]{7,40}$/i.test(pr?.headRefOid ?? '') || standDownHeadChangeAt(pr)
    || !standDownComments(pr?.comments).some(c => !standDownHead(c.body) && Number.isFinite(Date.parse(c.createdAt)))
    || resolveStandDownHoldsAcrossHeads().value) return pr;
  if (repo === null) {
    try {
      const resolved = asText(exec('gh', GH_ARGV.currentRepo(), {
        encoding: 'utf8', timeout: 120_000, maxBuffer: 1024,
      }), { max: 256, empty: false });
      if (!resolved.ok) return pr;
      repo = resolved.value.trim();
    } catch { return pr; }
  }
  const result = readHeadCommitDate({ repo, number: pr.number, headRefOid: pr.headRefOid, exec, now });
  return result?.ok ? { ...pr, headChangedAt: result.value } : pr;
}

/**
 * Replace each possibly-truncated `comments` array with the complete thread. PRs whose read fails are dropped
 * (fail closed) and reported through `onError`. Annotate head-bound lapses on every returned PR.
 * @param {Array<object>} prs
 * @param {{repo?:string|null, readComments?:Function, annotate?:Function, readRows?:Function, readConfig?:Function, onError?:Function}} [o]
 */
export function enrichPrsWithCompleteComments(prs, {
  repo = null, readComments = readCompletePrComments, annotate = null, readRows = readFixLoopRows, readConfig = fixLoopConfig,
  accounts = null,
  onError = (pr, e) => console.error(`pr-comments-complete: PR #${pr?.number} comments unreadable, skipped this tick: ${String(e?.message ?? e).split('\n')[0]}`),
} = {}) {
  if (!Array.isArray(prs)) return prs;
  let context, contextRead = false;
  const annotatePr = annotate ?? (pr => {
    if (!contextRead && pr?.comments?.some(c => (typeof c === 'string' ? c : c?.body)?.trimStart().startsWith(STAND_DOWN_MARKER))) {
      contextRead = true;
      try { context = { rows: readRows(), config: readConfig(), repo: repoKeyForSlug(repo) }; }
      catch { context = null; }
    }
    return annotateLapsedStandDowns(enrichStandDownHeadChange(pr, { repo }), context ? {
      redMainLapse: head => fixLoopRedMainLapse({ ...context, pr: pr.number, head }),
    } : {});
  });
  const out = [];
  // A listed thread carries only logins. `accounts` (a parsed `gh` call) adds the account GitHub names, in as few
  // requests as the whole list needs; a PR whose accounts stay unreadable is held (left out of this tick). A thread
  // long enough to be read in full below is not asked for: that read brings number and type itself.
  const short = pr => !Array.isArray(pr?.comments) || pr.comments.length < LIST_COMMENTS_PAGE_SIZE;
  if (accounts) {
    try { withCommentAccounts(prs.filter(short).flatMap(pr => (Array.isArray(pr?.comments) ? pr.comments : [])), { gh: accounts, repo }); }
    catch { /* each PR asks again below and is held on its own failure */ }
  }
  const numbered = pr => {
    if (!accounts) return pr;
    const comments = withCommentAccounts(pr?.comments, { gh: accounts, repo });
    return comments === pr?.comments ? pr : { ...pr, comments };
  };
  for (const pr of prs) {
    if (short(pr)) {
      let row;
      try { row = numbered(pr); } catch (e) { onError(pr, e); continue; }
      out.push(annotatePr(row));
      continue;
    }
    try {
      const comments = readComments(pr.number, { repo });
      if (!Array.isArray(comments)) throw new Error('comments read returned no array');
      if (comments.length < pr.comments.length) throw new Error('complete comments read returned fewer comments than the listed page');
      const ids = c => [c?.node_id, c?.id, c?.url, c?.html_url].filter(v => v !== undefined && v !== null && v !== '');
      const normalizeLogin = login => typeof login === 'string' ? login.toLowerCase().replace(/\[bot\]$/, '') : login;
      const covered = pr.comments.every(c => comments.some(full => {
        if (typeof c?.body !== 'string' || c.body !== full?.body) return false;
        const author = c?.author?.login ?? c?.user?.login;
        if (author && normalizeLogin(author) !== normalizeLogin(full?.author?.login ?? full?.user?.login)) return false;
        const embeddedIds = ids(c), fullIds = ids(full);
        if (embeddedIds.length && fullIds.length) return embeddedIds.some(id => fullIds.includes(id));
        return (c.createdAt ?? c.created_at) === (full.createdAt ?? full.created_at);
      }));
      if (!covered) throw new Error('complete comments read did not cover the listed page');
      // The reader proves completeness against GraphQL totalCount, including an exactly full first page. The planner trusts
      // `commentsComplete` before counting markers (`takeover-budget.mjs#threadMayBeTruncated`).
      out.push(annotatePr(numbered({ ...pr, comments, commentsComplete: true })));
    } catch (e) { onError(pr, e); }
  }
  // R242: consumers deciding whether discovery is empty must distinguish an empty
  // raw list from rows omitted by ANY enrichment failure, including coverage checks.
  // Keep this in-memory evidence non-enumerable to preserve the historical array shape.
  if (prs.discoveryIncomplete === true || out.length !== prs.length) Object.defineProperty(out, 'discoveryIncomplete', { value: true });
  return out;
}
