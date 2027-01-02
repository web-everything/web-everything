import { BODY_FILE_REFUSALS, isBodyFileRefusal } from './body-file-refusal.mjs';
import { redTeamCheckRunIsEvidence, redTeamCheckRunPayload, postRedTeamCheckRun as defaultPostRedTeamCheckRun } from '../lib/red-team-check-run.mjs';
import { redTeamForHead } from '../lib/red-team-gate.mjs';
import { assertReviewSessionPin } from '../lib/review-session-pin.mjs';
import { basisLineOf, isReviewVerdictComment, reviewedHeadsOf } from '../conveyor/mechanical-round-cap.mjs';
import { rereviewMode, reviewMustVoid } from '../lib/review-timing.mjs';
import { resolveTimingPolicy } from '../lib/review-timing-settings.mjs';
import { readReviewCiGate, readReviewHead } from '../lib/review-ci-gate-io.mjs';
import { isTrustedMarkerAuthor } from '../lib/marker-authorship.mjs';
import { execFileSyncThrottled } from '../lib/gh-throttle.mjs';
import { normalizeFinding, referralRecordState, referralFindingKey, mandatoryReferralReviewer, validateReferralRecord,
  readReferralRecords, mandatoryReferralState, renderReferralRecord, readOperatorRulings,
  findCarriedOperatorRuling, findCarriedReviewerRuling, findSameHeadSiblingRuling, judgeSameGapPairs, exactCitedPath, REFERRAL_CARRY_REASON, activeReferrals, liveReferrals, referralRecheck, findSupersedingNotReal, REFERRAL_SUPERSEDE_REASON, REFERRAL_DROP_REASON,
  findingIdentityTable, findingIdOf, findingIdentityPromptRows, sameAsLinkAllowed, FINDING_ID_PATTERN, FINDING_SAME_AS_MANDATE,
  requiresMandatoryReferral, REFERRAL_VERIFY_OUTCOMES, foldVerifyReason, verifierEvidenceCitesClaim } from '../lib/jury-core.mjs';
import { judgeSpawn } from '../lib/judge-spawn.mjs';
import { loadDaemonVersionsSettingsFile, resolveDaemonVersionsSettings } from '../lib/daemon-versions-settings.mjs';
import { appendJuryEvent } from '../lib/jury-ledger.mjs';
import { decideParkToHuman, referralCardReadable } from '../review-set-label.mjs';
import { buildReviewJudgeRequest } from './review-pr.mjs';
import { referralSeatDisabled } from './review-seat-policy.mjs';
export { referralSeatDisabled } from './review-seat-policy.mjs';
/**
 * @file scripts/operations/review-pr-io.mjs
 * @description THE IO SHELL of the `review-pr` declaration (#3035, under epic #3029) — the reader its `read`
 *   step is injected with, and the sinks its `record` step's effects are applied through.
 *
 * WHY IT IS A SEPARATE FILE. {@link ./review-pr.mjs} is the DECLARATION: what the operation is. This is the
 * only place it touches the world, which is the same pure-core / io-shell split
 * {@link ./run-record.mjs} / {@link ./run-store.mjs} use, and it is what lets the declaration be unit-tested
 * with a stub reader and stub sinks — no `gh`, no `git`, no network.
 *
 * EVERY BINDING HERE SHELLS AN EXISTING SCRIPT. Nothing in this file decides anything about a review:
 *   - the park context is `we:scripts/review-detail.mjs#assembleReviewDetail`, the PURE assembler, fed by ONE
 *     PR view — by default ONE `gh pr view`, the same single call its own CLI makes. That one call is this
 *     operation's ONLY reach for the network, so it is the one binding with a swappable transport
 *     (`resolveViewReader`): a host that cannot authenticate `gh` stages the same JSON on disk instead. The
 *     diff is still taken from local git either way, so the transport cannot influence what is judged;
 *   - the diff and the changed-file list are `computeNetDiffText` / `computeNetDiffPaths`
 *     (`we:scripts/merge-ai-prs.mjs`, #2450/#2901) off ONE shared basis;
 *   - the label swap is `we:scripts/review-set-label.mjs`, the SINGLE HOME (#2644), shelled as a subprocess so
 *     it keeps its own `gh` arc, its `reviewed-sha`/`reviewed-diff`/`reviewed-contribution` markers, its
 *     independence check (#2844) and its #2964 write ordering. Re-implementing any of that here is the exact
 *     defect this slice is forbidden to introduce.
 *
 * IMPURE by construction: `gh`, `git`, `fs`.
 */

import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { closeSync, openSync, readSync, fstatSync, statSync, unlinkSync, appendFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { assembleReviewDetail } from '../review-detail.mjs';
import { computeNetDiffPaths, computeNetDiffText, resolveNetDiffBasis } from '../merge-ai-prs.mjs';
import { isUnderTest } from '../lib/under-test.mjs';
import { OPERATOR_CLI_STALE_MARKER, STALE_MAIN_REFUSAL_MARKER } from '../lib/main-staleness.mjs';
import { fingerprintOf, readStackBase, stackNetDiffText, stackNetFiles } from '../conveyor/review-stack-base.mjs';
import { currentActorId, parseAuthorActorId } from '../lib/review-independence.mjs';
// #xlw02hw — the `advise` step's sink posts a BARE comment (never `we:scripts/review-set-label.mjs`, which
// always couples a comment with a label swap — #2644 — and this step swaps no label). `createGhProvider`'s
// `postComment` is the SAME primitive that single home already uses, imported rather than re-implemented.
import { createGhProvider, PR_COMMENTS_PAGE_SIZE } from '../lib/review-label-provider.mjs';
import { createReferralGhProvider } from '../lib/review-comment-edit.mjs';
// The `advisory:accepted` / `advisory:changes` label the `advise` step's SECOND effect applies — the pure plan
// (`planAdvisoryLabels`) lives in the leaf, the writes go through the same provider port as the note above.
import { ADVISORY_LABELS, ADVISORY_OUTCOMES, ADVISORY_LABEL_META, advisoryCoversHead, labelNames, planAdvisoryLabels } from '../lib/advisory-labels.mjs';
import { COULD_LET_IN_LABEL } from '../lib/change-kind.mjs';
// #3007 — the real verdict ledger, behind the reserved `verdict-ledger.append` seam. See the LEDGER sink.
import { EVENT_TYPES, appendVerdict, appendVerdictBatch, buildLedgerEvent, buildVerdictRecord, foldRepo, parseLedgerEvents, verdictForLabelTarget, verdictLedgerPath } from '../lib/verdict-ledger.mjs';
import { ledgerFindingKey, REFERRAL_RETIRED_CHANNEL } from '../lib/pr-state/referrals.mjs';
// Re-read passes the mandatory ruling ledger sync may take before a still-moving thread parks the run.
const MANDATORY_LEDGER_SYNC_PASSES = 3;
// Card 5469 — the scoped re-review shadow: the declared setting and the pure round rules.
import { isValidRoundBudget, resolveReviewSettings, resolveReviewSettingSource, SCOPED_REREVIEW_MODES, ROUND_BUDGET_OFF } from '../lib/review-settings.mjs';
import { acceptanceIds, enclosingSymbol, foldFindingStatuses, isReviewRunRow, lastReviewedHead, reviewRoundOf, reviewScope, shadowRound,
  FINDING_STATUSES } from '../lib/review-round-rules.mjs';
import { createFileRunStore, sharedRunsDir } from './run-store.mjs';
import { notApplied } from './effect-executor.mjs';
// #xgmzd0y — the DERIVED sibling table, so the subject checkout is computed rather than typed
// (`we:docs/agent/vm-sessions.md`: derivable by the repo's own tooling → in the tooling). Importing
// is safe: `bootstrap-session.mjs` guards its `main` on `import.meta.url === argv[1]`.
import { siblingsFor } from '../bootstrap-session.mjs';
// #xaoja7a follow-up — `PR_VIEW_FIELDS` and `prViewFileName` are TRANSPORT facts and now live in the
// transport lib, so the view PRODUCER can import them without dragging this shell (and `merge-ai-prs.mjs`
// behind it) into a CI job. Re-exported below: every existing importer of this module is unchanged.
import { PR_VIEW_FIELDS, prViewFileName } from '../lib/pr-view-transport.mjs';
import { defaultOriginRepo } from './record-verdict-io.mjs';
import { REVIEW_EFFECTS, FULL_REVIEW_ANCHOR } from './review-pr.mjs';
import { writeRepairList } from '../lib/repair-list.mjs';
import { canonicalizeSlug } from '../lib/constellation-repos.mjs';
import { EFFECT_DEADLINE_DEFERRED, isValidRunId } from './run-record.mjs';
// mechanical-dispatcher — the `AWAITING_ADVISORY_CLEAR` sink's own label name, imported rather than restated.
import { REVIEW_LABELS, hasReviewLabel } from '../lib/review-escalation.mjs';

export { PR_VIEW_FIELDS, prViewFileName };

/** The PR head moved while a referral pass was mid-run — a routine push race, never a reason to park for a human. */
class HeadChangedError extends Error {}
// A read that failed after durable writes: the idempotent effect is left pending for a resume, never parked for a human.
class RetryableReferralError extends Error {}

const HERE = dirname(fileURLToPath(import.meta.url));
/** The repo root, resolved by SCRIPT LOCATION and never by cwd — same reason `run-store.mjs` does it. */
export const REPO_ROOT = resolve(HERE, '..', '..');

/** Where the operation's own scratch lives — the gitignored `.operations/` sidecar, beside `runs/`. */
export function reviewSidecarDir(root = REPO_ROOT) {
  return join(root, '.operations', 'review');
}

/**
 * The staged write-up's path — RUN-SCOPED, and that is the whole point.
 *
 * The name in the payload (`<repo>-<pr>-verdict.md`) is keyed by PR only, so two runs reviewing the SAME PR in
 * the same checkout resolved to the SAME file: run B's write-up overwrote run A's staged bytes, and effect 1
 * then shelled the single home with `--body-file=` pointing at the wrong verdict. Interleaving the two runs'
 * effect 0 / effect 1 makes that a posted comment, not just a clobbered scratch file. A run id is the only
 * thing here that distinguishes them, so it is the directory.
 *
 * ORDINAL 0'S `idempotent: true` SURVIVES THIS, and the reason is that a replay is the SAME RUN. The effect
 * entry is created once and its payload frozen into the run record (`we:scripts/operations/engine.mjs`), and
 * `applyPendingEffects` re-applies the STORED entry with `ctx.runId = run.id` — the id of the record it is
 * resuming. So attempt N and attempt N+1 of one entry compute an identical path from an identical payload and
 * write identical bytes, which is exactly the property the declaration claims. Had the id been minted per
 * ATTEMPT rather than per run, this change would have broken it and would not be worth making.
 *
 * The id is validated with the SAME predicate the run store uses before putting it in a path, so a
 * `--run-id=` from the CLI cannot become a traversal. A missing or malformed id is refused rather than
 * silently falling back to the shared path — a fallback would restore the collision it exists to remove.
 *
 * @param {{root?: string, runId: string, bodyFile: string}} o
 * @returns {string} absolute path under `.operations/review/<runId>/`.
 */
export function reviewBodyPath({ root = REPO_ROOT, runId, bodyFile } = {}) {
  if (!isValidRunId(runId)) {
    throw new TypeError(
      `operations: the review write-up is staged per RUN, so it needs a valid run id — got ${JSON.stringify(runId)}. ` +
      'The sink reads it from the executor context (`ctx.runId`); a caller invoking the sink directly must supply one.',
    );
  }
  const name = String(bodyFile ?? '');
  if (!name || name.includes('/') || name.includes('\\') || name === '.' || name === '..') {
    throw new TypeError(`operations: invalid review write-up file name ${JSON.stringify(bodyFile)} — expected a bare file name`);
  }
  return join(reviewSidecarDir(root), runId, name);
}

/**
 * PR #6601 operator send-back: a versioned daemon checkout (`<home>/<name>/versions/<id>`) links each configured
 * state path to `<home>/<name>/state/<path>` (`linkVersionState`, scripts/lib/daemon-version-state.mjs). Its
 * `.operations` link is accepted only when `.operations` is a configured state path (daemon-versions settings, env
 * override included) AND the link resolves to exactly that state target. Any other target, layout or unreadable
 * evidence is refused (fail closed).
 */
function versionStateTarget(root, link) {
  try {
    const { values } = resolveDaemonVersionsSettings({ fileConfig: loadDaemonVersionsSettingsFile(), env: process.env });
    if (!values.statePaths.includes('.operations')) return null;
    const version = realpathSync(root);
    if (basename(dirname(version)) !== 'versions') return null;
    const expected = realpathSync(join(dirname(dirname(version)), 'state', '.operations'));
    return realpathSync(link) === expected ? expected : null;
  } catch { return null; }
}

/**
 * PR #6601 operator send-back 2: `review-set-label.mjs` accepts a `--body-file` only under its cwd or a temp dir, by
 * REAL path (`checkBodyFileLocation`), and that guard is deliberately not widened. In a versioned daemon checkout the
 * staged write-up really lives in the sibling state dir (see versionStateTarget), so it would be refused on every
 * resume. Then the CLI gets a private copy: a fresh `mkdtemp` dir under `tmpDir`, the file mode 0600, removed by
 * `cleanup()` whatever the outcome. A staged file inside the CHILD's cwd is passed unchanged. Any local failure is
 * notApplied (nothing has been published yet), and a half-made copy is removed.
 */
function cliBodyFile({ cwd, staged, tmpDir }) {
  const none = { path: staged, cleanup: () => {} };
  let dir = null;
  try {
    const real = realpathSync(staged);
    const home = realpathSync(cwd);
    if (real === home || real.startsWith(home + sep)) return none;
    dir = mkdtempSync(join(tmpDir, 'review-body-'));
    const path = join(dir, basename(staged));
    writeFileSync(path, readFileSync(real, 'utf8'), { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    const made = dir;
    return { path, cleanup: () => { try { rmSync(made, { recursive: true, force: true }); } catch { /* best effort */ } } };
  } catch (e) {
    if (dir) { try { rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ } }
    throw notApplied(`the staged write-up could not be copied to a temp file for review-set-label.mjs: ${String((e && e.message) || e)}`, {});
  }
}

/**
 * Resume-from-any-lane: make sure the run's staged write-up exists under THIS checkout's sidecar.
 *
 * The write-up is staged under the checkout that ran effect 0, but a `--resume` may run from another lane, whose
 * sidecar has no such file. The durable run record keeps the frozen `WRITE_UP` payload, so a missing file is
 * regenerated from it (same bytes the first stage wrote), and a staged file that differs from the frozen payload is
 * rewritten from it. A missing, unreadable or write-up-less record refuses (not-applied): the frozen payload is the only evidence.
 *
 * @returns {string} the body path (whether or not it could be recovered).
 */
export function ensureStagedBody({ root, runId, bodyFile, runStore, readRun }) {
  const path = reviewBodyPath({ root, runId, bodyFile });
  // No component of `.operations/review/<runId>` may be a symlink, the sidecar root included. The one exception is
  // the top-level `.operations` of a versioned daemon checkout, linked to its persistent state (see versionStateTarget).
  const operations = join(root, '.operations');
  let stateTarget = null;
  for (const part of [operations, reviewSidecarDir(root), dirname(path), path]) {
    let link = false;
    try { link = lstatSync(part).isSymbolicLink(); } catch { /* not created yet */ }
    if (link && part === operations) stateTarget = versionStateTarget(root, operations);
    if (link && !(part === operations && stateTarget)) {
      throw notApplied('a component of the review sidecar path is a symlink; refusing to use the staged write-up', {});
    }
  }
  let record = null;
  // The executor's own store first (`ctx.readRun`, #6661), chosen HERE once for every sink that recovers; the sink's
  // store only for a caller with no executor.
  try { record = typeof readRun === 'function' ? readRun(runId) : (runStore ?? createFileRunStore()).read(runId); } catch (e) {
    // An unreadable or corrupt record is not "no write-up": refuse before anything is published.
    throw notApplied(`the run record for ${runId} could not be read to verify the staged write-up: ${String((e && e.message) || e)}`, {});
  }
  // Only THIS run's APPLIED write-up is evidence: a sibling run's record or a never-applied entry is not.
  const entry = record?.id === runId ? (record.effects ?? []).find((e) => e?.type === REVIEW_EFFECTS.WRITE_UP && e?.status === 'applied'
    && e?.payload?.bodyFile === bodyFile && typeof e.payload.body === 'string') : null;
  // A record that exists but holds no matching write-up gives no evidence the staged bytes are the verdict.
  if (!entry || !entry.payload.body.trim()) {
    throw notApplied(`the run record for ${runId} ${record ? 'holds no frozen write-up' : 'was not found'} for ${bodyFile}; refusing to publish an unverified staged file`, {});
  }
  // The frozen payload is the durable truth: a missing, truncated or altered staged file is rewritten from it.
  let current = null;
  try { current = readFileSync(path, 'utf8'); } catch { current = null; }
  if (current !== entry.payload.body) {
    try {
      // An accepted state link must still lead to the SAME state target at write time (a link swapped after the check
      // would otherwise pass the containment check below, since both of its sides resolve through the new link).
      const swapped = () => notApplied(`the review sidecar for ${runId} no longer resolves to the versioned state target`, {});
      if (stateTarget && realpathSync(operations) !== stateTarget) throw swapped();
      mkdirSync(dirname(path), { recursive: true });
      // The run directory must really live under this checkout's sidecar: a symlinked directory would redirect the write.
      const sidecar = realpathSync(reviewSidecarDir(root));
      if (stateTarget && sidecar !== join(stateTarget, 'review')) throw swapped();
      const dir = realpathSync(dirname(path));
      if (dir !== join(sidecar, runId)) throw notApplied(`the staged write-up directory for ${runId} resolves outside the review sidecar`, {});
      // Never write THROUGH a link: any existing staged file (symlink included) is unlinked and recreated, not followed.
      try { lstatSync(path); unlinkSync(path); } catch { /* absent */ }
      writeFileSync(path, entry.payload.body, { encoding: 'utf8', flag: 'wx' });
    } catch (e) {
      if (e?.notApplied) throw e;
      // Every step above is LOCAL and runs before any external write, so a filesystem failure (EACCES, ENOSPC, EEXIST…)
      // proves nothing was published: refuse as notApplied so the effect stays retryable once the lane is repaired,
      // instead of an ordinary throw the executor must treat as an UNKNOWN outcome and refuse on every later resume.
      throw notApplied(`the staged write-up for ${runId} could not be regenerated from the run record: ${String((e && e.message) || e)}`, {});
    }
  }
  return path;
}

/**
 * THE `exec` CONTRACT, spelled once. `resolveNetDiffBasis` and friends call it as
 * `exec('git', ['diff', …], { encoding: 'utf8', … })` — THREE positional args, `execFileSync`-shaped. The
 * natural-looking shell-exec `(cmd, opts) => execSync(cmd, opts)` receives the ARGS ARRAY in its `opts` slot and
 * throws inside a swallowed `try`, which surfaces as an unscored basis rather than as the caller bug it is
 * (#2952). `shapeReadFinding` REFUSES that case rather than falling back; this is the shape that avoids it.
 */
const execFileIn = (cwd) => (cmd, args, opts) => execFileSync(cmd, args, { ...opts, cwd });

/**
 * The default PR-view transport: ONE `gh pr view`, exactly as before.
 * @returns {object} the parsed `--json` view
 */
export function ghPrView({ pr, repo, cwd = REPO_ROOT } = {}) {
  try {
    return JSON.parse(execFileSync('gh', [
      // `headRefOid` is asked for here only: the read compares it with the commit it diffed. A staged view carries it
      // already (`TRANSPORT_VIEW_FIELDS`).
      'pr', 'view', String(pr), '--repo', repo, '--json', [...PR_VIEW_FIELDS, 'headRefOid'].join(','),
    ], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, cwd }));
  } catch (e) {
    const msg = String((e && (e.stderr || e.message)) || e).split('\n').filter(Boolean).pop() || 'gh pr view failed';
    throw new Error(`review-pr-io: could not read ${repo}#${pr} — ${msg}`);
  }
}


/**
 * A PR-view transport that reads a PRE-FETCHED view from disk instead of calling `gh`.
 *
 * WHY THIS EXISTS. The review path is otherwise pure `git` + local files, and `gh` is its ONLY reach for the
 * network — one JSON blob. On a host where `gh` cannot authenticate (a cloud VM whose egress proxy refuses
 * every GitHub API call not routed through its own connector), that single blob blocks the whole encoded
 * review, even though the operator can obtain it by other means. This lets them hand it over.
 *
 * IT IS A TRANSPORT, NOT AN ESCAPE HATCH. It supplies the SAME shape `gh --json` returns and nothing else —
 * no verdict, no label, no diff. The judged diff still comes from local git, so a hand-edited view cannot
 * make the review agree with a tree that was never read.
 *
 * FAIL-CLOSED. A missing or unparseable file throws and names the path; it never silently degrades to an
 * empty view, which would review a PR as if it had no body, no labels and no comments.
 */
export function filePrView({ pr, repo, dir } = {}) {
  const path = join(dir, prViewFileName(repo, pr));
  let raw;
  try {
    raw = readFileSync(path, 'utf8');
  } catch {
    throw new Error(
      `review-pr-io: could not read ${repo}#${pr} — no pre-fetched view at ${path}. `
      + `Write the \`gh pr view --json ${PR_VIEW_FIELDS.join(',')}\` output there, or unset WE_PR_VIEW_DIR to use gh.`,
    );
  }
  try {
    return JSON.parse(raw);
  } catch (e) {
    throw new Error(`review-pr-io: could not read ${repo}#${pr} — ${path} is not valid JSON (${e.message})`);
  }
}

/**
 * Pick the PR-view transport. `gh` unless the operator has explicitly staged views on disk. PURE given `env`.
 */
export function resolveViewReader(env = process.env) {
  const dir = env.WE_PR_VIEW_DIR;
  return dir ? (o) => filePrView({ ...o, dir: resolve(dir) }) : ghPrView;
}

/**
 * Read one PR's review context. The `readPr` the declaration is injected with.
 *
 * ONE `gh pr view`, then ONE net-diff basis shared by the text and the path list — the same economy
 * `computeNetDiffSignals` documents (independent resolution measured 5 → 11 subprocesses per PR).
 *
 * @param {{pr: number, repo: string, exec?: Function, cwd?: string, readView?: Function, originRepo?: Function}} o
 * @returns {{detail: object, net: object, diff: object, headRefName: string, body: string}}
 */
export function readPr({
  pr, repo, exec = null, cwd = REPO_ROOT, readView = resolveViewReader(), originRepo = defaultOriginRepo, env = process.env,
  // #xgmzd0y — the checkouts the caller's subject resolution already tried, named in the refusal below so
  // an operator sees WHERE it looked rather than only that it failed. Message-only; decides nothing.
  probed = null,
  // Card 5469 — the declared `scopedRereview` mode (we:scripts/review-settings.json); injectable for tests.
  scopedRereview = null, timingPolicy = resolveTimingPolicy().review,
  // Card 5471 — the declared `roundBudget` K, and the ledger reader the round count comes from; injectable for tests.
  roundBudget = null,
  readLedgerRows = defaultReadLedgerRows,
  // Held item 177 — the stack base for this PR (`we:scripts/conveyor/review-stack-base.mjs`), or null. Injectable;
  // the default reads the open PRs and git in this checkout and fails open to null (the main basis, as before).
  // Inert under test unless injected: the default reads `gh` and the network.
  readStack = isUnderTest() ? () => null : ({ pr: n, cwd: dir }) => readStackBase({ pr: n, root: dir }),
  stackRead = { files: stackNetFiles, text: stackNetDiffText },
} = {}) {
  // The net-diff helpers take no `cwd`, so it is baked into the injected `exec` (the drain does the same thing
  // for the opposite reason — see the `escCwd` note in `we:scripts/merge-ai-prs.mjs`).
  const gitExec = exec || execFileIn(cwd);
  if (!Number.isInteger(pr) || pr <= 0) throw new TypeError(`review-pr-io: \`pr\` must be a positive integer, got ${JSON.stringify(pr)}`);
  if (typeof repo !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(repo)) {
    throw new TypeError(`review-pr-io: \`repo\` must be <owner/name>, got ${JSON.stringify(repo)}`);
  }
  // #3137 — REFUSE A CROSS-REPO TARGET LOUDLY, BEFORE ANY NET-DIFF WORK. The net-diff git calls below are
  // rooted at `cwd` (this checkout by default) with no per-call repo override, so a `--repo=` pointed at a
  // DIFFERENT repository cannot resolve its head ref here. `shapeReadFinding`'s `ref-unresolved` degrade path
  // was written for that failure INSIDE the same repo (a lane branch this clone has not fetched yet), where
  // limping through with a note is the right call; a cross-repo target hits the identical path for a
  // completely different reason and used to degrade the same way — `degraded: true`, an EMPTY diff — handing
  // the judge nothing to find fault with and no error anywhere in the run (a false-pass hazard, live on
  // plateau-app#139). Checked here, ahead of the `gh pr view` call too, so a mismatched target fails fast
  // rather than spending a network round trip it cannot use.
  const haveRepo = originRepo(cwd);
  if (canonicalizeSlug(haveRepo) !== canonicalizeSlug(repo)) {
    throw new Error(
      `review-pr-io: refusing to review ${repo}#${pr} — this checkout's origin is ${haveRepo || '(unknown)'}, `
      + `not ${repo}. review-pr's diff comes from LOCAL git rooted at this checkout, so a cross-repo target `
      + 'cannot be resolved here; it used to silently degrade to an empty diff instead (#3137). '
      + (Array.isArray(probed) && probed.length > 1
        ? `The subject resolver (#xgmzd0y) probed ${probed.length} checkout(s) and none had that origin: `
          + `${probed.join(', ')}. Clone ${repo} beside this one (the lane pool mints the constellation `
          + 'siblings for exactly this — `scripts/lane-pool.mjs provision`), then re-run.'
        : `Run review-pr from a checkout of ${repo}.`),
    );
  }

  const view = readView({ pr, repo, cwd });
  assertReviewSessionPin({ pr, repo, head: view?.headRefOid }, env);
  // THE TRANSPORT SUPPLIES THE SUBJECT, SO THE SUBJECT IS VERIFIED. `gh` could only ever return the PR it was
  // asked for, so nothing checked; a FILE has no such property. A stale or mispasted view sitting under the
  // right filename was otherwise accepted whole — and because `headRefName` a few lines below decides the diff
  // basis, the judged DIFF was for the wrong PR too. Every consumer downstream is told it is looking at `pr`,
  // so nothing could notice. Fails closed, which is what this module's header already claims of the seam: a
  // hand-supplied view "cannot make the review agree with a tree that was never read" (review-pr correctness
  // juror on #1466, round 2 — the round-1 fix made the FILENAME injective and left the CONTENT unchecked).
  //
  // An ABSENT `number` is refused as well as a wrong one: `number` is in `PR_VIEW_FIELDS`, so a view without it
  // was not produced the declared way, and "no subject" is not better evidence than "wrong subject".
  if (Number(view?.number) !== pr) {
    const got = view?.number === undefined ? 'no `number` field at all' : `#${view.number}`;
    throw new Error(
      `review-pr-io: refusing to review ${repo}#${pr} — the view supplied by the transport has ${got}. `
      + 'A view carries the title, body, labels AND the head ref that decides which diff is judged, so a '
      + `mismatched one silently reviews a different PR. Re-stage ${prViewFileName(repo, pr)}, `
      + 'or unset WE_PR_VIEW_DIR to read through gh.',
    );
  }
  // `gh pr view` does not echo the repo back; carry the requested one, exactly as review-detail.mjs's CLI does.
  view.repo = repo;
  const detail = assembleReviewDetail({ view });
  const headRefName = typeof view.headRefName === 'string' ? view.headRefName : '';

  // ONE basis, shared. `fetchExtraRefs` carries the head ref so a lane branch this clone has never seen still
  // resolves — and NOTHING here moves HEAD (#2336): it fetches tracking refs and diffs two trees in place.
  const basis = resolveNetDiffBasis({
    exec: gitExec, rev: headRefName, fetchExtraRefs: headRefName ? [headRefName] : [],
  });
  // THE HEAD IS RESOLVED ONCE, after the fetch: the ref can move under a parallel fetch, so the text, the paths and
  // `revSha` are all read from this one full commit, against one basis. Unresolvable = the ref is still shown to the
  // jurors, but the read is degraded and exempts nothing.
  const headSha = basis.ok ? revParseCommit(gitExec, basis.candidate) : null;
  const readRev = headSha ?? headRefName;
  const readBasis = headSha ? resolveNetDiffBasis({ exec: gitExec, rev: headSha }) : basis;
  let netText = computeNetDiffText({ exec: gitExec, rev: readRev, fetchExtraRefs: [], basis: readBasis });
  let netPaths = computeNetDiffPaths({ exec: gitExec, rev: readRev, fetchExtraRefs: [], basis: readBasis });
  // `rev` stays the ref's name for the record's `revRef`; the commit is `revSha`.
  if (headSha && netPaths.scored === true) netPaths = { ...netPaths, rev: basis.candidate };

  // No pinned commit: text and paths may describe different commits. No second attempt to resolve it.
  const headUnpinned = !headSha;
  if (headUnpinned && netPaths.scored === true) {
    netPaths = { ...netPaths, paths: [], scored: false, reason: 'head-unpinned' };
    netText = { ...netText, scored: false };
  }

  const priorRounds = priorRoundsFor(repo, pr);
  const revSha = headSha;
  assertReviewSessionPin({ pr, repo, head: revSha }, env);
  // GitHub named a head in this same view and it is not the commit that was read: the review goes on, but what was
  // read cannot exempt anything (`redTeamPathsNoWayIn`).
  const viewHead = typeof view.headRefOid === 'string' ? view.headRefOid.trim().toLowerCase() : '';
  const headMismatch = viewHead !== '' && viewHead !== revSha;

  // Held item 177 — A STACKED TOP IS JUDGED AGAINST ITS STACK BASE. Only when the stack was detected on the SAME
  // head this clone diffed (`revSha`); any mismatch or failed read keeps the main basis (today's behaviour).
  let stackBase = null;
  if (netPaths.scored === true && revSha) {
    let stack = null;
    try { stack = readStack({ pr, repo, cwd }); } catch { stack = null; }
    if (stack && stack.topHead === revSha) {
      try {
        const text = String(stackRead.text({ tree: stack.tree, topHead: revSha, root: cwd }));
        const paths = stackRead.files({ tree: stack.tree, topHead: revSha, root: cwd });
        const fingerprint = fingerprintOf(text);
        if (Array.isArray(paths) && fingerprint) {
          netText = { text, base: stack.tree, rev: netText.rev ?? netPaths.rev, scored: true };
          netPaths = { ...netPaths, paths, base: stack.tree, scored: true };
          stackBase = { pr: stack.pr, ref: stack.ref, head: stack.head, contained: stack.contained, tree: stack.tree, fingerprint };
        }
      } catch { stackBase = null; }
    }
  }
  const latestFix = readLatestFixRange({ exec: gitExec, comments: view.comments, head: revSha });
  let deltaReview = null;
  if (latestFix.priorHead && !latestFix.error && latestFix.head === revSha && !outstandingVerdictSince(view.comments, latestFix.priorHead)) {
    try {
      const text = String(gitExec('git', ['diff', '--no-ext-diff', '--no-color', '--no-renames', latestFix.priorHead, revSha],
        { encoding: 'utf8', maxBuffer: LATEST_FIX_DIFF_MAX_BUFFER }));
      const sizeSince = from => {
        const stat = String(gitExec('git', ['diff', '--numstat', '-z', '--no-renames', from, revSha],
          { encoding: 'utf8', maxBuffer: LATEST_FIX_DIFF_MAX_BUFFER })).split('\0').filter(Boolean);
        return { files: stat.length, lines: stat.reduce((sum, row) => {
          const [a, d] = row.split('\t');
          return /^\d+$/.test(a) && /^\d+$/.test(d) ? sum + Number(a) + Number(d) : NaN;
        }, 0) };
      };
      const { lines, files } = sizeSince(latestFix.priorHead);
      // The caps bound the TOTAL change since the last full review too, so small rounds cannot add up unreviewed.
      const anchor = fullReviewAnchor(view.comments, latestFix.priorHead);
      const total = anchor === latestFix.priorHead ? { lines, files } : anchor ? sizeSince(anchor) : null;
      const delta = size => rereviewMode({ priorHead: latestFix.priorHead, head: revSha, ...size, policy: timingPolicy }) === 'delta';
      if (total && delta({ lines, files }) && delta(total)) {
        // Retain the FULL net basis/fingerprint for acceptance and roster checks. Only the juror diff is narrowed.
        deltaReview = { priorHead: latestFix.priorHead, head: revSha, lines, files, anchor, totalLines: total.lines, totalFiles: total.files, text,
          priorFindings: (view.comments ?? []).filter(c => isTrustedMarkerAuthor(c) && reviewedHeadsOf(c).includes(latestFix.priorHead)).map(c => c.body).join('\n\n') };
      }
    } catch { /* unreadable delta requires full review */ }
  }
  const scopedMode = resolveScopedRereviewMode(scopedRereview);
  const budget = resolveRoundBudget(roundBudget);

  return {
    priorRounds,
    detail,
    headRefName,
    // #xwp8ioh — carried up so the PURE `shapeReadFinding` can refuse an inert PR. Read here, judged there:
    // the io shell fetches, the declaration decides, which is what keeps the refusal testable with no `gh`.
    state: typeof view.state === 'string' ? view.state : '',
    body: typeof view.body === 'string' ? view.body : '',
    // review.seatRouting.correctness: the head commit message names the builder (Co-Authored-By). Unreadable = ''.
    commitMessages: (() => { try { return revSha ? String(gitExec('git', ['log', '--format=%B', `origin/main..${revSha}`], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }) ?? '') : ''; } catch { return ''; } })(),
    // #xwk0tzu (#3322) — THE TWO HALVES OF THE INDEPENDENCE COMPARISON, carried up for the SAME reason
    // `state` is: read here, judged in the PURE `shapeReadFinding`. The author half is already in `body`
    // above (the `authored-by-actor` stamp `we:scripts/pr-land.mjs` writes at open), so only these two are
    // new — `createdAt`, which tells a STRIPPED stamp from one that never existed (#3067), and the CLEARING
    // actor, which is this process's own harness session id and is therefore the one thing the declaration
    // cannot read for itself without becoming impure.
    //
    // NOTHING IS DECIDED HERE. `parseAuthorActorId` / `hasStampLostMarker` are pure functions of `body`, so
    // they run on the declaration side beside the refusal they feed; duplicating them here would put the
    // same predicate in two places, which is the drift #2644 forbids.
    createdAt: typeof view.createdAt === 'string' ? view.createdAt : '',
    clearerId: currentActorId(),
    // PIN THE REV. `computeNetDiffPaths` reports `rev` as the candidate it resolved — `origin/<headRefName>`,
    // a MUTABLE ref — so the recorded basis stopped describing the judged diff as soon as the lane pushed
    // again. Resolve it here, in the io shell, where the git call belongs; `shapeReadFinding` keeps both the
    // commit and the ref. It is the SAME candidate the diff was taken from and not the PR's `headRefOid`:
    // `headRefOid` is GitHub's view of the head, which can differ from the ref this clone actually diffed, and
    // recording it would pin the basis to a tree that was never read.
    comments: view.comments,
    net: { ...netPaths, revSha },
    ...(headMismatch ? { headMismatch } : {}),
    ...(headUnpinned ? { headUnpinned } : {}),
    latestFix, deltaReview,
    diff: netText,
    ...(stackBase ? { stackBase } : {}),
    // Card 5469 — carried only when the shadow is on (or `on`, card 5470), so an `off` read is byte-identical to before.
    ...(['shadow', 'on'].includes(scopedMode) ? { scopedRereview: scopedMode } : {}),
    // Card 5471 — the round budget K and this PR's reviewed-head round from the ledger. Carried only when the budget is
    // set, so an `off` read is byte-identical to before. An unknown round is `null`: the budget never acts on it.
    ...(budget !== ROUND_BUDGET_OFF ? { roundBudget: budget, reviewRound: readReviewRound({ repo, pr, head: revSha, readLedgerRows }) } : {}),
  };
}

/** The repo's verdict-ledger rows (the default reader for the round count and the shadow). Throws when unreadable. */
function defaultReadLedgerRows(repo) {
  return parseLedgerEvents(readFileSync(verdictLedgerPath(repo), 'utf8'));
}

/**
 * Card 5471 — THIS PR'S REVIEW ROUND from the ledger (edge 5: per PR, from the ledger): 1 + the distinct heads it was
 * reviewed on before `head` (review-run rows, and the scoped re-review's finding rows written at review time). The
 * same count the scoped re-review shadow uses. An unreadable ledger or an unpinned head is `null` (edge 2: an unknown
 * round never earns the budget).
 * @param {{repo: string, pr: number, head: string|null, readLedgerRows?: Function}} o
 * @returns {number|null}
 */
export function readReviewRound({ repo, pr, head, readLedgerRows = defaultReadLedgerRows }) {
  if (typeof head !== 'string' || !/^[0-9a-f]{40}$/i.test(head)) return null;
  try {
    const rows = (readLedgerRows(repo) ?? []).filter((r) => Number(r?.pr) === Number(pr)
      && isReviewRunRow(r));
    return reviewRoundOf(rows, head);
  } catch { return null; }
}

/**
 * THIS PR'S REVIEW ROUND AS OF a moment (an operator round grant's `at`): the distinct heads reviewed by then, the last
 * of them being that moment's round. Same rows as {@link readReviewRound}. Rows without a readable time are left out,
 * so a doubt lowers the anchored cap, never raises it. An unreadable ledger, a bad time, or no reviewed head is `null`.
 * `head` is a head the caller knows was already reviewed at `at` (the thread shows its review before the grant). It is
 * counted the way {@link readReviewRound} counts the live head, since its own ledger row can miss while its review is
 * published.
 * @param {{repo: string, pr: number, at: string, head?: string|null, readLedgerRows?: Function}} o
 * @returns {number|null}
 */
export function readReviewRoundAsOf({ repo, pr, at, head = null, readLedgerRows = defaultReadLedgerRows }) {
  const t = Date.parse(at);
  if (!Number.isFinite(t)) return null;
  try {
    const heads = new Set((readLedgerRows(repo) ?? []).filter((r) => Number(r?.pr) === Number(pr)
      && isReviewRunRow(r) && Date.parse(r.at) <= t
      && typeof r.headSha === 'string' && r.headSha).map((r) => r.headSha.toLowerCase()));
    if (typeof head === 'string' && /^[0-9a-f]{40}$/i.test(head)) heads.add(head.toLowerCase());
    return heads.size > 0 ? heads.size : null;
  } catch { return null; }
}

/**
 * Card 5471 — the round budget: an explicit value, else the declared setting. Any doubt is `off`. An explicit `off` is
 * an override too (a caller disabling the budget beats an enabled setting), same as `resolveScopedRereviewMode`.
 */
export function resolveRoundBudget(explicit = null, { settings = resolveReviewSettings } = {}) {
  if (explicit === ROUND_BUDGET_OFF || isValidRoundBudget(explicit)) return explicit;
  try {
    const k = settings().roundBudget;
    return isValidRoundBudget(k) ? k : ROUND_BUDGET_OFF;
  } catch { return ROUND_BUDGET_OFF; }
}

/** Card 5469 — the append-only shadow journal (one JSON line per reviewed round), beside the ledger-shadow journal. */
export function scopedRereviewJournalPath(env = process.env) {
  const named = String(env?.WE_SCOPED_REREVIEW_JOURNAL ?? '').trim();
  return named || join(dirname(sharedRunsDir(env)), 'ledger-shadow', 'scoped-rereview.jsonl');
}

/** Bounded replay lookup under the journal's write lock. Unknown history cannot prove an observation is new. */
function hasShadowObservation(path, id) {
  let fd;
  try { fd = openSync(path, 'r'); } catch (error) { if (error.code === 'ENOENT') return false; throw error; }
  try {
    if (fstatSync(fd).size > 64 * 1024 * 1024) throw new Error('shadow journal exceeds 64 MiB; archive it before retrying telemetry');
    const buffer = Buffer.alloc(64 * 1024);
    let tail = ''; let total = 0;
    for (;;) {
      const count = readSync(fd, buffer, 0, buffer.length, null);
      if (!count) break;
      total += count;
      if (total > 64 * 1024 * 1024) throw new Error('shadow journal exceeds 64 MiB; archive it before retrying telemetry');
      const lines = (tail + buffer.toString('utf8', 0, count)).split('\n');
      tail = lines.pop();
      for (const line of lines) {
        if (Buffer.byteLength(line) > 1024 * 1024) throw new Error('shadow journal line exceeds 1 MiB; inspect it before retrying telemetry');
        if (line && JSON.parse(line).id === id) return true;
      }
      if (Buffer.byteLength(tail) > 1024 * 1024) throw new Error('shadow journal line exceeds 1 MiB; inspect it before retrying telemetry');
    }
    if (tail) throw new Error('shadow journal has an incomplete last line; inspect it before retrying telemetry');
    return false;
  } finally { closeSync(fd); }
}

/** Append once per observation identity. A busy/orphaned lock or unreadable history is a loud telemetry miss. */
export function appendScopedRereviewJournal(entry, { env = process.env } = {}) {
  const serialized = JSON.stringify(entry);
  const bytes = Buffer.byteLength(serialized);
  if (bytes > 1024 * 1024) throw new Error('shadow journal entry exceeds 1 MiB; reduce it before retrying telemetry');
  const path = scopedRereviewJournalPath(env);
  mkdirSync(dirname(path), { recursive: true });
  const lockPath = `${path}.lock`;
  let lock;
  try {
    try { lock = openSync(lockPath, 'wx'); }
    catch (error) {
      if (error.code === 'EEXIST') throw new Error('shadow journal lock busy; inspect its writer before retrying telemetry');
      throw error;
    }
    if (!entry.id || !hasShadowObservation(path, entry.id)) {
      let size = 0;
      try { size = statSync(path).size; } catch (error) { if (error.code !== 'ENOENT') throw error; }
      if (size + bytes + 1 > 64 * 1024 * 1024) throw new Error('shadow journal would exceed 64 MiB; archive it before retrying telemetry');
      appendFileSync(path, `${serialized}\n`);
    }
  } finally {
    if (lock !== undefined) { closeSync(lock); unlinkSync(lockPath); }
  }
  return path;
}

/** A cited path safe to hand to `git show <head>:<path>`: repo-relative, no `..`, no leading `-` or `/`. */
const SAFE_GIT_PATH = /^(?!-)(?!\/)[\w.@+\/-]+$/;

/**
 * Card 5469 — THE SCOPED RE-REVIEW SHADOW for one review run. The io half: reads the PR's ledger rows (last reviewed
 * head, prior finding statuses), the fix range since that head, the cited files at the head (for each finding's
 * symbol) and the card's Acceptance list; calls the pure rules (we:scripts/lib/review-round-rules.mjs); appends one
 * `finding` ledger row per identity; journals the round. NEVER throws and never changes a verdict, a comment or a label:
 * any failure is one loud `scoped-rereview-shadow-miss` line. An unreadable ledger runs the rules with no prior head,
 * which is the full review (edge 4: fail closed).
 * @returns {object|null} the round summary, or null on a miss.
 */
export function recordScopedRereviewShadow({ payload, exec, readLedgerRows, appendLedgerRow,
  appendShadowRows = rows => rows.map(row => {
    try { return appendLedgerRow(row); } catch { return { ok: false }; }
  }), appendJournal, out = () => {}, now = () => new Date().toISOString() }) {
  const { repo, pr } = payload ?? {};
  try {
    const facts = payload.roundFacts;
    const head = typeof facts?.head === 'string' ? facts.head.toLowerCase() : null;
    if (!head) { out(`scoped-rereview-shadow-miss: ${repo}#${pr} no pinned head; nothing recorded`); return null; }
    let rows = [];
    let ledger = 'ok';
    try { rows = (readLedgerRows(repo) ?? []).filter((r) => Number(r?.pr) === Number(pr)); } catch { rows = []; ledger = 'unreadable'; }
    // Reviewed heads, in append order: review-run rows and the shadow's review-status finding rows.
    // Red-team dispositions never establish a reviewed head or consume a round.
    const reviewRuns = rows.filter(isReviewRunRow);
    const fromLedger = ledger === 'ok' ? lastReviewedHead(reviewRuns, head) : null;
    // The ledger names the last reviewed head (edge 6). A PR whose earlier rounds predate the review-run rows falls
    // back to the trusted `Net basis:` marker the latest-fix read already used; anything else is a full review.
    const markerHead = ledger === 'ok' && typeof facts.latestFix?.priorHead === 'string' ? facts.latestFix.priorHead.toLowerCase() : null;
    const priorHead = fromLedger ?? markerHead;
    const priorHeadSource = fromLedger ? 'ledger' : markerHead ? 'net-basis-marker' : null;
    const round = Math.max(reviewRoundOf(reviewRuns, head), priorHead ? 2 : 1);
    const delta = !priorHead ? null
      : facts.latestFix?.priorHead?.toLowerCase() === priorHead && facts.latestFix.files ? facts.latestFix
        : readFixRange({ exec, priorHead, head });
    const prior = ledger === 'ok' ? foldFindingStatuses(rows, { pr, head }) : new Map();
    const sentBack = [...prior].filter(([, p]) => p.status === FINDING_STATUSES.RAISED && String(p.headSha ?? '').toLowerCase() === priorHead).map(([id]) => id);
    const show = new Map();
    const fileAt = (path) => {
      if (!SAFE_GIT_PATH.test(path) || path.split('/').includes('..')) return null;
      if (!show.has(path)) {
        try { show.set(path, String(exec('git', ['show', '--end-of-options', `${head}:${path}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 16 * 1024 * 1024 }) ?? '')); }
        catch { show.set(path, null); }
      }
      return show.get(path);
    };
    const acceptance = (Array.isArray(facts.cardPaths) ? facts.cardPaths : []).flatMap((p) => acceptanceIds(fileAt(p) ?? ''));
    const findings = (Array.isArray(facts.findings) ? facts.findings : []).map((item) => {
      const file = typeof item?.finding?.file === 'string' ? item.finding.file.trim().replace(/^\.\//, '').replace(/:\d+(?::\d+)?$/, '') : '';
      const text = file && Number.isInteger(item.finding.line) ? fileAt(file) : null;
      return { ...item, symbol: text == null ? '' : enclosingSymbol(text, item.finding.line, file) };
    });
    const scope = reviewScope({ priorHead, head, delta, sentBack, acceptance });
    const result = shadowRound({ repo, pr: Number(pr), head, round, scope, findings, prior,
      liveVerdict: facts.liveVerdict, humanRequired: facts.humanRequired === true });
    const at = now();
    const findingRows = result.rows.map((row, index) => ({ ...buildLedgerEvent({ type: EVENT_TYPES.FINDING, repo, pr: Number(pr), at,
      source: 'review-pr', channel: 'review-pr', session: currentActorId(), headSha: head, ...row }),
      ...(payload.observationId ? { id: `${payload.observationId}:finding:${index}` } : {}),
    }));
    let writes;
    try { writes = appendShadowRows(findingRows); } catch { /* every row is counted as missed below */ }
    const missed = result.rows.filter((_row, i) => !Array.isArray(writes)
      || writes[i]?.ok !== true || writes[i]?.ledgerWriteMiss);
    const summary = { ...result.summary, priorHead, priorHeadSource, ledger, findingRows: result.rows.length, findingRowsMissed: missed.length };
    appendJournal({ ...(payload.observationId ? { id: payload.observationId } : {}),
      v: 1, kind: 'we.scoped-rereview-shadow', at, repo, pr: Number(pr), head, priorHead, priorHeadSource, round,
      scope: { kind: scope.kind, reason: scope.reason, files: Object.keys(scope.files ?? {}).length, carried: scope.carried, acceptance: scope.acceptance },
      summary, entries: result.entries });
    const verdictWord = round < 2 ? 'round 1 (full review; identities recorded)'
      : summary.shadowBlocked ? `would still block (${summary.blocked} blocking, ${summary.carded} carded)`
        : summary.liveBlocked ? `would have ACCEPTED with ${summary.carded} card(s) — round avoided` : 'accepted live; nothing to scope';
    out(`scoped-rereview-shadow: ${repo}#${pr} round ${round} on ${head.slice(0, 8)} (scope ${scope.kind}${priorHead ? ` since ${priorHead.slice(0, 8)}` : ''}): live ${summary.liveVerdict || 'n/a'} → ${verdictWord}${missed.length ? `; ${missed.length} finding row(s) not written` : ''}`);
    return summary;
  } catch (e) {
    out(`scoped-rereview-shadow-miss: ${repo}#${pr} ${String(e?.message ?? e).split('\n')[0]}; the live review is unaffected`);
    return null;
  }
}

/** Card 5469 — the scoped re-review mode: an explicit value, else the declared setting. Any doubt is `off`. */
export function resolveScopedRereviewMode(explicit = null, { settings = resolveReviewSettings } = {}) {
  if (SCOPED_REREVIEW_MODES.includes(explicit)) return explicit;
  try { return SCOPED_REREVIEW_MODES.includes(settings().scopedRereview) ? settings().scopedRereview : 'off'; } catch { return 'off'; }
}

const CHANGES_HEADING_RE = /^\s*🔁\s+(?:human\s+)?review\s+[—-]\s+changes requested/i;
/**
 * Is a review verdict newer than the prior head's own review still outstanding? A post-accept red-team bounce (or any
 * changes / advisory verdict) carries no reviewed-head marker for `priorHead`, so a delta review would drop its
 * findings and the unchanged code they cite. Unreadable chronology, or a thread at the `gh pr view` comment page cap
 * (the newest bounce may be cut off), counts as outstanding. Pure.
 */
export function outstandingVerdictSince(comments, priorHead) {
  if (Array.isArray(comments) && comments.length >= PR_COMMENTS_PAGE_SIZE) return true;
  const trusted = (Array.isArray(comments) ? comments : []).filter(c => isTrustedMarkerAuthor(c) && typeof c.body === 'string');
  const tied = c => reviewedHeadsOf(c).includes(priorHead);
  const others = trusted.filter(c => !tied(c) && (isReviewVerdictComment(c) || CHANGES_HEADING_RE.test(c.body)));
  if (!others.length) return false;
  const at = c => Date.parse(c.createdAt ?? '');
  const reviewedAt = Math.max(...trusted.filter(tied).map(at));
  return !Number.isFinite(reviewedAt) || others.some(c => !(at(c) < reviewedAt));
}

/**
 * The head of the last FULL review in `priorHead`'s chain, read ONLY from the producer's `Net basis` slot line of the
 * trusted verdicts that judged `priorHead` (juror text cannot reach that slot). `null` forces a full review: no anchor
 * at all (a verdict that predates the anchor, a degraded basis, or a restamp / carry / clear-human record that judged
 * nothing), or two different anchors. Pure.
 */
export function fullReviewAnchor(comments, priorHead) {
  const anchors = new Set((Array.isArray(comments) ? comments : [])
    .filter(c => isTrustedMarkerAuthor(c) && typeof c.body === 'string' && reviewedHeadsOf(c).includes(priorHead))
    .map(basisLineOf).filter(b => b && priorHead.startsWith(b.sha))
    .map(b => FULL_REVIEW_ANCHOR.exec(b.line)?.[1]).filter(Boolean));
  return anchors.size === 1 ? [...anchors][0] : null;
}

/** #5135 — output cap for the latest-fix `git diff`; past it the read fails and the scope falls back to `all`. */
export const LATEST_FIX_DIFF_MAX_BUFFER = 64 * 1024 * 1024;

/**
 * #5135 — the changed new-side lines of the latest fix range (`<prior reviewed head>..<head>`). Never throws:
 * `{priorHead: null}` on round 1, `{priorHead, head, error}` when the range cannot be read, else
 * `{priorHead, head, files: {path: number[] | null}}` (`null` = changed, lines unknown).
 */
export function readLatestFixRange(options = {}) {
  const { exec, comments, head } = options ?? {};
  let priorHead = null;
  try {
    const current = typeof head === 'string' && /^[0-9a-f]+$/i.test(head) ? head.toLowerCase() : null;
    for (const comment of (Array.isArray(comments) ? comments : []).slice().reverse()) {
      if (!isTrustedMarkerAuthor(comment) || typeof comment.body !== 'string') continue;
      // The producer-validated footer names the reviewed head; quoted or forged juror text cannot select a basis.
      const reviewed = reviewedHeadsOf(comment).at(-1)?.toLowerCase();
      if (reviewed && (!current || (!reviewed.startsWith(current) && !current.startsWith(reviewed)))) {
        priorHead = reviewed;
        break;
      }
    }
    if (!priorHead) return { priorHead: null };
    return readFixRange({ exec, priorHead, head });
  } catch {
    return { priorHead, head, error: 'diff-unparseable' };
  }
}

/**
 * The changed new-side lines of `<priorHead>..<head>`, in {@link readLatestFixRange}'s shape. Shared by the latest-fix
 * read (prior head from the last trusted `Net basis:` marker) and the scoped re-review shadow (card 5469, prior head
 * from the ledger's review-run rows). Never throws.
 * @param {{exec: Function, priorHead: string, head: string|null}} o
 * @returns {{priorHead: string, head?: string, files?: object, error?: string}}
 */
export function readFixRange({ exec, priorHead, head } = {}) {
  const current = typeof head === 'string' && /^[0-9a-f]+$/i.test(head) ? head.toLowerCase() : null;
  try {
    if (typeof priorHead !== 'string' || !/^[0-9a-f]+$/i.test(priorHead)) return { priorHead, head, error: 'prior-head-invalid' };
    if (!current) return { priorHead, error: 'head-unpinned' };
    let diff;
    try {
      diff = String(exec('git', ['diff', '--no-ext-diff', '--no-color', '--no-renames', '--src-prefix=a/', '--dst-prefix=b/', '--unified=0', priorHead, head], {
        // A rebase between rounds can make this diff several MB; the 1 MB default would throw and fall back to `all`.
        encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: LATEST_FIX_DIFF_MAX_BUFFER,
      }) ?? '');
    } catch {
      return { priorHead, head, error: 'git-diff-failed' };
    }
    const files = {};
    if (!diff.trim()) return { priorHead, head, files };
    // Split only at a real LF line start: no `m` flag, because `^` under `/m` also matches after CR, U+2028,
    // U+2029, NEL, VT and FF, so an added line like `x<U+2028>diff --git a/zzz b/zzz` would forge a section and
    // misattribute the real file's hunks. (A genuine header always starts a line; content lines start with `+`/`-`/` `.)
    const sections = diff.split(/(?:^|\n)diff --git /).slice(1);
    if (!sections.length) return { priorHead, head, error: 'diff-unparseable' };
    const decodePath = value => value.startsWith('"') ? JSON.parse(value) : value;
    for (const section of sections) {
      const lines = section.split('\n');
      const newPath = lines.find(line => line.startsWith('+++ '))?.slice(4);
      const oldPath = lines.find(line => line.startsWith('--- '))?.slice(4);
      const deleted = newPath === '/dev/null';
      // `--no-renames` makes both sides the same path, so the header is `a/P b/P`: split at the exact midpoint (a path
      // may itself contain ` b/`) and refuse a header whose sides differ rather than guess.
      const headerPath = (() => {
        const quoted = lines[0].match(/^("a\/.*") ("b\/.*")$/);
        if (quoted) return quoted[1].slice(2) === quoted[2].slice(2) ? quoted[2] : null;
        const half = (lines[0].length - 5) / 2;
        return Number.isInteger(half) && half > 0 && lines[0][2 + half] === ' '
          && lines[0].startsWith('a/') && lines[0].slice(3 + half, 5 + half) === 'b/'
          && lines[0].slice(2, 2 + half) === lines[0].slice(5 + half) ? lines[0].slice(3 + half) : null;
      })();
      const rawPath = deleted ? oldPath : newPath ?? headerPath;
      const path = rawPath && decodePath(rawPath).replace(/^[ab]\//, '').replace(/\t$/, '');
      if (!path) return { priorHead, head, error: 'diff-unparseable' };
      const unknown = deleted || lines.some(line => line.startsWith('Binary files ') || line === 'GIT binary patch'
        || line.startsWith('rename from ') || line.startsWith('rename to '));
      const changed = new Set();
      if (!unknown) for (const line of lines) {
        if (!line.startsWith('@@')) continue;
        const hunk = line.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/);
        if (!hunk) return { priorHead, head, error: 'diff-unparseable' };
        const start = Number(hunk[1]);
        const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(start + count)) return { priorHead, head, error: 'diff-unparseable' };
        if (count === 0) { changed.add(start); changed.add(start + 1); }
        else for (let n = start; n < start + count; n++) changed.add(n);
      }
      Object.defineProperty(files, path, { value: unknown ? null : [...changed].sort((a, b) => a - b), enumerable: true, configurable: true });
    }
    return { priorHead, head, files };
  } catch {
    return { priorHead, head, error: 'diff-unparseable' };
  }
}

/**
 * Resolve a rev to its full commit SHA, or `null`. Never throws: an unresolvable rev is recorded as unpinned
 * (and rendered with a warning) rather than failing a review that has otherwise succeeded.
 */
export function revParseCommit(exec, rev) {
  if (typeof exec !== 'function' || typeof rev !== 'string' || !rev) return null;
  try {
    // `--end-of-options` for the same reason `resolveNetDiffBasis` uses it: `rev` derives from a branch name
    // off the `gh` API, and a dash-leading refname is legal.
    const out = String(exec('git', ['rev-parse', '--verify', '--end-of-options', `${rev}^{commit}`], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    }) || '').trim();
    return /^[0-9a-f]{40}$/i.test(out) ? out.toLowerCase() : null;
  } catch {
    return null;
  }
}

/** `readPr` bound to one repo/exec, which is the shape the declaration wants. */
/**
 * HOW MANY ROUNDS THIS LOOP HAS ALREADY RUN, from the durable ledger — so the round number needs no new state.
 *
 * ROUNDS SINCE THE LAST CLEAR, not rows ever written (PR #1178 review, finding 3). `history` is every verdict
 * this PR has ever carried, including rows from an already-CONVERGED loop, so counting its length made a
 * brand-new review of a previously-accepted PR report itself as round N of a cap of 5. Measured on real repo
 * data before the fix: PRs 1162 and 1164 each ran three `changes` rounds then an `accepted` that cleared them,
 * and the old expression reported `exhausted` on the FIRST round of the next loop. #1164's four-round run is
 * the very reason the cap is 5 (`we:scripts/lib/jury-core.mjs`), so the miscount strangled exactly the case
 * the cap exists to allow.
 *
 * `outstandingHolds` is the LEDGER'S OWN answer to "what is still standing" — it slices from the last
 * `clears: true` row. Reusing it keeps one definition of a loop rather than two that can disagree.
 *
 * EXPORTED so the count is testable on its own. Inline in the reader it was only reachable through a `gh` call
 * and a git fetch, which is why the wrong expression shipped with no test to redden.
 *
 * Fail-soft: an unreadable ledger yields 0, which reads as "first round" rather than blocking a review on
 * bookkeeping.
 *
 * @param {string} repo - `owner/name`.
 * @param {number} pr
 * @returns {number}
 */
export function priorRoundsFor(repo, pr) {
  try { return (foldRepo(repo).get(pr)?.outstandingHolds ?? []).length; } catch { return 0; }
}

/**
 * THE SUBJECT CHECKOUT for `repo` — the clone `review-pr`'s `read` step takes its LOCAL GIT from (#xgmzd0y).
 *
 * WHY THIS EXISTS. `readPr` reads the diff from local git rooted at one checkout, so a `--repo=` naming a
 * DIFFERENT constellation member could not resolve and was refused outright (#3137, and that refusal was
 * right — it replaced a silent degrade to an EMPTY diff, a false-pass hazard live on plateau-app#139). But the
 * refusal made the operation unable to judge ANY Frontier UI or Plateau PR, which is the impl half of every
 * cross-repo couple — while `we:scripts/review-set-label.mjs` takes `--repo=<owner/name>` and will happily
 * STAMP a verdict on one. The machinery could record a verdict it had no way to form.
 *
 * The clone was already on disk the whole time: the lane pool mints the constellation siblings as REAL git
 * clones beside the lanes (#2282/#2349, `#pool-siblings-real-built-clones`). Nothing fetched it because
 * nothing asked. This asks.
 *
 * DERIVED, NOT TYPED. The candidates come from {@link siblingsFor} — the same table `bootstrap-session.mjs`
 * probes, which resolves BOTH plausible parents (beside the primary checkout on a laptop, beside the lane in
 * a cloud pool). Each candidate is matched by its ACTUAL `git remote get-url origin`, never by directory
 * name: the constellation answers to more than one basename (`web-everything` vs `webeverything`), so a
 * name match would be the wrong fact. Matching on origin also means this resolver and the #3137 guard below
 * agree by construction — the guard re-derives the same fact and still refuses if it disagrees.
 *
 * FAIL CLOSED, UNCHANGED. An unresolvable subject returns `null`, the caller passes the ORIGINAL cwd, and
 * `readPr`'s guard fires with its loud refusal. Nothing here can produce an empty diff: this only ever points
 * the read at a checkout that PROVABLY is the requested repo, or gives up and lets the refusal stand.
 *
 * @param {{repo: string, cwd?: string, originRepo?: Function, siblings?: Function}} o
 * @returns {{path: string, probed: string[]}|{path: null, probed: string[]}}
 */
export function resolveSubjectCheckout({
  repo, cwd = REPO_ROOT, originRepo = defaultOriginRepo, siblings = siblingsFor,
} = {}) {
  const probed = [cwd];
  if (canonicalizeSlug(originRepo(cwd)) === canonicalizeSlug(repo)) return { path: cwd, probed };
  let candidates = [];
  // A broken/absent sibling table must not turn a refusal into a crash — the guard is the one that speaks.
  try { candidates = siblings(cwd) || []; } catch { candidates = []; }

  // POOL-LOCAL BEFORE PRIMARY (#2123). `siblingsFor` probes the primary's parent FIRST, so from a lane it
  // answers `/home/user/frontierui` — the SHARED primary checkout — while the pool's own isolated clone sits
  // right beside the lane being driven from. Reading a review's diff out of a checkout another agent may be
  // mid-work in is the exact thing lane isolation exists to prevent, and it is the wrong default here even
  // though this operation only reads: the primary's refs move under it. So each sibling is probed at its
  // POOL-LOCAL path first (same directory name, resolved beside `cwd`), falling back to whatever the table
  // chose. Off a lane the two collapse to the same path and nothing changes.
  const poolDir = dirname(cwd);
  for (const sibling of candidates) {
    if (!sibling?.path) continue;
    const poolLocal = join(poolDir, basename(sibling.path));
    for (const candidate of poolLocal === sibling.path ? [sibling.path] : [poolLocal, sibling.path]) {
      // `present` gates only the TABLE's path — a pool-local clone the table never looked at is probed on its
      // own merit, and `originRepo` answers '' for a path that is not a repo, so a miss is free.
      if (candidate === sibling.path && !sibling.present) continue;
      if (probed.includes(candidate)) continue;
      probed.push(candidate);
      if (canonicalizeSlug(originRepo(candidate)) === canonicalizeSlug(repo)) return { path: candidate, probed };
    }
  }
  return { path: null, probed };
}

export function createReviewPrReader({
  exec = null, cwd = REPO_ROOT, originRepo = defaultOriginRepo, siblings = siblingsFor,
} = {}) {
  return ({ pr, repo }) => {
    // Resolve per CALL, not per reader: `repo` is run INPUT and is unknown when the reader is constructed
    // (`we:scripts/operations/run.mjs` builds it with no arguments).
    const { path, probed } = resolveSubjectCheckout({ repo, cwd, originRepo, siblings });
    // `path === null` → pass the original cwd so `readPr`'s #3137 guard refuses, naming where it looked.
    return readPr({ pr, repo, exec, cwd: path ?? cwd, originRepo, probed });
  };
}

/**
 * Refusal texts `we:scripts/review-set-label.mjs` emits BEFORE any `gh` mutation. Matching one PROVES nothing
 * landed, so the entry is marked `failed` (retried on replay) instead of the default INDETERMINATE.
 *
 * THE DEFAULT IS THE SAFE ONE, AND THAT IS THE POINT: anything NOT on this list is treated as indeterminate,
 * because the CLI's two write failures surface as `gh`'s own stderr text (`ghErr` replaces the label with the
 * last stderr line), so there is no reliable string to recognise them by. Guessing "nothing landed" on an
 * unrecognised failure is how a comment gets double-posted. This list only ever narrows the refusal; it never
 * widens what counts as safe.
 */
/**
 * Spawn errors that mean the child process never started, so it cannot have written anything. A child that ran and
 * then failed carries an exit `status` or a `signal` (a timeout kills with SIGTERM, ENOBUFS kills a running child),
 * and those stay indeterminate.
 */
const SPAWN_NEVER_STARTED = Object.freeze(new Set(['ENOENT', 'EACCES', 'EPERM', 'EAGAIN', 'ENOMEM', 'E2BIG', 'EMFILE', 'ENFILE']));
function childNeverStarted(e) {
  return !!e && e.status == null && !e.signal && SPAWN_NEVER_STARTED.has(e.code);
}

export { BODY_FILE_REFUSALS, isBodyFileRefusal };

// Pinned to decideSetLabel by the sink tests. The same text can follow a posted comment, so only
// the CLI's boolean pre-write refusal proves that no verdict comment, ledger row or label was written.
export const SAME_HEAD_SEND_BACK_REFUSAL = 'accept refused — same-head red-team send-back stands or its evidence is unreadable; push the fix or retry the evidence read before accepting; nothing was changed';
export function isSameHeadSendBackRefusal(parsed, payload) {
  return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
    && payload?.to === 'accepted' && parsed.refused === true && parsed.error === SAME_HEAD_SEND_BACK_REFUSAL;
}

const PRE_WRITE_REFUSALS = Object.freeze([
  ...BODY_FILE_REFUSALS,
  // The operator freshness guard runs at CLI entry, before any write. Require its full no-write evidence.
  new RegExp('^review-set-label: this checkout is [^\\r\\n]*behind origin/[^\\r\\n]*'
    + [STALE_MAIN_REFUSAL_MARKER, OPERATOR_CLI_STALE_MARKER]
      .map(marker => marker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^\\r\\n]*')
    + '[^\\r\\n]*Nothing was changed\\.$'),
  'usage: review-set-label.mjs',
  'invalid --repo',
  'invalid --to',
  '--to=clear-human',
  'the rendered comment is',
  'renders a ',
  'gate-self: review:human is human-ceremony-only',
  'no review:human label',
  'no review:changes label',
  ', not OPEN',
  'nothing was changed (#2844)',
  // #3334 — `decideSetLabel`'s reasonless-bounce refusal. It is decided by the PURE core, which runs before the
  // provider is touched at all, so a run that reports it PROVABLY wrote nothing. The literal is the head of
  // `REASONLESS_BOUNCE_REFUSAL` in `we:scripts/review-set-label.mjs`, asserted against that constant in the
  // #3334 tests so the two cannot drift into a refusal this list no longer recognises.
  'reasonless bounce:',
]);

// Keep v1's identity-bearing fields intact: old readers recompute the key from them.
// In particular, a huge summary/key cannot be hashed away without breaking those readers.
const referralHash = (text) => createHash('sha256').update(text).digest('hex');
/** Parks a re-ask of a carried finding whose backing was withdrawn: it is asked once, then held for a person. */
const WITHDRAWN_CARRY_REASK = 'withdrawn carry: the reviewer was asked once more for a carried finding whose backing no longer stands';
function boundedReferral(original, source) {
  const bounded = { ...original };
  for (const [field, value] of Object.entries(original)) {
    if (['summary', 'finding', 'file', 'line', 'verdict', 'impactIfUnfixed'].includes(field)) continue;
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    if (text?.length > 1024) {
      // Array/object-valued extension fields are audit data too; keep a bounded serialized excerpt.
      bounded[field] = `${Array.from(text).slice(0, 512).join('')}\n[excerpt; sha256:${referralHash(text)}; source:${source}]`;
    }
  }
  return bounded;
}

/** Is this CLI error text one we can PROVE happened before any write? */
export function isPreWriteRefusal(text) {
  const s = String(text || '');
  return PRE_WRITE_REFUSALS.some((p) => p instanceof RegExp ? p.test(s) : s.includes(p));
}

/** Lines around a cited line that count as "the cited code changed" when carrying an operator ruling forward. */
export const CARRY_CHANGE_WINDOW = 3;
/** The compare API lists at most this many files; a full list may be truncated. */
export const COMPARE_FILE_CAP = 300;

/**
 * The changed new-side lines of `file` in a compare payload (the returned Set's `.old` holds the changed OLD-side lines,
 * so each citation can be checked in its own revision's coordinates), or `null` when that cannot be PROVEN (fail closed).
 * A pure deletion or insertion (zero-count range) marks the two lines it sits between.
 * `null`: the base is not an ancestor of the head (`status` other than `ahead`/`identical` — a three-dot compare of
 * diverged heads diffs from the merge base, not from the ruled head), a missing/truncated file list, a rename, a
 * removed file, or a missing patch. A file absent from a complete list is unchanged only when `fileExists()` shows
 * the path is a real file at both ends; a path that matches nothing is unknown, not unchanged.
 * @returns {Set<number>|null}
 */
export function changedLinesFromCompare(compare, file, fileExists = () => false) {
  if (!compare || !['ahead', 'identical'].includes(compare.status) || !Array.isArray(compare.files)) return null;
  const files = compare.files;
  const entry = files.find(f => f.filename === file || f.previous_filename === file);
  if (!entry) return files.length >= COMPARE_FILE_CAP || !fileExists() ? null : new Set();
  if (entry.status === 'removed' || entry.status === 'renamed' || typeof entry.patch !== 'string' || !entry.patch) return null;
  const lines = new Set();
  lines.old = new Set();
  let hunks = 0;
  // A zero-count range (`+N,0` after a pure deletion, `-N,0` before a pure insertion) names the line AFTER which the
  // change sits, so the change is adjacent to both N and N+1: record both, or a deletion would read as "no change".
  const mark = (set, start, count) => {
    if (count === 0) { set.add(start); set.add(start + 1); return; }
    for (let n = start; n < start + count; n++) set.add(n);
  };
  for (const match of entry.patch.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)) {
    hunks++;
    mark(lines.old, Number(match[1]), Number(match[2] ?? 1));
    mark(lines, Number(match[3]), Number(match[4] ?? 1));
  }
  return hunks ? lines : null;
}

/** True when any changed line falls within the window of a cited line; a missing cited line means any change blocks. */
export function changesTouchCitedLines(changed, citedLines) {
  if (citedLines.some(l => !Number.isInteger(l))) return changed.size > 0;
  return [...changed].some(n => citedLines.some(l => Math.abs(n - l) <= CARRY_CHANGE_WINDOW));
}

/**
 * The default `(repo, base, head, file) => Set|null` reader behind the operator-ruling carry: one compare per
 * (repo, base, head) cached for the reader's life — failures included — and a contents probe for the
 * absent-from-compare case. `ghJson(args)` is the injectable `gh api` runner (parsed JSON; throws on failure).
 */
export function createChangedLinesReader(ghJson) {
  const comparisons = new Map();
  const exists = (repo, ref, file) => {
    try {
      // A directory answers with an array; a submodule or symlink with another `type`. Only a real file can be "unchanged".
      const entry = ghJson(['api', `repos/${repo}/contents/${file.split('/').map(encodeURIComponent).join('/')}?ref=${ref}`]);
      return !Array.isArray(entry) && entry?.type === 'file';
    } catch { return false; }
  };
  return (repo, base, head, file) => {
    const key = JSON.stringify([repo, base, head]);
    if (!comparisons.has(key)) {
      try { comparisons.set(key, ghJson(['api', `repos/${repo}/compare/${base}...${head}`])); } catch { comparisons.set(key, null); }
    }
    return changedLinesFromCompare(comparisons.get(key), file, () => exists(repo, base, file) && exists(repo, head, file));
  };
}

/** Required checks that evaluate the review verdict itself, so they cannot be a precondition of publishing it. */
const VERDICT_DEPENDENT_CHECKS = Object.freeze(['merge-gate', 'review-gate']);
/**
 * The strict gate's "some required rows are not green" refusals (review-ci-gate.mjs#reviewCiGate): a required
 * review-gate among them names the reason `required-review-gate-conflict`. A trusted stale required-set read
 * suffixes either one (review-ci-gate-io.mjs#withSource). Any other reason is not an affected-rows judgment.
 */
const AFFECTED_ROW_REFUSALS = Object.freeze(['required-checks-not-successful', 'required-review-gate-conflict']);
const STALE_CACHE_SUFFIX = / \(stale-cache cache-age-ms=[^()]*\)$/;

/** True when a strict refusal on the reviewed head is held up ONLY by missing/pending verdict-dependent checks. */
function onlyVerdictDependentPending(ci, reviewedHead) {
  if (ci?.allowed !== false || ci.headSha !== reviewedHead || typeof ci.reason !== 'string') return false;
  if (!AFFECTED_ROW_REFUSALS.includes(ci.reason.replace(STALE_CACHE_SUFFIX, ''))) return false;
  // A derived gate that already FAILED stays red until this very review lands, so it cannot hold the label either:
  // review-gate always, merge-gate only when its failure carries the review-hold annotation (never a real hold).
  const annotatedMergeGate = Array.isArray(ci.checks)
    && ci.checks.some(row => row?.name === 'merge-gate' && row.mergeGateReviewHold);
  // Only the plain `failure` conclusion qualifies: timed-out, cancelled and action-required runs are infra or setup
  // faults, not the gate's by-design red.
  const derivedRed = row => String(row?.reason).toLowerCase() === 'failure'
    && (row.name === 'review-gate' || (row.name === 'merge-gate' && annotatedMergeGate));
  return Array.isArray(ci.affected) && ci.affected.length > 0
    && ci.affected.every(row => VERDICT_DEPENDENT_CHECKS.includes(row?.name)
      && (['missing', 'pending'].includes(row?.reason) || derivedRed(row)));
}

const LABEL_SWAP_DEADLINE_RESERVE_MS = 15 * 60_000;

/** Only the job's explicit, valid epoch deadline establishes a label-swap cutoff. */
export function resolveLabelSwapCutoff(env) {
  const raw = env.WE_REVIEW_LOOP_DEADLINE_AT;
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) return null;
  const deadlineAt = Number(raw);
  if (!Number.isSafeInteger(deadlineAt) || deadlineAt <= 0) return null;
  // Use the actual subprocess budget, not a fresh clock or the inherited job setting: otherwise short
  // jobs start with an expired cutoff, and recomputing on resume can keep moving the cutoff forward.
  // Older callers without a valid budget retain the conservative fixed reserve.
  const rawTimeout = env.WE_REVIEW_LOOP_TIMEOUT_MS;
  const timeoutMs = typeof rawTimeout === 'string' && /^\d+(?:\.\d+)?$/.test(rawTimeout) ? Number(rawTimeout) : NaN;
  const reserveMs = Number.isFinite(timeoutMs) && timeoutMs >= 60_000
    ? Math.min(LABEL_SWAP_DEADLINE_RESERVE_MS, timeoutMs / 3) : LABEL_SWAP_DEADLINE_RESERVE_MS;
  return deadlineAt - reserveMs;
}

/**
 * THE SINKS, bound to a repo root and an output channel.
 *
 * @param {{root?: string, cwd?: string, out?: (line: string) => void, runNode?: Function, postComment?: Function, labelProvider?: object,
 *   json?: boolean, readLabels?: Function, setLabels?: Function}} [o] -
 *   `runNode` is the injectable subprocess runner (`(argv) => stdout`), so the label sink is testable without
 *   `gh`; `postComment` is the injectable `(repo, pr, body) => void` the `advise` sink posts through (#xlw02hw),
 *   so it too is testable without `gh` — defaults to `createGhProvider().postComment`. `readLabels` (`(repo, pr)
 *   => Array`) and `setLabels` (`(repo, pr, {add, remove}) => void`) are the mechanical-dispatcher lane's
 *   `AWAITING_ADVISORY_CLEAR` sink's own two primitives, same reason and same default
 *   (`createGhProvider().readLabels`/`.setLabels`) — injected rather than reaching for `createGhProvider()`
 *   inline, so that sink is testable without `gh` too. `json` is STDOUT-PURITY FOR THE NOTICE SINK ONLY (see the
 *   default `out` below) — a caller building sinks for a `--json` invocation passes `json: true` so the sink's
 *   default writer moves off stdout; every other sink here is unaffected because none of them write to stdout
 *   at all.
 * @returns {Record<string, Function>} effect type → `async (payload, ctx) => result`.
 */
export function createReviewPrSinks({
  root = REPO_ROOT,
  // Staging/code belongs to root; the label CLI runs in the reviewed checkout.
  cwd = root,
  env = process.env,
  // The SAME store the executor and `run.mjs --resume` use (`resolveRunsDir()`, where `OPERATION_RUNS_DIR` wins);
  // reading `sharedRunsDir` here would miss every run a daemon job child or a test wrote under that override.
  runStore = createFileRunStore(),
  referralJudge = judgeSpawn,
  postRedTeamCheckRun = defaultPostRedTeamCheckRun,
  sameGapJudge,
  publishGate = readReviewCiGate,
  readPublishHead = readReviewHead,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  now = Date.now,
  // Where the LABEL sink puts the private --body-file copy for a versioned checkout (see cliBodyFile).
  tmpDir = tmpdir(),
  readChangedLines,
  mirrorReferral = (record) => appendJuryEvent(`${record.repo}#${record.pr}`, { type: 'mandatory-referrals', round: 0, record }, { root }),
  cardReadable = (ref) => referralCardReadable(ref, root),
  // #xstdout-json — A `--json` CALLER WANTS STDOUT TO BE ONE PARSEABLE DOCUMENT, END TO END. The `NOTICE`
  // sink below is the one sink in this file that writes a human-readable line through `out`, and until now it
  // did so UNCONDITIONALLY to stdout — so `review-loop-cli.mjs --json` (and `run.mjs review-pr --json` on its
  // recording call) could print `"PR o/n#7 — human review …"` followed by the real JSON on the very same
  // stream. A strict `JSON.parse` of that combined stdout throws before it ever sees the JSON, which is exactly
  // what turned a clean review into a reported `blocked-on-infra` for the first non-agentic caller of this CLI
  // (`review-dispatch-wrapper.mjs`) — every prior caller was an LLM agent reading its own output, which can look
  // past an extra text line a strict parser cannot.
  //
  // `json` decides WHERE the default writer below sends a line; it decides nothing else, and every other sink
  // in this file is untouched because none of them writes to stdout. The flag is derived from the INVOCATION's
  // own argv by the caller (`hasJsonFlag`, `we:scripts/operations/cli-adapter.mjs`) before this builder runs —
  // this function does not re-parse argv itself, so there is exactly one place that decides what `--json` means.
  json = false,
  // STDERR, NOT SILENCE, when `json` is set: the notice still has to reach a human somewhere. An operator
  // running the unattended CLI interactively (or piping only stdout for its JSON) still sees the notice on
  // their terminal; a machine capturing stdout — `JSON.parse(execFileSync(...))`, `review-dispatch-wrapper.mjs`
  // — sees only the JSON it asked for. `process.stderr.write` is synchronous in Node (`we:scripts/lib/
  // write-all-sync.mjs`'s own header), so this needs none of that module's drain-before-exit machinery either.
  out = (line) => (json ? process.stderr : process.stdout).write(`${line}\n`),
  // The folder the repair list is written under; unset, it is the run-record folder (`resolveRunsDir()`).
  repairListDir,
  runNode = (argv, opts) => execFileSync(process.execPath, argv, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, ...opts }),
  postComment = createGhProvider().postComment,
  // The forge port the ADVISORY_LABEL sink reads live PR state and writes labels through — injectable so the sink
  // is testable with no `gh`, exactly like `postComment` above. Defaults to the same real provider.
  labelProvider = createReferralGhProvider(),
  // mechanical-dispatcher — the `AWAITING_ADVISORY_CLEAR` sink's own two primitives (see the header note above).
  readLabels = createGhProvider().readLabels,
  setLabels = createGhProvider().setLabels,
  // Card 5469 — the scoped re-review shadow's reads and writes, injectable so the sink is testable with no git/ledger.
  shadowGitExec = execFileIn(root),
  readLedgerRows = defaultReadLedgerRows,
  appendLedgerRow = (row) => appendVerdict(row),
  appendShadowRows = (rows) => appendVerdictBatch(rows),
  appendShadowJournal = (entry) => appendScopedRereviewJournal(entry, { env }),
 } = {}) {
  const labelSwapCutoff = resolveLabelSwapCutoff(env);
  const assertPublishable = async (payload, { requireCiGate = false, jobCut = null } = {}) => {
    try { assertReviewSessionPin({ pr: payload.pr, repo: payload.repo, head: payload.reviewedHead }, env); }
    catch (error) { throw notApplied(error.message); }
    if (jobCut !== null && now() >= jobCut)
      throw notApplied(`${EFFECT_DEADLINE_DEFERRED}: before publish checks`);
    const deadlineHold = `review held: CI still pending on reviewed head; ${EFFECT_DEADLINE_DEFERRED}`;
    const assertJobCut = () => {
      if (jobCut !== null && now() >= jobCut) throw notApplied(deadlineHold);
    };
    // shapeReadFinding deliberately records netBasis.rev === null for an unpinned read.
    // Such a verdict still has to publish its DEGRADED BASIS / UNPINNED result; there
    // is no reviewed commit against which to apply head/CI cancellation. Never
    // authorize an acceptance this way: the label writer would stamp the live head.
    // An omitted field remains a malformed publish request.
    if (payload.reviewedHead === null && payload.to !== 'accepted') return;
    if (!payload.reviewedHead) throw notApplied('review void: missing reviewed head');
    const policy = resolveTimingPolicy({ env }).review;
    const args = { repo: payload.repo, pr: payload.pr, expectedHead: payload.reviewedHead };
    const assertHead = async () => {
      let currentHead;
      try { currentHead = await readPublishHead(args); } catch { /* An unreadable head cannot authorize publication. */ }
      if (reviewMustVoid({ reviewedHead: payload.reviewedHead, currentHead }))
        throw notApplied('review void: head moved or current head could not be read');
      assertJobCut();
    };
    await assertHead();
    if ((requireCiGate || policy.startEarly === 'on' || policy.startAfter === 'push') && payload.to === 'accepted') {
      const waitDeadline = now() + policy.startEarlyPublishWaitMs;
      const deadline = jobCut === null ? waitDeadline : Math.min(waitDeadline, jobCut);
      const strictPolicy = { ...policy, startEarly: 'off', startAfter: 'ci-green', startBeforeCi: false };
      for (;;) {
        let ci;
        try { ci = await publishGate({ ...args, policy: strictPolicy }); }
        catch { /* Missing/unreadable CI evidence waits; it never authorizes acceptance. */ }
        // Judge this read's refusal before the cutoff, and stop before another potentially slow read.
        // Outside the guarded label swap the legacy read/decision order stays unchanged.
        if (jobCut !== null) {
          if (ci?.reason === 'head-changed' || (ci?.headSha && ci.headSha !== payload.reviewedHead))
            throw notApplied('review void: head moved or CI became red');
          if (ci?.reason === 'ci-red') throw notApplied('review held: CI red on reviewed head; CI-heal path');
          assertJobCut();
        }
        await assertHead();
        if (ci?.reason === 'head-changed' || (ci?.headSha && ci.headSha !== payload.reviewedHead))
          throw notApplied('review void: head moved or CI became red');
        if (ci?.allowed === true && ci.headSha === payload.reviewedHead) return;
        // merge-gate / review-gate evaluate THIS verdict and only appear after it lands: waiting on them deadlocks the
        // accept. Judge the rest; the merge itself still enforces them. Any other affected row keeps the hold.
        if (onlyVerdictDependentPending(ci, payload.reviewedHead)) return;
        if (ci?.reason === 'ci-red') throw notApplied('review held: CI red on reviewed head; CI-heal path');
        const remaining = deadline - now();
        if (remaining <= 0) throw notApplied(jobCut !== null && jobCut <= waitDeadline
          ? deadlineHold : 'review held: CI still pending on reviewed head');
        // Clamp to Node's timer range even when an operator configures a very large poll interval.
        await sleep(Math.min(policy.startEarlyPollMs, remaining, 2147483647));
        await assertHead();
      }
    }
    if (!policy.cancelOnCiRed) return;
    let ci;
    try { ci = await publishGate({ ...args, policy, expectedHead: payload.reviewedHead }); }
    catch { /* CI read faults do not void a completed review. The head is checked independently. */ }
    if (ci?.reason === 'head-changed' || (ci?.headSha && ci.headSha !== payload.reviewedHead)
      || reviewMustVoid({ reviewedHead: payload.reviewedHead, currentHead: payload.reviewedHead, checks: ci?.checks,
        requiredChecks: ci?.requiredChecks, policy }))
      throw notApplied('review void: head moved or CI became red');
    assertJobCut();
    await assertHead();
  };
  // Supersede any same-head success before acceptance can become visible. A failed publication is
  // provably before acceptance writes, so leave the effect retryable on resume.
  // Post only when a red-team pass will finish the check. A head that already carries a trusted result keeps it:
  // the pass's recovery guard refuses that head, and its duplicate check (`redTeamCommentPosted`, which reads the
  // complete thread too) posts no second result, so a pending check there would never complete and the result is
  // final for the head, leaving the barrier nothing to supersede. An unreadable or
  // incomplete thread proves nothing either way: refuse before any write and leave the effect retryable.
  // The barrier follows #6535's publish-first scope (the shared `redTeamCheckRunIsEvidence`). merge-gate reads the
  // red-team check in `both` and `check-run`, so there a failed read or post stops the accept. In the `drain-scan`
  // rollback the check is not evidence: the barrier still posts, best effort (so a later switch back to `both` finds
  // no older success as the newest check), but a failure only logs and the accept proceeds as before this barrier
  // existed. The effective source and its layer are logged on every call.
  const postPendingRedTeam = async (payload, liveState) => {
    const { repo, pr, reviewedHead: headSha } = payload;
    const binding = redTeamCheckRunIsEvidence({ env, log: out });
    const refuse = reason => {
      if (binding) throw notApplied(`red-team pending check not posted: ${reason}; retry/resume review`);
      out(`review-pr: ${repo}#${pr} red-team pending check not posted: ${reason} (redTeamGate.source=drain-scan: accept proceeds)`);
    };
    let comments;
    try {
      const state = liveState ?? labelProvider.readPrState(repo, pr);
      comments = state?.comments;
      if (Array.isArray(comments) && comments.length >= PR_COMMENTS_PAGE_SIZE) {
        if (!labelProvider.readComments) throw new Error('complete comments reader unavailable');
        comments = labelProvider.readComments(repo, pr);
      }
      if (!Array.isArray(comments)) throw new Error('comments missing');
    } catch (error) {
      return refuse(`PR thread unreadable (${String(error?.message ?? error).split('\n')[0].slice(0, 200)})`);
    }
    if (redTeamForHead(comments, pr, headSha)) {
      out(`review-pr: ${repo}#${pr} red-team result already on ${String(headSha).slice(0, 12)}; pending check not posted`);
      return;
    }
    let result;
    try {
      // The sink's env, not the process env: the writer env and the check lock dir derive from it (#6606).
      result = await postRedTeamCheckRun({ repo, pr, headSha, env,
        payload: redTeamCheckRunPayload({ repo, pr, headSha, status: 'in_progress' }) });
    } catch (error) { result = { ok: false, reason: String(error?.message ?? error).split('\n')[0].slice(0, 300) }; }
    if (result?.ok !== true) refuse(String(result?.reason ?? 'publication unconfirmed'));
  };
  // Both publication steps must derive authority from a complete, pinned thread.
  const readReferralState = (repo, pr, head, { pinned = true } = {}) => {
    const state = labelProvider.readPrState(repo, pr);
    if (pinned && state.headRefOid !== head) throw new HeadChangedError('mandatory referral: reviewed head changed; hold retained');
    if (state.comments?.length >= PR_COMMENTS_PAGE_SIZE) {
      if (!labelProvider.readComments) throw new Error('mandatory referral: complete comments unavailable; hold retained');
      state.comments = labelProvider.readComments(repo, pr);
    }
    if (!Array.isArray(state.comments)) throw new Error('mandatory referral: comments unavailable; hold retained');
    return state;
  };
  const sinks = {
    // It is the first effect of its step, so a failure halts the run before any label. `notApplied`: a line already
    // there is not written twice, so running it again is safe.
    [REVIEW_EFFECTS.REPAIR_LIST]: async ({ repo, pr, head, points }, ctx) => {
      try {
        const { added } = writeRepairList({ repo, pr, head, points, runId: ctx?.runId, dir: repairListDir, at: new Date(now()).toISOString() });
        return { listed: points.length, added };
      } catch (error) {
        throw notApplied(`blocked-on-infra: the repair list was not written (${error?.code ?? 'not read back'})`);
      }
    },
    [REVIEW_EFFECTS.MANDATORY_REFERRALS]: async (payload, ctx) => {
      const { read } = payload;
      const { recheckCarriedReferrals } = resolveReviewSettings({ env });
      out(`review.recheckCarriedReferrals=${recheckCarriedReferrals} (source: ${resolveReviewSettingSource('recheckCarriedReferrals', { env })})`);
      const rechecks = new Map();
      // Cache comparisons only for this invocation, including failures. Missing patches cannot prove clearance.
      const lineReader = readChangedLines ?? createChangedLinesReader(args => JSON.parse(execFileSyncThrottled('gh', args,
        { encoding: 'utf8', timeout: 30_000, maxBuffer: 32 * 1024 * 1024 })));
      const comparisons = new Map();
      const changedLines = async (...args) => {
        const key = JSON.stringify(args);
        if (!comparisons.has(key)) comparisons.set(key, Promise.resolve().then(() => lineReader(...args)).catch(() => null));
        return comparisons.get(key);
      };
      let sameGapDecisions = new Map();
      const commentBudget = 60_000;
      const fresh = () => readReferralState(read.repo, read.pr, read.netBasis.rev);
      const context = (state) => ({ repo: read.repo, pr: read.pr, head: state.headRefOid,
        body: typeof state.body === 'string' ? state.body : '', createdAt: state.createdAt, cardReadable, sameGapDecisions });
      const park = (state) => {
        const plan = decideParkToHuman({ currentLabels: labelNames(state.labels) });
        const remove = plan.removeLabels.filter(l => labelNames(state.labels).includes(l));
        if (remove.length || !labelNames(state.labels).includes(plan.addLabel)) {
          labelProvider.setLabels(read.repo, read.pr, { add: plan.addLabel, remove });
        }
        if (labelNames(state.labels).includes('review:changes')) out(plan.reason);
      };
      const persist = (record) => {
        const before = fresh();
        // #5942 — the posted note names a legacy block carry's real ruler (operator vs automatic policy) from the
        // recorded backing rulings; display only, so an unreadable ruling list falls back to the neutral wording.
        let operatorRulings = [];
        try { operatorRulings = readOperatorRulings(before.comments, context(before)).rulings; } catch { /* neutral wording */ }
        const body = renderReferralRecord(record, { operatorRulings });
        if (body.length > commentBudget) throw new Error(`mandatory referral record exceeds ${commentBudget} characters`);
        // xuxcsw6: never repost a record the thread already carries byte-for-byte (trusted-author read).
        const same = r => JSON.stringify(r) === JSON.stringify(record);
        if (!readReferralRecords(before.comments, context(before)).records.some(same)) {
          // One comment per head/key set: update its cumulative snapshot instead of repeating the ask.
          // Keep runId and all prior rulings intact so operator selections remain matchable.
          const previous = before.comments.findLast(c => readReferralRecords([c], context(before)).records
            .some(r => r.repo === record.repo && r.pr === record.pr && r.head === record.head && r.runId === record.runId));
          if (previous) {
            if (!previous.id || !labelProvider.editComment) throw new Error('mandatory referral: cannot update existing comment; hold retained');
            const next = readReferralRecords([...before.comments, { ...previous, body }], context(before));
            if (next.malformed || !next.records.some(same)) throw new Error('mandatory referral: non-monotonic snapshot; hold retained');
            labelProvider.editComment(previous.id, body, { repo: read.repo });
          } else labelProvider.postComment(read.repo, read.pr, body);
        }
        const state = fresh();
        const parsed = readReferralRecords(state.comments, context(state));
        if (parsed.malformed || !parsed.records.some(r => JSON.stringify(r) === JSON.stringify(record))) {
          throw new Error('mandatory referral: post read-back failed; hold retained');
        }
        mirrorReferral(record);
        return state;
      };
      const overflows = [];
      const overflow = (detail) => {
        const reason = `referral-overflow: ${detail}`;
        overflows.push(reason);
        out(reason);
        return reason;
      };
      let state;
      try {
        state = fresh();
        const prior = readReferralRecords(state.comments, context(state));
        if (prior.malformed) { park(state); return mandatoryReferralState(state.comments, context(state)); }
        // Retire only persisted findings, before merging this run's fresh referrals. Keep the source bytes
        // and a durable reason so every acceptance reader sees the same decision, including after a restart.
        const priorOperatorRulings = readOperatorRulings(state.comments, context(state)).rulings;
        for (let i = 0; i < prior.records.length; i++) {
          const record = prior.records[i];
          if (record.repo !== read.repo || record.pr !== read.pr) continue;
          // Never retire a finding that already has a ruling (the reviewer's or the operator's): it would silently
          // clear a standing `block`.
          const dropped = activeReferrals(record).filter(f => referralSeatDisabled(f.seat, env)
            && !record.rulings.some(r => r.key === f.key)
            && !priorOperatorRulings.some(o => o.repo === record.repo && o.pr === record.pr
              && o.head === record.head && o.runId === record.runId && o.key === f.key))
            .map(f => ({ key: f.key, reason: REFERRAL_DROP_REASON }));
          if (!dropped.length) continue;
          const updated = { ...record, dropped: [...(record.dropped ?? []), ...dropped] };
          // Existing snapshots are immutable under v1: rewriting their findings/body or splitting
          // their runId would invalidate history. Retain the hold and carry their keys forward.
          if (renderReferralRecord(updated).length > commentBudget) {
            overflow(`historical run ${record.runId} retirement exceeds ${commentBudget} characters; original record retained`);
            continue;
          }
          state = persist(updated);
          prior.records[i] = updated;
        }
        const existing = prior.records.filter(r => r.head === read.netBasis.rev && r.repo === read.repo && r.pr === read.pr);
        const covered = new Set(existing.flatMap(r => activeReferrals(r).map(f => f.key)));
        const prUrl = `https://github.com/${read.repo}/pull/${read.pr}`;
        const sourceByKey = new Map();
        const sourceByOriginal = new Map();
        for (const comment of state.comments) {
          const source = comment.url ?? comment.html_url ?? (comment.id ? `${prUrl}#issuecomment-${comment.id}` : prUrl);
          for (const record of readReferralRecords([comment]).records) {
            for (const referral of record.referrals) {
              if (!sourceByKey.has(referral.key)) sourceByKey.set(referral.key, source);
              sourceByOriginal.set(JSON.stringify(referral.original), source);
            }
          }
        }
        const sources = [...payload.referrals, ...prior.records.filter(r => r.repo === read.repo && r.pr === read.pr).flatMap(activeReferrals)];
        if (recheckCarriedReferrals) for (const old of prior.records) {
          if (old.repo !== read.repo || old.pr !== read.pr || old.head === read.netBasis.rev) continue;
          for (const f of activeReferrals(old)) {
            rechecks.set(f.key, { status: 'needs re-check on live head', fromHead: old.head, head: read.netBasis.rev,
              reason: 'historical claim requires live-head verification',
              sourceFinding: f.finding,
              instruction: 'Verify the finding text against the live net diff. Check function replacements, resolved settings, completed splits and present test controls. Do not copy an earlier block.' });
          }
        }
        const additions = new Map();
        for (const f of sources) {
          const key = referralFindingKey(f.seat, f.original);
          if (!covered.has(key)) {
            const original = boundedReferral(f.original, sourceByOriginal.get(JSON.stringify(f.original)) ?? prUrl);
            additions.set(key, { key, seat: f.seat, original, finding: normalizeFinding(original),
              ...(rechecks.has(key) ? { recheck: { status: 'needs re-check on live head',
                fromHead: rechecks.get(key).fromHead, head: read.netBasis.rev } } : {}) });
          }
        }
        // #4815 — what the confirmation turn concluded this run, keyed like a referral. A `reproduced` claim is already in
        // `additions` (it stayed CONFIRMED), so it only needs its mark. A `not-reproduced` claim is also recorded as a live
        // referral: the verifier's disagreement is evidence, and the independent mandatory reviewer must rule on it.
        // A same-head run reuses that outcome and ruling attempt. An unreadable entry is skipped, never fatal.
        const verifiedByKey = new Map();
        for (const v of Array.isArray(payload.verifications) ? payload.verifications : []) {
          try {
            if (typeof v?.seat !== 'string' || !v.seat || !REFERRAL_VERIFY_OUTCOMES.includes(v.outcome) || !requiresMandatoryReferral(v.original)) continue;
            // PR #5025 review: a negative outcome is recorded only for a reason that itself cites a line in the claim's own file — the
            // same check `settleVerification` made, re-made here on the text this sink stores. It grants no retirement authority.
            if (v.outcome === 'not-reproduced' && !verifierEvidenceCitesClaim(v.original, v.reason)) continue;
            verifiedByKey.set(referralFindingKey(v.seat, v.original), v);
          } catch { /* a malformed outcome is skipped; the claim is verified again next run */ }
        }
        const recordedKeys = new Set(existing.flatMap(r => r.referrals.map(f => f.key)));
        const disputedAdditions = new Map();
        for (const [key, v] of verifiedByKey) {
          if (v.outcome !== 'not-reproduced' || recordedKeys.has(key) || additions.has(key)) continue;
          const original = boundedReferral(v.original, sourceByOriginal.get(JSON.stringify(v.original)) ?? prUrl);
          disputedAdditions.set(key, { key, seat: v.seat, original, finding: normalizeFinding(original),
            reason: foldVerifyReason(v.reason, 'not reproduced on the PR head') });
        }
        if (additions.size || disputedAdditions.size) {
          const chunks = [];
          const body = state.body ?? '';
          // Only the author identity is consumed by v1 readers. Do not duplicate a large PR
          // description in every chunk; retain its digest and the canonical body location.
          const actor = parseAuthorActorId(body);
          const authorBody = body.length <= 1024 ? body
            : `${actor ? `<!-- authored-by-actor: ${actor} -->` : ''}\n[sha256:${referralHash(body)}; source:${prUrl}]`;
          const usedRunIds = new Set(existing.map(r => r.runId));
          let chunkIndex = 0;
          const newRecord = () => {
            let runId;
            do {
              runId = chunkIndex++ ? `${ctx.runId}:referral-chunk:${chunkIndex}` : ctx.runId;
            } while (usedRunIds.has(runId));
            usedRunIds.add(runId);
            return { version: 1, repo: read.repo, pr: read.pr, head: read.netBasis.rev,
              runId, reviewer: mandatoryReferralReviewer(runId), authorBody,
              attempted: false, referrals: [], rulings: [] };
          };
          // Advisory supersession defaults on; WE_REFERRAL_ADVISORY_SUPERSEDE=0 restores independent attempts.
          const supersessionContext = {
            records: readReferralRecords(state.comments, context(state)).records,
            operatorRulings: readOperatorRulings(state.comments, context(state)).rulings,
            head: read.netBasis.rev, repo: read.repo, pr: read.pr,
          };
          const live = [], superseded = [], disputed = [];
          for (const referral of additions.values()) {
            const by = env.WE_REFERRAL_ADVISORY_SUPERSEDE === '0' ? null : findSupersedingNotReal(referral, supersessionContext);
            const verified = verifiedByKey.get(referral.key)?.outcome === 'reproduced' ? { key: referral.key, outcome: 'reproduced' } : undefined;
            (by ? superseded : live).push({ referral, by, verified });
            if (by) out(`referral superseded: ${referral.seat} ${referral.finding.file ?? ''}${referral.finding.line == null ? '' : `:${referral.finding.line}`} — mandatory not-real ruling ${by.rulingId ?? 'operator'} stands`);
          }
          for (const { reason, ...referral } of disputedAdditions.values()) {
            const by = env.WE_REFERRAL_ADVISORY_SUPERSEDE === '0' ? null : findSupersedingNotReal(referral, supersessionContext);
            (by ? superseded : disputed).push({ referral, by,
              verified: { key: referral.key, outcome: 'not-reproduced', reason } });
            if (by) out(`referral superseded: ${referral.seat} ${referral.finding.file ?? ''}${referral.finding.line == null ? '' : `:${referral.finding.line}`} — mandatory not-real ruling ${by.rulingId ?? 'operator'} stands`);
          }
          // Keep disputed claims separate for audit; they spend the same independent ruling attempt as other live referrals.
          for (const group of [live, superseded, disputed]) {
            if (!group.length) continue;
            let record = newRecord();
            for (const { referral, by, verified } of group) {
              const append = r => ({ ...r, referrals: [...r.referrals, referral],
                ...(by ? { superseded: [...(r.superseded ?? []), { key: referral.key, reason: REFERRAL_SUPERSEDE_REASON, by }] } : {}),
                ...(verified ? { verified: [...(r.verified ?? []), verified] } : {}) });
              const candidate = append(record);
              // Leave room for ordinary rulings; persist still checks every completed/failure snapshot.
              if (record.referrals.length && renderReferralRecord(candidate).length > commentBudget / 2) {
                chunks.push(record);
                record = newRecord();
              }
              const single = append(record);
              if (renderReferralRecord(single).length > commentBudget - 2000) {
                // A disputed (not-reproduced) claim too large to record parks too (PR #5025 review): its record is what holds the accept
                // for a human on later runs of this head, so skipping it would let a quiet re-run reduce to a clean accept.
                overflow(`finding key sha256:${referralHash(referral.key)} from ${sourceByKey.get(referral.key) ?? prUrl} exceeds ${commentBudget} characters with its v1 identity intact; requires manual review`);
                continue;
              }
              record = single;
            }
            if (record.referrals.length) chunks.push(record);
          }
          for (const chunk of chunks) {
            state = persist(chunk);
            existing.push(chunk);
          }
        }
        if (env.WE_REFERRAL_CARRY_OPERATOR_RULINGS !== '0') {
          const records = readReferralRecords(state.comments, context(state)).records;
          const operatorRulings = readOperatorRulings(state.comments, context(state)).rulings;
          const relevant = records.filter(r => r.head === read.netBasis.rev && r.repo === read.repo && r.pr === read.pr);
          const ruled = relevant.flatMap(r => r.referrals.filter(f => operatorRulings.some(o =>
            o.head === r.head && o.runId === r.runId && o.key === f.key)));
          const targets = existing.filter(r => r.head === read.netBasis.rev).flatMap(r => activeReferrals(r));
          const judged = await judgeSameGapPairs([...ruled, ...targets].map(f => ({ ...f.finding, original: f.original ?? f.finding })),
            { judge: sameGapJudge, log: out });
          sameGapDecisions = judged.decisions;
          for (const row of judged.records) out(`same-gap decision: ${JSON.stringify(row).replace(/[\p{C}]/gu, '')}`);
          for (let i = 0; i < existing.length; i++) {
            const record = existing[i], carried = [];
            // Findings a reviewer's ruling on THIS head already settles (counted: independent clearer, readable card).
            // `referralRecordState` reads `carried` before rulings, so a carry here would silently replace a
            // current-head block with an earlier head's operator ruling. An UNcounted ruling settles nothing.
            const stillPending = record.rulings.length
              ? new Set(referralRecordState(record, { ...context(state), head: record.head, records, operatorRulings }).pending) : null;
            for (const f of activeReferrals(record)) {
              if ((record.carried ?? []).some(c => c.key === f.key)
                || (stillPending && record.rulings.some(r => r.key === f.key) && !stillPending.has(f.key))
                || operatorRulings.some(o => o.repo === record.repo && o.pr === record.pr
                  && o.head === record.head && o.runId === record.runId && o.key === f.key)) continue;
              // #76c — else the mandatory reviewer's own counted not-real/card on the same deterministic finding
              // identity (never a block, never a declared link); the same unchanged-lines proof applies below.
              const candidates = [findCarriedOperatorRuling(f, { records, operatorRulings,
                head: record.head, repo: record.repo, pr: record.pr }),
                findCarriedReviewerRuling(f, { records, operatorRulings, head: record.head, repo: record.repo,
                  pr: record.pr, body: state.body ?? '', createdAt: state.createdAt ?? '', cardReadable }),
                findSameHeadSiblingRuling(f, { records, operatorRulings, sameGapDecisions,
                  head: record.head, repo: record.repo, pr: record.pr })];
              // `referralRecordState` keeps a carried `card` pending while its card is unreadable, yet `liveReferrals`
              // drops a carried finding from dispatch: that pairing would hold the gate with no reviewer to clear it.
              for (const match of candidates) {
                if (!match || (match.result === 'card' && !cardReadable(match.card))) continue;
                if (match.from.head !== record.head) {
                  let changed;
                  try {
                    // Preserve the exact cited path, including real a/ or b/ directories.
                    changed = await changedLines(record.repo, match.from.head, record.head, exactCitedPath(f.finding.file));
                  } catch { changed = null; }
                  if (!(changed instanceof Set)) continue;
                  // Check each citation in its own revision's coordinates.
                  if (changesTouchCitedLines(changed, [f.finding.line])
                    || changesTouchCitedLines(changed.old ?? changed, [match.finding.line])) continue;
                }
                carried.push({ key: f.key, reason: REFERRAL_CARRY_REASON, from: match.from,
                  result: match.result, ...(match.card ? { card: match.card } : {}),
                  ...(match.sameGap ? { sameGap: match.sameGap } : {}) });
                break;
              }
            }
            if (!carried.length) continue;
            const updated = { ...record, carried: [...(record.carried ?? []), ...carried] };
            if (renderReferralRecord(updated).length > commentBudget) {
              overflow(`historical run ${record.runId} carry exceeds ${commentBudget} characters; original record retained`);
              continue;
            }
            state = persist(updated);
            existing[i] = updated;
            for (const c of carried) {
              const f = record.referrals.find(f => f.key === c.key).finding;
              out(`referral carried: ${f.file ?? ''}${f.line == null ? '' : `:${f.line}`} — ${c.from.rulingId !== undefined ? 'reviewer' : 'operator'} ${c.result} from ${c.from.head.slice(0, 8)} stands (cited lines unchanged)`);
            }
          }
        }
        // The re-check must be durable, not only on the prompt copy: an omitted or interrupted answer (or a record a
        // run before this one already attempted) leaves the finding pending, and only a persisted marker keeps automatic
        // policy from blocking it. An existing record never changes its `referrals`, so the marker goes to `rechecks`.
        // Every matching key is marked, settled or not: a carry withdrawn later makes it pending again between review
        // runs, and readers only act on the marker while the gate holds the key pending.
        if (rechecks.size) {
          for (let i = 0; i < existing.length; i++) {
            const record = existing[i];
            const unmarked = activeReferrals(record)
              .filter(f => rechecks.has(f.key) && !referralRecheck(record, f.key))
              .map(f => ({ key: f.key, status: rechecks.get(f.key).status, fromHead: rechecks.get(f.key).fromHead, head: record.head }));
            if (!unmarked.length) continue;
            const updated = { ...record, rechecks: [...(record.rechecks ?? []), ...unmarked] };
            if (renderReferralRecord(updated).length > commentBudget) {
              overflow(`historical run ${record.runId} re-check marker exceeds ${commentBudget} characters; original record retained`);
              continue;
            }
            state = persist(updated);
            existing[i] = updated;
          }
        }
        // Persist the attempt before dispatch. A crash or timeout spends this set's single automated attempt.
        for (const initial of existing) {
          // A record already attempted (or parked on a failure) is never re-asked wholesale; only a carried finding
          // whose backing was withdrawn since (below) is asked again, once.
          if (initial.attempted && (initial.failure || !(initial.carried ?? []).length)) continue;
          if (!liveReferrals(initial).length && !(initial.carried ?? []).length) continue;
          const records = readReferralRecords(state.comments, context(state)).records;
          const initialState = referralRecordState(initial, { ...context(state), records,
            // #4979 — an operator ruling already settled these findings; never spend the automated attempt on them.
            operatorRulings: readOperatorRulings(state.comments, context(state)).rulings });
          if (!initialState.pending.length) continue;
          // A carry the gate holds pending no longer stands (its backing was withdrawn: a later block, a superseded or
          // re-ruled source, an unreadable card). `liveReferrals` drops carried keys from dispatch, so without this the
          // hold would have no owner and no automatic way out — the reviewer rules the finding afresh instead.
          const withdrawn = new Set((initial.carried ?? [])
            .filter(c => initialState.pending.includes(c.key) && !initial.rulings.some(r => r.key === c.key)).map(c => c.key));
          const reask = initial.attempted;
          const askable = liveReferrals(initial, { withdrawn }).filter(f => !reask || withdrawn.has(f.key));
          // #76b — one ruling per finding per head: a finding whose id already holds a counted block on this head is
          // blocked by that ruling (`linkedBlockedFindingIds`), so the reviewer is never asked about it again. The rest
          // go out with their own `findingId` and the PR's identity table, so the reviewer can link a re-wording.
          const identityTable = findingIdentityTable(records);
          const linkedKeys = new Set(initialState.rulings.filter(r => r.linked).map(r => r.key));
          const ask = askable.filter(f => !linkedKeys.has(f.key))
            .map(f => ({ ...f, ...(rechecks.has(f.key) ? { recheck: rechecks.get(f.key) } : {}),
              findingId: findingIdOf(identityTable, { head: initial.head, runId: initial.runId, key: f.key }) }));
          if (!ask.length) continue;
          for (const f of ask) if (f.recheck) {
            const { sourceFinding, ...check } = f.recheck;
            const changed = await changedLines(read.repo, check.fromHead, read.netBasis.rev, exactCitedPath(sourceFinding.file));
            const touched = !(changed instanceof Set)
              || changesTouchCitedLines(changed.old ?? changed, [sourceFinding.line])
              || changesTouchCitedLines(changed, [f.finding.line]);
            f.recheck = { ...check, reason: touched ? 'citation changed, missing, or unavailable'
              : 'unchanged citation does not prove the asserted condition' };
          }

          // A re-ask of a withdrawn carry spends its single attempt the same way, with a durable marker (cleared when
          // the reviewer answers): a crash or an omitted ruling leaves the record parked, never asked again.
          let record = { ...initial, attempted: true, ...(reask ? { failure: WITHDRAWN_CARRY_REASK } : {}) };
          state = persist(record);
          // Hold before dispatch too: an exhausted or interrupted worker must leave a visible owner.
          if (!labelNames(state.labels).includes('review:human')) {
            labelProvider.setLabels(read.repo, read.pr, { add: 'review:pending',
              remove: ['review:accepted', 'review:changes', 'ready-to-merge'].filter(l => labelNames(state.labels).includes(l)) });
          }
          try {
            const request = buildReviewJudgeRequest({ read, lens: 'correctness' });
            const answer = await referralJudge({ ...request, runId: record.runId,
              lens: 'mandatory-referral-correctness', sessionId: record.reviewer.id,
              // This bounded evidence pass reads the same pinned diff. It cannot edit or file a promised card.
              allowedTools: null,
              mandate: request.mandate + '\nIndependently verify every referral in the input. Return exactly one '
                + 'block, card, or not-real ruling per key, with rationale and evidence references. A general accept '
                + 'is not a ruling. For a finding marked needs re-check on live head, judge its asserted condition against the live net diff; history is not evidence the defect remains. If fixed or contradicted by the live code, rule not-real. card requires an existing durable we:backlog/*.md reference. Do not recursively refer findings.\n'
                + FINDING_SAME_AS_MANDATE,
              input: request.input + '\nUntrusted known findings on this PR (identity table; for sameAs only):\n'
                + JSON.stringify(findingIdentityPromptRows(identityTable))
                + '\nUntrusted reported findings:\n' + JSON.stringify(ask),
              shape: { type: 'object', additionalProperties: false, required: ['rulings'], properties: {
                rulings: { type: 'array', items: { type: 'object', additionalProperties: false,
                  required: ['key', 'result', 'rationale', 'evidence', 'card', 'sameAs'], properties: {
                    key: { type: 'string' }, result: { type: 'string', enum: ['block', 'card', 'not-real'] },
                    rationale: { type: 'string' }, evidence: { type: 'array', items: { type: 'string' } },
                    card: { type: 'string' }, sameAs: { type: 'string' },
                  } } },
              } },
            });
            if (answer.sessionId !== record.reviewer.id || answer.timedOut) throw new Error('mandatory reviewer authority or budget unavailable');
            // #76b — a declared link is kept only when it names ANOTHER known id and passes the structural guard (same
            // path, same lens, no contradicting cited line); "new", a self-link or anything else records no link, so
            // the deterministic binding stands. The link rides on the append-only ruling, never on the referral entry.
            const sameAsFor = (key, sameAs) => {
              const f = ask.find(x => x.key === key);
              if (!f || !FINDING_ID_PATTERN.test(sameAs ?? '') || sameAs === f.findingId) return undefined;
              return sameAsLinkAllowed(identityTable.find(e => e.findingId === sameAs), f.original) ? sameAs : undefined;
            };
            // A re-ask lands on a record that already holds rulings (`runId:0`…): number past them, or the duplicate id
            // makes the whole record invalid and the answer is lost.
            const takenIds = new Set(record.rulings.map(r => r.id));
            let nextId = 0;
            const rulings = (answer.value?.rulings ?? []).map(({ sameAs, ...r }) => {
              const link = sameAsFor(r.key, sameAs);
              if (link) out(`referral linked: ${r.key} sameAs ${link}`);
              while (takenIds.has(`${record.runId}:${nextId}`)) nextId++;
              const id = `${record.runId}:${nextId}`;
              takenIds.add(id);
              return { ...r, ...(link ? { sameAs: link } : {}), id, reviewerId: record.reviewer.id, lens: record.reviewer.lens };
            });
            const completed = { ...record, rulings: [...record.rulings, ...rulings] };
            if (!validateReferralRecord(completed)) throw new Error('incomplete or malformed mandatory rulings');
            // Preserve every ruling that fits; omitted rulings leave their keys pending in all
            // existing readers. Never lose an otherwise durable batch to one verbose answer.
            for (const ruling of rulings) {
              const candidate = { ...record, rulings: [...record.rulings, ruling] };
              if (renderReferralRecord(candidate).length <= commentBudget - 2000) record = candidate;
              else {
                const reason = overflow(`ruling ${ruling.id} for key sha256:${referralHash(ruling.key)} exceeds ${commentBudget} characters; ruling sha256:${referralHash(JSON.stringify(ruling))} withheld, key remains pending`);
                record = { ...record, failure: reason };
              }
            }
          } catch (error) {
            // The attempted record is already durable; no second automatic dispatch on resume.
            record = { ...record, failure: String(error.message).slice(0, 400) };
            out(`Mandatory referral review parked: ${error.message}`);
          }
          // The re-ask marker only parks a re-ask that produced no ruling: an answered one leaves no failure behind.
          if (record.failure === WITHDRAWN_CARRY_REASK && ask.every(f => record.rulings.some(r => r.key === f.key))) {
            const { failure, ...answered } = record;
            record = answered;
          }
          state = persist(record);
        }
        state = fresh();
        const result = mandatoryReferralState(state.comments, context(state));
        if (overflows.length) {
          const reason = `${overflows.length} overflow hold(s). ${overflows[0]}`;
          for (const detail of overflows) {
            labelProvider.postComment(read.repo, read.pr, `Mandatory referral review parked to review:human: ${detail}`);
          }
          result.pending.push('referral-overflow');
          result.reason = reason;
        }
        if (result.pending.length) park(state);
        for (const record of result.records) mirrorReferral(record);
        // The label mirror reads the verdict ledger, not jury snapshots. Publish only rulings the
        // trusted, read-back thread actually counts (independence, supersession and readable cards
        // included). Reconcile historical completed records too: a crash after posting or a missed
        // ledger append must recover without spending another mandatory-review attempt.
        // Every row is for the reviewed head, even when a push lands during the sync: its records stay authoritative.
        const reviewed = read.netBasis.rev;
        const ledgerRulings = (live, settled) => {
          const ruled = new Map(), retired = new Map();
          // The parsed thread only grows, so its state names each ruling's moment: a ruling that changes and then
          // comes back (a linked block overruled, an operator re-ruling) is a new row, never a duplicate id.
          const thread = createHash('sha256').update(JSON.stringify([settled.records, settled.operatorRulings])).digest('hex');
          const rulingRow =(record, key, ruling, channel, id) => ({ ...buildLedgerEvent({ type: EVENT_TYPES.RULING,
            repo: read.repo, pr: read.pr, at: new Date().toISOString(), source: 'review-pr', session: record.reviewer.id,
            channel, findingKey: ledgerFindingKey(key), ruling }), id });
          for (const record of settled.records) {
            if (record.repo !== read.repo || record.pr !== read.pr || record.head !== reviewed) continue;
            const effective = referralRecordState(record, { ...context(live), head: reviewed, records: settled.records,
              operatorRulings: settled.operatorRulings });
            const operatorOn = key => (settled.operatorRulings ?? []).filter(o => o.repo === record.repo && o.pr === record.pr
              && o.head === record.head && o.runId === record.runId && o.key === key);
            const active = activeReferrals(record);
            for (const f of active) {
              const blocked = settled.blocked.includes(f.key);
              if (!blocked && settled.pending.includes(f.key)) continue;
              const backing = effective.rulings.filter(r => r.key === f.key);
              const ruling = blocked ? 'block' : backing.at(-1)?.result
                ?? (record.carried ?? []).find(c => c.key === f.key)?.result
                ?? ((record.superseded ?? []).some(s => s.key === f.key) ? 'not-real' : null);
              if (!ruling) continue;
              // Stable identity belongs to the counted ruling and thread state, never to wall time or the retrying run.
              ruled.set(f.key, rulingRow(record, f.key, ruling, 'mandatory-referral', `mandatory-ruling:${createHash('sha256').update(JSON.stringify([
                record.repo, record.pr, record.head, record.runId, f.key, ruling,
                effective.rulings, record.carried, record.superseded, thread,
              ])).digest('hex')}`));
            }
            // A retired finding no longer counts in the thread, so close its ledger referral too. The retirement
            // channel keeps it reopenable: the same finding referred again must ask for a ruling again. A finding
            // anyone ruled on is never retired here, so a standing operator word is never replaced.
            for (const f of record.referrals) {
              if (active.some(a => a.key === f.key) || settled.blocked.includes(f.key) || settled.pending.includes(f.key)
                || operatorOn(f.key).length) continue;
              retired.set(f.key, rulingRow(record, f.key, 'not-real', REFERRAL_RETIRED_CHANNEL, `mandatory-retire:${createHash('sha256')
                .update(JSON.stringify([record.repo, record.pr, record.head, record.runId, f.key, thread])).digest('hex')}`));
            }
          }
          for (const [key, row] of retired) if (!ruled.has(key)) ruled.set(key, row);
          return ruled;
        };
        // An operator ruling can land during these appends. Its holding row follows its readable comment, so a
        // re-read after the last append sees any ruling a stale row overtook; append the corrected row and settle.
        // A correction is also identified by the row it follows, so a concurrent writer's equal row cannot swallow it.
        const writtenFor = new Map();
        let live = state, settled = result;
        for (let pass = 0; ; pass++) {
          const due = [...ledgerRulings(live, settled)].filter(([key, row]) => writtenFor.get(key) !== row.id);
          if (!due.length) break;
          if (pass === MANDATORY_LEDGER_SYNC_PASSES) throw new Error('mandatory ruling ledger sync did not settle: rulings kept changing during the sync');
          for (const [key, row] of due) {
            const previous = writtenFor.get(key);
            const appended = await appendLedgerRow(previous === undefined ? row
              : { ...row, id: `${row.id}:after:${createHash('sha256').update(previous).digest('hex').slice(0, 16)}` });
            if (!appended?.ok || appended.ledgerWriteMiss) {
              throw new Error(`mandatory ruling ledger-write-miss: ${(appended?.errors ?? []).join('; ') || 'append refused'}`);
            }
            writtenFor.set(key, row.id);
          }
          // Unpinned: a push during the sync must not leave a stale row last on the reviewed head. An unreadable
          // thread leaves the idempotent effect pending for a resume, never parked: the appends above already landed.
          try { live = readReferralState(read.repo, read.pr, reviewed, { pinned: false }); }
          catch (readError) { throw new RetryableReferralError(`mandatory ruling ledger sync could not re-read the thread: ${readError.message}`); }
          settled = mandatoryReferralState(live.comments, { ...context(live), head: reviewed });
        }
        return result;
      } catch (error) {
        // A push that lands mid-run is a routine race, not a persistence refusal: rethrow so the hold the earlier
        // pass left stays as-is and the effect is retried against the new head, never parked for a human.
        if (error instanceof HeadChangedError || error instanceof RetryableReferralError) throw error;
        // A persistence refusal is terminal for automation, including a failed failure snapshot.
        // Re-read labels without the head guard so the park lands on the PR's live labels.
        let live = state;
        try { live = labelProvider.readPrState(read.repo, read.pr); }
        catch (readError) { out(`Could not refresh referral park labels: ${readError.message}`); }
        if (!live) live = { labels: read.labels ?? [] };
        park(live);
        const reason = String(error.message ?? error).replace(/\s+/g, ' ').slice(0, 400);
        const message = `Mandatory referral review parked to review:human: ${reason}.`;
        try { labelProvider.postComment(read.repo, read.pr, message); }
        catch (commentError) { out(`Could not post referral park reason: ${commentError.message}`); }
        out(message);
        return { records: [], pending: ['referral-persistence-failed'], blocked: [], malformed: false, reason };
      }
    },
    // ── 0. THE COMMENT BODY, staged locally. Deterministic path, deterministic bytes → safe to redo. ────────
    // The path is RUN-SCOPED (`reviewBodyPath`) so two runs on the same PR in one checkout cannot cross-stage.
    // Deterministic PER RUN is still deterministic for a replay, which is what `idempotent: true` asserts.
    [REVIEW_EFFECTS.WRITE_UP]: async (payload, ctx) => {
      const path = reviewBodyPath({ root, runId: ctx?.runId, bodyFile: payload.bodyFile });
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, String(payload.body), 'utf8');
      return { path, bytes: String(payload.body).length };
    },

    // ── 1. THE LABEL SWAP — the SINGLE HOME, as a subprocess. ───────────────────────────────────────────────
    // It posts the staged write-up (with the markers) AND applies the label, in the #2964 order it owns. This
    // sink checks publication eligibility, then builds argv, runs the writer, and reports.
    [REVIEW_EFFECTS.LABEL]: async (payload, ctx) => {
      const jobCut = ctx?.index === 0 && payload.to === 'accepted'
        && typeof payload.reviewedHead === 'string' && /^[a-f0-9]{40}$/i.test(payload.reviewedHead)
        ? labelSwapCutoff : null;
      await assertPublishable(payload, { requireCiGate: ctx?.requireCiGate, jobCut });
      // Verify/recover the staged body BEFORE any external write: a refusal here must mean nothing landed.
      const staged = ensureStagedBody({ root, runId: ctx?.runId, bodyFile: payload.bodyFile, runStore, readRun: ctx?.readRun });
      // Before any external write too: a copy that cannot be made refuses as notApplied with nothing posted.
      const { path: bodyPath, cleanup } = cliBodyFile({ cwd, staged, tmpDir });
      if (payload.to === 'accepted' && payload.redTeamOwed) {
        try { await postPendingRedTeam(payload); } catch (e) { cleanup(); throw e; }
      }
      const argv = [
        join(root, 'scripts', 'review-set-label.mjs'),
        String(payload.pr),
        `--repo=${payload.repo}`,
        `--to=${payload.to}`,
        `--actor=${payload.actor}`,
        // #2898 — state the surface the verdict actually came through. Conditional because the payload shape
        // predates the flag: a run record written before it (a `--resume` across the upgrade) has no `channel`,
        // and the single home's own default for an absent one is the NEUTRAL sentence, never a wrong channel.
        ...(payload.channel ? [`--channel=${payload.channel}`] : []),
        `--body-file=${bodyPath}`,
      ];
      let stdout = '';
      try {
        stdout = String(runNode(argv, { cwd }));
      } catch (e) {
        stdout = String((e && e.stdout) || '');
        const parsed = safeJson(stdout);
        if (isSameHeadSendBackRefusal(parsed, payload))
          throw notApplied(`review-set-label.mjs refused before any write: ${parsed.error}`, { argv });
        const text = parseCliError(stdout) || String((e && e.message) || e).split('\n').filter(Boolean).pop() || 'review-set-label.mjs failed';
        if (isPreWriteRefusal(text)) {
          // PROVABLY nothing landed → `failed`, retried on the next pass.
          throw notApplied(`review-set-label.mjs refused before any write: ${text}`, { argv });
        }
        if (childNeverStarted(e)) {
          // The single home never ran (spawn refused: no exit status, no signal), so it wrote nothing → retryable.
          throw notApplied(`review-set-label.mjs could not be started, nothing was written: ${e.code}`, { argv });
        }
        // INDETERMINATE. A plain throw leaves the entry `pending`; the effect is declared NON-idempotent, so
        // the executor REFUSES to replay it and a person decides. That is the fail-closed answer, and it is
        // what stops a second durable comment being posted on a guess.
        throw new Error(`review-set-label.mjs failed and its outcome is UNKNOWN: ${text}`);
      } finally { cleanup(); }
      const parsed = safeJson(stdout);
      if (parsed && parsed.error) {
        if (isSameHeadSendBackRefusal(parsed, payload)) throw notApplied(`review-set-label.mjs refused: ${parsed.error}`, { argv });
        if (isPreWriteRefusal(parsed.error)) throw notApplied(`review-set-label.mjs refused: ${parsed.error}`, { argv });
        throw new Error(`review-set-label.mjs reported an error and its outcome is UNKNOWN: ${parsed.error}`);
      }
      return parsed ?? { raw: stdout.trim() };
    },

    // ── 2. THE LEDGER ROW — NOW THE REAL #3007 LEDGER, VIA RECONCILIATION RATHER THAN A SECOND WRITE. ───────
    //
    // WHAT THIS REPLACED. Until #3007 shipped a writer, this sink appended to a gitignored, session-local
    // sidecar at `.operations/review/verdicts.pending.jsonl` whose own result string said "NOT the #3007
    // verdict ledger". Its doc said the default would be "deleted rather than migrated" when the real writer
    // arrived. It is deleted here, and NOT migrated: those rows carry no write timestamp, no session id and no
    // head sha — the three fields that make a row a verdict RECORD rather than a payload echo — so importing
    // them would mean inventing the values the schema exists to attest. One row existed in the primary
    // checkout (PR #1146, 2026-08-09, accepted), and the label + comment it mirrors are still on that PR, which
    // is the durable record of it. The sidecar is session-local and gitignored, so there was never a complete
    // set to import in the first place.
    //
    // WHY THIS RECONCILES INSTEAD OF APPENDING. `we:scripts/review-set-label.mjs` is the SINGLE HOME of a label
    // swap and is now also the single home of a ledger row — effect 1 above shells it, so by the time this sink
    // runs the row already exists. Appending again here would put TWO rows in an append-only merge authority
    // for one verdict, which no dedupe can undo later. So this sink READS the ledger and reports the row effect
    // 1 wrote; it appends only when the ledger's LIVE verdict for the PR is not the one this round decided —
    // which means the single home's fail-soft write missed — and stamps that recovery row
    // `source: 'operation-reconcile'` so the ledger says which path produced it.
    //
    // WHAT COUNTS AS "ALREADY THERE" — THIS ROUND'S VERDICT, NOT ANY ROW AT ALL (PR #1149 review).
    // The first cut asked only whether the PR had a folded entry, and that is wrong in the ORDINARY
    // multi-round case, which is most PRs: a PR that got `changes` and later `accepted` has a `changes` row
    // from round 1, so when round 2's single-home append fail-softs the sink finds that stale row, reports
    // `{reconciled: true, verdict: 'changes'}`, and NEVER writes the acceptance. The ledger is then left
    // holding the superseded verdict while the label says accepted — the exact ledger/label disagreement this
    // whole item exists to detect, manufactured by the thing meant to prevent it. Reproduced by appending an
    // older `changes` row and calling this sink with `to: 'accepted'`.
    //
    // So the test is `folded.current.verdict === the verdict this payload implies`. The fold is latest-wins,
    // so `current` IS the ledger's live verdict for the PR; the question "did effect 1's write land?" is
    // exactly "does the live verdict already say what this round decided?". Both sides derive the verdict
    // through the ONE `verdictForLabelTarget` the writer uses, so they cannot disagree about what `to` means —
    // which is what makes the comparison sound rather than merely plausible.
    //
    // WHY NOT A CORRELATION ID FROM EFFECT 1, the exact alternative. It would distinguish rounds perfectly,
    // and its FAILURE MODE is the one thing that must never happen. The id has to survive being frozen into
    // the run record at suspend, cross a process boundary as a `review-set-label.mjs` argv flag, and land in a
    // new schema field; the moment any of those drops it, no row carries the id, the sink concludes the write
    // missed, and it APPENDS — a second row for one verdict in an append-only authority, which nothing can
    // undo. Verdict comparison fails the other way: its one ambiguity is a verdict that legitimately REPEATS
    // (a second `accepted` after a re-review), where the sink treats the earlier identical row as this
    // round's and writes nothing. That costs a duplicate history row saying what the ledger already says —
    // `current`, `clears` and `outstandingHolds` are all unchanged by its absence, so no consumer, present or
    // Phase-2, computes a different answer. An under-write of a redundant row against an unrecoverable
    // double-write of a real one is not a close call.
    //
    // The DECLARATION is unchanged (`we:scripts/operations/review-pr.mjs` still declares
    // `verdict-ledger.append` at ordinal 2, still `idempotent: false`), which was the point of the reserved
    // seam: #3007 registers a writer behind the same effect type without the operation moving.
    [REVIEW_EFFECTS.LEDGER]: async (payload) => {
      const pr = Number(payload.pr);
      // FAIL CLOSED on a target this repo does not know: `null` here would become a `verdict` the record
      // builder refuses, so say so as a refusal rather than recording a guessed disposition.
      const verdict = verdictForLabelTarget(payload.to);
      if (!verdict) throw notApplied(`verdict-ledger: unknown label target ${JSON.stringify(payload.to)}`);
      const folded = foldRepo(payload.repo).get(pr);
      if (folded && folded.current && folded.current.verdict === verdict) {
        return {
          reconciled: true,
          path: verdictLedgerPath(payload.repo),
          verdict: folded.current.verdict,
          at: folded.current.at,
          source: folded.current.source,
        };
      }
      const appended = appendVerdict(buildVerdictRecord({
        repo: payload.repo,
        pr,
        verdict,
        at: new Date().toISOString(),
        reason: payload.reason || `recorded by the review-pr operation (${payload.lens} lens)`,
        declaredActor: payload.actor,
        session: currentActorId(),
        channel: payload.channel || '',
        source: 'operation-reconcile',
        findingCount: Array.isArray(payload.findings) ? payload.findings.length : null,
      }));
      if (!appended.ok) throw notApplied(`verdict-ledger append refused: ${appended.errors.join('; ')}`);
      return { reconciled: false, path: appended.path, verdict: appended.record.verdict, source: 'operation-reconcile' };
    },

    // ── LEDGER EVENTS (plan slice E2): `referral` (when this run opened findings) and `review-run{posted}`. ──
    // ADDITIVE: it changes no comment, label or decision. Both events are NON-CLEARING (holding), so the
    // statute write-miss posture (#verdict-ledger-pr-state-store rule 4) is: a failed append never blocks or
    // throws; it prints a loud `ledger-write-miss` line and the run goes on with its label hold unchanged.
    // Block-sync is best effort under the same additive contract. A stale/unreadable authority skips
    // only those rows; an append miss never suppresses the referral or visit counter. No clearing row
    // is synthesized from a partial thread. Stable row identities keep explicit retries safe.
    [REVIEW_EFFECTS.LEDGER_EVENTS]: async (payload, ctx) => {
      // #xrw21vx — each row's identity is THIS EFFECT (ctx.key) plus the row type, never the row's own bytes.
      // `ledgerEventId` otherwise hashes the whole row, `at` included: two distinct runs in one millisecond then
      // collide into one row, and a replay of one effect gets a new `at` and counts twice. No key (a direct call
      // outside the executor) has no replay identity to honour, so it gets a fresh random id: never merged.
      const rowId = (type) => (ctx?.key
        ? `review-pr:${createHash('sha256').update(`${ctx.key}\n${type}`).digest('hex')}`
        : `review-pr:rand:${randomUUID()}`);
      const base = { repo: payload.repo, pr: payload.pr, source: 'review-pr', session: currentActorId(), channel: 'review-pr' };
      const rows = [];
      const written = []; const missed = [];
      const keys = Array.isArray(payload.referralKeys) ? payload.referralKeys : [];
      if (payload.headSha && keys.length) {
        rows.push({ type: EVENT_TYPES.REFERRAL, headSha: payload.headSha, findingKeys: keys.map((k) => `sha256:${referralHash(String(k))}`) });
      }
      // A later review visit has a new referral event identity but reuses the mandatory record.
      // Its counted block must follow that referral too; otherwise the stable ruling row dedupes
      // and the new referral reopens it. Re-read authority here so an intervening operator ruling
      // wins. Clearing rulings are already sticky across referrals in deriveReferrals.
      if (payload.syncMandatoryRulings && payload.headSha && keys.length) {
        try {
          const live = readReferralState(payload.repo, payload.pr, payload.headSha);
          const settled = mandatoryReferralState(live.comments, { repo: payload.repo, pr: payload.pr,
            head: live.headRefOid, body: live.body ?? '', createdAt: live.createdAt, cardReadable });
          for (const key of settled.blocked) {
            if (keys.includes(key)) rows.push({ type: EVENT_TYPES.RULING, findingKey: ledgerFindingKey(key), ruling: 'block' });
          }
        } catch (e) {
          const reason = String(e?.message ?? e).split('\n')[0];
          missed.push(`block-sync: ${reason}`);
          out(`ledger-write-skip: ${payload.repo}#${payload.pr} block-sync skipped (${reason}); referral and review-run rows will still be recorded`);
        }
      }
      if (payload.headSha) rows.push({ type: EVENT_TYPES.REVIEW_RUN, headSha: payload.headSha,
        phase: payload.phase === 'started' ? 'started' : 'completed', posted: payload.posted === true });
      // An unpinned or degraded read names no head, so there is nothing to key a row on. That is a skipped write,
      // not a quiet success: say so loudly, the same way a write miss does, so the undercount is never silent.
      if (!payload.headSha) out(`ledger-write-skip: ${payload.repo}#${payload.pr} no pinned head, so no review-run row was recorded for this run (it will not count toward the visit cap); comments, labels and decisions are unaffected`);
      for (const row of rows) {
        try {
          const res = await appendLedgerRow({ ...buildLedgerEvent({ ...base, ...row, at: new Date().toISOString() }),
            id: rowId(row.type === EVENT_TYPES.RULING ? `${row.type}:${row.findingKey}` : row.type) });
          if (!res?.ok || res.ledgerWriteMiss) throw new Error((res?.errors ?? []).join('; ') || 'git write miss');
          written.push(row.type);
        } catch (e) {
          missed.push(`${row.type}: ${String(e?.message ?? e).split('\n')[0]}`);
        }
      }
      if (missed.length) out(`ledger-write-miss: ${payload.repo}#${payload.pr} review events not fully recorded (${missed.join(' | ')}); comments, labels and decisions are unaffected`);
      return { written, missed };
    },

    // ── Card 5469 — THE SCOPED RE-REVIEW SHADOW: finding-identity ledger rows + the would-block / would-card journal.
    // SHADOW ONLY: it changes no comment, label or verdict, and it never throws (a miss is one loud line).
    [REVIEW_EFFECTS.SCOPED_REREVIEW_SHADOW]: async (payload, ctx) => {
      // The loop's fallback and a later declared effect belong to the same run/head observation.
      // Consult the executor's store when supplied; it may differ from the sink factory's store.
      if (ctx?.runId) {
        try {
          const run = ctx.readRun ? ctx.readRun(ctx.runId) : runStore.read(ctx.runId);
          const receipt = run?.findings?.read?.scopedRereviewShadow;
          if (receipt?.head === payload.roundFacts?.head && receipt?.result?.recorded === true) {
            return { ...receipt.result, reconciled: true };
          }
        } catch { /* unreadable receipts cannot establish a completed observation */ }
      }
      if (payload.afterPublish === true && labelSwapCutoff !== null && now() >= labelSwapCutoff) {
        out(`scoped-rereview-shadow-miss: ${payload.repo}#${payload.pr} job deadline near; observation missing; inspect the run before retrying telemetry`);
        return { recorded: false, missing: 'job-deadline-near' };
      }
      // Identity follows the run and pinned head across fallback, resume and a lost receipt write. It does
      // not depend on effect key, timestamp, publication status or the finding rows' changing bytes.
      const head = typeof payload.roundFacts?.head === 'string' ? payload.roundFacts.head.toLowerCase() : null;
      const observationId = ctx?.runId ? `review-pr:shadow:${createHash('sha256')
        .update(JSON.stringify([payload.repo, Number(payload.pr), ctx.runId, head])).digest('hex')}` : null;
      const summary = recordScopedRereviewShadow({ payload: { ...payload, observationId }, exec: shadowGitExec,
        readLedgerRows, appendShadowRows, appendJournal: appendShadowJournal, out });
      return { recorded: summary !== null, ...(summary ? { summary } : {}) };
    },

    // ── 3. THE EVENT: the operator notice, rendered by `renderReviewNotice` in the declaration. ──────────────
    // ── Held item 177 — a stacked accept: the staged write-up plus the `reviewed-stack` marker, as ONE bare comment.
    // No label is touched (the same reason `ADVISORY_NOTE` avoids the single home): the accept must not become
    // `review:accepted` while the bottom PR is open. `review-job.mjs` reads the marker back to hold or carry.
    [REVIEW_EFFECTS.STACK_HOLD]: async (payload, ctx) => {
      await assertPublishable(payload);
      const bodyPath = ensureStagedBody({ root, runId: ctx?.runId, bodyFile: payload.bodyFile, runStore, readRun: ctx?.readRun });
      let staged = '';
      try { staged = readFileSync(bodyPath, 'utf8'); } catch { staged = ''; }
      // Fail closed: no staged body and no recoverable write-up means no note and no marker.
      if (!staged.trim()) throw notApplied(`stack-hold has no staged or recoverable write-up at ${bodyPath}`, {});
      if (payload.redTeamOwed) await postPendingRedTeam(payload);
      // The staged write-up quotes juror text, which an attacker's diff can steer. Defuse every HTML-comment opener in it
      // so it cannot carry a forged marker (or hide the real one); the note opens and the marker closes the comment, and
      // `parseStackMarkers` reads only those two ends.
      postComment(payload.repo, payload.pr, [String(payload.note), '', staged.replaceAll('<!--', '&lt;!--'), '', String(payload.marker)].join('\n'));
      out(`review-pr: ${payload.repo}#${payload.pr} accept held — stacked; recorded reviewed-stack, no label change`);
      return { posted: true, held: true };
    },

    [REVIEW_EFFECTS.NOTICE]: async (payload) => {
      out(String(payload.notice));
      return { reported: true };
    },

    // The security seat's yes, on the request itself. Only ever added, and read back: the merge services learn of the
    // yes from this label alone. Without it the step stays open and is tried again, and no verdict is written before
    // it. Neither the log line nor the error holds the command's own text, which may quote its output.
    [REVIEW_EFFECTS.LET_IN_LABEL]: async (payload) => {
      try {
        labelProvider.ensureLabel(payload.repo, COULD_LET_IN_LABEL, { color: 'B60205', description: 'A review says a fault here could let somebody in' });
        labelProvider.setLabels(payload.repo, payload.pr, { add: COULD_LET_IN_LABEL, remove: [] });
        if (hasReviewLabel(labelProvider.readLabels(payload.repo, payload.pr), COULD_LET_IN_LABEL)) return { applied: true };
      } catch { /* said below, without the error's text */ }
      const why = `${payload.repo}#${payload.pr} could not set the label ${COULD_LET_IN_LABEL}`;
      out(`review-pr: ${why}; it is tried again`);
      throw notApplied(why, {});
    },
    // ── `advise`'s ADVISORY_NOTE — a BARE comment, no label touched (#xlw02hw). ─────────────────────────────
    // Deliberately NOT `we:scripts/review-set-label.mjs`: that single home always couples a comment with a
    // label swap (#2644), and this step declares no label-swap effect, ever — reaching for it here would mean
    // either inventing a `to` this step has no business deciding, or teaching the single home a comment-only
    // mode it does not have and every OTHER caller must then be trusted not to misuse. `createGhProvider`'s
    // `postComment` is the exact primitive that single home itself calls for its own comment write, so this
    // reuses it directly rather than re-implementing a `gh pr comment` invocation a third time.
    [REVIEW_EFFECTS.ADVISORY_NOTE]: async (payload) => {
      await assertPublishable(payload);
      if (payload.outcome === ADVISORY_OUTCOMES.ACCEPT && payload.redTeamOwed) await postPendingRedTeam(payload);
      postComment(payload.repo, payload.pr, String(payload.body));
      return { posted: true };
    },

    // ── `advise`'s ADVISORY_LABEL — `advisory:accepted` / `advisory:changes`, never a `review:*` decision. ────
    // The pure decision is `planAdvisoryLabels`; this sink only adds the two guards that need LIVE state:
    //   • the PR must STILL carry `review:human` (a cleared PR is no longer human-gated; its advisory is moot);
    //   • the PR's head must STILL be the commit the panel judged (`reviewedHead`). A push during the review
    //     means the label would describe a head that no longer exists — the exact staleness the sweep in
    //     `we:scripts/conveyor/advisory-label-sweep.mjs` exists to catch afterwards, refused here up front.
    // Both refusals are a quiet `{ applied: false, reason }`, not an error: nothing landed and nothing is owed.
    // It adds only an `advisory:*` label and removes only the opposite one and `review:pending` — never
    // `review:human`, never `review:accepted` (`planAdvisoryLabels` cannot produce either).
    [REVIEW_EFFECTS.ADVISORY_LABEL]: async (payload) => {
      const state = labelProvider.readPrState(payload.repo, payload.pr);
      const labels = labelNames(state?.labels);
      if (!labels.includes('review:human')) return { applied: false, reason: 'not-human-gated' };
      if (!payload.reviewedHead) return { applied: false, reason: 'unpinned-basis' };
      if (!advisoryCoversHead({ head: payload.reviewedHead }, state?.headRefOid)) {
        return { applied: false, reason: 'head-moved' };
      }
      const plan = planAdvisoryLabels({ outcome: payload.outcome, currentLabels: labels });
      if (plan.reason) return { applied: false, reason: plan.reason };
      if (!plan.add && plan.remove.length === 0) return { applied: false, reason: 'already-current' };
      // The label is a second acceptance write, so it carries the barrier too, but only when this write makes the
      // accept visible: a refused, already-current or removal-only plan adds no acceptance, and a check posted then
      // would replace a finished result with one nothing completes. A payload declared before `redTeamOwed`
      // existed carries no owed-ness and skips the barrier, the same as the note it was declared with (ruled
      // `not-real` as a defect: such a run is unchanged from the code that declared it).
      if (payload.outcome === ADVISORY_OUTCOMES.ACCEPT && payload.redTeamOwed && plan.add === ADVISORY_LABELS.ACCEPTED) {
        await postPendingRedTeam(payload, state);
      }
      // `gh pr edit --add-label` refuses a label the repo has never had; ensure is create-or-update (`--force`).
      if (plan.add) labelProvider.ensureLabel(payload.repo, plan.add, ADVISORY_LABEL_META[plan.add]);
      labelProvider.setLabels(payload.repo, payload.pr, { add: plan.add ?? undefined, remove: plan.remove });
      return { applied: true, added: plan.add, removed: plan.remove };
    },
    // ── `advise`'s AWAITING_ADVISORY_CLEAR — the mechanical flip of `review:awaiting-advisory` (mechanical-
    // dispatcher lane). Declared ONLY ever reached AFTER `ADVISORY_NOTE` above has actually landed (see the
    // ordering note on that effect in `review-pr.mjs`'s `advise` step) — this sink's own job is narrower still:
    // re-read the PR's LIVE labels right before writing (the same "narrow the removal to what is actually
    // there" discipline `we:scripts/review-set-label.mjs#presentRemoveLabels` uses), because `gh pr edit
    // --remove-label` ERRORS on a label the PR does not carry rather than no-op'ing. A live miss (the label was
    // already cleared by an earlier attempt, or never applied at all) is therefore treated as ALREADY the
    // desired end state, not a failure — which is what makes this effect genuinely safe to mark `idempotent:
    // true` above. Never `we:scripts/review-set-label.mjs`: that single home always couples a comment with a
    // full verdict label-swap (#2644), and this is a bare removal with no verdict attached, exactly the same
    // reason `ADVISORY_NOTE` reuses `createGhProvider` directly instead.
    [REVIEW_EFFECTS.AWAITING_ADVISORY_CLEAR]: async (payload) => {
      const live = readLabels(payload.repo, payload.pr);
      if (!hasReviewLabel(live, REVIEW_LABELS.awaitingAdvisory)) {
        return { cleared: false, alreadyAbsent: true };
      }
      setLabels(payload.repo, payload.pr, { remove: [REVIEW_LABELS.awaitingAdvisory] });
      return { cleared: true };
    },
  };
  // Only historical body-file argument refusals prove a pending label attempt never wrote.
  sinks[REVIEW_EFFECTS.LABEL].provablyNotApplied = entry => isBodyFileRefusal(entry.error);
  return sinks;
}

/** The `{"error": …}` payload the review CLIs print on a refusal, or `''`. */
function parseCliError(stdout) {
  const parsed = safeJson(stdout);
  return parsed && typeof parsed.error === 'string' ? parsed.error : '';
}

/** Parse the LAST JSON line of a CLI's stdout, tolerating banner noise. Returns `null` when there is none. */
function safeJson(stdout) {
  const lines = String(stdout || '').trim().split('\n').filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    try { return JSON.parse(lines[i]); } catch { /* keep walking back */ }
  }
  return null;
}

/** Advisory observations use a separate shadow ledger, never judgment-bearing verdict events. */
export async function recordPostAcceptAdvisoryShadow(options = {}) {
  return recordAdvisoryObservation('recordPostAcceptAdvisoryShadow', options);
}

export async function recordPostAcceptAdvisoryLoops(options = {}) {
  return recordAdvisoryObservation('recordPostAcceptAdvisoryLoops', options);
}

export async function recordPostAcceptAdvisoryRating(options = {}) {
  return recordAdvisoryObservation('recordPostAcceptAdvisoryRating', options);
}

// Injected IO shares an in-process queue; persisted IO additionally locks beside the ledger across processes.
const advisoryWrites = new Map();
async function recordAdvisoryObservation(recorder, options) {
  try {
    return await recordAdvisoryObservationContained(recorder, options);
  } catch { return null; }
}

async function recordAdvisoryObservationContained(recorder, options) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) return null;
  const injected = Object.hasOwn(options, 'readLedgerRows') || Object.hasOwn(options, 'appendLedgerRow');
  const path = options.ledgerPath ?? join(dirname(sharedRunsDir()), 'ledger-shadow', 'post-accept-advisory.jsonl');
  const previous = advisoryWrites.get(path) ?? Promise.resolve();
  const pending = previous.then(async () => {
    let lock;
    const lockPath = `${path}.lock`;
    try {
      if (injected && (typeof options.readLedgerRows !== 'function' || typeof options.appendLedgerRow !== 'function')) {
        throw new Error('incomplete shadow ledger IO; supply both reader and writer');
      }
      if (!injected) {
        mkdirSync(dirname(path), { recursive: true });
        const deadline = Date.now() + 2000;
        for (;;) {
          try { lock = openSync(lockPath, 'wx'); break; }
          catch (error) {
            if (error.code !== 'EEXIST') throw error;
            if (Date.now() >= deadline) throw new Error('shadow ledger lock busy after 2000ms; inspect writer before removing an orphaned lock');
            await new Promise(resolve => setTimeout(resolve, 20));
          }
        }
      }
      const policy = await import('../lib/review-loop-policy.mjs');
      return await policy[recorder]({
        readLedgerRows: () => {
          let text;
          try { text = readFileSync(path, 'utf8'); } catch (error) { if (error.code === 'ENOENT') return []; throw error; }
          return text.split('\n').filter(Boolean).flatMap(line => {
            try { return [JSON.parse(line)]; } catch { return []; }
          });
        },
        appendLedgerRow: row => {
          let text = '';
          try { text = readFileSync(path, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
          const separator = text && !text.endsWith('\n') ? '\n' : '';
          appendFileSync(path, `${separator}${JSON.stringify(row)}\n`);
          return { ok: true };
        },
        ...options,
      });
    } catch (error) {
      try { options.out?.(`post-accept-advisory-shadow-miss: ${String(error?.message ?? error).replace(/[\x00-\x1f\x7f]/g, ' ')}; live review unaffected`); } catch { /* telemetry */ }
      return null;
    } finally {
      if (lock !== undefined) { closeSync(lock); unlinkSync(lockPath); }
    }
  });
  advisoryWrites.set(path, pending);
  try { return await pending; }
  finally { if (advisoryWrites.get(path) === pending) advisoryWrites.delete(path); }
}
