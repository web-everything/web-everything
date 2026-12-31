/**
 * What earlier rounds of a pull request said about security, read from its comment thread. Kept out of
 * review-red-team-policy.mjs: the drain loads that policy, and the footer reader brings more modules with it.
 */
import { BOUNCE_PREFIX, basisLineOf } from '../conveyor/mechanical-round-cap.mjs';
import { isTrustedMarkerAuthor } from './marker-authorship.mjs';
import { CONVERTED_ADVISORY_NOTE_MARKER } from './review-escalation.mjs';
import { isWholeRedTeamComment, parseRedTeamComment } from './red-team-gate.mjs';
import { answerCouldBeSecurity, storedCouldBeSecurity } from './review-red-team-policy.mjs';

/** What a review comment looks like, with or without its mark. */
const REVIEW_COMMENT = /^## (?:Human review verdict |.*Advisory review \(informational only\))|^### Panel verdicts\s*$|^### Findings \(\d+\)\s*$|^\*\*.*THIS IS AN ADVISORY REVIEW/m;

/** How the review comments without such a heading start: every verdict the label tool records (its body may be plain
 *  words, and a person's verdict says `human review`) and a converted advisory note. */
const REVIEW_LEADS = [
  BOUNCE_PREFIX,
  BOUNCE_PREFIX.replace('review', 'human review'),
  '✅ review — accepted',
  '✅ human review',
  '✅ review — `review:human` cleared',
  '📌 review — acceptance re-stamped',
  CONVERTED_ADVISORY_NOTE_MARKER,
];

/** The mark at the end of a `Net basis` line; only the full-review anchor may follow it. */
const MARK = / Security findings: (none|seen)\.(?: Full-review anchor: `[0-9a-f]{40}`\.)?$/;

const FILES_READ_LINE = '   - Files read: ';
/** The paths a comment names as read, asked for security words as a stored row's are. */
const filesReadCouldBeSecurity = body => answerCouldBeSecurity({ filesRead: body.split('\n')
  .filter(line => line.startsWith(FILES_READ_LINE)).map(line => line.slice(FILES_READ_LINE.length).trim()) });

/** A red-team comment counts when it is not a finished result exactly as its writer writes one, or holds a confirmed,
 *  unverifiable, unrated or security finding. A re-check that could not run is a possible break, as the stored row with
 *  `recheckStatus: 'error'` is. */
const redTeamCommentCounts = (p, body) => Boolean(p.shapedLines.length)
  || !(p.policyClear || (p.completedReview && isWholeRedTeamComment(body)))
  || filesReadCouldBeSecurity(body)
  || p.findings.some(f => f.confirmed || f.recheckOutcome === 'unverifiable' || f.category === 'uncategorised' || storedCouldBeSecurity(f));

/**
 * Did ANY earlier round of this pull request raise a security finding, or does its thread show a confirmed red-team
 * break? PURE. Every comment is looked at. A thread that cannot be read, and a review comment without a readable basis
 * line or without the mark, count as yes. The mark is read only from the producer's own `Net basis` line
 * (`basisLineOf`), so quoted or reviewer-written text is never it. A `none` counts only from a trusted author.
 */
export function hadSecurityFinding(comments) {
  if (!Array.isArray(comments)) return true;
  return comments.some(c => {
    if (typeof c?.body !== 'string') return true;
    const redTeam = parseRedTeamComment(c.body);
    if (redTeam) return redTeamCommentCounts(redTeam, c.body);
    const mark = MARK.exec(basisLineOf(c)?.line ?? '')?.[1];
    if (mark) return mark === 'seen' || !isTrustedMarkerAuthor(c);
    return REVIEW_COMMENT.test(c.body) || REVIEW_LEADS.some(lead => c.body.trimStart().startsWith(lead));
  });
}
