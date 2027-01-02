#!/usr/bin/env node
/**
 * @file scripts/operations/review-loop-cli.mjs
 * @description #3072's REMAINING SLICE, MADE CALLABLE — drives ONE `review-pr` run unattended, using
 * `we:scripts/lib/review-loop-policy.mjs`'s ratified confirm policy, and files a notification either way the
 * policy leaves a debt behind: the queued-accept notice when it DECLINES a clean `accept` (`review:human`) — or,
 * since the #2749 fix (2026-09-26), MECHANICALLY FILES the owed prevention guard(s) as a real backlog card
 * through the declared `file-item` operation and resumes the SAME run with `accept` itself, when the verdict is
 * `prevention-outstanding` on the agent-addressed (`review:pending`) tier. That second case is NEVER surfaced to
 * a human (2026-09-26 scope ruling: filing the follow-up is not a decision an operator needs to make) — see
 * `review-loop-policy.mjs`'s header for the full account of why `#3442`'s old mechanical-accept-without-filing
 * was reversed and replaced rather than merely reverted.
 *
 *   node scripts/operations/review-loop-cli.mjs --pr=1234 --repo=web-everything/web-everything --cwd=<a lane>
 *   node scripts/operations/review-loop-cli.mjs --resume=<run-id> --repo=web-everything/web-everything --pr=1234
 *
 * WHY THIS IS A SEPARATE ENTRY POINT FROM `run.mjs review-pr`, NOT A FLAG ON IT. `runOperationCli`
 * (`we:scripts/operations/cli-adapter.mjs`) drives every declared operation for a HUMAN at a terminal — it
 * calls `driveRun` with `attemptedBy: 'human'` and no `autoConfirm`, which is exactly right for that caller.
 * Threading an `--unattended` flag through the GENERIC adapter would let every OTHER declared operation opt
 * into a review-specific policy it knows nothing about — the same "a declaration's own concern leaking into
 * the shared adapter" shape `review-pr.mjs` itself refuses at its `read` step (`assertMandatoryLensSeated`
 * lives on the declaration, not on `cli-adapter.mjs`). So this operation's unattended path gets its own thin
 * entry point, the same way `we:scripts/operations/dispatch-abort.mjs` is its own plain module rather than a
 * mode of `run.mjs`.
 *
 * WHAT THIS FILE OWNS, AND ONLY THIS: wiring `driveRun`'s generic `autoConfirm` seam to the CONCRETE policy,
 * filing the queued-accept notification when that policy declines a clean accept, and — the #2749 addition —
 * mechanically filing the owed prevention card + auto-resuming to accept when the policy declines a
 * `prevention-outstanding` verdict. Everything else is reused, not re-derived: `run.mjs`'s own operation table
 * (`resolveOperation`, `createCliJudgeFactory`) builds the exact same declaration/registry/sinks/judge the human
 * CLI uses (for BOTH `review-pr` and, now, the nested `file-item` call), and
 * `we:scripts/operations/cli-adapter.mjs`'s own `parseOperationArgv` / `renderOutcome` / `runOperationCli` /
 * `restartCommand` render every stop this shares with the human path — so a bug fixed in either place is fixed
 * here too, and the two callers can never quietly drift on what a stop MEANS.
 *
 * THE ROUND CAP NEEDS NOTHING NEW HERE (see `review-loop-policy.mjs`'s header for the full account): by the
 * time this file sees a run, `run.verdict.loop` is already `converged` / `in-progress` / `exhausted` /
 * `escalated`, computed by `deriveLoopOutcome` off the verdict ledger's own history. `--json` already prints
 * it (`outcomePayload`'s `verdict` field IS the whole `reduce` finding). This file's plain-text output names
 * it explicitly anyway, so a human skimming stdout for "did this bounce cleanly or run out of rounds" is not
 * forced to parse JSON to find out.
 *
 * ONE ROUND PER INVOCATION, DELIBERATELY. Re-judging the SAME diff twice in one process is not what the round
 * cap is FOR — round N+1 exists only once the diff has actually changed (a fix landed), which happens in a
 * different process entirely. So this script drives exactly one read→judge→judgeSecurity→reduce→confirm
 * [→record] pass and exits; the loop ACROSS rounds is realized by re-invoking it once the PR's diff moves —
 * `#3279`'s dispatched session's job every time it runs, never a `while` loop inside this file. The ONE
 * exception is the mechanized prevention-filing branch below, which resumes the SAME run a second time within
 * THIS SAME invocation — that is not a second round (the diff has not changed), it is completing the ONE round
 * that was already decided, the same way a human's own `--answer=accept` resume would.
 *
 * IMPURE: spawns jurors (via the injected judge), writes run records, files a real backlog card through
 * `file-item` on a `prevention-outstanding` verdict, and — only on a queued clean accept — appends one line to
 * the learnings pool. Everything DECISION-shaped is imported from a pure module (`review-loop-policy.mjs`);
 * nothing here decides, it only wires and reports.
 */

import { isCardOnlyDiff } from '../ci-card-only.mjs';
import { readdirSync, readFileSync, existsSync, mkdirSync, fstatSync, openSync, writeSync, closeSync, constants as fsConstants } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  cwdFlagValue, driveRun, hasJsonFlag, outcomePayload, parseOperationArgv, renderOutcome, runOperationCli,
} from './cli-adapter.mjs';
import { startRun, runStatus, rewindRunToStep, sanitizeRunFindings } from './engine.mjs';
import { createFileRunStore, newRunId, newReviewRunId } from './run-store.mjs';
import { REPO_ROOT as SCAFFOLD_ROOT } from './scaffold-io.mjs';
import { resolveOperation, createCliJudgeFactory } from './operation-bindings.mjs';
import { appendEntry } from '../conveyor/learnings-drop.mjs';
import {
  acceptResumeCommand, buildAcceptQueueEntry, buildPreventionFilingInput, buildPreventionQueueEntry, preventionHeadMarker,
  cardCoversGuard, isPreventionOutstandingClear, isPreventionOutstandingParked, isQueuedAcceptStop, reviewLoopAutoConfirm,
  buildFollowUpQueueEntry, splitRoundCardsFilingInput,isRoundCardsParked, roundCardsAcceptReason, roundCardsByKeyLine, roundCardsDecision, roundCardsFindingsFingerprint,
  roundCardsFindingsMarker, roundCardsHeadMarker, roundCardsHeldKeys, roundCardsFindingKeys, roundCardsFilingKey, roundCardsOpeningLine, roundCardsLineNumbers, postAcceptAdvisoryDecision, ROUND_CARD_RULES,
} from '../lib/review-loop-policy.mjs';
import { resolveReviewRedTeamOnSkip } from '../lib/review-red-team-on-skip.mjs';
import { resolvePostAcceptAdvisorySettings } from '../lib/post-accept-advisory-settings.mjs';
import { recordPostAcceptAdvisoryShadow, recordPostAcceptAdvisoryLoops, recordPostAcceptAdvisoryRating } from './review-pr-io.mjs';
import { unattendedAcceptableVerdict, unattendedAcceptHold, unattendedAcceptPolicy } from '../lib/unattended-review-accept.mjs';
import { referralCardReadable } from '../lib/referral-card-readable.mjs';
import { hasUncapturedPrevention } from '../lib/jury-core.mjs';
import { RESUME_MAX_ATTEMPTS, ciHeldRecordRetryCountersValid, findResumableParkedRun, refusedReferralsAreRuled, persistRetryBudgetSpent, readReviewRunEvidence, reviewRunEvidence } from '../conveyor/review-referral-hold.mjs';
import { execFileSyncThrottled } from '../lib/gh-throttle.mjs';
import { readCompletePrComments } from '../conveyor/pr-comments-complete.mjs';
import { writeAllSync } from '../lib/write-all-sync.mjs';
import { publishAttention } from './needs-you-feed.mjs';
import { claimCodexAttempt, readCodexUsageLimitHold } from '../conveyor/run-quality-record.mjs';
import { createClaudeLimitHold } from '../lib/claude-limit-hold.mjs';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { DEFAULT_LENS, REVIEW_EFFECTS, SECURITY_SEAT_STEP, scopedRereviewFacts, seatSecurityForTouchSet, securitySeatFromRun } from './review-pr.mjs';
import { parallelSeatsEnabled, seatsByTouchSetEnabled, resolveCardOnlyReviewSettings } from '../lib/review-seat-settings.mjs';
import { classifyFromGit, resolveUiFastLaneSettings } from '../lib/review-ui-fast-lane.mjs';
import { planReviewDispatch } from './review-dispatch.mjs';
import { readRequestOwner } from '../lib/request-owner-io.mjs';
import { OWN_REQUESTS_ONLY } from '../lib/our-account.mjs';
import { repoKeyForSlug } from '../lib/constellation-repos.mjs';
import { READ_SINK_ENV, withReadSink } from '../lib/review-speculative-red-team.mjs';
// #4493 — this file's own mechanized prevention filing had the SAME orphaned-card bug `we:scripts/review-set-
// label.mjs#fileApprovalPreventionCard` was fixed for under #4317: `fileItemForPrevention` below drives
// `file-item` IN PROCESS, against whatever checkout is running the review daemon (routinely a read-only clone,
// never committed, never pushed). `fileItemForPreventionViaLandingJob` (below) routes through the SAME shared
// detached-landing-job seam #4317's caller already uses, extracted to this leaf for exactly this reuse.
import { spawnPreventionLandingJob } from '../lib/prevention-landing-job.mjs';
import { boundCardText, CARD_TEXT_CAPS, failureKind } from './land-prevention-card.mjs';
import { createFileOutbox, outboxBeside, outboxKey, OUTBOX_MAX_TRIES } from '../lib/follow-up-outbox.mjs';
import { automationStateRoot } from '../lib/automation-home.mjs';
import { DEFAULT_REPO_KEY, ghRepoSlug } from '../lib/constellation-repos.mjs';
import { detachedHandlePid } from './detached-dispatch.mjs';
import { latestAcceptRecord } from '../lib/accept-carry-forward.mjs';
import { REVIEW_LABELS } from '../lib/review-labels.mjs';

/** The operation this driver always runs. Not a flag: this file has exactly one job. */
export const REVIEW_LOOP_OP = 'review-pr';

/**
 * #xu2pp2m — WHO A RUN THROUGH THIS ENTRY POINT IS ATTRIBUTED TO, when the caller named nobody.
 *
 * `review-pr`'s `actor` field defaults to `'operator'` (`we:scripts/operations/review-pr.mjs`), which is
 * exactly right for `run.mjs review-pr` — a HUMAN at a terminal answering `confirm` themselves. It is exactly
 * WRONG here: this file is the unattended driver, it already tells `driveRun` `attemptedBy: 'agent'`, and
 * nothing about the run involves an operator at all. Live-caught 2026-09-12 (PR #2122): a fully mechanical
 * clear recorded its durable verdict as `Recorded by operator.` and its operator notice as
 * `PR … — human review accepted by operator.` — a machine-made clear, indistinguishable downstream from one a
 * person actually looked at.
 *
 * THE DEFAULT MOVES, THE FLAG DOES NOT. A caller who passes `--actor=<name>` still gets exactly that name
 * (`applyUnattendedActorDefault` only fills in an absent one), so the human-driven `--resume … --answer=accept`
 * ceremony — which goes through this file too, with `--actor=` supplied — is unchanged.
 */
export const UNATTENDED_REVIEW_ACTOR = 'agent (unattended review-loop)';

/**
 * PURE — the input a run started through this driver should carry. Fills `actor` with
 * {@link UNATTENDED_REVIEW_ACTOR} only when the invocation named none.
 *
 * WHY IT READS RAW `argv` AND NOT `parsed.input.actor`. The declaration's own `default: 'operator'` has
 * ALREADY been applied by the time `parseOperationArgv` returns, so `parsed.input.actor === 'operator'` is
 * indistinguishable between "nobody said" and "somebody typed `--actor=operator`". Raw argv is the only place
 * that distinction still exists — the same reason `cwdFlagValue`/`hasJsonFlag` read argv directly.
 *
 * @param {object} input - `parseOperationArgv`'s `input`.
 * @param {string[]} argv
 * @returns {object}
 */
export function applyUnattendedActorDefault(input, argv = []) {
  const named = argv.some((t) => typeof t === 'string' && (t === '--actor' || t.startsWith('--actor=')));
  if (named) return input;
  return { ...input, actor: UNATTENDED_REVIEW_ACTOR };
}

/**
 * A `fileItem` BINDING (#2749) THAT DRIVES `file-item` IN PROCESS, exactly the way `run.mjs file-item --json
 * --title=… …` would from a terminal (same `resolveOperation`/`runOperationCli` this file already uses for
 * `review-pr` itself). `file-item` has no `confirm`/`judge` step (every step is `compute`/`effect`), so this
 * always settles in ONE `driveRun` sweep — no `makeJudge`, no resume.
 *
 * NO LONGER `runReviewLoopOnce`'s PRODUCTION DEFAULT (#4493). This writes the filed card into `file-item`'s own
 * root — wherever THIS process's checkout is, which for the real caller (the review daemon) is routinely a
 * read-only clone that never commits or pushes: the exact bug `we:scripts/review-set-label.mjs
 * #fileApprovalPreventionCard` was fixed for under #4317, just via this file's own separate caller (74 orphaned
 * `backlog/x*.md` cards in `~/workspace/wev-review-daemon` as of 2026-09-29, from BOTH callers). Kept, still
 * exported and tested, as a plain in-process binding a caller genuinely running inside its own writable lane
 * could still choose to inject; the production default is {@link fileItemForPreventionViaLandingJob}.
 *
 * A FRESH `createFileRunStore()` PER CALL, not the caller's own `review-pr` store: `file-item` is a DIFFERENT
 * operation with its own run-record namespace (`we:scripts/operations/run-store.mjs` keys records by run id,
 * which `newRunId(declaration.name)` already scopes per-operation) — reusing the review-pr store would work by
 * accident (`driveRun` starts a fresh run either way) but would mix two operations' records under one store
 * instance for no reason. `.operations/runs/` is gitignored, so this leaves no stray file in the diff.
 *
 * @param {{title:string,kind:string,size:string,digest:string,scope:string,parent:string,queue:string}} input -
 *   {@link module:review-loop-policy.buildPreventionFilingInput}'s own output.
 * @param {{resolve?: Function, run?: Function, makeStore?: Function}} [deps] - test seams only; production
 *   always uses the real `resolveOperation`/`runOperationCli`/`createFileRunStore`.
 * @returns {Promise<{code:number, lines:string[]}>}
 */
export async function fileItemForPrevention(input, {
  resolve = resolveOperation, run = runOperationCli, makeStore = createFileRunStore,
} = {}) {
  const argv = buildFileItemArgv(input);
  const { declaration, registry, sinks } = resolve('file-item', { json: true });
  return run({
    declaration, argv, registry, store: makeStore(), sinks, newRunId: () => newRunId('file-item'),
  });
}

/**
 * THE PRODUCTION `fileItem` BINDING (#4493) — routes the review-loop's own mechanized prevention filing through
 * the SAME detached landing job (`we:scripts/operations/land-prevention-card.mjs`, #4317) that `we:scripts/
 * review-set-label.mjs#fileApprovalPreventionCard`'s approval-time caller already uses, via the shared leaf
 * {@link module:prevention-landing-job.spawnPreventionLandingJob}, instead of {@link fileItemForPrevention}'s
 * in-process `file-item` drive. See this file's own header import comment for the bug this closes.
 *
 * SHAPED TO MATCH {@link fileItemForPrevention}'s OWN RETURN CONTRACT `{code, lines}` so every downstream
 * reader in `runReviewLoopOnce` (`parseFiledPayload`, the `filed?.code !== 0` refusal check) needs no new
 * plumbing: a successful spawn synthesizes a `file-item`-shaped JSON line carrying `queued: true` and the job's
 * own tracking handle in place of a real card number — not known yet, since the job lands the card later, on
 * its own time, exactly like the approval-time caller's own "queued for landing" case; a failed spawn reports a
 * non-zero `code`, which the EXISTING refusal path already handles unchanged.
 *
 * @param {{title:string,kind:string,size:string,digest:string,scope:string,parent:string,queue:string}} input -
 *   {@link module:review-loop-policy.buildPreventionFilingInput}'s own output.
 * @param {{spawnJob?: Function}} [deps] - `spawnJob` is injectable (same shape as
 *   {@link module:prevention-landing-job.spawnPreventionLandingJob}) so a test asserts the argv with no real
 *   subprocess and no real `backlog/` write in the calling checkout; production always uses the real one.
 * @returns {Promise<{code:number, lines:string[]}>}
 */
export async function fileItemForPreventionViaLandingJob(input, { spawnJob = spawnPreventionLandingJob } = {}) {
  const filed = spawnJob(input, { sessionPrefix: 'review-loop-prevention' });
  if (!filed.ok) {
    return { code: 1, lines: [filed.error ?? 'land-prevention-card: unknown spawn failure'] };
  }
  return {
    code: 0,
    lines: [JSON.stringify({
      verdict: { num: null, rel: null }, queued: true, handle: filed.handle, session: filed.session,
    })],
  };
}

/**
 * THE `file-item` ARGV {@link fileItemForPrevention} DRIVES — split out and PURE so a test can pin it against
 * the real `file-item` declaration's own parse (PR #2766 advisory: the production binding had no test).
 *
 * NO `--cwd`, DELIBERATELY. The review loop's own `--cwd` is the JUROR's lane — a clone checked out at the
 * PR under review (`cwdFlagValue`'s doc). Filing the owed card THERE would write it into the very diff being
 * judged, and `file-item` has no juror so its parse refuses `--cwd` outright (`JUROR_FLAGS`). The card belongs
 * to `file-item`'s own root, the same place a human's `run.mjs file-item` would put it.
 *
 * @param {{title:string,kind:string,size:string,digest:string,scope:string,parent:string,queue:string}} input
 * @returns {string[]}
 */
export function buildFileItemArgv(input) {
  return [
    `--title=${input.title}`,
    `--kind=${input.kind}`,
    `--size=${input.size}`,
    `--digest=${input.digest}`,
    `--scope=${input.scope}`,
    ...(input.parent ? [`--parent=${input.parent}`] : []),
    `--queue=${input.queue}`,
    '--json',
  ];
}

/**
 * WHICH OWED GUARDS HAVE ALREADY BEEN FILED? (PR #2766 advisory.) The filing runs BEFORE the accept's effects,
 * so a label swap that fails AFTER a successful filing leaves the run `effect-halted`; the next unattended round
 * reaches `prevention-outstanding` again and must neither file a second card for the same guards nor skip a
 * guard its fresh jury newly names.
 *
 * Matching is PER GUARD, not per card. The candidate cards are the backlog files carrying the same `# <title>`
 * heading (the title names `<repo>#<pr>`) and — when the head is pinned — the same reviewed head
 * ({@link preventionHeadMarker}); a push moves the head, so a later round on new code still files its own
 * card. A guard is covered when some candidate card contains its {@link preventionGuardAnchor} — its
 * `file:line`, not the juror's prose, which a fresh jury rewords. With no pinned head (a degraded read), every
 * same-title card is a candidate, and the anchor still keeps a reworded retry from filing again. A resolved or
 * closed card is never a candidate. Known trade-off: a DIFFERENT guard at the exact same `file:line` counts as
 * covered, and the same guard cited one line off is filed again.
 *
 * @param {{title: string}} input - {@link module:review-loop-policy.buildPreventionFilingInput}'s output.
 * @param {{root?: string, head?: (string|null), findings?: Array<object>}} [o] - the repo root `file-item`
 *   writes under (defaults to its own `REPO_ROOT`), the pinned head the review judged, and the verdict's findings.
 * @returns {{filed: Array<{num: string, path: string}>, uncovered: Array<object>}} the candidate cards that
 *   cover at least one owed guard, and the owed guards none of them covers.
 */
export function findFiledPreventionCard({ title }, { root = SCAFFOLD_ROOT, head = null, findings = [] } = {}) {
  const owed = (Array.isArray(findings) ? findings : []).filter(hasUncapturedPrevention);
  const dir = join(root, 'backlog');
  let names;
  try {
    names = readdirSync(dir).filter((n) => n.endsWith('.md'));
  } catch {
    return { filed: [], uncovered: owed };
  }
  const heading = `# ${title}\n`;
  const source = /\(from (\S+#\d+) review\)$/.exec(title)?.[1];
  const legacyHeading = source ? `# File the prevention guard(s) owed by ${source}'s independent review` : null;
  const cards = [];
  for (const name of names) {
    let text;
    try {
      text = readFileSync(join(dir, name), 'utf8');
    } catch {
      continue;
    }
    const actualHeading = /^# .+$/m.exec(text)?.[0];
    if (actualHeading !== heading.trimEnd() && !(source && (
      actualHeading === legacyHeading || actualHeading?.endsWith(` (from ${source} review)`)))) continue;
    if (head && !text.includes(preventionHeadMarker(head))) continue;
    // A closed card tracks nothing any more — a guard it named is owed again.
    if (/^status:\s*"?(?:resolved|closed|done|wontfix|superseded)\b/m.test(text.split(actualHeading)[0])) continue;
    cards.push({ num: name.replace(/-.*$/, '').replace(/\.md$/, ''), path: `backlog/${name}`, text });
  }
  const covers = (card, f) => cardCoversGuard(card.text, f);
  return {
    filed: cards.filter((c) => owed.some((f) => covers(c, f))).map(({ num, path }) => ({ num, path })),
    uncovered: owed.filter((f) => !cards.some((c) => covers(c, f))),
  };
}

/**
 * Reads `file-item --json`'s payload out of its stdout lines without ever throwing: a warning line (e.g. a Node
 * deprecation notice) may precede the JSON, which may itself span several lines. Tries each line, then the text
 * from the first line starting with `{` to the end; returns `{}` when nothing parses.
 *
 * @param {string[]} lines
 * @returns {object}
 */
export function parseFiledPayload(lines = []) {
  const tryParse = (text) => {
    try {
      const v = JSON.parse(text);
      return v && typeof v === 'object' ? v : null;
    } catch {
      return null;
    }
  };
  for (const line of lines) {
    const v = tryParse(line);
    if (v) return v;
  }
  const start = lines.findIndex((l) => l.trimStart().startsWith('{'));
  return (start === -1 ? null : tryParse(lines.slice(start).join('\n'))) ?? {};
}

/** The step a ruled, parked review is rewound to: the one that reads the rulings off the thread and re-reduces. */
/** The backlog cards, name and text; one that cannot be read is left out. */
export function readBacklogCards(root = SCAFFOLD_ROOT) {
  let names;
  try { names = readdirSync(join(root, 'backlog')).filter((n) => n.endsWith('.md')); } catch { return []; }
  return names.flatMap((name) => {
    try { return [{ name, text: readFileSync(join(root, 'backlog', name), 'utf8') }]; } catch { return []; }
  });
}

/**
 * A view of the run store that lists and reads each record once per start; what is written through it is seen. A run is
 * read with the receipts kept for it beside the outbox ({@link fileRoundCardParts} writes them there, not on the run).
 */
function readingOnce(store, outbox) {
  let ids;
  const records = new Map();
  const writeTo = (target) => (run) => { target.write(run); records.set(run.id, run); if (ids && !ids.includes(run.id)) ids = [...ids, run.id]; };
  const withReceipts = (run) => {
    const kept = run ? outbox.kept(run.id) : [];
    return kept.length ? { ...run, input: { ...run.input, roundCardsParts: [...(run.input?.roundCardsParts ?? []), ...kept] } } : run;
  };
  const view = {
    list: () => (ids ??= store.list()),
    read: (id) => { if (!records.has(id)) records.set(id, store.read(id)); return withReceipts(records.get(id)); },
    write: writeTo(store),
    // Past the once-per-start copy, for a run another process may have written since.
    reread: (id) => { records.delete(id); return view.read(id); },
    // For a run the drive handed back, which did not come through `read`.
    withReceipts,
  };
  // For runs of earlier starts: the plain store under a read sink, so only this start's own run is ever sunk.
  view.unsunk = { ...view, write: writeTo(store.unsunk ?? store) };
  return view;
}

/**
 * Cards 5471 / 5470 — HAS THIS ROUND'S FOLLOW-UP CARD ALREADY BEEN FILED? A retry after an accept that failed part-way
 * must not file a second card. A candidate is an open backlog card with the same `# <title>` heading (the title names
 * the PR, the rule and the round), when the head is pinned the same reviewed-head marker, and — PR #4714 review — when
 * a fingerprint is given the same finding-set marker, so a same-head rerun that raises a different or extra finding
 * never reuses a card that omits it.
 * @param {{title: string}} input - {@link module:review-loop-policy.buildRoundCardsFilingInput}'s output.
 * @param {{root?: string, head?: string|null, fingerprint?: string|null}} [o]
 * @returns {{num: string, path: string}|null}
 */
export function findFiledRoundCardsCard({ title, digest = '' }, { root = SCAFFOLD_ROOT, head = null, fingerprint = null,
  cards = () => readBacklogCards(root) } = {}) {
  const want = `# ${title}\n\n${digest}`;
  for (const { name, text } of cards()) {
    if (/^# .+$/m.exec(text)?.[0] !== `# ${title}`) continue;
    const opening = roundCardsOpeningLine(text);
    if (!opening || (head && !opening.includes(roundCardsHeadMarker(head)))) continue;
    if (fingerprint && !opening.includes(roundCardsFindingsMarker(fingerprint))) continue;
    // Every finding the card would be built with stands on it: its id and its line.
    const held = roundCardsHeldKeys(text);
    if (!roundCardsHeldKeys(want).every((k) => held.includes(k))) continue;
    if (roundCardsLineNumbers(text).size < roundCardsLineNumbers(want).size) continue;
    if (/^status:\s*"?(?:resolved|closed|done|wontfix|superseded)\b/m.test(text)) continue;
    return { num: name.replace(/-.*$/, '').replace(/\.md$/, ''), path: `backlog/${name}` };
  }
  return null;
}

/**
 * PR #4714 review — THE FILING RECEIPT A RUN KEEPS, so a retry after an accept that failed part-way reuses the filing
 * instead of enqueueing a second card. The backlog scan above cannot see a card still `queued` for landing, so the
 * receipt is persisted on the run (`input.roundCardsFiling`) BEFORE the accept is driven. PURE. A receipt answers a
 * retry only for the SAME reviewed head and finding set; anything else (absent, malformed, stale) is no receipt.
 * A receipt for a card still QUEUED expires after {@link QUEUED_RECEIPT_TTL_MS}: nothing here can see whether the
 * landing job died, so past the TTL the landed-card scan alone decides and a dead job's findings are filed again
 * instead of being accepted with no card ever landing.
 * @param {unknown} receipt - `run.input.roundCardsFiling`.
 * @param {{head?: string|null, fingerprint: string, nowMs?: number}} o
 * @returns {{num: string|null, path: string|null, queued: boolean, handle: string|null}|null}
 */
export function retainedRoundCardsReceipt(receipt, { head = null, fingerprint, nowMs = Date.now() } = {}) {
  if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt)) return null;
  if ((receipt.head ?? null) !== (head ?? null) || !fingerprint || receipt.fingerprint !== fingerprint) return null;
  const text = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v) : null);
  const out = { num: text(receipt.num), path: text(receipt.path), queued: receipt.queued === true, handle: text(receipt.handle),
    at: typeof receipt.at === 'string' ? receipt.at : null, ...(receipt.owed === true ? { owed: true } : {}),
    // The one-time token of the claim the job was started under: see {@link jobHolds}.
    ...(typeof receipt.claim === 'string' ? { claim: receipt.claim } : {}) };
  if (out.queued && !out.path) {
    const age = nowMs - Date.parse(receipt.at);
    if (!Number.isFinite(age) || age < 0 || age > QUEUED_RECEIPT_TTL_MS) return null;
  }
  return out.path || out.queued ? out : null;
}

/** How long a receipt for a still-queued card answers a retry (a landing job needs a lane and a PR to merge). */
export const QUEUED_RECEIPT_TTL_MS = 6 * 60 * 60 * 1000;

/**
 * PR #4714 review — THE RECEIPT, FOUND ACROSS RUNS. The real retry after an accept that failed part-way is a FRESH run
 * on the same head (the halted run cannot be resumed: its label swap is not idempotent), so it has a new id and none of
 * the first run's input. Scan the run store for a prior `review-pr` run on this PR that kept a receipt for this head
 * and finding set. The current run is in the store too, so one scan covers both. Runs only on the rare round-cards path,
 * and only after the landed-card scan missed. An unreadable record is skipped, never fatal.
 * Only records whose id starts `<op>-` are read (the id `newRunId(op)` mints, as `readReviewRunEvidence` assumes), so the
 * shared runs directory's other operations are never parsed.
 * @param {{store: {list(): string[], read(id: string): (object|null)}, repo: string, pr: number|string,
 *   head?: string|null, fingerprint: string, op?: string, nowMs?: number}} o
 * @returns {ReturnType<typeof retainedRoundCardsReceipt>}
 */
export function findRetainedRoundCardsReceipt({ store, repo, pr, head = null, fingerprint, op = 'review-pr', nowMs = Date.now() }) {
  return retainedReceiptsOfRuns({ store, repo, pr, head, fingerprint, op, nowMs })[0] ?? null;
}

/** Every receipt that the runs of this request keep for this head and finding set. */
function retainedReceiptsOfRuns({ store, repo, pr, head, fingerprint, op, nowMs }) {
  let ids;
  try { ids = store.list(); } catch { return []; }
  return ids.filter((id) => id.startsWith(`${op}-`)).flatMap((id) => {
    let prior;
    try { prior = store.read(id); } catch { return []; }
    if (prior?.op !== op || String(prior.input?.repo) !== String(repo) || String(prior.input?.pr) !== String(pr)) return [];
    return runReceipts(prior, { head, fingerprint, nowMs });
  });
}

/** The receipts a run keeps for this finding set: its own, and those of single parts of a split filing. PURE. */
function runReceipts(run, o) {
  const parts = Array.isArray(run?.input?.roundCardsParts) ? run.input.roundCardsParts : [];
  return [run?.input?.roundCardsFiling, ...parts].map((receipt) => retainedRoundCardsReceipt(receipt, o)).filter(Boolean);
}

const runReceipt = (run, o) => runReceipts(run, o)[0] ?? null;

/**
 * The receipt of a whole set, from those of its parts: the oldest one still queued without a path, else the first. A set
 * with a part still queued must expire like one queued card, or a dead landing job's findings are never filed again. PURE.
 */
function receiptOfSet(receipts) {
  const waiting = receipts.filter((r) => r.queued === true && !r.path);
  return waiting.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0] ?? receipts[0];
}

/** Does the filer keep the whole card? It cuts a longer digest or scope. PURE. */
function fitsCard({ digest, scope }) {
  return boundCardText(digest, Number.MAX_SAFE_INTEGER).length <= CARD_TEXT_CAPS.digest && scope.length <= CARD_TEXT_CAPS.scope;
}

/** What a card that cannot be built is missing. */
const NO_SCOPE = 'no follow-up finding cites a file, so the card has no scope';
const TOO_LARGE = 'a follow-up finding is too large for a card';

/** The kept receipt for a whole set of findings, or null. While any part still has a record, that record decides. */
function keptWholeSet({ parts, cards, outbox, run, store, op, repo, pr, head, fingerprint, nowMs }) {
  if (parts.some((p) => outbox.has({ repo, pr, head, part: p.fingerprint }))) return null;
  const kept = retainedRoundCardsReceipt(run.input?.roundCardsFiling, { head, fingerprint, nowMs })
    ?? findRetainedRoundCardsReceipt({ store, repo, pr, head, fingerprint, op, nowMs });
  // One claim cannot speak for every part of a set: while a card is only queued, the parts are asked one by one.
  return kept && queuedOnly(kept) ? null : kept;
}

/** A receipt that shows a job, not a card. PURE. */
const queuedOnly = (receipt) => receipt.queued === true && !receipt.path;

/**
 * Is the job of this queued receipt at work? Only while the live claim is the very one it was started under (its
 * one-time token, never a process number alone) and that claim has passed to the job. No token: nothing shows it.
 */
function jobHolds({ claim, handle }, outbox) {
  const job = detachedHandlePid(handle);
  return Boolean(claim) && Boolean(job)
    && outbox.list().records.some((r) => r.claim?.token === claim && r.claim.pid === job && outbox.live(r.claim));
}

/** May this receipt be taken for its findings: it shows a card, or a job at work. */
const counts = (receipt, outbox) => !queuedOnly(receipt) || jobHolds(receipt, outbox);

/** Of all receipts that answer for these findings: a card first, else one whose job is at work. */
const standsIn = (receipts, outbox) => receipts.find((r) => r.path) ?? receipts.find((r) => counts(r, outbox)) ?? null;

/**
 * A queued receipt kept before the outbox (no `owed` mark) is still owed: written down, held by its job while that runs.
 * A marked one had its record, which goes only when the card is there.
 */
function oweQueuedReceipts({ outbox, runId, repo, pr, head, receipts }) {
  for (const receipt of receipts.filter((r) => queuedOnly(r) && !r.owed)) {
    const ident = { repo, pr, head, part: receipt.fingerprint, keys: receipt.identities };
    if (outbox.has(ident)) continue;
    const key = outbox.owe(ident, runId);
    const job = detachedHandlePid(receipt.handle);
    if (!job || !outbox.live({ pid: job })) continue;
    const claim = outbox.claim(ident, runId);
    if (claim.ok) outbox.handOver(key, job, claim.token);
  }
}

/** The records of this request and commit that still owe one of these findings. */
function recordsHolding(outbox, { repo, pr, head }, keys) {
  return outbox.list().records.filter((r) => String(r.repo) === String(repo) && r.pr === Number(pr) && r.head === head
    && r.keys?.some((k) => keys.has(k)));
}

/**
 * File every part of a round's findings, each once. A part that a landed card or a kept receipt answers is reused; a
 * filed one is receipted on the run at once, so a retry after a later part failed does not file it again.
 * @returns {Promise<{run: object, receipts: object[], reused: boolean, unfiled: object[], error: string|null}>}
 */
async function fileRoundCardParts({ parts, prior = [], run, head, store, op, repo, pr, findFiled, fileItem, now, unfiledTo,
  outbox, budget, tellHeld }) {
  const receipts = [...prior];
  const unfiled = [];
  let latest = store.withReceipts(run);
  let reused = true;
  let error = null;
  let owed = 0;
  for (const part of parts) {
    const { input, fingerprint } = part;
    const ident = { repo, pr, head, part: fingerprint, keys: part.keys };
    let claim = null;
    try {
      const nowMs = Date.parse(now());
      const everyReceipt = () => [...runReceipts(latest, { head, fingerprint, nowMs }),
        ...retainedReceiptsOfRuns({ store, repo, pr, head, fingerprint, op, nowMs })];
      const receiptFor = () => standsIn(everyReceipt(), outbox);
      const landed = findFiled(input, { head, fingerprint: roundCardsFindingsFingerprint(part.cards) });
      if (landed) outbox.remove(outboxKey(ident));
      // A record still owed outranks a receipt: the job that receipt speaks of may be dead.
      const before = landed ? { num: landed.num, path: landed.path, queued: false, handle: null }
        : (outbox.has(ident) ? null : receiptFor());
      if (before) { receipts.push({ head, fingerprint, ...before, at: before.at ?? now() }); continue; }
      // One start files a bounded number of cards. The rest stays owed; before an accept, that holds the run.
      if (budget.left <= 0) {
        owed += 1;
        if (unfiledTo) outbox.owe(ident, run.id);
        else { error = 'more follow-up cards than one start files; the rest is filed by a later run'; unfiled.push(...part.cards); }
        continue;
      }
      // After an accept the tries are bounded; before one the run holds, so a person's retry is always tried.
      claim = outbox.claim(ident, run.id, { limit: unfiledTo ? OUTBOX_MAX_TRIES : Infinity });
      // A try that may have made a card is never repeated. Before an accept that is no card to accept on.
      if (claim.spent && !unfiledTo) {
        // Nothing else speaks for a run held before its accept, so a person is told, once.
        if (!claim.alerted && tellHeld?.()) outbox.alerted(claim.key);
        error = 'an earlier filing is unconfirmed';
        unfiled.push(...part.cards);
        continue;
      }
      // Somebody alive is filing it: that claim is used, and nothing is started twice.
      const made = claim.ok && claim.first ? receiptFor() : null;
      const taken = claim.ok ? (made && !queuedOnly(made) ? made : null) : receiptFor();
      // A claim alone is no card: before an accept the run holds; after one the card stays owed.
      if (!claim.ok && !taken) {
        if (unfiledTo) owed += 1;
        else { error = 'another start is filing this card'; unfiled.push(...part.cards); }
        continue;
      }
      if (taken) {
        if (claim.ok) outbox.remove(claim.key);
        receipts.push({ head, fingerprint, ...taken, at: taken.at ?? now(), ...(claim.ok ? {} : { owed: true }) });
        continue;
      }
      reused = false;
      // A card needs a scope; the landing job refuses an empty one before it does anything, so none is started.
      // A part that does not fit would be cut, and its receipt would count the lost words as filed.
      if (part.tooLarge || !String(input.scope ?? '').trim()) {
        error = part.tooLarge ? TOO_LARGE : NO_SCOPE;
        unfiled.push(...part.cards);
        outbox.release(claim.key, 'unclassified', { token: claim.token });
        continue;
      }
      budget.left -= 1;
      const record = outbox.pathFor(claim.key);
      const filed = await fileItem({ ...input, ...(unfiledTo ? { unfiled: unfiledTo } : {}),
        ...(record ? { outbox: record, outboxToken: claim.token } : {}) });
      if (filed?.code !== 0) {
        error = refusalClass('filing-refused', filed?.lines);
        unfiled.push(...part.cards);
        outbox.release(claim.key, failureKind((filed?.lines ?? []).join(' ')), { token: claim.token });
        continue;
      }
      let payload = {};
      // An answer that cannot be read: after an accept (`unfiledTo`) the card counts as filed; before one, it holds.
      try { payload = parseFiledPayload(filed.lines); } catch (e) { if (!unfiledTo) throw e; }
      const path = payload.verdict?.rel ?? null;
      // Filed after an accept with no readable path: kept as queued, so a resume does not file it again while it lives.
      receipts.push({ head, fingerprint, num: payload.verdict?.num ?? null, path,
        queued: payload.queued === true || (Boolean(unfiledTo) && !path), handle: payload.handle ?? null, at: now(),
        identities: part.keys, owed: true, claim: claim.token });
      // Kept even for a single card: a later run with other findings finds these by key. It is an entry of its own and no
      // write of the run, which may be another process's. Written before the record changes, so a stop between the two
      // leaves a record that the receipt answers, never a filed card with no trace.
      let unkept = null;
      try { outbox.keep(run.id, receipts.at(-1)); } catch (e) { unkept = e; }
      latest = { ...latest, input: { ...latest.input, roundCardsParts: [...(latest.input?.roundCardsParts ?? []), receipts.at(-1)] } };
      // The record goes only when the card is there: a queued job removes it itself; an answer that shows neither a card
      // nor a job is no proof, and is not repeated either.
      const job = detachedHandlePid(payload.handle);
      if (payload.queued === true) { if (job) outbox.handOver(claim.key, job, claim.token); }
      else if (path) outbox.remove(claim.key);
      else outbox.release(claim.key, 'unclassified', { token: claim.token, spent: true });
      if (unkept) throw unkept;
    } catch (e) {
      error = describeErrorClass('filing-failed', e);
      unfiled.push(...part.cards);
      // The record stays; only the claim is given back. A store that cannot be written has nothing to give back.
      try { if (claim?.ok) outbox.release(claim.key, failureKind(e), { token: claim.token }); } catch { /* the failure above is the report */ }
    }
  }
  // Filing takes a while: what the caller writes back starts from the run as it is saved now.
  // A run that cannot be read again fails the filing: the copy from before it is never written back.
  const saved = store.reread(run.id);
  if (!saved) throw new Error('the run is not there to read again');
  return { run: saved, receipts, reused, unfiled, error, owed };
}

/** The follow-up card decision of a run whose verdict leaves findings open, or null. PURE. */
function followUpDecision(run) {
  const cards = run?.verdict?.followUps;
  return cards?.length ? { rule: ROUND_CARD_RULES.NO_WAY_IN, round: run.findings?.read?.reviewRound ?? null, k: null, cards } : null;
}

/** Before an accept is published: write down every card it will owe. Throws when that cannot be written. */
function recordOwedFilings({ run, outbox, store, op, findFiled, findHeld, now }) {
  const decision = followUpDecision(run);
  if (!decision) return;
  const { repo, pr } = run.input;
  const head = run.findings?.read?.netBasis?.rev ?? null;
  // The parts the filing will make: what is filed already is owed nothing.
  const { parts, relies } = planRoundCardParts({ repo, pr, head, decision, run, store, op, findFiled, findHeld, now, outbox });
  for (const { fingerprint, keys } of parts) {
    const ident = { repo, pr, head, part: fingerprint, keys };
    // A receipt with no record left is a card already there: nothing is owed for it.
    if (!outbox.has(ident) && retainedReceiptsOfRuns({ store, repo, pr, head, fingerprint, op, nowMs: Date.parse(now()) })
      .some((r) => counts(r, outbox))) continue;
    outbox.owe(ident, run.id);
  }
  // A run that leans on a standing record is named on it, so a later start finds its published accept.
  for (const record of relies) outbox.owe(record, run.id);
}

/** Did this run's accept go out: its record step is complete, or the label stands as applied. PURE. */
const acceptPublished = (run) => run?.findings?.confirm === 'accept' && (Boolean(run.findings.record)
  || (run.effects ?? []).some((e) => e.type === REVIEW_EFFECTS.LABEL && e.status === 'applied'));

/**
 * A run of a record whose accept is confirmed but not noted locally, and stands on GitHub: a comment of a trusted
 * account names the head as reviewed, and the request shows the acceptance of exactly this head (it is at that head, and
 * labelled accepted or merged). The comment alone proves nothing: it is posted before the label. A label on a later head
 * accepts that head, not this one. Unclear leaves the record owed.
 */
function publishedOnThread({ runs, head, readThread, log }) {
  const run = head && runs.find((r) => r?.findings?.confirm === 'accept');
  if (!run) return null;
  try {
    const live = readThread(run.input, { acceptState: true });
    if (!latestAcceptRecord(live.comments, undefined, { sha: head.toLowerCase() })) return null;
    const accepted = String(live.headRefOid).toLowerCase() === head.toLowerCase()
      && (live.state === 'MERGED' || Boolean(live.labels?.some((l) => (l?.name ?? l) === REVIEW_LABELS.accepted)));
    return accepted ? run : null;
  } catch (e) {
    log(`follow-up outbox: the accept cannot be read, the filing stays owed (${describeErrorClass('accept-read', e)})`);
    return null;
  }
}

/**
 * The command's own run store: under a named read sink, only the read of the PR and repository this command was started
 * for is sunk.
 */
export const createCliRunStore = (argv, { base = createFileRunStore(), sinkPath = process.env[READ_SINK_ENV] } = {}) =>
  withReadSink(base, sinkPath, { request: { pr: argvFlag(argv, 'pr'), repo: argvFlag(argv, 'repo') } });

/** The command's own outbox: the filings owed outlive the process, beside the other state of the automation. */
export const createCliOutbox = () => createFileOutbox(join(automationStateRoot(), 'follow-up-outbox'));

/** Filings started per start of the loop, old and new together. */
export const OUTBOX_FINISH_PER_START = 3;
/** Records one start looks at. Each may cost a read of GitHub and of the run store, so the rest waits its turn. */
export const OUTBOX_LOOK_PER_START = 10;

/** The records in the order of this start: those after the one looked at last, then from the oldest again. PURE. */
function inTurn(records, last) {
  const order = (a, b) => String(a.at).localeCompare(String(b.at)) || String(a.key).localeCompare(String(b.key));
  const sorted = [...records].sort(order);
  const next = last ? sorted.findIndex((r) => order(r, last) > 0) : 0;
  return next > 0 ? [...sorted.slice(next), ...sorted.slice(0, next)] : sorted;
}

/**
 * The start of the loop finishes what earlier ones left owed: a record with no live claim, on a run whose accept was
 * published (see {@link acceptPublished} and {@link publishedOnThread}), is filed. A run not accepted, or accepted only
 * on its own record, published nothing, so its record waits. After {@link OUTBOX_MAX_TRIES} tries a person is told once and the record stays. One
 * record's failure never stops the others.
 */
async function finishOwedFilings({ outbox, store, op, findFiled, findHeld, fileItem, now, publishNeedsYou, log, budget,
  readThread }) {
  const report = (error) => log(`follow-up outbox: ${describeErrorClass('outbox', error)}`);
  const tell = (item) => { try { publishNeedsYou(item); return true; } catch (e) { report(e); return false; } };
  let listed;
  try { listed = outbox.list(); } catch (e) { report(e); return; }
  for (const key of listed.unreadable) {
    log(`follow-up outbox: record ${key.slice(0, 12)} cannot be read`);
    // Set aside only once the alert was taken: until then every start tells it again.
    if (!tell({ repo: ghRepoSlug(DEFAULT_REPO_KEY), pr: 0, head: key, kind: 'follow-up-record-unreadable', title: '',
      reason: 'a follow-up filing record cannot be read' })) continue;
    try { outbox.setAside(key); } catch (e) { report(e); }
  }
  // The acceptance evidence of one request and commit is read once per start, however many records ask for it.
  const evidence = new Map();
  const readOnce = (head) => (input, o) => {
    const id = JSON.stringify([String(input.repo), String(input.pr), head]);
    if (!evidence.has(id)) {
      try { evidence.set(id, { live: readThread(input, o) }); } catch (error) { evidence.set(id, { error }); }
    }
    const read = evidence.get(id);
    if (read.error) throw read.error;
    return read.live;
  };
  let turn = listed.records;
  try { turn = inTurn(listed.records, outbox.cursor('look')); } catch (e) { report(e); }
  for (const record of turn.slice(0, OUTBOX_LOOK_PER_START)) {
    if (budget.left <= 0) break;
    // Moved before the work: a start that dies on a record does not begin with it again.
    try { outbox.moveCursor('look', { at: record.at, key: record.key }); } catch (e) { report(e); }
    try {
      const { repo, pr, head } = record;
      // The name the debt is under; it changes when the debt moves.
      let { key } = record;
      if (outbox.live(record.claim)) {
        // A job that hangs keeps its claim: nothing is filed twice, and a person is told once.
        // A claim written before claims had a time is as old as its record at most: that time stands in for it.
        if (!record.liveAlerted && Date.parse(now()) - Date.parse(record.claim.at ?? record.at) > QUEUED_RECEIPT_TTL_MS
          && tell({ repo, pr, head: head ?? '', kind: 'follow-up-filing-stuck', title: '',
            reason: 'a follow-up card filing has been running for more than six hours' })) outbox.alerted(key, 'liveAlerted');
        continue;
      }
      const runs = record.runs.map((id) => { try { return store.read(id); } catch { return null; } });
      const run = runs.find(acceptPublished) ?? publishedOnThread({ runs, head, readThread: readOnce(head), log });
      if (!run && runs.some(Boolean)) continue;
      // Every finding of this part may be on a card another split made: then nothing is owed.
      const there = run && record.keys ? new Set([...findHeld({ repo, pr, head }),
        ...heldReceipts({ store, run, repo, pr, head, op, nowMs: Date.parse(now()) }).filter((r) => r.path && !r.queued)]
        .flatMap((r) => r.identities)) : null;
      if (there && record.keys.every((k) => there.has(k))) { outbox.removeIdle(key); continue; }
      const decisionOf = (r) => r && (followUpDecision(r) ?? (roundCardsDecision(r).apply ? roundCardsDecision(r) : null));
      const decision = decisionOf(run);
      const split = (o) => splitRoundCardsFilingInput({ repo: run.input.repo, pr: run.input.pr, head, decision, fits: fitsCard, ...o });
      // With some of its findings already on a card, the record's part is built again from the rest.
      let part = decision && !record.keys?.some((k) => there.has(k)) ? split().find((p) => p.fingerprint === record.part) : undefined;
      if (!part && run && record.keys) {
        const owedKeys = record.keys.filter((k) => !there.has(k));
        // A part of a rest: the record's own findings, built again under the record's key.
        const others = roundCardsFindingKeys(decision?.cards).filter((k) => !record.keys.includes(k) || there.has(k));
        const rest = decision ? split({ done: new Set(others) }) : [];
        // A card goes under the name of what is in it, never under the whole set's: the debt moves there first.
        // `left`: what no run can rebuild, moved along under a name of its own. False: the record is another's now.
        // Findings that need several cards become a debt each; the first is filed now, the others at their own turn.
        const movedTo = (built, left) => {
          const idents = built.map((b) => ({ repo, pr, head, part: b.fingerprint, keys: b.keys }));
          if (!outbox.move(key, left ? [...idents, left] : idents)) return false;
          key = outboxKey(idents[0]);
          return true;
        };
        if (rest.length === 1 && owedKeys.every((k) => rest[0].keys.includes(k))) {
          if (!movedTo(rest)) continue;
          part = rest[0];
        }
        else {
          // Several runs raised them: each owed finding from a run of the record that has it, never fewer under this key.
          const found = new Map(), lenders = [];
          for (const source of [run, ...runs.filter((r) => r && r !== run)]) {
            const cards = decisionOf(source)?.cards ?? [];
            lenders.push(...cards);
            roundCardsFindingKeys(cards).forEach((k, i) => { if (owedKeys.includes(k) && !found.has(k)) found.set(k, cards[i]); });
          }
          const have = owedKeys.filter((k) => found.has(k));
          const lacking = owedKeys.filter((k) => !found.has(k));
          // What no run can rebuild gets a record of its own, written before the rest is filed.
          const leftover = { repo, pr, head, part: `${record.part}~${lacking.join(',')}`, keys: lacking };
          if (have.length) {
            const base = decisionOf(run) ?? runs.map(decisionOf).find(Boolean);
            const built = split({ decision: { ...base, cards: have.map((k) => found.get(k)) }, keys: have, lenders });
            if (built.length) {
              if (!movedTo(built, lacking.length ? leftover : undefined)) continue;
              part = built[0];
            }
          } else if (outbox.has(leftover)) { outbox.move(key, [leftover]); continue; } // with its runs, tries and marks
        }
      }
      if (part && findFiled(part.input, { head, fingerprint: roundCardsFindingsFingerprint(part.cards) })) { outbox.removeIdle(key); continue; }
      // As it stands now: this debt can have joined one with more tries, or an earlier one of this start can have joined it.
      const owed = outbox.list().records.find((r) => r.key === key);
      if (!owed) continue;
      if (owed.tries >= OUTBOX_MAX_TRIES) {
        if (!owed.alerted && tell({ repo, pr, head: head ?? '', kind: 'follow-up-filing-stuck', title: '',
          reason: `a follow-up card is still not filed after ${owed.tries} tries (${owed.kind ?? 'no report'})` })) outbox.alerted(key);
        continue;
      }
      // Another record's live job holds one of these findings: filing now would card it twice. Its turn comes later.
      if (record.keys && recordsHolding(outbox, { repo, pr, head }, new Set(record.keys))
        .some((r) => r.key !== key && outbox.live(r.claim))) continue;
      if (!part) {
        // Under the record's own name: a moved debt has its part.
        const claim = outbox.claim(record, null);
        if (claim.ok) outbox.release(claim.key, 'unclassified', { token: claim.token });
        continue;
      }
      await fileRoundCardParts({ parts: [part], run, head, store, op, repo: run.input.repo, pr: run.input.pr, findFiled, fileItem, now,
        unfiledTo: followUpDecision(run) ? { repo: run.input.repo, pr: run.input.pr, head } : undefined, outbox, budget });
    } catch (e) { report(e); }
  }
  // An unreadable record may name any run, so nothing is removed while there is one.
  if (listed.unreadable.length) return;
  try { outbox.pruneReceipts(outbox.list().records.flatMap((r) => r.runs)); } catch (e) { report(e); }
}

/**
 * The open cards of this request and head that say which findings they hold, whatever their part, rule or round.
 * @returns {Array<{num: string, path: string, queued: boolean, identities: string[]}>}
 */
export function findHeldRoundCards({ repo, pr, head }, { root = SCAFFOLD_ROOT, cards = () => readBacklogCards(root) } = {}) {
  if (!head) return [];
  return cards().flatMap(({ name, text }) => {
    const heading = /^# .+$/m.exec(text)?.[0];
    if (!heading?.startsWith('# Review follow-ups (') || !heading.endsWith(` from ${repo}#${pr}`)) return [];
    if (!roundCardsOpeningLine(text).includes(roundCardsHeadMarker(head))) return [];
    if (/^status:\s*"?(?:resolved|closed|done|wontfix|superseded)\b/m.test(text)) return [];
    const identities = roundCardsHeldKeys(text);
    return identities.length ? [{ num: name.replace(/-.*$/, '').replace(/\.md$/, ''), path: `backlog/${name}`, queued: false, identities }] : [];
  });
}

/** Every kept receipt of this request and head that says which findings it holds and still answers. */
export function heldReceipts({ store, run, repo, pr, head, op, nowMs }) {
  // With no pinned commit a receipt may be for other code: its findings are filed again, never taken as covered.
  if (!head) return [];
  let ids = [];
  try { ids = store.list().filter((id) => id.startsWith(`${op}-`)); } catch { /* the run's own are still read */ }
  const runs = [run, ...ids.map((id) => { try { return store.read(id); } catch { return null; } })
    .filter((r) => r?.op === op && String(r.input?.repo) === String(repo) && String(r.input?.pr) === String(pr))];
  return runs.flatMap((r) => [r?.input?.roundCardsFiling, ...(r?.input?.roundCardsParts ?? [])]).flatMap((receipt) => {
    if (!Array.isArray(receipt?.identities)) return [];
    const hit = retainedRoundCardsReceipt(receipt, { head, fingerprint: receipt.fingerprint, nowMs });
    return hit ? [{ ...hit, identities: receipt.identities, fingerprint: receipt.fingerprint }] : [];
  });
}

/**
 * What is still to file of a round's findings. A finding counts as filed by its own key, held by a landed card or a kept
 * receipt, whichever split made it; the rest alone is split again. When the split of this answer already accounts for
 * everything filed, it is used as it is.
 * A finding on a standing record is planned again as that record's own part, so its claim decides who files.
 * @returns {{parts: object[], prior: object[], byKey: number, relies: object[]}} `prior` answers the findings the parts
 *   leave out, `byKey` counts them (taken as filed by their key alone), `relies` are records counted on but not planned.
 */
function planRoundCardParts({ repo, pr, head, decision, run: driven, store, op, findFiled, findHeld, now, outbox }) {
  const run = store.withReceipts(driven);
  const split = (o) => splitRoundCardsFilingInput({ repo, pr, head, decision, fits: fitsCard, ...o });
  const parts = split();
  const nowMs = Date.parse(now());
  const answered = (list) => list.map((part) => {
    const { input, fingerprint, keys } = part;
    const landed = findFiled(input, { head, fingerprint: roundCardsFindingsFingerprint(part.cards) });
    const all = landed ? [{ num: landed.num, path: landed.path, queued: false, handle: null }]
      : [...runReceipts(run, { head, fingerprint, nowMs }),
        ...retainedReceiptsOfRuns({ store, repo, pr, head, fingerprint, op, nowMs })];
    return all.map((hit) => ({ ...hit, identities: keys, fingerprint }));
  });
  const kept = answered(parts);
  const anyHeld = [...findHeld({ repo, pr, head }), ...heldReceipts({ store, run, repo, pr, head, op, nowMs })];
  const mine = new Set(parts.flatMap((p) => p.keys));
  // Every queued one is still owed, whether or not it counts.
  oweQueuedReceipts({ outbox, runId: run.id, repo, pr, head,
    receipts: [...kept.flat(), ...anyHeld].filter((r) => r.identities.some((k) => mine.has(k))) });
  const found = kept.flatMap((all) => standsIn(all, outbox) ?? []);
  const held = anyHeld.filter((r) => counts(r, outbox));
  const records = recordsHolding(outbox, { repo, pr, head }, mine);
  const landed = new Set([...found, ...held].filter((r) => !queuedOnly(r)).flatMap((r) => r.identities));
  const again = [];
  const taken = new Set(landed);
  for (const record of records) {
    if (!record.keys.every((k) => mine.has(k) && !taken.has(k))) continue;
    const same = parts.find((p) => p.fingerprint === record.part);
    const built = same ? [same] : split({ done: new Set([...mine].filter((k) => !record.keys.includes(k))) });
    if (built.length !== 1 || built[0].keys.some((k) => taken.has(k))) continue;
    again.push({ ...built[0], fingerprint: record.part });
    for (const k of built[0].keys) taken.add(k);
  }
  // A queued receipt is no proof for what is planned again, or for a record whose job is dead.
  const unproven = new Set([...again, ...records.filter((r) => !outbox.live(r.claim))].flatMap((r) => r.keys));
  const proven = (r) => !(queuedOnly(r) && r.identities.some((k) => unproven.has(k)));
  const relies = records.filter((r) => r.keys.every((k) => landed.has(k))
    || (outbox.live(r.claim) && !again.some((p) => p.fingerprint === r.part)));
  const current = found.filter(proven);
  const covered = new Set(current.flatMap((r) => r.identities));
  const others = held.filter(proven);
  if (!again.length && others.every((r) => r.identities.every((k) => covered.has(k)))) return { parts, prior: [], byKey: 0, relies };
  const done = new Set();
  // A filing that holds none of this set is not one of its cards, so it is never reported as one.
  const prior = [...current, ...others].filter((r) => {
    const adds = r.identities.some((k) => mine.has(k) && !done.has(k));
    for (const k of r.identities) done.add(k);
    return adds;
  });
  // Only keys of this set count: a card may also hold findings this answer no longer raises.
  for (const part of again) for (const k of part.keys) done.add(k);
  const left = [...again, ...split({ done })];
  return { parts: left, prior, byKey: decision.cards.length - left.reduce((n, p) => n + p.cards.length, 0), relies };
}

export const RESUME_STEP = 'mandatoryReferrals';
/** How many times one parked run is driven again after its resume failed part-way, before a fresh review is allowed. */
export { RESUME_MAX_ATTEMPTS } from '../conveyor/review-referral-hold.mjs';

/**
 * Card xq1xbsl — THE PARKED RUN AN OPERATOR'S RULING RESUMES, if there is one. Reads the PR's live head and thread and
 * the local run evidence, and asks the same pure rule the hold uses ({@link findResumableParkedRun}). Never throws: an
 * unreadable PR or store answers `null`, which means "start a fresh review" exactly as before this existed.
 * @returns {string|null} the run id to resume.
 */
export function defaultFindResumableRun({ repo, pr, ciHeldRecordRetryMax }, { readPr = defaultReadResumePr, readRuns = readReviewRunEvidence, env = process.env } = {}) {
  try {
    const view = readPr({ repo, pr });
    if (!view?.headRefOid) return null;
    return findResumableParkedRun({ ...view, number: Number(pr) }, readRuns(), { repo,
      ciHeldRecordRetryMax: ciHeldRecordRetryMax ?? resolveReviewRedTeamOnSkip({ env }).value.ciHeldRecordRetryMax })?.id ?? null;
  } catch { return null; }
}

/** Does this `review-pr` declaration seat the security juror? PURE. */
export function declaresSecuritySeat(declaration) {
  return Array.isArray(declaration?.steps) && declaration.steps.some((s) => s.name === SECURITY_SEAT_STEP);
}

/** The value of `--<name>=<v>` in an argv, or `undefined`. PURE. */
function argvFlag(argv, name) {
  const hit = (argv ?? []).find((a) => typeof a === 'string' && a.startsWith(`--${name}=`));
  return hit === undefined ? undefined : hit.slice(name.length + 3);
}

/** GitHub caps `gh pr view --json files` at this many entries; a list that long may be cut, so it never buys prose. */
export const TOUCH_SET_FILE_CAP = 100;

/**
 * `review.seatsByTouchSet` — CHOOSE THE SEAT LIST BEFORE THE RUN STARTS. Returns whether to seat the security juror,
 * and why. A `--resume` reads it off the saved run (never re-derived). A fresh round reads the PR's changed files and
 * asks {@link seatSecurityForTouchSet}. FAIL-CLOSED: the setting off, no `--pr`, an unreadable file list, or a list
 * that may be truncated all keep the full roster.
 * @param {string[]} argv
 * @param {{enabled?: boolean, store?: {read: Function}, readChangedFiles?: (o: {pr: number, repo: string}) => string[]}} [o]
 * @returns {{securitySeat: boolean, reason: string}}
 */
export function chooseSecuritySeat(argv, { uiFastLane = defaultUiFastLane, ...options } = {}) {
  const result = chooseSecuritySeatResult(argv, options);
  const pr = Number(argvFlag(argv, 'pr'));
  if (!argvFlag(argv, 'resume') && Number.isInteger(pr) && pr > 0) {
    let shadow;
    try { shadow = uiFastLane({ pr, repo: argvFlag(argv, 'repo') }); }
    catch { shadow = { verdict: 'full-panel', reason: 'reader-failed' }; }
    const reason = /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(shadow?.reason ?? '') ? shadow.reason : 'invalid-evidence';
    console.error(`ui-fast-lane ${shadow?.verdict === 'ui-fast-lane' && reason !== 'invalid-evidence' ? 'would-apply' : 'full-panel'}: ${reason}`);
  }
  return result;
}

function defaultUiFastLane({ repo, pr }) {
  const settings = resolveUiFastLaneSettings().value;
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo ?? '')) return { verdict: 'full-panel', reason: 'repo-not-listed' };
  const cwd = process.env.WE_UI_FAST_LANE_REPO_DIR || resolve(SCAFFOLD_ROOT, '..', repo.split('/')[1]);
  if (!existsSync(join(cwd, '.git'))) return { verdict: 'full-panel', reason: 'no-local-checkout' };
  const view = JSON.parse(execFileSyncThrottled('gh', ['pr', 'view', String(pr), '-R', repo, '--json', 'baseRefName,baseRefOid,headRefOid'],
    { encoding: 'utf8', timeout: 30_000, maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }));
  if (!view.baseRefName || !view.baseRefOid || !view.headRefOid) return { verdict: 'full-panel', reason: 'pr-read-failed' };
  return classifyFromGit({ cwd, repo, settings, base: view.baseRefName, head: `refs/pull/${pr}/head`, expectedBase: view.baseRefOid, expectedHead: view.headRefOid });
}

function chooseSecuritySeatResult(argv, { enabled = true, store = null, readChangedFiles = defaultReadChangedFiles, cardOnly = resolveCardOnlyReviewSettings().value } = {}) {
  const resumeId = argvFlag(argv, 'resume');
  if (resumeId) {
    try { const saved = store?.read(resumeId); return { securitySeat: securitySeatFromRun(saved), cardOnlyLight: saved?.findings?.read?.cardOnlyLight === true, reason: `--resume ${resumeId}: roster read off the saved run` }; } catch {
      return { securitySeat: true, reason: `--resume ${resumeId}: saved run unreadable — full roster` };
    }
  }
  const pr = Number(argvFlag(argv, 'pr'));
  const repo = argvFlag(argv, 'repo');
  if (!Number.isInteger(pr) || pr <= 0) return { securitySeat: true, reason: 'no --pr — full roster' };
  let files;
  try { files = readChangedFiles({ pr, repo }); } catch (e) {
    return { securitySeat: true, reason: `touch-set unreadable (${describeErrorClass('touch-set', e)}) — full roster` };
  }
  if (!Array.isArray(files) || files.length >= TOUCH_SET_FILE_CAP) {
    return { securitySeat: true, reason: `touch-set ${Array.isArray(files) ? `has ${files.length} file(s), may be truncated` : 'unreadable'} — full roster` };
  }
  if (cardOnly.lightLane && isCardOnlyDiff(files) && (argvFlag(argv, 'lens') || DEFAULT_LENS) === 'correctness') {
    return { securitySeat: cardOnly.claudeSeat, cardOnlyLight: true, reason: 'card-only light lane: Codex correctness' };
  }
  if (!enabled) return { securitySeat: true, reason: 'review.seatsByTouchSet is off — full roster' };
  const plan = seatSecurityForTouchSet({ changedFiles: files, lens: argvFlag(argv, 'lens') || DEFAULT_LENS });
  return { securitySeat: plan.securitySeat, reason: plan.reason };
}

/**
 * THE PATHS A PULL REQUEST'S FILE LIST TOUCHES, rename sources included. PURE. `gh pr view --json files` reports a
 * renamed file under its NEW path only, so a code file moved to a prose path read as an all-prose PR; the REST file
 * list (`pulls/N/files`) also carries `previous_filename`, and both paths count.
 * @param {unknown} files - the parsed array of file entries.
 * @returns {string[]} distinct paths, destination first then source, per entry.
 */
export function pathsWithRenameSources(files) {
  const out = [];
  for (const f of Array.isArray(files) ? files : []) {
    for (const p of [f?.filename, f?.previous_filename]) if (typeof p === 'string' && p && !out.includes(p)) out.push(p);
  }
  return out;
}

function defaultReadChangedFiles({ pr, repo }) {
  // No repo, no REST path: throw, which `chooseSecuritySeat` answers with the full roster. 100 entries is one page and
  // is the cap above, so a list that long is never trusted to buy prose.
  if (!/^[\w.-]+\/[\w.-]+$/.test(String(repo ?? ''))) throw new Error('no valid --repo: the file list with rename sources needs <owner>/<name>');
  // `--jq` drops each file's `patch`, which would otherwise make a documentation-heavy PR overflow the read buffer.
  const out = JSON.parse(execFileSyncThrottled('gh', ['api', `repos/${repo}/pulls/${Number(pr)}/files?per_page=${TOUCH_SET_FILE_CAP}`,
    '--jq', '[.[] | {filename, previous_filename}]'],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30_000, maxBuffer: 16 * 1024 * 1024 }));
  return pathsWithRenameSources(out);
}

/**
 * THE REAL SEAT-LANE PROVIDER for `review.parallelSeats`: a further tool-bearing seat gets its own lane from the same
 * pool the review job leases from, under its own session slug, with no wait and no pool growth — when none is free the
 * seat simply waits for the primary lane (`./parallel-judges.mjs`). Released when the batch settles; a crash leaves
 * the lease to the lane pool's own reaper, exactly like the review job's own lease.
 *
 * THE LANE'S TREE MATCHES THE PRIMARY LANE'S TREE. `review-job.mjs#acquireLane` leases the primary lane with the same
 * `acquire --adopt` and NO `--base`, so a review juror's `cwd` is a lane reset to `origin/main`, not a checkout of the
 * PR head; the diff the juror judges is stated in its mandate (the NET diff, pinned by `read`). This provider adds no
 * `--base` either (the seat-lane tests check that), so the two tool-bearing seats read the same tree. That tree being
 * main rather than the PR head is a property of the primary lane too, tracked apart from this provider.
 * @param {{pr: number, repo: string, root?: string}} o
 */
export function createSeatLaneProvider({ pr, repo, root = SCAFFOLD_ROOT } = {}) {
  const run = (args, timeout) => new Promise((done) => {
    execFile(process.execPath, ['scripts/lane-pool.mjs', ...args], { cwd: root, encoding: 'utf8', timeout, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => done({ error, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') }));
  });
  return {
    acquire: async ({ step }) => {
      let laneRepo;
      try { laneRepo = planReviewDispatch({ pr, repo }).laneRepo; } catch { return null; }
      const slug = `review-seat-${pr}-${String(step).replace(/[^A-Za-z0-9-]/g, '')}-${randomUUID().slice(0, 8)}`;
      const r = await run(['acquire', `--repo=${laneRepo}`, '--purpose=review-loop-seat', `--session=${slug}`, '--wait-ms=0', '--growth-max-new=0', '--adopt'], 120_000);
      const path = r.stdout.trim().split('\n').filter(Boolean).pop() ?? '';
      if (r.error || !path.startsWith('/')) return null;
      return { cwd: path, release: () => run(['release', '--all-pools', `--session=${slug}`], 120_000) };
    },
  };
}

// A reader belongs to one pass. Acceptance refreshes both head and body after reading the complete thread;
// neither a contributor push nor an author-stamp edit may reuse the resume snapshot for authorization.
export function createReviewPassPrReader({ exec = execFileSyncThrottled, readComments = readCompletePrComments } = {}) {
  const views = new Map();
  return ({ repo, pr }, { refreshHead = false, acceptState = false } = {}) => {
    const key = JSON.stringify([repo ?? null, String(pr)]);
    const comments = refreshHead ? readComments(pr, { repo }) : null;
    if (refreshHead || !views.has(key)) {
      try {
        const view = JSON.parse(exec('gh', ['pr', 'view', String(pr), ...(repo ? ['--repo', repo] : []), '--json', 'headRefOid,body,createdAt'],
          { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30_000 }));
        views.set(key, { view });
      } catch (error) { views.set(key, { error }); }
    }
    const cached = views.get(key);
    if (cached.error) throw cached.error;
    const { headRefOid, body, createdAt } = cached.view;
    if (refreshHead && !/^[a-f0-9]{40}$/i.test(headRefOid ?? '')) throw new Error('live PR head unavailable');
    const out = { headRefOid, body, createdAt, comments: comments ?? readComments(pr, { repo }) };
    if (!acceptState) return out;
    // Never cached: whether an accept stands is asked of GitHub now.
    const live = JSON.parse(exec('gh', ['pr', 'view', String(pr), ...(repo ? ['--repo', repo] : []), '--json', 'state,labels,headRefOid'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30_000 }));
    return { ...out, state: live.state, labels: live.labels, headRefOid: live.headRefOid };
  };
}

function defaultReadResumePr(input) {
  return createReviewPassPrReader()(input);
}

/**
 * REVIEW-CLI-ERROR-CLASS: output never carries a raw error message (a probe leaked a Bearer token that way).
 * Every catch maps the error to ONE class from this fixed list; anything unmatched is `unknown` (loud, never
 * allow: callers park / refuse on any class). The full text goes only to a 0600 local debug log.
 * Contract: docs/agent/testing/review-loop-error-classes.md#review-loop-cli-error-classes.
 */
export const ERROR_CLASSES = Object.freeze(['auth', 'network', 'usage-limit', 'rate-limit', 'not-found', 'parse', 'publish-held', 'publish-void', 'unknown']);
const ERROR_CLASS_PATTERNS = [
  // Codex's own wording only. It reaches here wrapped by the seat's error, so it is not anchored.
  ['usage-limit', /You[’']ve hit your usage limit\b/],
  ['rate-limit', /rate.?limit|\b429\b|too many requests/i],
  ['auth', /\b401\b|\b403\b|unauthori[sz]ed|forbidden|bearer|authorization|credential|bad token/i],
  ['not-found', /\b404\b|not found|ENOENT/i],
  ['network', /ECONN|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|network|timed? ?out|\b50[234]\b/i],
  ['parse', /JSON|unexpected token|parse error|SyntaxError/i],
];
export function classifyErrorClass(error) {
  let text = '';
  try {
    const notApplied = error?.notApplied;
    const message = error?.message; // error-class-allowed
    if (notApplied === true && typeof message === 'string') {
      if (message.startsWith('review held:')) return 'publish-held';
      if (message.startsWith('review void:')) return 'publish-void';
    }
    text = typeof error === 'string' ? '' : `${error?.name ?? ''} ${error?.code ?? ''} ${message ?? ''}`;
  } catch { text = ''; }
  for (const [cls, re] of ERROR_CLASS_PATTERNS) if (re.test(text)) return cls;
  return 'unknown';
}
/**
 * The wait gate of the required Codex seat: null while there is no usage-limit hold, `{attempt:true}` for the one
 * caller that claims this hour's try, else `{wait}`. Every input comes off the shared scorecard store.
 */
export function createSeatGate({ read, claim = claimCodexAttempt, now = Date.now, claude = createClaudeLimitHold({ now }) } = {}) {
  const gate = ({ provider = 'codex' } = {}) => {
    if (provider === 'claude') return claude?.gate() ?? null;
    const at = now();
    const hold = readCodexUsageLimitHold(at, read ? { read } : undefined);
    if (!hold) return null;
    if (hold.attemptDue && claim(hold, at)) return { attempt: true };
    return { wait: { provider: 'codex', reason: hold.reason, retryAt: new Date(hold.nextAttemptAt).toISOString() } };
  };
  gate.claude = claude;
  return gate;
}

export function errorDebugLogPath(env = process.env) {
  return env.REVIEW_LOOP_CLI_DEBUG_LOG || join(env.HOME || '.', '.claude', 'review-loop-cli-debug.log');
}
// @test-only-export-ok: inject descriptor operations without mocking the worker's guarded node:fs module.
export function writeErrorDebugLog(site, error, env = process.env, io = {}) {
  const ops = { mkdirSync, openSync, fstatSync, writeSync, closeSync,
    getuid: () => typeof process.getuid === 'function' ? process.getuid() : null,
    now: () => new Date().toISOString(), ...io };
  let fd = null;
  let reason = 'debug-log-open-refused';
  let result;
  try {
    const path = errorDebugLogPath(env);
    ops.mkdirSync(dirname(path), { recursive: true });
    if (!Number.isInteger(fsConstants.O_NOFOLLOW) || fsConstants.O_NOFOLLOW === 0) throw new Error('no no-follow open');
    // One atomic open, then validate THAT descriptor immediately before writing. NONBLOCK also refuses a
    // substituted FIFO without waiting for a reader. No path pre-check can authorize a later open.
    fd = ops.openSync(path, fsConstants.O_WRONLY | fsConstants.O_APPEND | fsConstants.O_CREAT
      | fsConstants.O_NOFOLLOW | fsConstants.O_NONBLOCK, 0o600);
    if (!Number.isInteger(fd) || fd < 0) throw new Error('invalid debug descriptor');
    reason = 'debug-log-metadata-refused';
    const opened = ops.fstatSync(fd);
    const uid = ops.getuid();
    if (opened?.isFile() !== true || !Number.isInteger(opened.mode) || (opened.mode & 0o077) !== 0
      || !Number.isInteger(uid) || uid < 0 || opened.uid !== uid) throw new Error('unsafe debug descriptor');
    reason = 'debug-log-write-refused';
    const detail = String(error?.stack ?? error?.message ?? error); // error-class-allowed
    const record = `${ops.now()} ${site} ${detail}\n`
      + (error?.stdout != null ? `stdout: ${String(error.stdout)}\n` : '')
      + (error?.stderr != null ? `stderr: ${String(error.stderr)}\n` : '');
    const written = ops.writeSync(fd, record);
    result = written === Buffer.byteLength(record) ? { ok: true } : { ok: false, reason };
  } catch { result = { ok: false, reason }; }
  finally {
    if (Number.isInteger(fd) && fd >= 0) {
      try { ops.closeSync(fd); }
      catch { result = { ok: false, reason: 'debug-log-close-refused' }; }
    }
  }
  return result;
}
/** `<site>:<class>` — the only form of an error that may reach output. */
export function describeErrorClass(site, error, { log = writeErrorDebugLog } = {}) {
  try { log(site, error); } catch { /* best effort */ }
  return `${site}:${classifyErrorClass(error)}`;
}
/** Class for a non-thrown refusal (file-item exit != 0): its output text is never echoed. */
function refusalClass(site, lines) {
  return describeErrorClass(site, new Error((lines ?? []).join(' / ')));
}

/** Keep the original class even when the private diagnostic cannot be saved. Never echo logging errors. */
function reviewErrorDiagnostic(site, error, { log = writeErrorDebugLog, correlationId = randomUUID } = {}) {
  const errorClass = classifyErrorClass(error);
  const id = correlationId();
  let debugLog = 'debug-log-write-refused';
  try {
    const saved = log(`${site} correlation-id=${id}`, error);
    const reasons = ['debug-log-open-refused', 'debug-log-metadata-refused', 'debug-log-write-refused', 'debug-log-close-refused'];
    debugLog = saved?.ok === true ? 'written'
      : reasons.includes(saved?.reason) ? saved.reason : 'debug-log-status-refused';
  } catch { /* The original class remains authoritative; the fallback below is operator-visible. */ }
  return { error: `${site}:${errorClass}`, correlationId: id, debugLog };
}

function diagnosticLines(diagnostic) {
  return [`error: ${diagnostic.error}`, `correlation-id: ${diagnostic.correlationId}`,
    ...(diagnostic.debugLog === 'written' ? []
      : [`${diagnostic.debugLog}; inspect private debug logging before retrying.`])];
}

/** Error records may themselves contain raw sink text. Render only the classified diagnostic on failure. */
function renderReviewOutcome({ outcome, json = false, declaration = null }) {
  if (!outcome.reviewError) return renderOutcome({ outcome, json, declaration });
  const payload = { runId: outcome.run.id, op: outcome.run.op, stopped: outcome.stopped, ...outcome.reviewError };
  return { code: 1, lines: json ? [JSON.stringify(payload, null, 2)] : diagnosticLines(outcome.reviewError) };
}

/** How many follow-up filings wait in the outbox, for a start that is refused and so finishes none; `''` when none. Reads only. */
export function owedFilingsLine(outbox) {
  try {
    const { records, unreadable } = outbox.list();
    const owed = records.length + unreadable.length;
    return owed ? `follow-up outbox: ${owed} filing(s) still owed; a later review start that passes finishes them` : '';
  } catch {
    return 'follow-up outbox: the number of owed filings could not be read';
  }
}

/** Both lines printed by the CLI's refused-start branch. Reads the outbox without finishing filings. */
export function reviewStartRefusalLines(refusal, outbox) {
  const owed = owedFilingsLine(outbox);
  return [refusal, ...(owed ? [owed] : [])];
}

/**
 * The line that refuses a start, or `null` when the request is ours. The PR and repository come from the flags, else
 * from the saved run being resumed. With no PR at all there is nothing to ask about: the run refuses on its own input.
 * @param {string[]} argv
 * @param {{store?:{read:Function}, cwd?:string, readOwner?:Function}} [o]
 */
export function reviewStartRefusal(argv, { store, cwd, readOwner = readRequestOwner } = {}) {
  const resumeId = argvFlag(argv, 'resume');
  let saved = null;
  const refuse = why => `review-loop: not started (${why}). ${OWN_REQUESTS_ONLY}`;
  const given = v => v !== undefined && v !== null && v !== '';
  // One request per start: a flag that names it may stand only once, so this check and the run read the same value.
  const times = name => (argv ?? []).filter(a => a === `--${name}` || String(a).startsWith(`--${name}=`)).length;
  const twice = ['repo', 'pr', 'resume'].find(name => times(name) > 1);
  if (twice) return refuse(`--${twice} given more than once`);
  let pr = argvFlag(argv, 'pr');
  let repo = argvFlag(argv, 'repo') || null;
  if (resumeId) {
    // A resume executes the SAVED run: check its repository and number, and refuse flags that name another.
    try { saved = store?.read(resumeId)?.input ?? null; } catch { saved = null; }
    if (!given(saved?.pr)) return refuse('owner-unread');
    const same = v => String(repoKeyForSlug(String(v)) ?? v).toLowerCase();
    if (repo && saved.repo && same(repo) !== same(saved.repo)) return refuse('resume-names-another-repository');
    if (given(pr) && Number(pr) !== Number(saved.pr)) return refuse('resume-names-another-request');
    pr = saved.pr;
    repo = saved.repo || null;
  }
  if (!given(pr)) return null;
  const owner = readOwner({ pr, repo, cwd });
  return owner === 'ours' ? null : refuse(owner === 'unknown' ? 'owner-unread' : 'not-our-request');
}

/** Executable boundary: report replay refusals and other thrown errors with a nonzero CLI result. */
export async function runReviewLoopCliOnce(options) {
  try { return await runReviewLoopOnce(options); }
  catch (error) {
    const diagnostic = reviewErrorDiagnostic('error-class', error, options?.diagnostics);
    return { code: 1, lines: diagnosticLines(diagnostic), run: null, stopped: 'refused' };
  }
}

/**
 * DRIVE ONE ROUND, UNATTENDED. The whole file, as a function — mirrors `we:scripts/operations/cli-adapter.mjs
 * #runOperationCli`'s shape closely, on purpose, so the two are easy to read side by side and hard to let
 * drift silently: same parse, same start-or-resume, same render. The differences are exactly the two things
 * this file exists for — `autoConfirm` on the `driveRun` call, and the queued-accept branch after it returns.
 *
 * @param {object} o
 * @param {object} o.declaration - the `review-pr` declaration (a fresh one per call; see the CLI block).
 * @param {object} o.registry
 * @param {string[]} o.argv
 * @param {{read: Function, write: Function}} o.store
 * @param {Record<string, Function>} o.sinks
 * @param {(o: {cwd: (string|null), model: (string|null), provider: (string|null)}) => Function} o.makeJudge
 * @param {(pr: number) => string} [o.mintRunId]
 * @param {(pending: object|null, run: object) => ({value: string}|null)} [o.autoConfirm] - injected so a test
 *   can supply a stub; the real caller always passes {@link reviewLoopAutoConfirm}.
 * @param {(entry: object, opts: object) => {record: object, path: string}} [o.appendLearning] - injected so a
 *   test never touches the real pool file; the real caller always passes `learnings-drop.mjs#appendEntry`.
 * @param {string} [o.session] - the learnings-pool session slug the queued-accept entry files under.
 * @param {(input: object) => Promise<{code: number, lines: string[]}>} [o.fileItem] - #2749: files the owed
 *   prevention card. Injected so a test never touches the real backlog/queue files; the real caller always
 *   passes {@link fileItemForPreventionViaLandingJob} (#4493 — routes through a real lane, never the calling
 *   checkout directly; see that function's own doc).
 * @param {(input: object, o: object) => ({filed: Array<object>, uncovered: Array<object>}|null)} [o.findFiledPrevention] -
 *   PR #2766: splits the owed guards into those an earlier round already filed and those still unfiled (`null`
 *   means none filed); the real caller always passes {@link findFiledPreventionCard}.
 * @returns {Promise<{code: number, lines: string[], run: (object|null), stopped: string}>}
 */
export async function runReviewLoopOnce(options = {}) {
  const driven = { runId: null, run: null };
  try { return await driveReviewRound(options, driven); }
  finally { await recordUnpublishedShadow(driven, options); }
}

/**
 * A round that stopped before `ledgerEvents` published nothing, so nothing is left for the shadow check to hold: run it
 * now. Its finding rows are often the only proof that this head was reviewed, and the round budget and the red-team round
 * cap count that proof. Runs once per call, after the LAST drive (a filed card drives the accept in a second one), and
 * only when a drive ran: an early refusal must not record again on every daemon pass. A successful observation leaves
 * a head-bound receipt in read so a later publication or referral rewind cannot repeat it. Never throws; a failed check
 * or receipt write is one `owed` line.
 */
async function recordUnpublishedShadow({ runId, run: last }, { store, sinks, advisoryLog = line => console.error(line) }) {
  if (runId === null) return;
  let recorded = false;
  try {
    const run = store.read(runId) ?? last;
    const read = run?.findings?.read;
    const verdict = run?.verdict;
    const receipt = read?.scopedRereviewShadow;
    if (read?.scopedRereview !== 'shadow' || !verdict
      || read.humanRequired === true || verdict.humanRequired === true
      || (read.humanRequired !== false && verdict.humanRequired !== false)
      || (run.effects ?? []).some(e => e.type === REVIEW_EFFECTS.SCOPED_REREVIEW_SHADOW)
      || (receipt?.result?.recorded === true && receipt.head === read.netBasis?.rev)) return;
    const { pr, repo } = run.input;
    const result = await sinks[REVIEW_EFFECTS.SCOPED_REREVIEW_SHADOW](
      { pr, repo, roundFacts: scopedRereviewFacts(read, verdict) }, { runId, readRun: id => store.read(id) });
    if (result?.recorded !== true) throw new Error('not recorded');
    recorded = true;
    // Re-read after the await: preserve the latest executor state rather than the stopped snapshot.
    const fresh = store.read(runId) ?? run;
    store.write({ ...fresh, findings: { ...fresh.findings, read: { ...fresh.findings.read,
      scopedRereviewShadow: { head: read.netBasis?.rev, result },
    } } });
  } catch {
    try { advisoryLog(`scoped-rereview-shadow-owed: run ${runId}; ${recorded
      ? 'shadow recorded but its receipt could not be saved; a retry must reconcile its observation identity'
      : 'it stopped before publishing and its shadow check failed; this head may be missing from the round count'}`); }
    catch { /* telemetry cannot change the review outcome */ }
  }
}

/** The body of {@link runReviewLoopOnce}. `driven` receives the last driven run, for the step that follows every return. */
async function driveReviewRound({
  declaration, registry, argv, store, sinks, makeJudge, mintRunId = newReviewRunId, autoConfirm = reviewLoopAutoConfirm,
  appendLearning = appendEntry, publishNeedsYou = publishAttention, session = 'review-loop', fileItem = fileItemForPreventionViaLandingJob,
  findFiledPrevention = findFiledPreventionCard, findResumableRun = () => null, now = () => new Date().toISOString(),
  findFiledRoundCards = findFiledRoundCardsCard,
  findHeldRoundFindings = findHeldRoundCards,
  redTeamOnSkipSettings = resolveReviewRedTeamOnSkip,
  // `review.parallelSeats` — start every independent juror seat at once (`./parallel-judges.mjs`); `seatLanes` gives a
  // further tool-bearing seat a lane of its own. Both default to the sequential drive, so a caller that passes
  // neither is unchanged; the CLI block below passes the resolved setting and the real lane provider.
  parallelJudges = false, seatLanes = null,
  // Waiting for a refused required provider (`createSeatGate`). Null: no waiting, as before.
  seatGate = null,
  readResumePr = createReviewPassPrReader(),
  readAcceptancePr = (input, o) => readResumePr(input, { ...o, refreshHead: true }), cardReadable = referralCardReadable,
  acceptPolicy = unattendedAcceptPolicy(),
  advisorySettings = resolvePostAcceptAdvisorySettings, recordAdvisoryShadow = recordPostAcceptAdvisoryShadow,
  recordAdvisoryLoops = recordPostAcceptAdvisoryLoops, recordAdvisoryRating = recordPostAcceptAdvisoryRating,
  advisoryLog = line => console.error(line),
  diagnostics, clock = Date.now,
  // The follow-up filings still owed. The CLI passes the durable one; a caller that names none gets one beside its store.
  outbox = outboxBeside(store),
}, driven) {
  const parsed = parseOperationArgv(declaration, argv);
  // The backlog and the earlier runs are read once per start, when first asked, not once per card.
  let backlog;
  const cards = () => (backlog ??= readBacklogCards());
  const findCard = (input, o) => findFiledRoundCards(input, { cards, ...o });
  const findHeld = (query) => findHeldRoundFindings(query, { cards });
  const runsOnce = readingOnce(store, outbox);
  // Set when the debt of an accept could not be written down: that accept is not published.
  let owedError = null;
  const owed = (run) => {
    try {
      recordOwedFilings({ run, outbox, store: runsOnce, op: declaration.name, findFiled: findCard, findHeld, now });
      return true;
    }
    catch (e) { owedError = `follow-up filing not recorded (${failureKind(e)})`; return false; }
  };
  const requiresCleanReferrals = acceptPolicy.value.unattendedAcceptRequiresCleanReferrals;
  // `filed: true` (an accept about to be recorded) admits a round-cards `changes` round only once its card is filed:
  // the run's own filing receipt names this reviewed head and this finding set. A bare `--answer=accept` has none.
  const acceptHold = (run, { filed = false } = {}) => {
    if (!requiresCleanReferrals) return null;
    try {
      // A `changes` round the round-cards rule cards and accepts goes through the same live-referral gate.
      const decision = roundCardsDecision(run);
      const receipt = run?.input?.roundCardsFiling;
      const roundCards = decision.apply === true && (!filed || (Boolean(receipt?.head)
        && receipt.head === run.findings?.read?.netBasis?.rev
        && receipt.fingerprint === roundCardsFilingKey(decision.cards)));
      // A card only queued stands while its job does, or once that job has left the card's own receipt.
      if (filed && roundCards && queuedOnly(receipt)) {
        const kept = outbox.kept(run.id);
        const gone = (receipt.jobs ?? [receipt]).some((j) => !jobHolds(j, outbox)
          && !kept.some((k) => k.path && j.claim && k.claim === j.claim));
        if (gone) return 'the follow-up card is only queued and its job is not at work';
      }
      const live = unattendedAcceptableVerdict(run?.verdict, { roundCards }) ? readAcceptancePr(run.input) : {};
      return unattendedAcceptHold({ ...run.input, verdict: run.verdict, ...live, head: live.headRefOid,
        expectedHead: run.findings?.read?.netBasis?.rev, roundCards, cardReadable });
    } catch (error) { return `live referrals unavailable: ${describeErrorClass('live-referrals', error)}`; }
  };
  const drive = (o) => {
    const guardedConfirm = (pending, current) => {
      const answer = o.autoConfirm?.(pending, current);
      if (answer?.value === 'accept' && (acceptHold(current, { filed: true }) || !owed(current))) return null;
      return answer;
    };
    // Explicit unattended resumes and the card-filing paths obey the same boundary as auto-confirm. A held resume
    // is reported on the outcome (`acceptHeld`), so a filing branch never claims an accept that did not happen.
    const acceptHeld = o.resume?.value === 'accept' ? (acceptHold(o.run, { filed: true }) ?? (owed(o.run) ? null : owedError)) : null;
    const resume = acceptHeld ? null : o.resume;
    driven.runId = o.run.id;
    driven.run = null;
    return driveRun({ ...o, resume, autoConfirm: guardedConfirm, parallelJudges, seatLanes, seatGate, clock })
      .then(async (out) => {
        driven.run = out?.run ?? null;
        if (out.stopped === 'waiting-provider') return out;
        if (out.error != null) {
          // Classify at the producer before telemetry, rendering, or either filing/accept continuation.
          const stopped = ['effect-halted', 'effect-refused', 'step-refused', 'juror-timeout'].includes(out.stopped)
            ? out.stopped : 'refused';
          return { ...out, stopped, reviewError: reviewErrorDiagnostic('drive-run', out.error, diagnostics) };
        }
        if (out?.run) {
          try {
            const resolved = advisorySettings({ log: advisoryLog });
            const mode = resolved?.value?.mode;
            const invalid = !resolved || Array.isArray(resolved) || !resolved.value || Array.isArray(resolved.value)
              || !['off', 'shadow', 'on'].includes(mode)
              || (resolved.invalid !== undefined && typeof resolved.invalid !== 'boolean') || resolved.invalid === true;
            const settings = { value: { mode: invalid ? 'shadow' : mode }, invalid };
            if (invalid) advisoryLog('post-accept-advisory warning: invalid resolved settings; using shadow');
            if (settings.value.mode !== 'off') {
              await recordAdvisoryLoops({ repo: out.run.input.repo, pr: Number(out.run.input.pr),
                head: out.run.findings?.read?.netBasis?.rev, runId: out.run.id, now, out: advisoryLog });
              if (out.run.verdict) await recordAdvisoryRating({ repo: out.run.input.repo, pr: Number(out.run.input.pr),
                head: out.run.findings?.read?.netBasis?.rev, runId: out.run.id, now, out: advisoryLog,
                findings: Object.hasOwn(out.run.verdict, 'admittedFindings')
                  ? out.run.verdict.admittedFindings : out.run.verdict.findings });
              if (out.stopped === 'complete' && out.run.findings?.confirm === 'accept') await recordAdvisoryShadow({ repo: out.run.input.repo, pr: Number(out.run.input.pr),
                head: out.run.findings?.read?.netBasis?.rev, loopsAfter: null, now, out: advisoryLog,
                decision: postAcceptAdvisoryDecision({ verdict: out.run.verdict, mode: settings.value.mode, invalid: settings.invalid }) });
            }
          } catch (error) {
            try { advisoryLog(`post-accept-advisory-shadow-miss: ${describeErrorClass('advisory-shadow', error)}; live review unaffected`); } catch { /* telemetry */ }
          }
        }
        return acceptHeld && out?.stopped === 'confirm' ? { ...out, acceptHeld } : out;
      });
  };
  const heldLine = (held) => `Unattended accept parked after filing: ${held}.`;
  if (parsed.control.help) {
    const { buildCliSpec } = await import('./cli-adapter.mjs');
    return { code: 0, lines: [buildCliSpec(declaration).usage], run: null, stopped: 'help' };
  }
  if (!parsed.ok) {
    const { buildCliSpec } = await import('./cli-adapter.mjs');
    return {
      code: 2,
      lines: [...parsed.errors.map((e) => `error: ${e}`), '', buildCliSpec(declaration).usage],
      run: null,
      stopped: 'refused',
    };
  }

  const activeJudge = makeJudge({
    cwd: parsed.control.cwd || null, model: parsed.control.model || null, provider: parsed.control.provider || null,
  });

  // One budget for this start: what finishing the old filings uses is gone for the present review.
  const budget = { left: OUTBOX_FINISH_PER_START };
  await finishOwedFilings({ outbox, store: runsOnce.unsunk, op: declaration.name, findFiled: findCard, findHeld,
    fileItem, now, publishNeedsYou,
    log: advisoryLog, budget, readThread: readAcceptancePr });
  // The review takes a while: the cards are looked up afresh for this start's own accept.
  backlog = undefined;

  const refuseSavedRun = (parked, reason) => {
    // A changed roster can prevent privacy migration. Keep the refusal, but withhold the saved record.
    let shown = null;
    try { shown = sanitizeRunFindings(parked, { registry }); } catch { /* never replace a refusal with a fresh panel */ }
    return { code: 2, run: shown, stopped: 'refused', lines: [`error: run ${parked.id} ${reason}`] };
  };

  // Both entry points must preserve the saved CI hold, even when timing settings or clearance change.
  const resumeCiHeldRecord = (parked, ciHeldRecordRetryMax) => {
    const refuse = reason => ({ refusal: refuseSavedRun(parked, reason) });
    const evidence = reviewRunEvidence(parked)?.ciHeldRecordRetry;
    if (!ciHeldRecordRetryCountersValid(evidence)) {
      return refuse('malformed CI-held record retry counters; inspect and repair the run store before retrying.');
    }
    if (!(ciHeldRecordRetryMax > 0 && Number.isFinite(evidence?.attempts)
      && evidence.attempts <= ciHeldRecordRetryMax)) {
      return refuse('CI-held record retry attempts spent or disabled; inspect run store and CI before retrying.');
    }
    const attempts = evidence.resumeAttempts;
    if (attempts >= RESUME_MAX_ATTEMPTS) {
      return refuse('record effect resume attempts spent; inspect run store and body-file refusal before retrying.');
    }
    // The record step bypasses confirm's live referral check. Refuse before touching the saved run.
    const hold = acceptHold(parked, { filed: true });
    if (hold) return refuse(`unattended accept held: ${hold}; resume after restoring clearance.`);
    const label = sinks[REVIEW_EFFECTS.LABEL];
    sinks = { ...sinks, [REVIEW_EFFECTS.LABEL]: Object.assign(
      (payload, ctx) => label(payload, { ...ctx, requireCiGate: true }), label) };
    // Persist the provenance before driving: a later pre-write failure replaces the effect's CI error.
    return { run: { ...parked, resumedAt: now(), ciHeldRecord: true, recordEffectResumeAttempts: attempts + 1 } };
  };

  let run;
  if (parsed.control.resume) {
    run = store.read(parsed.control.resume);
    if (!run) return { code: 2, lines: [`error: no run record for ${JSON.stringify(parsed.control.resume)}`], run: null, stopped: 'refused' };
    if (run.op !== declaration.name) {
      return { code: 2, lines: [`error: run ${run.id} is a \`${run.op}\` run, not \`${declaration.name}\``], run: null, stopped: 'refused' };
    }
    run = sanitizeRunFindings(run, { registry });
  }
  if (parsed.control.resume && reviewRunEvidence(run)?.ciHeldRecordRetry) {
    const { ciHeldRecordRetryMax } = redTeamOnSkipSettings({ log: advisoryLog }).value;
    const prepared = resumeCiHeldRecord(run, ciHeldRecordRetryMax);
    if (prepared.refusal) return prepared.refusal;
    run = prepared.run;
    store.write(run);
  }
  if (!parsed.control.resume || reviewRunEvidence(run)?.referralStageRefused) {
    // Card xq1xbsl — A RULING ON AN UNCHANGED HEAD RESUMES THE PAUSED REVIEW; IT DOES NOT START A NEW PANEL. A fresh
    // panel judges the same head again, raises referrals the first one did not, and parks the PR for a ruling it
    // already had (live 2026-10-08, #4361/#4388). The parked run already holds the panel's verdict and findings, so it
    // goes back to the step that reads the rulings and carries on from there. New referrals come only from a new push.
    const { ciHeldRecordRetryMax } = redTeamOnSkipSettings({ log: advisoryLog }).value;
    let resumedId = parsed.control.resume ?? null;
    if (!resumedId && parsed.input.repo && parsed.input.pr != null && process.env.WE_REVIEW_RESUME_PARKED !== '0') {
      try { resumedId = findResumableRun === defaultFindResumableRun
        ? defaultFindResumableRun({ repo: parsed.input.repo, pr: parsed.input.pr, ciHeldRecordRetryMax }, { readPr: readResumePr })
        : findResumableRun({ repo: parsed.input.repo, pr: parsed.input.pr, ciHeldRecordRetryMax }); } catch { resumedId = null; }
    }
    // A fresh-review fallback is allowed only after checking the saved run's no-fresh-panel refusals.
    let rewound = null;
    let persistSpent = null;
    try {
      let parked = resumedId ? store.read(resumedId) : null;
      // A run parked on a confirm, or one an earlier resume rewound and never finished (it died or threw part-way).
      // "Unfinished" = the earlier resume never got through `advise` (the same test `reviewRunEvidence` applies).
      const unfinishedResume = Boolean(parked?.resumeOf) && !parked.stepTimings?.find((t) => t.step === 'advise')?.finishedAt;
      const suspendedEffect = !parked?.resumeOf && parked?.pending?.kind === 'effect' && parked.pending.step === RESUME_STEP;
      const recordEvidence = reviewRunEvidence(parked);
      if (recordEvidence?.ciHeldRecordRetry && !ciHeldRecordRetryCountersValid(recordEvidence.ciHeldRecordRetry)) {
        return resumeCiHeldRecord(parked, ciHeldRecordRetryMax).refusal;
      }
      const ciHeldRecordRetry = ciHeldRecordRetryMax > 0 && Number.isFinite(recordEvidence?.ciHeldRecordRetry?.attempts)
        && recordEvidence.ciHeldRecordRetry.attempts <= ciHeldRecordRetryMax;
      const retryableRecordEffect = recordEvidence?.retryableRecordEffect === true || ciHeldRecordRetry;
      const recordAttempts = Math.max(0, Number(parked?.recordEffectResumeAttempts) || 0);
      const effectAttempts = Math.max(0, Number(parked?.referralEffectResumeAttempts) || 0);
      const attempts = suspendedEffect ? effectAttempts : unfinishedResume ? Number(parked.resumeOf.attempts) || 1 : 0;
      // A resume that keeps failing is bounded: after RESUME_MAX_ATTEMPTS the round falls back to a fresh review.
      // `review.seatsByTouchSet` — a parked run is resumed only under the roster it was judged with; a declaration that
      // seats the security juror differently would reason about a run shape that no longer exists, so that case
      // starts a fresh review instead (same fallback as any other doubt here).
      const rosterMatches = !parked || securitySeatFromRun(parked) === declaresSecuritySeat(declaration)
        && Boolean(parked?.findings?.read?.cardOnlyLight) === Boolean(declaration.cardOnlyLight);
      // Card 5752 — a parked run whose referral persist failed and whose retry budget is spent is never replaced by a
      // fresh panel: that is the operator's call now (the exhausted hold raises the needs-you), so the round refuses.
      const parkedEvidence = parked && parked.op === declaration.name ? reviewRunEvidence(parked) : null;
      if (parkedEvidence?.referralStageRefused) {
        let ruled = false;
        try {
          ruled = declaration.steps[parked.cursor]?.name === 'stageVerdict'
            && refusedReferralsAreRuled({ ...readAcceptancePr(parked.input), number: parked.input.pr }, parkedEvidence,
              { repo: parked.input.repo, cardReadable });
        } catch { /* unreadable live evidence keeps the refusal */ }
        if (!ruled) return refuseSavedRun(parked,
          'still requires readable standing referral rulings on its reviewed head; resume after ruling every finding.');
      }
      const resumeAdvise = parkedEvidence?.resumeAdvise === true;
      const adviseAttempts = Math.max(0, Number(parked?.resumeOf?.adviseAttempts) || 0);
      // A fresh-panel fallback cannot resolve an unknown external write. Keep its non-idempotent replay fence
      // even after the advisory retry budget is spent; a person must resolve the saved effect outcome.
      if (resumeAdvise && adviseAttempts >= RESUME_MAX_ATTEMPTS
        && parked.effects?.some(e => e.step === 'advise' && e.status === 'pending' && !e.idempotent)) {
        return refuseSavedRun(parked, 'has an unresolved advisory effect; '
          + 'automatic retries are spent and no fresh panel is started. Resolve the saved effect outcome first.');
      }
      if (suspendedEffect && effectAttempts >= RESUME_MAX_ATTEMPTS) {
        return refuseSavedRun(parked, 'suspended referral resume attempts spent; inspect run store and ruling.');
      }
      if (retryableRecordEffect && recordAttempts >= RESUME_MAX_ATTEMPTS) {
        return refuseSavedRun(parked, 'record effect resume attempts spent; inspect run store and body-file refusal before retrying.');
      }
      const persistBudgetSpent = parkedEvidence?.persistenceFailed
        && (persistRetryBudgetSpent(parkedEvidence) || attempts >= RESUME_MAX_ATTEMPTS);
      // An unfinished effect belongs to its saved panel, even if the new roster or retry
      // budget would otherwise select the fresh-review fallback.
      if (!persistBudgetSpent && parked?.op === declaration.name && parked.pending?.kind === 'effect') {
        if (!rosterMatches) return refuseSavedRun(parked,
          'the declaration changed under a suspended run; refusing to resume it.');
        try { parked = sanitizeRunFindings(parked, { registry }); }
        catch { return refuseSavedRun(parked,
          'the declaration changed under a suspended run; refusing to resume it.'); }
      }
      // Every visited step (including finished earlier seats), the parked seat and every saved answer must
      // retain its name at the same index. New seats after those positions are still asked by driveRun.
      const seatResume = parkedEvidence?.seatResumeReady === true
        && Array.isArray(parked.stepTimings) && parked.stepTimings.length > 0
        && [...parked.stepTimings, parked.pending, ...parked.prefilledSeats].every(s =>
          Number.isSafeInteger(s?.stepIndex) && s.stepIndex >= 0
          && typeof s.step === 'string' && declaration.steps[s.stepIndex]?.name === s.step);
      if (persistBudgetSpent) {
        persistSpent = parked.id;
      } else if (parked && parked.op === declaration.name && (resumeAdvise ? adviseAttempts : attempts) < RESUME_MAX_ATTEMPTS && rosterMatches
        && (parked.pending?.kind === 'confirm' || unfinishedResume || parkedEvidence?.referralStageRefused || suspendedEffect || retryableRecordEffect || seatResume)) {
        const prepared = ciHeldRecordRetry ? resumeCiHeldRecord(parked, ciHeldRecordRetryMax) : null;
        if (prepared?.refusal) return prepared.refusal;
        try { parked = sanitizeRunFindings(prepared?.run ?? parked, { registry }); }
        catch { return refuseSavedRun(parked,
          'the saved run is incompatible with this declaration; refusing to resume it.'); }
        // Continue an interrupted advisory step in place: its effect history skips applied writes and refuses
        // unknown non-idempotent outcomes. Rewinding it would discard both protections. Persistence attempts do
        // not consume this later step's retry budget.
        rewound = prepared ? parked : seatResume ? { ...parked, seatTimeoutResume: { attempts: 1, at: now() } }
          : retryableRecordEffect ? { ...parked, resumedAt: now(), recordEffectResumeAttempts: recordAttempts + 1 }
          : suspendedEffect ? { ...parked, resumedAt: now(), referralEffectResumeAttempts: effectAttempts + 1 } : resumeAdvise ? { ...parked, resumedAt: now() }
          : rewindRunToStep(parked, { registry, step: RESUME_STEP, at: now() });
        // The rewind drops the parked verdict and the referral step, and the record is saved before the resumed pass
        // finishes. Keep what it set aside (`resumeOf`) so a resume that fails part-way still reads as the parked run
        // it was (`reviewRunEvidence`) and is resumed again, never replaced by a fresh panel. An unfinished earlier
        // resume keeps ITS `resumeOf` (the last parked pass); a finished, re-parked one captures its new parked pass.
        // A pass parked on a FAILED referral persist spends one slot of the hold's retry budget per resume, finished or
        // not (`persistRetries`, read back by `reviewRunEvidence`): a resume that keeps dying part-way must exhaust the
        // budget too, never reach the RESUME_MAX_ATTEMPTS fresh-panel fallback with the budget unspent.
        const persistRetries = Math.max(0, Number(parked.resumeOf?.persistRetries) || 0)
          + (reviewRunEvidence(parked)?.persistenceFailed ? 1 : 0);
        if (!suspendedEffect && !retryableRecordEffect && !seatResume) rewound = { ...rewound, resumeOf: unfinishedResume
          ? { ...parked.resumeOf, attempts: attempts + 1, ...(persistRetries ? { persistRetries } : {}),
            ...(resumeAdvise ? { adviseAttempts: adviseAttempts + 1 } : {}) }
          : { verdict: parked.findings?.referralVerdict ?? parked.verdict ?? null,
            mandatoryReferrals: parked.findings?.mandatoryReferrals ?? null,
            adviseFinishedAt: parked.stepTimings?.find((t) => t.step === 'advise')?.finishedAt ?? null, attempts: 1,
            ...(persistRetries ? { persistRetries } : {}) } };
      }
    } catch { rewound = null; }
    if (persistSpent) {
      return { code: 2, run: null, stopped: 'refused', lines: [`error: run ${persistSpent} failed to persist its mandatory `
        + 'referrals and its automatic persist retries are spent; no fresh panel is started in its place. It waits on the '
        + 'operator (needs-you via the exhausted referral hold) or a new push.'] };
    }
    if (rewound) {
      run = rewound;
      store.write(run);
    } else {
      run = startRun({
        op: declaration.name,
        id: parsed.control.runId || mintRunId(parsed.input.pr),
        // #xu2pp2m — see `applyUnattendedActorDefault`: this driver is the UNATTENDED one, so an unnamed actor
        // is an agent, never `review-pr`'s own human-terminal `'operator'` default.
        input: applyUnattendedActorDefault(parsed.input, argv),
        registry,
      });
      store.write(run);
    }
  }

  let resume = null;
  if (parsed.control.answer != null) {
    const status = runStatus(run, { registry });
    if (status !== 'awaiting-confirm') {
      return {
        code: 2,
        lines: [`error: run ${run.id} is \`${status}\`, not awaiting a decision — refusing an --answer for a question that has not been asked.`],
        run,
        stopped: 'refused',
      };
    }
    resume = { step: run.pending.step, value: parsed.control.answer };
    for (const [field, value] of Object.entries(parsed.control.confirm)) {
      run = { ...run, input: { ...run.input, [field]: value } };
    }
    if (Object.keys(parsed.control.confirm).length) store.write(run);
  }

  // An interrupted advisory can contain an unknown comment/label write. Keep the executor's replay fence,
  // but report a normal halt instead of letting its pre-flight refusal escape this unattended invocation.
  // The saved entries stay intact, and the resume counter above still bounds subsequent attempts.
  const unresolvedAdvisory = reviewRunEvidence(run)?.resumeAdvise && run.effects?.find(e =>
    e.step === 'advise' && e.stepIndex === run.pending?.stepIndex && e.status === 'pending' && !e.idempotent);
  if (unresolvedAdvisory) {
    const outcome = { run, stopped: 'effect-halted', applied: [], error: new Error(
      `effect ${unresolvedAdvisory.key} (${unresolvedAdvisory.type}) has an UNKNOWN outcome; `
      + 'it is not idempotent and cannot be replayed. Resolve the saved effect outcome by hand first.') };
    outcome.reviewError = reviewErrorDiagnostic('drive-run', outcome.error, diagnostics);
    return { ...renderReviewOutcome({ outcome, json: parsed.control.json, declaration }), run, stopped: outcome.stopped };
  }

  // THE ONE LINE THIS FILE ADDS TO THE DRIVE CALL: an UNATTENDED policy, and `attemptedBy: 'agent'` so a
  // reader of the run's own step-timing record can tell this pass apart from a human at a terminal — the same
  // distinction `applyPendingEffects`'s `attemptedBy` already threads for its effect rows.
  const outcome = await drive({
    run, registry, store, sinks, judge: activeJudge, resume, autoConfirm, attemptedBy: 'agent',
  });

  // Not a failure: no verdict, no label, nothing published. The review job tries again when the hold allows.
  if (outcome.stopped === 'waiting-provider') {
    const { provider, reason, retryAt, at } = outcome.wait;
    advisoryLog(`review waiting for provider: ${provider} — ${reason}; next attempt at ${retryAt}`);
    const payload = { runId: outcome.run.id, op: outcome.run.op, stopped: 'waiting-provider', provider, reason, retryAt, at };
    return { code: 0, lines: [JSON.stringify(payload, null, 2)], run: outcome.run, stopped: 'waiting-provider' };
  }

  if (outcome.stopped === 'juror-timeout') {
    const seat = outcome.run.seatTimeouts.findLast(s => s.step === outcome.run.pending?.step);
    const { lens, provider, model, head, timeoutMs, wallMs } = seat;
    const payload = { stopped: 'juror-timeout', runId: outcome.run.id, lens, provider, model, head, timeoutMs, wallMs,
      ...outcome.reviewError };
    return { code: 1, lines: [JSON.stringify(payload, null, 2)], run: outcome.run, ...payload };
  }

  // The debt of the accept could not be written down, so nothing was published: the run holds, as for a failed filing.
  if (owedError && outcome.stopped === 'confirm') {
    const rendered = renderReviewOutcome({ outcome, json: parsed.control.json, declaration });
    const lines = parsed.control.json
      ? [JSON.stringify({ ...JSON.parse(rendered.lines[0]), followUpFilingError: owedError }, null, 2)]
      : [...rendered.lines, '', `FAILED to record the follow-up card owed: ${owedError}`, 'The run stays parked — nothing was published.'];
    return { code: 1, lines, run: outcome.run, stopped: outcome.stopped };
  }

  // Patch 2 of review.fastUntilRelease20261226 — an accept on a change with no way in keeps its findings as follow-ups:
  // one card, filed after the accept is recorded, so a refused filing never holds the merge (the PR comment has them).
  let followUpLines = [];
  let followUpFilingError = null;
  if (outcome.stopped === 'complete' && outcome.run?.findings?.confirm === 'accept' && outcome.run.verdict?.followUps?.length) {
    const { pr, repo } = outcome.run.input;
    const read = outcome.run.findings.read ?? {};
    const head = read.netBasis?.rev ?? null;
    const decision = followUpDecision(outcome.run);
    let failed = null;
    let unfiled = decision.cards;
    let cardCount = 1;
    let heldByKey = 0;
    let stillOwed = 0;
    try {
      const { parts, prior, byKey } = planRoundCardParts({ repo, pr, head, decision, run: outcome.run, store: runsOnce, op: declaration.name,
        findFiled: findCard, findHeld, now, outbox });
      cardCount = parts.length + prior.length;
      heldByKey = byKey;
      // A resume of a completed run comes here again: a landed card or a kept receipt answers it, as in the round-cards path.
      // `unfiledTo`: a queued filing that fails later, in the landing job, is reported from there.
      const whole = roundCardsFilingKey(decision.cards);
      const kept = keptWholeSet({ parts, cards: decision.cards, outbox, run: outcome.run, store: runsOnce, op: declaration.name, repo, pr, head,
        fingerprint: whole, nowMs: Date.parse(now()) });
      const done = kept ? null : await fileRoundCardParts({ parts, prior, run: outcome.run, head, store: runsOnce, op: declaration.name, repo, pr,
        findFiled: findCard, fileItem, now, unfiledTo: { repo, pr, head }, outbox, budget });
      failed = done?.error ?? null;
      stillOwed = done?.owed ?? 0;
      if (failed) unfiled = done.unfiled;
      // A set with a card still owed has no receipt as a whole.
      else if (done && !done.reused && !stillOwed) {
        runsOnce.write({ ...done.run, input: { ...done.run.input, roundCardsFiling: { ...receiptOfSet(done.receipts), fingerprint: whole } } });
      }
    } catch (e) {
      failed = describeErrorClass('filing-failed', e);
    }
    if (failed) {
      // Nobody reads the comments of merged changes: the unfiled findings also go to the learnings pool.
      followUpFilingError = failed;
      try {
        appendLearning(buildFollowUpQueueEntry({ repo, pr, runId: outcome.run.id, findings: unfiled }), { session });
      } catch (e) {
        followUpFilingError = `${failed}; ${describeErrorClass('pool-filing-failed', e)}`;
        // Neither the card nor the pool holds the findings: a person is asked. The accept stays.
        try {
          publishNeedsYou({ repo, pr: Number(pr), head: head ?? '', kind: 'follow-up-findings-unfiled', title: '',
            reason: `accepted, but ${unfiled.length} follow-up finding(s) could not be filed (run ${outcome.run.id}); they are in the PR comment` });
        } catch (publishError) {
          followUpFilingError += `; ${describeErrorClass('needs-you-failed', publishError)}`;
        }
      }
    }
    followUpLines = [failed ? `follow-up card NOT filed (${followUpFilingError}); the findings stay in the PR comment.`
      : stillOwed ? `${stillOwed} of ${cardCount} follow-up cards are still owed; a later start of the loop files them.`
      : `${decision.cards.length} finding(s) filed as ${cardCount > 1 ? `${cardCount} follow-up cards` : 'a follow-up card'}.`,
    ...(!failed && heldByKey ? [roundCardsByKeyLine(heldByKey)] : [])];
  }

  if (outcome.stopped === 'confirm') {
    const hold = acceptHold(outcome.run);
    if (hold) {
      const rendered = renderReviewOutcome({ outcome, json: parsed.control.json, declaration });
      return { ...rendered, lines: parsed.control.json ? rendered.lines
        : [...rendered.lines, `Unattended accept parked: ${hold}.`], run: outcome.run, stopped: outcome.stopped };
    }
  }

  // ── THE MECHANIZED PREVENTION-FILING BRANCH (#2749 fix, 2026-09-26 scope ruling) ─────────────────────────
  // `reviewLoopAutoConfirm` DECLINES a `prevention-outstanding` verdict (it must — filing a card is impure
  // I/O, and the policy stays pure). Filing the owed guard(s) is NOT a decision for an operator, so this is
  // NEVER surfaced as a queued-for-a-human notice: the loop files ONE real backlog card itself, through the
  // declared `file-item` operation (`buildPreventionFilingInput` — pure — derives its input from the SAME
  // findings the verdict already carries), cleared to the conveyor, and — only once that filing actually
  // succeeds — resumes THIS SAME run with the `accept` the policy would not answer itself. The debt is now
  // TRACKED (a real card, not a notice nobody is obligated to act on), so the #2823 "blocks a clean accept
  // until filed" gate is satisfied by construction. A FAILED filing does the opposite of the accept path: it
  // leaves the run parked EXACTLY as it was (nothing recorded) and reports the failure loudly — never
  // swallowed, and never advances to a mechanical accept over a debt that, this time, genuinely went unfiled.
  if (isPreventionOutstandingParked(outcome)) {
    const { pr, repo } = outcome.run.input;
    const head = outcome.run.findings?.read?.netBasis?.rev ?? null;
    const findings = outcome.run.verdict.findings;
    const filingInput = buildPreventionFilingInput({ repo, pr, head, findings });
    let filedPayload = null;
    let filingError = null;
    // PR #2766 advisory — a retry after an `effect-halted` accept must not file a SECOND card for guards an
    // earlier round already filed, and must still file any guard its fresh jury newly names.
    let alreadyFiled = null;
    try {
      const prior = findFiledPrevention(filingInput, { head, findings });
      const priorCards = Array.isArray(prior?.uncovered) ? (prior.filed ?? []) : [];
      if (priorCards.length && prior.uncovered.length === 0) {
        alreadyFiled = priorCards[0];
      } else {
        const toFile = priorCards.length
          ? buildPreventionFilingInput({ repo, pr, head, findings: prior.uncovered })
          : filingInput;
        const filed = await fileItem(toFile);
        if (filed?.code !== 0) {
          filingError = refusalClass('filing-refused', filed?.lines);
        } else {
          // The card IS filed (exit 0) — so an unreadable stdout (a Node warning line before the JSON, or no JSON
          // at all) must never crash the loop, and must never re-park either (PR #2767 advisory).
          filedPayload = parseFiledPayload(filed.lines);
        }
      }
    } catch (e) {
      filingError = describeErrorClass('filing-failed', e);
    }

    if (filingError) {
      const rendered = renderReviewOutcome({ outcome, json: parsed.control.json, declaration });
      if (parsed.control.json) {
        const payload = { ...JSON.parse(rendered.lines[0]), preventionFilingError: filingError };
        return { code: 1, lines: [JSON.stringify(payload, null, 2)], run: outcome.run, stopped: outcome.stopped };
      }
      return {
        code: 1,
        lines: [
          ...rendered.lines, '',
          `FAILED to file the owed prevention card mechanically: ${filingError}`,
          'The run stays parked — nothing was recorded, and this verdict is never auto-cleared unfiled.',
        ],
        run: outcome.run,
        stopped: outcome.stopped,
      };
    }

    const filedNum = alreadyFiled ? alreadyFiled.num : (filedPayload?.verdict?.num ?? null);
    const filedRel = alreadyFiled ? alreadyFiled.path : (filedPayload?.verdict?.rel ?? null);
    // #4493 — the production filer now spawns a detached landing job (see `fileItemForPreventionViaLandingJob`)
    // rather than filing synchronously, so `filedNum`/`filedRel` are genuinely unknown yet on that path — never
    // confuse that with the pre-existing "stdout was unreadable" case (`filedPayload` parsed to `{}`), which
    // stays rendered exactly as before via the `(no path) (#?)` fallback below.
    const filedQueued = !alreadyFiled && filedPayload?.queued === true;
    const filedHandle = filedQueued ? (filedPayload?.handle ?? null) : null;

    // THE CARD IS FILED AND TRACKED — resume THIS SAME run with the mechanical `accept` the policy itself
    // declined to answer, so the label swap + durable comment apply exactly as a clean accept's would.
    const acceptResume = { step: outcome.run.pending.step, value: 'accept' };
    const acceptedOutcome = await drive({
      run: outcome.run, registry, store, sinks, judge: activeJudge, resume: acceptResume, autoConfirm, attemptedBy: 'agent',
    });
    const rendered = renderReviewOutcome({ outcome: acceptedOutcome, json: parsed.control.json, declaration });
    if (parsed.control.json) {
      const payload = {
        ...JSON.parse(rendered.lines[0]),
        preventionFiled: {
          num: filedNum, path: filedRel,
          ...(alreadyFiled ? { alreadyFiled: true } : {}),
          ...(filedQueued ? { queued: true, handle: filedHandle } : {}),
        },
        ...(acceptedOutcome.acceptHeld ? { acceptParked: acceptedOutcome.acceptHeld } : {}),
      };
      return { code: rendered.code, lines: [JSON.stringify(payload, null, 2)], run: acceptedOutcome.run, stopped: acceptedOutcome.stopped };
    }
    return {
      code: rendered.code,
      lines: [
        ...rendered.lines, '',
        ...(acceptedOutcome.acceptHeld ? [heldLine(acceptedOutcome.acceptHeld)] : []),
        alreadyFiled
          ? `prevention guard(s) ALREADY filed by an earlier round — ${filedRel} (#${filedNum}); not filed again.`
          : filedQueued
            ? `prevention guard(s) queued for landing via a lane (tracking ${filedHandle ?? 'an untracked job'}), `
              + 'cleared to the conveyor; no human was asked.'
            : `prevention guard(s) filed mechanically — ${filedRel ?? '(no path)'} (#${filedNum ?? '?'}), cleared to `
              + 'the conveyor; no human was asked.',
      ],
      run: acceptedOutcome.run,
      stopped: acceptedOutcome.stopped,
    };
  }

  // ── CARDS 5471 / 5470 — A LATER ROUND THAT ENDS IN CARDS, NOT ANOTHER FIX ROUND ─────────────────────────────────────
  // `reviewLoopAutoConfirm` DECLINES a round the round rules turn into cards (the round budget past K, or the binding
  // prior round when `on`): filing is impure, so it happens here, exactly like the prevention branch above. ONE card
  // carries every deferred finding; only once it is filed (or queued for landing) does THIS SAME run resume with
  // `accept`, its `--reason` naming the rule and one line per carded finding (rendered in the PR comment). A failed
  // filing leaves the run parked and unaccepted, and says so loudly — never an accept over findings that went unfiled.
  if (isRoundCardsParked(outcome)) {
    const decision = roundCardsDecision(outcome.run);
    const { pr, repo } = outcome.run.input;
    const head = outcome.run.findings?.read?.netBasis?.rev ?? null;
    // The filing identity is title + head + the finding set. A card that landed answers a retry; so does the receipt this
    // run kept for a card still queued for landing (PR #4714 review) — either way the filing is reused, never repeated.
    const fingerprint = roundCardsFilingKey(decision.cards);
    let done = null;
    let filingError = null;
    let heldByKey = 0;
    try {
      const { parts, prior, byKey, relies } = planRoundCardParts({ repo, pr, head, decision, run: outcome.run, store: runsOnce, op: declaration.name,
        findFiled: findCard, findHeld, now, outbox });
      heldByKey = byKey;
      // This accept leans on those records: the run is named on them before it goes out.
      for (const record of relies) outbox.owe(record, outcome.run.id);
      const kept = parts.length + prior.length > 1
        ? keptWholeSet({ parts, cards: decision.cards, outbox, run: outcome.run, store: runsOnce, op: declaration.name, repo, pr, head,
          fingerprint, nowMs: Date.parse(now()) })
        : null;
      done = kept ? { run: outcome.run, receipts: [kept], reused: true, error: null }
        : await fileRoundCardParts({ parts, prior, run: outcome.run, head, store: runsOnce, op: declaration.name, repo, pr,
          findFiled: findCard, fileItem, now, outbox, budget,
          tellHeld: () => {
            try {
              publishNeedsYou({ repo, pr: Number(pr), head: head ?? '', kind: 'follow-up-filing-stuck', title: '',
                reason: `the accept is held: an earlier follow-up card filing is unconfirmed (run ${outcome.run.id})` });
              return true;
            } catch (e) { advisoryLog(`follow-up outbox: ${describeErrorClass('outbox', e)}`); return false; }
          } });
      filingError = done.error;
    } catch (e) {
      filingError = describeErrorClass('filing-failed', e);
    }
    if (filingError) {
      const rendered = renderReviewOutcome({ outcome, json: parsed.control.json, declaration });
      if (parsed.control.json) {
        const payload = { ...JSON.parse(rendered.lines[0]), roundCardsFilingError: filingError };
        return { code: 1, lines: [JSON.stringify(payload, null, 2)], run: outcome.run, stopped: outcome.stopped };
      }
      return {
        code: 1,
        lines: [...rendered.lines, '', `FAILED to file the round's follow-up card: ${filingError}`,
          'The run stays parked — nothing was recorded, and these findings are never accepted unfiled.'],
        run: outcome.run,
        stopped: outcome.stopped,
      };
    }
    const alreadyFiled = done.reused;
    const first = receiptOfSet(done.receipts);
    const queued = first.queued === true;
    const { num, path } = first;
    const handle = queued ? (first.handle ?? null) : null;
    const where = done.receipts.map((r) => r.path ?? (r.queued ? `queued for landing (${r.handle ?? 'untracked job'})` : '(no path)')).join(', ');
    // The receipt is stored on the run BEFORE the accept is driven: if the accept fails part-way, the retry finds it.
    const receipt = { head, fingerprint, num, path, queued: first.queued === true, handle: first.handle ?? null, at: first.at,
      ...(first.owed ? { owed: true } : {}),
      // Every job the accept leans on, not only that of the receipt shown.
      ...(queued ? { jobs: done.receipts.filter(queuedOnly).map((r) => ({ claim: r.claim ?? null, handle: r.handle ?? null })) } : {}) };
    const accepting = {
      ...done.run,
      input: { ...done.run.input, reason: roundCardsAcceptReason({ decision, filed: where, repo, byKey: heldByKey }), roundCardsFiling: receipt },
    };
    store.write(accepting);
    const acceptedOutcome = await drive({
      run: accepting, registry, store, sinks, judge: activeJudge, resume: { step: outcome.run.pending.step, value: 'accept' },
      autoConfirm, attemptedBy: 'agent',
    });
    const rendered = renderReviewOutcome({ outcome: acceptedOutcome, json: parsed.control.json, declaration });
    const summaryLine = `round-cards: ${repo}#${pr} round ${decision.round ?? '?'} (${decision.rule}${decision.k ? `, K=${decision.k}` : ''}): `
      + `${acceptedOutcome.acceptHeld ? 'NOT accepted' : 'accepted'}; ${decision.cards.length} finding(s) carded → ${where}`
      + `${alreadyFiled ? ' (already filed)' : ''}`;
    if (parsed.control.json) {
      const payload = {
        ...JSON.parse(rendered.lines[0]),
        roundCardsFiled: { rule: decision.rule, round: decision.round, k: decision.k, count: decision.cards.length, num, path,
          ...(alreadyFiled ? { alreadyFiled: true } : {}), ...(queued ? { queued: true, handle } : {}) },
        ...(acceptedOutcome.acceptHeld ? { acceptParked: acceptedOutcome.acceptHeld } : {}),
      };
      return { code: rendered.code, lines: [JSON.stringify(payload, null, 2)], run: acceptedOutcome.run, stopped: acceptedOutcome.stopped };
    }
    return { code: rendered.code, lines: [...rendered.lines, '', summaryLine,
      ...(acceptedOutcome.acceptHeld ? [heldLine(acceptedOutcome.acceptHeld)] : [])], run: acceptedOutcome.run, stopped: acceptedOutcome.stopped };
  }

  // ── THE QUEUED-ACCEPT BRANCH — the one behaviour `runOperationCli` does not have ──────────────────────────
  // The policy already declined a CLEAN accept on a `review:human` PR (see `review-loop-policy.mjs`); this
  // only decides whether to FILE the notification and say so, or fall through to the SAME rendering the
  // human CLI would give an ordinary confirm stop. `prevention-outstanding` NEVER reaches this branch — see
  // the mechanized branch above, which handles that verdict before this one is ever consulted.
  //
  // #x100grep — EVERY EXIT OF THIS FUNCTION CARRIES `run.verdict.loop` THROUGH UNMODIFIED, this branch
  // included. A future caller (the reconcile/runner wiring this item deliberately does not build, or a human)
  // decides whether to dispatch ANOTHER round or stop by reading `converged`/`in-progress`/`exhausted`/
  // `escalated` off exactly this field — so a branch that rendered its own bespoke JSON shape here, without
  // it, would be the one stop a caller most needs the loop status at (a clean review is precisely the round
  // that would otherwise look done) and the one stop that omitted it.
  if (isQueuedAcceptStop(outcome)) {
    const { pr, repo } = outcome.run.input;
    const entry = buildAcceptQueueEntry({ repo, pr, runId: outcome.run.id });
    const resumeCmd = acceptResumeCommand({ runId: outcome.run.id, repo, pr });
    let filed = null;
    let filingError = null;
    try {
      filed = appendLearning(entry, { session });
    } catch (e) {
      // A FAILED FILING DOES NOT UN-PARK THE RUN. The run is still safely suspended — nothing was answered —
      // so the worst this costs is a human finding out later than they might have, never a wrongly-recorded
      // accept. Reported loudly rather than swallowed, because "the notification silently never went out" is
      // exactly the failure mode this branch exists to avoid.
      filingError = describeErrorClass('filing-failed', e);
    }

    if (parsed.control.json) {
      const payload = {
        ...outcomePayload({ run: outcome.run, stopped: outcome.stopped, ownedBy: declaration.ownedBy }),
        queued: 'accept-needs-human',
        resumeCommand: resumeCmd,
        filedTo: filed ? filed.path : null,
        ...(filingError ? { filingError } : {}),
      };
      return { code: filingError ? 1 : 0, lines: [JSON.stringify(payload, null, 2)], run: outcome.run, stopped: outcome.stopped };
    }
    return {
      code: filingError ? 1 : 0,
      lines: [
        `run ${outcome.run.id} — QUEUED for a human: ${repo}#${pr}'s review reduced to ACCEPT.`,
        'An unattended agent actor never records an accept — that verdict now needs a human to clear it on '
        + 'their own time.',
        ...(filingError
          ? [`FAILED to file the learnings-pool notice: ${filingError}`]
          : [`filed → ${filed.path}`]),
        `clear it: ${resumeCmd}`,
      ],
      run: outcome.run,
      stopped: outcome.stopped,
    };
  }

  // ── THE PREVENTION-FILED BRANCH — reachable only via a HUMAN's manual `--answer=accept` resume of a
  // previously-parked `prevention-outstanding` run (`#3442`'s automatic version, answered by `reviewLoopAutoConfirm`
  // itself, was REVERSED by the #2749 fix above — see that function's doc). A human who read the queued notice,
  // decided to file (or already had) the named guard(s), and resumed with `--answer=accept` still gets this
  // same file-then-notify treatment: the accept already recorded (a human answered it), so this only files the
  // named guard(s) as the notification, then falls through to the ordinary rendering below (an `accept`
  // outcome, same as a genuinely clean verdict would render) with the filing result spliced in.
  if (isPreventionOutstandingClear(outcome)) {
    const { pr, repo } = outcome.run.input;
    // PER-FINDING, NOT PER-RUN (review, finding 1). `buildPreventionQueueEntry` REFUSES rather than truncates
    // a guard whose own text overflows `FIELD_CAPS` (see that function) — a single oversized `prevention`
    // string must not (a) crash this whole invocation uncaught (the accept already recorded; a caller with no
    // try/catch of its own would get an unhandled rejection over a PR that already cleared) or (b) block filing
    // every OTHER guard in the same run that would have fit. So both the BUILD and the APPEND are inside one
    // try/catch, per finding — one bad guard's failure is isolated and reported, the rest still file.
    const filedPaths = [];
    const buildOrFileErrors = [];
    for (const finding of outcome.run.verdict.findings.filter(hasUncapturedPrevention)) {
      try {
        const entry = buildPreventionQueueEntry({ repo, pr, runId: outcome.run.id, finding });
        filedPaths.push(appendLearning(entry, { session }).path);
      } catch (e) {
        // NEITHER FAILURE UN-DOES THE ACCEPT — it already recorded. The worst this costs is a human finding
        // out about this one unfiled guard later than they might have; reported loudly rather than swallowed,
        // same posture as the queued-accept branch's own filing failure.
        buildOrFileErrors.push(describeErrorClass('filing-failed', e));
      }
    }
    const filingError = buildOrFileErrors.length ? buildOrFileErrors.join('; ') : null;

    if (parsed.control.json) {
      // FIXED (independent review of PR #1784, CONFIRMED): this used to hardcode `code: filingError ? 1 : 0`,
      // ignoring `outcome.stopped` entirely — the SAME `renderOutcome`-bypass shape the plain-text branch
      // below never had (it already delegates to `rendered.code`, which IS `renderOutcome`'s own stopped-aware
      // value). `isPreventionOutstandingClear` narrows entry to this branch to the two genuine-success stops
      // (`'complete'`, `'effect-in-flight'`), so `baseCode` is 0 in the only cases this branch runs today —
      // but deriving it from `outcome.stopped`, the same success set `renderOutcome`'s own JSON path uses
      // (minus `'confirm'`, not reachable here), keeps this branch correct on its own terms rather than
      // correct only because a guard elsewhere happens to protect it.
      const baseCode = outcome.stopped === 'complete' || outcome.stopped === 'effect-in-flight' ? 0 : 1;
      const payload = {
        ...outcomePayload({ run: outcome.run, stopped: outcome.stopped, ownedBy: declaration.ownedBy }),
        preventionFiled: filedPaths,
        ...(filingError ? { preventionFilingError: filingError } : {}),
      };
      return { code: filingError ? 1 : baseCode, lines: [JSON.stringify(payload, null, 2)], run: outcome.run, stopped: outcome.stopped };
    }
    const rendered = renderReviewOutcome({ outcome, json: false, declaration });
    return {
      code: filingError ? 1 : rendered.code,
      lines: [
        ...rendered.lines,
        '',
        `prevention-outstanding auto-cleared to accept — ${filedPaths.length} named guard(s) filed to the `
        + 'learnings pool:',
        ...filedPaths.map((p) => `  filed → ${p}`),
        ...(filingError ? [`FAILED to file (some guard(s) may be unfiled): ${filingError}`] : []),
      ],
      run: outcome.run,
      stopped: outcome.stopped,
    };
  }

  const rendered = renderReviewOutcome({ outcome, json: parsed.control.json, declaration });
  // THE LOOP STATUS, NAMED IN WORDS, on a stop this file did not special-case (a bounce that landed, a stop
  // exhausted at the cap, an ordinary human-addressed park). `--json` already carries `run.verdict.loop`
  // inside the printed `verdict` field (via `outcomePayload`, which `renderOutcome` calls); this adds nothing
  // new to the record, only to what a human reads first.
  const loop = outcome.run?.verdict?.loop;
  const loopLine = (!parsed.control.json && loop && typeof loop === 'object')
    ? [`review loop: ${loop.outcome} — ${loop.why}`]
    : [];
  // `--json` output stays one document. A failed follow-up filing is a field of it; the exit code stays the accept's.
  if (parsed.control.json && followUpFilingError) {
    const payload = { ...outcomePayload({ run: outcome.run, stopped: outcome.stopped, ownedBy: declaration.ownedBy }), followUpFilingError };
    return { code: rendered.code, lines: [JSON.stringify(payload, null, 2)], run: outcome.run, stopped: outcome.stopped };
  }
  return { ...rendered, lines: [...rendered.lines, ...loopLine, ...(parsed.control.json ? [] : followUpLines)], run: outcome.run, stopped: outcome.stopped };
}

const IS_CLI = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (IS_CLI) {
  const argv = process.argv.slice(2);
  // `argv` is known before the declaration `resolveOperation` binds sinks to — see `hasJsonFlag`'s doc
  // (`we:scripts/operations/cli-adapter.mjs`). A `--json` invocation must not have this file's own notice
  // effect (fired mid-run, well before the final JSON line below) land on the same stdout stream.
  // #xu2pp2m — `cwd` for the SAME pre-parse reason as `json` (see `cwdFlagValue`). THIS entry point is the
  // one a dispatched/mechanical review runs through, and it is ALWAYS given a lane, so before this the diff it
  // judged came from `REPO_ROOT` on every single unattended review ever run (PR #2122 merged on it).
  // `review.seatsByTouchSet` — the seat list is chosen HERE, before the run starts, from the PR's touch-set (or, on a
  // `--resume`, from the saved run), and handed to the declaration's registration. See `chooseSecuritySeat`.
  // Card xbizuci — `review.speculativeRedTeam`: when the review job names a read sink, the run's `read` finding is
  // also written there the moment the read step finishes, so the job's speculative red team can start beside the
  // juror seats on exactly the head and net diff they judge. No sink named → the store is unchanged.
  const store = createCliRunStore(argv);
  const seating = chooseSecuritySeat(argv, { enabled: seatsByTouchSetEnabled(), store });
  try { process.stderr.write(`review seats: security juror ${seating.securitySeat ? 'seated' : 'NOT seated'} — ${seating.reason}\n`); } catch { /* best effort */ }
  const { declaration, registry, sinks } = resolveOperation(
    REVIEW_LOOP_OP, { json: hasJsonFlag(argv), cwd: cwdFlagValue(argv), securitySeat: seating.securitySeat, cardOnlyLight: seating.cardOnlyLight, resumeId: argvFlag(argv, 'resume') },
  );
  const prFlag = Number(argvFlag(argv, 'pr'));
  // Asked again at the start, before any AI seat.
  const refusal = reviewStartRefusal(argv, { store, cwd: cwdFlagValue(argv) ?? undefined });
  if (refusal) {
    writeAllSync(2, `${reviewStartRefusalLines(refusal, createCliOutbox()).join('\n')}\n`);
    process.exit(1);
  }
  runReviewLoopCliOnce({
    declaration,
    registry,
    argv,
    store,
    sinks,
    makeJudge: createCliJudgeFactory(),
    mintRunId: () => newReviewRunId(prFlag),
    findResumableRun: defaultFindResumableRun,
    parallelJudges: parallelSeatsEnabled(),
    seatLanes: Number.isInteger(prFlag) && prFlag > 0 ? createSeatLaneProvider({ pr: prFlag, repo: argvFlag(argv, 'repo') }) : null,
    seatGate: createSeatGate(),
    outbox: createCliOutbox(),
  })
    .then(({ code, lines }) => {
      writeAllSync(1, `${lines.join('\n')}\n`);
      process.exit(code);
    });
}

