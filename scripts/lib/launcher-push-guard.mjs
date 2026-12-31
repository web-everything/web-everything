/**
 * @file scripts/lib/launcher-push-guard.mjs
 * @description What a lane's pre-push hook would have refused, asked by a launcher that pushes with hooks off.
 */
import { pushGuardDecision, readPushLease } from '../guard-git-push.mjs';
import { protectedBranchNames } from '../guard-prototype-tracker.mjs';
import { readRegistry } from './poc-branches.mjs';

/**
 * A pinned or unreadable lease and a push to main (the hook's own decision), and a declared POC branch, whose
 * tracker check needs the hook.
 * @param {{laneDir:string, branch:string, sha?:string}} push
 * @returns {string|null} why the launcher must not push, else null
 */
export function launcherPushRefusal({ laneDir, branch, sha = 'HEAD' }) {
  let lease = null, leaseReadError = false;
  try { lease = readPushLease({ cwd: laneDir }); } catch { leaseReadError = true; }
  const reason = pushGuardDecision(`${sha} ${sha} refs/heads/${branch} ${'0'.repeat(40)}`,
    { override: process.env.MAIN_PUSH_OK === '1', lease, leaseReadError });
  if (reason) return reason;
  return protectedBranchNames(readRegistry()).includes(branch)
    ? `not pushing to the declared POC branch ${branch} with hooks off: that push needs the tracker check` : null;
}
