/**
 * Which red-team result comments count for a head. The merge queue's gate and the verdict carry both judge with this,
 * so a carry never turns a result the gate would refuse into one it accepts on the new head.
 */
import { accountFacts, ourAccount } from './our-account.mjs';
import { readDeliveryIdentity } from './github-app-identity.mjs';
import { planRedTeamActions, readConfirmedBreaks } from './red-team-gate.mjs';

/**
 * What the send-back rule says about one parsed result, asked once for each environment in `envs` (the queue asks with
 * an empty one). `sendsBack`: every answer sends a confirmed finding back and every finding-shaped line was read; only
 * such a result is a break that counts from any trusted account. `holds`: some answer sends a finding back, confirmed or
 * not, or a line could not be read. A policy that cannot be read is doubt: it holds, and it is no such break;
 * `unread` says so, since asking another reader of the same policy about it would answer by its defaults.
 * `policy`: the policy as the caller has read it once, strictly; then nothing is read here.
 */
export function redTeamResultBreak(parsed, { envs = [{}], policy } = {}) {
  let answers;
  try { answers = (policy ? [policy] : envs.map(env => readConfirmedBreaks({ env, strict: true }).value)).map(value => planRedTeamActions(parsed, value).sendBack); }
  catch { return { sendsBack: false, holds: true, unread: true }; }
  const unread = (parsed?.shapedLines?.length ?? 0) > 0;
  return { sendsBack: !unread && answers.every(back => back.some(f => f.confirmed)), holds: unread || answers.some(back => back.length > 0) };
}

/**
 * The account number the red team posts its results under: the reviewer role's app, and today's app while that role
 * is unset. Both numbers are lines of `OUR_ACCOUNTS`; source only, like every number there.
 */
export function redTeamResultAccount(identity = readDeliveryIdentity()) {
  return identity?.roles?.reviewer ? 340758665 : 332649731;
}

/**
 * Why one result comment does not count, or null. An edited comment never counts, and neither does one whose edit
 * history is unknown. A break the rule sends back counts from any trusted account; every other result, one with only
 * light findings too, counts only from the red team's own app.
 * `unedited` is the Set of comment ids that were never edited.
 */
export function uncountedRedTeamResult(comment, { broke, unedited, redTeamAccount }) {
  if (!unedited.has(comment?.id)) return 'edited';
  return !broke && ourAccount(accountFacts(comment))?.id !== redTeamAccount ? 'not-red-team-app' : null;
}
