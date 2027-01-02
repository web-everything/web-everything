#!/usr/bin/env node
/**
 * @file scripts/conveyor/reviews-owed.mjs
 * @description Lists the merged requests that still carry `after-merge-review:owed`, with their age. The label goes on
 *   before a merge without a review (we:scripts/lib/change-kind.mjs) and comes off when the review is done.
 *
 *   Usage: node scripts/conveyor/reviews-owed.mjs [--json] [--settle]
 *   Without `--settle` nothing is written. With it, the label comes off a listed request whose merged head a review
 *   accepted (`review:accepted`, no hold beside it, and a trusted reviewed-commit marker naming that head); it is then
 *   not listed as owed. It is safe to run again. It lives here because a merged request is no longer in the merge
 *   service's listings.
 *   Exit 0: none is older than two days. Exit 1: one is. Exit 2: a repository could not be read, so the list may be
 *   short.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { REVIEW_OWED_LABEL } from '../lib/change-kind.mjs';
import { CONSTELLATION_REPOS } from '../lib/constellation-repos.mjs';
import { REVIEW_HOLD_LABELS, REVIEW_LABELS, acceptanceCoversHead, hasReviewLabel, parseReviewedSha } from '../lib/review-escalation.mjs';
import { readCompletePrComments } from './pr-comments-complete.mjs';

export const OVERDUE_DAYS = 2;
const DAY_MS = 86_400_000;
const REPOS = Object.values(CONSTELLATION_REPOS).map((r) => r.slug);
const defaultGh = (args) => execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024 });

/** The closed requests with the label: REST and every page, not the search behind `pr list --label`. One list per page. */
const listArgs = (repo) => ['api', '--paginate', `repos/${repo}/issues?state=closed&labels=${encodeURIComponent(REVIEW_OWED_LABEL)}&per_page=100`,
  '--jq', '[.[]|select(.pull_request.merged_at)|{number,mergedAt:.pull_request.merged_at}]'];

/**
 * IO: takes the label off one merged request when a review accepted the head that merged. In doubt (a hold label, no
 * marker for that head, comments that are not all read, a read or a write that fails) the label stays. True only when it was taken off.
 */
function settleReview({ gh, repo, number }) {
  try {
    const read = () => JSON.parse(gh(['pr', 'view', String(number), '--repo', repo, '--json', 'headRefOid,labels']));
    const accepted = ({ labels }) => hasReviewLabel(labels, REVIEW_LABELS.accepted) && !REVIEW_HOLD_LABELS.some((label) => hasReviewLabel(labels, label));
    const request = read();
    if (!accepted(request)) return false;
    // Every page, and as many as GitHub counts: the newest marker of a long thread is on its last page.
    const comments = readCompletePrComments(number, { repo, gh: (args) => JSON.parse(gh(args)) });
    if (!acceptanceCoversHead({ acceptedSha: parseReviewedSha(comments), headSha: request.headRefOid }).covers) return false;
    // Read again right before the write: reading the comments takes time.
    const again = read();
    if (!accepted(again) || again.headRefOid !== request.headRefOid) return false;
    gh(['pr', 'edit', String(number), '--repo', repo, '--remove-label', REVIEW_OWED_LABEL]);
    return true;
  } catch { return false; }
}

/** IO: every repository is read; one that cannot be read, or whose list is cut off, is named in `unread`. */
export function readReviewsOwed({ gh = defaultGh, repos = REPOS, now = Date.now(), settle = false } = {}) {
  const owed = [], unread = [], settled = [];
  for (const repo of repos) {
    try {
      const rows = gh(listArgs(repo)).trimEnd().split('\n').flatMap((page) => {
        const list = JSON.parse(page);
        if (!Array.isArray(list)) throw new Error('unreadable page');
        return list;
      });
      const found = rows.map(({ number, mergedAt }) => {
        const ageDays = (now - Date.parse(mergedAt)) / DAY_MS;
        if (!Number.isInteger(number) || !Number.isFinite(ageDays)) throw new Error('unreadable row');
        return { repo, number, mergedAt, ageDays: Math.round(ageDays * 10) / 10, overdue: ageDays > OVERDUE_DAYS };
      });
      for (const row of found) (settle && settleReview({ gh, repo, number: row.number }) ? settled : owed).push(row);
    } catch { unread.push(repo); }
  }
  owed.sort((a, b) => Date.parse(a.mergedAt) - Date.parse(b.mergedAt));
  return { owed, unread, ...(settle ? { settled } : {}) };
}

export function runReviewsOwed(argv, options) {
  if (argv.some((a) => a !== '--json' && a !== '--settle')) return { code: 2, text: 'usage: reviews-owed.mjs [--json] [--settle]\n' };
  const { owed, unread, settled } = readReviewsOwed({ ...options, settle: argv.includes('--settle') });
  const code = unread.length ? 2 : owed.some((row) => row.overdue) ? 1 : 0;
  if (argv.includes('--json')) return { code, text: `${JSON.stringify({ owed, unread, settled })}\n` };
  const lines = owed.map((row) => `${row.repo}#${row.number} merged ${row.ageDays} days ago${row.overdue ? ' (overdue)' : ''}`);
  lines.push(...(settled ?? []).map((row) => `${row.repo}#${row.number} review accepted, label taken off`));
  lines.push(...unread.map((repo) => `could not read ${repo}`));
  if (!lines.length) lines.push('no review is owed');
  return { code, text: `${lines.join('\n')}\n` };
}

// Real paths on both sides, so a start through a link runs too.
if (process.argv[1] && existsSync(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const { code, text } = runReviewsOwed(process.argv.slice(2));
  process.stdout.write(text);
  process.exitCode = code;
}
