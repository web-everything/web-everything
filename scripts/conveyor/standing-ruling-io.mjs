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
import { OPERATOR_LOGINS } from '../lib/marker-authorship.mjs';
import { CONSTELLATION_REPOS } from '../lib/constellation-repos.mjs';
import { isCardOnlyNetDiff } from './auto-round-grant.mjs';
import { citedGrantHeads, pickStandingRuling, pickExitContinueRuling, EXIT_CONTINUE_REPO,
  exitContinueLedger, exitContinueGrantableAt } from './standing-ruling-mark.mjs';
import { readCompletePrCommentEditHistory } from './pr-comments-complete.mjs';
import { exitContinueGrantRecords, commentCreatedAt } from './round-extension-mark.mjs';
import { resolveExitRulingsPath, readExitRulingsText } from '../operations/judge-sweep-exit-rulings.mjs';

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

const ISSUES = `query($owner:String!,$name:String!,$by:String!,$after:String){repository(owner:$owner,name:$name){issues(first:100,after:$after,filterBy:{createdBy:$by,states:OPEN},orderBy:{field:CREATED_AT,direction:DESC}){nodes{number state body lastEditedAt author{login} editor{login}}pageInfo{hasNextPage endCursor}}}}`;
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
      if (!issues || !Array.isArray(issues.nodes)) throw new Error(`operator issues of ${login}: unexpected response`);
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

/** Lock 1, read afresh. An issue for any other repository can never delegate exit credit. */
export function readExitContinueRuling(repo, { readIssues = readOperatorIssues, log = quietLog } = {}) {
  const slug = slugOf(repo);
  if (slug !== EXIT_CONTINUE_REPO) return null;
  try { return pickExitContinueRuling(readIssues(slug), { repo: slug }); }
  catch (e) { log(`exit-continue: ruling read failed for ${slug}: ${firstLine(e)}`); return null; }
}

/** The scope always parses text itself; a supplied ledger object is never an authority. */
function readExitLedgerText() {
  const resolved = resolveExitRulingsPath();
  if (resolved.errors.length) throw new Error(resolved.errors.join('; '));
  const result = readExitRulingsText({ path: resolved.path });
  if (result.errors.length) throw new Error(result.errors.join('; '));
  return result.text;
}

const SHA = /^[0-9a-f]{40}$/;
const ZERO_SHA = '0'.repeat(40);
const activityTypes = new Set(['push', 'force_push', 'branch_creation', 'pr_merge', 'merge_queue_merge']);
const timestamp = value => typeof value === 'string' && value.trim() ? Date.parse(value) : NaN;
const safeLog = (log, line) => { try { log(redact(line).replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')); } catch { /* diagnostics cannot change a read verdict */ } };
export const EXIT_CONTINUE_SETTLE_MINUTES = 15;

/** Same-pass metadata, including fields that the frozen callers do not list. */
function readExitPrMeta({ repo, number }, { gh = ghApp } = {}) {
  return JSON.parse(String(gh(['pr', 'view', String(number), `--repo=${slugOf(repo)}`, '--json', 'isCrossRepository,headRefName,headRefOid'])));
}

/** Bounded repository activity read; no commits, Events API or commit dates are consulted. */
function readHeadActivity({ repo, headRefName, createdAt, onEntry = () => {} }, { gh = ghApp } = {}) {
  const entries = [];
  for (let page = 1; page <= 3; page++) {
    const batch = JSON.parse(String(gh(['api', `repos/${slugOf(repo)}/activity?ref=${encodeURIComponent(`refs/heads/${headRefName}`)}&per_page=100&page=${page}`])));
    if (!Array.isArray(batch) || batch.length > 100) throw new Error('activity response unreadable');
    for (const entry of batch) onEntry(entry);
    entries.push(...batch);
    if (batch.some(entry => timestamp(entry?.timestamp) < timestamp(createdAt)) || batch.length < 100) return entries;
    if (page === 3) throw new Error('activity page cap: no entry before posting; operator extend-rounds or next pass required');
  }
  throw new Error('activity unreadable');
}

/** Force-push events are a veto only, never the source of a reconstructed head. */
export function readForcePushes({ repo, number }, { gh = ghApp } = {}) {
  const times = [];
  for (let page = 1; page <= 3; page++) {
    const batch = JSON.parse(String(gh(['api', `repos/${slugOf(repo)}/issues/${number}/timeline?per_page=100&page=${page}`])));
    if (!Array.isArray(batch) || batch.length > 100) throw new Error('timeline response unreadable');
    for (const event of batch) {
      if (!event || typeof event.event !== 'string' || !event.event.trim()) throw new Error('timeline event unreadable');
      // Timeline variants do not share a timestamp field. Commit dates establish only
      // that the event is readable; only force-push created_at values are veto evidence.
      const dates = event.event === 'committed' ? [event.author?.date, event.committer?.date]
        : event.event === 'reviewed' ? [event.submitted_at] : [event.created_at];
      if (dates.some(date => !Number.isFinite(timestamp(date)))) throw new Error('timeline event time unreadable');
      if (event.event !== 'head_ref_force_pushed') continue;
      times.push(event.created_at);
    }
    if (batch.length < 100) return times;
    if (page === 3) throw new Error('timeline page cap: operator extend-rounds or next pass required');
  }
  throw new Error('timeline unreadable');
}

/** T1: reconstruct the head at GitHub creation time, then prove membership. Every doubt refuses. */
export function readHeadAtPost({ repo, pr, createdAt, headRefOid }, {
  readPrMeta = readExitPrMeta, readActivity = readHeadActivity, belongs = headBelongsToPr, now = Date.now, log = quietLog,
} = {}) {
  try {
    const c = timestamp(createdAt), readTime = now();
    if (slugOf(repo) !== EXIT_CONTINUE_REPO || !Number.isSafeInteger(Number(pr)) || Number(pr) <= 0
      || !Number.isFinite(c) || !Number.isFinite(readTime) || c > readTime) throw new Error('posting time or PR unreadable');
    const meta = readPrMeta({ repo, number: Number(pr) });
    if (meta?.isCrossRepository !== false || typeof meta.headRefName !== 'string' || !meta.headRefName.trim()
      || typeof meta.headRefOid !== 'string' || !SHA.test(meta.headRefOid)
      || headRefOid !== undefined && headRefOid !== meta.headRefOid) throw new Error('PR metadata unreadable or caller head moved');
    const reported = new Set();
    const onEntry = entry => {
      if (reported.has(entry)) return;
      reported.add(entry);
      const time = timestamp(entry?.timestamp);
      if (Number.isFinite(time)) safeLog(log, `exit-continue: activity-lag pr=${pr} after=${String(entry.after)} lagSeconds=${(readTime - time) / 1000}`);
    };
    const entries = readActivity({ repo, headRefName: meta.headRefName, createdAt, onEntry });
    if (!Array.isArray(entries) || !entries.length || entries.length > 300) throw new Error('activity response unreadable or page cap');
    let candidate = -1, priorTime = Infinity;
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i], time = timestamp(entry?.timestamp);
      onEntry(entry);
      if (!Number.isFinite(time) || time > readTime || time > priorTime || !SHA.test(entry?.before) || !SHA.test(entry?.after)
        || entry.after === ZERO_SHA || entry.before === ZERO_SHA && entry.activity_type !== 'branch_creation'
        || !activityTypes.has(entry.activity_type)) throw new Error('activity entry unreadable');
      priorTime = time;
      if (Math.floor(time / 1000) === Math.floor(c / 1000)) throw new Error('activity timestamp tied at posting second');
      if (candidate < 0 && time < c) candidate = i;
    }
    if (candidate < 0) throw new Error('activity has no entry before posting within page cap; operator extend-rounds or next pass required');
    if (entries[0].after !== meta.headRefOid) throw new Error('activity newest head differs from live head');
    for (let i = 0; i < candidate; i++) {
      if (entries[i].before !== entries[i + 1].after) throw new Error('activity chain unreadable');
      if (timestamp(entries[i].timestamp) === timestamp(entries[i + 1].timestamp)) throw new Error('activity order ambiguous');
    }
    const head = entries[candidate].after;
    if (belongs({ repo, number: Number(pr), head }) !== true) throw new Error('head at posting not proven to belong to PR');
    return { ok: true, head };
  } catch (e) { return { ok: false, why: firstLine(e) }; }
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
function cardOnlyScope({ repo, pr, ruling: given }, {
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

/** Separate locks: a code PR may have exit credit, while card-only scope retains its original computation. */
export function standingRulingScope(input, {
  readRuling = readStandingRuling, cardOnly = headIsCardOnly, unedited = readUneditedCommentIds,
  readExitRuling = readExitContinueRuling, readLedger = readExitLedgerText,
  readPrMeta = readExitPrMeta, readActivity = readHeadActivity, belongs = headBelongsToPr,
  readForcePushes: forcePushes = readForcePushes, settleMinutes = EXIT_CONTINUE_SETTLE_MINUTES, now = Date.now, log = quietLog,
} = {}) {
  const { repo, pr } = input;
  let cardOnlyResult = null;
  try { cardOnlyResult = cardOnlyScope(input, { readRuling, cardOnly, unedited }); }
  catch (e) { safeLog(log, `standing-ruling: read failed: ${firstLine(e)}`); }
  const records = exitContinueGrantRecords(pr?.comments, { repo, pr: pr?.number });
  if (slugOf(repo) !== EXIT_CONTINUE_REPO || !records.length) return cardOnlyResult;
  try {
    const ruling = readExitRuling(repo);
    if (!ruling) throw new Error('no verified exit ruling');
    const ledger = exitContinueLedger(readLedger({ repo, pr: pr.number }), { pr: Number(pr.number) });
    if (ledger.ok !== true) throw new Error(ledger.why);
    const createdAt = commentCreatedAt(records[0].comment);
    const grantableAt = exitContinueGrantableAt(ledger, { createdAt });
    const uneditedComments = unedited({ repo, number: pr.number });
    if (!Array.isArray(uneditedComments)) throw new Error('comment edit history unreadable');
    const exitContinue = { ruling, ledger, uneditedComments, headsOfPr: {}, headAtPost: null, grantableAt };
    const s = Number.isInteger(settleMinutes) && settleMinutes >= 5 ? settleMinutes : EXIT_CONTINUE_SETTLE_MINUTES;
    const readTime = now(), c = timestamp(createdAt);
    let result;
    if (grantableAt.ok !== true) result = { ok: false, why: `ledger not grantable at posting: ${grantableAt.why}` };
    else if (!Number.isFinite(readTime) || !Number.isFinite(c)) result = { ok: false, why: 'read or posting time unreadable' };
    else if (readTime < c + s * 60_000) result = { ok: false, why: `settle-window: wait until posting + ${s} minutes; next pass required` };
    else result = readHeadAtPost({ repo, pr: pr.number, createdAt, ...(pr.headRefOid !== undefined ? { headRefOid: pr.headRefOid } : {}) },
      { readPrMeta, readActivity, belongs, now: () => readTime, log });
    if (result.ok) {
      try {
        const pushes = forcePushes({ repo, number: pr.number });
        if (!Array.isArray(pushes) || pushes.length > 300 || pushes.some(t => !Number.isFinite(timestamp(t)))) throw new Error('timeline force-push times unreadable or page cap');
        if (pushes.some(t => timestamp(t) >= c - s * 60_000 && timestamp(t) < c + s * 60_000)) {
          result = { ok: false, why: 'force-push in posting settle window; operator extend-rounds required' };
        } else {
          exitContinue.headAtPost = result.head;
          exitContinue.headsOfPr[result.head] = true;
        }
      } catch (e) { result = { ok: false, why: firstLine(e) }; }
    }
    if (!result.ok) safeLog(log, `exit-continue: head unreadable pr=${pr.number}: ${result.why}; zero credit, re-read next pass`);
    return { ...cardOnlyResult, exitContinue };
  } catch (e) {
    safeLog(log, `exit-continue: scope read failed pr=${pr?.number}: ${firstLine(e)}; zero credit, operator extend-rounds or next pass required`);
    return cardOnlyResult;
  }
}

/** Reconcile enrich step: one ruling read per call, a scope on every PR whose thread cites a grant. Never throws. */
export function enrichPrsWithStandingRulingGrants(prs, { repo, scope = standingRulingScope, readRuling = readStandingRuling } = {}) {
  if (!Array.isArray(prs)) return prs;
  let ruling;
  return prs.map((pr) => {
    // A reused enriched snapshot is not fresh evidence. Never retain exit credit after a failed re-read.
    const unverified = pr?.standingRuling?.exitContinue ? { ...pr, standingRuling: null } : pr;
    try {
      if (!citedGrantHeads(pr?.comments).length && !exitContinueGrantRecords(pr?.comments, { repo, pr: pr?.number }).length) return unverified;
      if (ruling === undefined) ruling = readRuling(repo);
      const standingRuling = scope({ repo, pr, ruling });
      return standingRuling ? { ...pr, standingRuling } : unverified;
    } catch { return unverified; }
  });
}
