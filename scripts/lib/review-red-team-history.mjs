/**
 * The stored red-team history, read from the run-scorecard store. Kept out of review-red-team-policy.mjs: the drain
 * loads that policy, and the store brings the daemon-rebuild modules with it.
 */
import { existsSync } from 'node:fs';
import { readStore, resolveScorecardStorePath } from '../conveyor/run-scorecard-store.mjs';
import { redTeamBrokePr } from './review-red-team-policy.mjs';

/** The rows of the history at `path`. A damaged or missing store throws: what was not read may hold a break. */
export function readHistoryRecords(path) {
  const { records } = readStore({ path, strict: true });
  if (!existsSync(path)) throw new Error('red-team history missing');
  return records;
}

/**
 * Did a red team already break this PR? Asked by the producer, every acceptance publication and the settlement retry.
 * The read is strict: a damaged or missing store throws (the ordinary read hands it over as empty), and an unreadable
 * one may hold a break.
 */
export function redTeamMayHaveBrokenPr({ pr, repo, env = process.env, readRecords = () => readHistoryRecords(resolveScorecardStorePath(env)) }) {
  try { return !(Number(pr) > 0) || redTeamBrokePr(readRecords(), pr, repo); } catch { return true; }
}
