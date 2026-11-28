/** Exact-head date evidence. Any failed read retains the hold; callers must not substitute a commit-list tail.
 * Contract: we:scripts/conveyor/stand-down-answer.md#head-commit-evidence.
 */
import { isSafeGitSha } from './stand-down.mjs';

export function readHeadCommitDate({ repo, number, headRefOid, exec, now, toleranceMs = 300_000 } = {}) {
  const implicit = repo === null || repo === undefined;
  if (typeof exec !== 'function' || typeof now !== 'function'
    || !Number.isFinite(toleranceMs) || toleranceMs < 0
    || !Number.isSafeInteger(number) || number <= 0
    || typeof headRefOid !== 'string' || headRefOid.length !== 40 || !isSafeGitSha(headRefOid.toLowerCase())
    || (!implicit && (typeof repo !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(repo)
      || repo.includes('\n') || repo.split('/').some(part => part === '.' || part === '..')))) return null;
  const opts = { encoding: 'utf8', timeout: 60_000, maxBuffer: 4 * 1024 * 1024 };
  try {
    const clock = now();
    if (!Number.isFinite(clock) || !Number.isFinite(clock + toleranceMs)) return null;
    const commit = JSON.parse(exec('gh', ['api', `repos/${implicit ? '{owner}/{repo}' : repo}/git/commits/${headRefOid}`], opts));
    const date = commit?.committer?.date;
    if (typeof commit?.sha !== 'string' || commit.sha.toLowerCase() !== headRefOid.toLowerCase()
      || typeof date !== 'string' || !Number.isFinite(Date.parse(date)) || Date.parse(date) > clock + toleranceMs) return null;
    const args = ['pr', 'view', String(number), '--json', 'headRefOid', ...(!implicit ? ['--repo', repo] : [])];
    const live = JSON.parse(exec('gh', args, opts))?.headRefOid;
    return typeof live === 'string' && live.length === 40 && isSafeGitSha(live.toLowerCase())
      && live.toLowerCase() === headRefOid.toLowerCase() ? date : null;
  } catch { return null; } // Unreadable exact-head evidence never releases an operator hold.
}
