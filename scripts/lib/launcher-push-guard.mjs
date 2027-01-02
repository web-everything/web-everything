/**
 * @file scripts/lib/launcher-push-guard.mjs
 * @description What a lane's pre-push hook would have refused, asked by a launcher that pushes with hooks off.
 */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { withLaneLeaseMutation } from './lane-lease-io.mjs';
import { LEASE_FILENAME } from './lane-lease.mjs';
import { pushGuardDecision, readPushLease } from '../guard-git-push.mjs';
import { launcherPushEnv, scrubInheritedGitEnv } from './lane-git-hardening.mjs';
import { launcherLaneRefusal } from './launcher-lane-check.mjs';
import { withHooksDisabled } from './git-hook-surface.mjs';
import { protectedBranchNames } from '../guard-prototype-tracker.mjs';
import { readRegistry } from './poc-branches.mjs';

/**
 * A pinned or unreadable lease and a push to main (the hook's own decision), and a declared POC branch, whose
 * tracker check needs the hook.
 * @param {{laneDir:string, branch:string, sha?:string}} push
 * @returns {string|null} why the launcher must not push, else null
 */
export function launcherPushRefusal({ laneDir, branch, sha = 'HEAD', override = process.env.MAIN_PUSH_OK === '1' }) {
  const { lease, leaseReadError } = laneLease(laneDir);
  const reason = pushGuardDecision(`${sha} ${sha} refs/heads/${branch} ${'0'.repeat(40)}`,
    { override, lease, leaseReadError });
  if (reason) return reason;
  return protectedBranchNames(readRegistry()).includes(branch)
    ? `not pushing to the declared POC branch ${branch} with hooks off: that push needs the tracker check` : null;
}

/** The lane's lease as the push decision reads it, under the caller's environment without its git settings. */
function laneLease(laneDir) {
  const exec = (bin, args, opts) => execFileSync(bin, args, { ...opts, env: scrubInheritedGitEnv(process.env) });
  try { return { lease: readPushLease({ cwd: laneDir, exec }), leaseReadError: false }; }
  catch { return { lease: null, leaseReadError: true }; }
}

/**
 * Run a push from a lane with its lease held still. Every writer of the lease takes the same lock, so the lease read
 * here stands until the push has ended. Throws, and pushes nothing, for a pinned or unreadable lease and while another
 * process is changing it.
 * @template T @param {string} laneDir @param {() => T} push - synchronous
 * @returns {T}
 */
export function pushUnderLease(laneDir, push) {
  return withLaneLeaseMutation(join(laneDir, '.git', LEASE_FILENAME), () => {
    const refusal = pushGuardDecision('', laneLease(laneDir));
    if (refusal) throw new Error(`push-refused: ${refusal}`);
    return push();
  });
}

/**
 * How a launcher pushes from a lane: the lane and its push address are checked, then what the hook would have refused. The push
 * itself runs with the hooks off and the account's own credential helper.
 * @param {{laneDir:string, branch:string, sha?:string, override?:boolean, remote?:string, repo?:string, env?:Record<string,string|undefined>, home?:string}} push
 * @returns {{refusal:string}|{env:Record<string,string|undefined>}}
 */
export function launcherPush({ env = process.env, home, remote = 'origin', repo = null, ...push }) {
  // The check reads under the very settings the push then runs under.
  const hardened = withHooksDisabled(launcherPushEnv(env, { home }));
  const refusal = launcherLaneRefusal(push.laneDir, { env: hardened, remote, repo }) ?? launcherPushRefusal(push);
  return refusal ? { refusal } : { env: hardened };
}
