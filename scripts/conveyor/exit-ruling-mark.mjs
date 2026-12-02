/** Operator exit rulings: pure wire contract and dispatch policy. Head movement never lifts a ruling. */
import { isOperatorAuthored } from '../lib/marker-authorship.mjs';
import { CONSTELLATION_REPOS } from '../lib/constellation-repos.mjs';

export const EXIT_RULING_MARKER = '⛔ conveyor — exit ruling recorded';
export const EXIT_RULING_ALLOWED_FIX_MODES = Object.freeze([
  'stale-base-rebase', 'stacked-rebase', 'scope-bloat-rebase', 'mq-failure-recovery',
]);
const KEYS = ['v', 'repo', 'pr', 'head', 'fixRounds', 'reviewRounds', 'key', 'setAt'];
const slug = repo => CONSTELLATION_REPOS[repo]?.slug ?? repo;
const rounds = value => Number.isInteger(value) && value >= 0 && value <= 9;

function invalidReason(mark) {
  if (!mark || typeof mark !== 'object' || Array.isArray(mark)
    || Object.keys(mark).length !== KEYS.length || !KEYS.every(key => Object.hasOwn(mark, key))) return 'invalid-keys';
  if (mark.v !== 1) return 'invalid-version';
  if (typeof mark.repo !== 'string' || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(slug(mark.repo))) return 'invalid-repo';
  if (!Number.isInteger(mark.pr) || mark.pr <= 0) return 'invalid-pr';
  if (typeof mark.head !== 'string' || !/^[0-9a-f]{40}$/.test(mark.head)) return 'invalid-head';
  if (!rounds(mark.fixRounds) || !rounds(mark.reviewRounds)) return 'invalid-rounds';
  if (typeof mark.key !== 'string' || mark.key.length > 200
    || !/^review\.loop\.exit(\.[A-Za-z0-9_-]+)*$/.test(mark.key)) return 'invalid-key';
  if (typeof mark.setAt !== 'string' || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2} ET$/.test(mark.setAt)) return 'invalid-set-at';
  return null;
}

/** The builder and S2 share this exact, ordered record and prose; invalid input never produces a marker. */
export function buildExitRulingMark(fields) {
  const input = { v: 1, ...fields };
  const reason = invalidReason(input);
  if (reason) throw new TypeError(`exit-ruling marker: ${reason}; correct the ruling fields before posting`);
  const mark = Object.fromEntries(KEYS.map(key => [key, key === 'repo' ? slug(input.repo) : input[key]]));
  const json = JSON.stringify(mark).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
  return [EXIT_RULING_MARKER, '',
    `Exit ruling \`${mark.key}\` (recorded ${mark.setAt}) on head \`${mark.head}\`: automatic fix rounds ${mark.fixRounds}, review rounds ${mark.reviewRounds}.`,
    mark.fixRounds >= 1 && mark.reviewRounds >= 1
      ? 'This ruling allows automatic rounds again and lifts any earlier exit-ruling hold on this PR.'
      : 'The daemons hold what this ruling sets to 0 (fix rounds: advisory, review-change and referral fixes; review rounds: new reviews). CI-heal and conflict repairs continue. A later ruling or a new review accept lifts the hold.',
    '', `<!-- exit-ruling: ${json} -->`,
  ].join('\n');
}

/** null means not an operator marker; a recognized but unreadable operator marker carries a named diagnostic. */
export function parseExitRulingMark(comment, { repo, pr }) {
  if (!isOperatorAuthored(comment) || typeof comment?.body !== 'string') return null;
  const body = comment.body.replace(/\r\n/g, '\n');
  if (!body.startsWith(EXIT_RULING_MARKER + '\n')) return null;
  const lines = body.split('\n').filter(line => line.startsWith('<!-- exit-ruling:'));
  if (lines.length !== 1) return { ok: false, reason: 'machine-line-count' };
  const match = /^<!-- exit-ruling: (.+) -->$/.exec(lines[0]);
  if (!match) return { ok: false, reason: 'malformed-machine-line' };
  let mark;
  try { mark = JSON.parse(match[1]); }
  catch { return { ok: false, reason: 'malformed-json' }; }
  const reason = invalidReason(mark);
  if (reason) return { ok: false, reason };
  if (mark.repo !== slug(repo) || mark.pr !== Number(pr)) return { ok: false, reason: 'scope-mismatch' };
  return { ok: true, mark };
}

/** Newest operator marker wins; unreadable evidence holds both rounds until a ruling or live-head accept. */
export function exitRulingHold(comments, { repo, pr, isReviewAccept } = {}) {
  const thread = Array.isArray(comments) ? comments : [];
  let newest = null;
  const ignored = [];
  for (const [index, comment] of thread.entries()) {
    const parsed = parseExitRulingMark(comment, { repo, pr });
    if (!parsed) continue;
    const createdAt = comment.createdAt ?? comment.created_at ?? null;
    if (!parsed.ok) {
      ignored.push({ index, createdAt, reason: parsed.reason });
      newest = { index, commentAt: createdAt, unreadable: true,
        key: null, head: null, setAt: null, fixRounds: null, reviewRounds: null };
    } else newest = { ...parsed.mark, index, commentAt: createdAt, unreadable: false };
  }
  if (!newest || (newest.fixRounds > 0 && newest.reviewRounds > 0)) return { hold: null, ignored };
  if (typeof isReviewAccept === 'function'
    && thread.slice(newest.index + 1).some(comment => isReviewAccept(comment) === true)) return { hold: null, ignored };
  return { hold: { ...newest, fix: newest.unreadable || newest.fixRounds === 0,
    review: newest.unreadable || newest.reviewRounds === 0 }, ignored };
}

export function exitRulingRefuses(entry, hold) {
  if (entry.kind === 'review') return hold?.review === true;
  if (!['fix', 'card-batch-extract'].includes(entry.kind) || hold?.fix !== true) return false;
  return entry.isConflict !== true && !EXIT_RULING_ALLOWED_FIX_MODES.includes(entry.mode);
}

/** Marker-derived episode text: no live head, mode or clock may change the publisher's deduplication key. */
export function exitRulingHoldNoteText(prNumber, mark) {
  return `PR #${prNumber}: exit ruling \`${mark.key}\` (recorded ${mark.setAt}, head \`${mark.head.slice(0, 9)}\`)`
    + ` sets automatic fix rounds to ${mark.fixRounds} and review rounds to ${mark.reviewRounds}.`
    + ' The daemons hold the rounds set to 0; CI-heal and conflict repairs continue.'
    + ' A later ruling or a new review accept lifts the hold. When reviews are held, an accept can come from a review already in flight.';
}

export function exitRulingIgnoredNoteText(prNumber, ignored) {
  return `PR #${prNumber}: an exit-ruling marker comment posted ${ignored.createdAt ?? 'at an unknown time'}`
    + ' could not be read; automatic fix and review rounds stay held until a readable ruling is posted (record-decision.mjs) or the live head is accepted';
}
