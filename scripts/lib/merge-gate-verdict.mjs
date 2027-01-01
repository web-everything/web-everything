/** Lightweight job-log contract: operator readers must not import the drain's runtime graph. */
import { GATE_IDS } from './merge-gate-inventory.mjs';

/**
 * The start of every `red-team` row reason that only waits for a red-team result that does not exist yet. No code
 * change can clear it, so no repair service may treat it as one. An open confirmed break never starts with this.
 */
export const RED_TEAM_WAITING = 'waiting for the red team';
/** The one whole reason that says no result exists for the head. Only this one earns a new queue entry. */
export const RED_TEAM_NO_RESULT = `${RED_TEAM_WAITING}: no result yet on this head`;
/**
 * The start of every `red-team` row reason whose evidence could not be read or is not published. A result may exist
 * and say "break": it blocks publication, is never excused, and earns no new queue entry. No code change clears it.
 */
export const RED_TEAM_UNREAD = 'red-team evidence unread';
/**
 * The version of the queue's thread rule, printed on the gate's line. The queue count reads only lines of this version:
 * raise it whenever the rule starts to hold something it passed before, so earlier "would pass" lines stop counting.
 */
export const RED_TEAM_RULE_VERSION = 2;

const STATUS_WIDTH = 17;
const ID_WIDTH = 22;
export const VERDICT_STATUSES = Object.freeze(['pass', 'hold', 'fail-closed', 'queue', 'enqueue', 'skipped-by-policy']);

/** Human-readable check summary. Reasons are display text, never log structure. */
export function formatPrResult(p) {
  const lines = [`#${p.num}: ${p.ok ? 'PASS' : 'HOLD'}`];
  for (const x of p.results) {
    // Filenames and other PR-controlled prose may contain log/terminal controls.
    // Escape after concatenation and never decode on read: one result stays one line.
    const reason = String(x.reason).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/gu,
      (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
    lines.push(`  ${x.status.padEnd(STATUS_WIDTH)} ${x.id.padEnd(ID_WIDTH)} ${reason}`);
  }
  return lines.join('\n');
}

/** Require one unambiguous verdict for this PR. Pure. */
export function parsePrResultTable(logText, num) {
  const lines = String(logText ?? '').split(/\r?\n/)
    .map((line) => line.replace(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z /, ''));
  let index = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i] !== `#${num}: PASS` && lines[i] !== `#${num}: HOLD`) continue;
    // Also reject historical logs written before reason escaping: an injected
    // complete table must never override the genuine verdict (or vice versa).
    if (index >= 0) return { error: `ambiguous verdict headers for #${num}` };
    index = i;
  }
  if (index < 0) return { error: `no verdict header for #${num}` };
  const ok = lines[index] === `#${num}: PASS`;
  const results = [];
  const seen = new Set();
  const row = new RegExp(`^  (.{${STATUS_WIDTH}}) (\\S+) (.*)$`);
  let ended = false;
  for (const line of lines.slice(index + 1)) {
    const match = row.exec(line);
    if (!match) { ended = true; continue; }
    // An injected suffix can complete the inventory without a second header,
    // then use prose to hide the genuine remaining rows. Do not ignore them.
    // Conservatively reject later tables too: this log is not unambiguous proof.
    if (ended) return { error: `verdict rows after table end for #${num}` };
    const status = match[1].trim();
    const id = match[2];
    if (!VERDICT_STATUSES.includes(status)) return { error: `unknown status: ${status}` };
    if (!GATE_IDS.includes(id)) return { error: `unknown gate: ${id}` };
    if (seen.has(id)) return { error: `duplicate gate: ${id}` };
    seen.add(id);
    const padding = Math.max(0, ID_WIDTH - id.length);
    if (!match[3].startsWith(' '.repeat(padding))) return { error: `invalid gate padding: ${id}` };
    results.push({ id, status, reason: match[3].slice(padding) });
  }
  if (!results.length) return { error: `no verdict rows for #${num}` };
  // A readable prefix cannot prove that later, non-human gates did not block.
  const missing = GATE_IDS.filter((id) => !seen.has(id));
  if (missing.length) return { error: `incomplete verdict for #${num}: missing gates: ${missing.join(', ')}` };
  const blocked = results.some(({ status }) => status === 'hold' || status === 'fail-closed');
  if (ok === blocked) return { error: 'verdict header disagrees with blocking rows' };
  return { num, ok, results };
}

/**
 * Human clearance removes these holds itself: candidate-label loses ready-to-merge whenever a review hold
 * applies (review-escalation.mjs #2832); producer-certified accepts review:accepted as certification.
 * review-hold-labels/review-acceptance are the human hold. test-gaming requires human clearance at the head
 * (shouldReparkForTestTampering). Under labels authority, ledger holds exactly while the review labels hold.
 */
export const HUMAN_REVIEW_HOLD_GATES = Object.freeze([
  'candidate-label', 'producer-certified', 'review-hold-labels', 'review-acceptance', 'test-gaming', 'ledger',
]);

/** Excuse only actual human holds; unreadable inputs remain blocking even on those same gates. Pure. */
export function humanReviewOnlyHold(results) {
  const holds = [];
  const others = [];
  for (const { id, status } of results) {
    if (status !== 'hold' && status !== 'fail-closed') continue;
    if (status === 'hold' && HUMAN_REVIEW_HOLD_GATES.includes(id)) holds.push(id);
    else others.push({ id, status });
  }
  return { only: others.length === 0 && holds.some((id) => id === 'review-hold-labels' || id === 'review-acceptance'),
    holds, others };
}
