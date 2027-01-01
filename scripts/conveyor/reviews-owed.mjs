#!/usr/bin/env node
/**
 * @file scripts/conveyor/reviews-owed.mjs
 * @description Lists the merged requests that still carry `after-merge-review:owed`, with their age. The label goes on
 *   before a merge without a review (we:scripts/lib/change-kind.mjs) and comes off when the review is done.
 *
 *   Usage: node scripts/conveyor/reviews-owed.mjs [--json]
 *   Exit 0: none is older than two days. Exit 1: one is. Exit 2: a repository could not be read, so the list may be
 *   short.
 */
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { REVIEW_OWED_LABEL } from '../lib/change-kind.mjs';
import { CONSTELLATION_REPOS } from '../lib/constellation-repos.mjs';

export const OVERDUE_DAYS = 2;
const DAY_MS = 86_400_000;
const REPOS = Object.values(CONSTELLATION_REPOS).map((r) => r.slug);
const defaultGh = (args) => execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024 });

/** The closed requests with the label: REST and every page, not the search behind `pr list --label`. One list per page. */
const listArgs = (repo) => ['api', '--paginate', `repos/${repo}/issues?state=closed&labels=${encodeURIComponent(REVIEW_OWED_LABEL)}&per_page=100`,
  '--jq', '[.[]|select(.pull_request.merged_at)|{number,mergedAt:.pull_request.merged_at}]'];

/** IO: every repository is read; one that cannot be read, or whose list is cut off, is named in `unread`. */
export function readReviewsOwed({ gh = defaultGh, repos = REPOS, now = Date.now() } = {}) {
  const owed = [], unread = [];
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
      owed.push(...found);
    } catch { unread.push(repo); }
  }
  owed.sort((a, b) => Date.parse(a.mergedAt) - Date.parse(b.mergedAt));
  return { owed, unread };
}

export function runReviewsOwed(argv, options) {
  if (argv.some((a) => a !== '--json')) return { code: 2, text: 'usage: reviews-owed.mjs [--json]\n' };
  const { owed, unread } = readReviewsOwed(options);
  const code = unread.length ? 2 : owed.some((row) => row.overdue) ? 1 : 0;
  if (argv.includes('--json')) return { code, text: `${JSON.stringify({ owed, unread })}\n` };
  const lines = owed.map((row) => `${row.repo}#${row.number} merged ${row.ageDays} days ago${row.overdue ? ' (overdue)' : ''}`);
  lines.push(...unread.map((repo) => `could not read ${repo}`));
  if (!lines.length) lines.push('no review is owed');
  return { code, text: `${lines.join('\n')}\n` };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { code, text } = runReviewsOwed(process.argv.slice(2));
  process.stdout.write(text);
  process.exitCode = code;
}
