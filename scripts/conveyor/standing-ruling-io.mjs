/**
 * @file scripts/conveyor/standing-ruling-io.mjs
 * @description Read-time verification for standing-ruling round grants (`standing-ruling-mark.mjs`,
 *   `round-extension-mark.mjs`). For one PR it reads, fresh on every call (no cross-call cache, so a closed or
 *   edited ruling stops counting at the very next read):
 *     - the operator's ruling issue (author, last editor, state);
 *     - which comments on the PR GitHub shows as never edited;
 *     - for each head a grant cites: that the commit belongs to THIS PR, and that its net diff vs current main is
 *       entirely cards (fail closed).
 *   The result is the `standingRuling` scope the pure grant reader needs; without it no automation-posted grant
 *   counts. This module only reads, on the daemon's App identity (personal read routing off); its `ghApp` exec is
 *   shared with `auto-round-grant-io.mjs`, which also posts through it. Diagnostics are redacted.
 */
import { execFileSyncThrottled } from '../lib/gh-throttle.mjs';
import { readHumanSurfaceNetFiles } from '../lib/human-surface-net-diff.mjs';
import { OPERATOR_LOGINS, OPERATOR_LOGINS_ENV_OVERRIDDEN } from '../lib/marker-authorship.mjs';
import { CONSTELLATION_REPOS } from '../lib/constellation-repos.mjs';
import { isCardOnlyNetDiff } from './auto-round-grant.mjs';
import { citedGrantHeads, EXIT_CONTINUE_REPO, pickStandingRuling, pickPreviewDelegation } from './standing-ruling-mark.mjs';
import { readCompletePrCommentEditHistory } from './pr-comments-complete.mjs';

const slugOf = (repo) => CONSTELLATION_REPOS[repo]?.slug ?? repo;
/** Credential-shaped strings never reach a log or a reason. */
export function redact(text) {
  return String(text).replace(/\b(?:gh[pousr]_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]{8,})/g, '[redacted]');
}
const firstLine = (e) => redact(String(e?.stderr || e?.message || e).trim().split('\n')[0]).slice(0, 300);
const quietLog = (line) => { try { process.stderr.write(`${redact(line)}\n`); } catch { /* never fails a read */ } };

/**
 * The ONE App-identity gh exec every standing-ruling read and every automatic-grant read or post uses: personal read
 * routing off, so the verdict never rests on the operator's login.
 */
export const ghApp = (args) => execFileSyncThrottled('gh', args, {
  encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000, maxBuffer: 64 * 1024 * 1024, throttle: { personalRoute: false },
});

const ISSUES = `query($owner:String!,$name:String!,$by:String!,$after:String){repository(owner:$owner,name:$name){issues(first:100,after:$after,filterBy:{createdBy:$by,states:OPEN},orderBy:{field:CREATED_AT,direction:DESC}){nodes{number state body lastEditedAt author{__typename login ... on User{databaseId}} editor{__typename login ... on User{databaseId}} repository{nameWithOwner}}pageInfo{hasNextPage endCursor}}}}`;
/** Pages read per operator login before the read fails (100 issues each): bounded, never silently truncated. */
export const OPERATOR_ISSUE_MAX_PAGES = 50;

/**
 * IO: EVERY open issue each operator login created in `repo` (the ruling candidates), paginated to the end. A ruling
 * issue older than any number of newer operator issues is still found (PR #5758). A read that cannot reach the last
 * page throws, so the caller logs it and credits no automatic grant (fail closed, never a silently partial list).
 */
export function readOperatorIssues(repo, { gh = ghApp, maxPages = OPERATOR_ISSUE_MAX_PAGES } = {}) {
  const [owner, name] = repo.split('/');
  return OPERATOR_LOGINS.flatMap((login) => {
    const nodes = [];
    for (let page = 0, after = null; ; page++) {
      if (page >= maxPages) throw new Error(`operator issues of ${login} exceed ${maxPages} pages`);
      const raw = gh(['api', 'graphql', '-f', `query=${ISSUES}`, '-F', `owner=${owner}`, '-F', `name=${name}`, '-F', `by=${login}`,
        ...(after ? ['-f', `after=${after}`] : [])]);
      const issues = JSON.parse(String(raw))?.data?.repository?.issues;
      if (!issues || !Array.isArray(issues.nodes) || typeof issues.pageInfo?.hasNextPage !== 'boolean') throw new Error(`operator issues of ${login}: unexpected response; operator inspection required`);
      nodes.push(...issues.nodes);
      if (!issues.pageInfo?.hasNextPage) return nodes;
      after = issues.pageInfo.endCursor;
      if (typeof after !== 'string' || !after) throw new Error(`operator issues of ${login}: next page without a cursor`);
    }
  });
}

/** IO: the verified standing ruling of `repo`, or null (none, revoked, edited by a non-operator, unreadable). */
export function readStandingRuling(repo, { readIssues = readOperatorIssues, log = quietLog } = {}) {
  const slug = slugOf(repo);
  try { return pickStandingRuling(readIssues(slug), { repo: slug }); }
  catch (e) { log(`standing-ruling: read failed for ${slug}: ${firstLine(e)}`); return null; }
}

/** Fresh, read-only preview verification. S1 deliberately has no production caller. */
export function readPreviewDelegation(repo, { env = process.env, readIssues = readOperatorIssues, log = quietLog } = {}) {
  try {
    if (OPERATOR_LOGINS_ENV_OVERRIDDEN || !env || typeof env !== 'object' || Array.isArray(env) || 'WE_OPERATOR_LOGINS' in env) throw new Error('operator allowlist overridden or env unreadable');
    if (repo !== CONSTELLATION_REPOS.we.slug) throw new Error('unsupported preview repo');
    const ruling = pickPreviewDelegation(readIssues(repo), { repo });
    if (!ruling) throw new Error('no valid preview record; operator must inspect or file a new ruling issue');
    return ruling;
  } catch (e) {
    try { log(`preview-delegation: refused: ${firstLine(e)}`); } catch { /* diagnostics cannot grant authority */ }
    return null;
  }
}

/** IO: ids across the complete PR thread that GitHub shows as never edited. */
export function readUneditedCommentIds({ repo, number }, { gh = ghApp, readEdits = readCompletePrCommentEditHistory } = {}) {
  const nodes = readEdits(number, { repo: slugOf(repo), exec: (_file, args) => gh(args) });
  return nodes.filter((c) => typeof c?.id === 'string' && c.lastEditedAt === null).map((c) => c.id);
}

/** IO: does GitHub associate commit `head` with PR `number`? */
export function headBelongsToPr({ repo, number, head }, { gh = ghApp } = {}) {
  // Every page (one number per line): a commit shared by more than one page of PRs is still found (PR #5758).
  const raw = gh(['api', '--paginate', `repos/${slugOf(repo)}/commits/${head}/pulls`, '--jq', '.[].number']);
  return String(raw).split(/\s+/).filter(Boolean).map(Number).includes(Number(number));
}

/** IO: is `head` a commit of this PR whose net diff vs current main is entirely cards? false on any doubt. */
export function headIsCardOnly({ repo, number, head }, { readNet = readHumanSurfaceNetFiles, belongs = headBelongsToPr } = {}) {
  try {
    if (!belongs({ repo, number, head })) return false;
    const net = readNet({ repo: slugOf(repo), number, headRefOid: head }, { log: quietLog });
    return !!net?.ok && isCardOnlyNetDiff(net.files);
  } catch { return false; }
}

/**
 * IO: the `standingRuling` scope for one PR's grant reader, or null when the thread cites no ruling grant (no
 * reads made), no valid ruling exists, or the PR's CURRENT head is unknown or not card-only. The ruling covers
 * card-only PRs only: a PR that later gains code keeps no automatic round (PR #5758), whatever head a grant cited.
 * Every cited head is re-judged too; edited comments are excluded.
 * @param {{repo:string, pr:{number:number, headRefOid:string, comments:Array}, ruling?:object|null}} o
 */
export function standingRulingScope({ repo, pr, ruling: given }, {
  readRuling = readStandingRuling, cardOnly = headIsCardOnly, unedited = readUneditedCommentIds,
} = {}) {
  const heads = citedGrantHeads(pr?.comments);
  if (!heads.length) return null;
  const current = String(pr?.headRefOid ?? '').toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(current)) return null;
  const ruling = given === undefined ? readRuling(repo) : given;
  if (!ruling) return null;
  const judged = new Map();
  const isCardOnly = (head) => {
    // Any doubt, a throwing judgement included, is not card-only (fail closed).
    if (!judged.has(head)) {
      let ok = false;
      try { ok = cardOnly({ repo, number: pr.number, head }) === true; } catch { ok = false; }
      judged.set(head, ok);
    }
    return judged.get(head);
  };
  if (!isCardOnly(current)) return null;
  let uneditedComments = [];
  try { uneditedComments = unedited({ repo, number: pr.number }); } catch { uneditedComments = []; }
  const cardOnlyHeads = Object.fromEntries(heads.map((head) => [head, isCardOnly(head)]));
  return { ...ruling, cardOnlyHeads, uneditedComments };
}

/** Reconcile enrich step: one ruling read per call, a scope on every PR whose thread cites a grant. Never throws. */
export function enrichPrsWithStandingRulingGrants(prs, { repo, scope = standingRulingScope, readRuling = readStandingRuling } = {}) {
  if (!Array.isArray(prs)) return prs;
  let ruling;
  return prs.map((pr) => {
    try {
      if (!citedGrantHeads(pr?.comments).length) return pr;
      if (ruling === undefined) ruling = readRuling(repo);
      const standingRuling = scope({ repo, pr, ruling });
      return standingRuling ? { ...pr, standingRuling } : pr;
    } catch { return pr; }
  });
}

/**
 * Rebuild the head at a comment's GitHub creation time from this pass's live metadata and ref activity.
 * Read-only seam for exit-continue; scope wiring is a separate slice. Unknown evidence credits no head.
 * ghApp throws on unsuccessful HTTP responses and bounds each subprocess's time and captured output.
 */
export function readHeadAtPost({ repo, pr, createdAt, headRefOid }, {
  gh = ghApp,
  readPrMeta = ({ repo, number }) => JSON.parse(String(gh(['pr', 'view', String(number), `--repo=${repo}`,
    '--json', 'isCrossRepository,headRefName,headRefOid']))),
  readActivity = ({ repo, headRefName, page }) => JSON.parse(String(gh(['api',
    `repos/${repo}/activity?ref=${encodeURIComponent(`refs/heads/${headRefName}`)}&per_page=100&page=${page}`]))),
  belongs = headBelongsToPr, now = Date.now, log = quietLog,
} = {}) {
  try {
    if (repo !== EXIT_CONTINUE_REPO) throw new Error('head-at-post: unsupported repo');
    const number = typeof pr === 'object' ? pr?.number : pr;
    if (!Number.isSafeInteger(number) || number <= 0) throw new Error('head-at-post: invalid PR number');
    const posted = typeof createdAt === 'string' && createdAt.endsWith('Z') ? Date.parse(createdAt) : NaN;
    if (!Number.isFinite(posted)) throw new Error('head-at-post: invalid createdAt');
    const sha = value => typeof value === 'string' && /^[0-9a-f]{40}(?![\s\S])/i.test(value);
    const zero = '0'.repeat(40);
    const meta = readPrMeta({ repo, number });
    if (meta?.isCrossRepository !== false) throw new Error('head-at-post: cross-repository or missing metadata');
    if (typeof meta.headRefName !== 'string' || !/^[A-Za-z0-9._/-]{1,255}(?![\s\S])/.test(meta.headRefName)) {
      throw new Error('head-at-post: invalid headRefName');
    }
    if (!sha(meta.headRefOid) || meta.headRefOid === zero) throw new Error('head-at-post: invalid live headRefOid');
    for (const callerHead of [pr?.headRefOid, headRefOid]) {
      if (callerHead !== undefined && (!sha(callerHead) || callerHead.toLowerCase() !== meta.headRefOid.toLowerCase())) {
        throw new Error('head-at-post: caller headRefOid differs from live metadata');
      }
    }
    const ref = `refs/heads/${meta.headRefName}`;
    const allowed = new Set(['push', 'force_push', 'branch_creation', 'pr_merge', 'merge_queue_merge']);
    let newer = null;
    for (let page = 1; page <= 3; page++) {
      const batch = readActivity({ repo, headRefName: meta.headRefName, page });
      if (!Array.isArray(batch) || batch.length > 100) throw new Error('head-at-post: invalid activity page; operator history inspection required');
      const entries = batch.map(entry => {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error('head-at-post: non-object activity');
        const time = typeof entry.timestamp === 'string' ? Date.parse(entry.timestamp) : NaN;
        if (!Number.isFinite(time)) throw new Error('head-at-post: invalid activity timestamp');
        if (entry.ref !== ref) throw new Error('head-at-post: activity ref differs');
        if (!sha(entry.before) || !sha(entry.after)) throw new Error('head-at-post: invalid activity SHAs');
        // Entry age only, never a settling-window calibration. Logging cannot affect the judgement.
        try { log(`activity-age pr=${number} after=${entry.after} ageSec=${(now() - time) / 1000}`); }
        catch { /* diagnostics are best effort, like quietLog */ }
        return { entry, time };
      });
      for (const { entry, time } of entries) {
        if (Math.floor(time / 1000) === Math.floor(posted / 1000)) throw new Error('head-at-post: activity ties createdAt');
        if (entry.activity_type === 'branch_deletion' && time >= posted) throw new Error('head-at-post: branch deletion since posting');
        if (!allowed.has(entry.activity_type)) throw new Error('head-at-post: unsupported activity_type');
        if (!sha(entry.before) || !sha(entry.after) || entry.after === zero
          || (entry.before === zero && entry.activity_type !== 'branch_creation')) throw new Error('head-at-post: invalid activity SHAs');
        if (newer) {
          if (time > newer.time) throw new Error('head-at-post: activity is not newest first');
          if (newer.entry.before.toLowerCase() !== entry.after.toLowerCase()) throw new Error('head-at-post: broken activity chain');
        } else if (entry.after.toLowerCase() !== meta.headRefOid.toLowerCase()) {
          throw new Error('head-at-post: newest activity differs from live head');
        }
        if (time < posted) {
          const head = entry.after.toLowerCase();
          if (belongs({ repo, number, head }, { gh }) !== true) throw new Error('head-at-post: head does not belong to PR');
          return { ok: true, head };
        }
        newer = { entry, time };
      }
      if (batch.length < 100) throw new Error('head-at-post: no activity before createdAt; operator history inspection required');
    }
    throw new Error('head-at-post: activity over cap (3 pages); operator history inspection required');
  } catch (e) { return { ok: false, why: firstLine(e) }; }
}

/** Read force-push times only as evidence for a later veto; timeline events never determine a head. */
export function readForcePushes({ repo, number }, { gh = ghApp } = {}) {
  if (repo !== EXIT_CONTINUE_REPO) throw new Error('force-pushes: unsupported repo');
  if (!Number.isSafeInteger(number) || number <= 0) throw new Error('force-pushes: invalid PR number');
  const times = [];
  for (let page = 1; page <= 3; page++) {
    const batch = JSON.parse(String(gh(['api', `repos/${repo}/issues/${number}/timeline?per_page=100&page=${page}`])));
    if (!Array.isArray(batch) || batch.length > 100) throw new Error('force-pushes: invalid timeline page; operator timeline inspection required');
    for (const event of batch) {
      if (!event || typeof event !== 'object' || Array.isArray(event)
        || typeof event.event !== 'string' || !event.event.trim()) {
        throw new Error('force-pushes: invalid timeline event');
      }
      // Timeline kinds have different timestamp schemas; only force-push times are evidence here.
      if (event.event === 'head_ref_force_pushed') {
        if (typeof event.created_at !== 'string' || !Number.isFinite(Date.parse(event.created_at))) {
          throw new Error('force-pushes: invalid timeline event or created_at');
        }
        times.push(event.created_at);
      }
    }
    if (batch.length < 100) return times;
  }
  throw new Error('force-pushes: timeline over cap (3 pages); operator timeline inspection required');
}
