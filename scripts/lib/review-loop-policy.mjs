import { createHash } from 'node:crypto';
import { preventionCardTitle } from '../operations/machine-pr-title.mjs';
import { isValidRoundBudget } from './review-settings.mjs';
/**
 * @file scripts/lib/review-loop-policy.mjs
 * @description THE CONCRETE UNATTENDED-CONFIRM POLICY for `review-pr` (#3072's remaining slice) — and the pure
 * decision for what an unattended run does when its own verdict would otherwise ACCEPT (#3072 / #3279).
 *
 * WHAT ALREADY EXISTED BEFORE THIS FILE, AND WHY IT WAS NOT ENOUGH. `driveRun`'s `autoConfirm` SEAM
 * (`we:scripts/operations/cli-adapter.mjs`, "#3072 third slice", landed 2026-08-12) is generic machinery: a
 * function of `(pending, run)` that MAY answer an AGENT-addressed confirm and MUST decline (return `null`) a
 * HUMAN-addressed one. Nothing shipped a CONCRETE policy — every caller, production and test, either supplied
 * none or a test-local stub built to prove the mechanism works (`we:scripts/operations/__tests__/review-pr.
 * test.mjs`'s `agentOnly`), and that stub answers `accept` unattended, which is exactly the case the operator's
 * 2026-08-31 ruling (below) forbids. This file is the first PRODUCTION policy, meant for a real loop driver
 * (`we:scripts/operations/review-loop-cli.mjs`) to pass to `driveRun`.
 *
 * THE ROUND CAP ITSELF NEEDED NO NEW CODE HERE. `deriveLoopOutcome` (`we:scripts/lib/jury-core.mjs`, "#3072
 * second slice", 2026-08-12) already computes `converged` / `in-progress` / `exhausted` / `escalated` per round
 * from the verdict ledger's own history (`read.priorRounds`), and `review-pr.mjs`'s `reduce` step already
 * stamps it onto `run.verdict.loop` on every run. A `stuck` fourth outcome was DESIGNED and then REFUSED on
 * evidence, in that same commit: the obvious detector (finding count stops shrinking) was tested against PR
 * #1164's real four-round history (3 → 1 → 1 → 1 findings) and would have killed the most productive review of
 * the week at round three. Telling thrashing from converging-slowly needs finding IDENTITY, which the ledger
 * does not record — a genuine input to a future observability spike, not something to approximate here. So
 * this file does not re-litigate that call; it reads `run.verdict.loop` as the settled fact it already is.
 *
 * THE 2026-08-31 RULING THIS FILE USED TO ENCODE, VERBATIM, NOW SUPERSEDED (operator, 2026-09-01, `#3434` /
 * `backlog/xpfuj64-*.md`, "I want the acceptance to be mechanical from the verdict" — found live: two real
 * PRs, `#1764` and `#1765`, both reduced to a clean `accept` during this same epic's own live-fire test and
 * sat queued for a human for no reason other than this policy's old refusal). The ORIGINAL ruling (2026-08-31)
 * said an AGENT actor may unattended-answer `changes` or `abstain` but must NEVER unattended-answer `accept`.
 * `#3434` REVERSES that specifically for the AGENT-addressed (`review:pending`) tier: a genuinely independent
 * `accept` now answers unattended, exactly like `changes` already did — a clean, independent verdict IS the
 * clearance. `review:human` is UNCHANGED and UNTOUCHED by this reversal: it never reaches the accept branch
 * below at all, because refusal 1 (the actor check) declines it first, same as always — that tier's own
 * human-only ceremony (`--to=clear-human`) is exactly what `#3434` confirmed should stay in place.
 *
 * #3442's SECOND RULING (below) IS NOW REVERSED AND REPLACED (2026-09-26, live incident
 * web-everything/web-everything#2749). That ruling had this policy answer `accept` unattended for a
 * `prevention-outstanding` verdict, on the theory that every actual finding was already resolved and only a
 * documentation debt remained. Live evidence says that reasoning does not hold: PR #2749 (and others merged the
 * same day) reduced to `prevention-outstanding` with BOTH mandatory lenses (correctness, security) reporting
 * real, confirmed, unfixed defects (a daemon-clone guard bypassable via `LANE_GUARD_OFF=1`, a chained `git -C`
 * guard hole, a non-realpathed symlink write hole) — `blocksAcceptance` only routes a mandatory lens's own
 * verdict to `prevention-outstanding` when EVERY finding it raised is "resolved" in the narrow #2823 sense of
 * "names a prevention guard", not in the sense of "the defect is fixed". The rendered PR comment for that exact
 * run says, in the SAME breath as `Decision: accept`, "**Verdict:** 🚩 prevention outstanding — file the guard
 * before accept" — an unattended accept over that verdict directly contradicts its own rendered text, and
 * `jury-core.mjs`'s own `VERDICTS` doc ("It never silently lands") already said this branch should not exist.
 *
 * FILING THE GUARD IS NOT A DECISION FOR AN OPERATOR (2026-09-26 scope ruling) — so this is NOT the
 * `review:human`-shaped "park and queue for a human" fix it might look like at first. `reviewLoopAutoConfirm`
 * below still DECLINES a `prevention-outstanding` verdict (it must: filing a card is impure I/O, and this
 * function stays PURE) — but the DECLINE is momentary, not a park. The IMPURE caller
 * (`we:scripts/operations/review-loop-cli.mjs`) sees the decline, mechanically FILES the owed guard(s) as ONE
 * real backlog card through the declared `file-item` operation (never a learnings-pool notice — that would be
 * surfacing a decision to a human, which this ruling explicitly forbids), cleared to the conveyor, and only
 * THEN resumes the SAME run with the `accept` the policy itself would not answer — the debt is now TRACKED, so
 * the #2823 "prevention-outstanding … blocks a clean accept … until … filed" gate is satisfied by construction,
 * with no human anywhere in the loop. Filing failure is the one case that still stops the accept: the run stays
 * parked and the failure is reported loudly (never swallowed) — see `review-loop-cli.mjs` for the mechanism.
 * {@link buildPreventionFilingInput} (below) is the PURE half of that: it derives the `file-item` operation's
 * own input (title/digest/scope/size) from the run's outstanding findings; {@link isPreventionOutstandingParked}
 * is the PURE predicate `review-loop-cli.mjs` uses to recognize the moment to do it.
 *
 * WHY THE (UNCHANGED) QUEUE BELOW REUSES `learnings-drop.mjs` AS-IS RATHER THAN EXTENDING ITS SCHEMA. `#3421` (the general
 * "approval-pending flag on a learnings-pool entry" mechanism) is NOT YET BUILT — it is still an open story
 * with its own scope. This file does not pre-build it: `learnings-drop.mjs`'s schema is a deliberate, narrow
 * ALLOW-LIST (`kind` / `summary` / `area` / `suggestion`, see that file's own header on why — "if the schema
 * has no field for it, it can't leak"), and adding an ad hoc `approvalPending` field here would both jump
 * #3421's own scope and give the pool a second, un-ratified shape for the same idea. The actual GATE — the
 * property that nothing here ever mechanically records an accept — is enforced in CODE, by construction
 * (see {@link reviewLoopAutoConfirm}): the learnings entry this file files is the NOTIFICATION layer only, so
 * a human actually notices the parked run instead of having to poll run records for it. The gate does not
 * depend on the notification being read; the notification exists so it usually is, promptly.
 *
 * PURE THROUGHOUT. No fs, no clock, no process — `driveRun` calls {@link reviewLoopAutoConfirm} directly, and
 * `review-loop-cli.mjs` is the only place {@link buildAcceptQueueEntry}'s output is actually appended anywhere.
 */

import { CONFIRM_ACTORS, CONFIRM_OPTIONS, REVIEW_EFFECTS } from '../operations/review-pr-constants.mjs';
import { VERDICTS, hasUncapturedPrevention, normalizeFinding, requiresMandatoryReferral, DEFAULT_ROUND_CAP,
  MANDATORY_LENSES, PANEL_LENSES } from './jury-core.mjs';
import { findingHeldVerdict } from './review-round-rules.mjs';
import { FIELD_CAPS, KINDS } from '../conveyor/learnings-drop.mjs';
// #883 — every code-path reference filed into a backlog card's `scope` or BODY prose must carry its `<repo>:`
// locus prefix (the write-time `lint-locus-prefix.mjs` hook enforces this on every scaffold/file-item write,
// no exceptions) — `buildPreventionFilingInput` reuses the SAME token `citation-check.mjs` already exports
// rather than re-typing the literal `'we:'` a second place could drift from.
import { IN_REPO_LOCUS } from './citation-check.mjs';
import { repoProfile } from './repo-profile.mjs';
// PR #2766 advisory (codex-correctness) — the SAME detector the write-time locus scan runs
// (`we:scripts/backlog/guarded-write.mjs#assertPublishableContent`), so the digest is fixed up against exactly
// what would refuse it, never a second guess at which tokens count as a path.
import { findUnmarkedLocusRefs } from '../check-standards-rules.mjs';

/**
 * THE ANSWER THIS POLICY MAY GIVE UNATTENDED, other than declining. `abstain` is deliberately NOT this policy's
 * choice even though the ruling permits it: `abstain` writes nothing (see `review-pr.mjs`'s `record` step), so
 * an unattended loop that abstained on every non-accept verdict would make no progress at all — indistinguishable
 * from a stop, except silent. `changes` is the one that lets the round-cap loop actually converge or exhaust,
 * which is the entire point of mechanizing it. The ruling's permission for `abstain` is exercised by a HUMAN
 * who reads a parked run and decides the review isn't worth recording either way — not by this policy.
 */
const UNATTENDED_ANSWER = CONFIRM_OPTIONS.includes('changes') ? 'changes' : (() => {
  throw new Error('review-loop-policy: `changes` is no longer one of review-pr\'s CONFIRM_OPTIONS — this policy has nothing safe to answer with');
})();

/**
 * THE POLICY. Matches `driveRun`'s `autoConfirm(pending, run)` contract exactly (`we:scripts/operations/
 * cli-adapter.mjs`): return `null` to decline (the run stays suspended, exactly as if no policy had been
 * supplied), or `{ value: <one of CONFIRM_OPTIONS> }` to answer.
 *
 * ONE REFUSAL, THEN TWO ANSWERS:
 *
 *   1. `pending.of !== CONFIRM_ACTORS.AGENT` → decline. A HUMAN-addressed confirm (`review:human`, gate-self)
 *      is precisely the case the step exists to stop for — see `review-pr.mjs`'s `of` derivation. This policy
 *      must not know better than that classification; it only ever activates on the tier the operation itself
 *      already decided is agent-answerable. UNCHANGED by `#3434` — `review:human` never reaches the branches
 *      below at all; its own human-only ceremony (`--to=clear-human`) is exactly what `#3434` confirmed stays.
 *   2. `run.verdict.verdict === VERDICTS.ACCEPT` → answer `accept`. A genuinely independent, clean verdict on
 *      the AGENT-addressed (`review:pending`) tier IS the clearance — `#3434` (2026-09-01) reversed the prior
 *      2026-08-31 ruling that declined here unconditionally, found live-fire against two real PRs (`#1764`,
 *      `#1765`) both queued for no reason other than this line.
 *
 *   3. `run.verdict.verdict === VERDICTS.PREVENTION_OUTSTANDING` → DECLINE (`#3442`'s auto-accept REVERSED,
 *      2026-09-26, live incident web-everything/web-everything#2749 — see the file header for the full account). This
 *      function stays PURE, so it cannot itself file the owed guard(s) — that is impure I/O, and filing it is
 *      NOT a decision for a human either (see the file header's 2026-09-26 scope ruling). The DECLINE here is
 *      momentary: `review-loop-cli.mjs` reads it via {@link isPreventionOutstandingParked}, mechanically files
 *      the card through `file-item`, and resumes THIS SAME run with `accept` itself — no human anywhere in the
 *      loop, and no re-entry into the round loop either (`changes` would be wrong too: no editor round can file
 *      a guard, matching `deriveNegotiationOutcome`/`derivePlanOutcome`'s own posture for this verdict).
 *
 * EVERYTHING ELSE (`changes`, `needs-human` reaching here at all, any future verdict this fails open on)
 * answers `changes` — safe and reversible by construction, since `record`'s own reasonless-bounce guard only
 * refuses a `changes` answer when the juror(s) returned ZERO findings, and a non-accept, non-prevention verdict
 * from `derivePanelVerdict` implies at least one admitted finding drove it (see that guard in `review-pr.mjs`'s
 * `record` step) — so this policy never needs to compose a `--reason` of its own to satisfy it.
 *
 * @verdicts-partial `changes` and `needs-human` are never referenced by name: BOTH intentionally fall through
 * to the SAME `UNATTENDED_ANSWER` branch above (undeclared-verdict fail-safe included) rather than earning
 * their own `=== VERDICTS.X` line — `needs-human` cannot reach this function's body at all in practice (refusal
 * 1 always declines a HUMAN-addressed confirm first), so writing a branch for it would assert a case this
 * policy structurally never sees. Only `accept` is the one REVIEWED, RATIFIED mechanical-answer branch this
 * file's own canary test (`review-loop-policy.test.mjs`) pins to; `prevention-outstanding` is a REVIEWED,
 * RATIFIED DECLINE (see the file header — #3442's mechanical-accept for this verdict is reversed).
 *
 * @param {{of?: string}|null} pending - the run's `pending` record at an `awaiting-confirm` stop.
 * @param {{verdict?: {verdict?: string}}} run - the run so far; `run.verdict` is `reduce`'s full finding.
 * @returns {{value: string}|null}
 */
export function reviewLoopAutoConfirm(pending, run) {
  if (run?.verdict?.pendingReferrals?.length) return null;
  if (!pending || pending.of !== CONFIRM_ACTORS.AGENT) return null;
  // Cards 5471 / 5470 — a later round whose findings the round rules turn into cards DECLINES here, like
  // prevention-outstanding: filing the cards is impure, so `review-loop-cli.mjs` files them (see
  // {@link isRoundCardsParked}) and only then resumes this run with the accept. Never a `changes` bounce.
  if (roundCardsDecision(run).apply) return null;
  if (run?.verdict?.verdict === VERDICTS.ACCEPT) return { value: 'accept' };
  // #2749 FIX — `prevention-outstanding` NEVER auto-answers `accept` (nor `changes`: no editor round can file a
  // guard). DECLINE, same as a human-addressed confirm, so the run stays parked for an operator to file the
  // named guard(s) and clear it themselves via `--answer=accept` — never a mechanical accept over a verdict
  // whose own rendered text says "file the guard before accept".
  if (run?.verdict?.verdict === VERDICTS.PREVENTION_OUTSTANDING) return null;
  return { value: UNATTENDED_ANSWER };
}

/** Where a queued-accept entry is filed from, for a reader of the pool who has never heard of this operation. */
export const ACCEPT_QUEUE_AREA = 'review-loop unattended confirm (#3279)';

/**
 * THE RESUME COMMAND a human runs to actually clear a queued accept — printed inside the queue entry's
 * `suggestion` field AND by `review-loop-cli.mjs` at the moment it parks, so the two never say two different
 * things. PURE string composition; the command itself is exactly what `we:scripts/operations/run.mjs`'s own
 * header documents as the `--answer=accept` resume shape.
 *
 * @param {{runId: string, repo: string, pr: number|string}} o
 * @returns {string}
 */
export function acceptResumeCommand({ runId, repo, pr } = {}) {
  return `node scripts/operations/run.mjs review-pr --resume=${runId} --answer=accept`
    + ` # ${repo}#${pr} — clears it; --answer=changes bounces it instead`;
}

/**
 * BUILD the learnings-pool entry filed when an unattended, agent-addressed run parks on what would otherwise
 * be an ACCEPT. PURE — returns the entry object; {@link module:review-loop-cli} is the only impure caller,
 * via `learnings-drop.mjs#appendEntry`.
 *
 * SHAPED TO `learnings-drop.mjs`'s EXISTING, UNEXTENDED SCHEMA (see the file header for why): `kind: 'friction'`
 * — an unattended review being unable to act on its own clean verdict is exactly what that kind means elsewhere
 * in the pool (a place the mechanized loop had to stop and hand back to a person). `summary` and `suggestion`
 * are kept well under `FIELD_CAPS` (asserted by a test that pins this against the live caps, not a copy of the
 * numbers) so a long repo slug or a large run id can never overflow either field.
 *
 * @param {{repo: string, pr: number|string, runId: string}} o
 * @returns {{kind: string, summary: string, area: string, suggestion: string}}
 */
export function buildAcceptQueueEntry({ repo, pr, runId } = {}) {
  const subject = `${repo}#${pr}`;
  const entry = {
    kind: 'friction',
    summary: `${subject}'s independent review reduced to ACCEPT; an unattended agent never records that — `
      + 'a human needs to clear it.',
    area: ACCEPT_QUEUE_AREA,
    suggestion: acceptResumeCommand({ runId, repo, pr }),
  };
  // A DEFENSIVE ASSERTION, NOT A SILENT TRUNCATION. Cutting a resume command short to fit a cap would hand a
  // human a broken command instead of a working one — worse than refusing outright, which at least fails
  // loudly at the moment it happens rather than the moment someone pastes a truncated `--resume=` flag.
  for (const [field, cap] of Object.entries(FIELD_CAPS)) {
    if (entry[field].length > cap) {
      throw new Error(
        `review-loop-policy: the queued-accept entry's \`${field}\` is ${entry[field].length} chars, over the `
        + `pool's ${cap}-char cap — ${JSON.stringify(subject)} or the run id is unusually long. Refusing to `
        + 'truncate a value a human will act on; shorten the inputs or widen the cap deliberately.',
      );
    }
  }
  if (!KINDS.includes(entry.kind)) {
    throw new Error(`review-loop-policy: 'friction' is no longer one of learnings-drop's KINDS (${KINDS.join(', ')}) — pick a live one`);
  }
  return entry;
}

/**
 * IS THIS STOP THE "QUEUED FOR HUMAN ACCEPT" CASE? PURE — the one fact `review-loop-cli.mjs` needs to decide
 * whether to file {@link buildAcceptQueueEntry} and print the queued message, versus rendering a `driveRun`
 * outcome exactly as the ordinary CLI does.
 *
 * DELIBERATELY NOT a re-invocation of {@link reviewLoopAutoConfirm} — the policy already ran (it is what
 * produced this stop); this reads the SAME two facts the policy decided on, off the record the policy left
 * behind, so the two can never drift into disagreeing about why the run parked.
 *
 * `VERDICTS.ACCEPT` ONLY. `prevention-outstanding` does NOT reach this predicate (see {@link
 * isPreventionOutstandingParked} instead) — the 2026-09-26 scope ruling (file header) is explicit that filing
 * the owed guard is not a decision for an operator, so that verdict's park is never queued for a HUMAN at all;
 * it is handled mechanically, entirely inside `review-loop-cli.mjs`, before this predicate is ever consulted.
 *
 * @param {{stopped?: string, run?: {pending?: {of?: string}, verdict?: {verdict?: string}}}} outcome -
 *   a `driveRun` outcome.
 * @returns {boolean}
 */
export function isQueuedAcceptStop(outcome) {
  return outcome?.stopped === 'confirm'
    && outcome?.run?.pending?.of === CONFIRM_ACTORS.AGENT
    && outcome?.run?.verdict?.verdict === VERDICTS.ACCEPT;
}

/**
 * IS THIS THE MOMENT TO MECHANICALLY FILE THE OWED PREVENTION CARD? PURE — the one fact `review-loop-cli.mjs`
 * needs to decide whether to file {@link buildPreventionFilingInput}'s card through `file-item` and then resume
 * this same run with `accept`, versus rendering a `driveRun` outcome exactly as the ordinary CLI does (a
 * `review:human` PR carrying this same verdict, where `pending.of` is `'human'`, is NOT this case — its own
 * `--to=clear-human` ceremony is untouched, per INVARIANT 2).
 *
 * DELIBERATELY NOT a re-invocation of {@link reviewLoopAutoConfirm} — the policy already ran (it is what
 * produced this stop); this reads the SAME two facts the policy decided on, off the record the policy left
 * behind, so the two can never drift into disagreeing about why the run parked.
 *
 * @param {{stopped?: string, run?: {pending?: {of?: string}, verdict?: {verdict?: string}}}} outcome -
 *   a `driveRun` outcome.
 * @returns {boolean}
 */
export function isPreventionOutstandingParked(outcome) {
  return outcome?.stopped === 'confirm'
    && outcome?.run?.pending?.of === CONFIRM_ACTORS.AGENT
    && outcome?.run?.verdict?.verdict === VERDICTS.PREVENTION_OUTSTANDING;
}

/**
 * BUILD the `file-item` operation's own input for ONE mechanically-filed backlog card covering EVERY
 * outstanding (uncaptured) prevention guard in a `prevention-outstanding` verdict (#2749 scope ruling: filing
 * this is not a human decision — the loop does it itself, through the declared `file-item` operation). PURE —
 * returns the input object; {@link module:review-loop-cli} is the only impure caller, via `file-item`'s own
 * declaration.
 *
 * ONE CARD PER RUN, not one per guard: several findings in the SAME run usually name guards for the same
 * handful of files (see #2749 itself: five findings, two files), so `scope` is the UNION of every uncaptured
 * finding's own `file` plus, heuristically, that file's own test sibling (`<dir>/__tests__/<stem>.test.mjs`) —
 * a single card whose scope spans the whole area a fix-lane would touch is more useful to a builder than N
 * one-line cards that all touch the same two files and fight over lane ownership. `digest` renders one
 * numbered line per guard, each carrying the file (and line, when the finding named one) and the prevention
 * text itself verbatim, so a reader of the filed card sees exactly what a fixer needs without re-opening the
 * original PR.
 *
 * @param {{repo: string, pr: number|string, findings?: Array<object>, parent?: string, queue?: string}} o -
 *   `parent` is the epic/story this card should nest under, when the caller knows one (optional — `file-item`
 *   itself treats an absent parent as top-level). `queue` mirrors `file-item`'s own `--queue` input
 *   (`'true'`/`'false'`); defaults to `'true'` ("cleared to the conveyor", the 2026-09-26 ruling's own words) —
 *   a caller filing this OUTSIDE the conveyor's own sanctioned checkout (a one-off proof run, never the
 *   production loop) passes `'false'` to avoid mutating the live runner's queue store. `head` (PR #2766) is the
 *   pinned commit the review judged; when given, the digest names it via {@link preventionHeadMarker}, which is
 *   the STABLE key a retry on the same head uses to find this card again — the juror's own prose is not,
 *   because a fresh round spawns fresh jurors that word the same guard differently.
 * @returns {{title: string, kind: string, size: string, digest: string, scope: string, parent: string, queue: string}}
 */
export function buildPreventionFilingInput({ repo, pr, findings = [], parent = '', queue = 'true', head = null } = {}) {
  const owed = (Array.isArray(findings) ? findings : []).filter(hasUncapturedPrevention);
  // PR #2766 advisory (security): only a CLEAN repo path reaches `scope` — `renderItem` writes scope entries
  // into the card's frontmatter unescaped, so a juror `file` carrying a quote or newline could inject keys.
  const files = [...new Set(owed.map(cleanFindingFile).filter(Boolean))];
  // `null` for a file that is ALREADY test code (under `__tests__/`, or a `*.test.*`/`*.spec.*` file) — its
  // own sibling is itself, and appending another `__tests__/…test` produced a nonexistent
  // `__tests__/__tests__/x.test.test.mjs` path.
  const testSiblingOf = (f) => {
    const slash = f.lastIndexOf('/');
    const dir = slash === -1 ? '.' : f.slice(0, slash);
    const base = slash === -1 ? f : f.slice(slash + 1);
    if (/(^|\/)__tests__(\/|$)/.test(dir) || /\.(test|spec)\.[cm]?[jt]s$/.test(base)) return null;
    // Only a JS/TS-family source has a `__tests__/<stem>.test.mjs` sibling — a .yml/.sh/.json/.md cited file
    // would otherwise get a phantom scope entry that never exists (PR #2767 advisory).
    if (!/\.[cm]?[jt]s$/.test(base)) return null;
    const stem = base.replace(/\.[cm]?[jt]s$/, '');
    // PR #2766 advisory (antigravity): a top-level file's sibling is `__tests__/…`, never `./__tests__/…`.
    return `${dir === '.' ? '' : `${dir}/`}__tests__/${stem}.test.mjs`;
  };
  // #883 — EVERY entry, in `scope` AND in the digest's backticked paths, carries the `we:` locus prefix: a
  // bare path is refused at write time (`lint-locus-prefix.mjs`) for BOTH surfaces (`check-standards.mjs`'s
  // own scope-entry rule cites the identical card, #883, as the scope-lease engine's reason a bare entry is
  // unsafe: unqualified, it reads as repo `null` and never matches an observed `we:`-qualified file).
  const scope = [...new Set([...files, ...files.map(testSiblingOf).filter(Boolean)])]
    .map((f) => `${IN_REPO_LOCUS}${f}`).join(',');
  const digestLines = owed.map((f, i) => (
    `${i + 1}. ${cleanFindingFile(f) ? `${preventionGuardAnchor(f)} — ${guardText(f) || '(no guard text recorded)'}` : preventionGuardAnchor(f)}`
  ));
  const digestRaw = `Filed mechanically by the unattended review loop (#2749) — every finding below reduced `
    + `${repo}#${pr}'s review${head ? ` (${preventionHeadMarker(head)})` : ''} to prevention-outstanding by `
    + 'naming a guard neither captured nor filed:\n\n'
    + digestLines.join('\n');
  const digest = qualifyLocusRefs(digestRaw, files);
  return {
    title: preventionCardTitle({ repo, pr, digest }),
    kind: 'story',
    size: '3',
    digest,
    scope,
    parent: parent || '',
    queue: queue === 'false' || queue === false ? 'false' : 'true',
  };
}

/**
 * PREFIX EVERY BARE REPO PATH in card prose with the `we:` locus (#883), so the write-time locus scan never refuses a
 * mechanically filed card. PURE. Shared by {@link buildPreventionFilingInput} and {@link buildRoundCardsFilingInput}.
 *
 * @param {string} text - the raw digest.
 * @param {string[]} files - the clean repo paths the card cites (their bare basenames are qualified too).
 * @returns {string}
 */
export function qualifyLocusRefs(text, files = [], locus = IN_REPO_LOCUS) {
  // #883 SAFETY NET — a juror's own `prevention` PROSE can casually re-mention a file this card already cites
  // by its bare basename with no locus prefix at all (live example: PR #2749's actual finding 3 text says
  // "…mirroring how guard-lane.mjs already receives a pre-realpath'd real from its caller" — no backticks, no
  // prefix). The explicit `file:line` anchor built above is prefixed already; this closes the OTHER surface —
  // free prose — for exactly the files THIS card's own `scope` already names (never a blind scan of arbitrary
  // text for anything extension-shaped, which would risk over-matching unrelated words). A mention already
  // carrying a locus prefix, or already part of a longer `dir/basename` path, is left alone (the negative
  // lookbehind on a repo prefix, short or long, and on `/`).
  const basenamesQualified = files.reduce((text, f) => {
    const base = f.includes('/') ? f.slice(f.lastIndexOf('/') + 1) : f;
    const escaped = base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // `-`/`.` in the lookarounds too (PR #2766 self-review): `\b` alone treats `-` as a boundary, so citing
    // `lane.mjs` used to splice a prefix into the middle of `guard-lane.mjs`. A `.` only ends the name when no
    // word follows it (PR #2766 advisory): `lane.mjs.bak` is a longer name, `…fix lane.mjs.` ends a sentence.
    return text.replace(new RegExp(`(?<!(?:we|fui|plateau|webeverything|frontierui|plateau-app):)(?<![\\w/.-])${escaped}(?![\\w-]|\\.\\w)`, 'g'), `${locus}${f}`);
  }, String(text ?? ''));
  // PR #2766 advisory (codex-correctness, reproduced) — the basename pass above deliberately skips a name that
  // is already part of a longer `dir/basename` path, so a FULL bare path in juror prose (a test file, or a file
  // this card never cites at all) survived unprefixed and the write-time scan refused the whole card, leaving
  // the run parked. Second pass: prefix every token the real detector still flags. Longest first, and never
  // inside a longer token or after an existing `<repo>:` prefix (only a REPO prefix — any other colon, as in
  // `Files:scripts/z.mjs`, is still flagged by the detector, so it must still be prefixed).
  return findUnmarkedLocusRefs(basenamesQualified)
    .sort((a, b) => b.length - a.length)
    .reduce((text, ref) => {
      const escaped = ref.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return text.replace(
        new RegExp(`(?<!(?:we|fui|plateau|webeverything|frontierui|plateau-app):)(?<![\\w./-])${escaped}(?![\\w/-])`, 'g'),
        `${locus}${ref}`,
      );
    }, basenamesQualified);
}

/** A repo prefix a juror may have written in front of a cited file. */
const CITED_LOCUS_RE = /^(?:we|fui|plateau|webeverything|frontierui|plateau-app):/;

/** The long spellings of a repository prefix. */
const LOCUS_ALIASES = Object.freeze({ 'webeverything:': 'we:', 'frontierui:': 'fui:', 'plateau-app:': 'plateau:' });

/**
 * The prefix for places in the reviewed repository. PURE. Only prefixes the card gate reads are returned; any other
 * repository (none of them is reviewed today) keeps this one's.
 * @param {string} repo - key or slug.
 */
export function findingLocus(repo) {
  const locus = `${repoProfile(repo)?.canonicalPrefix}:`;
  return CITED_LOCUS_RE.test(locus) ? locus : IN_REPO_LOCUS;
}

/**
 * A finding's cited place, with a repo prefix it already names set apart so it can stay. PURE.
 * @returns {{locus: string|null, file: string, bare: object}|null}
 */
function citedPlace(f) {
  if (typeof f?.file !== 'string') return null;
  const raw = f.file.trim();
  const locus = CITED_LOCUS_RE.exec(raw)?.[0] ?? null;
  const bare = { ...f, file: locus ? raw.slice(locus.length) : raw };
  const file = cleanFindingFile(bare);
  return file ? { locus, file, bare } : null;
}

/**
 * THE TEXT A FILED PREVENTION CARD CARRIES TO NAME THE HEAD IT WAS FILED FOR (PR #2766). PURE. One home, so the
 * builder that writes it and `review-loop-cli.mjs#findFiledPreventionCard` that looks for it cannot drift.
 *
 * @param {string} head - a pinned 40-hex commit.
 * @returns {string}
 */
export function preventionHeadMarker(head) {
  return `reviewed head \`${head}\``;
}

/**
 * A finding's `file`, when it is a CLEAN repo-relative path — else `null`. PURE. Juror output is untrusted:
 * a quote, newline, comma, backslash, space, other colon, leading `/` or a `..` segment is refused, since the
 * value lands in the filed card's frontmatter `scope` (PR #2766 advisory, security). This repo's own `we:`
 * prefix and a leading `./` are stripped first, so a juror citing the house locus format keeps its file.
 *
 * @param {{file?: unknown}} f
 * @returns {string|null}
 */
export function cleanFindingFile(f) {
  if (typeof f?.file !== 'string') return null;
  // Jurors' ordinary path forms are normalized FIRST, the same way `we:scripts/lib/jury-core.mjs#corroborationPath`
  // does (a diff `a/`/`b/` prefix, a trailing `:line`/`:line:col` — PR #2767 advisory), so a legitimate citation
  // is kept rather than withheld.
  const file = f.file.trim().replace(new RegExp(`^${IN_REPO_LOCUS}`), '').replace(/^(?:\.\/)+/, '')
    .replace(/^[ab]\//, '').replace(/:\d+(?::\d+)?$/, '');
  return /^[\w.@+-]+(?:\/[\w.@+-]+)*$/.test(file) && !file.split('/').includes('..') ? file : null;
}

/** Where the digest says a guard cited no file at all. */
const NO_FILE_CITED = '`(no file cited)`';
/** Where the digest says a guard cited a `file` that is not a clean path — withheld, never echoed (PR #2767). */
const FILE_WITHHELD = '`(cited file withheld: not a plain path)`';

/**
 * THE PER-GUARD DUPLICATE KEY (PR #2766 advisory). PURE. For a guard citing a clean file, the backticked
 * `` `we:<file>[:<line>]` `` anchor {@link buildPreventionFilingInput} writes into the digest — stable across a
 * fresh jury that rewords the same guard, and distinct for a guard at a new location (the closing backtick keeps
 * `:1` from matching `:12`). With no clean file, the guard's whole digest line is the only key left, so a
 * reworded no-file guard is filed again: over-filing is the safe direction, skipping a guard is not.
 *
 * @param {{file?: unknown, line?: unknown, prevention?: unknown}} f
 * @returns {string}
 */
export function preventionGuardAnchor(f) {
  const file = cleanFindingFile(f);
  if (!file) {
    const marker = typeof f?.file === 'string' && f.file.trim() ? FILE_WITHHELD : NO_FILE_CITED;
    return `${marker} — ${guardText(f) || '(no guard text recorded)'}`;
  }
  // A juror citing `file: 'x.mjs:10'` with no `line` keeps its line (cleanFindingFile strips it off the path):
  // without it, two guards in one file would share one duplicate key and the second would never be filed.
  const line = typeof f.line === 'number' ? f.line : f.file.trim().match(/:(\d+)(?::\d+)?$/)?.[1];
  return `\`${IN_REPO_LOCUS}${file}${line != null ? `:${line}` : ''}\``;
}

/**
 * DOES THIS FILED CARD'S TEXT ALREADY CARRY THIS GUARD? PURE (PR #2766 advisory). Compares with every locus
 * prefix removed, because the digest's locus pass rewrites bare paths inside a no-file guard's text; a no-file
 * anchor must also end its line, so the text `z` never matches a card line `… — zebra`.
 *
 * @param {string} cardText
 * @param {object} f - a finding.
 * @returns {boolean}
 */
export function cardCoversGuard(cardText, f) {
  const strip = (s) => String(s).replace(/(?<![\w-])(?:we|fui|plateau|webeverything|frontierui|plateau-app):/g, '');
  const anchor = strip(preventionGuardAnchor(f));
  return `${strip(cardText)}\n`.includes(cleanFindingFile(f) ? anchor : `${anchor}\n`);
}

/** Where a filed-prevention entry is filed from, for a reader of the pool who has never heard of this operation. */
export const PREVENTION_QUEUE_AREA = 'review-loop prevention-outstanding auto-accept (#3442)';

/**
 * BUILD ONE learnings-pool entry for ONE outstanding prevention guard. PURE — mirrors {@link buildAcceptQueueEntry}
 * field-for-field (same defensive cap assertions, same "refuse rather than truncate" posture), one finding at a
 * time rather than one entry per run: a `prevention-outstanding` verdict can carry several named guards at once
 * (`derivePanelVerdict` does not cap it at one), and folding them all into a single `summary`/`suggestion` would
 * risk exactly the overflow this file already refuses to silently truncate — one entry per guard keeps each
 * comfortably inside `FIELD_CAPS` on its own.
 *
 * @param {{repo: string, pr: number|string, runId: string, finding: {prevention?: string}}} o
 * @returns {{kind: string, summary: string, area: string, suggestion: string}}
 */
export function buildPreventionQueueEntry({ repo, pr, runId, finding } = {}) {
  const subject = `${repo}#${pr}`;
  const entry = {
    kind: 'improvement',
    summary: `${subject}'s independent review reduced to PREVENTION-OUTSTANDING and auto-cleared to accept — `
      + 'a named prevention guard was never filed as its own backlog item.',
    area: PREVENTION_QUEUE_AREA,
    suggestion: `File as a backlog item (run ${runId}): ${finding?.prevention ?? '(no guard text recorded)'}`,
  };
  // SAME DEFENSIVE ASSERTION AS buildAcceptQueueEntry, AND FOR THE SAME REASON — a human acts on this field;
  // silently cutting a guard's own text short would hand them a broken lead instead of a working one.
  for (const [field, cap] of Object.entries(FIELD_CAPS)) {
    if (entry[field].length > cap) {
      throw new Error(
        `review-loop-policy: the filed-prevention entry's \`${field}\` is ${entry[field].length} chars, over `
        + `the pool's ${cap}-char cap — ${JSON.stringify(subject)}, the run id, or the guard text is unusually `
        + 'long. Refusing to truncate a value a human will act on; shorten the inputs or widen the cap deliberately.',
      );
    }
  }
  if (!KINDS.includes(entry.kind)) {
    throw new Error(`review-loop-policy: 'improvement' is no longer one of learnings-drop's KINDS (${KINDS.join(', ')}) — pick a live one`);
  }
  return entry;
}

/**
 * The learnings-pool entry for follow-up findings whose card was not filed. PURE. One entry for all of them: it is a
 * pointer to work, so a long list is cut at the cap; the PR comment and the run record hold every finding.
 * @param {{repo: string, pr: number|string, runId: string, findings: object[]}} o
 * @returns {{kind: string, summary: string, area: string, suggestion: string}}
 */
export function buildFollowUpQueueEntry({ repo, pr, runId, findings = [], digest = null } = {}) {
  // The landing job has no finding objects, only the card body: its list after the first blank line.
  const listed = digest == null ? findings.map((f, i) => roundCardLine(f, i, findingLocus(repo))).join(' ')
    : String(digest).slice(String(digest).indexOf('\n\n') + 1).trim() || "see the request's comment";
  const count = digest == null ? `${findings.length} ` : '';
  return {
    kind: 'improvement',
    summary: sanitizeCardField(`${repo}#${pr} was accepted with ${count}follow-up finding(s) and their card was not filed.`, FIELD_CAPS.summary),
    area: 'review-loop follow-up card not filed',
    suggestion: sanitizeCardField(`File them as one backlog item (run ${runId}): ${listed}`,
      FIELD_CAPS.suggestion, { keepBackticks: true }),
  };
}

/**
 * IS THIS OUTCOME THE "PREVENTION-OUTSTANDING AUTO-CLEARED TO ACCEPT" CASE? PURE — the one fact
 * `review-loop-cli.mjs` needs to decide whether to file one {@link buildPreventionQueueEntry} per outstanding
 * guard, mirroring {@link isQueuedAcceptStop}'s role for the OTHER file-then-notify branch. (The caller does
 * its OWN `findings.filter(hasUncapturedPrevention)` to get the list to file — kept there, not wrapped in a
 * `buildPreventionQueueEntries` batch helper here, so a single oversized guard's `buildPreventionQueueEntry`
 * throw can be caught PER FINDING and never blocks filing the others in the same run; see the caller.)
 *
 * DELIBERATELY A DIFFERENT SHAPE FROM `isQueuedAcceptStop`: that predicate matches a STOP (the policy declined,
 * the run is still parked at `confirm`). This one matches the OPPOSITE — the policy ANSWERED `accept` for this
 * verdict (see {@link reviewLoopAutoConfirm}), so the run already advanced past `confirm` and `pending` is
 * cleared. `outcome.stopped !== 'confirm'` is the guard that keeps this `false` for a `review:human` PR
 * carrying the same verdict — refusal 1 in `reviewLoopAutoConfirm` declines it unconditionally, so THAT run is
 * still sitting at `confirm` with nothing to file yet.
 *
 * `hasUncapturedPrevention` (`we:scripts/lib/jury-core.mjs`, #2823) is the WIDE "notice" predicate — NOT the
 * same one `deriveVerdict` gates the verdict itself on (`blocksAcceptance`, that same file, narrows it further
 * by `impactIfUnfixed` against `PREVENTION_IMPACT_BAR`). Using the wide predicate here is deliberate, matching
 * `renderPreventionSummary`'s own convention (see that file's "notice-wide / verdict-narrow split"): a finding
 * whose guard is real but sits BELOW the bar still gets filed, even though it did not by itself drive this run
 * to `PREVENTION_OUTSTANDING` — the debt exists either way, and this only ever runs once at least one OTHER
 * finding already crossed the bar and produced this verdict in the first place.
 *
 * A KNOWN, ACCEPTED GAP (review, finding 2, deliberately not closed here): this reads the run's TERMINAL
 * state, not "did the confirm step answer THIS call" — so a stale re-`--resume=<id>` of an already-COMPLETE
 * `prevention-outstanding` run (an operator/automation checking status, a retried dispatch) re-satisfies this
 * predicate every time and re-files duplicate learnings-pool entries. `driveRun` short-circuits to `stopped:
 * 'complete'` at TURN ZERO for an already-finished run (`we:scripts/operations/cli-adapter.mjs`), so nothing
 * here can tell "just answered" from "answered a while ago" without a durable per-run "already filed" marker
 * this size-scoped item does not add. This is the SAME shape `isQueuedAcceptStop`'s permanently-parked
 * `confirm` state already has (a repeated status check there re-files too) — not a new class of risk, only a
 * wider surface, since `complete` is far cheaper to re-hit than a park. A cheap-looking fix (require
 * `outcome.applied.length > 0`, i.e. "this call itself did the work") was considered and rejected: a run that
 * resumes past an `effect-in-flight` halt whose effect later resolved via `wake.mjs` (out of process) can
 * legitimately reach `complete` with an EMPTY `applied` on the call that observes it — that guard would silently
 * DROP a real, first-time filing, which is worse than an occasional duplicate. Left as a follow-up rather than
 * guessed at here.
 *
 * FIXED (independent review of PR #1784, CONFIRMED): this predicate used to read `outcome?.stopped !==
 * 'confirm'`, which does not mean "this run actually succeeded" — it means "this run stopped anywhere other
 * than the human-park stop", and `driveRun` (`we:scripts/operations/cli-adapter.mjs`) has several OTHER
 * terminal stops that are failures, not successes: `'effect-halted'` (an effect — e.g. the accept label swap —
 * threw), `'step-refused'` (a declaration fn refused deterministically) and `'stuck'` (the run made no
 * progress). A `prevention-outstanding` verdict can still be sitting on `run.verdict` when any of those fires
 * (the verdict is computed at `reduce`, upstream of `confirm`/the effect apply this predicate is meant to gate
 * on), so the old check would call a HALTED or REFUSED run "clear" and the caller below would file the
 * prevention guard(s) and report success for a PR whose accept never actually landed. The only two terminal
 * stops that legitimately mean "the accept went through" are named two paragraphs up: `'complete'` and
 * `'effect-in-flight'` (a dispatched effect that will resolve later, out of process — still a SUCCESSFUL stop,
 * per `driveRun`'s own comment on that branch). Narrowed to exactly those two, matching the success set
 * `renderOutcome`'s own JSON-code branch uses (`stopped === 'complete' || stopped === 'confirm' || stopped ===
 * 'effect-in-flight'`) minus `'confirm'`, which is excluded here on purpose — that stop means the run is still
 * PARKED (only reachable for a `review:human` PR, since refusal 1 in `reviewLoopAutoConfirm` declines those
 * unconditionally), not cleared.
 *
 * @param {{stopped?: string, run?: {pending?: object, verdict?: {verdict?: string, findings?: Array<object>}}}} outcome
 * @returns {boolean}
 */
export function isPreventionOutstandingClear(outcome) {
  return (outcome?.stopped === 'complete' || outcome?.stopped === 'effect-in-flight')
    && outcome?.run?.verdict?.verdict === VERDICTS.PREVENTION_OUTSTANDING
    && Array.isArray(outcome?.run?.verdict?.findings)
    && outcome.run.verdict.findings.some(hasUncapturedPrevention);
}

// ── Cards 5471 + 5470 — LATER ROUNDS THAT END IN CARDS, NOT ANOTHER FIX ROUND ──────────────────────────────────────
//
// Fixer/review rulings P5 and P3 (operator 2026-10-08, card 5467). Two rules, one outcome: a later review round whose
// blocking findings are all safe to defer is ACCEPTED, and those findings are filed as one follow-up backlog card,
// instead of sending the PR back for another fix round.
//
//   round-budget (5471, P5)          — after round K (setting `roundBudget`, shipped K=3), a `changes` round whose
//                                      held findings are all `cosmetic`/`degraded` is accepted with cards. A `broken`
//                                      or `unrecoverable` finding (or one with no stated impact) still blocks, at any
//                                      round. The round cap still stands: at round ≥ the cap the budget does not act.
//   binding-prior-round (5470, P3)   — when `scopedRereview` is `on`, a later round the scoped re-review shadow says
//                                      would not have blocked (every held finding sits on code unchanged since the
//                                      last reviewed head, none is CONFIRMED + broken, none carries a sent-back
//                                      finding) is accepted with cards. `shadow` only journals, as before.
//
// PURE: plain facts in, a decision out. The facts come from the run record: the verdict, the read (the resolved
// settings and the ledger round, written by the io shell), and the advise step's shadow summary. No label, forge or
// clock detail is inside a rule, so it can move into the delivery standard as-is (protocol card 5468).

/** The two rules, by name (also the card title's and the journal's word for them). */
export const ROUND_CARD_RULES = Object.freeze({ ROUND_BUDGET: 'round-budget', BINDING_PRIOR_ROUND: 'binding-prior-round', NO_WAY_IN: 'no-way-in' });

/** The impacts a round may turn into cards. Anything else (`broken`, `unrecoverable`, or none stated) blocks. */
const CARDABLE_IMPACTS = Object.freeze(['cosmetic', 'degraded']);

/** The findings that held the live verdict (the same test the shadow uses). PURE. */
export function heldRoundFindings(verdict) {
  const basisLenses = Array.isArray(verdict?.basisLenses) && verdict.basisLenses.length ? verdict.basisLenses : MANDATORY_LENSES;
  return (Array.isArray(verdict?.admittedFindings) ? verdict.admittedFindings : [])
    .filter((f) => normalizeFinding(f) && findingHeldVerdict(f, { basisLenses }));
}

/** The guards both rules share, in order. `null` when the round is eligible. PURE. */
function roundCardsRefusal(verdict) {
  if (verdict?.verdict !== VERDICTS.CHANGES) return 'not-changes';
  if (verdict.humanRequired === true) return 'human-required';
  if (verdict.pendingReferrals?.length) return 'referral-pending';
  if (verdict.blockedReferrals?.length) return 'referral-blocked';
  // PR #5025 review — a claim retired on ONE verifier answer leaves any accept to a human: the round bounces as usual instead.
  if (verdict.uncorroboratedRetirements?.length) return 'uncorroborated-retirement';
  const admitted = Array.isArray(verdict.admittedFindings) ? verdict.admittedFindings : [];
  if (admitted.some(requiresMandatoryReferral)) return 'confirmed-broken';
  return null;
}

/** Post-accept advisory policy. This slice always preserves the live push, including mode on. PURE.
 * @verdicts-partial Accept-only observation; changes is a synthetic input to shared bounce guards. Other verdicts refuse incomplete evidence.
 */
export function postAcceptAdvisoryDecision(input = {}) {
  try {
    JSON.stringify(structuredClone(input));
    const { verdict, guards = {}, mode = 'shadow', invalid = false } = advisoryObject(input) ? input : {};
    // Presence is authoritative: corrupt admitted evidence must never fall back to raw findings.
    const findings = advisoryObject(verdict) && Object.hasOwn(verdict, 'admittedFindings')
      ? verdict.admittedFindings : verdict?.findings;
    const out = (wouldCard, reason) => ({ action: 'push', wouldCard, wouldPush: !wouldCard,
      findings: validAdvisoryFindings(findings) ? findings : [], reason });
    if (invalid !== false || !['off', 'shadow', 'on'].includes(mode)
      || (advisoryObject(input) && Object.hasOwn(input, 'mode') && input.mode === undefined)) return out(false, 'invalid-mode');
    if (!advisoryObject(input) || !advisoryObject(verdict) || !advisoryObject(guards)
      || (Object.hasOwn(input, 'guards') && input.guards === undefined)
      || verdict.verdict !== VERDICTS.ACCEPT || !validAdvisoryFindings(findings)
      || (Object.hasOwn(verdict, 'findings') && !validAdvisoryFindings(verdict.findings))) {
      return out(false, 'incomplete-evidence');
    }
    findings.forEach(finding => {
      normalizeFinding(finding);
      postAcceptAdvisoryFindingIdentity(finding);
    });
    // Apply the shared bounce guards to both evidence sources without letting either overwrite the other.
    for (const facts of [verdict, guards]) {
      if (Object.hasOwn(facts, 'humanRequired') && typeof facts.humanRequired !== 'boolean') return out(false, 'unknown-guard');
      for (const key of ['pendingReferrals', 'blockedReferrals', 'uncorroboratedRetirements']) {
        if (Object.hasOwn(facts, key) && !Array.isArray(facts[key])) return out(false, 'unknown-guard');
      }
      const refusal = roundCardsRefusal({ ...facts, verdict: VERDICTS.CHANGES, admittedFindings: findings });
      if (refusal) return out(false, refusal);
    }
    if (!findings.length) return mode === 'off' ? { action: 'push' } : out(false, 'no-findings');
    for (const finding of findings) {
      if (!finding || requiresMandatoryReferral(finding)
        || !CARDABLE_IMPACTS.includes(finding.impactIfUnfixed)) return out(false, 'blocking-impact');
      if (typeof finding.category !== 'string' || !finding.category.trim()
        || !PANEL_LENSES.includes(finding.category.split('/')[0])
        || finding.category.split('/')[0] === 'security') return out(false, 'security-or-unknown-category');
    }
    return mode === 'off' ? { action: 'push' } : out(true, 'advisory-only');
  } catch {
    return { action: 'push', wouldCard: false, wouldPush: true, findings: [],
      reason: 'incomplete-evidence', invalid: true };
  }
}

/** Persist one shadow observation per repository, PR and reviewed head. IO is supplied by the caller. */
export async function recordPostAcceptAdvisoryShadow(options = {}) {
  let out = () => {};
  try {
    const { repo, pr, head, decision, loopsAfter = null,
      readLedgerRows, appendLedgerRow, now = () => new Date().toISOString() } = options;
    out = options.out ?? out;
    if (!safeRow(() => advisoryIdentity({ repo, pr, head })
      && validAdvisoryDecision(decision) && (loopsAfter === null || validLoopCount(loopsAfter)))) {
      throw new Error('incomplete shadow evidence');
    }
    const rows = await readLedgerRows(repo);
    if (!Array.isArray(rows)) throw new Error('unreadable shadow ledger');
    const { accepts, unresolved } = replayAdvisoryLedger(rows);
    if (unresolved.has(advisoryPrKey({ repo, pr }))) throw new Error('invalid loop history; inspect shadow ledger');
    const kind = 'we.post-accept-advisory-shadow';
    if (accepts.has(advisoryKey({ repo, pr, head }))) return null;
    const row = { v: 1, kind, at: now(), repo, pr, headSha: head,
      wouldCard: decision.wouldCard, wouldPush: decision.wouldPush, findings: decision.findings, loopsAfter };
    const [validated] = prepareAdvisoryAppend(rows, [row]);
    const result = await appendLedgerRow(validated);
    if (!result?.ok || result.ledgerWriteMiss) throw new Error('shadow ledger write failed');
    return validated;
  } catch (error) {
    try { out(`post-accept-advisory-shadow-miss: ${String(error?.message ?? error).replace(/[\x00-\x1f\x7f]/g, ' ')}; live review unaffected`); } catch { /* telemetry only */ }
    return null;
  }
}

// A persisted row is untrusted through normalization, not just shape validation.
// Keep all row work inside this boundary; a bad row must never poison another PR.
const safeRow = fn => { try { return fn(); } catch { return null; } };

const validLoopCount = value => Number.isSafeInteger(value) && value >= 0;
const advisoryObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const nonemptyAdvisoryString = value => typeof value === 'string' && value.trim().length > 0;
// Read both historical spellings, reject conflicting aliases, write only headSha.
const advisoryIdentity = row => {
  if (!advisoryObject(row) || !nonemptyAdvisoryString(row.repo)
    || !Number.isSafeInteger(row.pr) || row.pr < 1) return null;
  const heads = ['headSha', 'head'].filter(key => Object.hasOwn(row, key)).map(key => row[key]);
  if (!heads.length || !heads.every(nonemptyAdvisoryString) || heads.some(head => head !== heads[0])) return null;
  return { repo: row.repo, pr: row.pr, headSha: heads[0] };
};
const validAdvisoryFindings = findings => Array.isArray(findings) && Array.from(findings).every(finding => advisoryObject(finding)
  && nonemptyAdvisoryString(finding.category)
  // Absent impact is the existing UNDECLARED marker; unknown declared values are corrupt evidence.
  && (finding.impactIfUnfixed === undefined || ['cosmetic', 'degraded', 'broken', 'unrecoverable'].includes(finding.impactIfUnfixed))
  && (!Object.hasOwn(finding, 'findingId') || nonemptyAdvisoryString(finding.findingId))
  && (!Object.hasOwn(finding, 'verdict') || ['CONFIRMED', 'PLAUSIBLE'].includes(finding.verdict))
  && (!Object.hasOwn(finding, 'summary') || nonemptyAdvisoryString(finding.summary))
  && (!Object.hasOwn(finding, 'finding') || nonemptyAdvisoryString(finding.finding))
  && nonemptyAdvisoryString(finding.summary ?? finding.finding));
const validLaterRatings = ratings => ratings === undefined || (Array.isArray(ratings)
  && Array.from(ratings).every(rating => advisoryObject(rating) && typeof rating.findingId === 'string'
    && rating.findingId.trim().length > 0 && ['cosmetic', 'degraded', 'broken', 'unrecoverable'].includes(rating.impactIfUnfixed)));
const validAdvisoryDecision = row => advisoryObject(row) && typeof row.wouldCard === 'boolean'
  && row.wouldPush === !row.wouldCard && validAdvisoryFindings(row.findings)
  && (!row.wouldCard || (row.findings.length > 0 && row.findings.every(finding =>
    CARDABLE_IMPACTS.includes(finding.impactIfUnfixed) && PANEL_LENSES.includes(finding.category.split('/')[0])
    && finding.category.split('/')[0] !== 'security' && !requiresMandatoryReferral(finding))));
const validAdvisoryRow = row => advisoryIdentity(row) && row.kind === 'we.post-accept-advisory-shadow' && validAdvisoryDecision(row) && validLaterRatings(row.laterRatings)
  && (row.loopsAfter === null || validLoopCount(row.loopsAfter));
const advisoryKey = row => JSON.stringify(advisoryIdentity(row));
const validAdvisoryLoops = row => advisoryIdentity(row) && row.kind === 'loops' && validLoopCount(row.loopsAfter)
  && (!Object.hasOwn(row, 'runId') || nonemptyAdvisoryString(row.runId));

const validAdvisoryRun = row => advisoryIdentity(row) && row.kind === 'advisory-run' && nonemptyAdvisoryString(row.runId);
const advisoryPrKey = row => JSON.stringify([row.repo, row.pr]);
const advisoryRunKey = row => JSON.stringify([row.repo, row.pr, row.runId]);

/** Stable across jury prose and ratings; never use the fingerprint's no-file prose fallback. */
export function postAcceptAdvisoryFindingIdentity(finding) {
  if (cleanFindingFile(finding)) return `fingerprint:${roundCardsFindingsFingerprint([finding])}`;
  return nonemptyAdvisoryString(finding?.findingId) ? `id:${finding.findingId}` : null;
}
const validAdvisoryRating = row => advisoryIdentity(row) && row.kind === 'advisory-rating'
  && nonemptyAdvisoryString(row.runId) && nonemptyAdvisoryString(row.findingIdentity)
  && ['cosmetic', 'degraded', 'broken', 'unrecoverable'].includes(row.impactIfUnfixed)
  && ['CONFIRMED', 'PLAUSIBLE'].includes(row.verdict);
const advisoryRatingKey = row => JSON.stringify([row.findingIdentity, row.impactIfUnfixed, row.verdict]);

// The same detached, JSON-persistable evidence is used by readers and writers.
export function validatePostAcceptAdvisoryRow(source) {
  const checked = inspectAdvisoryRow(source);
  if (!checked?.valid) return null;
  const persisted = inspectAdvisoryRow(JSON.parse(JSON.stringify(checked.row)));
  return persisted?.valid ? checked.row : null;
}
function inspectAdvisoryRow(source) {
  return safeRow(() => {
    const row = structuredClone(source);
    JSON.stringify(row); // Reject cycles and unsupported JSON values before projection.
    if (validAdvisoryRow(row)) {
      row.findings.forEach(finding => {
        normalizeFinding(finding);
        postAcceptAdvisoryFindingIdentity(finding);
      });
    }
    return { row, valid: Boolean(validAdvisoryRow(row) || validAdvisoryRun(row)
      || validAdvisoryLoops(row) || validAdvisoryRating(row)) };
  });
}

// Validate the entire batch before the first append, including replay relationships.
function prepareAdvisoryAppend(rows, pending) {
  const validated = pending.map(validatePostAcceptAdvisoryRow);
  if (validated.some(row => row === null)) throw new Error('invalid shadow row; inspect shadow ledger');
  const before = replayAdvisoryLedger(rows);
  const after = replayAdvisoryLedger([...rows, ...validated]);
  if (after.skipped !== before.skipped || after.unresolved.size !== before.unresolved.size) {
    throw new Error('invalid shadow history; inspect shadow ledger');
  }
  return validated;
}

// Recorded order is authoritative, including after restart. First valid accept/run wins.
// Historical loop rows also establish a run's first-seen position when no run marker exists.
function replayAdvisoryLedger(rows) {
  const accepts = new Map(), runs = new Map(), unresolved = new Set();
  let skipped = 0;
  const reject = row => {
    skipped++;
    const identity = safeRow(() => {
      const { repo, pr } = row ?? {};
      return nonemptyAdvisoryString(repo) && Number.isSafeInteger(pr) && pr > 0
        ? advisoryPrKey({ repo, pr }) : null;
    });
    if (identity !== null) unresolved.add(identity);
  };
  Array.from(rows).forEach((source, index) => {
    const processed = safeRow(() => {
      // Detach getters/prototypes so subsequent consumers use the exact evidence
      // validated here. Reject non-serializable rows, including cyclic evidence.
      const checked = inspectAdvisoryRow(source);
      if (checked === null) { reject(source); return true; }
      const { row } = checked;
      if (validAdvisoryRow(row)) {
        const key = advisoryKey(row);
        if (accepts.has(key)) { skipped++; return; }
        accepts.set(key, { row, index, count: row.loopsAfter, seen: new Map(), ratings: new Map(),
          measurements: new Set(validLoopCount(row.loopsAfter) ? [row.loopsAfter] : []) });
      } else if (validAdvisoryRun(row)) {
        const key = advisoryRunKey(row);
        if (!runs.has(key)) runs.set(key, {
          index: Math.min(index, accepts.get(advisoryKey(row))?.index ?? index),
          head: advisoryIdentity(row).headSha,
        });
        else if (runs.get(key).head !== advisoryIdentity(row).headSha) reject(row);
        else skipped++;
      } else if (validAdvisoryLoops(row)) {
        const accept = accepts.get(advisoryKey(row));
        if (!accept) { reject(row); return; }
        if (row.runId !== undefined) {
          const key = advisoryRunKey(row);
          const run = runs.get(key) ?? { index, head: null };
          if (accept.index >= run.index || run.head === advisoryIdentity(accept.row).headSha) { reject(row); return; }
          if (accept.seen.has(row.runId)) {
            if (accept.seen.get(row.runId) !== row.loopsAfter) reject(row);
            else skipped++;
            return;
          }
          if (!validLoopCount((accept.count ?? 0) + 1)
            || row.loopsAfter !== (accept.count ?? 0) + 1) { reject(row); return; }
          // Validate the complete measurement before reserving a run or changing any count.
          runs.set(key, run);
          accept.seen.set(row.runId, row.loopsAfter);
        } else if (validLoopCount(accept.count) && row.loopsAfter <= accept.count) {
          skipped++; return; // A well-formed redundant explicit measurement is harmless.
        }
        accept.count = row.loopsAfter;
        accept.measurements.add(row.loopsAfter);
      } else if (validAdvisoryRating(row)) {
        const accept = accepts.get(advisoryKey(row));
        const run = runs.get(advisoryRunKey(row));
        if (!accept?.row.wouldCard || !run?.head || accept.index >= run.index
          || run.head === advisoryIdentity(row).headSha
          || !accept.row.findings.some(f => postAcceptAdvisoryFindingIdentity(f) === row.findingIdentity)) {
          reject(row); return;
        }
        const key = advisoryRatingKey(row);
        if (accept.ratings.has(key)) skipped++;
        else accept.ratings.set(key, row);
      } else if (['loops', 'advisory-run', 'advisory-rating'].includes(row?.kind)) reject(row);
      else skipped++;
      return true;
    });
    if (processed === null) reject(source);
  });
  // No state from an unresolved identity is committed to the replay result, even
  // when its bad row follows otherwise valid measurements or run markers.
  for (const [key, accept] of accepts) if (unresolved.has(advisoryPrKey(accept.row))) accepts.delete(key);
  for (const [key] of runs) {
    const [repo, pr] = JSON.parse(key);
    if (unresolved.has(advisoryPrKey({ repo, pr }))) runs.delete(key);
  }
  return { accepts, runs, skipped, unresolved };
}

/** Append explicit counts, or measure one later run per earlier accepted head, idempotently by run ID. */
export async function recordPostAcceptAdvisoryLoops(options = {}) {
  let out = () => {};
  try {
    const { repo, pr, head, loopsAfter, runId,
      readLedgerRows, appendLedgerRow, now = () => new Date().toISOString() } = options;
    out = options.out ?? out;
    if (!safeRow(() => advisoryIdentity({ repo, pr, head })
      && (runId === undefined || nonemptyAdvisoryString(runId))
      && (loopsAfter === undefined ? nonemptyAdvisoryString(runId) : validLoopCount(loopsAfter)))) throw new Error('incomplete loops evidence');
    if (runId !== undefined && loopsAfter !== undefined) throw new Error('ambiguous loops evidence; supply a run ID or an explicit count; inspect shadow ledger');
    const rows = await readLedgerRows(repo);
    if (!Array.isArray(rows)) throw new Error('unreadable shadow ledger');
    const { accepts, runs, unresolved } = replayAdvisoryLedger(rows);
    if (unresolved.has(advisoryPrKey({ repo, pr }))) throw new Error('invalid loop history; inspect shadow ledger');
    const append = async row => {
      const result = await appendLedgerRow(row);
      if (!result?.ok || result.ledgerWriteMiss) throw new Error('shadow ledger write failed');
    };
    if (loopsAfter === undefined) {
      const run = runs.get(advisoryRunKey({ repo, pr, runId }));
      if (run && run.head === null) throw new Error('unknown historical run head; inspect shadow ledger');
      if (run?.head && run.head !== head) throw new Error('conflicting run head; inspect shadow ledger');
      // For historical ledgers, the original head's accept also fences an old run's replay.
      const boundary = Math.min(run?.index ?? rows.length,
        accepts.get(advisoryKey({ repo, pr, head }))?.index ?? rows.length);
      const pending = [];
      for (const accept of accepts.values()) {
        const measurement = safeRow(() => {
          if (accept.row.repo !== repo || accept.row.pr !== pr || accept.index >= boundary
            || advisoryIdentity(accept.row).headSha === head || accept.seen.has(runId)) return false;
          const count = (accept.count ?? 0) + 1;
          return { kind: 'loops', repo, pr, headSha: advisoryIdentity(accept.row).headSha, loopsAfter: count, runId, at: now() };
        });
        if (measurement === null) throw new Error('incomplete loop measurement; inspect shadow ledger');
        if (measurement === false) continue;
        if (!validLoopCount(measurement.loopsAfter)) throw new Error('loop count exhausted; inspect shadow ledger');
        pending.push(measurement);
      }
      if (!run) pending.unshift({ kind: 'advisory-run', repo, pr, headSha: head, runId, at: now() });
      for (const row of prepareAdvisoryAppend(rows, pending)) await append(row);
      return null;
    }
    const row = { kind: 'loops', repo, pr, headSha: head, loopsAfter, at: now() };
    if (!accepts.has(advisoryKey(row))) throw new Error('missing accept; inspect shadow ledger');
    const accept = accepts.get(advisoryKey(row));
    if (accept.measurements.has(loopsAfter) || (validLoopCount(accept.count) && loopsAfter <= accept.count)) return null;
    const [validated] = prepareAdvisoryAppend(rows, [row]);
    await append(validated);
    return validated;
  } catch (error) {
    try { out(`post-accept-advisory-shadow-miss: ${String(error?.message ?? error).replace(/[\x00-\x1f\x7f]/g, ' ')}; live review unaffected`); } catch { /* telemetry */ }
    return null;
  }
}

/** Match this later run to earlier would-card accepts, once per accepted head, identity and rating. */
export async function recordPostAcceptAdvisoryRating(options = {}) {
  let out = () => {};
  try {
    const { repo, pr, head, runId, findings,
      readLedgerRows, appendLedgerRow, now = () => new Date().toISOString() } = options;
    out = options.out ?? out;
    if (!safeRow(() => advisoryIdentity({ repo, pr, head }) && nonemptyAdvisoryString(runId)
      && validAdvisoryFindings(findings))) throw new Error('incomplete rating evidence; inspect shadow ledger');
    const rows = await readLedgerRows(repo);
    if (!Array.isArray(rows)) throw new Error('unreadable shadow ledger');
    const { accepts, runs, unresolved } = replayAdvisoryLedger(rows);
    if (unresolved.has(advisoryPrKey({ repo, pr }))) throw new Error('invalid loop history; inspect shadow ledger');
    const run = runs.get(advisoryRunKey({ repo, pr, runId }));
    if (!run?.head) throw new Error('unknown historical run head; inspect shadow ledger');
    if (run.head !== head) throw new Error('conflicting run head; inspect shadow ledger');
    const boundary = Math.min(run.index, accepts.get(advisoryKey({ repo, pr, head }))?.index ?? rows.length);
    const batch = [];
    for (const accept of accepts.values()) {
      const pending = safeRow(() => {
        if (accept.row.repo !== repo || accept.row.pr !== pr || !accept.row.wouldCard
          || accept.index >= boundary || advisoryIdentity(accept.row).headSha === head) return [];
        const identities = new Set(accept.row.findings.map(postAcceptAdvisoryFindingIdentity).filter(Boolean));
        const matched = [];
        for (const finding of findings) {
          const findingIdentity = postAcceptAdvisoryFindingIdentity(finding);
          if (!findingIdentity || !identities.has(findingIdentity)) continue;
          if (!['CONFIRMED', 'PLAUSIBLE'].includes(finding.verdict) || !finding.impactIfUnfixed) {
            return null;
          }
          matched.push({ kind: 'advisory-rating', repo, pr, headSha: advisoryIdentity(accept.row).headSha,
            runId, findingIdentity, impactIfUnfixed: finding.impactIfUnfixed, verdict: finding.verdict, at: now() });
        }
        return matched;
      });
      if (pending === null) throw new Error('incomplete matched rating; inspect shadow ledger');
      for (const row of pending) {
        const key = advisoryRatingKey(row);
        if (accept.ratings.has(key)) continue;
        if (!batch.some(other => advisoryKey(other) === advisoryKey(row) && advisoryRatingKey(other) === key)) batch.push(row);
      }
    }
    for (const row of prepareAdvisoryAppend(rows, batch)) {
      const result = await appendLedgerRow(row);
      if (!result?.ok || result.ledgerWriteMiss) throw new Error('shadow ledger write failed');
    }
    return null;
  } catch (error) {
    try { out(`post-accept-advisory-shadow-miss: ${String(error?.message ?? error).replace(/[\x00-\x1f\x7f]/g, ' ')}; live review unaffected`); } catch { /* telemetry */ }
    return null;
  }
}

/** Replay unique accepts and later runs in recorded order; explicit counts remain measurements. PURE. */
export function postAcceptAdvisoryShadowReport(rows = []) {
  if (!Array.isArray(rows)) throw new TypeError('unreadable shadow ledger; inspect shadow ledger');
  const { accepts, skipped, unresolved } = replayAdvisoryLedger(rows);
  const observations = [...accepts.values()].map(accept => accept.row);
  const report = { prs: new Set(observations.map(row => `${row.repo}#${row.pr}`)).size,
    wouldCard: 0, wouldPush: 0, findings: 0, loopsAfter: 0, unmeasured: 0, laterBroken: 0,
    unconfirmedBroken: 0, skipped, unresolved: unresolved.size };
  for (const row of observations) {
    const contribution = safeRow(() => {
      const report = { wouldCard: 0, wouldPush: 0, findings: 0, loopsAfter: 0, unmeasured: 0,
        laterBroken: 0, unconfirmedBroken: 0 };
      if (row.wouldPush === true) report.wouldPush++;
      const count = accepts.get(advisoryKey(row)).count;
      if (validLoopCount(count)) {
        report.loopsAfter += count;
      }
      else report.unmeasured++;
      if (row.wouldCard !== true) return report;
      report.wouldCard++;
      // Repeated IDs are one finding; historical findings without IDs remain separate observations.
      const findings = [...new Map(row.findings.map((finding, index) => [finding.findingId ?? index, finding])).values()];
      report.findings += findings.length;
      const brokenRatings = (row.laterRatings ?? []).filter(rating => rating.impactIfUnfixed === 'broken');
      const confirmed = new Set(brokenRatings.filter(rating => rating.verdict === 'CONFIRMED').map(rating => rating.findingId));
      const unconfirmed = new Set(brokenRatings.filter(rating => rating.verdict !== 'CONFIRMED').map(rating => rating.findingId));
      const recorded = [...accepts.get(advisoryKey(row)).ratings.values()].filter(rating => rating.impactIfUnfixed === 'broken');
      for (const finding of findings) {
        const ratings = recorded.filter(rating => rating.findingIdentity === postAcceptAdvisoryFindingIdentity(finding));
        const hasId = nonemptyAdvisoryString(finding.findingId);
        if ((hasId && confirmed.has(finding.findingId)) || ratings.some(rating => rating.verdict === 'CONFIRMED')) report.laterBroken++;
        else if ((hasId && unconfirmed.has(finding.findingId)) || ratings.length) report.unconfirmedBroken++;
      }
      return report;
    });
    if (contribution === null) { report.skipped++; continue; }
    if (!validLoopCount(report.loopsAfter + contribution.loopsAfter)) throw new RangeError('loop total exhausted; inspect shadow ledger');
    for (const key of Object.keys(contribution)) report[key] += contribution[key];
  }
  return { ...report, text: `PRs: ${report.prs}\nWould-card: ${report.wouldCard}\nWould-push: ${report.wouldPush}\nFindings: ${report.findings}\nLoops after: ${report.loopsAfter}\nUnmeasured: ${report.unmeasured}\nLater broken: ${report.laterBroken}\nUnconfirmed broken: ${report.unconfirmedBroken}\nSkipped: ${report.skipped}\nUnresolved: ${report.unresolved}` };
}

/**
 * Card 5471 — THE ROUND BUDGET (ruling P5). PURE. Accept with cards only on positive evidence: a `changes` verdict, a
 * known round past K and below the cap, no referral open or block-ruled, no CONFIRMED broken finding, and every held
 * finding `cosmetic` or `degraded`. Every doubt keeps today's bounce (edges 2 and 4).
 *
 * @param {{verdict?: object, round?: number|null, budget?: number|string, cap?: number}} facts - `round` is the ledger's
 *   reviewed-head round for this PR (`read.reviewRound`); `budget` the resolved `roundBudget` setting.
 * @returns {{rule: string, apply: boolean, reason: string, round: number|null, k: number|null, cards: Array<object>}}
 */
export function roundBudgetDecision({ verdict, round = null, budget = 'off', cap = DEFAULT_ROUND_CAP } = {}) {
  const k = isValidRoundBudget(budget) ? budget : null;
  const r = Number.isInteger(round) && round >= 1 ? round : null;
  const out = (apply, reason, cards = []) => ({ rule: ROUND_CARD_RULES.ROUND_BUDGET, apply, reason, round: r, k, cards });
  if (k === null) return out(false, 'off');
  const refusal = roundCardsRefusal(verdict);
  if (refusal) return out(false, refusal);
  if (r === null) return out(false, 'round-unknown');
  if (r <= k) return out(false, 'within-budget');
  if (r >= cap) return out(false, 'round-cap');
  const held = heldRoundFindings(verdict);
  if (!held.length) return out(false, 'no-held-finding');
  if (held.some((f) => !CARDABLE_IMPACTS.includes(normalizeFinding(f).impactIfUnfixed))) return out(false, 'blocking-impact');
  return out(true, 'over-budget', held);
}

/**
 * Card 5470 — THE BINDING PRIOR ROUND, `on` (ruling P3). PURE. Reads the scoped re-review shadow's own summary for
 * this round (the advise step's `review.scoped-rereview-shadow` result): when it says the round would have been
 * avoided, the held findings become cards. No summary, a full-review scope, or a shadow block keeps today's bounce.
 *
 * @param {{verdict?: object, mode?: string, shadow?: object|null}} facts - `mode` is `read.scopedRereview`; `shadow` the
 *   shadow summary.
 * @returns {{rule: string, apply: boolean, reason: string, round: number|null, k: null, cards: Array<object>}}
 */
export function bindingPriorRoundDecision({ verdict, mode = 'off', shadow = null } = {}) {
  const round = Number.isInteger(shadow?.round) ? shadow.round : null;
  const out = (apply, reason, cards = []) => ({ rule: ROUND_CARD_RULES.BINDING_PRIOR_ROUND, apply, reason, round, k: null, cards });
  if (mode !== 'on') return out(false, mode === 'shadow' ? 'shadow' : 'off');
  const refusal = roundCardsRefusal(verdict);
  if (refusal) return out(false, refusal);
  if (!shadow || typeof shadow !== 'object') return out(false, 'shadow-unavailable');
  if (!(round > 1) || shadow.scope !== 'delta') return out(false, 'full-review');
  if (shadow.shadowBlocked !== false || shadow.liveBlocked !== true || shadow.roundAvoided !== true) return out(false, 'still-blocks');
  const held = heldRoundFindings(verdict);
  if (!held.length) return out(false, 'no-held-finding');
  return out(true, 'unchanged-code', held);
}

/** The shadow summary the advise step recorded on this run, or null. PURE. */
export function adviseShadowSummary(run) {
  const effects = Array.isArray(run?.findings?.advise?.effects) ? run.findings.advise.effects : [];
  const hit = effects.find((e) => e?.type === REVIEW_EFFECTS.SCOPED_REREVIEW_SHADOW && e.status === 'applied');
  return hit?.result?.summary && typeof hit.result.summary === 'object' ? hit.result.summary : null;
}

/**
 * THE ONE DECISION the loop acts on: the round budget first, then the binding prior round. PURE. `apply: false` is
 * today's behaviour.
 * @param {object} run - a `review-pr` run record (or its in-flight form at the confirm stop).
 * @returns {{rule: string, apply: boolean, reason: string, round: number|null, k: number|null, cards: Array<object>}}
 */
export function roundCardsDecision(run) {
  const read = run?.findings?.read ?? {};
  const budget = roundBudgetDecision({ verdict: run?.verdict, round: read.reviewRound ?? null, budget: read.roundBudget ?? 'off' });
  if (budget.apply) return budget;
  const binding = bindingPriorRoundDecision({ verdict: run?.verdict, mode: read.scopedRereview ?? 'off', shadow: adviseShadowSummary(run) });
  return binding.apply ? binding : budget;
}

/**
 * IS THIS STOP THE MOMENT TO FILE THE ROUND'S CARDS AND ACCEPT? PURE — mirrors {@link isPreventionOutstandingParked}:
 * an agent-addressed confirm the policy declined because {@link roundCardsDecision} applies.
 * @param {{stopped?: string, run?: object}} outcome - a `driveRun` outcome.
 * @returns {boolean}
 */
export function isRoundCardsParked(outcome) {
  return outcome?.stopped === 'confirm'
    && outcome?.run?.pending?.of === CONFIRM_ACTORS.AGENT
    && roundCardsDecision(outcome.run).apply === true;
}

/**
 * Controls, format (zero-width, bidi, BOM), line/paragraph separators, private-use and surrogate code points, and the
 * Hangul filler characters that render as blanks: nothing a one-line field may carry. The fillers are named by code
 * point so no invisible character lives in this source file.
 */
const CARD_FIELD_UNSAFE = new RegExp(
  `[\\p{Cc}\\p{Cf}\\p{Zl}\\p{Zp}\\p{Co}\\p{Cs}${[0x115f, 0x1160, 0x3164, 0xffa0].map((c) => String.fromCodePoint(c)).join('')}]+`, 'gu',
);

/**
 * THE ONE SANITIZER for any juror- or job-derived text that lands on a card line or in the accept comment (PR #4714
 * review, security/untrusted-text). PURE. A juror reads an attacker-controlled diff, so a field it returns is data,
 * never structure: NFKC first (a fullwidth backtick or compatibility form becomes the plain char it imitates), then
 * every control, line/paragraph separator and invisible mark becomes a space, runs of whitespace collapse, backticks
 * become apostrophes, and the result is trimmed and capped. Applied to EVERY such field, not just the summary.
 * @param {unknown} value
 * @param {number} cap - the longest the field may be.
 * @returns {string}
 */
export function sanitizeCardField(value, cap, { keepBackticks = false } = {}) {
  // Markup that would act on the PR comment or the card once rendered is made inert too: an `@` (a mention would notify
  // someone), angle brackets (HTML) and a link/image target `](`.
  const line = String(value ?? '').normalize('NFKC').replace(CARD_FIELD_UNSAFE, ' ').replace(/\s+/g, ' ')
    .replace(/@/g, '(at)').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\]\(/g, '] (');
  // Cut on code points, never inside a surrogate pair.
  return [...(keepBackticks ? line : line.replace(/`/g, "'")).trim()].slice(0, cap).join('').trim();
}

/** A prevention guard's free text as one line (same class as the round-card fields; backticks kept: guards cite code). */
const guardText = (f) => sanitizeCardField(f?.prevention, 1000, { keepBackticks: true });

/**
 * One finding's parts, each sanitized: the cited place, the lens, the severity and the summary. `uncapped` keeps the
 * summary whole (the fingerprint hashes it so two findings that differ only past the card's 300-char cap stay distinct).
 */
function roundCardParts(f, { uncapped = false, locus = IN_REPO_LOCUS } = {}) {
  const n = normalizeFinding(f) ?? { summary: '' };
  const lens = sanitizeCardField(String(n.category ?? '').split('/')[0], 40) || 'review';
  // What kind of finding it is: the last part of `<lens>/<category>`.
  const kind = String(n.category ?? '').split('/').at(-1).trim().toLowerCase().replace(/[_\s]+/g, '-');
  const sev = sanitizeCardField([n.verdict, n.impactIfUnfixed].filter(Boolean).join(' '), 40) || 'severity not stated';
  const summary = sanitizeCardField(n.summary, uncapped ? Infinity : 300);
  const cited = citedPlace(f);
  const anchor = cited
    ? preventionGuardAnchor(cited.bare).replace(`\`${IN_REPO_LOCUS}`, `\`${cited.locus ?? locus}`)
    : '`(no file cited)`';
  return { anchor, lens, kind, sev, summary, cited };
}

/** One finding as one plain line: the cited place, the lens and severity, and the summary (data, never parsed). */
function roundCardLine(f, i, locus = IN_REPO_LOCUS) {
  const { anchor, lens, sev, summary } = roundCardParts(f, { locus });
  return `${i + 1}. ${anchor}${CARD_LINE_SEP}${lens}, ${sev}: ${summary}`;
}

/** The generated text of a card, shared by its builder and its readers: the opening sentence and the finding lines. */
const CARD_OPENING = 'Filed mechanically by the unattended review loop: ';
const CARD_LINE_SEP = ' — ';
const CARD_ACCEPTED = ' was accepted because ';
const cardIds = (keys) => `(finding ids \`${keys.join(',')}\`)`;
const CARD_IDS_RE = new RegExp(`\\(finding ids \`([0-9a-f.,]+)\`\\)${CARD_ACCEPTED}`);
const CARD_LINE_RE = new RegExp(`^(\\d+)\\. \`[^\`\\n]*\`${CARD_LINE_SEP}`, 'gm');

/** The opening sentence at its fixed place, the first line under the card's heading; else ''. PURE. */
export function roundCardsOpeningLine(cardText) {
  const line = /^# .*\n\s*(.*)/m.exec(String(cardText ?? ''))?.[1] ?? '';
  return line.startsWith(CARD_OPENING) ? line : '';
}

/** The numbers of the generated finding lines a card has. PURE. */
export function roundCardsLineNumbers(cardText) {
  return new Set([...String(cardText ?? '').matchAll(CARD_LINE_RE)].map((m) => Number(m[1])));
}

/** The text a round card carries to name the head it was filed for (the retry key, like {@link preventionHeadMarker}). */
export function roundCardsHeadMarker(head) {
  return `reviewed head \`${head}\``;
}

/**
 * THE FINDING-SET FINGERPRINT (PR #4714 review): 16 hex of a hash over the sorted, sanitized identity of every carded
 * finding. PURE. A card is the same filing only for the same PR, rule, round, head AND findings: a same-head rerun that
 * raises a different or extra finding must not reuse a card that omits it. Order-independent, and independent of how a
 * (fresh) jury words a finding: it hashes the cited place and lens, not the prose.
 * @param {Array<object>} cards - the decision's held findings.
 * @returns {string}
 */
export function roundCardsFindingsFingerprint(cards = []) {
  // STABLE identity only: the retry after a failed accept is a FRESH jury that words the same finding differently, so the
  // prose is not part of it. The cited place, lens and kind identify a finding, so two kinds at one place are two; only
  // a finding that cites no file has nothing else to tell it apart, so its summary stands in.
  const identities = (Array.isArray(cards) ? cards : []).map(findingIdentity).sort();
  return createHash('sha256').update(identities.join('\u001e')).digest('hex').slice(0, 16);
}

/** What makes a finding itself: the cited place, lens and kind, and its summary only when it cites no file. PURE. */
function findingIdentity(f) {
  const { anchor, lens, kind, summary, cited } = roundCardParts(f, { uncapped: true });
  return [anchor, lens, kind, cited ? '' : summary].join('\u001f');
}

/**
 * ONE KEY PER FINDING of a set, in the set's order. PURE. Whether a finding is already filed is asked by this key, never
 * by the part it was on: another order or length of sentences splits the set differently. Findings of one identity are
 * interchangeable and counted (`.0`, `.1`), so two of them are two.
 * @param {Array<object>} cards
 * @returns {string[]}
 */
export function roundCardsFindingKeys(cards = []) {
  const hash = (text, length) => createHash('sha256').update(text).digest('hex').slice(0, length);
  const list = Array.isArray(cards) ? cards : [];
  const ids = list.map((f) => hash(findingIdentity(f), 12));
  const tally = (items) => items.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map());
  const sharing = tally(ids);
  const count = new Map();
  return list.map((f, i) => {
    // Several findings of one identity are told apart by their words (the guard owed among them), whatever their order;
    // a lone one may be reworded.
    const words = () => [roundCardParts(f, { uncapped: true }).summary, guardText(f)].filter(Boolean).join('\u001f');
    const base = sharing.get(ids[i]) > 1 ? `${ids[i]}.${hash(words(), 8)}` : ids[i];
    const n = count.get(base) ?? 0;
    count.set(base, n + 1);
    return `${base}.${n}`;
  });
}

/** What names a filing of these findings: their set, and the words of those that share an identity. PURE. */
export function roundCardsFilingKey(cards = [], keys = roundCardsFindingKeys(cards)) {
  const worded = keys.filter((k) => k.split('.').length > 2).sort();
  const print = roundCardsFindingsFingerprint(cards);
  return worded.length ? `${print}.${createHash('sha256').update(worded.join()).digest('hex').slice(0, 8)}` : print;
}

/**
 * The keys a filed card holds, or none. PURE. An id counts only from the generated opening sentence, and only if the
 * finding line of its position is in the card.
 */
export function roundCardsHeldKeys(cardText) {
  const ids = CARD_IDS_RE.exec(roundCardsOpeningLine(cardText))?.[1].split(',') ?? [];
  const lines = roundCardsLineNumbers(cardText);
  return ids.filter((_, i) => lines.has(i + 1));
}

/** The text a round card carries to name the finding set it was filed for (the lookup requires it). */
export function roundCardsFindingsMarker(fingerprint) {
  return `finding set \`${fingerprint}\``;
}

/** The card title: stable per PR + rule + round (and part, when split), never built from juror prose. PURE. */
export function roundCardsTitle({ repo, pr, rule, round, part = null }) {
  return `Review follow-ups (${rule}, round ${round ?? '?'}${part ? `, part ${part.i} of ${part.n}` : ''}) from ${repo}#${pr}`;
}

/**
 * BUILD the `file-item` input for the ONE card that carries every finding a round turned into a card. PURE. One card
 * per round, one numbered line per finding — the same shape as {@link buildPreventionFilingInput}, for the same reason:
 * each filed card lands through its own lane and PR, so one card per finding would multiply that cost.
 *
 * @param {{repo: string, pr: number|string, head?: string|null, decision: object, queue?: string}} o
 * @returns {{title: string, kind: string, size: string, digest: string, scope: string, parent: string, queue: string}}
 */
export function buildRoundCardsFilingInput({ repo, pr, head = null, decision, queue = 'true', part = null, fallbackScope = '', keys = null } = {}) {
  const cards = Array.isArray(decision?.cards) ? decision.cards : [];
  const locus = findingLocus(repo);
  // A card's scope names only the reviewed repository: a citation of another one stays on its line, never in the scope.
  const places = cards.map(citedPlace).filter((p) => p && (!p.locus || (LOCUS_ALIASES[p.locus] ?? p.locus) === locus));
  const scope = [...new Set(places.map((p) => `${p.locus ?? locus}${p.file}`))].join(',');
  const files = [...new Set(places.map((p) => p.file))];
  const why = decision?.rule === ROUND_CARD_RULES.NO_WAY_IN
    ? 'nothing in the change could let somebody in (ruling review.fastUntilRelease20261226)'
    : decision?.rule === ROUND_CARD_RULES.ROUND_BUDGET
    ? `round ${decision.round} is past the round budget K=${decision.k} and no finding is broken (card 5471)`
    : `round ${decision?.round ?? '?'} raised these only on code unchanged since the last reviewed head (card 5470)`;
  const digestRaw = `${CARD_OPENING}${repo}#${pr}'s review${head ? ` (${roundCardsHeadMarker(head)})` : ''} `
    + `(${roundCardsFindingsMarker(roundCardsFindingsFingerprint(cards))})${keys ? ` ${cardIds(keys)}` : ''}${CARD_ACCEPTED}${why}. Each finding below was deferred to this card instead of another fix round:\n\n`
    // A guard the review named and nobody has captured is part of the follow-up.
    + cards.map((f, i) => roundCardLine(f, i, locus) + (decision?.rule === ROUND_CARD_RULES.NO_WAY_IN && f?.prevention && f.preventionCaptured !== true
      ? ` Guard owed: ${sanitizeCardField(f.prevention, 300)}` : '')).join('\n');
  return {
    title: roundCardsTitle({ repo, pr, rule: decision?.rule, round: decision?.round, part }),
    kind: 'story',
    size: '2',
    digest: qualifyLocusRefs(digestRaw, files, locus),
    scope: scope || fallbackScope,
    parent: '',
    queue: queue === 'false' || queue === false ? 'false' : 'true',
  };
}

/**
 * ONE CARD, OR SEVERAL WHEN ONE CANNOT HOLD EVERY FINDING: the filer cuts what is longer than its limits, so a finding
 * set is split before it gets there. PURE (`fits` is the filer's own limit check). Each part carries its own findings,
 * its input and the receipt key that covers exactly those. A part whose findings cite no file borrows one cited place
 * of the set, since a card without a scope cannot be built; when the whole set cites none, the scope stays empty.
 * Every card says which findings it holds. `done` names the keys already filed: those findings are left out and only
 * the rest is built. Findings of one identity cannot be told apart once reworded or reordered, so they stay on one part
 * while they fit one, and when the set has one that is not in `done`, all of them are built again: a second line is
 * better than a finding that gets no card.
 * @param {{repo: string, pr: number|string, head?: string|null, decision: object, queue?: string,
 *   fits: (input: object) => boolean, done?: Set<string>, keys?: string[], lenders?: object[]}} o  `keys` are the findings' keys where they
 *   were set elsewhere (findings put together from several runs); by default they are read off the set itself.
 *   `lenders` are further findings of the same reviews: on no card here, only a cited place may be borrowed from them.
 * @returns {Array<{input: object, cards: object[], keys: string[], fingerprint: string, tooLarge?: true}>}
 */
export function splitRoundCardsFilingInput({ repo, pr, head = null, decision, queue, fits, done = new Set(), keys: given, lenders = [] }) {
  const every = Array.isArray(decision?.cards) ? decision.cards : [];
  const everyKey = given ?? roundCardsFindingKeys(every);
  const keyOf = new Map(every.map((f, i) => [f, everyKey[i]]));
  const identity = (key) => key.split('.')[0];
  const open = new Set(everyKey.filter((k) => !done.has(k)).map(identity));
  const all = every.filter((f, i) => open.has(identity(everyKey[i])));
  if (done.size && !all.length) return [];
  const keys = (cards) => cards.map((f) => keyOf.get(f));
  const build = (cards, o = {}) => buildRoundCardsFilingInput({ repo, pr, head, queue, decision: { ...decision, cards }, keys: keys(cards), ...o });
  // A card whose findings cite no file borrows one cited place of the whole set, one card or a part.
  const borrowed = buildRoundCardsFilingInput({ repo, pr, decision: { ...decision, cards: [...every, ...lenders] } }).scope.split(',')[0];
  const whole = build(all, { fallbackScope: borrowed });
  if (fits(whole)) return [{ input: whole, cards: all, keys: keys(all), fingerprint: roundCardsFilingKey(all, keys(all)) }];
  // Findings that cite a file go first, so the parts have a scope of their own as far as possible.
  const ordered = [...all.filter((f) => citedPlace(f)), ...all.filter((f) => !citedPlace(f))];
  const options = (i, n) => ({ part: { i, n }, fallbackScope: borrowed });
  const fitsPart = (cards) => fits(build(cards, options(999, 999)));
  const chunks = [];
  const add = (group) => {
    const last = chunks.at(-1);
    if (last && fitsPart([...last, ...group])) last.push(...group);
    else if (group.length > 1 && !fitsPart(group)) group.forEach((f) => add([f]));
    else chunks.push([...group]);
  };
  const groups = new Map();
  for (const f of ordered) {
    const id = identity(keyOf.get(f));
    groups.set(id, [...(groups.get(id) ?? []), f]);
  }
  for (const group of groups.values()) add(group);
  return chunks.map((cards, i) => {
    const input = build(cards, options(i + 1, chunks.length));
    // A finding too large even alone is marked: the filer would cut it, so it is left unfiled instead.
    return { input, cards, keys: keys(cards), fingerprint: `${roundCardsFilingKey(cards, keys(cards))}.${i + 1}of${chunks.length}`,
      ...(fits(input) ? {} : { tooLarge: true }) };
  });
}

/**
 * The `--reason` the accept is recorded with: the rule, and one line per carded finding, so the PR comment tells the
 * operator what was deferred and where it went. PURE.
 * @param {{decision: object, filed?: string|null}} o - `filed` names the card (path, number, or the landing handle).
 * @returns {string}
 */
export function roundCardsAcceptReason({ decision, filed = null, repo = null, byKey = 0 } = {}) {
  const head = decision?.rule === ROUND_CARD_RULES.ROUND_BUDGET
    ? `Round budget (card 5471): round ${decision.round} > K=${decision.k}, no finding is broken, so this round accepts.`
    : `Binding prior round (card 5470): round ${decision?.round ?? '?'} found these only on code unchanged since the last reviewed head, so this round accepts.`;
  const cards = Array.isArray(decision?.cards) ? decision.cards : [];
  // `filed` is a path, a number or a landing handle read back from a job's stdout or a stored receipt: data, like the rest.
  const where = sanitizeCardField(filed, 200);
  return [`${head} ${cards.length} finding(s) filed as a follow-up card${where ? ` (${where})` : ''}:`,
    ...(byKey ? [roundCardsByKeyLine(byKey)] : []), ...cards.map((f, i) => roundCardLine(f, i, findingLocus(repo)))].join('\n');
}

/** What is said of findings counted as filed by their key alone: an earlier card holds the key, maybe not these words. PURE. */
export function roundCardsByKeyLine(count) {
  return `${count} of them count as filed by their key alone (place, lens and kind, from an earlier filing); that card may not carry the wording here.`;
}

/**
 * Card 5471 [A3] — THE CARD DEBT the round rules create, made visible: how many round cards were filed, how many
 * findings they carry, and the share of those cards since resolved (the later fix rate), per rule. PURE: it reads card
 * texts (the caller lists `backlog/`); a card is a round card only by its own `# Review follow-ups (<rule>, …` heading.
 * @param {string[]} cardTexts
 * @returns {{cards: number, findings: number, resolvedCards: number, fixRate: number|null,
 *   byRule: Record<string, {cards: number, findings: number, resolvedCards: number, fixRate: number|null}>}}
 */
export function roundCardsReport(cardTexts = []) {
  const blank = () => ({ cards: 0, findings: 0, resolvedCards: 0, fixRate: null });
  const total = blank();
  const byRule = {};
  const rules = Object.values(ROUND_CARD_RULES).join('|');
  for (const text of Array.isArray(cardTexts) ? cardTexts : []) {
    const m = new RegExp(`^# Review follow-ups \\((${rules}), round [^)]*\\) from \\S+#\\d+$`, 'm').exec(String(text ?? ''));
    if (!m) continue;
    const body = String(text).slice(m.index);
    const findings = (body.match(/^\d+\. /gm) ?? []).length;
    const resolved = /^status:\s*"?resolved\b/m.test(String(text).slice(0, m.index));
    for (const bucket of [total, (byRule[m[1]] ??= blank())]) {
      bucket.cards += 1;
      bucket.findings += findings;
      if (resolved) bucket.resolvedCards += 1;
    }
  }
  for (const bucket of [total, ...Object.values(byRule)]) bucket.fixRate = bucket.cards ? bucket.resolvedCards / bucket.cards : null;
  return { ...total, byRule };
}
