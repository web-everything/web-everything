/** Exact-head date evidence. Any failed read retains the hold; callers must not substitute a commit-list tail.
 * Contract: we:scripts/conveyor/stand-down-answer.md#head-commit-evidence.
 */
import { isSafeGitSha } from './stand-down.mjs';

export function readHeadCommitDate({ repo, number, headRefOid, exec, now, toleranceMs = 300_000 } = {}) {
  const sha = typeof headRefOid === 'string' ? headRefOid.toLowerCase() : null;
  if (typeof exec !== 'function' || typeof now !== 'function'
    || !Number.isFinite(toleranceMs) || toleranceMs < 0
    || !Number.isSafeInteger(number) || number <= 0
    || sha === null || sha.length !== 40 || !isSafeGitSha(sha)
    || typeof repo !== 'string' || !/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\/[A-Za-z0-9_.-]+$/.test(repo)
    || /[\r\n]/.test(repo) || ['.', '..'].includes(repo.split('/')[1])) return null;
  const opts = { encoding: 'utf8', timeout: 60_000, maxBuffer: 4 * 1024 * 1024 };
  try {
    const clock = now();
    if (!Number.isFinite(clock) || !Number.isFinite(clock + toleranceMs)) return null;
    const commit = JSON.parse(exec('gh', ['api', `repos/${repo}/git/commits/${sha}`], opts));
    const date = commit?.committer?.date;
    if (typeof commit?.sha !== 'string' || commit.sha.toLowerCase() !== sha
      || typeof date !== 'string' || !Number.isFinite(Date.parse(date)) || Date.parse(date) > clock + toleranceMs) return null;
    const args = ['pr', 'view', String(number), '--json', 'headRefOid', `--repo=${repo}`];
    const live = JSON.parse(exec('gh', args, opts))?.headRefOid;
    const liveSha = typeof live === 'string' ? live.toLowerCase() : null;
    return liveSha !== null && liveSha.length === 40 && isSafeGitSha(liveSha)
      && liveSha === sha ? date : null;
  } catch { return null; } // Unreadable exact-head evidence never releases an operator hold.
}
