/** Break snapshots carried outside the editable PR thread, in append-only round check runs. */
import { redTeamHeadRecords, parseRedTeamComment, redTeamHoldDecision } from './red-team-gate.mjs';
import { accountFacts } from './our-account.mjs';

export const BREAK_RECORD_PREFIX = 'Red-team break record v1\n';

const isBreak = (comment, pr, head) => redTeamHeadRecords([comment], pr, head)
  .some(r => r.what === 'a red-team result' && parseRedTeamComment(r.body)?.findings.some(f => f.confirmed));

/** Keep the original id, body and time: existing rulings bind those fields. Never truncate evidence. */
export function encodeBreakRecord({ repo, pr, head, comments, sealed = null }) {
  if (!Array.isArray(comments)) throw Error('break record thread unreadable');
  if (redTeamHoldDecision({ comments, pr, head, sealed }).held) throw Error('break record differs from stored evidence');
  const records = comments.filter(c => isBreak(c, pr, head)).map(c => ({
    id: c.node_id ?? c.id, body: c.body, createdAt: c.createdAt ?? c.created_at,
    author: accountFacts(c),
  }));
  if (records.some(c => typeof c.id !== 'string' || !c.id || !Number.isFinite(Date.parse(c.createdAt))))
    throw Error('break record identity or time unreadable');
  const text = BREAK_RECORD_PREFIX + JSON.stringify({ repo, pr: Number(pr), head, comments: records });
  if (Buffer.byteLength(text) > 60_000) throw Error('break record exceeds check output bound; operator must inspect evidence on a new head');
  return text;
}

/** Validate the complete history, including old rounds. A newer success never erases an earlier snapshot. */
export function decodeBreakRecords({ repo, pr, head, appId, checkRuns }) {
  if (!Array.isArray(checkRuns)) throw Error('break record history unreadable');
  const records = [];
  for (const run of checkRuns) {
    if (run?.name !== 'red-team' || run.external_id !== `${repo}#${Number(pr)}`
      || run.head_sha?.toLowerCase() !== head.toLowerCase() || Number(run.app?.id) !== Number(appId)) continue;
    const text = run.output?.text;
    if (typeof text !== 'string' || !text.startsWith(BREAK_RECORD_PREFIX)) {
      // Policy/live checks do not produce results. Legacy round completions cannot prove their break history.
      if (run.status === 'completed' && !/^(Policy-clear|Live-check): /.test(run.output?.title ?? ''))
        throw Error('round has no durable break record; operator must rerun on a new head before queue hold');
      continue;
    }
    if (Buffer.byteLength(text) > 60_000) throw Error('break record exceeds read bound');
    const row = JSON.parse(text.slice(BREAK_RECORD_PREFIX.length));
    if (row.repo !== repo || row.pr !== Number(pr) || row.head !== head || !Array.isArray(row.comments)
      || row.comments.some(c => typeof c?.id !== 'string' || !c.id || !Number.isFinite(Date.parse(c.createdAt)) || !isBreak(c, pr, head)))
      throw Error('break record malformed or mismatched');
    records.push(...row.comments);
  }
  return [...new Map(records.map(c => [JSON.stringify([c.id, c.body]), c])).values()];
}
