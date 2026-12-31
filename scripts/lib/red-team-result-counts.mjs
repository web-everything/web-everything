/**
 * Which red-team result comments count for a head. The merge queue's gate and the verdict carry both judge with this,
 * so a carry never turns a result the gate would refuse into one it accepts on the new head.
 */
import { accountFacts, ourAccount } from './our-account.mjs';
import { readDeliveryIdentity } from './github-app-identity.mjs';

/**
 * The account number the red team posts its results under: the reviewer role's app, and today's app while that role
 * is unset. Both numbers are lines of `OUR_ACCOUNTS`; source only, like every number there.
 */
export function redTeamResultAccount(identity = readDeliveryIdentity()) {
  return identity?.roles?.reviewer ? 340758665 : 332649731;
}

/** An edit may erase a result's marker or head. Check trusted comments before filtering by their current text. */
export function hasEditedTrustedComment(comments, unedited) {
  return comments.some(c => ourAccount(accountFacts(c)) && !unedited.has(c.id));
}

/**
 * Why one result comment does not count, or null. An edited comment never counts, and neither does one whose edit
 * history is unknown. A break counts from any trusted account; "clean" only from the red team's own app.
 * `unedited` is the Set of comment ids that were never edited.
 */
export function uncountedRedTeamResult(comment, { broke, unedited, redTeamAccount }) {
  if (!unedited.has(comment?.id)) return 'edited';
  return !broke && ourAccount(accountFacts(comment))?.id !== redTeamAccount ? 'not-red-team-app' : null;
}
