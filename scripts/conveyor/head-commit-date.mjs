/**
 * Exact head-commit evidence for legacy holds. Contract: stand-down-answer.md#head-commit-evidence.
 * Read failures retain the hold; callers must refuse date-based action and expose unreadable evidence.
 * No default executor: read-only callers must never acquire throttle locks through a hidden transport.
 */
import { isSafeGitSha } from './stand-down.mjs';

export function readHeadCommitDate({ repo, number, headRefOid, exec, now, toleranceMs = 300_000 } = {}) {
  if (typeof exec !== 'function' || typeof now !== 'function' || !Number.isSafeInteger(number) || number <= 0
    || typeof headRefOid !== 'string' || headRefOid.length !== 40 || !isSafeGitSha(headRefOid.toLowerCase())
    || !Number.isFinite(toleranceMs) || toleranceMs < 0) return null;
  const implicit = repo === null || repo === undefined;
  if (!implicit && (typeof repo !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(repo) || /\s/.test(repo)
    || repo.split('/').some(part => part === '.' || part === '..'))) return null;
  // Only the checkout-local target uses gh placeholders; explicit repositories stay validated above.
  const opts = { encoding: 'utf8', timeout: 60_000, maxBuffer: 4 * 1024 * 1024 };
  try {
    const at = now();
    if (!Number.isFinite(at) || !Number.isFinite(at + toleranceMs)) return null;
    const args = implicit ? ['api', `repos/{owner}/{repo}/git/commits/${headRefOid}`]
      : ['api', `repos/${repo}/git/commits/${headRefOid}`];
    const commit = JSON.parse(exec('gh', args, opts));
    const date = commit?.committer?.date;
    if (typeof commit?.sha !== 'string' || commit.sha.toLowerCase() !== headRefOid.toLowerCase()
      || typeof date !== 'string' || !Number.isFinite(Date.parse(date)) || Date.parse(date) > at + toleranceMs) return null;
    const liveArgs = ['pr', 'view', String(number), '--json', 'headRefOid', ...(implicit ? [] : ['--repo', repo])];
    const live = JSON.parse(exec('gh', liveArgs, opts))?.headRefOid;
    return typeof live === 'string' && /^[0-9a-f]{40}$/i.test(live) && live.toLowerCase() === headRefOid.toLowerCase() ? date : null;
  } catch { return null; } // Unknown evidence never releases a hold or authorizes a re-arm.
}
