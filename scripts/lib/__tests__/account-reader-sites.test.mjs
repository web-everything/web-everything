/**
 * @file account-reader-sites.test.mjs
 * @description Every reader that adds comment or author accounts, with the helper it calls and how often. A call that
 *   goes away, or a new one, shows up here; change the table together with the reader.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SCRIPTS = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CALL = /\b(withCommentAccounts|withListedCommentAccounts|withListedCommentAccountsPerPr|withAuthorAccounts|withListedAuthorAccountsPerPr)\(/g;

const SITES = {
  'conveyor/advisory-label-sweep.mjs': { withListedCommentAccountsPerPr: 1 },
  'conveyor/ci-heal-owed.mjs': { withCommentAccounts: 1 },
  'conveyor/convert-advisory-dispatch.mjs': { withCommentAccounts: 1 },
  'conveyor/delegated-clear-human.mjs': { withListedCommentAccountsPerPr: 1 },
  'conveyor/draft-promotion-loop.mjs': { withCommentAccounts: 1 },
  'conveyor/main-ci-red-probe.mjs': { withListedAuthorAccountsPerPr: 1 },
  'conveyor/pr-comments-complete.mjs': { withCommentAccounts: 2 },
  'conveyor/pr-live-owner-watch-io.mjs': { withListedAuthorAccountsPerPr: 1 },
  'conveyor/prep-review-io.mjs': { withAuthorAccounts: 1 },
  'conveyor/ruling-needed-sweep.mjs': { withListedCommentAccountsPerPr: 1 },
  'conveyor/stale-base-refresh.mjs': { withCommentAccounts: 1 },
  'conveyor/stand-down-answer.mjs': { withCommentAccounts: 1 },
  'conveyor/stuck-pr-watch.mjs': { withListedCommentAccountsPerPr: 1 },
  'conveyor/tick-core.mjs': { withCommentAccounts: 1 },
  'lib/review-label-provider.mjs': { withCommentAccounts: 1 },
  'merge-ai-prs.mjs': { withCommentAccounts: 1 },
  'merge-gate-check.mjs': { withAuthorAccounts: 1 },
  'operations/extend-rounds-io.mjs': { withCommentAccounts: 1 },
  'operations/land-advance-io.mjs': { withCommentAccounts: 1 },
  'operations/operator-queue.mjs': { withListedCommentAccountsPerPr: 1 },
  'operations/pr-status-io.mjs': { withCommentAccounts: 1 },
  'operations/probation-heal-run.mjs': { withCommentAccounts: 1 },
  'operations/record-referral-ruling-io.mjs': { withCommentAccounts: 1 },
  'operations/review-extra-seats.mjs': { withCommentAccounts: 1 },
  'pr-land.mjs': { withCommentAccounts: 2 },
  'readiness/conveyor-state.mjs': { withListedCommentAccountsPerPr: 1 },
  'review-detail.mjs': { withCommentAccounts: 1 },
};

function scan() {
  const found = {};
  for (const entry of readdirSync(SCRIPTS, { recursive: true })) {
    const file = String(entry).split(sep).join('/');
    if (!file.endsWith('.mjs') || /(^|\/)(__tests__|node_modules)\//.test(file) || file === 'lib/comment-accounts.mjs') continue;
    for (const line of readFileSync(join(SCRIPTS, file), 'utf8').split('\n')) {
      if (/^\s*(\*|\/\/|\/\*)/.test(line)) continue;
      for (const [, helper] of line.matchAll(CALL)) ((found[file] ??= {})[helper] ??= 0), found[file][helper]++;
    }
  }
  return found;
}

describe('account readers', () => {
  it('each keeps its lookup, and a new one is listed', () => {
    expect(scan()).toEqual(SITES);
  });
});
