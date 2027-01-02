/**
 * @file scripts/lib/direct-merge-red-team.mjs
 * @description A repository that is merged directly waits for the red team like one behind the merge queue.
 *   `we:scripts/merge-ai-prs.mjs` asks {@link directMergeRedTeamGate} right before its own merge call.
 *
 *   A change of kind B (`./change-kind.mjs`: it could let somebody in, or in doubt) is asked the queue's question with
 *   the queue's functions, on exactly the pinned head, with comments read now. Kind A merges without the question, but
 *   a label that holds a request stops it too, as in the queue. The kind is judged here from the request itself, whatever
 *   `mergeGate.reviewAfterMerge` says, and judged again in the last read before the merge.
 *
 *   A hold is never final: the next pass asks again. The red team itself comes from the review service, for a head that
 *   has a review. A head with no result and no `review:` label has none, so nobody would ever start one; the request is
 *   then handed to review with `review:pending`.
 */
import { changeKind, GITHUB_FILE_LIMIT, readRequestFacts } from './change-kind.mjs';
import { readDrainQueueSafety, redTeamEnqueueHold, sendBackReason, redTeamLabelHoldReason } from './drain-queue-safety.mjs';
import { readDrainRedTeamEvidence, readRedTeamPublicationHold, settleUnknownEvidenceByComment } from './drain-red-team-evidence.mjs';
import { readRedTeamGateSource, readRedTeamCheckFact, resolveWeAppId } from './red-team-check-run.mjs';
import { standingRulingScope, readStandingRuling, headIsCardOnly } from '../conveyor/standing-ruling-io.mjs';
import { readHumanSurfaceNetFiles } from './human-surface-net-diff.mjs';
import { readCompletePrComments } from '../conveyor/pr-comments-complete.mjs';
import { readGh } from './proc-read.mjs';

/** The kind the drain reports for a held request, the same as the queue's. */
export const DIRECT_MERGE_HOLD = 'red-team-pending';
const AWAITING_REVIEW = 'review:pending';

const runGh = (args, options = {}) => readGh(args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000, maxBuffer: 256 * 1024 * 1024, ...options });
// An error's text can quote a command, its output or a file: only its code is ever said.
const errorCode = (e) => (typeof e?.code === 'string' && /^E[A-Z0-9_]{1,40}$/.test(e.code) ? e.code : 'read failed');

/** Kind A or B of the request as it is now. Anything unreadable is kind B. */
function readKind({ slug, num, headSha, gh }) {
  try {
    const rows = JSON.parse(gh(['api', '--paginate', '--slurp', `repos/${slug}/pulls/${num}/files?per_page=100`])).flat();
    // Read after the list, so a head that moved while it was read is seen.
    const request = JSON.parse(gh(['api', `repos/${slug}/pulls/${num}`]));
    const facts = readRequestFacts({ slug, num, gh: () => request });
    const paths = rows.flatMap((row) => [row?.filename, row?.previous_filename].filter((p) => typeof p === 'string' && p));
    const complete = rows.length === request?.changed_files && rows.length < GITHUB_FILE_LIMIT
      && rows.every((row) => typeof row?.filename === 'string' && row.filename);
    return { head: facts.head, ...changeKind({ ...facts, repo: slug, paths, complete }) };
  } catch (e) { return { kind: 'B', reason: `request facts unreadable: ${errorCode(e)}` }; }
}

/**
 * Why may this request not be merged directly on `headSha` yet? `null` = it may. Never throws.
 * `labelsOnly` refreshes the head and labels after the gate has checked every member's evidence.
 * `onKindExempt` is called when kind A is what lets the request through without evidence; the refresh of such a request
 * passes `recheckKind`, and the kind is judged again from what the request holds then.
 * @param {{slug:string, num:number, headSha:string, usesMergeQueue?:boolean, labelsOnly?:boolean, recheckKind?:boolean,
 *   onKindExempt?:() => void, env?:object, gh?:Function,
 *   readEvidence?:Function, readStanding?:Function, readSafety?:Function, readPublication?:Function, log?:(line:string) => void}} o
 * @returns {string|null}
 */
export function directMergeRedTeamHold({ slug, num, headSha, usesMergeQueue = false, labelsOnly = false, recheckKind = false, onKindExempt, env = process.env, gh = runGh,
  readEvidence = readDrainRedTeamEvidence, readStanding = standingRulingScope, readSafety = readDrainQueueSafety,
  readPublication = readRedTeamPublicationHold,
  log = (line) => process.stderr.write(`${line}\n`) } = {}) {
  try {
    // The wait switch never waives live labels or the queue's independent check-run authority.
    const wait = !labelsOnly && readSafety({ env }).value.waitForRedTeamBeforeEnqueue;
    if (!headSha) return 'no pinned head to ask the red team about';
    const live = JSON.parse(gh(['pr', 'view', String(num), '--repo', slug, '--json', 'headRefOid,labels,reviews']));
    if (live?.headRefOid !== headSha) return 'the head changed or could not be read right before the merge';
    if (!Array.isArray(live.labels) || live.labels.some((label) => typeof (label?.name ?? label) !== 'string'))
      return 'live labels could not be read right before the merge';
    const checkRunOnly = readRedTeamGateSource({ env, log }).value.source === 'check-run';
    // Check-run owns the initial pending decision; the queue's final refresh still honors live pending labels.
    const labelHold = sendBackReason(live.labels)
      ?? (checkRunOnly && usesMergeQueue && !labelsOnly ? null : redTeamLabelHoldReason(live.labels));
    // A passing result cannot cancel an explicit hold. Direct merges do not sync labels:
    // reconcile a stale pending label on this head, then the next pass asks again.
    if (labelHold) return `${labelHold}; reconcile the labels for this head before retrying`;
    if (labelsOnly && recheckKind) {
      const again = readKind({ slug, num, headSha, gh });
      if (again.head !== undefined && again.head !== headSha) return 'the head changed or could not be read right before the merge';
      if (again.kind !== 'A') return `no longer kind A right before the merge: ${again.reason}`;
    }
    if (labelsOnly || (!wait && !(checkRunOnly && usesMergeQueue))) return null;
    const kind = readKind({ slug, num, headSha, gh });
    if (kind.head !== undefined && kind.head !== headSha) return 'the head changed or could not be read right before the merge';
    // Every queue gate source requires evidence even for kind A; otherwise a direct peer could land alone.
    if (kind.kind === 'A' && !usesMergeQueue) { onKindExempt?.(); return null; }
    let checkHold = null;
    if (checkRunOnly) {
      const unpublished = readPublication({ repo: slug, pr: num, head: headSha, env });
      if (unpublished) return unpublished;
      const fact = readRedTeamCheckFact({ repo: slug, pr: num, headSha,
        appId: resolveWeAppId({ env, log }).appId, gh: (args, options) => {
          // The shared reader returns errors as reasons; JSON parse errors can quote response text too.
          try { const raw = gh(args, options); JSON.parse(raw); return raw; }
          catch (e) { throw new Error(errorCode(e)); }
        } });
      if (fact.ok !== true) checkHold = fact.reason;
    }
    const comments = readCompletePrComments(num, { repo: slug, exec: (_file, args) => gh(args) });
    let standingRuling = null;
    try {
      // Both default readers log failed-read text; keep their diagnostics out of the drain log.
      const quiet = () => {};
      standingRuling = readStanding({ repo: slug, pr: { number: num, headRefOid: headSha, comments } }, {
        readRuling: (repo) => readStandingRuling(repo, { log: quiet }),
        cardOnly: (target) => headIsCardOnly(target, { readNet: (row) => readHumanSurfaceNetFiles(row, { log: quiet }) }),
      }) ?? null;
    } catch { /* no automatic credit */ }
    const read = readEvidence({ repo: slug, pr: num, head: headSha, env });
    if (!read || typeof read !== 'object' || Array.isArray(read)) throw new Error('unreadable evidence');
    const evidence = settleUnknownEvidenceByComment(read, comments, num, headSha, live.reviews);
    let reason = redTeamEnqueueHold({ ...evidence, comments, pr: num, head: headSha, repo: slug, env, standingRuling });
    // As in queue admission, the check owns pending states, but its snapshot cannot cancel a live break
    // or unknown evidence. Both/drain-scan keep the existing result wait and review hand-off.
    if (checkRunOnly && !reason?.includes('requiring send-back') && evidence.ok !== false) reason = checkHold;
    if (!reason) return null;
    // A missing check still needs the review hand-off when no review or run exists to produce it.
    const handed = handToReview({ slug, num, live, evidence, gh, log });
    return `${reason} (kind ${kind.kind}: ${kind.reason})${handed}`;
  } catch (e) { return `red-team evidence unreadable (${errorCode(e)}); inspect run evidence and comments`; }
}

/** The way out for a head nobody reviews: see the file header. Only ever adds a hold label. */
function handToReview({ slug, num, live, evidence, gh, log }) {
  const names = Array.isArray(live.labels) ? live.labels.map((l) => String(l?.name ?? l)) : null;
  if (!names || names.some((name) => name.startsWith('review:'))) return '';
  if (evidence?.ok === false || evidence?.loopPayload || evidence?.inFlight || evidence?.queued || evidence?.scheduled || evidence?.recorded) return '';
  try {
    gh(['pr', 'edit', String(num), '--repo', slug, '--add-label', AWAITING_REVIEW]);
    return `; no review to start a red team from, so ${AWAITING_REVIEW} was added`;
  } catch (e) {
    log(`  ⚠ ${slug}#${num} ${AWAITING_REVIEW} not added (${errorCode(e)}): add it by hand so the red team gets a review to start from`);
    return '';
  }
}

/**
 * The drain's hook, inside its land lock: the request about to be merged and every unmerged other half of its couple
 * (`halves`), including queued peers. Mixed couples are checked in either entry order so neither member is
 * submitted with an uncleared peer. After all evidence reads, refresh every member's head and labels at admission.
 * Queue-only requests keep their own admission gate.
 * @returns {{skipped:string, reason:string}|null}
 */
export function directMergeRedTeamGate({ c, halves = [], headSha, localSlug, enqueues, env, hold = directMergeRedTeamHold }) {
  if (enqueues(c.repo) && halves.every((x) => enqueues(x.repo))) return null;
  const kindExempt = new Set();
  for (const labelsOnly of [false, true]) {
    // Refresh the candidate last so no peer reads sit between its last label check and the merge.
    for (const x of labelsOnly ? [...halves, c] : [c, ...halves]) {
      const slug = x.repo || localSlug;
      const reason = hold({ slug, num: x.num, headSha: x === c ? headSha : x.listedHeadSha || x.headSha,
        usesMergeQueue: enqueues(x.repo), labelsOnly, recheckKind: labelsOnly && kindExempt.has(x), onKindExempt: () => kindExempt.add(x), env });
      if (reason) return { skipped: DIRECT_MERGE_HOLD, reason: `${x.repo ? `${x.repo}#` : '#'}${x.num}: ${reason}` };
    }
  }
  return null;
}
