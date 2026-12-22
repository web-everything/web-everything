/**
 * @file scripts/lib/review-label-provider.mjs
 * @description THE PROVIDER PORT for the review-label arc (#x8xf5rl) — the four operations
 *   `we:scripts/review-set-label.mjs` needs from a forge, behind one injectable seam.
 *
 * WHY THIS EXISTS, AND IT IS NOT "we might add GitLab". `review-set-label.mjs` reached GitHub through five
 * hardcoded `execFileSync('gh', …)` calls, and its 1787-line test file covers only PURE functions
 * (`decideSetLabel`, `presentRemoveLabels`, `buildVerdictComment`) because there was nothing to inject through.
 * So the WRITE ARC had no test at all — including the branch that file's own #2964 block calls "the safety
 * property": comment-first UNLESS `review:accepted` is already live, because an orphan LABEL makes
 * `acceptanceCoversHead` fail OPEN and the drain then merges with the #2409 staleness gate disarmed. That was
 * the most consequential untested line in the review path, and a seam is what makes it assertable.
 *
 * THE SHAPE IS FITTED TO THIS CALLER, NOT DECLARED FORGE-AGNOSTIC. One implementation never validates an
 * abstraction. If a second forge ever arrives this port is a far better starting point than five scattered
 * subprocess calls — and it should be expected to CHANGE shape then, not treated as already correct. Nothing
 * here claims otherwise.
 *
 * WHAT DELIBERATELY DID NOT MOVE BEHIND THE PORT: independence (#2844), the `reviewed-sha` / `reviewed-diff` /
 * `reviewed-contribution` markers, `decideSetLabel`, the #2964 ordering, and the verdict-ledger append. They are
 * DECISIONS, and they stay above the seam — which is the whole point. The port carries forge mechanics only.
 *
 * SYNCHRONOUS BY CONTRACT. Every operation here PERFORMS the work and reports its real outcome. A deferred
 * transport (stage a request, let CI run the adapter later) must NOT implement this port: it could only ever
 * answer "requested", and both available lies are known failures — reporting success on a write that never
 * landed wedges the run, reporting failure on one that did double-posts a durable comment. Deferral wraps a
 * provider call; it does not pretend to be one.
 *
 * IMPURE by construction in `createGhProvider`; the module itself is pure.
 *
 * DEFAULT `exec` IS THROTTLED (#3621) — `we:scripts/lib/gh-throttle.mjs#runGhSync`, a byte-for-byte transparent
 * `execFileSync('gh', args, opts)` replacement that gates every call through a host-wide concurrency semaphore
 * and retries a rate-limit-shaped failure with bounded backoff. This is the SAME `(args, opts) => …` shape the
 * inline call above had, so nothing about this adapter's return/throw contract changes — only the safety
 * margin under GitHub's secondary (burst) rate limit does. Every caller of `createGhProvider()` with no `exec`
 * override (`we:scripts/conveyor/parked-pr-conflict-watch.mjs`, `review-round-tag.mjs`, `review-status-tag.mjs`
 * — all three run every conveyor-runner tick) gets this for free.
 */

import { unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runGhSync } from './gh-throttle.mjs';
import { REVIEW_LABELS } from './review-labels.mjs';

/**
 * Finish the labels after a caller has proven and durably recorded an acceptance carry.
 * The caller owns the proof, record and retry boundary; the accepted-label write stays in this port.
 */
export function finishRecordedAcceptanceLabels({ provider, repo, pr, currentLabels }) {
  const accepted = currentLabels.some((label) => (typeof label === 'string' ? label : label?.name) === REVIEW_LABELS.accepted);
  provider.setLabels(repo, pr, { add: accepted ? undefined : REVIEW_LABELS.accepted, remove: [REVIEW_LABELS.pending] });
}

// GitHub rejects longer label descriptions with HTTP 422:
// "description is too long (maximum is 100 characters)".
export const GITHUB_LABEL_DESCRIPTION_MAX = 100;

export function clampLabelDescription(s) {
  if (typeof s !== 'string') return '';
  if (s.length <= GITHUB_LABEL_DESCRIPTION_MAX) return s;
  return s.slice(0, GITHUB_LABEL_DESCRIPTION_MAX - 1).trimEnd() + '…';
}

/** The `--json` fields the label arc reads about a PR. Named once so a second adapter supplies the same shape
 *  rather than guessing at it, and so a stub in a test cannot drift from what the real one returns. */
export const PR_STATE_FIELDS = Object.freeze(['labels', 'headRefOid', 'headRefName', 'baseRefName', 'state', 'body', 'createdAt', 'title', 'comments', 'isDraft']);
// `isDraft` (#xe8y12n) rides the SAME call: the missing-only re-arm re-reads it at the pre-write boundary so a
// PR converted to draft after the caller's observation never receives `review:pending`.
// `title` supplies delegation trial descriptions on this same call, with no extra hop.
// `createdAt` (#3067) rides the SAME call — one more json field, no extra hop, the pattern #2844 used for
// `body` and #2953 for `state`. It is what turns a MISSING `authored-by-actor` stamp from an assumption into a
// checkable comparison: a PR opened after `STAMP_REGIME_START` and now lacking a stamp had one STRIPPED, while
// an older one simply never had it. Without this field `decideClearerIndependence` cannot tell the two apart
// and tolerates both as `unknown-author` — the tolerance #3067 exists to bound.
// `comments` (#x9krtkb) rides the SAME call too, for the ONE target that needs to read them back: `restamp`
// must know whether the acceptance it is carrying across a drain-authored rebase was a HUMAN clearance
// (`parseLatestHumanClearedSha` in `we:scripts/lib/review-escalation.mjs`), and there is no seam to fetch them
// separately from the pure decider below. Before this the restamp path had NO visibility into the PR's own
// comments at all — it could not have carried the `cleared-human` marker forward even if it tried. Every OTHER
// target ignores the field; one more json key on an existing `gh pr view` call costs nothing extra callers pay.

/**
 * The argv a `gh` adapter runs for each operation. PURE, and exported SEPARATELY from the adapter so a test can
 * assert the command is byte-identical to what this file executed before the port existed — a refactor of a
 * merge-safety path must be provably argv-preserving, not merely "looks right".
 */
export const GH_ARGV = Object.freeze({
  readPostingIdentity: () => ['api', 'user'],
  readPrState: (repo, pr) => ['pr', 'view', String(pr), '--repo', repo, '--json', PR_STATE_FIELDS.join(',')],
  readLabels: (repo, pr) => ['pr', 'view', String(pr), '--repo', repo, '--json', 'labels'],
  // The removals are INTERSECTED with the PR's live labels by `presentRemoveLabels` before they reach here —
  // `gh pr edit --remove-label` errors on a label the PR does not carry, so passing an absent one is a failure,
  // not a no-op. The port does not re-derive that; it is a decision and it stays above the seam.
  // `add` is OPTIONAL (#2026-09-01, `we:scripts/conveyor/review-status-tag.mjs`'s own caller): a purely
  // informative label can go from "something to show" to "nothing live" with no replacement, and `gh pr edit`
  // has no way to add nothing — omitting `--add-label` entirely, rather than passing a falsy value through, is
  // the only remove-only shape `gh` accepts. Every EXISTING caller always supplies a real `add` (a verdict
  // transition never adds nothing), so this is additive — the byte-identical two-arg shape above is unchanged.
  setLabels: (repo, pr, { add, remove = [] }) => {
    const argv = ['pr', 'edit', String(pr), '--repo', repo];
    if (add) argv.push('--add-label', add);
    for (const rm of remove) { argv.push('--remove-label', rm); }
    return argv;
  },
  // `--body-file`, never `--body`: the verdict body carries newlines and emoji, and shell-quoting them is the
  // kind of thing that works until one comment does not.
  postComment: (repo, pr, bodyFile) => ['pr', 'comment', String(pr), '--repo', repo, '--body-file', bodyFile],
  // Replace one issue comment's body by its GraphQL node id (the `id` the complete comment reader returns). The body is
  // read from a file (`-F body=@…`), for the same reason as `postComment`.
  editComment: (commentId, bodyFile) => ['api', 'graphql',
    '-f', 'query=mutation($id: ID!, $body: String!) { updateIssueComment(input: {id: $id, body: $body}) { issueComment { id } } }',
    '-f', `id=${commentId}`, '-F', `body=@${bodyFile}`],
  currentRepo: () => ['repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner'],
  // `--force` makes this CREATE-OR-UPDATE, never an error on an already-existing label — the only shape that
  // is safe to call unconditionally before every `setLabels`. `gh pr edit --add-label` REFUSES a label that
  // does not exist in the repo yet ("'X' not found"), unlike `we:scripts/review-set-label.mjs`'s own small,
  // long-lived FIXED label set (created once, years ago) — an open-ended label family like
  // `we:scripts/conveyor/review-round-tag.mjs`'s `review-round:<N>` mints a brand new name on its very first
  // use at every N, so ensuring existence has to be part of applying it, not a one-time setup step.
  ensureLabel: (repo, name, { color = 'ededed', description = '' } = {}) =>
    ['label', 'create', name, '--repo', repo, '--color', color, '--description', clampLabelDescription(description), '--force'],
  // The PR's changed files, NET versus its base (#4034 follow-up, card 4034b) — read-only, used ONLY to stamp
  // `changedFiles` on a delegation-trial row before it is written; never to gate or edit anything about the PR
  // itself. `--method GET` IS LOAD-BEARING, not decoration: `gh api` silently switches to `POST` once an `-f`/
  // `-F` parameter is present, and `pulls/{n}/files` has no `POST` handler — every call then 404s. Same shape,
  // same gotcha, as `we:scripts/conveyor/parked-pr-conflict-watch.mjs#defaultListPrFiles` (confirmed live
  // 2026-09-23 against real PR #2514) — duplicated here rather than imported, because that file is a heavy
  // conveyor daemon module (`rebase-drop-manifest.mjs`, `queue-scope.mjs`, `stand-down.mjs`, …) this port's own
  // caller (`review-set-label.mjs`) already goes out of its way NOT to pull in transitively (per that same
  // file's documented reason for avoiding `reconcile-core.mjs#assessLiveness` — a heavy load-time import chain
  // is exactly the hazard both sides are keeping out of each other's graph).
  // One JSON string per line (`tojson`): a path holding a newline or padding stays ONE exact path (the card-only pending drop).
  readPrFileMetadata: (repo, pr) => ['api', '--method', 'GET', `repos/${repo}/pulls/${pr}`,
    '--jq', '{state, head: {sha: .head.sha}, changed_files, base: {ref: .base.ref, sha: .base.sha, repo: {full_name: .base.repo.full_name, default_branch: .base.repo.default_branch}}}'],
  readPrFileRowsJson: (repo, pr) => ['api', '--paginate', '--method', 'GET', '-F', 'per_page=100', `repos/${repo}/pulls/${pr}/files`,
    '--jq', '.[] | {filename, previous_filename} | tojson'],
  readPrFilesJson: (repo, pr) => ['api', '--paginate', '--method', 'GET', '-F', 'per_page=100', `repos/${repo}/pulls/${pr}/files`, '--jq', '.[] | (.filename, (.previous_filename // empty)) | tojson'],
  readPrFiles: (repo, pr) => ['api', '--paginate', '--method', 'GET', '-F', 'per_page=100', `repos/${repo}/pulls/${pr}/files`, '--jq', '.[] | .filename, (.previous_filename // empty)'],
  // The PR's formal reviews (PR #4631 round 3): `gh pr view --json comments` never returns them, so a "Request changes"
  // review was invisible to the carry rule. A dedicated paginated read (not a `readPrState` field, which would change
  // that argv for every caller and cannot be shown to page); one JSON object per line so `--paginate` pages
  // concatenate, `--method GET` for the same reason as `readPrFiles`.
  readPrReviews: (repo, pr) => ['api', '--paginate', '--method', 'GET', '-F', 'per_page=100', `repos/${repo}/pulls/${pr}/reviews`,
    '--jq', '.[] | {state, submitted_at, user: {login: .user.login}}'],
  // The COMPLETE comment thread, in the shape `gh pr view --json comments` returns (`author.login`, `body`, `createdAt`).
  // `gh pr view --json comments` stops at one page (100): on a long thread a hold or the clear-human past comment 100 is
  // invisible, which the carry rule must never read as "nothing stands against it" (PR #4631 round 3, truncated-read row).
  readComments: (repo, pr) => ['api', '--paginate', '--method', 'GET', '-F', 'per_page=100', `repos/${repo}/issues/${pr}/comments`,
    // `id` is the node id (what GitHub's edit-history read returns): grant readers bind a grant to it (PR #5758). `url`
    // rides along so a reader that links a comment never builds an anchor from the node id (review-pr-io's sources).
    '--jq', '.[] | {id: .node_id, url: .html_url, author: {login: .user.login}, body, createdAt: .created_at}'],
  // Independently prove that the paginated REST read contains the entire issue-comment thread.
  readCommentsTotalCount: (repo, pr) => {
    const match = typeof repo === 'string' && /^([A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)\/([A-Za-z0-9_.-]+)$/.exec(repo);
    if (!match || match[0] !== repo || ['.', '..'].includes(match[2])) {
      throw new Error('comment count requires an explicit valid owner/repo repository');
    }
    const [, owner, name] = match;
    return ['api', 'graphql', '-f', 'query=query($owner:String!,$name:String!,$n:Int!){repository(owner:$owner,name:$name){pullRequest(number:$n){comments{totalCount}}}}',
      '-f', `owner=${owner}`, '-f', `name=${name}`, '-F', `n=${pr}`];
  },
});

/** `gh pr view --json comments` returns at most this many comments; a thread this long may be truncated. */
export const PR_COMMENTS_PAGE_SIZE = 100;

/** Parse `gh api --paginate --jq '.[] | {...}'` output (one JSON object per line). Throws on a malformed line. */
export function parseJsonLines(out) {
  return String(out || '').split('\n').map((s) => s.trim()).filter(Boolean).map((l) => JSON.parse(l));
}

/** Shared proof for both readers: count, unique node ids, string bodies and author logins must all be present. */
export function assertCompletePrComments(comments, response) {
  const totalCount = response?.data?.repository?.pullRequest?.comments?.totalCount;
  if ((response?.errors !== undefined && (!Array.isArray(response.errors) || response.errors.length > 0))
    || !Number.isSafeInteger(totalCount) || totalCount < 0 || !Array.isArray(comments)
    || comments.length !== totalCount) {
    throw new Error('complete comments read did not match a valid GraphQL totalCount');
  }
  const ids = new Set();
  for (const comment of comments) {
    if (typeof comment?.id !== 'string' || !comment.id.trim() || ids.has(comment.id)) {
      throw new Error('complete comments read requires present and unique comment node ids');
    }
    if (typeof comment.body !== 'string') {
      throw new Error('complete comments read requires a string body on every comment');
    }
    const login = comment.author?.login ?? comment.user?.login;
    if (typeof login !== 'string' || !login.trim()) {
      throw new Error('complete comments read requires a non-empty author login on every comment');
    }
    ids.add(comment.id);
  }
}

/**
 * The `gh` provider — the default, and byte-identical to what `review-set-label.mjs` executed inline before.
 *
 * `exec` is injectable so the ADAPTER itself is testable without `gh` on PATH; a test asserts the argv it builds.
 * That is a different seam from the port: this one proves the adapter is faithful, the port proves the caller's
 * ordering is right.
 *
 * @param {{exec?: Function, writeFile?: Function, removeFile?: Function, tmpDir?: string}} [o]
 */
export function createGhProvider({
  exec = (args, opts) => runGhSync(args, { encoding: 'utf8', ...opts }),
  writeFile = writeFileSync,
  removeFile = unlinkSync,
  tmpDir = tmpdir(),
} = {}) {
  return {
    name: 'gh',

    // Match postComment's repository-specific App selection, and disable the
    // personal-token read exception at both the outer throttle and nested shim.
    readPostingIdentity(repo) {
      return JSON.parse(exec(GH_ARGV.readPostingIdentity(), {
        maxBuffer: 1024 * 1024,
        env: { ...process.env, GH_REPO: repo, WE_GH_THROTTLE_PERSONAL_ROUTE: '0' },
        throttle: { personalRoute: false },
      }));
    },

    readPrState(repo, pr) {
      return JSON.parse(exec(GH_ARGV.readPrState(repo, pr), { maxBuffer: 64 * 1024 * 1024 }));
    },

    readLabels(repo, pr) {
      return JSON.parse(exec(GH_ARGV.readLabels(repo, pr), { maxBuffer: 64 * 1024 * 1024 })).labels || [];
    },

    setLabels(repo, pr, spec) {
      exec(GH_ARGV.setLabels(repo, pr, spec), { maxBuffer: 16 * 1024 * 1024 });
    },

    ensureLabel(repo, name, opts) {
      exec(GH_ARGV.ensureLabel(repo, name, opts), { maxBuffer: 16 * 1024 * 1024 });
    },

    // The temp file is written and removed HERE rather than by the caller: it is an artefact of this adapter's
    // `--body-file` mechanic, and a second adapter posting over an API would have no file at all. `finally` so a
    // failed post still cleans up — the body can be large and it is not the caller's litter to sweep.
    postComment(repo, pr, body) {
      const path = join(tmpDir, `review-label-${pr}-${process.pid}.md`);
      try {
        writeFile(path, body, 'utf8');
        exec(GH_ARGV.postComment(repo, pr, path), { maxBuffer: 16 * 1024 * 1024 });
      } finally {
        try { removeFile(path); } catch { /* best-effort cleanup */ }
      }
    },

    // `repo` names the thread for symmetry with `postComment`; the node id alone addresses the comment.
    editComment(_repo, commentId, body, { pr = 'comment' } = {}) {
      if (typeof commentId !== 'string' || !/^IC_[A-Za-z0-9_-]+$/.test(commentId)) throw new Error('invalid comment node id');
      const path = join(tmpDir, `review-label-${pr}-${process.pid}-edit.md`);
      try {
        writeFile(path, body, 'utf8');
        exec(GH_ARGV.editComment(commentId, path), { maxBuffer: 16 * 1024 * 1024 });
      } finally {
        try { removeFile(path); } catch { /* best-effort cleanup */ }
      }
    },

    /** NOT part of the port proper — it answers "which repo am I in", not "what about this PR". Kept on the
     *  adapter because it is the same `gh` arc, and it fires only when `--repo` was omitted. */
    currentRepo() {
      return exec(GH_ARGV.currentRepo(), { maxBuffer: 4 * 1024 * 1024 }).trim();
    },

    /** The PR's changed files, including both rename paths — real pagination up to GitHub's API cap. Read-only; see
     *  {@link GH_ARGV.readPrFiles} for why `--method GET` cannot be dropped. */
    readPrFiles(repo, pr, { exact = false } = {}) {
      // `exact` reads JSON-encoded lines and keeps each path byte-for-byte; any unparsable line throws (unreadable, never guessed).
      if (exact) return String(exec(GH_ARGV.readPrFilesJson(repo, pr), { maxBuffer: 64 * 1024 * 1024 }) || '').split('\n').filter(Boolean).map(line => {
        const path = JSON.parse(line);
        if (typeof path !== 'string') throw Error('unexpected PR file entry');
        return path;
      });
      const out = exec(GH_ARGV.readPrFiles(repo, pr), { maxBuffer: 64 * 1024 * 1024 });
      return String(out || '').split('\n').map((s) => s.trim()).filter(Boolean);
    },
    /** The PR's formal reviews, every page. Throws on a read miss (the caller treats that as unreadable, never as
     *  "no reviews"). */
    readPrReviews(repo, pr) {
      return parseJsonLines(exec(GH_ARGV.readPrReviews(repo, pr), { maxBuffer: 64 * 1024 * 1024 }));
    },

    /** Every page, verified against GraphQL totalCount and unique node ids. Throws on missing proof. */
    readComments(repo, pr) {
      const countArgv = GH_ARGV.readCommentsTotalCount(repo, pr);
      const comments = parseJsonLines(exec(GH_ARGV.readComments(repo, pr), { maxBuffer: 64 * 1024 * 1024 }));
      const response = JSON.parse(exec(countArgv, { maxBuffer: 64 * 1024 * 1024 }));
      assertCompletePrComments(comments, response);
      return comments;
    },
  };
}

/**
 * Decide the ORDER the two writes must land in. PURE, and extracted for one reason: this was the branch with no
 * test.
 *
 * NOT ALREADY ACCEPTED (the ordinary first accept, and every `changes` / `rearm` / `clear-human` bounce) →
 * COMMENT FIRST. An orphan comment is INERT — `parseReviewedSha` is only ever reached behind a live
 * `review:accepted` — whereas an orphan LABEL is not: `review:accepted` with no marker makes
 * `acceptanceCoversHead` fail OPEN, and the drain then merges with the #2409 staleness gate disarmed.
 *
 * ALREADY ACCEPTED (re-accept after a fix) → SWAP FIRST. Comment-first would post a marker naming the LIVE head
 * while the acceptance is already live, so a run whose swap then FAILED would have freshened the coverage of an
 * acceptance it never applied.
 *
 * Keyed on the LABEL, not on `to`: `buildComment` is caller-supplied, so this cannot know whether a given
 * caller's body stamps a marker, and assuming it might is the conservative direction.
 *
 * @param {{acceptanceAlreadyLive: boolean}} o
 * @returns {['comment','swap']|['swap','comment']}
 */
export function writeOrder({ acceptanceAlreadyLive } = {}) {
  return acceptanceAlreadyLive ? ['swap', 'comment'] : ['comment', 'swap'];
}
