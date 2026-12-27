/**
 * The stored red-team history, read from the run-scorecard store. Kept out of review-red-team-policy.mjs: the drain
 * loads that policy, and the store brings the daemon-rebuild modules with it.
 */
import { readStore, resolveScorecardStorePath } from '../conveyor/run-scorecard-store.mjs';
import { redTeamBrokePr } from './review-red-team-policy.mjs';

/**
 * Did a red team already break this PR? Asked by the producer, every acceptance publication and the settlement retry.
 * The read is strict: a damaged store throws (the ordinary read hands it over as empty), and an unreadable one may hold
 * a break.
 */
export function redTeamMayHaveBrokenPr({ pr, repo, env = process.env, readRecords = () => readStore({ path: resolveScorecardStorePath(env), strict: true }).records }) {
  try { return !(Number(pr) > 0) || redTeamBrokePr(readRecords(), pr, repo); } catch { return true; }
}
