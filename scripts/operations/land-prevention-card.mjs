#!/usr/bin/env node
/**
 * @file scripts/operations/land-prevention-card.mjs
 * @description #4317 — THE DETACHED LANDING JOB for an approval-time prevention card. Spawned by
 *   `we:scripts/review-set-label.mjs#fileApprovalPreventionCard` (detached, unref'd — see
 *   `./detached-dispatch.mjs`), NEVER run inline: that caller runs inside `runApprovalPreventionFiling`,
 *   itself invoked synchronously right after an approval's own label swap + comment have ALREADY landed, so
 *   nothing here may cost or delay that approval — see that file's own docblock for the "can therefore NEVER
 *   cost the approval that already happened" invariant this whole design preserves.
 *
 * THE BUG THIS CLOSES. The prior code shelled `file-item` directly in WHATEVER checkout was reviewing the
 * PR — routinely a read-only daemon clone (`we:scripts/lib/daemon-clone-registry.mjs`), which is never
 * committed to and never pushes. The card it wrote sat there as an untracked `backlog/x*.md` file FOREVER:
 * the daemon rebuild's own dirty check reads `git status --untracked-files=no` BY DESIGN (an untracked
 * sidecar must never block a rebuild — `we:scripts/lib/daemon-rebuild.mjs` line ~415), so nothing ever
 * surfaced or landed it. Live 2026-09-28: 22 such orphans in `wev-review-daemon`, 1 in `wev-control`, dating
 * to PR #2807.
 *
 * WHAT THIS RUNS, IN ORDER — reusing the SAME lane + file-item/verify/open-pr sequence
 * `we:scripts/operations/file-item.mjs`'s own header names as the standard filing sequence, never a second
 * writer:
 *   1. `lane-pool.mjs acquire` — a REAL, writable lane clone (never the daemon clone that spawned this).
 *   2. `run.mjs file-item`, IN that lane — writes the card, exactly as the synchronous path used to.
 *   3. A new card with no lane-local dedupe mentions joins the rolling prevention batch via
 *      `fileIntoBatch`. Admission skips commit/verify/open-pr here: the existing batch seal job publishes
 *      the held draft and makes it ready at the count/window limit. Refusal or error fails closed:
 *      persist to the pending spool, drained before each filing or via --drain-pending. Only an explicit
 *      policy opt-out permits the per-card path.
 *   4. `git add` + `git commit` the one new card file, in the lane.
 *   5. `run.mjs verify --mode=run` — the lane's own gate, run for REAL. This process has no foreground-turn
 *      timeout to respect (unlike a dispatched agent's Bash tool) — `we:scripts/verify-lane.mjs`'s
 *      request/poll dance exists ONLY for that constraint, so a detached background process calls the home
 *      directly through `mode=run` and simply waits.
 *   6. `run.mjs open-pr --mode=label-on-green` — opens the PR, waits for the required check, labels it
 *      `ready-to-merge` on green. The resident drain daemon lands it; this process never merges.
 *   7. `lane-pool.mjs release` — the lane clone itself is no longer needed once its content is pushed to the
 *      `lane/*` ref (`pr-land`, underneath `open-pr`, publishes HEAD there) — releasing frees the pool slot.
 *      R310: before releasing, the lane is left CLEAN on every exit path — the filing's own copies are removed once
 *      durable (PR / batch / spool), and any other card file left (a failed step) is saved first
 *      (`we:scripts/lib/lane-card-salvage.mjs`). A dirty-with-cards released lane starved the pool (75 of 90).
 *
 * EVERY OPERATION CALL (2, 5, 6) RUNS THE ACQUIRED LANE'S OWN `run.mjs`, NEVER THIS SCRIPT'S OWN
 * (codex plan review, 2026-09-28 — a real, live-caught defect in this file's first cut): `file-item`'s IO shell
 * (`scaffold-io.mjs#REPO_ROOT`) and its siblings resolve their own repo root by SCRIPT LOCATION, never by
 * `cwd`. Running THIS script's own `run.mjs` with `cwd: lane` would still have written the card into THIS
 * checkout's `backlog/` — the exact bug this file exists to fix, just one hop further out. See
 * `landPreventionCard`'s `laneRunMjs` below.
 *
 * BEST-EFFORT, LOGGED, NEVER RETRIED FROM HERE. A failure at any step releases the lane (best-effort) and
 * exits non-zero; its narration lands in this process's own log file — the CALLER (`review-set-label.mjs
 * #fileApprovalPreventionCard`) picks that path, via `preventionCardLandingLogPath`, NEVER this file's own
 * default (see that function's own docblock for why: codex plan review, 2026-09-28, found the earlier default
 * — `./detached-dispatch.mjs#deliveryDispatchLogPath`'s in-checkout path — writing into the very daemon clone
 * this whole redesign exists to stop writing into). The `untracked-backlog-card` health smell
 * (`we:scripts/conveyor/health-smells/untracked-backlog-card.mjs`) is the defense-in-depth safety net for the
 * CLASS of failure this file exists to prevent: something writing an untracked backlog card straight into a
 * daemon clone again, by whatever future path.
 *
 * A FAILED JOB RETRACTS ITS OWN MARKER (#4317 advisory review, 2026-09-29). `runApprovalPreventionFiling` posts
 * its head-keyed idempotency marker when this job SPAWNS, not when it LANDS. So the spawner passes
 * `--retract-repo/--retract-pr/--retract-head`, and a job that fails (lane exhaustion, a red gate, a refused PR)
 * posts a retraction for its own head + session ({@link postLandingRetraction}). The next approval on that head
 * then files the guard again instead of losing it.
 *
 * CARD TEXT IS BOUNDED before it is filed ({@link boundLandPreventionCardInput}): reviewer-derived
 * title/digest/scope reach `main` with no human gate (`--mode=label-on-green`), so each field is length-capped,
 * stripped of control characters, and cannot carry an HTML-comment marker.
 *
 * DEDUPE BEFORE FILING (operator go 2026-10-10). Right after the lane is acquired, {@link runCardDedupe} matches each
 * finding of this filing against the OPEN cards (the lane's origin/main `backlog/` plus cards still in open filing PRs)
 * by target file, defect class and claim similarity (`we:scripts/lib/card-dedupe.mjs`). A matched finding becomes an
 * "Also raised by" record for the existing card — created in THIS lane and landed through the SAME commit → verify →
 * open-pr sequence below, or, for a card that is still in an open PR, posted there as a PR comment. Only the unmatched
 * findings are filed; all matched → no new card. Off unless `cards.dedupe` resolves true (policy cascade in that
 * module); any dedupe failure files exactly as before.
 *
 * KNOWN RESIDUAL, FILED — not a silent gap. `we:backlog/xxe5jvs-a-partial-failure-in-the-detached-prevention-
 * card-landing-jo.md`: a marker-post failure racing a second approval can still spawn a DUPLICATE landing job
 * for the same guard (the on-disk idempotency lookup, `findApprovalPreventionCardOnDisk`, no longer sees a card
 * that is still landing in a lane).
 *
 * Usage:
 *   node scripts/operations/land-prevention-card.mjs --title=<t> --kind=<k> --size=<n> --digest=<d> \
 *     --scope=<s> [--parent=<NNN>] --queue=<true|false> --session=<slug>
 *   node scripts/operations/land-prevention-card.mjs --drain-pending
 *   node scripts/operations/land-prevention-card.mjs --fold-open-singles [--json]
 */
import { machinePrTitle, preventionCardTitle } from './machine-pr-title.mjs';
import { isUtf8 } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync, rmSync, readFileSync, existsSync, mkdirSync, readdirSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { stripVTControlCharacters } from 'node:util';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

import { fileIntoBatch, cardIdOf } from './card-batch-file.mjs';
import { cardBatchStateDir } from './card-batch-io.mjs';
import { loadPreventionBatchSettings } from '../lib/card-batch-settings.mjs';
import { formatPreventionBatchCap, loadPreventionBatchCap } from '../lib/card-batch-settings.mjs';
import { cardOnlyEligibility } from '../lib/card-batch-policy.mjs';
import { extractSubmitResult } from './open-pr.mjs';
import {
  buildApprovalPreventionRetraction, APPROVAL_PREVENTION_DIGEST_KEY_SEP, APPROVAL_PREVENTION_KEY_PREFIX,
} from '../lib/approval-prevention-notice.mjs';
import { execFileSyncThrottled } from '../lib/gh-throttle.mjs';
import { CONSTELLATION_REPOS } from '../lib/constellation-repos.mjs';
import {
  loadCardDedupePolicy, formatCardDedupePolicy, planDedupe, readOpenCards, readPrHostedCards, filingSource,
  remainingAfter, parseFilingItems,
} from '../lib/card-dedupe.mjs';
import { rulingCardTitle } from '../lib/locus-prefix-text.mjs';
import { publishAttention } from './needs-you-feed.mjs';
import { outboxAt } from '../lib/follow-up-outbox.mjs';
import { appendEntry } from '../conveyor/learnings-drop.mjs';
import { buildFollowUpQueueEntry } from '../lib/review-loop-policy.mjs';

import { raisedByFile, readRaisedBy, parseRaisedBy, raisedByKey } from '../lib/raised-by.mjs';
import { removeFiledCards, salvageLaneCards } from '../lib/lane-card-salvage.mjs';
import { LEASE_FILENAME } from '../lib/lane-lease.mjs';
import { canonicalAcquireArgs } from '../lib/lane-acquire-origin.mjs';
import { cardQueueFinding, shownPath } from '../lib/card-queue-check.mjs';
import { renderItem, parseSize } from '../backlog/scaffold.mjs';
import { slugFor } from './scaffold.mjs';

const HERE = resolve(fileURLToPath(import.meta.url), '..');
export const REPO_ROOT = resolve(HERE, '..', '..');
// `LANE_POOL_CLI` is deliberately THIS checkout's copy — `lane-pool.mjs` resolves its own pool root from `cwd`
// (never script location), so running it with `cwd: REPO_ROOT` against a real, `origin`-bearing checkout is
// correct even when that checkout is a read-only-by-convention daemon clone. There is NO equivalent
// `RUN_MJS` constant: `file-item`/`verify`/`open-pr` all resolve their OWN repo root by script location
// (`scaffold-io.mjs#REPO_ROOT`, `verify-io.mjs`, …), so every one of those calls below builds the ACQUIRED
// LANE's own `run.mjs` path instead — see `landPreventionCard`'s `laneRunMjs`.
export const LANE_POOL_CLI = join(REPO_ROOT, 'scripts', 'lane-pool.mjs');

/** Refused rather than defaulted: a landing job with no card content or session has nothing to file. */
const REQUIRED_FLAGS = Object.freeze(['title', 'kind', 'size', 'digest', 'scope', 'queue', 'session']);

/**
 * #4317 advisory review (2026-09-29, security + codex-correctness) — the card's title/digest/scope are built from
 * review-finding text (a reviewer's prose, ultimately traceable to a reviewed PR's diff), and this job lands them
 * on `main` with no human gate (`--mode=label-on-green`). So every card this job files is BOUNDED first, here —
 * the one chokepoint every card crosses before it is written: a length cap per field, control characters
 * stripped, and HTML-comment delimiters neutralized so finding text can never forge a durable marker (e.g.
 * `approval-prevention-filed`) in the card or the PR body. Prompt-shaped prose itself cannot be "escaped" — it is
 * still ordinary card text a reader weighs — but it can no longer be unbounded or smuggle invisible markup.
 */
export const CARD_TEXT_CAPS = Object.freeze({ title: 200, scope: 2000, digest: 8000 });

/** Every INVISIBLE or text-reordering character, by Unicode class so the whole family is covered by construction
 *  (#4317 advisory review, 2026-09-29 04:47 — the first cut stripped only C0/DEL): `\p{Cc}` is every control char
 *  (C0, DEL, C1), `\p{Cf}` every format char (bidi embeddings/overrides/isolates, zero-width space/joiners, BOM,
 *  soft hyphen, word joiner), plus the two Unicode line/paragraph separators (`\p{Zl}`/`\p{Zp}`). `\n` and `\t`
 *  are the only exceptions — ordinary card layout. Deliberately broad: it also splits ZWJ emoji sequences and drops
 *  ZWNJ/tag characters, a cosmetic loss accepted for card text that lands on `main` with no human gate. */
const INVISIBLE_CHARS_RE = /(?![\n\t])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

/**
 * PURE. Bound one untrusted card field: strip control, format, bidi and line-separator characters (keeping
 * `\n`/`\t` unless `singleLine`), neutralize `<!--`/`-->`, and cap the length with a visible truncation note.
 * @param {string} text
 * @param {number} max
 * @param {{singleLine?: boolean}} [o]
 * @returns {string}
 */
export function boundCardText(text, max, { singleLine = false, escapeWikiLinks = true } = {}) {
  let s = String(text ?? '')
    // A SPACE, never '': joining the text around a control char could mint a new bare path (`foo\u0007.mjs` →
    // `foo.mjs`) that the #883 locus-prefix write gate would then refuse.
    .replace(INVISIBLE_CHARS_RE, ' ')
    .replace(/<!--/g, '&lt;!--')
    .replace(/-->/g, '--&gt;');
  // Quoted reviewer prose can describe wiki-link syntax; check-standards rejects any `[[…]]` in a card body (#4457).
  // A backslash after each bracket that precedes the same bracket leaves no adjacent pair, and renders as the literal.
  // Body text only: a YAML double-quoted frontmatter value (`scope`) must NOT get it — `\[` is an invalid YAML escape.
  if (escapeWikiLinks) s = s.replace(/\[(?=\[)/g, '[\\').replace(/\](?=\])/g, ']\\');
  if (singleLine) s = s.replace(/[\n\t]+/g, ' ');
  if (s.length <= max) return s;
  const note = ` … [truncated: ${s.length - max} chars over the ${max}-char cap]`;
  return `${s.slice(0, Math.max(0, max - note.length))}${note}`;
}

/** A digest's text and its trailing idempotency-key line. */
function splitKeyLine(value) {
  const digest = String(value ?? '');
  const at = digest.lastIndexOf(APPROVAL_PREVENTION_DIGEST_KEY_SEP);
  // Only a REAL key line (one short token, the builder's own shape) is kept verbatim; anything else is ordinary
  // digest text and is bounded like the rest.
  const tail = at === -1 ? '' : digest.slice(at + APPROVAL_PREVENTION_DIGEST_KEY_SEP.length);
  const isKey = tail.startsWith(APPROVAL_PREVENTION_KEY_PREFIX)
    // Printable ASCII only — the builder's own key is always ASCII, and `\S` would admit bidi/zero-width chars
    // into a line that is kept verbatim, bypassing `boundCardText`. `[`/`]` are excluded too: the builder's key never
    // has them, and a bracketed tail must be escaped as ordinary text (#4457).
    && /^[\x21-\x5a\x5c\x5e-\x7e]{1,300}$/.test(tail.slice(APPROVAL_PREVENTION_KEY_PREFIX.length));
  return isKey ? { body: digest.slice(0, at), keyLine: digest.slice(at) } : { body: digest, keyLine: '' };
}

/**
 * PURE. {@link boundCardText} applied to every reviewer-derived field. The digest's trailing idempotency-key line
 * (`buildApprovalPreventionFilingInput`) is kept verbatim at the end, so truncation never breaks the on-disk
 * idempotency lookup that matches it byte for byte.
 * @template {{title:string, digest:string, scope:string}} T
 * @param {T} input
 * @returns {T}
 */
export function boundLandPreventionCardInput(input) {
  const { body, keyLine } = splitKeyLine(input.digest);
  // Scope is capped by dropping WHOLE entries, never by slicing one mid-path (a sliced entry would be a fake path
  // in the frontmatter `scope:` the conveyor uses to keep lanes apart).
  const scopeEntries = boundCardText(input.scope, Number.MAX_SAFE_INTEGER, { singleLine: true, escapeWikiLinks: false }).split(',');
  let scope = '';
  for (const entry of scopeEntries) {
    const next = scope ? `${scope},${entry}` : entry;
    if (next.length > CARD_TEXT_CAPS.scope) break;
    scope = next;
  }
  return {
    ...input,
    title: boundCardText(input.title, CARD_TEXT_CAPS.title, { singleLine: true }),
    scope,
    digest: `${boundCardText(body, CARD_TEXT_CAPS.digest - keyLine.length)}${keyLine}`,
  };
}

/**
 * PURE. Why the card made from this input would stop the merge queue, or null. The text is never changed to get it
 * through: a mark in place of a value can take a guard's condition or a finding with it. Such a card isn't filed.
 * @param {{title:string, digest:string, scope:string, kind:string, size:string}} input
 * @returns {null|string}
 */
export function queueStopReason({ title, digest, scope, kind, size }) {
  const slug = slugFor(title);
  const text = renderItem({ kind, size: parseSize(size), slug, title, today: '2000-01-01', digest,
    scope: String(scope || '').split(',').map((s) => s.trim()).filter(Boolean) });
  return cardQueueFinding({ path: `backlog/x000000-${slug}.md`, text })?.reason ?? null;
}

const isPrNumber = v => /^[1-9]\d*$/.test(String(v)) && Number.isSafeInteger(Number(v));

/**
 * PURE. `--k=v` argv → the flat flag map this script acts on. Mirrors `deliver-item-run.mjs`'s own parser
 * (`parseDeliverItemRunArgv`) — same shape, same "throw on a missing required flag, by name" contract. The card
 * text comes back already bounded ({@link boundLandPreventionCardInput}). `retract` is set only when all three
 * `--retract-repo/--retract-pr/--retract-head` flags are present (see {@link postLandingRetraction}).
 * @param {string[]} argv
 * @returns {{title:string, kind:string, size:string, digest:string, scope:string, parent:string, queue:string,
 *   session:string, retract:({repo:string, pr:string, headSha:string}|null)}}
 */
export function parseLandPreventionCardArgv(argv = []) {
  const flags = {};
  for (const a of Array.isArray(argv) ? argv : []) {
    if (typeof a !== 'string' || !a.startsWith('--')) continue;
    const eq = a.indexOf('=');
    if (eq === -1) flags[a.slice(2)] = 'true';
    else flags[a.slice(2, eq)] = a.slice(eq + 1);
  }
  if (flags['drain-pending'] === 'true' || flags['fold-open-singles'] === 'true') {
    if (flags['dry-run'] === 'true') throw new TypeError('land-prevention-card: --dry-run is not supported for recovery modes');
    return { drainPending: flags['drain-pending'] === 'true', foldOpenSingles: flags['fold-open-singles'] === 'true',
      json: flags.json === 'true', session: flags.session || `prevention-recovery-${process.pid}` };
  }
  const missing = REQUIRED_FLAGS.filter((name) => !String(flags[name] ?? '').trim());
  if (missing.length) {
    throw new TypeError(
      `land-prevention-card: missing required flag(s) ${missing.map((m) => `--${m}=`).join(', ')} — a card `
      + 'cannot be filed with no content and no session slug',
    );
  }
  if (flags['unfiled-pr'] !== undefined && !isPrNumber(flags['unfiled-pr'])) {
    throw new TypeError('land-prevention-card: --unfiled-pr must be a positive whole number');
  }
  const retractFlags =['retract-repo', 'retract-pr', 'retract-head'].map((k) => String(flags[k] ?? '').trim());
  return boundLandPreventionCardInput({
    ...(flags['dry-run'] === 'true' ? { dryRun: true, root: flags.root ? resolve(flags.root) : REPO_ROOT } : {}),
    title: String(flags.title),
    kind: String(flags.kind),
    size: String(flags.size),
    digest: String(flags.digest),
    scope: String(flags.scope),
    parent: String(flags.parent ?? ''),
    queue: String(flags.queue),
    session: String(flags.session),
    retract: retractFlags.every(Boolean)
      ? { repo: retractFlags[0], pr: retractFlags[1], headSha: retractFlags[2] }
      : null,
    // A caller that reported the card as queued: if this job fails, a person has to hear of it.
    ...(flags['unfiled-repo'] && flags['unfiled-pr']
      ? { unfiled: { repo: flags['unfiled-repo'], pr: Number(flags['unfiled-pr']), head: flags['unfiled-head'] ?? '' } } : {}),
    ...(flags.outbox ? { outbox: String(flags.outbox) } : {}),
    ...(flags['outbox-token'] ? { outboxToken: String(flags['outbox-token']) } : {}),
  });
}

/**
 * PURE. The comment a FAILED landing job posts on the PR whose approval spawned it: the retraction marker for
 * this job's own head + session (`we:scripts/lib/approval-prevention-notice.mjs#buildApprovalPreventionRetraction`)
 * plus a one-line human-readable reason. `''` when the head/session cannot form a valid marker.
 * @param {{headSha:string, session:string, result?:{step?:string, reason?:string}}} o
 * @returns {string}
 */
export function buildLandingRetractionComment({ headSha, session, result } = {}) {
  const marker = buildApprovalPreventionRetraction({ headSha, session });
  if (!marker) return '';
  const why = boundCardText(`${result?.step ?? 'unknown'}: ${result?.reason ?? 'no reason recorded'}`, 300, { singleLine: true });
  return `${marker}\nThe approval-time prevention card for this head did not land (\`${session}\` failed at ${why}). `
    + 'Its filing marker above is retracted, so the next approval on this head files the guard again.';
}

/**
 * Best-effort: post {@link buildLandingRetractionComment} on `repo#pr`. Never throws — a failure is narrated to
 * `write` and the job still exits non-zero with its own reason.
 * @param {{repo:string, pr:string, headSha:string, session:string, result:object}} o
 * @param {{exec?: Function, write?: Function}} [io]
 * @returns {boolean} whether the comment was posted
 */
export function postLandingRetraction({ repo, pr, headSha, session, result }, {
  exec = execFileSyncThrottled,
  write = (line) => process.stderr.write(line),
} = {}) {
  const body = buildLandingRetractionComment({ headSha, session, result });
  if (!body) {
    write(`land-prevention-card: no retraction posted — invalid head/session (${headSha} / ${session})\n`);
    return false;
  }
  try {
    exec('gh', ['pr', 'comment', String(pr), '--repo', String(repo), '--body', body], { encoding: 'utf8', stdio: 'pipe' });
    return true;
  } catch (e) {
    write(`land-prevention-card: retraction comment failed to post on ${repo}#${pr} — ${failureKind(e)}\n`);
    return false;
  }
}

/** Best-effort parse of a `run.mjs <op> --json` invocation's stdout, tolerant of a leading warning line — the
 *  local copy of the same tolerance `review-set-label.mjs` used to need for its own (now-deleted) synchronous
 *  `file-item` call; this file's own `file-item`/`verify`/`open-pr` calls all print the same envelope shape.
 *  `null` on no parseable `{…}`. */
export function parseRunJsonTail(out) {
  const text = String(out ?? '');
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l.trimStart().startsWith('{'));
  if (start === -1) return null;
  try { return JSON.parse(lines.slice(start).join('\n')); } catch { return null; }
}

/** Generous but bounded: this process has no foreground-turn window, but a wedged child must still die
 *  eventually rather than hold a lane and a pool slot forever. Mirrors `verify-io.mjs#verifySpawnTimeoutMs`'s
 *  own reasoning (heavy-admission queueing + the suites themselves can legitimately run long). */
export const ACQUIRE_TIMEOUT_MS = 3 * 60_000;
export const FILE_ITEM_TIMEOUT_MS = 2 * 60_000;
export const VERIFY_TIMEOUT_MS = 70 * 60_000;
export const OPEN_PR_TIMEOUT_MS = 45 * 60_000;
export const AUDIT_TIMEOUT_MS = 70 * 60_000;

/**
 * THE DEDUPE STEP, run in the acquired lane before `file-item`. Returns the plan from
 * `we:scripts/lib/card-dedupe.mjs#planDedupe` (`action` 'off' | 'file' | 'mention' | 'partial'), or `null` when it could
 * not run (no lane backlog to read). Never throws on a lookup miss: an unreadable PR list only means fewer candidates.
 * @param {object} input - the bounded filing input.
 * @param {{lane: string, root?: string, env?: object, write?: Function, readCards?: Function, readPrCards?: Function,
 *   loadPolicy?: Function}} o
 */
export function runCardDedupe(input, {
  lane, root = REPO_ROOT, env = process.env, write = () => {},
  loadPolicy = () => loadCardDedupePolicy({ root, env }),
  readCards = (dir) => readOpenCards(dir),
  readPrCards = (dir) => readPrHostedCards({ exec: (c, a, o) => String(execFileSyncThrottled(c, a, { ...o, stdio: 'pipe' })), cwd: dir }),
} = {}) {
  const policy = loadPolicy();
  write(`land-prevention-card: dedupe policy ${formatCardDedupePolicy(policy)}\n`);
  if (!policy.dedupe) return planDedupe({ input, cards: [], policy });
  if (!existsSync(join(lane, 'backlog'))) return null;
  const cards = [...readCards(lane), ...readPrCards(lane)];
  const plan = planDedupe({ input, cards, policy });
  write(`land-prevention-card: dedupe → ${plan.action} (${plan.matches.length} finding(s) already on open cards, `
    + `${cards.length} open card(s) read)\n`);
  for (const m of plan.matches) {
    write(`  finding ${m.item.n} → #${m.card.id} (${shownPath(m.card.rel)}, score ${m.score.toFixed(2)}, class ${m.item.cls})\n`);
  }
  return plan;
}

/**
 * PURE. The "Also raised by" comment posted on an open filing PR whose (not yet landed) card a finding matched.
 * @param {{lines: string[]}} mention
 */
export function buildPrMentionComment({ card, lines }) {
  return `Dedupe before filing: these findings match \`${shownPath(card.rel)}\` on this PR, so they were recorded here instead of `
    + `filing a new card. Carry them onto the card when it lands.\n\n${lines.join('\n')}\n`;
}

// Without `stdio`, Node copies a child's stderr into this process's log; piped, only the kind of failure gets there.
// With `encoding: 'buffer'` the output comes back as its bytes, not decoded.
export const defaultExec = (cmd, args, opts = {}) => {
  const out = execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, ...opts, stdio: 'pipe' });
  return Buffer.isBuffer(out) ? out : String(out);
};
const errorReason = (error) => String(error?.message || error).split('\n')[0];
/** The job log and the PR get one of these words for a failure, never its text: a reason may carry private values. */
const FAILURE_KINDS = [['missing-text', /no text left/i], ['batch-cap', /batch-cap-/], ['batch-sealed', /batch-sealed/],
  ['lease-held', /lease-held/], ['timeout', /timed? ?out|etimedout/i], ['network', /enotfound|econn|eai_again|network/i],
  ['permission', /permission|denied|forbidden|unauthori[sz]ed/i], ['not-found', /enoent|not found/i],
  ['lane', /\blane\b/i], ['check', /\bgate\b|\bcheck\b|verify|\bred\b/i]];
export const failureKind = reason => FAILURE_KINDS.find(([, words]) => words.test(String(reason?.message ?? reason ?? '')))?.[0] ?? 'unclassified';
/** What is printed for a failure. A card-text reason is printed whole: it is made of fixed words and a line number. */
const saidOf = (step, reason) => step === 'card-text' ? reason : failureKind(reason);
const stepName = step => /^[a-z][a-z-]{0,30}$/.test(step) ? step : 'unknown';
const pendingPreventionDir = () => join(cardBatchStateDir(), 'pending-prevention');

function spoolPrevention(entry, pendingDir) {
  mkdirSync(pendingDir, { recursive: true });
  const filename = encodeURIComponent(entry.cardId);
  const temporary = join(pendingDir, `.${filename}-${process.pid}-${Date.now()}.tmp`);
  try {
    writeFileSync(temporary, JSON.stringify(entry), 'utf8');
    renameSync(temporary, join(pendingDir, `${filename}.json`));
  } finally { rmSync(temporary, { force: true }); }
}

// Restoring the prior working-tree bytes keeps recovery content out of the run's own commit.
async function withRecoveryCard(lane, rel, content, admit) {
  if (!cardOnlyEligibility([{ status: 'A', mode: '100644', path: rel }]).ok) throw new Error('invalid pending card path');
  // A stored card is asked as a new one is, before it is written or admitted; the bytes asked about are written.
  const bytes = Buffer.from(content);
  const stops = cardQueueFinding({ path: rel, text: bytes });
  if (stops) throw Object.assign(new Error(stops.reason), { step: 'card-text' });
  const path = join(lane, rel);
  const previous = existsSync(path) ? readFileSync(path) : null;
  mkdirSync(dirname(path), { recursive: true });
  try {
    writeFileSync(path, bytes);
    return await admit();
  } finally {
    if (previous !== null) writeFileSync(path, previous);
    else rmSync(path, { force: true });
  }
}

/** Best-effort recovery: failed entries remain durable and cannot block the new filing. */
export async function drainPendingPrevention({ lane }, {
  pendingDir = pendingPreventionDir(), exec = defaultExec, batch = fileIntoBatch,
  write = (line) => process.stdout.write(line), batchOptions = {},
  clock = Date.now,
} = {}) {
  const started = clock();
  let admitted = 0, pruned = 0, stopped = null;
  let entries;
  try { entries = readdirSync(pendingDir).filter(name => name.endsWith('.json')).sort(); }
  catch (error) {
    if (error.code !== 'ENOENT') write(`land-prevention-card: pending spool read failed — ${failureKind(error)}\n`);
    return;
  }
  for (const [index, name] of entries.entries()) {
    const path = join(pendingDir, name);
    const shown = (file) => shownPath(file, index + 1);
    try {
      const stored = readFileSync(path);
      // Decoding would put other characters in place of such bytes, and the card asked about would not be the stored one.
      if (!isUtf8(stored)) {
        throw Object.assign(new Error('is not taken: the stored entry holds bytes that are not plain UTF-8 text.'), { step: 'card-text' });
      }
      const entry = JSON.parse(stored.toString('utf8'));
      if (!cardOnlyEligibility([{ status: 'A', mode: '100644', path: entry.rel }]).ok) throw new Error('invalid pending card path');
      if (String(exec('git', ['-C', lane, 'ls-tree', 'origin/main', '--', entry.rel], {})).trim()) {
        rmSync(path);
        pruned += 1;
        write(`land-prevention-card: pending ${shown(name)} (${shown(entry.rel)}) already on main — removed\n`);
        continue;
      }
      if (stopped) continue;
      const result = await withRecoveryCard(lane, entry.rel, entry.content, () => batch({
        laneDir: lane, cardPath: entry.rel, kind: 'prevention', actor: 'mechanical',
        idemKey: entry.idemKey, source: entry.source,
      }, batchOptions));
      if (result.batched) {
        rmSync(path);
        admitted += 1;
        write(`land-prevention-card: batched ${shown(entry.rel)} into ${result.batchRef} (from the pending spool)\n`);
      } else if (result.stopDrain) {
        stopped = /batch-cap-[\w-]+|batch-sealed|lease-held/.exec(result.reason)?.[0] ?? 'slot-refused';
      }
    } catch (error) { write(`land-prevention-card: pending ${shown(name)} retained — ${saidOf(error?.step, errorReason(error))}\n`); }
  }
  write(`land-prevention-card: pending spool drain: admitted=${admitted} pruned=${pruned} retained=${entries.length - admitted - pruned} stopped=${stopped ?? 'none'} ms=${clock() - started}\n`);
}

/** Fold only open, single-added-card prevention heads; their PR metadata remains untouched. */
export async function foldOpenSingles({ lane }, {
  exec = defaultExec, batch = fileIntoBatch, write = (line) => process.stdout.write(line), batchOptions = {},
} = {}) {
  const prs = JSON.parse(exec('gh', ['pr', 'list', '--repo', CONSTELLATION_REPOS.we.slug,
    '--state', 'open', '--limit', '200', '--json', 'number,headRefName,headRefOid,files'], {}));
  const summary = { folded: [], notFolded: [] };
  for (const [index, pr] of prs.filter(pr => /^lane\/.+-prevention-card$/.test(pr.headRefName)).entries()) {
    let reason, step;
    const rel = pr.files?.[0]?.path;
    try {
      if (pr.files?.length !== 1 || !/^backlog\/(?:x[a-z0-9]{6}|\d+)-[^/]+\.md$/.test(rel ?? '')) {
        throw new Error('not exactly one added backlog card');
      }
      if (!/^[a-f0-9]{40}$/.test(pr.headRefOid)) throw new Error('invalid PR head');
      exec('git', ['-C', lane, 'fetch', '--no-tags', '-q', 'origin', pr.headRefOid], {});
      const changes = String(exec('git', ['-C', lane, 'diff', '--name-status', `origin/main...${pr.headRefOid}`], {})).trim();
      if (changes !== `A\t${rel}`) throw new Error('not exactly one added backlog card');
      const content = exec('git', ['-C', lane, 'show', `${pr.headRefOid}:${rel}`], { encoding: 'buffer' });
      const result = await withRecoveryCard(lane, rel, content, () => batch({
        laneDir: lane, cardPath: rel, kind: 'prevention', actor: 'mechanical', idemKey: `prevention:${cardIdOf(rel)}`,
        source: { repo: CONSTELLATION_REPOS.we.slug, pr: pr.number, head: pr.headRefOid, note: `folded from #${pr.number}` },
      }, batchOptions));
      if (result.batched) {
        summary.folded.push(pr.number);
        write(`land-prevention-card: folded #${pr.number} ${shownPath(rel, index + 1)} into ${result.batchRef}\n`);
        continue;
      }
      reason = result.reason;
    } catch (error) { step = error?.step; reason = errorReason(error); }
    // The `--json` output carries what the log line does, never a reason that can quote command text.
    summary.notFolded.push({ pr: pr.number, reason: saidOf(step, reason) });
    write(`land-prevention-card: not folded #${pr.number} — ${saidOf(step, reason)}\n`);
  }
  return summary;
}

/**
 * THE ORCHESTRATION, INJECTABLE FOR TESTS. `exec` has the SAME `(cmd, args, opts) => string` shape as
 * `execFileSync` (throttled or not) elsewhere in this repo — a test hands it a scripted stub, never a real
 * subprocess. `write` is where narration goes (real stdout in production, captured in a test). `mkTmp`/
 * `writeFile`/`rmTmp` are the fs calls this function makes directly (ONE scratch dir for the commit message +
 * PR body, removed on every exit path), also injectable so a test can stub the filesystem (or, for the
 * cleanup proof, hand in a real scratch dir and assert it is gone).
 *
 * RETURNS a structured outcome for every step this function can itself name a reason for (acquire refused,
 * file-item refused, the gate red, the PR refused) rather than throwing — the CLI wrapper below still exits
 * non-zero for any `ok:false`, but a caller (a test, or a future richer caller) gets a shape it can act on.
 *
 * THE LANE IS ALWAYS RELEASED, on every exit path once one was acquired — best-effort (a release failure is
 * narrated, never thrown), because a landing job that leaks its lane on a downstream failure would slowly
 * starve the pool for every OTHER item. The ENTIRE post-acquire sequence (codex plan review, 2026-09-28) runs
 * under one enclosing try/catch, not just the steps that already had their own — an unexpected throw (a full
 * disk during the PR-body write, say) must still release the lane and return a clean failure, never leak or
 * propagate an unhandled rejection out of this async function. The release and the scratch-dir cleanup both run
 * in this function's ONE `finally` (#4317 advisory review, 2026-09-29), so no early return added later can skip
 * them — one plain sequential `try/catch/finally`, no helper layers or callbacks to trace.
 *
 * @param {{title:string,kind:string,size:string,digest:string,scope:string,parent:string,queue:string,
 *   session:string}} input
 * @returns {Promise<{ok:boolean, step:string, num:(number|string|null), rel:(string|null), pr:(number|null),
 *   url:(string|null), reason:(string|null)}>}
 */
export async function landPreventionCard(input, {
  exec = defaultExec,
  auditExec = exec,
  pendingDir = pendingPreventionDir(),
  write = (line) => process.stdout.write(line),
  mkTmp = () => mkdtempSync(join(tmpdir(), 'land-prevention-card-')),
  writeFile = writeFileSync,
  readFile = (p) => readFileSync(p, 'utf8'),
  rmTmp = (dir) => rmSync(dir, { recursive: true, force: true }),
  dedupe = runCardDedupe,
  batch = fileIntoBatch,
  loadPreventionBatchSettings: loadBatchSettings = loadPreventionBatchSettings,
  loadPreventionBatchCap: loadCapSettings = loadPreventionBatchCap,
  sleep: wait = sleep,
  removeCards = removeFiledCards,
  salvageCards = salvageLaneCards,
} = {}) {
  // ONE scratch dir per run, created lazily and removed on every exit path (#4317 advisory review, 2026-09-29 —
  // the first cut made a fresh `mkdtempSync` dir for each file and never removed either, leaking two per filing).
  let scratch = null;
  const scratchFile = (name) => join(scratch ??= mkTmp(), name);
  let laneNum = null; // set once acquired; the `finally` releases it on every exit path
  // R310 — the `finally` also leaves the lane CLEAN before releasing it. `durable` is set only on an exit whose cards
  // are safe elsewhere (pushed in a PR, admitted to a batch, spooled); then the lane's copies are just removed. On
  // every other exit (a failed step, a timeout, a throw) whatever card files are left are SAVED first, then removed.
  let laneDir = null;
  let laneHolder = null;
  // The acquisition's minted holder distinguishes reacquisitions even within the same session.
  // Read afresh at every cleanup mutation; missing or unreadable evidence never authorizes cleanup.
  const isLeaseCurrent = () => {
    if (!laneDir || !laneHolder) return false;
    try {
      const lease = JSON.parse(readFileSync(join(laneDir, '.git', LEASE_FILENAME), 'utf8'));
      return lease?.holder === laneHolder && lease?.session === input.session;
    } catch { return false; }
  };
  const handedOn = new Map(); // card path → the exact text admitted to the batch or spooled
  let durable = false;
  const fail = (step, reason, extra = {}) => {
    write(`land-prevention-card: FAILED at ${step} — ${saidOf(step, reason)}\n`);
    return { ok: false, step, num: extra.num ?? null, rel: extra.rel ?? null, pr: extra.pr ?? null, url: extra.url ?? null, reason };
  };
  // EVERYTHING runs under ONE enclosing try/catch/finally — the #4317-review fix for the "PR-body prep throws and
  // leaks the lane" gap: `mkTmp()`/`writeFile()` (and any other step that is not its own already-labelled failure
  // mode below) must still release the lane and return a clean failure, never propagate an unhandled rejection.
  try {
    if (input.dryRun && (input.drainPending || input.foldOpenSingles)) {
      return fail('dry-run', '--dry-run is not supported for recovery modes');
    }
    if (input.dryRun) {
      const root = input.root || REPO_ROOT;
      const plan = dedupe(input, { lane: root, write });
      if (!plan) return fail('dry-run', 'no backlog directory to read');
      const creates = [];
      const comments = [];
      for (const m of plan.mentions) {
        if (m.card.host !== 'main') { comments.push(m.card.host.pr); continue; }
        const known = new Set(readRaisedBy(m.card.id, root).map(raisedByKey));
        for (const line of m.lines) {
          if (!known.has(raisedByKey(parseRaisedBy(line)[0]))) creates.push(raisedByFile(m.card.id, line).path);
        }
      }
      // A new card's hash path is minted by file-item, so refuse an inexact preview.
      if (plan.remaining) return fail('dry-run', 'unmatched findings require file-item; exact new card path is not yet allocated');
      const result = { ok: true, step: 'dry-run', creates: [...new Set(creates)], modifies: [], comments };
      write(`${JSON.stringify(result, null, 2)}\n`);
      return result;
    }
    const generic = /^File the prevention guard\(s\) owed by (\S+)#(\d+)'s/i.exec(input.title ?? '');
    if (generic) input = { ...input, title: preventionCardTitle({ repo: generic[1], pr: generic[2], digest: input.digest }) };
    // Before anything is written or published: the card, its raised-by lines, and the commit and PR text.
    const stops = queueStopReason(input);
    if (stops) return fail('card-text', stops);
    let acquired;
    try {
      write(`land-prevention-card: acquiring a lane (session ${input.session})…\n`);
      acquired = parseRunJsonTail(exec('node', [
        LANE_POOL_CLI, 'acquire', '--purpose=prevention-card', `--session=${input.session}`, ...canonicalAcquireArgs({ repoRoot: REPO_ROOT }), '--wait-ms=120000', '--json',
      ], { cwd: REPO_ROOT, timeout: ACQUIRE_TIMEOUT_MS }));
    } catch (e) {
      return fail('acquire', String(e?.message || e).split('\n')[0]);
    }
    const lane = acquired?.path ?? null;
    laneNum = acquired?.lane ?? null;
    laneDir = lane;
    laneHolder = typeof acquired?.holder === 'string' && acquired.holder ? acquired.holder : null;
    if (!lane) return fail('acquire', 'lane-pool acquire produced no usable lane path');
    // THE #4317-REVIEW FIX (codex plan review, 2026-09-28): every operation from here on must run the ACQUIRED
    // LANE's OWN `run.mjs`, never a `run.mjs` resolved from wherever THIS script itself lives (the checkout that
    // spawned this job, e.g. a daemon clone). `scaffold-io.mjs#REPO_ROOT` (and its siblings) resolve their own
    // repo root by SCRIPT LOCATION, not by `cwd` — so running the CALLER's `run.mjs` with `cwd: lane` would still
    // have written the card into the CALLER's own `backlog/`, the exact bug this whole file exists to fix, just
    // one hop further out. A real delivery agent avoids this by `cd $LANE` + a RELATIVE `scripts/...` path; this
    // does the equivalent by building the lane's own absolute path explicitly.
    const laneRunMjs = join(lane, 'scripts', 'operations', 'run.mjs');
    let batchCap;
    try {
      const resolved = loadCapSettings();
      write(`${formatPreventionBatchCap(resolved)}\n`);
      batchCap = { maxOpenPrs: resolved.batchMaxOpenPrs === 'off' ? null : resolved.batchMaxOpenPrs,
        maxPerDay: resolved.batchMaxPerDay === 'off' ? null : resolved.batchMaxPerDay };
    } catch (error) {
      write(`land-prevention-card: batch-cap-unknown — ${failureKind(error)}\n`);
      batchCap = {}; // Invalid bounds hold new openings while allowing pushed recovery, joins and dedupes.
    }
    await drainPendingPrevention({ lane }, { pendingDir, exec, batch, write, batchOptions: { batchCap } });
    if (input.foldOpenSingles) {
      const summary = await foldOpenSingles({ lane }, { exec, batch, write, batchOptions: { batchCap } });
      return { ok: true, step: 'folded', ...summary };
    }
    if (input.drainPending) return { ok: true, step: 'drained', pr: null };


    // DEDUPE BEFORE FILING. A failure here never blocks the filing: it files exactly as before.
    let plan = null;
    try {
      plan = dedupe(input, { lane, write });
    } catch (e) {
      write(`land-prevention-card: dedupe failed, filing as before — ${failureKind(e)}\n`);
    }
    const mentioned = []; // mentions appended to a card in THIS lane (landed by the PR below)
    const recorded = []; // every match now written somewhere (this lane, an open PR, or already on the card)
    if (plan && (plan.action === 'mention' || plan.action === 'partial')) {
      for (const m of plan.mentions) {
        const asMatches = m.items.map((item) => ({ item, card: m.card }));
        if (m.card.host === 'main') {
          const path = join(lane, m.card.rel);
          const text = readFileSafe(readFile, path);
          // Re-checked at write time on the lane's own copy: a claimed (active) or closed card is never touched.
          if (!/^status:[ \t]*"?open"?[ \t]*$/m.test(text)) {
            write(`land-prevention-card: ${shownPath(m.card.rel)} is no longer open — filing its finding(s) instead\n`);
            continue;
          }
          const known = new Set(readRaisedBy(m.card.id, lane, { body: text }).map(raisedByKey));
          const paths = [];
          for (const line of m.lines) {
            const key = raisedByKey(parseRaisedBy(line)[0]);
            if (known.has(key)) continue;
            const file = raisedByFile(m.card.id, line);
            const path = join(lane, file.path);
            mkdirSync(resolve(path, '..'), { recursive: true });
            writeFile(path, file.content, 'utf8');
            exec('git', ['-C', lane, 'add', '--', file.path], {});
            paths.push(file.path);
            known.add(key);
          }
          if (paths.length) mentioned.push({ ...m, paths });
          recorded.push(...asMatches);
        } else if (m.card.host?.pr) {
          try {
            exec('gh', ['pr', 'comment', String(m.card.host.pr), '--repo', CONSTELLATION_REPOS.we.slug, '--body', buildPrMentionComment(m)], { cwd: lane });
            recorded.push(...asMatches);
          } catch (e) {
            write(`land-prevention-card: mention comment on PR #${m.card.host.pr} failed, filing instead — ${failureKind(e)}\n`);
          }
        }
      }
    }
    // A match whose mention could not be recorded anywhere is filed after all — never dropped.
    const filingInput = !plan || !recorded.length ? input : remainingAfter(input, recorded);

    let num = null;
    let rel = null;
    if (filingInput) {
      write(`land-prevention-card: filing the card in ${lane}…\n`);
      const fileArgv = [
        laneRunMjs, 'file-item', `--title=${retitle(filingInput, input)}`, `--kind=${filingInput.kind}`, `--size=${filingInput.size}`,
        `--digest=${filingInput.digest}`, `--scope=${filingInput.scope}`,
        ...(filingInput.parent ? [`--parent=${filingInput.parent}`] : []),
        `--queue=${filingInput.queue}`, '--json',
      ];
      let filed;
      try {
        filed = parseRunJsonTail(exec('node', fileArgv, { cwd: lane, timeout: FILE_ITEM_TIMEOUT_MS }));
      } catch (e) {
        filed = parseRunJsonTail(e?.stdout);
        if (!filed) return fail('file-item', String(e?.message || e).split('\n')[0]);
      }
      num = filed?.verdict?.num ?? null;
      rel = filed?.verdict?.rel ?? null;
      if (!rel) return fail('file-item', filed?.error || 'file-item produced no card path', { num });
      // `rel` is the PLANNED path: a refused write still reports it. Live 2026-12-23: the locus-prefix gate refused
      // the card, and the job read a file that was never written.
      if ((filed.stopped === 'effect-halted' || filed.error) && !readFileSafe(readFile, join(lane, rel))) {
        return fail('file-item', filed.error || `file-item halted before ${rel} was written`, { num, rel });
      }
    } else if (!mentioned.length) {
      // Every finding is already recorded (on an open PR's card, or verbatim on the card from a retried filing).
      write('land-prevention-card: every finding is already on an open card — nothing to file or land\n');
      durable = true;
      return { ok: true, step: 'mentioned', num: null, rel: null, pr: null, url: null, reason: null, mentions: recorded.length };
    }

    const filingPaths = [...new Set([rel, ...mentioned.flatMap(m => m.paths)].filter(Boolean))];
    const outcomes = [];
    // Resolve every member identity BEFORE any admission, so an unidentifiable path can never leave a half-admitted filing.
    const memberIds = filingPaths.map(cardPath => [cardPath, cardIdOf(cardPath) ?? (cardPath === rel ? (num ?? input.session) : null)]);
    const unidentified = memberIds.find(([, id]) => !id);
    if (unidentified) return fail('batch', `invalid collector member: ${unidentified[0]}`, { num, rel });
    for (const [cardPath, cardId] of memberIds) {
      const idemKey = `prevention:${cardId}`;
      const source = { repo: CONSTELLATION_REPOS.we.slug, pr: input.retract?.pr ?? null, head: input.retract?.headSha ?? null,
        note: input.retract?.repo ? `${input.title} (from ${input.retract.repo}#${input.retract.pr})` : input.title };
      let result;
      const text = readFileSafe(readFile, join(lane, cardPath));
      try {
        const preventionSettings = loadBatchSettings();
        const retries = Math.ceil(preventionSettings.batchLeaseWaitMinutes * 60 / 30);
        result = await batch({ laneDir: lane, cardPath, kind: 'prevention', actor: 'mechanical', idemKey, source },
          { preventionSettings, batchCap, retries, pause: () => wait(30_000) });
      } catch (error) { result = { batched: false, reason: `admission failed: ${errorReason(error)}` }; }
      // Said before anything below can throw, so the reason is never lost with a crash.
      if (!result?.batched && result?.disabled !== true) {
        write(`land-prevention-card: admission of ${shownPath(cardPath)} refused — ${failureKind(result?.reason)}\n`);
      }
      outcomes.push({ cardId, cardPath, idemKey, source, result, text });
    }
    // Only an explicit opt-out for every member takes the ordinary PR path. Once any
    // member reaches the collector, retain all outstanding files there, even if a
    // later settings read disables admission. Never publish a partially admitted filing.
    if (outcomes.some(({ result }) => result?.batched || result?.disabled !== true)) {
      let heldReason = null;
      let batchRef = null;
      const lost = []; // members with no text to spool; the others are still handled
      for (const { cardId, cardPath, idemKey, source, result, text } of outcomes) {
        if (result?.batched) {
          batchRef = result.batchRef;
          if (!result.deduped) handedOn.set(cardPath, text);
          write(`land-prevention-card: batched ${shownPath(cardPath)} into ${batchRef}\n`);
          continue;
        }
        const reason = result?.reason ?? 'admission returned no result';
        // The text read before the admission; the file may be gone by now. Never spool an empty card.
        const content = text || readFileSafe(readFile, join(lane, cardPath));
        if (!content) {
          lost.push(`${cardPath} (${reason})`);
          continue;
        }
        spoolPrevention({ cardId, rel: cardPath, content, idemKey, source, num,
          title: input.title, spooledAt: new Date().toISOString(), reason }, pendingDir);
        handedOn.set(cardPath, content);
        heldReason ??= reason;
        write(`land-prevention-card: held ${shownPath(cardPath)} for the next batch window — ${failureKind(reason)}\n`);
      }
      // Every member is admitted or spooled above; `handedOn` holds the exact text of each. A `deduped` admission
      // matched an existing member by identity only, never by bytes, so its lane copy is left to the salvage pass.
      durable = true;
      if (lost.length) return fail('batch', `no text left for ${lost.join('; ')}: not admitted and not spooled`, { num, rel });
      return { ok: true, step: heldReason === null ? 'batched' : 'held', num, rel, pr: null, url: null,
        reason: heldReason, ...(batchRef ? { batchRef } : {}), ...(recorded.length ? { mentions: recorded.length } : {}) };
    }

    write(`land-prevention-card: committing ${[rel, ...mentioned.flatMap((m) => m.paths)].filter(Boolean).map((file, index) => shownPath(file, index + 1)).join(', ')}…\n`);
    try {
      if (rel) exec('git', ['-C', lane, 'add', '--', rel], {});
      const msgPath = scratchFile('commit-msg.txt');
      const item = rel
        ? (num ?? /^(x[0-9a-z]{6})-/.exec(basename(rel))?.[1] ?? '?')
        : mentioned[0].card.id;
      const subject = rel
        // This card is being created now and cannot exist on origin/main yet.
        ? machinePrTitle({ item, kind: 'prevention', card: { title: input.title, raw: input.digest } })
        : machinePrTitle({ item, kind: 'prevention', card: { title: mentionTitle(input, mentioned[0].items[0]) } });
      writeFile(msgPath, `${subject}\n\n`
        + 'Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>\n', 'utf8');
      exec('git', ['-C', lane, 'commit', '-F', msgPath], {});
    } catch (e) {
      return fail('commit', String(e?.message || e).split('\n')[0], { num, rel });
    }

    write('land-prevention-card: running the gate…\n');
    let verified;
    try {
      verified = parseRunJsonTail(exec('node', [laneRunMjs, 'verify', `--checkout=${lane}`, '--mode=run', '--json'], { cwd: lane, timeout: VERIFY_TIMEOUT_MS }));
    } catch (e) {
      verified = parseRunJsonTail(e?.stdout);
    }
    if (!verified?.verdict?.ok) {
      return fail('verify', `gate not green: ${JSON.stringify(verified?.verdict?.blocking ?? verified?.error ?? 'unrun')}`, { num, rel });
    }

    // Always audit this committed head; a carried audit or operator waiver is not a substitute.
    write('land-prevention-card: auditing the card commit…\n');
    const auditFailure = (detail) => fail('codex-audit',
      `${stripVTControlCharacters(String(detail)).replace(/[\x00-\x1f\x7f-\x9f]/g, ' ')}; retry the canonical audit or request human review of the full diff`,
      { num, rel });
    try {
      const head = String(auditExec('git', ['-C', lane, 'rev-parse', 'HEAD'], {
        cwd: lane, timeout: ACQUIRE_TIMEOUT_MS,
      })).trim();
      if (!/^[a-f0-9]{40}$/i.test(head)) return auditFailure('cannot resolve the committed card head');
      let audited;
      try {
        audited = parseRunJsonTail(auditExec('node', [
          laneRunMjs, 'codex-audit', '--base=origin/main', `--head=${head}`, '--json',
        ], { cwd: lane, timeout: AUDIT_TIMEOUT_MS }));
      } catch (error) {
        const refused = parseRunJsonTail(error?.stdout)?.verdict;
        return auditFailure([refused?.stdout, refused?.stderr, error?.stderr, error?.message]
          .filter(Boolean).join('\n') || 'audit failed');
      }
      const verdict = audited?.verdict;
      const lines = typeof verdict?.stdout === 'string' ? verdict.stdout.trim().split(/\r?\n/) : [];
      if (verdict?.ok !== true || verdict.code !== 0 || lines[0] !== 'NOT WEAKENED'
        || lines.slice(1).some(line => line.trim() === 'WEAKENED')) {
        // stderr carries log lines only (e.g. "audit scope: ..."); it never decides admission.
        return auditFailure([verdict?.stdout, verdict?.stderr, audited?.error]
          .filter(Boolean).join('\n') || 'missing or incomplete canonical audit result');
      }
    } catch (error) {
      return auditFailure(error?.message || error);
    }

    write('land-prevention-card: opening the PR…\n');
    const bodyPath = scratchFile('pr-body.md');
    const mentionNote = mentioned.length
      ? `\n\nDedupe before filing: ${mentioned.length} existing open card(s) got independent raised-by files instead of a new card: `
        + `${mentioned.map((m) => `\`${shownPath(m.card.rel)}\``).join(', ')}.\n`
      : '';
    writeFile(bodyPath, `Mechanically filed by the approval-time prevention filer (#4317).${mentionNote}\n\n${input.digest}\n`, 'utf8');
    const ref = preventionCardRef({ num, rel, session: input.session });
    let opened;
    try {
      opened = parseRunJsonTail(exec('node', [
        laneRunMjs, 'open-pr', `--ref=${ref}`, '--base=main', `--bodyFile=${bodyPath}`,
        '--mode=label-on-green', '--requireVerified=true', '--json',
      ], { cwd: lane, timeout: OPEN_PR_TIMEOUT_MS }));
    } catch (e) {
      opened = parseRunJsonTail(e?.stdout);
      if (!opened) return fail('open-pr', String(e?.message || e).split('\n')[0], { num, rel });
    }
    const submit = extractSubmitResult(opened || {});
    if (submit?.outcome !== 'opened') {
      return fail('open-pr', submit?.reason ?? 'PR was not opened', { num, rel, pr: submit?.pr, url: submit?.url });
    }
    try {
      exec('gh', ['pr', 'edit', String(submit.pr), '--repo', CONSTELLATION_REPOS.we.slug, '--add-label', 'review:pending'], { cwd: lane });
    } catch (error) { write(`land-prevention-card: review:pending label failed (non-fatal) — ${failureKind(error)}\n`); }
    write(`land-prevention-card: landed — PR #${submit.pr} (${submit.url})\n`);
    durable = true;
    return {
      ok: true, step: 'done', num, rel, pr: submit.pr ?? null, url: submit.url ?? null, reason: null,
      ...(recorded.length ? { mentions: recorded.length } : {}),
    };
  } catch (e) {
    return fail('unexpected', String(e?.message || e));
  } finally {
    if (laneDir) {
      try {
        const removed = durable ? removeCards({ dir: laneDir, expected: handedOn, isLeaseCurrent }) : [];
        if (removed.length) write(`land-prevention-card: removed ${removed.length} filed card copy(ies) from the lane — ${removed.join(', ')}\n`);
        const saved = salvageCards({ dir: laneDir, lane: laneNum ?? 0, isLeaseCurrent, reason: `land-prevention-card ${input.session}: card files left after ${durable ? 'a landed' : 'an unlanded'} filing` });
        if (saved.status === 'salvaged') write(`land-prevention-card: saved ${saved.removed.length} card file(s) to ${saved.outDir}, lane cleaned — ${saved.removed.join(', ')}\n`);
        else if (saved.status === 'failed') write(`land-prevention-card: lane card salvage FAILED (lane-pool release retries it) — ${failureKind(saved.reason)}\n`);
        else if (saved.status === 'unknown') write(`land-prevention-card: lane card salvage skipped (status unreadable; lane-pool release retries it) — ${failureKind(saved.reason)}\n`);
        else if (saved.status === 'mixed') write(`land-prevention-card: lane holds non-card changes too; card files left for release to judge — ${saved.other.map((file, index) => shownPath(file, index + 1)).join(', ')}\n`);
      } catch (e) { write(`land-prevention-card: lane cleanup failed (non-fatal; lane-pool release retries it) — ${failureKind(e)}\n`); }
    }
    if (laneNum != null && laneHolder) {
      try {
        // Assert only this acquisition's holder; the ambient ownerSession fallback cannot prove it.
        exec('node', [LANE_POOL_CLI, 'release', `--lane=${laneNum}`, `--session=${laneHolder}`], {
          cwd: REPO_ROOT, timeout: ACQUIRE_TIMEOUT_MS, env: { ...process.env, CLAUDE_CODE_SESSION_ID: '' },
        });
      } catch (e) {
        write(`land-prevention-card: lane-${laneNum} release failed (non-fatal, will age out on its own TTL) — ${failureKind(e)}\n`);
      }
    } else if (laneNum != null) {
      write(`land-prevention-card: lane-${laneNum} release skipped (acquire returned no holder proof; lease will age out)\n`);
    }
    if (scratch) {
      try { rmTmp(scratch); } catch (e) { write(`land-prevention-card: scratch cleanup failed (non-fatal) — ${failureKind(e)}\n`); }
    }
  }
}

const readFileSafe = (read, path) => { try { return read(path); } catch { return ''; } };

/**
 * PURE. The title the (possibly reduced) filing is filed under: a descriptive "Prevention — <first finding> (from …)"
 * title is rebuilt from the reduced digest, so it names a finding the new card still carries.
 */
export function retitle(filingInput, original) {
  if (filingInput === original) return original.title;
  // An operator ruling card (`we:<file>:<line> <finding> [(+N more)] (<repo>#<pr>)`, built by `buildRulingCardInput`): rebuild
  // it from the REDUCED digest's first finding, so a partial dedupe never keeps the title of a finding it dropped.
  const ruling = /^we:\S.* \(([^\s()#]+)#(\d+)\)$/.exec(original.title);
  if (ruling) {
    const items = parseFilingItems(filingInput.digest);
    if (!items.length) return original.title;
    // Take file/line from the RAW digest anchor (`we:<file>[:<line>]`), not the parsed item: parseFilingItems nulls any path
    // outside its plain-name charset (`(g)`, `[id]`, `+page.ts`), which the original title keeps as written.
    const anchor = /^\s*\d+\.\s+`([^`\n]+)`/.exec(items[0].raw)?.[1] ?? '';
    const [, file, line] = /^(?:we:)?(.*?)(?::(\d+))?$/.exec(anchor);
    return rulingCardTitle({ file: file === '(no file cited)' ? '' : file, line: line ?? null, claim: items[0].claim, more: items.length - 1, tag: ruling[1], pr: ruling[2] });
  }
  const m = /^Prevention — .+ \(from (\S+)#(\d+) review\)$/.exec(original.title);
  if (!m) return original.title;
  try { return preventionCardTitle({ repo: m[1], pr: m[2], digest: filingInput.digest }); } catch { return original.title; }
}

/** PURE. The machine title of a mention-only change: the first mentioned finding, from its source PR. */
export function mentionTitle(input, item) {
  const src = filingSource(input) ?? { repo: 'unknown', pr: 0 };
  return `Prevention — also raised: ${item?.claim ?? 'a finding already on this card'} (from ${src.repo}#${src.pr} review)`;
}

/**
 * PURE. The `lane/*` ref a filed card's PR opens on — unique per card (#4317 advisory review, 2026-09-29 04:47:
 * the first cut fell back to ONE shared `lane/x-prevention-card` for every unnumbered card, so two in-flight
 * hash-id cards collided on the same branch). Uses the card's `num` when it has one, else the hash id that
 * leads the card's own filename (`backlog/<id>-<slug>.md`), else the job's own unique session slug.
 * @param {{num:(number|string|null), rel:(string|null), session:string}} o
 * @returns {string}
 */
export function preventionCardRef({ num, rel, session }) {
  if (num != null && String(num).trim()) return `lane/${String(num).trim()}-prevention-card`;
  // The backlog's own provisional hash-id shape (`x` + 6, as `check-backlog-item.mjs` reads it) — never a looser
  // pattern that a plain slug word (`file-the-…`) could also match and so collide again.
  const id = /^(x[0-9a-z]{6})-/.exec(basename(String(rel ?? '')))?.[1];
  if (id) return `lane/${id}-prevention-card`;
  return `lane/${session}`;
}

/**
 * THE CLI, AS A FUNCTION — same reason `we:scripts/operations/deliver-item-run.mjs#runDeliverItemCli` is
 * extracted: the argv parse, the exit-code mapping and the failure text are all reachable from a test with no
 * subprocess. Exit 0 iff `landPreventionCard` reports `ok:true`; every named failure (a bad argv, a refused
 * acquire, a red gate, a refused PR) is exit 1 with the reason on stderr — this process's own log file is the
 * durable record (see the file header), there is no caller polling it.
 * @param {string[]} argv
 * @param {{land?: Function, write?: Function, writeErr?: Function}} [io]
 * @returns {Promise<{code:number, result:object|null}>}
 */
export async function runLandPreventionCardCli(argv = [], {
  land = landPreventionCard,
  write = (line) => process.stdout.write(line),
  writeErr = (line) => process.stderr.write(line),
  retract = (r) => postLandingRetraction(r, { write: writeErr }),
  publishNeedsYou = publishAttention,
  appendLearning = appendEntry,
  ...deps
} = {}) {
  // The findings of an accept that was told "queued": no card came, so they go to the learnings pool and a person is asked.
  const reportUnfiled = ({ unfiled, session, digest, step }) => {
    let pooled = true;
    // An error's text may hold a value: only its class is printed.
    const errorClass = e => e?.constructor?.name ?? typeof e;
    try {
      appendLearning(buildFollowUpQueueEntry({ repo: unfiled.repo, pr: unfiled.pr, runId: session, digest: digest ?? '' }), { session });
    } catch (e) {
      pooled = false;
      writeErr(`land-prevention-card: pooling the unfiled findings failed — ${errorClass(e)}\n`);
    }
    try {
      publishNeedsYou({ ...unfiled, kind:'follow-up-findings-unfiled', title: '',
        reason: `accepted, but the follow-up card job (${session}) failed at ${step}; the findings are in the PR comment${pooled ? ' and the learnings pool' : ''}` });
    } catch (e) {
      writeErr(`land-prevention-card: needs-you for the unfiled findings failed — ${errorClass(e)}\n`);
    }
  };
  let input;
  try {
    input = parseLandPreventionCardArgv(argv);
  } catch (e) {
    writeErr(`error: ${String(e?.message ?? e)}\n`);
    const list = Array.isArray(argv) ? argv.map(String) : [];
    // `--name=value` or `--name value`; a bare `--name` is 'true', as the parser reads it.
    const flag = name => {
      const i = list.findIndex(a => a === `--${name}` || a.startsWith(`--${name}=`));
      if (i < 0) return '';
      if (list[i] !== `--${name}`) return list[i].slice(name.length + 3);
      return list[i + 1] === undefined || list[i + 1].startsWith('--') ? 'true' : list[i + 1];
    };
    if (flag('unfiled-repo') && isPrNumber(flag('unfiled-pr')) &&['', 'false'].includes(flag('dry-run'))) {
      reportUnfiled({ unfiled: { repo: flag('unfiled-repo'), pr: Number(flag('unfiled-pr')), head: flag('unfiled-head') },
        session: flag('session') || 'prevention-card', digest: flag('digest'), step: 'reading its arguments' });
    }
    return { code: 1, result: null };
  }
  write(`land-prevention-card: starting (session ${input.session}) — pid ${process.pid}\n`);
  // The record of this filing is claimed by this job while it runs. A job that cannot take the claim it was started for
  // files nothing; a record that cannot be written is left as it is, and a later start of the review loop goes on.
  const record = !input.dryRun && input.outbox ? outboxAt(input.outbox) : null;
  const settle = (fn) => {
    if (!record) return;
    try { fn(record.outbox, record.key); } catch (e) { writeErr(`land-prevention-card: follow-up record not updated — ${failureKind(e)}\n`); }
  };
  const token = input.outboxToken;
  // A record path that was given and cannot be read as one is no claim either.
  let claimed = input.dryRun || !input.outbox;
  settle((outbox, key) => { claimed = outbox.adopt(key, token); });
  if (!claimed) {
    writeErr('land-prevention-card: the follow-up record is not claimed for this job — nothing filed\n');
    return { code: 1, result: null };
  }
  let result;
  try { result = await land(input, { ...deps, write }); }
  catch {
    // A card or PR may exist: no further try, a person is told.
    settle((outbox, key) => outbox.release(key, 'unclassified', { token, spent: true }));
    // A rejected call may already have made a card or PR. Report the loss without retracting
    // the filing marker and authorizing a duplicate. Do not print the exception's values.
    result = { ok: false, step: 'landing', reason: 'landing call threw; inspect the job before retrying' };
    writeErr(`land-prevention-card: did not land — ${result.reason}\n`);
    if (!input.dryRun && input.unfiled) {
      reportUnfiled({ unfiled: input.unfiled, session: input.session, digest: input.digest, step: result.step });
    }
    return { code: 1, result };
  }
  // Only a card that is durably there removes the record.
  settle((outbox, key) => (result.ok ? outbox.carded(key, { num: result.num ?? null, path: result.rel ?? null })
    : outbox.release(key, failureKind(result.reason), { token, spent: result.pr != null || result.url != null })));
  if (!result.ok) {
    writeErr(`land-prevention-card: did not land — ${stepName(result.step)}: ${saidOf(result.step, result.reason)}\n`);
    // The approval that spawned this job already posted its filing marker; retract it so the guard is retried on
    // the next approval of this head instead of being lost (#4317 advisory review, 2026-09-29).
    // Not when a PR may already exist (open-pr reported a number/url but not `opened`): retracting then would
    // trade a lost guard for a duplicate card. That ambiguous case stays with the residual card xxe5jvs.
    if (!input.dryRun && input.retract && result.pr == null && result.url == null) {
      try { retract({ ...input.retract, session: input.session, result: { ...result, reason: failureKind(result.reason) } }); } catch (e) {
        writeErr(`land-prevention-card: retraction threw (non-fatal) — ${failureKind(e)}\n`);
      }
    }
    if (!input.dryRun && input.unfiled) {
      reportUnfiled({ unfiled: input.unfiled, session: input.session, digest: input.digest, step: result.step });
    }
    return { code: 1, result };
  }
  if (input.json) write(`${JSON.stringify(result.folded ? { folded: result.folded, notFolded: result.notFolded } : result)}\n`);
  else write(`land-prevention-card: done — ${result.step}${result.pr ? ` PR #${result.pr}` : ''}\n`);
  return { code: 0, result };
}

const IS_CLI = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (IS_CLI) {
  const { code } = await runLandPreventionCardCli(process.argv.slice(2));
  process.exitCode = code;
}
