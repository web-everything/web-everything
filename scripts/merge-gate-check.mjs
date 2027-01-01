#!/usr/bin/env node
/**
 * @file scripts/merge-gate-check.mjs
 * @description The required `merge-gate` CI check: every gate the drain applies right before its merge write,
 *   evaluated in CI so GitHub's merge queue can do the merging (strategy `github-merge-queue`). THIS FILE ONLY
 *   GATHERS FACTS; gate decisions live in `./lib/merge-gate-ci.mjs`, with PR-event candidacy deferral
 *   in `./lib/merge-gate-hold-class.mjs`. Both reuse the drain's rules.
 *   The gate list and where each gate lives is `./lib/merge-gate-inventory.mjs`.
 *
 * Usage:
 *   node scripts/merge-gate-check.mjs --repo=<owner/name> --pr=<n>[,<n>…]            # pull_request / dry run
 *   node scripts/merge-gate-check.mjs --repo=<owner/name> --merge-group \
 *        --head-sha=<sha> --base-sha=<sha> --head-ref=<ref>                           # merge_group: every PR in it
 *   flags: --json (machine output) · --cwd=<clone> (git reads; default cwd) · --group-tree=<dir> (merge_group:
 *          the group commit's checkout, scanned for duplicate ids too) · --list-group (print the group's PR
 *          numbers, one per line, and exit)
 * Exit: 0 every PR passes · 1 a gate holds or fails closed · 3 usage error.
 *
 *   --expect-head=<sha> (pull_request: the event's head sha — every git read is pinned to it) ·
 *   --print-ruleset (print the ruleset the operator must apply, from rulesetSuggestion, and exit)
 *
 * SECURITY: the workflow runs THIS script from `main` (never the PR's ref), so a PR cannot neuter the gate's
 * SCRIPTS. The PR's body/labels/diff are read as DATA only, and every git read is pinned to the PR's exact head
 * SHA (`headRefOid`, the event's sha, or for a merge group each PR's sha inside the group) — never to the branch
 * NAME, which can move after the event or name a different ref (`pinnedHeadOf` / `gatherPrFacts`).
 * The PR leg runs on `pull_request_target`, so GitHub reads that run's YAML from main; the `merge_group` leg's YAML
 * comes from the group commit. So (1) the PR-leg run holds any PR whose PINNED change list touches a workflow or
 * action for a HUMAN (`facts.gatePaths` → `workflowEditFact`), and a PR must pass that run to enter the queue;
 * (2) the evaluation refuses to pass unless the RUNNING workflow file is byte-identical to main's
 * (`verifyRunningWorkflow`; fail closed); (3) a YAML edit that never reaches this script (`exit 0`, or a new
 * workflow posting `merge-gate`) is closed by the ruleset's `workflows` pin to refs/heads/main plus the GitHub
 * Actions integration-id restriction (`--print-ruleset`).
 */
import { readRedTeamCheckFact, readRedTeamGateSource, readRedTeamPublicationHoldFact, resolveWeAppId, readRedTeamBreakRecords } from './lib/red-team-check-run.mjs';
import { readRedTeamPublicationHold } from './lib/drain-red-team-evidence.mjs';
import { runGhSync } from './lib/gh-throttle.mjs';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluatePrGates, evaluateGroup, groupMembership, prNumberOfSubject, formatPrResult, loadRedTeamInQueue } from './lib/merge-gate-ci.mjs';
import { redTeamEnqueueHold, redTeamClearHoldReason, queueLabels, RED_TEAM_BREAK_HOLD } from './lib/drain-queue-safety.mjs';
import { RED_TEAM_WAITING, RED_TEAM_UNREAD, RED_TEAM_NO_RESULT } from './lib/merge-gate-verdict.mjs';
import { carriesAccount, isTrustedMarkerAuthor } from './lib/marker-authorship.mjs';
import { accountFacts, ourAccount } from './lib/our-account.mjs';
import { redTeamResultAccount, uncountedRedTeamResult } from './lib/red-team-result-counts.mjs';
export { redTeamResultAccount };
import { OUR_ACCOUNTS } from './lib/github-app-identity.mjs';
import { readCompletePrComments } from './conveyor/pr-comments-complete.mjs';
import { standingRulingScope, readStandingRuling, readOperatorIssues, headIsCardOnly, headBelongsToPr, readUneditedCommentIds } from './conveyor/standing-ruling-io.mjs';
import { readHumanSurfaceNetFiles } from './lib/human-surface-net-diff.mjs';
import { RED_TEAM_UNSEALED_HOLD_PREFIX, RED_TEAM_NO_RESULT_HOLD_PREFIX } from './lib/drain-red-team-evidence.mjs';
import { readRedTeamDisposition, redTeamHeadRecords, parseRedTeamComment } from './lib/red-team-gate.mjs';
import { deferCandidacyHoldsOnPrEvent, loadMergeGateHoldSetting } from './lib/merge-gate-hold-class.mjs';
import { readDrainAcceptance, computeNetDiffSignals, computeNetDiffText } from './merge-ai-prs.mjs';
import { extractManifestFromBody } from './readiness/lane-manifest.mjs';
import { remoteManifestApiArgs } from './lib/remote-manifest.mjs';
import { findDuplicateIds } from './lib/duplicate-id-tripwire.mjs';
import { loadDrainGateSettings } from './lib/codeql-gate.mjs';
import { loadMergeDeliveryPolicy, formatMergeDeliverySourcesLine } from './lib/merge-delivery-policy.mjs';
import { readSettings, readDeclaredSettings } from './lib/settings-files.mjs';
import { GATE_IDS } from './lib/merge-gate-inventory.mjs';
import { REVIEW_AUTHORITIES } from './lib/pr-merge-gate.mjs';
import { readLedgerFromGit } from './lib/verdict-ledger-io.mjs';
import { foldVerdictLedger, validateLedgerEvent } from './lib/verdict-ledger.mjs';
import { derivePrState } from './lib/pr-state.mjs';
import { rulesetSuggestion, readPinnedChangedFiles } from './lib/merge-queue-enqueue.mjs';
import { writeAllSync } from './lib/write-all-sync.mjs';
import { readSharedFreeze, flatText } from './lib/red-main-freeze-shared.mjs';
import { MAIN_CI_RED_DEFAULTS, isTrustedPrAuthor, mainRedState } from './conveyor/main-ci-red-core.mjs';
import { withAuthorAccounts } from './lib/comment-accounts.mjs';
import { readMainCiRuns } from './lib/main-ci-reader.mjs';

const firstLine = (e) => String(e?.stderr || e?.message || e).trim().split('\n').pop().slice(0, 300);
const ghJson = (args, exec) => JSON.parse(exec('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 }) || 'null');

const PR_FIELDS = 'number,title,body,labels,commits,headRefName,headRefOid,baseRefName,statusCheckRollup,isCrossRepository,author,id';
const BODY_HISTORY_QUERY = 'query($owner:String!,$name:String!,$pr:Int!){repository(owner:$owner,name:$name){pullRequest(number:$pr){userContentEdits(first:100){totalCount nodes{editedAt diff}}}}}';
const SHA_RE = /^[0-9a-f]{40}$/;

/**
 * The exact commit this run judges for one PR. `expected` is the event's head sha (pull_request) or the PR's sha
 * inside the merge group; without one, the `headRefOid` read with the PR facts. Never the branch name. Returns
 * `{sha}` or `{error}` (fail closed): a malformed sha, a merge group with no per-PR sha, a head that moved since
 * the event (the PR facts no longer describe the judged commit; the new head's own run decides), or a fork head.
 * Pure.
 */
export function pinnedHeadOf(pr, { expected = null, requireExpected = false } = {}) {
  if (pr?.isCrossRepository !== false) return { error: `cross-repository (fork) head${pr?.isCrossRepository === true ? '' : ' — isCrossRepository unread'}: not evaluated` };
  if (requireExpected && !expected) return { error: 'no pinned head sha for this PR in the merge group' };
  const live = String(pr?.headRefOid || '');
  if (!SHA_RE.test(live)) return { error: `PR headRefOid is not a 40-hex sha (${JSON.stringify(live).slice(0, 60)})` };
  if (expected == null) return { sha: live };
  if (!SHA_RE.test(String(expected))) return { error: `pinned head is not a 40-hex sha (${JSON.stringify(String(expected)).slice(0, 60)})` };
  if (expected !== live) return { error: `head moved since the event: judged ${expected.slice(0, 9)}, PR now at ${live.slice(0, 9)}` };
  return { sha: expected };
}

/**
 * Every historical body version, PROVEN to be full bodies. `UserContentEdit.diff` carries the whole body text of
 * that version (verified on live PRs: the newest edit equals the live body byte for byte). That is checked per
 * PR, not assumed: when edits exist, the newest one (by editedAt) must equal the live body, else the history is
 * not provably full bodies and is reported incomplete (fail closed) — a real diff/fragment can never be read as a
 * body that merely lacks the manifest. Pure.
 */
export function bodyHistoryOf(liveBody, edits) {
  if (!edits) return { error: 'no userContentEdits in response' };
  const nodes = Array.isArray(edits.nodes) ? edits.nodes : [];
  const live = String(liveBody ?? '');
  // `diff` is nullable (a deleted/redacted edit): a node we could not read is a version we never saw, so the
  // history is complete only when every counted edit was returned AND carried a readable body.
  const readable = Array.isArray(edits.nodes) && edits.totalCount <= nodes.length && nodes.every((x) => typeof x?.diff === 'string');
  const bodies = [live, ...nodes.map((x) => x?.diff).filter((x) => typeof x === 'string')];
  if (!readable) return { bodies, complete: false, reason: 'edit history truncated or has an unreadable version' };
  if (!nodes.length) return { bodies, complete: true };
  const newest = [...nodes].sort((a, b) => String(b?.editedAt || '').localeCompare(String(a?.editedAt || '')))[0];
  const norm = (t) => String(t).replace(/\r\n/g, '\n');
  if (!newest?.editedAt || norm(newest.diff) !== norm(live)) {
    return { bodies, complete: false, reason: 'newest edit is not the live body — edit entries are not provably full bodies' };
  }
  return { bodies, complete: true };
}

/**
 * The running workflow's definition must be main's, byte for byte (GitHub reads the YAML from the PR merge ref or
 * the group commit, so a PR can change what the required check does). Reads `GITHUB_WORKFLOW_REF`
 * (`owner/repo/<path>@<ref>`) and `GITHUB_WORKFLOW_SHA` (the commit the YAML came from) and compares
 * `git show <sha>:<path>` with `git show origin/<main>:<path>`. Outside Actions there is no running workflow:
 * `{ok:true, local:true}`. Any unreadable piece fails closed. Never throws.
 * HONEST LIMIT: this runs only when the YAML still reaches this script; a YAML edited to `exit 0` never does —
 * that case is closed only by the ruleset `workflows` pin (refs/heads/main) and the Actions integration id.
 */
export function verifyRunningWorkflow({ env = process.env, cwd, defaultBranch = 'main', exec = execFileSync } = {}) {
  if (env.GITHUB_ACTIONS !== 'true') return { ok: true, local: true, reason: 'not running in GitHub Actions' };
  const m = String(env.GITHUB_WORKFLOW_REF || '').match(/^[^/]+\/[^/]+\/(\.github\/workflows\/[A-Za-z0-9._-]+\.ya?ml)@(.+)$/);
  const sha = String(env.GITHUB_WORKFLOW_SHA || '');
  if (!m) return { ok: false, reason: `GITHUB_WORKFLOW_REF unreadable (${JSON.stringify(env.GITHUB_WORKFLOW_REF || '').slice(0, 120)})` };
  if (!SHA_RE.test(sha)) return { ok: false, reason: 'GITHUB_WORKFLOW_SHA is not a 40-hex sha' };
  if (!/^[A-Za-z0-9._/-]+$/.test(String(defaultBranch)) || String(defaultBranch).startsWith('-')) return { ok: false, reason: 'default branch name unusable' };
  const path = m[1];
  const git = (args) => String(exec('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024 }));
  try {
    try { git(['cat-file', '-e', `${sha}^{commit}`]); } catch { git(['fetch', '--quiet', '--end-of-options', 'origin', sha]); }
    git(['fetch', '--quiet', '--end-of-options', 'origin', `+${defaultBranch}:refs/remotes/origin/${defaultBranch}`]);
    const running = git(['show', `${sha}:${path}`]);
    const onMain = git(['show', `refs/remotes/origin/${defaultBranch}:${path}`]);
    if (running !== onMain) return { ok: false, path, reason: `running workflow ${path} at ${sha.slice(0, 9)} differs from ${defaultBranch}'s — a PR may not change the gate that judges it` };
    return { ok: true, path, reason: `running workflow ${path} matches ${defaultBranch}` };
  } catch (e) { return { ok: false, path, reason: `running workflow could not be compared with ${defaultBranch}'s: ${firstLine(e)}` }; }
}

const QUEUE_QUERY = 'query($owner:String!,$name:String!,$b:String!){repository(owner:$owner,name:$name){mergeQueue(branch:$b){entries(first:100){nodes{position headCommit{oid} pullRequest{number}}}}}}';

/**
 * The configured `mergeGate.reviewAuthority` as the `ledger` gate's fact. `authority` is passed through verbatim
 * (an unknown value is read as the stricter `both` by `decideLedgerGate`, never as `labels`); an unset one is the
 * drain's own default. Any problem reading the settings files is an `error` → the gate fails closed, because a
 * skipped settings file could be the one that carried the stricter authority. Never throws.
 */
export function readLedgerConfig(read = readDeclaredSettings) {
  // SINGLE SOURCE: the declared settings files (`scripts/dispatch-settings.json` + `scripts/settings/*.json`, key
  // `mergeGate.reviewAuthority`) — the same layer `loadMergeDeliveryPolicy` reads. `config/platformDefaults.ts`
  // only declares the default; nothing on the live path reads it, so it is not a second source here.
  try {
    const { settings, errors, duplicates } = read();
    if (errors?.length) return { error: errors.map((e) => `${e.source}: ${e.error}`).join('; ').slice(0, 300) };
    // Two files setting the same key would silently let the last one win.
    const dup = (duplicates || []).find((d) => /^mergeGate(\.|$)/.test(String(d?.path)));
    if (dup) return { error: `mergeGate set by more than one settings file (${(dup.sources || []).join(', ')})` };
    const block = settings?.mergeGate;
    if (block !== undefined && (block === null || typeof block !== 'object' || Array.isArray(block))) return { error: 'mergeGate settings block is not an object' };
    const authority = block?.reviewAuthority;
    // Strict allow-list: an explicit null / non-string / unknown value must not silently become `labels`.
    if (authority !== undefined && !REVIEW_AUTHORITIES.includes(authority)) return { error: `unknown mergeGate.reviewAuthority ${JSON.stringify(authority)}` };
    return { authority };
  } catch (e) { return { error: firstLine(e) }; }
}

const carriesRedTeam = (c) => /red[- ]team/i.test(String(c?.body ?? ''));
const namesOurAccount = (c) => OUR_ACCOUNTS.some((a) => a.login === String(c?.author?.login ?? c?.user?.login ?? '').toLowerCase().replace(/\[bot\]$/, ''));

/**
 * A comment of our account opening as a red-team result of this request that cannot be read as one, or that names this
 * head only in part. A stranger's comment, or one naming another request, says nothing about this one.
 */
function brokenResult(c, num, head) {
  const body = String(c?.body ?? '').trimStart();
  const opening = /^<!--\s*we:red-team-advisory\b(?:\s+pr=(\d+)\b)?/i.exec(body);
  if (!opening || !ourAccount(accountFacts(c)) || (opening[1] && Number(opening[1]) !== Number(num))) return false;
  const rev = parseRedTeamComment(body)?.rev;
  const sha = String(head).toLowerCase();
  return !rev || sha.startsWith(rev) || rev.startsWith(sha);
}

/**
 * What the merge queue asks beyond the service's rule, only of a thread that rule passes. A break once recorded on this
 * head by any trusted account stays one until the rule itself releases it (a ruling, or a new head): each recorded break
 * is judged again without the results posted after it. Only the red team's own app can say "clean", and an edited result
 * comment counts as no result. An edited comment of any other kind (a ruling, a card, a cap record) releases nothing:
 * the thread is judged again without it. `judge` is the service's rule over a given thread. Returns the hold, or null.
 * An edited comment that names no result says nothing by itself: our own services edit their park and review notes, so
 * holding on it would stop many sound requests for good. The caller separately judges durable round-check snapshots
 * of breaks, so deleting a result or editing away its marker does not remove its hold.
 */
function queueThreadHold({ comments, num, head, judge, redTeamAccount, readUnedited }) {
  const rows = comments.map((c) => {
    const results = redTeamHeadRecords([c], num, head).filter((r) => r.what === 'a red-team result');
    return { c, result: results.length > 0, broke: results.some((r) => parseRedTeamComment(r.body)?.findings.some((f) => f.confirmed)) };
  });
  if (!rows.some((r) => r.result)) return null;
  // The id stays, so a ruling that names the comment it had seen still finds it.
  const blanked = (list, drop) => list.map((r, i) => (drop(r, i) ? { ...r.c, body: '' } : r.c));
  const recordedBreak = (list) => {
    for (const [at, row] of list.entries()) {
      const held = row.broke ? judge(blanked(list, (r, i) => r.result && i > at)) : null;
      if (held) return held;
    }
    return null;
  };
  const standing = recordedBreak(rows);
  if (standing) return { reason: standing, broke: standing === RED_TEAM_BREAK_HOLD };
  const unedited = new Set(readUnedited());
  const uncounted = (r) => (r.result ? uncountedRedTeamResult(r.c, { broke: r.broke, unedited, redTeamAccount }) : null);
  if (rows.some((r) => uncounted(r) === 'edited')) return { reason: 'a result comment for this head was edited, so it cannot be counted' };
  const kept = blanked(rows, (r) => !unedited.has(r.c.id)).map((c, i) => ({ ...rows[i], c }));
  if (judge(kept.map((r) => r.c)) || recordedBreak(kept)) return { reason: 'a comment that releases a break on this head was edited, so it releases nothing' };
  if (judge(blanked(rows, (r) => uncounted(r) === 'not-red-team-app'))) return { reason: 'no result from the red team app counts this head as clean' };
  return null;
}

/**
 * What the merge service's own rule says about the thread of this exact head (`redTeamEnqueueHold`): no second rule.
 * Only what GitHub shows goes in: the complete thread, the head, the labels. `env` is empty on purpose, so no switch
 * in the job's environment passes a missing result. `{ok, reason}`; a reason that only waits starts with
 * `RED_TEAM_WAITING`, unreadable or unpublished evidence with `RED_TEAM_UNREAD`, an open break with neither. Never
 * throws, and never prints an error's text. {@link queueThreadHold} adds what only the queue asks.
 */
export function readRedTeamThreadFact({ repo, num, head, labels, exec = execFileSync, readComments = readCompletePrComments, scope = standingRulingScope, enqueueHold = redTeamEnqueueHold, readDisposition = readRedTeamDisposition,
  readHold = () => readRedTeamPublicationHoldFact({ repo, pr: num, headSha: head,
    gh: (args, options) => (exec === execFileSync ? runGhSync(args, options) : exec('gh', args, options)) }),
  redTeamAccount = redTeamResultAccount(),
  readBreakRecords = () => readRedTeamBreakRecords({ repo, pr: num, headSha: head,
    gh: (args, options) => (exec === execFileSync ? runGhSync(args, options) : exec('gh', args, options)) }),
  readUnedited = () => readUneditedCommentIds({ repo, number: num }, exec === execFileSync ? {} : { gh: (args) => exec('gh', args, { encoding: 'utf8' }) }) }) {
  const waiting = (why) => ({ ok: false, reason: `${RED_TEAM_WAITING}: ${why}` });
  const unread = (why) => ({ ok: false, reason: `${RED_TEAM_UNREAD}: ${why}` });
  try {
    if (queueLabels(labels).includes('red-team:blocked')) return { ok: false, reason: 'state is red-team:blocked' };
    if (!head) return unread('head not pinned');
    const readThread = () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        try { return readComments(num, { repo, ...(exec === execFileSync ? {} : { exec }) }); }
        catch { /* tried again; still unreadable after three tries holds below */ }
      }
      return null;
    };
    // The writer's publication hold on this head and PR (a commit status) outranks an older result in the thread,
    // whatever the check-run source. Read, hold, read again, hold again: a writer mid-way is seen either way.
    const published = () => readHold().ok === true;
    let comments = readThread();
    const unpublished = () => unread('a result for this head is not published yet, or that hold is unreadable');
    // A writer may post a result and clear its hold between a reading and the look after it: the thread is read once
    // more after the last look, and this head's records must be the ones about to be judged.
    const records = (list) => JSON.stringify(redTeamHeadRecords(list, num, head).map((r) => [r.id, r.body]));
    for (let tries = 0; Array.isArray(comments); tries++) {
      if (tries === 3) return unread('the thread kept changing while it was read');
      if (!published()) return unpublished();
      comments = readThread();
      if (!Array.isArray(comments)) break;
      if (!published()) return unpublished();
      const again = readThread();
      const same = Array.isArray(again) && records(again) === records(comments);
      comments = again;
      if (same) break;
    }
    if (!Array.isArray(comments)) return unread('comment thread unreadable or incomplete after 3 tries');
    // Rulings can release a break without saying "red team". Require identity on all of our comments too.
    if (comments.some((c) => (carriesRedTeam(c) || namesOurAccount(c) || isTrustedMarkerAuthor(c)) && !(carriesAccount(c) && accountFacts(c)?.type))) {
      return unread('a red-team comment names no account number and type');
    }
    const gh = exec === execFileSync ? undefined : (args) => exec('gh', args, { encoding: 'utf8' });
    const via = gh ? { gh } : {};
    // The default readers print a failed read's error text: here they are given a log that prints nothing.
    const log = () => {};
    const standingRuling = scope({ repo, pr: { number: num, headRefOid: head, comments } }, {
      readRuling: (slug) => readStandingRuling(slug, { log, ...(gh ? { readIssues: (target) => readOperatorIssues(target, via) } : {}) }),
      cardOnly: (target) => headIsCardOnly(target, { readNet: (row) => readHumanSurfaceNetFiles(row, { log }),
        ...(gh ? { belongs: (identity) => headBelongsToPr(identity, via) } : {}) }),
      ...(gh ? { unedited: (target) => readUneditedCommentIds(target, via) } : {}),
    });
    let unjudged = false;
    const reason = enqueueHold({ comments, pr: num, head, repo, standingRuling, env: {}, onUnjudged: () => { unjudged = true; } });
    // Each durable original is judged alone with the live, unedited non-result records. A newer result cannot
    // replace it; a genuine ruling still can. Do this before the no-result branch (deleted evidence is not a wait).
    let recorded;
    try { recorded = readBreakRecords(); }
    catch { return unread('durable break history unreadable or incomplete; inspect check history or use a new head'); }
    if (!Array.isArray(recorded)) return unread('durable break history unreadable');
    if (recorded.length) {
      const unedited = new Set(readUnedited());
      const releases = comments.filter(c => unedited.has(c.id)
        && !redTeamHeadRecords([c], num, head).some(r => r.what === 'a red-team result'));
      for (const original of recorded) {
        // Rulings use thread position, so a later repeated break must stay AFTER an older clearance, even when
        // their result digests match. Keep the original position if its id remains. If deleted, only a strictly
        // later timestamp proves a release came after it; ties and unreadable release times grant nothing.
        const remains = comments.some(c => c.id === original.id);
        const thread = remains
          ? comments.flatMap(c => c.id === original.id ? [original] : releases.includes(c) ? [c] : [])
          : [...releases.filter(c => Number.isFinite(Date.parse(c.createdAt ?? c.created_at))), original]
            .sort((a, b) => Date.parse(a.createdAt ?? a.created_at) - Date.parse(b.createdAt ?? b.created_at));
        const held = enqueueHold({ comments: thread, pr: num, head, repo, standingRuling, env: {} });
        if (held) return held === RED_TEAM_BREAK_HOLD ? { ok: false, reason: held } : unread(held);
      }
    }
    // A result that exists and is not published may say "break": unread, not waiting.
    if (reason?.startsWith(RED_TEAM_UNSEALED_HOLD_PREFIX)) return unread(reason);
    if (reason === redTeamClearHoldReason(head) || reason?.startsWith(RED_TEAM_NO_RESULT_HOLD_PREFIX)) {
      // The rule gives this answer for more than a missing result, and only a missing one earns a new queue entry:
      // the thread is judged again and must show nothing at all for this head.
      let found;
      try { found = readDisposition({ comments, pr: num, head, repo, standingRuling, env: {} }); }
      catch { return unread('the thread could not be judged'); }
      if (unjudged) return unread('the thread could not be judged');
      if (found.result || found.sendBack.length || found.held.length
        || redTeamHeadRecords(comments, num, head).some((r) => r.holds) || comments.some((c) => brokenResult(c, num, head))) {
        return unread('the thread has a result or a hold for this head that cannot be counted');
      }
      return { ok: false, reason: RED_TEAM_NO_RESULT };
    }
    if (reason) return reason === RED_TEAM_BREAK_HOLD ? { ok: false, reason } : waiting(reason);
    const queueHold = queueThreadHold({ comments, num, head, redTeamAccount, readUnedited,
      judge: (thread) => enqueueHold({ comments: thread, pr: num, head, repo, standingRuling, env: {} }) });
    if (queueHold) return queueHold.broke ? { ok: false, reason: queueHold.reason } : unread(queueHold.reason);
    return { ok: true, reason: `settled for this head${queueLabels(labels).includes('red-team:pending') ? ' (label red-team:pending is set)' : ''}` };
  } catch { return unread('it could not be read'); }
}

/** Gather every fact `evaluatePrGates` needs for one PR. Never throws; each failure is recorded on its fact. */
export function gatherPrFacts({ repo, num, cwd, defaultBranch, groupDuplicateIds = null, ledgerConfig = null, redMain = null, mainCi = null, expectedHeadSha = null, requireExpectedHead = false, env = process.env, exec = execFileSync }) {
  const facts = { repo, num };
  // Ledger authority: gathered FIRST, so even a PR-read failure below carries the configured authority. A caller
  // that supplies no `ledgerConfig` gets an error (fail closed), never a silent `labels`. Ledger evidence
  // is read below once the PR's judged head is pinned; labels authority needs no ledger IO.
  facts.ledger = ledgerConfig ? { ...ledgerConfig, folded: null, derived: null } : { error: 'ledgerConfig not supplied', folded: null, derived: null };
  try { facts.pr = ghJson(['pr', 'view', String(num), '--repo', repo, '--json', PR_FIELDS], exec); }
  catch (e) { facts.prReadError = firstLine(e); return facts; }
  // The account GitHub names for the author. Unreadable leaves the row without it, so it owns no red-main fix.
  try { [facts.pr] = withAuthorAccounts([facts.pr], { gh: (args) => ghJson(args, exec), repo }); }
  catch (e) { process.stderr.write(`merge-gate-check: PR author account unreadable: ${firstLine(e)}\n`); }
  facts.defaultBranch = defaultBranch;
  const pr = facts.pr;
  const gitExec = (cmd, args, opts) => exec(cmd, args, { cwd, maxBuffer: 256 * 1024 * 1024, ...opts });

  // THE JUDGED COMMIT: every git read below is pinned to this exact sha, never to pr.headRefName.
  const pin = pinnedHeadOf(pr, { expected: expectedHeadSha, requireExpected: requireExpectedHead });
  facts.pinnedHead = pin;
  facts.redTeamGateSource = readRedTeamGateSource({ env, log: line => process.stderr.write(`${line}\n`) }).value.source;
  const redTeamGh = (args, options) => exec === execFileSync ? runGhSync(args, options) : exec('gh', args, options);
  // The trusted App id is the `redTeamGate.appId` setting; CI's WE_APP_ID (from `vars.WE_APP_ID`) is its env layer (#6535).
  const readCheck = () => readRedTeamCheckFact({ repo, pr: num, headSha: pin.sha,
    appId: resolveWeAppId({ env, log: line => process.stderr.write(`${line}\n`) }).appId, gh: redTeamGh });
  facts.redTeamCheck = facts.redTeamGateSource === 'drain-scan' ? { ok: true, reason: 'redTeamGate.source=drain-scan' } : pin.error ? { ok: false, reason: `red-team head not pinned: ${pin.error}` }
    : readCheck();
  // A failed publication can leave an older success on GitHub. Two holds outrank it, both read AFTER the check, so
  // a writer that sets one mid-read is still seen:
  // 1. The GitHub-visible hold: a head-bound commit status on this PR's own context (`red-team/publication #<pr>`),
  //    set before the writer's first check post and cleared after a confirmed one. Every host reads it, including
  //    the GitHub-hosted PR and merge_group legs. Unreadable or incomplete fails closed.
  // 2. The drain-local `.unpublished` marker, which also covers a total GitHub write outage (when nothing remote can
  //    be written). Only the drain host has it; elsewhere it is absent. Writers store the canonical lowercase slug,
  //    while `--repo` is case-insensitive to gh, so both spellings are read.
  // A writer can also set, post and clear entirely between the check read and the hold read; the hold then reads
  // clear while the first read still saw the older success. So the check is read AGAIN after a clear hold read:
  // that new post is the newest run by then, and only a success that is still the newest passes.
  // The re-read can itself see a success a writer posted after the hold read, before validating it (the writer sets
  // its hold, posts, validates, then clears). That hold was set before the post, so the hold is read once more AFTER
  // the check re-read: a success it saw is only trusted if its writer's hold is gone, i.e. validation finished.
  if (facts.redTeamGateSource !== 'drain-scan' && !pin.error && facts.redTeamCheck.ok) {
    const readRemoteHold = () => readRedTeamPublicationHoldFact({ repo, pr: num, headSha: pin.sha, gh: redTeamGh });
    const remoteHold = readRemoteHold();
    facts.redTeamCheck = remoteHold.ok ? readCheck() : remoteHold;
    if (facts.redTeamCheck.ok) {
      const holdAfter = readRemoteHold();
      if (!holdAfter.ok) facts.redTeamCheck = holdAfter;
    }
  }
  if (facts.redTeamGateSource !== 'drain-scan' && !pin.error) {
    const hold = [...new Set([repo, String(repo).toLowerCase()])]
      .map(slug => readRedTeamPublicationHold({ repo: slug, pr: num, head: pin.sha, env })).find(Boolean);
    if (hold) facts.redTeamCheck = { ok: false, reason: hold };
  }
  facts.redTeamThread = readRedTeamThreadFact({ repo, num, head: pin.sha, labels: pr.labels, exec });

  if (!facts.ledger.error && ['ledger', 'both'].includes(facts.ledger.authority)) {
    try {
      if (pin.error) throw new Error(`head not pinned: ${pin.error}`);
      let blobSize;
      // fresh: this read decides a merge, so it never uses the 30s transport-branch cache
      const read = readLedgerFromGit({ board: cwd, repo, fresh: true, exec: (args, opts) => {
        const output = exec('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts });
        if (args[0] === 'cat-file' && args[1] === '-s') blobSize = Number(String(output).trim());
        if (args[0] === 'cat-file' && args[1] === 'blob' && Buffer.byteLength(output) !== blobSize) {
          throw new Error('ledger blob read truncated: byte count differs from declared size');
        }
        return output;
      } });
      if (read.status !== 'ok') throw new Error(`${read.reason}: ${read.error}`);
      // The shared parser is tolerant. A gate must instead reject every malformed nonblank row:
      // silently skipping a corrupt hold could expose an earlier clearance.
      const events = read.text.split('\n').filter(line => line.trim()).map(line => {
        const checked = validateLedgerEvent(JSON.parse(line));
        if (!checked.valid) throw new Error('malformed ledger entry');
        return checked.record;
      });
      const mine = events.filter(e => e.pr === Number(num) && e.repo.trim().toLowerCase() === repo.trim().toLowerCase());
      facts.ledger.folded = foldVerdictLedger(mine.filter(e => e.type === 'verdict' || e.type === undefined)).get(Number(num))
        ?? { pr: Number(num), repo, current: null, clears: false, history: [], outstandingHolds: [] };
      facts.ledger.derived = derivePrState(mine, { repo, pr: Number(num), head: { sha: pin.sha },
        now: new Date().toISOString(), state: 'OPEN', requiredChecks: [], sessions: [], handoffs: [], refusals: [] });
    } catch (e) {
      facts.ledger.folded = { unreadable: true, reason: firstLine(e) };
      facts.ledger.derived = null;
    }
  }

  // Manifest: the PR body first, the legacy tree file (at the pinned sha) second (the drain's readPrManifest order).
  const fromBody = extractManifestFromBody(pr.body);
  if (fromBody) facts.manifest = { live: fromBody };
  else if (pin.error) facts.manifest = { live: null, error: `head not pinned: ${pin.error}` };
  else {
    try {
      const b64 = String(exec('gh', remoteManifestApiArgs(repo, pin.sha), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) || '').trim();
      const m = b64 ? JSON.parse(Buffer.from(b64, 'base64').toString('utf8')) : null;
      facts.manifest = m && m.item != null ? { live: m, fromTree: true } : { live: null };
    } catch (e) {
      facts.manifest = /404|Not Found/i.test(String(e?.stderr || e?.message)) ? { live: null } : { live: null, error: firstLine(e) };
    }
  }

  // Net diff signals off the checkout (the drain's computeNetDiffSignals) at the pinned sha. The sha must be
  // fetchable and resolve to a commit, and the diff must be OF that sha; anything else fails closed. No `gh pr
  // view --json files` fallback: that list describes whatever the branch points at now, not the judged commit.
  if (pin.error) facts.netSignals = { scored: false, error: `head not pinned: ${pin.error}` };
  else {
    try {
      try { gitExec('git', ['fetch', '--quiet', '--end-of-options', 'origin', pin.sha], { stdio: ['ignore', 'ignore', 'pipe'] }); }
      catch { /* may already be present (merge group history); the cat-file probe below decides */ }
      try { gitExec('git', ['cat-file', '-e', `${pin.sha}^{commit}`], { stdio: ['ignore', 'ignore', 'pipe'] }); }
      catch (e) { throw new Error(`pinned head ${pin.sha.slice(0, 9)} is not fetchable: ${firstLine(e)}`); }
      const sig = computeNetDiffSignals({ exec: gitExec, rev: pin.sha, baseRev: facts.manifest?.live?.base ?? null, fetchExtraRefs: [] });
      if (!sig.scored || sig.netDiffText?.rev !== pin.sha) {
        facts.netSignals = { scored: false, error: `net diff not computed at the pinned head ${pin.sha.slice(0, 9)} (${sig.netDiffText?.rev ? `resolved ${sig.netDiffText.rev}` : sig.netDiffText?.reason || 'unscored'})` };
      } else facts.netSignals = sig;
    } catch (e) { facts.netSignals = { scored: false, error: firstLine(e) }; }
  }

  // The pinned change list for the human-only workflow-edit rule (`workflowEditFact`): git at the judged sha,
  // `--no-renames`, the same reader the enqueue refusal uses. Unpinned or unreadable → the rule fails closed.
  facts.gatePaths = pin.error ? { error: `head not pinned: ${pin.error}` }
    : readPinnedChangedFiles({ headSha: pin.sha, base: defaultBranch || 'main', cwd, exec });

  // Review acceptance evidence (comments + markers), read exactly as the drain reads it, but its live-diff read
  // is pinned to the judged sha and its own head read must agree with the pin (else it describes another commit).
  if ((pr.labels || []).some((l) => (l?.name ?? l) === 'review:accepted')) {
    if (pin.error) facts.acceptance = { error: `head not pinned: ${pin.error}` };
    else {
      try {
        const acc = readDrainAcceptance({ pr: num, repo, cwd, local: true, exec: (c, a, o) => exec(c, a, { cwd, ...o }),
          netDiff: (o) => { const t = computeNetDiffText({ ...o, rev: pin.sha, fetchExtraRefs: [] }); return t?.rev === pin.sha ? t : { ...t, scored: false }; } });
        facts.acceptance = acc?.headSha === pin.sha ? acc : { error: `acceptance read saw head ${String(acc?.headSha).slice(0, 9)}, not the pinned ${pin.sha.slice(0, 9)}` };
      } catch (e) { facts.acceptance = { error: firstLine(e) }; }
    }
  }

  // Body history: every earlier body version (proven full bodies — bodyHistoryOf) is a candidate manifest baseline.
  try {
    const [owner, name] = repo.split('/');
    const d = ghJson(['api', 'graphql', '-f', `query=${BODY_HISTORY_QUERY}`, '-f', `owner=${owner}`, '-f', `name=${name}`, '-F', `pr=${num}`], exec);
    facts.bodyHistory = bodyHistoryOf(pr.body || '', d?.data?.repository?.pullRequest?.userContentEdits);
  } catch (e) { facts.bodyHistory = { error: firstLine(e) }; }

  // Duplicate ids on main (the checkout this script runs from) and, for a merge group, the group's tree.
  const scan = (dir) => (existsSync(dir) ? findDuplicateIds(dir) : null);
  const mainDup = scan(join(cwd, 'backlog'));
  if (mainDup === null) facts.duplicateIds = { error: `no backlog dir at ${cwd}` };
  else if (groupDuplicateIds && !Array.isArray(groupDuplicateIds)) facts.duplicateIds = { error: `group tree scan: ${groupDuplicateIds.error || 'unreadable'}` };
  else facts.duplicateIds = { main: mainDup, ...(groupDuplicateIds ? { group: groupDuplicateIds } : {}) };

  // Red-main: main's OWN CI status (the source of truth) combined with the shared MANUAL freeze (xyd06qo), both read
  // once per run by the caller. Either missing or unreadable → `{source:null}` / `{error}` → the evaluator fails closed.
  facts.redMain = redMain ? combineRedMain(redMain, mainCi, pr) : { source: null };
  // Enqueue clearance (drain-stamped) is not wired yet → manifest couples/blockedBy fail closed in the evaluator.
  facts.enqueueClearance = null;
  return facts;
}

function parseArgs(argv) {
  const f = {};
  for (const a of argv) {
    if (!a.startsWith('--')) continue;
    const i = a.indexOf('=');
    if (i === -1) f[a.slice(2)] = true; else f[a.slice(2, i)] = a.slice(i + 1);
  }
  return f;
}

/**
 * The PR numbers in a merge group AND whether that list is provably complete (`groupMembership`). The queue API is
 * supplemental (it can only add PRs); the first-parent history is the cross-check — it must be readable and every
 * commit in it must map to a PR, else `complete` is false and BOTH callers (`--list-group`, the group verdict)
 * fail closed: a partial list would let the unlisted PRs merge unevaluated.
 * `heads` maps each PR to its exact sha inside the group: the second parent of its first-parent queue merge
 * commit. A PR with no such commit (a squash/rebase commit, two commits naming it) gets no entry, and the gatherer
 * then fails that PR closed rather than judging its branch name.
 * @returns {{nums:number[], complete:boolean, reasons:string[], heads:Record<number,string>}}
 */
export function readGroupPrs({ repo, headSha, baseSha, headRef, cwd, base = 'main', exec = execFileSync }) {
  let entries = [];
  let commits = [];
  let commitsRead = true;
  try {
    const [owner, name] = repo.split('/');
    entries = ghJson(['api', 'graphql', '-f', `query=${QUEUE_QUERY}`, '-f', `owner=${owner}`, '-f', `name=${name}`, '-f', `b=${base}`], exec)?.data?.repository?.mergeQueue?.entries?.nodes || [];
  } catch { /* supplemental: it can only add PRs; the history cross-check below is what proves completeness */ }
  try {
    // --first-parent: only the queue's own per-PR commits, never a PR's internal commits (whose "(#NNN)" subjects
    // name backlog items, not PRs).
    commits = String(exec('git', ['log', '--first-parent', '--format=%H%x09%P%x09%s', `${baseSha}..${headSha}`], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }))
      .split('\n').filter(Boolean).map((line) => {
        const [sha, parents, ...rest] = line.split('\t');
        return { sha, parents: String(parents || '').split(' ').filter(Boolean), subject: rest.join('\t') };
      });
  } catch { commitsRead = false; }
  if (commitsRead) {
    // Stacked per-entry groups use the previous entry's group commit as base_sha; only entries in this range belong.
    const groupShas = new Set(commits.map((c) => c.sha));
    entries = entries.filter((entry) => groupShas.has(entry?.headCommit?.oid));
  }
  // A commit whose subject names no PR (squash/rebase merge, a hand-made commit) is resolved through the
  // commit→PR API; anything still unmapped makes the group incomplete.
  const resolved = {};
  for (const c of commits) {
    if (prNumberOfSubject(c.subject)) continue;
    try { resolved[c.sha] = (ghJson(['api', `repos/${repo}/commits/${c.sha}/pulls`], exec) || []).map((p) => Number(p?.number)).filter((x) => Number.isInteger(x) && x > 0); }
    catch { resolved[c.sha] = []; }
  }
  return { ...groupMembership({ headRef, headSha, entries, commits, commitsRead, resolved }), heads: groupHeadsOf(commits) };
}

/** PR number → its exact head sha in the group (second parent of its queue merge commit); ambiguous → omitted. Pure. */
export function groupHeadsOf(commits = []) {
  const heads = {};
  const seen = new Set();
  for (const c of commits || []) {
    const n = prNumberOfSubject(c?.subject);
    if (!n) continue;
    const second = Array.isArray(c?.parents) && c.parents.length === 2 ? c.parents[1] : null;
    if (seen.has(n) || !SHA_RE.test(String(second))) { delete heads[n]; seen.add(n); continue; }
    seen.add(n);
    heads[n] = second;
  }
  return heads;
}

/**
 * The shared red-main freeze for this run (xyd06qo): read ONCE, from the run's checkout, off the branch the policy
 * cascade names — the same knob the writer (`red-main-remediation.mjs`) publishes to. Never throws (unreadable is
 * `{source, error}`, which the evaluator fails closed on).
 */
export function readRedMainFact({ cwd, policy, read = readSharedFreeze }) {
  return read({ board: cwd, branch: policy.redMainFreezeBranch });
}

/** Single log line even for injected/untrusted source, reason or read errors. */
export function formatRedMainFreeze(redMain) {
  return `red-main freeze (${flatText(redMain.source)}): ${redMain.error ? `UNREADABLE — ${flatText(redMain.error)}` : redMain.frozen ? `FROZEN — ${flatText(redMain.reason)}` : 'clear'}\n`;
}

/**
 * MAIN'S OWN CI STATUS, read straight from GitHub (operator ruling 2026-10-11, PR 4715): main's CI workflow runs on
 * the default branch, judged by the same pure rule the red-main owner uses (`mainRedState`). A freeze publisher that
 * keeps failing can then never hide a red main. Unreadable, or no finished run to judge, is `{source, error}`
 * (fail closed). Bounded (timeout + maxBuffer). Never throws.
 * @returns {{source:string, red?:boolean, firstRedSha?:string|null, error?:string}}
 */
export function readMainCiFact({ repo, defaultBranch = 'main', exec = execFileSync, workflow = MAIN_CI_RED_DEFAULTS.mainCiRedWorkflow }) {
  const source = `${workflow}@${defaultBranch}`;
  const { runs, error } = readMainCiRuns({ repo, defaultBranch, exec, workflow });
  if (error) return { source, error };
  const st = mainRedState(runs);
  if (st.status === 'unknown') return { source, error: `main CI status unknown (${st.reason})` };
  return { source, red: st.status === 'red', firstRedSha: st.firstRed?.sha || null, redShas: st.status === 'red' ? (st.redShas || []).filter(Boolean) : [] };
}

/**
 * The drain's "only the main-fix PR lands" while main is red (`decideRedMainHold`, the `main-fix` queue class): the
 * red-main owner's branch (`mainCiRedOwnerBranchPrefix` + the red commit's 9-char sha), from this repo, opened by the
 * conveyor, AND naming a commit of the CURRENT red window (`redShas`) — a stale fix branch from an earlier red does
 * not pass. Pure.
 */
export function isMainFixPr(pr, redShas = []) {
  const prefix = MAIN_CI_RED_DEFAULTS.mainCiRedOwnerBranchPrefix;
  const ref = String(pr?.headRefName ?? '');
  if (!pr || pr.isCrossRepository !== false || !ref.startsWith(prefix) || !isTrustedPrAuthor(pr)) return false;
  const sha9 = ref.slice(prefix.length).toLowerCase();
  return /^[0-9a-f]{9}$/.test(sha9) && redShas.some((s) => String(s).toLowerCase().startsWith(sha9));
}

/**
 * The red-main fact the evaluator judges: main's CI status is the authority; the shared freeze carries only MANUAL
 * freezes, which hold every PR. Anything unreadable is `{error}` (fail closed). Pure.
 */
export function combineRedMain(freeze, mainCi, pr = null) {
  const source = [freeze?.source, mainCi?.source].filter(Boolean).map(v => flatText(v)).join(' + ');
  if (freeze?.error) return { source, error: flatText(freeze.error) };
  if (!mainCi) return { source, error: 'main CI status not read' };
  if (mainCi.error) return { source, error: flatText(mainCi.error) };
  // A MANUAL freeze holds every PR. An automatic one (never published by this writer, but an old or foreign doc may say
  // so) counts as a red main: it holds every PR except the current main-fix PR, the same as main CI red below.
  if (freeze?.frozen && freeze.kind !== 'auto') return { source, frozen: true, reason: `manual freeze: ${flatText(freeze.reason || 'active')}`, publishedAt: freeze.publishedAt == null ? null : flatText(freeze.publishedAt) };
  if (freeze?.frozen && !isMainFixPr(pr, mainCi.redShas)) return { source, frozen: true, reason: `automatic red-main freeze: ${flatText(freeze.reason || 'active')}`, publishedAt: freeze.publishedAt == null ? null : flatText(freeze.publishedAt) };
  const sha = mainCi.firstRedSha ? ` since ${String(mainCi.firstRedSha).slice(0, 9)}` : '';
  if (mainCi.red && !isMainFixPr(pr, mainCi.redShas)) return { source, frozen: true, reason: `main CI red${sha}`, publishedAt: freeze?.publishedAt == null ? null : flatText(freeze.publishedAt) };
  return { source: mainCi.red ? `${source} (main CI red${sha}; main-fix PR exempt)` : source, frozen: false, reason: null, publishedAt: freeze?.publishedAt == null ? null : flatText(freeze.publishedAt) };
}

/**
 * The red-main sources RE-READ right before the verdict (PR 4715 review): fact-gathering between the first reads and
 * the verdict is slow, so a freeze published, or main turning red, meanwhile must still hold this run. A PASS survives
 * only when the second freeze read is readable, not frozen and the same document as the first, and main's CI is
 * readable and not red (unless every PR judged is the main-fix PR: `exempt`). Anything else holds (fail closed). Pure.
 */
export function applyFreezeRecheck(verdict, first, recheck, { mainCi = undefined, mainCiRecheck = undefined, exempt = false } = {}) {
  if (!verdict.ok) return verdict;
  let why = !recheck || recheck.error ? `red-main freeze unreadable at verdict time: ${flatText(recheck?.error || 'not read')}`
    // Same rule as combineRedMain: an automatic freeze spares a run made only of current main-fix PRs; a manual one never.
    : recheck.frozen && (recheck.kind !== 'auto' || !exempt) ? `main went RED during this run (freeze: ${flatText(recheck.reason || 'active')})`
      : (first?.frozen !== recheck.frozen || (first?.publishedAt ?? null) !== (recheck.publishedAt ?? null)) ? 'red-main freeze changed during this run'
        : null;
  if (!why && mainCi !== undefined) {
    why = !mainCiRecheck || mainCiRecheck.error ? `main CI unreadable at verdict time: ${mainCiRecheck?.error || 'not read'}`
      : mainCiRecheck.red && !exempt ? `main CI went RED during this run${mainCiRecheck.firstRedSha ? ` (since ${String(mainCiRecheck.firstRedSha).slice(0, 9)})` : ''}`
        : null;
  }
  return why ? { ...verdict, ok: false, reason: `${why} — fail closed; ${verdict.reason}` } : verdict;
}

/**
 * The event the verdict is for, read off the invocation and the runner's own event (never off the configured
 * strategy): `--merge-group`, or Actions' `GITHUB_EVENT_NAME=merge_group` even when the flags say `--pr`, is a
 * queue merge. `'pull_request'` needs POSITIVE proof — the runner reporting exactly `pull_request` — because it is
 * the only event where `evaluatePrGates` may hand a gate to the drain. An absent or unrecognised runner event (a
 * local run, workflow_dispatch, odd casing, a future event name) is `null`: every gate is evaluated, none skipped.
 */
export function mergeEventOfFlags(f, env = process.env) {
  if (f?.['merge-group'] || env?.GITHUB_EVENT_NAME === 'merge_group') return 'merge_group';
  // `pull_request_target` is how merge-gate.yml runs for a PR (the YAML comes from main): same PR-leg semantics.
  return env?.GITHUB_EVENT_NAME === 'pull_request' || env?.GITHUB_EVENT_NAME === 'pull_request_target' ? 'pull_request' : null;
}

async function main() {
  const f = parseArgs(process.argv.slice(2));
  const repo = typeof f.repo === 'string' ? f.repo : process.env.GITHUB_REPOSITORY;
  const cwd = resolve(typeof f.cwd === 'string' ? f.cwd : process.cwd());
  if (f['print-ruleset']) {
    const p = loadMergeDeliveryPolicy({ toolSettings: readSettings(), knownGates: GATE_IDS });
    writeAllSync(1, `${JSON.stringify(rulesetSuggestion(p), null, 2)}\n`); process.exit(0);
  }
  if (!repo) { process.stderr.write('merge-gate-check: --repo=<owner/name> required\n'); process.exit(3); }
  const policy = loadMergeDeliveryPolicy({ toolSettings: readSettings(), knownGates: GATE_IDS });
  process.stderr.write(`${formatMergeDeliverySourcesLine(policy)}\n`);

  let defaultBranch = null;
  try { defaultBranch = ghJson(['repo', 'view', repo, '--json', 'defaultBranchRef'], execFileSync)?.defaultBranchRef?.name || null; } catch { /* fail closed per gate */ }

  let nums;
  let groupDup = null;
  let membership = null;
  if (f['merge-group']) {
    membership = readGroupPrs({ repo, headSha: f['head-sha'], baseSha: f['base-sha'], headRef: f['head-ref'] || '', cwd, base: defaultBranch || 'main' });
    nums = membership.nums;
    if (f['list-group']) {
      // An incomplete list is refused outright (no numbers printed): a caller must never act on part of a group.
      if (!membership.complete) { process.stderr.write(`merge-gate-check: merge group membership incomplete — ${membership.reasons.join('; ')}\n`); process.exit(1); }
      writeAllSync(1, nums.map((x) => `${x}\n`).join('')); process.exit(nums.length ? 0 : 1);
    }
    if (typeof f['group-tree'] === 'string') {
      const d = join(resolve(f['group-tree']), 'backlog');
      groupDup = existsSync(d) ? findDuplicateIds(d) : { error: `group tree has no backlog dir (${d})` };
    }
    // Without --group-tree, evaluatePrGates fails duplicate-id-on-main closed for every PR on this merge_group run.
  } else {
    nums = String(f.pr || '').split(',').map((x) => Number(x.trim())).filter((x) => Number.isInteger(x) && x > 0);
    if (!nums.length) { process.stderr.write('merge-gate-check: --pr=<n>[,<n>…] or --merge-group required\n'); process.exit(3); }
  }

  const blockOnCodeQL = loadDrainGateSettings().drainBlocksOnCodeQL;
  // One read of the shared red-main freeze for the whole run (xyd06qo); branch name from the same policy cascade.
  const redMain = readRedMainFact({ cwd, policy });
  process.stderr.write(formatRedMainFreeze(redMain));
  // Main's OWN CI status — the authority for "is main red" (operator ruling 2026-10-11); the freeze above is manual only.
  const mainCi = readMainCiFact({ repo, defaultBranch: defaultBranch || 'main' });
  process.stderr.write(`main CI (${mainCi.source}): ${mainCi.error ? `UNREADABLE — ${mainCi.error}` : mainCi.red ? `RED since ${String(mainCi.firstRedSha || '?').slice(0, 9)}` : 'green'}\n`);
  const ledgerConfig = readLedgerConfig();
  const expectHead = typeof f['expect-head'] === 'string' && f['expect-head'] ? f['expect-head'] : null;
  if (expectHead && nums.length !== 1) { process.stderr.write('merge-gate-check: --expect-head pins exactly one --pr\n'); process.exit(3); }
  const pinOf = (num) => (f['merge-group'] ? { expectedHeadSha: membership?.heads?.[num] ?? null, requireExpectedHead: true } : { expectedHeadSha: expectHead });
  const factsOf = nums.map((num) => gatherPrFacts({ repo, num, cwd, defaultBranch, groupDuplicateIds: groupDup, ledgerConfig, redMain, mainCi, ...pinOf(num) }));
  const mergeEvent = mergeEventOfFlags(f);
  const setting = loadMergeGateHoldSetting({ key: 'prEventCandidacyHoldsPass' });
  const redTeamInQueue = loadRedTeamInQueue();
  process.stderr.write(`merge-gate · mergeGate.redTeamInQueue=${redTeamInQueue.value} (source: ${redTeamInQueue.source})\n`);
  const prs = factsOf.map((facts) => deferCandidacyHoldsOnPrEvent(
    evaluatePrGates(facts, { policy, blockOnCodeQL, mergeEvent, redTeamInQueue }), { mergeEvent, setting }));
  const wfCheck = verifyRunningWorkflow({ cwd, defaultBranch: defaultBranch || 'main' });
  process.stderr.write(`merge-gate: workflow self-check — ${wfCheck.ok ? 'ok' : 'FAIL'}: ${wfCheck.reason}\n`);
  const base = f['merge-group'] ? evaluateGroup(prs, membership) : { ok: prs.every((p) => p.ok), reason: prs.every((p) => p.ok) ? 'all pass' : 'held', prs };
  const preRecheck = wfCheck.ok ? base : { ...base, ok: false, reason: `workflow self-check failed — fail closed: ${wfCheck.reason}; ${base.reason}` };
  // Re-read both red-main sources last: the facts above can take minutes, and a freeze published (or main turning
  // red) meanwhile must still hold. Only a run made entirely of main-fix PRs may pass a red main.
  const mainCiRecheck = preRecheck.ok ? readMainCiFact({ repo, defaultBranch: defaultBranch || 'main' }) : null;
  const verdict = preRecheck.ok
    ? applyFreezeRecheck(preRecheck, redMain, readRedMainFact({ cwd, policy }), {
      mainCi, mainCiRecheck, exempt: factsOf.length > 0 && factsOf.every((x) => isMainFixPr(x.pr, mainCiRecheck?.redShas || [])) })
    : preRecheck;
  if (f.json) writeAllSync(1, `${JSON.stringify({ ok: verdict.ok, reason: verdict.reason, workflowCheck: wfCheck, policy, prs }, null, 2)}\n`);
  else {
    for (const p of prs) writeAllSync(1, `${formatPrResult(p)}\n`);
    writeAllSync(1, `merge-gate: ${verdict.ok ? 'PASS' : 'HOLD'} — ${verdict.reason}\n`);
  }
  process.exit(verdict.ok ? 0 : 1);
}

const IS_CLI = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (IS_CLI) main().catch((e) => { process.stderr.write(`merge-gate-check ✗ ${e?.stack || e}\n`); process.exit(1); });
